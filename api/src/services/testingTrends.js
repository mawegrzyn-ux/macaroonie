// src/services/testingTrends.js
//
// The test platform's trends (docs/TESTING.md Part 1, section 5, wave 2):
// what the runs the test-runs job recorded (test_runs, migration 374) say
// over a window of days. One reader, used by the Testing page's Trends tab
// (GET /api/platform/testing/trends) and by the weekly mail
// (services/testingWeekly.js), so both give the same figures.
//
//   testingTrends({ days, from, to, now })
//     window   { days, from, to }: the last `days` days to `now` (7, 30 or 90),
//              or from..to when given (the weekly mail's week)
//     tools    each tool (testing/tools.js), in its order: runs, passed,
//              failed (failed, timed out or could not start), other (cancelled,
//              skipped), pass_rate (passed of passed and failed, null with
//              neither), the same on main (pushes and schedules, never pull
//              requests), the duration's median and p90 in seconds (runs that
//              passed or failed, from their start to their finish), its runs
//              by how they started [{ trigger, runs, passed, failed }] (most
//              first: schedule, workflow_dispatch, push...) and its days
//              [{ day, passed, failed }] (UK days with a run)
//     ci       CI's parts: each job of CI's runs (completed, passed or
//              failed) with its median and p90 seconds and how many ran;
//              slowest is the one with the longest median
//     sim      the simulator's p95 response time per scenario, from its
//              result lines: runs, latest, median and highest, and each
//              run's value [{ at, p95_ms, ok }]
//     flaky    { built: false, tests: [] }: C4's (docs/TESTING.md Part 2,
//              C4), which fills it from the results per test
//
// Every run here is this repository's (never a fork's) and finished; a run
// counts in the window by when it was made (created_at). Medians and p90s
// are interpolated between the two nearest values (Postgres's
// percentile_cont, and percentile() here for the simulator's), so a figure
// can fall between two runs' own.

import { systemSql } from '../config/db.js'
import { tools } from '../testing/tools.js'

export const WINDOWS = [7, 30, 90]
export const DEFAULT_DAYS = 30
const FAILED = ['failed', 'timed_out', 'could_not_start']
const TZ = 'Europe/London'
const ISO_SECOND = '^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ$'

/** A number to one decimal, or null. */
const one = v => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10) / 10)
const rate = (passed, failed) => (passed + failed ? Math.round((passed / (passed + failed)) * 1000) / 10 : null)

/** The value at p (0 to 1) of numbers, interpolated as Postgres's percentile_cont is. */
export function percentile(values, p) {
  const v = values.filter(x => Number.isFinite(x)).sort((a, b) => a - b)
  if (!v.length) return null
  const at = p * (v.length - 1)
  const lo = Math.floor(at)
  const hi = Math.ceil(at)
  return v[lo] + (v[hi] - v[lo]) * (at - lo)
}

/** The window: the last `days` days to `now`, or from..to. */
export function trendsWindow({ days = DEFAULT_DAYS, from = null, to = null, now = new Date() } = {}) {
  const end = to ? new Date(to) : new Date(now)
  const start = from ? new Date(from) : new Date(end.getTime() - days * 86_400_000)
  return { days: from ? Math.round((end - start) / 86_400_000) : days, from: start.toISOString(), to: end.toISOString() }
}

