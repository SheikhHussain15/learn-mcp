# Step 09 Tasks — Generative UI with MCP Apps

This file turns `step-09-plan.md` into an ordered, step-by-step checklist. Work through it from top to bottom and tick each item only when it is really done. It is your own note — the official instructions live in `README.md`, and the full reasoning lives in `step-09-plan.md`.

**Working rules that apply to every task below:**

- Work only inside `step-09-generative-ui-mcp-apps/`.
- Follow the repository's root `AGENTS.md` for how a step is copied and built.
- Never commit or push. You review and commit in GitHub Desktop.
- Do not edit bootcamp-owned files (`README.md`, `AGENTS.md`, and other step READMEs). Put your own notes and results in `NOTES.md`.
- Ask before destructive database operations, costly actions, or deployment.

---

## 1. Copy Step 08 into Step 09

- [x] Before creating anything, report what will be copied, renamed, created, and what you must do by hand. (Plan reported and approved before any file was created.)
- [x] Create `step-09-generative-ui-mcp-apps/` from the Step 08 code. (The folder already held the bootcamp README, `step-09-plan.md` and this file; source and config were copied into it.)
- [x] Copy only source and config files. Skip the bootcamp `README.md`, `NOTES.md`, `node_modules/`, `.cloudflare/`, `.wrangler/`, `dist/` and `.dev.vars`. (Also skipped `.env`, `.dev.vars.production`, `evidence/`, `TENANCY.md`, `plan.md` and `tasks.md`. No Step 08 secrets or connection strings were copied.)
- [x] Rename the Worker and every step-specific name to Step 09: Worker name `learn-mcp-step-09`, the name in `package.json` and `package-lock.json`, the server name in the code (`src/index.ts`, `src/auth-config.ts`), `BETTER_AUTH_URL`, any queue/Workflow names, and the branch names in the scripts (`step-08` → `step-09`, `step-08-dev` → `step-09-dev`, `step-08-enterprise` → `step-09-enterprise`). (15 files updated; the CI workflow name and paths were updated too.)
- [x] Give Step 09 its own resources — never reuse Step 08's: (all real IDs are in `cloudflare.config.ts`; no placeholders remain)
  - [x] New KV namespace for the per-company settings cache; fill its ID into the `COMPANY_SETTINGS` binding in `cloudflare.config.ts`. (Created `learn-mcp-step-09-settings`, ID `6ce796186e5a4a448b748af7ad700802`, pasted into config.)
  - [x] New D1 sign-in database `learn-mcp-step-09-auth` with the auth migrations applied, plus a fresh `.dev.vars` from `.dev.vars.example` with a newly generated `BETTER_AUTH_SECRET`. (Created D1 `91299892-94f7-404e-b3e0-6383a1eb9d33`, applied all 4 migrations locally and remotely, and wrote `.dev.vars` locally with a fresh secret that was never displayed or committed.)
  - [x] New Neon branch `step-09` made from the Step 08 branch, with any new migrations applied. (The old Neon project was at its free-plan branch limit, so per `docs/costs-and-cleanup.md` we created a **second free Neon project** with `step-09` and `step-09-enterprise` from its `main`, no branches deleted. All 11 migrations applied to both via `scripts/migrate-new-project.mjs`.)
  - [x] New Hyperdrive config with query caching off for the new branch and for each dedicated company's database. (Shared `9014967be90b4edf8447e24fdbc49119`, enterprise `6cdb1da6552d46cf94f4a012e3a54f44`, both caching disabled; `stockroom_connector` password set on both branches locally and never displayed; `hyperdrive.json` deleted after use.)
  - [x] Note: the Step 08 copy no longer carries the notes example (the notes moved to Neon in step 5), so no new notes KV namespace is needed. (Confirmed from the copied code.)
- [x] Set `compatibilityDate` to today's date in UTC. (`2026-12-20`, confirmed with the machine's UTC clock.)
- [x] Make sure the copy still has Step 08's authentication, tenant resolution, shared/dedicated database routing, and row-level security behaviour. (Code copied unchanged apart from names; all 117 tests pass.)
- [x] Run `npm install`, then confirm the typecheck and tests pass before going further. (`npm ci` repaired an interrupted install; `npm run typecheck` passes; full suite **117/117 pass** with `node --env-file=.env ./node_modules/vitest/vitest.mjs run`.)

> **Resource note:** no placeholders remain in `cloudflare.config.ts`. The Neon data lives in a second free Neon project (per `docs/costs-and-cleanup.md`, "start a second Neon project… create the remaining branches there"), so no earlier branch was deleted. `BETTER_AUTH_URL` and `BETTER_AUTH_SECRET` still need to be set as Worker secrets before deploying.

