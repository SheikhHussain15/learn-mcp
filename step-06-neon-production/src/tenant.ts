import type { Client } from "pg";

/**
 * Every business query runs in one transaction with the company set only for
 * that transaction. withClient returns the connection to the pool afterwards,
 * so no company can leak into the next request.
 */
export async function forTenant<T>(
  client: Client,
  orgId: string,
  run: (client: Client) => Promise<T>,
): Promise<T> {
  await client.query("BEGIN");
  try {
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}
