import { env } from "cloudflare:workers";
import type { AuthInfo, McpServer } from "@modelcontextprotocol/server";
import type { Client } from "pg";
import type { Embedder, AiLike } from "./embeddings";
import { embedderFor } from "./embeddings";
import {
  acceptedPassages,
  MAX_RULES_PER_DOCUMENT,
  replacePolicyDocument,
  runPolicySearch,
  runProductSearch,
  splitPolicyRules,
} from "./semantic-search";
import { isAdmin } from "./roles";
import type { TenantContext } from "./tenant";
import type { RouterEnv } from "./tenant-router";
import {
  addPolicyDocumentInputSchema,
  addPolicyDocumentResultSchema,
  findProductsInputSchema,
  policySearchResultSchema,
  productSearchResultSchema,
  searchSalesPolicyInputSchema,
} from "./tool-inputs";

type RequestContextLike = { http?: { authInfo?: AuthInfo } };
type GetTenant = (ctx: RequestContextLike) => TenantContext;

/** The provider binding is a string at runtime; the cast keeps generated literal types harmless. */
function embedderForRequest(): Embedder {
  const workerEnv = env as Env & {
    AI?: AiLike;
    EMBEDDING_PROVIDER?: string;
  };
  return embedderFor(
    workerEnv.EMBEDDING_PROVIDER as string | undefined,
    workerEnv.AI as AiLike | undefined,
  );
}

async function withData<T>(
  tenant: TenantContext,
  run: (client: Client) => Promise<T>,
): Promise<T> {
  const { withTenantClient } = await import("./tenant-router");
  return withTenantClient(env as RouterEnv, tenant, run);
}

/**
 * Search by meaning over the signed-in company's policies. The company is read
 * from the verified token by getTenant; it is never an input to either tool.
 */
export function registerSemanticTools(server: McpServer, getTenant: GetTenant): void {
  server.registerTool(
    "search_sales_policy",
    {
      description:
        "Search your company's sales policies by meaning and cite the source. Use this for questions in the user's own words about discounts, returns or credit terms. Returns up to three passages with their document, line and similarity, or an abstention when nothing is close enough. Always cite the document and line of any passage you use. If the tool abstains, say plainly that your company's policies do not cover the question; never answer from general knowledge.",
      inputSchema: searchSalesPolicyInputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ question }, ctx) => {
      const tenant = getTenant(ctx);
      const [embedding] = await embedderForRequest()([question]);
      const hits = await withData(tenant, (client) =>
        runPolicySearch(client, tenant.orgId, embedding),
      );

      // Smaller cosine distance means closer meaning, so distance <= threshold
      // is the same as similarity >= 1 - threshold.
      const accepted = acceptedPassages(hits);
      const result = accepted.length
        ? {
            question,
            abstained: false,
            message: `Found ${accepted.length} relevant passage(s). Cite the document and line of each one you use.`,
            passages: accepted,
          }
        : {
            question,
            abstained: true,
            message:
              "No passage in your company's policies is close enough to this question. Say that your company's policies do not cover it; do not answer from general knowledge.",
            passages: [],
          };

      // The passages must be in the TEXT result, not only in structuredContent:
      // some clients do not surface structured fields to the model. Without
      // this, the model sees "found 2 passages" but has nothing it can quote.
      const text = accepted.length
        ? [
            result.message,
            ...accepted.map(
              (passage) =>
                `[${passage.documentId} line ${passage.line}; similarity ${passage.similarity}] ${passage.content}`,
            ),
          ].join("\n")
        : result.message;
      return {
        content: [{ type: "text" as const, text }],
        structuredContent: policySearchResultSchema.parse(result),
      };
    },
  );

  server.registerTool(
    "find_products",
    {
      description:
        "Find products in your company's catalog by meaning, for example 'something for keeping vaccines cold'. Use the results only as stock you can actually sell: name a product by its exact name and do not invent products that are not returned. The company comes from the signed-in token, never from an argument.",
      inputSchema: findProductsInputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ query, limit }, ctx) => {
      const tenant = getTenant(ctx);
      const [embedding] = await embedderForRequest()([query]);
      const products = await withData(tenant, (client) =>
        runProductSearch(client, tenant.orgId, embedding, limit),
      );
      const result = {
        query,
        products,
      };
      return {
        content: [
          {
            type: "text" as const,
            text: products.length
              ? [
                  `Found ${products.length} product(s) in your company's catalog. Use only these exact names.`,
                  ...products.map(
                    (product) =>
                      `- ${product.productName} (similarity ${product.similarity}): ${product.description ?? "no description"}`,
                  ),
                ].join("\n")
              : "No product in your company's catalog is close enough to this description.",
          },
        ],
        structuredContent: productSearchResultSchema.parse(result),
      };
    },
  );

  server.registerTool(
    "add_policy_document",
    {
      description:
        "Admin only. Add or replace one of your company's sales policy documents. Supply a short document id (for example discounts.md) and the document text as numbered rules, one rule per line. Each rule becomes its own searchable passage with its line number. The old version of this document is replaced in one transaction. Documents over 20,000 characters or 100 rules are refused. The company comes from the signed-in token, never from an argument.",
      inputSchema: addPolicyDocumentInputSchema,
      // Replacing a document discards its previous passages, so this is a
      // destructive write, but repeating the same call leaves the same state.
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
      },
    },
    async ({ documentId, content }, ctx) => {
      const tenant = getTenant(ctx);
      if (!isAdmin(tenant.role)) {
        return {
          content: [{ type: "text" as const, text: "403 Forbidden: only company admins may add policy documents." }],
          isError: true,
        };
      }

      const rules = splitPolicyRules(content);
      if (rules.length === 0 || rules.length > MAX_RULES_PER_DOCUMENT) {
        return {
          content: [
            {
              type: "text" as const,
              text: `The document must contain between 1 and ${MAX_RULES_PER_DOCUMENT} rules, one per line. Nothing was changed.`,
            },
          ],
          isError: true,
        };
      }

      const embeddings = await embedderForRequest()(rules);
      const passageCount = await withData(tenant, (client) =>
        replacePolicyDocument(
          client,
          tenant.orgId,
          documentId,
          rules.map((rule, index) => ({
            line: index + 1,
            content: rule,
            embedding: embeddings[index]!,
          })),
        ),
      );
      const result = { documentId, passageCount, replaced: true };
      return {
        content: [
          {
            type: "text" as const,
            text: `Stored ${passageCount} rule passage(s) for document ${documentId} in your company's policies.`,
          },
        ],
        structuredContent: addPolicyDocumentResultSchema.parse(result),
      };
    },
  );
}
