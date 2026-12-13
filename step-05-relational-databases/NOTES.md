Live MCP endpoint: https://learn-mcp-step-05.hr7730774.workers.dev/mcp

# Step 05 notes — Relational Databases and Normal Forms with Neon

## 1. Project overview

Step 05 teaches how to give an MCP server a real business database and how to design that database well.

It builds on Step 04. Step 04 gave the server sign-in, companies (tenants), roles and a Cloudflare D1 database for auth data. Step 05 keeps all of that. It replaces the old KV notes feature with sales data stored in Neon Postgres, and it adds three read-only MCP tools so a model can explore the design and answer business questions.

The server is still one Cloudflare Worker named `learn-mcp-step-05`. Earlier steps stay live and keep their own resources.

## 2. Architecture

- **Cloudflare Worker** — the entry point is `src/index.ts`. It serves `/mcp` and the Better Auth routes. The MCP server is created once at module level with `createMcpHandler`.
- **Better Auth and D1** — sign-in, organizations and memberships stay in the separate D1 database `learn-mcp-step-05-auth`. D1 is only for auth data.
- **Neon PostgreSQL** — business data lives in Neon. The Worker reaches it through the `pg` package (node-postgres) using `DATABASE_URL` from the environment. Step 06 will add Hyperdrive.
- **Organization isolation** — the company ID (`orgId`) comes only from the verified access token. `src/identity.ts` checks D1 membership on every request and puts the verified identity in `authInfo.extra`. Every tool handler reads it from there. No tool input can supply a company ID.
- **MCP server and tools** — the Worker registers `list_company_members` from Step 04 and three new sales tools in `src/tools.ts`: `describe_schema`, `answer_business_question` and `compare_designs`.

## 3. Database design

### Normal forms in plain English

- **1NF (first normal form):** each cell holds one value. The original spreadsheet had a cell containing `"Notebook, Pen"`. Migration `0002_1nf.sql` splits those into separate rows. It keeps the original row number as `source_line_id`, and uses the prices seen elsewhere in the spreadsheet (Notebook 4.50, Pen 1.80). The original quantity is kept on both split rows — this choice creates the known `units_sold` difference noted below.
- **2NF (second normal form):** in a table with a composite key, every fact must depend on the whole key. Order dates and customer details depend on the order alone; product category depends on the product alone. Migration `0003_2nf.sql` moves them into `staging.orders_2nf` and `staging.products_2nf`, leaving only whole-key facts in `staging.order_items_2nf`.
- **3NF (third normal form):** no fact depends on another non-key fact. Migration `0004_3nf.sql` creates the five final tables so each fact is stored once.

### The five final tables

| Table | Key | What it stores |
|---|---|---|
| `customers` | `(org_id, email)` | one row per customer, with name and city |
| `categories` | `(org_id, category_name)` | one row per category |
| `products` | `(org_id, product_name)` | current catalog price and category |
| `orders` | `(org_id, order_id)` | order date and customer email |
| `order_items` | `(org_id, order_id, product_name)` | historical sale price and quantity |

Verified row counts: **5 customers, 4 categories, 8 products, 36 orders, 38 order items**. The raw `staging.flat_sales` table still has **36 rows** and is left unchanged so `compare_designs` can use it.

The diagram below shows the five final tables, their real columns, keys and relationships. `PK` means primary key and `FK` means foreign key. Notice that `org_id` is part of every key, so a row can only point to another row in the same company.

```mermaid
erDiagram
    customers {
        text org_id PK
        text email PK
        text name
        text city
    }
    categories {
        text org_id PK
        text category_name PK
    }
    products {
        text org_id PK, FK
        text product_name PK
        text category_name FK
        numeric current_unit_price
    }
    orders {
        text org_id PK, FK
        text order_id PK
        date order_date
        text customer_email FK
    }
    order_items {
        text org_id PK, FK
        text order_id PK, FK
        text product_name PK, FK
        numeric unit_price
        integer quantity
    }

    customers ||--o{ orders : "org_id + email"
    categories ||--o{ products : "org_id + category_name"
    orders ||--o{ order_items : "org_id + order_id"
    products ||--o{ order_items : "org_id + product_name"
```

