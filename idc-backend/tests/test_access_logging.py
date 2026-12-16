from datetime import timedelta
from pathlib import Path
from shlex import split
from types import SimpleNamespace

from gunicorn.config import Config
from gunicorn.glogging import Logger


def test_access_log_omits_oauth_parameters_and_referrer():
	blueprint = (Path(__file__).resolve().parents[2] / "render.yaml").read_text()
	command = split(blueprint.split("startCommand: ")[1].splitlines()[0])
	assert "--config" not in command
	assert "preDeployCommand:" not in blueprint
	assert 'key: DB_USE_CLUSTER_MASTER_SECRET\n        value: "false"' in blueprint
	log_format = command[command.index("--access-logformat") + 1]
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
	line = log_format % logger.atoms(response, request, environment, timedelta(milliseconds=1))
	assert "GET /quickbooks/callback HTTP/1.1" in line
	for secret in ("dummy-code", "dummy-state", "dummy-realm", "dummy-referrer-secret"):
		assert secret not in line
