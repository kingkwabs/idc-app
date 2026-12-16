from datetime import date

from flask import Blueprint, g, request, jsonify
from sqlalchemy import select, delete, func, extract, or_
from database import db_session
from models import (
	ActivityLog,
	AssociatedCost,
	Client,
	Document,
	QuickBooksInvoiceAttempt,
	ShipmentInfo,
	SupplierQuote,
	Transaction,
	TransactionSupplierLink,
)
from schemas import TransactionCreate, TransactionOut, TransactionUpdate
from auth_util import require_admin
from activity_service import record_transaction_event
from transaction_report import build_transaction_report
from workflow import TERMINAL_TRANSACTION_STATUSES

bp = Blueprint('transactions', __name__, url_prefix='/api/transactions')
MAX_PAGE_SIZE = 100
QUEUE_SIZE = 6
STATUS = func.coalesce(func.lower(Transaction.status), "rfq-from-client")
CLOSED = STATUS.in_(TERMINAL_TRANSACTION_STATUSES)
SCOPES = {
	"all": Transaction.id.is_not(None),
	"active": ~CLOSED,
	"transit": STATUS == "shipment-clearance-delivery",
	"hold": STATUS == "on-hold",
	"closed": CLOSED,
}
APPROVAL = STATUS == "director-approval"


def _client_filter():
	if "client_id" not in request.args:
		return []
	client_id = request.args.get("client_id", type=int)
	if not client_id or not 0 < client_id <= 2**31 - 1:
		return None
	return [Transaction.client_id == client_id]


def _counts():
	return [func.count().filter(condition).label(key) for key, condition in SCOPES.items()]


def _transaction_payload(transaction: Transaction) -> dict:
	return TransactionOut.model_validate(transaction).model_dump(mode="json")


@bp.post('')
def create_transaction():
	payload = request.get_json() or {}
	data = TransactionCreate(**payload)
	with db_session() as session:
		if session.get(Client, data.client_id) is None:
			return jsonify({"error": "client_not_found"}), 404
		trx = Transaction(
			client_id=data.client_id,
			rfq_number=data.rfq_number,
			date_received=data.date_received,
			item_description=data.item_description,
			client_quote_amount=data.client_quote_amount,
			client_quote_currency=data.client_quote_currency,
		)
		session.add(trx)
		session.flush()  # assign id
		record_transaction_event(session, trx.id, "transaction-created")
		return jsonify(_transaction_payload(trx)), 201


@bp.get('')
def list_transactions():
	try:
		page = int(request.args.get('page', 1))
		size = int(request.args.get('size', 20))
	except (TypeError, ValueError):
		return jsonify({"error": "page_and_size_must_be_integers"}), 400
	if page < 1 or size < 1 or size > MAX_PAGE_SIZE:
		return jsonify({"error": f"page must be positive and size must be between 1 and {MAX_PAGE_SIZE}"}), 400

	scope = request.args.get("scope", "all")
	filters = _client_filter()
	if scope not in SCOPES or filters is None:
		return jsonify({"error": "invalid_transaction_filter"}), 400
	query = request.args.get("q", "").strip().lower()
	client_term = request.args.get("client", "").strip().lower()
	status_term = request.args.get("status", "").strip().lower()
	year_term = request.args.get("year", "").strip().lower()
	sort_key = request.args.get("sort", "date").strip().lower()
	direction = request.args.get("direction", "desc").strip().lower()
	if sort_key not in {"date", "amount", "client"} or direction not in {"asc", "desc"}:
		return jsonify({"error": "invalid_transaction_sort"}), 400

	year_range = None
	if year_term and year_term != "undated":
		try:
			year = int(year_term)
		except ValueError:
			return jsonify({"error": "invalid_transaction_year"}), 400
		if year < 1 or year > 9998:
			return jsonify({"error": "invalid_transaction_year"}), 400
		year_range = (date(year, 1, 1), date(year + 1, 1, 1))

	offset = (page - 1) * size
	with db_session() as session:
		if query:
			filters.append(or_(*[
				func.lower(field).contains(query, autoescape=True)
				for field in (Transaction.item_description, Transaction.rfq_number, Client.name,
					Transaction.client_po_number, Transaction.supplier_po_number)
			]))
		if client_term:
			filters.append(func.lower(Client.name).contains(client_term, autoescape=True))
		if status_term:
			filters.append(STATUS.contains(status_term, autoescape=True))
		if year_term == "undated":
			filters.append(Transaction.date_received.is_(None))
		elif year_range is not None:
			filters.extend([
				Transaction.date_received >= year_range[0],
				Transaction.date_received < year_range[1],
			])

		amount = func.coalesce(Transaction.client_po_amount, Transaction.client_quote_amount, 0)
		sort_column = {
			"date": Transaction.date_received,
			"amount": amount,
			"client": func.lower(Client.name),
		}[sort_key]
		ordered = sort_column.asc().nullslast() if direction == "asc" else sort_column.desc().nullslast()

		stmt = (
			select(Transaction)
			.join(Client, Transaction.client_id == Client.id)
			.where(*filters, SCOPES[scope])
			.order_by(ordered, Transaction.id.asc() if direction == "asc" else Transaction.id.desc())
			.offset(offset)
			.limit(size)
		)
		total_stmt = (
			select(*_counts())
			.join(Client, Transaction.client_id == Client.id)
			.where(*filters)
		)
		items = session.execute(stmt).scalars().all()
		counts = dict(session.execute(total_stmt).mappings().one())
		data = [_transaction_payload(item) for item in items]
		return jsonify({"items": data, "page": page, "size": size, "total": counts[scope], "counts": counts})


