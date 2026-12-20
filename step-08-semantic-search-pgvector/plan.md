# Step 08 Plan --- Semantic Search with pgvector

## Goal

Extend the Step 07 multi-tenant MCP server with semantic search on Neon
using pgvector. Search must stay inside the signed-in company, return
document-and-line citations, and abstain when no passage is relevant
enough. A fixed retrieval question set must measure quality and fail CI
if retrieval or abstention gets worse.

Follow the official Step 08 instructions:
https://github.com/panaversity/learn-mcp/tree/main/step-08-semantic-search-pgvector

## Scope and rules

-   Work only in `step-08-semantic-search-pgvector/`.
-   Start by copying Step 07 into this folder, following the
    repository's `AGENTS.md` copying rules. Name the Worker
    `learn-mcp-step-08`.
-   Keep earlier steps independent and working.
-   Use the existing stack: TypeScript, Cloudflare Workers, Neon
    Postgres, Better Auth, and the Step 07 tenant architecture.
-   Use pgvector inside the same Neon databases and tables protected by
    row-level security. Do not add a separate vector database.
-   Generate embeddings with Cloudflare Workers AI using
    `@cf/baai/bge-m3`, through the Worker's `AI` binding. Every vector
    must have exactly 1,024 dimensions.
-   Use the same embedding model for stored passages, product
    descriptions, and search questions.
-   Keep every query tenant-scoped through the existing tenant context
    and Step 06 transaction helper. Never accept a company or user ID
    from tool input.
-   Apply migrations to every tenant database using the Step 07
    migration script, including dedicated-tier databases.
-   Keep secrets out of source control. The local embedding script's API
    token must be stored in a git-ignored file under a name such as
    `WORKERS_AI_API_TOKEN`, not `CLOUDFLARE_API_TOKEN`.
-   Do not add features that are not required by the official Step 08
    README.
-   Do not edit the bootcamp-owned `README.md`, `AGENTS.md`, or other
    bootcamp-owned files.
-   Do not commit or push. The learner reviews and commits in GitHub
    Desktop.

## Implementation plan

### 1. Copy Step 07 into Step 08

-   Create `step-08-semantic-search-pgvector/` from the Step 07 code.
-   Follow the copy exclusions and setup rules in `AGENTS.md`.
-   Rename the Worker and step-specific resources/configuration to Step
    08.
-   Preserve the Step 07 authentication, tenant resolution,
    shared/dedicated database routing, and row-level security behaviour.
-   Before making changes, report what will be copied, renamed, created,
    and what the learner must do manually.

### 2. Plan the retrieval design before coding

Read the official Step 08 learning material: - Book lessons
19.13--19.16. - Field guide F4: Embeddings and vectors from zero. - Neon
pgvector documentation.

Explain in simple language: - Passages and why each policy rule becomes
its own passage. - Embeddings and the 1,024 dimensions used by
`bge-m3`. - Cosine distance (`<=>`) and why a smaller distance means a
closer match. - The similarity threshold and when the search must
abstain. - How tenant isolation remains enforced for both shared-tier
and dedicated-tier companies.

Then present the proposed migration, data flow, tools, and retrieval
question set for review. Do not write implementation code until the plan
is reviewed.

### 3. Add pgvector and the required schema

Create a migration that:

-   Enables the Postgres `vector` extension.
-   Creates `policy_documents`.
-   Creates `policy_passages` with:
    -   `org_id`
    -   `document_id`
    -   `line`
    -   `content`
    -   `embedding vector(1024)`
-   Includes the company (`org_id`) in the relevant keys.
-   Adds a one-sentence `description` to each sample product in the
    migration.
-   Adds `description_embedding` to products for semantic product
    search.
-   Forces row-level security on the new tables.
-   Adds `USING` and `WITH CHECK` policies matching the existing Step 06
    pattern.
-   Applies the migration to every tenant database through the Step 07
    migration script.

Do not weaken, bypass, or replace existing tenant security.

### 4. Add Workers AI embeddings and load sample policies

-   Add the Cloudflare Workers AI `AI` binding in
    `cloudflare.config.ts`.
-   Add an `embed()` helper that calls `@cf/baai/bge-m3`.
-   Validate that every returned embedding contains exactly 1,024
    numbers; fail clearly if it does not.
-   Add a deterministic test embedder selected through an environment
    variable.
-   Configure tests with `remoteBindings: false`, so unit tests and CI
    do not need network access or a Cloudflare login.
-   Create short numbered sales policies for two companies. Include
    discount rules, return rules, and credit terms. One company's
    discount limit must be lower than the other's.
-   Add `npm run embed` to split policies into one passage per rule,
    create embeddings, and load the passages for each company.
-   Keep the local script's Workers AI token in a git-ignored file,
    using `WORKERS_AI_API_TOKEN` or another name that Cloudflare does
    not mistake for its deploy token.
-   Explain why documents and questions must use the same embedding
    model.

### 5. Add tenant-scoped semantic search tools

Add these read-only tools:

**`search_sales_policy`** - Embed the user's question with the same
`bge-m3` model. - Search for at most the three nearest passages. - Run
the search inside the existing Step 06 transaction, with the verified
company set for that transaction. - Never take a tenant/company ID from
tool input. - Return each accepted passage with its document, line
number, and similarity. - Tune and apply a similarity threshold. - If no
passage meets the threshold, return no passages, `abstained: true`, and
a clear message instructing the model to say that the company's policies
do not cover the question. - Include tool descriptions that tell the
model to cite the sources it uses.

