import base64

import database
from conftest import csrf_headers, login
from models import ActivityLog, Document, Transaction


def _create_transactions(client, count=1):
	assert login(client).status_code == 200
	created_client = client.post(
		"/api/clients", headers=csrf_headers(client), json={"name": "Document Capacity Client"},
	).get_json()
	return [client.post(
		"/api/transactions", headers=csrf_headers(client), json={"client_id": created_client["id"]},
	).get_json()["id"] for _ in range(count)]


def _upload(client, transaction_id, content=b"%PDF-1.7\nfixture", **fields):
	return client.post(
		f"/api/transactions/{transaction_id}/documents",
		headers=csrf_headers(client),
		json={
			"category": "other", "name": "fixture.pdf", "mime_type": "application/pdf",
			"content_base64": base64.b64encode(content).decode("ascii"), **fields,
		},
	)


def test_document_count_limit_rejection_does_not_change_po_reference_or_audit(client, monkeypatch):
	monkeypatch.setenv("MAX_DOCUMENTS_PER_TRANSACTION", "1")
	transaction_id, = _create_transactions(client)
	first = _upload(client, transaction_id)
	assert first.status_code == 201
	rejected = _upload(client, transaction_id, category="client-po", po_number="MUST-NOT-SAVE")
	assert rejected.status_code == 409
	assert rejected.get_json()["error"] == "transaction_document_limit_reached"
	with database.db_session() as session:
		assert session.get(Transaction, transaction_id).client_po_number is None
		assert session.query(Document).count() == 1
		assert session.query(ActivityLog).filter_by(action="document-uploaded").count() == 1

	assert client.delete(
		f"/api/transactions/{transaction_id}/documents/{first.get_json()['id']}",
		headers=csrf_headers(client),
	).status_code == 204
	assert _upload(client, transaction_id).status_code == 201


def test_transaction_byte_limit_counts_legacy_content_with_inaccurate_size_metadata(client, monkeypatch):
	monkeypatch.setenv("MAX_TRANSACTION_DOCUMENT_BYTES", "20")
	transaction_id, = _create_transactions(client)
	with database.db_session() as session:
		session.add(Document(
			transaction_id=transaction_id, category="other", name="legacy.pdf",
			content=b"%PDF-legacy", size_bytes=0,
		))
	rejected = _upload(client, transaction_id, content=b"%PDF-next-file")
	assert rejected.status_code == 409
	assert rejected.get_json()["error"] == "transaction_document_storage_limit_reached"
	with database.db_session() as session:
		assert session.query(Document).count() == 1


def test_global_byte_limit_cannot_be_bypassed_by_creating_another_transaction(client, monkeypatch):
	monkeypatch.setenv("MAX_DOCUMENT_STORAGE_BYTES", "25")
	first_id, second_id = _create_transactions(client, count=2)
	first = _upload(client, first_id)
	assert first.status_code == 201
	rejected = _upload(client, second_id)
	assert rejected.status_code == 409
	assert rejected.get_json()["error"] == "document_storage_limit_reached"
	assert client.delete(
		f"/api/transactions/{first_id}/documents/{first.get_json()['id']}",
		headers=csrf_headers(client),
	).status_code == 204
	assert _upload(client, second_id).status_code == 201


def test_upload_rate_limit_covers_metadata_only_records_and_returns_retry_after(client, monkeypatch):
	monkeypatch.setenv("MAX_DOCUMENT_UPLOADS_PER_WINDOW", "1")
	transaction_id, = _create_transactions(client)
	url = f"/api/transactions/{transaction_id}/documents"
	metadata = {"category": "other", "name": "legacy-metadata.pdf"}
	assert client.post(url, headers=csrf_headers(client), json=metadata).status_code == 201
	rejected = client.post(url, headers=csrf_headers(client), json=metadata)
	assert rejected.status_code == 429
	assert rejected.get_json()["error"] == "document_upload_rate_limited"
	assert int(rejected.headers["Retry-After"]) > 0
	with database.db_session() as session:
		assert session.query(Document).count() == 1
