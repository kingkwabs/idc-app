"""Opt-in checks against a disposable, local PostgreSQL security-test database."""

import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import psycopg2
from psycopg2 import sql
import pytest
from sqlalchemy import create_engine, event, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.schema import CreateSchema, DropSchema

import database
from document_storage import document_capacity_error
from models import ActivityLog, AssociatedCost, Base, Client, Document, RateLimitBucket, Transaction
from rate_limits import consume_rate_limit
from scripts import ddl_upgrade
from transaction_report import build_transaction_report


@pytest.fixture()
def postgres(monkeypatch):
	value = os.getenv("IDC_TEST_DATABASE_URL")
	if not value:
		pytest.skip("IDC_TEST_DATABASE_URL is not configured")
	url = make_url(value)
	if url.host not in {"127.0.0.1", "localhost", "::1"} or url.database != "idc_security_test":
		pytest.fail("PostgreSQL security tests require a disposable local idc_security_test database")
	schema = "security_" + uuid4().hex
	admin = create_engine(url)
	with admin.begin() as connection:
		connection.execute(CreateSchema(schema))
	engine = create_engine(url, connect_args={"options": f"-csearch_path={schema}"}, pool_size=8)
	Base.metadata.create_all(engine)
	monkeypatch.setattr(database, "_engine", engine)
	monkeypatch.setattr(database, "_SessionLocal", sessionmaker(bind=engine, autoflush=False))
	try:
		yield engine, url, schema
	finally:
		engine.dispose()
		with admin.begin() as connection:
			connection.execute(DropSchema(schema, cascade=True))
		admin.dispose()


def test_postgres_rate_limit_is_atomic_across_connections(postgres):
	def attempt(_):
		return consume_rate_limit("concurrent-login", "account", 7, 900).allowed
	with ThreadPoolExecutor(max_workers=8) as workers:
		allowed = list(workers.map(attempt, range(24)))
	assert sum(allowed) == 7
	with database.db_session() as session:
		assert session.query(RateLimitBucket).one().attempts == 8


def test_postgres_global_storage_limit_serializes_uploads_to_different_transactions(postgres, monkeypatch):
	monkeypatch.setenv("MAX_DOCUMENT_STORAGE_BYTES", "10")
	with database.db_session() as session:
		client = Client(name="Capacity client")
		session.add(client)
		session.flush()
		transactions = [Transaction(client_id=client.id) for _ in range(2)]
		session.add_all(transactions)
		session.flush()
		ids = [item.id for item in transactions]
	def upload(transaction_id):
		with database.db_session() as session:
			session.execute(select(Transaction).where(Transaction.id == transaction_id).with_for_update()).scalar_one()
			error = document_capacity_error(session, transaction_id, 8)
			if error:
				return error
			session.add(Document(transaction_id=transaction_id, name="test.pdf", category="other", content=b"%PDF-123", size_bytes=8))
			return "created"
	with ThreadPoolExecutor(max_workers=2) as workers:
		outcomes = list(workers.map(upload, ids))
	assert sorted(outcomes) == ["created", "document_storage_limit_reached"]
	with database.db_session() as session:
		assert session.query(Document).count() == 1


def test_postgres_report_keeps_one_snapshot_across_a_concurrent_cost_update(postgres):
	with database.db_session() as setup:
		setup.add(Client(id=1, name="Report client"))
		setup.add(Transaction(id=1, client_id=1, client_po_amount=100, supplier_po_amount=80))

	with database.db_session() as reader:
		# Commit on a second connection after the summary SELECT but before reading costs.
		@event.listens_for(reader, "do_orm_execute", once=True)
		def add_cost_after_summary(state):
			result = state.invoke_statement()
			with database.db_session() as writer:
				writer.add(AssociatedCost(transaction_id=1, amount=5, description="Late charge"))
			return result

		report = build_transaction_report(reader, 1)
		assert report["associated_costs_total"] == 0
		assert report["estimated_margin"] == 20
		assert reader.scalar(text("SHOW transaction_read_only")) == "on"

	with database.db_session() as next_reader:
		report = build_transaction_report(next_reader, 1)
		assert report["associated_costs_total"] == 5
		assert report["estimated_margin"] == 15


