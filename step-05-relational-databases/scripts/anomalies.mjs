import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";

// Demonstrations may only ever run against the Step 05 development branch.
const ALLOWED_BRANCH = "step-05-dev";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function requireDevBranch() {
  const at = process.argv.indexOf("--branch");
  if (at < 0 || process.argv[at + 1] !== ALLOWED_BRANCH) {
    throw new Error(`Refusing to run: this script only accepts --branch ${ALLOWED_BRANCH}.`);
  }
}

/** Read local values without ever printing them. */
function loadLocalVars() {
  const text = readFileSync(path.join(ROOT, ".dev.vars"), "utf8");
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const at = trimmed.indexOf("=");
    if (at < 0) continue;
    values[trimmed.slice(0, at).trim()] = trimmed.slice(at + 1).trim();
  }
  return values;
}

function hostOf(connectionString) {
  try {
    return new URL(connectionString).hostname;
  } catch {
    return "";
  }
}

/** Print only a masked host. The full host is used for the code, never shown. */
function maskedHost(host) {
  if (!host) return "(unknown host)";
  return host.replace(/^(ep-)[^.]+/, "$1****");
}

function codeOf(error) {
  const code = error && typeof error === "object" ? error.code : undefined;
  return typeof code === "string" ? code : "unknown";
}

/**
 * Run one demonstration in a transaction. ROLLBACK is attempted in `finally`,
 * so a failed statement can never leave changes behind. Returns false on any
 * failure so the caller stops before the next demonstration.
 */
async function runDemo(client, title, explanation, statements) {
  console.log(`\n=== ${title} ===`);
  console.log(explanation);

  let began = false;
  let ok = true;
  try {
    await client.query("BEGIN");
    began = true;
    for (const step of statements) {
      console.log(`\n${step.label}`);
      const result = await client.query(step.sql);
      if (result.rows && result.rows.length > 0) {
        console.log(JSON.stringify(result.rows, null, 2));
      } else {
        console.log(`(no rows; affected ${result.rowCount ?? 0} row(s))`);
      }
    }
  } catch (error) {
    console.error("This demonstration hit an error:", codeOf(error));
    ok = false;
    process.exitCode = 1;
  } finally {
    if (began) {
      try {
        await client.query("ROLLBACK");
        console.log("\nRolled back. No permanent change was made.");
      } catch {
        console.error("\nRollback failed. Check step-05-dev manually.");
        ok = false;
        process.exitCode = 1;
      }
    }
  }
  return ok;
}

async function main() {
  requireDevBranch();

  const confirmAt = process.argv.indexOf("--confirm");
  const confirmation = confirmAt >= 0 ? process.argv[confirmAt + 1] : undefined;

  const connectionString = loadLocalVars().DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is missing from .dev.vars.");
  }

  const client = new Client({ connectionString });
  client.on("error", () => undefined);
  try {
    await client.connect();

    // The same identity check used by the migration runner. A branch flag is
    // not proof, so a person must compare this with the Neon console.
    const identity = await client.query(
      "SELECT current_database() AS database, current_user AS role, version() AS version",
    );
    const row = identity.rows[0] ?? {};
    const fullHost = hostOf(connectionString);
    const host = maskedHost(fullHost);
    const database = String(row.database ?? "(unknown)");
    const role = String(row.role ?? "(unknown)");
    // Hash the FULL endpoint host, not the masked one: Neon branches have
    // different endpoints, and their codes must differ. Only the masked host
    // is printed below; the full host is never shown.
    const fingerprint = createHash("sha256")
      .update(`${fullHost}|${database}|${role}`)
      .digest("hex")
      .slice(0, 12);

    console.log("Connected database identity (masked):");
    console.log("  host:", host);
    console.log("  database:", database);
    console.log("  role:", role);
    console.log("  confirmation code:", fingerprint);

    if (confirmation !== fingerprint) {
      console.error(
        "Refusing to run: check the details above against step-05-dev in the Neon console, then pass the code with --confirm.",
      );
      process.exitCode = 1;
      return;
    }

    const demos = [
      {
        title: "1. Update anomaly",
        explanation:
          "One customer's city is copied onto every order line. We change only the early lines, and reports then disagree about where the customer lives.",
        statements: [
          {
            label: "Before - the cities on file for Cedar Retail:",
            sql: "SELECT DISTINCT customer_city FROM staging.flat_sales WHERE customer_name = 'Cedar Retail' ORDER BY customer_city",
          },
          {
            label: "Change only January and February lines to Phoenix:",
            sql: "UPDATE staging.flat_sales SET customer_city = 'Phoenix' WHERE customer_name = 'Cedar Retail' AND order_date < '2025-03-01'",
          },
          {
            label: "After - the same customer now has three cities:",
            sql: "SELECT DISTINCT customer_city FROM staging.flat_sales WHERE customer_name = 'Cedar Retail' ORDER BY customer_city",
          },
        ],
      },
      {
        title: "2. Insert anomaly",
        explanation:
          "There is no product table. To record a new product we must invent an order and repeat the customer's details, so a product cannot be stored on its own.",
        statements: [
          {
            label: "Add Eraser, but only by inventing order ORD-9999:",
            sql: `INSERT INTO staging.flat_sales
                    (org_id, order_id, order_date, customer_name, customer_email,
                     customer_city, product_name, product_category, unit_price, quantity)
                  VALUES
                    ('demo-stockroom', 'ORD-9999', '2025-12-20', 'Birch Books',
                     'hello@birch.example', 'Portland', 'Eraser', 'Stationery', 1.20, 5)`,
          },
          {
            label: "After - the database now claims a sale we never made:",
            sql: "SELECT order_id, customer_name, product_name FROM staging.flat_sales WHERE product_name = 'Eraser'",
          },
        ],
      },
      {
        title: "3. Delete anomaly",
        explanation:
          "Desk Lamp appears on one order line only. Delete that line and we lose its category and price along with the sale.",
        statements: [
          {
            label: "Before - the only row carrying Desk Lamp's details:",
            sql: `SELECT product_name, product_category, unit_price, COUNT(*) AS lines
                  FROM staging.flat_sales
                  WHERE product_name = 'Desk Lamp'
                  GROUP BY product_name, product_category, unit_price`,
          },
          {
            label: "Delete that order line:",
            sql: "DELETE FROM staging.flat_sales WHERE product_name = 'Desk Lamp'",
          },
          {
            label: "After - the product's details are gone too:",
            sql: "SELECT COUNT(*) AS desk_lamp_rows_left FROM staging.flat_sales WHERE product_name = 'Desk Lamp'",
          },
        ],
      },
    ];

    for (const demo of demos) {
      const ok = await runDemo(client, demo.title, demo.explanation, demo.statements);
      if (!ok) {
        console.error("Stopping: a demonstration failed. Later demonstrations were not run.");
        return;
      }
    }

    console.log("\nAll demonstrations finished successfully and were rolled back.");
  } finally {
    await client.end().catch(() => undefined);
  }
}

main().catch(() => {
  console.error("Anomaly command failed.");
  process.exitCode = 1;
});
