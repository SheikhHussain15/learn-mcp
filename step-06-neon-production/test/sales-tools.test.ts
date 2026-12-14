/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import type { Client } from "pg";
import {
  answerQuestionInputSchema,
  compareDesignsInputSchema,
  describeSchemaInputSchema,
  QUESTION_NAMES,
} from "../src/tool-inputs";
import {
  compareDesigns,
  QUESTION_DEFINITIONS,
  queryShapeFor,
  rowsEqual,
  runBusinessQuestion,
} from "../src/business-queries";
import { describeSalesSchema } from "../src/schema-info";
import { issueAccessToken } from "./oauth-helper";

const APPROVED = [
  "total_revenue",
  "monthly_revenue",
  "top_products",
  "best_customers",
  "sales_by_category",
  "sales_by_city",
  "average_order_value",
  "total_orders",
  "units_sold",
  "repeat_customers",
];

type Captured = { sql: string; params: unknown[] };

/** A tiny stand-in for pg Client; no database connection is made. */
function fakeClient(
  rows: Array<Record<string, unknown>> = [],
  onQuery?: (sql: string) => Array<Record<string, unknown>>,
) {
  const calls: Captured[] = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params: params ?? [] });
      const result = onQuery ? { rows: onQuery(sql), rowCount: rows.length } : { rows, rowCount: rows.length };
      return result;
    },
  } as unknown as Client; // only .query is used by the code under test
  return { client, calls };
}

test("the ten approved questions are the only names", () => {
  expect([...QUESTION_NAMES]).toEqual(APPROVED);
  expect(QUESTION_DEFINITIONS.map((q) => q.name)).toEqual(APPROVED);
  expect(QUESTION_DEFINITIONS.every((q) => q.measures.length > 10)).toBe(true);
});

test("describe_schema input rejects any field", () => {
  expect(describeSchemaInputSchema.safeParse({}).success).toBe(true);
  expect(describeSchemaInputSchema.safeParse({ org_id: "other" }).success).toBe(false);
  expect(describeSchemaInputSchema.safeParse({ sql: "SELECT 1" }).success).toBe(false);
});

test("answer_business_question validates names, dates and forbidden fields", () => {
  expect(answerQuestionInputSchema.safeParse({ question: "total_revenue" }).success).toBe(true);
  expect(answerQuestionInputSchema.safeParse({ question: "not_a_question" }).success).toBe(false);
  expect(answerQuestionInputSchema.safeParse({ question: "total_revenue", org_id: "other" }).success).toBe(false);
  expect(answerQuestionInputSchema.safeParse({ question: "total_revenue", userId: "u" }).success).toBe(false);
  expect(answerQuestionInputSchema.safeParse({ question: "total_revenue", sql: "SELECT 1" }).success).toBe(false);
  expect(
    answerQuestionInputSchema.safeParse({ question: "monthly_revenue", from: "2025-01-01", to: "2025-03-01" }).success,
  ).toBe(true);
  expect(
    answerQuestionInputSchema.safeParse({ question: "total_revenue", from: "2025-01-01" }).success,
  ).toBe(false);
  expect(
    answerQuestionInputSchema.safeParse({ question: "monthly_revenue", from: "01/01/2025" }).success,
  ).toBe(false);
  expect(
    answerQuestionInputSchema.safeParse({ question: "monthly_revenue", from: "2025-03-01", to: "2025-01-01" }).success,
  ).toBe(false);
});

test("compare_designs accepts a question name and refuses SQL or org_id", () => {
  expect(compareDesignsInputSchema.safeParse({ question: "sales_by_city" }).success).toBe(true);
  expect(compareDesignsInputSchema.safeParse({ question: "sales_by_city", sql: "SELECT 1" }).success).toBe(false);
  expect(compareDesignsInputSchema.safeParse({ question: "sales_by_city", org_id: "other" }).success).toBe(false);
  expect(compareDesignsInputSchema.safeParse({ question: "bogus" }).success).toBe(false);
});

test("every question uses parameterized, org-scoped SQL", () => {
  for (const question of APPROVED as Array<(typeof QUESTION_NAMES)[number]>) {
    const shape = queryShapeFor(question);
    expect(shape.params[0]).toBe("test-org");
    expect(shape.sql).toContain("$1");
    expect(shape.flatSql).toContain("$1");
    expect(shape.sql).not.toContain("test-org");
    expect(shape.flatSql).not.toContain("test-org");
  }
});

test("answer_business_question passes the verified org id as the first parameter", async () => {
  for (const question of APPROVED as Array<(typeof QUESTION_NAMES)[number]>) {
    const { client, calls } = fakeClient([{ value: "1" }]);
    const result = await runBusinessQuestion(client, "org-verified", question);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.params[0]).toBe("org-verified");
    expect(result.question).toBe(question);
    expect(result.rows).toEqual([{ value: "1" }]);
    expect(result.summary).toContain("your company");
  }
});

test("monthly_revenue passes validated dates as parameters two and three", async () => {
  const { client, calls } = fakeClient([]);
  await runBusinessQuestion(client, "org-verified", "monthly_revenue", {
    from: "2025-01-01",
    to: "2025-04-01",
  });
  expect(calls[0]!.params).toEqual(["org-verified", "2025-01-01", "2025-04-01"]);
  expect(calls[0]!.sql).toContain("$2");
  expect(calls[0]!.sql).toContain("$3");
  expect(calls[0]!.sql).toContain("<= $3::date");
  expect(calls[0]!.sql).not.toContain("< $3::date");
});

