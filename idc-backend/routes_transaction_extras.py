from flask import Blueprint, g, request, jsonify, send_file
from pydantic import ValidationError
from sqlalchemy import func, select
from database import db_session
from activity_service import record_transaction_event, record_user_note
from document_formats import (
	DOCUMENT_CATEGORIES, FORMATS, PO_CATEGORIES, download_filename, supports_document, upload_policy,
)
from document_storage import document_capacity_error
from rate_limits import consume_rate_limit
from models import Transaction, Supplier, TransactionSupplierLink, Document, ShipmentInfo, ActivityLog, SupplierQuote, AssociatedCost
from io import BytesIO
import base64
import binascii
import os
from werkzeug.utils import secure_filename
from schemas import (
	ActivityCreate,
	AssociatedCostCreate,
	AssociatedCostUpdate,
	ShipmentUpdate,
	SupplierCreate,
	SupplierLinkCreate,
	SupplierOut,
	SupplierQuoteCreate,
	TransactionReferencesUpdate,
)
from workflow import shipment_locked
from supplier_service import SupplierNameConflictError, create_supplier_record

bp = Blueprint('transaction_extras', __name__, url_prefix='/api/transactions')

MAX_DOCUMENT_BYTES = int(os.getenv("MAX_DOCUMENT_BYTES", str(8 * 1024 * 1024)))
WORKFLOW_ORDER = (
	"rfq-from-client",
	"rfqs-to-suppliers",
	"receive-supplier-quotes",
	"prepare-proposal",
	"director-approval",
	"proposal-sent-client",
	"client-draft-po",
	"po-to-suppliers",
	"client-confirmed-po",
	"commercial-arrangements",
	"leadtime-shipping-arrangement",
	"shipment-clearance-delivery",
	"delivery-docs-submitted",
	"payment-received",
	"loans-cleared",
)
SHIPMENT_STATUS = "shipment-clearance-delivery"
PRE_SHIPMENT_STAGES = WORKFLOW_ORDER[:WORKFLOW_ORDER.index(SHIPMENT_STATUS)]


def _validation_error(exc: ValidationError):
	return jsonify({
		"error": "invalid_input",
		"details": [
			{"field": ".".join(str(part) for part in error["loc"]), "message": error["msg"]}
			for error in exc.errors()
		],
	}), 400