Reading the arrows in plain English: one customer can have many orders, one category can have many products, one order can have many order items, and one product can appear in many order items. The label on each line names the exact columns used by the foreign key.

### Why `org_id` is in every key

Every business table carries `org_id`, and every primary and foreign key includes it. A foreign key such as `(org_id, order_id)` cannot point at another company's order. This keeps companies separated even before row-level security is added in a later step. Tools never accept an `org_id` argument.

### Why order item prices are kept historically

`products.current_unit_price` is the current catalog price. `order_items.unit_price` is the price at the time of the sale. They are different facts on purpose: changing a catalog price later must not rewrite old sales. Deleting a customer with orders is refused because there is no `ON DELETE CASCADE`.

## 4. Configuration

### Local environment

Required environment variables in `.dev.vars`:

- `BETTER_AUTH_URL` — local base URL, for example `http://localhost:8787`.
- `BETTER_AUTH_SECRET` — a long random secret for local auth.
- `DATABASE_URL` — the Neon connection string for the **development branch only**.

To prepare local secrets safely:

1. Copy `.dev.vars.example` to `.dev.vars`.
2. Replace the fake placeholders with your own local values.
3. Never commit `.dev.vars`, a real connection string, a token, a cookie or a password.
4. Keep the real values out of chat and out of `NOTES.md`.

`.dev.vars.example` contains fake values only. `.gitignore` ignores `.dev.vars` and `.dev.vars.stable`.

### Production environment

Live Worker URL: `https://learn-mcp-step-05.hr7730774.workers.dev`
Live MCP endpoint: `https://learn-mcp-step-05.hr7730774.workers.dev/mcp`

Required Cloudflare secret names (names only — values are never shown in this file):

| Name | Purpose |
|---|---|
| `BETTER_AUTH_URL` | Must equal the deployed origin exactly: `https://learn-mcp-step-05.hr7730774.workers.dev` |
| `BETTER_AUTH_SECRET` | Long random secret used by Better Auth |
| `DATABASE_URL` | Neon connection string for the **stable `step-05` branch** |

Use `wrangler secret put <NAME>` to set these in Cloudflare. Never put them in source files or `wrangler.jsonc`. The org claim in `src/auth-config.ts` is fixed to this account subdomain, so the Worker must stay on `hr7730774.workers.dev`.

## 5. Database migrations

### The four Neon migration files

| File | Purpose |
|---|---|
| `db/migrations/0001_flat_sales.sql` | Creates `staging.flat_sales` and loads 36 deliberately messy, fictional sales rows. |
| `db/migrations/0002_1nf.sql` | Creates `staging.flat_sales_1nf` with one product per cell (38 rows). |
| `db/migrations/0003_2nf.sql` | Creates `staging.orders_2nf`, `staging.products_2nf` and `staging.order_items_2nf`. |
| `db/migrations/0004_3nf.sql` | Creates `customers`, `categories`, `products`, `orders`, `order_items` with keys, constraints and the copied data. |

The runner is `scripts/migrate.mjs`. It applies numbered files in order, records each filename in `migration_history`, commits the SQL and the history row in one transaction, and refuses to run against any branch except `step-05-dev`.

### Checking status

- `npm run db:check` runs a harmless read-only connection check.
- `npm run migrate:check` prints a masked database identity and a confirmation code, then stops before making changes.
- To inspect history, run a read-only `SELECT filename FROM migration_history ORDER BY id` in your SQL tool.

### Applying migrations safely

Always preflight first, compare the masked identity with the Neon console, then apply one migration at a time:

```bash
npm run migrate:check -- --only 0002_1nf.sql
npm run migrate -- --apply --confirm <code> --only 0002_1nf.sql
```

