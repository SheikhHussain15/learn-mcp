/**
 * Copy the sample categories and products from demo-stockroom into the two
 * Step 08 companies, each in its own Neon branch. Run from the step folder
 * with the owner connection strings in .env.
 */
import { Client } from "pg";

const targets = [
  { name: "shared", url: process.env.DATABASE_URL_SHARED, org: process.env.POLICY_ORG_A },
  { name: "enterprise", url: process.env.DATABASE_URL_ENTERPRISE, org: process.env.POLICY_ORG_B },
];
if (targets.some((target) => !target.url || !target.org)) {
  console.error("Set DATABASE_URL_SHARED, DATABASE_URL_ENTERPRISE, POLICY_ORG_A and POLICY_ORG_B in .env/.dev.vars.");
  process.exit(1);
}

for (const target of targets) {
  const client = new Client({ connectionString: target.url });
  await client.connect();
  try {
    await client.query(
      "INSERT INTO categories (org_id, category_name) SELECT $1, category_name FROM categories WHERE org_id = 'demo-stockroom' ON CONFLICT DO NOTHING",
      [target.org],
    );
    const result = await client.query(
      `INSERT INTO products (org_id, product_name, category_name, current_unit_price, description)
       SELECT $1, product_name, category_name, current_unit_price, description
       FROM products WHERE org_id = 'demo-stockroom'
       ON CONFLICT (org_id, product_name) DO UPDATE SET description = EXCLUDED.description`,
      [target.org],
    );
    console.log(`${target.name}: ${result.rowCount} product(s) copied to ${target.org}.`);
  } finally {
    await client.end().catch(() => undefined);
  }
}
