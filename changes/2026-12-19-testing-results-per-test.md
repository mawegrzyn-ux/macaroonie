# The Testing page shows each test's result and a run's failing tests

- The Tests tab now says how each test did on **main**: the header names the last CI run on
  main that was read, with its counts and a link to it; each file in a suite starts with its
  last result ("Failed, 1 of 12 tests failed", "Results incomplete, 20 of 24 reported"); and a
  file's page shows every test's result with its error, a skip's reason, and when a test that
  passes now last failed. Tests made in a loop that failed or were skipped are listed by their
  own names.
- Every result is a word as well as a colour: Passed, Failed, Skipped, To do, Did not run (the
  file failed on loading, before any test reported), Results incomplete (the run reported fewer
  tests than the file holds) and No result (a test the run did not report, or whose failure the
  run's line left out, never shown as Passed).
- Two tests with the same name in a file are told apart by their line. A test file whose
  clean-up fails after its tests passed shows Failed with its tests Passed. The tests inside a
  skipped describe block show Skipped.
- A CI run's page lists its test steps with how many passed, failed and were skipped, then its
  failing tests (up to 100) with their file, line, step and error. A test that failed in a
  hook, in its describe block or outside its tests says so. Each links to its file on the Tests
  tab with the test marked, and back to the run. Files with incomplete results, jobs that gave
  no results and the skipped tests follow.
- A run's one-line result is now its counts ("1,612 passed, 1 failed, 3 skipped").
- The hub and Remote installer runs on Windows show each PowerShell's checks: how many passed,
  the ones that failed with their line in the test script, and where a script stopped.
- Only runs on main set a test's result; a pull request's failures show on its own run page.
  Results are kept 30 days; runs stay 13 months.
- Pull requests: CI's test steps print the same output as before, then one result line; a
  failing test still fails the step.
- Migration 374 (`test_file_results`, `test_failures`).
