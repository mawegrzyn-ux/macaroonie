-- 323_kitchen_prep_times.sql
--
-- Prep times (29 Nov 2026): how long each dish takes at each prep station
-- of a venue, for a Sleeper set to Finish together (kds_stations settings
-- hold_mode 'together', shared/pos/kitchen.js): the dishes sent together
-- finish together, each held for the group's longest time to finish less its
-- own (finishAfter(), decideHolds()).
--
-- One row per venue, station and dish, kept once and read by every place
-- that uses them (the sequencer's kitchen config, the venue hub's copy of it,
-- the kitchen test bench, the Prep times card and the Sleeper's editor in
-- Store tech, the flow designer's Check a dish):
--   learned_secs / learned_n / learned_at
--                 the median of the dish's own times at the station
--                 (kds_dish_times, migration 322: how 'tapped' or 'alone', not
--                 voided, a dish's own row, not a meal deal's part) over the
--                 last 28 trading days, and how many dishes it is from;
--                 written by the kitchen-prep-times job (every night) and on
--                 demand (Store tech, Learn now). Used only from 10 dishes.
--   set_secs / set_by / set_at
--                 a time typed by a person, used over the learned one
--                 (null: none set)
-- The time used is set_secs, else learned_secs from 10 dishes, else none
-- (usedPrepSecs()). How long a Sleeper holds a dish is decided when the
-- dish is fired and kept on it (item.holds), so changing these rows never
-- moves a dish already held.
--
-- item_id is a menu_items id with no foreign key, as in kds_dish_times: a
-- dish taken off the draft can still be on the live menu and in the kitchen.
-- A station's rows go with it.

CREATE TABLE kds_prep_times (
  id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid          NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id      uuid          NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  station_id    uuid          NOT NULL REFERENCES kds_stations(id) ON DELETE CASCADE,
  item_id       uuid          NOT NULL,
  learned_secs  int           CHECK (learned_secs IS NULL OR learned_secs >= 0),
  learned_n     int           NOT NULL DEFAULT 0 CHECK (learned_n >= 0),
  learned_at    timestamptz,
  set_secs      int           CHECK (set_secs IS NULL OR set_secs BETWEEN 0 AND 14400),
  set_by        text,
  set_at        timestamptz,
  created_at    timestamptz   NOT NULL DEFAULT now(),
  updated_at    timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (station_id, item_id)
);
CREATE INDEX kds_prep_times_venue ON kds_prep_times (tenant_id, venue_id);

ALTER TABLE kds_prep_times ENABLE ROW LEVEL SECURITY;
ALTER TABLE kds_prep_times FORCE ROW LEVEL SECURITY;
CREATE POLICY kds_prep_times_tenant ON kds_prep_times
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');
