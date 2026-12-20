/**
 * Show the query plan for the policy search at the current data size.
 * Run with: node --env-file=.dev.vars scripts/explain-search.mjs
 * A sequential scan on a small table is expected and fine; do not force an
 * index just to see it in the plan.
 */
import { Client } from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error("Set DATABASE_URL in .dev.vars (git-ignored). Nothing was changed.");
  process.exit(1);
}

const client = new Client({ connectionString: databaseUrl });
await client.connect();
try {
  const literal = `[${new Array(1024).fill(0).join(",")}]`;
  const result = await client.query(
    `EXPLAIN SELECT document_id, line, (embedding <=> $1::vector) AS distance
     FROM policy_passages WHERE org_id = $2
     ORDER BY embedding <=> $1::vector LIMIT 3`,
    [literal, process.env.POLICY_ORG_A?.trim() ?? "demo-company-a"],
  );
  for (const row of result.rows) console.log(row["QUERY PLAN"]);
} finally {
  await client.end().catch(() => undefined);
}
