# Step 04 — Restart and Implementation Plan

> **Purpose:** Rebuild `step-04-auth/` carefully from the completed Step 03, following the official Panaversity Step 04 requirements. OpenCode must work through this document in order, one phase at a time, and must prove each phase works before continuing.

## 0. Rules OpenCode must follow

Read the repository-root `AGENTS.md`, `CLAUDE.md` (if present), the official `step-04-auth/README.md`, and this `plan.md` before changing files.

1. **Use the official instructions as the source of truth.** The official bootcamp Step 04 README and repository `AGENTS.md` take high priority over examples from student repositories.
2. **Use OpenCode as the coding assistant.** Do not assume Claude Code-specific features or skills are installed. Use the tools available in this OpenCode environment.
3. **Work only inside `step-04-auth/`.** Do not change Step 01, Step 02, Step 03, the root README, root `AGENTS.md`, or any other step. Do not edit the official Step 04 README. This `plan.md` is a learner-created file.
4. **Do not copy another student's whole solution.** Reference repositories are for comparison and learning only. Inspect their source if accessible, identify useful ideas, and independently implement and test the result.
5. **No guessing.** Before choosing package versions, Better Auth APIs, imports, Wrangler settings, D1 schema commands, or OAuth endpoints, inspect the installed/resolved versions and current official documentation. Do not rely on old tutorials.
6. **No random fixes.** When a command or test fails, capture the complete error, identify the cause, explain the proposed fix, make the smallest justified change, and rerun the failing check.
7. **Do not hide failures.** Never delete, weaken, skip, or rewrite a test just to make it pass. Never claim a check passed unless its actual output proves it.
8. **Stop at phase gates.** Finish a phase, report changed files and evidence, and wait for my approval before starting the next phase. Do not run all phases in one uncontrolled batch.
9. **Protect secrets.** Never print, read unnecessarily, paste into chat, or commit real secrets. Do not expose `.dev.vars`, API tokens, OAuth secrets, Cloudflare credentials, or account IDs in reports. Keep `.dev.vars` git-ignored; commit only `.dev.vars.example` with fake placeholders.
10. **No Git publishing.** You may inspect `git status` and diffs. Never run `git commit`, `git push`, `git tag`, or create a pull request. I will review and publish changes myself.
11. **External actions need approval.** Do not create/delete Cloudflare resources, apply remote migrations, set production secrets, or deploy without explaining the action and receiving my approval. Prefer local tests first.
12. **Keep the code beginner-readable.** Use clear TypeScript, small functions, meaningful names, and short comments that explain why. Explain technical words in simple English in your reports.

## 1. Project goal and expected result

Step 04 adds authentication and authorization to the Step 03 remote MCP notes server.

At completion:

- The Worker is named `learn-mcp-step-04` and has its own resources.
- It continues to use the Cloudflare stateless MCP handler pattern required by the bootcamp (`createMcpHandler` and MCP SDK v2); do not introduce the deprecated `McpAgent` class.
- Better Auth handles OAuth and authentication.
- Cloudflare D1 stores authentication data (users, sessions, organizations/memberships and OAuth-related records as required by the selected Better Auth plugins).
- Workers KV continues to store notes. Do not move notes into D1.
- Better Auth's organization plugin represents companies (tenants), members and roles.
- A user's first sign-in creates a personal company/organization if the user does not already belong to one, following the official Step 04 requirement.
- Every protected MCP request is authenticated. The server resolves the signed-in user and company from verified authentication data.
- The current membership and role are checked from the database on every request, so removal or demotion takes effect on the next call.
- Notes are private to both the company and the user who owns them.
- An admin-only `list_company_members` tool is protected on the server.
- Tests prove that unauthenticated requests are rejected, users cannot access another user's notes, and members cannot use the admin-only tool.
- The deployed `/mcp` endpoint can be connected and tested in Claude and ChatGPT, subject to each client's current support and account requirements.

### Non-negotiable identity and data rules

