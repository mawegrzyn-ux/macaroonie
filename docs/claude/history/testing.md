# Test platform: what shipped

Completed work in this area, oldest first, as written at the time. Reference only: for how things work now read `docs/claude/areas/testing.md` and the code. A later entry can supersede an earlier one. The design is `docs/TESTING.md`.

New entries: a few lines each (what shipped, the migration number, the date, where the code is). No test tallies.

- **Test platform PR A: the area, and wave 0 trimmed** (19 Dec 2026, migration 370) — the `testing` area (`areas.json`, these notes, the CLAUDE.md row) and its design, `docs/TESTING.md`, with the owner's answers (D1 (a), no copy of live and no nightly backup for now, a read-only GitHub key only). Wave 0's safety fixes, built in their own areas: Clear bookings on the Test data page removes only the bookings its generator marked (`bookings.is_generated`) and never one with a card payment (bookings); `assertTestDatabase()` wants a database named `macaroonie_test...` and a role that is not a superuser, and `scripts/test-env.sh`, the browser harness's `start.sh` and the fake-clock runner refuse a deployed checkout (`scripts/refuse-deployed.sh`), and the harness and the Play Store pictures' API listen on `127.0.0.1` only (infra, shell; outstanding 384). Left: outstanding 440 to 443.
