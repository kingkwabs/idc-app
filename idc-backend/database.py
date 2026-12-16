import json
import os
from contextlib import contextmanager
from typing import Callable, Generator, Optional

import boto3
import psycopg2
from botocore.exceptions import ClientError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, Session

_engine = None
_SessionLocal: Optional[sessionmaker] = None


def _env_int(name: str, default: int) -> int:
	value = os.getenv(name)
	if value is None:
		return default
	try:
		return int(value)
	except ValueError as exc:
		raise RuntimeError(f"{name} must be an integer") from exc


def _secret_name() -> str:
	return os.getenv("DB_SECRET_NAME", "app/transactions-db-config")


def _region_name() -> str:
	return os.getenv("AWS_REGION", "eu-north-1")


def _secret_json(client, secret_id: str) -> dict:
	"""Fetch and parse a JSON secret from AWS Secrets Manager."""
	secret_value = client.get_secret_value(SecretId=secret_id)
	data_raw = secret_value.get("SecretString")
	if not data_raw:
		raise RuntimeError("Database secret has no SecretString")
	try:
		data = json.loads(data_raw)
	except (json.JSONDecodeError, TypeError) as exc:
		raise RuntimeError("Database secret is not valid JSON") from exc
	if not isinstance(data, dict):
		raise RuntimeError("Database secret must contain a JSON object")
	return data


def _credential_secret_ref(data: dict) -> Optional[str]:
	"""Return a referenced credential secret name/ARN from an app config secret."""
	if data.get("rds_master_secret_arn") or data.get("rds_master_secret_name"):
		raise RuntimeError("Master credential references are not supported; configure an application credential secret")
	for key in (
		"db_credentials_secret_arn",
		"db_credentials_secret_name",
		"db_secret_arn",
		"db_secret_name",
		"secret_arn",
		"secret_name",
	):
		value = data.get(key)
		if value:
			return value
	return None


def _resolve_cluster(session) -> dict:
	"""Resolve connection metadata, never database credentials."""
	cluster_arn = os.getenv("DB_CLUSTER_ARN") or os.getenv("DB_CLUSTER_ID")
	if not cluster_arn:
		return {}
	rds = session.client("rds", region_name=_region_name())
	identifier = cluster_arn.split(":cluster:")[-1] if ":cluster:" in cluster_arn else cluster_arn
	resp = rds.describe_db_clusters(DBClusterIdentifier=identifier)
	clusters = resp.get("DBClusters") or []
	if not clusters:
		raise RuntimeError("Configured RDS cluster was not found")
	return clusters[0]


def _get_db_credentials(secret_name: Optional[str] = None) -> dict:
	"""Resolve only the explicitly configured credential secret, including rotation."""
	if os.getenv("DB_USE_CLUSTER_MASTER_SECRET", "false").lower() in {"1", "true", "yes"}:
		raise RuntimeError("DB_USE_CLUSTER_MASTER_SECRET is no longer supported; configure an application credential secret")
	session = boto3.session.Session()
	client = session.client(service_name="secretsmanager", region_name=_region_name())
	try:
		secret_name = secret_name or _secret_name()
		data = _secret_json(client, secret_name)
		loaded_secret_ids = {secret_name}

		# A stable app config secret may point to the actual rotating credential secret.
		credential_ref = _credential_secret_ref(data)
		if credential_ref and credential_ref not in loaded_secret_ids:
			credential_data = _secret_json(client, credential_ref)
			data = {**data, **credential_data}
			loaded_secret_ids.add(credential_ref)

		# Normalize common RDS secret shapes
		username = data.get("username") or data.get("user") or data.get("dbUser")
		password = data.get("password") or data.get("pwd")
		host = data.get("host") or data.get("hostname") or data.get("address")
		port = data.get("port")
		dbname = data.get("dbname") or data.get("database") or data.get("dbName")

		# A rotating application secret may omit connection metadata.
		if not host:
			host = os.getenv("DB_HOST")
		if not port:
			port_env = os.getenv("DB_PORT")
			port = port_env if port_env else None
		if not dbname:
			dbname = os.getenv("DB_NAME")

		if (not host or not port or not dbname):
			cluster = _resolve_cluster(session)
			if cluster:
				host = host or cluster.get("Endpoint")
				port = port or cluster.get("Port")
				dbname = dbname or cluster.get("DatabaseName")

		missing_fields = [
			name
			for name, value in (
				("username", username),
				("password", password),
				("host", host),
				("port", port),
				("dbname", dbname),
			)
			if not value
		]
		if missing_fields:
			raise RuntimeError(
				"Database configuration is missing required fields: "
				+ ", ".join(missing_fields)
			)

		try:
			port_number = int(port)
		except (TypeError, ValueError) as exc:
			raise RuntimeError("Database port must be an integer") from exc
		if not 1 <= port_number <= 65535:
			raise RuntimeError("Database port must be between 1 and 65535")

		return {
			"username": username,
			"password": password,
			"host": host,
			"port": port_number,
			"dbname": dbname,
		}
	except ClientError as exc:
		code = (exc.response.get("Error") or {}).get("Code", "AWS error")
		raise RuntimeError(
			f"Unable to resolve database credentials from AWS ({code})"
		) from exc


