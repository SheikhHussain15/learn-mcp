/// <reference types="@cloudflare/vitest-plugin/types" />

import { expect, test } from "vitest";
import type { Client } from "pg";
import {
  acceptedPassages,
  findProductsQuery,
  MAX_COSINE_DISTANCE,
  runPolicySearch,
  searchPolicyQuery,
  type PassageHit,
} from "../src/semantic-search";
import {
  addPolicyDocumentInputSchema,
  findProductsInputSchema,
  searchSalesPolicyInputSchema,
} from "../src/tool-inputs";
import { isAdmin } from "../src/roles";
import { splitPolicyRules } from "../src/semantic-search";
import { registerSemanticTools } from "../src/semantic-tools";
import type { McpServer } from "@modelcontextprotocol/server";

const embedding = new Array<number>(1024).fill(0.1);

test("both semantic queries filter by the verified company", () => {
  expect(searchPolicyQuery()).toContain("org_id = $2");
  expect(searchPolicyQuery()).toContain("<=> $1::vector");
  expect(findProductsQuery()).toContain("org_id = $2");
});

test("tool inputs refuse a company or user id", () => {
  expect(
    searchSalesPolicyInputSchema.safeParse({ question: "what is the discount?", orgId: "company-b" }).success,
  ).toBe(false);
  expect(
    findProductsInputSchema.safeParse({ query: "cold storage", userId: "someone" }).success,
  ).toBe(false);
});

test("one company's search never returns another company's passage", async () => {
  const rows = [
    {
      org_id: "company-a",
      document_id: "discounts.md",
      line: 1,
      content: "Company A allows at most 5 percent.",
      distance: 0.1,
    },
    {
      org_id: "company-b",
      document_id: "discounts.md",
      line: 1,
      content: "Company B allows at most 20 percent.",
      distance: 0.05,
    },
  ];
  const client = {
    query: async (_sql: string, params: unknown[]) => ({
      rows: rows.filter((row) => row.org_id === params[1]),
    }),
  } as unknown as Client;

  const hits = await runPolicySearch(client, "company-a", embedding);
  expect(hits).toHaveLength(1);
  expect(hits[0]!.content).toContain("5 percent");
  expect(hits[0]!.content).not.toContain("20 percent");
});

test("below-threshold passages are rejected so the tool abstains", () => {
  const hits: PassageHit[] = [
    { documentId: "returns.md", line: 2, content: "close", similarity: 0.9 },
    { documentId: "returns.md", line: 3, content: "far", similarity: 1 - MAX_COSINE_DISTANCE - 0.01 },
  ];
  expect(acceptedPassages(hits).map((hit) => hit.content)).toEqual(["close"]);
});

test("one document rule becomes one passage with its line number", () => {
  expect(splitPolicyRules("1. First rule\n2) Second rule\n\nThird rule")).toEqual([
    "First rule",
    "Second rule",
    "Third rule",
  ]);
});

test("only owners and admins count as admins", () => {
  expect(isAdmin("owner")).toBe(true);
  expect(isAdmin("admin")).toBe(true);
  expect(isAdmin("member")).toBe(false);
});

test("oversized documents and company IDs are refused before any write", () => {
  expect(addPolicyDocumentInputSchema.safeParse({ documentId: "x.md", content: "x".repeat(20001) }).success).toBe(false);
  expect(addPolicyDocumentInputSchema.safeParse({ documentId: "x.md", content: "a rule", orgId: "company-b" }).success).toBe(false);
});

test("add_policy_document refuses an ordinary member", async () => {
  // The handler is stored on a minimal fake server so no MCP transport,
  // embedder or database is needed to check the authorization branch.
  const handlers = new Map<string, (args: unknown, ctx: unknown) => Promise<{ isError?: boolean }>>();
  const server = {
    registerTool(name: string, _config: unknown, handler: (args: unknown, ctx: unknown) => Promise<{ isError?: boolean }>) {
      handlers.set(name, handler);
    },
  } as unknown as McpServer;
  registerSemanticTools(server, () => ({ orgId: "company-a", userId: "u1", role: "member", tier: "shared" }));

  const result = await handlers.get("add_policy_document")!(
    { documentId: "discounts.md", content: "1. A rule" },
    {},
  );
  expect(result.isError).toBe(true);
});
