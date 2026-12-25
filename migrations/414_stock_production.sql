-- 414_stock_production.sql
--
-- Prep batches held as stock (docs/INVENTORY.md 6.1, phase 10, decision D5).
-- A group picks which prep recipes it keeps as stock; none to begin with. One
-- it keeps has a stock item of its own (inv_items.prep_recipe_id), so a
-- batch is counted, wasted, moved between venues and valued as any item is.
--
--   inv_items.prep_recipe_id   the prep recipe this item is a batch of. Never
--                          bought: no supplier prices, not on recipe lines
--                          (the prep recipe is), not merged.
--   stock_batches          from when to when a prep recipe is kept as stock
--                          (held_until null: now). What sold or was wasted in
--                          that time takes the batch off stock; before and
--                          after it, the batch's ingredients (shared/costing.js
--                          through services/stockBatchSvc.js heldAt()).
--   stock_production       a batch made at a venue: how much came out
--                          (qty_base, the stock item's base unit), what its
--                          ingredients cost there then (cost pounds, null when
--                          none had a price; unpriced: how many hadn't) and
--                          so what a base unit of it cost. Undone rows stay,
--                          moving nothing (undone_at).
--     use_by               made_at plus the recipe's shelf life, for its label
--   stock_production_items its ingredients, as bought, with each one's cost
--                          then. On the ledger: these out (used_in_prep), the
--                          batch in (made), both at made_at.

ALTER TABLE inv_items ADD COLUMN prep_recipe_id uuid REFERENCES recipes(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX inv_items_prep_recipe ON inv_items (prep_recipe_id) WHERE prep_recipe_id IS NOT NULL;

-- However a supplier price is written (a form, an import, an invoice), never on a batch.
CREATE FUNCTION inv_quotes_not_on_a_batch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM inv_items i WHERE i.id = NEW.item_id AND i.prep_recipe_id IS NOT NULL) THEN
    RAISE EXCEPTION 'A prep batch kept as stock is made, not bought' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER inv_quotes_not_on_a_batch BEFORE INSERT OR UPDATE OF item_id ON inv_quotes
  FOR EACH ROW EXECUTE FUNCTION inv_quotes_not_on_a_batch();

CREATE TABLE stock_batches (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  recipe_id   uuid        NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  item_id     uuid        NOT NULL REFERENCES inv_items(id) ON DELETE CASCADE,
  held_from   timestamptz NOT NULL DEFAULT now(),
  held_until  timestamptz,
  started_by  text,
  stopped_by  text,
  CHECK (held_until IS NULL OR held_until >= held_from)
);
CREATE UNIQUE INDEX stock_batches_now ON stock_batches (recipe_id) WHERE held_until IS NULL;
CREATE INDEX stock_batches_tenant ON stock_batches (tenant_id, recipe_id);

CREATE TABLE stock_production (
  id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid          NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id       uuid          NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  recipe_id      uuid          REFERENCES recipes(id) ON DELETE SET NULL,
  item_id        uuid          NOT NULL REFERENCES inv_items(id) ON DELETE CASCADE,
  name           text          NOT NULL,
  made_at        timestamptz   NOT NULL,
  day            date          NOT NULL,
  qty            numeric(16,4) NOT NULL CHECK (qty > 0),
  unit           text          NOT NULL,
  qty_base       numeric(16,4) NOT NULL CHECK (qty_base > 0),
  cost           numeric(14,4),
  cost_per_base  numeric(18,8),
  unpriced       integer       NOT NULL DEFAULT 0,
  gaps           jsonb         NOT NULL DEFAULT '[]'::jsonb,
  use_by         timestamptz,
  note           text          CHECK (note IS NULL OR length(note) <= 500),
  made_by        text,
  undone_at      timestamptz,
  undone_by      text,
  save_key       uuid,
  save_hash      text,
  created_at     timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX stock_production_venue ON stock_production (tenant_id, venue_id, made_at DESC);
CREATE INDEX stock_production_item ON stock_production (tenant_id, item_id);
CREATE UNIQUE INDEX stock_production_save_key ON stock_production (tenant_id, venue_id, save_key) WHERE save_key IS NOT NULL;

CREATE TABLE stock_production_items (
  id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid          NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  production_id  uuid          NOT NULL REFERENCES stock_production(id) ON DELETE CASCADE,
  item_id        uuid          NOT NULL REFERENCES inv_items(id) ON DELETE CASCADE,
  qty_base       numeric(16,4) NOT NULL,
  cost_per_base  numeric(18,8),
  UNIQUE (production_id, item_id)
);
CREATE INDEX stock_production_items_item ON stock_production_items (tenant_id, item_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['stock_batches', 'stock_production', 'stock_production_items']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($f$CREATE POLICY %I ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
             OR current_setting('app.bypass_rls', true) = 'on')$f$, t || '_tenant', t);
  END LOOP;
END $$;
