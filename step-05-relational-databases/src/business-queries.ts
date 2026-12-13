import type { Client } from "pg";
import { QUESTION_NAMES, type QuestionName } from "./tool-inputs";

export type QuestionOptions = { from?: string; to?: string };

export type QuestionDefinition = {
  name: QuestionName;
  measures: string;
};

/** Plain-English definitions, kept beside the SQL they describe. */
export const QUESTION_DEFINITIONS: QuestionDefinition[] = QUESTION_NAMES.map((name) => {
  const measures: Record<QuestionName, string> = {
    total_revenue: "total sales revenue across all order lines",
    monthly_revenue: "sales revenue grouped by month, optionally between two dates",
    top_products: "the best-selling products by revenue, up to ten",
    best_customers: "customers with the most revenue, up to ten",
    sales_by_category: "revenue grouped by product category",
    sales_by_city: "revenue grouped by the customer's recorded city",
    average_order_value: "average revenue per distinct order",
    total_orders: "the number of distinct orders",
    units_sold: "the total number of units sold",
    repeat_customers: "customers with more than one distinct order",
  };
  return { name, measures: measures[name] };
});

type QueryDefinition = {
  sql: string;
  flatSql: string;
  hasDates: boolean;
};

// Every query is fixed SQL that we wrote and reviewed. $1 is always the
// verified org_id. Values are never joined into the SQL text.
const QUERIES: Record<QuestionName, QueryDefinition> = {
  total_revenue: {
    hasDates: false,
    sql: `SELECT COALESCE(SUM(unit_price * quantity), 0) AS value
          FROM order_items WHERE org_id = $1`,
    flatSql: `SELECT COALESCE(SUM(unit_price * quantity), 0) AS value
              FROM staging.flat_sales WHERE org_id = $1`,
  },
  monthly_revenue: {
    hasDates: true,
    sql: `SELECT to_char(date_trunc('month', o.order_date), 'YYYY-MM') AS month,
                 COALESCE(SUM(i.unit_price * i.quantity), 0) AS revenue
          FROM orders o
          JOIN order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id
          WHERE o.org_id = $1
            AND ($2::date IS NULL OR o.order_date >= $2::date)
            AND ($3::date IS NULL OR o.order_date <= $3::date)
          GROUP BY 1 ORDER BY 1 LIMIT 12`,
    flatSql: `SELECT to_char(date_trunc('month', order_date), 'YYYY-MM') AS month,
                     COALESCE(SUM(unit_price * quantity), 0) AS revenue
              FROM staging.flat_sales
              WHERE org_id = $1
                AND ($2::date IS NULL OR order_date >= $2::date)
                AND ($3::date IS NULL OR order_date <= $3::date)
              GROUP BY 1 ORDER BY 1 LIMIT 12`,
  },
  top_products: {
    hasDates: false,
    sql: `SELECT product_name, SUM(unit_price * quantity) AS revenue,
                 SUM(quantity) AS units
          FROM order_items WHERE org_id = $1
          GROUP BY product_name ORDER BY revenue DESC, product_name LIMIT 10`,
    flatSql: `SELECT product_name, SUM(unit_price * quantity) AS revenue,
                     SUM(quantity) AS units
              FROM staging.flat_sales WHERE org_id = $1
              GROUP BY product_name ORDER BY revenue DESC, product_name LIMIT 10`,
  },
  best_customers: {
    hasDates: false,
    sql: `SELECT c.name AS customer, c.email, SUM(i.unit_price * i.quantity) AS revenue
          FROM orders o
          JOIN customers c ON c.org_id = o.org_id AND c.email = o.customer_email
          JOIN order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id
          WHERE o.org_id = $1
          GROUP BY c.name, c.email ORDER BY revenue DESC, c.email LIMIT 10`,
    flatSql: `SELECT customer_name AS customer, customer_email AS email,
                     SUM(unit_price * quantity) AS revenue
              FROM staging.flat_sales WHERE org_id = $1
              GROUP BY customer_name, customer_email
              ORDER BY revenue DESC, customer_email LIMIT 10`,
  },
  sales_by_category: {
    hasDates: false,
    sql: `SELECT p.category_name AS category, SUM(i.unit_price * i.quantity) AS revenue
          FROM order_items i
          JOIN products p ON p.org_id = i.org_id AND p.product_name = i.product_name
          WHERE i.org_id = $1
          GROUP BY p.category_name ORDER BY revenue DESC LIMIT 20`,
    flatSql: `SELECT product_category AS category, SUM(unit_price * quantity) AS revenue
              FROM staging.flat_sales WHERE org_id = $1
              GROUP BY product_category ORDER BY revenue DESC LIMIT 20`,
  },
  sales_by_city: {
    hasDates: false,
    sql: `SELECT c.city, SUM(i.unit_price * i.quantity) AS revenue
          FROM orders o
          JOIN customers c ON c.org_id = o.org_id AND c.email = o.customer_email
          JOIN order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id
          WHERE o.org_id = $1
          GROUP BY c.city ORDER BY revenue DESC LIMIT 20`,
    flatSql: `SELECT customer_city AS city, SUM(unit_price * quantity) AS revenue
              FROM staging.flat_sales WHERE org_id = $1
              GROUP BY customer_city ORDER BY revenue DESC LIMIT 20`,
  },
  average_order_value: {
    hasDates: false,
    sql: `SELECT COALESCE(ROUND(SUM(i.unit_price * i.quantity) /
                NULLIF(COUNT(DISTINCT o.order_id), 0), 2), 0) AS value
          FROM orders o
          JOIN order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id
          WHERE o.org_id = $1`,
    flatSql: `SELECT COALESCE(ROUND(SUM(unit_price * quantity) /
                   NULLIF(COUNT(DISTINCT order_id), 0), 2), 0) AS value
              FROM staging.flat_sales WHERE org_id = $1`,
  },
  total_orders: {
    hasDates: false,
    sql: `SELECT COUNT(DISTINCT order_id)::int AS value FROM orders WHERE org_id = $1`,
    flatSql: `SELECT COUNT(DISTINCT order_id)::int AS value
              FROM staging.flat_sales WHERE org_id = $1`,
  },
  units_sold: {
    hasDates: false,
    sql: `SELECT COALESCE(SUM(quantity), 0)::int AS value
          FROM order_items WHERE org_id = $1`,
    flatSql: `SELECT COALESCE(SUM(quantity), 0)::int AS value
              FROM staging.flat_sales WHERE org_id = $1`,
  },
  repeat_customers: {
    hasDates: false,
    sql: `SELECT COUNT(*)::int AS value FROM (
            SELECT o.customer_email
            FROM orders o WHERE o.org_id = $1
            GROUP BY o.customer_email HAVING COUNT(DISTINCT o.order_id) > 1
          ) repeats`,
    flatSql: `SELECT COUNT(*)::int AS value FROM (
                SELECT customer_email
                FROM staging.flat_sales WHERE org_id = $1
                GROUP BY customer_email HAVING COUNT(DISTINCT order_id) > 1
              ) repeats`,
  },
};

