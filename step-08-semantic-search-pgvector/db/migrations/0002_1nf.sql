-- Stage 6, migration 0002: first normal form (1NF).
-- Rule: each cell holds one value. There are no repeating groups such as
-- 'Notebook, Pen' in a single product_name cell.
--
-- We do NOT change staging.flat_sales. It stays as the raw spreadsheet for
-- compare_designs in Stage 8. We build a cleaned copy beside it instead.

CREATE TABLE staging.flat_sales_1nf (
  -- A new row id for the cleaned table. The spreadsheet's own line_id is kept
  -- as source_line_id so we can trace where every cleaned row came from.
  line_id BIGSERIAL PRIMARY KEY,
  source_line_id BIGINT NOT NULL,
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_date DATE NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_city TEXT NOT NULL,
  product_name TEXT NOT NULL,
  product_category TEXT NOT NULL,
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0)
);

-- Copy the ordinary rows exactly as they were. This moves 34 of the 36 rows.
INSERT INTO staging.flat_sales_1nf
  (source_line_id, org_id, order_id, order_date, customer_name, customer_email,
   customer_city, product_name, product_category, unit_price, quantity)
SELECT line_id, org_id, order_id, order_date, customer_name, customer_email,
       customer_city, product_name, product_category, unit_price, quantity
FROM staging.flat_sales
WHERE product_name NOT LIKE '%,%';

-- Split each two-product cell into two rows. The original cell carried one
-- bundled price (6.30), which cannot belong to either product alone, so we
-- use the prices recorded elsewhere in the same spreadsheet: Notebook 4.50
-- and Pen 1.80. The original quantity is kept on both rows.
INSERT INTO staging.flat_sales_1nf
  (source_line_id, org_id, order_id, order_date, customer_name, customer_email,
   customer_city, product_name, product_category, unit_price, quantity)
SELECT line_id, org_id, order_id, order_date, customer_name, customer_email,
       customer_city, 'Notebook', 'Stationery', 4.50, quantity
FROM staging.flat_sales
WHERE product_name = 'Notebook, Pen';

INSERT INTO staging.flat_sales_1nf
  (source_line_id, org_id, order_id, order_date, customer_name, customer_email,
   customer_city, product_name, product_category, unit_price, quantity)
SELECT line_id, org_id, order_id, order_date, customer_name, customer_email,
       customer_city, 'Pen', 'Stationery', 1.80, quantity
FROM staging.flat_sales
WHERE product_name = 'Notebook, Pen';

-- Expected result: 38 rows (34 unchanged + two cells becoming four rows),
-- and no product_name containing a comma.
