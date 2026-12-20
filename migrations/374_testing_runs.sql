-- 374_testing_runs.sql
--
-- The test platform's wave 1, monitor and report (docs/TESTING.md Part 1,
-- sections 5 to 7): every run of the tools' GitHub workflows and of the
-- deploy, recorded and followed by the test-runs job
-- (api/src/jobs/test-runs.js, services/testingRuns.js) with a read-only
-- GitHub key saved on the Testing page (platform_secrets, sealed). Platform
-- tables like test_cases (migration 373): no tenant_id, no RLS, read and
-- written in system mode, behind requirePlatformAdmin
-- (api/src/routes/testing.js). The per-test results (C2) are the last two
-- tables, test_file_results and test_failures.

-- One row per tool and GitHub run. A re-run of the same run (a new attempt)
-- updates the row: its jobs, result and notices start again. A run from a
-- fork (its head repository is not this one) is counted only: no branch,
-- title, actor, jobs, log or result is read or kept, and nothing is mailed.
CREATE TABLE IF NOT EXISTS test_runs (
  id               bigserial PRIMARY KEY,
  tool             text NOT NULL,          -- api/src/testing/tools.js
  workflow         text NOT NULL,          -- the workflow file, .github/workflows/<name>.yml
  gh_run_id        bigint NOT NULL,
  gh_attempt       int NOT NULL DEFAULT 1,
  run_number       int,
  fork             boolean NOT NULL DEFAULT false,
  trigger          text,                   -- GitHub's event: push, pull_request, schedule, workflow_dispatch...
  actor            text,                   -- who started it (a GitHub login); null for a fork
  ref              text,                   -- the branch; null for a fork
  sha              text,                   -- the commit
  pr_number        int,
  title            text,                   -- the commit or pull request title; null for a fork
  status           text NOT NULL CHECK (status IN
                     ('queued', 'waiting', 'running', 'passed', 'failed', 'cancelled', 'timed_out', 'skipped', 'could_not_start')),
  waiting_reason   text,
  gh_status        text,                   -- GitHub's own words, kept as read
  gh_conclusion    text,
  progress         jsonb,                  -- { jobs_done, jobs_total, step }
  jobs             jsonb NOT NULL DEFAULT '[]',  -- [{ id, name, status, conclusion, started_at, completed_at, steps: [...] }]
  jobs_read_at     timestamptz,
  jobs_final       boolean NOT NULL DEFAULT false, -- read again after the run finished: nothing more to follow
  created_at       timestamptz NOT NULL,   -- GitHub's: when the run was made
  started_at       timestamptz,            -- when this attempt started
  finished_at      timestamptz,
  seen_at          timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  stuck_at         timestamptz,            -- still not finished past its tool's timeout
  stuck_notified_at timestamptz,
  result           jsonb,                  -- the tool's last TESTPLAT-RESULT line, shape-checked
  result_line      text,                   -- one line: "2 scenarios: 2 passed", "Failed at Tests in API tests (part 2 of 4)"
  result_read_at   timestamptz,
  error            text,                   -- what could not be read for this run (never log text)
  notified_at      timestamptz,            -- its change was decided (and mailed when notice is set), once
  notice           text,
  read_tries       int NOT NULL DEFAULT 0, -- tries at reading its finished result that failed for a passing reason
                                           -- (a log not uploaded yet, a network error); it stops at READ_TRIES
  UNIQUE (tool, gh_run_id)
);

CREATE INDEX IF NOT EXISTS test_runs_by_tool ON test_runs (tool, created_at DESC);
CREATE INDEX IF NOT EXISTS test_runs_by_time ON test_runs (created_at DESC);
CREATE INDEX IF NOT EXISTS test_runs_open ON test_runs (tool) WHERE NOT jobs_final;

