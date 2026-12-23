import type { Client } from "pg";

/**
 * The largest cosine distance we still accept. Smaller means closer in meaning.
 * Tuned with evals/retrieval.json in Task 7; keep it in one place so the tools
 * and the evaluation use the same rule.
 */
export const MAX_COSINE_DISTANCE = 0.35;
export const MAX_PASSAGES = 3;
export const MAX_RULES_PER_DOCUMENT = 100;

export type PassageHit = {
  documentId: string;
  line: number;
  content: string;
  similarity: number;
};

export type ProductHit = {
  productName: string;
  description: string | null;
  similarity: number;
};

/** The abstention rule lives here so the tool and the evaluation share it. */
export function acceptedPassages(hits: PassageHit[]): PassageHit[] {
  return hits.filter((hit) => hit.similarity >= 1 - MAX_COSINE_DISTANCE);
}

function similarityOf(distance: unknown): number {
  const value = Number(distance);
  if (!Number.isFinite(value)) return 0;
  return Math.round((1 - value) * 10000) / 10000;
}

/**
 * $1 is the question's embedding, $2 is the verified company. RLS also guards
 * the table; the explicit filter is defence in depth and makes the rule visible.
 */
export function searchPolicyQuery(): string {
  return `SELECT document_id, line, content, (embedding <=> $1::vector) AS distance
          FROM policy_passages
          WHERE org_id = $2
          ORDER BY embedding <=> $1::vector
          LIMIT $3`;
}

export async function runPolicySearch(
  client: Client,
  orgId: string,
  embedding: number[],
): Promise<PassageHit[]> {
  const literal = `[${embedding.join(",")}]`;
  const result = await client.query(searchPolicyQuery(), [literal, orgId, MAX_PASSAGES]);
  return result.rows.map((row) => ({
    documentId: String(row.document_id),
    line: Number(row.line),
    content: String(row.content),
    similarity: similarityOf(row.distance),
  }));
}

/** Product descriptions are embedded with the same model as policy passages. */
export function findProductsQuery(): string {
  return `SELECT product_name, description, (description_embedding <=> $1::vector) AS distance
          FROM products
          WHERE org_id = $2 AND description_embedding IS NOT NULL
          ORDER BY description_embedding <=> $1::vector
          LIMIT $3`;
}

export async function runProductSearch(
  client: Client,
  orgId: string,
  embedding: number[],
  limit: number,
): Promise<ProductHit[]> {
  const literal = `[${embedding.join(",")}]`;
  const result = await client.query(findProductsQuery(), [literal, orgId, limit]);
  return result.rows.map((row) => ({
    productName: String(row.product_name),
    description: row.description === null ? null : String(row.description),
    similarity: similarityOf(row.distance),
  }));
}

/**
 * One rule per passage, with its line number in the submitted document. A
 * numbered list like "1. ..." keeps its number but is not stored twice.
 */
export function splitPolicyRules(content: string): string[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\d+[.)]\s*/, "").trim())
    .filter((line) => line.length > 0);
}

export type PassageToStore = {
  line: number;
  content: string;
  embedding: number[];
};

/**
 * Replace one document's passages for one company. The caller already runs
 * inside forTenant, so the delete and all inserts share one transaction.
 */
export async function replacePolicyDocument(
  client: Client,
  orgId: string,
  documentId: string,
  passages: PassageToStore[],
): Promise<number> {
  await client.query(
    "INSERT INTO policy_documents (org_id, document_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [orgId, documentId],
  );
  await client.query(
    "DELETE FROM policy_passages WHERE org_id = $1 AND document_id = $2",
    [orgId, documentId],
  );
  for (const passage of passages) {
    const literal = `[${passage.embedding.join(",")}]`;
    await client.query(
      `INSERT INTO policy_passages (org_id, document_id, line, content, embedding)
       VALUES ($1, $2, $3, $4, $5::vector)`,
      [orgId, documentId, passage.line, passage.content, literal],
    );
  }
  return passages.length;
}
