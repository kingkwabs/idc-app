# IDC Energy Deployment Guide

## Review and rollout for the transaction release

**Hold the production merge and deployment until the changes and this plan have been reviewed and approved.** This release keeps the existing UI. It adds internal management reports, General and categorized attachments, editable shipments and the security controls below. The redesign is excluded.

### Before approval

- Live metadata checked Dec 16, 2026 EST showed Render **idc-app**, root `./idc-backend`, auto-deploy on commits to `main`, pre-deploy set to the bare historical upgrade and live commit `3495851` (same backend tree as `c5b79c6`). The Blueprint name differs. Confirm service identity and Blueprint linkage before applying any settings. Never create a parallel production service by syncing this file blindly. GitHub shows two Vercel projects, `idc-app` and `idc-app-x98w`. Verify domain ownership and deployment controls for both.
- Check the exact candidate commit, CI and both [repository scans](#release-security-gate). Recheck the deployed revisions, deployment triggers and rollback targets for Render and every Vercel project attached to this repository. Treat a merge into a production branch as a deployment.
- Use a local or isolated test API with fictional transactions. Vercel preview builds use the same rewrite to the live Render service as production. Keep real logins and writes out of previews.
- Verify that the target schema matches the preceding release, including employee sessions, QuickBooks and document tables. Check actual document byte totals against the [upload limits](#abuse-controls-and-capacity). Confirm proxy attribution, TLS and secrets, including the existing QuickBooks encryption key. Record which release and configuration can be restored without exposing secrets.

### After approval

1. Pause automatic production deploys and Blueprint sync, or arrange an equivalent controlled rollout. Verify that the frontend can be held until the API passes its checks. Stop before merging if deployment order cannot be controlled.
2. Rehearse the [database cutover](#database-role-and-migration-cutover) on a protected, isolated restore. Verify both the previous and candidate releases with restricted credentials. Schedule a quiet window in Eastern time, take a fresh RDS snapshot and confirm the restore path. Stop on schema drift, missing grants, an untested rollback or a failed snapshot.
3. Apply only the two security changes below to the **existing database**. Verify legacy rows, new indexes, counter access and permissions before releasing the backend. No transaction, shipment or document copy is required.
4. Merge only the reviewed candidate after the gates pass. Deploy Render first with the restricted identity. Verify the running revision, `/live`, `/health`, sign-in and an authenticated transaction report. Check the document list for `upload_policy` and transaction details for `deletion_protected`. Wait for all old workers to drain. Readiness checks the release columns and critical grants. It does not verify other workflows or data correctness.
5. Release the matching Vercel build only after the API passes. Ask staff to refresh open tabs. Verify a financial save records exactly one server event. Check saved values before retrying. Verify [role and browser checks](#frontend-on-vercel) and the workflows below. Monitor sign-in errors, 429s, 5xx responses, database locks and upload failures before restoring normal deployment settings.

Use a designated test transaction for authorized writes. Check both employee and administrator access. Preview, print and download the report, comparing saved references, supplier costs, margin and Eastern timestamp. Upload a General PDF or saved email before any RFQ file. Check PO number validation, then correct tracking and ETA, reload and compare the report and attributed history. Confirm sign-out. Exercise invoicing only in an isolated QuickBooks sandbox.

### Stop and rollback

1. Stop on failed probes, rollout skew, unexpected 429s, login failures, lost writes or invoice discrepancies. Freeze rollout and writes at **all** entry points including direct API and background clients. Drain requests and reconcile any pending or unknown invoices before retrying. If a write freeze cannot be enforced, do not start the cutover.
2. Keep a healthy candidate API. Restore a verified, corrected frontend first or serve a maintenance page on every domain. **Legacy builds are for isolated maintenance only.** The old frontend labels client POs as USD even when currency is unconfirmed. Do not reopen financial workflows or route users to that frontend. Confirm the domain targets and refresh open tabs. If the backend also fails, stay in maintenance until a tested replacement is available.
3. Before cutover, record immutable frontend and backend artifact IDs, commit, config version, environment groups, start command, health path, IAM identity and database target without credentials. [Render rollback](https://render.com/docs/rollbacks) restores the target's start command and service variables. Groups can differ. Never roll back blindly to the current live deploy. Its previous settings could re-enable the master login or log OAuth queries. Prefer a separately staged and retained build with the restricted settings and the write fixes. A prior code revision alone is insufficient.
4. For an isolated compatibility rehearsal of the previous source, use the candidate's single `startCommand` in [render.yaml](render.yaml) from `idc-backend` on **either** revision. Its query-free format is inline. Require the verified CA bundle, `DB_SSLMODE=verify-full`, explicit `DB_USE_CLUSTER_MASTER_SECRET=false`, restricted runtime secret only, no migration secret or pre-deploy command, same session and QuickBooks keys. Confirm the effective config **before traffic**. [Blueprint sync](https://render.com/docs/blueprint-spec) skips existing-service updates for `sync: false` entries. Validate those privately. Keep the legacy API entirely off public traffic. It lacks atomic write protections and logs exception details on readiness failures even with query-free access logs. Use synthetic credentials and restricted logs during the isolated rehearsal. If no safe backend is retained, fix forward under maintenance.
5. Reopen only on a corrected pair of builds. Verify revision, sanitized access and application logs (including a simulated readiness failure in isolation), liveness, database access, sign-in, permissions and the mixed-version checks below. Retain all additive schema objects, including history and counters. For actual data damage restore the snapshot separately and reconcile intervening writes before any approved database switch. Never drop columns or rewind the live database as an application rollback.

### Mixed-version checks in isolation

- Old tab and candidate API. Confirm a shipment with `PUT /api/transactions/{id}/shipment`. The newest row should match the report, with no status regression. Check a financial PATCH saved once. The old follow-up `financials-updated` request is ignored because the server already records the update. Never trust a browser to supply the audit event.
- Updated tab and candidate API. Confirm and correct via `PUT /api/transactions/{id}/shipment/details`. A rejected partial ETA must leave dates, tracking, stage and history unchanged.
- Updated tab and prior API. Both valid and invalid edits on the new URL must return 404 without mutations. Never retry via the old URL. Unconfirmed responses require reloading and checking the saved data. The old API also lacks report and upload policy support.
- Verify an admin sees Delete only on an ordinary transaction with explicit `deletion_protected: false`. Omit the flag to simulate the previous API and confirm Delete stays hidden. Verify an attempt-only invoice reference hides Delete and the candidate API rejects stale deletion requests with 409. A tab that previously received an unprotected result can remain open across rollback. Never expose the legacy API to these requests.
- Freeze writes before switching back. Drain workers, close or reload old tabs and confirm the correct versions on each domain. Previously served JS cannot be revoked by changing an alias. Keep old employee, cost and shipment mutations offline until a backend with atomic validation is serving all traffic.

## Release security gate

Before any production push, both repository scans must pass:

```bash
cd idc-backend
python scripts/check_repository_secrets.py
python scripts/check_repository_secrets.py --history
```

The history scan intentionally blocks deployment when a credential was committed and later deleted. Rotate or revoke the credential first, remove the file from every reachable Git commit, have collaborators re-clone after the force-push, and rerun the scan. Never treat deletion from the latest commit as revocation.

## Backend on Render

Deploy from the repository root with `render.yaml`. The service uses `idc-backend` as its root directory, installs `requirements-runtime.txt`, downloads the AWS RDS CA bundle, and starts Gunicorn with query-free access logging. Schema migrations run first in a **separate migration environment**, with a separate AWS identity. The web service must not be able to retrieve migration or master credentials.

The health endpoints are:

- `/live` for process liveness;
- `/health` for database readiness.

### Required Render secrets

Configure these as secret values, not committed files:

```text
DB_SECRET_NAME
DB_HOST
DB_PORT
DB_NAME
DB_SCHEMA
DB_RUNTIME_USER
DB_CLUSTER_ARN
AWS_ACCESS_KEY_ID
AWS_SECRET_ACCESS_KEY
JWT_SECRET
QB_CLIENT_ID
QB_CLIENT_SECRET
QB_TOKEN_ENCRYPTION_KEY
```

`DB_SECRET_NAME` identifies application credentials, or a stable configuration secret with `db_credentials_secret_arn`/`db_credentials_secret_name` pointing at a rotating **restricted application user** secret. Credentials are fetched for each physical connection, so rotation does not require a deployment. `DB_CLUSTER_ARN` supplies missing host/port/database metadata only. It never selects the cluster's master secret. Remove `rds_master_secret_*` references. Explicitly set `DB_USE_CLUSTER_MASTER_SECRET=false` during the transition and rollback window because the preceding build defaults to master credentials. The new API rejects a true value.

The AWS identity used by Render needs only the permissions required to:

- read the stable application configuration secret;
- read the explicitly referenced application-user secret;
- call `rds:DescribeDBClusters` only if connection metadata comes from the cluster.

Remove access to master and migration secrets from that AWS policy. Production connections fail closed if the login/effective role has administrative memberships, database/schema CREATE rights, or owns application tables. Do not grant the runtime role membership in the migration role.

### Database role and migration cutover

The release assumes an otherwise current schema. The scoped upgrade adds `source`, `actor_employee_id` and `actor_name` to `activity_logs`, plus attribution constraints and two history indexes. Existing activity defaults to `legacy` with no inferred actor. The new `rate_limit_buckets` table and expiry index store shared counters for sign-in, reauthentication and uploads. Reports and shipment edits use existing business records.

1. Use an administrator outside the web service to prepare a migration role that owns the application objects, and a separate runtime login role with no administrative powers. Set passwords privately; do not put them in scripts or command history. Audit existing ownership before transferring individual application objects.
2. Revoke schema CREATE from `PUBLIC` where necessary. Grant the runtime role CONNECT to the application database, USAGE on the application schema, SELECT/INSERT/UPDATE/DELETE on its tables, and USAGE/SELECT on its sequences. The runtime role must not own the database, schema, tables, or sequences. Grant schema CREATE and existing object ownership only to the migration role.
3. Configure the migration role's default privileges so new application tables grant runtime SELECT/INSERT/UPDATE/DELETE and new sequences grant runtime USAGE/SELECT. These defaults apply to objects created by that migration role; do not assume a grant on existing tables covers future tables.
4. Store the identities in separate Secrets Manager secrets. Verify secret access and any required KMS decrypt permissions separately. Give the isolated runner its own AWS identity, region, database metadata, `DB_MIGRATION_SECRET_NAME`, `DB_SSLMODE=verify-full` and `DB_SSLROOTCERT` pointing at its RDS CA bundle. Keep migration credentials off Render. Pin both processes independently to the same reviewed writer using `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_SCHEMA` and `DB_RUNTIME_USER`. Supply `DB_MIGRATION_USER` only on the runner. Both roles must have a single effective non-system schema in `current_schemas(false)`, the intended login as current user and the same database. Check for any shadowing objects first. Confirm ownership, unique secret references and effective users without printing credentials. The old code cannot enforce these checks itself. The migration role needs ownership of `activity_logs`, REFERENCES on `employees(id)` and schema USAGE/CREATE.
5. Disable the previous Render pre-deploy command in the dashboard before changing credentials. Prepare the restricted configuration above. Drain the old workers behind the write freeze. Remove access to elevated secrets before admitting traffic. Verify the rollback build can start with only the restricted configuration.
6. From `idc-backend` in the isolated runner at the reviewed revision, run the following command once. The two changes commit together. ALTER and index creation can block concurrent operations. Pause writes, drain long transactions and rehearse under realistic load. Allow at most five seconds per lock acquisition, with the 30-second statement timeout left enabled. Measure both on the restore. Verify the exact deployed Aurora PostgreSQL version on that restore. The definition check compares PostgreSQL catalog output tested on 17.12 and can reject equivalent definitions on another version. Investigate a mismatch before proceeding. Review unexpected table definitions, incomplete indexes or constraints, check that the legacy row count is preserved and that the new object definitions match this revision. On a timeout or any error, stop and investigate before retrying.

```sh
python scripts/ddl_upgrade.py --security-only
```

Before releasing traffic, use the restricted role to verify table and sequence grants against the expected schema. Verify that creating a table is denied on the restore. After rollout check `/health` and a synthetic sign-in on the isolated service. Test a counter write, a transaction update with attributed history and its readback. On a second isolated pass verify the migration preserves both existing counters and actor information. Check the restore procedure independently, including application encryption keys. The command neither provisions roles nor grants permissions. Bare invocation fails before connecting. The explicit `--full` upgrade also performs historical employee normalization, supplier link cleanup and QuickBooks checks. Reserve that path for a separately reviewed upgrade.

Do not configure legacy `APP_USER` or `APP_PASS` values. Authentication uses employee rows, opaque server-side sessions, and administrator-created accounts.

### First administrator

Normal accounts must be created from **Administration > Employees**. On a new database with no usable administrator, open a Render shell and run the guarded bootstrap once:

```bash
export NEW_EMPLOYEE_NAME="Initial Administrator"
export NEW_EMPLOYEE_EMAIL="admin@idcenergy.co"
export NEW_EMPLOYEE_ROLE="admin"
read -rsp "Temporary password: " NEW_EMPLOYEE_PASSWORD && export NEW_EMPLOYEE_PASSWORD
python scripts/add_employee.py
unset NEW_EMPLOYEE_PASSWORD
```

The script uses the restricted runtime database credentials, validation, password policy, and Argon2 hashing as the application. It creates an admin that must change its temporary password at first sign-in and refuses to run when an active admin already exists. `ALLOW_ADDITIONAL_ADMIN_BOOTSTRAP=true` is an explicit emergency-recovery override; remove it immediately after use.

### Required Render configuration

The tracked `render.yaml` defines the non-secret production values, including:

```text
APP_ENV=production
FRONTEND_URL=https://www.idcenergy.co
CORS_ORIGINS=https://www.idcenergy.co,https://idcenergy.co
SESSION_COOKIE_SECURE=true
DB_SSLMODE=verify-full
QB_REDIRECT_URI=https://idc-app.onrender.com/quickbooks/callback
QB_OPERATIONS_ENABLED=false
QB_ENVIRONMENT=production
QB_SERVICE_ITEM_NAME=Services
```

Keep `QB_OPERATIONS_ENABLED=false` on Render for this release. Only `true` enables the QuickBooks routes, including status, OAuth and invoice creation. Pausing preserves the existing connection data, prices and reports. After separate sandbox reconciliation and approval, set it to `true` and redeploy the API. To pause again, set it to `false` and redeploy.

Confirm `QB_SERVICE_ITEM_NAME` matches the intended active QuickBooks `Service` item before enabling invoicing. Preserve the Fernet encryption key separately from the database backup.

The full schema upgrade intentionally fails if it finds multiple legacy QuickBooks token rows. Reconcile those rows manually rather than allowing a deployment to guess which company credential should survive.

### Abuse controls and capacity

Rate limits use atomic PostgreSQL counters shared across workers. Attempts are committed independently of the request outcome; successful sign-in does not clear the abuse budget. The defaults are 100 password checks per client IP and 10 login attempts per account per 900 seconds. Current-password reauthentication shares a separate five-attempt account budget across email/password changes per 900 seconds. Configure `LOGIN_IP_RATE_LIMIT_ATTEMPTS`, `LOGIN_RATE_LIMIT_ATTEMPTS`, `LOGIN_RATE_LIMIT_WINDOW_SECONDS`, `REAUTH_RATE_LIMIT_ATTEMPTS`, and `REAUTH_RATE_LIMIT_WINDOW_SECONDS` to change that policy.

`TRUSTED_PROXY_CIDRS` must contain only verified forwarding-proxy networks for the actual deployment. Forwarded addresses are ignored unless the connected peer is trusted, and the chain is read from right to left until its first untrusted hop. An empty value uses the peer address, which may group traffic behind a hosting proxy into one budget. Confirm the trust boundary from provider configuration, then reproduce both paths with fictional accounts in isolation. Check two distinct source addresses, a shared office address, spoofed headers and a peak 15-minute login burst. Stop if unrelated users share one proxy budget or the office burst exceeds the approved limit. Verify client attribution through both the Vercel proxy and direct Render endpoint before choosing limits; never use a catch-all network to make attribution work.

Documents default to eight MiB per file, 100 records/128 MiB per transaction, and one GiB across stored content. Every employee has a 30-upload/900-second budget, including metadata records. `MAX_DOCUMENT_BYTES`, `MAX_DOCUMENTS_PER_TRANSACTION`, `MAX_TRANSACTION_DOCUMENT_BYTES`, `MAX_DOCUMENT_STORAGE_BYTES`, `MAX_DOCUMENT_UPLOADS_PER_WINDOW`, and `DOCUMENT_UPLOAD_WINDOW_SECONDS` configure these limits. Global capacity is checked under a PostgreSQL transaction lock, including actual legacy binary lengths. Existing content is retained when over a new limit; additional uploads are rejected until capacity is available.

QuickBooks HTTP connect/read timeouts default to three/fifteen seconds, covering OAuth discovery as well as token/API calls. `QB_HTTP_CONNECT_TIMEOUT_SECONDS` and `QB_HTTP_READ_TIMEOUT_SECONDS` may change these within the enforced 30/60-second maxima. Pending and unknown invoice outcomes block further submissions. Reconcile legacy failed attempts too. Keep invoicing closed until the [sandbox checks](QUICKBOOKS_CHECKLIST.md) pass. If unverified workflows cannot be isolated, hold the release.

On a protected restore only, run the following read-only query. Compare totals with the actual configured limits and expected upload volumes, including a maximum-size next file. Measure concurrent uploads against that restore because each global check scans document lengths under a shared lock. Stop if headroom or acceptable latency cannot be demonstrated. Capacity and proxy settings need owner sign-off.

```sql
WITH usage_by_order AS (
  SELECT transaction_id, count(*) AS records, coalesce(sum(length(content)),0) AS bytes
  FROM documents GROUP BY transaction_id
)
SELECT coalesce(sum(bytes),0) AS stored_bytes, max(bytes) AS largest_order,
       max(records) AS most_records,
       count(*) FILTER (WHERE records >= 100 OR bytes + 8388608 > 134217728) AS constrained_orders
FROM usage_by_order;
```

Readiness uses transaction-local read-only mode on PostgreSQL, zero-row column checks and fixed privilege probes. Lock waits are limited to 250 ms and each probe statement to one second. Each worker allows one outstanding probe. The handler waits up to two seconds including pool checkout, secret retrieval and connection validation. A timeout or overlapping probe returns generic HTTP 503. A timed-out check retains its slot through cleanup and cannot publish a late success. This bounds request waiting and concurrent work. It cannot cancel a blocked driver or AWS call. If the dependency never returns, readiness stays degraded on that worker until recovery or a controlled restart. Measure cold starts, contention and probe frequency on the isolated service before releasing traffic. Check recovery with a fresh probe. Investigate degraded readiness through authorized operational diagnostics without logging secrets.

### Local verification

Run `python -m pytest -q tests`, `pip-audit -r requirements.txt`, and Bandit before release. The dependency audit includes runtime and development tools. The PostgreSQL migration, privilege, and concurrency tests run in CI against an isolated PostgreSQL 17 service. Locally they run only when `IDC_TEST_DATABASE_URL` points to a disposable **local** database named `idc_security_test`; no application or production URL is accepted. Frontend checks are `npm ci`, `npm test`, `npm run build:check`, `npm run lint`, and full `npm audit --audit-level=moderate`, using Node 22.22.2 or newer supported releases.

## Frontend on Vercel

Import `idc-operations-hub` as the Vercel project root. The production frontend calls same-origin `/api/*` paths; `vercel.json` proxies those requests to `https://idc-app.onrender.com`. This keeps authentication cookies first-party at `www.idcenergy.co`.

`VITE_API_BASE` is only used by the local Vite development server. It is intentionally ignored by production builds, where the same-origin proxy is required for cookie authentication.

After deployment, verify:

1. `https://www.idcenergy.co/privacy-policy` and `/eula` load without authentication.
2. An administrator can sign in and load Transactions, Clients, Suppliers, Employees, and QuickBooks.
3. A normal employee cannot load Employees or QuickBooks administration.
4. Browser responses set `Secure`, `HttpOnly` session cookies and mutations send `X-CSRF-Token`.
5. Render `/health` reports the database as connected.

## QuickBooks URLs

Register these exact production values with Intuit:

```text
Host domain: idcenergy.co
Launch URL: https://www.idcenergy.co/quickbooks
Connect/reconnect URL: https://www.idcenergy.co/quickbooks
Disconnect URL: https://www.idcenergy.co/quickbooks/disconnected
OAuth redirect URL: https://idc-app.onrender.com/quickbooks/callback
Privacy Policy: https://www.idcenergy.co/privacy-policy
EULA: https://www.idcenergy.co/eula
```

Complete `QUICKBOOKS_CHECKLIST.md` in sandbox before authorizing the production company or creating a live invoice.
