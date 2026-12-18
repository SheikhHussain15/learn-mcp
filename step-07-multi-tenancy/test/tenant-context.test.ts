/// <reference types="@cloudflare/vitest-plugin/types" />

import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { ORG_CLAIM } from "../src/auth-config";
import {
  resolveTenantContext,
  tenantEnvelope,
  tenantKey,
  tenantObjectName,
  type TenantContext,
} from "../src/tenant";
import { bindingForTenant } from "../src/tenant-router";
import { issueAccessToken } from "./oauth-helper";

function claimsFrom(token: string): Record<string, unknown> {
  const part = token.split(".")[1] ?? "";
  const padded = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(
    Math.ceil(part.length / 4) * 4,
    "=",
  );
  return JSON.parse(atob(padded)) as Record<string, unknown>;
}

function contextFor(token: string): Promise<TenantContext | null> {
  return resolveTenantContext(env.AUTH_DB, claimsFrom(token));
}

let nextId = 1;

async function mcpCall(token: string, method: string, params: Record<string, unknown> = {}) {
  const response = await SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  });
  const text = await response.text();
  const dataLine = text
    .trim()
    .split(/\r?\n/)
    .find((line) => line.startsWith("data:"));
  const json = text.trim().startsWith("{")
    ? text.trim()
    : (dataLine ?? "").slice("data:".length).trim();
  return { status: response.status, text, json };
}

let token = "";
let userId = "";
let orgId = "";

beforeAll(async () => {
  token = await issueAccessToken(["mcp:read", "mcp:write"]);
  const claims = claimsFrom(token);
  userId = String(claims.sub);
  orgId = String(claims[ORG_CLAIM]);
});

const sample: TenantContext = {
  orgId: "acme",
  userId: "u1",
  role: "member",
  tier: "shared",
};

test("tenantKey starts with the company so two companies cannot share an entry", () => {
  expect(tenantKey(sample, "settings")).toBe("org:acme:settings");
  expect(tenantKey(sample, "cache", "v1")).toBe("org:acme:cache:v1");
  expect(tenantKey(sample, "settings")).not.toBe(tenantKey({ ...sample, orgId: "other" }, "settings"));
});

test("tenantKey refuses unsafe parts", () => {
  expect(() => tenantKey({ ...sample, orgId: "bad id" }, "settings")).toThrow(/Invalid tenant/);
  expect(() => tenantKey(sample, "")).toThrow(/Invalid tenant key part/);
  expect(() => tenantKey(sample, "a:b")).toThrow(/Invalid tenant key part/);
});

test("tenantObjectName names one user inside one company", () => {
  expect(tenantObjectName(sample)).toBe("org:acme:user:u1");
});

test("tenantEnvelope carries company, user and request ID for later background work", () => {
  expect(tenantEnvelope(sample, "req-1")).toEqual({
    orgId: "acme",
    userId: "u1",
    requestId: "req-1",
  });
  expect(() => tenantEnvelope(sample, "")).toThrow(/requestId/);
});

test("the tenant context resolves once with the role from D1 and a shared tier", async () => {
  const ctx = await contextFor(token);
  expect(ctx).not.toBeNull();
  expect(ctx?.orgId).toBe(orgId);
  expect(ctx?.userId).toBe(userId);
  expect(typeof ctx?.role).toBe("string");
  expect(ctx?.tier).toBe("shared");
});

test("the router picks the binding from the tier, and tools never do", () => {
  expect(bindingForTenant(sample)).toBe("HYPERDRIVE");
  expect(bindingForTenant({ ...sample, tier: "enterprise" })).toBe("HYPERDRIVE_ENTERPRISE");
});

test("the tier is read from the tenants table on each request", async () => {
  await env.AUTH_DB.prepare(
    "INSERT INTO tenants (org_id, tier, database_binding) VALUES (?, 'enterprise', 'HYPERDRIVE_ENTERPRISE') ON CONFLICT(org_id) DO UPDATE SET tier = 'enterprise', database_binding = 'HYPERDRIVE_ENTERPRISE'",
  )
    .bind(orgId)
    .run();
  expect((await contextFor(token))?.tier).toBe("enterprise");

  await env.AUTH_DB.prepare("DELETE FROM tenants WHERE org_id = ?").bind(orgId).run();
  expect((await contextFor(token))?.tier).toBe("shared");
});

test("a tool argument naming another company is refused", async () => {
  const response = await mcpCall(token, "tools/call", {
    name: "describe_schema",
    arguments: { org_id: "another-company" },
  });
  const parsed = response.json
    ? (JSON.parse(response.json) as { error?: unknown; result?: { isError?: boolean } })
    : {};
  const rejected = Boolean(parsed.error) || parsed.result?.isError === true;
  expect(rejected, response.text).toBe(true);
});

test("a removed member's token is refused on the next request", async () => {
  const fresh = await issueAccessToken(["mcp:read"]);
  const claims = claimsFrom(fresh);
  const before = await mcpCall(fresh, "tools/list");
  expect(before.status).toBe(200);

  await env.AUTH_DB.prepare("DELETE FROM member WHERE userId = ? AND organizationId = ?")
    .bind(String(claims.sub), String(claims[ORG_CLAIM]))
    .run();

  const after = await mcpCall(fresh, "tools/list");
  expect(after.status).toBe(403);
  expect(after.text).toContain("No active company membership");
});

test("a demoted admin is refused on the next admin-only tool call", async () => {
  const fresh = await issueAccessToken(["mcp:read"]);
  const claims = claimsFrom(fresh);
  const uid = String(claims.sub);
  const oid = String(claims[ORG_CLAIM]);
  const setRole = (role: string) =>
    env.AUTH_DB.prepare("UPDATE member SET role = ? WHERE userId = ? AND organizationId = ?")
      .bind(role, uid, oid)
      .run();

  await setRole("admin");
  const asAdmin = await mcpCall(fresh, "tools/call", {
    name: "list_company_members",
    arguments: {},
  });
  expect(asAdmin.status).toBe(200);
  expect(asAdmin.text).not.toContain("403 Forbidden");

  await setRole("member");
  const asMember = await mcpCall(fresh, "tools/call", {
    name: "list_company_members",
    arguments: {},
  });
  expect(asMember.status).toBe(200);
  expect(asMember.text).toContain("403 Forbidden");
});
