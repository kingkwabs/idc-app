from datetime import timedelta
from pathlib import Path
from runpy import run_path
from types import SimpleNamespace

from gunicorn.config import Config
from gunicorn.glogging import Logger


def test_access_log_omits_oauth_parameters_and_referrer():
	configuration = run_path(str(Path(__file__).resolve().parents[1] / "gunicorn.conf.py"))
	logger = Logger(Config())
	request = SimpleNamespace(
		headers=[], method="GET", path="/quickbooks/callback",
		query="code=dummy-code&state=dummy-state&realmId=dummy-realm",
		uri="/quickbooks/callback?code=dummy-code&state=dummy-state&realmId=dummy-realm",
		version=(1, 1),
	)
	response = SimpleNamespace(status="302 Found", sent=0, headers=[])
	environment = {
		"REMOTE_ADDR": "127.0.0.1",
		"REQUEST_METHOD": "GET",
		"PATH_INFO": "/quickbooks/callback",
		"QUERY_STRING": request.query,
		"SERVER_PROTOCOL": "HTTP/1.1",
		"RAW_URI": request.uri,
		"HTTP_REFERER": "https://example.com/?state=dummy-referrer-secret",
	}
	line = configuration["access_log_format"] % logger.atoms(response, request, environment, timedelta(milliseconds=1))
	assert "GET /quickbooks/callback HTTP/1.1" in line
	for secret in ("dummy-code", "dummy-state", "dummy-realm", "dummy-referrer-secret"):
		assert secret not in line
