/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { env } from "cloudflare:test";
import { beforeAll } from "vitest";

type TestEnv = Env & { TEST_MIGRATION_SQL: string };

beforeAll(async () => {
  const testEnv = env as TestEnv;
  const existing = await testEnv.AUTH_DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user'",
  ).all();
  if (existing.results.length === 0) {
    await testEnv.AUTH_DB.exec(testEnv.TEST_MIGRATION_SQL);
  }
});
