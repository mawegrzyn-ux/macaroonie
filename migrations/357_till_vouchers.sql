-- 357_till_vouchers.sql
--
-- Gift vouchers on a till check (gift vouchers step T1, docs/VOUCHERS.md
-- 6.1 to 6.4 and 7; 18 Dec 2026; the plan's 331/334, renumbered at build).
-- The check's rules are in shared/pos/checks.js; the projection in
-- api/src/services/posSvc.js; the settle in api/src/services/tillVouchers.js.
--
--   pos_checks.vouchers_pence       the vouchers sold on the check (checkTotals().vouchers.total),
--                                   so a reader of pos_checks sees why paid can pass total
--   pos_checks.voucher_settled_key  status:last_seq of the check when tillVouchers.js last settled
--                                   its vouchers (activations, releases, credits); the sweep settles
--                                   again whatever differs
--   pos_payments.voucher_no         an Other voucher payment that names one of our vouchers
--                                   (V + 8 digits) or its last 4 characters (D3); never a code
--   pos_check_discounts kind        adds 'voucher': an item voucher's discount (checkBreakdowns())
--   pos_settings.tenders            a saved 'Voucher' label becomes 'Other voucher' (D4)
--
-- The sweep finds its checks from the holds and sales of the last 30 days,
-- so those two get an index on when they were reserved. No new table.
-- Runs again safely.

ALTER TABLE pos_checks ADD COLUMN IF NOT EXISTS vouchers_pence integer NOT NULL DEFAULT 0;
ALTER TABLE pos_checks ADD COLUMN IF NOT EXISTS voucher_settled_key text;
ALTER TABLE pos_payments ADD COLUMN IF NOT EXISTS voucher_no text;

CREATE INDEX IF NOT EXISTS voucher_holds_check_recent_idx ON voucher_holds (reserved_at) WHERE check_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS voucher_issues_recent_idx ON voucher_issues (reserved_at);

ALTER TABLE pos_check_discounts DROP CONSTRAINT IF EXISTS pos_check_discounts_kind_check;
ALTER TABLE pos_check_discounts ADD CONSTRAINT pos_check_discounts_kind_check
  CHECK (kind IN ('discount', 'comp', 'promotion', 'combo', 'reward', 'voucher'));

UPDATE pos_settings s
   SET tenders = (
     SELECT jsonb_agg(CASE WHEN t->>'key' = 'voucher' AND t->>'label' = 'Voucher'
                           THEN jsonb_set(t, '{label}', '"Other voucher"') ELSE t END ORDER BY n)
       FROM jsonb_array_elements(s.tenders) WITH ORDINALITY AS x(t, n))
 WHERE jsonb_typeof(s.tenders) = 'array'
   AND EXISTS (SELECT 1 FROM jsonb_array_elements(s.tenders) t WHERE t->>'key' = 'voucher' AND t->>'label' = 'Voucher');
