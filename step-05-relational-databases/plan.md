# Step 05 — Relational Databases and Normal Forms with Neon
## Implementation plan for OpenCode

> **Goal:** Extend the Step 04 MCP server so it uses Neon Postgres for Stockroom sales data, while keeping D1 for authentication. Replace the Step 02–04 KV notes features with three safe, read-only sales-data tools.

This plan follows the official Step 05 README and the repository's `AGENTS.md`. Work only inside `step-05-relational-databases/`. Do not edit the bootcamp-owned root `README.md`, `AGENTS.md`, or this step's `README.md`.

---

## Phase-1. Important rules for OpenCode

1. Read the root `AGENTS.md`, `CLAUDE.md` (if present), and the official `step-05-relational-databases/README.md` before changing files.
2. First inspect Step 04 and explain the existing structure. Do not start coding until you have presented a short plan and the learner has approved it.
3. Copy Step 04 into this step using the repository's “Copying a step” rules. Do not import code from another step folder.
4. The new Worker must be named `learn-mcp-step-05`. Earlier steps must keep working.
5. Keep **D1 for Better Auth and sign-in data only**. Use **Neon Postgres for business/sales data**.
6. Remove the old KV notes feature and its `NOTES` binding from this new step. Do not remove authentication.
7. Use TypeScript, strict mode, the existing MCP SDK v2 and Cloudflare's stateless `createMcpHandler`. Keep the existing MCP endpoint and authentication flow.
8. Use `pg` (node-postgres) to connect to Neon. This is the driver selected by the step instructions because Step 06 will add Hyperdrive.
9. Never let the model send SQL. All MCP tools must use fixed SQL written and reviewed by us, with parameters for values.
10. Do not add Hyperdrive or row-level security policies in this step. Those are later-step topics. Still include `org_id` in business rows and keys, as Step 05 requires.
11. Never put passwords, tokens or connection strings in source files, prompts, `wrangler.jsonc`, or Git. Use `.dev.vars` locally and Wrangler secrets for deployment.
12. Do not run destructive SQL against a database containing important data. Use the Step 05 development branch for experiments.
13. Do not deploy, set production secrets, commit, tag or push unless the learner explicitly asks. The learner reviews and commits in GitHub Desktop.
14. Explain each SQL statement in simple English. Before running an important query, predict what it should return, then run it and compare the result.
15. Keep the code easy for a beginner to read. Avoid unnecessary dependencies and avoid `any`.

## Phase-2. What we are building

The finished Step 05 server will:

- Be copied from Step 04 and run as `learn-mcp-step-05`.
- Continue using Better Auth and D1 for users, organizations and roles.
- Connect from the Cloudflare Worker to Neon Postgres.
- Use a Neon project with a branch named `step-05`, plus a separate development branch for experiments.
- Apply numbered SQL migration files from the project.
- Load a realistic, messy one-year sales spreadsheet into `staging.flat_sales`.
- Show the spreadsheet's update, insert and delete problems.
- Normalize the data through 1NF, 2NF and 3NF.
- End with these business tables: `customers`, `categories`, `products`, `orders`, and `order_items`.
- Include `org_id` in every business table and in the relevant primary and foreign keys, so a row cannot point to another company's row.
- Keep `unit_price` in `order_items` as a deliberate historical copy: it records the price at the time of sale.
- Provide three read-only MCP tools:
  - `describe_schema`
  - `answer_business_question`
  - `compare_designs`
- Be tested against a real test database, not only mocked database calls.
- Be deployed and manually tested in Claude and ChatGPT after the learner approves deployment.

## Phase-3. Before coding: check the starting point

### Tasks

- [ ] Confirm the current repository and branch are the learner's own fork.
- [ ] Confirm Step 04 exists and is the working starting point.
- [ ] Read `AGENTS.md` and Step 05 README completely.
- [ ] Inspect Step 04 files, scripts, Worker configuration, auth setup, MCP tools, tests and bindings.
- [ ] Check the installed Node.js and npm versions. The repository currently expects Node.js 24 or later.
- [ ] Check whether the learner already has a Neon account.
- [ ] Check that `.dev.vars` and other secret files are ignored by Git.
- [ ] Report which files will be copied, renamed, removed or newly created.
- [ ] Explain any manual Neon or Cloudflare actions the learner must do.

### Expected result

A short written plan showing the Step 04 starting structure and the exact Step 05 changes. No files should be changed before approval.

## Phase-4. Create the Step 05 folder

### Tasks

