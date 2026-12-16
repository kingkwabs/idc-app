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
