/**
 * Fixed retrieval question set. Reports found-in-top-three and correct
 * abstentions, then fails if either number drops below evals/baseline.json.
 *
 *   npm run eval:retrieval                    # measured run, real bge-m3 + Neon
 *   npm run eval:retrieval (EMBEDDING_PROVIDER=test)  # CI, fully offline
 *   npm run eval:product-codes                # try word search beside meaning
 *
 * Both sides must use the SAME embedder. In test mode there is no database:
 * the sample passages are embedded offline with the deterministic embedder too,
 * so CI needs no Workers AI token and no Neon connection. The measured run uses
 * bge-m3 and reads the real passages from each company's Neon branch.
 *
 * The threshold here comes from evals/baseline.json; keep it equal to
 * MAX_COSINE_DISTANCE in src/semantic-search.ts.
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { samplePolicies } from "./sample-policies.mjs";

function loadLocalEnv() {
  for (const name of [".env", ".dev.vars"]) {
    const file = path.join(process.cwd(), name);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2];
    }
  }
}
loadLocalEnv();

const root = process.cwd();
const baseline = JSON.parse(readFileSync(path.join(root, "evals", "baseline.json"), "utf8"));
const questionsFile = JSON.parse(readFileSync(path.join(root, "evals", "retrieval.json"), "utf8"));
const MAX_DISTANCE = baseline.maxCosineDistance;
const provider = process.env.EMBEDDING_PROVIDER ?? "workers-ai";

const orgByCompany = {
  A: process.env.POLICY_ORG_A?.trim(),
  B: process.env.POLICY_ORG_B?.trim(),
};
const missing = [
  !orgByCompany.A ? "POLICY_ORG_A" : null,
  !orgByCompany.B ? "POLICY_ORG_B" : null,
].filter(Boolean);
if (missing.length > 0) {
  console.error(`Missing values: ${missing.join(", ")}. Nothing was changed.`);
  process.exit(1);
}

// Same hash embedder as src/embeddings.ts, only for CI.
function deterministicVector(text) {
  const vector = new Array(1024).fill(0);
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  for (const word of words) {
    let hash = 2166136261;
    for (let index = 0; index < word.length; index += 1) {
      hash ^= word.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    vector[(hash >>> 0) % 1024] += (hash & 0x100) === 0 ? 1 : -1;
  }
  if (vector.filter((value) => value !== 0).length === 0) vector[0] = 1;
  const length = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return vector.map((value) => value / length);
}

async function embed(texts) {
  if (provider === "test") return texts.map(deterministicVector);
  if (provider !== "workers-ai") throw new Error(`Unknown embedding provider: ${provider}`);
  const token = process.env.WORKERS_AI_API_TOKEN?.trim();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (!token || !accountId) {
    throw new Error("The measured run needs WORKERS_AI_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in .dev.vars.");
  }
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/baai/bge-m3`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: texts }),
    },
  );
  if (!response.ok) throw new Error(`Workers AI request failed with HTTP ${response.status}.`);
  const payload = await response.json();
  const data = payload?.result?.data;
  if (!Array.isArray(data) || data.length !== texts.length) {
    throw new Error("Workers AI did not return one 1,024-number embedding per question.");
  }
  for (const vector of data) {
    if (!Array.isArray(vector) || vector.length !== 1024) {
      throw new Error("Workers AI returned an embedding with the wrong number of dimensions.");
    }
  }
  return data;
}

function cosineDistance(a, b) {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index += 1) {
    dot += a[index] * b[index];
    normA += a[index] * a[index];
    normB += b[index] * b[index];
  }
  return 1 - dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

// Offline retrieval: embed the sample rules with the same deterministic
// embedder that embedded the questions. No database, no network.
const offlinePolicies = provider === "test" ? samplePolicies() : [];
async function retrieveOffline(orgId, vector) {
  const policy = offlinePolicies.find((item) => item.orgId === orgId);
  if (!policy) throw new Error(`No offline sample policy for company ${orgId}.`);
  const hits = [];
  for (const document of policy.documents) {
    const vectors = await embed(document.rules);
    for (let index = 0; index < document.rules.length; index += 1) {
      hits.push({
        documentId: document.documentId,
        line: index + 1,
        distance: cosineDistance(vector, vectors[index]),
      });
    }
  }
  return hits.sort((a, b) => a.distance - b.distance).slice(0, 3);
}

const clients = {};
if (provider !== "test") {
  const sharedUrl = process.env.DATABASE_URL_SHARED?.trim() ?? process.env.DATABASE_URL?.trim();
  const enterpriseUrl = process.env.DATABASE_URL_ENTERPRISE?.trim() ?? sharedUrl;
  if (!sharedUrl || !enterpriseUrl) {
    console.error("Missing git-ignored values: DATABASE_URL_SHARED, DATABASE_URL_ENTERPRISE.");
    process.exit(1);
  }
  clients[orgByCompany.A] = new Client({ connectionString: sharedUrl });
  clients[orgByCompany.B] = new Client({ connectionString: enterpriseUrl });
  for (const client of Object.values(clients)) await client.connect();
}

async function retrieve(orgId, vector) {
  if (provider === "test") return retrieveOffline(orgId, vector);
  const result = await clients[orgId].query(
    `SELECT document_id, line, (embedding <=> $1::vector) AS distance
     FROM policy_passages WHERE org_id = $2
     ORDER BY embedding <=> $1::vector LIMIT 3`,
    [`[${vector.join(",")}]`, orgId],
  );
  return result.rows.map((row) => ({
    documentId: String(row.document_id),
    line: Number(row.line),
    distance: Number(row.distance),
  }));
}

try {
  if (process.argv.includes("--product-codes")) {
    if (provider === "test") {
      console.log("Offline test mode has no product catalog; product-code comparison needs the measured run.");
    } else {
      const codes = JSON.parse(readFileSync(path.join(root, "evals", "product-codes.json"), "utf8"));
      for (const company of ["A", "B"]) {
        for (const question of codes.questions) {
          const [vector] = await embed([question]);
          const semantic = await clients[orgByCompany[company]].query(
            `SELECT product_name FROM products WHERE org_id = $1 AND description_embedding IS NOT NULL
             ORDER BY description_embedding <=> $2::vector LIMIT 3`,
            [orgByCompany[company], `[${vector.join(",")}]`],
          );
          const words = await clients[orgByCompany[company]].query(
            "SELECT product_name FROM products WHERE org_id = $1 AND product_name ILIKE $2 LIMIT 3",
            [orgByCompany[company], `%${question.replace(/[^a-z0-9- ]/gi, "").split(" ")[0]}%`],
          );
          console.log(`${company} "${question}"`);
          console.log(`  meaning: ${semantic.rows.map((row) => row.product_name).join(", ") || "(none)"}`);
          console.log(`  words:   ${words.rows.map((row) => row.product_name).join(", ") || "(none)"}`);
        }
      }
    }
    console.log("Hybrid search is not added unless these results show a measured benefit.");
  } else {
    let found = 0;
    let abstained = 0;
    for (const item of questionsFile.questions) {
      const [vector] = await embed([item.question]);
      const hits = await retrieve(orgByCompany[item.company], vector);
      const accepted = hits.filter((hit) => hit.distance <= MAX_DISTANCE);
      if (item.expect.abstain === true) {
        if (accepted.length === 0) abstained += 1;
        else console.log(`MISS (should abstain) ${item.company}: ${item.question}`);
      } else if (
        hits.some(
          (hit) => hit.documentId === item.expect.documentId && hit.line === item.expect.line,
        )
      ) {
        found += 1;
      } else {
        console.log(`MISS (not in top three) ${item.company}: ${item.question}`);
      }
    }

    console.log(`Provider: ${provider}; threshold: distance <= ${MAX_DISTANCE}`);
    console.log(`Found in top three: ${found}/${baseline.foundInTopThree}`);
    console.log(`Correct abstentions: ${abstained}/${baseline.correctAbstentions}`);
    if (found < baseline.foundInTopThree || abstained < baseline.correctAbstentions) {
      console.error("Retrieval got worse. Do not merge this change.");
      process.exitCode = 1;
    }
  }
} finally {
  for (const client of Object.values(clients)) await client.end().catch(() => undefined);
}
