/**
 * Apply the numbered Neon migrations to every tenant database in one run, so
 * the shared and dedicated tiers cannot drift apart.
 *
 * Owner connection strings come from environment variables, never from Git or
 * from the Worker. They are used only by this script.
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
  console.error(
    `Set owner connection strings for: ${missing.join(", ")}. They stay outside Git.`,
  );
  process.exit(1);
}

const migrations = readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith(".sql"))
  .sort();

// Step 09's branches inherit Step 06's schema from their parent. Record those
// migrations in the ledger so they are not applied a second time.
const INHERITED_THROUGH = "0008_rls_policies.sql";

for (const target of targets) {
  const client = new Client({ connectionString: target.url });
  await client.connect();
  try {
    await client.query(
      "CREATE TABLE IF NOT EXISTS tenant_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())",
    );
    const hasOrders = await client.query(
      "SELECT 1 FROM information_schema.tables WHERE table_name = 'orders'",
    );
    if (hasOrders.rowCount > 0) {
      for (const name of migrations.filter((item) => item <= INHERITED_THROUGH)) {
        await client.query(
          "INSERT INTO tenant_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING",
          [name],
        );
      }
    }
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
        await client.query(
          "INSERT INTO tenant_migrations (name) VALUES ($1)",
          [name],
        );
        await client.query("COMMIT");
        console.log(`${target.name}: applied ${name}`);
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      }
    }
  } finally {
    await client.end().catch(() => undefined);
  }
}

console.log(`Migrations checked on ${targets.length} tenant databases.`);