- Never accept `userId`, `orgId`, company ID, or role as trusted tool arguments.
- Never trust an organization ID supplied by a model, client-controlled header, or unverified token.
- The company is taken from the verified token/authorization context selected during connection, then validated against current membership.
- Re-check current membership and role from D1 on every request.
- Never store the current user's identity in a module-level variable or shared Worker memory.
- Build every notes key from the authenticated context, using this pattern:

  `org:<orgId>:user:<userId>:note:<noteId>`

- List only the authenticated user's prefix. A guessed note ID must not allow access to another user's note.
- An admin-only tool must check the role inside its handler on every call. Hiding a tool from a tool list is not security.

## 2. Reference material and priority

OpenCode must inspect these sources before implementation:

### Required local files

- `AGENTS.md`
- `CLAUDE.md`, if present
- `step-03-resources-and-prompts/README.md`
- The source files, package manifest, lockfile and Wrangler configuration in `step-03-resources-and-prompts/`
- `step-04-auth/README.md`
- This `step-04-auth/plan.md`

### Official online sources

Use current official documentation, matching the package versions selected for this project:

- Official Step 04 README: https://github.com/panaversity/learn-mcp/blob/main/step-04-auth/README.md
- MCP authorization: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
- MCP authorization-server discovery: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/authorization-server-discovery
- MCP client registration: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration
- Better Auth MCP plugin: https://better-auth.com/docs/plugins/mcp
- Better Auth organization plugin: https://better-auth.com/docs/plugins/organization
- Better Auth SSO plugin: https://better-auth.com/docs/plugins/sso
- Better Auth OAuth provider plugin (background only): https://better-auth.com/docs/plugins/oauth-provider
- Cloudflare D1 Wrangler commands: https://developers.cloudflare.com/workers/wrangler/commands/d1/
- Cloudflare Workers secrets: https://developers.cloudflare.com/workers/configuration/secrets/

### Student reference repositories

Inspect these repositories if GitHub access is available:

- https://github.com/maryamfaizan53/learn-mcp/tree/main/step-04-auth
- https://github.com/Wania-Kazmi/learn-mcp/tree/main/step-04-auth
- https://github.com/Azeem-2/learn-mcp/tree/main/step-04-auth
- https://github.com/asadullah48/learn-mcp/tree/main/step-04-auth

For each accessible reference, record which files were actually inspected, what useful implementation idea was learned, and whether it was independently verified. A README is not proof that source code works. If a repository or file cannot be accessed, state that clearly and continue using the official requirements.

### Important Better Auth guidance from the official Step 04 instructions

The official README specifies the current package approach:

- `mcp()` from `@better-auth/mcp` provides the MCP OAuth server integration.
- `cimd()` from `@better-auth/cimd` supports Client ID Metadata Documents.
- `jwt()` is imported from `better-auth/plugins`.
- Do not add `oauthProvider()` as a second plugin when using `mcp()`.
- Client ID Metadata Documents are preferred by the 2026-07-28 MCP specification. Dynamic Client Registration is deprecated in that specification but may remain as a compatibility fallback where supported and deliberately configured.
- Generate Better Auth's schema only after the plugin configuration is settled. The official instructions use the current `auth` CLI (`npx auth generate`), not the old `@better-auth/cli` package. Verify the command against the actual installed version before running it.

Do not blindly paste old imports or setup code from blog posts. Better Auth APIs and packages change; match the implementation to the installed version and its official documentation.

## 3. Phase-by-phase execution

### Phase 0 — Inspect the repository and make a safe restart plan

**Goal:** Understand the current state before deleting or replacing anything.

Tasks:

