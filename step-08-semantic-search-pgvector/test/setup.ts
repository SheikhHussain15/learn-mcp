/// <reference types="@cloudflare/vitest-plugin/types" />

import { env } from "cloudflare:test";
import { beforeAll } from "vitest";

type TestEnv = Env & {
  TEST_MIGRATION_SQL: string;
  TEST_TENANTS_SQL: string;
  TEST_SSO_SQL: string;
};

async function ensureTable(testEnv: TestEnv, name: string, sql: string): Promise<void> {
  const existing = await testEnv.AUTH_DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
  )
    .bind(name)
    .all();
  if (existing.results.length === 0) {
    await testEnv.AUTH_DB.exec(sql);
  }
}

beforeAll(async () => {
  const testEnv = env as TestEnv;
  await ensureTable(testEnv, "user", testEnv.TEST_MIGRATION_SQL);
  await ensureTable(testEnv, "tenants", testEnv.TEST_TENANTS_SQL);
  await ensureTable(testEnv, "ssoProvider", testEnv.TEST_SSO_SQL);
});