def _validate_runtime_role(connection) -> None:
	"""Fail closed when production credentials have database administration powers."""
	with connection.cursor() as cursor:
		cursor.execute("""
			WITH identities AS (
				SELECT oid FROM pg_catalog.pg_roles
				WHERE rolname IN (session_user, current_user)
			), application_schema AS (
				SELECT oid FROM pg_catalog.pg_namespace
				WHERE nspname = ANY(pg_catalog.current_schemas(false))
			)
			SELECT
				NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = session_user)
					OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user),
				NOT EXISTS (SELECT 1 FROM application_schema),
				EXISTS (
					SELECT 1 FROM identities actor CROSS JOIN pg_catalog.pg_roles privileged
					WHERE pg_catalog.pg_has_role(actor.oid, privileged.oid, 'MEMBER')
					AND (
						privileged.rolsuper OR privileged.rolcreatedb OR privileged.rolcreaterole
						OR privileged.rolreplication OR privileged.rolbypassrls
						OR privileged.rolname IN (
							'rds_superuser', 'rdsadmin', 'pg_read_server_files',
							'pg_write_server_files', 'pg_execute_server_program'
						)
					)
				),
				EXISTS (
					SELECT 1 FROM identities actor
					WHERE pg_catalog.has_database_privilege(actor.oid, pg_catalog.current_database(), 'CREATE')
				),
				EXISTS (
					SELECT 1 FROM identities actor CROSS JOIN application_schema app
					WHERE pg_catalog.has_schema_privilege(actor.oid, app.oid, 'CREATE')
				),
				EXISTS (
					SELECT 1 FROM identities actor CROSS JOIN pg_catalog.pg_class object
					JOIN application_schema app ON app.oid = object.relnamespace
					WHERE pg_catalog.pg_has_role(actor.oid, object.relowner, 'MEMBER')
				)
		""")
		privileges = cursor.fetchone()
	if not privileges or any(privileges):
		raise RuntimeError("The API database role must not have database administration privileges")
	connection.rollback()


def _verify_target(credentials: dict, *, runtime: bool) -> None:
	"""Pin both isolated identities to the reviewed writer without sharing secrets."""
	login = os.getenv("DB_RUNTIME_USER")
	expected = login if runtime else os.getenv("DB_MIGRATION_USER")
	if not login or not expected or (not runtime and login == expected):
		raise RuntimeError("Separate database identities are required")
	if not os.getenv("DB_SCHEMA") or any(
		not os.getenv(setting) or os.getenv(setting) != str(credentials.get(field))
		for setting, field in (("DB_HOST", "host"), ("DB_PORT", "port"), ("DB_NAME", "dbname"))
	) or expected != credentials["username"]:
		raise RuntimeError("Database credentials do not match the approved target or login")
	if os.getenv("DB_SSLMODE") != "verify-full":
		raise RuntimeError("DB_SSLMODE=verify-full is required for this connection")


