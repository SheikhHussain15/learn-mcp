import type { TenantContext } from "./tenant";
import { tenantKey } from "./tenant";
import { withTenantClient, type RouterEnv } from "./tenant-router";

export type CompanySettings = {
  currency: string;
  fiscalYearStart: number;
  salesThreshold: number;
};

export const DEFAULT_SETTINGS: CompanySettings = {
  currency: "USD",
  fiscalYearStart: 1,
  salesThreshold: 0,
};

type SettingsEnv = RouterEnv & { COMPANY_SETTINGS: KVNamespace };

async function cacheKey(ctx: TenantContext): Promise<string> {
  return tenantKey(ctx, "settings");
}

/** Read from the company-scoped cache first, then Neon under RLS. */
export async function getCompanySettings(
  env: SettingsEnv,
  ctx: TenantContext,
): Promise<CompanySettings> {
  const key = await cacheKey(ctx);
  const cached = await env.COMPANY_SETTINGS.get(key, "json");
  if (cached) return cached as CompanySettings;

  const settings = await withTenantClient(env, ctx, async (client) => {
    const result = await client.query(
      "SELECT currency, fiscal_year_start, sales_threshold FROM company_settings WHERE org_id = $1",
      [ctx.orgId],
    );
    const row = result.rows[0] as
      | { currency: string; fiscal_year_start: number; sales_threshold: string | number }
      | undefined;
    if (!row) return DEFAULT_SETTINGS;
    return {
      currency: row.currency,
      fiscalYearStart: Number(row.fiscal_year_start),
      salesThreshold: Number(row.sales_threshold),
    };
  });

  // KV can be up to a minute stale; a write clears this key immediately.
  await env.COMPANY_SETTINGS.put(key, JSON.stringify(settings), { expirationTtl: 60 });
  return settings;
}

/** Upsert in Neon with RLS, then clear the company's cached copy. */
export async function updateCompanySettings(
  env: SettingsEnv,
  ctx: TenantContext,
  input: CompanySettings,
): Promise<CompanySettings> {
  await withTenantClient(env, ctx, async (client) => {
    await client.query(
      `INSERT INTO company_settings (org_id, currency, fiscal_year_start, sales_threshold)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (org_id) DO UPDATE SET
         currency = EXCLUDED.currency,
         fiscal_year_start = EXCLUDED.fiscal_year_start,
         sales_threshold = EXCLUDED.sales_threshold`,
      [ctx.orgId, input.currency, input.fiscalYearStart, input.salesThreshold],
    );
  });
  await env.COMPANY_SETTINGS.delete(await cacheKey(ctx));
  return input;
}