def _decode_document(content_b64: str, mime_type: str):
	max_encoded_length = ((MAX_DOCUMENT_BYTES + 2) // 3) * 4 + 4
	if len(content_b64) > max_encoded_length:
		raise ValueError("document_too_large")
	try:
		content = base64.b64decode(content_b64, validate=True)
	except (binascii.Error, ValueError) as exc:
		raise ValueError("invalid_document_encoding") from exc
	if len(content) > MAX_DOCUMENT_BYTES:
		raise ValueError("document_too_large")
	format_ = FORMATS.get(mime_type)
	if not format_ or not format_.matches(content):
		raise ValueError("document_type_mismatch")
	return content


@bp.get('/suppliers')
def get_bulk_transaction_suppliers():
	ids_param = request.args.get('ids', '')
	try:
		transaction_ids = sorted({int(raw_id) for raw_id in ids_param.split(',') if raw_id.strip()})
	except ValueError:
		return jsonify({"error": "ids must be a comma-separated list of transaction ids"}), 400

	if not transaction_ids:
		return jsonify({"items": []})
	if len(transaction_ids) > 100:
		return jsonify({"error": "a maximum of 100 transaction ids is allowed"}), 400

	with db_session() as session:
		stmt = (
			select(TransactionSupplierLink.transaction_id, Supplier.id, Supplier.name)
			.join(Supplier, TransactionSupplierLink.supplier_id == Supplier.id)
			.where(TransactionSupplierLink.transaction_id.in_(transaction_ids))
			.order_by(TransactionSupplierLink.transaction_id, Supplier.name)
		)
		grouped = {transaction_id: [] for transaction_id in transaction_ids}
		for transaction_id, supplier_id, supplier_name in session.execute(stmt).all():
			grouped.setdefault(transaction_id, []).append({"id": supplier_id, "name": supplier_name})

		return jsonify({
			"items": [
				{"transaction_id": transaction_id, "suppliers": suppliers}
				for transaction_id, suppliers in grouped.items()
			]
		})


@bp.get('/<int:trx_id>/suppliers')
def get_transaction_suppliers(trx_id: int):
	with db_session() as session:
		suppliers = session.execute(
			select(Supplier)
			.join(TransactionSupplierLink, TransactionSupplierLink.supplier_id == Supplier.id)
			.where(TransactionSupplierLink.transaction_id == trx_id)
			.order_by(Supplier.name)
		).scalars().all()
		return jsonify({"items": [{"id": s.id, "name": s.name} for s in suppliers]})


@bp.post('/<int:trx_id>/suppliers')
def add_transaction_supplier(trx_id: int):
	try:
		payload = SupplierLinkCreate(**(request.get_json(silent=True) or {}))
	except ValidationError as exc:
		return _validation_error(exc)
	with db_session() as session:
		trx = session.execute(
			select(Transaction).where(Transaction.id == trx_id).with_for_update()
		).scalar_one_or_none()
		sup = session.get(Supplier, payload.supplier_id)
		if trx is None or sup is None:
			return jsonify({"error": "Not found"}), 404
		existing = session.scalar(select(TransactionSupplierLink.id).where(
			TransactionSupplierLink.transaction_id == trx_id,
			TransactionSupplierLink.supplier_id == payload.supplier_id,
		))
		if existing:
			return jsonify({"ok": True, "already_linked": True})
		link = TransactionSupplierLink(transaction_id=trx_id, supplier_id=payload.supplier_id)
		session.add(link)
		record_transaction_event(session, trx_id, "supplier-linked", f"Linked supplier {sup.name}")
		return jsonify({"ok": True}), 201


@bp.post('/<int:trx_id>/suppliers/new')
def create_and_link_transaction_supplier(trx_id: int):
	try:
		payload = SupplierCreate(**(request.get_json(silent=True) or {}))
	except ValidationError as exc:
		return _validation_error(exc)

	with db_session() as session:
		trx = session.execute(
			select(Transaction).where(Transaction.id == trx_id).with_for_update()
		).scalar_one_or_none()
		if trx is None:
			return jsonify({"error": "Not found"}), 404
		try:
			supplier = create_supplier_record(session, payload)
		except SupplierNameConflictError:
			return jsonify({"error": "supplier_exists"}), 409

		session.add(TransactionSupplierLink(transaction_id=trx_id, supplier_id=supplier.id))
		record_transaction_event(session, trx_id, "supplier-created-and-linked", f"Created and linked supplier {supplier.name}")
		return jsonify(SupplierOut.model_validate(supplier).model_dump(mode="json")), 201


@bp.get('/<int:trx_id>/documents')
def list_documents(trx_id: int):
	with db_session() as session:
		docs = session.execute(
			select(
				Document.id,
				Document.category,
				Document.name,
				Document.uploaded_by,
				Document.uploaded_at,
				Document.mime_type,
				func.length(Document.content).label("size_bytes"),
			)
			.where(Document.transaction_id == trx_id)
			.order_by(Document.uploaded_at.desc())
		).all()
		return jsonify({
			"upload_policy": upload_policy(MAX_DOCUMENT_BYTES),
			"items": [{
				"id": d.id,
				"category": d.category,
				"name": d.name,
				"uploaded_by": d.uploaded_by,
				"uploaded_at": d.uploaded_at.isoformat() if d.uploaded_at else None,
				"has_content": bool(d.size_bytes),
				"mime_type": d.mime_type,
				"size_bytes": d.size_bytes,
			} for d in docs]
		})


@bp.post('/<int:trx_id>/documents')
def create_document(trx_id: int):
	payload = request.get_json() or {}
	if not isinstance(payload, dict):
		return jsonify({"error": "invalid_document_payload"}), 400
	category = str(payload.get('category') or '').strip().lower()
	name = secure_filename(str(payload.get('name') or '').strip())
	mime_type = str(payload.get('mime_type') or '').strip().lower()
	po_number = payload.get('po_number') if category in PO_CATEGORIES else None
	po_number = po_number.strip() if isinstance(po_number, str) else ""
	content_b64 = payload.get('content_base64')
	if content_b64 is not None and not isinstance(content_b64, str):
		return jsonify({"error": "invalid_document_encoding"}), 400
	if not category or not name:
		return jsonify({"error": "category and name required"}), 400
	if category not in DOCUMENT_CATEGORIES:
		return jsonify({"error": "invalid_document_category"}), 400
	if len(name) > 255:
		return jsonify({"error": "document_name_too_long"}), 400
	if category in PO_CATEGORIES and not po_number:
		return jsonify({"error": "po_number_required"}), 400
	if len(po_number) > 160:
		return jsonify({"error": "po_number_too_long"}), 400
	if content_b64 == "":
		return jsonify({"error": "invalid_document_encoding"}), 400
	if content_b64 and not supports_document(category, name, mime_type):
		return jsonify({"error": "unsupported_document_type"}), 415
	current_user = getattr(g, "current_user", {}) or {}
	decision = consume_rate_limit(
		"document-upload",
		str(current_user["id"]),
		limit=int(os.getenv("MAX_DOCUMENT_UPLOADS_PER_WINDOW", "30")),
		window_seconds=int(os.getenv("DOCUMENT_UPLOAD_WINDOW_SECONDS", "900")),
	)
	if not decision.allowed:
		return jsonify({"error": "document_upload_rate_limited"}), 429, {"Retry-After": str(decision.retry_after)}
	try:
		binary = _decode_document(content_b64, mime_type) if content_b64 else None
	except ValueError as exc:
		error = str(exc)
		status = 413 if error == "document_too_large" else 400
		return jsonify({"error": error}), status
	uploaded_by = current_user.get("name") or current_user.get("email")
	with db_session() as session:
		trx = session.execute(
			select(Transaction).where(Transaction.id == trx_id).with_for_update()
		).scalar_one_or_none()
		if trx is None:
			return jsonify({"error": "Not found"}), 404
		capacity_error = document_capacity_error(session, trx_id, len(binary) if binary is not None else 0)
		if capacity_error:
			return jsonify({"error": capacity_error}), 409
		if category == "client-po":
			trx.client_po_number = po_number
		elif category == "supplier-po":
			trx.supplier_po_number = po_number
		doc = Document(
			transaction_id=trx_id,
			category=category,
			name=name,
			uploaded_by=uploaded_by,
			mime_type=mime_type or None,
			size_bytes=len(binary) if binary is not None else None,
			content=binary,
		)
		session.add(doc)
		session.flush()
		record_transaction_event(
			session, trx_id, "document-uploaded",
			f"{category}: {name}; PO {po_number}" if po_number else f"{category}: {name}",
		)
		return jsonify({"id": doc.id}), 201

@bp.get('/<int:trx_id>/documents/<int:doc_id>/download')
def download_document(trx_id: int, doc_id: int):
	with db_session() as session:
		doc = session.get(Document, doc_id)
		if doc is None or doc.transaction_id != trx_id or not doc.content:
			return jsonify({"error": "Not found"}), 404
		response = send_file(
			BytesIO(doc.content),
			mimetype=doc.mime_type if doc.mime_type in FORMATS else 'application/octet-stream',
			as_attachment=True,
			download_name=download_filename(doc.name, doc.mime_type, doc.id),
		)
		response.headers["Cache-Control"] = "private, no-store"
		response.headers["Pragma"] = "no-cache"
		response.headers["X-Content-Type-Options"] = "nosniff"
		return response

@bp.delete('/<int:trx_id>/documents/<int:doc_id>')
def delete_document(trx_id: int, doc_id: int):
	with db_session() as session:
		doc = session.get(Document, doc_id)
		if doc is None or doc.transaction_id != trx_id:
			return jsonify({"error": "Not found"}), 404
		name = doc.name
		category = doc.category
		session.delete(doc)
		record_transaction_event(session, trx_id, "document-deleted", f"{category}: {name}")
		return ('', 204)


@bp.get('/<int:trx_id>/quotes')
def list_supplier_quotes(trx_id: int):
	with db_session() as session:
		items = session.execute(select(SupplierQuote).where(SupplierQuote.transaction_id == trx_id).order_by(SupplierQuote.created_at.desc())).scalars().all()
		# map supplier names
		supplier_ids = list({q.supplier_id for q in items})
		suppliers = {}
		if supplier_ids:
			for s in session.execute(select(Supplier).where(Supplier.id.in_(supplier_ids))).scalars().all():
				suppliers[s.id] = s.name
		return jsonify({
			"items": [{
				"id": q.id,
				"supplier_id": q.supplier_id,
				"supplier_name": suppliers.get(q.supplier_id),
				"amount": float(q.amount),
				"currency": q.currency,
				"lead_time_days": q.lead_time_days,
				"notes": q.notes,
				"created_at": q.created_at.isoformat(),
			} for q in items]
		})


@bp.post('/<int:trx_id>/quotes')
def create_supplier_quote(trx_id: int):
	try:
		payload = SupplierQuoteCreate(**(request.get_json(silent=True) or {}))
	except ValidationError as exc:
		return _validation_error(exc)
	with db_session() as session:
		trx = session.get(Transaction, trx_id)
		sup = session.get(Supplier, payload.supplier_id)
		if trx is None or sup is None:
			return jsonify({"error": "Not found"}), 404
		linked = session.scalar(select(TransactionSupplierLink.id).where(
			TransactionSupplierLink.transaction_id == trx_id,
			TransactionSupplierLink.supplier_id == payload.supplier_id,
		))
		if not linked:
			return jsonify({"error": "supplier_not_linked"}), 409
		quote = SupplierQuote(
			transaction_id=trx_id,
			supplier_id=payload.supplier_id,
			amount=payload.amount,
			currency=payload.currency,
			lead_time_days=payload.lead_time_days,
			notes=payload.notes,
		)
		session.add(quote)
		session.flush()
		record_transaction_event(session, trx_id, "supplier-quote-added", f"{sup.name}: {payload.amount} {payload.currency}")
		return jsonify({"id": quote.id}), 201


@bp.get('/<int:trx_id>/costs')
def list_costs(trx_id: int):
	with db_session() as session:
		items = session.execute(select(AssociatedCost).where(AssociatedCost.transaction_id == trx_id).order_by(AssociatedCost.created_at.desc())).scalars().all()
		return jsonify({
			"items": [{
				"id": c.id,
				"description": c.description,
				"amount": float(c.amount),
				"status": c.status,
				"created_at": c.created_at.isoformat(),
			} for c in items]
		})


@bp.post('/<int:trx_id>/costs')
def create_cost(trx_id: int):
	try:
		payload = AssociatedCostCreate(**(request.get_json(silent=True) or {}))
	except ValidationError as exc:
		return _validation_error(exc)
	with db_session() as session:
		trx = session.get(Transaction, trx_id)
		if trx is None:
			return jsonify({"error": "Not found"}), 404
		cost = AssociatedCost(
			transaction_id=trx_id,
			description=payload.description,
			amount=payload.amount,
			status=payload.status,
		)
		session.add(cost)
		session.flush()
		record_transaction_event(session, trx_id, "cost-added", f"{payload.description}: {payload.amount}")
		return jsonify({"id": cost.id}), 201


@bp.patch('/<int:trx_id>/costs/<int:cost_id>')
def update_cost(trx_id: int, cost_id: int):
	try:
		payload = AssociatedCostUpdate(**(request.get_json(silent=True) or {}))
	except ValidationError as exc:
		return _validation_error(exc)
	with db_session() as session:
		c = session.get(AssociatedCost, cost_id)
		if c is None or c.transaction_id != trx_id:
			return jsonify({"error": "Not found"}), 404
		updates = payload.model_dump(exclude_unset=True)
		for field, value in updates.items():
			if value is None:
				return jsonify({"error": f"{field}_cannot_be_null"}), 400
		for field, value in updates.items():
			setattr(c, field, value)
		record_transaction_event(session, trx_id, "cost-updated", f"{c.description}")
		return jsonify({"ok": True})


@bp.delete('/<int:trx_id>/costs/<int:cost_id>')
def delete_cost(trx_id: int, cost_id: int):
	with db_session() as session:
		c = session.get(AssociatedCost, cost_id)
		if c is None or c.transaction_id != trx_id:
			return jsonify({"error": "Not found"}), 404
		desc = c.description
		session.delete(c)
		record_transaction_event(session, trx_id, "cost-deleted", desc)
		return ('', 204)

@bp.patch('/<int:trx_id>/refs')
def update_refs(trx_id: int):
	try:
		payload = TransactionReferencesUpdate(**(request.get_json(silent=True) or {}))
	except ValidationError as exc:
		return _validation_error(exc)
	with db_session() as session:
		trx = session.get(Transaction, trx_id)
		if trx is None:
			return jsonify({"error": "Not found"}), 404
		updates = payload.model_dump(exclude_unset=True)
		for field, value in updates.items():
			setattr(trx, field, value)
		session.add(trx)
		record_transaction_event(session, trx_id, "refs-updated", ", ".join(sorted(updates.keys())))
		return jsonify({"ok": True})


def _current_shipment(session, trx_id: int) -> ShipmentInfo | None:
	# Match the report's choice when a transaction has multiple historical rows.
	return session.scalar(
		select(ShipmentInfo)
		.where(ShipmentInfo.transaction_id == trx_id)
		.order_by(ShipmentInfo.id.desc())
		.limit(1)
	)


def _shipment_payload(info: ShipmentInfo) -> dict:
	return {
		"lead_time_days": info.lead_time_days,
		"tracking_number": info.tracking_number,
		"shipped_date": info.shipped_date.isoformat() if info.shipped_date else None,
		"eta_date": info.eta_date.isoformat() if info.eta_date else None,
	}


@bp.get('/<int:trx_id>/shipment')
def get_shipment(trx_id: int):
	with db_session() as session:
		info = _current_shipment(session, trx_id)
		return jsonify(_shipment_payload(info) if info else {})


# Older tabs still use /shipment. Updated tabs require the validated, stage-preserving
# write on /shipment/details so a rollback to an older server rejects their edits.
@bp.put('/<int:trx_id>/shipment')
@bp.put('/<int:trx_id>/shipment/details')
def upsert_shipment(trx_id: int):
	try:
		payload = ShipmentUpdate(**(request.get_json(silent=True) or {}))
	except ValidationError as exc:
		return _validation_error(exc)
	with db_session() as session:
		trx = session.execute(
			select(Transaction).where(Transaction.id == trx_id).with_for_update()
		).scalar_one_or_none()
		if trx is None:
			return jsonify({"error": "Not found"}), 404
		stage = (trx.status or "").strip().lower()
		if shipment_locked(stage):
			return jsonify({"error": "shipment_confirmation_blocked_by_status"}), 409
		info = _current_shipment(session, trx_id)
		updates = payload.model_dump(exclude_unset=True)
		shipped_date = updates.get("shipped_date", info.shipped_date if info else None)
		eta_date = updates.get("eta_date", info.eta_date if info else None)
		if shipped_date and eta_date and eta_date < shipped_date:
			return jsonify({"error": "eta_before_shipped_date"}), 400
		is_new = info is None
		if is_new:
			info = ShipmentInfo(transaction_id=trx_id)
			session.add(info)
		for field, value in updates.items():
			setattr(info, field, value)

		# Corrections must preserve a manually chosen stage. Imported free-text
		# stages also stay intact until explicitly changed through the tracker.
		if is_new and (not stage or stage in PRE_SHIPMENT_STAGES):
			trx.status = SHIPMENT_STATUS
		record_transaction_event(
			session, trx_id, "shipment-confirmed" if is_new else "shipment-updated",
			f"Tracking {info.tracking_number or 'not provided'}; status {trx.status or 'unchanged'}",
		)
		return jsonify({"ok": True, "status": trx.status, "shipment": _shipment_payload(info)})


@bp.get('/<int:trx_id>/activity')
def list_activity(trx_id: int):
	with db_session() as session:
		# Notes must not push verified workflow events out of the bounded history.
		events = session.execute(
			select(ActivityLog)
			.where(ActivityLog.transaction_id == trx_id, ActivityLog.source != "user_note")
			.order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
			.limit(200)
		).scalars().all()
		notes = session.execute(
			select(ActivityLog)
			.where(ActivityLog.transaction_id == trx_id, ActivityLog.source == "user_note")
			.order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
			.limit(50)
		).scalars().all()
		items = sorted([*events, *notes], key=lambda item: (item.created_at, item.id), reverse=True)
		return jsonify({
			"items": [{
				"id": a.id,
				"action": a.action,
				"details": a.details,
					"source": a.source,
					"actor_employee_id": a.actor_employee_id,
					"actor_name": a.actor_name,
				"created_at": a.created_at.isoformat(),
			} for a in items]
		})


@bp.post('/<int:trx_id>/activity')
def add_activity(trx_id: int):
	body = request.get_json(silent=True) or {}
	# Old tabs posted this after a successful PATCH. Never trust or store that event.
	if isinstance(body, dict) and set(body) == {"action", "details"} and body["action"] == "financials-updated":
		return "", 204
	try:
		payload = ActivityCreate(**body)
	except ValidationError as exc:
		return _validation_error(exc)
	with db_session() as session:
		if session.get(Transaction, trx_id) is None:
			return jsonify({"error": "Not found"}), 404
		record_user_note(session, trx_id, payload.details)
		return jsonify({"ok": True}), 201