@pytest.mark.parametrize("argv", [[], ["--security-only", "--full"], ["--f"]])
def test_migration_requires_explicit_mode_before_connecting(monkeypatch, argv):
	monkeypatch.setattr(ddl_upgrade, "get_migration_engine", lambda: pytest.fail("Unexpected connection"))
	with pytest.raises(SystemExit) as error:
		ddl_upgrade.main(argv)
	assert error.value.code == 2


@pytest.mark.parametrize("argv", [["--full"], ["--security-only"]], ids=["full", "security-only"])
def test_postgres_migration_is_repeatable_and_preserves_unverified_legacy_activity(postgres, monkeypatch, argv):
	engine, _, _ = postgres
	monkeypatch.setattr(ddl_upgrade, "get_migration_engine", lambda: engine)
	with engine.begin() as connection:
		connection.execute(text("ALTER TABLE activity_logs DROP COLUMN source, DROP COLUMN actor_employee_id, DROP COLUMN actor_name"))
		connection.execute(text("DROP TABLE rate_limit_buckets"))
		connection.execute(text("INSERT INTO clients (id, name) VALUES (1, 'Legacy client')"))
		connection.execute(text("INSERT INTO transactions (id, client_id) VALUES (1, 1)"))
		connection.execute(text("INSERT INTO activity_logs (transaction_id, action, details) VALUES (1, 'invoice-created', 'Unverified old attribution')"))
	ddl_upgrade.main(argv)
	assert consume_rate_limit("test", "existing-counter", 1, 900).allowed
	ddl_upgrade.main(argv)
	assert not consume_rate_limit("test", "existing-counter", 1, 900).allowed
	with database.db_session() as session:
		event = session.query(ActivityLog).one()
		assert event.source == "legacy"
		assert event.actor_employee_id is None
		assert event.actor_name is None
		assert event.action == "invoice-created"
		assert event.details == "Unverified old attribution"


@pytest.mark.parametrize("damage, name", [
	("ALTER TABLE activity_logs ALTER COLUMN source SET DEFAULT 'server'", "activity_logs.source"),
	("ALTER TABLE activity_logs DROP CONSTRAINT activity_logs_actor_employee_id_fkey", "actor_employee_id_fkey"),
	("""ALTER TABLE activity_logs DROP CONSTRAINT ck_activity_logs_source;
	    ALTER TABLE activity_logs ADD CONSTRAINT ck_activity_logs_source CHECK (true)""", "ck_activity_logs_source"),
	("""DROP INDEX ix_activity_logs_note_history;
	    CREATE INDEX ix_activity_logs_note_history ON activity_logs (transaction_id, created_at, id)
	    WHERE source <> 'user_note'""", "ix_activity_logs_note_history"),
	("ALTER TABLE rate_limit_buckets ALTER COLUMN attempts DROP NOT NULL", "rate_limit_buckets.attempts"),
	("ALTER TABLE rate_limit_buckets DROP CONSTRAINT rate_limit_buckets_pkey", "rate_limit_buckets_pkey"),
	("""DROP INDEX ix_rate_limit_buckets_expires_at;
	    CREATE INDEX ix_rate_limit_buckets_expires_at ON rate_limit_buckets (attempts)""", "ix_rate_limit_buckets_expires_at"),
])
def test_migration_rejects_drift_and_rolls_back_both_batches(postgres, monkeypatch, damage, name):
	engine, _, _ = postgres
	monkeypatch.setattr(ddl_upgrade, "get_migration_engine", lambda: engine)
	with engine.begin() as conn:
		conn.execute(text("ALTER TABLE activity_logs DROP COLUMN actor_name"))
		conn.execute(text(damage))
		if name != "ix_rate_limit_buckets_expires_at":
			conn.execute(text("DROP INDEX ix_rate_limit_buckets_expires_at"))
	with pytest.raises(RuntimeError, match=name):
		ddl_upgrade.main(["--security-only"])
	with engine.connect() as conn:
		assert not conn.scalar(text("""
			SELECT EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'activity_logs'::regclass
				AND attname = 'actor_name' AND NOT attisdropped)
		"""))
		if name != "ix_rate_limit_buckets_expires_at":
			assert conn.scalar(text("SELECT to_regclass('ix_rate_limit_buckets_expires_at')")) is None