1. Run `git status --short` and inspect the current branch. Do not modify Git history.
2. List all files currently inside `step-04-auth/`, including hidden files, but do not display secret contents.
3. Identify whether the folder contains previous failed attempts, working code, migrations, `.dev.vars`, build output, or user-created notes.
4. Inspect Step 03's complete structure and identify the exact source files that must be copied.
5. Compare Step 03 and the current Step 04 folder. Identify differences and possible valuable work from the previous attempts.
6. Read the official Step 04 README and make a requirements checklist.
7. Inspect the student reference repositories where accessible. Do not assume they are correct.
8. Present a restart proposal: what will be preserved, what will be replaced, what will be copied from Step 03, and what will be created.

**Do not delete or overwrite anything in this phase.**

**Phase 0 report must include:**

- Current Git status (without secrets).
- Current Step 04 file tree.
- Step 03 file tree.
- Any existing Step 04 work worth preserving.
- Requirements checklist.
- Reference repositories/files actually inspected.
- Exact proposed copy/reset actions.
- Any manual action needed from me.

**Gate:** Stop and wait for approval before resetting or copying files.

### Phase 1 — Create a clean Step 04 copy from Step 03

**Goal:** Start from the known-good Step 03 implementation, not from broken Step 04 experiments.

After approval:

1. Copy Step 03 into `step-04-auth/`.
2. Follow the copy rules in `AGENTS.md`.
3. Do not copy `README.md`, `NOTES.md`, `node_modules/`, `.wrangler/`, `dist/`, or `.dev.vars`.
4. Preserve Step 03 source code and configuration that should carry forward.
5. Update the Worker name to `learn-mcp-step-04`.
6. Give Step 04 its own D1/KV bindings and resource identifiers where required. Do not reuse Step 03's D1 database or other step-specific resources.
7. Keep the same basic MCP endpoint and existing notes functionality.
8. Add a safe `.dev.vars.example` containing only variable names and fake placeholder values.
9. Keep `.dev.vars` out of Git.
10. Install dependencies from the copied package manifest and lockfile using the package manager already used by the step.

**Checks:**

- Confirm Step 04 has its own package manifest, lockfile, Wrangler config and TypeScript config.
- Confirm the Worker name is `learn-mcp-step-04`.
- Confirm no secrets or Step 03 `.dev.vars` were copied.
- Run the existing typecheck/build/test scripts if present.
- Run the local Worker and verify the Step 03 MCP tools still work before adding authentication.
- Do not deploy.

**Gate:** Report files copied, renamed and changed, and provide actual command outputs. Wait for approval.

### Phase 2 — Design the authentication architecture (no implementation yet)

**Goal:** Make the design clear before adding packages or changing the Worker.

OpenCode must explain, in simple English:

1. Which component is the MCP resource server.
2. Which component is the OAuth authorization server.
3. How Claude/ChatGPT discover the authorization server after an unauthenticated request.
4. How a user signs in and receives an access token.
5. How the Worker validates the token on each MCP request.
6. How the user ID, organization ID and role reach tool handlers safely.
7. How the organization plugin represents companies, members and roles.
8. How a personal company is created for a first-time user.
9. How D1 and KV are separated: D1 for authentication; KV for notes.
10. How per-user note ownership is enforced.
11. How admin authorization is enforced.
12. Which endpoints, bindings, environment variables, migrations and tests are needed.

Read the `build-mcp-server` auth reference if the skill exists in the local repo. If it is unavailable, say so and use official documentation.

Produce a proposed file-by-file change list and a simple request-flow diagram in the report. Identify package versions and explain why they are compatible. Do not install packages or edit source code in this phase.

**Gate:** Wait for approval of the design.

### Phase 3 — Add the D1 database binding

**Goal:** Prepare a separate D1 database for Better Auth.

Tasks:

1. Explain the Wrangler command that creates a new D1 database for Step 04.
2. Explain that creating a D1 database is an external account action.
3. Ask for approval before running the create command. If I prefer, provide the exact command for me to run.
4. Add the returned database identifier to the Step 04 Wrangler configuration, using the correct binding name required by the code.
5. Keep D1 dedicated to authentication data. Do not store notes or business data in it.
6. Do not generate the Better Auth schema yet; first settle the plugins in Phase 4.
7. Do not copy another step's D1 database ID.

