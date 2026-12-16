import database
from auth_util import hash_password
from conftest import csrf_headers, login
from models import ActivityLog, Employee


def _create_transaction(client):
	created_client = client.post(
		"/api/clients", headers=csrf_headers(client), json={"name": "Audit Provenance Client"},
	).get_json()
	return client.post(
		"/api/transactions", headers=csrf_headers(client), json={"client_id": created_client["id"]},
	).get_json()["id"]


def test_employee_cannot_impersonate_server_events_or_override_note_actor(client):
	assert login(client).status_code == 200
	transaction_id = _create_transaction(client)
	with database.db_session() as session:
		employee = Employee(
			name="Operations Employee", email="notes@idcenergy.co",
			password_hash=hash_password("ExampleEmployeePass92!"), role="employee",
			is_active=True, must_change_password=False,
		)
		session.add(employee)
		session.flush()
		employee_id = employee.id
	assert login(client, "notes@idcenergy.co", "ExampleEmployeePass92!").status_code == 200
	url = f"/api/transactions/{transaction_id}/activity"
	for payload in (
		{"action": "invoice-created", "details": "QB Invoice #FAKE created; by Primary Admin"},
		{"details": "A note", "source": "server"},
		{"details": "A note", "actor_employee_id": 1, "actor_name": "Primary Admin"},
		{"action": "user-note", "details": "   "},
	):
		assert client.post(url, headers=csrf_headers(client), json=payload).status_code == 400

	note = client.post(url, headers=csrf_headers(client), json={"details": "  Awaiting carrier confirmation.  "})
	assert note.status_code == 201
	events = client.get(url).get_json()["items"]
	user_note = next(item for item in events if item["source"] == "user_note")
	assert user_note["action"] == "user-note"
	assert user_note["details"] == "Awaiting carrier confirmation."
	assert user_note["actor_employee_id"] == employee_id
	assert user_note["actor_name"] == "Operations Employee"
	assert not any(item["action"] == "invoice-created" for item in events)


def test_server_events_have_actors_while_historical_activity_stays_legacy(client):
	assert login(client).status_code == 200
	transaction_id = _create_transaction(client)
	with database.db_session() as session:
		session.add(ActivityLog(
			transaction_id=transaction_id, action="invoice-created", details="Historical unverifiable record",
		))
		session.get(Employee, 1).name = "Renamed Admin"

	events = client.get(f"/api/transactions/{transaction_id}/activity").get_json()["items"]
	created = next(item for item in events if item["action"] == "transaction-created")
	assert created["source"] == "server"
	assert created["actor_employee_id"] == 1
	assert created["actor_name"] == "Primary Admin"
	legacy = next(item for item in events if item["action"] == "invoice-created")
	assert legacy["source"] == "legacy"
	assert legacy["actor_employee_id"] is None
	assert legacy["actor_name"] is None

	assert client.patch(
		f"/api/transactions/{transaction_id}", headers=csrf_headers(client),
		json={"client_po_amount": 1200},
	).status_code == 200
	with database.db_session() as session:
		updated = session.query(ActivityLog).filter_by(action="transaction-updated").one()
		assert updated.source == "server"
		assert updated.actor_employee_id == 1
		assert updated.actor_name == "Renamed Admin"
		assert "client_po_amount" in updated.details


def test_note_flood_cannot_push_workflow_events_out_of_visible_history(client):
	assert login(client).status_code == 200
	transaction_id = _create_transaction(client)
	with database.db_session() as session:
		session.add(ActivityLog(transaction_id=transaction_id, action="historical-workflow-event"))
	url = f"/api/transactions/{transaction_id}/activity"
	headers = csrf_headers(client)
	for index in range(205):
		assert client.post(url, headers=headers, json={"details": f"Flood note {index}"}).status_code == 201
	events = client.get(url).get_json()["items"]
	assert sum(item["source"] == "user_note" for item in events) == 50
	assert any(item["action"] == "transaction-created" for item in events)
	assert any(item["action"] == "historical-workflow-event" for item in events)
	assert len(events) == 52
	assert [item["id"] for item in events] == sorted((item["id"] for item in events), reverse=True)


def test_old_financial_followup_is_a_noop_and_cannot_forge_a_second_event(client):
	assert login(client).status_code == 200
	url = f"/api/transactions/{_create_transaction(client)}"
	headers = csrf_headers(client)
	assert client.patch(url, json={"client_po_amount": 123}, headers=headers).status_code == 200
	before = client.get(url + "/activity").get_json()["items"]
	assert sum(entry["action"] == "transaction-updated" for entry in before) == 1
	body = {"action": "financials-updated", "details": "client:456, supplier:0"}
	assert client.post(url + "/activity", headers=headers, json=body).status_code == 204
	assert client.get(url + "/activity").get_json()["items"] == before
	assert client.get(url).get_json()["client_po_amount"] == 123
