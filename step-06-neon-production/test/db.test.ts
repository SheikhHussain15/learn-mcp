import { afterEach, expect, test, vi } from "vitest";

// The Workers test runtime cannot load pg's CommonJS entry point. These are
// unit tests of our own config and logging logic, so a small fake client is
// enough. It can emit an error during end() to simulate socket cleanup.
vi.mock("pg", () => {
  class FakeClient {
    static endError: unknown = null;
    private listeners: Record<string, Array<(error?: unknown) => void>> = {};

    constructor(_options: unknown) {}

    on(event: string, handler: (error?: unknown) => void) {
      (this.listeners[event] ??= []).push(handler);
      return this;
    }

    emit(event: string, error?: unknown) {
      for (const handler of this.listeners[event] ?? []) handler(error);
    }

    listenerCount(event: string) {
      return (this.listeners[event] ?? []).length;
    }

    async connect() {}

    async query(_sql: string, _params?: unknown[]) {
      return { rows: [{ ok: true }], rowCount: 1 };
    }

    async end() {
      if (FakeClient.endError) this.emit("error", FakeClient.endError);
    }
  }
  return { Client: FakeClient };
});

const {
  createClient,
  describePgClientError,
  safeDatabaseError,
  sanitizeErrorText,
  withClient,
} = await import("../src/db");
const { Client } = await import("pg");
const fakeClientClass = Client as unknown as { endError: unknown };

afterEach(() => {
  fakeClientClass.endError = null;
  vi.restoreAllMocks();
});

test("a missing connection string gives a short, safe error", () => {
  expect(() => createClient({})).toThrowError(/not configured/);
});

test("an empty connection string gives a short, safe error", () => {
  expect(() => createClient({ HYPERDRIVE: { connectionString: "   " } })).toThrowError(/not configured/);
});

test("every client gets an error listener before it connects", () => {
  const client = createClient({
    HYPERDRIVE: {
      connectionString: "postgresql://user:example@localhost/db?sslmode=require",
    },
  });
  expect(client.listenerCount("error")).toBe(1);
});

test("errors shown to the model do not carry connection details", () => {
  const message = safeDatabaseError().message;
  expect(message).not.toContain("postgresql://");
  expect(message).not.toContain("password");
});

test("an expected socket-close error during cleanup is identified", () => {
  const result = describePgClientError(new Error("Connection terminated"), true);
  expect(result.kind).toBe("expected-cleanup");
  expect(result.name).toBe("Error");
  expect(result.message).toBe("Connection terminated");
  expect(result.message).not.toContain("unknown");
});

test("an unexpected cleanup error is not treated as harmless", () => {
  const result = describePgClientError(new Error("Backend protocol corrupted"), true);
  expect(result.kind).toBe("unexpected-cleanup");
  expect(result.message).toContain("corrupted");
});

test("an error without a code property is still described", () => {
  const error = new Error("socket hang up");
  expect((error as { code?: unknown }).code).toBeUndefined();
  expect(describePgClientError(error, true).kind).toBe("expected-cleanup");
});

test("connection details are redacted from log text", () => {
  const text = sanitizeErrorText(
    "connect postgresql://user:secret@ep-abc.c-5.ap-southeast-1.aws.neon.tech/db password=secret token=abc123",
  );
  expect(text).toContain("[redacted]");
  expect(text).not.toContain("postgresql://");
  expect(text).not.toContain("neon.tech");
  expect(text).not.toContain("password");
  expect(text).not.toContain("token");
  expect(text).not.toContain("secret");
});

test("a successful query stays successful when cleanup emits an expected error", async () => {
  const debugLines: string[] = [];
  vi.spyOn(console, "debug").mockImplementation((line?: unknown) => {
    debugLines.push(String(line));
  });
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  fakeClientClass.endError = new Error("Connection terminated");

  const rows = await withClient({ HYPERDRIVE: { connectionString: "postgresql://u:p@example.db/db" } }, (client) =>
    client.query("SELECT 1").then((result) => result.rows),
  );

  expect(rows).toEqual([{ ok: true }]);
  expect(debugLines.some((line) => line.includes("expected-cleanup"))).toBe(true);
  expect(debugLines.some((line) => line.includes("unknown"))).toBe(false);
  expect(errorSpy).not.toHaveBeenCalled();
});

test("a logging failure cannot break a successful response", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {
    throw new Error("logger unavailable");
  });
  fakeClientClass.endError = new Error("Backend protocol corrupted");

  const rows = await withClient({ HYPERDRIVE: { connectionString: "postgresql://u:p@example.db/db" } }, (client) =>
    client.query("SELECT 1").then((result) => result.rows),
  );

  expect(rows).toEqual([{ ok: true }]);
});
