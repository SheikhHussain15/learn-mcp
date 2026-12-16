import { env } from "cloudflare:workers";
import {
  McpServer,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { getAuth, resourceFor, type AuthEnv } from "./auth";
import {
  forbiddenResponse,
  identityFromAuthInfo,
  resolveIdentity,
  toAuthInfo,
  type VerifiedIdentity,
} from "./identity";
import { authApi, ensureOrganization, organizationChoices } from "./organization";
import { consentPage, signInPage } from "./pages";
import { requiredScopeForRequest } from "./scope-check";
import { registerSalesTools } from "./tools";

const ADMIN_ROLES = new Set(["admin"]);

function errorResult(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

type RequestContextLike = { http?: { authInfo?: AuthInfo } };

function requestIdentity(ctx: RequestContextLike): VerifiedIdentity {
  const identity = identityFromAuthInfo(ctx.http?.authInfo);
  if (!identity) throw new Error("No verified identity for this request.");
  return identity;
}

// One-time module-scope handler, created once for the Worker and never per request.
let handler!: ReturnType<typeof createMcpHandler>;

function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-06",
    version: "1.0.0",
  });

  server.registerTool(
    "list_company_members",
    {
      description:
        "List the members of the signed-in user's company. Admins only; members receive a clear forbidden error.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (_args, ctx) => {
      const identity = requestIdentity(ctx);
      // The role came from D1 on this request. It is never taken from a tool
      // argument or a header, and hiding the tool would not be security.
      if (!ADMIN_ROLES.has(identity.role)) {
        return errorResult("403 Forbidden: only company admins may list members.");
      }

      const members = await (env as Env).AUTH_DB.prepare(
        "SELECT u.id, u.name, u.email, m.role FROM member m JOIN user u ON u.id = m.userId WHERE m.organizationId = ? ORDER BY m.createdAt LIMIT 100",
      )
        .bind(identity.orgId)
        .all<{ id: string; name: string; email: string; role: string }>();

      return {
        content: [{ type: "text", text: `Found ${members.results.length} member(s).` }],
        structuredContent: { members: members.results },
      };
    },
  );

  registerSalesTools(server, requestIdentity);
  return server;
}

handler = createMcpHandler(createServer);

async function handleMcp(request: Request, env: Env): Promise<Response> {
  const auth = getAuth(env as AuthEnv);
  const resource = resourceFor(env.BETTER_AUTH_URL);

  const verified = async (req: Request, claims: Record<string, unknown>) => {
    const identity = await resolveIdentity(env.AUTH_DB, claims);
    if (!identity) return forbiddenResponse();
    const authInfo = toAuthInfo(req, claims, identity);
    return handler.fetch(req, { authInfo });
  };

  const required = await requiredScopeForRequest(request);
  const guard = requireMcpAuth(auth, verified, {
    resource,
    requiredScopes: [required],
    challengeScopes: [required],
  });
  return guard(request);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function organizationPage(auth: unknown, env: AuthEnv, request: Request): Promise<Response> {
  if (request.method === "POST") {
    const form = await request.formData();
    const api = authApi(auth).api;
    const invitationId = form.get("invitationId");
    const organizationId = form.get("organizationId");
    if (typeof invitationId === "string" && invitationId) {
      await api.acceptInvitation({ body: { invitationId }, headers: request.headers });
    } else if (typeof organizationId === "string" && organizationId) {
      await api.setActiveOrganization({ body: { organizationId }, headers: request.headers });
    } else {
      await ensureOrganization(auth, env, request.headers);
    }
    const oauthQuery = new URL(request.url).searchParams.toString();
    const continued = await api.oauth2Continue({
      body: { postLogin: true, oauth_query: oauthQuery },
      headers: request.headers,
    });
    if (continued.url) {
      return new Response(null, { status: 302, headers: { location: continued.url } });
    }
    return new Response("Organisation selected.", { status: 200 });
  }

  const choices = await organizationChoices(auth, env, request.headers);
  const options = choices.organizations
    .map((org) => `<button name="organizationId" value="${escapeHtml(org.id)}">Use ${escapeHtml(org.name)}</button>`)
    .join("");
  const invitations = choices.pendingInvitationIds
    .map((id) => `<button name="invitationId" value="${escapeHtml(id)}">Accept invitation</button>`)
    .join("");
  const create =
    choices.organizations.length === 0 && choices.pendingInvitationIds.length === 0
      ? `<button name="createPersonal" value="1">Create personal company</button>`
      : "";
  const html = `<!doctype html><html><head><title>Choose a company</title></head><body>
<h1>Choose a company</h1><form method="post">${options}${invitations}${create}</form></body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);

    const wellKnownRewrites: Record<string, string> = {
      "/.well-known/oauth-authorization-server": "/api/auth/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server/api/auth": "/api/auth/.well-known/oauth-authorization-server",
      "/.well-known/openid-configuration/api/auth": "/api/auth/.well-known/openid-configuration",
      "/.well-known/openid-configuration": "/api/auth/.well-known/openid-configuration",
    };
    const rewritten = wellKnownRewrites[url.pathname];
    if (rewritten) {
      url.pathname = rewritten;
      return getAuth(env as AuthEnv).handler(new Request(url.toString(), request));
    }
    if (url.pathname.startsWith("/api/auth/") || url.pathname.startsWith("/.well-known/")) {
      return getAuth(env as AuthEnv).handler(request);
    }
    if (url.pathname === "/sign-in") {
      return signInPage(getAuth(env as AuthEnv), env as AuthEnv, request);
    }
    if (url.pathname === "/consent") {
      return consentPage(getAuth(env as AuthEnv), env as AuthEnv, request);
    }
    if (url.pathname === "/select-organization") {
      return organizationPage(getAuth(env as AuthEnv), env as AuthEnv, request);
    }
    if (url.pathname === "/mcp") {
      return handleMcp(request, env);
    }
    return new Response("Not found", { status: 404 });
  },
};