**Checks:**

- Wrangler configuration parses.
- The binding name used in configuration matches the binding expected in TypeScript.
- No account ID or secret is hard-coded unnecessarily.
- The database belongs to my Cloudflare account.

**Gate:** Report the D1 binding and checks. Wait for approval.

### Phase 4 — Install and configure Better Auth

**Goal:** Configure the correct Better Auth packages and plugins for the MCP OAuth flow.

Tasks:

1. Inspect the current package manifest and lockfile.
2. Check current official Better Auth documentation for the versions being installed.
3. Install only the required packages, with compatible versions:
   - `better-auth`
   - `@better-auth/mcp`
   - `@better-auth/cimd`
   - Any other package only if the official docs or actual implementation require it.
4. Configure Better Auth to use the Step 04 D1 binding.
5. Configure the `mcp()` plugin from `@better-auth/mcp`.
6. Configure `cimd()` from `@better-auth/cimd`.
7. Configure `jwt()` from `better-auth/plugins` as required by the official instructions.
8. Configure the organization plugin so users belong to organizations/companies with `member` or `admin` roles.
9. Do not add `oauthProvider()` as a second plugin beside `mcp()`.
10. Do not enable deprecated or unnecessary flows without a documented compatibility reason.
11. Configure the correct trusted origins, base URL, issuer/resource values and callback/redirect handling based on current docs and the deployed Worker URL.
12. Explain every important configuration choice.
13. Ensure the Better Auth instance is created in a way compatible with Cloudflare Workers and the D1 binding. Do not assume Node-only APIs work in Workers.

**Schema generation:**

Only after the plugins and configuration are settled:

1. Verify the installed Better Auth CLI version and command.
2. Use the current `npx auth generate` flow if supported by that installed version.
3. Review the generated migration before applying it.
4. Confirm it includes the tables required by the selected plugins.
5. Apply migrations locally first, using the appropriate Wrangler D1 local migration command.
6. Do not apply remote migrations without my approval.

**Checks:**

- TypeScript imports resolve.
- No duplicate or incompatible Better Auth packages are installed.
- Generated schema matches the configured plugins.
- Local D1 migration succeeds.
- No secrets appear in source, config, terminal summaries or Git diffs.

**Gate:** Explain the plugin setup and migration tables in beginner-friendly language. Wait for approval.

### Phase 5 — Implement OAuth discovery and protect `/mcp`

**Goal:** Make the remote MCP endpoint require a valid token and follow MCP authorization rules.

Tasks:

1. Read the current MCP 2026-07-28 authorization and discovery requirements.
2. Confirm which routes Better Auth exposes and how they are mounted in the Worker.
3. Ensure the expected protected-resource metadata and authorization-server discovery are available.
4. Ensure an unauthenticated request to `/mcp` receives the correct `401 Unauthorized` response and the required `WWW-Authenticate` discovery information.
5. Ensure a valid token is checked for the correct resource/audience, not merely accepted because it was signed by a trusted issuer.
6. Ensure invalid, expired, malformed or wrong-audience tokens are rejected.
7. Keep the MCP endpoint at `/mcp` and preserve the stateless `createMcpHandler` pattern.
8. Do not store a signed-in flag or current user in module-level memory.
9. Do not redirect API requests to a browser login page instead of using the MCP authorization response.
10. Keep CORS and allowed origins narrow and correct for the clients and auth flow.

**Tests to add/run:**

- Request to `/mcp` without a token is rejected with the expected 401 and discovery header.
- Invalid token is rejected.
- Expired token is rejected.
- Token for another resource/audience is rejected.
- Valid token reaches the protected MCP handler.
- Discovery metadata endpoints return valid JSON and correct values.

**Gate:** Show real test output and explain the OAuth request flow. Wait for approval.

### Phase 6 — Resolve authenticated user, company and current role

