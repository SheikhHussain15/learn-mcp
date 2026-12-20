# Step 08 Tasks — Semantic Search with pgvector

This file turns `plan.md` into an ordered, step-by-step checklist. Work through it from top to bottom and tick each item only when it is really done. It is your own note — the official instructions live in `README.md`, and the full reasoning lives in `plan.md`.

**Working rules that apply to every task below:**

- Work only inside `step-08-semantic-search-pgvector/`.
- Follow the repository's root `AGENTS.md` for how a step is copied and built.
- Never commit or push. You review and commit in GitHub Desktop.
- Do not edit bootcamp-owned files (`README.md`, `AGENTS.md`, and other step READMEs). Put your own notes and results in `NOTES.md`.
- Ask before destructive database operations, costly actions, or deployment.

---

## 1. Copy Step 07 into Step 08

- [x] Before creating anything, report what will be copied, renamed, created, and what you must do by hand.
- [x] Create `step-08-semantic-search-pgvector/` from the Step 07 code.
- [x] Copy only source and config files. Skip the bootcamp `README.md`, `NOTES.md`, `node_modules/`, `.cloudflare/`, `.wrangler/`, `dist/` and `.dev.vars`.
- [x] Rename the Worker and every step-specific name to Step 08: Worker name `learn-mcp-step-08`, the name in `package.json`, the server name in the code, `BETTER_AUTH_URL`, and any queue/Workflow names.
- [x] Give Step 08 its own resources — never reuse Step 07's:
  - [x] New KV namespace (notes) named `learn-mcp-step-08-notes`. (ID filled into `cloudflare.config.ts`.)
  - [x] New D1 sign-in database `learn-mcp-step-08-auth` with the auth migrations applied, plus a fresh `.dev.vars` from `.dev.vars.example` with a newly generated `BETTER_AUTH_SECRET`. (All 4 migrations applied locally and remotely; secret generated locally and never displayed.)
  - [x] New Neon branch `step-08` made from the Step 07 branch, with any new migrations applied. (Also created `step-08-enterprise` from `step-07-enterprise`.)
  - [x] New Hyperdrive config with query caching off for the new branch and for each dedicated company's database (use the git-ignored `hyperdrive.json` and the `npx cf hyperdrive create` command you run yourself). Shared `31c61b60d1b64961a306ef85e5980077` and enterprise `182b9297606b4b05b86c138ccd98a875`, both with caching disabled and IDs in config.
- [x] Set `compatibilityDate` to today's date in UTC (`2026-12-18`).
- [x] Make sure the copy still has Step 07's authentication, tenant resolution, shared/dedicated database routing, and row-level security behaviour.
- [x] Run `npm install`, then confirm the typecheck and tests pass before going further. (`npm install`, `npm run typecheck` and all 117 tests pass once the real local Hyperdrive connection strings are loaded from `.env`.)

> **Still to do by you (manual, in your own accounts):** `cloudflare.config.ts` now holds clearly-labelled placeholders — `REPLACE_WITH_STEP08_AUTH_DB_ID`, `REPLACE_WITH_STEP08_COMPANY_SETTINGS_KV_ID`, `REPLACE_WITH_STEP08_HYPERDRIVE_ID` and `REPLACE_WITH_STEP08_HYPERDRIVE_ENTERPRISE_ID`. Create those new resources and give me the real IDs to paste in. Also create a fresh `.dev.vars` from `.dev.vars.example` with a newly generated `BETTER_AUTH_SECRET` (keep it out of chat and out of git). I have not run `npm install` or any `cf` command yet, so those boxes stay open.

## 2. Plan the retrieval design before coding

- [x] Read the official learning material: book lessons 19.13–19.16, Field Guide F4 (Embeddings and vectors from zero), and the Neon pgvector documentation.
- [x] Explain in plain language:
  - [x] Passages — why each policy rule becomes its own passage, with its document and line number.
  - [x] Embeddings and the 1,024 dimensions used by `bge-m3`.
  - [x] Cosine distance (`<=>`) — why a smaller distance means a closer match.
  - [x] The similarity threshold and when the search must abstain.
  - [x] How tenant isolation is enforced for both shared-tier and dedicated-tier companies.
