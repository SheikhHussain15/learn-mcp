-- Stage 4, migration 0006: indexes for the approved filter and pagination
-- patterns. The migration runner wraps each file in a transaction, so these
-- are ordinary CREATE INDEX statements, not CREATE INDEX CONCURRENTLY.
-- org_id is the leading column of each index so the same index also serves
-- the tenant check.

-- Date-range filtering and keyset pagination on (order_date, order_id).
CREATE INDEX orders_org_date_id_idx ON orders (org_id, order_date, order_id);

-- Customer filtering, customer summaries and pagination within a customer.
CREATE INDEX orders_org_customer_date_id_idx ON orders (org_id, customer_email, order_date, order_id);

-- Product filtering and product/category grouping.
CREATE INDEX order_items_org_product_idx ON order_items (org_id, product_name, order_id);
