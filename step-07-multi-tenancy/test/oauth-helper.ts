import { env } from "cloudflare:test";
import { getAuth } from "../src/auth";

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function authUrl(path: string): string {
  return `${env.BETTER_AUTH_URL.replace(/\/+$/, "")}${path}`;
}

async function pkce() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

/**
 * Issues a real JWT access token through Better Auth's own OAuth flow in the
 * local test database. We never sign a test JWT ourselves.
 */
export async function issueAccessToken(
  scopes: string[],
  resource = `${env.BETTER_AUTH_URL.replace(/\/+$/, "")}/mcp`,
): Promise<string> {
  const auth = getAuth(env);
  // Plugin endpoints exist at runtime but are not inferred through our
  // options-shaped config, so describe the small surface the tests use.
  const api = auth.api as unknown as {
    createOrganization: (input: {
      body: Record<string, unknown>;
      headers: Headers;
    }) => Promise<{ id?: string }>;
    setActiveOrganization: (input: {
      body: Record<string, unknown>;
      headers: Headers;
    }) => Promise<unknown>;
    createOAuthClient: (input: {
      body: Record<string, unknown>;
      headers: Headers;
    }) => Promise<Record<string, unknown>>;
    oauth2Consent: (input: {
      body: Record<string, unknown>;
      headers: Headers;
    }) => Promise<{ url?: string }>;
  };
  const email = `phase5-${crypto.randomUUID()}@example.com`;

  const signUpResponse = await auth.handler(
    new Request(authUrl("/api/auth/sign-up/email"), {
      method: "POST",
      headers: { "content-type": "application/json", origin: env.BETTER_AUTH_URL },
      body: JSON.stringify({ name: "Phase 5 tester", email, password: "password123" }),
    }),
  );
  const cookie = (signUpResponse.headers.get("set-cookie") ?? "").split(";")[0];
  if (!cookie) throw new Error(`Sign-up did not set a session cookie: ${await signUpResponse.text()}`);
  const headers = new Headers({ cookie, origin: env.BETTER_AUTH_URL });

  const organization = (await api.createOrganization({
    body: {
      name: "Phase 5 org",
      slug: `phase5-${crypto.randomUUID().slice(0, 8)}`,
    },
    headers,
  })) as { id?: string };
  if (!organization.id) throw new Error("createOrganization did not return an id.");
  await api.setActiveOrganization({
    body: { organizationId: organization.id },
    headers,
  });

  const client = (await api.createOAuthClient({
    body: {
      name: "Phase 5 test client",
      redirect_uris: ["https://client.example/callback"],
      token_endpoint_auth_method: "none",
      application_type: "web",
      scope: scopes.join(" "),
    },
    headers,
  })) as Record<string, unknown>;
  const clientId = typeof client["client_id"] === "string" ? client["client_id"] : undefined;
  if (!clientId) throw new Error("createOAuthClient did not return a clientId.");

  const { verifier, challenge } = await pkce();
  const authorizeUrl = new URL(authUrl("/api/auth/oauth2/authorize"));
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", "https://client.example/callback");
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("scope", scopes.join(" "));
  authorizeUrl.searchParams.set("state", "phase5");
  authorizeUrl.searchParams.set("code_challenge", challenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");
  authorizeUrl.searchParams.set("resource", resource);

  const authorizeResponse = await auth.handler(
    new Request(authorizeUrl.toString(), { headers }),
  );
  const location = authorizeResponse.headers.get("location");
  if (!location) {
    throw new Error(`Authorize did not redirect: ${await authorizeResponse.text()}`);
  }
  const consentUrl = new URL(location, authUrl("/"));
  // Without the OAuth client plugin, pass the original signed query string
  // back as oauth_query. Re-serializing URLSearchParams can change escaping
  // and break the signature, so use the raw query exactly as received.
  const question = location.indexOf("?");
  const oauthQuery = question >= 0 ? location.slice(question + 1) : "";
  if (!oauthQuery) throw new Error(`Consent redirect had no signed query: ${location}`);

  const consent = (await api.oauth2Consent({
    body: { accept: true, scope: scopes.join(" "), oauth_query: oauthQuery },
    headers,
  })) as { url?: string };
  const callbackUrl = new URL(consent.url ?? "", authUrl("/"));
  const code = callbackUrl.searchParams.get("code");
  if (!code) throw new Error(`Consent redirect had no code: ${consent.url}`);

  const tokenResponse = await auth.handler(
    new Request(authUrl("/api/auth/oauth2/token"), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        code_verifier: verifier,
        client_id: clientId,
        redirect_uri: "https://client.example/callback",
        resource,
      }).toString(),
    }),
  );
  const tokenBody = (await tokenResponse.json()) as { access_token?: string; error?: string };
  if (!tokenBody.access_token) {
    throw new Error(`Token request failed: ${JSON.stringify(tokenBody)}`);
  }
  return tokenBody.access_token;
}
