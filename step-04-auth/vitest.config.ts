import fs from "node:fs";
import path from "node:path";
import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { configDefaults, defineConfig } from "vitest/config";

const migrationSql = fs.readFileSync(
  path.join(__dirname, "migrations", "0001_better_auth.sql"),
  "utf8",
);

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // Pool 0.23.0 ships an older workerd than this project's Wrangler.
      // Keep production Wrangler config unchanged; cap only the test runtime.
      miniflare: {
        compatibilityDate: "2026-08-22",
        // The test environment has its own D1 storage, so it needs the same
        // schema that wrangler applied to the local dev database.
        bindings: { TEST_MIGRATION_SQL: migrationSql },
      },
    }),
  ],
  test: {
    // Archived previous-attempt code is kept for reference only. Its packages
    // are intentionally not installed, so it must not be part of this suite.
    exclude: [...configDefaults.exclude, "archive-previous-attempt/**"],
    setupFiles: ["./test/setup.ts"],
  },
});
