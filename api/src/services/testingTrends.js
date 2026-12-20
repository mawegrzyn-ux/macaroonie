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
//     flaky    the flaky tests (C4, flakyTests() below): each test that
//              failed and passed with nothing changed, with its counts and
//              the runs that show it; counted over the days results per
//              test are kept (30), so a longer window counts 30
//     clock    the tests that failed at a risky hour in the fake-clock runs
//              on main (C4, clockTests() below), with the moments named
//
// Every run here is this repository's (never a fork's) and finished; a run
// counts in the window by when it was made (created_at). Medians and p90s
// are interpolated between the two nearest values (Postgres's
// percentile_cont, and percentile() here for the simulator's), so a figure
// can fall between two runs' own.

import { systemSql } from '../config/db.js'
import { tools } from '../testing/tools.js'
import { readFileRuns, resultsIn, KEEP_DAYS } from './testingResults.js'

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
    flaky: await flakyTests(window, opts.now),
    clock: await clockTests(window),
  }
}

// ── Flaky tests (C4, docs/TESTING.md Part 2, C4; Part 1, section 5) ────

/** How many flaky tests a window lists at most (the total is given too). */
export const FLAKY_LIMIT = 100

/**
 * The flaky tests over a window: one rule, for the Trends tab and the
 * weekly mail. A test is flaky when it failed in one run and passed in
 * another with nothing changed between them, which the results per test
 * (C2's test_file_results and test_failures) can tell two ways:
 *
 *   same commit  it failed in one run or attempt and passed in another of
 *                the same commit (a re-run's attempts, or another run of
 *                the same sha, on any branch but a fork's)
 *   flip on main it failed in a run on main and passed in the next run on
 *                main that reported its file, at another commit, with the
 *                file holding as many tests in both (the lister's count at
 *                each commit: test_file_results.listed)
 *
 * "Passed" is resultsIn()'s, as the Tests tab's: a test with no row in a
 * file that reported in full; a file cut short, a step's line that left
 * rows out, or a file that failed before its tests is never a pass. A
 * test that failed and stayed failing is not flaky. The flip's limit: no
 * diff is read, so a fix to the test's own body, or to the code it tests,
 * that adds or removes no test in the file between the two runs looks the
 * same; each test names both runs and their commits so a person can tell.
 * Only runs made in the window count, both of a pair, and results are kept
 * KEEP_DAYS, so the window starts no earlier than that.
 */
export async function flakyTests(window, now = new Date()) {
  const keptFrom = new Date(new Date(now).getTime() - KEEP_DAYS * 86_400_000)
  const from = new Date(Math.max(new Date(window.from).getTime(), keptFrom.getTime()))
  const to = new Date(window.to)
  const out = { built: true, from: from.toISOString(), to: to.toISOString(), kept_days: KEEP_DAYS, total: 0, tests: [] }
  if (from >= to) return out
  // The files and commits with a failing test in the window (a file that
  // failed outside its tests is no test's failure).
  const failing = await systemSql`
    SELECT DISTINCT x.file, r.sha FROM test_failures x JOIN test_runs r ON r.id = x.run_id
    WHERE x.status = 'failed' AND x.kind <> 'file' AND NOT r.fork AND x.created_at >= ${from} AND x.created_at < ${to}`
  if (!failing.length) return out
  const files = [...new Set(failing.map(f => f.file))]
  const shas = [...new Set(failing.map(f => f.sha).filter(Boolean))]
  const runs = await readFileRuns({ files, from, to, shas })

  const byFile = new Map()
  for (const e of runs) {
    if (!byFile.has(e.file)) byFile.set(e.file, [])
    byFile.get(e.file).push(e)
  }
  const found = new Map()
  const runOf = e => ({ run_id: e.run_id, run_number: e.run_number, attempt: e.attempt, at: e.at, sha: e.sha, on_main: e.on_main })
  for (const [file, entries] of byFile) {
    // Oldest first; runs on main (their current attempt) in the order made.
    entries.sort((a, b) => new Date(a.at) - new Date(b.at) || a.run_id - b.run_id || a.attempt - b.attempt)
    const main = entries.filter(e => e.on_main && e.current)
    for (const e of entries) {
      for (const row of e.rows) {
        if (row.status !== 'failed' || row.kind === 'file') continue
        const check = row.kind === 'check'
        const t = { name: row.name, kind: check ? 'check' : 'test', line: check ? row.line : row.decl_line }
        const passedIn = b => resultsIn(b.fr, b.rows, [t]).tests.get(t.name).status === 'passed'
        const key = file + '\u0000' + row.name
        const seen = () => {
          if (!found.has(key)) {
            found.set(key, { file, suite: e.fr.suite, name: row.name, kind: t.kind, line: t.line, commits: new Set(), flips: 0, failed: new Set(), last: null })
          }
          return found.get(key)
        }
        const note = (rule, b) => {
          const f = seen()
          if (rule === 'same_commit') f.commits.add(e.sha)
          else f.flips++
          const last = { rule, failed: runOf(e), passed: runOf(b), error: row.error || null }
          const when = x => Math.max(new Date(x.failed.at).getTime(), new Date(x.passed.at).getTime())
          if (!f.last || when(last) >= when(f.last)) f.last = last
        }
        // Same commit: another run or attempt of this sha where it passed.
        const same = e.sha ? entries.find(b => b !== e && b.sha === e.sha && passedIn(b)) : null
        if (same) note('same_commit', same)
        // A flip on main: the next run on main that reported the file.
        if (e.on_main && e.current) {
          const next = main[main.indexOf(e) + 1]
          if (next && next.sha !== e.sha && e.fr.listed != null && next.fr.listed === e.fr.listed && passedIn(next)) note('flip', next)
        }
      }
    }
    // Each failing run of a flaky test, for its count.
    for (const e of entries) {
      for (const row of e.rows) {
        const f = row.status === 'failed' && found.get(file + '\u0000' + row.name)
        if (f) f.failed.add(e.run_id + ':' + e.attempt)
      }
    }
  }
  const tests = [...found.values()].map(f => ({
    file: f.file, suite: f.suite, name: f.name, kind: f.kind, line: f.line,
    same_commit: f.commits.size, flips: f.flips, failed: f.failed.size, last: f.last,
  })).sort((a, b) => (b.same_commit + b.flips) - (a.same_commit + a.flips)
    || new Date(b.last.passed.at) - new Date(a.last.passed.at) || a.file.localeCompare(b.file) || a.name.localeCompare(b.name))
  return { ...out, total: tests.length, tests: tests.slice(0, FLAKY_LIMIT) }
}

