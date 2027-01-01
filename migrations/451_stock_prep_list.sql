-- 451_stock_prep_list.sql
--
-- Today's prep and thaw list (docs/PROCESS_FLOWS.md step 8). The rule is
-- shared/prepList.js: what is wanted, less what is there, by station.
--
-- work_levels: how many containers of an item or a prep recipe in a state to
-- have ready, the group's. amounts: one for each weekday, Sunday first.
-- need_at: by when on that day. days_before: done that many days ahead (a
-- marinade overnight); food that has to thaw first is ahead by itself, by
-- food_keeps. each_qty, each_unit: what one container holds, to know how much
-- to make. station_id: whose job it is (the group's stations, migration 444).
--
-- work_level_venues: what one venue has otherwise, and what was counted there.
-- amounts, need_at: in place of the group's. count_*: the last typed count,
-- for the trading day it is for; only that day reads it.

CREATE TABLE work_levels (
  id          uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid          NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  item_id     uuid          REFERENCES inv_items(id) ON DELETE CASCADE,
  recipe_id   uuid          REFERENCES recipes(id) ON DELETE CASCADE,
  state       text          NOT NULL CHECK (state IN ('made', 'thawed', 'opened', 'cut', 'portioned', 'out')),
  station_id  uuid          REFERENCES work_stations(id) ON DELETE SET NULL,
  amounts     smallint[]    NOT NULL CHECK (array_length(amounts, 1) = 7),
  need_at     time          NOT NULL,
  days_before smallint      NOT NULL DEFAULT 0 CHECK (days_before BETWEEN 0 AND 3),
  each_qty    numeric(14,3) CHECK (each_qty > 0),
  each_unit   text,
  updated_by  text,
  updated_at  timestamptz   NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(item_id, recipe_id) = 1),
  CHECK (recipe_id IS NOT NULL OR state <> 'made'),
  CHECK ((each_qty IS NULL) = (each_unit IS NULL))
);
CREATE UNIQUE INDEX work_levels_item ON work_levels (item_id, state) WHERE item_id IS NOT NULL;
CREATE UNIQUE INDEX work_levels_recipe ON work_levels (recipe_id, state) WHERE recipe_id IS NOT NULL;
CREATE INDEX work_levels_tenant ON work_levels (tenant_id);
CREATE INDEX work_levels_station ON work_levels (station_id) WHERE station_id IS NOT NULL;

CREATE TABLE work_level_venues (
  tenant_id  uuid         NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id   uuid         NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  level_id   uuid         NOT NULL REFERENCES work_levels(id) ON DELETE CASCADE,
  amounts    smallint[]   CHECK (array_length(amounts, 1) = 7),
  need_at    time,
  updated_by text,
  updated_at timestamptz,
  count_day  date,
  count_left numeric(6,2) CHECK (count_left >= 0),
  counted_at timestamptz,
  counted_by text,
  PRIMARY KEY (venue_id, level_id),
  CHECK ((amounts IS NULL) = (need_at IS NULL)),
  CHECK (num_nonnulls(count_day, count_left, counted_at) IN (0, 3))
);
CREATE INDEX work_level_venues_tenant ON work_level_venues (tenant_id);
CREATE INDEX work_level_venues_level ON work_level_venues (level_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['work_levels', 'work_level_venues']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid OR current_setting(''app.bypass_rls'', true) = ''on'')', t || '_tenant', t);
  END LOOP;
END $$;
SELECT venue_policy('work_levels', 'shared');
SELECT venue_policy('work_level_venues', 'venue');
SELECT practice_policy('work_level_venues');