**Goal:** Make trusted identity available to every protected tool call.

Tasks:

1. Resolve the user from the verified token/authentication context.
2. Resolve the company/organization from the verified token context, not from model arguments.
3. Confirm the user is currently a member of that organization using D1.
4. Fetch the user's current role from the current membership record on every request.
5. Ensure a removed user is denied on the next request.
6. Ensure a demoted admin loses admin access on the next request.
7. Create a personal organization/company on first sign-in if the user does not already belong to one, following the official Step 04 requirement.
8. Make the resolved context available to tool handlers through a request-scoped mechanism supported by the current MCP/Worker implementation.
9. Do not use global mutable variables, shared request state, or model-provided identity fields.
10. Return clear unauthorized/forbidden errors without leaking private account information.

**Tests to add/run:**

- Valid user and organization context is resolved.
- Missing membership is denied.
- Removed membership is denied on the next call.
- Role changes are reflected on the next call.
- First sign-in creates a personal organization exactly as intended.
- Concurrent requests from different users cannot share identity context.

**Gate:** Show the identity flow and test output. Wait for approval.

### Phase 7 — Make notes private to each user and add the admin tool

**Goal:** Enforce ownership in the actual KV data operations.

Tasks:

1. Inspect every existing notes tool from Step 03.
2. Update all note reads, writes, deletes and list operations to use the authenticated request context.
3. Build KV keys in this exact pattern:

   `org:<orgId>:user:<userId>:note:<noteId>`

4. Use only the authenticated `orgId` and `userId`.
5. Do not accept owner IDs or company IDs as tool input.
6. List notes only under the current user's prefix.
7. Ensure a user cannot read, edit or delete another user's note, even if they guess its ID.
8. Add `list_company_members`, available only to admins.
9. Enforce the admin check inside the tool handler on every call.
10. Return a clear forbidden/403-style error to a member who calls the admin tool.
11. Keep tool names, descriptions and Zod input schemas clear and strict.
12. Preserve existing Step 03 resources/prompts only if they remain correct and are protected appropriately. Explain any necessary change before removing or altering one.

**Tests to add/run:**

- User A can create and read their own note.
- User B cannot read User A's note when given the note ID.
- User B cannot edit or delete User A's note.
- A user in another organization cannot access the note.
- Listing notes returns only the current user's notes.
- Admin can call `list_company_members`.
- Member cannot call `list_company_members`.
- A direct call by tool name cannot bypass the admin check.
- No tool accepts a trusted `userId`, `orgId` or role argument.

**Gate:** Show the KV key format, authorization checks and actual test output. Wait for approval.

### Phase 8 — Add focused automated tests and perform a security review

**Goal:** Check the complete authentication and authorization system before deployment.

Tasks:

1. Inspect the test framework already used by the step and the Cloudflare Workers test environment.
2. Add or improve tests using the existing project conventions.
3. Test authentication, discovery, token validation, organization membership, role checks, personal organization creation and KV ownership.
4. Test two users and, where possible, two organizations.
5. Test removed membership and role demotion.
6. Test direct calls to admin-only tools.
7. Review OAuth redirect/callback validation and trusted origins.
8. Review secret handling and ensure secrets are not in `wrangler.jsonc`, source files, test fixtures or committed notes.
9. Review CORS and ensure it is not unnecessarily open.
10. Review token audience/resource validation.
11. Review any custom Client ID Metadata Document fetcher. If one exists, follow the official Step 04 requirement: reject redirects (301, 302, 303, 307, 308) while allowing `304 Not Modified` for conditional cache revalidation. Add tests for these cases. If Better Auth's own plugin handles fetching, do not create a second custom fetcher without a clear reason.
12. Check that no user identity is held in Worker module memory.
13. Check that no sensitive user, organization or token data is exposed in errors or logs.
14. Run formatting, lint, typecheck, build and all tests that the project defines.

