# Step 09 Notes

Live `/mcp` URL: `https://learn-mcp-step-09.hr7730774.workers.dev/mcp`

Deployed Worker: `learn-mcp-step-09`, current version `8374e579-a43a-4b9e-a327-ec05ef539082` (2026-12-22). Two small fixes were made after the first deploy: `/sign-in` now posts JSON (Better Auth rejects form-encoded data), and `/select-organization` returns a clear error instead of an opaque 500.

Two signed-in companies are seeded in the two branches:
- Company A (shared tier, `StGsmkXPJXdn1VLaRV2VLmdY3LCdYQXv`): the learner's "Personal" company.
- Company B (enterprise tier, `org_step09_company_b_0001`): the diagnostic `step09test@example.com` / `TestStep09Pass!2026` account.

`scripts/seed-step09.mjs` copied 8 products and 36 orders to each branch; `scripts/embed-with-cf-auth.mjs` ran the embeddings using the local `cf` login token (no separate Workers AI API token needed), loading 6 documents and 18 passages at 1,024 dimensions. An unauthenticated `/mcp` request returns HTTP 401 with `WWW-Authenticate: Bearer resource_metadata="https://learn-mcp-step-09.hr7730774.workers.dev/.well-known/oauth-protected-resource/mcp", scope="mcp:read"`.

## Local checks

- `npm run typecheck` — pass
- `npm run build` — pass (widgets + Worker bundle)
- `node --env-file=.env ./node_modules/vitest/vitest.mjs run` — **117/117 pass** (loads the git-ignored local Hyperdrive connection strings from `.env` so the inherited Neon write tests can run)

## Neon setup in this step

The original Neon project was at the Free plan's 10-branch limit, so per `docs/costs-and-cleanup.md` no branch was deleted. A **second free Neon project** holds `step-09` and `step-09-enterprise` (both branched from its `main`); `scripts/migrate-new-project.mjs` applied all 11 migrations to both, `scripts/seed-step09.mjs` copied the sample `demo-stockroom` catalogue and sales rows to the two signed-in companies, and `scripts/embed-with-cf-auth.mjs` loaded and embedded the policy passages for semantic search.

Two Hyperdrive configs point at those branches with query caching disabled: shared `9014967be90b4edf8447e24fdbc49119`, enterprise `6cdb1da6552d46cf94f4a012e3a54f44`.

## Example prompts for widget selection

These should each make the model pick one of the three fixed widgets:

- **OrdersTable** — "Show me my company's orders from 2025." (Sample data spans 2025-01-07 to 2025-12-22.)
- **OrdersTable** — "List orders for hello@birch.example in December 2025."
- **SalesChart** — "How did sales look by product in 2025?"
- **SalesChart** — "Show me monthly revenue for 2025."
- **OrderForm** — "Create an order for hello@birch.example dated 2026-12-23 with 2 units of A4 Paper and 1 of Desk Lamp."

## How the choice works

The model reads each tool's name, description and annotations. The descriptions now say which screen each tool shows ("interactive table", "interactive chart", "interactive order form"), so "show/list orders" maps to `list_orders`, "sales totals/trends" maps to `get_sales_summary`, and "create/place an order" maps to `create_order`. Each tool also points to its `ui://` resource through `_meta.ui.resourceUri`.

No combined dashboard was added: composing several widgets into one screen belongs to Step 19.

## Reflection

What I learned: I learned how a tool points to a fixed `ui://` React widget through `_meta.ui.resourceUri`, how the host passes the tool result into the widget and lets the widget call `create_order` back with `callServerTool`, and that keeping authentication and tenant checks on the server lets one standard MCP App work in different clients.

What was hard, and how I got past it: Neon's Free plan refused a 10th branch, so I started a second free Neon project instead of deleting graded work; Windows PowerShell also broke the Hyperdrive `--body` JSON and the `/sign-in` form posted the wrong content type, so I reshaped the request in Node, fixed `/sign-in` to send JSON, and set the connector password locally without exposing it.

What I will learn next on my own: I will study Step 19's approved-parts screens, where the model composes a dashboard from small approved widgets instead of picking one fixed screen, and how to keep that composition tenant-safe.