`--only` restricts the run to that file. Without it, the runner applies every pending numbered file. The confirmation code must come from a fresh preflight of the same script.

### Local and remote D1 commands

Local D1 (used in this step):

```bash
npx wrangler d1 migrations apply learn-mcp-step-05-auth --local
npx wrangler d1 execute learn-mcp-step-05-auth --local --command "SELECT ..."
```

Remote D1 uses `--remote` instead of `--local`. Do not use `--remote` for this step without explicit approval. The local migration file is `migrations/0001_better_auth.sql`.

### Rule for Neon

Development work uses `step-05-dev` only. Never point the local `DATABASE_URL` at the stable `step-05` branch.

### Stable branch `step-05` — completed

The stable branch `step-05` is separate from the development branch. All four migrations (`0001_flat_sales.sql`, `0002_1nf.sql`, `0003_2nf.sql`, `0004_3nf.sql`) have been applied there and verified: 36 flat rows, 38 1NF rows, 36 orders, 8 products, 38 order items in staging, and 5 customers, 4 categories, 8 products, 36 orders, 38 order items in the final tables. Migration history contains all four files.

The stable runner is `scripts/migrate-stable.mjs`, with npm scripts `migrate:stable:check` (read-only) and `migrate:stable` (applies). It accepts only `--branch step-05`, reads only `DATABASE_URL_STABLE` from `.dev.vars.stable`, requires an `--expect-endpoint` prefix and a fresh `--confirm` code, and refuses to touch `step-05-dev`.

Production D1 authentication is also migrated. `npx wrangler d1 migrations list learn-mcp-step-05-auth --remote` reports **no migrations to apply**; `0001_better_auth.sql` is applied.

## 6. Running locally

From inside `step-05-relational-databases/`:

```bash
npm install
npm run typecheck
npm test
npm run test:real-db
npm run dev
```

- `npm test` runs the Vitest suite in the Workers runtime. It currently passes **60 tests** across 10 test files.
- `npm run test:real-db` runs `scripts/real-db-tests.mjs`, a read-only Node script against `step-05-dev`. It currently passes 33 checks. It computes expected answers in JavaScript from raw rows instead of trusting the SQL aggregates.
- `npm run db:anomalies -- --confirm <code>` demonstrates the three flat-table anomalies inside rolled-back transactions. The code here is hashed from the full endpoint host, so it is different from the migration script's code.
- `npm run deploy` exists, but deployment is **not** done here. Deploy only with explicit approval.

### Wrangler version

The local Wrangler dependency is **4.173.1**. `wrangler.jsonc` keeps `compatibility_date: 2026-12-11`, and plain `npm run dev` now starts the Worker successfully — no compatibility-date override is needed.

## 7. MCP tools

- **`describe_schema`** — returns the five final tables, their columns, primary keys, foreign keys and relationships. It returns no customer rows or business data.
- **`answer_business_question`** — accepts one of the ten fixed question names and returns a short summary plus structured rows. Dates are only accepted for `monthly_revenue`; both `from` and `to` are inclusive.
- **`compare_designs`** — runs the same named question against `staging.flat_sales` and the normalized tables, then explains the difference using evidence from the returned rows.

The ten approved questions are:

| Name | What it measures |
|---|---|
| `total_revenue` | total sales revenue across all order lines |
| `monthly_revenue` | revenue by month, optionally between two inclusive dates |
| `top_products` | best-selling products by revenue, up to ten |
| `best_customers` | customers with the most revenue, up to ten |
| `sales_by_category` | revenue grouped by product category |
| `sales_by_city` | revenue grouped by the customer's recorded city |
| `average_order_value` | average revenue per distinct order |
| `total_orders` | number of distinct orders |
| `units_sold` | total units sold |
| `repeat_customers` | customers with more than one distinct order |

All tool inputs use Zod schemas with `.strict()`. Extra fields such as `org_id`, `userId` or `sql` are rejected.

## 8. MCP Inspector

