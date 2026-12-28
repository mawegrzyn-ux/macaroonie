# Estimates against actuals

One small file for each piece of work: the estimate made before it, and what the build took. A file
each, so two pull requests never edit the same one. Everything before 28 Dec 2026 is in
`docs/claude/estimates.md`, which takes no more rows.

- **Name**: `YYYY-MM-DD-<area>-<slug>.md`, the day it started and the area, as in `changes/`.
- **One file for each piece you estimate.** Two pieces in one pull request are two files. A group of
  steps built back to back (macaroonie-feature-step, section 7) is one file.

```
---
estimate: 40 to 60 min
estimated: 2026-12-28T16:20Z
started: 2026-12-28T16:25Z
built: 2026-12-28T17:10Z
model: <the session's model id>
effort: xhigh
spec rounds: 0
review rounds: 1
findings: 21
---
# Change the delivery day while approving

What was slower or quicker than thought, and why. A few lines.
```

| Line | What |
|---|---|
| `estimate` | Agent time to build it, written **before the first line of code** and never changed after: `40 to 60 min`, `20 min`, or `none` when none was made. Reading the notes, the design, the tests, the browser check and the docs are in it; waiting for CI isn't |
| `estimated` | When the estimate was made |
| `started`, `built` | From the first tool call on it to its last commit before the pull request (UTC). Leave `built` empty until then |
| `paused` | Minutes in between when nothing was being done (waiting for an answer, another piece): `15 min` |
| `model`, `effort` | From `get_session`: `session_context.model` and `effort_level` |
| `spec rounds`, `review rounds`, `findings` | How often the written rule was attacked before building, how often the build was reviewed, and the findings confirmed in all. Say **Spec revised after build** in the notes when a fix round changed the rule itself |
| `built with` | Another piece's file name, when both were built in one go: the times are in that file |
| `roadmap` | The roadmap's story ids, when it has them: `inventory.labels, inventory.production` |

`estimate`, `started`, `model` and `effort` are always there; the others when they are known.

**Never type** when the pull request opened or merged, how many rounds of checks it took, or how big
it was: GitHub knows, and typing it in afterwards is a second change for every merge.

`node scripts/testing/estimates.mjs` lists them newest first (`--since`, `--area`). The shared unit
tests fail on a file that can't be read (`shared/test/estimates.test.mjs`). The rules are in
`shared/testing/estimates.js`. For where the time went, `node scripts/session-timings.mjs` reads the
session's own log; put what it teaches in the notes, not its whole table.

## The scale

What pieces really took to build, 24 to 28 Dec 2026, from the first tool call to the commit with
tests, browser check and notes:

| Piece | Build |
|---|---|
| A fix or one small change in one place | 7 to 15 min |
| A new page or behaviour in one area, no table | 10 to 25 min |
| The same with a table, or across two or three areas | 20 to 35 min |
| A large one: many screens, a new kind of rule, or measuring a big group | 50 to 85 min |

Estimates in those days came out between two and three times too high, so start from this table and not from a
feeling. The Testing page's Estimates tab shows how the latest ones did, by week and by area. A piece with nothing to copy goes one row down. Add 20 to 35 minutes to merge (one round
of checks), and as much again for each more round.
