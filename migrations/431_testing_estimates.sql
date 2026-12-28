-- 431_testing_estimates.sql
--
-- The Testing page's Estimates tab (docs/TESTING.md): each piece of work,
-- how long it was thought to take and how long it took. The words are in the
-- code (docs/claude/estimates/, one file each, and the 355 pieces before
-- 28 Dec 2026 in scripts/testing/estimates-earlier.json); this table is made
-- from them after each deploy by the test-runs job
-- (api/src/services/testingEstimates.js), with the pull request, its merge
-- and its size from the checkout's own git history. Nobody writes it by hand.
-- A platform table like test_cases: no tenant_id, no RLS, read and written in
-- system mode behind requirePlatformAdmin.

CREATE TABLE IF NOT EXISTS test_estimates (
  name           text PRIMARY KEY,   -- the file's name, or earlier-001 for a piece before 28 Dec 2026
  day            date NOT NULL,
  area           text,
  title          text NOT NULL,
  est_from       int,                -- minutes; both empty when no estimate was made
  est_to         int,
  estimated_at   timestamptz,
  started_at     timestamptz,
  built_at       timestamptz,
  paused_min     int,
  build_min      int,                -- empty while it is being built
  model          text,
  effort         text,
  spec_rounds    int,
  review_rounds  int,
  findings       int,
  built_with     text,               -- the piece it was built and timed with
  roadmap        text[] NOT NULL DEFAULT '{}',
  problems       text[] NOT NULL DEFAULT '{}',   -- what the file says that can't be read
  pr             int,
  merged_at      timestamptz,
  files          int,                -- the whole pull request's size
  added          int,
  removed        int
);

-- The commit the table was made at, and the last try that failed.
ALTER TABLE test_list ADD COLUMN IF NOT EXISTS estimates_sha text;
ALTER TABLE test_list ADD COLUMN IF NOT EXISTS estimates_at timestamptz;
ALTER TABLE test_list ADD COLUMN IF NOT EXISTS estimates_error text;
ALTER TABLE test_list ADD COLUMN IF NOT EXISTS estimates_failed_at timestamptz;
