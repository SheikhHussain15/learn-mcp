-- Stage 3, migration 0005: least-privilege role for the running Worker.
-- The owner role keeps migrations; this role only reads and writes business rows.
-- No password is stored here: create it NOLOGIN, then set a real password by a
-- Neon password reset and ALTER ROLE ... LOGIN outside this migration.
-- Row-level security is Stage 6 work and is deliberately not enabled here.

-- Idempotent: a Neon child branch can inherit a role created on its parent.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stockroom_connector') THEN
    EXECUTE 'CREATE ROLE stockroom_connector NOLOGIN NOBYPASSRLS';
  END IF;
END
$$;

-- GRANT cannot take current_database() as an identifier, so quote it safely.
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO stockroom_connector', current_database());
END
$$;

GRANT USAGE ON SCHEMA public TO stockroom_connector;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON customers, categories, products, orders, order_items
  TO stockroom_connector;

-- staging.flat_sales is intentionally NOT granted. compare_designs reads it;
-- until the tenant-isolation design for that staging table is approved, access
-- must be decided explicitly rather than included here by default.
