-- Stage 5, migration 0001: the messy "spreadsheet" we start from.
-- This table is deliberately NOT normalized. Every order line repeats the
-- customer's and the product's details, just as a pasted spreadsheet would.
-- Stage 6 will replace it with clean tables.

-- A separate area for the raw import, so it cannot be confused with the
-- clean tables we build later.
CREATE SCHEMA IF NOT EXISTS staging;

CREATE TABLE staging.flat_sales (
  -- line_id only gives each pasted row an address. It is not a business key
  -- and does not fix the repeated facts below.
  line_id BIGSERIAL PRIMARY KEY,
  -- A clearly fictional demo company. The column is TEXT, so this quoted
  -- string is the correct type. It is NOT a real authenticated company ID;
  -- later stages must use the verified orgId from the access token when they
  -- copy data into company-owned tables.
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_date DATE NOT NULL,
  -- Customer details repeat on every order line.
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_city TEXT NOT NULL,
  -- Product details repeat on every order line too.
  product_name TEXT NOT NULL,
  product_category TEXT NOT NULL,
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0)
);

-- About one year of fictional Stockroom sales: 36 order lines from January
-- to December 2025. All people and companies here are invented.
-- Things to notice:
--   * Cedar Retail has Austin in early months and Denver later: the same
--     customer has two cities (an update anomaly).
--   * A few product_name cells hold two products, like 'Notebook, Pen':
--     that is the repeating group which breaks first normal form.
--   * Desk Lamp appears on exactly one line: deleting it would lose its
--     category and price (a delete anomaly).
INSERT INTO staging.flat_sales
  (org_id, order_id, order_date, customer_name, customer_email, customer_city,
   product_name, product_category, unit_price, quantity)