@bp.get('/years')
def get_transaction_years():
	year_column = extract("year", Transaction.date_received)
	with db_session() as session:
		rows = session.execute(
			select(
				year_column.label("year"),
				func.count(Transaction.id).label("count"),
			).group_by(year_column)
		).all()

	items = [
		{"year": int(row.year), "count": int(row.count)}
		for row in rows
		if row.year is not None
	]
	items.sort(key=lambda item: item["year"], reverse=True)
	undated_count = sum(int(row.count) for row in rows if row.year is None)
	if undated_count:
		items.append({"year": None, "count": undated_count})
	return jsonify({"items": items, "total": sum(item["count"] for item in items)})


def _upcoming(session, filters, *, shipments):
	"""One row per transaction, even when a shipment has legacy revisions."""
	stmt = select(Transaction.id, Transaction.item_description, Client.name).join(Client)
	if shipments:
		latest = select(func.max(ShipmentInfo.id)).where(
			ShipmentInfo.transaction_id == Transaction.id
		).correlate(Transaction).scalar_subquery()
		stmt = stmt.outerjoin(ShipmentInfo, ShipmentInfo.id == latest)
		due = ShipmentInfo.eta_date
		condition = SCOPES["transit"]
	else:
		due = Transaction.date_received
		condition = APPROVAL
	stmt = stmt.add_columns(due).where(*filters, condition).order_by(
		due.asc().nullslast(), Transaction.id
	).limit(QUEUE_SIZE)
	return [
		{"id": ident, "description": description, "client": client, "date": day.isoformat() if day else None}
		for ident, description, client, day in session.execute(stmt)
	]


@bp.get('/summary')
def get_transactions_summary():
	filters = _client_filter()
	if filters is None:
		return jsonify({"error": "invalid_transaction_filter"}), 400
	currency = func.coalesce(func.nullif(func.upper(func.trim(Transaction.client_quote_currency)), ""), "USD")
	amount = func.coalesce(Transaction.client_po_amount, Transaction.client_quote_amount, 0)
	with db_session() as session:
		row = session.execute(select(
			*_counts(),
			func.count().filter(APPROVAL).label("approvals"),
			func.coalesce(func.sum(amount), 0).label("total_revenue"),
		).where(*filters)).one()
		values = session.execute(select(
			currency, func.sum(amount), func.sum(func.coalesce(Transaction.client_po_amount, 0)),
		).where(*filters, or_(Transaction.client_quote_amount.is_not(None), Transaction.client_po_amount.is_not(None)))
		.group_by(currency).order_by(currency)).all()
		return jsonify({
			"active_count": row.active,
			"total_count": row.all,
			"transit_count": row.transit,
			"approval_count": row.approvals,
			"total_revenue": float(row.total_revenue),
			"value_by_currency": [
				{"currency": code, "amount": float(total), "ordered": float(ordered)}
				for code, total, ordered in values
			],
			"shipments": _upcoming(session, filters, shipments=True),
			"approvals": _upcoming(session, filters, shipments=False),
		})


