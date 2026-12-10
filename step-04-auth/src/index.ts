import { env } from "cloudflare:workers";
import {
  McpServer,
  ResourceTemplate,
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
import {
  noteKey,
  readAllNotes,
  readNote,
  type Note,
} from "./notes-store";
import { authApi, ensureOrganization, organizationChoices } from "./organization";
import { consentPage, signInPage } from "./pages";
import { requiredScopeForRequest } from "./scope-check";

const ADMIN_ROLES = new Set(["admin"]);

function errorResult(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

function noteUri(id: string): string {
  return `note://${id}`;
}

function noteResourceText(note: Note): string {
  return `# ${note.title}\n\n${note.content}\n\nCreated: ${note.createdAt}\nUpdated: ${note.updatedAt}\nID: ${note.id}`;
}

type RequestContextLike = { http?: { authInfo?: AuthInfo } };

function requestIdentity(ctx: RequestContextLike): VerifiedIdentity {
  const identity = identityFromAuthInfo(ctx.http?.authInfo);
  if (!identity) throw new Error("No verified identity for this request.");
  return identity;
}

// One-time module-scope handler reference (set after createServer is defined below).
// This is NOT request-scoped mutable env; it lets tool handlers notify the shared handler.
let handler!: ReturnType<typeof createMcpHandler>;

function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-04",
    version: "1.0.0",
  });
  const notes = (env as Env).NOTES;

  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      list: async (ctx) => {
        const identity = requestIdentity(ctx);
        const allNotes = await readAllNotes(notes, identity);
        return {
          resources: allNotes.map((note) => ({
            uri: noteUri(note.id),
            name: note.title,
            description: `Saved note ${note.id}`,
            mimeType: "text/plain",
          })),
        };
      },
    }),
    {
      description: "A saved note from the Step 04 notes server.",
      mimeType: "text/plain",
    },
    async (uri, variables, ctx) => {
      const identity = requestIdentity(ctx);
      const rawId = variables.id;
      const id = Array.isArray(rawId) ? rawId[0] : rawId;
      if (!id) throw new Error("A note id is required.");
      const note = await readNote(notes, identity, id);
      if (!note) throw new Error(`Note "${id}" was not found.`);
      return {
        contents: [
          {
            uri: uri.toString(),
            name: note.title,
            mimeType: "text/plain",
            text: noteResourceText(note),
          },
        ],
      };
    },
  );

  server.registerTool(
    "list_notes",
    {
      description: "List the signed-in user's saved notes, newest first.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (_args, ctx) => {
      const identity = requestIdentity(ctx);
      const allNotes = await readAllNotes(notes, identity);
      const lines =
        allNotes.length === 0
          ? ["No notes saved yet."]
          : allNotes.map((note, index) => `${index + 1}. ${note.title} (id: ${note.id})`);
      return {
        content: [{ type: "text", text: lines.join("\n") }],
        structuredContent: { notes: allNotes },
      };
    },
  );

  server.registerTool(
    "get_note",
    {
      description: "Get one of the signed-in user's notes by its id.",
      inputSchema: z.object({
        id: z.string().trim().min(1).describe("The note id to fetch"),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ id }, ctx) => {
      const identity = requestIdentity(ctx);
      const note = await readNote(notes, identity, id);
      if (!note) return errorResult(`Note "${id}" was not found.`);
      return {
        content: [{ type: "text", text: `# ${note.title}\n\n${note.content}` }],
        structuredContent: { note },
      };
    },
  );

  server.registerTool(
    "create_note",
    {
      description: "Create a note belonging only to the signed-in user.",
      inputSchema: z.object({
        title: z.string().trim().min(1).max(120).describe("Short note title"),
        content: z.string().trim().min(1).max(5000).describe("The note content"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ title, content }, ctx) => {
      const identity = requestIdentity(ctx);
      const now = new Date().toISOString();
      const note: Note = {
        id: crypto.randomUUID(),
        title,
        content,
        createdAt: now,
        updatedAt: now,
      };
      await notes.put(noteKey(identity, note.id), JSON.stringify(note));
      await handler.notify.resourcesChanged();
      return {
        content: [{ type: "text", text: `Saved note "${note.title}" (${note.id}).` }],
        structuredContent: { note },
      };
    },
  );

  server.registerTool(
    "delete_note",
    {
      description: "Delete one of the signed-in user's notes by its id.",
      inputSchema: z.object({
        id: z.string().trim().min(1).describe("The note id to delete"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ id }, ctx) => {
      const identity = requestIdentity(ctx);
      const existing = await readNote(notes, identity, id);
      if (!existing) return errorResult(`Note "${id}" was not found.`);
      await notes.delete(noteKey(identity, id));
      await handler.notify.resourcesChanged();
      return {
        content: [{ type: "text", text: `Deleted note "${existing.title}" (${id}).` }],
        structuredContent: { deleted: true, id },
      };
    },
  );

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

  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize notes",
      description: "Summarize saved notes. Optionally focus on notes that carry a given tag.",
      argsSchema: z.object({
        tag: z.string().trim().min(1).optional().describe("Optional tag to focus the summary on"),
      }),
    },
    async ({ tag }) => {
      const instructions = [
        "Summarize my saved notes.",
        tag
          ? `Focus only on notes with the tag "${tag}". A tag may appear in a note's title or content; leave out notes that do not match.`
          : "Cover all of the saved notes.",
        "Use the list_notes tool to discover which notes exist, then read their full text through the note:// resources (resources/list and resources/read) or the get_note tool. Base the summary only on what those notes actually say.",
        "If there are no matching notes, say so plainly instead of inventing a summary.",
      ];
      return {
        messages: [
          {
            role: "user" as const,
            content: { type: "text" as const, text: instructions.join("\n\n") },
          },
        ],
      };
    },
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
