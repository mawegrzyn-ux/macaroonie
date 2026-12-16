-- 351_forecast_core.sql
--
-- The sales forecast, step F2 (16 Dec 2026; docs/FORECAST.md sections 3, 4
-- and 8.1): the Forecast module, each venue's forecast settings and parts of
-- the day, the manager's figures and the log of their saves.
--
--   forecast              the module (api/src/config/modules.js, a group of
--                         its own). View: the Forecast page; Use: enter and
--                         change the venue's forecast; Manage: the level, the
--                         parts of the day and the Delivery apps setting.
--                         Built-in roles take MODULES' defaults (owner and
--                         admin manage, operator use, viewer none).
--   forecast_venue_settings  one row per venue (none: the defaults): the
--                         level the manager enters at (day, part or week),
--                         whether Delivery apps typed into Cash Recon count as
--                         a channel (off: a venue that also rings those orders
--                         into the till would count them twice, decision D3),
--                         and whether Pepper writes notes each week (wave 3)
--   forecast_day_parts    named clock ranges per venue, on the hour or half
--                         hour; one may run past midnight. A part whose times
--                         change, or that is deleted, once it has figures is
--                         archived (archived_at), so past figures keep the
--                         hours they were made for
--   sales_forecasts       the manager's figures only, one row a figure: a day,
--                         a part of a day (part_id null: the Rest of the day)
--                         or a week (day: its Monday), for one channel or a
--                         typed total (channel 'all'). A figure can change
--                         until its day starts (its week, at Weekly); the
--                         route refuses a change after (decision D6)
--   sales_forecast_saves  each save of the manager's figures, with the cells
--                         it changed, from and to: the stale-save check, and
--                         later Pepper's review and the Undo of its tool
--
-- Who did something is kept as a name (*_name), never an Auth0 sub. Every
-- table has tenant_id with row-level security enabled and forced and the
-- standard policy. Runs again safely.

-- The module switch for every existing tenant (new ones seed from MODULES).
INSERT INTO tenant_modules (tenant_id, module_key, is_enabled)
SELECT t.id, 'forecast', true FROM tenants t
ON CONFLICT DO NOTHING;

-- Custom roles have no module defaults, so each takes a level from the
-- higher of what it has in Till reports and Cash Recon, where sales are seen
-- today: Manage on either manages the forecast; View or Use on either views
-- it; none on both, none. A role given a forecast level already keeps it.
UPDATE tenant_roles
   SET permissions = permissions || jsonb_build_object('forecast',
         CASE
           WHEN permissions->>'pos_reports' = 'manage' OR permissions->>'cash_recon' = 'manage' THEN 'manage'
           WHEN permissions->>'pos_reports' IN ('view', 'use') OR permissions->>'cash_recon' IN ('view', 'use') THEN 'view'
           ELSE 'none'
         END)
 WHERE NOT is_builtin
   AND NOT (permissions ? 'forecast');

CREATE TABLE IF NOT EXISTS forecast_venue_settings (
  venue_id             uuid        PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
  tenant_id            uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  level                text        NOT NULL DEFAULT 'day' CHECK (level IN ('day', 'part', 'week')),
  delivery_from_recon  boolean     NOT NULL DEFAULT false,
  pepper_notes         boolean     NOT NULL DEFAULT true,
  updated_at           timestamptz NOT NULL DEFAULT now(),
  updated_by_name      text
);
CREATE INDEX IF NOT EXISTS forecast_venue_settings_tenant ON forecast_venue_settings (tenant_id);

CREATE TABLE IF NOT EXISTS forecast_day_parts (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id     uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  name         text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  starts_at    time        NOT NULL CHECK (EXTRACT(MINUTE FROM starts_at) IN (0, 30) AND EXTRACT(SECOND FROM starts_at) = 0),
  ends_at      time        NOT NULL CHECK (EXTRACT(MINUTE FROM ends_at) IN (0, 30) AND EXTRACT(SECOND FROM ends_at) = 0),
  sort_order   int         NOT NULL DEFAULT 0,
  archived_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_at <> ends_at)
);
CREATE INDEX IF NOT EXISTS forecast_day_parts_venue ON forecast_day_parts (tenant_id, venue_id, sort_order);

CREATE TABLE IF NOT EXISTS sales_forecasts (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id         uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  span             text        NOT NULL CHECK (span IN ('day', 'part', 'week')),
  day              date        NOT NULL,
  part_id          uuid        REFERENCES forecast_day_parts(id),
  channel          text        NOT NULL CHECK (channel IN ('all', 'till', 'kiosk', 'online', 'gloriafood', 'imported', 'delivery')),
  amount_pence     integer     NOT NULL CHECK (amount_pence >= 0),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  updated_by_name  text,
  CHECK (span = 'part' OR part_id IS NULL),
  CHECK (span <> 'week' OR EXTRACT(ISODOW FROM day) = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS sales_forecasts_cell
  ON sales_forecasts (venue_id, span, day, part_id, channel) NULLS NOT DISTINCT;
CREATE INDEX IF NOT EXISTS sales_forecasts_venue_day ON sales_forecasts (tenant_id, venue_id, day);

CREATE TABLE IF NOT EXISTS sales_forecast_saves (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id     uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  week_start   date        NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  via          text        NOT NULL DEFAULT 'page' CHECK (via IN ('page', 'pepper')),
  by_name      text,
  at           timestamptz NOT NULL DEFAULT now(),
  changes      jsonb       NOT NULL DEFAULT '[]'::jsonb
);
CREATE INDEX IF NOT EXISTS sales_forecast_saves_week ON sales_forecast_saves (tenant_id, venue_id, week_start, at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['forecast_venue_settings', 'forecast_day_parts', 'sales_forecasts', 'sales_forecast_saves'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
             OR current_setting('app.bypass_rls', true) = 'on')$p$, t);
  END LOOP;
END $$;