function parameters(
  question: QuestionName,
  orgId: string,
  options: QuestionOptions,
): unknown[] {
  return QUERIES[question].hasDates
    ? [orgId, options.from ?? null, options.to ?? null]
    : [orgId];
}

/**
 * Keep driver errors away from the model: they can carry SQL or host details.
 * This message mirrors db.ts's safeDatabaseError without importing pg.
 */
function salesDatabaseError(): Error {
  return new Error("The sales database is unavailable. Please try again shortly.");
}

async function runQuery(
  client: Client,
  sql: string,
  params: unknown[],
): Promise<Array<Record<string, unknown>>> {
  try {
    const result = await client.query(sql, params);
    return result.rows as Array<Record<string, unknown>>;
  } catch {
    throw salesDatabaseError();
  }
}

/** Turn a value into text that compares by business meaning, not by format. */
function normalizedValue(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value)) {
    const number = Number(value);
    if (Number.isFinite(number)) return String(number);
  }
  return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * Canonical rows: keys sorted, numbers normalized, rows sorted. This ignores
 * object key order, property display order and "4.50" versus 4.5.
 */
function canonicalRows(rows: Array<Record<string, unknown>>): string[] {
  return rows
    .map((row) =>
      Object.keys(row)
        .sort()
        .map((key) => `${key}=${normalizedValue(row[key])}`)
        .join("&"),
    )
    .sort();
}

