"""Database document capacity policy; one boundary to replace if storage moves."""

import os

from sqlalchemy import func, select

from models import Document


# Stable application namespace shared by every process writing document content.
_DOCUMENT_STORAGE_LOCK_ID = 0x494443444F4353


def document_capacity_error(session, transaction_id: int, incoming_bytes: int) -> str | None:
	"""Check capacity under the caller's parent row lock and a store-wide lock.

	The PostgreSQL lock survives until commit/rollback, so another upload cannot
	pass the same global check before this upload's content becomes visible.
	SQLite local tests serialize writes instead. Counts include metadata records;
	byte totals use the content itself because legacy size metadata may be missing.
	"""
	if session.get_bind().dialect.name == "postgresql":
		session.execute(select(func.pg_advisory_xact_lock(_DOCUMENT_STORAGE_LOCK_ID)))

	content_bytes = func.coalesce(func.length(Document.content), 0)
	document_count, transaction_bytes = session.execute(
		select(func.count(Document.id), func.coalesce(func.sum(content_bytes), 0))
		.where(Document.transaction_id == transaction_id)
	).one()
	if document_count >= int(os.getenv("MAX_DOCUMENTS_PER_TRANSACTION", "100")):
		return "transaction_document_limit_reached"
	if transaction_bytes + incoming_bytes > int(os.getenv("MAX_TRANSACTION_DOCUMENT_BYTES", str(128 * 1024 * 1024))):
		return "transaction_document_storage_limit_reached"

	stored_bytes = session.scalar(select(func.coalesce(func.sum(content_bytes), 0))) or 0
	if stored_bytes + incoming_bytes > int(os.getenv("MAX_DOCUMENT_STORAGE_BYTES", str(1024 * 1024 * 1024))):
		return "document_storage_limit_reached"
	return None
