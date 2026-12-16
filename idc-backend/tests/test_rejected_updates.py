from datetime import date
from decimal import Decimal

import pytest

import database
from auth_util import hash_password
from conftest import csrf_headers, login
from models import AccountAuditLog, ActivityLog, AssociatedCost, AuthSession, Client, Employee, ShipmentInfo, Transaction


def _create_employee():
	with database.db_session() as session:
		employee = Employee(
			name="Original Employee",
			email="original@idcenergy.co",
			password_hash=hash_password("Original!Password829"),
			role="employee",
			is_active=True,
			must_change_password=False,
		)
		session.add(employee)
		session.flush()
		return employee.id


def _account_state(employee_id):
	with database.db_session() as session:
		employee = session.get(Employee, employee_id)
		return {
			"employee": {column.name: getattr(employee, column.name) for column in Employee.__table__.columns},
			"sessions": [
				{column.name: getattr(record, column.name) for column in AuthSession.__table__.columns}
				for record in session.query(AuthSession).filter_by(employee_id=employee_id).order_by(AuthSession.id)
			],
			"audit_count": session.query(AccountAuditLog).filter_by(target_employee_id=employee_id).count(),
		}


@pytest.mark.parametrize(("changes", "status", "error"), [
	({
		"name": "Rejected Employee",
		"email": "rejected@idcenergy.co",
		"role": "admin",
		"is_active": False,
		"temporary_password": "password1234",
	}, 400, "weak_password"),
	({"name": "Rejected Employee", "email": "admin@idcenergy.co"}, 409, "email_exists"),
	({"email": "newidentity@idcenergy.co", "temporary_password": "NewIdentity!Password829"}, 400, "weak_password"),
])
def test_rejected_employee_updates_preserve_account_sessions_and_audit(client, app, changes, status, error):
	assert login(client).status_code == 200
	employee_id = _create_employee()
	employee_client = app.test_client()
	assert login(employee_client, "original@idcenergy.co", "Original!Password829").status_code == 200
	before = _account_state(employee_id)

	response = client.put(
		f"/auth/employees/{employee_id}",
		headers=csrf_headers(client),
		json=changes,
	)

	assert response.status_code == status
	assert response.get_json()["error"] == error
	assert _account_state(employee_id) == before
	assert employee_client.get("/auth/me").status_code == 200
	assert employee_client.get("/auth/employees").status_code == 403


def test_valid_combined_employee_update_commits_and_revokes_existing_sessions(client, app):
	assert login(client).status_code == 200
	employee_id = _create_employee()
	employee_client = app.test_client()
	assert login(employee_client, "original@idcenergy.co", "Original!Password829").status_code == 200

	response = client.put(
		f"/auth/employees/{employee_id}",
		headers=csrf_headers(client),
		json={
			"name": "Updated Employee",
			"email": "updated@idcenergy.co",
			"role": "admin",
			"temporary_password": "Replacement!Password829",
		},
	)

	assert response.status_code == 200
	assert employee_client.get("/auth/me").status_code == 401
	state = _account_state(employee_id)
	assert state["employee"]["name"] == "Updated Employee"
	assert state["employee"]["email"] == "updated@idcenergy.co"
	assert state["employee"]["role"] == "admin"
	assert state["employee"]["must_change_password"] is True
	assert all(record["revoked_at"] is not None for record in state["sessions"])
	assert state["audit_count"] == 1
	assert login(app.test_client(), "updated@idcenergy.co", "Replacement!Password829").status_code == 200


def _create_transaction():
	with database.db_session() as session:
		client = Client(name="Atomic Update Client")
		session.add(client)
		session.flush()
		transaction = Transaction(client_id=client.id, status="rfq-from-client")
		session.add(transaction)
		session.flush()
		return transaction.id


@pytest.mark.parametrize("endpoint", ["shipment", "shipment/details"])
@pytest.mark.parametrize("changes", [
	{"eta_date": "2026-07-09", "tracking_number": "REJECTED"},
	{"shipped_date": "2026-07-23", "tracking_number": "REJECTED"},
])
def test_rejected_partial_shipment_update_preserves_details_status_and_history(client, endpoint, changes):
	assert login(client).status_code == 200
	transaction_id = _create_transaction()
	with database.db_session() as session:
		session.add(ShipmentInfo(
			transaction_id=transaction_id,
			tracking_number="ORIGINAL",
			shipped_date=date(2026, 7, 10),
			eta_date=date(2026, 7, 22),
		))

	response = client.put(
		f"/api/transactions/{transaction_id}/{endpoint}",
		headers=csrf_headers(client),
		json=changes,
	)

	assert response.status_code == 400
	assert response.get_json()["error"] == "eta_before_shipped_date"
	with database.db_session() as session:
		shipment = session.query(ShipmentInfo).filter_by(transaction_id=transaction_id).one()
		assert shipment.tracking_number == "ORIGINAL"
		assert shipment.shipped_date == date(2026, 7, 10)
		assert shipment.eta_date == date(2026, 7, 22)
		assert session.get(Transaction, transaction_id).status == "rfq-from-client"
		assert session.query(ActivityLog).filter_by(transaction_id=transaction_id).count() == 0


@pytest.mark.parametrize("changes", [
	{"description": "REJECTED", "amount": None},
	{"description": "REJECTED", "amount": "50.00", "status": None},
])
def test_rejected_cost_update_preserves_all_fields_and_history(client, changes):
	assert login(client).status_code == 200
	transaction_id = _create_transaction()
	with database.db_session() as session:
		cost = AssociatedCost(transaction_id=transaction_id, description="Original cost", amount=Decimal("25.00"), status="due")
		session.add(cost)
		session.flush()
		cost_id = cost.id

	response = client.patch(
		f"/api/transactions/{transaction_id}/costs/{cost_id}",
		headers=csrf_headers(client),
		json=changes,
	)

	assert response.status_code == 400
	with database.db_session() as session:
		cost = session.get(AssociatedCost, cost_id)
		assert cost.description == "Original cost"
		assert cost.amount == Decimal("25.00")
		assert cost.status == "due"
		assert session.query(ActivityLog).filter_by(transaction_id=transaction_id).count() == 0