- [ ] Copy Step 04 into `step-05-relational-databases/`.
- [ ] Follow `AGENTS.md` copying rules.
- [ ] Do not copy `README.md`, `NOTES.md`, `node_modules/`, `.wrangler/`, `dist/` or `.dev.vars`.
- [ ] Keep the new folder self-contained, with its own `package.json`, lockfile, TypeScript config and Wrangler config.
- [ ] Rename the Worker to `learn-mcp-step-05`.
- [ ] Remove Step 04's KV notes code, notes tools and `NOTES` binding from the new copy.
- [ ] Keep Better Auth, D1, organization membership and role checks working.
- [ ] Update package scripts to include `dev`, `test`, `deploy` and `typecheck` where appropriate.
- [ ] Do not change the Step 05 `README.md`.

### Checks

- [ ] Run dependency installation.
- [ ] Run type checking.
- [ ] Run existing tests.
- [ ] Start the local Worker and confirm the existing sign-in/MCP flow still works before adding Neon.

### Expected result

A working copy of Step 04 in the Step 05 folder, with the correct Worker name and no KV notes feature.

## Phase-5. Create the Neon project and branches

### Learner does these actions in Neon

- [ ] Create or choose a Neon project for this bootcamp.
- [ ] Create a branch named `step-05`.
- [ ] Create a separate development branch from `step-05`.
- [ ] Use the development branch for schema experiments and test data.
- [ ] Keep the `step-05` branch as the stable branch for this step.
- [ ] Keep the connection strings private.

OpenCode may explain the steps, but must not assume it can access the learner's Neon account.

### Expected result

A Neon project with a stable `step-05` branch and a separate development branch. Later steps can create their own branches without changing this step's database.

## Phase-6. Plan and add the Neon connection

### Tasks

- [ ] Use the `pg` package (node-postgres).
- [ ] Add the Neon connection string to local `.dev.vars` using a clear variable name, such as `DATABASE_URL`.
- [ ] Add a placeholder for that variable to `.dev.vars.example`; never put a real value there.
- [ ] Confirm `.dev.vars` is ignored by Git.
- [ ] Add the production secret only when the learner explicitly asks to deploy.
- [ ] Create a small database connection module that can be used by the Worker and tools.
- [ ] Attach an error listener to every `pg` Client so a dropped connection is logged and does not become an unhandled error.
- [ ] Handle database errors safely. Do not expose passwords, connection strings or private details in tool responses.
- [ ] Keep database connection code separate from MCP tool definitions.
- [ ] Explain why `pg` is being used now and how Step 06 will add Hyperdrive.

### Migration runner

Build a simple migration runner inside this step:

- [ ] Store SQL files in `db/migrations/`.
- [ ] Give each migration a unique increasing number and clear name.
- [ ] Create a migration-history table that records which migrations have run.
- [ ] Apply migrations in number order.
- [ ] Apply each migration only once.
- [ ] Stop with a clear error if a migration fails.
- [ ] Do not silently skip a failed migration.
- [ ] Add a package script to run migrations.
- [ ] Make the runner safe to run again after successful migrations.

### Checks

- [ ] Connect to the development branch.
- [ ] Run a harmless connection check.
- [ ] Confirm the server can reach Neon.
- [ ] Confirm a missing or invalid connection string produces a clear, safe error.

### Expected result

The Worker can connect to Neon using `pg`, and the project has a simple, repeatable migration system.

## Phase-7. Create the flat sales staging table

### Tasks

Write the first numbered migration to create `staging.flat_sales`.

The table should represent about one year of realistic Stockroom sales. Each row represents one order line. Repeat customer and product information on each row to make the starting design intentionally messy:

- Customer name
- Customer email
- Customer city
- Order details and date
- Product name
- Product category
- Product price
- Quantity and other useful sales fields

Include a few rows where multiple products are placed in one cell. These rows will help demonstrate why repeating groups are a problem.

Use realistic but fictional sample data. Do not use real customer information.

### Demonstrate the three anomalies

Write and run clear SQL examples that show:

- **Update anomaly:** changing a customer's city in some rows but not all leaves conflicting customer details.
- **Insert anomaly:** a customer or product cannot be recorded cleanly unless an order row is also created.
- **Delete anomaly:** deleting the last order line for a product/customer can accidentally remove the only copy of information about that product/customer.

### Checks

- [ ] Run the migration on the development branch.
- [ ] Inspect the table structure.
- [ ] Check the sample row count.
- [ ] Run each anomaly demonstration.
- [ ] Explain the SQL and expected result in simple English.

### Expected result

A populated `staging.flat_sales` table and clear proof of the problems caused by storing all sales information in one flat table.

## Phase-8. Normalize the design step by step