export function rowsEqual(
  a: Array<Record<string, unknown>>,
  b: Array<Record<string, unknown>>,
): boolean {
  const left = canonicalRows(a);
  const right = canonicalRows(b);
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/** Explanations are tied to the question and to evidence in the returned rows. */
function comparisonNotes(
  question: QuestionName,
  normalized: Array<Record<string, unknown>>,
  flat: Array<Record<string, unknown>>,
  equal: boolean,
): string[] {
  if (equal) {
    return ["Both designs return the same result for this question, so there is no difference to explain."];
  }

  const notes: string[] = [];
  if (
    question === "top_products" &&
    flat.some((row) => typeof row.product_name === "string" && row.product_name.includes(","))
  ) {
    notes.push(
      "The flat spreadsheet holds several products in one cell, so a bundled product appears as one row there but as separate products after normalization.",
    );
  }
  if (
    question === "sales_by_city" &&
    new Set(flat.map((row) => row.city)).size > new Set(normalized.map((row) => row.city)).size
  ) {
    notes.push(
      "The flat spreadsheet repeats each customer's city on every order line, so it can show more city values than the normalized design, which keeps one current city per customer.",
    );
  }
  if (notes.length === 0) {
    notes.push(
      "The flat spreadsheet repeats customer and product facts on every order line while the normalized tables store each fact once, so grouped results can differ even when the underlying sales are the same.",
    );
  }
  return notes;
}

export async function runBusinessQuestion(
  client: Client,
  orgId: string,
  question: QuestionName,
  options: QuestionOptions = {},
): Promise<{ question: QuestionName; measure: string; rows: Array<Record<string, unknown>>; summary: string }> {
  const measure = QUESTION_DEFINITIONS.find((q) => q.name === question)!.measures;
  const rows = await runQuery(client, QUERIES[question].sql, parameters(question, orgId, options));
  const summary = `Here is ${measure} for your company (${rows.length} row(s)).`;
  return { question, measure, rows, summary };
}

export async function compareDesigns(
  client: Client,
  orgId: string,
  question: QuestionName,
): Promise<{
  question: QuestionName;
  measure: string;
  normalized: Array<Record<string, unknown>>;
  flat: Array<Record<string, unknown>>;
  differences: string[];
  notes: string;
  summary: string;
}> {
  const definition = QUERIES[question];
  const params = parameters(question, orgId, {});
  const normalized = await runQuery(client, definition.sql, params);
  const flat = await runQuery(client, definition.flatSql, params);

  const equal = rowsEqual(normalized, flat);
  const differences = equal
    ? ["Both designs returned the same rows for this question."]
    : ["The flat spreadsheet and the normalized tables returned different rows."];
  const notes = comparisonNotes(question, normalized, flat, equal).join(" ");

  return {
    question,
    measure: QUESTION_DEFINITIONS.find((q) => q.name === question)!.measures,
    normalized,
    flat,
    differences,
    notes,
    summary: `Compared ${question} in the flat spreadsheet and the normalized tables for your company.`,
  };
}

/** Exposed only so tests can prove the SQL is parameterized and org-scoped. */
export function queryShapeFor(
  question: QuestionName,
): { sql: string; flatSql: string; params: unknown[] } {
  const definition = QUERIES[question];
  return {
    sql: definition.sql,
    flatSql: definition.flatSql,
    params: parameters(question, "test-org", {}),
  };
}
