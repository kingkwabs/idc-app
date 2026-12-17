from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session

import database
from conftest import csrf_headers, login
from models import (
	ActivityLog, AssociatedCost, Base, Client, Document, Employee, ShipmentInfo,
	Supplier, SupplierQuote, Transaction, TransactionSupplierLink,
)
from transaction_report import build_transaction_report


REPORT = "/api/transactions/1/report"


@pytest.fixture
def transaction(app):
	with database.db_session() as session:
		session.add(Client(id=1, name="North Inlet", email="private@example.com", notes="Private memo"))
		session.add(Transaction(id=1, client_id=1))


def test_report_requires_active_signed_in_user_and_honors_password_change(client, transaction):
	assert client.get(REPORT).status_code == 401
	assert login(client).status_code == 200
	assert client.get("/api/transactions/987/report").status_code == 404
	with database.db_session() as session:
		session.query(Employee).one().must_change_password = True
	assert client.get(REPORT).status_code == 403
	with database.db_session() as session:
		session.query(Employee).one().is_active = False
	assert client.get(REPORT).status_code == 401


def test_employee_can_generate_an_empty_report_and_refresh_saved_values(client, transaction):
	with database.db_session() as session:
		session.query(Employee).one().role = "employee"
	assert login(client).status_code == 200
	response = client.get(REPORT)
	assert response.status_code == 200
	report = response.get_json()
	generated = datetime.fromisoformat(report.pop("generated_at"))
	eastern = ZoneInfo("America/New_York")
	assert generated.utcoffset() == generated.astimezone(eastern).utcoffset()
	assert abs((datetime.now(eastern) - generated).total_seconds()) < 60
	assert report == {
		"id": 1, "client_name": "North Inlet", "item_description": None,
		"status": None, "rfq_number": None, "date_received": None,
		"client_po_number": None, "supplier_po_number": None, "document_count": 0,
		"lead_time_days": None, "tracking_number": None, "shipped_date": None, "eta_date": None,
		"client_quote_currency": "USD", "client_quote_amount": None,
		"client_po_amount": None, "supplier_po_amount": None,
		"associated_costs_total": 0, "estimated_margin": None,
		"has_invoice_id": False, "quickbooks_invoice_number": None, "quickbooks_invoice_status": None, "invoiced_at": None,
		"suppliers": [], "quotes": [], "costs": [],
	}
	with database.db_session() as session:
		session.get(Transaction, 1).status = "on-hold"
	assert client.get(REPORT).get_json()["status"] == "on-hold"


def test_report_is_scoped_to_saved_transaction_fields_and_excludes_private_records(client, transaction):
	assert login(client).status_code == 200
	with database.db_session() as session:
		trx = session.get(Transaction, 1)
		trx.item_description = "Valve assemblies"
		trx.status = "shipment-clearance-delivery"
		trx.rfq_number = "RFQ-30"
		trx.date_received = date(2026, 11, 10)
		trx.client_po_number = "C-01"
		trx.supplier_po_number = "S-01"
		trx.client_quote_amount = Decimal("115.00")
		trx.client_quote_currency = " usd "
		trx.client_po_amount = Decimal("100.30")
		trx.supplier_po_amount = Decimal("90.00")
		trx.quickbooks_invoice_number = "INV-42"
		trx.quickbooks_invoice_id = "private-invoice-id"
		trx.quickbooks_invoice_status = "succeeded"
		trx.quickbooks_realm_fingerprint = "private-realm"
		trx.invoiced_at = datetime(2026, 12, 5, 2, 15)
		session.add_all([
			ShipmentInfo(transaction_id=1, lead_time_days=0, tracking_number="TN-42",
				shipped_date=date(2026, 12, 1), eta_date=date(2026, 12, 4)),
			Supplier(id=1, name="Tidemark", notes="Private note"),
			Supplier(id=2, name="Atlantic"),
			TransactionSupplierLink(transaction_id=1, supplier_id=1),
			TransactionSupplierLink(transaction_id=1, supplier_id=2),
			SupplierQuote(transaction_id=1, supplier_id=1, amount=81, currency="GBP",
				lead_time_days=5, notes="Private quote"),
			AssociatedCost(transaction_id=1, amount=Decimal("0.10"), description="Freight", status="paid"),
			AssociatedCost(transaction_id=1, amount=Decimal("0.20"), description="Crating", status="due"),
			Document(transaction_id=1, name="private.pdf", content=b"Private document", category="other"),
			ActivityLog(transaction_id=1, action="user-note", source="user_note", details="Private history"),
			Transaction(id=2, client_id=1, rfq_number="Other RFQ"),
			ShipmentInfo(transaction_id=2, tracking_number="Other tracking"),
			Supplier(id=3, name="Other supplier"),
			TransactionSupplierLink(transaction_id=2, supplier_id=3),
			SupplierQuote(transaction_id=2, supplier_id=1, amount=77, currency="USD"),
			AssociatedCost(transaction_id=2, amount=130, description="Other freight"),
			Document(transaction_id=2, name="Other document", category="other"),
		])

	response = client.get(REPORT)
	assert response.status_code == 200
	report = response.get_json()
	report.pop("generated_at")
	assert report == {
		"id": 1, "client_name": "North Inlet", "item_description": "Valve assemblies",
		"status": "shipment-clearance-delivery", "rfq_number": "RFQ-30", "date_received": "2026-11-10",
		"client_po_number": "C-01", "supplier_po_number": "S-01", "document_count": 1,
		"lead_time_days": 0, "tracking_number": "TN-42", "shipped_date": "2026-12-01", "eta_date": "2026-12-04",
		"client_quote_currency": "USD", "client_quote_amount": 115,
		"client_po_amount": 100.30, "supplier_po_amount": 90,
		"associated_costs_total": 0.30, "estimated_margin": 10,
		"has_invoice_id": True, "quickbooks_invoice_number": "INV-42", "quickbooks_invoice_status": "succeeded",
		"invoiced_at": "2026-12-04T21:15:00-05:00",
		"suppliers": ["Atlantic", "Tidemark"],
		"quotes": [{"supplier_name": "Tidemark", "amount": 81, "currency": "GBP", "lead_time_days": 5}],
		"costs": [
			{"description": "Crating", "amount": 0.20, "status": "due"},
			{"description": "Freight", "amount": 0.10, "status": "paid"},
		],
	}
	with database.db_session() as session:
		assert session.query(ActivityLog).count() == 1


