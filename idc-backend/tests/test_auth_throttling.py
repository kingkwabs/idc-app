from datetime import datetime, timedelta

import pytest
from flask import Flask

import database
import rate_limits
import routes_auth
from conftest import csrf_headers, login
from models import Employee, RateLimitBucket


def _login(client, email="missing@idcenergy.co", password="Wrong!Password829", **kwargs):
	return client.post("/auth/login", json={"email": email, "password": password}, **kwargs)


def test_login_ip_limit_blocks_email_spraying_and_untrusted_forwarded_headers(client, monkeypatch):
	monkeypatch.delenv("TRUSTED_PROXY_CIDRS", raising=False)
	monkeypatch.setenv("LOGIN_IP_RATE_LIMIT_ATTEMPTS", "2")
	password_checks = []
	monkeypatch.setattr(routes_auth, "verify_password", lambda *args: password_checks.append(args) or False)

	responses = [
		_login(client, email=f"missing-{index}@idcenergy.co", headers={"X-Forwarded-For": f"198.51.100.{index}"})
		for index in range(3)
	]

	assert [response.status_code for response in responses] == [401, 401, 429]
	assert responses[-1].get_json() == {"error": "invalid_credentials"}
	assert int(responses[-1].headers["Retry-After"]) > 0
	assert len(password_checks) == 2


def test_login_account_limit_is_independent_of_client_ip_and_email_case(client, monkeypatch):
	monkeypatch.setenv("LOGIN_RATE_LIMIT_ATTEMPTS", "2")
	responses = [
		_login(client, email=email, environ_overrides={"REMOTE_ADDR": f"198.51.100.{index}"})
		for index, email in enumerate(["Missing@idcenergy.co", " MISSING@IDCENERGY.CO ", "missing@idcenergy.co"])
	]
	assert [response.status_code for response in responses] == [401, 401, 429]


def test_login_limit_is_shared_between_application_instances_and_persists_on_failure(client, monkeypatch):
	monkeypatch.setenv("LOGIN_RATE_LIMIT_ATTEMPTS", "1")
	other_app = Flask("separate-auth-instance")
	other_app.register_blueprint(routes_auth.bp)
	other_app.config["TESTING"] = True

	assert _login(client).status_code == 401
	assert _login(other_app.test_client()).status_code == 429
	with database.db_session() as session:
		assert session.query(RateLimitBucket).count() == 2


def test_successful_login_does_not_reset_the_shared_attempt_budget(client, app, monkeypatch):
	monkeypatch.setenv("LOGIN_RATE_LIMIT_ATTEMPTS", "2")
	assert login(client).status_code == 200
	assert login(app.test_client()).status_code == 200
	assert login(app.test_client()).status_code == 429


def test_login_limit_expires_without_waiting_for_a_process_restart(client, monkeypatch):
	monkeypatch.setenv("LOGIN_RATE_LIMIT_ATTEMPTS", "1")
	monkeypatch.setenv("LOGIN_RATE_LIMIT_WINDOW_SECONDS", "5")
	started_at = datetime(2026, 12, 15, 12, 0, 0)
	monkeypatch.setattr(rate_limits, "_now", lambda: started_at)
	assert _login(client).status_code == 401
	blocked = _login(client)
	assert blocked.status_code == 429
	assert blocked.headers["Retry-After"] == "5"

	monkeypatch.setattr(rate_limits, "_now", lambda: started_at + timedelta(seconds=6))
	assert _login(client).status_code == 401


@pytest.mark.parametrize("payload", [
	None,
	[],
	{"email": ["admin@idcenergy.co"], "password": "Wrong!Password829"},
	{"email": "admin@idcenergy.co", "password": {"value": "Wrong!Password829"}},
	{"email": "x" * 255, "password": "Wrong!Password829"},
	{"email": "admin@idcenergy.co", "password": "x" * 129},
])
def test_invalid_login_credentials_are_rejected_before_password_hashing(client, monkeypatch, payload):
	def unexpected_password_check(*args):
		raise AssertionError("Invalid credentials must not reach password verification")
	monkeypatch.setattr(routes_auth, "verify_password", unexpected_password_check)
	response = client.post("/auth/login", json=payload)
	assert response.status_code == 401
	assert response.get_json() == {"error": "invalid_credentials"}


def test_email_and_password_reauthentication_share_one_account_budget(client, monkeypatch):
	assert login(client).status_code == 200
	monkeypatch.setenv("REAUTH_RATE_LIMIT_ATTEMPTS", "2")
	password_checks = []
	monkeypatch.setattr(routes_auth, "verify_password", lambda *args: password_checks.append(args) or False)
	assert client.put(
		"/auth/me", headers=csrf_headers(client),
		json={"email": "replacement@idcenergy.co", "current_password": "Wrong!Password829"},
	).status_code == 400
	assert client.post(
		"/auth/change-password", headers=csrf_headers(client),
		json={"current_password": "Wrong!Password829", "new_password": "Replacement!Password829"},
	).status_code == 400
	blocked = client.put(
		"/auth/me", headers=csrf_headers(client),
		json={"email": "another@idcenergy.co", "current_password": "Wrong!Password829"},
	)
	assert blocked.status_code == 429
	assert blocked.get_json() == {"error": "reauthentication_rate_limited"}
	assert int(blocked.headers["Retry-After"]) > 0
	assert len(password_checks) == 2
	with database.db_session() as session:
		assert session.query(Employee).one().email == "admin@idcenergy.co"


def test_successful_email_change_does_not_reset_reauthentication_identity(client, monkeypatch):
	assert login(client).status_code == 200
	monkeypatch.setenv("REAUTH_RATE_LIMIT_ATTEMPTS", "1")
	assert client.put(
		"/auth/me", headers=csrf_headers(client),
		json={"email": "replacement@idcenergy.co", "current_password": "CorrectHorse!Battery9"},
	).status_code == 200
	assert client.post(
		"/auth/change-password", headers=csrf_headers(client),
		json={"current_password": "CorrectHorse!Battery9", "new_password": "Replacement!Password829"},
	).status_code == 429


def test_login_and_reauthentication_share_the_ip_abuse_budget(client, monkeypatch):
	monkeypatch.setenv("LOGIN_IP_RATE_LIMIT_ATTEMPTS", "2")
	assert login(client).status_code == 200
	assert client.post(
		"/auth/change-password", headers=csrf_headers(client),
		json={"current_password": "Wrong!Password829", "new_password": "Replacement!Password829"},
	).status_code == 400
	assert _login(client).status_code == 429


def test_name_only_profile_updates_do_not_consume_reauthentication_budget(client, monkeypatch):
	assert login(client).status_code == 200
	monkeypatch.setenv("REAUTH_RATE_LIMIT_ATTEMPTS", "1")
	for name in ("Name One", "Name Two"):
		assert client.put("/auth/me", headers=csrf_headers(client), json={"name": name}).status_code == 200
	assert client.post(
		"/auth/change-password", headers=csrf_headers(client),
		json={"current_password": "CorrectHorse!Battery9", "new_password": "Replacement!Password829"},
	).status_code == 200
