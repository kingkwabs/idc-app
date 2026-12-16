import base64

import pytest

import database
from conftest import csrf_headers, login
from document_formats import MAX_EMAIL_HEADER_BYTES
from models import ActivityLog, Client, Document, Transaction


MAIL = (
	b"From: Operations <ops@example.org>\r\n"
	b"To: Receiving <receiving@example.org>\r\n"
	b"Subject: Shipment\r\n update\r\n"
	b"Content-Type: text/html; charset=utf-8\r\n\r\n"
	b"<p>Updated delivery date</p>\r\n"
)
PDF = b"%PDF-1.7\nExample"
DOCUMENTS = "/api/transactions/1/documents"


@pytest.fixture
def signed_in(client):
	assert login(client).status_code == 200
	with database.db_session() as session:
		session.add(Client(id=1, name="Receiving team"))
		session.add_all([
			Transaction(id=1, client_id=1, status="rfq-from-client"),
			Transaction(id=2, client_id=1, status="on-hold"),
		])
	return client


def _file(category="other", name="Delivery.EML", mime_type="message/rfc822", content=MAIL, **extra):
	return {
		"category": category,
		"name": name,
		"mime_type": mime_type,
		"content_base64": base64.b64encode(content).decode("ascii"),
		**extra,
	}


def _upload(client, payload):
	return client.post(DOCUMENTS, headers=csrf_headers(client), json=payload)


def test_empty_register_advertises_formats_and_configured_size(signed_in, monkeypatch):
	monkeypatch.setattr("routes_transaction_extras.MAX_DOCUMENT_BYTES", 4096)
	register = signed_in.get(DOCUMENTS).get_json()
	assert register["items"] == []
	assert register["upload_policy"]["max_bytes"] == 4096
	formats = {item["mime_type"]: item for item in register["upload_policy"]["formats"]}
	assert formats["message/rfc822"]["categories"] == ["other", "rfq"]
	assert formats["message/rfc822"]["suffixes"] == [".eml"]
	assert set(formats["application/pdf"]["categories"]) == {"other", "rfq", "client-po", "supplier-po", "invoice"}


@pytest.mark.parametrize("category,name,mime_type,content", [
	("other", "Delivery.EML", "message/rfc822", MAIL),
	("rfq", "request.eml", "message/rfc822", MAIL.replace(b"\r\n", b"\n")),
	("other", "Manual.pdf", "application/pdf", PDF),
	("rfq", "Request.jpg", "image/jpeg", b"\xff\xd8\xff\x01"),
	("invoice", "Invoice.png", "image/png", b"\x89PNG\r\n\x1a\nfixture"),
])
def test_first_file_needs_no_references_and_round_trips_privately(signed_in, category, name, mime_type, content):
	client = signed_in
	payload = _file(category, name, mime_type, content, uploaded_by="Somebody else", size_bytes=42)
	assert client.post(DOCUMENTS, json=payload).status_code == 403
	response = _upload(client, payload)
	assert response.status_code == 201
	doc_id = response.get_json()["id"]
	item, = client.get(DOCUMENTS).get_json()["items"]
	assert item["category"] == category
	assert item["name"] == name
	assert item["uploaded_by"] == "Primary Admin"
	assert item["size_bytes"] == len(content)
	assert item["mime_type"] == mime_type
	assert "content" not in item

	download_url = f"{DOCUMENTS}/{doc_id}/download"
	download = client.get(download_url)
	assert download.data == content
	assert download.mimetype == mime_type
	assert download.headers["Content-Disposition"] == f"attachment; filename={name}"
	assert download.headers["X-Content-Type-Options"] == "nosniff"
	assert download.cache_control.no_store
	assert client.get(f"/api/transactions/2/documents/{doc_id}/download").status_code == 404
	assert client.application.test_client().get(download_url).status_code == 401
	with database.db_session() as session:
		trx = session.get(Transaction, 1)
		assert trx.status == "rfq-from-client"
		assert trx.client_po_number is trx.supplier_po_number is trx.rfq_number is None
		event = session.query(ActivityLog).one()
		assert event.action == "document-uploaded"
		assert event.details == f"{category}: {name}"
		assert event.source == "server"
		assert event.actor_name == "Primary Admin"


