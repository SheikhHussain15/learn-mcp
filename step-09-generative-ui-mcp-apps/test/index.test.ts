/// <reference types="@cloudflare/vitest-plugin/types" />

import { SELF } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { issueAccessToken } from "./oauth-helper";

interface McpResponse {
  jsonrpc: string;
  id: number | string | null;
  result?: any;
  error?: { message: string; code?: number };
}

let nextId = 1;
let accessToken = "";

beforeAll(async () => {
  accessToken = await issueAccessToken(["mcp:read", "mcp:write"]);
});

function parseMcpResponse(body: string): McpResponse {
  const trimmed = body.trim();

  // MCP Streamable HTTP can answer as plain JSON or as an SSE "data:" line.
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as McpResponse;
  }

  const dataLine = trimmed
    .split(/\r?\n/)
    .find((line) => line.startsWith("data:"));

  if (!dataLine) {
    throw new Error(`Could not find MCP JSON in response:\n${body}`);
  }

  return JSON.parse(dataLine.slice("data:".length).trim()) as McpResponse;
}

async function rpc(method: string, params: Record<string, unknown> = {}) {
  const body = {
    jsonrpc: "2.0",
    id: nextId++,
    method,
    params,
  };

  const response = await SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
      authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
  });

  const text = await response.text();
  expect(response.status, `HTTP ${response.status}: ${text}`).toBe(200);

  return parseMcpResponse(text);
}

beforeEach(() => {
  nextId = 1;
});

// Step 05 replaces the KV notes feature with sales-data tools. These smoke
// tests make sure the old tools, resource template and prompt are really gone.
test("tools/list no longer exposes the KV notes tools", async () => {
  const result = await rpc("tools/list", {});
  const names = (result.result?.tools as Array<{ name: string }>).map((tool) => tool.name);
  expect(names).toContain("list_company_members");
  expect(names).toContain("search_sales_policy");
  expect(names).toContain("find_products");
  expect(names).toContain("add_policy_document");
  expect(names).not.toContain("list_notes");
  expect(names).not.toContain("get_note");
  expect(names).not.toContain("create_note");
  expect(names).not.toContain("delete_note");
});

test("resources/templates/list no longer exposes the note template", async () => {
  const result = await rpc("resources/templates/list", {});
  // The SDK omits the key entirely when no templates are registered.
  const templates = (result.result?.resourceTemplates ?? []) as Array<{ uriTemplate: string }>;
  expect(templates.map((template) => template.uriTemplate)).not.toContain("note://{id}");
});

test("prompts/list no longer exposes the notes summary prompt", async () => {
  const result = await rpc("prompts/list", {});
  // The SDK omits the key entirely when no prompts are registered.
  const names = ((result.result?.prompts ?? []) as Array<{ name: string }>).map((prompt) => prompt.name);
  expect(names).not.toContain("summarize_notes");
});