VALUES
  ('demo-stockroom', 'ORD-1001', '2025-01-08', 'Cedar Retail', 'orders@cedar.example', 'Austin', 'Notebook', 'Stationery', 4.50, 12),
  ('demo-stockroom', 'ORD-1002', '2025-01-15', 'Birch Books', 'hello@birch.example', 'Portland', 'A4 Paper', 'Stationery', 5.40, 20),
  ('demo-stockroom', 'ORD-1003', '2025-01-22', 'Willow Wholesale', 'sales@willow.example', 'Chicago', 'Clipboard', 'Stationery', 6.25, 8),
  ('demo-stockroom', 'ORD-1004', '2025-02-05', 'Cedar Retail', 'orders@cedar.example', 'Austin', 'Pen', 'Stationery', 1.80, 50),
  ('demo-stockroom', 'ORD-1005', '2025-02-12', 'Maple Market', 'info@maple.example', 'Boston', 'Storage Box', 'Storage', 12.00, 6),
  ('demo-stockroom', 'ORD-1006', '2025-02-27', 'Oak Supply', 'purchasing@oak.example', 'Seattle', 'Stapler', 'Stationery', 9.75, 10),
  ('demo-stockroom', 'ORD-1007', '2025-03-03', 'Cedar Retail', 'orders@cedar.example', 'Austin', 'Notebook, Pen', 'Stationery', 6.30, 15),
  ('demo-stockroom', 'ORD-1008', '2025-03-14', 'Birch Books', 'hello@birch.example', 'Portland', 'Label Printer', 'Equipment', 89.00, 2),
  ('demo-stockroom', 'ORD-1009', '2025-03-28', 'Willow Wholesale', 'sales@willow.example', 'Chicago', 'A4 Paper', 'Stationery', 5.40, 30),
  ('demo-stockroom', 'ORD-1010', '2025-04-07', 'Maple Market', 'info@maple.example', 'Boston', 'Notebook', 'Stationery', 4.50, 24),
  ('demo-stockroom', 'ORD-1011', '2025-04-16', 'Oak Supply', 'purchasing@oak.example', 'Seattle', 'Clipboard', 'Stationery', 6.25, 12),
  ('demo-stockroom', 'ORD-1012', '2025-04-25', 'Cedar Retail', 'orders@cedar.example', 'Austin', 'Storage Box', 'Storage', 12.00, 4),
  ('demo-stockroom', 'ORD-1013', '2025-05-06', 'Birch Books', 'hello@birch.example', 'Portland', 'Pen', 'Stationery', 1.80, 40),
  ('demo-stockroom', 'ORD-1014', '2025-05-19', 'Willow Wholesale', 'sales@willow.example', 'Chicago', 'Stapler', 'Stationery', 9.75, 9),
  ('demo-stockroom', 'ORD-1015', '2025-05-29', 'Maple Market', 'info@maple.example', 'Boston', 'Notebook, Pen', 'Stationery', 6.30, 18),
  ('demo-stockroom', 'ORD-1016', '2025-06-04', 'Cedar Retail', 'orders@cedar.example', 'Denver', 'A4 Paper', 'Stationery', 5.40, 25),
  ('demo-stockroom', 'ORD-1017', '2025-06-13', 'Oak Supply', 'purchasing@oak.example', 'Seattle', 'Storage Box', 'Storage', 12.00, 7),
  ('demo-stockroom', 'ORD-1018', '2025-06-26', 'Birch Books', 'hello@birch.example', 'Portland', 'Notebook', 'Stationery', 4.50, 16),
  ('demo-stockroom', 'ORD-1019', '2025-07-09', 'Willow Wholesale', 'sales@willow.example', 'Chicago', 'Label Printer', 'Equipment', 89.00, 1),
  ('demo-stockroom', 'ORD-1020', '2025-07-18', 'Maple Market', 'info@maple.example', 'Boston', 'Clipboard', 'Stationery', 6.25, 14),
  ('demo-stockroom', 'ORD-1021', '2025-07-30', 'Cedar Retail', 'orders@cedar.example', 'Denver', 'Pen', 'Stationery', 1.80, 60),
  ('demo-stockroom', 'ORD-1022', '2025-08-05', 'Oak Supply', 'purchasing@oak.example', 'Seattle', 'A4 Paper', 'Stationery', 5.40, 22),
  ('demo-stockroom', 'ORD-1023', '2025-08-14', 'Birch Books', 'hello@birch.example', 'Portland', 'Stapler', 'Stationery', 9.75, 6),
  ('demo-stockroom', 'ORD-1024', '2025-08-27', 'Willow Wholesale', 'sales@willow.example', 'Chicago', 'Notebook', 'Stationery', 4.50, 20),
  ('demo-stockroom', 'ORD-1025', '2025-09-03', 'Cedar Retail', 'orders@cedar.example', 'Denver', 'Desk Lamp', 'Furniture', 32.00, 3),
  ('demo-stockroom', 'ORD-1026', '2025-09-12', 'Maple Market', 'info@maple.example', 'Boston', 'Storage Box', 'Storage', 12.00, 5),
  ('demo-stockroom', 'ORD-1027', '2025-09-25', 'Oak Supply', 'purchasing@oak.example', 'Seattle', 'Pen', 'Stationery', 1.80, 35),
  ('demo-stockroom', 'ORD-1028', '2025-10-07', 'Birch Books', 'hello@birch.example', 'Portland', 'Clipboard', 'Stationery', 6.25, 11),
  ('demo-stockroom', 'ORD-1029', '2025-10-16', 'Willow Wholesale', 'sales@willow.example', 'Chicago', 'A4 Paper', 'Stationery', 5.40, 28),
  ('demo-stockroom', 'ORD-1030', '2025-10-29', 'Cedar Retail', 'orders@cedar.example', 'Denver', 'Notebook', 'Stationery', 4.50, 18),
  ('demo-stockroom', 'ORD-1031', '2025-11-05', 'Maple Market', 'info@maple.example', 'Boston', 'Label Printer', 'Equipment', 89.00, 2),
  ('demo-stockroom', 'ORD-1032', '2025-11-14', 'Oak Supply', 'purchasing@oak.example', 'Seattle', 'Stapler', 'Stationery', 9.75, 8),
  ('demo-stockroom', 'ORD-1033', '2025-11-26', 'Cedar Retail', 'orders@cedar.example', 'Denver', 'Storage Box', 'Storage', 12.00, 6),
  ('demo-stockroom', 'ORD-1034', '2025-12-04', 'Birch Books', 'hello@birch.example', 'Portland', 'A4 Paper', 'Stationery', 5.40, 19),
  ('demo-stockroom', 'ORD-1035', '2025-12-15', 'Willow Wholesale', 'sales@willow.example', 'Chicago', 'Pen', 'Stationery', 1.80, 45),
  ('demo-stockroom', 'ORD-1036', '2025-12-23', 'Maple Market', 'info@maple.example', 'Boston', 'Notebook', 'Stationery', 4.50, 21);
