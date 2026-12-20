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
//                                          and todo tests, of one attempt of a run
//   pruneResults()                         rows older than KEEP_DAYS
//
// Each row carries its attempt (migration 375): a re-run's earlier attempt
// keeps its rows, and every reader here takes a run's current attempt only
// (test_runs.gh_attempt), except flaky tests, which compare the attempts
// (testingTrends.js, through readFileRuns()).
//
// The Tests tab reads them back, for runs on main only (the design's T4: a
// pull request's failures show on its own run page):
//
//   lastMainRun()                          the latest CI run on main with results, its counts
//   lastFileResults(files)                 each file's last result on main
//   lastTestResults(file, listed)          a file's last result on main with each test's,
//                                          and each test's history (C4): its last
//                                          STRIP results on main, oldest first, its
//                                          last pass and last fail in KEEP_DAYS
//   clockMoments(file, listed)             each test's result at each moment of the
//                                          latest fake-clock run on main (C4), by
//                                          resultsIn() as on main
//   suiteHasResults(suite)                 whether runs on main report results for a suite
//
// One rule tells a test's result in one run, resultsIn(), for the last
// result, the history and flaky tests alike:
// failed, skipped or todo when it has a row of that
// run for the file (matched by the line it is written on and its name first,
// so two tests of the same name keep their own results, then by name); "not
// run" when the file failed outside its tests before reporting any; "no
// result" when the file's count was short of the list (the run stopped
// before it, often --test-force-exit) or the step's line left out some of
// the file's rows (rows_complete); otherwise passed. A file that failed in a
// teardown after its tests reported is failed, and its tests keep their own
// results. A Windows script that stopped before its end: its checks up to
// the last line it printed passed (or failed, by their own rows), the ones
// after "no result". In the history, a run made before the test was first
// listed (test_cases.first_seen) at another commit than the one it was
// first listed at shows "not listed yet" rather than a pass it never had.

import { systemSql } from '../config/db.js'
import { shellOf } from '../testing/resultLine.js'

export const KEEP_DAYS = 30
const cut = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n))

/** The rows of one finished run's results: [{ job, results }] as resultLine.js read them. */
export function rowsOf(run, tool, kind, entries, onMain) {
  const files = []
  const tests = []
  const at = run.created_at
  const attempt = Number(run.gh_attempt) || 1
  for (const e of entries) {
    for (const r of e.results || []) {
      if (kind === 'tests') {
        for (const f of r.files) {
          files.push({
            run_id: run.id, attempt, tool: tool.id, kind, step: r.step, suite: f.s, file: f.f,
            passed: f.p, failed: f.x, skipped: f.k, todo: f.t, listed: f.l, file_failed: !!f.e, last_line: null, duration_ms: f.ms,
            rows_complete: !f.c, on_main: onMain, created_at: at,
          })
        }
        for (const f of r.failures) {
          tests.push({
            run_id: run.id, attempt, step: r.step, file: f.f, name: cut(f.n, 500), path: cut(f.path, 500), status: 'failed', kind: f.k,
            line: f.at, decl_line: f.d ?? null, error: cut(f.e, 2048), on_main: onMain, created_at: at,
          })
        }
        for (const f of r.skips) {
          tests.push({
            run_id: run.id, attempt, step: r.step, file: f.f, name: cut(f.n, 500), path: cut(f.path, 500), status: f.k === 'todo' ? 'todo' : 'skipped', kind: 'test',
            line: null, decl_line: f.d ?? null, error: cut(f.r, 2048), on_main: onMain, created_at: at,
          })
        }
      } else if (kind === 'checks') {
        const script = r.script || tool.script
        if (!script) continue
        const step = cut(r.shell || shellOf(e.job) || e.job, 40) || 'checks'
        files.push({
          run_id: run.id, attempt, tool: tool.id, kind, step, suite: tool.suite, file: script,
          passed: r.passed, failed: r.failed, skipped: 0, todo: 0, listed: null, file_failed: !r.ended, duration_ms: null, rows_complete: true,
          // A script that stopped: its checks run in order, so the ones above its last printed line ran.
          last_line: r.ended ? null : Math.max(0, ...r.checks.map(c => c.line || 0)) || null,
          on_main: onMain, created_at: at,
        })
        for (const c of r.checks.filter(x => !x.ok)) {
          tests.push({
            run_id: run.id, attempt, step, file: script, name: cut(c.text, 500), path: null, status: 'failed', kind: 'check',
            line: c.line, decl_line: null, error: cut(c.step, 2048), on_main: onMain, created_at: at,
          })
        }
      }
    }
  }
  return { files, tests }
}

