/**
 * Apply every numbered migration to the two branches of a fresh Step 09 Neon
 * project. Owner connection strings come from .env (node --env-file=.env),
 * never from Git or from the Worker. Prints hostnames only, never credentials.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");
const targets = [
  { name: "shared (step-09)", url: process.env.DATABASE_URL_SHARED },
  {
    name: "enterprise (step-09-enterprise)",
    url: process.env.DATABASE_URL_ENTERPRISE,
  },
];

const missing = targets.filter((target) => !target.url).map((target) => target.name);
if (missing.length > 0) {
  console.error(`Set owner connection strings for: ${missing.join(", ")} in .env.`);
  process.exit(1);
}

const migrations = readdirSync(MIGRATIONS_DIR)
  .filter((name) => /^\d+_.*\.sql$/.test(name))
  .sort();

for (const target of targets) {
  const host = new URL(target.url).hostname;
  console.log(`${target.name}: connecting to host ${host}`);
  const client = new Client({ connectionString: target.url });
  client.on("error", () => undefined); // never print driver details
  await client.connect();
  try {
    await client.query(
      "CREATE TABLE IF NOT EXISTS tenant_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())",
    );
    for (const name of migrations) {
      const recorded = await client.query(
        "SELECT 1 FROM tenant_migrations WHERE name = $1",
        [name],
      );
      if (recorded.rowCount > 0) continue;
      const sql = readFileSync(path.join(MIGRATIONS_DIR, name), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO tenant_migrations (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
        console.log(`${target.name}: applied ${name}`);
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        const code = error && typeof error === "object" && "code" in error ? error.code : "unknown";
        throw new Error(`${target.name}: migration ${name} failed (${code})`);
      }
    }
  } finally {
    await client.end().catch(() => undefined);
  }
}
console.log("All migrations applied to both branches.");