Start the local Worker first, then connect Inspector to `http://localhost:8787/mcp`. Authentication is required; a request without a bearer token gets HTTP 401.

A real access token must be obtained through the normal Better Auth sign-up/sign-in and OAuth consent flow. No token, cookie or password is stored in this file.

For non-interactive CLI use, Inspector needs a registered client id and stored-auth mode. Replace the placeholders below with your own local values; never paste real credentials into a file that is committed:

```bash
npx @modelcontextprotocol/inspector --cli \
  --server-url http://localhost:8787/mcp \
  --transport http \
  --header "Authorization: Bearer <YOUR_LOCAL_TOKEN>" \
  --client-id <YOUR_CLIENT_ID> \
  --stored-auth-only \
  --method tools/list
```

Use `--method tools/call --tool-name <name> --tool-arg question=<question>` for tool calls.

MCP Inspector was connected locally during development. The deployed endpoint is `https://learn-mcp-step-05.hr7730774.workers.dev/mcp`. An unauthenticated request to it correctly returns **HTTP 401** with `missing authorization header`.

An authenticated live MCP tools test was **skipped**: the production test password for `mcp-test-1163349132@example.com` was not retained after account creation, and no password-reset flow or email service is configured. No authentication was bypassed. Testing in Claude Desktop, claude.ai and ChatGPT is **not** complete.

## 9. Known limitations

- **Direct `pg` connection:** the Worker connects straight to Neon instead of using Hyperdrive. This is expected for Step 05; Step 06 adds Hyperdrive.
- **Connection per tool call:** `src/db.ts` opens a fresh client, runs one query and closes it. This is safe for a stateless Worker but adds a TLS handshake per call and has no pooling. It could be slow or exhaust connections under heavy load.
- **`units_sold` difference:** the flat table counts the bundled `"Notebook, Pen"` quantity once; the 1NF split kept the original quantity on both product rows, so the normalized `units_sold` is higher. This is a known result of the approved 1NF decision, not a leak.
- **Cedar Retail city history:** the flat table records Austin on early orders and Denver later. The normalized `customers` table keeps the most recent value (Denver), so `sales_by_city` can differ.
- **Demo organization vs your own:** all sample rows belong to the fictional org `demo-stockroom`. A newly created signed-in organization is empty, so real tool calls correctly return zero revenue. A future approved step must copy demo data into a verified company before a signed-in user sees `3379`.
- **Worker tests and `pg`:** the Workers test runtime cannot load `pg` directly. `test/db.test.ts` mocks it; `npm run test:real-db` runs real read-only SQL from a Node script instead.
- **Deployment:** completed. Live URL `https://learn-mcp-step-05.hr7730774.workers.dev`; unauthenticated `/mcp` returns HTTP 401.
- **Production test account:** one test user, one organization, one membership and one session were created and verified in remote D1.
- **Authenticated live MCP tools:** not tested because the test password was not retained. No reset flow or email service exists, and authentication was not bypassed.
- **Compatibility override:** no longer needed with Wrangler 4.173.1.
- **No independent second-AI review yet.** A project defence video is not required for Step 05.
- **No Claude Desktop / claude.ai / ChatGPT client tests or screenshots yet.**

## 10. Safety

- Never use the stable `step-05` branch for development. Use only `step-05-dev`.
- Never expose credentials, connection strings, tokens, cookies or passwords.
- Never accept a caller-supplied `org_id`, user ID or company ID in a tool.
- Authentication determines the organization. `resolveIdentity` reads the company from the verified token and checks D1 membership on every request.
- Never run destructive SQL against a database with important data.
- Do not deploy, commit or push from an AI session. You review and commit in GitHub Desktop.

## Reflection

What I learned: designing tables in normal forms makes business answers consistent, and tenant keys must be part of every relationship.

What was hard: keeping the demo data separate from a real signed-in company, and understanding why the bundle split changes `units_sold`.

What I will learn next: Hyperdrive, connection pooling and how Step 06 adds production data tools and row-level security.