def test_shipment_and_report_use_same_record_when_tracking_changes_after_delivery(client, transaction):
	assert login(client).status_code == 200
	with database.db_session() as session:
		session.get(Transaction, 1).status = "delivery-docs-submitted"
		session.add_all([
			ShipmentInfo(id=1, transaction_id=1, tracking_number="Historical"),
			ShipmentInfo(id=2, transaction_id=1, tracking_number="Current", lead_time_days=4,
				shipped_date=date(2026, 12, 1), eta_date=date(2026, 12, 5)),
		])

	url = "/api/transactions/1/shipment"
	expected = {
		"tracking_number": "Current", "lead_time_days": 4,
		"shipped_date": "2026-12-01", "eta_date": "2026-12-05",
	}
	assert client.get(url).get_json() == expected
	response = client.put(url, headers=csrf_headers(client), json={"tracking_number": "Corrected"})
	assert response.status_code == 200
	expected["tracking_number"] = "Corrected"
	assert response.get_json() == {"ok": True, "status": "delivery-docs-submitted", "shipment": expected}
	assert client.get(url).get_json() == expected
	report = client.get(REPORT).get_json()
	assert {key: report[key] for key in expected} == expected
	assert report["status"] == "delivery-docs-submitted"
	with database.db_session() as session:
		assert session.get(ShipmentInfo, 1).tracking_number == "Historical"
		assert session.get(ShipmentInfo, 2).tracking_number == "Corrected"
		activity = session.query(ActivityLog).filter_by(transaction_id=1).one()
		assert activity.action == "shipment-updated"
		assert activity.source == "server"
		assert activity.actor_employee_id == session.query(Employee).one().id
		assert "Corrected" in activity.details


@pytest.mark.parametrize("stage,existing,expected", [
	("leadtime-shipping-arrangement", False, "shipment-clearance-delivery"),
	("delivery-docs-submitted", False, "delivery-docs-submitted"),
	("Payment Received", False, "Payment Received"),
	("commercial-arrangements", True, "commercial-arrangements"),
	("on-hold", True, None),
	("Cancelled", True, None),
	("On hold pending approval", True, None),
	("Customer canceled", True, None),
	("Hold released", True, "Hold released"),
	("Awaiting payment", True, "Awaiting payment"),
	("Withholding tax", True, "Withholding tax"),
])
def test_saving_shipment_respects_workflow_stage(client, transaction, stage, existing, expected):
	assert login(client).status_code == 200
	with database.db_session() as session:
		session.get(Transaction, 1).status = stage
		if existing:
			session.add(ShipmentInfo(transaction_id=1, tracking_number="Original", eta_date=date(2026, 12, 22)))
	assert client.get("/api/transactions/1").get_json()["shipment_locked"] == (expected is None)
	response = client.put("/api/transactions/1/shipment", headers=csrf_headers(client),
		json={"tracking_number": "Updated", "eta_date": None})
	report = client.get(REPORT).get_json()
	if expected is None:
		assert response.status_code == 409
		assert report["status"] == stage
		assert report["tracking_number"] == "Original"
		assert report["eta_date"] == "2026-12-22"
	else:
		assert response.status_code == 200
		assert report["status"] == response.get_json()["status"] == expected
		assert report["tracking_number"] == "Updated"
		assert report["eta_date"] is None


