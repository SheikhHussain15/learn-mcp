/// <reference types="@cloudflare/vitest-plugin/types" />

import { SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import type { Client } from "pg";
import {
  getSalesSummaryInputSchema,
  listOrdersInputSchema,
  SALES_SUMMARY_GROUPS,
} from "../src/tool-inputs";
import {
  decodeCursor,
  encodeCursor,
  listOrdersParams,
  listOrdersQuery,
  runListOrders,
  runSalesSummary,
  salesSummaryParams,
  salesSummaryQuery,
} from "../src/production-queries";
import { issueAccessToken } from "./oauth-helper";

function fakeClient(rows: Array<Record<string, unknown>>) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params: params ?? [] });
      return { rows, rowCount: rows.length };
    },
  } as unknown as Client;
  return { client, calls };
}

test("list_orders input validates limits, dates, filters and forbidden fields", () => {
  expect(listOrdersInputSchema.safeParse({}).success).toBe(true);
  expect(listOrdersInputSchema.safeParse({ limit: 0 }).success).toBe(false);
  expect(listOrdersInputSchema.safeParse({ limit: 101 }).success).toBe(false);
  expect(listOrdersInputSchema.safeParse({ from: "2025-02-31" }).success).toBe(false);
  expect(listOrdersInputSchema.safeParse({ from: "2025-02-01", to: "2025-01-01" }).success).toBe(false);
  expect(listOrdersInputSchema.safeParse({ customerEmail: "not-an-email" }).success).toBe(false);
  expect(listOrdersInputSchema.safeParse({ org_id: "other" }).success).toBe(false);
  expect(listOrdersInputSchema.safeParse({ sql: "SELECT 1" }).success).toBe(false);
});

test("get_sales_summary input validates the three groups and dates", () => {
  for (const group of SALES_SUMMARY_GROUPS) {
    expect(getSalesSummaryInputSchema.safeParse({ group }).success).toBe(true);
  }
  expect(getSalesSummaryInputSchema.safeParse({ group: "category" }).success).toBe(false);
  expect(getSalesSummaryInputSchema.safeParse({ group: "month", from: "2025-13-01" }).success).toBe(false);
  expect(getSalesSummaryInputSchema.safeParse({ group: "month", org_id: "other" }).success).toBe(false);
});

test("cursor round-trips and refuses invalid values", () => {
  const cursor = encodeCursor("2025-12-23", "ORD-1036");
  expect(decodeCursor(cursor)).toEqual({ date: "2025-12-23", id: "ORD-1036" });
  expect(() => decodeCursor("not-a-cursor")).toThrow(/Invalid cursor/);
});

test("list_orders SQL is parameterized and tenant scoped", () => {
  const sql = listOrdersQuery();
  expect(sql).toContain("o.org_id = $1");
  expect(sql).not.toMatch(/\$\{|\$\{/);
  expect(sql).toContain("(o.order_date, o.order_id) < ($6::date, $7::text)");
  const params = listOrdersParams(
    "test-org",
    { limit: 20, from: "2025-01-01", customerEmail: "a@example.com", productName: "Notebook" },
    { date: "2025-06-01", id: "ORD-1001" },
  );
  expect(params[0]).toBe("test-org");
  expect(params[1]).toBe("2025-01-01");
  expect(params[3]).toBe("a@example.com");
  expect(params[4]).toBe("Notebook");
  expect(params[5]).toBe("2025-06-01");
  expect(params[6]).toBe("ORD-1001");
  expect(params[7]).toBe(21);
});

test("list_orders returns a page and a next cursor only when more rows exist", async () => {
  const rows = Array.from({ length: 3 }, (_, index) => ({
    order_id: `ORD-${index}`,
    order_date: "2025-12-23",
    customer_email: "a@example.com",
    customer_name: "A",
    revenue: 10,
    units: 1,
  }));
  const { client, calls } = fakeClient(rows);
  const result = await runListOrders(client, "test-org", { limit: 2 });
  expect(result.orders).toHaveLength(2);
  expect(result.nextCursor).not.toBeNull();
  expect(decodeCursor(result.nextCursor!)).toEqual({ date: "2025-12-23", id: "ORD-1" });
  expect(calls[0]!.params[0]).toBe("test-org");
  expect(result.summary).toContain("2 order(s)");

  const single = await runListOrders(fakeClient(rows.slice(0, 1)).client, "test-org", { limit: 2 });
  expect(single.nextCursor).toBeNull();
});

test("sales summary queries cover all groups and stay tenant scoped", async () => {
  for (const group of SALES_SUMMARY_GROUPS) {
    const sql = salesSummaryQuery(group);
    expect(sql).toContain("o.org_id = $1");
    expect(sql).toContain("AS bucket");
    expect(salesSummaryParams("test-org", { group })[0]).toBe("test-org");
    const { client, calls } = fakeClient([{ bucket: "2025-12", revenue: 10, units: 2, orders: 1 }]);
    const result = await runSalesSummary(client, "test-org", { group });
    expect(result.rows).toHaveLength(1);
    expect(result.group).toBe(group);
    expect(calls[0]!.params[0]).toBe("test-org");
  }
});

let token = "";

beforeAll(async () => {
  token = await issueAccessToken(["mcp:read"]);
});

test("tools/list exposes the two new read-only production tools", async () => {
  const response = await SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
  expect(response.status).toBe(200);
  const text = await response.text();
  const dataLine = text.split(/\r?\n/).find((line) => line.startsWith("data:")) ?? text;
  const body = JSON.parse(dataLine.replace(/^data:/, "").trim()) as {
    result?: { tools?: Array<{ name: string; annotations?: { readOnlyHint?: boolean } }> };
  };
  const tools = body.result?.tools ?? [];
  for (const name of ["list_orders", "get_sales_summary"]) {
    const tool = tools.find((t) => t.name === name);
    expect(tool).toBeDefined();
    expect(tool?.annotations?.readOnlyHint).toBe(true);
  }
});
