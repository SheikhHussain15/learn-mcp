import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// This runner is ONLY for the stable Neon branch. The development runner in
// scripts/migrate.mjs stays unchanged and still refuses this branch.
export const ALLOWED_BRANCH = "step-05";
export const FINAL_TABLES = [
  "customers",
  "categories",
  "products",
  "orders",
  "order_items",
];
export const STAGING_TABLES = [
  "flat_sales",
  "flat_sales_1nf",
  "orders_2nf",
  "products_2nf",
  "order_items_2nf",
];
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function option(argv, name) {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

export function requireStableBranch(argv) {
  const branch = option(argv, "--branch");
  if (branch !== ALLOWED_BRANCH) {
    throw new Error(
      `Refusing to run: this script only accepts --branch ${ALLOWED_BRANCH}.`,
    );
  }
}

export function requireArgs(argv) {
  const expectEndpoint = option(argv, "--expect-endpoint");
  if (typeof expectEndpoint !== "string" || !/^[A-Za-z0-9.-]+$/.test(expectEndpoint)) {
    throw new Error("--expect-endpoint is required and must be an endpoint prefix.");
  }
  return {
    expectEndpoint: expectEndpoint.toLowerCase(),
    isApply: argv.includes("--apply"),
    onlyFile: option(argv, "--only"),
    confirmation: option(argv, "--confirm"),
  };
}

/**
 * Read ONLY the dedicated stable connection file. We never touch .dev.vars,
 * so the development connection cannot be used by mistake.
 */
export function loadStableConnection(root) {
  const file = path.join(root, ".dev.vars.stable");
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error("Missing .dev.vars.stable with DATABASE_URL_STABLE.");
  }
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const at = trimmed.indexOf("=");
    if (at > 0) values[trimmed.slice(0, at).trim()] = trimmed.slice(at + 1).trim();
  }
  const value = values.DATABASE_URL_STABLE;
  if (!value) throw new Error("DATABASE_URL_STABLE is missing from .dev.vars.stable.");
  return value;
}

export function endpointOf(connectionString) {
  let host;
  try {
    host = new URL(connectionString).hostname.toLowerCase();
  } catch {
    throw new Error("DATABASE_URL_STABLE is not a valid connection string.");
  }
  if (!host) throw new Error("DATABASE_URL_STABLE has no host.");
  return host;
}

/** Only a masked host is ever printed. */
export function maskedEndpoint(host) {
  return host.replace(/^(ep-)[^.]+/, "$1****");
}

/** Database and user are taken from the supplied string, then checked on the server. */
export function expectedIdentityFromUrl(connectionString) {
  const url = new URL(connectionString);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  const user = decodeURIComponent(url.username);
  if (!database || !user) {
    throw new Error("DATABASE_URL_STABLE must include a database name and user.");
  }
  return { database, user };
}

export function checkEndpoint(host, expectedPrefix) {
  if (!host.startsWith(expectedPrefix)) {
    throw new Error("Endpoint prefix does not match the expected stable branch endpoint.");
  }
}

export function checkIdentity(identity, expected) {
  if (
    String(identity.database ?? "") !== expected.database ||
    String(identity.role ?? "") !== expected.user
  ) {
    throw new Error("Database identity does not match DATABASE_URL_STABLE.");
  }
}

/** Full host, never the masked one, so different branch endpoints get different codes. */
export function confirmationCode(host, database, role) {
  return createHash("sha256")
    .update(`${host}|${database}|${role}`)
    .digest("hex")
    .slice(0, 12);
}

export function requireConfirmation(provided, expected) {
  if (provided !== expected) {
    throw new Error("Refusing to apply: run the fresh preflight and pass its code with --confirm.");
  }
}

/** The stable branch is expected to be empty. Never drop or overwrite anything. */
export function checkExistingObjects({ final, staging, history }) {
  const problems = [];
  for (const [name, exists] of Object.entries(final)) {
    if (exists) problems.push(`final table ${name} already exists`);
  }
  for (const [name, exists] of Object.entries(staging)) {
    if (exists) problems.push(`staging table ${name} already exists`);
  }
  if (history.length > 0) {
    problems.push(`migration_history already contains ${history.length} row(s)`);
  }
  if (problems.length > 0) {
    throw new Error(`Refusing to migrate a non-empty stable branch: ${problems.join("; ")}.`);
  }
}

