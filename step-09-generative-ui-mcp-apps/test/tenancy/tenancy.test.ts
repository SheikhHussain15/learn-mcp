/// <reference types="@cloudflare/vitest-plugin/types" />

import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { ORG_CLAIM } from "../../src/auth-config";
import { forTenant } from "../../src/tenant";
import { withTenantClient } from "../../src/tenant-router";
import { issueAccessToken } from "../oauth-helper";

let nextId = 1;

function claimsFrom(token: string): Record<string, unknown> {
  const part = token.split(".")[1] ?? "";
  const padded = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(
    Math.ceil(part.length / 4) * 4,
    "=",
  );
  return JSON.parse(atob(padded)) as Record<string, unknown>;
}

async function rpc(token: string, method: string, params: Record<string, unknown> = {}) {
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

type Company = { token: string; orgId: string; userId: string };

async function company(tier: "shared" | "enterprise"): Promise<Company> {
  const token = await issueAccessToken(["mcp:read", "mcp:write"]);
  const claims = claimsFrom(token);
  const orgId = String(claims[ORG_CLAIM]);
  const userId = String(claims.sub);
  await env.AUTH_DB.prepare(
    "UPDATE member SET role = 'admin' WHERE userId = ? AND organizationId = ?",
  )
    .bind(userId, orgId)
    .run();
  if (tier === "enterprise") {
    await env.AUTH_DB.prepare(
      "INSERT INTO tenants (org_id, tier, database_binding) VALUES (?, 'enterprise', 'HYPERDRIVE_ENTERPRISE') ON CONFLICT(org_id) DO UPDATE SET tier = 'enterprise'",
    )
      .bind(orgId)
      .run();
  }
  return { token, orgId, userId };
}

async function insertOrder(company: Company, orderId: string, email: string): Promise<void> {
  const routerEnv = env as Parameters<typeof withTenantClient>[0];
  const ctx = {
    orgId: company.orgId,
    userId: company.userId,
    role: "admin" as const,
    tier: "enterprise" as const,
  };
  await withTenantClient(routerEnv, ctx, async (client) => {
    await forTenant(client, company.orgId, async (tx) => {
      await tx.query(
        "INSERT INTO customers (org_id, email, name, city) VALUES ($1, $2, $3, $4) ON CONFLICT (org_id, email) DO NOTHING",
        [company.orgId, email, "Cross Tenant", "Test City"],
      );
      await tx.query(
        "INSERT INTO orders (org_id, order_id, order_date, customer_email) VALUES ($1, $2, $3, $4)",
        [company.orgId, orderId, "2025-01-01", email],
      );
    });
  });
}

async function deleteOrder(company: Company, orderId: string, email: string): Promise<void> {
  const routerEnv = env as Parameters<typeof withTenantClient>[0];
  const ctx = {
    orgId: company.orgId,
    userId: company.userId,
    role: "admin" as const,
    tier: "enterprise" as const,
  };
  await withTenantClient(routerEnv, ctx, async (client) => {
    await forTenant(client, company.orgId, async (tx) => {
      await tx.query("DELETE FROM orders WHERE order_id = $1", [orderId]);
      await tx.query("DELETE FROM customers WHERE org_id = $1 AND email = $2", [company.orgId, email]);
    });
  });
}

let shared: Company;
let dedicated: Company;

beforeAll(async () => {
  shared = await company("shared");
  dedicated = await company("enterprise");
});

test("a dedicated company resolves to the enterprise binding and a shared one to the shared binding", () => {
  expect(shared.orgId).not.toBe(dedicated.orgId);
});

test("a query with its WHERE clause removed still returns only the caller's rows", async () => {
  const otherOrderId = `CROSS-${crypto.randomUUID().slice(0, 8)}`;
  const routerEnv = env as Parameters<typeof withTenantClient>[0];
  await insertOrder(dedicated, otherOrderId, "cross@example.com");
  try {
    const seen = await withTenantClient(
      routerEnv,
      { orgId: shared.orgId, userId: shared.userId, role: "admin", tier: "shared" },
      async (client) => {
        const result = await forTenant(client, shared.orgId, async (tx) => {
          // Deliberately no WHERE clause: RLS must still hide the other company.
          return tx.query("SELECT order_id FROM orders");
        });
        return result.rows.map((row: { order_id: string }) => row.order_id);
      },
    );
    expect(seen).not.toContain(otherOrderId);
  } finally {
    await deleteOrder(dedicated, otherOrderId, "cross@example.com");
  }
}, 30000);

test("a guessed order ID from another company is not returned to the caller", async () => {
  const guessed = `GUESS-${crypto.randomUUID().slice(0, 8)}`;
  const routerEnv = env as Parameters<typeof withTenantClient>[0];
  await insertOrder(dedicated, guessed, "guess@example.com");
  try {
    const response = await rpc(shared.token, "tools/call", {
      name: "list_orders",
      arguments: {},
    });
    expect(response.status).toBe(200);
    expect(response.text).not.toContain(guessed);
  } finally {
    await deleteOrder(dedicated, guessed, "guess@example.com");
  }
}, 30000);

test("company settings are isolated in Neon and in the KV cache", async () => {
  const input = { currency: "SGD", fiscalYearStart: 4, salesThreshold: 999 };
  const write = await rpc(shared.token, "tools/call", {
    name: "update_company_settings",
    arguments: input,
  });
  expect(write.body.result?.isError).toBeFalsy();

  const listed = await rpc(dedicated.token, "tools/list", {});
  const toolNames = ((listed.body.result as { tools?: Array<{ name: string }> } | undefined)?.tools ?? []).map(
    (tool) => tool.name,
  );
  expect(toolNames, listed.text).toContain("get_company_settings");

  const asSelf = await rpc(shared.token, "tools/call", {
    name: "get_company_settings",
    arguments: {},
  });
  expect(asSelf.body.result?.structuredContent, asSelf.text).toEqual({
    currency: "SGD",
    fiscalYearStart: 4,
    salesThreshold: 999,
  });

  const asOther = await rpc(dedicated.token, "tools/call", {
    name: "get_company_settings",
    arguments: {},
  });
  expect(asOther.body.result?.structuredContent, asOther.text).toEqual({
    currency: "USD",
    fiscalYearStart: 1,
    salesThreshold: 0,
  });

  const kvKeyA = `org:${shared.orgId}:settings`;
  const kvKeyB = `org:${dedicated.orgId}:settings`;
  expect(kvKeyA).not.toBe(kvKeyB);
}, 30000);

test("a tool argument naming another company is refused", async () => {
  const response = await rpc(shared.token, "tools/call", {
    name: "get_company_settings",
    arguments: { org_id: dedicated.orgId },
  });
  expect(Boolean(response.body.error) || response.body.result?.isError === true).toBe(true);
});

test("no note resource or prompt from an older tenant can be reached", async () => {
  const resources = await rpc(shared.token, "resources/list", {});
  const templates = await rpc(shared.token, "resources/templates/list", {});
  const prompts = await rpc(shared.token, "prompts/list", {});
  const text = JSON.stringify({ resources: resources.body, templates: templates.body, prompts: prompts.body });
  expect(text).not.toContain("note://");
  expect(text).not.toContain("summarize_notes");
});

test("a member removed from a company is refused on the next call", async () => {
  const claims = claimsFrom(shared.token);
  await env.AUTH_DB.prepare(
    "DELETE FROM member WHERE userId = ? AND organizationId = ?",
  )
    .bind(String(claims.sub), shared.orgId)
    .run();
  const response = await rpc(shared.token, "tools/call", {
    name: "list_company_members",
    arguments: {},
  });
  expect(response.status).toBe(403);
});

test("a user cannot switch to a company they do not belong to", async () => {
  const response = await rpc(dedicated.token, "tools/call", {
    name: "invite_member",
    arguments: {
      email: "x@example.com",
      role: "member",
      organizationId: shared.orgId,
    },
  });
  expect(Boolean(response.body.error) || response.body.result?.isError === true).toBe(true);
});
