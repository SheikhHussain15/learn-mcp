import { mcp } from "@better-auth/mcp";
import { sso } from "@better-auth/sso";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { jwt, organization } from "better-auth/plugins";

export type AuthEnv = Env & {
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
};

// The claim name must stay stable after the first deployment. It is a name,
// not a URL we fetch, so it is fixed to this Step 07 Worker's address.
export const ORG_CLAIM = "https://learn-mcp-step-07.hr7730774.workers.dev/org";

export const SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "mcp:read",
  "mcp:write",
] as const;

export function resourceFor(baseURL: string): string {
  return `${baseURL.replace(/\/+$/, "")}/mcp`;
}

function optionsFor(env: AuthEnv) {
  const baseURL = env.BETTER_AUTH_URL.replace(/\/+$/, "");
  const resource = resourceFor(baseURL);

  return {
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    database: env.AUTH_DB,
    // Workers do not send X-Forwarded-For. Rate limiting needs the real address.
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    // Keep request origins narrow; only our own Worker origin is trusted.
    trustedOrigins: [baseURL],
    // Session JWTs share signing keys with OAuth access tokens. Hide both
    // browser paths so only /oauth2/token can produce a token for /mcp.
    disabledPaths: ["/token"],
    emailAndPassword: { enabled: true },
    plugins: [
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/sign-in",
        consentPage: "/consent",
        resource,
        scopes: [...SCOPES],
        // Do not allow a rotated refresh token to be replayed in a grace window.
        refreshTokenReuseInterval: 0,
        // CIMD is not advertised for now: the Workers TCP transport cannot
        // fetch metadata from Cloudflare-fronted hosts such as claude.ai.
        // DCR is therefore the active registration path until CIMD is fixed.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        clientRegistrationDefaultScopes: [...SCOPES],
        postLogin: {
          page: "/select-organization",
          shouldRedirect: async ({ headers, session, isContinuation }) => {
            const activeId = (
              session as { activeOrganizationId?: string } | undefined
            )?.activeOrganizationId;
            if (!activeId) return true;

            const auth = betterAuth(optionsFor(env));
            const organizations = (await auth.api.listOrganizations({ headers })) as
              | Array<{ id: string }>
              | undefined;
            const known = organizations ?? [];
            if (!known.some((organization) => organization.id === activeId)) return true;

            // Let the user choose when they belong to more than one company.
            return !isContinuation && known.length > 1;
          },
          consentReferenceId: ({ session }) => {
            const activeId = (
              session as { activeOrganizationId?: string } | undefined
            )?.activeOrganizationId;
            return typeof activeId === "string" ? activeId : undefined;
          },
        },
        customAccessTokenClaims: ({ referenceId }) =>
          typeof referenceId === "string" ? { [ORG_CLAIM]: referenceId } : {},
      }),
      organization(),
      // Per-company SSO: a provider linked to an organization provisions its
      // staff into that company with the member role.
      sso({ organizationProvisioning: { defaultRole: "member" } }),
    ],
  } satisfies BetterAuthOptions;
}

export function buildAuthOptions(env: AuthEnv): BetterAuthOptions {
  return optionsFor(env);
}
