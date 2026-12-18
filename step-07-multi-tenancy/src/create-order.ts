import type { Client } from "pg";

// Workers exposes Web Crypto globally; this avoids a Node-only import.
const webCrypto = globalThis as typeof globalThis & {
  crypto: { randomUUID(): string };
};

export type CreateOrderInput = {
  customerEmail: string;
  orderDate: string;
  items: Array<{ productName: string; quantity: number }>;
};

/** Validation messages are safe to show a user: they describe input, not data. */
export class OrderValidationError extends Error {}

export const CUSTOMER_QUERY =
  "SELECT email FROM customers WHERE org_id = $1 AND email = $2";
export const PRODUCTS_QUERY =
  "SELECT product_name, current_unit_price FROM products WHERE org_id = $1 AND product_name = ANY($2::text[])";
export const ORDER_INSERT =
  "INSERT INTO orders (org_id, order_id, order_date, customer_email) VALUES ($1, $2, $3, $4)";
export const ITEM_INSERT =
  "INSERT INTO order_items (org_id, order_id, product_name, unit_price, quantity) VALUES ($1, $2, $3, $4, $5)";

function databaseError(): Error {
  return new Error("The sales database is unavailable. Please try again shortly.");
}

/**
 * Insert one order and all of its items atomically. The company comes only from
 * the verified identity; the price is read from products.current_unit_price so
 * a caller cannot choose it and a later catalog change cannot rewrite history.
 */
export async function createOrder(
  client: Client,
  orgId: string,
  input: CreateOrderInput,
): Promise<{ orderId: string; itemCount: number; total: number; summary: string }> {
  const names = input.items.map((item) => item.productName);
  if (new Set(names).size !== names.length) {
    throw new OrderValidationError("Each product may appear only once in an order.");
  }

  try {
    const customer = await client.query(CUSTOMER_QUERY, [orgId, input.customerEmail]);
    if (customer.rowCount === 0) {
      throw new OrderValidationError("That customer does not exist for your company.");
    }

    const products = await client.query(PRODUCTS_QUERY, [orgId, names]);
    const prices = new Map(
      products.rows.map((row) => [
        String(row.product_name),
        Number(row.current_unit_price),
      ]),
    );
    if (names.some((name) => !prices.has(name))) {
      throw new OrderValidationError("One or more products do not exist for your company.");
    }

    const orderId = `ORD-${webCrypto.crypto.randomUUID()}`;
    await client.query(ORDER_INSERT, [orgId, orderId, input.orderDate, input.customerEmail]);

    let total = 0;
    for (const item of input.items) {
      const price = prices.get(item.productName)!;
      await client.query(ITEM_INSERT, [orgId, orderId, item.productName, price, item.quantity]);
      total += price * item.quantity;
    }

    return {
      orderId,
      itemCount: input.items.length,
      total: Math.round(total * 100) / 100,
      summary: `Created order ${orderId} with ${input.items.length} item(s).`,
    };
  } catch (error) {
    if (error instanceof OrderValidationError) throw error;
    throw databaseError();
  }
}
