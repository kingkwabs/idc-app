import pytest

import database
from conftest import csrf_headers, login
from models import (
	ActivityLog,
	AssociatedCost,
	QuickBooksInvoiceAttempt,
	ShipmentInfo,
	SupplierQuote,
	Transaction,
	TransactionSupplierLink,
)


def _create_transaction_and_supplier(client, suffix: str) -> tuple[int, int]:
	created_client = client.post(
		"/api/clients",
		headers=csrf_headers(client),
		json={"name": f"Deletion Client {suffix}"},
	).get_json()
	created_supplier = client.post(
		"/api/suppliers",
		headers=csrf_headers(client),
		json={"name": f"Deletion Supplier {suffix}"},
	).get_json()
	transaction = client.post(
		"/api/transactions",
		headers=csrf_headers(client),
		json={"client_id": created_client["id"], "item_description": "Deletion test"},
	).get_json()
	return transaction["id"], created_supplier["id"]


def _add_invoice_attempt(transaction_id: int, status: str, request_id: str):
	with database.db_session() as session:
		session.add(QuickBooksInvoiceAttempt(
			transaction_id=transaction_id,
			realm_fingerprint="r" * 64,
			request_id=request_id,
			payload_hash="p" * 64,
			payload_json="{}",
			status=status,
		))


def test_delete_transaction_removes_non_accounting_dependents(client):
	assert login(client).status_code == 200
	transaction_id, supplier_id = _create_transaction_and_supplier(client, "Cascade")
	base_url = f"/api/transactions/{transaction_id}"

	assert client.post(
		f"{base_url}/suppliers",
		headers=csrf_headers(client),
		json={"supplier_id": supplier_id},
	).status_code == 201
	assert client.post(
		f"{base_url}/quotes",
		headers=csrf_headers(client),
		json={"supplier_id": supplier_id, "amount": "250.00", "currency": "USD"},
	).status_code == 201
	assert client.post(
		f"{base_url}/costs",
		headers=csrf_headers(client),
		json={"description": "Freight", "amount": "25.00", "status": "due"},
	).status_code == 201
	assert client.put(
		f"{base_url}/shipment",
		headers=csrf_headers(client),
		json={"tracking_number": "DELETE-ME"},
	).status_code == 200
	_add_invoice_attempt(transaction_id, "failed", "delete-failed-attempt")
	assert client.get(base_url).get_json()["deletion_protected"] is False

	response = client.delete(base_url, headers=csrf_headers(client))
	assert response.status_code == 204

	with database.db_session() as session:
		assert session.get(Transaction, transaction_id) is None
		for model in (
			ActivityLog,
			AssociatedCost,
			QuickBooksInvoiceAttempt,
			ShipmentInfo,
			SupplierQuote,
			TransactionSupplierLink,
		):
			assert session.query(model).filter_by(transaction_id=transaction_id).count() == 0


def test_delete_transaction_preserves_quickbooks_audit_history(client):
	assert login(client).status_code == 200
	transaction_id, _ = _create_transaction_and_supplier(client, "QuickBooks")
	url = f"/api/transactions/{transaction_id}"
	assert client.get(url).get_json()["deletion_protected"] is False
	_add_invoice_attempt(transaction_id, "unknown", "retain-unknown-attempt")

	# An older tab may submit a stale or forged flag. Recheck the locked rows.
	response = client.delete(
		url, headers=csrf_headers(client), json={"deletion_protected": False},
	)
	assert response.status_code == 409
	assert response.get_json()["error"] == "transaction_has_quickbooks_invoice_history"

	with database.db_session() as session:
		assert session.get(Transaction, transaction_id) is not None
		assert session.query(QuickBooksInvoiceAttempt).filter_by(transaction_id=transaction_id).count() == 1

@pytest.mark.parametrize("field", ["quickbooks_invoice_number", "invoice_number", "invoice_id"])
def test_legacy_invoice_reference_blocks_deletion_and_new_invoice(client, field):
	assert login(client).status_code == 200
	transaction_id, _ = _create_transaction_and_supplier(client, "Legacy")
	if field != "quickbooks_invoice_number":
		_add_invoice_attempt(transaction_id, "failed", "legacy-attempt")
	with database.db_session() as session:
		transaction = session.get(Transaction, transaction_id)
		transaction.client_po_amount = 100
		record = transaction if field == "quickbooks_invoice_number" else session.query(QuickBooksInvoiceAttempt).one()
		setattr(record, field, "legacy-reference")

	url = f"/api/transactions/{transaction_id}"
	detail = client.get(url).get_json()
	assert detail["deletion_protected"] is True
	if field != "quickbooks_invoice_number":
		assert "legacy-reference" not in str(detail)
		assert "legacy-attempt" not in str(detail)
	patched = client.patch(url, headers=csrf_headers(client), json={"item_description": "Updated"})
	assert patched.get_json()["deletion_protected"] is True
	response = client.delete(url, headers=csrf_headers(client))
	assert response.status_code == 409
	assert response.get_json()["error"] == "transaction_has_quickbooks_invoice_history"
	with database.db_session() as session:
		from routes_quickbooks import _build_invoice_plan
		transaction = session.get(Transaction, transaction_id)
		record = transaction if field == "quickbooks_invoice_number" else session.query(QuickBooksInvoiceAttempt).one()
		assert getattr(record, field) == "legacy-reference"
		plan = _build_invoice_plan(session, transaction)
		assert plan["can_create"] is False
		assert plan["already_invoiced"] or "reconciliation" in " ".join(plan["errors"])

@pytest.mark.parametrize("status", [None, "failed", "pending", "unknown", "succeeded"])
def test_detail_protection_matches_attempt_history_and_list_skips_lookup(client, status):
	from sqlalchemy import event

	assert login(client).status_code == 200
	transaction_id, _ = _create_transaction_and_supplier(client, "Detail")
	if status:
		_add_invoice_attempt(transaction_id, status, "private-attempt")
	url = f"/api/transactions/{transaction_id}"
	detail = client.get(url).get_json()
	protected = status not in (None, "failed")
	assert detail["deletion_protected"] is protected
	assert "private-attempt" not in str(detail)

	queries = []
	def capture(_conn, _cursor, statement, *_args):
		queries.append(statement)
	event.listen(database._engine, "before_cursor_execute", capture)
	try:
		listing = client.get("/api/transactions").get_json()["items"]
	finally:
		event.remove(database._engine, "before_cursor_execute", capture)
	assert "deletion_protected" not in listing[0]
	assert all("quickbooks_invoice_attempts" not in query for query in queries)
	assert client.delete(url, headers=csrf_headers(client)).status_code == (409 if protected else 204)