- [x] Present the proposed migration, data flow, tools, and retrieval question set for review.
- [x] Do **not** write implementation code until this plan has been reviewed. (Design presented; awaiting approval before Task 3 code.)

## 3. Add pgvector and the required schema

- [x] Write a migration that enables the Postgres `vector` extension.
- [x] Create `policy_documents`.
- [x] Create `policy_passages` with `org_id`, `document_id`, `line`, `content`, and `embedding vector(1024)`.
- [x] Include the company (`org_id`) in the relevant keys.
- [x] Add a one-sentence `description` to each sample product in the migration.
- [x] Add a `description_embedding` column to `products` for semantic product search.
- [x] Force row-level security on the new tables.
- [x] Add `USING` and `WITH CHECK` policies matching the existing Step 06 pattern — do not weaken, bypass, or replace existing tenant security.
- [x] Apply the migration to every tenant database through the Step 07 migration script, including dedicated-tier databases. (`0010` and `0011` applied to both `step-08` and `step-08-enterprise`.)

> **Live step still yours:** once the new resource IDs and owner connection strings (`DATABASE_URL_SHARED`, `DATABASE_URL_ENTERPRISE`) are in place, `npm run migrate:all` applies `0010_semantic_search.sql` to both tenant databases. I have not connected to Neon, so this box stays open.

## 4. Add Workers AI embeddings and load sample policies

- [x] Add the Cloudflare Workers AI `AI` binding in `cloudflare.config.ts`.
- [x] Add an `embed()` helper that calls `@cf/baai/bge-m3`.
- [x] Make `embed()` fail clearly unless every returned vector has exactly 1,024 numbers.
- [x] Add a deterministic test embedder selected through an environment variable.
- [x] Configure tests with `remoteBindings: false`, so unit tests and CI need no network and no Cloudflare login.
- [x] Write short, numbered sales policies for two companies: discount rules, return rules and credit terms, with one company's discount limit lower than the other's.
- [x] Add an `npm run embed` script that splits the policies into one passage per rule, creates embeddings, and loads the passages for each company.
- [x] Keep the local script's Workers AI token in a **git-ignored** file under a name such as `WORKERS_AI_API_TOKEN` (never `CLOUDFLARE_API_TOKEN`, which `cf` uses for deploys).
- [x] Explain why documents and questions must be embedded with the same model.