**`find_products`** - Search product descriptions by meaning. - Restrict
results to the signed-in company. - Keep it read-only and describe
clearly how the model should use the results.

Add a test proving that one company's search never returns another
company's passages.

### 6. Add the admin-only document tool

Add `add_policy_document`:

-   Admin-only; ordinary members must receive a clear error.
-   Split the submitted document into one passage per rule.
-   Embed passages through the Worker's `AI` binding.
-   Replace the previous version of that document for that company in
    one transaction.
-   Use correct MCP tool annotations.
-   Return a clear error when the document is too large.
-   Keep the operation scoped to the authenticated company; do not
    accept a company ID from the caller.

### 7. Measure retrieval with the fixed question set

Create `evals/retrieval.json` containing exactly 12 questions: - Six
questions for each of the two companies. - For each company, five
questions that the policies answer and one off-topic question that
should abstain. - Each answerable question must specify the expected
document and line. - Each off-topic question must specify `abstain`.

Add `npm run eval:retrieval`: - Report how often the expected result
appears in the top three. - Report correct abstentions. - Run a measured
evaluation with the real embedding model. - Tune the threshold using the
question set. - Make CI run the evaluation with the deterministic test
embedder. - Fail CI if either the top-three retrieval result or
correct-abstention result drops.

Try three product-code questions with word search alongside semantic
search. Add hybrid search only if the question set demonstrates that it
helps. Do not add hybrid search merely as an unmeasured extra.

### 8. Check indexes, cost, deploy, and test in the clients

-   Use `EXPLAIN` to check whether the query planner uses a vector index
    at the current data size.
-   Add an HNSW index and explain when it becomes useful. Do not assume
    the planner must use it for a small table.
-   Estimate storage and Workers AI cost per 1,000 passages.
-   Deploy the Step 08 Worker only after the learner approves
    deployment.
-   Provide test prompts for Claude and ChatGPT covering:
    1.  A policy question phrased in the user's own words, which should
        return a cited answer.
    2.  A question the policies do not answer, which must abstain.
    3.  A product search by meaning.
    4.  The same question asked by each company, which must return that
        company's own rule.

## Required validation

Run the checks supported by the project and verify all of the following:

-   The Step 08 migration applies to every tenant database, including
    the dedicated-tier database.
-   The new tables have forced row-level security and correct `USING` /
    `WITH CHECK` policies.
-   No tool accepts tenant/company IDs as input.
-   Embeddings from the real model always contain 1,024 numbers.
-   Unit tests and CI use the deterministic test embedder and do not
    require remote bindings.
-   `search_sales_policy` returns up to three tenant-scoped passages
    with document, line, and similarity.
-   Below-threshold searches return `abstained: true` and no passages.
-   `find_products` searches only the signed-in company's products.
-   Only admins can use `add_policy_document`.
-   A cross-tenant test proves that company A cannot retrieve company
    B's passages.
-   The 12-question retrieval evaluation runs, reports top-three
    retrieval and abstention, and fails on a drop.
-   Hybrid search is included only if the question set proves it helps.
-   `EXPLAIN` has been checked and the HNSW index decision is
    documented.
-   The server passes the available tests and type checks.
-   The deployed `/mcp` endpoint works in Claude and ChatGPT.

## Submission checklist

Before marking Step 08 complete, confirm the official checklist:

-   [ ] Fork synced with the bootcamp repository.
-   [ ] All Step 08 code is inside `step-08-semantic-search-pgvector/`
    and pushed to the learner's fork.
-   [ ] No secrets, Neon connection strings, or API tokens are
    committed; only safe example files are committed.
-   [ ] Step 08 server is deployed to the learner's Cloudflare account
    and its `/mcp` URL works.
-   [ ] `evals/retrieval.json` runs in CI.
-   [ ] `NOTES.md` records found-in-the-top-three, abstentions, and the
    chosen threshold.
-   [ ] Tenant isolation is enforced by forced row-level security, and
    the cross-tenant search test passes.
-   [ ] Works in claude.ai or Claude Desktop.
-   [ ] Works in ChatGPT as a custom MCP server.
-   [ ] Project defence (up to five minutes) is recorded and its link is
    in `NOTES.md`.
-   [ ] `claude.png` and `chatgpt.png` show a cited policy answer and an
    abstention in both clients; crop private information.
-   [ ] `NOTES.md` starts with the live `/mcp` URL.
-   [ ] `NOTES.md` ends with the three required reflection lines: what
    was learned, what was hard and how it was solved, and what will be
    learned next.
-   [ ] Commit is tagged `step-08-done` and pushed using GitHub Desktop.
-   [ ] Submission form is completed or updated with the fork URL, last
    completed step, and live server URL.

## Out of scope

Do not add: - A separate vector database. - A new embedding provider or
embedding model. - More than the required policy and product
semantic-search capabilities. - Extra tools, dashboards, UI widgets,
background jobs, or unrelated features. - A different tenancy model or
any shortcut around Step 07 tenant resolution and Step 06 row-level
security. - Hybrid search unless the required question set demonstrates
a benefit.

## Important working rules

-   Read the repository's `AGENTS.md` before changing files.
-   Work only inside the Step 08 folder.
-   Ask before destructive database operations, costly actions, or
    deployment.
-   Never commit or push on the learner's behalf.
-   Do not edit the step's official `README.md`; put learner notes and
    results in `NOTES.md`.
-   Keep earlier steps working independently.
