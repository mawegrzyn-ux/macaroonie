-- 326: an income source that counts in the cash-up but isn't sales (30 Nov 2026,
-- gift vouchers step C1, docs/VOUCHERS.md section 7).
--
-- A gift voucher sold at the till for cash is money in the till, so the
-- day's cash-up must expect it, or the day shows a surplus. But it isn't a
-- sale: the meal the voucher later pays for is. Counted as income, a
-- 'Vouchers sold' source put the same money in Total income twice (the
-- voucher, then the meal); left out of reconciliation, the day was over by
-- the voucher's cash.
--
-- counts_as_sales = false keeps a source in what the day expects (other
-- money in) and out of income. shared/cashRecon.js reconSetup() splits the
-- counted sources by it; cashDay() gives the day's other_in. A source left
-- out of reconciliation (exclude_from_recon) counts in neither.

ALTER TABLE cash_income_sources
  ADD COLUMN IF NOT EXISTS counts_as_sales boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN cash_income_sources.counts_as_sales
  IS 'False: money in that counts in the cash-up (expected in the till) but is not sales, such as gift vouchers sold. Shown as Other money in, never in income.';
