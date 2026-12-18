import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";

// This runner may only ever target the Step 06 development branch.
// The complete hostname must be supplied with --expect-host and is checked
// before any connection is made.
const ALLOWED_BRANCH = "step-07-dev";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function requireDevBranch() {
  const at = process.argv.indexOf("--branch");
  if (at < 0 || process.argv[at + 1] !== ALLOWED_BRANCH) {
    throw new Error(`Refusing to run: this script only accepts --branch ${ALLOWED_BRANCH}.`);
  }
}

function arg(name) {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

/** Optional --only <filename> narrows an apply to one numbered file. */
function requestedOnlyFile() {
  const at = process.argv.indexOf("--only");
  if (at < 0) return null;
  const filename = process.argv[at + 1];
  if (typeof filename !== "string" || !/^\d+_.*\.sql$/.test(filename)) {
    throw new Error("--only needs a numbered .sql filename from db/migrations.");
  }
  const available = readdirSync(path.join(ROOT, "db", "migrations"))
    .filter((name) => /^\d+_.*\.sql$/.test(name));
  if (!available.includes(filename)) {
    throw new Error(`--only file ${filename} was not found in db/migrations.`);
  }
  return filename;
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

/** The complete hostname (not a secret); used to verify the intended branch. */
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

async function applyMigrations(client, onlyFile) {
  // Created here only, at apply time. Stage 4 never calls this function.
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
  // --only restricts the run; it never allows a different branch or skips
  // the transaction and history checks below.
  const files = onlyFile ? [onlyFile] : allFiles;

  for (const filename of files) {
    const seen = await client.query(
      "SELECT 1 FROM migration_history WHERE filename = $1",
      [filename],
    );
    if (seen.rowCount > 0) continue;

    const sql = readFileSync(path.join(directory, filename), "utf8");
    // The SQL and its history row succeed or fail together.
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
  requireDevBranch();
  const expectHost = arg("--expect-host");
  if (!expectHost) {
    throw new Error("--expect-host <complete-database-hostname> is required for all migration commands.");
  }
  const onlyFile = requestedOnlyFile();

  const isApply = process.argv.includes("--apply");
  const isPing = process.argv.includes("--ping");
  const confirmAt = process.argv.indexOf("--confirm");
  const confirmation = confirmAt >= 0 ? process.argv[confirmAt + 1] : undefined;

  const connectionString = loadLocalVars().DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is missing from .dev.vars.");
  }

  // Verify the full hostname before connecting; a masked host cannot tell
  // two branches of the same Neon project apart.
  const host = databaseHost(connectionString);
  if (host !== expectHost) {
    throw new Error("Database host does not match --expect-host. Refusing to connect.");
  }

  const client = new Client({ connectionString });
  client.on("error", () => undefined);
  try {
    await client.connect();

    if (isPing) {
      await client.query("SELECT 1");
      console.log("Connected to Neon with a read-only check. No changes were made.");
      console.log("  host:", host);
      return;
    }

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

    if (!isApply) {
      console.log(
        "Stopping before any change. Compare the details above with step-07-dev in the Neon console, then ask for approval to apply.",
      );
      return;
    }

    // A code from the preflight must be supplied by a person who checked it.
    if (confirmation !== fingerprint) {
      console.error(
        "Refusing to apply: run the preflight first and pass its confirmation code with --confirm.",
      );
      process.exitCode = 1;
      return;
    }

    console.log(
      onlyFile
        ? `Applying only ${onlyFile} to the confirmed development branch.`
        : "Applying migrations to the confirmed development branch only.",
    );
    await applyMigrations(client, onlyFile);
  } finally {
    await client.end().catch(() => undefined);
  }
}

main().catch(() => {
  console.error("Migration command failed.");
  process.exitCode = 1;
});
