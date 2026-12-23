import { betterAuth } from "better-auth";
import { buildAuthOptions, type AuthEnv } from "./src/auth-config";

// The schema CLI cannot reach a Cloudflare D1 binding. It only needs the
// plugin list and an empty database to introspect, so this CLI-only instance
// uses a harmless stub. The Worker always uses getAuth(env) with real bindings.
type StubStatement = {
  bind: (...params: unknown[]) => StubStatement;
  all: () => Promise<{ results: unknown[]; meta: Record<string, unknown> }>;
  run: () => Promise<{ results: unknown[]; meta: Record<string, unknown> }>;
  first: () => Promise<unknown>;
};

const emptyResult = { results: [], meta: {} };

const stubD1 = {
  prepare(_sql: string): StubStatement {
    const statement: StubStatement = {
      bind: () => statement,
      all: async () => emptyResult,
      run: async () => emptyResult,
      first: async () => null,
    };
    return statement;
  },
  batch: async (_statements: unknown[]) => [],
  exec: async (_sql: string) => ({ count: 0, duration: 0 }),
};

const cliEnv = {
  AUTH_DB: stubD1,
  BETTER_AUTH_URL: "http://localhost:8787",
  BETTER_AUTH_SECRET: "cli-placeholder-secret",
} as unknown as AuthEnv;

export const auth = betterAuth(buildAuthOptions(cliEnv));