def _verify_session(connection, credentials: dict) -> None:
	with connection.cursor() as cursor:
		cursor.execute("""
			SELECT current_database(), session_user, current_user, current_schemas(false),
				pg_catalog.pg_is_in_recovery()
		""")
		expected = credentials["username"]
		if cursor.fetchone() != (credentials["dbname"], expected, expected, [os.environ["DB_SCHEMA"]], False):
			raise RuntimeError("Unexpected database, identity, schema search path or read replica")
	connection.rollback()


def _create_engine(credential_provider: Callable[[], dict], *, runtime: bool):

	def connect_with_current_secret():
		creds = credential_provider()
		verify_target = not runtime or os.getenv("RENDER") or os.getenv("APP_ENV", "").lower() == "production"
		if verify_target:
			_verify_target(creds, runtime=runtime)
		sslmode = os.getenv("DB_SSLMODE", "require" if os.getenv("RENDER") else "prefer")
		connect_kwargs = {
			"user": creds["username"],
			"password": creds["password"],
			"host": creds["host"],
			"port": creds["port"],
			"dbname": creds["dbname"],
			"connect_timeout": _env_int("DB_CONNECT_TIMEOUT_SECONDS", 10),
			"options": f"-c statement_timeout={_env_int('DB_STATEMENT_TIMEOUT_MS', 30000)}",
			"application_name": os.getenv("DB_APPLICATION_NAME", "idc-backend"),
			"sslmode": sslmode,
		}
		sslrootcert = os.getenv("DB_SSLROOTCERT")
		if sslrootcert:
			connect_kwargs["sslrootcert"] = sslrootcert
		if sslmode in {"verify-ca", "verify-full"} and not sslrootcert:
			raise RuntimeError("DB_SSLROOTCERT is required when DB_SSLMODE verifies certificates")
		connection = psycopg2.connect(**connect_kwargs)
		if verify_target:
			try:
				_verify_session(connection, creds)
				if runtime:
					_validate_runtime_role(connection)
			except Exception:
				connection.close()
				raise
		return connection

	return create_engine(
		"postgresql+psycopg2://",
		creator=connect_with_current_secret,
		pool_pre_ping=True,
		pool_size=_env_int("DB_POOL_SIZE", 5),
		max_overflow=_env_int("DB_MAX_OVERFLOW", 5),
		pool_recycle=_env_int("DB_POOL_RECYCLE_SECONDS", 300),
		pool_timeout=_env_int("DB_POOL_TIMEOUT_SECONDS", 15),
		pool_use_lifo=True,
	)


def get_engine():
	"""Return the runtime engine; each new connection reads current app credentials."""
	global _engine, _SessionLocal
	if _engine is not None:
		return _engine
	_engine = _create_engine(_get_db_credentials, runtime=True)
	_SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=_engine)
	return _engine


def get_migration_engine():
	"""Use an explicit migration identity, separately from the web service's identity."""
	secret_name = os.getenv("DB_MIGRATION_SECRET_NAME", "").strip()
	if not secret_name or secret_name == _secret_name():
		raise RuntimeError("DB_MIGRATION_SECRET_NAME must identify a separate migration credential secret")
	return _create_engine(lambda: _get_db_credentials(secret_name), runtime=False)


def reset_engine() -> None:
	"""Dispose cached connections so the next request rebuilds the pool."""
	global _engine, _SessionLocal
	if _engine is not None:
		_engine.dispose()
	_engine = None
	_SessionLocal = None


def get_sessionmaker() -> sessionmaker:
	global _SessionLocal
	if _SessionLocal is None:
		get_engine()
	if _SessionLocal is None:
		raise RuntimeError("Database session factory was not initialized")
	return _SessionLocal


@contextmanager
def db_session() -> Generator[Session, None, None]:
	"""Provide a transactional scope around a series of operations."""
	SessionLocal = get_sessionmaker()
	session: Session = SessionLocal()
	try:
		yield session
		session.commit()
	except Exception:
		session.rollback()
		raise
	finally:
		session.close()
