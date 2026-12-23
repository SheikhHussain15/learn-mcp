import { bindings, defineConfig } from "cf/config";

// migrations_dir is a CLI option in cf, not a config field. It is supplied with
// `cf d1 migrations apply <database-id> --dir migrations` when we apply migrations.
export default defineConfig({
	worker: {
		name: "learn-mcp-step-09",
		compatibilityDate: "2026-12-20",
		entrypoint: "src/index.ts",
		env: {
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-09-auth",
				// Step 09's own sign-in database, created in the learner's account.
				id: "91299892-94f7-404e-b3e0-6383a1eb9d33",
			}),
			// Per-company settings cache. Every key is built with tenantKey().
			COMPANY_SETTINGS: bindings.kv({
				id: "6ce796186e5a4a448b748af7ad700802",
			}),
			// Values are supplied outside this file: .dev.vars locally, Worker
			// secrets when deployed. No credential or connection string lives here.
			BETTER_AUTH_URL: bindings.secret(),
			BETTER_AUTH_SECRET: bindings.secret(),
			// Step 09 shared-tier Hyperdrive to the step-09 Neon branch,
			// with query caching disabled.
			HYPERDRIVE: bindings.hyperdrive({
				// Shared tier for the step-09 Neon branch, query caching off.
				id: "9014967be90b4edf8447e24fdbc49119",
			}),
			// Enterprise tier reaches its own Neon database through this config.
			HYPERDRIVE_ENTERPRISE: bindings.hyperdrive({
				// Dedicated tier for the step-09-enterprise branch, caching off.
				id: "6cdb1da6552d46cf94f4a012e3a54f44",
			}),
			// bge-m3 runs beside the Worker. The same model embeds passages,
			// product descriptions and questions.
			AI: bindings.ai(),
			// "test" selects the deterministic embedder in CI. No secret here.
			EMBEDDING_PROVIDER: bindings.text("workers-ai"),
		},
	},
});
