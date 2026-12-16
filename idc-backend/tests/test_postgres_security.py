"""Opt-in checks against a disposable, local PostgreSQL security-test database."""

import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import psycopg2
from psycopg2 import sql
import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker
from sqlalchemy.schema import CreateSchema, DropSchema

import database
from document_storage import document_capacity_error
from models import ActivityLog, Base, Client, Document, RateLimitBucket, Transaction
from rate_limits import consume_rate_limit
from scripts.ddl_upgrade import STATEMENTS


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


def test_postgres_migration_is_repeatable_and_preserves_unverified_legacy_activity(postgres):
	engine, _, _ = postgres
	with engine.begin() as connection:
		connection.execute(text("ALTER TABLE activity_logs DROP COLUMN source, DROP COLUMN actor_employee_id, DROP COLUMN actor_name"))
		connection.execute(text("INSERT INTO clients (id, name) VALUES (1, 'Legacy client')"))
		connection.execute(text("INSERT INTO transactions (id, client_id) VALUES (1, 1)"))
		connection.execute(text("INSERT INTO activity_logs (transaction_id, action, details) VALUES (1, 'invoice-created', 'Unverified old attribution')"))
	for _ in range(2):
		with engine.begin() as connection:
			for statement in STATEMENTS:
				connection.execute(text(statement))
	with database.db_session() as session:
		event = session.query(ActivityLog).one()
		assert event.source == "legacy"
		assert event.actor_employee_id is None
		assert event.actor_name is None
		assert event.action == "invoice-created"
		assert event.details == "Unverified old attribution"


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
