-- 425_purchasing_quick_order_layout.sql
--
-- inventory.quick-order-layouts (26 Dec 2026): how a supplier's website wants its
-- quick order, when the usual one (CODE:QTY, and a CSV of code, name, qty) isn't it:
--   { as: text | file, separator, heading, columns: [{ key, title? }] }
-- checked by quickLayoutProblem() in shared/procurement.js. Null is the usual layout,
-- which every supplier keeps until someone changes theirs.

ALTER TABLE suppliers ADD COLUMN quick_order jsonb;
