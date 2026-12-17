import argparse
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
	sys.path.append(str(ROOT_DIR))

from sqlalchemy import text
from database import get_migration_engine

LOCK_TIMEOUT = "5s"

SECURITY_STATEMENTS = (
	# Preserve historical provenance while attributing all newly recorded activity.
	"""
	ALTER TABLE activity_logs
	ADD COLUMN IF NOT EXISTS source VARCHAR(16) NOT NULL DEFAULT 'legacy',
	ADD COLUMN IF NOT EXISTS actor_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
	ADD COLUMN IF NOT EXISTS actor_name VARCHAR(160);

	DO $$
	BEGIN
		IF NOT EXISTS (
			SELECT 1 FROM pg_constraint WHERE conname = 'ck_activity_logs_source'
				AND conrelid = 'activity_logs'::regclass
		) THEN
			ALTER TABLE activity_logs ADD CONSTRAINT ck_activity_logs_source
			CHECK (source IN ('legacy', 'server', 'user_note'));
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM pg_constraint WHERE conname = 'ck_activity_logs_user_note_action'
				AND conrelid = 'activity_logs'::regclass
		) THEN
			ALTER TABLE activity_logs ADD CONSTRAINT ck_activity_logs_user_note_action
			CHECK (source != 'user_note' OR action = 'user-note');
		END IF;
	END $$;
	CREATE INDEX IF NOT EXISTS ix_activity_logs_event_history
		ON activity_logs (transaction_id, created_at, id) WHERE source <> 'user_note';
	CREATE INDEX IF NOT EXISTS ix_activity_logs_note_history
		ON activity_logs (transaction_id, created_at, id) WHERE source = 'user_note';
	""",
	# Shared counters for authentication and document uploads.
	"""
	CREATE TABLE IF NOT EXISTS rate_limit_buckets (
		key_hash VARCHAR(64) PRIMARY KEY,
		attempts INTEGER NOT NULL,
		expires_at TIMESTAMP WITHOUT TIME ZONE NOT NULL
	);
	CREATE INDEX IF NOT EXISTS ix_rate_limit_buckets_expires_at ON rate_limit_buckets (expires_at);
	""",
)