-- The GitHub side, one row: since when runs are watched (the key's saving),
-- the key's expiry as GitHub reports it, the lease that lets one API process
-- at a time poll, the rate limit's back-off, each request's ETag, the
-- workflows' states (active or switched off) and each tool's last state on
-- main, which the mail on a change compares with.
CREATE TABLE IF NOT EXISTS test_github (
  id                     smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  watching_since         timestamptz,
  key_expires_at         timestamptz,
  key_checked_at         timestamptz,
  key_expiry_notified_at timestamptz,
  lease_until            timestamptz,
  lease_by               text,
  polled_at              timestamptz,
  poll_error             text,
  poll_error_at          timestamptz,
  backoff_until          timestamptz,
  rate_remaining         int,
  etags                  jsonb NOT NULL DEFAULT '{}',
  workflows              jsonb NOT NULL DEFAULT '{}',
  tool_states            jsonb NOT NULL DEFAULT '{}',
  -- One more each time the key is saved or removed: a poll writes the key's
  -- expiry, its notice and its state only while this is still its key's.
  key_gen                int NOT NULL DEFAULT 0
);

INSERT INTO test_github (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Results per test (C2, docs/TESTING.md Part 2, C4, C5 and C7): what each
-- finished run's result lines said, written by the test-runs job when it
-- reads them (services/testingRuns.js). One row per run, step and file: CI's
-- node test files (kind 'tests', a step being one test step of a job, such
-- as api-2 or shared) and the Windows installers' scripts (kind 'checks', a
-- step being one PowerShell). on_main and created_at are the run's, kept
-- here so the Tests tab finds each file's last result on main without the
-- runs table. A re-run's new attempt replaces its rows. Kept 30 days, as
-- the design keeps result files; the runs themselves 13 months.
CREATE TABLE IF NOT EXISTS test_file_results (
  id           bigserial PRIMARY KEY,
  run_id       bigint NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
  tool         text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('tests', 'checks')),
  step         text NOT NULL,          -- api-2, shared, hub...; for checks the PowerShell
  suite        text,                   -- the registry's suite (scripts/testing/suites.json), when the file is in one
  file         text NOT NULL,          -- from the repository's root
  passed       int NOT NULL DEFAULT 0,
  failed       int NOT NULL DEFAULT 0,
  skipped      int NOT NULL DEFAULT 0,
  todo         int NOT NULL DEFAULT 0,
  listed       int,                    -- what the lister read in the file at the run's commit; null when it can't say
  file_failed  boolean NOT NULL DEFAULT false, -- failed outside its tests (on import), or a script stopped before its end
  last_line    int,                    -- a script that stopped: the line of the last check it printed (the ones above it ran)
  rows_complete boolean NOT NULL DEFAULT true, -- false when the step's line left out some of this file's failures
                                           -- or skips (it keeps 100 and 50): a test with no row has no result then
  duration_ms  int,
  on_main      boolean NOT NULL,
  created_at   timestamptz NOT NULL,   -- the run's
  UNIQUE (run_id, step, file)
);

CREATE INDEX IF NOT EXISTS test_file_results_main ON test_file_results (file, created_at DESC) WHERE on_main;
CREATE INDEX IF NOT EXISTS test_file_results_time ON test_file_results (created_at);

-- Each run's failing tests and checks, and its skipped and todo tests (the
-- design's T3: failures and skips as rows; a test not among them passed
-- when its file's count is whole). name is the test's own name as the
-- lister lists it (the describe() it sits in goes in path), the file's path
-- for a file that failed outside its tests (kind 'file'), or a check's text.
-- line is where the error was thrown, or the check's line in its script;
-- decl_line where the test is written (Node's own line for it), which tells
-- two tests of the same name in a file apart.
CREATE TABLE IF NOT EXISTS test_failures (
  id           bigserial PRIMARY KEY,
  run_id       bigint NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
  step         text NOT NULL,
  file         text NOT NULL,
  name         text NOT NULL,
  path         text,
  status       text NOT NULL CHECK (status IN ('failed', 'skipped', 'todo')),
  kind         text NOT NULL CHECK (kind IN ('test', 'hook', 'suite', 'file', 'check')),
  line         int,
  decl_line    int,
  error        text,                   -- the first lines of the error (2 KB at most), a skip's reason, or a check's step
  on_main      boolean NOT NULL,
  created_at   timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS test_failures_run ON test_failures (run_id);
CREATE INDEX IF NOT EXISTS test_failures_file ON test_failures (file, created_at DESC) WHERE on_main;
CREATE INDEX IF NOT EXISTS test_failures_time ON test_failures (created_at);
