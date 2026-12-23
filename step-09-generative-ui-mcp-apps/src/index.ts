import { env } from "cloudflare:workers";
import {
  McpServer,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "agents/mcp/server";
import { registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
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
import { registerCompanyTools } from "./company-tools";
import { consentPage, signInPage } from "./pages";
import { requiredScopeForRequest } from "./scope-check";
import { registerSalesTools } from "./tools";
import { registerSemanticTools } from "./semantic-tools";
import { isAdmin } from "./roles";
import { orderFormHtml, ordersTableHtml, salesChartHtml } from "./ui/widget-html";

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
    name: "learn-mcp-step-09",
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
      if (!isAdmin(identity.role)) {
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
  registerCompanyTools(server, requestIdentity);
  registerSemanticTools(server, requestIdentity);

  // Fixed MCP Apps screens. The HTML is bundled at build time, so a Worker
  // never reads a file at runtime and no data is baked into the resource.
  registerAppResource(
    server,
    "Orders table",
    "ui://stockroom/orders-table.html",
    { description: "A table of the signed-in company's orders." },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: RESOURCE_MIME_TYPE, text: ordersTableHtml }],
    }),
  );
  registerAppResource(
    server,
    "Sales chart",
    "ui://stockroom/sales-chart.html",
    { description: "A chart of the signed-in company's sales totals." },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: RESOURCE_MIME_TYPE, text: salesChartHtml }],
    }),
  );
  registerAppResource(
    server,
    "Order form",
    "ui://stockroom/order-form.html",
    { description: "A form for creating an order for the signed-in company." },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: RESOURCE_MIME_TYPE, text: orderFormHtml }],
    }),
  );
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

/**
 * The server sends no email. An invitation is accepted only for a signed-in
 * user whose verified email matches it, so nobody can join a company by
 * guessing an invitation ID.
 */
async function canAcceptInvitation(
  env: AuthEnv,
  headers: Headers,
  invitationId: string,
): Promise<boolean> {
  const invitation = await env.AUTH_DB.prepare(
    "SELECT email, status, expiresAt FROM invitation WHERE id = ?",
  )
    .bind(invitationId)
    .first<{ email: string; status: string; expiresAt: string }>();
  if (!invitation || invitation.status !== "pending") return false;
  if (new Date(invitation.expiresAt).getTime() <= Date.now()) return false;

  const session = await authApi(getAuth(env)).api.getSession({ headers });
  const email = session.user?.email?.trim().toLowerCase();
  return Boolean(session.user?.emailVerified) && email === invitation.email.trim().toLowerCase();
}

async function organizationPage(auth: unknown, env: AuthEnv, request: Request): Promise<Response> {
  if (request.method === "POST") {
    try {
      const form = await request.formData();
      const api = authApi(auth).api;
      const invitationId = form.get("invitationId");
      const organizationId = form.get("organizationId");
      if (typeof invitationId === "string" && invitationId) {
        if (!(await canAcceptInvitation(env, request.headers, invitationId))) {
          return new Response(
            "This invitation is not for your verified email, or it is no longer valid.",
            { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } },
          );
        }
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
    } catch (error) {
      // Return a clear, recoverable message instead of an opaque 500.
      const message = error instanceof Error ? error.message : "Unknown error";
      return new Response(`Could not select a company: ${message}`, {
        status: 500,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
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

/**
 * An admin links their own company's OIDC provider here. The company is read
 * from the signed-in session's active organization, never from the form, so a
 * company cannot be chosen by a tool or by a crafted request.
 */
async function ssoConfigPage(auth: unknown, env: AuthEnv, request: Request): Promise<Response> {
  const api = authApi(auth).api;
  const session = await api.getSession({ headers: request.headers });
  const orgId = session?.session?.activeOrganizationId;
  const userId = session?.user?.id;
  if (!orgId || !userId) {
    return new Response("Sign in and choose a company first.", { status: 403 });
  }
  const member = await env.AUTH_DB.prepare(
    "SELECT role FROM member WHERE organizationId = ? AND userId = ?",
  )
    .bind(orgId, userId)
    .first<{ role: string }>();
  if (member?.role !== "admin") {
    return new Response("Only company admins may link a sign-in provider.", { status: 403 });
  }

  if (request.method === "POST") {
    const form = await request.formData();
    const providerId = `sso-${orgId}`;
    const domain = String(form.get("domain") ?? "").trim().toLowerCase();
    const issuer = String(form.get("issuer") ?? "").trim();
    const clientId = String(form.get("clientId") ?? "").trim();
    const clientSecret = String(form.get("clientSecret") ?? "");
    if (!domain || !issuer.startsWith("https://") || !clientId || !clientSecret) {
      return new Response("A domain, an HTTPS issuer, a client ID and a client secret are required.", {
        status: 400,
      });
    }
    await api.registerSSOProvider({
      body: {
        providerId,
        domain,
        issuer,
        organizationId: orgId,
        userId,
        oidcConfig: {
          issuer,
          pkce: true,
          clientId,
          clientSecret,
          discoveryEndpoint: `${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`,
          scopes: ["openid", "profile", "email"],
        },
      },
      headers: request.headers,
    });
    return new Response("Sign-in provider linked for your company.", { status: 200 });
  }

  const html = `<!doctype html><html><head><title>Company sign-in</title></head><body>
<h1>Link your company's sign-in provider</h1>
<form method="post">
<label>Domain <input name="domain" required></label><br>
<label>Issuer (HTTPS) <input name="issuer" required></label><br>
<label>Client ID <input name="clientId" required></label><br>
<label>Client secret <input name="clientSecret" type="password" required></label><br>
<button type="submit">Link provider</button>
</form></body></html>`;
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
    if (url.pathname === "/configure-sso") {
      return ssoConfigPage(getAuth(env as AuthEnv), env as AuthEnv, request);
    }
    if (url.pathname === "/mcp") {
      return handleMcp(request, env);
    }
    return new Response("Not found", { status: 404 });
  },
};