STATEMENTS = [
	# transactions new columns
	"""
	ALTER TABLE transactions 
	ADD COLUMN IF NOT EXISTS client_po_number TEXT,
	ADD COLUMN IF NOT EXISTS supplier_po_number TEXT,
	ADD COLUMN IF NOT EXISTS client_po_amount NUMERIC,
	ADD COLUMN IF NOT EXISTS supplier_po_amount NUMERIC,
	ADD COLUMN IF NOT EXISTS quickbooks_invoice_status VARCHAR,
	ADD COLUMN IF NOT EXISTS quickbooks_realm_fingerprint VARCHAR(64),
	ADD COLUMN IF NOT EXISTS quickbooks_last_synced_at TIMESTAMP WITHOUT TIME ZONE;
	""",
	# documents binary storage columns
	"""
	ALTER TABLE documents
	ADD COLUMN IF NOT EXISTS mime_type TEXT,
	ADD COLUMN IF NOT EXISTS size_bytes INTEGER,
	ADD COLUMN IF NOT EXISTS content BYTEA;
	""",
    # supplier_quotes table
    """
    CREATE TABLE IF NOT EXISTS supplier_quotes (
        id SERIAL PRIMARY KEY,
        transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
        amount NUMERIC NOT NULL,
        currency VARCHAR NULL,
        lead_time_days INTEGER NULL,
        notes TEXT NULL,
        created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW()
    );
    """,
    # associated_costs table
    """
    CREATE TABLE IF NOT EXISTS associated_costs (
        id SERIAL PRIMARY KEY,
        transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        description VARCHAR NOT NULL,
        amount NUMERIC NOT NULL,
        status VARCHAR NOT NULL DEFAULT 'due',
        created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW()
    );
    """,
	# lookup indexes for common transaction detail/dashboard paths
	"""
	CREATE INDEX IF NOT EXISTS ix_transactions_client_id ON transactions (client_id);
	CREATE INDEX IF NOT EXISTS ix_transactions_date_received_id ON transactions (date_received DESC, id DESC);
	CREATE INDEX IF NOT EXISTS ix_transaction_suppliers_transaction_id ON transaction_suppliers (transaction_id);
	CREATE INDEX IF NOT EXISTS ix_transaction_suppliers_supplier_id ON transaction_suppliers (supplier_id);
	DELETE FROM transaction_suppliers duplicate
	USING transaction_suppliers canonical
	WHERE duplicate.id > canonical.id
		AND duplicate.transaction_id = canonical.transaction_id
		AND duplicate.supplier_id = canonical.supplier_id;
	CREATE UNIQUE INDEX IF NOT EXISTS uq_transaction_suppliers_transaction_supplier
		ON transaction_suppliers (transaction_id, supplier_id);
	CREATE INDEX IF NOT EXISTS ix_documents_transaction_id ON documents (transaction_id);
	CREATE INDEX IF NOT EXISTS ix_shipments_transaction_id ON shipments (transaction_id);
	CREATE INDEX IF NOT EXISTS ix_activity_logs_transaction_id ON activity_logs (transaction_id);
	CREATE INDEX IF NOT EXISTS ix_supplier_quotes_transaction_id ON supplier_quotes (transaction_id);
	CREATE INDEX IF NOT EXISTS ix_supplier_quotes_supplier_id ON supplier_quotes (supplier_id);
	CREATE INDEX IF NOT EXISTS ix_associated_costs_transaction_id ON associated_costs (transaction_id);
	""",
	*SECURITY_STATEMENTS,
	# revocable employee accounts and session lifecycle
	"""
	ALTER TABLE employees
	ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW(),
	ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMP WITHOUT TIME ZONE,
	ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP WITHOUT TIME ZONE,
	ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP WITHOUT TIME ZONE,
	ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0,
	ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
	ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

	UPDATE employees
	SET email = LOWER(TRIM(email)),
		role = CASE WHEN LOWER(role) = 'admin' THEN 'admin' ELSE 'employee' END,
		updated_at = COALESCE(updated_at, created_at, NOW());

	CREATE UNIQUE INDEX IF NOT EXISTS uq_employees_email_lower ON employees (LOWER(email));
	""",
	"""
	CREATE TABLE IF NOT EXISTS auth_sessions (
		id SERIAL PRIMARY KEY,
		employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
		token_hash VARCHAR(64) NOT NULL,
		csrf_token_hash VARCHAR(64) NOT NULL,
		expires_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
		created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
		last_seen_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
		revoked_at TIMESTAMP WITHOUT TIME ZONE
	);
	CREATE UNIQUE INDEX IF NOT EXISTS ix_auth_sessions_token_hash ON auth_sessions (token_hash);
	CREATE INDEX IF NOT EXISTS ix_auth_sessions_employee_id ON auth_sessions (employee_id);
	CREATE INDEX IF NOT EXISTS ix_auth_sessions_expires_at ON auth_sessions (expires_at);
	""",
	"""
	CREATE TABLE IF NOT EXISTS account_audit_logs (
		id SERIAL PRIMARY KEY,
		actor_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
		target_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
		action VARCHAR NOT NULL,
		details TEXT,
		created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW()
	);
	CREATE INDEX IF NOT EXISTS ix_account_audit_logs_actor_id ON account_audit_logs (actor_employee_id);
	CREATE INDEX IF NOT EXISTS ix_account_audit_logs_target_id ON account_audit_logs (target_employee_id);
	CREATE INDEX IF NOT EXISTS ix_account_audit_logs_created_at ON account_audit_logs (created_at);
	""",
	"""
	DO $$
	BEGIN
		IF NOT EXISTS (
			SELECT 1 FROM pg_constraint WHERE conname = 'ck_employees_role'
				AND conrelid = 'employees'::regclass
		) THEN
			ALTER TABLE employees
			ADD CONSTRAINT ck_employees_role CHECK (role IN ('admin', 'employee'));
		END IF;
	END $$;
	""",
	# persisted client and supplier contact records
	"""
	ALTER TABLE clients
	ADD COLUMN IF NOT EXISTS contact_name VARCHAR,
	ADD COLUMN IF NOT EXISTS email VARCHAR,
	ADD COLUMN IF NOT EXISTS phone VARCHAR,
	ADD COLUMN IF NOT EXISTS address TEXT,
	ADD COLUMN IF NOT EXISTS notes TEXT;

	ALTER TABLE suppliers
	ADD COLUMN IF NOT EXISTS contact_name VARCHAR,
	ADD COLUMN IF NOT EXISTS email VARCHAR,
	ADD COLUMN IF NOT EXISTS phone VARCHAR,
	ADD COLUMN IF NOT EXISTS website VARCHAR,
	ADD COLUMN IF NOT EXISTS address TEXT,
	ADD COLUMN IF NOT EXISTS category VARCHAR,
		ADD COLUMN IF NOT EXISTS notes TEXT;
	""",
	# enforce the documented single-company QuickBooks credential model
	"""
	CREATE TABLE IF NOT EXISTS quickbooks_tokens (
		id SERIAL PRIMARY KEY,
		singleton_key SMALLINT NOT NULL DEFAULT 1,
		realm_id VARCHAR NOT NULL,
		access_token TEXT NOT NULL,
		refresh_token TEXT NOT NULL,
		token_expires_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
		refresh_expires_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
		created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW(),
		updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW()
	);

	ALTER TABLE quickbooks_tokens
	ADD COLUMN IF NOT EXISTS singleton_key SMALLINT;

	UPDATE quickbooks_tokens
	SET singleton_key = 1
	WHERE singleton_key IS NULL;

	ALTER TABLE quickbooks_tokens
	ALTER COLUMN singleton_key SET DEFAULT 1,
	ALTER COLUMN singleton_key SET NOT NULL;

	CREATE UNIQUE INDEX IF NOT EXISTS uq_quickbooks_tokens_singleton
		ON quickbooks_tokens (singleton_key);

	DO $$
	BEGIN
		IF NOT EXISTS (
			SELECT 1 FROM pg_constraint
			WHERE conname = 'ck_quickbooks_tokens_singleton_key'
				AND conrelid = 'quickbooks_tokens'::regclass
		) THEN
			ALTER TABLE quickbooks_tokens
			ADD CONSTRAINT ck_quickbooks_tokens_singleton_key
			CHECK (singleton_key = 1);
		END IF;
	END $$;
	""",
	# realm-scoped QuickBooks mappings and durable idempotent invoice attempts
	"""
	CREATE TABLE IF NOT EXISTS quickbooks_customer_mappings (
		id SERIAL PRIMARY KEY,
		client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
		realm_fingerprint VARCHAR(64) NOT NULL,
		customer_id TEXT NOT NULL,
		created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
		updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
		CONSTRAINT uq_qb_customer_client_realm UNIQUE (client_id, realm_fingerprint)
	);
	CREATE INDEX IF NOT EXISTS ix_qb_customer_mappings_client_id
		ON quickbooks_customer_mappings (client_id);
	""",
	"""
	CREATE TABLE IF NOT EXISTS quickbooks_oauth_states (
		id SERIAL PRIMARY KEY,
		nonce_hash VARCHAR(64) NOT NULL,
		employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
		expires_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
		used_at TIMESTAMP WITHOUT TIME ZONE,
		created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW()
	);
	CREATE UNIQUE INDEX IF NOT EXISTS ix_quickbooks_oauth_states_nonce_hash
		ON quickbooks_oauth_states (nonce_hash);
	CREATE INDEX IF NOT EXISTS ix_quickbooks_oauth_states_expires_at
		ON quickbooks_oauth_states (expires_at);
	""",
	"""
	CREATE TABLE IF NOT EXISTS quickbooks_invoice_attempts (
		id SERIAL PRIMARY KEY,
		transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
		created_by_employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
		realm_fingerprint VARCHAR(64) NOT NULL,
		request_id VARCHAR(50) NOT NULL,
		payload_hash VARCHAR(64) NOT NULL,
		payload_json TEXT NOT NULL,
		status VARCHAR NOT NULL DEFAULT 'pending',
		attempt_count INTEGER NOT NULL DEFAULT 0,
		invoice_id TEXT,
		invoice_number VARCHAR,
		total_amount NUMERIC,
		currency VARCHAR(8),
		last_error_code VARCHAR,
		created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
		updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
		completed_at TIMESTAMP WITHOUT TIME ZONE,
		CONSTRAINT uq_qb_invoice_attempt_transaction UNIQUE (transaction_id),
		CONSTRAINT uq_qb_invoice_attempt_request_id UNIQUE (request_id),
		CONSTRAINT ck_qb_invoice_attempt_status
			CHECK (status IN ('pending', 'succeeded', 'unknown', 'failed'))
	);
	CREATE INDEX IF NOT EXISTS ix_qb_invoice_attempts_status
		ON quickbooks_invoice_attempts (status);
	""",
]


