import type { AuthEnv } from "./auth-config";

type AuthApi = {
  signInEmail: (input: {
    body: Record<string, unknown>;
    headers: Headers;
  }) => Promise<{ token?: string; redirect?: boolean; url?: string }>;
  signUpEmail: (input: {
    body: Record<string, unknown>;
    headers: Headers;
  }) => Promise<{ token?: string; redirect?: boolean; url?: string }>;
  oauth2Consent: (input: {
    body: Record<string, unknown>;
    headers: Headers;
  }) => Promise<{ redirect?: boolean; url?: string }>;
  oauth2Continue: (input: {
    body: Record<string, unknown>;
    headers: Headers;
  }) => Promise<{ redirect?: boolean; url?: string }>;
};

function api(auth: unknown): AuthApi {
  return (auth as { api: AuthApi }).api;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function signedQuery(request: Request): string {
  return new URL(request.url).searchParams.toString();
}

function html(body: string): Response {
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><title>Sign in</title></head><body>${body}</body></html>`,
    { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

export async function signInPage(auth: unknown, env: AuthEnv, request: Request): Promise<Response> {
  if (request.method === "POST") {
    const form = await request.formData();
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    const oauthQuery = String(form.get("oauth_query") ?? signedQuery(request));
    const isSignup = form.get("action") === "signup";
    // Better Auth's email endpoints expect JSON, not form-encoded data.
    const body = JSON.stringify({
      email,
      password,
      name: String(form.get("name") ?? email.split("@")[0] ?? "User"),
      oauth_query: oauthQuery,
    });
    const endpoint = isSignup ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email";
    const base = env.BETTER_AUTH_URL.replace(/\/+$/, "");

    try {
      // Go through auth.handler so Better Auth's real Set-Cookie header is
      // preserved on the redirect that follows a successful sign-in.
      const response = await (auth as { handler: (request: Request) => Promise<Response> }).handler(
        new Request(`${base}${endpoint}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: base,
          },
          body,
        }),
      );
      const headers = new Headers();
      const setCookie = response.headers.get("set-cookie");
      if (setCookie) headers.set("set-cookie", setCookie);
      let url = response.headers.get("location");
      if (!url) {
        const text = await response.text();
        try {
          const data = JSON.parse(text) as { url?: string; redirect?: boolean };
          if (typeof data.url === "string") url = data.url;
        } catch {
          // Non-JSON response; continue without a redirect.
        }
      }
      if (!url) {
        // Some sign-in responses do not carry the next redirect. Resume the
        // signed OAuth request explicitly with the fresh session cookie.
        const cookie = setCookie?.split(";")[0] ?? "";
        const continued = await api(auth).oauth2Continue({
          body: { oauth_query: oauthQuery },
          headers: new Headers({ cookie, origin: base }),
        });
        url = typeof continued.url === "string" ? continued.url : null;
      }
      if (url) {
        headers.set("location", url);
        return new Response(null, { status: 302, headers });
      }
      return new Response("Signed in.", { status: 200, headers });
    } catch {
      // Do not leak Better Auth error details or stack traces to the browser.
      return html("<h1>Sign in</h1><p>Could not sign in. Check your details and try again.</p>");
    }
  }

  const query = escapeHtml(signedQuery(request));
  return html(
    `<h1>Sign in</h1>
<form method="post">
<input type="hidden" name="oauth_query" value="${query}">
<label>Name <input name="name" type="text"></label>
<label>Email <input name="email" type="email" required></label>
<label>Password <input name="password" type="password" required></label>
<button type="submit" name="action" value="signin">Sign in</button>
<button type="submit" name="action" value="signup">Create account</button>
</form>`,
  );
}

export async function consentPage(auth: unknown, _env: AuthEnv, request: Request): Promise<Response> {
  if (request.method === "POST") {
    const form = await request.formData();
    const oauthQuery = String(form.get("oauth_query") ?? signedQuery(request));
    const scope = String(form.get("scope") ?? "");
    const accept = form.get("accept") === "yes";
    let result: { redirect?: boolean; url?: string };
    try {
      result = await api(auth).oauth2Consent({
        body: { accept, scope, oauth_query: oauthQuery },
        headers: request.headers,
      });
    } catch {
      return html("<h1>Authorize</h1><p>Could not record your choice. Please try again.</p>");
    }
    if (result.url) {
      return new Response(null, { status: 302, headers: { location: result.url } });
    }
    return new Response("Consent recorded.", { status: 200 });
  }

  const url = new URL(request.url);
  const query = escapeHtml(url.searchParams.toString());
  const scope = escapeHtml(url.searchParams.get("scope") ?? "mcp:read");
  return html(
    `<h1>Authorize</h1><p>Requested scopes: ${scope}</p>
<form method="post">
<input type="hidden" name="oauth_query" value="${query}">
<input type="hidden" name="scope" value="${scope}">
<button type="submit" name="accept" value="yes">Allow</button>
<button type="submit" name="accept" value="no">Deny</button>
</form>`,
  );
}
