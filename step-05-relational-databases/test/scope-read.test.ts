/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { issueAccessToken } from "./oauth-helper";

let token = "";

beforeAll(async () => {
  token = await issueAccessToken(["mcp:read"]);
});

async function call(body: Record<string, unknown>) {
  return SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}

test("mcp:read allows reading tools", async () => {
  const response = await call({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
  expect(response.status).toBe(200);
});

test("mcp:read allows calling a read-only tool", async () => {
  const response = await call({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "list_company_members",
      arguments: {},
    },
  });
  expect(response.status).toBe(200);
});
