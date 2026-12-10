https://learn-mcp-step-04.hr7730774.workers.dev/mcp

# Step 04 — Notes

Live `/mcp` URL: https://learn-mcp-step-04.hr7730774.workers.dev/mcp

## What I built

The Step 03 notes server is now behind OAuth. Claude and other MCP clients first get a `401` with a `WWW-Authenticate` discovery challenge, then sign in through Better Auth and call the same notes tools with a bearer token.

- Better Auth is the OAuth authorization server; the Worker at `/mcp` is the protected resource server.
- Better Auth data lives in Cloudflare D1 (`AUTH_DB`). Notes still live in Workers KV (`NOTES`).
- Organization, member, invitation and role tables come from Better Auth's organization plugin.
- Each MCP request resolves the user and company only from verified token claims, then reads the current membership and role from D1 again.
- Notes are private with keys of the form `org:<orgId>:user:<userId>:note:<noteId>`. Listing and resource reads use only that prefix.
- `list_company_members` checks the current role inside the tool handler. In this build only `admin` may call it; `owner` and `member` receive a clear 403-style tool error.
- `mcp:read` is required for reads, lists, resources and prompts; `mcp:write` is required for `create_note` and `delete_note`. A write does not silently require `mcp:read`.

## Architecture and bindings

- Worker name: `learn-mcp-step-04`
- KV binding: `NOTES`, namespace ID `d488cdc8fe6c4747b9a293ba5349f894`
- D1 binding: `AUTH_DB`
- D1 database name: `learn-mcp-step-04-auth-restart`
- D1 database ID: `bba1d71b-7b5a-4e68-ba90-0c258bd34dab`
- Compatibility date: `2026-12-09` (local dev used `--compatibility-date 2026-12-04` because local workerd is older)

Environment values used by the Worker:

- `BETTER_AUTH_SECRET` — secret, set with `wrangler secret put`; never committed or printed.
- `BETTER_AUTH_URL` — public base URL, also stored with `wrangler secret put` so no config edit was needed.

The old attempt's code is archived under `archive-previous-attempt/` for reference only. It is not deployed.

## D1 and migrations

D1 holds only authentication data: users, sessions, accounts, verification records, OAuth clients/tokens/consents, JWKS, organizations, members and invitations.

Migration commands used:

```bash
npx wrangler d1 migrations apply AUTH_DB --local
npx wrangler d1 migrations apply AUTH_DB --remote
```

Status at the end of this step: both local and remote report **No migrations to apply**. Remote `num_tables` was confirmed as 16.

The generated migration is committed as `migrations/0001_better_auth.sql`. No secret values are in it.

## Tests and verification

Commands run repeatedly and passing at the end:

```bash
npm run typecheck
npm test
npx wrangler d1 migrations list AUTH_DB --local
npx wrangler d1 migrations list AUTH_DB --remote
npx wrangler d1 info learn-mcp-step-04-auth-restart --json
npm run dev -- --port 8787 --compatibility-date 2026-12-04
npm run deploy
```

Final automated result: 8 test files, 47 tests passed. Tests cover discovery, 401 challenges, invalid/wrong-audience/session-style tokens, scopes, identity and membership resolution, removal and demotion, organisation selection, note ownership, admin access, and CIMD transport URL/redirect/size/TLS rules.

Local unauthenticated `/mcp` returned HTTP 401 with:

```text
WWW-Authenticate: Bearer resource_metadata="http://localhost:8787/.well-known/oauth-protected-resource/mcp", scope="mcp:read"
```

Deployed unauthenticated `/mcp` returned HTTP 401 with the equivalent public `resource_metadata` URL. Both protected-resource metadata paths and the path-inserted authorization-server metadata returned HTTP 200 with valid JSON.

## Claude client test

Claude was tested against the deployed server. The connector `Hr7730774 MCP` connected successfully.

- OAuth used DCR fallback with a generated `client_id`.
- A new test user signed up, created a personal company and approved scopes `mcp:read`, `mcp:write`, `offline_access`.
- `create_note` succeeded: note `Claude connector test` with ID `ca6454f5-bfed-4db2-b16c-aa9df0dec36c`.
- `list_notes` returned only that note.
- `list_company_members` first returned `403 Forbidden: only company admins may list members.`
- After the test user's D1 role was changed to `admin`, the same tool returned `Found 1 member(s).` This confirms the role is re-read from D1 on each request.

Screenshots are in `evidence/`:

- `evidence/claude.png` — admin tool success
- `evidence/claude-tools.png` — note creation and listing
- `evidence/claude-admin.jpeg` — admin tool result

ChatGPT was **not tested**, by instruction. There is no `chatgpt.png`.

## Known limitations

- CIMD is **not advertised** at present. Claude used a CIMD URL (`https://claude.ai/oauth/mcp-oauth-client-metadata`), but Workers cannot open TCP connections to Cloudflare-fronted hosts such as `claude.ai`, so the secure CIMD transport could not fetch it. To keep clients working, CIMD advertisement was disabled and DCR is now the active registration path. The secure transport files remain in the repo but are not used by the deployed auth instance. No normal `fetch()` fallback was added.
- Better Auth 1.7.30 does not enforce `typ: "at+jwt"` in `requireMcpAuth` when keys are read in-process. This is documented and unchanged; session JWTs are rejected by audience checks and the browser session JWT paths are disabled.
- Local workerd needs the compatibility-date override; production uses the config value.
- Project defence recording is not yet recorded.

## Submission state

- Code and evidence are in `step-04-auth/`.
- No secrets are committed; only `.dev.vars.example` with fake placeholders is present.
- No commit, tag or push was made by OpenCode. Tag `step-04-done` and push in GitHub Desktop after your review.
- Update the submission form with the fork URL, this step and the live `/mcp` URL.

## Reflection

What I learned: I learned how OAuth discovery, tokens, company membership and per-user KV keys fit together to make a remote MCP server safe for different users and companies.

What was hard and how I got past it: The hardest part was CIMD on Workers, because the safe TCP transport cannot reach Cloudflare-fronted metadata hosts. I investigated the exact error, did not add an insecure fallback, and moved to the approved DCR path so real clients could still connect.

What I will learn next on my own: I will learn how to make CIMD work safely on Cloudflare edge, and how Claude and ChatGPT differ when registering custom MCP servers.
