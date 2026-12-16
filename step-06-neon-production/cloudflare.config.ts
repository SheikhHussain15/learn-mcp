import { bindings, defineConfig } from "cf/config";

// migrations_dir is a CLI option in cf, not a config field. It is supplied with
// `cf d1 migrations apply <database-id> --dir migrations` when we apply migrations.
export default defineConfig({
	worker: {
		name: "learn-mcp-step-06",
		compatibilityDate: "2026-12-14",
		entrypoint: "src/index.ts",
		env: {
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-06-auth",
				id: "367a6f8b-45c5-4ebc-9d48-582ef4262383",
			}),
			// Values are supplied outside this file: .dev.vars locally, Worker
			// secrets when deployed. No credential or connection string lives here.
			BETTER_AUTH_URL: bindings.secret(),
			BETTER_AUTH_SECRET: bindings.secret(),
			// Temporary: kept for the Node migration scripts until the
			// Hyperdrive path has been verified end to end.
			DATABASE_URL: bindings.secret(),
			HYPERDRIVE: bindings.hyperdrive({
				id: "42eb961931cb4cea85a2444b4e4b4d00",
			}),
		},
	},
});
