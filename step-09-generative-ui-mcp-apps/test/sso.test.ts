/// <reference types="@cloudflare/vitest-plugin/types" />

import { env, SELF } from "cloudflare:test";
import { expect, test } from "vitest";
import { getAuth } from "../src/auth";

async function signedInSession(role: "admin" | "member") {
  const auth = getAuth(env);
  const email = `sso-${crypto.randomUUID()}@example.com`;
  const response = await auth.handler(
    new Request(`${env.BETTER_AUTH_URL.replace(/\/+$/, "")}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: env.BETTER_AUTH_URL },
      body: JSON.stringify({ name: "SSO tester", email, password: "password123" }),
    }),
  );
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  if (!cookie) throw new Error("Sign-up did not set a session cookie.");
  const headers = new Headers({ cookie, origin: env.BETTER_AUTH_URL });
  const api = auth.api as unknown as {
    createOrganization: (input: {
      body: { name: string; slug: string };
      headers: Headers;
    }) => Promise<{ id?: string }>;
    setActiveOrganization: (input: {
      body: { organizationId: string };
      headers: Headers;
    }) => Promise<unknown>;
    getSession: (input: { headers: Headers }) => Promise<{ user?: { id?: string } }>;
  };
  const organization = await api.createOrganization({
    body: { name: "SSO org", slug: `sso-${crypto.randomUUID().slice(0, 8)}` },
    headers,
  });
  if (!organization.id) throw new Error("createOrganization did not return an id.");
  await api.setActiveOrganization({ body: { organizationId: organization.id }, headers });
  const session = await api.getSession({ headers });
  if (!session.user?.id) throw new Error("No session user.");
  await env.AUTH_DB.prepare(
    "UPDATE member SET role = ? WHERE userId = ? AND organizationId = ?",
  )
    .bind(role, session.user.id, organization.id)
    .run();
  return { cookie, orgId: organization.id };
}

test("the SSO plugin is registered on the auth instance", () => {
  const api = getAuth(env).api as unknown as Record<string, unknown>;
  expect(typeof api.signInSSO).toBe("function");
});

test("the SSO provider table exists in the auth database", async () => {
  const tables = await env.AUTH_DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ssoProvider'",
  ).all();
  expect(tables.results.length).toBe(1);
});

test("the sign-in page refuses a request with no session", async () => {
  const response = await SELF.fetch("https://example.com/configure-sso");
  expect(response.status).toBe(403);
});

test("only an admin of the active company may open the sign-in page", async () => {
  const admin = await signedInSession("admin");
  const ok = await SELF.fetch("https://example.com/configure-sso", {
    headers: { cookie: admin.cookie },
  });
  expect(ok.status).toBe(200);
  expect(await ok.text()).toContain("Link your company");

  const member = await signedInSession("member");
  const denied = await SELF.fetch("https://example.com/configure-sso", {
    headers: { cookie: member.cookie },
  });
  expect(denied.status).toBe(403);
});
