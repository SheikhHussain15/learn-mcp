-- Stage 6, migration 0004: third normal form (3NF).
-- Rule: a non-key column must not depend on another non-key column. Each fact
-- lives in the table that describes it.
--
-- The five final tables are below. Every table carries org_id, and org_id is
-- part of every primary and foreign key, so no row can point at another
-- company's row. Natural text keys are used instead of new numeric IDs.

-- One row per company and customer. Cedar Retail was recorded in Austin on
-- early orders and Denver later; the latest recorded value (Denver) is the
-- current city. Austin was an earlier recorded value, not a proven error.
CREATE TABLE customers (
  org_id TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  PRIMARY KEY (org_id, email),
  CHECK (length(name) > 0)
);

INSERT INTO customers (org_id, email, name, city)
SELECT DISTINCT ON (org_id, customer_email)
       org_id, customer_email, customer_name, customer_city
FROM staging.orders_2nf
ORDER BY org_id, customer_email, order_date DESC;

CREATE TABLE categories (
  org_id TEXT NOT NULL,
  category_name TEXT NOT NULL,
  PRIMARY KEY (org_id, category_name)
);

INSERT INTO categories (org_id, category_name)
SELECT DISTINCT org_id, product_category
FROM staging.products_2nf;

-- The catalog price is a CURRENT fact about the product. It is deliberately a
-- different column from order_items.unit_price, which records the price at
-- the time of each sale and must never change when the catalog price changes.
CREATE TABLE products (
  org_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  category_name TEXT NOT NULL,
  current_unit_price NUMERIC(10, 2) NOT NULL CHECK (current_unit_price >= 0),
  PRIMARY KEY (org_id, product_name),
  FOREIGN KEY (org_id, category_name) REFERENCES categories (org_id, category_name)
);

-- The category lives in staging.products_2nf, not on the order line. Join on
-- both org_id and product_name so a product from another company can never
-- supply the category.
INSERT INTO products (org_id, product_name, category_name, current_unit_price)
SELECT DISTINCT ON (i.org_id, i.product_name)
       i.org_id, i.product_name, p.product_category, i.unit_price
FROM staging.order_items_2nf i
JOIN staging.products_2nf p
  ON p.org_id = i.org_id
 AND p.product_name = i.product_name
ORDER BY i.org_id, i.product_name, i.order_id DESC;

-- Orders reference a customer by key rather than copying customer details,
-- so changing a customer's city happens in one place. The foreign key has no
-- ON DELETE CASCADE: deleting a customer with order history is refused
-- instead of silently erasing the history.
CREATE TABLE orders (
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_date DATE NOT NULL,
  customer_email TEXT NOT NULL,
  PRIMARY KEY (org_id, order_id),
  FOREIGN KEY (org_id, customer_email) REFERENCES customers (org_id, email)
);

INSERT INTO orders (org_id, order_id, order_date, customer_email)
SELECT org_id, order_id, order_date, customer_email
FROM staging.orders_2nf;

-- One row per order line. The price here is historical, not the catalog price.
CREATE TABLE order_items (
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (org_id, order_id, product_name),
  FOREIGN KEY (org_id, order_id) REFERENCES orders (org_id, order_id),
  FOREIGN KEY (org_id, product_name) REFERENCES products (org_id, product_name)
);

INSERT INTO order_items (org_id, order_id, product_name, unit_price, quantity)
SELECT org_id, order_id, product_name, unit_price, quantity
FROM staging.order_items_2nf;

-- Expected result: 5 customers, 4 categories, 8 products, 36 orders and
-- 38 order items. staging.flat_sales is left unchanged for compare_designs.
