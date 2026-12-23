import type { Client } from "pg";

/** The fictional company whose rows were loaded by migration 0001. */
export const DEMO_ORG_ID = "demo-stockroom";

/**
 * Copy the demo company's rows into one real company.
 *
 * `orgId` must come from a verified authentication token. Callers must never
 * take it from a tool argument, a header or an environment file: a company ID
 * supplied by a model is not proof of membership. No MCP tool is added here;
 * a future tool can call this with the identity resolved from the token.
 *
 * The whole copy runs in one transaction, so a failed step leaves no partial
 * data. Re-running it is safe because existing keys are skipped.
 */
export async function seedDemoData(client: Client, orgId: string): Promise<number> {
  if (typeof orgId !== "string" || orgId.trim() === "") {
    throw new Error("A verified company id is required.");
  }
  // Company IDs are UUIDs with hyphens. This guard keeps a bad value from
  // becoming a key prefix; it is not a substitute for verifying the token.
  if (!/^[\w-]+$/.test(orgId)) {
    throw new Error("Unexpected character in the company id.");
  }

  const target = orgId.trim();
  await client.query("BEGIN");
  try {
    let inserted = 0;

    // Parents first, so every foreign key has its target row.
    const steps: Array<{ sql: string; params: string[] }> = [
      {
        sql: `INSERT INTO customers (org_id, email, name, city)
              SELECT $1, email, name, city FROM customers WHERE org_id = $2
              ON CONFLICT (org_id, email) DO NOTHING`,
        params: [target, DEMO_ORG_ID],
      },
      {
        sql: `INSERT INTO categories (org_id, category_name)
              SELECT $1, category_name FROM categories WHERE org_id = $2
              ON CONFLICT (org_id, category_name) DO NOTHING`,
        params: [target, DEMO_ORG_ID],
      },
      {
        sql: `INSERT INTO products (org_id, product_name, category_name, current_unit_price)
              SELECT $1, product_name, category_name, current_unit_price
              FROM products WHERE org_id = $2
              ON CONFLICT (org_id, product_name) DO NOTHING`,
        params: [target, DEMO_ORG_ID],
      },
      {
        sql: `INSERT INTO orders (org_id, order_id, order_date, customer_email)
              SELECT $1, order_id, order_date, customer_email
              FROM orders WHERE org_id = $2
              ON CONFLICT (org_id, order_id) DO NOTHING`,
        params: [target, DEMO_ORG_ID],
      },
      {
        sql: `INSERT INTO order_items (org_id, order_id, product_name, unit_price, quantity)
              SELECT $1, order_id, product_name, unit_price, quantity
              FROM order_items WHERE org_id = $2
              ON CONFLICT (org_id, order_id, product_name) DO NOTHING`,
        params: [target, DEMO_ORG_ID],
      },
    ];

    for (const step of steps) {
      const result = await client.query(step.sql, step.params);
      inserted += result.rowCount ?? 0;
    }

    await client.query("COMMIT");
    return inserted;
  } catch {
    await client.query("ROLLBACK").catch(() => undefined);
    // Do not return driver errors to the model: they can carry SQL details.
    throw new Error("Demo seed failed. No partial data was kept.");
  }
}
