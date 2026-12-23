/** Add one Company-A-only customer to the shared Neon branch for tenant-isolation testing. */
import { Client } from "pg";

const client = new Client({
  connectionString: process.env.DATABASE_URL_SHARED,
  ssl: { rejectUnauthorized: false },
});
client.on("error", () => undefined);
await client.connect();
try {
  const result = await client.query(
    "INSERT INTO customers (org_id, email, name, city) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
    ["StGsmkXPJXdn1VLaRV2VLmdY3LCdYQXv", "company-a-only@example.com", "Company A Only", "Austin"],
  );
  console.log("inserted rows:", result.rowCount);
} finally {
  await client.end().catch(() => undefined);
}
