"""Read a single management snapshot without exposing the underlying records."""

from datetime import datetime, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from client_currency import quote_currency
from models import (
	AssociatedCost, Client, Document, ShipmentInfo, Supplier, SupplierQuote,
	Transaction, TransactionSupplierLink,
)

EASTERN = ZoneInfo("America/New_York")


def _start_snapshot(session: Session) -> None:
	# The collections are read separately to avoid a quotes x costs x suppliers join.
	# Keep all reads on the same snapshot without changing the pool's isolation level.
	connection = session.connection()
	if connection.dialect.name == "postgresql":
		connection.exec_driver_sql("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
	elif connection.dialect.name == "sqlite" and not connection.connection.driver_connection.in_transaction:
		# SQLite's legacy transaction mode does not issue BEGIN for SELECT statements.
		connection.exec_driver_sql("BEGIN")


def _summary(session: Session, transaction_id: int):
	document_count = (
		select(func.count(Document.id))
		.where(Document.transaction_id == Transaction.id, func.length(Document.content) > 0)
		.scalar_subquery()
	)
	statement = (
		select(
			Transaction.id, Client.name.label("client_name"), Transaction.item_description,
			Transaction.status, Transaction.rfq_number, Transaction.date_received,
			Transaction.client_po_number, Transaction.supplier_po_number,
			ShipmentInfo.lead_time_days, ShipmentInfo.tracking_number,
			ShipmentInfo.shipped_date, ShipmentInfo.eta_date,
			document_count.label("document_count"),
			Transaction.client_quote_amount, Transaction.client_quote_currency,
			Transaction.client_po_amount, Transaction.supplier_po_amount,
			func.coalesce(Transaction.quickbooks_invoice_id.regexp_match(r"\S"), False).label("has_invoice_id"),
			Transaction.quickbooks_invoice_number, Transaction.quickbooks_invoice_status,
			Transaction.invoiced_at,
		)
		.join(Client, Transaction.client_id == Client.id)
		.outerjoin(ShipmentInfo, ShipmentInfo.transaction_id == Transaction.id)
		.where(Transaction.id == transaction_id)
		.order_by(ShipmentInfo.id.desc())
		.limit(1)
	)
	return session.execute(statement).mappings().one_or_none()


def build_transaction_report(session: Session, transaction_id: int) -> dict | None:
	"""Use a fresh session so the first statement can establish the read snapshot."""
	_start_snapshot(session)
	row = _summary(session, transaction_id)
	if row is None:
		return None

	report = dict(row)
	report["generated_at"] = datetime.now(EASTERN).isoformat()
	for field in ("date_received", "shipped_date", "eta_date"):
		if report[field] is not None:
			report[field] = report[field].isoformat()
	if row.invoiced_at is not None:
		# QuickBooks persists naive UTC timestamps. Calendar-only dates above must never shift.
		invoiced_at = row.invoiced_at
		if invoiced_at.tzinfo is None:
			invoiced_at = invoiced_at.replace(tzinfo=timezone.utc)
		report["invoiced_at"] = invoiced_at.astimezone(EASTERN).isoformat()

	report["suppliers"] = session.scalars(
		select(Supplier.name)
		.join(TransactionSupplierLink, TransactionSupplierLink.supplier_id == Supplier.id)
		.where(TransactionSupplierLink.transaction_id == transaction_id)
		.order_by(Supplier.name)
	).all()
	quotes = session.execute(
		select(
			Supplier.name.label("supplier_name"), SupplierQuote.amount,
			SupplierQuote.currency, SupplierQuote.lead_time_days,
		)
		.join(Supplier, Supplier.id == SupplierQuote.supplier_id)
		.where(SupplierQuote.transaction_id == transaction_id)
		.order_by(SupplierQuote.created_at.desc(), SupplierQuote.id.desc())
	).mappings()
	report["quotes"] = [dict(quote, amount=float(quote.amount)) for quote in quotes]
	costs = session.execute(
		select(AssociatedCost.description, AssociatedCost.amount, AssociatedCost.status)
		.where(AssociatedCost.transaction_id == transaction_id)
		.order_by(AssociatedCost.created_at.desc(), AssociatedCost.id.desc())
	).mappings().all()
	report["costs"] = [dict(cost, amount=float(cost.amount)) for cost in costs]

	# Only the quote carries a currency. A non-USD quote leaves the client PO ambiguous.
	currency = quote_currency(row.client_quote_currency)
	report["client_quote_currency"] = currency
	total = sum((cost.amount for cost in costs), Decimal(0))
	report["associated_costs_total"] = float(total)
	report["estimated_margin"] = None
	if currency == "USD" and row.client_po_amount is not None and row.supplier_po_amount is not None:
		report["estimated_margin"] = float(row.client_po_amount - row.supplier_po_amount - total)
	for field in ("client_quote_amount", "client_po_amount", "supplier_po_amount"):
		if report[field] is not None:
			report[field] = float(report[field])
	return report