**Important known troubleshooting note:** The official Step 04 README warns that a Worker startup error such as `ZodLazy is not a constructor` can happen when the bundle contains two copies of Zod (`zod` and `zod/v4`). If this exact issue occurs, inspect the dependency tree and bundler output first. Then propose the smallest supported fix, such as the documented alias or Cloudflare Vite plugin approach. Do not add a workaround unless the error is actually present and the reason is understood.

**Gate:** Provide a security checklist with PASS/FAIL and evidence for every item. Any failed security test blocks deployment. Wait for approval.

### Phase 9 — Local end-to-end testing with MCP Inspector

**Goal:** Test the real local Worker, not only isolated functions.

Tasks:

1. Start the local Worker using the step's documented dev script.
2. Use MCP Inspector against the local `/mcp` endpoint.
3. Confirm unauthenticated access is rejected.
4. Complete the supported local OAuth sign-in flow if the client/Inspector supports it.
5. Confirm an authenticated user can use their notes tools.
6. Confirm a member cannot use the admin tool.
7. Confirm an admin can use the admin tool.
8. Confirm note ownership is enforced.
9. Inspect raw HTTP responses and headers where needed. Do not rely only on an AI client's statement that the connection worked.
10. Record exact errors and responses, with tokens and secrets removed.

**Gate:** Provide the local test checklist and evidence. Do not deploy until approved.

### Phase 10 — Prepare secrets and deploy Step 04

**Goal:** Deploy the protected Worker to my Cloudflare account.

This phase changes external resources. Before doing anything, explain every required secret and command, and wait for approval.

Tasks:

1. Identify the required Better Auth secret and any other environment values from the actual implementation.
2. Explain how to generate a strong secret locally without sharing it in chat.
3. For local development, use `.dev.vars`, which must remain ignored by Git.
4. For the deployed Worker, use Wrangler secrets, not plain-text variables in committed configuration.
5. Confirm the D1 database and migration state.
6. Confirm the correct Step 04 KV namespace/binding.
7. Confirm the Worker name is `learn-mcp-step-04`.
8. Run the final local checks again.
9. Only after approval, deploy using the step's deploy script or documented Wrangler command.
10. Record the deployed `/mcp` URL in `NOTES.md` without recording secrets.
11. Verify the deployed Worker responds correctly to an unauthenticated request and exposes the expected discovery information.

**Gate:** Report the deployment URL and safe verification output. Wait for approval before client connection work.

### Phase 11 — Connect and test Claude and ChatGPT

**Goal:** Prove that real clients can complete OAuth and use the protected server.

Test targets from the official Step 04 README:

- claude.ai
- Claude Desktop
- ChatGPT custom MCP server

Tasks:

1. Prepare simple connection instructions for each client based on its current UI and account capabilities.
2. Test Claude against the deployed `/mcp` URL.
3. Complete the OAuth consent/sign-in flow.
4. Call a notes tool and verify the signed-in user's own note works.
5. Test the admin tool with an admin account and a member account.
6. Test ChatGPT against the deployed server, not only the local dev Worker.
7. The official README notes that ChatGPT identifies itself using `https://chatgpt.com/oauth/client.json`; a local fetch can receive a bot-check HTTP 403 page while the deployed Worker can fetch the document successfully. If this occurs, capture the response and diagnose it rather than weakening security.
8. If a client fails, record the exact step where it fails: discovery, client metadata fetch, authorization, consent, callback, token exchange, or MCP tool call.
9. Do not claim a client is working until a real tool call succeeds.

**Gate:** Provide separate evidence for claude.ai, Claude Desktop and ChatGPT. If a client cannot be tested because of plan/account limitations, state that clearly and do not claim success.

### Phase 12 — Optional SSO and Enterprise-Managed Authorization notes

**This is optional and must not block the required Step 04 result.**

If I explicitly choose to implement SSO:

