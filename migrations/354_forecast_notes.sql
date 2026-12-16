-- 354_forecast_notes.sql
--
-- The sales forecast, step F5 (16 Dec 2026; docs/FORECAST.md sections 4.1,
-- 5.9, 5.10 and 6): Pepper's words.
--
--   sales_forecast_notes  what the model wrote about a venue's week, kept
--                         whole. kind 'week': the weekly notes (a summary,
--                         a note per day, flags, the judgement adjustments the
--                         rules kept, and what Pepper has been getting wrong);
--                         kind 'review': a review of the manager's figures
--                         (the figures reviewed and each listed day's verdict).
--                         left_out: the adjustments the rules refused, each
--                         with why (5.9). made_by_name is null for the job
--   forecast_venue_settings gains the weekly notes' claim (notes_week, the
--                         Monday of the week the job last wrote notes for)
--                         and why its last weekly notes were not written
--                         (notes_error: Pepper off, the allowance spent, a
--                         failed call)
--
-- sales_forecast_proposals.notes_id (353) names the notes whose judgement a
-- run applied. Who did something is kept as a name (*_name), never an Auth0
-- sub. The new table has tenant_id with row-level security enabled and forced
-- and the standard policy. Runs again safely.

ALTER TABLE forecast_venue_settings
  ADD COLUMN IF NOT EXISTS notes_week   date,
  ADD COLUMN IF NOT EXISTS notes_error  text;

CREATE TABLE IF NOT EXISTS sales_forecast_notes (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id      uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  week_start    date        NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  kind          text        NOT NULL CHECK (kind IN ('week', 'review')),
  made_at       timestamptz NOT NULL DEFAULT now(),
  made_by_name  text,
  body          jsonb       NOT NULL DEFAULT '{}'::jsonb,
  left_out      jsonb       NOT NULL DEFAULT '[]'::jsonb,
  error         text
);
CREATE INDEX IF NOT EXISTS sales_forecast_notes_week
  ON sales_forecast_notes (tenant_id, venue_id, week_start, kind, made_at);
CREATE INDEX IF NOT EXISTS sales_forecast_notes_latest
  ON sales_forecast_notes (tenant_id, venue_id, kind, made_at);

ALTER TABLE sales_forecast_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_forecast_notes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON sales_forecast_notes;
CREATE POLICY tenant_isolation ON sales_forecast_notes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');
