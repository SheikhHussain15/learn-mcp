import type { Client } from "pg";
import type { DbEnv } from "./db";
import { forTenant, type TenantContext } from "./tenant";

export type RouterEnv = Env & {
  HYPERDRIVE_ENTERPRISE?: { connectionString?: string };
};

/**
 * The one place that turns a tenant context into a database binding. Tools
 * never see this choice: they get a client whose tenant is already set.
 */
export function bindingForTenant(ctx: TenantContext): "HYPERDRIVE" | "HYPERDRIVE_ENTERPRISE" {
  return ctx.tier === "enterprise" ? "HYPERDRIVE_ENTERPRISE" : "HYPERDRIVE";
}

export async function withTenantClient<T>(
  env: RouterEnv,
  ctx: TenantContext,
  run: (client: Client) => Promise<T>,
): Promise<T> {
  // db.ts imports pg, which the Workers test runtime cannot load while it
  // collects modules, so load it only when a tool actually needs data.
  const { withClient } = await import("./db");
  const dbEnv: DbEnv =
    bindingForTenant(ctx) === "HYPERDRIVE_ENTERPRISE"
      ? { HYPERDRIVE: env.HYPERDRIVE_ENTERPRISE }
      : { HYPERDRIVE: env.HYPERDRIVE };
  return withClient(dbEnv, (client) => forTenant(client, ctx.orgId, run));
}
