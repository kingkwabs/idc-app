import re

COMPLETED_TRANSACTION_STATUS = "loans-cleared"
CANCELLED_TRANSACTION_STATUS = "cancelled"
TERMINAL_TRANSACTION_STATUSES = (
	COMPLETED_TRANSACTION_STATUS,
	CANCELLED_TRANSACTION_STATUS,
)


def shipment_locked(status: str | None) -> bool:
	"""Recognize active holds and cancellations without reclassifying the saved stage."""
	stage = (status or "").strip().lower()
	if stage in {"hold released", "hold lifted", "off hold", "no longer on hold"}:
		return False
	return bool(re.search(r"\b(?:hold|cancel|cancelled|canceled|cancellation)\b", stage))
