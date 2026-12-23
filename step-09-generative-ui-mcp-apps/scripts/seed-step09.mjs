/**
 * Copy the sample catalogue and sales rows created by migrations 0001-0010
 * (org 'demo-stockroom') to the two signed-in Step 09 companies, one per
 * Neon branch. Owner connection strings stay in .env; company IDs stay in
 * .dev.vars. Idempotent: safe to re-run.
 */
import { Client } from "pg";

const targets = [
  { name: "shared", url: process.env.DATABASE_URL_SHARED, org: process.env.POLICY_ORG_A },
  { name: "enterprise", url: process.env.DATABASE_URL_ENTERPRISE, org: process.env.POLICY_ORG_B },
];
if (targets.some((target) => !target.url || !target.org)) {
  console.error(
    "Set DATABASE_URL_SHARED, DATABASE_URL_ENTERPRISE, POLICY_ORG_A and POLICY_ORG_B in .env / .dev.vars.",
  );
  process.exit(1);
}

const STEPS = [
  "INSERT INTO categories (org_id, category_name) SELECT $1, category_name FROM categories WHERE org_id = 'demo-stockroom' ON CONFLICT DO NOTHING",
  `INSERT INTO products (org_id, product_name, category_name, current_unit_price, description)
   SELECT $1, product_name, category_name, current_unit_price, description
   FROM products WHERE org_id = 'demo-stockroom'
   ON CONFLICT (org_id, product_name) DO UPDATE SET description = EXCLUDED.description`,
  "INSERT INTO customers (org_id, email, name, city) SELECT $1, email, name, city FROM customers WHERE org_id = 'demo-stockroom' ON CONFLICT DO NOTHING",
  "INSERT INTO orders (org_id, order_id, order_date, customer_email) SELECT $1, order_id, order_date, customer_email FROM orders WHERE org_id = 'demo-stockroom' ON CONFLICT DO NOTHING",
  `INSERT INTO order_items (org_id, order_id, product_name, unit_price, quantity)
   SELECT $1, order_id, product_name, unit_price, quantity
   FROM order_items WHERE org_id = 'demo-stockroom' ON CONFLICT DO NOTHING`,
];

for (const target of targets) {
  const client = new Client({ connectionString: target.url });
  client.on("error", () => undefined); // never print driver details
  await client.connect();
  try {
    for (const sql of STEPS) {
      await client.query(sql, [target.org]);
    }
    const summary = await client.query(
      "SELECT (SELECT count(*) FROM products WHERE org_id = $1) AS products, (SELECT count(*) FROM orders WHERE org_id = $1) AS orders",
      [target.org],
    );
    const row = summary.rows[0] ?? { products: 0, orders: 0 };
    console.log(`${target.name}: ${row.products} product(s), ${row.orders} order(s) seeded.`);
  } finally {
    await client.end().catch(() => undefined);
  }
}
