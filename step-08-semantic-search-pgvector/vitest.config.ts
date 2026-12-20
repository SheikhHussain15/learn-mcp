import fs from "node:fs";
import path from "node:path";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { configDefaults, defineConfig } from "vitest/config";

// Set this in .env (local) or as a CI secret to let the inherited Neon
// integration tests reach a database. Without it, unit tests still run with
// fake clients; the handful of write-to-Neon tests will report their need.
const localHyperdrive =
  process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE ??
  "postgresql://test:test@localhost:5432/step08-test";

const authMigrationSql = fs.readFileSync(
  path.join(__dirname, "migrations", "0001_better_auth.sql"),
  "utf8",
);
const tenantsMigrationSql = fs.readFileSync(
  path.join(__dirname, "migrations", "0002_tenants.sql"),
  "utf8",
);
const ssoMigrationSql = fs.readFileSync(
  path.join(__dirname, "migrations", "0003_sso_provider.sql"),
  "utf8",
);

export default defineConfig({
  plugins: [
    cloudflareTest({
      // Load bindings, entrypoint and compatibility date from cloudflare.config.ts.
      config: true,
      // Unit tests use local bindings only: no network and no Cloudflare login.
      remoteBindings: false,
      miniflare: {
        // Hyperdrive needs a local connection string when remote bindings are
        // off. These are dummy URLs: the unit tests use fake pg clients and
        // never open a connection, so no real credentials belong here.
        hyperdrives: {
          HYPERDRIVE: localHyperdrive,
          HYPERDRIVE_ENTERPRISE: localHyperdrive,
        },
        // The test environment has its own D1 storage, so it needs the auth
        // schema that a real database gets from its migrations. The deterministic
        // embedder keeps CI independent of Workers AI.
        bindings: {
          TEST_MIGRATION_SQL: authMigrationSql,
          TEST_TENANTS_SQL: tenantsMigrationSql,
          TEST_SSO_SQL: ssoMigrationSql,
          EMBEDDING_PROVIDER: "test",
          // Dummy values for local tests only: no real secret or connection
          // string ever lives in this file.
          BETTER_AUTH_URL: "http://localhost:8787",
          BETTER_AUTH_SECRET: "test-only-secret-not-for-deployment",
          DATABASE_URL: "postgresql://test:test@localhost:5432/step08-test",
        },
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