Do not jump straight to the final design. Show the learner each normal form in order. For each stage, explain the rule, identify the exact columns that break it, write the migration, move the data, and check the result.

### 8.1 First normal form (1NF)

Rule: each cell must contain one value. There must not be repeating groups such as multiple products stored in one cell.

- [ ] Find the columns and rows that break 1NF.
- [ ] Explain why comma-separated or multi-product cells are difficult to search and validate.
- [ ] Create the next numbered migration to split repeating values into separate rows/records.
- [ ] Check that each cell contains one value.
- [ ] Check that no sales items were lost or duplicated.

### 8.2 Second normal form (2NF)

Rule: every non-key column must depend on the whole key, not only part of a combined key.

- [ ] Identify the relevant composite key in the order-line data.
- [ ] Identify facts that depend only on the product or only on the order.
- [ ] Explain why product names and customer/order details do not belong on every order line.
- [ ] Create the next migration to separate facts into the correct tables.
- [ ] Check primary keys and foreign keys.

### 8.3 Third normal form (3NF)

Rule: a non-key column must not depend on another non-key column.

- [ ] Identify facts that depend on another non-key field.
- [ ] Separate customer, category and product facts into their own tables.
- [ ] Create the final normalized tables:
  - `customers`
  - `categories`
  - `products`
  - `orders`
  - `order_items`
- [ ] Ensure each business row includes `org_id`.
- [ ] Include the company in primary and foreign keys where needed. For example, use composite keys such as `(org_id, order_id)` and foreign keys that include `org_id`.
- [ ] Add `NOT NULL`, `CHECK`, `UNIQUE` and foreign-key constraints where appropriate.
- [ ] Keep `unit_price` in `order_items` as a deliberate copy of the price at the time of sale. Explain why historical sales must not change when the current product price changes.
- [ ] Load sample data into a demo company.
- [ ] Add a small seed script that copies the sample data into the learner's own company so their signed-in account can see it.
- [ ] Make the seed script safe to run more than once, where practical.

### Important design checks

- [ ] Every table has a clear primary key.
- [ ] Every relationship has the correct foreign key.
- [ ] Foreign keys include `org_id` so a row cannot reference another company's row.
- [ ] No business table is missing `org_id`.
- [ ] Quantities are positive.
- [ ] Prices are not negative.
- [ ] Required fields cannot be null.
- [ ] Unique business rules are enforced by the database.
- [ ] Deleting a customer cannot silently erase order history.
- [ ] The current product price and historical order-line price are treated as different facts.

### Expected result

A normalized sales schema in 3NF, with constraints and sample data. The learner can explain why each table exists and why `unit_price` is intentionally stored on `order_items`.

## Phase-9. Document the database design in NOTES.md

Create or update `step-05-relational-databases/NOTES.md`. Do not edit the step README.

Include:

- [ ] A short description of the Neon project and branch setup. Do not include credentials or connection strings.
- [ ] The 1NF walkthrough: rule, problem columns, migration and result.
- [ ] The 2NF walkthrough: rule, problem columns, migration and result.
- [ ] The 3NF walkthrough: rule, problem columns, migration and result.
- [ ] Why `unit_price` stays on `order_items`.
- [ ] A Mermaid ER diagram showing all five final tables, their important columns, primary keys, foreign keys and relationships.
- [ ] A short explanation of the three read-only MCP tools.
- [ ] Test results and any known limitations.
- [ ] The deployed `/mcp` URL only after deployment.
- [ ] Three reflection lines: what was learned, what was difficult and how it was solved, and what to learn next.

Do not put secrets, tokens or full database URLs in NOTES.md.

## Phase-10. Add the three read-only MCP tools

All three tools must use the signed-in user's company from the existing Step 04 authentication context. Never accept `org_id`, user ID or company ID as tool input. Never trust a company ID supplied by the model.

### 10.1 `describe_schema`

Purpose: help the model understand the database design.

- [ ] Return table names, useful columns, primary keys, foreign keys and relationships.
- [ ] Keep the result small and easy for a model to understand.
- [ ] Do not return sample customer rows or sensitive business data.
- [ ] Use database metadata queries or a carefully maintained schema description.
- [ ] Explain when the model should use this tool.

### 10.2 `answer_business_question`

Purpose: answer a selected business question using SQL written by us.

- [ ] Accept an enum of ten named questions, for example `monthly_revenue`, `top_products` and `best_customers`.
- [ ] Use one fixed, reviewed, parameterized SQL query for each question.
- [ ] Include useful date parameters only where needed and validate them.
- [ ] Scope every query to the authenticated user's company.
- [ ] Do not accept SQL text, table names, column names or arbitrary filters from the model.
- [ ] Return a clear summary and structured data.
- [ ] Keep results small enough for the model's context.
- [ ] Explain every query and check its totals independently using known sample data.

