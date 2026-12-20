/**
 * Load sample policies and product descriptions into Neon with real Workers AI
 * embeddings. Run with: npm run embed
 *
 * This runs on YOUR machine, not in the Worker. Its token is named
 * WORKERS_AI_API_TOKEN on purpose: a CLOUDFLARE_API_TOKEN would also be picked
 * up by `cf` for deploys. Keep the token in .dev.vars (git-ignored) and never in
 * source control or in a chat.
 *
 * Company A goes to the shared Neon branch, company B to the dedicated
 * enterprise branch, because the tenant router sends each tier to its own
 * database. A company must never be searchable from the wrong branch.
 */
import { Client } from "pg";
import { samplePolicies } from "./sample-policies.mjs";

const MODEL = "@cf/baai/bge-m3";
const DIMENSIONS = 1024;
const AI_ENDPOINT = `https://api.cloudflare.com/client/v4/accounts`;

const token = process.env.WORKERS_AI_API_TOKEN?.trim();
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
const sharedUrl = process.env.DATABASE_URL_SHARED?.trim();
const enterpriseUrl = process.env.DATABASE_URL_ENTERPRISE?.trim();
const orgA = process.env.POLICY_ORG_A?.trim();
const orgB = process.env.POLICY_ORG_B?.trim();

const missing = [
  !token && "WORKERS_AI_API_TOKEN",
  !accountId && "CLOUDFLARE_ACCOUNT_ID",
  !sharedUrl && "DATABASE_URL_SHARED",
  !enterpriseUrl && "DATABASE_URL_ENTERPRISE",
  !orgA && "POLICY_ORG_A",
  !orgB && "POLICY_ORG_B",
].filter(Boolean);
if (missing.length > 0) {
  console.error(
    `Missing git-ignored values in .dev.vars / .env: ${missing.join(", ")}. Nothing was changed.`,
  );
  process.exit(1);
}

function vectorLiteral(vector) {
  if (!Array.isArray(vector) || vector.length !== DIMENSIONS) {
    throw new Error(`Expected ${DIMENSIONS} numbers, received ${Array.isArray(vector) ? vector.length : "none"}.`);
  }
  return `[${vector.join(",")}]`;
}

async function embed(texts) {
  if (texts.length === 0) return [];
  const response = await fetch(`${AI_ENDPOINT}/${accountId}/ai/run/${MODEL}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text: texts }),
  });
  if (!response.ok) {
    // Never print headers or the token; only the HTTP status is safe here.
    throw new Error(`Workers AI request failed with HTTP ${response.status}.`);
  }
  const payload = await response.json();
  if (payload.success === false) {
    throw new Error("Workers AI rejected the embedding request. Check the model name and account.");
  }
  const data = payload?.result?.data;
  if (!Array.isArray(data) || data.length !== texts.length) {
    throw new Error(`Workers AI returned ${data?.length ?? "no"} embeddings for ${texts.length} text(s).`);
  }
  return data.map(vectorLiteral);
}

const clients = {
  [orgA]: new Client({ connectionString: sharedUrl }),
  [orgB]: new Client({ connectionString: enterpriseUrl }),
};
for (const client of Object.values(clients)) await client.connect();
try {
  let documentCount = 0;
  let passageCount = 0;

  for (const policy of samplePolicies()) {
    const client = clients[policy.orgId];
    if (!client) throw new Error(`No database configured for company ${policy.orgId}.`);

    for (const document of policy.documents) {
      await client.query(
        "INSERT INTO policy_documents (org_id, document_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [policy.orgId, document.documentId],
      );
      // Replace this document's previous version, not every document of the
      // company, so other documents stay available while one is updated.
      await client.query(
        "DELETE FROM policy_passages WHERE org_id = $1 AND document_id = $2",
        [policy.orgId, document.documentId],
      );
      const embeddings = await embed(document.rules);
      for (let index = 0; index < document.rules.length; index += 1) {
        await client.query(
          `INSERT INTO policy_passages (org_id, document_id, line, content, embedding)
           VALUES ($1, $2, $3, $4, $5::vector)`,
          [policy.orgId, document.documentId, index + 1, document.rules[index], embeddings[index]],
        );
        passageCount += 1;
      }
      documentCount += 1;
    }

    // Product descriptions use the SAME model, otherwise their vectors would
    // not be comparable with a question's vector.
    const products = await client.query(
      `SELECT product_name, description FROM products
       WHERE org_id = $1 AND description IS NOT NULL AND description_embedding IS NULL`,
      [policy.orgId],
    );
    if (products.rowCount > 0) {
      const embeddings = await embed(products.rows.map((row) => row.description));
      for (let index = 0; index < products.rows.length; index += 1) {
        await client.query(
          `UPDATE products SET description_embedding = $3::vector
           WHERE org_id = $1 AND product_name = $2`,
          [policy.orgId, products.rows[index].product_name, embeddings[index]],
        );
      }
    }
  }

  console.log(`Loaded ${documentCount} documents and ${passageCount} passages with ${DIMENSIONS}-number embeddings.`);
} finally {
  for (const client of Object.values(clients)) await client.end().catch(() => undefined);
}
