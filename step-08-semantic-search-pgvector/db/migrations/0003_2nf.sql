-- Stage 6, migration 0003: second normal form (2NF).
-- Rule: with a composite key, every other column must depend on the WHOLE
-- key, not just one part of it.
--
-- In the cleaned order-line table the key is (org_id, order_id, product_name).
-- The order date and customer details depend only on the order part of that
-- key. The product category depends only on the product part. Neither belongs
-- on an order line, so we separate them here.

CREATE TABLE staging.orders_2nf (
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_date DATE NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_city TEXT NOT NULL,
  PRIMARY KEY (org_id, order_id)
);

CREATE TABLE staging.products_2nf (
  org_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  product_category TEXT NOT NULL,
  PRIMARY KEY (org_id, product_name)
);

CREATE TABLE staging.order_items_2nf (
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  -- This is the price at the time of sale. It depends on the whole key.
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (org_id, order_id, product_name),
  -- Both foreign keys carry org_id, so a row cannot point at another company.
  FOREIGN KEY (org_id, order_id) REFERENCES staging.orders_2nf (org_id, order_id),
  FOREIGN KEY (org_id, product_name) REFERENCES staging.products_2nf (org_id, product_name)
);

-- One row per order. Each order has one customer city in the source. If a
-- spreadsheet cell were inconsistent, the latest order date wins.
INSERT INTO staging.orders_2nf
  (org_id, order_id, order_date, customer_name, customer_email, customer_city)
SELECT DISTINCT ON (org_id, order_id)
       org_id, order_id, order_date, customer_name, customer_email, customer_city
FROM staging.flat_sales_1nf
ORDER BY org_id, order_id, order_date DESC;

-- One row per product and its category.
INSERT INTO staging.products_2nf (org_id, product_name, product_category)
SELECT DISTINCT org_id, product_name, product_category
FROM staging.flat_sales_1nf;

-- One row per order line: only facts about the whole key remain here.
INSERT INTO staging.order_items_2nf
  (org_id, order_id, product_name, unit_price, quantity)
SELECT org_id, order_id, product_name, unit_price, quantity
FROM staging.flat_sales_1nf;

-- Expected result: 36 orders, 8 products and 38 order lines.