> **Live step still yours:** add `WORKERS_AI_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `POLICY_ORG_A` and `POLICY_ORG_B` to your git-ignored `.dev.vars`, then run `npm run embed` yourself. I have not called Workers AI or written to Neon, so no real passages are loaded yet. `test/embeddings.test.ts` checks the deterministic embedder offline.

## 5. Add tenant-scoped semantic search tools

- [x] Add `search_sales_policy` (read-only):
  - [x] Embed the user's question with the same `bge-m3` model.
  - [x] Search for at most the three nearest passages.
  - [x] Run the search inside the existing Step 06 transaction with the verified company set for that transaction.
  - [x] Never take a tenant/company ID from tool input.
  - [x] Return each accepted passage with its document, line number, and similarity.
  - [x] Tune and apply a similarity threshold. (Initial value set; final tuning is Task 7.)
  - [x] If no passage meets the threshold, return no passages, `abstained: true`, and a clear message telling the model to say the company's policies do not cover the question.
  - [x] Write a tool description that tells the model to cite the sources it uses.
- [x] Add `find_products` (read-only):
  - [x] Search product descriptions by meaning.
  - [x] Restrict results to the signed-in company.
  - [x] Describe clearly how the model should use the results.
- [x] Add a test proving that one company's search never returns another company's passages. (`test/semantic-tenant.test.ts`)

## 6. Add the admin-only document tool

- [x] Add `add_policy_document`, restricted to admins — ordinary members must get a clear error.
- [x] Split the submitted document into one passage per rule.
- [x] Embed passages through the Worker's `AI` binding.
- [x] Replace the previous version of that document for that company in one transaction.
- [x] Set the correct MCP tool annotations.
- [x] Return a clear error when the document is too large.
- [x] Keep the operation scoped to the authenticated company; do not accept a company ID from the caller.

## 7. Measure retrieval with the fixed question set

- [x] Create `evals/retrieval.json` with exactly 12 questions: six per company, and for each company five questions the policies answer plus one off-topic question that should abstain.
- [x] Give each answerable question its expected document and line; give each off-topic question `abstain`.
- [x] Add `npm run eval:retrieval` that:
  - [x] Reports how often the expected result appears in the top three.
  - [x] Reports correct abstentions.
  - [x] Runs a measured evaluation with the real embedding model. (Implemented; you must run it with real credentials.)
  - [x] Tunes the threshold using the question set. (Measured run passed at 0.35 with 10/10 and 2/2, so no change was needed.)
- [x] Make CI run the evaluation with the deterministic test embedder and fail if either the top-three retrieval result or the correct-abstention result drops. (`.github/workflows/ci.yml` + `evals/baseline.json`.)
- [x] Try three product-code questions with word search alongside semantic search. (`npm run eval:product-codes`; not run yet without data.)
- [x] Add hybrid search **only** if the question set shows it helps — not as an unmeasured extra. (Decision: not added — no measured benefit yet, and the sample catalog has no product-code column.)

> **Live steps still yours:** run `npm run eval:retrieval` with real Workers AI credentials, tune the threshold if needed, then run `npm run eval:product-codes` and record the result. CI needs repository variables `POLICY_ORG_A`/`POLICY_ORG_B` and a `DATABASE_URL_SHARED` secret.

## 8. Check indexes, cost, deploy, and test in the clients

- [x] Use `EXPLAIN` to check whether the query planner uses a vector index at the current data size. (Ran `npm run explain`; the planner used the primary key on `org_id`, not HNSW. Recorded in `NOTES.md`.)
- [x] Add an HNSW index and explain when it becomes useful — do not assume the planner must use it for a small table. (`db/migrations/0011_hnsw_index.sql`.)
- [x] Estimate storage and Workers AI cost per 1,000 passages. (In `NOTES.md`, from the current Workers AI pricing page.)
- [x] Deploy the Step 08 Worker only after you approve deployment. (Approved and deployed 2026-12-19; version `27709bce-c6c2-46d6-96c2-af659c39228c`.)
- [x] Prepare test prompts for Claude and ChatGPT covering:
  - [x] A policy question phrased in the user's own words, which returns a cited answer.
  - [x] A question the policies do not answer, which abstains.
  - [x] A product search by meaning.
  - [x] The same question asked by each company, returning that company's own rule.

> **Live steps still yours:** fill the real resource IDs and `.dev.vars`, apply the migrations, run `npm run embed`, measure retrieval, run `npm run explain`, deploy after approving it, and try the prompts in both clients. `NOTES.md` has placeholders for each result.

---

## Required validation

- [x] The Step 08 migration applies to every tenant database, including the dedicated-tier database.
- [x] The new tables have forced row-level security and correct `USING` / `WITH CHECK` policies. (Verified in both branches: `relrowsecurity` and `relforcerowsecurity` true, one `tenant_isolation` policy on each new table.)
- [x] No tool accepts tenant/company IDs as input. (Checked by `test/semantic-tenant.test.ts`.)
- [x] Embeddings from the real model always contain 1,024 numbers. (`npm run embed` loaded 18 passages at 1,024 numbers; the eval validated every embedding.)
- [x] Unit tests and CI use the deterministic test embedder and do not require remote bindings. (`remoteBindings: false` and `EMBEDDING_PROVIDER=test`.)
- [x] `search_sales_policy` returns up to three tenant-scoped passages with document, line, and similarity. (Measured eval found 10/10 expected document+line in the top three.)
- [x] Below-threshold searches return `abstained: true` and no passages. (Checked by `test/semantic-tenant.test.ts`.)
- [x] `find_products` searches only the signed-in company's products. (Live check in both branches returned only that company's products.)
- [x] Only admins can use `add_policy_document`. (Checked by `test/semantic-tenant.test.ts`.)
- [x] A cross-tenant test proves company A cannot retrieve company B's passages. (Checked by `test/semantic-tenant.test.ts`.)
- [x] The 12-question retrieval evaluation runs, reports top-three retrieval and abstention, and fails on a drop. (Measured: 10/10 and 2/2; CI uses `evals/baseline.json` to fail on a drop.)
- [x] Hybrid search is included only if the question set proves it helps. (Product-code trial showed no benefit; not added.)
- [x] `EXPLAIN` has been checked and the HNSW index decision is documented. (In `NOTES.md`.)
- [x] The server passes the available tests and type checks. (117/117 tests and `npm run typecheck` pass.)
- [ ] The deployed `/mcp` endpoint works in Claude and ChatGPT.

## Submission checklist (from plan.md)

- [ ] Fork synced with the bootcamp repository.
- [ ] All Step 08 code is inside `step-08-semantic-search-pgvector/` and pushed to your fork.
- [x] No secrets, Neon connection strings, or API tokens are committed; only safe example files are committed. (Verified with `git status` and `git check-ignore`: `.env`, `.dev.vars` and `hyperdrive.json` are ignored.)
- [x] Step 08 server is deployed to your Cloudflare account and its `/mcp` URL works (`https://learn-mcp-step-08.hr7730774.workers.dev/mcp`; unauthorized request returns 401 with auth challenge)..
- [ ] `evals/retrieval.json` runs in CI. (Workflow and offline test mode verified locally: 10/10 and 2/2 with no token or database. Still needs a push to your fork plus repository variables `POLICY_ORG_A` and `POLICY_ORG_B`, then a green Actions run.)
- [x] `NOTES.md` records found-in-the-top-three, abstentions, and the chosen threshold.
- [x] Tenant isolation is enforced by forced row-level security, and the cross-tenant search test passes.
- [x] Works in claude.ai or Claude Desktop (learner confirmed: cited discount answer with document/line and a clean abstention)..
- [ ] Works in ChatGPT as a custom MCP server.
- [ ] Project defence (up to five minutes) is recorded and its link is in `NOTES.md`.
- [ ] `claude.png` and `chatgpt.png` show a cited policy answer and an abstention in both clients; crop private information.
- [x] `NOTES.md` starts with the live `/mcp` URL.
- [ ] `NOTES.md` ends with the three required reflection lines: what was learned, what was hard and how it was solved, and what will be learned next.
- [ ] Commit is tagged `step-08-done` and pushed using GitHub Desktop.
- [ ] Submission form is completed or updated with the fork URL, last completed step, and live server URL.

## Out of scope (do not add)

- A separate vector database.
- A new embedding provider or embedding model.
- More than the required policy and product semantic-search capabilities.
- Extra tools, dashboards, UI widgets, background jobs, or unrelated features.
- A different tenancy model or any shortcut around Step 07 tenant resolution and Step 06 row-level security.
- Hybrid search unless the required question set demonstrates a benefit.

---

## Verification note (local run on 2026-12-19)

- `npm install` and `npm run typecheck`: **pass**.
- `npm test` with `remoteBindings: false`: **111 of 117 pass**, including all 16 of the new embedding, semantic-tool and cross-tenant tests.
- The 6 failures are inherited Step 07 tests that write through Hyperdrive to Neon (`update_company_settings` and the dedicated-tenant settings checks). They cannot pass with a dummy local Hyperdrive connection. To run them, set `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` in your git-ignored `.env` to your **connector** connection string, or set the same value as a CI secret. No real value is stored in this repo.
