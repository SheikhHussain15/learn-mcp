/**
 * Write the git-ignored .env.step09-secrets file for the first deploy from
 * local .dev.vars. Prints only a confirmation; never prints secret values.
 */
import { readFileSync, writeFileSync } from "node:fs";

const devVars = readFileSync(".dev.vars", "utf8");
const secret = devVars
  .split(/\r?\n/)
  .map((line) => line.trim())
  .find((line) => line.startsWith("BETTER_AUTH_SECRET="))
  ?.slice("BETTER_AUTH_SECRET=".length)
  .trim();

if (!secret || secret.includes("replace-with")) {
  throw new Error("BETTER_AUTH_SECRET is missing or still a placeholder in .dev.vars.");
}

const body = [
  "BETTER_AUTH_URL=https://learn-mcp-step-09.hr7730774.workers.dev",
  `BETTER_AUTH_SECRET=${secret}`,
].join("\n") + "\n";

writeFileSync(".env.step09-secrets", body, "utf8");
console.log("Wrote .env.step09-secrets (git-ignored; values not displayed).");
