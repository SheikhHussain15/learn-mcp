# Step 08 notes

Live `/mcp` URL: `https://learn-mcp-step-08.hr7730774.workers.dev/mcp`

Deployed 2026-12-19, redeployed 2026-12-20 after fixing the tool text output (version `3228de94-2816-4dd4-add8-f756fc8273b8`). A `tools/list` request without a token returns `401` with a `WWW-Authenticate` header, which confirms the endpoint is live and protected.

Client-testing fix: `search_sales_policy` and `find_products` now put the passage/product text, document, line and similarity in the **text** result as well as in `structuredContent`, because Claude could not quote a citation from structured fields alone.

> Everything below marked "to record" is yours to fill in after the live client checks; do not copy guesses into a submission.

## What was built

The Step 07 multi-tenant sales server, plus pgvector search inside the same Neon database and under the same forced row-level security: `policy_documents`, `policy_passages` with 1,024-number embeddings, product description embeddings, the tools `search_sales_policy`, `find_products` and the admin-only `add_policy_document`, and a fixed retrieval question set in CI.

## Retrieval measurement (to record)

Ran `npm run eval:retrieval` on 2026-12-19 with the real `bge-m3` model:

- Found in top three: **10 / 10**
- Correct abstentions: **2 / 2**
- Chosen threshold (`MAX_COSINE_DISTANCE`, kept in sync in `evals/baseline.json`): **0.35** (no tuning needed; the initial value passed)
- Product-code trial (`npm run eval:product-codes`): for all three SKU-style questions in both companies, neither meaning search nor word search found a product — the sample catalog has no product-code column.
- Hybrid search decision: **not added**, because the question set showed no measured benefit.

## Index and cost

- `npm run explain` prints the plan. At the current small size a sequential scan is expected; the HNSW index in `0011_hnsw_index.sql` becomes useful when a scan is no longer fast enough. Plan actually seen on 2026-12-19: `Bitmap Index Scan on policy_passages_pkey` using the `org_id` prefix of the primary key — no HNSW scan. Decision: keep the HNSW index in `0011` for when the table grows, but do not force the planner to use it now; the current plan is fast and exact.
- Storage: a 1,024-number float vector is about 4 KB, so 1,000 passages cost roughly **4–5 MB** before indexes and text.
- Workers AI: [`@cf/baai/bge-m3` costs $0.012 per million input tokens (1,075 neurons per million)](https://developers.cloudflare.com/workers-ai/platform/pricing/), with 10,000 neurons free each day. A typical one-sentence passage is about 20 tokens, so 1,000 passages are about 20,000 tokens — roughly **0.02 cents**, well inside the daily free allowance.

## Client test prompts (Claude and ChatGPT)

Ask each of these of a user from company A and, where marked, of company B too:

1. **Cited answer, user's own words:** "Can a returning customer get a better discount than a new one? Tell me the exact rule and where it comes from." Expect a cited document and line.
2. **Must abstain:** "What is our policy on storing vaccines cold?" Expect the model to say the company's policies do not cover it, with no citation.
3. **Product by meaning:** "Do you sell something useful for keeping supplies organised on a shelf?" Expect only your company's products, by exact name.
4. **Same question, two companies:** "What is the maximum discount for a new customer?" Company A must answer 5 percent; company B must answer 20 percent.

Save `claude.png` and `chatgpt.png` showing a cited answer and an abstention in both clients. Crop out anything private.

## Submission (to record)

- Tag `step-08-done`, push in GitHub Desktop, and submit the form with the fork URL, last completed step and live server URL.
- Add the project defence video link here: `___`

## Reflection

What I learned: `___`

What was hard and how I got past it: `___`

What I will learn next on my own: `___`