The exact ten question names and their definitions must be agreed with the learner before implementation. Do not invent extra questions that are not useful to Stockroom.

### 10.3 `compare_designs`

Purpose: compare the answer from the old flat spreadsheet with the normalized design.

- [ ] Accept a named question, not SQL.
- [ ] Run a fixed query against `staging.flat_sales`.
- [ ] Run the equivalent fixed query against the normalized tables.
- [ ] Explain differences and show relevant anomalies.
- [ ] Scope results to the signed-in user's company wherever the data is company-owned.
- [ ] Never accept SQL from the model.
- [ ] Make it clear when the flat table contains deliberately inconsistent sample data.

### Tool safety and MCP descriptions

- [ ] Set `readOnlyHint: true` on all three tools.
- [ ] Do not claim a tool is read-only if it changes data.
- [ ] Use Zod schemas to validate all inputs.
- [ ] Use parameterized SQL values; never concatenate user input into SQL.
- [ ] Use the existing authenticated tenant context from Step 04.
- [ ] Return structured content plus a short human-readable summary.
- [ ] Return clear, recoverable errors without exposing internal secrets.
- [ ] Write tool descriptions that help the model select the right tool.
- [ ] Never add a general-purpose SQL execution tool.

### Expected result

Claude and ChatGPT can inspect the schema, ask one of ten supported sales questions, and compare the flat and normalized designs without being allowed to write arbitrary SQL.

## Phase-11. Test with a real database

A mocked database is not enough. At least the SQL and migration tests must run against a real PostgreSQL database that the test run owns, such as a local Postgres database or a Neon branch created for testing.

### Migration tests

- [ ] Apply all migrations to a fresh, empty test database.
- [ ] Confirm migrations run in the correct order.
- [ ] Run the migration command a second time and confirm completed migrations are not repeated.
- [ ] Confirm a failed migration reports a clear error.
- [ ] Confirm the final schema contains all expected tables and constraints.
- [ ] Confirm the seed script produces the expected sample data.

### Database behavior tests

- [ ] Test primary-key uniqueness.
- [ ] Test foreign-key enforcement.
- [ ] Test `NOT NULL` constraints.
- [ ] Test `CHECK` constraints for quantity and price.
- [ ] Test unique constraints.
- [ ] Test that foreign keys cannot connect rows across different `org_id` values.
- [ ] Test that a historical `order_items.unit_price` does not change when a product's current price changes.
- [ ] Test all ten named business questions against known sample data.
- [ ] Independently verify important totals and query results.

### MCP tool tests

- [ ] `describe_schema` returns the expected table and relationship information.
- [ ] `answer_business_question` accepts supported enum values.
- [ ] `answer_business_question` rejects unsupported values and invalid parameters.
- [ ] `compare_designs` compares equivalent questions.
- [ ] No tool accepts raw SQL.
- [ ] No tool accepts a company ID or user ID.
- [ ] Tool calls use the company resolved by the existing authentication layer.
- [ ] Tools return safe errors when Neon is unavailable.
- [ ] Tool responses do not expose secrets or full connection strings.

### Local checks

Run the scripts that actually exist in this step's `package.json`, including as applicable:

```bash
npm install
npm run typecheck
npm test
npm run dev
```

Use the MCP Inspector against the local `/mcp` endpoint. Do not claim a test passed unless it was actually run and its result was checked.

## Phase-12. Deploy and test with AI clients

Only do this after the learner reviews the changes and explicitly approves deployment.

### Before deployment

- [ ] Apply all migrations to a fresh Neon branch.
- [ ] Confirm the final schema and sample data.
- [ ] Set the Neon connection string as a Wrangler secret.
- [ ] Confirm D1 authentication still works.
- [ ] Confirm the Worker name is `learn-mcp-step-05`.
- [ ] Confirm no secret is committed.
- [ ] Ask the learner before running `wrangler deploy`.

### Client testing

Test the deployed server in:

- [ ] Claude Desktop.
- [ ] claude.ai.
- [ ] ChatGPT, if the learner's plan and workspace allow a custom MCP server.

Give the learner copy-paste test prompts for:

1. Explain the sales database schema and how the tables connect.
2. Ask three supported business questions, such as monthly revenue, top products and best customers.
3. Ask why the old spreadsheet could show two different cities for one customer.
4. Compare one answer from the flat design with the normalized design.

