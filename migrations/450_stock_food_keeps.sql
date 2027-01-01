-- 450_stock_food_keeps.sql
--
-- How long food keeps once something is done to it, and the containers of it in
-- the kitchen with their dates (docs/PROCESS_FLOWS.md 4.7, step 7).
--
--   food_keeps    for an inventory item or a prep recipe, in one state
--                 (delivered, thawed, opened, cut, portioned, out on the
--                 counter): after how long it is ready, how long it keeps,
--                 counted from when it started or from when it is ready, to
--                 that minute or to the end of that day, and whether a
--                 container of it may be topped up. The group's. A made
--                 batch's figure stays recipes.shelf_life_hours.
--   work_ready    a container (a tray, a tub, a box) at a venue: what it is and
--                 in which state, when that started, when it is ready, its
--                 use-by and what decided it. It never moves stock. It ends
--                 when it is used, thrown away, or its batch is undone.
--     not_after       the date on its pack, or of what it was made from: kept also
--                     when nobody has said how long it keeps, for what is made from it
--     contains ...    its allergens as they were known when it was logged: what its
--                     label says again, whatever its recipe or supplier is by then
--     production_id   the prep batch it holds
--     from_id         the container it was made from: it is never good for longer
--     log_id          one save makes them all; the first of them (save_key) is
--                     how the same save sent twice is known

CREATE TABLE food_keeps (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  item_id          uuid        REFERENCES inv_items(id) ON DELETE CASCADE,
  recipe_id        uuid        REFERENCES recipes(id) ON DELETE CASCADE,
  state            text        NOT NULL CHECK (state IN ('delivered', 'thawed', 'opened', 'cut', 'portioned', 'out')),
  ready_after_mins integer     NOT NULL DEFAULT 0 CHECK (ready_after_mins BETWEEN 0 AND 43200),
  keeps_mins       integer     NOT NULL CHECK (keeps_mins BETWEEN 0 AND 1051200),
  counted_from     text        NOT NULL DEFAULT 'start' CHECK (counted_from IN ('start', 'ready')),
  end_of_day       boolean     NOT NULL DEFAULT false,
  top_up           text        CHECK (top_up IN ('never', 'same_date')),
  updated_by       text,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(item_id, recipe_id) = 1),
  CHECK (CASE WHEN end_of_day THEN keeps_mins % 1440 = 0 ELSE keeps_mins > 0 END)
);
CREATE UNIQUE INDEX food_keeps_item ON food_keeps (item_id, state) WHERE item_id IS NOT NULL;
CREATE UNIQUE INDEX food_keeps_recipe ON food_keeps (recipe_id, state) WHERE recipe_id IS NOT NULL;
CREATE INDEX food_keeps_tenant ON food_keeps (tenant_id);

CREATE TABLE work_ready (
  id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid          NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id      uuid          NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  log_id        uuid          NOT NULL,
  item_id       uuid          REFERENCES inv_items(id) ON DELETE SET NULL,
  recipe_id     uuid          REFERENCES recipes(id) ON DELETE SET NULL,
  production_id uuid          REFERENCES stock_production(id) ON DELETE SET NULL,
  from_id       uuid          REFERENCES work_ready(id) ON DELETE SET NULL,
  name          text          NOT NULL,
  state         text          NOT NULL CHECK (state IN ('made', 'delivered', 'thawed', 'opened', 'cut', 'portioned', 'out')),
  started_at    timestamptz   NOT NULL,
  day           date          NOT NULL,
  ready_at      timestamptz,
  use_by        timestamptz,
  use_by_from   text          CHECK (use_by_from IN ('keeps', 'typed', 'pack', 'source')),
  not_after     timestamptz,
  contains      text[]        NOT NULL,
  may_contain   text[]        NOT NULL,
  allergens_known boolean     NOT NULL,
  top_up        text          CHECK (top_up IN ('never', 'same_date')),
  holds_qty     numeric(14,3) CHECK (holds_qty > 0),
  holds_unit    text,
  made_by       text,
  ended_at      timestamptz,
  ended_how     text          CHECK (ended_how IN ('used', 'thrown', 'undone')),
  ended_by      text,
  save_key      uuid,
  save_hash     text,
  created_at    timestamptz   NOT NULL DEFAULT now(),
  CHECK ((ended_at IS NULL) = (ended_how IS NULL)),
  CHECK (use_by <= not_after),
  CHECK ((holds_qty IS NULL) = (holds_unit IS NULL))
);
CREATE INDEX work_ready_open ON work_ready (tenant_id, venue_id, use_by) WHERE ended_at IS NULL;
CREATE INDEX work_ready_day ON work_ready (tenant_id, venue_id, day);
CREATE INDEX work_ready_log ON work_ready (log_id);
CREATE INDEX work_ready_production ON work_ready (production_id) WHERE production_id IS NOT NULL;
CREATE INDEX work_ready_from ON work_ready (from_id) WHERE from_id IS NOT NULL;
CREATE UNIQUE INDEX work_ready_save_key ON work_ready (tenant_id, venue_id, save_key) WHERE save_key IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['food_keeps', 'work_ready']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid OR current_setting(''app.bypass_rls'', true) = ''on'')', t || '_tenant', t);
  END LOOP;
END $$;
SELECT venue_policy('food_keeps', 'shared');
SELECT venue_policy('work_ready', 'venue');
SELECT practice_policy('work_ready');
