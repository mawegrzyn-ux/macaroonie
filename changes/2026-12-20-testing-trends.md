# Testing: trends, a Monday mail and the fake clock every night

- The Testing page has a **Trends** tab: for the last 7, 30 or 90 days, each tool's pass rate (on
  main too), how long its runs take (the median and the 90th percentile) and a strip of its days,
  passed and failed; CI's parts, slowest first; and the simulator's response time per scenario
  with a line of each night. Every figure is written out, and a tap or the arrow keys show a day
  or a night. A card for flaky tests says they are not counted yet.
- Platform admins get a mail every Monday from 07:00 UK time about the week before: its runs, the
  nightly tools' runs by how they started, what is failing on main now with its failing tests and
  a link to each run, the slowest part of CI, and a link to Trends. It is sent once, never with no
  GitHub key saved or in a week with no run.
- A new nightly tool, **Fake clock**, runs the API tests with the clock set to four hours where
  tests that read it break: just after midnight on 1 January, 03:30 before the trading day starts,
  Monday 00:05, and just after the UK clocks go forward. Its run says how many moments passed
  ("4 moments: 3 passed, 03:30 had 1 failing") and its page lists each moment's failing tests. A
  pull request that changes it runs a short self-test of it.
- The Platform page's **Services** tab has a **Tests last night** card: the simulator's and the
  fake clock's last nightly run, with a link to each.
- Migration 375 (the weekly mail's columns on `test_github`).
