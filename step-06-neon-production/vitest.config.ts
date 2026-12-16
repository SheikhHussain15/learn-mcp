import fs from "node:fs";
import path from "node:path";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { configDefaults, defineConfig } from "vitest/config";

const migrationSql = fs.readFileSync(
  path.join(__dirname, "migrations", "0001_better_auth.sql"),
  "utf8",
);

export default defineConfig({
  plugins: [
    cloudflareTest({
      // Load bindings, entrypoint and compatibility date from cloudflare.config.ts.
      config: true,
      miniflare: {
        // The test environment has its own D1 storage, so it needs the auth
        // schema that a real database gets from its migrations.
        bindings: { TEST_MIGRATION_SQL: migrationSql },
      },
    }),
  ],
  resolve: {
    alias: { "zod/v4": "zod" },
  },
  test: {
    // Archived previous-attempt code is kept for reference only. Its packages
    // are intentionally not installed, so it must not be part of this suite.
    exclude: [...configDefaults.exclude, "archive-previous-attempt/**"],
    setupFiles: ["./test/setup.ts"],
  },
});
