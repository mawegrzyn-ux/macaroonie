# Testing: each test over time, flaky tests and the tests that fail at a risky hour

- On the Testing page's Tests tab, each test on its file's page has a strip of its last 30 results
  on main, oldest on the left, with the results written beside it. Each result has a shape and a
  word as well as a colour: passed, failed, skipped, did not run (the file failed first), not
  known (the run did not say; never counted as passed) and not in the file yet. Results are kept 30
  days, and the page says the strip goes back only that far.
- **History** on a test opens its own view in its row, with a link that can be shared: the strip
  to pick a run from (a tap or the arrow keys) with a link to that run, how many runs it passed and
  failed in the 30 days, its last pass and last failure with the error's first 2 KB, and for an API
  test how it did at each of the fake clock's moments in the latest fake-clock run on main (the
  nightly one, or one started by hand with Run workflow): passed, failed, skipped, did not run
  (its file failed on loading there), not known or not in the file yet. A row whose test failed at
  a moment says so ("Failed at 03:30 on the fake clock"), and the file's facts name the moments it
  failed at outside its tests.
- Trends lists the **flaky tests**: each test that failed and passed with nothing changed, on the
  same commit (a re-run, or another run of it) or on main when the next run passed with its file
  holding the same tests, with how often, the runs of the latest pair and a link to the test. The
  Monday mail names up to ten of the week's.
- Trends also lists the **tests that fail at a risky hour**: each test that failed at one of the
  fake clock's moments in the window, with the moments and on how many nights.
- A re-run of a CI run keeps the first attempt's results beside its own, so a test that failed and
  then passed on a re-run is seen.
- Migration 375 (an attempt on each test result row).