def test_migration_aborts_on_lock_timeout_and_can_retry_after_release(postgres, monkeypatch):
	engine, _, _ = postgres
	monkeypatch.setattr(ddl_upgrade, "get_migration_engine", lambda: engine)
	monkeypatch.setattr(ddl_upgrade, "LOCK_TIMEOUT", "100ms")
	with engine.begin() as blocker:
		blocker.execute(text("LOCK TABLE activity_logs IN ACCESS SHARE MODE"))
		with pytest.raises(OperationalError) as error:
			ddl_upgrade.main(["--security-only"])
		assert isinstance(error.value.orig, psycopg2.errors.LockNotAvailable)
	ddl_upgrade.main(["--security-only"])


def test_security_only_leaves_legacy_employees_supplier_links_and_quickbooks_untouched(postgres, monkeypatch):
	engine, _, _ = postgres
	monkeypatch.setattr(ddl_upgrade, "get_migration_engine", lambda: engine)
	# Exercise each data cleanup performed by the older parts of the full upgrade.
	with engine.begin() as connection:
		connection.execute(text("""
			INSERT INTO employees (name, email, password_hash, role, failed_login_attempts, is_active, must_change_password)
			VALUES ('Operator', ' Mixed@Example.com ', 'disabled', 'Operator', 0, FALSE, TRUE);
			ALTER TABLE transaction_suppliers DROP CONSTRAINT uq_transaction_suppliers_transaction_supplier;
			INSERT INTO clients (id, name) VALUES (1, 'Legacy client');
			INSERT INTO transactions (id, client_id) VALUES (1, 1);
			INSERT INTO suppliers (id, name) VALUES (1, 'Legacy supplier');
			INSERT INTO transaction_suppliers (transaction_id, supplier_id) VALUES (1, 1), (1, 1);
			ALTER TABLE quickbooks_tokens ALTER COLUMN singleton_key DROP NOT NULL;
			INSERT INTO quickbooks_tokens (singleton_key, realm_id, access_token, refresh_token, token_expires_at, refresh_expires_at)
			VALUES (NULL, 'fixture', '', '', NOW(), NOW());
		"""))

	ddl_upgrade.main(["--security-only"])
	with engine.connect() as connection:
		assert connection.execute(text("SELECT email, role, updated_at FROM employees")).one() == (
			" Mixed@Example.com ", "Operator", None,
		)
		assert connection.scalar(text("SELECT count(*) FROM transaction_suppliers")) == 2
		assert connection.execute(text("SELECT singleton_key FROM quickbooks_tokens")).scalar_one() is None


def test_postgres_runtime_rejects_admin_membership_and_ddl_access(postgres):
	engine, url, schema = postgres
	runtime_role = "runtime_" + uuid4().hex
	privileged_role = "privileged_" + uuid4().hex
	connection = engine.raw_connection()
	try:
		with pytest.raises(RuntimeError, match="administration privileges"):
			database._validate_runtime_role(connection)
		connection.rollback()
		with connection.cursor() as cursor:
			cursor.execute(sql.SQL("CREATE ROLE {} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS").format(sql.Identifier(runtime_role)))
			cursor.execute(sql.SQL("CREATE ROLE {} NOLOGIN CREATEDB").format(sql.Identifier(privileged_role)))
			cursor.execute(sql.SQL("GRANT USAGE ON SCHEMA {} TO {}").format(sql.Identifier(schema), sql.Identifier(runtime_role)))
		connection.commit()
		runtime = psycopg2.connect(
			user=runtime_role, host=url.host, port=url.port, dbname=url.database,
			options=f"-csearch_path={schema}",
		)
		try:
			database._validate_runtime_role(runtime)
			with connection.cursor() as cursor:
				cursor.execute(sql.SQL("GRANT {} TO {}").format(sql.Identifier(privileged_role), sql.Identifier(runtime_role)))
			connection.commit()
			with pytest.raises(RuntimeError, match="administration privileges"):
				database._validate_runtime_role(runtime)
			runtime.rollback()
			with connection.cursor() as cursor:
				cursor.execute(sql.SQL("REVOKE {} FROM {}").format(sql.Identifier(privileged_role), sql.Identifier(runtime_role)))
				cursor.execute(sql.SQL("GRANT CREATE ON SCHEMA {} TO {}").format(sql.Identifier(schema), sql.Identifier(runtime_role)))
			connection.commit()
			with pytest.raises(RuntimeError, match="administration privileges"):
				database._validate_runtime_role(runtime)
		finally:
			runtime.close()
	finally:
		connection.rollback()
		with connection.cursor() as cursor:
			for role in (runtime_role, privileged_role):
				cursor.execute(sql.SQL("DROP OWNED BY {}").format(sql.Identifier(role)))
				cursor.execute(sql.SQL("DROP ROLE {}").format(sql.Identifier(role)))
		connection.commit()
		connection.close()


