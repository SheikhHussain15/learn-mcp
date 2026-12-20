import { Client } from "pg";

// The Worker receives its Neon connection string from the Hyperdrive binding,
// not from a secret. Optional so the missing-binding case fails with a clear
// error before the real binding is configured.
export type DbEnv = { HYPERDRIVE?: { connectionString?: string } };

// A client is put in this set only while withClient is closing it. The error
// listener uses that to tell expected cleanup from a real connection failure.
const endingClients = new WeakSet<Client>();

const REDACTIONS: RegExp[] = [
  /[a-z][a-z0-9+.-]*:\/\/[^\s]+/gi,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  /\b(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\b/g,
  /\b(?:password|passwd|pwd|token|secret|host|hostname|database_url|dsn|connectionstring)\b\s*[:=]\s*[^\s,;]+/gi,
];

/** Remove URLs, hosts, emails and key=value secrets before anything is logged. */
export function sanitizeErrorText(value: string): string {
  let text = value.replace(/[\r\n\t]+/g, " ");
  for (const pattern of REDACTIONS) {
    text = text.replace(pattern, "[redacted]");
  }
  return text.slice(0, 120);
}

export type PgErrorKind =
  | "expected-cleanup"
  | "unexpected-cleanup"
  | "unexpected-connection";

/**
 * Decide what an error event means. Errors seen while closing the client are
 * only "expected" when their message is a known socket-close message; every
 * other cleanup error is still reported as unexpected.
 */
export function describePgClientError(
  error: unknown,
  ending: boolean,
): { kind: PgErrorKind; name: string; message: string } {
  const actual = error instanceof Error ? error : null;
  const name = sanitizeErrorText(actual?.name ?? "Error");
  const rawMessage =
    actual?.message ??
    (typeof error === "string" ? error : "no message");
  const message = sanitizeErrorText(rawMessage);
  const expectedClose =
    /connection terminated|socket|closed|close|hang up|econnreset|epipe/i.test(message);

  const kind: PgErrorKind = ending
    ? expectedClose
      ? "expected-cleanup"
      : "unexpected-cleanup"
    : "unexpected-connection";
  return { kind, name, message };
}

/** Never let a logging failure turn a successful tool response into an error. */
function logClientError(client: Client, error: unknown): void {
  try {
    const { kind, name, message } = describePgClientError(
      error,
      endingClients.has(client),
    );
    const line = `Neon pg ${kind}: ${name}: ${message}`;
    if (kind === "expected-cleanup") {
      console.debug(line);
    } else {
      console.error(line);
    }
  } catch {
    // Logging is best-effort only.
  }
}

/**
 * Create one pg client for one request. The connection string comes only from
 * the Hyperdrive binding; it is never taken from a tool argument and never logged.
 */
export function createClient(env: DbEnv): Client {
  const connectionString =
    typeof env.HYPERDRIVE?.connectionString === "string"
      ? env.HYPERDRIVE.connectionString.trim()
      : "";
  if (!connectionString) {
    throw new Error("The sales database is not configured.");
  }

  let client: Client;
  try {
    // Neon requires TLS. sslmode is carried by the connection string itself.
    client = new Client({ connectionString });
  } catch {
    throw new Error("The sales database connection settings are invalid.");
  }

  // A Worker can lose an idle socket. pg reports that through an 'error'
  // event; without a listener it becomes an unhandled error.
  client.on("error", (error: unknown) => logClientError(client, error));
  return client;
}

/** Connect, run one piece of work, and always close the client afterwards. */
export async function withClient<T>(
  env: DbEnv,
  run: (client: Client) => Promise<T>,
): Promise<T> {
  const client = createClient(env);
  try {
    await client.connect();
    return await run(client);
  } finally {
    endingClients.add(client);
    await client.end().catch(() => undefined);
  }
}

/** Errors returned to a model must never carry database connection details. */
export function safeDatabaseError(): Error {
  return new Error("The sales database is unavailable. Please try again shortly.");
}
