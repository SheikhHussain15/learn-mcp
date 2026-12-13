import type { Client } from "pg";

const TABLES = ["customers", "categories", "products", "orders", "order_items"];

function salesDatabaseError(): Error {
  return new Error("The sales database is unavailable. Please try again shortly.");
}

/**
 * Return only schema shape: columns, keys and relationships. No customer rows
 * or business values are ever read by this tool.
 */
export async function describeSalesSchema(client: Client): Promise<{
  tables: Array<{ name: string; columns: Array<{ name: string; type: string; nullable: boolean }> }>;
  keys: Array<{ table: string; type: string; name: string; columns: string }>;
  relationships: string[];
  summary: string;
}> {
  const list = TABLES.map((name) => `'${name}'`).join(", ");
  try {
    const columnsResult = await client.query(
      `SELECT table_name, column_name, data_type, is_nullable
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name IN (${list})
       ORDER BY table_name, ordinal_position`,
    );
    const keyResult = await client.query(
      `SELECT tc.table_name, tc.constraint_type, tc.constraint_name,
              string_agg(kcu.column_name, ', ' ORDER BY kcu.ordinal_position) AS columns
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON kcu.constraint_name = tc.constraint_name AND kcu.constraint_schema = tc.constraint_schema
       WHERE tc.table_schema = 'public' AND tc.table_name IN (${list})
         AND tc.constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY')
       GROUP BY tc.table_name, tc.constraint_type, tc.constraint_name
       ORDER BY tc.table_name, tc.constraint_type, tc.constraint_name`,
    );

    const tables = TABLES.map((name) => ({
      name,
      columns: columnsResult.rows
        .filter((row: { table_name: string }) => row.table_name === name)
        .map((row: { column_name: string; data_type: string; is_nullable: string }) => ({
          name: row.column_name,
          type: row.data_type,
          nullable: row.is_nullable === "YES",
        })),
    }));

    const keys = keyResult.rows.map(
      (row: { table_name: string; constraint_type: string; constraint_name: string; columns: string }) => ({
        table: row.table_name,
        type: row.constraint_type,
        name: row.constraint_name,
        columns: row.columns,
      }),
    );

    return {
      tables,
      keys,
      relationships: [
        "orders.customer_email references customers.email within the same org_id.",
        "products.category_name references categories.category_name within the same org_id.",
        "order_items.order_id references orders.order_id within the same org_id.",
        "order_items.product_name references products.product_name within the same org_id.",
        "order_items.unit_price is the price at the time of sale; products.current_unit_price is the catalog price.",
      ],
      summary: "Five normalized sales tables, their columns, keys and relationships (no customer data).",
    };
  } catch {
    throw salesDatabaseError();
  }
}
