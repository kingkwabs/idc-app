"""Create attributed transaction events separately from employee-authored notes."""

from flask import g

from models import ActivityLog


SERVER_EVENT_ACTIONS = frozenset({
	"transaction-created",
	"transaction-updated",
	"status-updated",
	"supplier-linked",
	"supplier-created-and-linked",
	"document-uploaded",
	"document-deleted",
	"supplier-quote-added",
	"cost-added",
	"cost-updated",
	"cost-deleted",
	"refs-updated",
	"shipment-confirmed",
	"shipment-updated",
	"invoice-created",
})


def _record(session, transaction_id: int, action: str, details: str | None, source: str, actor=None):
	if actor is None:
		actor = getattr(g, "current_user", None)
	if not actor or not actor.get("id"):
		raise ValueError("Transaction activity requires an authenticated actor")
	event = ActivityLog(
		transaction_id=transaction_id,
		action=action,
		details=details,
		source=source,
		actor_employee_id=actor["id"],
		actor_name=actor.get("name"),
	)
	session.add(event)
	return event


def record_transaction_event(session, transaction_id: int, action: str, details: str | None = None, *, actor=None):
	"""Record a server-selected event in the same transaction as its mutation."""
	if action not in SERVER_EVENT_ACTIONS:
		raise ValueError("Unknown server transaction event")
	return _record(session, transaction_id, action, details, "server", actor)


def record_user_note(session, transaction_id: int, details: str):
	"""A note can never select an event type, actor, or provenance."""
	return _record(session, transaction_id, "user-note", details, "user_note")
