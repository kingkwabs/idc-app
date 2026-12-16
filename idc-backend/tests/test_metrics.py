from conftest import csrf_headers, login


def _create_transaction(client, client_id: int, status: str, currency: str = "USD") -> int:
	created = client.post(
		"/api/transactions",
		headers=csrf_headers(client),
		json={
			"client_id": client_id,
			"item_description": f"Metric test: {status}",
			"client_quote_amount": 100,
			"client_quote_currency": currency,
		},
	)
	assert created.status_code == 201
	transaction_id = created.get_json()["id"]
	updated = client.patch(
		f"/api/transactions/{transaction_id}",
		headers=csrf_headers(client),
		json={"status": status, "status_reason": "Metric classification test"},
	)
	assert updated.status_code == 200
	return transaction_id


def test_active_metrics_use_terminal_workflow_states(client):
	assert login(client).status_code == 200
	created_client = client.post(
		"/api/clients",
		headers=csrf_headers(client),
		json={"name": "Metric Client"},
	).get_json()
	created_supplier = client.post(
		"/api/suppliers",
		headers=csrf_headers(client),
		json={"name": "Metric Supplier"},
	).get_json()

	active_rfq = _create_transaction(client, created_client["id"], "rfq-from-client")
	active_shipment = _create_transaction(client, created_client["id"], "shipment-clearance-delivery", "EUR")
	cancelled = _create_transaction(client, created_client["id"], "cancelled", "GHS")
	_create_transaction(client, created_client["id"], "loans-cleared")

	summary = client.get("/api/transactions/summary").get_json()
	assert summary["active_count"] == 2

	metrics = client.get("/api/clients/metrics").get_json()["items"]
	assert metrics == [{
		"id": created_client["id"],
		"name": "Metric Client",
		"active_transactions": 2,
		"completed_transactions": 1,
		"total_revenue": 400.0,
		"value_by_currency": [
			{"currency": "EUR", "amount": 100.0},
			{"currency": "GHS", "amount": 100.0},
			{"currency": "USD", "amount": 200.0},
		],
	}]

	link_url = f"/api/transactions/{cancelled}/suppliers"
	assert client.post(
		link_url,
		headers=csrf_headers(client),
		json={"supplier_id": created_supplier["id"]},
	).status_code == 201
	assert client.get("/api/suppliers/summary").get_json()["engaged_suppliers"] == 0

	assert client.post(
		f"/api/transactions/{active_shipment}/suppliers",
		headers=csrf_headers(client),
		json={"supplier_id": created_supplier["id"]},
	).status_code == 201
	assert client.get("/api/suppliers/summary").get_json()["engaged_suppliers"] == 1
	assert active_rfq > 0


def test_hub_filters_and_queues_use_the_complete_matching_register(client):
	from datetime import date

	import database
	from models import Client, ShipmentInfo, Transaction

	assert login(client).status_code == 200
	with database.db_session() as session:
		session.add_all([Client(id=1, name="North"), Client(id=2, name="North Sea")])
		session.add_all([
			Transaction(id=1, client_id=1, item_description="Seal kit", client_quote_amount=100, client_po_amount=80,
				status="shipment-clearance-delivery", client_quote_currency="usd"),
			Transaction(id=2, client_id=1, rfq_number="R-42", client_quote_amount=300,
				status="director-approval", client_quote_currency="EUR"),
			Transaction(id=3, client_id=1, client_po_number="PO-42", status="on-hold"),
			Transaction(id=4, client_id=1, status="cancelled"),
			Transaction(id=5, client_id=2, status="director-approval"),
			Transaction(id=6, client_id=1, status=None),
		])
		session.add_all([ShipmentInfo(transaction_id=1, eta_date=date(2026, 12, day)) for day in (17, 21)])

	base = "/api/transactions"
	filtered = client.get(base + "?client_id=1&scope=active&size=1&page=2").get_json()
	assert len(filtered["items"]) == 1
	assert filtered["total"] == 4
	assert filtered["counts"] == {"all": 5, "active": 4, "hold": 1, "transit": 1, "closed": 1}
	assert client.get(base + "?q=42").get_json()["total"] == 2
	assert client.get(base + "?q=SEAL&scope=transit").get_json()["total"] == 1
	assert client.get(base + "?q=%25").get_json()["total"] == 0
	assert client.get(base + "?scope=unknown").status_code == 400
	assert client.get(base + "/summary?client_id=-1").status_code == 400
	summary = client.get(base + "/summary?client_id=1").get_json()
	assert summary["transit_count"] == summary["approval_count"] == 1
	assert summary["active_count"] == 4
	assert summary["total_count"] == 5
	assert summary["value_by_currency"] == [
		{"currency": "EUR", "amount": 300, "ordered": 0},
		{"currency": "USD", "amount": 80, "ordered": 80},
	]
	assert summary["shipments"] == [{"id": 1, "date": "2026-12-21", "client": "North", "description": "Seal kit"}]
	assert [item["id"] for item in summary["approvals"]] == [2]
