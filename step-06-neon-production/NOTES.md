# Step 06 — Production Data Tools on Neon

Live MCP endpoint: https://learn-mcp-step-06.hr7730774.workers.dev/mcp

Status: deployed and live auth endpoints verified as working. See "Live checks" below.

## What this step builds

A production-ready evolution of the Step 05 sales server:

- Cloudflare Hyperdrive in front of the Neon `step-06` branch; local development uses `step-06-dev`.
- A least-privilege `stockroom_connector` role (`NOLOGIN NOBYPASSRLS` initially, then `LOGIN`) used by the Worker; the owner role is only for migrations.
- Read-only tools `describe_schema`, `answer_business_question`, `compare_designs`, `list_orders` and `get_sales_summary`.
- A transactional write tool `create_order`.
- Forced row-level security on all five business tables with a shared `forTenant(ctx, fn)` helper.

## How to run locally

1. Clone your fork and `cd step-06-neon-production`.
2. `npm install`.
3. Create `.dev.vars` from `.dev.vars.example` with your own values; never commit it.
4. Set `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` in your shell or a git-ignored `.env` to the `step-06-dev` connection string using `stockroom_connector`.
5. `npm run typecheck` and `npm test`.
6. `npm run dev` — local Worker at http://localhost:5173/.
7. Use MCP Inspector against the local `/mcp` endpoint.

## Neon and Hyperdrive configuration

- Project ID: `rapid-silence-93213358`
- Production branch: `step-06`, host `ep-solitary-union-bi37v9ba.c-5.ap-southeast-1.aws.neon.tech`
- Development branch: `step-06-dev`, host `ep-rough-thunder-bin89g6h-pooler.c-5.ap-southeast-1.aws.neon.tech`
- Database: `neondb`
- Hyperdrive config ID: `42eb961931cb4cea85a2444b4e4b4d00`, binding `HYPERDRIVE`, query caching disabled.
- The D1 auth database is `learn-mcp-step-06-auth`; migration `0001_better_auth.sql` is applied.

No connection string or password is stored in this repository. `hyperdrive.json` was used only to create the Hyperdrive config and was deleted afterward. `.dev.vars`, `.dev.vars.production`, `.env` and `.neon/` are git-ignored.

## Migrations

Applied to both `step-06-dev` and `step-06` in order:

1. `0001_flat_sales.sql` — raw spreadsheet staging table and demo rows.
2. `0002_1nf.sql` — first normal form copy.
3. `0003_2nf.sql` — second normal form tables.
4. `0004_3nf.sql` — five final normalized business tables.
5. `0005_connector_role.sql` — `stockroom_connector` with `NOLOGIN NOBYPASSRLS` and least-privilege grants.
6. `0006_query_indexes.sql` — three indexes for filtering and keyset pagination.
7. `0007_connector_login.sql` — enables `LOGIN` on the existing role only.
8. `0008_rls_policies.sql` — enables and forces RLS on all five business tables with a `PUBLIC` policy using `org_id = current_setting('app.tenant_id', true)` for both `USING` and `WITH CHECK`.

The dev-only runner is `npm run migrate* -- --expect-host <dev-host>`. Production uses `npm run migrate:prod* -- --expect-host <prod-host> --expect-database neondb --expect-role neondb_owner`. Both require a confirmed fingerprint and never use masked hostnames.

## Tools

- `describe_schema`: schema shape only; no business rows.
- `answer_business_question`: ten fixed, reviewed aggregate queries with `org_id` as `$1`.
- `compare_designs`: compares normalized tables with the flat spreadsheet; the staging table is not granted to the connector role, so this tool needs a design decision before production use.
- `list_orders`: filters by date range, customer email and product name; keyset pagination on `(order_date, order_id)` with a base64url cursor; page limit 1–100, default 20.
- `get_sales_summary`: totals by month, product or customer; limited to 20 rows.
- `create_order`: validates customer email, order date and positive quantities; reads current prices from `products.current_unit_price`; inserts the order and all items in one transaction; rolls back on any failure.

