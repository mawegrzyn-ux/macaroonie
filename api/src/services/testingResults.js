// src/services/testingResults.js
//
// Results per test (docs/TESTING.md Part 2, C2: C4, C5, C7 and C9; migration
// 374's test_file_results and test_failures). Platform tables: system mode,
// no tenant in them, read behind requirePlatformAdmin (routes/testing.js).
//
// The test-runs job (services/testingRuns.js) reads a finished run's result
// lines from its jobs' logs (testing/resultLine.js) and hands them here:
//
//   writeResults(tx, run, tool, entries)   each file's counts, and the failing, skipped
//                                          and todo tests, of one run (once per attempt)
//   dropResults(runId)                     a re-run's earlier attempt's rows
//   pruneResults()                         rows older than KEEP_DAYS
//
// The Tests tab reads them back, for runs on main only (the design's T4: a
// pull request's failures show on its own run page):
//
//   lastMainRun()                          the latest CI run on main with results, its counts
//   lastFileResults(files)                 each file's last result on main
//   lastTestResults(file)                  a file's last result on main with each test's
//   suiteHasResults(suite)                 whether runs on main report results for a suite
//
// A test's result on main: failed, skipped or todo when its name is among
// that run's rows for the file; "not run" when the file failed outside its
// tests; "no result" when the file's count was short of the list (the run
// stopped before it, often --test-force-exit); otherwise passed. A Windows
// script that stopped before its end: its checks up to the last line it
// printed passed (or failed, by their own rows), the ones after "no result".

import { systemSql } from '../config/db.js'
import { shellOf } from '../testing/resultLine.js'

export const KEEP_DAYS = 30
const cut = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n))

/** The rows of one finished run's results: [{ job, results }] as resultLine.js read them. */
export function rowsOf(run, tool, kind, entries, onMain) {
  const files = []
  const tests = []
  const at = run.created_at
  for (const e of entries) {
    for (const r of e.results || []) {
      if (kind === 'tests') {
        for (const f of r.files) {
          files.push({
            run_id: run.id, tool: tool.id, kind, step: r.step, suite: f.s, file: f.f,
            passed: f.p, failed: f.x, skipped: f.k, todo: f.t, listed: f.l, file_failed: !!f.e, last_line: null, duration_ms: f.ms,
            on_main: onMain, created_at: at,
          })
        }
        for (const f of r.failures) {
          tests.push({
            run_id: run.id, step: r.step, file: f.f, name: cut(f.n, 500), path: cut(f.path, 500), status: 'failed', kind: f.k,
            line: f.at, error: cut(f.e, 2048), on_main: onMain, created_at: at,
          })
        }
        for (const f of r.skips) {
          tests.push({
            run_id: run.id, step: r.step, file: f.f, name: cut(f.n, 500), path: cut(f.path, 500), status: f.k === 'todo' ? 'todo' : 'skipped', kind: 'test',
            line: null, error: cut(f.r, 2048), on_main: onMain, created_at: at,
          })
        }
      } else if (kind === 'checks') {
        const script = r.script || tool.script
        if (!script) continue
        const step = cut(r.shell || shellOf(e.job) || e.job, 40) || 'checks'
        files.push({
          run_id: run.id, tool: tool.id, kind, step, suite: tool.suite, file: script,
          passed: r.passed, failed: r.failed, skipped: 0, todo: 0, listed: null, file_failed: !r.ended, duration_ms: null,
          // A script that stopped: its checks run in order, so the ones above its last printed line ran.
          last_line: r.ended ? null : Math.max(0, ...r.checks.map(c => c.line || 0)) || null,
          on_main: onMain, created_at: at,
        })
        for (const c of r.checks.filter(x => !x.ok)) {
          tests.push({
            run_id: run.id, step, file: script, name: cut(c.text, 500), path: null, status: 'failed', kind: 'check',
            line: c.line, error: cut(c.step, 2048), on_main: onMain, created_at: at,
          })
        }
      }
    }
  }
  return { files, tests }
}

const FILE_COLS = ['run_id', 'tool', 'kind', 'step', 'suite', 'file', 'passed', 'failed', 'skipped', 'todo', 'listed', 'file_failed', 'last_line', 'duration_ms', 'on_main', 'created_at']
const TEST_COLS = ['run_id', 'step', 'file', 'name', 'path', 'status', 'kind', 'line', 'error', 'on_main', 'created_at']

