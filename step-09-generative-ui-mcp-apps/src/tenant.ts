import type { Client } from "pg";
import { ORG_CLAIM } from "./auth-config";

export type Tier = "shared" | "enterprise";

/** Resolved once per request from the verified token, then handed to every handler. */
export type TenantContext = {
  orgId: string;
  userId: string;
  role: string;
  tier: Tier;
};

const SAFE_ID = /^[\w-]+$/;

function requireId(value: unknown, label: string): string {
  if (typeof value !== "string" || !SAFE_ID.test(value)) {
    throw new Error(`Invalid tenant ${label}: expected letters, digits, _ or -.`);
  }
  return value;
}

/**
 * A KV key or cache entry that starts with the company. Two companies can never
 * share an entry, because the company is part of the name.
 */
export function tenantKey(ctx: TenantContext, ...parts: string[]): string {
  const orgId = requireId(ctx.orgId, "orgId");
  const safeParts = parts.map((part) => {
    if (typeof part !== "string" || part.length === 0 || /[:\r\n]/.test(part)) {
      throw new Error("Invalid tenant key part.");
    }
    return part;
  });
  return `org:${orgId}:${safeParts.join(":")}`;
}

/** A Durable Object name for one user inside one company, never from tool input. */
export function tenantObjectName(ctx: TenantContext): string {
  return `org:${requireId(ctx.orgId, "orgId")}:user:${requireId(ctx.userId, "userId")}`;
}

/** Carries the company and user with background work; the handler re-checks both. */
export type TenantEnvelope = {
  orgId: string;
  userId: string;
  requestId: string;
};

export function tenantEnvelope(ctx: TenantContext, requestId: string): TenantEnvelope {
  if (typeof requestId !== "string" || requestId.length === 0) {
    throw new Error("A requestId is required for a tenant envelope.");
  }
  return { orgId: ctx.orgId, userId: ctx.userId, requestId };
}

/**
 * Resolve the tenant context once per request. The company and user come only
 * from the verified token; the role is read from the membership table on every
 * request so removal and demotion take effect on the next call.
 *
 * The tier is read from the tenants table in the same request. A company with
 * no row there goes down the shared path, which is the safe default.
 */
export async function resolveTenantContext(
  db: D1Database,
  claims: Record<string, unknown>,
): Promise<TenantContext | null> {
  const userId = typeof claims.sub === "string" ? claims.sub : null;
  const orgId = typeof claims[ORG_CLAIM] === "string" ? claims[ORG_CLAIM] : null;
  if (!userId || !orgId) return null;

  const member = (await db
    .prepare("SELECT role FROM member WHERE organizationId = ? AND userId = ?")
    .bind(orgId, userId)
    .first()) as { role?: string } | null;

  if (!member || typeof member.role !== "string" || member.role.length === 0) {
    return null;
  }

  const tenantRow = (await db
    .prepare("SELECT tier FROM tenants WHERE org_id = ?")
    .bind(orgId)
    .first()) as { tier?: string } | null;
  const tier: Tier = tenantRow?.tier === "enterprise" ? "enterprise" : "shared";

  return { orgId, userId, role: member.role, tier };
}

/**
 * Every business query runs in one transaction with the company set only for
 * that transaction. withClient returns the connection to the pool afterwards,
 * so no company can leak into the next request.
 */
export async function forTenant<T>(
  client: Client,
  orgId: string,
  run: (client: Client) => Promise<T>,
): Promise<T> {
  await client.query("BEGIN");
  try {
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}
