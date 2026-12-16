import json
from types import SimpleNamespace

import pytest
import requests
from requests.adapters import HTTPAdapter

from qb_transport import QB_MINOR_VERSION, TimeoutAuthClient, TimeoutQuickBooks, quickbooks_http_timeout


def _response(payload):
	response = requests.Response()
	response.status_code = 200
	response._content = json.dumps(payload).encode("utf-8")
	return response


def test_oauth_discovery_exchange_refresh_and_revoke_use_bounded_timeouts(monkeypatch):
	monkeypatch.setenv("QB_HTTP_CONNECT_TIMEOUT_SECONDS", "2")
	monkeypatch.setenv("QB_HTTP_READ_TIMEOUT_SECONDS", "8")
	calls = []
	discovery = {
		"authorization_endpoint": "https://example.test/authorize",
		"token_endpoint": "https://example.test/token",
		"revocation_endpoint": "https://example.test/revoke",
		"issuer": "https://example.test",
		"jwks_uri": "https://example.test/keys",
		"userinfo_endpoint": "https://example.test/user",
	}

	def request(_session, method, url, **kwargs):
		calls.append((method, url, kwargs["timeout"]))
		if method.upper() == "GET":
			return _response(discovery)
		return _response({"access_token": "test-access", "refresh_token": "test-refresh"})

	monkeypatch.setattr(requests.Session, "request", request)
	client = TimeoutAuthClient("test-id", "test-secret", "https://example.test/callback", "sandbox")
	client.get_bearer_token("test-code", realm_id="test-realm")
	client.refresh(refresh_token="test-refresh")
	client.revoke(token="test-refresh")
	assert len(calls) == 4
	assert calls[0][0].upper() == "GET"
	assert all(timeout == (2.0, 8.0) for _, _, timeout in calls)


def test_quickbooks_api_transport_bounds_requests_with_sdk_default_timeout(monkeypatch):
	monkeypatch.setenv("QB_HTTP_CONNECT_TIMEOUT_SECONDS", "1.5")
	monkeypatch.setenv("QB_HTTP_READ_TIMEOUT_SECONDS", "7")
	captured = []

	def send(_adapter, prepared_request, **kwargs):
		captured.append((prepared_request, kwargs["timeout"]))
		return _response({"QueryResponse": {"Item": []}})

	monkeypatch.setattr(HTTPAdapter, "send", send)
	client = TimeoutQuickBooks(
		minorversion=QB_MINOR_VERSION,
		auth_client=SimpleNamespace(
			client_id="test-id",
			environment="sandbox",
			access_token="test-access",
			refresh_token="test-refresh",
		),
		refresh_token="test-refresh",
		company_id="test-realm",
	)
	client.process_request("GET", "https://example.test/company/test-realm/query", headers={})
	assert len(captured) == 1
	assert captured[0][1] == (1.5, 7.0)
	assert captured[0][0].headers["Authorization"] == "Bearer test-access"


@pytest.mark.parametrize("value", ["0", "-1", "nan", "inf", "61", "invalid"])
def test_invalid_timeouts_fail_before_network(monkeypatch, value):
	monkeypatch.setenv("QB_HTTP_READ_TIMEOUT_SECONDS", value)
	with pytest.raises(ValueError):
		quickbooks_http_timeout()
