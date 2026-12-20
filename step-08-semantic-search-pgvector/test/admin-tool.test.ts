/// <reference types="@cloudflare/vitest-plugin/types" />

import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { ORG_CLAIM } from "../src/auth-config";
import { issueAccessToken } from "./oauth-helper";

let token = "";
let userId = "";
let orgId = "";
let nextId = 1;

beforeAll(async () => {
  token = await issueAccessToken(["mcp:read"]);
  const part = token.split(".")[1] ?? "";
  const padded = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
  const claims = JSON.parse(atob(padded)) as Record<string, unknown>;
  userId = String(claims.sub);
  orgId = String(claims[ORG_CLAIM]);
});

async function setRole(role: string) {
  await env.AUTH_DB.prepare("UPDATE member SET role = ? WHERE userId = ? AND organizationId = ?")
    .bind(role, userId, orgId)
    .run();
}

async function callAdminTool(args: Record<string, unknown> = {}) {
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
      params: { name: "list_company_members", arguments: args },
    }),
  });
  expect(response.status).toBe(200);
  const text = (await response.text()).trim();
  const json = text.startsWith("{")
    ? text
    : (text.split(/\r?\n/).find((line) => line.startsWith("data:")) ?? "").slice(5).trim();
  return JSON.parse(json) as {
    result?: {
      isError?: boolean;
      structuredContent?: { members?: Array<{ id: string; role: string }> };
      content?: Array<{ text?: string }>;
    };
  };
}

test("an admin can list company members", async () => {
  await setRole("admin");
  const response = await callAdminTool();
  expect(response.result?.isError).toBeFalsy();
  const members = response.result?.structuredContent?.members ?? [];
  expect(members.some((member) => member.id === userId)).toBe(true);
});

test("an owner can list company members", async () => {
  await setRole("owner");
  const response = await callAdminTool();
  expect(response.result?.isError).toBeFalsy();
  expect(response.result?.content?.[0]?.text).toContain("member(s)");
});

test("a member gets a clear forbidden error", async () => {
  await setRole("member");
  const response = await callAdminTool();
  expect(response.result?.isError).toBe(true);
  expect(response.result?.content?.[0]?.text).toContain("403 Forbidden");
});

test("a role argument cannot bypass the admin check", async () => {
  await setRole("member");
  const response = await callAdminTool({ role: "admin" });
  expect(response.result?.isError).toBe(true);
  expect(response.result?.content?.[0]?.text).toContain("403 Forbidden");
});