@bp.get('/<int:trx_id>')
def get_transaction(trx_id: int):
	with db_session() as session:
		obj = session.get(Transaction, trx_id)
		if obj is None:
			return jsonify({"error": "Not found"}), 404
		return jsonify(_transaction_payload(obj))


@bp.get('/<int:trx_id>/report')
def get_transaction_report(trx_id: int):
	with db_session() as session:
		report = build_transaction_report(session, trx_id)
	if report is None:
		return jsonify({"error": "Not found"}), 404
	return jsonify(report)


@bp.patch('/<int:trx_id>')
def update_transaction(trx_id: int):
	payload = request.get_json() or {}
	data = TransactionUpdate(**payload)
	with db_session() as session:
		obj = session.get(Transaction, trx_id)
		if obj is None:
			return jsonify({"error": "Not found"}), 404
		old_status = obj.status
		updates = data.model_dump(exclude_unset=True, exclude={"status_reason"})
		for field, value in updates.items():
			setattr(obj, field, value)
		if "status" in updates and updates["status"] != old_status:
			current_user = getattr(g, "current_user", {}) or {}
			reason = (data.status_reason or "Workflow advanced through the application.").strip()
			details = f"{old_status or 'unset'} -> {updates['status']}; {reason}"
			if current_user.get("name"):
				details += f"; by {current_user['name']}"
			record_transaction_event(session, trx_id, "status-updated", details)
		changed_fields = sorted(set(updates).difference({"status"}))
		if changed_fields:
			record_transaction_event(session, trx_id, "transaction-updated", ", ".join(changed_fields))
		return jsonify(_transaction_payload(obj))


@bp.delete('/<int:trx_id>')
@require_admin
def delete_transaction(current_user, trx_id: int):
	with db_session() as session:
		obj = session.execute(
			select(Transaction).where(Transaction.id == trx_id).with_for_update()
		).scalar_one_or_none()
		if obj is None:
			return jsonify({"error": "Not found"}), 404
		invoice_attempt = session.execute(
			select(QuickBooksInvoiceAttempt)
			.where(QuickBooksInvoiceAttempt.transaction_id == trx_id)
			.with_for_update()
		).scalar_one_or_none()
		protected_attempt = invoice_attempt is not None and (
			invoice_attempt.invoice_id is not None
			or invoice_attempt.status in {"pending", "succeeded", "unknown"}
		)
		if (
			obj.quickbooks_invoice_id
			or obj.invoiced_at
			or obj.quickbooks_invoice_status in {"pending", "succeeded", "unknown"}
			or protected_attempt
		):
			return jsonify({
				"error": "transaction_has_quickbooks_invoice_history",
				"details": "Transactions with pending or recorded QuickBooks invoice history must be retained for reconciliation and audit. Cancel the workflow instead.",
			}), 409
		# Delete related rows first
		session.execute(delete(Document).where(Document.transaction_id == trx_id))
		session.execute(delete(ShipmentInfo).where(ShipmentInfo.transaction_id == trx_id))
		session.execute(delete(ActivityLog).where(ActivityLog.transaction_id == trx_id))
		session.execute(delete(TransactionSupplierLink).where(TransactionSupplierLink.transaction_id == trx_id))
		session.execute(delete(SupplierQuote).where(SupplierQuote.transaction_id == trx_id))
		session.execute(delete(AssociatedCost).where(AssociatedCost.transaction_id == trx_id))
		session.execute(delete(QuickBooksInvoiceAttempt).where(QuickBooksInvoiceAttempt.transaction_id == trx_id))
		# Then delete transaction
		session.delete(obj)
		return ('', 204)
