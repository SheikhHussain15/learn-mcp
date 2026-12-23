/**
 * Run scripts/embed.mjs using the local `cf` OAuth token (which has Workers AI
 * scope) when WORKERS_AI_API_TOKEN is not set in .dev.vars. The token is read
 * into memory only and never printed or written to the repo.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

const placeholder = /replace-with/;
if (!process.env.WORKERS_AI_API_TOKEN || placeholder.test(process.env.WORKERS_AI_API_TOKEN)) {
  const configPath = path.join(
    process.env.APPDATA ?? "",
    "xdg.config",
    "cloudflare",
    "config",
    "default.json",
  );
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  if (!config.oauth_token) throw new Error("No cf OAuth token found locally.");
  process.env.WORKERS_AI_API_TOKEN = config.oauth_token;
}

await import("./embed.mjs");
