-- 365_till_breakdowns_v2.sql
--
-- Gift vouchers step R1 (docs/VOUCHERS.md 7; 19 Dec 2026): CHECK_BREAKDOWNS_V
-- (shared/pos/reports.js) goes from 1 to 2, so when the API starts,
-- backfillCheckProjections() (api/src/services/posSvc.js) writes every check
-- stored before it (pos_checks.proj_v < 2) again from today's
-- checkBreakdowns(): an item gift voucher's discount is stored as kind
-- 'voucher' (migration 357 allows it), which the day's figures leave out of
-- discounts.
--
-- The backfill finds those checks by proj_v below the version; the partial
-- index it uses (migration 243) named proj_v < 1, which no longer covers
-- them, so it moves with the version. Raise both together next time.
-- Runs again safely.

DROP INDEX IF EXISTS pos_checks_unprojected;
CREATE INDEX pos_checks_unprojected ON pos_checks (venue_id) WHERE proj_v < 2;