/** Writes one run's rows in `tx` (the run's own update goes in the same transaction). */
export async function writeResults(tx, run, tool, kind, entries, onMain) {
  const { files, tests } = rowsOf(run, tool, kind, entries, onMain)
  await tx`DELETE FROM test_file_results WHERE run_id = ${run.id}`
  await tx`DELETE FROM test_failures WHERE run_id = ${run.id}`
  for (let i = 0; i < files.length; i += 500) {
    await tx`INSERT INTO test_file_results ${tx(files.slice(i, i + 500), FILE_COLS)} ON CONFLICT (run_id, step, file) DO NOTHING`
  }
  for (let i = 0; i < tests.length; i += 500) {
    await tx`INSERT INTO test_failures ${tx(tests.slice(i, i + 500), TEST_COLS)}`
  }
  return { files: files.length, tests: tests.length }
}

/** A new attempt of a run starts its results again. */
export async function dropResults(runId) {
  await systemSql`DELETE FROM test_file_results WHERE run_id = ${runId}`
  await systemSql`DELETE FROM test_failures WHERE run_id = ${runId}`
}

export async function pruneResults() {
  await systemSql`DELETE FROM test_file_results WHERE created_at < now() - make_interval(days => ${KEEP_DAYS})`
  await systemSql`DELETE FROM test_failures WHERE created_at < now() - make_interval(days => ${KEEP_DAYS})`
}

// ── Reading, for the Tests tab ──────────────────────────────────────────

/** A file's state from its counts: failed, not_run, incomplete, skipped or passed. */
export function fileStatus(r) {
  if (!r) return null
  if (r.file_failed) return r.kind === 'checks' ? (r.failed ? 'failed' : 'incomplete') : 'not_run'
  if (r.failed) return 'failed'
  const reported = r.passed + r.failed + r.skipped + r.todo
  if (r.listed != null && reported < r.listed) return 'incomplete'
  if (!r.passed && reported) return 'skipped'
  return 'passed'
}

/** The latest CI run on main that wrote results: its counts, from its rows. */
export async function lastMainRun() {
  const [run] = await systemSql`
    SELECT r.id, r.run_number, r.gh_run_id, r.status, r.sha, r.result_line, r.created_at, r.finished_at
    FROM test_runs r
    WHERE r.tool = 'ci' AND NOT r.fork AND r.ref = 'main' AND r.trigger NOT IN ('pull_request', 'pull_request_target')
      AND EXISTS (SELECT 1 FROM test_file_results f WHERE f.run_id = r.id)
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT 1`
  if (!run) return null
  const [c] = await systemSql`
    SELECT count(*)::int AS files, coalesce(sum(passed), 0)::int AS passed, coalesce(sum(failed), 0)::int AS failed,
           coalesce(sum(skipped), 0)::int AS skipped, coalesce(sum(todo), 0)::int AS todo,
           count(*) FILTER (WHERE file_failed)::int AS files_failed,
           count(*) FILTER (WHERE NOT file_failed AND listed IS NOT NULL AND passed + failed + skipped + todo < listed)::int AS incomplete
    FROM test_file_results WHERE run_id = ${run.id} AND kind = 'tests'`
  return { ...run, gh_run_id: Number(run.gh_run_id), ...c }
}

/** Whether any run on main has reported results for the suite in the last KEEP_DAYS (a file with none shows "No result yet"). */
export async function suiteHasResults(suite) {
  const [r] = await systemSql`SELECT EXISTS (SELECT 1 FROM test_file_results WHERE suite = ${suite} AND on_main) AS any`
  return r.any
}

/**
 * Each file's last result on main (the newest run on main that reported it,
 * within KEEP_DAYS), its rows for that run summed (a script runs once per
 * PowerShell): { file -> { run_id, run_number, at, passed, failed, skipped,
 * todo, listed, file_failed, kind, status } }.
 */
