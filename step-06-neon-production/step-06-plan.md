# Step 06 Plan — Production Data Tools on Neon

**Official step:** [Step 06 — Production Data Tools on Neon](https://github.com/panaversity/learn-mcp/tree/main/step-06-neon-production)  
**Previous step:** Step 05 — Relational Databases  
**New folder:** `step-06-neon-production/`  
**Worker name:** `learn-mcp-step-06`

## Goal

Upgrade the Step 05 Stockroom MCP server so it can safely handle real customer orders and large amounts of sales data.

At the end of Step 06:

- The Worker connects to Neon through Cloudflare Hyperdrive.
- The Worker uses a database role with only the permissions it needs.
- Orders can be listed page by page.
- Sales totals can be grouped by month, product, or customer.
- New orders are saved safely in one database transaction.
- PostgreSQL Row-Level Security (RLS) protects every company's data.
- Automated tests prove that one company cannot access another company's data.
- The server is deployed and tested in Claude and ChatGPT.

**Important:** The official Step 06 learning guide describes seven instructions/build stages. This plan follows those seven stages in order. It does not add extra build stages or change their order.

---

# Stage 1 — Copy Step 05 into Step 06

### Purpose

Create a separate Step 06 project using the working code from Step 05. Step 05 must continue working while Step 06 is being built and graded.

### Tasks

1. Read the repository's `AGENTS.md` first.
2. Read the root `README.md`, Step 05 README, and the complete official Step 06 README.
3. Check the Git working tree. Do not overwrite any changes that have not been committed.
4. Copy only the required source and configuration files from `step-05-relational-databases/` into `step-06-neon-production/`.
5. Do not copy:
   - `README.md`
   - `NOTES.md`
   - `node_modules/`
   - `.wrangler/`
   - `dist/`
   - `.dev.vars`
6. Change the old step number to the new one wherever required, including:
   - Worker name: `learn-mcp-step-06`
   - `package.json`
   - MCP server name in the code
   - `BETTER_AUTH_URL`
   - Step-specific Cloudflare resource names and bindings
7. Give Step 06 its own resources. Do not reuse Step 05's D1 database or other step-specific resources.
8. Create a new D1 sign-in database named `learn-mcp-step-06-auth` and apply the required auth migrations, following `AGENTS.md`.
9. Create a fresh `.dev.vars` from `.dev.vars.example`, with a newly generated `BETTER_AUTH_SECRET`. Keep `.dev.vars` out of Git.
10. Set `compatibility_date` to the current UTC date, as required by the repository instructions.
11. Run `npm install`, typecheck, and the existing tests.
12. Do not edit the bootcamp-owned Step 06 `README.md`.

### Neon branch for this step

As required by `AGENTS.md`, create a Neon branch named `step-06` from the previous step's Neon branch. Apply new Step 06 migrations to this branch only. Do not change Step 05's branch.

The official copy instructions say Step 06 initially points a temporary `DATABASE_URL` secret at the new branch until the Worker moves to Hyperdrive. Follow the official Step 06 prompts for this transition. Remove that temporary secret when the server has moved to Hyperdrive, as instructed.

### Stage 1 completion check

- [ ] Step 06 folder exists and contains the copied project.
- [ ] Step 05 remains unchanged.
- [ ] Step 06 has its own Worker and D1 auth database.
- [ ] Neon `step-06` branch exists.
- [ ] No real secrets were copied or committed.
- [ ] Dependencies install and baseline typecheck/tests pass.

---

# Stage 2 — Plan the production data changes

### Purpose

Understand the official Neon and Hyperdrive guidance and decide how the Step 06 database and tools will work before making the main code changes.

### Read first

Read the lessons and documentation linked by the official Step 06 README:

- Lesson 19.17 — What if the database is slow or asleep?
- Lesson 19.8 — What if a query forgets its company filter?
- Lesson 19.9 — What if the last call's company is still set?
- Field Guide F3 — Hyperdrive from zero.
- Lesson 19.10 — What can still leak when the rows are safe?
- Lesson 19.12 — How do you prove the data stays apart?
- Cloudflare Hyperdrive documentation for Neon.
- Neon connection pooling, branching, and roles documentation.
- PostgreSQL Row-Level Security documentation.

### Planning tasks

Before implementation, inspect the Step 05 schema, database helper, tools, authentication context, migrations, tests, and Cloudflare configuration.

Write a short design explaining:

1. How the Worker will connect to Neon through Hyperdrive.
2. Which Neon branch is used for local development and which is used for production.
3. How the migration owner role differs from the Worker connector role.
4. How the connector role will be prevented from bypassing RLS.
5. How Hyperdrive query caching will be disabled.
6. How the current signed-in user's company will be applied to each database transaction.
7. How `list_orders` will filter and paginate.
8. How `get_sales_summary` will return compact summaries.
9. How `create_order` will write an order and its items atomically.
10. How the data-matrix test and query-level check will prove security.

### Stage 2 completion check

- [ ] Required lessons and documentation have been reviewed.
- [ ] Step 05 design and database schema are understood.
- [ ] The proposed Step 06 architecture is written down.
- [ ] The learner has reviewed and approved the plan before major implementation.

---

# Stage 3 — Set up Hyperdrive and the database connector role

### Purpose

Use Hyperdrive to manage database connections from the Cloudflare Worker. Give the Worker a restricted database role rather than the database owner role.

### Tasks

1. Create a separate Neon development branch from the Step 06 branch. Keep the Step 06 branch for production.
2. Keep the owner role for running migrations.
3. Create a separate connector role for the running Worker.
4. Create the connector role through a committed SQL migration, not through the Neon console or API.
5. Make sure the connector role has `NOBYPASSRLS`.
6. Give the connector role only the business-table permissions it needs. It must not be able to change the database schema or truncate tables.
7. Add an automated test that checks the connector role's `rolbypassrls` value and fails if it can bypass RLS.
8. Configure Cloudflare Hyperdrive to connect to the Step 06 production Neon branch.
9. Add the Hyperdrive binding to the Worker using the current repository configuration.
10. Keep local development connected to the development Neon branch.
11. Disable Hyperdrive query caching. Tenant-specific database results must not be shared through a cache that does not understand the company context.
12. Follow the current `AGENTS.md` and Cloudflare CLI instructions. The current bootcamp uses the `cf` CLI and `cloudflare.config.ts`; when copying an older Wrangler project, follow the official migration instructions rather than mixing both configuration styles.
13. Create the required Hyperdrive configuration without putting a database password in a committed file.
14. Keep the local connection string in a git-ignored file or environment variable.
15. Remove the temporary `DATABASE_URL` secret after the Worker has moved to Hyperdrive, as required by the official instructions.

### Important role difference

- **Owner role:** used by migration scripts to create or change database objects.
- **Connector role:** used by the Worker for normal business queries. It must not have `BYPASSRLS`.

### Stage 3 completion check

- [ ] Separate development and production Neon branches exist.
- [ ] Hyperdrive connects to the production branch.
- [ ] Local development uses the development branch.
- [ ] Hyperdrive query caching is off.
- [ ] Connector role is created by SQL migration.
- [ ] Connector role has `NOBYPASSRLS`.
- [ ] Connector role permissions are limited.
- [ ] Automated role check passes.
- [ ] No database password or connection string is committed.

---

# Stage 4 — Build the list and summary tools

### Purpose

Give Stockroom users useful ways to explore large order data without returning thousands of rows to the AI model.

## A. `list_orders`

Build a tool named `list_orders`.

It must:

1. Filter orders by date range.
2. Filter orders by customer.
3. Filter orders by product.
4. Use cursor-based pagination.
5. Return a limited page of orders, not the whole database.
6. Return a next-page cursor when more results are available.
7. Use stable ordering so records are not skipped or repeated between pages.
8. Validate inputs.
9. Use safe, parameterized SQL.
10. Return a compact result that fits the model's context.
11. Use the tenant-aware database access pattern required by Step 06.

## B. `get_sales_summary`

Build a tool named `get_sales_summary`.

It must:

1. Return sales totals grouped by month.
2. Return sales totals grouped by product.
3. Return sales totals grouped by customer.
4. Validate the requested grouping and filters.
5. Reuse suitable fixed query logic from Step 05's `answer_business_question` where appropriate.
6. Return compact summary data, not full order records.
7. Use safe, parameterized SQL.
8. Use the tenant-aware database access pattern required by Step 06.

### Tests

Test:

- Each supported filter.
- First page and next page.
- Invalid pagination input.
- Empty results.
- Each summary grouping.
- Tenant separation.

### Stage 4 completion check

- [ ] `list_orders` supports date, customer, and product filters.
- [ ] Cursor pagination works.
- [ ] Results are limited and compact.
- [ ] `get_sales_summary` supports month, product, and customer.
- [ ] Inputs are validated.
- [ ] Queries use safe parameters.
- [ ] Tests pass.

---

# Stage 5 — Build the transactional `create_order` tool

### Purpose

Allow a signed-in Stockroom user to create an order safely. The order and all its items must be saved together, or none of them should be saved.

### Tasks

1. Build a tool named `create_order`.
2. Validate all input carefully, including customer, products, quantities, and other fields required by the existing schema.
3. Get the company and user identity from verified authentication context. Never trust a company ID supplied in tool arguments.
4. Insert the order record.
5. Insert all order-item records.
6. Perform all inserts inside one database transaction.
7. Copy the current product price into each order item's `unit_price`, following the Step 05 schema design.
8. If any item insert fails, roll back the complete transaction. Do not leave a partial order.
9. Use correct MCP tool annotations.
10. Return clear validation errors that the user can correct.
11. Do not expose database passwords, SQL details, or another company's data in error messages.
12. Add tests for a valid order, invalid input, and rollback after a forced item-insert failure.

### Stage 5 completion check

- [ ] Valid order can be created.
- [ ] Order and items are saved in one transaction.
- [ ] Current product price is copied to `unit_price`.
- [ ] Invalid input is rejected safely.
- [ ] A failed item insert rolls back the entire order.
- [ ] Tests pass.

---

# Stage 6 — Add forced Row-Level Security and prove tenant isolation

### Purpose

Make PostgreSQL itself protect each company's data. Even if a developer forgets a company filter in a query, the database must still prevent cross-company access.

## A. Enable and force RLS

For every business table:

1. Enable row-level security.
2. Force row-level security so it also applies to the table owner.
3. Add policies for the relevant roles.
4. Use the company ID stored in the transaction setting.

The policy should check the company for rows being read and rows being written. The official lesson uses this pattern:

```sql
USING (org_id = current_setting('app.tenant_id', true))
WITH CHECK (org_id = current_setting('app.tenant_id', true))
```

A missing tenant setting must fail closed: it must not allow a query to see rows or write rows.

## B. Create one `forTenant(ctx, fn)` helper

Create one shared helper named `forTenant(ctx, fn)`.

It must:

1. Start a database transaction.
2. Get the company ID from verified authentication/token context.
3. Set the company inside that transaction with parameterized `set_config('app.tenant_id', $1, true)`.
4. Run all business queries inside the same transaction.
5. Commit when successful.
6. Roll back if an error happens.
7. Never take the trusted company ID from untrusted tool arguments.

Every business-data tool must use this helper. This includes existing Step 05 business tools and the new Step 06 tools.

Because RLS is forced, migration and seed scripts that access business tables must also set the required tenant context.

## C. Close the extra security gaps

Follow the official Step 06 lesson 19.10 and README. Check these areas:

- Return the same “not found” result for a missing record and a record belonging to another company.
- Do not give the connector role access to unsafe `SECURITY DEFINER` functions.
- Do not allow unsafe owner-rights views to expose rows. Any connector-readable view must use `security_invoker`.
- Do not grant `TRUNCATE` to the connector role.
- Do not put customer/business row data in logs or error messages.
- Keep Hyperdrive query caching disabled.
- Check relevant keys and relationships so company data cannot be mixed.

## D. Build the data-matrix test

Create a data-matrix test that acts as one company and tries to access another company's data.

The test should cover every business table and every relevant tool. It should check both reading and writing.

## E. Plant and test the three bugs

The official Step 06 task requires deliberately introducing three mistakes to prove the tests can detect them. Do this only in a safe test/development environment.

**Bug 1 — Unsafe write policy**

Temporarily change a policy to use:

```sql
WITH CHECK (true)
```

Run the data-matrix test and show that it catches the cross-company write. Remove the bug and run the test again.

**Bug 2 — Query outside `forTenant`**

Temporarily make a business query run outside the shared `forTenant` helper. Run the data-matrix test and show that it catches the missing tenant context. Remove the bug and run the test again.

**Bug 3 — Missing `org_id` filter**

Temporarily remove the `org_id` filter from a business query.

Show an important difference: RLS can still hide another company's rows, so the data-matrix test by itself may not detect that the query is missing its own company filter.

Add a separate query-level check that detects the missing `org_id` condition. The official instructions describe using a test role that bypasses RLS on a test database or a static query check.

Run that check, show that it catches the bug, remove the bug, and run the check again.

Never leave any of these planted bugs in the final code.

### Stage 6 completion check

- [ ] RLS is enabled and forced on every business table.
- [ ] Policies protect reads and writes.
- [ ] Missing tenant context fails closed.
- [ ] `forTenant(ctx, fn)` sets tenant context transaction-locally.
- [ ] Every business-data tool uses the helper.
- [ ] Additional security gaps are checked and closed.
- [ ] Data-matrix test covers tables and tools.
- [ ] Bug 1 is caught by the data matrix.
- [ ] Bug 2 is caught by the data matrix.
- [ ] Bug 3 is caught by the separate query-level check.
- [ ] All planted bugs are removed.
- [ ] All security tests pass after cleanup.

---

# Stage 7 — Deploy, test, document, and submit

### Purpose

Run the completed Step 06 server in the real environment and prove that it works in Claude and ChatGPT.

### Tasks

1. Run the typecheck and all tests.
2. Run database migrations against the Step 06 production branch using the owner role.
3. Confirm that Step 05's Neon branch and resources remain untouched.
4. Confirm the deployed Worker connects through the production Hyperdrive binding.
5. Confirm Hyperdrive query caching is disabled.
6. Deploy the Worker as `learn-mcp-step-06`, using the current repository's Cloudflare deployment instructions.
7. Test the deployed `/mcp` endpoint with MCP Inspector where appropriate.
8. Connect and test the deployed server in Claude.
9. Connect and test the deployed server in ChatGPT.
10. Test:
    - Listing orders.
    - Filtering by date, customer, and product.
    - Moving through multiple pages.
    - Monthly sales summary.
    - Product sales summary.
    - Customer sales summary.
    - Creating a valid order.
    - Rejecting invalid order input.
    - Blocking access to another company's data.
11. Confirm local development uses the development branch. Keep the local connection string, including its password, in a git-ignored file or environment variable. Never put it in `cloudflare.config.ts`.
12. Create `step-06-neon-production/NOTES.md`. Explain how to run, test, and deploy the server. Include the security design and evidence from the three planted bugs and their tests.
13. Put the live `/mcp` URL at the top of `NOTES.md` after deployment.
14. Save the required screenshots in the Step 06 folder:
    - `claude.png`
    - `chatgpt.png`
15. Complete the 15 practice questions in the official README independently, without AI and without code open. Record your answers in `NOTES.md` before checking the answer key. These are practice questions, not part of the submission checklist.
16. Review the official `SUBMITTING.md` requirements and make sure the Step 06 deliverables are ready.

### Stage 7 completion check

- [ ] Typecheck passes.
- [ ] All automated tests pass.
- [ ] Production migrations are applied to the Step 06 branch.
- [ ] Worker is deployed as `learn-mcp-step-06`.
- [ ] Production database access uses Hyperdrive.
- [ ] Local development uses the development branch.
- [ ] MCP Inspector test passes.
- [ ] Claude test passes.
- [ ] ChatGPT test passes.
- [ ] Cross-company access is blocked.
- [ ] `NOTES.md` is complete and contains the live `/mcp` URL.
- [ ] `claude.png` and `chatgpt.png` are saved.
- [ ] No secrets are committed.
- [ ] Submission checklist is reviewed.

---

## Final project checklist

| Requirement | Done |
|---|---|
| Step 05 copied into a separate Step 06 folder | [ ] |
| Step 06 has its own Worker, D1 database, and Neon branch | [ ] |
| Separate development Neon branch exists | [ ] |
| Hyperdrive is configured and query caching is off | [ ] |
| Connector role has `NOBYPASSRLS` and limited permissions | [ ] |
| `list_orders` supports filters and cursor pagination | [ ] |
| `get_sales_summary` supports month, product, and customer | [ ] |
| `create_order` is validated and transactional | [ ] |
| Every business table has forced RLS | [ ] |
| Every business tool uses `forTenant(ctx, fn)` | [ ] |
| Data-matrix and query-level checks pass | [ ] |
| All three planted bugs were caught and removed | [ ] |
| Deployed server works in Claude and ChatGPT | [ ] |
| `NOTES.md` and screenshots are ready | [ ] |

## Rules for the AI assistant

- Follow these seven stages in this exact order.
- Read `AGENTS.md` before changing files.
- Explain technical words in simple English.
- First show the plan for each important action. Wait for approval before creating cloud resources, changing production databases, running destructive commands, or deploying.
- Never guess IDs, passwords, connection strings, or test results.
- Never weaken security to make a test pass.
- Never claim a test passed unless it was actually run.
- Never edit the official Step 06 `README.md`.
- Never commit, tag, or push. The learner reviews the changes and handles GitHub Desktop.