const FILE_COLS = ['run_id', 'attempt', 'tool', 'kind', 'step', 'suite', 'file', 'passed', 'failed', 'skipped', 'todo', 'listed', 'file_failed', 'last_line', 'rows_complete', 'duration_ms', 'on_main', 'created_at']
const TEST_COLS = ['run_id', 'attempt', 'step', 'file', 'name', 'path', 'status', 'kind', 'line', 'decl_line', 'error', 'on_main', 'created_at']

/**
 * Writes one attempt's rows in `tx` (the run's own update goes in the same
 * transaction); an earlier attempt's rows stay, under their own attempt.
 */
export async function writeResults(tx, run, tool, kind, entries, onMain) {
  const { files, tests } = rowsOf(run, tool, kind, entries, onMain)
  const attempt = Number(run.gh_attempt) || 1
  await tx`DELETE FROM test_file_results WHERE run_id = ${run.id} AND attempt = ${attempt}`
  await tx`DELETE FROM test_failures WHERE run_id = ${run.id} AND attempt = ${attempt}`
  for (let i = 0; i < files.length; i += 500) {
    await tx`INSERT INTO test_file_results ${tx(files.slice(i, i + 500), FILE_COLS)} ON CONFLICT (run_id, attempt, step, file) DO NOTHING`
  }
  for (let i = 0; i < tests.length; i += 500) {
    await tx`INSERT INTO test_failures ${tx(tests.slice(i, i + 500), TEST_COLS)}`
  }
  return { files: files.length, tests: tests.length }
}

export async function pruneResults() {
  await systemSql`DELETE FROM test_file_results WHERE created_at < now() - make_interval(days => ${KEEP_DAYS})`
  await systemSql`DELETE FROM test_failures WHERE created_at < now() - make_interval(days => ${KEEP_DAYS})`
}

// ── Reading, for the Tests tab ──────────────────────────────────────────

/** How many results a test's strip shows, oldest first. */
export const STRIP = 30

/**
 * A file's state from its counts: failed, not_run, incomplete, skipped or
 * passed. A test file that failed outside its tests is not run when it
 * reported none (it failed on import), and failed when it did (a teardown).
 */
export function fileStatus(r) {
  if (!r) return null
  const reported = r.passed + r.failed + r.skipped + r.todo
  if (r.file_failed) return r.kind === 'checks' ? (r.failed ? 'failed' : 'incomplete') : reported ? 'failed' : 'not_run'
  if (r.failed) return 'failed'
  if (r.listed != null && reported < r.listed) return 'incomplete'
  if (!r.passed && reported) return 'skipped'
  return 'passed'
}

/** The current attempt of a run, as SQL on test_file_results or test_failures `x` and test_runs `r`. */
const currentAttempt = () => systemSql`x.attempt = r.gh_attempt`

/**
 * A file's rows of one attempt summed, as SQL over test_file_results `x`
 * (a script runs once per PowerShell: its count is per shell, so the list
 * is the larger one).
 */
const summed = () => systemSql`
  min(x.kind) AS kind, min(x.suite) AS suite,
  sum(x.passed)::int AS passed, sum(x.failed)::int AS failed, sum(x.skipped)::int AS skipped, sum(x.todo)::int AS todo,
  CASE WHEN bool_and(x.listed IS NOT NULL) THEN max(x.listed) END AS listed, bool_or(x.file_failed) AS file_failed,
  bool_and(x.rows_complete) AS rows_complete,
  min(x.last_line) FILTER (WHERE x.file_failed) AS stopped_at`

