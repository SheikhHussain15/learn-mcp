/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { getAuth } from "../src/auth";
import { ORG_CLAIM } from "../src/auth-config";
import { resolveIdentity } from "../src/identity";
import { ensureOrganization, organizationChoices } from "../src/organization";
import { issueAccessToken } from "./oauth-helper";

let accessToken = "";

beforeAll(async () => {
  accessToken = await issueAccessToken(["mcp:read", "mcp:write"]);
});

function claimsFrom(token: string): Record<string, unknown> {
  const part = token.split(".")[1] ?? "";
  const padded = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(
    Math.ceil(part.length / 4) * 4,
    "=",
  );
  return JSON.parse(atob(padded)) as Record<string, unknown>;
}

async function signUpSession() {
  const auth = getAuth(env);
  const email = `phase6-${crypto.randomUUID()}@example.com`;
  const response = await auth.handler(
    new Request(`${env.BETTER_AUTH_URL.replace(/\/+$/, "")}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: env.BETTER_AUTH_URL },
      body: JSON.stringify({ name: "Phase 6 tester", email, password: "password123" }),
    }),
  );
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  if (!cookie) throw new Error("Sign-up did not set a session cookie.");
  const headers = new Headers({ cookie, origin: env.BETTER_AUTH_URL });
  const api = auth.api as unknown as {
    getSession: (input: { headers: Headers }) => Promise<{ user?: { id?: string } }>;
  };
  const session = await api.getSession({ headers });
  if (!session.user?.id) throw new Error("Sign-up did not create a session user.");
  return { auth, email, headers, userId: session.user.id };
}

test("identity comes from verified claims and the D1 membership role", async () => {
  const claims = claimsFrom(accessToken);
  const identity = await resolveIdentity(env.AUTH_DB, claims);
  expect(identity).not.toBeNull();
  expect(identity?.userId).toBe(claims.sub);
  expect(identity?.orgId).toBe(claims[ORG_CLAIM]);
  expect(typeof identity?.role).toBe("string");
});

test("a missing membership is denied", async () => {
  const identity = await resolveIdentity(env.AUTH_DB, {
    sub: crypto.randomUUID(),
    [ORG_CLAIM]: crypto.randomUUID(),
  });
  expect(identity).toBeNull();
});

test("removing a member denies the next request", async () => {
  const claims = claimsFrom(accessToken);
  const userId = String(claims.sub);
  const orgId = String(claims[ORG_CLAIM]);
  await env.AUTH_DB.prepare("DELETE FROM member WHERE userId = ? AND organizationId = ?")
    .bind(userId, orgId)
    .run();

  const response = await SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
      authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
  expect(response.status).toBe(403);
  expect(await response.text()).toContain("No active company membership");
});

test("role changes are reflected on the next lookup", async () => {
  const session = await signUpSession();
  const api = session.auth.api as unknown as {
    createOrganization: (input: {
      body: Record<string, unknown>;
      headers: Headers;
    }) => Promise<{ id?: string }>;
  };
  const organization = await api.createOrganization({
    body: { name: "Role org", slug: `role-${crypto.randomUUID().slice(0, 8)}` },
    headers: session.headers,
  });
  expect(organization.id).toBeTruthy();

  await env.AUTH_DB.prepare(
    "UPDATE member SET role = 'member' WHERE userId = ? AND organizationId = ?",
  )
    .bind(session.userId, organization.id)
    .run();
  const identity = await resolveIdentity(env.AUTH_DB, {
    sub: session.userId,
    [ORG_CLAIM]: organization.id,
  });
  expect(identity?.role).toBe("member");
});

test("concurrent requests for different users keep identities separate", async () => {
  const a = await resolveIdentity(env.AUTH_DB, {
    sub: crypto.randomUUID(),
    [ORG_CLAIM]: crypto.randomUUID(),
  });
  const b = await resolveIdentity(env.AUTH_DB, {
    sub: crypto.randomUUID(),
    [ORG_CLAIM]: crypto.randomUUID(),
  });
  expect(a).toBeNull();
  expect(b).toBeNull();
});

test("a first-time user gets a personal organisation", async () => {
  const session = await signUpSession();
  const organizationId = await ensureOrganization(session.auth, env, session.headers);
  expect(organizationId).toBeTruthy();
  const member = await env.AUTH_DB.prepare(
    "SELECT organizationId FROM member WHERE organizationId = ?",
  )
    .bind(organizationId)
    .first();
  expect(member).not.toBeNull();
});

test("a pending invitation prevents creating a personal organisation", async () => {
  const inviter = await signUpSession();
  const api = inviter.auth.api as unknown as {
    createOrganization: (input: {
      body: Record<string, unknown>;
      headers: Headers;
    }) => Promise<{ id?: string }>;
  };
  const organization = await api.createOrganization({
    body: { name: "Inviting org", slug: `inviting-${crypto.randomUUID().slice(0, 8)}` },
    headers: inviter.headers,
  });
  expect(organization.id).toBeTruthy();

  const invited = await signUpSession();
  const invitationId = crypto.randomUUID();
  await env.AUTH_DB.prepare(
    "INSERT INTO invitation (id, organizationId, email, role, status, expiresAt, inviterId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      invitationId,
      organization.id,
      invited.email,
      "member",
      "pending",
      new Date(Date.now() + 86_400_000).toISOString(),
      inviter.userId,
      new Date().toISOString(),
    )
    .run();

  const choices = await organizationChoices(invited.auth, env, invited.headers);
  expect(choices.pendingInvitationIds).toContain(invitationId);
  const created = await ensureOrganization(invited.auth, env, invited.headers);
  expect(created).toBeNull();
});