@pytest.mark.parametrize("currency,client_po,supplier_po,margin", [
	(" eur ", 200, 80, None),
	("USD", None, 80, None),
	("USD", 200, None, None),
	(None, 0, 80, -80),
	("", 200, 0, 200),
	(" ", 200, 0, None),
	("US$", 200, 80, None),
])
def test_margin_only_compares_saved_dollar_pos(client, transaction, currency, client_po, supplier_po, margin):
	assert login(client).status_code == 200
	with database.db_session() as session:
		trx = session.get(Transaction, 1)
		trx.client_quote_amount = 250
		trx.client_quote_currency = currency
		trx.client_po_amount = client_po
		trx.supplier_po_amount = supplier_po
		session.add(Supplier(id=1, name="Atlantic"))
		session.add(TransactionSupplierLink(transaction_id=1, supplier_id=1))
		session.add(SupplierQuote(transaction_id=1, supplier_id=1, amount=90, currency="USD"))
	report = client.get(REPORT).get_json()
	assert report["client_quote_currency"] == {" eur ": "EUR", " ": "UNCONFIRMED", "US$": "UNCONFIRMED"}.get(currency, "USD")
	assert report["client_po_amount"] == client_po
	assert report["estimated_margin"] == margin


def test_report_keeps_one_snapshot_if_another_connection_changes_costs(tmp_path):
	engine = create_engine(f"sqlite+pysqlite:///{tmp_path / 'snapshot.sqlite'}")
	with engine.connect() as connection:
		connection.exec_driver_sql("PRAGMA journal_mode=WAL")
	Base.metadata.create_all(engine)
	with Session(engine) as setup, setup.begin():
		setup.add(Client(id=1, name="North Inlet"))
		setup.add(Transaction(id=1, client_id=1, client_po_amount=100, supplier_po_amount=80))

	select_count = 0

	def save_cost_after_summary(state):
		nonlocal select_count
		if not state.is_select:
			return
		select_count += 1
		if select_count != 2:
			return
		with Session(engine) as writer, writer.begin():
			writer.add(AssociatedCost(transaction_id=1, amount=5, description="Late charge"))

	with Session(engine) as reader:
		event.listen(reader, "do_orm_execute", save_cost_after_summary)
		report = build_transaction_report(reader, 1)
	assert report["estimated_margin"] == 20
	with Session(engine) as reader:
		assert build_transaction_report(reader, 1)["estimated_margin"] == 15
	engine.dispose()


def test_ambiguous_po_cannot_be_overwritten_or_relabelled_by_older_editors(client, transaction):
	assert login(client).status_code == 200
	with database.db_session() as session:
		trx = session.get(Transaction, 1)
		trx.client_quote_currency = "EUR"
		trx.client_po_amount = Decimal("12.34")
	url = "/api/transactions/1"
	for change in [{"client_po_amount": 100}, {"client_quote_currency": "USD"}, {"client_po_amount": None}]:
		response = client.patch(url, headers=csrf_headers(client), json={**change, "supplier_po_amount": 20})
		assert response.status_code == 409
	assert client.get(REPORT).get_json()["supplier_po_amount"] is None
	response = client.patch(url, headers=csrf_headers(client), json={"client_po_amount": 12.34, "supplier_po_amount": 9})
	assert response.status_code == 200
	report = client.get(REPORT).get_json()
	assert report["supplier_po_amount"] == 9 and report["client_po_amount"] == 12.34
	assert report["estimated_margin"] is None


@pytest.mark.parametrize("invoice_id, present", [
	("private-legacy-id", True),
	("", False),
	("   ", False),
	(" \t\r\n", False),
])
def test_legacy_invoice_presence_without_exposing_identifier(client, transaction, invoice_id, present):
	assert login(client).status_code == 200
	with database.db_session() as session:
		session.get(Transaction, 1).quickbooks_invoice_id = invoice_id
	response = client.get(REPORT)
	assert response.get_json()["has_invoice_id"] is present
	assert b"private-legacy-id" not in response.data and b"quickbooks_invoice_id" not in response.data
