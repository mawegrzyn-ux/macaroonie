-- 373_testing_tests_list.sql
--
-- The Tests list (docs/TESTING.md Part 2, step C1): every test and check at
-- the commit the server has checked out, for the Testing page's Tests tab.
-- The test-runs job (api/src/jobs/test-runs.js) runs the lister
-- (scripts/testing/catalogue.mjs) once per new commit and writes both tables
-- in system mode. Platform tables like backlog_items: no tenant_id, no RLS,
-- read only by platform admins (api/src/routes/testing.js).

-- One row per test, check, tool, office action or device trial. A row is
-- known by its suite, file and name: a renamed test is a new row, and the old
-- one gets gone_at and stays 30 days. Results per test come with wave 1 (C2),
-- in their own columns then.
CREATE TABLE IF NOT EXISTS test_cases (
  id           bigserial PRIMARY KEY,
  suite        text NOT NULL,
  file         text NOT NULL,
  name         text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('test', 'loop', 'check', 'tool', 'action', 'trial')),
  line         int,
  made         int,             -- a loop's entries, or a scenario's named checks
  counts       int NOT NULL DEFAULT 1, -- how many tests the row stands for (the lister's countOf)
  area         text,
  part         text,            -- the API suite's CI part: 1 to 4, or sweep
  wipes        boolean NOT NULL DEFAULT false,
  tags         text[] NOT NULL DEFAULT '{}',
  first_seen   timestamptz NOT NULL DEFAULT now(),
  first_commit text NOT NULL,
  seen_commit  text NOT NULL,
  gone_at      timestamptz,
  gone_commit  text,
  UNIQUE (suite, file, name)
);

CREATE INDEX IF NOT EXISTS test_cases_listed ON test_cases (suite, file, line) WHERE gone_at IS NULL;

-- The list itself, one row: the commit it was made at, the registry's suites
-- with their counts and what each needs and runs on, the totals, anything
-- not listed, and the lease that lets one API process at a time make it.
CREATE TABLE IF NOT EXISTS test_list (
  id             smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  commit_sha     text,          -- the commit checked out when the list was made
  branch         text,
  commit_date    timestamptz,
  listed_at      timestamptz,
  groups         jsonb NOT NULL DEFAULT '[]',
  suites         jsonb NOT NULL DEFAULT '[]',
  totals         jsonb NOT NULL DEFAULT '{}',
  unlisted       jsonb NOT NULL DEFAULT '[]',
  tried_sha      text,          -- the last commit the job tried, and what went wrong
  tried_at       timestamptz,
  error          text,
  lease_until    timestamptz,
  lease_by       text
);