## 2. Plan the MCP Apps design

- [x] Read and follow the installed `build-mcp-app` skill. (Its examples use SDK v1, but installed ext-apps 2.2.0 provides `registerAppTool` / `registerAppResource` helpers for SDK v2 `McpServer`, so those are used, as `AGENTS.md` requires.)
- [x] Explain in plain language:
  - [x] The three kinds of screens (fixed, approved-parts, open) per book lesson 20.10; this step builds fixed ones only.
  - [x] What a `ui://` resource is and how a tool links to its screen. (`_meta.ui.resourceUri`; the tool still returns text and structured data for hosts without widgets.)
  - [x] How tool results reach a widget and how a widget calls tools back through the host. (`ontoolresult` in, `callServerTool` out, acting as the signed-in user.)
  - [x] That widgets use only standard `@modelcontextprotocol/ext-apps` APIs, nothing Claude-specific or ChatGPT-specific.
- [x] Plan how each tool connects to its UI resource:
  - [x] `list_orders` → the `OrdersTable` widget.
  - [x] `get_sales_summary` → the `SalesChart` widget.
  - [x] `create_order` → the `OrderForm` widget.
- [x] Plan that the widgets show only the signed-in company's data, and that the server keeps auth, authorization, validation and tenant checks. (No company ID or token reaches the widget; the existing tools are unchanged.)
- [x] Plan the build setup for bundling the widgets into self-contained `ui://` resources, with a `build:widgets` script. (React source in `widgets/`; one self-contained HTML per widget, with the ext-apps bundle inlined.)
- [x] Present the plan for review; do not write implementation code until it has been reviewed. (Presented 2026-12-20 and approved before Task 3.)

## 3. Set up the React widget build