1. Read the current Better Auth SSO plugin documentation.
2. Explain the difference between the MCP connector's OAuth flow and a company's SSO provider.
3. Add `@better-auth/sso` only after confirming its current API and the test identity provider available.
4. Support a company's OIDC or SAML provider only to the extent supported by the current plugin and test account.
5. Keep the server's own company membership and role checks. SSO proves identity; it does not replace authorization.
6. Test the full sign-in flow with a test identity provider.

For Enterprise-Managed Authorization, read the official MCP extension documentation and write a short explanation in `NOTES.md` of how it differs from SSO and what an ID-JAG flow would require. Check current Better Auth support. Do not invent or build a custom ID-JAG exchange unless official support and the task requirements justify it.

### Phase 13 — Final review, notes and handoff

**Goal:** Make the step understandable, reproducible and ready for my review.

Tasks:

1. Run all project checks again from inside `step-04-auth/`.
2. Confirm all mandatory tests pass.
3. Confirm Step 01, Step 02 and Step 03 files were not changed.
4. Confirm the Step 04 Worker name and bindings are correct.
5. Confirm no secrets, `.dev.vars`, `node_modules/`, `.wrangler/` or build output are tracked.
6. Confirm the D1 migration files are committed as source files, not only applied remotely.
7. Write/update `step-04-auth/NOTES.md` with:
   - Live `/mcp` URL at the top.
   - Short architecture explanation.
   - D1 database purpose and migration commands (no secret values).
   - Required environment variable names (no values).
   - Local test commands and results.
   - Deployed test results.
   - Claude/ChatGPT connection results.
   - Known limitations or failed client tests.
   - Project defence recording link when completed.
   - Three reflection lines in my own words: what I learned, what was hard and how I got past it, and what I will learn next.
8. Check the official Step 04 submission checklist in `step-04-auth/README.md`.
9. Provide a final review report and a list of all changed files.
10. Show `git status --short` and a concise diff summary.
11. Do not commit, tag or push. I will do that in GitHub Desktop.

**Final acceptance checklist:**

- [ ] Built from Step 03 without damaging earlier steps.
- [ ] Worker is `learn-mcp-step-04`.
- [ ] Better Auth uses D1 for authentication data.
- [ ] OAuth discovery and protected `/mcp` behavior follow the official MCP requirements.
- [ ] `mcp()`, `cimd()` and `jwt()` are configured according to compatible current package versions.
- [ ] Organization plugin provides companies, memberships and roles.
- [ ] First sign-in creates a personal company where required.
- [ ] User and company identity come from verified authentication context.
- [ ] Membership and role are re-checked on every request.
- [ ] KV note keys use `org:<orgId>:user:<userId>:note:<noteId>`.
- [ ] Users cannot read, change or delete another user's notes.
- [ ] `list_company_members` is admin-only and checked inside the handler.
- [ ] Authentication, authorization and ownership tests pass.
- [ ] Local MCP Inspector test passes.
- [ ] Deployed endpoint is verified.
- [ ] Claude and ChatGPT results are recorded honestly.
- [ ] No secrets are committed.
- [ ] `NOTES.md` and submission evidence are prepared.
- [ ] No Git commit, tag or push was performed by OpenCode.

## 4. How OpenCode must report each phase

At the end of every phase, use this report format:

### Phase [number] — [name]

**What I did**
- Simple explanation of the work.

**Files changed**
- Exact file paths and a short reason for each.

**Commands run**
- Commands only; never include secret values.

**Checks and evidence**
- PASS or FAIL for each check.
- Include the important real output, with secrets removed.

**Problems**
- Exact error and likely cause, or `None`.

**What I need from you**
- The one approval or manual action needed to continue.

**Next phase**
- State the next phase, but do not start it until I approve.

If a phase fails, stop. Do not continue to later phases until the failure is understood and fixed.

## 5. First instruction to OpenCode

Start with **Phase 0 only**. Read the required files, inspect the repository and report the current state. Do not edit, delete, copy, install, migrate, deploy, or run any destructive command yet. Wait for my approval before Phase 1.
