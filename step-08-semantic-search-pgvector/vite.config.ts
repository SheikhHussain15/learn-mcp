import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [cloudflare()],
	resolve: {
		// Better Auth bundles can load two Zod copies (zod and zod/v4). Point
		// zod/v4 at zod so the runtime does not throw "ZodLazy is not a constructor".
		alias: { "zod/v4": "zod" },
	},
});
