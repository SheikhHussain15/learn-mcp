/// <reference types="@cloudflare/vitest-plugin/types" />

import { SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import type { Client } from "pg";
import { createOrder, OrderValidationError } from "../src/create-order";
import { createOrderInputSchema } from "../src/tool-inputs";
import { issueAccessToken } from "./oauth-helper";

type Options = {
  customerExists?: boolean;
  products?: Array<{ product_name: string; current_unit_price: string }>;
  failItemInsert?: number;
};

function fakeClient(options: Options = {}) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  let itemInserts = 0;
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params: params ?? [] });
      if (sql.startsWith("SELECT email FROM customers")) {
        const rows = options.customerExists === false ? [] : [{ email: params![1] }];
        return { rows, rowCount: rows.length };
      }
      if (sql.startsWith("SELECT product_name")) {
        const rows = options.products ?? [];
        return { rows, rowCount: rows.length };
      }
      if (sql.startsWith("INSERT INTO order_items")) {
        itemInserts += 1;
        if (itemInserts === options.failItemInsert) {
          throw new Error("insert failed password=secret");
        }
      }
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Client;
  return { client, calls, get itemInserts() { return itemInserts; } };
}

const input = {
  customerEmail: "orders@cedar.example",
  orderDate: "2025-12-23",
  items: [
    { productName: "Notebook", quantity: 2 },
    { productName: "Pen", quantity: 5 },
  ],
};
const products = [
  { product_name: "Notebook", current_unit_price: "4.50" },
  { product_name: "Pen", current_unit_price: "1.80" },
];

test("create_order input is strict and validates dates, quantities and forbidden fields", () => {
  expect(createOrderInputSchema.safeParse(input).success).toBe(true);
  expect(createOrderInputSchema.safeParse({ ...input, orderDate: "2025-02-31" }).success).toBe(false);
  expect(createOrderInputSchema.safeParse({ ...input, items: [] }).success).toBe(false);
  expect(createOrderInputSchema.safeParse({ ...input, items: [{ productName: "Pen", quantity: 0 }] }).success).toBe(false);
  expect(createOrderInputSchema.safeParse({ ...input, org_id: "other" }).success).toBe(false);
  expect(createOrderInputSchema.safeParse({ ...input, sql: "SELECT 1" }).success).toBe(false);
});

test("a valid order commits and copies the catalog price into each item", async () => {
  const { client, calls } = fakeClient({ products });
  const result = await createOrder(client, "demo-stockroom", input);
  expect(result.orderId.startsWith("ORD-")).toBe(true);
  expect(result.itemCount).toBe(2);
  expect(result.total).toBe(18);
  expect(calls.filter((call) => call.sql.startsWith("SELECT product_name")).length).toBe(1);
  const itemCalls = calls.filter((call) => call.sql.startsWith("INSERT INTO order_items"));
  expect(itemCalls).toHaveLength(2);
  expect(itemCalls[0]!.params[3]).toBe(4.5);
  expect(itemCalls[1]!.params[3]).toBe(1.8);
  expect(itemCalls.every((call) => call.params[0] === "demo-stockroom")).toBe(true);
});

test("unknown customer rolls back and never writes an order", async () => {
  const { client, calls } = fakeClient({ customerExists: false, products });
  await expect(createOrder(client, "demo-stockroom", input)).rejects.toThrow(OrderValidationError);
  expect(calls.some((call) => call.sql.startsWith("INSERT INTO orders"))).toBe(false);
});

test("unknown product rolls back and never writes an order", async () => {
  const { client, calls } = fakeClient({ products: products.slice(0, 1) });
  await expect(createOrder(client, "demo-stockroom", input)).rejects.toThrow(/products do not exist/);
  expect(calls.some((call) => call.sql.startsWith("INSERT INTO orders"))).toBe(false);
});

test("duplicate products are rejected before any database work", async () => {
  const { client, calls } = fakeClient({ products });
  const duplicate = { ...input, items: [input.items[0]!, input.items[0]!] };
  await expect(createOrder(client, "demo-stockroom", duplicate)).rejects.toThrow(OrderValidationError);
  expect(calls).toHaveLength(0);
});

test("a failed item insert rolls back the whole order and hides database details", async () => {
  const { client, calls } = fakeClient({ products, failItemInsert: 2 });
  await expect(createOrder(client, "demo-stockroom", input)).rejects.toThrow(/unavailable/);
  expect(calls.some((call) => call.sql.startsWith("INSERT INTO orders"))).toBe(true);
  expect(calls.some((call) => call.sql.startsWith("INSERT INTO order_items"))).toBe(true);
});

let token = "";

beforeAll(async () => {
  token = await issueAccessToken(["mcp:read", "mcp:write"]);
});

test("tools/list exposes create_order as a non-read-only tool", async () => {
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
  const tool = (body.result?.tools ?? []).find((item) => item.name === "create_order");
  expect(tool).toBeDefined();
  expect(tool?.annotations?.readOnlyHint).toBe(false);
});
