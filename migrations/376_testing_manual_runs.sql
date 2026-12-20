-- 376_testing_manual_runs.sql
--
-- Manual checks (docs/TESTING.md Part 2, step C3; appendices C6 and C7): the
-- checks a person does by hand, written in the registry
-- (scripts/testing/suites.json, kind "manual") and recorded on the Testing
-- page by platform admins. Platform tables like test_runs and backlog_items:
-- no tenant_id, no RLS, read and written in system mode behind
-- requirePlatformAdmin (api/src/routes/testing.js,
-- api/src/services/testingManual.js).

-- A manual check is one row of test_cases of kind 'manual'. The registry's
-- device trials (kind 'trial') are folded into the manual checks: one entry
-- per check, one kind. Their old rows go (pre-production: nothing to keep);
-- the lister writes the checks again at the next commit.
DELETE FROM test_cases WHERE kind = 'trial';
ALTER TABLE test_cases DROP CONSTRAINT IF EXISTS test_cases_kind_check;
ALTER TABLE test_cases ADD CONSTRAINT test_cases_kind_check
  CHECK (kind IN ('test', 'loop', 'check', 'tool', 'action', 'manual'));
-- The deploy puts the new lister on disk before this file runs: a test-runs
-- tick in between lists the new commit with rows of kind 'manual', the old
-- check refuses them, and the commit is not tried again for 10 minutes
-- (testingList.js RETRY_MS). Forget that failure, so the first tick after
-- this migration lists the commit again.
UPDATE test_list SET tried_sha = NULL, tried_at = NULL, error = NULL WHERE id = 1;

-- One recorded run of a manual check. Evidence files are kept in private
-- storage under PRIVATE_DIR/testing/manual/<id>/ (services/privateStore.js),
-- named by a uuid each; the row keeps each file's id, the name it came with,
-- its size and the type read from its content. Kept 13 months: older rows and
-- their folders are removed by the test-runs job once a day.
CREATE TABLE IF NOT EXISTS test_manual_runs (
  id               bigserial PRIMARY KEY,
  check_id         text NOT NULL CHECK (check_id ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  result           text NOT NULL CHECK (result IN ('passed', 'failed', 'partly', 'could_not_run')),
  tested_kind      text NOT NULL CHECK (tested_kind IN ('commit', 'app', 'hub')),
  tested           text NOT NULL CHECK (length(tested) BETWEEN 1 AND 100),
  place            text CHECK (length(place) <= 200),
  notes            text CHECK (length(notes) <= 5000),
  evidence         jsonb NOT NULL DEFAULT '[]',
  recorded_by_sub  text NOT NULL,
  recorded_by      text,
  recorded_at      timestamptz NOT NULL DEFAULT now(),
  corrected_by_sub text,
  corrected_by     text,
  corrected_at     timestamptz
);

CREATE INDEX IF NOT EXISTS test_manual_runs_check ON test_manual_runs (check_id, recorded_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS test_manual_runs_recorded ON test_manual_runs (recorded_at);

-- Each check's changes since its last run, counted from the server's own git
-- history (git log --first-parent on the listed commit, the files' areas from
-- scripts/check-areas.mjs which). Counted again only when the listed commit
-- or the check's last run changes: head_sha and basis say what it was counted
-- for. merges holds the newest 50 (sha, subject, date).
CREATE TABLE IF NOT EXISTS test_manual_due (
  check_id    text PRIMARY KEY,
  head_sha    text NOT NULL,
  basis       text NOT NULL,
  state       text NOT NULL CHECK (state IN ('counted', 'never', 'no_areas', 'no_git', 'unknown_head', 'error')),
  since_sha   text,
  since_at    timestamptz,
  by_date     boolean NOT NULL DEFAULT false,
  at_least    boolean NOT NULL DEFAULT false,
  changes     int,
  merges      jsonb NOT NULL DEFAULT '[]',
  note        text,
  counted_at  timestamptz NOT NULL DEFAULT now()
);

-- The day the job last removed runs over 13 months old: claimed once a day
-- across the API's processes (rule 16).
ALTER TABLE test_list ADD COLUMN IF NOT EXISTS manual_swept_on date;
