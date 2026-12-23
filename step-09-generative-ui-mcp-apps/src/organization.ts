import type { AuthEnv } from "./auth-config";

type TinyAuth = {
  api: {
    getSession: (input: { headers: Headers }) => Promise<{
      session?: { activeOrganizationId?: string };
      user?: { id?: string; email?: string; emailVerified?: boolean | number | null };
    }>;
    listOrganizations: (input: { headers: Headers }) => Promise<Array<{ id: string; name: string }>>;
    setActiveOrganization: (input: {
      body: { organizationId: string };
      headers: Headers;
    }) => Promise<unknown>;
    acceptInvitation: (input: {
      body: { invitationId: string };
      headers: Headers;
    }) => Promise<unknown>;
    registerSSOProvider: (input: {
      body: Record<string, unknown>;
      headers: Headers;
    }) => Promise<unknown>;
    createOrganization: (input: {
      body: { name: string; slug: string };
      headers: Headers;
    }) => Promise<{ id?: string }>;
    oauth2Continue: (input: {
      body: { postLogin: boolean; oauth_query?: string };
      headers: Headers;
    }) => Promise<{ url?: string }>;
  };
};

export function authApi(auth: unknown): TinyAuth {
  return auth as TinyAuth;
}

function slugFor(userId: string): string {
  return `personal-${userId}`
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .slice(0, 48);
}

export type OrganizationSelection = {
  organizations: Array<{ id: string; name: string }>;
  pendingInvitationIds: string[];
  activeOrganizationId: string | null;
};

/** List what the signed-in user may choose from, using the request only. */
export async function organizationChoices(
  auth: unknown,
  env: AuthEnv,
  headers: Headers,
): Promise<OrganizationSelection> {
  const api = authApi(auth).api;
  const session = await api.getSession({ headers });
  if (!session.user?.id) throw new Error("You must sign in before choosing a company.");

  const organizations = await api.listOrganizations({ headers });
  const pending = await env.AUTH_DB.prepare(
    "SELECT id FROM invitation WHERE email = ? AND status = 'pending' AND expiresAt > ?",
  )
    .bind(session.user.email ?? "", new Date().toISOString())
    .all<{ id: string }>();

  return {
    organizations,
    pendingInvitationIds: pending.results.map((row) => row.id),
    activeOrganizationId: session.session?.activeOrganizationId ?? null,
  };
}

/**
 * Invitation-first rule: use an existing membership, let a pending invitation
 * be accepted, and create a personal organisation only when the user has no
 * membership and no invitation.
 */
export async function ensureOrganization(
  auth: unknown,
  env: AuthEnv,
  headers: Headers,
): Promise<string | null> {
  const choices = await organizationChoices(auth, env, headers);
  const api = authApi(auth).api;

  if (choices.activeOrganizationId &&
      choices.organizations.some((org) => org.id === choices.activeOrganizationId)) {
    return choices.activeOrganizationId;
  }
  if (choices.organizations.length > 0) {
    const organizationId = choices.organizations[0]!.id;
    await api.setActiveOrganization({ body: { organizationId }, headers });
    return organizationId;
  }
  if (choices.pendingInvitationIds.length > 0) {
    // The page must ask the user to accept an invitation; do not silently
    // create a personal company for someone who was invited.
    return null;
  }

  const session = await api.getSession({ headers });
  const userId = session.user?.id;
  if (!userId) throw new Error("You must sign in before choosing a company.");
  const created = await api.createOrganization({
    body: { name: "Personal", slug: slugFor(userId) },
    headers,
  });
  if (!created.id) throw new Error("Could not create a personal organisation.");
  await api.setActiveOrganization({ body: { organizationId: created.id }, headers });
  return created.id;
}
