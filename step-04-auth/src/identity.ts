import type { AuthInfo } from "@modelcontextprotocol/server";
import { ORG_CLAIM } from "./auth-config";

export type VerifiedIdentity = {
  userId: string;
  orgId: string;
  role: string;
};

/**
 * Build the trusted identity for one request. Both IDs come only from the
 * verified access token. The role is deliberately NOT taken from the token:
 * it is read from the membership table so removal and demotion take effect
 * on the next request.
 */
export async function resolveIdentity(
  db: D1Database,
  claims: Record<string, unknown>,
): Promise<VerifiedIdentity | null> {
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

  return { userId, orgId, role: member.role };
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
  return { userId, orgId, role };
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
