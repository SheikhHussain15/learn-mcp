/**
 * Local diagnostic for hyperdrive.json credentials. Prints only success or an
 * error code; never prints the password or connection string.
 */
import { readFileSync } from "node:fs";
import { Client } from "pg";

const b = JSON.parse(readFileSync("hyperdrive.json", "utf8").replace(/^\uFEFF/, ""));
const raw = b["origin-password"] ?? "";
const candidates = [raw, raw.trim(), raw.trim().replace(/^['"]|['"]$/g, "")];

for (const [index, password] of candidates.entries()) {
  const client = new Client({
    host: b["origin-host"],
    port: Number(b["origin-port"] ?? 5432),
    user: b["origin-user"],
    password,
    database: b["origin-database"],
    ssl: { rejectUnauthorized: false },
  });
  try {
    await client.connect();
    const result = await client.query("SELECT current_user AS role");
    console.log(`candidate ${index}: OK as ${result.rows[0].role}`);
    await client.end();
    process.exit(0);
  } catch (error) {
    console.log(`candidate ${index}: failed (${error.code ?? "unknown"})`);
  } finally {
    await client.end().catch(() => undefined);
  }
}
console.log("No candidate matched the Neon role password.");
process.exit(1);