async function applyMigrations(client, directory, onlyFile) {
  await client.query(
    `CREATE TABLE IF NOT EXISTS migration_history (
       id SERIAL PRIMARY KEY,
       filename TEXT NOT NULL UNIQUE,
       applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
     )`,
  );
  const allFiles = readdirSync(directory)
    .filter((name) => /^\d+_.*\.sql$/.test(name))
    .sort();
  if (onlyFile) {
    if (!/^\d+_.*\.sql$/.test(onlyFile) || !allFiles.includes(onlyFile)) {
      throw new Error(`--only file ${onlyFile} was not found in db/migrations.`);
    }
  }
  const files = onlyFile ? [onlyFile] : allFiles;

  for (const filename of files) {
    const seen = await client.query(
      "SELECT 1 FROM migration_history WHERE filename = $1",
      [filename],
    );
    if (seen.rowCount > 0) continue;

    const sql = readFileSync(path.join(directory, filename), "utf8");
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("INSERT INTO migration_history (filename) VALUES ($1)", [filename]);
      await client.query("COMMIT");
      console.log("Applied migration:", filename);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      const code = error && typeof error === "object" ? error.code : undefined;
      console.error("Migration failed:", filename, "-", typeof code === "string" ? code : "error");
      process.exitCode = 1;
      return;
    }
  }
}

async function readObjectState(client) {
  const final = {};
  for (const name of FINAL_TABLES) {
    const result = await client.query(
      `SELECT to_regclass('public.${name}') IS NOT NULL AS exists`,
    );
    final[name] = Boolean(result.rows[0]?.exists);
  }
  const staging = {};
  for (const name of STAGING_TABLES) {
    const result = await client.query(
      `SELECT to_regclass('staging.${name}') IS NOT NULL AS exists`,
    );
    staging[name] = Boolean(result.rows[0]?.exists);
  }
  const historyTable = await client.query(
    "SELECT to_regclass('public.migration_history') IS NOT NULL AS exists",
  );
  const history = historyTable.rows[0]?.exists
    ? (await client.query("SELECT filename FROM migration_history ORDER BY id")).rows.map(
        (row) => row.filename,
      )
    : [];
  return { final, staging, history };
}

export async function main(argv = process.argv.slice(2), root = ROOT) {
  // All argument and file checks happen BEFORE pg is loaded or Neon is contacted.
  requireStableBranch(argv);
  const opts = requireArgs(argv);
  const connectionString = loadStableConnection(root);
  const host = endpointOf(connectionString);
  checkEndpoint(host, opts.expectEndpoint);
  const expected = expectedIdentityFromUrl(connectionString);

  // pg is loaded only here, after every local safety check has passed.
  const { Client } = await import("pg");
  const client = new Client({ connectionString });
  client.on("error", () => undefined);
  try {
    await client.connect();
    const identityResult = await client.query(
      "SELECT current_database() AS database, current_user AS role",
    );
    const identity = identityResult.rows[0] ?? {};
    checkIdentity(identity, expected);

    const code = confirmationCode(host, identity.database, identity.role);
    const state = await readObjectState(client);
    checkExistingObjects(state);

    console.log("Stable branch safety check:");
    console.log("  branch:", ALLOWED_BRANCH);
    console.log("  host (masked):", maskedEndpoint(host));
    console.log("  database:", identity.database);
    console.log("  user:", identity.role);
    console.log("  confirmation code:", code);
    console.log("  existing final tables:", Object.keys(state.final).filter((k) => state.final[k]).join(", ") || "none");
    console.log("  existing staging tables:", Object.keys(state.staging).filter((k) => state.staging[k]).join(", ") || "none");
    console.log("  migration history rows:", state.history.length);

    if (!opts.isApply) {
      console.log("Stopping before any change. This was a read-only check.");
      return;
    }

    requireConfirmation(opts.confirmation, code);
    console.log(`Applying migrations to ${ALLOWED_BRANCH} only.`);
    await applyMigrations(client, path.join(root, "db", "migrations"), opts.onlyFile);
  } finally {
    await client.end().catch(() => undefined);
  }
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error("Stable migration command stopped safely:", error.message);
    process.exitCode = 1;
  });
}
