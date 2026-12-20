import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";

// Read-only verification of the least-privilege Worker role. It connects only
// after an explicit branch identity preflight that a person confirms.
// It never prints a connection string, password or other secret.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROLE = "stockroom_connector";
const TABLES = ["customers", "categories", "products", "orders", "order_items"];
const PRIVILEGES = ["SELECT", "INSERT", "UPDATE", "DELETE"];
const FORBIDDEN_ROLES = [
  "neon_superuser",
  "pg_read_all_data",
  "pg_write_all_data",
  "pg_monitor",
];
const BRANCHES = ["step-08-dev", "step-08"];
const WRITE_WORD =
  /\b(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|TRUNCATE|MERGE|COPY|VACUUM|GRANT|REVOKE)\b/i;

function arg(name) {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

/** Local dev values only; never printed. Production uses PROD_DATABASE_URL. */
function loadLocalVars() {
  const values = {};
  for (const line of readFileSync(path.join(ROOT, ".dev.vars"), "utf8").split(/\r?\n/)) {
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

function assertReadOnly(sql) {
  if (!/^\s*(SELECT|WITH|EXPLAIN)\b/i.test(sql) || WRITE_WORD.test(sql)) {
    throw new Error("Refusing a non-read-only SQL statement.");
  }
}

function report(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  return ok;
}

async function main() {
  const branch = arg("--branch");
  if (!BRANCHES.includes(branch)) {
    throw new Error(`--branch must be one of: ${BRANCHES.join(", ")}.`);
  }

  // The expected identity is supplied by a person, not assumed from the branch.
  const expectHost = arg("--expect-host");
  const expectDatabase = arg("--expect-database");
  const expectRole = arg("--expect-role");
  if (!expectHost || !expectDatabase || !expectRole) {
    throw new Error("--expect-host, --expect-database and --expect-role are all required.");
  }

  const connectionString =
    branch === "step-08-dev"
      ? loadLocalVars().DATABASE_URL
      : process.env.PROD_DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      branch === "step-08-dev"
        ? "DATABASE_URL is missing from .dev.vars."
        : "PROD_DATABASE_URL is missing from the shell environment.",
    );
  }

  const host = databaseHost(connectionString);
  if (host !== expectHost) {
    throw new Error("Database host does not match --expect-host. Refusing to connect.");
  }

  const client = new Client({ connectionString });
  client.on("error", () => undefined); // never log driver details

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

    const identity = (
      await query("SELECT current_database() AS database, current_user AS role")
    )[0];
    const fingerprint = createHash("sha256")
      .update(`${host}|${identity?.database}|${identity?.role}`)
      .digest("hex")
      .slice(0, 12);

    console.log("Branch:", branch);
    console.log("Host:", host);
    console.log("Database:", identity?.database);
    console.log("Role:", identity?.role);
    console.log("Confirmation code:", fingerprint);

    if (identity?.database !== expectDatabase || identity?.role !== expectRole) {
      throw new Error("Database identity does not match the expected values. Refusing to continue.");
    }

    const confirm = arg("--confirm");
    if (confirm !== fingerprint) {
      console.log("Preflight only. Re-run with --confirm <code> after checking the identity above.");
      return;
    }

    const attrs = (
      await query(
        "SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication FROM pg_roles WHERE rolname = $1",
        [ROLE],
      )
    )[0];
    check("connector role exists", Boolean(attrs));
    if (!attrs) throw new Error(`Role ${ROLE} does not exist.`);

    check("role can log in", attrs.rolcanlogin === true);
    check("rolbypassrls is false", attrs.rolbypassrls === false);
    check("not a superuser", attrs.rolsuper === false);
    check("no CREATEDB", attrs.rolcreatedb === false);
    check("no CREATEROLE", attrs.rolcreaterole === false);
    check("no REPLICATION", attrs.rolreplication === false);

    for (const forbidden of FORBIDDEN_ROLES) {
      const rows = await query("SELECT pg_has_role($1, $2, 'MEMBER') AS member", [
        ROLE,
        forbidden,
      ]);
      check(`not a member of ${forbidden}`, rows[0]?.member === false);
    }

    const owned = await query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tableowner = $1",
      [ROLE],
    );
    const ownedBusiness = owned
      .map((row) => row.tablename)
      .filter((name) => TABLES.includes(name));
    check("owns no business tables", ownedBusiness.length === 0, ownedBusiness.join(", "));

    check(
      "has CONNECT on the current database",
      (await query("SELECT has_database_privilege($1, current_database(), 'CONNECT') AS ok", [ROLE]))[0]?.ok === true,
    );
    check(
      "no CREATE on the database",
      (await query("SELECT has_database_privilege($1, current_database(), $2) AS ok", [ROLE, "CREATE"]))[0]?.ok === false,
    );
    check(
      "has USAGE on schema public",
      (await query("SELECT has_schema_privilege($1, 'public', 'USAGE') AS ok", [ROLE]))[0]?.ok === true,
    );
    check(
      "no CREATE on schema public",
      (await query("SELECT has_schema_privilege($1, $2, $3) AS ok", [ROLE, "public", "CREATE"]))[0]?.ok === false,
    );
    check(
      "no USAGE on schema staging",
      (await query("SELECT has_schema_privilege($1, 'staging', 'USAGE') AS ok", [ROLE]))[0]?.ok === false,
    );

    for (const table of TABLES) {
      const relation = `public.${table}`;
      for (const privilege of PRIVILEGES) {
        const rows = await query("SELECT has_table_privilege($1, $2, $3) AS ok", [
          ROLE,
          relation,
          privilege,
        ]);
        check(`${table}: ${privilege}`, rows[0]?.ok === true);
      }
      const truncate = await query("SELECT has_table_privilege($1, $2, $3) AS ok", [
        ROLE,
        relation,
        "TRUNCATE",
      ]);
      check(`${table}: no TRUNCATE`, truncate[0]?.ok === false);
    }

    console.log(`\nTOTAL: ${failures} failure(s).`);
    if (failures > 0) process.exitCode = 1;
  } finally {
    await client.end().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(
    "Role check failed:",
    error instanceof Error ? error.message : "unknown error",
  );
  process.exitCode = 1;
});