def test_general_upload_cannot_modify_existing_po_or_rfq_and_po_numbers_are_required(signed_in):
	client = signed_in
	with database.db_session() as session:
		trx = session.get(Transaction, 1)
		trx.rfq_number = "RFQ-1"
		trx.client_po_number = "C-1"
		trx.supplier_po_number = "S-1"
		trx.status = "on-hold"
	for category in ("client-po", "supplier-po"):
		result = _upload(client, _file(category, "purchase.pdf", "application/pdf", PDF))
		assert result.status_code == 400
		assert result.get_json()["error"] == "po_number_required"
	assert _upload(client, _file(po_number="IGNORED")).status_code == 201
	with database.db_session() as session:
		trx = session.get(Transaction, 1)
		assert (trx.rfq_number, trx.client_po_number, trx.supplier_po_number) == ("RFQ-1", "C-1", "S-1")
		assert trx.status == "on-hold"
		assert "IGNORED" not in session.query(ActivityLog).one().details


def test_bad_files_are_rejected_without_document_reference_or_audit_changes(signed_in):
	client = signed_in
	for content in (
		b"<p>Not an email</p>", b"Subject: Only\n\nBody", b"From: invalid\nTo: nobody\n\nText",
		b"From: a@example.org\nSubject: Missing separator", b"From: a@example.org\nSubject: \0\n\nBody",
		b"From: a@example.org\nSubject: " + b"x" * MAX_EMAIL_HEADER_BYTES + b"\n\nBody",
	):
		response = _upload(client, _file(content=content))
		assert response.status_code == 400
		assert response.get_json()["error"] == "document_type_mismatch"

	for payload in (
		_file(name="offer.eml.exe"), _file(name="offer.pdf"), _file(mime_type="application/octet-stream"),
		_file("invoice"), _file("client-po", po_number="NO"), _file("supplier-po", po_number="NO"),
		_file("other", "invoice.command", "application/pdf", PDF),
	):
		response = _upload(client, payload)
		assert response.status_code == 415
		assert response.get_json()["error"] == "unsupported_document_type"
	assert _upload(client, _file(content=b"")).status_code == 400
	with database.db_session() as session:
		assert session.query(ActivityLog).count() == session.query(Document).count() == 0
		trx = session.get(Transaction, 1)
		assert trx.supplier_po_number is trx.client_po_number is None


def test_email_uses_existing_capacity_and_throttle_checks(signed_in, monkeypatch):
	monkeypatch.setenv("MAX_DOCUMENT_UPLOADS_PER_WINDOW", "1")
	monkeypatch.setenv("MAX_TRANSACTION_DOCUMENT_BYTES", str(len(MAIL) - 1))
	first = _upload(signed_in, _file(size_bytes=1))
	assert first.status_code == 409
	assert first.get_json()["error"] == "transaction_document_storage_limit_reached"
	second = _upload(signed_in, _file())
	assert second.status_code == 429
	assert int(second.headers["Retry-After"]) > 0


def test_legacy_download_never_uses_an_executable_suffix(signed_in):
	with database.db_session() as session:
		session.add(Document(
			id=1, transaction_id=1, category="other", name="wrong.exe",
			mime_type="application/pdf", content=PDF,
		))
	response = signed_in.get(f"{DOCUMENTS}/1/download")
	assert response.data == PDF
	assert response.headers["Content-Disposition"] == "attachment; filename=document-1.pdf"


def test_register_report_and_download_agree_on_missing_or_stale_file_metadata(signed_in):
	with database.db_session() as session:
		for name, content in [("empty", b""), ("missing", None), ("present", PDF)]:
			session.add(Document(transaction_id=1, category="other", name=name, content=content, size_bytes=81))
		session.flush()
		session.query(Document).update({Document.uploaded_at: None})
	items = signed_in.get(DOCUMENTS).get_json()["items"]
	assert len(items) == 3
	for item in items:
		present = item["name"] == "present"
		assert item["has_content"] is present and item["uploaded_at"] is None
		assert (item["size_bytes"] or 0) == (len(PDF) if present else 0)
		response = signed_in.get(f"{DOCUMENTS}/{item['id']}/download")
		assert response.status_code == (200 if present else 404)
	assert signed_in.get("/api/transactions/1/report").get_json()["document_count"] == 1
