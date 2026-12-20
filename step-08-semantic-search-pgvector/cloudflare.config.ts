import { bindings, defineConfig } from "cf/config";

// migrations_dir is a CLI option in cf, not a config field. It is supplied with
// `cf d1 migrations apply <database-id> --dir migrations` when we apply migrations.
export default defineConfig({
	worker: {
		name: "learn-mcp-step-08",
		compatibilityDate: "2026-12-18",
		entrypoint: "src/index.ts",
		env: {
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-08-auth",
				// Step 08's own sign-in database, created in the learner's account.
				id: "b481b6c5-3743-4bbb-bbb2-f416f3ccc6cc",
			}),
			// Per-company settings cache. Every key is built with tenantKey().
			COMPANY_SETTINGS: bindings.kv({
				id: "a37f75f32ec34184865ba3c1df40fb0d",
			}),
			// Values are supplied outside this file: .dev.vars locally, Worker
			// secrets when deployed. No credential or connection string lives here.
			BETTER_AUTH_URL: bindings.secret(),
			BETTER_AUTH_SECRET: bindings.secret(),
			// Step 08 shared-tier Hyperdrive to the step-08 Neon branch,
			// with query caching disabled.
			HYPERDRIVE: bindings.hyperdrive({
				// Shared tier for the step-08 Neon branch, query caching off.
				id: "31c61b60d1b64961a306ef85e5980077",
			}),
			// Enterprise tier reaches its own Neon database through this config.
			HYPERDRIVE_ENTERPRISE: bindings.hyperdrive({
				// Dedicated tier for the step-08-enterprise branch, caching off.
				id: "182b9297606b4b05b86c138ccd98a875",
			}),
			// bge-m3 runs beside the Worker. The same model embeds passages,
			// product descriptions and questions.
			AI: bindings.ai(),
			// "test" selects the deterministic embedder in CI. No secret here.
			EMBEDDING_PROVIDER: bindings.text("workers-ai"),
		},
	},
});