export async function testingTrends(opts = {}) {
  const window = trendsWindow(opts)
  const { from, to } = window

  const byTool = await systemSql`
    WITH r AS (
      SELECT tool, status,
        (ref = 'main' AND trigger NOT IN ('pull_request', 'pull_request_target')) AS main,
        CASE WHEN status IN ('passed', 'failed') AND started_at IS NOT NULL AND finished_at >= started_at
          THEN extract(epoch FROM finished_at - started_at) END AS secs
      FROM test_runs
      WHERE NOT fork AND finished_at IS NOT NULL AND created_at >= ${from} AND created_at < ${to}
    )
    SELECT tool,
      count(*)::int AS runs,
      count(*) FILTER (WHERE status = 'passed')::int AS passed,
      count(*) FILTER (WHERE status = ANY(${FAILED}))::int AS failed,
      count(*) FILTER (WHERE main)::int AS main_runs,
      count(*) FILTER (WHERE main AND status = 'passed')::int AS main_passed,
      count(*) FILTER (WHERE main AND status = ANY(${FAILED}))::int AS main_failed,
      count(secs)::int AS timed,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY secs) AS median_s,
      percentile_cont(0.9) WITHIN GROUP (ORDER BY secs) AS p90_s
    FROM r GROUP BY tool`

  const triggers = await systemSql`
    SELECT tool, coalesce(trigger, '') AS trigger, count(*)::int AS runs,
      count(*) FILTER (WHERE status = 'passed')::int AS passed,
      count(*) FILTER (WHERE status = ANY(${FAILED}))::int AS failed
    FROM test_runs
    WHERE NOT fork AND finished_at IS NOT NULL AND created_at >= ${from} AND created_at < ${to}
    GROUP BY 1, 2 ORDER BY 1, 3 DESC, 2`

  const days = await systemSql`
    SELECT tool, (created_at AT TIME ZONE ${TZ})::date::text AS day,
      count(*) FILTER (WHERE status = 'passed')::int AS passed,
      count(*) FILTER (WHERE status = ANY(${FAILED}))::int AS failed
    FROM test_runs
    WHERE NOT fork AND finished_at IS NOT NULL AND created_at >= ${from} AND created_at < ${to}
    GROUP BY 1, 2 ORDER BY 1, 2`

  // CI's parts: each of its jobs that ran to an end, from its own start and finish.
  const parts = await systemSql`
    WITH j AS (
      SELECT x ->> 'name' AS name,
        CASE WHEN x ->> 'started_at' ~ ${ISO_SECOND} AND x ->> 'completed_at' ~ ${ISO_SECOND}
          THEN extract(epoch FROM (x ->> 'completed_at')::timestamptz - (x ->> 'started_at')::timestamptz) END AS secs
      FROM test_runs r, jsonb_array_elements(CASE WHEN jsonb_typeof(r.jobs) = 'array' THEN r.jobs ELSE '[]'::jsonb END) x
      WHERE r.tool = 'ci' AND NOT r.fork AND r.finished_at IS NOT NULL AND r.created_at >= ${from} AND r.created_at < ${to}
        AND x ->> 'status' = 'completed' AND x ->> 'conclusion' IN ('success', 'failure')
    )
    SELECT name, count(*)::int AS runs,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY secs) AS median_s,
      percentile_cont(0.9) WITHIN GROUP (ORDER BY secs) AS p90_s
    FROM j WHERE secs IS NOT NULL AND secs >= 0 AND name IS NOT NULL
    GROUP BY name ORDER BY median_s DESC, name`

  // The simulator's p95 per scenario, from each run's result line.
  const sims = await systemSql`
    SELECT r.id, r.created_at, s ->> 'name' AS name, (s ->> 'p95_ms')::float8 AS p95_ms, (s ->> 'ok') = 'true' AS ok
    FROM test_runs r, jsonb_array_elements(r.result -> 'scenarios') s
    WHERE r.tool = 'sim' AND NOT r.fork AND r.finished_at IS NOT NULL AND r.created_at >= ${from} AND r.created_at < ${to}
      AND r.result ->> 'kind' = 'sim' AND jsonb_typeof(r.result -> 'scenarios') = 'array'
      AND jsonb_typeof(s -> 'p95_ms') = 'number' AND s ->> 'name' IS NOT NULL
    ORDER BY r.created_at, r.id`

  const T = new Map(byTool.map(r => [r.tool, r]))
  const D = new Map()
  for (const d of days) D.set(d.tool, [...(D.get(d.tool) || []), { day: d.day, passed: d.passed, failed: d.failed }])
  const G = new Map()
  for (const g of triggers) G.set(g.tool, [...(G.get(g.tool) || []), { trigger: g.trigger || null, runs: g.runs, passed: g.passed, failed: g.failed }])
  const toolRows = tools().map(t => {
    const r = T.get(t.id) || { runs: 0, passed: 0, failed: 0, main_runs: 0, main_passed: 0, main_failed: 0, timed: 0 }
    return {
      id: t.id, name: t.name, scheduled: !!t.scheduled,
      runs: r.runs, passed: r.passed, failed: r.failed, other: r.runs - r.passed - r.failed,
      pass_rate: rate(r.passed, r.failed),
      main: { runs: r.main_runs, passed: r.main_passed, failed: r.main_failed, pass_rate: rate(r.main_passed, r.main_failed) },
      duration: { median_s: one(r.median_s), p90_s: one(r.p90_s), runs: r.timed },
      triggers: G.get(t.id) || [],
      days: D.get(t.id) || [],
    }
  })

  const ciParts = parts.map(p => ({ name: p.name, runs: p.runs, median_s: one(p.median_s), p90_s: one(p.p90_s) }))

  const byScenario = new Map()
  for (const s of sims) {
    if (!Number.isFinite(s.p95_ms)) continue
    byScenario.set(s.name, [...(byScenario.get(s.name) || []), { at: new Date(s.created_at).toISOString(), p95_ms: one(s.p95_ms), ok: s.ok }])
  }
  const scenarios = [...byScenario.entries()].map(([name, series]) => {
    const values = series.map(x => x.p95_ms)
    return {
      name, runs: series.length,
      latest_ms: series[series.length - 1].p95_ms,
      median_ms: one(percentile(values, 0.5)),
      max_ms: Math.max(...values),
      series,
    }
  }).sort((a, b) => a.name.localeCompare(b.name))

  return {
    window,
    tools: toolRows,
    ci: { parts: ciParts, slowest: ciParts[0] || null },
    sim: { scenarios },
    // C4 (docs/TESTING.md Part 2): the tests that both passed and failed on
    // the same commit, from the results per test. Not built yet.
    flaky: { built: false, tests: [] },
  }
}
