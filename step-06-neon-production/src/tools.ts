import { env } from "cloudflare:workers";
import type { AuthInfo, McpServer } from "@modelcontextprotocol/server";
import type { Client } from "pg";
import type { DbEnv } from "./db";
import type { VerifiedIdentity } from "./identity";
import {
  answerQuestionInputSchema,
  compareDesignsInputSchema,
  createOrderInputSchema,
  describeSchemaInputSchema,
  getSalesSummaryInputSchema,
  listOrdersInputSchema,
} from "./tool-inputs";
import {
  compareDesigns,
  QUESTION_DEFINITIONS,
  runBusinessQuestion,
} from "./business-queries";
import { createOrder } from "./create-order";
import { runListOrders, runSalesSummary } from "./production-queries";
import { describeSalesSchema } from "./schema-info";
import { forTenant } from "./tenant";

type RequestContextLike = { http?: { authInfo?: AuthInfo } };
type GetIdentity = (ctx: RequestContextLike) => VerifiedIdentity;

const QUESTION_HELP = QUESTION_DEFINITIONS.map((q) => `${q.name}: ${q.measures}`).join("; ");

/**
 * Register the five read-only sales tools. `getIdentity` is the Step 04
 * helper that reads the company from the verified access token; none of these
 * tools accepts a company ID, a user ID or SQL text.
 */
export function registerSalesTools(server: McpServer, getIdentity: GetIdentity): void {
  server.registerTool(
    "describe_schema",
    {
      description:
        "Use this first when asked how the sales database is designed. Returns the five normalized tables, their columns, primary keys, foreign keys and relationships. It never returns customer records or business values.",
      inputSchema: describeSchemaInputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (_args, ctx) => {
      const identity = getIdentity(ctx); // authentication is required even though no data rows are read
      const result = await withSalesClient(identity.orgId, (client) => describeSalesSchema(client));
      return {
        content: [{ type: "text", text: result.summary }],
        structuredContent: result,
      };
    },
  );

  server.registerTool(
    "answer_business_question",
    {
      description: `Use this to answer a sales question with a fixed, reviewed query. Choose exactly one question name: ${QUESTION_HELP}. Date filters from and to (YYYY-MM-DD) are only valid for monthly_revenue; both dates are inclusive, so to=2025-12-31 includes the whole last day. The company comes from the signed-in token, never from an argument.`,
      inputSchema: answerQuestionInputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ question, from, to }, ctx) => {
      const identity = getIdentity(ctx);
      const result = await withSalesClient(identity.orgId, (client) =>
        runBusinessQuestion(client, identity.orgId, question, { from, to }),
      );
      return {
        content: [{ type: "text", text: result.summary }],
        structuredContent: result,
      };
    },
  );

  server.registerTool(
    "compare_designs",
    {
      description: `Use this when asked to compare the old messy spreadsheet with the normalized design. Choose exactly one question name from: ${QUESTION_NAMES_FOR_HELP}. It runs fixed queries on both designs for your company and explains the differences caused by the flat data.`,
      inputSchema: compareDesignsInputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ question }, ctx) => {
      const identity = getIdentity(ctx);
      const result = await withSalesClient(identity.orgId, (client) =>
        compareDesigns(client, identity.orgId, question),
      );
      return {
        content: [{ type: "text", text: `${result.summary} ${result.differences[0]}` }],
        structuredContent: result,
      };
    },
  );

  server.registerTool(
    "list_orders",
    {
      description:
        "List your company's orders one page at a time. Filter by date range, customer email or product name. Returns a limited page plus a cursor for the next page; pass that cursor back to continue. The company comes from the signed-in token, never from an argument.",
      inputSchema: listOrdersInputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ from, to, customerEmail, productName, limit, cursor }, ctx) => {
      const identity = getIdentity(ctx);
      const result = await withSalesClient(identity.orgId, (client) =>
        runListOrders(client, identity.orgId, { from, to, customerEmail, productName, limit, cursor }),
      );
      return {
        content: [{ type: "text", text: result.summary }],
        structuredContent: result,
      };
    },
  );

  server.registerTool(
    "get_sales_summary",
    {
      description:
        "Return compact sales totals for your company grouped by month, product or customer. Optional inclusive date filters. Results are limited to 20 rows so they fit the model's context; no customer records are returned.",
      inputSchema: getSalesSummaryInputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ group, from, to }, ctx) => {
      const identity = getIdentity(ctx);
      const result = await withSalesClient(identity.orgId, (client) =>
        runSalesSummary(client, identity.orgId, { group, from, to }),
      );
      return {
        content: [{ type: "text", text: result.summary }],
        structuredContent: result,
      };
    },
  );

  server.registerTool(
    "create_order",
    {
      description:
        "Create an order for your company. Supply a customer email, an order date and at least one product with a positive quantity. The order and all items are saved together in one transaction; prices are taken from the current catalog, never from the arguments. The company comes from the signed-in token, never from an argument.",
      inputSchema: createOrderInputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ customerEmail, orderDate, items }, ctx) => {
      const identity = getIdentity(ctx);
      const result = await withSalesClient(identity.orgId, (client) =>
        createOrder(client, identity.orgId, { customerEmail, orderDate, items }),
      );
      return {
        content: [{ type: "text", text: result.summary }],
        structuredContent: result,
      };
    },
  );
}

const QUESTION_NAMES_FOR_HELP = QUESTION_DEFINITIONS.map((q) => q.name).join(", ");

/**
 * db.ts imports pg, which the Workers test runtime cannot load while it
 * collects modules. Loading it inside a tool call keeps tools/list testable
 * without opening a database connection. In production it loads on first use.
 */
async function withSalesClient<T>(
  orgId: string,
  run: (client: Client) => Promise<T>,
): Promise<T> {
  const { withClient } = await import("./db");
  return withClient(env as DbEnv, (client) => forTenant(client, orgId, run));
}
