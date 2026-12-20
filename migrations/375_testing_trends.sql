-- 375_testing_trends.sql
--
-- The test platform's wave 2 (docs/TESTING.md Part 1, section 5 and D6):
-- the weekly mail to platform admins. The Trends tab and the Platform
-- page's "Tests last night" read test_runs (migration 374) as it is; only
-- the weekly mail keeps something, on test_github's one row, so it goes
-- once a week whichever API process and however many restarts.
--
-- The test-runs job (api/src/jobs/test-runs.js) asks every minute
-- (services/testingWeekly.js sendWeeklyReport()). From Monday 07:00 UK time
-- to the end of Monday, a process claims the week that has just ended by
-- moving weekly_week on to its Monday (UPDATE ... WHERE weekly_week is
-- older), and only the process whose claim took mails it. Nothing is
-- claimed while no GitHub key is saved or no run was recorded that week.
-- A process that stops between its claim and its mail loses that week's
-- mail: it is never sent twice.

ALTER TABLE test_github
  ADD COLUMN IF NOT EXISTS weekly_week       date,        -- the Monday the last claimed week started on (UK)
  ADD COLUMN IF NOT EXISTS weekly_claimed_at timestamptz,
  ADD COLUMN IF NOT EXISTS weekly_claimed_by text,        -- host:pid of the process that claimed it
  ADD COLUMN IF NOT EXISTS weekly_sent_at    timestamptz, -- when its mail went (null: not sent, or no admin)
  ADD COLUMN IF NOT EXISTS weekly_sent_to    int,         -- how many admins it reached
  ADD COLUMN IF NOT EXISTS weekly_error      text;        -- why it was not sent, when it failed

-- C4, per test over time (docs/TESTING.md Part 2, C4 and C9): a re-run's
-- earlier attempt keeps its results per test, so a test that failed in one
-- attempt and passed in the next on the same commit is counted flaky
-- (services/testingTrends.js). Until now a new attempt deleted the earlier
-- one's rows (migration 374); from here each row carries its attempt, and
-- every reader of a run's or a file's results reads the run's current
-- attempt only (test_runs.gh_attempt). The rows already kept are the
-- current attempt's, so they take the run's own number.
ALTER TABLE test_file_results ADD COLUMN IF NOT EXISTS attempt int NOT NULL DEFAULT 1;
ALTER TABLE test_failures     ADD COLUMN IF NOT EXISTS attempt int NOT NULL DEFAULT 1;

UPDATE test_file_results x SET attempt = r.gh_attempt FROM test_runs r WHERE r.id = x.run_id AND x.attempt <> r.gh_attempt;
UPDATE test_failures     x SET attempt = r.gh_attempt FROM test_runs r WHERE r.id = x.run_id AND x.attempt <> r.gh_attempt;

-- One row per run, attempt, step and file (was per run, step and file).
ALTER TABLE test_file_results DROP CONSTRAINT IF EXISTS test_file_results_run_id_step_file_key;
CREATE UNIQUE INDEX IF NOT EXISTS test_file_results_attempt_key ON test_file_results (run_id, attempt, step, file);
