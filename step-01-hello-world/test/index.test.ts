/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF } from "cloudflare:test";
import { expect, test } from "vitest";

const CONCURRENCY = 20;

// Unique names make it easy to spot accidental sharing between requests.
const NAMES = Array.from(
  { length: CONCURRENCY },
  (_, index) => `User-${String(index + 1).padStart(2, "0")}`,
);

interface McpCallToolResponse {
  jsonrpc: string;
  id: number | string | null;
  result?: {
    content: Array<{ type: "text"; text: string }>;
    structuredContent?: { greeting?: string };
  };
  error?: { message: string };
}

function parseMcpResponse(body: string): McpCallToolResponse {
  const trimmed = body.trim();

  // The server uses MCP Streamable HTTP. It can return plain JSON or an SSE
  // message whose payload is on a `data:` line.
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as McpCallToolResponse;
  }

  const dataLine = trimmed
    .split(/\r?\n/)
    .find((line) => line.startsWith("data:"));

  if (!dataLine) {
    throw new Error(`Could not find MCP JSON in response: ${body}`);
  }

  return JSON.parse(dataLine.slice("data:".length).trim()) as McpCallToolResponse;
}

test("20 concurrent greet calls keep each request isolated", async () => {
  const calls = NAMES.map(async (name, index) => {
    const id = index + 1;

    const response = await SELF.fetch("http://localhost/mcp", {
      method: "POST",
      headers: {
        Host: "localhost",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: {
          name: "greet",
          arguments: { name },
        },
      }),
    });

    const body = await response.text();
    expect(
      response.status,
      `HTTP status for ${name}; body=${body}`,
    ).toBe(200);

    const payload = parseMcpResponse(body);
    return { name, id, payload };
  });

  // Promise.all starts all 20 requests before waiting for any one to finish.
  const responses = await Promise.all(calls);
  expect(responses).toHaveLength(CONCURRENCY);

  // Match responses by request id instead of relying on response order.
  const byId = new Map(responses.map((entry) => [entry.id, entry]));
  expect(byId.size).toBe(CONCURRENCY);

  for (const name of NAMES) {
    const id = NAMES.indexOf(name) + 1;
    const entry = byId.get(id);
    expect(entry, `missing response for ${name}`).toBeDefined();

    const payload = entry!.payload;
    const expectedGreeting = `Hello, ${name}! Nice to meet you.`;

    expect(payload.jsonrpc).toBe("2.0");
    expect(payload.id).toBe(id);
    expect(payload.error).toBeUndefined();
    expect(payload.result).toEqual({
      content: [{ type: "text", text: expectedGreeting }],
      structuredContent: { greeting: expectedGreeting },
    });

    // No other user's name may appear anywhere in this response.
    const serializedResult = JSON.stringify(payload.result);
    for (const otherName of NAMES) {
      if (otherName !== name) {
        expect(serializedResult, `${name} leaked ${otherName}`).not.toContain(
          otherName,
        );
      }
    }
  }
});
