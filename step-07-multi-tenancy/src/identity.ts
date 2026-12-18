import type { AuthInfo } from "@modelcontextprotocol/server";
import { resolveTenantContext, type TenantContext } from "./tenant";

/** The verified identity is the full tenant context used by every handler. */
export type VerifiedIdentity = TenantContext;

/** Kept as the name the existing handlers use; the resolution lives in the tenant module. */
export async function resolveIdentity(
  db: D1Database,
  claims: Record<string, unknown>,
): Promise<VerifiedIdentity | null> {
  return resolveTenantContext(db, claims);
}

export function toAuthInfo(
  request: Request,
  claims: Record<string, unknown>,
  identity: VerifiedIdentity,
): AuthInfo {
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.replace(/^(Bearer|DPoP)\s+/i, "").trim();
  const scope = typeof claims.scope === "string" ? claims.scope : "";
  return {
    token,
    clientId: typeof claims.azp === "string" ? claims.azp : "unknown",
    scopes: scope.split(/\s+/).filter(Boolean),
    expiresAt: typeof claims.exp === "number" ? claims.exp : undefined,
    extra: {
      userId: identity.userId,
      orgId: identity.orgId,
      role: identity.role,
      tier: identity.tier,
    },
  };
}

/** Tool handlers use this; they never read identity from tool arguments. */
export function identityFromAuthInfo(
  authInfo: AuthInfo | undefined,
): VerifiedIdentity | null {
  const extra = authInfo?.extra ?? {};
  const { userId, orgId, role } = extra;
  if (
    typeof userId !== "string" ||
    typeof orgId !== "string" ||
    typeof role !== "string"
  ) {
    return null;
  }
  // Tokens issued before tier was added still work: they go down the shared path.
  const tier = extra.tier === "enterprise" ? "enterprise" : "shared";
  return { userId, orgId, role, tier };
}

export function forbiddenResponse(): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32000,
        message: "No active company membership for this signed-in user.",
      },
    }),
    {
      status: 403,
      headers: { "content-type": "application/json" },
    },
  );
}