test("calendar dates reject impossible days but accept leap days", () => {
  const withDate = (from: string) => answerQuestionInputSchema.safeParse({ question: "monthly_revenue", from }).success;
  expect(withDate("2024-02-29")).toBe(true);
  expect(withDate("2025-02-29")).toBe(false);
  expect(withDate("2025-02-31")).toBe(false);
  expect(withDate("2024-02-30")).toBe(false);
  expect(withDate("2025-04-31")).toBe(false);
  expect(withDate("2025-01-01")).toBe(true);
});

test("row comparison ignores key order, numeric formatting and row order", () => {
  expect(rowsEqual([{ revenue: "4.50", month: "2025-01" }], [{ month: "2025-01", revenue: 4.5 }])).toBe(true);
  expect(rowsEqual([{ a: "1" }, { b: "2" }], [{ b: "2" }, { a: "1" }])).toBe(true);
  expect(rowsEqual([{ a: "1" }], [{ a: "2" }])).toBe(false);
  expect(rowsEqual([{ a: "1" }], [{ a: "1" }, { a: "2" }])).toBe(false);
});

test("database errors are safe and never include driver details", async () => {
  const client = {
    query: async () => {
      throw new Error("password=secret host=private.example");
    },
  } as unknown as Client;
  await expect(runBusinessQuestion(client, "org-verified", "total_revenue")).rejects.toThrow(/unavailable/);
  await expect(runBusinessQuestion(client, "org-verified", "total_revenue")).rejects.not.toThrow(/secret|private\.example/);
});

test("compare_designs runs both fixed queries with the same verified org id", async () => {
  const { client, calls } = fakeClient([{ category: "Stationery", revenue: "1" }], (sql) =>
    sql.includes("flat_sales") ? [{ category: "Stationery", revenue: "2" }] : [{ category: "Stationery", revenue: "1" }],
  );
  const result = await compareDesigns(client, "org-verified", "sales_by_category");
  expect(calls).toHaveLength(2);
  expect(calls.every((call) => call.params[0] === "org-verified")).toBe(true);
  expect(calls.some((call) => call.sql.includes("staging.flat_sales"))).toBe(true);
  expect(result.normalized).toEqual([{ category: "Stationery", revenue: "1" }]);
  expect(result.flat).toEqual([{ category: "Stationery", revenue: "2" }]);
  expect(result.differences.length).toBeGreaterThan(0);
  expect(result.notes.length).toBeGreaterThan(0);
  expect(result.notes).not.toContain("Cedar Retail");
  expect(result.notes).not.toContain("Notebook, Pen");
});

test("equal comparison results say both designs agree", async () => {
  const { client } = fakeClient([{ value: "10" }]);
  const result = await compareDesigns(client, "org-verified", "total_revenue");
  expect(result.differences[0]).toContain("same rows");
  expect(result.notes).toContain("no difference to explain");
});

test("comparison explanations use only evidence supported by the question", async () => {
  const cityClient = fakeClient([{ city: "Denver", revenue: "5" }], (sql) =>
    sql.includes("flat_sales")
      ? [{ city: "Austin", revenue: "3" }, { city: "Denver", revenue: "2" }]
      : [{ city: "Denver", revenue: "5" }],
  );
  const cityResult = await compareDesigns(cityClient.client, "org-verified", "sales_by_city");
  expect(cityResult.notes).toContain("repeats each customer's city");
  expect(cityResult.notes).not.toContain("Cedar Retail");

  const productClient = fakeClient([{ product_name: "Notebook", revenue: "5" }], (sql) =>
    sql.includes("flat_sales")
      ? [{ product_name: "Notebook, Pen", revenue: "5" }]
      : [{ product_name: "Notebook", revenue: "5" }],
  );
  const productResult = await compareDesigns(productClient.client, "org-verified", "top_products");
  expect(productResult.notes).toContain("several products in one cell");

  const revenueClient = fakeClient([{ value: "9" }], (sql) =>
    sql.includes("flat_sales") ? [{ value: "8" }] : [{ value: "9" }],
  );
  const revenueResult = await compareDesigns(revenueClient.client, "org-verified", "total_revenue");
  expect(revenueResult.notes).not.toContain("Cedar Retail");
  expect(revenueResult.notes).not.toContain("Notebook, Pen");
});

test("describe_schema returns shape only, with no sample rows", async () => {
  const { client } = fakeClient([], (sql) =>
    sql.includes("key_column_usage")
      ? [
          {
            table_name: "order_items",
            constraint_type: "PRIMARY KEY",
            constraint_name: "order_items_pkey",
            columns: "org_id, order_id, product_name",
          },
        ]
      : [
          {
            table_name: "customers",
            column_name: "email",
            data_type: "text",
            is_nullable: "NO",
          },
        ],
  );
  const result = await describeSalesSchema(client);
  expect(result.tables.map((t) => t.name)).toEqual([
    "customers",
    "categories",
    "products",
    "orders",
    "order_items",
  ]);
  expect(result.tables[0]!.columns).toEqual([{ name: "email", type: "text", nullable: false }]);
  expect(result.keys).toHaveLength(1);
  expect(result.relationships.length).toBeGreaterThan(0);
});

let token = "";

beforeAll(async () => {
  token = await issueAccessToken(["mcp:read"]);
});

test("tools/list exposes the three read-only sales tools", async () => {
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
  for (const name of ["describe_schema", "answer_business_question", "compare_designs"]) {
    const tool = tools.find((t) => t.name === name);
    expect(tool).toBeDefined();
    expect(tool?.annotations?.readOnlyHint).toBe(true);
  }
});
