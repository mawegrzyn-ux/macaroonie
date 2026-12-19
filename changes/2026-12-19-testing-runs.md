# The Testing page follows every test run on GitHub

- The Testing page has three new tabs beside Tests. **Tools** shows each tool with its last
  run, how it is started and a link to its workflow on GitHub: CI, the deploy's builds, the
  deploys (read only), the simulator, the hub and Remote on Windows, and the Android and Office
  app builds.
- **Runs** lists every run, newest first, filtered by tool, status, branch and whether to show
  runs from forks (counted, never read). Every status is a word as well as a colour: Queued,
  Waiting, Running, Passed, Failed, Cancelled, Timed out, Skipped, Could not start, and Looks
  stuck for a run past its tool's time.
- A run's page gives its branch, commit, pull request, who started it and when, its jobs with
  their steps and times, where it failed, the simulator's checks and mismatches per scenario,
  and a job's log on demand (the last part of it). Every page links to the run on GitHub.
- **Settings** takes a read-only GitHub key, saved and removed by a platform admin in person.
  It is checked with GitHub first, sealed, and only its last four characters are shown, with
  its expiry. With no key nothing is read, and the page says so.
- Platform admins get one email when a tool fails after passing or passes again, a deploy fails
  or the next one passes, a run looks stuck, the key expires within 14 days, or a workflow is
  switched off on GitHub.
- Pull requests: CI has a new job, the deploy's builds (the office, the kiosk designer demo and
  the till apps, with the office's 6 MiB check), so a build that breaks fails before the merge,
  not in the deploy. The simulator's nightly run writes one result line the page reads.
- Runs are kept 13 months.
- Migration 374 (`test_runs`, `test_github`).
