# Step 08: Tenancy Decision Record

This record explains how the Stockroom sales assistant serves many companies from
one deployment without letting one company see another's data. It is a design
decision, not a claim that the implementation is finished: the test results and
the invitation limitation are filled in at the end of their stages.

Stockroom's situation: many small distributors share one plan, and one large
retailer requires its own database and sign-in. A single cross-company leak would
end the contract, so isolation is the first design decision, not an afterthought.

## Decision

- **Most companies:** shared tables in one Neon database, with `org_id` on every
  business row and PostgreSQL row-level security (RLS) set for **one transaction
  at a time**.
- **Enterprise tier:** a dedicated Neon database reached through its own
  Hyperdrive config, with the same migrations applied.
- **One tenant context per request:** `{ orgId, userId, role, tier }`, resolved
  from the verified token and re-checked against the database on every call.
- **The tenant router owns the choice.** Tools never branch on tier and never
  accept a company or user ID as input.

## Comparing the three isolation models

| Criterion | Shared schema + RLS | Schema per tenant | Database (or Neon project) per tenant |
| --- | --- | --- | --- |
| **Isolation** | Logical: every query is filtered by `org_id`, and RLS enforces it even if a tool forgets its `WHERE`. A bug in the tenant context could still cross the line. | Stronger than shared tables: each company has its own tables, but all schemas share one database and one connection pool. | Strongest: separate databases, connections, credentials and blast radius. |
| **Cost** | Lowest. One database, one connection pool, one set of indexes. Fits hundreds of small customers. | Moderate. One database, but storage and the catalog grow with every company. | Highest. One database (or project) per customer, each with its own compute and password. |
| **Migrations** | Run once. | Run once **per schema** — 800 companies means 800 runs and careful version tracking. | Run once **per database**, by script, or versions drift. |
| **Noisy neighbours** | One company's heavy import can slow everyone. First fix is per-company limits; next fix is moving that company to a dedicated tier. | Partly contained: still one compute and connection pool, so contention remains. | Fully contained: one company's load cannot affect another's compute. |
| **Backups and restore** | One backup covers everyone, but restoring one company's rows needs care. | Can back up per schema, still inside one database. | Per-database backup and restore; a company can be moved or removed cleanly. |
| **Compliance** | Good for ordinary SaaS data when RLS and access are audited. | Better where customers ask for separate objects, but still one database. | Best for customers who require data in a separate database or region. |

**Chosen for Stockroom:** shared schema with RLS for the many small distributors,
and a dedicated Neon database for the enterprise retailer. This keeps cost and
migration work low for the many while meeting the one customer's requirement.
The choice lives in the tenant router, so adding a company never changes tool
code.

## What the book lessons say

