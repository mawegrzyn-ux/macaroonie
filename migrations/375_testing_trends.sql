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
