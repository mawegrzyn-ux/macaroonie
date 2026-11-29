-- 322_kitchen_dish_times.sql
--
-- Kitchen dish times (28 Nov 2026): one row per dish per station it passed
-- through, so reports (the Kitchen dish times subject) and, next, learned
-- prep times can read how long each dish took at each station. Until now
-- the per-dish, per-station times sat only inside kds_orders.state.
--
-- The rows are worked out by ONE rule, dishTimes() in shared/pos/kitchenTimes.js
-- (flowTimes() for when a dish reached a station and how it was finished,
-- as the kitchen kept them when the dish was done there, item.timed; item.done
-- for when it was done; a printer's printed_via for when it printed), and
-- written by the Postgres store whenever it saves a kitchen order
-- (saveKitchenOrders() in api/src/services/posSvc.js, through keepDishTimes()
-- in kitchenSvc.js, inside the sequencer's transaction, in a savepoint): an
-- order's rows are replaced each time, so they follow bumps, remakes, recalls
-- and voids. Never write them any other way.
--
--   station_kind  prep, expo, runner (someone taps) or printer
--   trading_day   the venue's trading day the dish reached the station on
--                 (pos_settings day_starts_at, the venue's time zone), never
--                 midnight
--   hour          the hour (venue's clock) the dish reached the station: the
--                 same moment as trading_day, so a day then hour breakdown agrees
--   reached_at / done_at / seconds_at_station
--                 a printer: from reaching it to its first print
--   asleep_seconds  what Sleepers before the station held it for
--   how           tapped | alone (the dish's own time) | with_ticket |
--                 later_station | order_ready (another station or the office
--                 finished it: not time the station took) | printed
--   part_index    a meal deal's part, at a station that makes only some of
--                 its parts (meal_item_id / meal_name: the meal deal); no upper
--                 bound, as a till or kiosk meal deal has as many parts as picks
--   remade / recalled  remakes asked for here, bumps brought back (a meal
--                 deal's on its first part's row at the station)
--   voided        voided after it was done here (kept, flagged)
--
-- Learned prep times read the median of seconds_at_station per venue,
-- station and dish over some weeks, from rows finished 'tapped' or 'alone'
-- and not voided: kds_dish_times_own is that index.
--
-- kds_orders.dish_times_v: the version of the rule an order's rows were
-- written with. Orders kept before this (0) are filled by the background job
-- kitchen-dish-times when the API starts (backfillDishTimes() in kitchenSvc.js).

CREATE TABLE kds_dish_times (
  id                  uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid          NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id            uuid          NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  kitchen_order_id    text          NOT NULL REFERENCES kds_orders(id) ON DELETE CASCADE,
  order_number        text,
  order_source        text          NOT NULL CHECK (order_source IN ('till', 'online', 'gloriafood')),
  order_type_id       uuid,
  revenue_stream_id   uuid,
  -- The dish on the order (a check line's or online item's id), and the
  -- part's place in it for a meal deal's part.
  item_key            text          NOT NULL,
  part_index          smallint      CHECK (part_index IS NULL OR part_index >= 0),
  item_id             uuid,
  item_name           text          NOT NULL,
  meal_item_id        uuid,
  meal_name           text,
  qty                 numeric(10,3) NOT NULL DEFAULT 1,
  section_id          uuid,
  -- A station deleted since keeps the name and kind it had.
  station_id          uuid          REFERENCES kds_stations(id) ON DELETE SET NULL,
  station_name        text          NOT NULL,
  station_kind        text          NOT NULL CHECK (station_kind IN ('prep', 'expo', 'runner', 'printer')),
  trading_day         date          NOT NULL,
  hour                smallint      NOT NULL CHECK (hour BETWEEN 0 AND 23),
  fired_at            timestamptz,
  reached_at          timestamptz   NOT NULL,
  done_at             timestamptz   NOT NULL,
  seconds_at_station  int           NOT NULL CHECK (seconds_at_station >= 0),
  asleep_seconds      int           NOT NULL DEFAULT 0 CHECK (asleep_seconds >= 0),
  how                 text          NOT NULL CHECK (how IN ('tapped', 'alone', 'with_ticket', 'later_station', 'order_ready', 'printed')),
  prints              smallint      NOT NULL DEFAULT 0 CHECK (prints >= 0),
  remade              smallint      NOT NULL DEFAULT 0 CHECK (remade >= 0),
  recalled            smallint      NOT NULL DEFAULT 0 CHECK (recalled >= 0),
  voided              boolean       NOT NULL DEFAULT false,
  voided_at           timestamptz
);
-- An order's rows, replaced on every save; and the foreign keys' own
-- deletes (an order's cascade, a station deleted in Store tech), which name
-- only the column.
CREATE INDEX kds_dish_times_order ON kds_dish_times (kitchen_order_id);
CREATE INDEX kds_dish_times_station ON kds_dish_times (station_id);
-- Reports: a venue's trading days.
CREATE INDEX kds_dish_times_day ON kds_dish_times (tenant_id, venue_id, trading_day);
-- Learned prep times: the dish's own times at a station over some weeks.
CREATE INDEX kds_dish_times_own ON kds_dish_times (tenant_id, venue_id, station_id, item_id, trading_day)
  INCLUDE (seconds_at_station)
  WHERE how IN ('tapped', 'alone') AND NOT voided;

ALTER TABLE kds_dish_times ENABLE ROW LEVEL SECURITY;
ALTER TABLE kds_dish_times FORCE ROW LEVEL SECURITY;
CREATE POLICY kds_dish_times_tenant ON kds_dish_times
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

-- Which version of the rule an order's rows were written with (0: not yet).
ALTER TABLE kds_orders ADD COLUMN IF NOT EXISTS dish_times_v smallint NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS kds_orders_dish_times_v ON kds_orders (dish_times_v);
