"""One bounded readiness request per worker, including cold connection setup."""

import logging
from threading import Lock, Thread
from time import monotonic

from sqlalchemy import text

from database import db_session


_RESPONSE_BUDGET = 2.0
_probe_slot = Lock()


def _check_schema() -> None:
	with db_session() as session:
		postgres = session.get_bind().dialect.name == "postgresql"
		if postgres:
			session.execute(text("SET TRANSACTION READ ONLY"))
			session.execute(text("SET LOCAL lock_timeout = '250ms'"))
			session.execute(text("SET LOCAL statement_timeout = '1s'"))
		# Read no business data. An unmigrated backend must never pass readiness.
		session.execute(text("""
			SELECT a.source, a.actor_employee_id, a.actor_name, b.key_hash, b.attempts, b.expires_at
			FROM activity_logs a, rate_limit_buckets b WHERE false
		"""))
		if postgres:
			ready = session.scalar(text("""
				SELECT has_table_privilege('activity_logs', 'INSERT')
					AND has_sequence_privilege(pg_get_serial_sequence('activity_logs', 'id'), 'USAGE')
					AND has_table_privilege('rate_limit_buckets', 'INSERT')
					AND has_table_privilege('rate_limit_buckets', 'UPDATE')
					AND has_table_privilege('rate_limit_buckets', 'DELETE')
			"""))
			if not ready:
				raise RuntimeError("Required application grants are missing")


def database_ready() -> bool:
	"""Keep the slot until cleanup, even if a slow checkout outlives the request."""
	deadline = monotonic() + _RESPONSE_BUDGET
	if not _probe_slot.acquire(blocking=False):
		return False

	succeeded = False

	def probe():
		nonlocal succeeded
		try:
			_check_schema()
			succeeded = True
		except Exception:
			logging.getLogger(__name__).warning("Database readiness check failed")
		finally:
			_probe_slot.release()

	try:
		worker = Thread(target=probe, name="database-readiness", daemon=True)
		worker.start()
	except Exception:
		_probe_slot.release()
		return False
	worker.join(timeout=max(0, deadline - monotonic()))
	return not worker.is_alive() and succeeded and monotonic() <= deadline
