import { env } from "cloudflare:workers";
import type { AuthInfo, McpServer } from "@modelcontextprotocol/server";
import type { Client } from "pg";
import type { VerifiedIdentity } from "./identity";
import {
  answerQuestionInputSchema,
  compareDesignsInputSchema,
  describeSchemaInputSchema,
} from "./tool-inputs";
import {
  compareDesigns,
  QUESTION_DEFINITIONS,
  runBusinessQuestion,
} from "./business-queries";
import { describeSalesSchema } from "./schema-info";

type RequestContextLike = { http?: { authInfo?: AuthInfo } };
type GetIdentity = (ctx: RequestContextLike) => VerifiedIdentity;

const QUESTION_HELP = QUESTION_DEFINITIONS.map((q) => `${q.name}: ${q.measures}`).join("; ");

/**
 * Register the three read-only sales tools. `getIdentity` is the Step 04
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
      getIdentity(ctx); // authentication is required even though no data rows are read
      const result = await withSalesClient((client) => describeSalesSchema(client));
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
      const result = await withSalesClient((client) =>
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
      const result = await withSalesClient((client) =>
        compareDesigns(client, identity.orgId, question),
      );
      return {
        content: [{ type: "text", text: `${result.summary} ${result.differences[0]}` }],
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
async function withSalesClient<T>(run: (client: Client) => Promise<T>): Promise<T> {
  const { withClient } = await import("./db");
  return withClient(env as Env, run);
}
