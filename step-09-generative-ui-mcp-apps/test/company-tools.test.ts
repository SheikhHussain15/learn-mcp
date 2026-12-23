/// <reference types="@cloudflare/vitest-plugin/types" />

import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { ORG_CLAIM } from "../src/auth-config";
import { tenantKey } from "../src/tenant";
import { issueAccessToken } from "./oauth-helper";

let nextId = 1;

function claimsFrom(token: string): Record<string, unknown> {
  const part = token.split(".")[1] ?? "";
  const padded = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(
    Math.ceil(part.length / 4) * 4,
    "=",
  );
  return JSON.parse(atob(padded)) as Record<string, unknown>;
}

async function mcpCall(token: string, name: string, args: Record<string, unknown> = {}) {
  const response = await SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: nextId++,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const text = await response.text();
  const dataLine = text.trim().split(/\r?\n/).find((line) => line.startsWith("data:"));
  const json = text.trim().startsWith("{")
    ? text.trim()
    : (dataLine ?? "").slice("data:".length).trim();
  return {
    status: response.status,
    text,
    body: json
      ? (JSON.parse(json) as {
          result?: { isError?: boolean; structuredContent?: Record<string, unknown> };
          error?: unknown;
        })
      : {},
  };
}

async function tokenWithRole(role: "admin" | "member" | "owner") {
  const token = await issueAccessToken(["mcp:read", "mcp:write"]);
  const claims = claimsFrom(token);
  await env.AUTH_DB.prepare(
    "UPDATE member SET role = ? WHERE userId = ? AND organizationId = ?",
  )
    .bind(role, String(claims.sub), String(claims[ORG_CLAIM]))
    .run();
  return { token, claims };
}

let token = "";

beforeAll(async () => {
  ({ token } = await tokenWithRole("admin"));
});

test("list_my_companies lists your companies and says to reconnect to switch", async () => {
  const response = await mcpCall(token, "list_my_companies");
  expect(response.status).toBe(200);
  expect(response.text).toContain("Reconnect");
  const companies = response.body.result?.structuredContent?.companies as Array<{ id: string }>;
  expect(companies.length).toBeGreaterThan(0);
});

test("a member cannot change company settings", async () => {
  const { token: memberToken } = await tokenWithRole("member");
  const response = await mcpCall(memberToken, "update_company_settings", {
    currency: "SGD",
    fiscalYearStart: 4,
    salesThreshold: 1000,
  });
  expect(response.body.result?.isError).toBe(true);
  expect(response.text).toContain("403 Forbidden");
});

test("an owner can change company settings", async () => {
  const { token: ownerToken } = await tokenWithRole("owner");
  const response = await mcpCall(ownerToken, "update_company_settings", {
    currency: "GBP",
    fiscalYearStart: 2,
    salesThreshold: 250,
  });
  expect(response.body.result?.isError).toBeFalsy();
  expect(response.text).toContain("Updated settings");
});

test("an admin can change settings and the KV cache is cleared", async () => {
  const claims = claimsFrom(token);
  const orgId = String(claims[ORG_CLAIM]);
  const ctx = { orgId, userId: String(claims.sub), role: "admin", tier: "shared" as const };

  const updated = await mcpCall(token, "update_company_settings", {
    currency: "SGD",
    fiscalYearStart: 4,
    salesThreshold: 1000,
  });
  expect(updated.body.result?.isError).toBeFalsy();

  // The write deletes org:<orgId>:settings; the next read repopulates it.
  expect(await env.COMPANY_SETTINGS.get(tenantKey(ctx, "settings"))).toBeNull();
  const read = await mcpCall(token, "get_company_settings");
  expect(read.body.result?.structuredContent).toEqual({
    currency: "SGD",
    fiscalYearStart: 4,
    salesThreshold: 1000,
  });
  expect(await env.COMPANY_SETTINGS.get(tenantKey(ctx, "settings"))).not.toBeNull();
}, 30000);

test("settings are isolated between two companies", async () => {
  const a = await tokenWithRole("admin");
  const b = await tokenWithRole("admin");
  const input = { currency: "EUR", fiscalYearStart: 7, salesThreshold: 500 };
  expect((await mcpCall(a.token, "update_company_settings", input)).body.result?.isError).toBeFalsy();

  const bRead = await mcpCall(b.token, "get_company_settings");
  expect(bRead.body.result?.structuredContent).toEqual({
    currency: "USD",
    fiscalYearStart: 1,
    salesThreshold: 0,
  });
  const aKey = tenantKey(
    { orgId: String(a.claims[ORG_CLAIM]), userId: "u", role: "admin", tier: "shared" },
    "settings",
  );
  const bKey = tenantKey(
    { orgId: String(b.claims[ORG_CLAIM]), userId: "u", role: "admin", tier: "shared" },
    "settings",
  );
  expect(aKey).not.toBe(bKey);
}, 30000);

test("only an admin may invite or remove a member", async () => {
  const { token: memberToken } = await tokenWithRole("member");
  const invite = await mcpCall(memberToken, "invite_member", {
    email: "new@example.com",
    role: "member",
  });
  expect(invite.body.result?.isError).toBe(true);
  expect(invite.text).toContain("403 Forbidden");

  const remove = await mcpCall(memberToken, "remove_member", { email: "new@example.com" });
  expect(remove.body.result?.isError).toBe(true);
  expect(remove.text).toContain("403 Forbidden");
});

test("an admin can invite by email without sending email or taking a user ID", async () => {
  const response = await mcpCall(token, "invite_member", {
    email: `invited-${crypto.randomUUID()}@example.com`,
    role: "member",
  });
  expect(response.body.result?.isError).toBeFalsy();
  expect(response.text).toContain("no email was sent");
});
