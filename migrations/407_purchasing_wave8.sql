-- 407_purchasing_wave8.sql
--
-- Inventory wave 8, ordering from suppliers, first part (23 Dec 2026):
--
--   inventory.delivery-calendar: when a supplier doesn't deliver. A supplier's
--     closed days (supplier_closures) and whether it stops for bank holidays
--     (suppliers.no_bank_holidays, off: a delivery on one is only pointed out).
--     A delivery day someone said was agreed with the supplier is kept on the
--     purchase order: who, when, who agreed it there and what was wrong with it.
--   inventory.suggest-report-placed: every Suggest is kept (supply_order_suggestions),
--     not only the latest on each line, and what was placed for a line
--     (supply_order_lines.placed_*), with what another restaurant order added to a
--     purchase order's line (purchase_order_lines.added_qty), so a suggestion is
--     judged against what was placed and received.
--
-- Migration 320's columns on supply_order_lines move to the new table.

-- ── When a supplier doesn't deliver ─────────────────────────

ALTER TABLE suppliers ADD COLUMN no_bank_holidays boolean NOT NULL DEFAULT false;

CREATE TABLE supplier_closures (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  supplier_id uuid        NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  date_from   date        NOT NULL,
  date_to     date        NOT NULL,
  note        text        CHECK (note IS NULL OR length(note) <= 200),
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (date_to >= date_from)
);
CREATE INDEX supplier_closures_supplier ON supplier_closures (tenant_id, supplier_id, date_to);

ALTER TABLE supplier_closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_closures FORCE ROW LEVEL SECURITY;
CREATE POLICY supplier_closures_tenant ON supplier_closures
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE purchase_orders
  ADD COLUMN day_agreed_by   text,
  ADD COLUMN day_agreed_at   timestamptz,
  ADD COLUMN day_agreed_with text CHECK (day_agreed_with IS NULL OR length(day_agreed_with) <= 200),
  ADD COLUMN day_agreed_for  text;

-- ── Every suggestion, and what was placed ───────────────────

CREATE TABLE supply_order_suggestions (
  id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid          NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  order_id       uuid          NOT NULL REFERENCES supply_orders(id) ON DELETE CASCADE,
  item_id        uuid          NOT NULL REFERENCES inv_items(id) ON DELETE CASCADE,
  quote_id       uuid          REFERENCES inv_quotes(id) ON DELETE SET NULL,
  supplier_id    uuid          REFERENCES suppliers(id) ON DELETE SET NULL,
  basis          text          NOT NULL CHECK (basis IN ('forecast', 'par')),
  qty            numeric(10,3) NOT NULL CHECK (qty >= 0),
  qty_base       numeric(16,4) NOT NULL,
  forecast_base  numeric(16,4),
  delivery_date  date          NOT NULL,
  window_from    date          NOT NULL,
  window_to      date          NOT NULL,
  working        jsonb         NOT NULL,
  latest         boolean       NOT NULL DEFAULT true,
  suggested_at   timestamptz   NOT NULL DEFAULT now(),
  suggested_by   text
);
CREATE INDEX supply_order_suggestions_order ON supply_order_suggestions (tenant_id, order_id, item_id);
CREATE INDEX supply_order_suggestions_at ON supply_order_suggestions (tenant_id, suggested_at);
CREATE UNIQUE INDEX supply_order_suggestions_latest ON supply_order_suggestions (order_id, item_id) WHERE latest;

ALTER TABLE supply_order_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE supply_order_suggestions FORCE ROW LEVEL SECURITY;
CREATE POLICY supply_order_suggestions_tenant ON supply_order_suggestions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

INSERT INTO supply_order_suggestions (tenant_id, order_id, item_id, quote_id, supplier_id, basis, qty, qty_base, forecast_base,
                                      delivery_date, window_from, window_to, working, suggested_at, suggested_by)
SELECT l.tenant_id, l.order_id, l.item_id, l.suggestion_quote_id,
       (SELECT q.supplier_id FROM inv_quotes q WHERE q.id = l.suggestion_quote_id AND q.tenant_id = l.tenant_id),
       l.suggestion_basis, l.suggested_qty, l.suggested_base, l.forecast_base,
       COALESCE((l.suggestion->>'next_delivery')::date, l.window_to), l.window_from, l.window_to, l.suggestion, l.suggested_at, l.suggested_by
  FROM supply_order_lines l
 WHERE l.suggested_at IS NOT NULL AND l.suggestion_basis IS NOT NULL AND l.suggested_qty IS NOT NULL AND l.suggested_base IS NOT NULL
   AND l.window_from IS NOT NULL AND l.window_to IS NOT NULL AND l.suggestion IS NOT NULL;

ALTER TABLE supply_order_lines
  DROP COLUMN suggested_qty,
  DROP COLUMN suggested_base,
  DROP COLUMN suggestion_quote_id,
  DROP COLUMN suggestion_basis,
  DROP COLUMN forecast_base,
  DROP COLUMN window_from,
  DROP COLUMN window_to,
  DROP COLUMN suggestion,
  DROP COLUMN suggested_at,
  DROP COLUMN suggested_by,
  -- What went on a purchase order for the line when it was placed: packs of the price it was placed on, and the item's base unit.
  ADD COLUMN placed_qty  numeric(12,3),
  ADD COLUMN placed_base numeric(16,4);

-- Packs of the line another restaurant order added (Place's "add to it"), out of its qty.
ALTER TABLE purchase_order_lines ADD COLUMN added_qty numeric(12,3) NOT NULL DEFAULT 0;