/** A file's summed row of one attempt, with its state. */
function fileRunOf(r) {
  const one = {
    run_id: Number(r.run_id), attempt: Number(r.attempt) || 1, run_number: r.run_number ?? null, at: r.created_at, kind: r.kind, suite: r.suite ?? null,
    passed: r.passed, failed: r.failed, skipped: r.skipped, todo: r.todo, listed: r.listed, file_failed: r.file_failed, stopped_at: r.stopped_at, rows_complete: r.rows_complete,
  }
  return { ...one, status: fileStatus(one) }
}

/** The latest CI run on main that wrote results: its counts, from its current attempt's rows. */
export async function lastMainRun() {
  const [run] = await systemSql`
    SELECT r.id, r.run_number, r.gh_run_id, r.gh_attempt, r.status, r.sha, r.result_line, r.created_at, r.finished_at
    FROM test_runs r
    WHERE r.tool = 'ci' AND NOT r.fork AND r.ref = 'main' AND r.trigger NOT IN ('pull_request', 'pull_request_target')
      AND EXISTS (SELECT 1 FROM test_file_results x WHERE x.run_id = r.id AND ${currentAttempt()})
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT 1`
  if (!run) return null
  const [c] = await systemSql`
    SELECT count(*)::int AS files, coalesce(sum(passed), 0)::int AS passed, coalesce(sum(failed), 0)::int AS failed,
           coalesce(sum(skipped), 0)::int AS skipped, coalesce(sum(todo), 0)::int AS todo,
           count(*) FILTER (WHERE file_failed)::int AS files_failed,
           count(*) FILTER (WHERE NOT file_failed AND listed IS NOT NULL AND passed + failed + skipped + todo < listed)::int AS incomplete
    FROM test_file_results WHERE run_id = ${run.id} AND attempt = ${run.gh_attempt} AND kind = 'tests'`
  const { gh_attempt, ...shown } = run
  return { ...shown, gh_run_id: Number(run.gh_run_id), ...c }
}

/** Whether any run on main has reported results for the suite in the last KEEP_DAYS (a file with none shows "No result yet"). */
export async function suiteHasResults(suite) {
  const [r] = await systemSql`SELECT EXISTS (SELECT 1 FROM test_file_results WHERE suite = ${suite} AND on_main) AS any`
  return r.any
}

/**
 * Each file's last result on main (the newest run on main that reported it,
 * its current attempt, within KEEP_DAYS), its rows for that run summed:
 * { file -> { run_id, attempt, run_number, at, passed, failed, skipped,
 * todo, listed, file_failed, kind, status } }.
 */
export async function lastFileResults(files) {
  if (!files.length) return new Map()
  const rows = await systemSql`
    SELECT f.file, l.*, r.run_number
    FROM unnest(${files}::text[]) AS f(file)
    JOIN LATERAL (
      SELECT x.run_id, x.attempt FROM test_file_results x JOIN test_runs r ON r.id = x.run_id
      WHERE x.file = f.file AND x.on_main AND ${currentAttempt()}
      ORDER BY x.created_at DESC, x.run_id DESC LIMIT 1
    ) n ON true
    JOIN LATERAL (
      SELECT x.run_id, x.attempt, x.created_at, ${summed()}
      FROM test_file_results x
      WHERE x.file = f.file AND x.run_id = n.run_id AND x.attempt = n.attempt
      GROUP BY x.run_id, x.attempt, x.created_at
    ) l ON true
    JOIN test_runs r ON r.id = l.run_id`
  return new Map(rows.map(r => {
    const { suite, ...one } = fileRunOf(r)
    return [r.file, one]
  }))
}

/**
 * The results of `files` in each run and attempt that reported them, newest
 * first, each with its failing, skipped and todo rows: [{ file, run_id,
 * attempt, current, on_main, sha, run_number, at, fr (fileRunOf), rows }].
 * `main` keeps runs on main, `current` each run's current attempt; `from`
 * and `to` bound when the run was made. Never a fork's run.
 */