def verify_security_schema(conn):
	"""IF NOT EXISTS only checks names. Reject incompatible definitions before commit."""
	columns = set(conn.execute(text("""
		SELECT a.attrelid::regclass::text, a.attname, format_type(a.atttypid, a.atttypmod),
			a.attnotnull, pg_get_expr(d.adbin, d.adrelid, true)
		FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
		WHERE a.attrelid IN ('activity_logs'::regclass, 'rate_limit_buckets'::regclass)
			AND a.attnum > 0 AND NOT a.attisdropped
	""")))
	required_columns = {
		("activity_logs", "source", "character varying(16)", True, "'legacy'::character varying"),
		("activity_logs", "actor_employee_id", "integer", False, None),
		("activity_logs", "actor_name", "character varying(160)", False, None),
		("rate_limit_buckets", "key_hash", "character varying(64)", True, None),
		("rate_limit_buckets", "attempts", "integer", True, None),
		("rate_limit_buckets", "expires_at", "timestamp without time zone", True, None),
	}
	drift = [f"{table}.{name}" for table, name, *_ in required_columns - columns]

	# Compare PostgreSQL's canonical forms, including check expressions and partial predicates.
	constraints = set(conn.execute(text("""
		SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid, true)
		FROM pg_constraint
		WHERE conrelid IN ('activity_logs'::regclass, 'rate_limit_buckets'::regclass)
			AND convalidated
	""")))
	required_constraints = {
		("activity_logs", "ck_activity_logs_source",
			"CHECK (source::text = ANY (ARRAY['legacy'::character varying, 'server'::character varying, 'user_note'::character varying]::text[]))"),
		("activity_logs", "ck_activity_logs_user_note_action",
			"CHECK (source::text <> 'user_note'::text OR action::text = 'user-note'::text)"),
		("activity_logs", "activity_logs_actor_employee_id_fkey",
			"FOREIGN KEY (actor_employee_id) REFERENCES employees(id) ON DELETE SET NULL"),
		("rate_limit_buckets", "rate_limit_buckets_pkey", "PRIMARY KEY (key_hash)"),
	}
	drift.extend(name for _, name, _ in required_constraints - constraints)
	indexes = dict(conn.execute(text("""
		SELECT indexrelid::regclass::text, pg_get_indexdef(indexrelid, 0, true)
		FROM pg_index
		WHERE indrelid IN ('activity_logs'::regclass, 'rate_limit_buckets'::regclass)
			AND indisvalid AND indisready
	""")).all())
	history = "activity_logs USING btree (transaction_id, created_at, id) WHERE source::text"
	for name, definition in {
		"ix_activity_logs_event_history": f"{history} <> 'user_note'::text",
		"ix_activity_logs_note_history": f"{history} = 'user_note'::text",
		"ix_rate_limit_buckets_expires_at": "rate_limit_buckets USING btree (expires_at)",
	}.items():
		if indexes.get(name) != f"CREATE INDEX {name} ON {definition}":
			drift.append(name)
	if drift:
		raise RuntimeError("Unexpected security schema definitions: " + ", ".join(sorted(drift)))


def main(argv=None):
	parser = argparse.ArgumentParser(description="Upgrade an existing IDC database.", allow_abbrev=False)
	mode = parser.add_mutually_exclusive_group(required=True)
	mode.add_argument(
		"--security-only", action="store_true",
		help="Only add activity attribution and shared rate limits to an otherwise up-to-date database.",
	)
	mode.add_argument(
		"--full", action="store_true",
		help="Include historical data rewrites and duplicate supplier link removal.",
	)
	args = parser.parse_args(argv)
	statements = SECURITY_STATEMENTS if args.security_only else STATEMENTS
	engine = get_migration_engine()
	with engine.begin() as conn:
		conn.execute(text("SELECT set_config('lock_timeout', :timeout, true)"), {"timeout": LOCK_TIMEOUT})
		for stmt in statements:
			conn.execute(text(stmt))
		verify_security_schema(conn)
	print("Security-only upgrade completed." if args.security_only else "DDL upgrade completed.")


if __name__ == "__main__":
	main()
