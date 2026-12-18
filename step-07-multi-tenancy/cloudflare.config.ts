import { bindings, defineConfig } from "cf/config";

// migrations_dir is a CLI option in cf, not a config field. It is supplied with
// `cf d1 migrations apply <database-id> --dir migrations` when we apply migrations.
export default defineConfig({
	worker: {
		name: "learn-mcp-step-07",
		compatibilityDate: "2026-12-17",
		entrypoint: "src/index.ts",
		env: {
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-07-auth",
				// Step 07's own sign-in database, created in the learner's account.
				id: "ea812855-7c5f-41c7-bfe8-d7284d59fd6e",
			}),
			// Per-company settings cache. Every key is built with tenantKey().
			COMPANY_SETTINGS: bindings.kv({
				id: "567a2b1138794c3ab917561483835800",
			}),
			// Values are supplied outside this file: .dev.vars locally, Worker
			// secrets when deployed. No credential or connection string lives here.
			BETTER_AUTH_URL: bindings.secret(),
			BETTER_AUTH_SECRET: bindings.secret(),
			// Temporary: kept for the Node migration scripts until the
			// Hyperdrive path has been verified end to end.
			DATABASE_URL: bindings.secret(),
			// Step 07 shared-tier Hyperdrive to the step-07 Neon branch,
			// with query caching disabled.
			HYPERDRIVE: bindings.hyperdrive({
				id: "6c03245db90748c3897f3e924d241bc6",
			}),
			// Enterprise tier reaches its own Neon database through this config.
			HYPERDRIVE_ENTERPRISE: bindings.hyperdrive({
				id: "16fe014734ba4cb5b3468c40ac773a99",
			}),
		},
	},
});
