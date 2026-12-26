-- 427_stock_venue_limit_reads.sql
--
-- inventory.speed-at-scale: what someone limited to certain venues sees of the
-- rows the stock ledger reads by their parent (a delivery's lines, a count's
-- lines, waste, transfers, returns). The same rows as before (docs/VENUE_ACCESS.md,
-- class parent), found another way: venue_sees() (416) ran a query of its own
-- for every row, 4 seconds for a venue's 17,000 count lines. A lookup the
-- planner can turn round answers for all of them at once, through the parent's
-- own policies, as practice_policy() does it (423).

-- Each table is locked for a moment. Behind a long read, wait 4 seconds at most
-- and let go of all of them: the runner tries again (api/scripts/migrate.js).
SET LOCAL lock_timeout = '4s';

DO $$
DECLARE
  r record;
  seen text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('purchase_order_lines',         'po_id',         'purchase_orders',         'id'),
    ('purchase_return_lines',        'return_id',     'purchase_returns',        'id'),
    ('stock_area_items',             'area_id',       'stock_areas',             'id'),
    ('stock_count_lines',            'count_id',      'stock_counts',            'id'),
    ('stock_production_items',       'production_id', 'stock_production',        'id'),
    ('stock_transfer_lines',         'transfer_id',   'stock_transfers',         'id'),
    ('stock_transfer_receipts',      'transfer_id',   'stock_transfers',         'id'),
    ('stock_transfer_receipt_lines', 'receipt_id',    'stock_transfer_receipts', 'id'),
    ('stock_usage_late_items',       'late_id',       'stock_usage_late',        'id'),
    ('stock_void_waste_items',       'line_id',       'stock_void_waste',        'line_id'),
    ('stock_waste_items',            'waste_id',      'stock_waste',             'id')
  ) AS t(tbl, col, parent, pk) LOOP
    seen := format('(SELECT venue_limit_word()) <> ''some'' OR EXISTS (SELECT 1 FROM %3$I par WHERE par.%4$I = %1$I.%2$I)', r.tbl, r.col, r.parent, r.pk);
    EXECUTE format('ALTER POLICY venue_limit ON %I USING (%s) WITH CHECK (%s)', r.tbl, seen, seen);
  END LOOP;
END $$;
