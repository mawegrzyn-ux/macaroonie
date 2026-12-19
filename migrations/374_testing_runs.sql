-- 374_testing_runs.sql
--
-- The test platform's wave 1, monitor and report (docs/TESTING.md Part 1,
-- sections 5 to 7): every run of the tools' GitHub workflows and of the
-- deploy, recorded and followed by the test-runs job
-- (api/src/jobs/test-runs.js, services/testingRuns.js) with a read-only
-- GitHub key saved on the Testing page (platform_secrets, sealed). Platform
-- tables like test_cases (migration 373): no tenant_id, no RLS, read and
-- written in system mode, behind requirePlatformAdmin
-- (api/src/routes/testing.js). The per-test results (C2) add their own
-- tables here before this file is first applied.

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
  tool_states            jsonb NOT NULL DEFAULT '{}'
);

INSERT INTO test_github (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
