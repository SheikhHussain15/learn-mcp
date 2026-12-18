import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";

// Separate, explicitly guarded runner for the production branch only.
// The development runner (scripts/migrate.mjs) stays dev-only.
// No connection string or password is stored in this file.
const ALLOWED_BRANCH = "step-07";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function requireProdBranch() {
  const at = process.argv.indexOf("--branch");
  if (at < 0 || process.argv[at + 1] !== ALLOWED_BRANCH) {
    throw new Error(`Refusing to run: this script only accepts --branch ${ALLOWED_BRANCH}.`);
  }
}

function arg(name) {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

function databaseHost(connectionString) {
  try {
    return new URL(connectionString).hostname;
  } catch {
    return "(unknown host)";
  }
}

function codeOf(error) {
  const code = error && typeof error === "object" ? error.code : undefined;
  return typeof code === "string" ? code : "unknown";
}

function requestedOnlyFile() {
  const filename = arg("--only");
  if (filename === undefined) return null;
  if (!/^\d+_.*\.sql$/.test(filename)) {
    throw new Error("--only needs a numbered .sql filename from db/migrations.");
  }
  const available = readdirSync(path.join(ROOT, "db", "migrations"))
    .filter((name) => /^\d+_.*\.sql$/.test(name));
  if (!available.includes(filename)) {
    throw new Error(`--only file ${filename} was not found in db/migrations.`);
  }
  return filename;
}

async function applyMigrations(client, onlyFile) {
  await client.query(
    `CREATE TABLE IF NOT EXISTS migration_history (
       id SERIAL PRIMARY KEY,
       filename TEXT NOT NULL UNIQUE,
       applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
     )`,
  );

  const directory = path.join(ROOT, "db", "migrations");
  const allFiles = readdirSync(directory)
    .filter((name) => /^\d+_.*\.sql$/.test(name))
    .sort();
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
      console.error("Migration failed:", filename, "-", codeOf(error));
      process.exitCode = 1;
      return;
    }
  }
}

async function main() {
  requireProdBranch();

  const expectHost = arg("--expect-host");
  const expectDatabase = arg("--expect-database");
  const expectRole = arg("--expect-role");
  if (!expectHost || !expectDatabase || !expectRole) {
    throw new Error("--expect-host, --expect-database and --expect-role are all required.");
  }

  const onlyFile = requestedOnlyFile();
  const isApply = process.argv.includes("--apply");
  const confirmation = arg("--confirm");

  const connectionString = process.env.PROD_DATABASE_URL;
  if (!connectionString) {
    throw new Error("PROD_DATABASE_URL is missing from the shell environment.");
  }

  // Full hostname check before connecting; masked hosts cannot tell branches apart.
  const host = databaseHost(connectionString);
  if (host !== expectHost) {
    throw new Error("Database host does not match --expect-host. Refusing to connect.");
  }

  const client = new Client({ connectionString });
  client.on("error", () => undefined); // never log driver details
  try {
    await client.connect();

    const identity = await client.query(
      "SELECT current_database() AS database, current_user AS role, version() AS version",
    );
    const row = identity.rows[0] ?? {};
    const database = String(row.database ?? "(unknown)");
    const role = String(row.role ?? "(unknown)");
    const fingerprint = createHash("sha256")
      .update(`${host}|${database}|${role}`)
      .digest("hex")
      .slice(0, 12);

    console.log("Connected database identity:");
    console.log("  host:", host);
    console.log("  database:", database);
    console.log("  role:", role);
    console.log("  confirmation code:", fingerprint);
    if (onlyFile) console.log("  selected migration:", onlyFile);

    if (database !== expectDatabase || role !== expectRole) {
      throw new Error("Database identity does not match the expected values. Refusing to continue.");
    }

    if (!isApply) {
      console.log(
        "Stopping before any change. Compare the details above with step-07 in the Neon console, then ask for approval to apply.",
      );
      return;
    }

    if (confirmation !== fingerprint) {
      console.error(
        "Refusing to apply: run the production preflight first and pass its confirmation code with --confirm.",
      );
      process.exitCode = 1;
      return;
    }

    console.log(
      onlyFile
        ? `Applying only ${onlyFile} to the confirmed production branch.`
        : "Applying migrations to the confirmed production branch only.",
    );
    await applyMigrations(client, onlyFile);
  } finally {
    await client.end().catch(() => undefined);
  }
}

main().catch(() => {
  console.error("Production migration command failed.");
  process.exitCode = 1;
});