export async function readFileRuns({ files, from = null, to = null, main = false, current = false, shas = null }) {
  if (!files.length) return []
  // Made for each query: a fragment is used once.
  const where = () => systemSql`
    x.file = ANY(${files}::text[]) AND NOT r.fork
    ${from ? systemSql`AND x.created_at >= ${from}` : systemSql``}
    ${to ? systemSql`AND x.created_at < ${to}` : systemSql``}
    ${main ? systemSql`AND x.on_main` : systemSql``}
    ${current ? systemSql`AND ${currentAttempt()}` : systemSql``}
    ${shas ? systemSql`AND (r.sha = ANY(${shas}::text[]) OR (x.on_main AND ${currentAttempt()}))` : systemSql``}`
  const runs = await systemSql`
    SELECT x.file, x.run_id, x.attempt, (x.attempt = r.gh_attempt) AS current, x.on_main, x.created_at, r.run_number, r.sha, ${summed()}
    FROM test_file_results x JOIN test_runs r ON r.id = x.run_id
    WHERE ${where()}
    GROUP BY x.file, x.run_id, x.attempt, r.gh_attempt, x.on_main, x.created_at, r.run_number, r.sha
    ORDER BY x.created_at DESC, x.run_id DESC, x.attempt DESC, x.file`
  if (!runs.length) return []
  const rows = await systemSql`
    SELECT x.file, x.run_id, x.attempt, x.name, x.path, x.status, x.kind, x.line, x.decl_line, x.error, x.step
    FROM test_failures x JOIN test_runs r ON r.id = x.run_id
    WHERE ${where()}
    ORDER BY x.id`
  const key = (file, run, attempt) => file + '\u0000' + run + '\u0000' + attempt
  const byRun = new Map()
  for (const r of rows) {
    const k = key(r.file, r.run_id, r.attempt)
    if (!byRun.has(k)) byRun.set(k, [])
    byRun.get(k).push(r)
  }
  return runs.map(r => ({
    file: r.file, run_id: Number(r.run_id), attempt: Number(r.attempt), current: r.current, on_main: r.on_main,
    sha: r.sha || null, run_number: r.run_number, at: r.created_at,
    fr: fileRunOf(r), rows: byRun.get(key(r.file, r.run_id, r.attempt)) || [],
  }))
}

/**
 * Whether a listed test's name is a row's: the same, or the row's name with
 * the lister's place after it (the second "X" of a file is listed "X (2)").
 */
export const sameTest = (listedName, rowName) => listedName === rowName
  || (listedName.startsWith(rowName + ' (') && /^ \(\d+\)$/.test(listedName.slice(rowName.length)))

const testRow = r => r.kind !== 'check' && r.kind !== 'file'

/**
 * Each listed test's own row among one run's rows of its file: a test by
 * the line it is written on and its name first, then by its name; a check
 * by its line, then its text. Each row is one test's at most:
 * { own: Map name -> row, used: Set of rows }.
 */
export function matchRows(rows, listed) {
  const byLine = new Map()
  for (const r of rows) if (r.kind === 'check' && r.line) byLine.set(r.line, r)
  const used = new Set()
  const own = new Map()
  for (const t of listed) {
    if (t.kind !== 'test' || !t.line) continue
    const r = rows.find(x => !used.has(x) && testRow(x) && x.decl_line === t.line && sameTest(t.name, x.name))
    if (r) { own.set(t.name, r); used.add(r) }
  }
  for (const t of listed) {
    if (own.has(t.name)) continue
    const r = t.kind === 'check' ? (t.line && byLine.get(t.line)) || rows.find(x => !used.has(x) && x.kind === 'check' && x.name === t.name) || null
      : rows.find(x => !used.has(x) && testRow(x) && x.name === t.name)
        || (t.kind === 'test' ? rows.find(x => !used.has(x) && testRow(x) && sameTest(t.name, x.name)) : null) || null
    if (r) { own.set(t.name, r); used.add(r) }
  }
  return { own, used }
}