def test_postgres_revenue_excludes_ambiguous_po_currency(postgres):
	from client_currency import usd_value_metrics

	with database.db_session() as session:
		session.add(Client(id=1, name="Orders"))
		session.add_all([
			Transaction(client_id=1, client_quote_currency=" usd ", client_po_amount=17),
			Transaction(client_id=1, client_quote_currency="EUR", client_po_amount=23),
		])
		session.flush()
		assert session.execute(select(*usd_value_metrics())).one() == (17, 1)


def test_readiness_probes_have_bounded_locks_and_no_writes(postgres, production_environment, monkeypatch, caplog):
	import importlib
	monkeypatch.setenv("SKIP_DB_INIT", "true")
	client = importlib.import_module("app").create_app(initialize_database=False).test_client()
	engine, _, _ = postgres
	observed = []

	@event.listens_for(engine, "before_cursor_execute")
	def check_probe(conn, cursor, statement, parameters, context, executemany):
		if statement.lstrip().startswith("SELECT a.source"):
			cursor.execute("SELECT current_setting('transaction_read_only'), current_setting('lock_timeout'), current_setting('statement_timeout')")
			observed.append(cursor.fetchone())

	assert client.get("/health").status_code == 200
	assert observed == [("on", "250ms", "1s")]
	with engine.begin() as blocker:
		blocker.execute(text("LOCK TABLE activity_logs IN ACCESS EXCLUSIVE MODE"))
		response = client.get("/health")
		assert response.status_code == 503
		assert response.get_json() == {"status": "degraded", "database": "unavailable"}
		assert "activity_logs" not in caplog.text
	assert client.get("/health").status_code == 200
	with engine.connect() as conn:
		assert conn.scalar(text("SELECT count(*) FROM rate_limit_buckets")) == 0
		assert conn.scalar(text("SELECT count(*) FROM activity_logs")) == 0


def test_readiness_recovers_after_exhausted_pool(postgres, production_environment, monkeypatch):
	import importlib
	import readiness
	_, url, schema = postgres
	monkeypatch.setenv("SKIP_DB_INIT", "true")
	client = importlib.import_module("app").create_app(initialize_database=False).test_client()
	engine = create_engine(url, connect_args={"options": f"-csearch_path={schema}"},
		pool_size=1, max_overflow=0, pool_timeout=5)
	monkeypatch.setattr(database, "_SessionLocal", sessionmaker(bind=engine))
	try:
		with engine.connect():
			with monkeypatch.context() as patch:
				patch.setattr(readiness, "_RESPONSE_BUDGET", 0.1)
				assert client.get("/health").status_code == 503
				assert readiness._probe_slot.locked()
				assert client.get("/health").status_code == 503
		assert readiness._probe_slot.acquire(timeout=2)
		readiness._probe_slot.release()
		assert client.get("/health").status_code == 200
		assert engine.pool.checkedout() == 0
	finally:
		engine.dispose()
