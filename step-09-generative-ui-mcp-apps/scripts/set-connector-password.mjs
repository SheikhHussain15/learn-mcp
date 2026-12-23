/**
 * Set a freshly generated password for stockroom_connector on both Step 09 Neon
 * branches, and write it into the git-ignored hyperdrive.json and .env files.
 * Never prints the password or any connection string.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { Client } from "pg";

const password = randomBytes(24).toString("hex");
const targets = [
  { name: "shared", url: process.env.DATABASE_URL_SHARED },
  { name: "enterprise", url: process.env.DATABASE_URL_ENTERPRISE },
];
if (targets.some((t) => !t.url)) {
  throw new Error("DATABASE_URL_SHARED and DATABASE_URL_ENTERPRISE must be set in .env.");
}

for (const target of targets) {
  const client = new Client({ connectionString: target.url });
  client.on("error", () => undefined);
  await client.connect();
  try {
    await client.query(`ALTER ROLE stockroom_connector WITH PASSWORD '${password}'`);
    console.log(`${target.name}: stockroom_connector password updated.`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

const body = JSON.parse(readFileSync("hyperdrive.json", "utf8").replace(/^\uFEFF/, ""));
body["origin-password"] = password;
writeFileSync("hyperdrive.json", JSON.stringify(body, null, 2) + "\n", "utf8");
console.log("hyperdrive.json: origin-password updated.");

const envText = readFileSync(".env", "utf8");
const connectorUrl = (ownerUrl) => {
  const url = new URL(ownerUrl);
  url.username = "stockroom_connector";
  url.password = password;
  return url.toString();
};
const keys = [
  ["CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE", targets[0].url],
  ["CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_ENTERPRISE", targets[1].url],
];
let updated = envText;
for (const [key, ownerUrl] of keys) {
  const value = connectorUrl(ownerUrl);
  const pattern = new RegExp(`^${key}=.*$`, "m");
  if (!pattern.test(updated)) throw new Error(`Missing ${key} in .env`);
  updated = updated.replace(pattern, () => `${key}=${value}`);
}
writeFileSync(".env", updated, "utf8");
console.log(".env: local Hyperdrive connector strings updated.");
