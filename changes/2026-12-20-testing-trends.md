# Testing: trends, a Monday mail and the fake clock every night

- The Testing page has a **Trends** tab: for the last 7, 30 or 90 days, each tool's pass rate (on
  main too), how long its runs take (the median and the 90th percentile) and a strip of its days,
  passed and failed; CI's parts, slowest first; and the simulator's response time per scenario
  with a line of each night. Every figure is written out in the tables and under each strip and
  line, a day with a failure is marked under the strip as well as red, and a tap (it stays until
  you tap elsewhere), a pointer or the arrow keys show a day or a night. The flaky tests and the
  tests that fail at a risky hour have their own cards (C4: its own changelog entry). The Tools
  tab's last 30 days counts runs the same way as Trends.
- Platform admins get a mail every Monday from 07:00 UK time about the week before: its runs, the
  nightly tools' runs by how they started, what is failing on main now (as the mail on a change
  keeps it) with its failing tests and a link to each run, the slowest part of CI, the week's flaky
  tests with a link to each on its own line, and a link to Trends. Its subject says how many tools
  are failing on main ("2 tools failing on main"). It is sent once, never with no
  GitHub key saved or in a week with no run.
- A new nightly tool, **Fake clock**, runs the API tests with the clock set to five moments where
  tests that read it break: just after midnight on 1 January, 03:30 before the trading day starts,
  Monday 00:05, just after the UK clocks go forward, and 23:30 UTC on a summer Sunday (already
  Monday in London). Its run says how many moments passed ("5 moments: 4 passed, 03:30 had 1
  failing test") and its page lists each moment ("Clock set to 14 Jan 2027, 03:30 UTC") with its
  failing tests. A pull request that changes it runs a short self-test of it.
- The Platform page's **Services** tab has a **Tests last night** card: the simulator's and the
  fake clock's last nightly run, with a link to each.
- Migration 375 (the weekly mail's columns on `test_github`).
