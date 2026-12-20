/// <reference types="@cloudflare/vitest-plugin/types" />

import { expect, test } from "vitest";
import type { Client } from "pg";
import { forTenant } from "../src/tenant";
import { queryShapeFor } from "../src/business-queries";
import { QUESTION_NAMES } from "../src/tool-inputs";
import { listOrdersQuery, salesSummaryQuery } from "../src/production-queries";
import {
  CUSTOMER_QUERY,
  PRODUCTS_QUERY,
  ORDER_INSERT,
  ITEM_INSERT,
} from "../src/create-order";

function fakeClient(fail = false) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params: params ?? [] });
      if (fail && sql.startsWith("SELECT 1 FROM business")) throw new Error("boom");
      return { rows: [{ ok: true }], rowCount: 1 };
    },
  } as unknown as Client;
  return { client, calls };
}

test("forTenant sets the company inside a transaction and commits", async () => {
  const { client, calls } = fakeClient();
  const value = await forTenant(client, "demo-stockroom", async () => {
    await client.query("SELECT 1 FROM business");
    return 42;
  });
  expect(value).toBe(42);
  expect(calls[0]!.sql).toBe("BEGIN");
  expect(calls[1]!.sql).toBe("SELECT set_config('app.tenant_id', $1, true)");
  expect(calls[1]!.params).toEqual(["demo-stockroom"]);
  expect(calls.at(-1)!.sql).toBe("COMMIT");
});

test("forTenant rolls back when the operation fails", async () => {
  const { client, calls } = fakeClient(true);
  await expect(
    forTenant(client, "demo-stockroom", async () => {
      await client.query("SELECT 1 FROM business");
    }),
  ).rejects.toThrow(/boom/);
  expect(calls.at(-1)!.sql).toBe("ROLLBACK");
});

// Query-level check: every business SELECT is Company-scoped with a parameter.
export function hasTenantFilter(sql: string): boolean {
  return /(?:o\.)?org_id\s*=\s*\$1/.test(sql);
}

test("every fixed business SELECT filters by the verified company", () => {
  const selects = [
    ...QUESTION_NAMES.map((name) => queryShapeFor(name).sql),
    listOrdersQuery(),
    salesSummaryQuery("month"),
    salesSummaryQuery("product"),
    salesSummaryQuery("customer"),
    CUSTOMER_QUERY,
    PRODUCTS_QUERY,
  ];
  for (const sql of selects) {
    expect(hasTenantFilter(sql)).toBe(true);
  }
});

test("every write includes org_id in its columns", () => {
  expect(ORDER_INSERT).toContain("org_id");
  expect(ITEM_INSERT).toContain("org_id");
});

// Planted bug 3: a query without the company filter is caught only by this
// query-level check, not by a data matrix (RLS would still hide other rows).
test("query-level check catches a missing org_id filter", () => {
  expect(hasTenantFilter("SELECT * FROM orders WHERE order_date >= $2")).toBe(false);
});

// Planted bug 1: a policy whose WITH CHECK is true is unsafe.
test("policy check catches an unconditional WITH CHECK", () => {
  const check = (sql: string) => !/WITH\s+CHECK\s*\(\s*true\s*\)/i.test(sql);
  expect(check("USING (org_id = current_setting('app.tenant_id', true)) WITH CHECK (true)")).toBe(false);
  expect(
    check(
      "USING (org_id = current_setting('app.tenant_id', true)) WITH CHECK (org_id = current_setting('app.tenant_id', true))",
    ),
  ).toBe(true);
});
