import { env } from "cloudflare:workers";
import type { AuthInfo, McpServer } from "@modelcontextprotocol/server";
import { getCompanySettings, updateCompanySettings } from "./company-settings";
import type { TenantContext } from "./tenant";
import type { RouterEnv } from "./tenant-router";
import {
  emptyInputSchema,
  inviteMemberInputSchema,
  memberEmailInputSchema,
  updateCompanySettingsInputSchema,
} from "./tool-inputs";

type SettingsEnv = RouterEnv & { COMPANY_SETTINGS: KVNamespace };
type RequestContextLike = { http?: { authInfo?: AuthInfo } };
type GetTenant = (ctx: RequestContextLike) => TenantContext;

function errorResult(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

function forbidden() {
  return errorResult("403 Forbidden: only company admins may do this.");
}

function requireAdmin(ctx: TenantContext) {
  // The company creator has the "owner" role in Better Auth; admins are also
  // privileged. A plain member must be refused.
  return ctx.role === "admin" || ctx.role === "owner";
}

/**
 * Company tools take no company or user ID as input. The company comes from the
 * token; members are named by their verified email address instead.
 */
export function registerCompanyTools(server: McpServer, getTenant: GetTenant): void {
  server.registerTool(
    "list_my_companies",
    {
      description:
        "List the companies you belong to. To work in another company, reconnect the connector and choose that company: no tool can change the company your token speaks for.",
      inputSchema: emptyInputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (_args, ctx) => {
      const tenant = getTenant(ctx);
      const rows = await env.AUTH_DB.prepare(
        "SELECT o.id, o.name FROM member m JOIN organization o ON o.id = m.organizationId WHERE m.userId = ? ORDER BY o.name LIMIT 50",
      )
        .bind(tenant.userId)
        .all<{ id: string; name: string }>();
      const names = rows.results.map((company) => company.name).join(", ") || "(none)";
      return {
        content: [
          {
            type: "text",
            text: `You belong to ${rows.results.length} company(ies): ${names}. Reconnect the connector, choosing the company you want, to work in another one.`,
          },
        ],
        structuredContent: { companies: rows.results },
      };
    },
  );

  server.registerTool(
    "get_company_settings",
    {
      description:
        "Read your company's currency, fiscal year start and sales threshold. The company comes from the signed-in token, never from an argument.",
      inputSchema: emptyInputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (_args, ctx) => {
      const tenant = getTenant(ctx);
      const settings = await getCompanySettings(env as SettingsEnv, tenant);
      return {
        content: [{ type: "text", text: `Settings for your company: ${JSON.stringify(settings)}` }],
        structuredContent: settings,
      };
    },
  );

  server.registerTool(
    "update_company_settings",
    {
      description:
        "Admin only. Update your company's currency (three letters), fiscal year start (1-12) and sales threshold. Members receive a clear forbidden error. The company comes from the token.",
      inputSchema: updateCompanySettingsInputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (input, ctx) => {
      const tenant = getTenant(ctx);
      if (!requireAdmin(tenant)) return forbidden();
      const settings = await updateCompanySettings(env as SettingsEnv, tenant, input);
      return {
        content: [{ type: "text", text: `Updated settings: ${JSON.stringify(settings)}` }],
        structuredContent: settings,
      };
    },
  );

  server.registerTool(
    "invite_member",
    {
      description:
        "Admin only. Invite a colleague by their email address with the member or admin role. The server sends no email: the colleague accepts on the signed-in page, and only if their verified email matches the invitation. The company comes from the token.",
      inputSchema: inviteMemberInputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ email, role }, ctx) => {
      const tenant = getTenant(ctx);
      if (!requireAdmin(tenant)) return forbidden();

      const existing = await env.AUTH_DB.prepare(
        "SELECT 1 FROM member m JOIN user u ON u.id = m.userId WHERE m.organizationId = ? AND u.email = ?",
      )
        .bind(tenant.orgId, email)
        .first();
      if (existing) return errorResult("That person is already a member of your company.");

      const now = new Date();
      const invitationId = crypto.randomUUID();
      await env.AUTH_DB.prepare(
        "INSERT INTO invitation (id, organizationId, email, role, status, expiresAt, inviterId, createdAt) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)",
      )
        .bind(
          invitationId,
          tenant.orgId,
          email,
          role,
          new Date(now.getTime() + 7 * 86_400_000).toISOString(),
          tenant.userId,
          now.toISOString(),
        )
        .run();

      return {
        content: [
          {
            type: "text",
            text: `Invitation created for ${email}. They can accept it on the signed-in page; no email was sent.`,
          },
        ],
        structuredContent: { invitationId, email, role },
      };
    },
  );

  server.registerTool(
    "remove_member",
    {
      description:
        "Admin only. Remove a colleague by their email address. You cannot remove yourself. The company comes from the signed-in token, never from an argument.",
      inputSchema: memberEmailInputSchema,
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ email }, ctx) => {
      const tenant = getTenant(ctx);
      if (!requireAdmin(tenant)) return forbidden();

      const member = (await env.AUTH_DB.prepare(
        "SELECT m.userId FROM member m JOIN user u ON u.id = m.userId WHERE m.organizationId = ? AND u.email = ?",
      )
        .bind(tenant.orgId, email)
        .first()) as { userId?: string } | null;
      if (!member?.userId) return errorResult("No member with that email in your company.");
      if (member.userId === tenant.userId) return errorResult("You cannot remove yourself.");

      await env.AUTH_DB.prepare(
        "DELETE FROM member WHERE organizationId = ? AND userId = ?",
      )
        .bind(tenant.orgId, member.userId)
        .run();

      return {
        content: [{ type: "text", text: `Removed ${email} from your company.` }],
        structuredContent: { removed: email },
      };
    },
  );
}
