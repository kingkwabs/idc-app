import importlib


def test_real_app_protects_business_routes_and_restricts_cors(
	app,
	monkeypatch,
	production_environment,
):
	monkeypatch.setenv("SKIP_DB_INIT", "true")
	app_module = importlib.import_module("app")
	production_app = app_module.create_app(initialize_database=False)
	production_app.config["TESTING"] = True
	client = production_app.test_client()

	response = client.get(
		"/api/transactions",
		headers={"Origin": "https://attacker.example"},
	)
	assert response.status_code == 401
	assert "Access-Control-Allow-Origin" not in response.headers
	assert response.headers["X-Content-Type-Options"] == "nosniff"
	assert response.headers["X-Frame-Options"] == "DENY"
	assert response.headers["Strict-Transport-Security"] == "max-age=31536000; includeSubDomains"
	assert response.headers["Cache-Control"] == "no-store"

	allowed = client.options(
		"/auth/login",
		headers={
			"Origin": "https://www.idcenergy.co",
			"Access-Control-Request-Method": "POST",
		},
	)
	assert allowed.headers["Access-Control-Allow-Origin"] == "https://www.idcenergy.co"
	assert allowed.headers["Access-Control-Allow-Credentials"] == "true"


def test_readiness_checks_the_release_schema_without_writing(app, monkeypatch, production_environment, caplog):
	import database
	from sqlalchemy import text
	monkeypatch.setenv("SKIP_DB_INIT", "true")
	client = importlib.import_module("app").create_app(initialize_database=False).test_client()
	assert client.get("/health").status_code == 200
	with database.db_session() as session:
		assert session.scalar(text("SELECT count(*) FROM rate_limit_buckets")) == 0
		session.execute(text("DROP TABLE rate_limit_buckets"))
	response = client.get("/health")
	assert response.status_code == 503
	assert response.get_json() == {"status": "degraded", "database": "unavailable"}
	assert "rate_limit_buckets" not in caplog.text
	assert client.get("/live").status_code == 200


def test_slow_cold_probe_keeps_one_slot_and_discards_late_success(app, monkeypatch, caplog):
	from concurrent.futures import ThreadPoolExecutor
	from threading import Event
	from time import monotonic
	import readiness

	monkeypatch.setenv("SKIP_DB_INIT", "true")
	service = importlib.import_module("app").create_app(initialize_database=False)
	started, release = Event(), Event()
	calls = []

	def cold_probe():
		calls.append(1)
		started.set()
		release.wait(6)

	monkeypatch.setattr(readiness, "_check_schema", cold_probe)
	def request_probe():
		return service.test_client().get("/health")

	with ThreadPoolExecutor(max_workers=6) as pool:
		try:
			start = monotonic()
			first = pool.submit(request_probe)
			assert started.wait(1)
			others = [pool.submit(request_probe) for _ in range(5)]
			assert all(result.result(timeout=1).status_code == 503 for result in others)
			assert not first.done()
			assert service.test_client().get("/live").status_code == 200
			response = first.result(timeout=3)
			assert 1.8 < monotonic() - start < 3
			assert response.status_code == 503
			assert response.headers["Cache-Control"] == "no-store"
			assert response.get_json() == {"status": "degraded", "database": "unavailable"}
			assert request_probe().status_code == 503
			assert calls == [1]
		finally:
			release.set()
			assert readiness._probe_slot.acquire(timeout=1)
			readiness._probe_slot.release()

	def failed_probe():
		raise RuntimeError("private diagnostic detail")

	monkeypatch.setattr(readiness, "_check_schema", failed_probe)
	assert request_probe().get_json() == response.get_json()
	assert "private diagnostic detail" not in caplog.text
	monkeypatch.setattr(readiness, "_check_schema", lambda: None)
	assert request_probe().status_code == 200


def test_probe_start_failure_returns_slot(monkeypatch):
	import readiness
	def fail_start(self):
		raise RuntimeError("cannot start thread")
	with monkeypatch.context() as patch:
		patch.setattr(readiness.Thread, "start", fail_start)
		assert not readiness.database_ready()
	monkeypatch.setattr(readiness, "_check_schema", lambda: None)
	assert readiness.database_ready()
