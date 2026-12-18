import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Client } from "pg";

// Read-only integration checks against the already-verified step-07-dev branch.
// Every query in this file is SELECT-only; no migration or seed is performed.
const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEMO_ORG = "demo-stockroom"; // fictional company loaded by migration 0001
const EXPECTED_HOST = "ep-rough-thunder-bin89g6h-pooler.c-5.ap-southeast-1.aws.neon.tech";

function loadLocalVars() {
  const values = {};
  for (const line of readFileSync(path.join(PROJECT, ".dev.vars"), "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const at = trimmed.indexOf("=");
    if (at > 0) values[trimmed.slice(0, at).trim()] = trimmed.slice(at + 1).trim();
  }
  return values;
}

/** The complete hostname (not a secret); used to verify the intended branch. */
function databaseHost(connectionString) {
  try {
    return new URL(connectionString).hostname;
  } catch {
    return "(unknown host)";
  }
}

function report(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  return ok;
}

function number(value) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function monthOf(value) {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

const WRITE_WORD = /\b(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|TRUNCATE|MERGE|COPY|VACUUM|GRANT|REVOKE)\b/i;
function assertReadOnly(sql) {
  if (!/^\s*(SELECT|WITH|EXPLAIN)\b/i.test(sql) || WRITE_WORD.test(sql)) {
    throw new Error("Refusing a non-read-only SQL statement.");
  }
}

async function main() {
  const connectionString = loadLocalVars().DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is missing from .dev.vars.");
  const host = databaseHost(connectionString);
  if (host !== EXPECTED_HOST) {
    throw new Error("Connection does not match the verified step-07-dev endpoint.");
  }

  // Bundle the TypeScript query modules in memory so the real functions are
  // tested, without writing compiled files into the repository.
  const bundle = await build({
    stdin: {
      contents: [
        'export * from "./src/business-queries.ts";',
        'export * from "./src/tool-inputs.ts";',
        'export * from "./src/schema-info.ts";',
      ].join("\n"),
      resolveDir: PROJECT,
      loader: "ts",
      sourcefile: "real-db-entry.ts",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    external: ["pg"],
  });
  const bundledCode = bundle.outputFiles[0].text;
  const modules = await import(`data:text/javascript;base64,${Buffer.from(bundledCode).toString("base64")}`);
  const {
    QUESTION_NAMES,
    answerQuestionInputSchema,
    compareDesigns,
    describeSalesSchema,
    rowsEqual,
    runBusinessQuestion,
  } = modules;

  const client = new Client({ connectionString });
  client.on("error", () => undefined); // no secret details are logged
  const guarded = {
    query: async (sql, params) => {
      assertReadOnly(sql);
      return client.query(sql, params);
    },
  };
  const query = async (sql, params) => {
    assertReadOnly(sql);
    return (await client.query(sql, params)).rows;
  };

  let failures = 0;
  const check = (name, ok, detail) => {
    if (!report(name, ok, detail)) failures += 1;
  };

  try {
    await client.connect();
    // Forced RLS applies to this connection too; set the demo company for the
    // whole script transaction so the existing read-only checks still see rows.
    await query("SELECT set_config('app.tenant_id', $1, true)", [DEMO_ORG]);
    const identity = (await query("SELECT current_database() AS database, current_user AS role"))[0];
    check(
      "branch identity matches step-07-dev",
      identity.database === "neondb" && identity.role === "neondb_owner" && host === EXPECTED_HOST,
      `${host} | ${identity.database} | ${identity.role}`,
    );

    // Independent raw rows: business values are computed in JavaScript, not by
    // reusing the SQL aggregate under test.
    // One pg Client handles one query at a time, so read these in sequence.
    const items = await query("SELECT org_id, order_id, product_name, unit_price, quantity FROM order_items WHERE org_id = $1", [DEMO_ORG]);
    const orders = await query("SELECT org_id, order_id, order_date, customer_email FROM orders WHERE org_id = $1", [DEMO_ORG]);
    const customers = await query("SELECT org_id, email, name, city FROM customers WHERE org_id = $1", [DEMO_ORG]);
    const products = await query("SELECT org_id, product_name, category_name, current_unit_price FROM products WHERE org_id = $1", [DEMO_ORG]);

    const categoriesCount = (await query("SELECT COUNT(*)::int AS n FROM categories WHERE org_id = $1", [DEMO_ORG]))[0].n;
    check("independent table counts", customers.length === 5 && categoriesCount === 4 && products.length === 8 && orders.length === 36 && items.length === 38,
      `customers=${customers.length} categories=${categoriesCount} products=${products.length} orders=${orders.length} items=${items.length}`);

    const orderDate = new Map(orders.map((o) => [o.order_id, o.order_date]));
    const customerByEmail = new Map(customers.map((c) => [c.email, c]));
    const categoryByProduct = new Map(products.map((p) => [p.product_name, p.category_name]));
    const revenue = (row) => number(row.unit_price) * number(row.quantity);
    const totalRevenue = round2(items.reduce((sum, row) => sum + revenue(row), 0));
    const unitsSold = items.reduce((sum, row) => sum + number(row.quantity), 0);

    const monthly = new Map();
    for (const row of items) {
      const month = monthOf(orderDate.get(row.order_id));
      monthly.set(month, round2((monthly.get(month) ?? 0) + revenue(row)));
    }
    const productTotals = new Map();
    for (const row of items) {
      const current = productTotals.get(row.product_name) ?? { revenue: 0, units: 0 };
      productTotals.set(row.product_name, {
        revenue: round2(current.revenue + revenue(row)),
        units: current.units + number(row.quantity),
      });
    }
    const customerTotals = new Map();
    for (const row of items) {
      const order = orders.find((o) => o.order_id === row.order_id);
      if (!order) continue;
      customerTotals.set(order.customer_email, round2((customerTotals.get(order.customer_email) ?? 0) + revenue(row)));
    }
    const categoryTotals = new Map();
    for (const row of items) {
      const category = categoryByProduct.get(row.product_name) ?? "unknown";
      categoryTotals.set(category, round2((categoryTotals.get(category) ?? 0) + revenue(row)));
    }
    const cityTotals = new Map();
    for (const row of items) {
      const order = orders.find((o) => o.order_id === row.order_id);
      const city = customerByEmail.get(order?.customer_email)?.city ?? "unknown";
      cityTotals.set(city, round2((cityTotals.get(city) ?? 0) + revenue(row)));
    }
    const ordersByCustomer = new Map();
    for (const order of orders) {
      const list = ordersByCustomer.get(order.customer_email) ?? new Set();
      list.add(order.order_id);
      ordersByCustomer.set(order.customer_email, list);
    }

    console.log("Independent values:", JSON.stringify({
      customers: customers.length,
      categories: categoriesCount,
      products: products.length,
      orders: orders.length,
      order_items: items.length,
      total_revenue: totalRevenue,
      average_order_value: round2(totalRevenue / orders.length),
      units_sold: unitsSold,
    }));

    const byRevenue = (a, b) => number(b.revenue) - number(a.revenue);
    const expected = {
      total_revenue: [{ value: totalRevenue }],
      monthly_revenue: [...monthly].sort(([a], [b]) => a.localeCompare(b)).map(([month, value]) => ({ month, revenue: value })),
      top_products: [...productTotals].map(([product_name, v]) => ({ product_name, ...v })).sort((a, b) => byRevenue(a, b) || a.product_name.localeCompare(b.product_name)).slice(0, 10),
      best_customers: [...customerTotals].map(([email, value]) => ({ customer: customerByEmail.get(email)?.name ?? "", email, revenue: value })).sort((a, b) => byRevenue(a, b) || a.email.localeCompare(b.email)).slice(0, 10),
      sales_by_category: [...categoryTotals].map(([category, revenue]) => ({ category, revenue })).sort(byRevenue).slice(0, 20),
      sales_by_city: [...cityTotals].map(([city, revenue]) => ({ city, revenue })).sort(byRevenue).slice(0, 20),
      average_order_value: [{ value: round2(totalRevenue / orders.length) }],
      total_orders: [{ value: orders.length }],
      units_sold: [{ value: unitsSold }],
      repeat_customers: [{ value: [...ordersByCustomer.values()].filter((set) => set.size > 1).length }],
    };

    for (const question of QUESTION_NAMES) {
      const result = await runBusinessQuestion(guarded, DEMO_ORG, question);
      const equal = rowsEqual(result.rows, expected[question]);
      check(`${question} matches independent calculation`, equal,
        `${result.rows.length} row(s); expected ${expected[question].length} row(s)`);
    }

    const december = await runBusinessQuestion(guarded, DEMO_ORG, "monthly_revenue", { from: "2025-12-01", to: "2025-12-31" });
    check("monthly to-date is inclusive (whole month)", december.rows.some((r) => r.month === "2025-12" && number(r.revenue) > 0));
    const lastDay = await runBusinessQuestion(guarded, DEMO_ORG, "monthly_revenue", { from: "2025-12-23", to: "2025-12-23" });
    check("monthly to-date is inclusive (single day)", lastDay.rows.length === 1 && lastDay.rows[0].month === "2025-12" && number(lastDay.rows[0].revenue) > 0,
      `${JSON.stringify(lastDay.rows)}`);

    check("invalid calendar date rejected", !answerQuestionInputSchema.safeParse({ question: "monthly_revenue", from: "2025-02-31" }).success);
    check("leap day accepted", answerQuestionInputSchema.safeParse({ question: "monthly_revenue", from: "2024-02-29" }).success);

    const unknownOrg = await runBusinessQuestion(guarded, "no-such-org", "total_revenue");
    check("unknown org gets zero revenue", number(unknownOrg.rows[0]?.value) === 0);
    const unknownCompare = await compareDesigns(guarded, "no-such-org", "total_revenue");
    check("unknown org gets zero comparison aggregates",
      number(unknownCompare.normalized[0]?.value) === 0 && number(unknownCompare.flat[0]?.value) === 0);
    const unknownGrouped = await compareDesigns(guarded, "no-such-org", "top_products");
    check("unknown org gets empty grouped comparison results",
      unknownGrouped.normalized.length === 0 && unknownGrouped.flat.length === 0);

    const errorClient = { query: async () => { throw new Error("password=secret host=private.example"); } };
    try {
      await runBusinessQuestion(errorClient, DEMO_ORG, "total_revenue");
      check("database errors are safe", false);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      check("database errors are safe", /unavailable/.test(text) && !/secret|private\.example/.test(text));
    }

    const schema = await describeSalesSchema(guarded);
    check("describe_schema returns five tables",
      JSON.stringify(schema.tables.map((t) => t.name)) === JSON.stringify(["customers", "categories", "products", "orders", "order_items"]) && schema.keys.length > 0);
    check("describe_schema contains no customer records", !JSON.stringify(schema).includes("@"));

    const comparisons = {};
    for (const question of QUESTION_NAMES) {
      const result = await compareDesigns(guarded, DEMO_ORG, question);
      comparisons[question] = rowsEqual(result.normalized, result.flat);
      check(`compare_designs returns both result sets: ${question}`,
        Array.isArray(result.normalized) && Array.isArray(result.flat) && result.differences.length > 0);
    }
    const finalCounts = (await query("SELECT (SELECT COUNT(*)::int FROM customers) AS customers, (SELECT COUNT(*)::int FROM categories) AS categories, (SELECT COUNT(*)::int FROM products) AS products, (SELECT COUNT(*)::int FROM orders) AS orders, (SELECT COUNT(*)::int FROM order_items) AS order_items"))[0];
    check("row counts unchanged after all tests",
      finalCounts.customers === 5 && finalCounts.categories === 4 && finalCounts.products === 8 &&
      finalCounts.orders === 36 && finalCounts.order_items === 38);

    console.log("Comparison summary (same result in both designs):");
    console.log(JSON.stringify(comparisons, null, 2));

    console.log(`\nTOTAL: ${QUESTION_NAMES.length * 2 + 13} checks, ${failures} failure(s).`);
    if (failures > 0) process.exitCode = 1;
  } finally {
    await client.end().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error("Real database test run failed:", error instanceof Error ? error.message : "unknown error");
  process.exitCode = 1;
});
