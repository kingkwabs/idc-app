from decimal import Decimal

from flask import Blueprint, jsonify, request
from pydantic import ValidationError
from sqlalchemy import and_, case, func, not_, select

from database import db_session
from models import Client, Transaction
from schemas import ClientCreate, ClientOut, ClientUpdate
from workflow import COMPLETED_TRANSACTION_STATUS, TERMINAL_TRANSACTION_STATUSES

bp = Blueprint("clients", __name__, url_prefix="/api/clients")


def _validation_error(exc: ValidationError):
	return jsonify({
		"error": "invalid_input",
		"details": [
			{"field": ".".join(str(part) for part in error["loc"]), "message": error["msg"]}
			for error in exc.errors()
		],
	}), 400


@bp.get("")
def list_clients():
	with db_session() as session:
		items = session.execute(select(Client).order_by(Client.name)).scalars().all()
		return jsonify({
			"items": [ClientOut.model_validate(item).model_dump(mode="json") for item in items],
		})


@bp.post("")
def create_client():
	try:
		payload = ClientCreate(**(request.get_json(silent=True) or {}))
	except ValidationError as exc:
		return _validation_error(exc)
	with db_session() as session:
		if session.query(Client.id).filter(func.lower(Client.name) == payload.name.lower()).first():
			return jsonify({"error": "client_exists"}), 409
		client = Client(**payload.model_dump(mode="json"))
		session.add(client)
		session.flush()
		return jsonify(ClientOut.model_validate(client).model_dump(mode="json")), 201


@bp.put("/<int:client_id>")
def update_client(client_id: int):
	try:
		payload = ClientUpdate(**(request.get_json(silent=True) or {}))
	except ValidationError as exc:
		return _validation_error(exc)
	with db_session() as session:
		client = session.get(Client, client_id)
		if client is None:
			return jsonify({"error": "client_not_found"}), 404
		updates = payload.model_dump(mode="json", exclude_unset=True)
		if "name" in updates:
			if updates["name"] is None:
				return jsonify({"error": "client_name_required"}), 400
			existing = session.query(Client.id).filter(
				func.lower(Client.name) == updates["name"].lower(),
				Client.id != client_id,
			).first()
			if existing:
				return jsonify({"error": "client_exists"}), 409
		for field, value in updates.items():
			setattr(client, field, value)
		session.flush()
		return jsonify(ClientOut.model_validate(client).model_dump(mode="json"))


@bp.get("/metrics")
def list_client_metrics():
	status_text = func.coalesce(func.lower(Transaction.status), "")
	completed_status = status_text == COMPLETED_TRANSACTION_STATUS
	active_status = and_(
		Transaction.id.is_not(None),
		not_(status_text.in_(TERMINAL_TRANSACTION_STATUSES)),
	)
	revenue_amount = func.coalesce(Transaction.client_po_amount, Transaction.client_quote_amount, 0)
	currency = func.upper(
		func.coalesce(func.nullif(func.trim(Transaction.client_quote_currency), ""), "USD")
	)
	with db_session() as session:
		statement = (
			select(
				Client.id,
				Client.name,
				func.coalesce(func.sum(case((active_status, 1), else_=0)), 0).label("active_transactions"),
				func.coalesce(func.sum(case((completed_status, 1), else_=0)), 0).label("completed_transactions"),
				func.coalesce(func.sum(revenue_amount), 0).label("total_revenue"),
			)
			.outerjoin(Transaction, Transaction.client_id == Client.id)
			.group_by(Client.id, Client.name)
			.order_by(Client.name)
		)
		currency_statement = (
			select(
				Transaction.client_id,
				currency.label("currency"),
				func.sum(revenue_amount).label("amount"),
			)
			.where(
				Transaction.client_id.is_not(None),
				func.coalesce(Transaction.client_po_amount, Transaction.client_quote_amount).is_not(None),
			)
			.group_by(Transaction.client_id, currency)
			.order_by(Transaction.client_id, currency)
		)
		value_by_client: dict[int, list[dict[str, float | str]]] = {}
		for value_row in session.execute(currency_statement).all():
			value_by_client.setdefault(value_row.client_id, []).append({
				"currency": value_row.currency,
				"amount": float(value_row.amount or 0),
			})

		items = []
		for row in session.execute(statement).all():
			active = int(row.active_transactions or 0)
			completed = int(row.completed_transactions or 0)
			items.append({
				"id": row.id,
				"name": row.name,
				"active_transactions": active,
				"completed_transactions": completed,
				"total_revenue": float(row.total_revenue or 0),
				"value_by_currency": value_by_client.get(row.id, []),
			})
		return jsonify({"items": items})


@bp.get("/<int:client_id>")
def get_client_overview(client_id: int):
	with db_session() as session:
		client = session.get(Client, client_id)
		if client is None:
			return jsonify({"error": "client_not_found"}), 404

		transactions = session.execute(
			select(Transaction)
			.where(Transaction.client_id == client_id)
			.order_by(
				Transaction.date_received.is_(None),
				Transaction.date_received.desc(),
				Transaction.id.desc(),
			)
		).scalars().all()

		items = []
		active_transactions = 0
		completed_transactions = 0
		value_by_currency: dict[str, Decimal] = {}
		for transaction in transactions:
			status = (transaction.status or "").lower()
			if status == COMPLETED_TRANSACTION_STATUS:
				completed_transactions += 1
			if status not in TERMINAL_TRANSACTION_STATUSES:
				active_transactions += 1

			if transaction.client_po_amount is not None:
				amount_value = transaction.client_po_amount
				amount_source = "client-po"
			elif transaction.client_quote_amount is not None:
				amount_value = transaction.client_quote_amount
				amount_source = "client-quote"
			else:
				amount_value = None
				amount_source = None

			currency = (transaction.client_quote_currency or "USD").strip().upper() or "USD"
			if amount_value is not None:
				value_by_currency[currency] = value_by_currency.get(currency, Decimal(0)) + amount_value

			items.append({
				"transaction_id": transaction.id,
				"rfq_number": transaction.rfq_number,
				"client_po_number": transaction.client_po_number,
				"date_received": transaction.date_received.isoformat() if transaction.date_received else None,
				"item_description": transaction.item_description,
				"status": transaction.status,
				"amount": float(amount_value) if amount_value is not None else None,
				"currency": currency if amount_value is not None else transaction.client_quote_currency,
				"amount_source": amount_source,
				"invoiced_at": transaction.invoiced_at.isoformat() if transaction.invoiced_at else None,
			})

		return jsonify({
			"client": ClientOut.model_validate(client).model_dump(mode="json"),
			"summary": {
				"transactions": len(items),
				"active_transactions": active_transactions,
				"completed_transactions": completed_transactions,
				"value_by_currency": [
					{"currency": currency, "amount": float(amount)}
					for currency, amount in sorted(value_by_currency.items())
				],
			},
			"items": items,
		})
