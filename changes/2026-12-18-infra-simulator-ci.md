# The restaurant simulator runs in CI

- Every pull request runs the simulator's unit tests in the Shared unit tests check.
- Every night, and whenever someone presses Run workflow on the Simulator workflow in GitHub Actions, the two small scenarios (one venue, and a chain of three) run for two minutes each against an API on the runner. A red run shows on the Actions tab with the reports kept for 14 days; it blocks no merge.
- No migration.