const byNameListed = (listed, r) => listed.some(t => sameTest(t.name, r.name) || (t.kind === 'check' && t.line && t.line === r.line))

/**
 * Each listed test's result in one run of its file, from the file's summed
 * row of that run (`fr`) and the run's rows for the file: { tests: Map name
 * -> { status, row }, others: the failures and skips that match no listed
 * name (tests made in a loop), fileFail: the file's own failure row }.
 * A status is passed, failed, skipped, todo, not_run (the file failed
 * before any test reported) or no_result (not known: the run stopped short
 * of it, the step's line left rows out, or a script stopped before it).
 */
export function resultsIn(fr, rows, listed) {
  const { own, used } = matchRows(rows, listed)
  const fileFail = rows.find(r => r.kind === 'file') || null
  const tests = new Map()
  for (const t of listed) {
    const mine = own.get(t.name) || null
    let status
    if (mine) status = mine.status
    else if (t.kind === 'loop') status = rows.some(r => r.status === 'failed' && !used.has(r) && !byNameListed(listed, r)) ? 'failed' : statusOfFile(fr)
    else if (fr.kind === 'checks' && fr.file_failed) status = fr.stopped_at && t.line && t.line <= fr.stopped_at ? 'passed' : 'no_result'
    else status = statusOfFile(fr)
    tests.set(t.name, { status, row: mine })
  }
  const others = rows.filter(r => !used.has(r) && r.kind !== 'file' && !byNameListed(listed, r))
  return { tests, others, fileFail }
}

/**
 * What a test with no row of its own shows, from its file's state. Passes
 * are folded into the count, so a test with no row passed only when the
 * file reported as many tests as it holds and the line kept all its rows;
 * short of that, which one did not report is not known. A file that failed
 * outside its tests before reporting any: not run.
 */
function statusOfFile(last) {
  if (last.kind === 'checks') return last.file_failed ? 'no_result' : 'passed'
  const reported = last.passed + last.failed + last.skipped + last.todo
  if (last.file_failed && !reported) return 'not_run'
  if (last.rows_complete === false) return 'no_result'
  if (last.listed != null && reported < last.listed) return 'no_result'
  return 'passed'
}

/**
 * Whether a run is from before a listed test was in its file: made before
 * the lister first saw the test, at another commit than the one it was
 * first seen at. A run with the test's own row is never.
 */
const beforeListed = (t, run) => !!t.first_seen && new Date(run.at) < new Date(t.first_seen) && (!t.first_commit || run.sha !== t.first_commit)

/**
 * A file's last result on main, and each of its listed tests': its status
 * with the error of a failure, its history (C4) and its last failure and
 * pass; the failures that match no listed name (tests made in a loop) come
 * apart.
 *
 * The history is every run on main that reported the file in KEEP_DAYS
 * (each run's current attempt): `history.runs` the last STRIP of them,
 * oldest first, and each test's `history.strip`, its status in each of
 * those runs (not_listed for a run from before it was listed), with how
 * many of the KEEP_DAYS runs it had a result in (`counted`), passed and
 * failed; `last_pass` and `last_fail` (with the failure's first 2 KB) the
 * newest of each in KEEP_DAYS.
 */
