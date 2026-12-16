# IDC Energy Deployment Guide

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
DB_CLUSTER_ARN
AWS_ACCESS_KEY_ID
AWS_SECRET_ACCESS_KEY
JWT_SECRET
QB_CLIENT_ID
QB_CLIENT_SECRET
QB_TOKEN_ENCRYPTION_KEY
```

`DB_SECRET_NAME` identifies application credentials, or a stable configuration secret with `db_credentials_secret_arn`/`db_credentials_secret_name` pointing at a rotating **restricted application user** secret. Credentials are fetched for each physical connection, so rotation does not require a deployment. `DB_CLUSTER_ARN` supplies missing host/port/database metadata only. It never selects the cluster's master secret. Remove the obsolete `DB_USE_CLUSTER_MASTER_SECRET` setting and `rds_master_secret_*` references.

The AWS identity used by Render needs only the permissions required to:

- read the stable application configuration secret;
- read the explicitly referenced application-user secret;
- call `rds:DescribeDBClusters` only if connection metadata comes from the cluster.

Remove access to master and migration secrets from that AWS policy. Production connections fail closed if the login/effective role has administrative memberships, database/schema CREATE rights, or owns application tables. Do not grant the runtime role membership in the migration role.

### Database role and migration cutover

Before deploying these changes:

1. Use an administrator outside the web service to prepare a migration role that owns the application objects, and a separate runtime login role with no administrative powers. Set passwords privately; do not put them in scripts or command history. Audit existing ownership before transferring individual application objects.
2. Revoke schema CREATE from `PUBLIC` where necessary. Grant the runtime role CONNECT to the application database, USAGE on the application schema, SELECT/INSERT/UPDATE/DELETE on its tables, and USAGE/SELECT on its sequences. The runtime role must not own the database, schema, tables, or sequences. Grant schema CREATE and existing object ownership only to the migration role.
3. Configure the migration role's default privileges so new application tables grant runtime SELECT/INSERT/UPDATE/DELETE and new sequences grant runtime USAGE/SELECT. These defaults apply to objects created by that migration role; do not assume a grant on existing tables covers future tables.
4. Store the two identities in separate Secrets Manager secrets. Give the isolated migration runner access to its secret; give Render access only to the runtime configuration/application secret. Do not configure `DB_MIGRATION_SECRET_NAME` or migration AWS credentials on the web service.
5. In the isolated runner, configure its AWS identity, TLS settings, connection metadata and `DB_MIGRATION_SECRET_NAME`, then run `python scripts/ddl_upgrade.py` from `idc-backend`. The command refuses to fall back to runtime credentials. Its migration is repeatable and preserves historical activity as unverified `legacy` records. Reapply/verify runtime grants on the newly added tables if default privileges were not already configured.
6. Remove the previous in-service Render pre-deploy migration command if configured in the dashboard, apply `render.yaml`, and verify `/health`, sign-in, account updates, attributed activity, and uploads with the restricted runtime identity.

Use a database snapshot and test this cutover before production. This repository change does not provision roles, edit IAM, execute a production migration, or deploy the service.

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
QB_ENVIRONMENT=production
QB_SERVICE_ITEM_NAME=Services
```

Confirm `QB_SERVICE_ITEM_NAME` matches the intended active QuickBooks `Service` item before deployment. Preserve the Fernet encryption key separately from the database backup.

The schema upgrade intentionally fails if it finds multiple legacy QuickBooks token rows. Reconcile those rows manually rather than allowing a deployment to guess which company credential should survive.

### Abuse controls and capacity

Rate limits use atomic PostgreSQL counters shared across workers. Attempts are committed independently of the request outcome; successful sign-in does not clear the abuse budget. The defaults are 100 password checks per client IP and 10 login attempts per account per 900 seconds. Current-password reauthentication shares a separate five-attempt account budget across email/password changes per 900 seconds. Configure `LOGIN_IP_RATE_LIMIT_ATTEMPTS`, `LOGIN_RATE_LIMIT_ATTEMPTS`, `LOGIN_RATE_LIMIT_WINDOW_SECONDS`, `REAUTH_RATE_LIMIT_ATTEMPTS`, and `REAUTH_RATE_LIMIT_WINDOW_SECONDS` to change that policy.

`TRUSTED_PROXY_CIDRS` must contain only verified forwarding-proxy networks for the actual deployment. Forwarded addresses are ignored unless the connected peer is trusted, and the chain is read from right to left until its first untrusted hop. An empty value safely uses the peer address, which may group traffic behind a hosting proxy into one budget. Verify client attribution through both the Vercel proxy and direct Render endpoint before choosing limits; never use a catch-all network to make attribution work.

Documents default to eight MiB per file, 100 records/128 MiB per transaction, and one GiB across stored content. Every employee has a 30-upload/900-second budget, including metadata records. `MAX_DOCUMENT_BYTES`, `MAX_DOCUMENTS_PER_TRANSACTION`, `MAX_TRANSACTION_DOCUMENT_BYTES`, `MAX_DOCUMENT_STORAGE_BYTES`, `MAX_DOCUMENT_UPLOADS_PER_WINDOW`, and `DOCUMENT_UPLOAD_WINDOW_SECONDS` configure these limits. Global capacity is checked under a PostgreSQL transaction lock, including actual legacy binary lengths. Existing content is retained when over a new limit; additional uploads are rejected until capacity is available.

QuickBooks HTTP connect/read timeouts default to three/fifteen seconds, covering OAuth discovery as well as token/API calls. `QB_HTTP_CONNECT_TIMEOUT_SECONDS` and `QB_HTTP_READ_TIMEOUT_SECONDS` may change these within the enforced 30/60-second maxima. No automatic invoice retry is added after a timeout; existing reconciliation/idempotency rules still apply.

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
