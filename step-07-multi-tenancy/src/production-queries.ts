import type { Client } from "pg";

/** Fixed, reviewed queries for the Stage 4 read-only tools. org_id is always $1. */
export type ListOrdersInput = {
  from?: string;
  to?: string;
  customerEmail?: string;
  productName?: string;
  limit: number;
  cursor?: string;
};

export type SalesSummaryGroup = "month" | "product" | "customer";
export type SalesSummaryInput = {
  group: SalesSummaryGroup;
  from?: string;
  to?: string;
};

const CURSOR_VERSION = "v1";

function toBase64Url(text: string): string {
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): string {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/");
  return atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
}

export function encodeCursor(orderDate: string, orderId: string): string {
  return toBase64Url(`${CURSOR_VERSION}|${orderDate}|${orderId}`);
}

export function decodeCursor(cursor: string): { date: string; id: string } {
  try {
    const parts = fromBase64Url(cursor).split("|");
    if (parts.length !== 3 || parts[0] !== CURSOR_VERSION) throw new Error("bad cursor");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(parts[1]!) || !parts[2]) throw new Error("bad cursor");
    return { date: parts[1]!, id: parts[2]! };
  } catch {
    throw new Error("Invalid cursor.");
  }
}

/**
 * Keyset pagination on (order_date, order_id) with stable descending order.
 * $1 is always the verified company; filters and cursor are parameters too.
 */
export function listOrdersQuery(): string {
  return `SELECT o.order_id,
                 to_char(o.order_date, 'YYYY-MM-DD') AS order_date,
                 o.customer_email,
                 c.name AS customer_name,
                 COALESCE(SUM(i.unit_price * i.quantity), 0) AS revenue,
                 COALESCE(SUM(i.quantity), 0)::int AS units
          FROM orders o
          JOIN customers c ON c.org_id = o.org_id AND c.email = o.customer_email
          JOIN order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id
          WHERE o.org_id = $1
            AND ($2::date IS NULL OR o.order_date >= $2::date)
            AND ($3::date IS NULL OR o.order_date <= $3::date)
            AND ($4::text IS NULL OR o.customer_email = $4::text)
            AND ($5::text IS NULL OR i.product_name = $5::text)
            AND ($6::date IS NULL OR $7::text IS NULL
                 OR (o.order_date, o.order_id) < ($6::date, $7::text))
          GROUP BY o.order_id, o.order_date, o.customer_email, c.name
          ORDER BY o.order_date DESC, o.order_id DESC
          LIMIT $8`;
}

export function listOrdersParams(
  orgId: string,
  input: ListOrdersInput,
  cursor: { date: string; id: string } | null,
): unknown[] {
  return [
    orgId,
    input.from ?? null,
    input.to ?? null,
    input.customerEmail ?? null,
    input.productName ?? null,
    cursor?.date ?? null,
    cursor?.id ?? null,
    input.limit + 1, // one extra row tells us whether another page exists
  ];
}

function databaseError(): Error {
  return new Error("The sales database is unavailable. Please try again shortly.");
}

export async function runListOrders(
  client: Client,
  orgId: string,
  input: ListOrdersInput,
): Promise<{
  orders: Array<Record<string, unknown>>;
  nextCursor: string | null;
  summary: string;
}> {
  const cursor = input.cursor ? decodeCursor(input.cursor) : null;
  try {
    const result = await client.query(listOrdersQuery(), listOrdersParams(orgId, input, cursor));
    const rows = result.rows as Array<Record<string, unknown>>;
    const hasMore = rows.length > input.limit;
    const page = hasMore ? rows.slice(0, input.limit) : rows;
    const last = page.at(-1);
    const nextCursor =
      hasMore && last
        ? encodeCursor(String(last.order_date), String(last.order_id))
        : null;
    return {
      orders: page,
      nextCursor,
      summary: `Here is a page of ${page.length} order(s) for your company${nextCursor ? ", with more available" : ""}.`,
    };
  } catch {
    throw databaseError();
  }
}

export function salesSummaryQuery(group: SalesSummaryGroup): string {
  const bucket =
    group === "month"
      ? `to_char(date_trunc('month', o.order_date), 'YYYY-MM')`
      : group === "product"
        ? `i.product_name`
        : `c.name`;
  return `SELECT ${bucket} AS bucket,
                 COALESCE(SUM(i.unit_price * i.quantity), 0) AS revenue,
                 COALESCE(SUM(i.quantity), 0)::int AS units,
                 COUNT(DISTINCT o.order_id)::int AS orders
          FROM orders o
          JOIN customers c ON c.org_id = o.org_id AND c.email = o.customer_email
          JOIN order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id
          WHERE o.org_id = $1
            AND ($2::date IS NULL OR o.order_date >= $2::date)
            AND ($3::date IS NULL OR o.order_date <= $3::date)
          GROUP BY 1
          ORDER BY revenue DESC, bucket
          LIMIT 20`;
}

export function salesSummaryParams(
  orgId: string,
  input: SalesSummaryInput,
): unknown[] {
  return [orgId, input.from ?? null, input.to ?? null];
}

export async function runSalesSummary(
  client: Client,
  orgId: string,
  input: SalesSummaryInput,
): Promise<{ group: SalesSummaryGroup; rows: Array<Record<string, unknown>>; summary: string }> {
  try {
    const result = await client.query(salesSummaryQuery(input.group), salesSummaryParams(orgId, input));
    const rows = result.rows as Array<Record<string, unknown>>;
    return {
      group: input.group,
      rows,
      summary: `Here are your sales totals by ${input.group} (${rows.length} row(s)).`,
    };
  } catch {
    throw databaseError();
  }
}
