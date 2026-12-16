-- 353_forecast_proposals.sql
--
-- The sales forecast, step F3 (16 Dec 2026; docs/FORECAST.md sections 4.1,
-- 4.2, 5 and 5.10): Pepper's proposal.
--
--   sales_forecast_proposals  every run of Pepper's numbers for a venue's
--                         week, kept whole and never overwritten: Pepper's
--                         figure for a day as it stood at any moment is that
--                         day in the latest run of its week made before the
--                         moment (pepperAsOf() in salesForecastSvc.js).
--                         quality: full, partial or rough (5.7); inputs: what
--                         was known (each day's weather, bookings pace, Local
--                         info entries, closures, holidays, the days the
--                         screen left out); days: per day the figure, the
--                         steps in pounds with their words (5.8), the figure
--                         before the bias and judgement steps (before_bias,
--                         wave 3), the channels and the parts per channel.
--                         made_by_name is null for the nightly job
--   forecast_day_marks    a day marked by someone with Manage: 'unusual' (a
--                         power cut, a flood, a private hire) leaves it out of
--                         Pepper's history and, from wave 3, accuracy;
--                         'ordinary' puts back a day the screen called
--                         possibly unusual (5.5)
--   forecast_venue_settings gains the nightly job's claim (proposed_on, the
--                         venue's local date of its last run) and its last
--                         failure (proposal_error)
--
-- Who did something is kept as a name (*_name), never an Auth0 sub. Each new
-- table has tenant_id with row-level security enabled and forced and the
-- standard policy. Runs again safely.

ALTER TABLE forecast_venue_settings
  ADD COLUMN IF NOT EXISTS proposed_on     date,
  ADD COLUMN IF NOT EXISTS proposal_error  text;

CREATE TABLE IF NOT EXISTS sales_forecast_proposals (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id      uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  week_start    date        NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  made_at       timestamptz NOT NULL DEFAULT now(),
  made_by_name  text,
  quality       text        NOT NULL CHECK (quality IN ('full', 'partial', 'rough')),
  inputs        jsonb       NOT NULL DEFAULT '{}'::jsonb,
  days          jsonb       NOT NULL DEFAULT '{}'::jsonb,
  notes_id      uuid,
  error         text
);
CREATE INDEX IF NOT EXISTS sales_forecast_proposals_week
  ON sales_forecast_proposals (tenant_id, venue_id, week_start, made_at);

CREATE TABLE IF NOT EXISTS forecast_day_marks (
  tenant_id  uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id   uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  day        date        NOT NULL,
  kind       text        NOT NULL CHECK (kind IN ('unusual', 'ordinary')),
  reason     text        CHECK (reason IS NULL OR length(reason) <= 200),
  by_name    text,
  at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (venue_id, day)
);
CREATE INDEX IF NOT EXISTS forecast_day_marks_tenant ON forecast_day_marks (tenant_id, venue_id, day);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales_forecast_proposals', 'forecast_day_marks'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
             OR current_setting('app.bypass_rls', true) = 'on')$p$, t);
  END LOOP;
END $$;
