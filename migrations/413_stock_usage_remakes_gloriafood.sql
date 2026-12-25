-- 413_stock_usage_remakes_gloriafood.sql
--
-- Usage from sales, what it left out until now (docs/INVENTORY.md 7 and 13;
-- outstanding 71 and 75):
--
--   kds_log                 a remake says which dish and which line of the
--                           order it was, and how many (line_id: the till
--                           check's line, the online order's item, or the
--                           dish's place in a GloriaFood order; dish_id: a
--                           plain id, as every pointer at a menu dish).
--                           Usage from sales takes a remade dish off stock
--                           again. A remake kept before this has no line_id
--                           and stays out: its day is as it was.
--
--   gloriafood_map_rules    what a GloriaFood dish or option, known by its
--                           name only, is on our menus: the item mapping's
--                           rules for GloriaFood (shared/gloriafoodMapping.js
--                           turns each into a rule mapCheck() applies).
--     what        dish | option
--     ref         the name (an option: group, unit separator, name), lower
--                 case, spaces single: gfDishRef() / gfOptionRef()
--     name, group_name   as GloriaFood last wrote them, for the page
--     action      map (to target_*), ignore (not a sale) or keep (kept as
--                 sold: listed, nothing taken off)
--     venue_id    null: every venue
--
--   gloriafood_venue_links.rung_up_on_till   whether the venue's GloriaFood
--                           orders are also rung up on a till whose sales
--                           reach us: true, they take nothing off here (the
--                           till's do); false, they do; null, not said (they
--                           do, unless the venue has another till connected:
--                           then nothing is taken off until someone says).

ALTER TABLE kds_log
  ADD COLUMN IF NOT EXISTS line_id text,
  ADD COLUMN IF NOT EXISTS dish_id uuid,
  ADD COLUMN IF NOT EXISTS qty     numeric(10,2);
CREATE INDEX IF NOT EXISTS kds_log_remakes ON kds_log (tenant_id, venue_id, at) WHERE kind = 'remake';

ALTER TABLE gloriafood_venue_links ADD COLUMN IF NOT EXISTS rung_up_on_till boolean;

-- dish_cost_days gains the channel 'remake': dishes made again, for no money.
ALTER TABLE dish_cost_days DROP CONSTRAINT IF EXISTS dish_cost_days_channel_check;
ALTER TABLE dish_cost_days ADD CONSTRAINT dish_cost_days_channel_check
  CHECK (channel IN ('till', 'kiosk', 'online', 'imported', 'gloriafood', 'remake'));

CREATE TABLE gloriafood_map_rules (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id           uuid        REFERENCES venues(id) ON DELETE CASCADE,
  what               text        NOT NULL CHECK (what IN ('dish', 'option')),
  ref                text        NOT NULL CHECK (length(ref) BETWEEN 1 AND 420),
  name               text        NOT NULL,
  group_name         text,
  action             text        NOT NULL DEFAULT 'map' CHECK (action IN ('map', 'ignore', 'keep')),
  target_item_id     uuid,
  target_combo_id    uuid,
  target_option_ids  uuid[]      NOT NULL DEFAULT '{}',
  created_by         text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (action <> 'map' OR target_item_id IS NOT NULL OR target_combo_id IS NOT NULL OR (what = 'option' AND cardinality(target_option_ids) > 0))
);
CREATE UNIQUE INDEX gloriafood_map_rules_ref ON gloriafood_map_rules (tenant_id, venue_id, what, ref) NULLS NOT DISTINCT;

ALTER TABLE gloriafood_map_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE gloriafood_map_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY gloriafood_map_rules_tenant ON gloriafood_map_rules
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');
