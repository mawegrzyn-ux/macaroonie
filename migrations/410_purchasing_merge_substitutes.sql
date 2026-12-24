-- 410_purchasing_merge_substitutes.sql
--
-- Inventory wave 9, the catalogue (docs/claude/areas/purchasing.md).
--
-- inventory.merge-items: two items that are the same thing made one. What is
-- used from now on (prices, recipes, order lists, open orders) moves to the item
-- that is kept; the other is switched off and says which it became. Its counts,
-- deliveries, waste and sales stay as they were recorded: the stock ledger
-- carries what was left of it over at merged_at (services/stockSvc.js), and
-- merged_uses keeps which recipes and option rules named it until then, so sales
-- from before the merge worked out again still come off it (services/itemMerges.js).
--
-- inventory.substitutes: what can be ordered instead of an item, in the order
-- they are offered, and what a line on an order stands in for.

ALTER TABLE inv_items
  ADD COLUMN merged_into uuid REFERENCES inv_items(id),
  ADD COLUMN merged_at   timestamptz,
  ADD COLUMN merged_by   text,
  ADD COLUMN merged_uses jsonb,
  ADD CONSTRAINT inv_items_merged CHECK ((merged_into IS NULL) = (merged_at IS NULL) AND merged_into IS DISTINCT FROM id);
CREATE INDEX inv_items_merged_into ON inv_items (tenant_id, merged_into) WHERE merged_into IS NOT NULL;

ALTER TABLE cost_alerts DROP CONSTRAINT cost_alerts_source_check;
ALTER TABLE cost_alerts ADD CONSTRAINT cost_alerts_source_check
  CHECK (source IN ('manual', 'import', 'price_update', 'invoice', 'usual_supplier', 'price_off', 'recipe', 'delivery', 'credit_note', 'merge'));

CREATE TABLE inv_substitutes (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  item_id            uuid        NOT NULL REFERENCES inv_items(id) ON DELETE CASCADE,
  substitute_item_id uuid        NOT NULL REFERENCES inv_items(id) ON DELETE CASCADE,
  sort_order         integer     NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  created_by         text,
  UNIQUE (item_id, substitute_item_id),
  CHECK (item_id <> substitute_item_id)
);
CREATE INDEX inv_substitutes_tenant ON inv_substitutes (tenant_id, item_id, sort_order);
CREATE INDEX inv_substitutes_of ON inv_substitutes (substitute_item_id);

ALTER TABLE inv_substitutes ENABLE ROW LEVEL SECURITY;
ALTER TABLE inv_substitutes FORCE ROW LEVEL SECURITY;
CREATE POLICY inv_substitutes_tenant ON inv_substitutes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

-- The item a line on a restaurant order was put on instead of.
ALTER TABLE supply_order_lines
  ADD COLUMN instead_of uuid REFERENCES inv_items(id) ON DELETE SET NULL;