export async function lastTestResults(file, listed) {
  const last = (await lastFileResults([file])).get(file) || null
  if (!last) return { last: null, tests: new Map(), others: [], history: { runs: [], kept_days: KEEP_DAYS, strip: STRIP, counted: 0 } }
  const rows = await systemSql`
    SELECT name, path, status, kind, line, decl_line, error, step FROM test_failures
    WHERE run_id = ${last.run_id} AND attempt = ${last.attempt} AND file = ${file}
    ORDER BY id`
  const now = resultsIn(last, rows, listed)

  // Every run on main in KEEP_DAYS, newest first, each test's result in each.
  const runs = await readFileRuns({ files: [file], from: new Date(Date.now() - KEEP_DAYS * 86_400_000), main: true, current: true })
  const each = runs.map(e => ({ run: e, res: resultsIn(e.fr, e.rows, listed) }))
  const shown = each.slice(0, STRIP).reverse()

  const tests = new Map()
  for (const t of listed) {
    const mine = now.tests.get(t.name)
    const statusIn = ({ run, res }) => {
      const r = res.tests.get(t.name)
      return !r.row && beforeListed(t, run) ? 'not_listed' : r.status
    }
    let lastPass = null
    let lastFail = null
    let counted = 0
    let passed = 0
    let failed = 0
    for (const e of each) {
      const st = statusIn(e)
      if (st === 'not_listed') continue
      counted++
      if (st === 'passed') { passed++; lastPass ||= { run_id: e.run.run_id, run_number: e.run.run_number, at: e.run.at } }
      if (st === 'failed') {
        failed++
        const row = e.res.tests.get(t.name).row
        lastFail ||= { run_id: e.run.run_id, run_number: e.run.run_number, at: e.run.at, line: row?.line ?? null, kind: row?.kind ?? null, error: row?.error || null }
      }
    }
    tests.set(t.name, {
      status: mine.status,
      error: mine.row?.error || (mine.status === 'not_run' ? now.fileFail?.error || null : null),
      path: mine.row?.path || null,
      kind: mine.row?.kind || null,
      last_fail: lastFail,
      last_pass: lastPass,
      history: { strip: shown.map(statusIn), counted, passed, failed },
    })
  }
  const others = now.others.map(r => ({ name: r.name, path: r.path, status: r.status, kind: r.kind, line: r.line, error: r.error }))
  return {
    last: { ...last, error: now.fileFail?.error || null },
    tests,
    others,
    history: {
      runs: shown.map(({ run }) => ({ id: run.run_id, number: run.run_number, at: run.at, sha: run.sha })),
      kept_days: KEEP_DAYS, strip: STRIP, counted: each.length,
    },
  }
}

// ── The fake clock's moments per test (C4) ──────────────────────────────

/**
 * The fake clock's runs on main, nightly or started by hand, with their
 * result read, as SQL on test_runs: the one choice latestClockRun() and
 * testingTrends.js clockTests() share.
 */
export const clockRunsOnMain = () => systemSql`
  tool = 'fake-clock' AND NOT fork AND ref = 'main' AND trigger IN ('schedule', 'workflow_dispatch')
  AND finished_at IS NOT NULL AND result ->> 'kind' = 'clock' AND jsonb_typeof(result -> 'moments') = 'array'`

/** The latest fake-clock run on main (nightly or started by hand) with its result read. */
export async function latestClockRun() {
  const [run] = await systemSql`
    SELECT id, run_number, sha, created_at, trigger, result FROM test_runs
    WHERE ${clockRunsOnMain()}
    ORDER BY created_at DESC, id DESC
    LIMIT 1`
  return run || null
}

/**
 * Whether the fake-clock sweep runs a file: every API test file but the
 * cross-tenant sweep, as fake-clock-run.sh --shard picks them. Any other
 * file has no moments.
 */
export const clockRunsFile = file => /^api\/test\/[^/]+\.test\.mjs$/.test(file) && file !== 'api/test/tenant-sweep.test.mjs'

/**
 * Whether a moment can tell a pass: a test with no row of its own there
 * passed only when every part printed its line, none lost its reporter,
 * some tests ran, no file reported fewer tests than it holds (which ones did
 * not run is not known), its failures were not cut to the 20 a moment keeps,
 * and it lists every file that did not simply pass (a file that failed
 * outside its tests, or had a skipped test) with nothing cut from that list.
 */
export function momentKnown(m) {
  const named = Array.isArray(m.failures) ? m.failures.length : 0
  if ((m.failures_total || 0) > named) return false
  if ((m.short_total || 0) > 0) return false
  if (m.missing?.length || m.errors?.length) return false
  if (m.parts && (m.parts_read || []).length < m.parts) return false
  if (!Array.isArray(m.files) || (m.files_total || 0) > m.files.length) return false
  return (m.counts?.tests || 0) > 0
}

