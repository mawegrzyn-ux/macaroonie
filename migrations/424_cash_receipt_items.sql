-- 424_cash_receipt_items.sql
--
-- Petty cash receipts told in full (cash, 26 Dec 2026).
--
-- cash_expenses.items: the lines on the receipt under the expense's one-line
-- description, as [{ what, qty, amount }] in the order printed (qty and amount
-- null when they weren't there or couldn't be read). A note on the expense: no
-- total is ever worked out from them. Expenses from before have none.
--
-- cash_expenses.receipt_small_url: a small picture of the receipt for lists,
-- beside the whole one in receipt_url. NULL: not made yet (the receipt-pictures
-- job makes it); '': there is none to make (a PDF, a file that can't be read).
ALTER TABLE cash_expenses
  ADD COLUMN IF NOT EXISTS items jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS receipt_small_url text;

ALTER TABLE cash_expenses DROP CONSTRAINT IF EXISTS cash_expenses_items_list;
ALTER TABLE cash_expenses ADD CONSTRAINT cash_expenses_items_list CHECK (jsonb_typeof(items) = 'array');

-- What the job still has to do.
CREATE INDEX IF NOT EXISTS cash_expenses_no_small_picture
  ON cash_expenses (receipt_url) WHERE receipt_url IS NOT NULL AND receipt_small_url IS NULL;

-- Petty cash receipts in the menus groups already have: under Cash-up, for
-- whoever sees Cash-up. New groups take it from shared/nav/cash.js.
WITH anchors AS (
  SELECT DISTINCT ON (n.tenant_id) n.tenant_id, n.parent_id, n.sort_order, n.hidden_role_ids
    FROM nav_items n
   WHERE n.route = '/cash-recon'
   ORDER BY n.tenant_id, n.sort_order
), bumped AS (
  UPDATE nav_items n SET sort_order = n.sort_order + 1
    FROM anchors a
   WHERE n.tenant_id = a.tenant_id
     AND n.parent_id IS NOT DISTINCT FROM a.parent_id
     AND n.sort_order > a.sort_order
     AND NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = a.tenant_id AND x.route = '/cash-recon/receipts')
  RETURNING 1
)
INSERT INTO nav_items (tenant_id, parent_id, kind, label, icon, route, module, sort_order, hidden_role_ids)
SELECT a.tenant_id, a.parent_id, 'link', 'Petty cash receipts', 'Receipt', '/cash-recon/receipts', 'cash_recon', a.sort_order + 1, a.hidden_role_ids
  FROM anchors a
 WHERE NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = a.tenant_id AND x.route = '/cash-recon/receipts');