Every business tool calls `withSalesClient(orgId, ...)` in `src/tools.ts`, which uses `forTenant(client, orgId, fn)` from `src/tenant.ts`: BEGIN, parameterized `set_config('app.tenant_id', $1, true)`, queries, COMMIT, and ROLLBACK on error. The company ID comes from the verified token, never from tool input.

## Security design

- `stockroom_connector` has `rolbypassrls=false`, is not a superuser, has no `CREATEDB`, `CREATEROLE`, `REPLICATION`, no forbidden role memberships, owns no business tables, has no CREATE or TRUNCATE, and has only SELECT/INSERT/UPDATE/DELETE on the five business tables.
- The owner role has Neon `BYPASSRLS`, so the Worker must never use it. FORCE RLS is a second lock that applies to owners without BYPASSRLS.
- Hyperdrive query caching is disabled because the cache cannot see `app.tenant_id`.
- `app.tenant_id` is set per transaction, never per connection.
- Errors returned to models are sanitized; no connection strings, hosts or row values are logged.
- No `SECURITY DEFINER` functions or owner-rights views were created.

## Tests and evidence

Local validation actually run:

- `npm run typecheck` — passed.
- `npm test` — 12 files, 74 tests passed.
- `npm run test:real-db` on `step-06-dev` — 33 checks, 0 failures.
- `scripts/check-connector-role.mjs` on both branches — 0 failures.
- RLS verified on both branches: five tables enabled and forced, one policy each.
- Hyperdrive config created with `"caching": { "disabled": true }`.

`test/tenant-isolation.test.ts` contains query-level checks that every business SELECT filters by the verified company, plus unit-level simulations of two planted bugs: an unsafe `WITH CHECK (true)` policy and a query missing its `org_id` filter. The bugs exist only as test inputs; no unsafe policy or query was left in the code or database. A full live two-company data matrix was not run.

## Live checks

- `/` → 404 (expected; no root route).
- `/mcp` → JSON-RPC error `-32000: missing authorization header` without a token (expected).
- `/.well-known/oauth-authorization-server` → 200 with the expected issuer and endpoints.
- `/api/auth/ok` → 200.

The first deployment exposed a 500 on the auth endpoints because the D1 migration record existed but the auth tables were missing on the remote database. Applying `0001_better_auth.sql` remotely created the tables and resolved the 500s.

Screenshots saved in this folder:

- `claude.png` — Claude chat showing the connector's `describe_schema`, `list_orders` and `get_sales_summary` tool calls and their results.
- `claude-2.png` — lower part of the same chat, showing the monthly summary result and Claude's conclusion that the connector works.
- `live-mcp.png` — live `/mcp` endpoint refusing an unauthenticated JSON-RPC call.
- `live-oauth-metadata.png` — live OAuth metadata response.

Claude connector status: the custom connector `Hr7730774 MCP` was updated by the account owner to point at `learn-mcp-step-06.hr7730774.workers.dev`. In a new Claude chat it was enabled, and Claude successfully called three read-only tools:

1. `describe_schema` → "Five normalized sales tables, their columns, keys and relationships (no customer data)."
2. `list_orders` with `limit: 5` → "Here is a page of 0 order(s) for your company", no next cursor.
3. `get_sales_summary` with `group: month` → "Here are your sales totals by month (0 row(s))."

The zero rows are expected: the signed-in Better Auth organization is not `demo-stockroom`, and forced RLS correctly scopes data to the company in the token. This is evidence that tenant isolation works, not that the connector failed. `create_order` was not called because it is a write tool and no test order was requested.

## Remaining learner work

- Complete the 15 practice questions in the official README independently and record answers here before checking the answer key.
- Connect the deployed server in Claude and ChatGPT, test the tools, and save `claude.png` and `chatgpt.png`.
- Resolve the live 500 errors if still present.
- Decide whether to grant `SELECT` on `staging.flat_sales` for `compare_designs` or restrict that tool.
- Remove the temporary `DATABASE_URL` secret binding after live Hyperdrive verification.
- Review the submission checklist, then commit, tag `step-06-done`, and push in GitHub Desktop.

## Reflection

- What I learned: _
- What was hard and how I got past it: _
- What I will learn next on my own: _
