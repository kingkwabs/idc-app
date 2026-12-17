"""A non-USD quote does not establish the currency of a separately entered client PO."""

from sqlalchemy import case, func

from models import Transaction


def quote_currency(value: str | None) -> str:
	# The existing USD editor leaves this column unset. Treat malformed imports separately.
	if not value:
		return "USD"
	code = value.strip().upper()
	return code if len(code) == 3 and code.isascii() and code.isalpha() else "UNCONFIRMED"


def client_value_is_usd():
	"""SQL equivalent of quote_currency(...) == "USD" for the register and totals."""
	code = func.coalesce(func.nullif(Transaction.client_quote_currency, ""), "USD")
	return func.upper(func.trim(code, " \t\r\n\f\v")) == "USD"


def usd_value_metrics():
	"""Keep the dashboard and the client register on the same USD subtotal."""
	value = func.coalesce(Transaction.client_po_amount, Transaction.client_quote_amount)
	is_usd = client_value_is_usd()
	return (
		func.coalesce(func.sum(case((is_usd, value))), 0).label("total_revenue"),
		func.count(case((~is_usd, value))).label("excluded_currency_count"),
	)