/** A moment's failing, skipped and to do tests of one file, as the rows resultsIn() and matchRows() take. */
export const clockRows = (m, file) => [
  ...(Array.isArray(m.failures) ? m.failures : []).filter(f => f && f.f === file)
    .map(f => ({ name: String(f.n || ''), path: f.path || null, status: 'failed', kind: f.k || 'test', line: f.at ?? null, decl_line: f.d ?? null, error: f.e || null })),
  ...(Array.isArray(m.skips) ? m.skips : []).filter(f => f && f.f === file)
    .map(f => ({ name: String(f.n || ''), path: f.path || null, status: f.k === 'todo' ? 'todo' : 'skipped', kind: 'test', line: null, decl_line: f.d ?? null, error: f.r || null, made: Number(f.m) || 1 })),
]

/**
 * One file's result at a moment, as resultsIn() takes a file's run (`fr`):
 * its counts when the moment lists it among the files that did not simply
 * pass (rows complete only when its failures and skips are all named),
 * else a file that ran every test it holds.
 */
export function clockFileRun(m, file, rows) {
  const f = (Array.isArray(m.files) ? m.files : []).find(x => x && x.f === file)
  if (!f) return { kind: 'tests', passed: 0, failed: 0, skipped: 0, todo: 0, listed: null, file_failed: false, rows_complete: true }
  const failed = rows.filter(r => r.status === 'failed' && r.kind !== 'file').length
  const skipped = rows.filter(r => r.status !== 'failed').reduce((n, r) => n + r.made, 0)
  return {
    kind: 'tests', passed: f.p || 0, failed: f.x || 0, skipped: f.k || 0, todo: f.t || 0, listed: f.l ?? null, file_failed: !!f.e,
    rows_complete: !f.c && failed >= (f.x || 0) && skipped >= (f.k || 0) + (f.t || 0),
  }
}

/**
 * The latest fake-clock run on main, read for one file: its moments, and
 * each listed test's result at each moment, by resultsIn() as on main:
 * { run, moments: [{ id, label, at, status, known }], tests: Map name ->
 * [{ id, status, error }] (one per moment, in order), others: [{ moment,
 * name, error }] (failures that match no listed name, from a loop),
 * file_errors: [{ moment, error }] (the file failed outside its tests) }.
 * A status is passed, failed, skipped, todo, not_run (the file failed
 * before its tests there), no_result (the moment can't tell: see
 * momentKnown()) or not_listed (the run was made before the test was in
 * its file, as the strip's beforeListed()). Run null and no moments when no
 * such run has been read; null when the sweep does not run the file.
 */
export async function clockMoments(file, listed) {
  if (!clockRunsFile(file)) return null
  const run = await latestClockRun()
  if (!run) return { run: null, moments: [], tests: new Map(), others: [], file_errors: [] }
  const moments = run.result.moments.filter(m => m && typeof m === 'object')
  const when = { at: run.created_at, sha: run.sha || null }
  const tests = new Map(listed.map(t => [t.name, []]))
  const others = []
  const fileErrors = []
  for (const m of moments) {
    const id = m.id || m.label
    const known = momentKnown(m)
    const rows = clockRows(m, file)
    const res = resultsIn(clockFileRun(m, file, rows), rows, listed)
    for (const t of listed) {
      const { status: got, row } = res.tests.get(t.name)
      let status = got
      if (!row && status !== 'failed' && beforeListed(t, when)) status = 'not_listed'
      else if (!known && status === 'passed') status = 'no_result'
      const error = status === 'not_run' ? res.fileFail?.error || null : status === 'not_listed' ? null : row?.error || null
      tests.get(t.name).push({ id, status, error })
    }
    for (const r of res.others) others.push({ moment: id, name: r.name, error: r.error })
    if (res.fileFail) fileErrors.push({ moment: id, error: res.fileFail.error })
  }
  return {
    run: { id: Number(run.id), run_number: run.run_number, at: run.created_at, trigger: run.trigger },
    moments: moments.map(m => ({ id: m.id || m.label, label: m.label, at: m.at || null, status: m.status, known: momentKnown(m) })),
    tests,
    others,
    file_errors: fileErrors,
  }
}
