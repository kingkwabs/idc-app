import sys
from unittest.mock import MagicMock

import pytest

import test_quickbooks as smoke


@pytest.fixture
def local_smoke(monkeypatch):
	monkeypatch.setenv("QB_ENVIRONMENT", "sandbox")
	monkeypatch.setenv("QB_ALLOW_SANDBOX_SMOKE", "true")
	monkeypatch.setenv("QB_SMOKE_LOCAL_PORT", "5444")
	for name in ("RENDER", "APP_ENV", "DB_MIGRATION_SECRET_NAME", "PGSERVICE", "PGHOSTADDR"):
		monkeypatch.delenv(name, raising=False)
	factory = MagicMock()
	monkeypatch.setattr(smoke, "create_engine", factory)
	monkeypatch.setattr(smoke, "Session", MagicMock())
	return factory


@pytest.mark.parametrize("key,value", [
	("APP_ENV", "production"), ("RENDER", "true"), ("QB_ENVIRONMENT", "production"),
	("QB_ALLOW_SANDBOX_SMOKE", "false"), ("DB_MIGRATION_SECRET_NAME", "fixture"),
	("PGHOSTADDR", "192.0.2.1"), ("PGSERVICE", "other"), ("QB_SMOKE_LOCAL_PORT", "5432/other"),
])
def test_unsafe_smoke_configuration_never_connects(local_smoke, monkeypatch, key, value):
	monkeypatch.setenv(key, value)
	with pytest.raises((RuntimeError, ValueError)), smoke.db_session():
		pytest.fail("Session must not open")
	local_smoke.assert_not_called()


def test_smoke_uses_only_a_fixed_local_database_without_schema_creation(local_smoke):
	with smoke.db_session():
		pass
	local_smoke.assert_called_once_with("postgresql+psycopg2://idc_smoke@127.0.0.1:5444/idc_qb_sandbox")
	assert [call[0] for call in local_smoke.return_value.mock_calls] == ["dispose"]


@pytest.mark.parametrize("command", ["test-invoice", "test-customer"])
def test_smoke_rejects_implicit_target_before_connecting(local_smoke, command, monkeypatch):
	monkeypatch.setattr(sys, "argv", ["test_quickbooks.py", command])
	with pytest.raises(SystemExit) as error:
		smoke.main()
	assert error.value.code == 2
	local_smoke.assert_not_called()