export async function lastFileResults(files) {
  if (!files.length) return new Map()
  const rows = await systemSql`
    SELECT f.file, l.run_id, l.created_at, l.kind, l.passed, l.failed, l.skipped, l.todo, l.listed, l.file_failed, l.stopped_at, r.run_number
    FROM unnest(${files}::text[]) AS f(file)
    JOIN LATERAL (
      SELECT x.run_id, x.created_at, min(x.kind) AS kind,
             sum(x.passed)::int AS passed, sum(x.failed)::int AS failed, sum(x.skipped)::int AS skipped, sum(x.todo)::int AS todo,
             CASE WHEN bool_and(x.listed IS NOT NULL) THEN max(x.listed) END AS listed, bool_or(x.file_failed) AS file_failed,
             min(x.last_line) FILTER (WHERE x.file_failed) AS stopped_at
      FROM test_file_results x
      WHERE x.file = f.file AND x.on_main
        AND x.run_id = (SELECT y.run_id FROM test_file_results y WHERE y.file = f.file AND y.on_main ORDER BY y.created_at DESC, y.run_id DESC LIMIT 1)
      GROUP BY x.run_id, x.created_at
    ) l ON true
    JOIN test_runs r ON r.id = l.run_id`
  // A script's checks run once per PowerShell: its count is per shell, so the list is the larger one.
  return new Map(rows.map(r => {
    const one = { run_id: Number(r.run_id), run_number: r.run_number, at: r.created_at, kind: r.kind, passed: r.passed, failed: r.failed, skipped: r.skipped, todo: r.todo, listed: r.listed, file_failed: r.file_failed, stopped_at: r.stopped_at }
    return [r.file, { ...one, status: fileStatus(one) }]
  }))
}

/**
 * A file's last result on main, and each of its listed tests' (by name, or a
 * check by its line), with the error of a failure; the failures that match
 * no listed name (tests made in a loop) come apart; and each test's last
 * failure on main within KEEP_DAYS.
 */
export async function lastTestResults(file, listed) {
  const last = (await lastFileResults([file])).get(file) || null
  if (!last) return { last: null, tests: new Map(), others: [] }
  const rows = await systemSql`
    SELECT name, path, status, kind, line, error, step FROM test_failures
    WHERE run_id = ${last.run_id} AND file = ${file}
    ORDER BY id`
  const lastFails = await systemSql`
    SELECT DISTINCT ON (name) name, kind, line, run_id, created_at FROM test_failures
    WHERE file = ${file} AND on_main AND status = 'failed'
    ORDER BY name, created_at DESC`
  const byName = new Map()
  const byLine = new Map()
  for (const r of rows) {
    if (!byName.has(r.name)) byName.set(r.name, [])
    byName.get(r.name).push(r)
    if (r.kind === 'check' && r.line) byLine.set(r.line, r)
  }
  const failedAt = new Map(lastFails.map(f => [f.name, { run_id: Number(f.run_id), at: f.created_at, line: f.line }]))
  const failLine = new Map(lastFails.filter(f => f.kind === 'check' && f.line).map(f => [f.line, { run_id: Number(f.run_id), at: f.created_at }]))
  const used = new Set()
  const fileFail = rows.find(r => r.kind === 'file')
  const tests = new Map()
  for (const t of listed) {
    const own = (t.kind === 'check' && t.line && byLine.get(t.line)) || byName.get(t.name)?.[0] || null
    if (own) used.add(own)
    let status
    if (own) status = own.status
    else if (last.file_failed && last.kind === 'tests') status = 'not_run'
    else if (t.kind === 'loop') status = rows.some(r => r.status === 'failed' && !byNameListed(listed, r)) ? 'failed' : statusOfFile(last)
    else if (last.kind === 'checks' && last.file_failed) status = last.stopped_at && t.line && t.line <= last.stopped_at ? 'passed' : 'no_result'
    else status = statusOfFile(last)
    tests.set(t.name, {
      status,
      error: own?.error || (status === 'not_run' ? fileFail?.error || null : null),
      path: own?.path || null,
      kind: own?.kind || null,
      last_fail: (t.kind === 'check' && t.line && failLine.get(t.line)) || failedAt.get(t.name) || null,
    })
  }
  const others = rows.filter(r => !used.has(r) && r.kind !== 'file' && !byNameListed(listed, r))
    .map(r => ({ name: r.name, path: r.path, status: r.status, kind: r.kind, line: r.line, error: r.error }))
  return { last: { ...last, error: fileFail?.error || null }, tests, others }
}

const byNameListed = (listed, r) => listed.some(t => t.name === r.name || (t.kind === 'check' && t.line && t.line === r.line))

/**
 * What a test with no row of its own shows, from its file's state. Passes
 * are folded into the count, so a test with no row passed only when the
 * file reported as many tests as it holds; short of that (a failed file
 * too), which one did not report is not known.
 */
function statusOfFile(last) {
  if (last.kind === 'checks') return last.file_failed ? 'no_result' : 'passed'
  if (last.listed != null && last.passed + last.failed + last.skipped + last.todo < last.listed) return 'no_result'
  const s = fileStatus(last)
  return s === 'incomplete' ? 'no_result' : s === 'skipped' ? 'passed' : s === 'failed' ? 'passed' : s
}