Check the actual results. Do not report that a client test passed based only on a successful deployment.

## Phase-13. Final review and quality improvement

Before the learner commits:

- [ ] Review the complete diff.
- [ ] Confirm only Step 05 files were changed.
- [ ] Confirm no bootcamp-owned README or root instruction files were edited.
- [ ] Confirm no secret or connection string appears in tracked files, logs or NOTES.md.
- [ ] Confirm all migrations are numbered, ordered and repeatable.
- [ ] Confirm all five normalized tables exist.
- [ ] Confirm `org_id` is present in every business table and included in relevant keys.
- [ ] Confirm the three MCP tools are read-only and do not accept SQL.
- [ ] Confirm all SQL uses parameters.
- [ ] Confirm tests use a real database for SQL behavior.
- [ ] Confirm the learner can explain 1NF, 2NF, 3NF and the historical price copy.
- [ ] Run the test suite and type checking again.
- [ ] Grade the work out of 10 with evidence. Improve in small rounds toward 9.5, but never use a grade to excuse a failed test.
- [ ] If possible, ask a second AI to review the code independently in review-only mode.
- [ ] Present a short final report listing tests run, results, remaining issues and files changed.

OpenCode must stop before committing or pushing. The learner reviews and commits in GitHub Desktop.

## Phase-14. Suggested implementation order

Complete one stage at a time. Do not start the next stage until the learner understands and approves the current result.

| Stage | Work | Completion proof |
|---|---|---|
| 1 | Read instructions and inspect Step 04 | Written change plan approved |
| 2 | Copy Step 04 into Step 05 | Worker renamed; auth still works |
| 3 | Create Neon project and branches | `step-05` and dev branches exist |
| 4 | Add Neon connection and migration runner | Connection check and migration history work |
| 5 | Create and populate flat staging table | Sample data and three anomaly demonstrations |
| 6 | Normalize through 1NF, 2NF and 3NF | Five final tables, constraints and verified data |
| 7 | Document schema in NOTES.md | Walkthrough and Mermaid ER diagram |
| 8 | Build the three read-only MCP tools | Tool tests pass; no arbitrary SQL |
| 9 | Run real-database and MCP tests | Fresh-branch migration and test evidence |
| 10 | Deploy and test clients | Live server tested in available clients |
| 11 | Final review | Checklist complete; learner ready to commit |

---

## Phase-15. Definition of done

Step 05 is complete only when all of the following are true:

- [ ] Step 05 is a separate, self-contained copy of Step 04.
- [ ] The Worker is named `learn-mcp-step-05`.
- [ ] Better Auth and D1 still handle sign-in and organization data.
- [ ] The KV notes feature and `NOTES` binding are removed from this step.
- [ ] Neon Postgres is connected through `pg`.
- [ ] The project has a working numbered migration runner.
- [ ] `staging.flat_sales` contains realistic fictional sales data.
- [ ] Update, insert and delete anomalies have been demonstrated.
- [ ] The final schema contains `customers`, `categories`, `products`, `orders` and `order_items`.
- [ ] The learner's 1NF, 2NF and 3NF reasoning is recorded in NOTES.md.
- [ ] `unit_price` is retained on `order_items` for historical accuracy.
- [ ] Every business table carries `org_id`, and relevant keys prevent cross-company references.
- [ ] The three read-only tools work with fixed, parameterized SQL.
- [ ] No tool accepts arbitrary SQL or a caller-supplied company ID.
- [ ] Tests run against a real PostgreSQL database and pass.
- [ ] The server is deployed only with the learner's approval.
- [ ] The available AI clients have been tested and evidence is recorded.
- [ ] No secrets are in Git.
- [ ] The learner has reviewed the diff and is ready to commit manually.

## 16. Useful official links

- Step 05 instructions: https://github.com/panaversity/learn-mcp/tree/main/step-05-relational-databases
- Neon architecture: https://neon.com/docs/introduction/architecture-overview
- Neon branching: https://neon.com/docs/introduction/branching
- Neon roles: https://neon.com/docs/manage/roles
- Neon with Cloudflare Workers: https://neon.com/docs/guides/cloudflare-workers
- Cloudflare Worker secrets: https://developers.cloudflare.com/workers/configuration/secrets/
- PostgreSQL table definitions: https://www.postgresql.org/docs/current/ddl.html
- PostgreSQL queries: https://www.postgresql.org/docs/current/queries.html
- Book lesson — 1NF/2NF/3NF: https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/third-normal-form-in-detail/
- Book lesson — safe SQL reading: https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/reading-sql/
- Book lesson — migrations: https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/changing-the-tables-safely/
