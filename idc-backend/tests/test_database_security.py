from contextlib import contextmanager

import pytest

import database
from test_database import FakeAwsSession, install_fake_aws


def test_missing_app_credentials_do_not_fall_back_to_master(monkeypatch):
	fake = FakeAwsSession({"app-config": {}}, clusters=[{
		"Endpoint": "database.example.com", "Port": 5432, "DatabaseName": "idc",
		"MasterUserSecret": {"SecretArn": "must-not-be-read"},
	}])
	install_fake_aws(monkeypatch, fake)
	monkeypatch.setenv("DB_SECRET_NAME", "app-config")
	monkeypatch.setenv("DB_CLUSTER_ID", "idc")
	monkeypatch.delenv("DB_USE_CLUSTER_MASTER_SECRET", raising=False)
	with pytest.raises(RuntimeError, match="username, password"):
		database._get_db_credentials()
	assert fake.secrets.calls == ["app-config"]


@pytest.mark.parametrize("key", ["rds_master_secret_arn", "rds_master_secret_name"])
def test_legacy_master_references_are_rejected(monkeypatch, key):
	fake = FakeAwsSession({"app-config": {key: "must-not-be-read"}})
	install_fake_aws(monkeypatch, fake)
	monkeypatch.setenv("DB_SECRET_NAME", "app-config")
	monkeypatch.delenv("DB_USE_CLUSTER_MASTER_SECRET", raising=False)
	with pytest.raises(RuntimeError, match="Master credential references"):
		database._get_db_credentials()
	assert fake.secrets.calls == ["app-config"]


def test_master_override_is_rejected_before_fetching_secrets(monkeypatch):
	monkeypatch.setenv("DB_USE_CLUSTER_MASTER_SECRET", "true")
	monkeypatch.setattr(database.boto3.session, "Session", lambda: pytest.fail("AWS must not be contacted"))
	with pytest.raises(RuntimeError, match="no longer supported"):
		database._get_db_credentials()


@pytest.mark.parametrize("migration_secret", ["", "app-config"])
def test_migrations_require_their_own_explicit_secret(monkeypatch, migration_secret):
	monkeypatch.setenv("DB_SECRET_NAME", "app-config")
	monkeypatch.setenv("DB_MIGRATION_SECRET_NAME", migration_secret)
	with pytest.raises(RuntimeError, match="separate migration"):
		database.get_migration_engine()


def test_migration_engine_does_not_replace_runtime_identity(monkeypatch):
	monkeypatch.setenv("DB_SECRET_NAME", "app-config")
	monkeypatch.setenv("DB_MIGRATION_SECRET_NAME", "schema-owner-config")
	runtime_engine = object()
	monkeypatch.setattr(database, "_engine", runtime_engine)
	seen = []
	monkeypatch.setattr(database, "_get_db_credentials", lambda name: seen.append(name) or {})
	def build(provider, *, runtime):
		assert runtime is False
		provider()
		return "migration-engine"
	monkeypatch.setattr(database, "_create_engine", build)
	assert database.get_migration_engine() == "migration-engine"
	assert seen == ["schema-owner-config"]
	assert database._engine is runtime_engine


class RoleConnection:
	def __init__(self, privileges):
		self.privileges = privileges
		self.rolled_back = False
		self.closed = False

	@contextmanager
	def cursor(self):
		yield self

	def execute(self, statement):
		assert "pg_has_role" in statement

	def fetchone(self):
		return self.privileges

	def rollback(self):
		self.rolled_back = True

	def close(self):
		self.closed = True


@pytest.mark.parametrize("privilege_index", [
	pytest.param(0, id="missing-login-or-effective-role"),
	pytest.param(1, id="missing-application-schema"),
	pytest.param(2, id="privileged-role-or-membership"),
	pytest.param(3, id="database-create"),
	pytest.param(4, id="schema-create"),
	pytest.param(5, id="application-object-ownership"),
])
def test_runtime_rejects_each_administrative_capability(privilege_index):
	privileges = [False] * 6
	privileges[privilege_index] = True
	with pytest.raises(RuntimeError, match="administration privileges"):
		database._validate_runtime_role(RoleConnection(privileges))


def test_runtime_rejects_an_unavailable_privilege_probe():
	with pytest.raises(RuntimeError, match="administration privileges"):
		database._validate_runtime_role(RoleConnection(None))


def test_runtime_accepts_restricted_role_and_ends_probe_transaction():
	connection = RoleConnection([False] * 6)
	database._validate_runtime_role(connection)
	assert connection.rolled_back is True


def test_production_rejects_and_closes_privileged_connection(monkeypatch, production_environment):
	connection = RoleConnection([True] * 6)
	monkeypatch.setattr(database, "_verify_session", lambda *_: None)
	monkeypatch.setattr(database.psycopg2, "connect", lambda **kwargs: connection)
	options = {}
	monkeypatch.setattr(database, "create_engine", lambda url, **kwargs: options.update(kwargs))
	database._create_engine(lambda: {
		"username": "test", "password": "test", "host": "database.example.com", "port": 5432, "dbname": "operations",
	}, runtime=True)
	with pytest.raises(RuntimeError, match="administration privileges"):
		options["creator"]()
	assert connection.closed is True


@pytest.mark.parametrize("setting", ["DB_HOST", "DB_PORT", "DB_NAME", "DB_SCHEMA", "DB_MIGRATION_USER", "DB_RUNTIME_USER", "DB_SSLMODE"])
def test_runner_fails_closed_before_connecting_to_unreviewed_target(production_environment, monkeypatch, setting):
	creds = {"host": "database.example.com", "port": 5432, "dbname": "operations", "username": "owner"}
	monkeypatch.setenv("DB_MIGRATION_USER", "owner")
	database._verify_target(creds, runtime=False)
	monkeypatch.setenv(setting, "owner" if setting == "DB_RUNTIME_USER" else "")
	with pytest.raises(RuntimeError):
		database._verify_target(creds, runtime=False)


def test_migration_rejects_an_alias_of_runtime_credentials(production_environment, monkeypatch):
	creds = {"host": "database.example.com", "port": 5432, "dbname": "operations", "username": "test"}
	monkeypatch.setenv("DB_MIGRATION_USER", "owner")
	database._verify_target(creds, runtime=True)
	with pytest.raises(RuntimeError, match="approved target"):
		database._verify_target(creds, runtime=False)