// ── Tests that fail at a risky hour (C4: the fake clock's moments) ─────

/**
 * The tests that failed at one of the fake clock's moments in its runs on
 * main in the window (nightly or by hand), from each run's result (kind
 * clock: up to 20 failing tests per moment, each with its file and suite):
 * { nights, tests: [{ file, suite, name, line, nights, moments: [{ id,
 * label, at, nights }], last: { run_id, run_number, at } }] }, the tests
 * failing on the most nights first. A test cut from a moment's 20 is not
 * named (the run's page says how many failed).
 */
export async function clockTests(window) {
  const runs = await systemSql`
    SELECT id, run_number, created_at, result FROM test_runs
    WHERE tool = 'fake-clock' AND NOT fork AND ref = 'main' AND trigger IN ('schedule', 'workflow_dispatch')
      AND finished_at IS NOT NULL AND result ->> 'kind' = 'clock' AND jsonb_typeof(result -> 'moments') = 'array'
      AND created_at >= ${window.from} AND created_at < ${window.to}
    ORDER BY created_at, id`
  const found = new Map()
  for (const run of runs) {
    for (const m of run.result.moments) {
      if (!m || !Array.isArray(m.failures)) continue
      for (const f of m.failures) {
        if (!f || typeof f.f !== 'string' || typeof f.n !== 'string' || f.k === 'file') continue
        const key = f.f + '\u0000' + f.n
        if (!found.has(key)) found.set(key, { file: f.f, suite: f.s || null, name: f.n, line: f.d ?? null, nights: new Set(), moments: new Map(), last: null })
        const t = found.get(key)
        t.nights.add(run.id)
        const id = m.id || m.label
        if (!t.moments.has(id)) t.moments.set(id, { id, label: m.label || id, at: m.at || null, nights: new Set() })
        t.moments.get(id).nights.add(run.id)
        t.last = { run_id: Number(run.id), run_number: run.run_number, at: run.created_at }
      }
    }
  }
  const tests = [...found.values()].map(t => ({
    file: t.file, suite: t.suite, name: t.name, line: t.line, nights: t.nights.size, last: t.last,
    moments: [...t.moments.values()].map(m => ({ id: m.id, label: m.label, at: m.at, nights: m.nights.size }))
      .sort((a, b) => String(a.at || '9').localeCompare(String(b.at || '9')) || a.label.localeCompare(b.label)),
  })).sort((a, b) => b.nights - a.nights || new Date(b.last.at) - new Date(a.last.at) || a.file.localeCompare(b.file) || a.name.localeCompare(b.name))
  return { nights: runs.length, tests }
}