- [18.9 How does one connector serve many companies?](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/what-a-tenant-is/) — a product serves many companies, each kept apart.
- [18.10 Which company is this request for?](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/where-the-tenant-comes-from/) — the company comes from the verified token, never from what the model sends.
- [18.12 What can still leak after the token is checked?](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/what-else-carries-the-company/) — keys, caches, logs and background work must carry the company too.
- [18.14 How does a company come in, change and leave?](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/a-companys-life/) — creating a company, inviting and removing members, and closing it.
- [19.7 Shared tables, or a database per company?](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/three-ways-to-keep-data-apart/) — the three models compared above.
- [19.9 What if the last call's company is still set?](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/one-company-per-transaction/) — set the company for one transaction only.
- [19.11 How does each company keep its own rules and data?](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/each-companys-own-rules-and-data/) — per-company settings without per-company code.
- [19.12 How do you prove the data stays apart?](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/proving-the-data-stays-apart/) — tests that try to cross the line and must fail.

## How tenant context reaches every place that touches company data

| Place in the server | What company data it touches | How it gets the tenant | Status in the copied Step 06 code / Step 08 plan |
| --- | --- | --- | --- |
| Verified token claims (`src/auth-config.ts`, `src/identity.ts`) | The company claim (`ORG_CLAIM`) and the user ID | The token is issued by Better Auth when the user connects. The company is chosen at connect time and stays fixed for the token's life. | Present. No tool input can set or change it. |
| Identity resolution (`src/identity.ts`, `src/index.ts` `handleMcp`) | Membership and current role in D1 | `resolveIdentity` reads the membership row from `AUTH_DB` on **every** request, so removal or demotion takes effect on the next call. | Present. Step 08 adds `tier` to this context. |
| Tools (`src/tools.ts`, `list_company_members` in `src/index.ts`) | Orders, customers, products, members | Every handler receives the resolved identity and passes only `identity.orgId` to the query layer. Inputs are tight Zod objects with `.strict()`, so `org_id` / `user_id` arguments are refused. | Present. Step 08 passes the full context, not just the ID. |
| Business queries (`src/business-queries.ts`, `src/production-queries.ts`, `src/create-order.ts`, `src/seed.ts`) | Business rows in Neon | `org_id` is always a bound parameter (`$1`), never pasted into SQL text. `forTenant()` in `src/tenant.ts` begins a transaction, sets `app.tenant_id` for that transaction only, then commits or rolls back. | Present. RLS is the backstop if a `WHERE` clause is removed. |
| D1 auth data (`AUTH_DB`) | Users, organizations, members, invitations | Queries bind `identity.orgId` (for example `WHERE m.organizationId = ?`). The role check happens before any privileged action. | Present. Step 08 adds settings and invite/remove tools here. |
| Workers KV | Per-company settings and caches | Step 06 has no KV store in use. Step 08 adds `get_company_settings` / `update_company_settings`, cached under `tenantKey(ctx, "settings")` so one company can never read another's entry. | Planned in Stage 5. The cache is cleared when settings change. |
| Logs (`src/db.ts` and later OpenTelemetry) | Error text that might contain a connection string or email | `sanitizeErrorText` removes URLs, hosts, emails and `key=value` secrets before logging. Step 08 and later steps add the company prefix to log fields via the tenant helpers. | Present for redaction; tenant-prefixed fields are added with the helpers. |
| Resources and prompts | Any document or prompt text served to the model | None are registered in the copied Step 06 server. If a later step adds one, it must take the company from the request context, never from a URI or argument. | None present. Rule recorded here for later steps. |
| Auth pages (`/sign-in`, `/consent`, `/select-organization` in `src/index.ts` and `src/pages.ts`) | Which company the session is active in | The signed-in user picks a company on a page; the connector then receives a token for that one company. No MCP tool switches company. | Present. Step 08's `list_my_companies` tells the user to reconnect to change company. |
| Background work (queues, Workflows, tasks, events) | Messages and runs started by a user | Step 06 has none. From later steps, every message carries a `TenantEnvelope { orgId, userId, requestId }` and the handler re-checks membership and role before acting. | Planned. The type is added in Stage 3; the envelope is used from Step 12 on. |

## Rules that follow from the decision

1. The company comes only from the verified token. There is no `switch_company`
   tool, and no tool, resource or prompt accepts `org_id` or `user_id`.
2. Membership and role are re-read from the database on every request. A removed
   member or demoted admin loses access on the next call, even while their token
   is still valid.
3. Every business row carries `org_id`. RLS policies use `current_setting('app.tenant_id', true)`,
   and the tenant is set with `set_config(..., $1, true)` for **one transaction**
   through `forTenant()`. A pooled connection never carries the setting into the
   next request.
4. The Worker connects to Neon only through Hyperdrive, with query caching off.
   The connector role `stockroom_connector` has no `BYPASSRLS`.
5. Names of KV keys, Durable Objects, cache entries and log fields start with the
   company (`org:<orgId>:...`), built with the tenant helpers.
6. Tools never choose between the shared and dedicated database. The tenant
   router does, using the `tier` in the context.
7. Migrations run across every tenant database by one script, so versions cannot drift.

## Invitation limitation

The Better Auth organization plugin's endpoints expect a **signed-in browser
session**, not the connector's OAuth token. The `invite_member` and
`remove_member` tools therefore write through Better Auth's database tables
inside the tenant context and check the caller's admin role themselves. They
take an **email address**, never a user ID or company ID.

The server sends **no email**. An admin creates a pending invitation and tells
the colleague where to sign in. On the server's `/select-organization` page, a
signed-in user can accept it only when:

- the invitation is still `pending` and has not expired;
- the session user has a **verified email**; and
- that verified email matches the invitation's email (compared case-insensitively).

A mismatched email or a guessed invitation ID gets a 403, so nobody can choose
their own company by trying IDs. If someone belongs to two companies, they pick
the active one on that page; the connector then receives a token for the chosen
company, and no tool can change it.

## Cross-tenant test results

The suite lives in `test/tenancy/tenancy.test.ts` and runs with `npm test`.
It uses two companies created through the real OAuth flow: company A on the
**shared** tier and company B on the **enterprise** tier (with a row in
`tenants` naming the dedicated binding). Results from the latest run:
`npm test` — **16 test files, 102 tests, all passing** (8 tests in the
cross-tenant suite).

| Attack attempted by company A against company B | Result |
| --- | --- |
| Guess an order ID belonging to B and call `list_orders` | Refused — B's order ID never appears in A's reply. |
| Run `SELECT order_id FROM orders` with **no `WHERE` clause** inside A's tenant transaction | Refused by RLS — only A's rows are visible. |
| Read B's settings from Neon through A's context | Refused — A sees its own values (or defaults), never B's. |
| Read B's settings from the KV cache | Refused — keys are `org:<orgId>:settings`, so A and B never share an entry. |
| Pass `org_id` for B to a tool (including an org the caller does not belong to) | Refused — strict schemas reject the argument before the handler runs. |
| Reach an old note resource URI or notes prompt | Refused — none are registered. |
| Keep using a token after the member was removed from the company | Refused — the next request gets 403. |
| Send a `organizationId` argument to switch company | Refused — no tool accepts it. |

Note on scope: in the local test environment both Hyperdrive bindings use the
same git-ignored connection string, so the suite proves **logical isolation by
`org_id` and RLS**, not physical separation of two databases. Physical routing is
covered by the router tests (`bindingForTenant`) and remains for the deployed
client check in Stage 8.

## Per-company single sign-on (optional Step 08 item)

This is the one optional item in Step 08, and it is deliberately narrow.

- Better Auth's SSO plugin is enabled with `organizationProvisioning.defaultRole: "member"`.
- A **signed-in admin of one company** links that company's OIDC provider on the
  server's `/configure-sso` page. The organization ID is read from the session's
  active organization, **never from the form**, so a request cannot choose a
  company. The page refuses anyone who is not an admin of that company.
- Staff who sign in through the linked provider are provisioned into **that
  organization with the member role**. Only this one OIDC flow is implemented —
  no SAML, no extra identity providers and no directory sync.
- **How this differs from Step 04:** Step 04 set up the server's own sign-in so a
  user could authorize the MCP connector and get a token. Here the company
  supplies *its own* identity provider, linked to its organization, so its staff
  arrive in the right tenant without an invitation. Step 04 answers "who is the
  user?"; this answers "which company's identity system do they use?".
- **If a person belongs to two companies:** they choose the active company on
  `/select-organization` after sign-in. The connector token then speaks for that
  one company for its whole life; to work in the other, the user reconnects and
  chooses it. No tool can switch company.

## References

- [Neon: multitenancy](https://neon.com/docs/guides/multitenancy)
- [PostgreSQL: row security policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- [Better Auth: organization plugin](https://better-auth.com/docs/plugins/organization)
- [Cloudflare Hyperdrive with Neon](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/neon/)
