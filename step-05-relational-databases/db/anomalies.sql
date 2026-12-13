-- Stage 5: proof that the flat spreadsheet is a bad design.
--
-- These are teaching examples, NOT migrations. The migration runner ignores
-- this file because its name does not start with a number and an underscore.
-- Run them with `npm run db:anomalies` (after approval), which wraps each block
-- in BEGIN ... ROLLBACK. That way nothing is ever saved to Neon.
--
-- A transaction is an "all or nothing" group of SQL statements. BEGIN starts
-- it, ROLLBACK throws away everything done inside it. So even the UPDATE and
-- DELETE examples below leave the real table untouched.

-- ---------------------------------------------------------------------------
-- 1. UPDATE ANOMALY: one customer, two (then three) cities.
-- In plain words: Cedar Retail's city is copied onto every order line. If we
-- correct only some rows, reports disagree about where the customer lives.
-- ---------------------------------------------------------------------------
BEGIN;

-- Before: Cedar Retail should show Austin for early orders and Denver later.
SELECT DISTINCT customer_city
FROM staging.flat_sales
WHERE customer_name = 'Cedar Retail'
ORDER BY customer_city;

-- Change only the January and February lines to a third city.
UPDATE staging.flat_sales
SET customer_city = 'Phoenix'
WHERE customer_name = 'Cedar Retail'
  AND order_date < '2025-03-01';

-- After: the same customer now appears in three cities at once.
SELECT DISTINCT customer_city
FROM staging.flat_sales
WHERE customer_name = 'Cedar Retail'
ORDER BY customer_city;

ROLLBACK;

-- ---------------------------------------------------------------------------
-- 2. INSERT ANOMALY: no place to record a product on its own.
-- In plain words: the spreadsheet has no product table. To catalog a new
-- product such as Eraser, we must also invent an order and repeat the
-- customer's details. A fact cannot be recorded by itself.
-- ---------------------------------------------------------------------------
BEGIN;

-- This insert has to invent order ORD-9999 just to store one product.
INSERT INTO staging.flat_sales
  (org_id, order_id, order_date, customer_name, customer_email, customer_city,
   product_name, product_category, unit_price, quantity)
VALUES
  ('demo-stockroom', 'ORD-9999', '2025-12-20', 'Birch Books',
   'hello@birch.example', 'Portland', 'Eraser', 'Stationery', 1.20, 5);

-- After: the database now claims a sale happened, even though we only wanted
-- to add a product to a catalog. There is no way to store the product alone.
SELECT order_id, customer_name, product_name
FROM staging.flat_sales
WHERE product_name = 'Eraser';

ROLLBACK;

-- ---------------------------------------------------------------------------
-- 3. DELETE ANOMALY: losing a product when its last order is deleted.
-- In plain words: Desk Lamp appears on exactly one order line. If that line
-- is deleted, we lose the product's name, category and price as well.
-- ---------------------------------------------------------------------------
BEGIN;

-- Before: one row mentions Desk Lamp and carries its details.
SELECT product_name, product_category, unit_price, COUNT(*) AS lines
FROM staging.flat_sales
WHERE product_name = 'Desk Lamp'
GROUP BY product_name, product_category, unit_price;

-- Delete that single order line.
DELETE FROM staging.flat_sales
WHERE product_name = 'Desk Lamp';

-- After: nothing is left, so the product's category and price are gone too.
SELECT COUNT(*) AS desk_lamp_rows_left
FROM staging.flat_sales
WHERE product_name = 'Desk Lamp';

ROLLBACK;
