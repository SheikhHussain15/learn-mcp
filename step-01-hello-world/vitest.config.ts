import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // Pool 0.23.0 ships an older workerd than this project's Wrangler.
      // Keep production Wrangler config unchanged; cap only the test runtime.
      miniflare: { compatibilityDate: "2026-08-22" },
    }),
  ],
});