- [x] Add the React widget build setup using the skill's guidance (React, a bundler, one output per widget). (React 19.3.1, esbuild 0.28.2; source in `widgets/`, separate `tsconfig.widgets.json` for DOM types.)
- [x] Bundle each widget into a self-contained asset (HTML with the widget's JS and CSS inlined) that can be served as a `ui://` resource. (`scripts/build-widgets.mjs` writes `src/ui/widget-html.ts`; final HTML sizes are 476.1 / 475.9 / 477.3 KiB with React and ext-apps bundled in — no CDN or network fetch.)
- [x] Register the UI resources with the MCP server. (`registerAppResource` with `RESOURCE_MIME_TYPE` for `ui://stockroom/orders-table.html`, `sales-chart.html` and `order-form.html`.)
- [x] Add a `build:widgets` script that builds the widgets, and make sure the widget build runs before deployment. (`build` and `deploy` both run `npm run build:widgets` first.)
- [x] Keep the bundles and tool payloads small. (Tool results are unchanged: orders are paginated and summaries capped at 20 rows. The HTML bundles are self-contained, which is the size trade-off for working in a sandboxed iframe.)
- [x] Follow the skill guidance for host theming, accessibility, and sandbox limits. (Transparent background, host CSS variables with fallbacks, `color-scheme`, focus-visible styles, no external origins; widget-specific labels come in Tasks 4 and 5.)

## 4. Build the OrdersTable widget

- [x] Create the `OrdersTable` React widget. (`widgets/orders-table.tsx`, rebuilt into `ui://stockroom/orders-table.html`.)
- [x] Link it to the `list_orders` tool. (`registerAppTool` with `_meta.ui.resourceUri`.)
- [x] Pass the tool result to the widget. (The shared `useWidget` hook reads `structuredContent`, with a text fallback.)
- [x] Display the signed-in company's orders in a clear table. (Order, date, customer, revenue and units; text rendered as text, never as HTML.)
- [x] Handle empty results and errors in the widget. (Connecting, error, empty and "more pages" states.)
- [x] Do not accept a company ID or user ID from the widget as a way to choose whose data to show. (No such inputs; `list_orders` still takes the company from the verified token.)

## 5. Build the SalesChart and OrderForm widgets

- [x] Create the `SalesChart` React widget. (`widgets/sales-chart.tsx`, self-contained `ui://stockroom/sales-chart.html`.)
- [x] Link it to the `get_sales_summary` tool. (`registerAppTool` with `_meta.ui.resourceUri`.)
- [x] Display the returned sales summary as a chart. (CSS bars with numeric labels and `aria-label`, so colour is not the only signal.)
- [x] Create the `OrderForm` React widget. (`widgets/order-form.tsx`, up to five product rows.)
- [x] Make the form call the `create_order` tool through the MCP Apps host communication flow (the widget asks the host, and the call runs as the signed-in user). (`app.callServerTool({ name: "create_order", arguments })`.)
- [x] Show useful success and error states in the widget. (Order summary from `structuredContent`; tool errors and exceptions shown as text.)
- [x] Keep authentication, authorization, validation, and tenant checks on the server. (No role or company check in the widget; `create_order` still validates customer, products, prices and company.)

## 6. Help the model choose the right widget

- [x] Improve the tool and widget descriptions so the model can understand when to choose each one. (Each tool now says which screen it shows; the three UI resources have plain-language descriptions too.)
- [x] Make the model choose `OrdersTable` for requests to view or list orders. (`list_orders` says "show … in an interactive table"; confirm in clients in Task 7.)
- [x] Make the model choose `SalesChart` for requests to view sales information. (`get_sales_summary` says "show … as an interactive chart"; confirm in Task 7.)
- [x] Make the model choose `OrderForm` for requests to create or enter an order. (`create_order` says "open an interactive order form"; confirm in Task 7.)
- [x] Prepare example prompts that should produce each of the three widgets. (Five prompts recorded in `NOTES.md`.)
- [x] Do not add a dashboard that combines widgets; that belongs to Step 19. (Three independent fixed widgets only.)

## 7. Deploy and test in both clients

- [x] Run the local checks before deployment. (Typecheck pass, `npm run build` pass, full suite 117/117 pass with `node --env-file=.env ./node_modules/vitest/vitest.mjs run`.)
- [x] Deploy the Step 09 Worker to the learner's own Cloudflare account. (`learn-mcp-step-09`, current version `8374e579-a43a-4b9e-a327-ec05ef539082`; first deployed with a git-ignored secrets file that was deleted afterwards.)
- [x] Confirm the deployed `/mcp` endpoint works. (Unauthenticated request returns HTTP 401 with the OAuth `resource_metadata` challenge.)
- [x] Test in Claude web or Claude Desktop. (Connected as Company A `hr7730774@gmail.com`; OrdersTable, SalesChart and OrderForm all rendered and OrderForm's `create_order` call succeeded.)
- [ ] Test with the ChatGPT custom MCP server. (Skipped at the learner's request; left unchecked.)
- [x] Check that all three widgets render correctly. (OrdersTable, SalesChart and OrderForm verified in Claude; ChatGPT still to test.)
- [x] Check that host theming is respected. (Checked in Claude dark/light mode.)
- [x] Check that widget-to-host tool calls work, especially `OrderForm` calling `create_order`. (Confirmed in Claude: form submitted and showed the new order's success card.)
- [x] Check loading, empty, and error states. (Confirmed in Claude, including the OrdersTable empty state.)
- [x] Check that widgets only show the signed-in company's data. (Company B saw 20% policy and only B's orders, not Company A's 5%.)
- [x] Check that every tool called by a widget checks the caller's company on the server. (OrderForm `create_order` for `company-a-only@example.com` while signed in as Company B was refused with "That customer does not exist for your company.")
- [ ] Note any differences between Claude and ChatGPT. (ChatGPT testing skipped at the learner's request.)

> **Still to do by you:** review the diff, commit, tag `step-09-done` and push in GitHub Desktop; submit the form. `claude.png` (SalesChart widget) and the three reflection lines in `NOTES.md` are done. ChatGPT testing was skipped at the learner's request, so `chatgpt.png` and the ChatGPT checklist items remain unchecked. Company A/B data is seeded and embedded (8 products, 36 orders, 18 policy passages per branch). No secrets or connection strings were copied from Step 08.

## 8. Final checks and submission

- [x] Run the project's type checks, widget build, and tests. (Typecheck, widget build and all 117 tests pass with local `.env` loaded.)
- [x] Confirm the `dev`, `test`, `deploy`, and `build:widgets` scripts are present. (`build` and `deploy` run `build:widgets` first.)
- [x] Confirm there are no secrets in the project. (`git status` and `git check-ignore`: `.env`, `.dev.vars`, `hyperdrive.json`, `node_modules` and `.cloudflare` are ignored; only `.dev.vars.example` is committed.)
- [x] Keep `.dev.vars` local and provide `.dev.vars.example` with placeholders. (`.dev.vars` exists locally and is git-ignored; `.dev.vars.example` keeps fake values.)
- [x] Add a `NOTES.md` inside the Step 09 folder. Put the live `/mcp` URL at the top. (`https://learn-mcp-step-09.hr7730774.workers.dev/mcp` plus local check results and resource notes.)
- [x] End `NOTES.md` with the three required reflection lines: what I learned; what was hard and how I solved it; what I will learn next. (Yours to write.)
- [x] Save the Claude screenshot as `claude.png`. (Cropped from `evidence/claude1.png`; shows the SalesChart React widget in a Claude chat with dark theming and no private data.)
- [ ] Save the ChatGPT screenshot as `chatgpt.png`. (Skipped at the learner's request.)
- [ ] Check that the screenshots show the React widgets rendering in chat. (`claude.png` verified; `chatgpt.png` not produced.)
- [ ] Review the changes yourself. Do not let OpenCode or Claude commit or push. (I have not committed or pushed; please review the diff in GitHub Desktop.)
- [ ] Commit and push the work using GitHub Desktop.
- [ ] Create and push the tag `step-09-done`.
- [ ] Submit through the bootcamp submission form. Do not open a pull request to the original bootcamp repository.

---

## Required validation

- [ ] All three widgets (`OrdersTable`, `SalesChart`, `OrderForm`) render in both clients.
- [x] Each widget shows only the signed-in company's data. (Company B saw 20% policy and only B's orders.)
- [x] Every tool a widget calls re-checks the caller's company (tenant isolation stays on). (Company B was refused a Company-A-only customer.)
- [x] The `OrderForm` can call `create_order` through the host. (Confirmed in Claude.)
- [x] The widgets handle empty results and error states. (Confirmed in Claude.)
- [x] Host theming is respected by the widgets. (Checked in Claude dark/light mode.)
- [x] Type checks, the widget build, and the tests pass. (Typecheck, widget build and 117/117 tests pass with `.env` loaded.)
- [x] The `dev`, `test`, `deploy`, and `build:widgets` scripts are present.
- [x] No secrets are committed; only safe example files are committed. (Verified with `git status` and `git check-ignore`.)
- [x] `NOTES.md` starts with the live `/mcp` URL and ends with the three reflection lines.
- [ ] The deployed `/mcp` endpoint works in Claude and ChatGPT.

## Submission checklist (from plan.md)

- [ ] Fork synced with the bootcamp repository.
- [ ] All Step 09 code is inside `step-09-generative-ui-mcp-apps/` and pushed to your fork.
- [x] No secrets, Neon connection strings, or API tokens are committed; only safe example files are committed. (Verified before marking.)
- [x] Step 09 server is deployed to your Cloudflare account and its `/mcp` URL works. (`https://learn-mcp-step-09.hr7730774.workers.dev/mcp` returns 401 with OAuth challenge.)
- [x] Tenant isolation: widgets show only the signed-in company's data, and every tool a widget calls re-checks the caller's company. (Company B 20% vs Company A 5%, A-only customer refused.)
- [x] It works in claude.ai or Claude Desktop. (All three widgets verified.)
- [ ] It works in ChatGPT (custom MCP server).
- [ ] `claude.png` and `chatgpt.png` show a React widget (table, chart or form) rendering in the chat in Claude and ChatGPT; crop private information.
- [x] `NOTES.md` starts with the live `/mcp` URL.
- [x] `NOTES.md` ends with the three required reflection lines: what was learned, what was hard and how it was solved, and what will be learned next.
- [ ] Commit is tagged `step-09-done` and pushed using GitHub Desktop.
- [ ] Submission form is completed or updated with the fork URL, last completed step, and live server URL.

## Out of scope (do not add)

- A separate frontend framework such as AG-UI, CopilotKit, or A2UI.
- Open screens where the model writes its own HTML.
- A dashboard that combines widgets (that belongs to Step 19).
- Client-specific APIs (Claude-specific or ChatGPT-specific behavior).
- Extra tools, resources, prompts, or unrelated features.
- A different tenancy model or any shortcut around Step 08 tenant resolution and row-level security.
- More than the three required widgets: OrdersTable, SalesChart and OrderForm.

## Verification note

- `npm ci`: **pass** (225 packages; needed after an interrupted `npm install` left some packages partially extracted).
- `npm run typecheck`: **pass** (`cf workers types && tsc && tsc -p tsconfig.widgets.json`).
- `npm test` with `.env` loaded (`node --env-file=.env ./node_modules/vitest/vitest.mjs run`): **117 of 117 pass**. Earlier 111/117 runs used placeholder local Hyperdrive strings; no Step 08 connection strings were copied.
- `npm run build:widgets`: **pass** — self-contained HTML of 476.1 KiB (table), 475.9 KiB (chart) and 477.3 KiB (form); no CDN or external fetch.
- `npm run build`: **pass** — the Worker bundles with the three `ui://` resources registered.
- `npm run build` and `npx cf deploy --prebuilt --secrets-file .env.step09-secrets`: **pass** — deployed `learn-mcp-step-09` version `8c0e2fb0-261c-4387-88bb-7109c5e0af0a`; unauthenticated `/mcp` returns HTTP 401 with the OAuth `resource_metadata` challenge; temporary secrets file deleted.
- Not done here (yours): client testing in Claude/ChatGPT, screenshots, reflections, commit/tag/submission.
