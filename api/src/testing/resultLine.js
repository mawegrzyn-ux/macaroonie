// src/testing/resultLine.js
//
// The result lines a tool's jobs print in their logs (docs/TESTING.md Part 1,
// section 5; Part 2, C4 and C5):
//
//   TESTPLAT-RESULT {"kind":"sim","v":1,...}
//   TESTPLAT-CHECK {"step":"1. Install","text":"the service runs","ok":true,"line":80}
//
// The test-runs job reads the tail of a finished run's result jobs
// (testing/github.js jobLog), only from this repository's runs, never a
// fork's. A line is trusted only as far as its shape: at most MAX_LINE bytes,
// JSON, of a kind registered below, and normalised to the fields that kind
// knows (every string cut short, every list capped). Anything else is
// ignored and the run says why.
//
//   findResultLine(text)          the last line's JSON text, or { error }
//   findResultLines(text)         every line's JSON text, oldest first
//   readResult(text, kind)        { result, line } from the last line, or { error }
//   readJobResults(text, kind)    { results: [...] } from one job's log, or { error }
//   combineResults(kind, entries) one run's { result, line } from its jobs' results, or { error }
//   KINDS                         kind -> { shape, line, read?, combine?, runLine? }
//
// Each kind's `line` words ONE result as its reader gives it (what
// readResult() hands it: one simulator run, one test step, one PowerShell's
// checks, one moment's part); `runLine` words a run's combined result (what
// combine() makes), and is the same as `line` for a kind with nothing to
// combine. Mixing them up threw: readResult(text, 'checks') once passed one
// shell's checks to the combined line, which reads `shells`.
//
// The kinds:
//   sim     the simulator (scripts/testing/sim-result.mjs): the last line of its one job
//   tests   CI's node test steps (scripts/testing/tests-result.mjs, C2): one line per
//           step, so every line of a job is read and the last one of each step kept;
//           a run's jobs are combined into its counts, failures and skips
//   checks  the Windows installers' checks (hub and Remote install-test.ps1, C5): the
//           script's last line, or, when it stopped before its end, its TESTPLAT-CHECK
//           lines; one job per PowerShell
//   clock   the fake-clock sweep (.github/workflows/fake-clock.yml, wave 2): each job is
//           one part of the API tests at one moment of the clock, and prints a `tests`
//           line (tests-result.mjs --moment-...) that also carries its `moment`
//           { id, at, label, part, parts }; a run's jobs are combined per moment
//           (passed, failed, incomplete, the failing tests, the skipped ones and
//           the files that did not simply pass), never into the per-test results
//           on main (services/testingResults.js keeps CI's only; the moments per
//           test are C4's, docs/TESTING.md Part 2, C4, read by clockMoments())

export const MARK = 'TESTPLAT-RESULT'
export const CHECK_MARK = 'TESTPLAT-CHECK'
export const MAX_LINE = 64 * 1024
/** At most this many result lines are read from one job's log. */
export const MAX_LINES = 20

// GitHub writes each log line after a timestamp: 2026-12-19T05:20:00.1234567Z.
// Only a line's head is matched by a pattern (its first 80 characters): what
// follows the mark is cut off by position and trimmed, so a long line costs
// one pass, never a pattern's backtracking.
const HEAD = /^(?:\d{4}-\d\d-\d\dT[0-9:.]+Z )?TESTPLAT-RESULT /
const CHECK_HEAD = /^(?:\d{4}-\d\d-\d\dT[0-9:.]+Z )?TESTPLAT-CHECK /

/** What follows a mark's head on a raw log line: { json }, { tooLong } past `max` bytes, or null when it isn't one. */
function afterMark(raw, head, max = MAX_LINE) {
  const h = head.exec(raw.slice(0, 80))
  if (!h) return null
  const rest = raw.slice(h[0].length)
  // More characters than bytes allowed (each is at least a byte): too long, without trimming it.
  if (rest.length > max * 2) return { tooLong: true }
  const json = rest.trimEnd()
  return Buffer.byteLength(json, 'utf8') > max ? { tooLong: true } : { json }
}

/** The JSON text of the last result line in `text`, or { error }. */
export function findResultLine(text) {
  const lines = String(text || '').split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i]
    if (!l.includes(MARK)) continue
    const m = afterMark(l, HEAD)
    if (!m) continue
    if (m.tooLong) return { error: 'The result line was longer than 64 KB, so it was not read.', tooLong: true }
    return { json: m.json }
  }
  return { error: 'No result line in the log.' }
}

/** Every result line's JSON text in `text`, oldest first (the last MAX_LINES), and how many were too long to read. */
export function findResultLines(text) {
  const found = []
  let tooLong = 0
  for (const raw of String(text || '').split('\n')) {
    if (!raw.includes(MARK)) continue
    const m = afterMark(raw, HEAD)
    if (!m) continue
    if (m.tooLong) { tooLong++; continue }
    found.push(m.json)
  }
  return { lines: found.slice(-MAX_LINES), tooLong }
}

// ── Normalising helpers: nothing passes through as given ─────────────────
const str = (v, max = 200) => (v == null ? null : String(typeof v === 'object' ? JSON.stringify(v) : v).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max))
const int = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.trunc(Number(v)) : null)
const num = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.round(Number(v) * 10) / 10 : null)
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : [])
const plain = v => v && typeof v === 'object' && !Array.isArray(v)

function numbers(obj, maxKeys = 20) {
  const out = {}
  if (!plain(obj)) return out
  for (const [k, v] of Object.entries(obj).slice(0, maxKeys)) {
    if (/^[a-z0-9_]{1,40}$/.test(k) && num(v) != null) out[k] = num(v)
  }
  return out
}

const count = v => { const n = int(v); return n != null && n >= 0 ? Math.min(n, 10_000_000) : 0 }
/** A line number: 1 to a million (what fits the table's int and is a real file's), else null. */
const lineNo = v => { const n = int(v); return n != null && n > 0 && n <= 1_000_000 ? n : null }
/** A repository path as a test file's: letters, digits and . _ - /, no .. and no leading /. */
export const SAFE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9_.\/-]{1,300}$/
const pathOf = v => (typeof v === 'string' && SAFE_PATH.test(v) ? v : null)
const STEP = /^[a-z0-9][a-z0-9-]{0,39}$/
const SUITE = /^[a-z0-9-]{1,60}$/
/** A fake-clock moment as the scripts take it: UTC, 'YYYY-MM-DD HH:MM:SS'. */
export const MOMENT_AT = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/
const MOMENT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/

/** A line's fake-clock moment, or null: { id, at, label, part, parts }. */
function momentOf(m) {
  if (!plain(m) || typeof m.id !== 'string' || !MOMENT_ID.test(m.id) || typeof m.at !== 'string' || !MOMENT_AT.test(m.at)) return null
  const part = int(m.part)
  const parts = int(m.parts)
  const ok = n => n != null && n >= 1 && n <= 100
  return {
    id: m.id, at: m.at, label: str(m.label, 40) || m.id,
    part: ok(part) ? part : null, parts: ok(parts) && (!ok(part) || part <= parts) ? parts : null,
  }
}

// ── The simulator (sim.yml, scripts/testing/sim-result.mjs) ──────────────
function simShape(o) {
  if (!plain(o) || o.kind !== 'sim' || !Array.isArray(o.scenarios)) return null
  if (o.scenarios.length > 20) return null
  const scenarios = []
  for (const s of o.scenarios) {
    if (!plain(s) || typeof s.name !== 'string' || !s.name) return null
    scenarios.push({
      name: str(s.name, 60),
      scenario: str(s.scenario, 80),
      ok: s.ok === true,
      exit_code: int(s.exit_code),
      seed: str(s.seed, 40),
      run_id: str(s.run_id, 80),
      checks: list(s.checks, 60).filter(plain).map(c => ({ id: str(c.id, 12), name: str(c.name, 80), ok: c.ok === true, mismatches: int(c.mismatches) ?? 0 })),
      failed: list(s.failed, 20).map(f => str(f, 200)),
      mismatches: list(s.mismatches, 5).filter(plain).map(m => ({
        check: str(m.check, 12), what: str(m.what, 200), expected: str(m.expected, 120), actual: str(m.actual, 120), venue: str(m.venue, 40),
      })),
      mismatches_total: int(s.mismatches_total) ?? 0,
      timings: numbers(s.timings),
      p95_ms: num(s.p95_ms),
      error: str(s.error, 500),
    })
  }
  return { kind: 'sim', v: 1, scenarios, error: str(o.error, 500) }
}

function simLine(r) {
  const n = r.scenarios.length
  if (!n) return r.error || 'No scenario wrote a report.'
  const failed = r.scenarios.filter(s => !s.ok)
  const head = n + (n === 1 ? ' scenario: ' : ' scenarios: ')
  if (!failed.length) return head + n + ' passed'
  const why = failed.map(s => s.name + (s.error ? ' (could not run)' : s.failed.length ? ' (' + s.failed.slice(0, 3).join(', ') + ')' : '')).join('; ')
  return (head + (n - failed.length) + ' passed, ' + failed.length + ' failed: ' + why).slice(0, 300)
}

// ── CI's node test steps (scripts/testing/tests-result.mjs) ─────────────
const FAILURE_KINDS = ['test', 'hook', 'suite', 'file']

function testsShape(o) {
  if (!plain(o) || o.kind !== 'tests' || typeof o.step !== 'string' || !STEP.test(o.step)) return null
  const c = plain(o.counts) ? o.counts : {}
  const files = []
  for (const f of list(o.files, 2000)) {
    const file = plain(f) ? pathOf(f.f) : null
    if (!file) continue
    files.push({
      f: file, s: typeof f.s === 'string' && SUITE.test(f.s) ? f.s : null,
      p: count(f.p), x: count(f.x), k: count(f.k), t: count(f.t),
      l: f.l == null ? null : count(f.l), ms: f.ms == null ? null : count(f.ms), e: f.e ? 1 : 0, c: f.c ? 1 : 0,
    })
  }
  const failures = list(o.failures, 100).filter(f => plain(f) && pathOf(f.f)).map(f => ({
    f: f.f, n: str(f.n, 300) || '(no name)', path: str(f.path, 400), k: FAILURE_KINDS.includes(f.k) ? f.k : 'test',
    at: lineNo(f.at), d: lineNo(f.d), e: f.e == null ? null : String(f.e).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').slice(0, 2048),
  }))
  const skips = list(o.skips, 50).filter(f => plain(f) && pathOf(f.f)).map(f => ({
    f: f.f, n: str(f.n, 300) || '(no name)', path: str(f.path, 400), k: f.k === 'todo' ? 'todo' : 'skipped', r: str(f.r, 200),
    d: lineNo(f.d), m: Math.max(1, Math.min(count(f.m), 100_000)),
  }))
  // A file's rows are whole only when the line kept all its failures and
  // skips: the producer says when it left some out (c), and a file with fewer
  // rows than its counts is short whatever it says.
  const rowsOf = new Map()
  for (const f of failures) if (f.k !== 'file') { const n = rowsOf.get(f.f) || { x: 0, k: 0 }; n.x++; rowsOf.set(f.f, n) }
  for (const f of skips) { const n = rowsOf.get(f.f) || { x: 0, k: 0 }; n.k += f.m; rowsOf.set(f.f, n) }
  for (const f of files) {
    const n = rowsOf.get(f.f) || { x: 0, k: 0 }
    if (n.x < f.x || n.k < f.k + f.t) f.c = 1
  }
  return {
    kind: 'tests', v: 1, step: o.step, sha: /^[0-9a-f]{40}$/.test(String(o.sha)) ? o.sha : null,
    moment: momentOf(o.moment),
    counts: {
      tests: count(c.tests), passed: count(c.passed), failed: count(c.failed), skipped: count(c.skipped), todo: count(c.todo),
      files: count(c.files), files_failed: count(c.files_failed),
    },
    ms: count(o.ms), files, failures, failures_total: Math.max(count(o.failures_total), failures.length),
    skips, skips_total: Math.max(count(o.skips_total), skips.length), cut: o.cut === true, error: str(o.error, 300),
  }
}

const fmt = n => Number(n || 0).toLocaleString('en-GB')

/** "1,912 passed, 2 failed, 3 skipped" (todo counted with skipped), and the files that failed to load. */
export function countsLine(c) {
  const parts = [fmt(c.passed) + ' passed']
  if (c.failed) parts.push(fmt(c.failed) + ' failed')
  if (c.skipped + c.todo) parts.push(fmt(c.skipped + c.todo) + ' skipped')
  if (c.files_failed) parts.push(fmt(c.files_failed) + (c.files_failed === 1 ? ' file failed outside its tests' : ' files failed outside their tests'))
  return parts.join(', ')
}

const testsLine = r => (r.error && !r.counts.files ? r.error : countsLine(r.counts))

/**
 * Every line of one job's log, the last of each step (a step re-run in the
 * same log replaces its earlier line), read with `shape` (testsShape, or
 * clockShape for the fake-clock sweep's lines, which carry their moment).
 */
function stepsRead(text, shape = testsShape) {
  const { lines, tooLong } = findResultLines(text)
  const byStep = new Map()
  let bad = 0
  for (const json of lines) {
    let obj
    try { obj = JSON.parse(json) } catch { bad++; continue }
    if (obj?.kind !== 'tests') continue
    const r = shape(obj)
    if (!r) { bad++; continue }
    byStep.set(r.step, r)
  }
  if (!byStep.size) {
    return { error: tooLong ? 'The result line was longer than 64 KB, so it was not read.' : bad ? 'The result line was not the shape expected, so it was not used.' : 'No result line in the log.' }
  }
  return { results: [...byStep.values()] }
}

/**
 * A run's results from its jobs: [{ job, results, error }] to the counts of
 * every step, the failures and skips (each with its step), files short of
 * the list, and the jobs with no line. The per-file rows are written from
 * the entries themselves (services/testingRuns.js).
 */
function testsCombine(entries) {
  const steps = []
  const failures = []
  const skips = []
  const short = []
  const missing = []
  const c = { tests: 0, passed: 0, failed: 0, skipped: 0, todo: 0, files: 0, files_failed: 0 }
  let failuresTotal = 0
  let skipsTotal = 0
  for (const e of entries) {
    if (!e.results?.length) { missing.push({ job: str(e.job, 200), error: str(e.error, 300) }); continue }
    for (const r of e.results) {
      const suites = new Map(r.files.map(f => [f.f, f.s]))
      steps.push({ step: r.step, job: str(e.job, 200), counts: r.counts, ms: r.ms, error: r.error, cut: r.cut })
      for (const k of Object.keys(c)) c[k] += r.counts[k] || 0
      failures.push(...r.failures.map(f => ({ ...f, step: r.step, s: suites.get(f.f) || null })))
      skips.push(...r.skips.map(f => ({ ...f, step: r.step, s: suites.get(f.f) || null })))
      failuresTotal += r.failures_total
      skipsTotal += r.skips_total
      for (const f of r.files) {
        const reported = f.p + f.x + f.k + f.t
        if (!f.e && f.l != null && reported < f.l) short.push({ f: f.f, s: f.s, step: r.step, listed: f.l, reported })
      }
    }
  }
  if (!steps.length) return { error: missing.map(m => m.job + ': ' + (m.error || 'no result line')).join('; ').slice(0, 300) || 'No result line in the logs.' }
  return {
    result: {
      kind: 'tests', v: 1, counts: c, steps,
      failures: failures.slice(0, 100), failures_total: Math.max(failuresTotal, failures.length),
      skips: skips.slice(0, 50), skips_total: Math.max(skipsTotal, skips.length),
      short: short.slice(0, 50), short_total: short.length, missing,
    },
  }
}

function testsRunLine(r) {
  let line = countsLine(r.counts)
  if (r.short_total) line += '; ' + fmt(r.short_total) + (r.short_total === 1 ? ' file\'s results incomplete' : ' files\' results incomplete')
  if (r.missing?.length) line += '; no results from ' + r.missing.map(m => m.job).join(', ')
  return line.slice(0, 300)
}

// ── The Windows installers' checks (hub and Remote install-test.ps1) ─────
function checkShape(c) {
  if (!plain(c) || typeof c.text !== 'string') return null
  return { step: str(c.step, 120), text: str(c.text, 300), ok: c.ok === true, line: lineNo(c.line) }
}

function checksShape(o) {
  if (!plain(o) || o.kind !== 'checks' || !Array.isArray(o.checks)) return null
  const checks = o.checks.slice(0, 200).map(checkShape).filter(Boolean)
  return {
    kind: 'checks', v: 1, script: pathOf(o.script), shell: str(o.shell, 40),
    passed: checks.filter(c => c.ok).length, failed: checks.filter(c => !c.ok).length,
    checks, ended: o.ended !== false, error: str(o.error, 300),
  }
}

/** The TESTPLAT-CHECK lines a script printed, in order (200 at most). */
function checkLines(text) {
  const checks = []
  for (const raw of String(text || '').split('\n')) {
    if (!raw.includes(CHECK_MARK)) continue
    const m = afterMark(raw, CHECK_HEAD, 4096)
    if (!m || m.tooLong) continue
    try { const c = checkShape(JSON.parse(m.json)); if (c) checks.push(c) } catch { /* not JSON */ }
    if (checks.length >= 200) break
  }
  return checks
}

/**
 * The script's last result line. When it stopped before its end (no
 * result line), its TESTPLAT-CHECK lines so far; when its result line can't
 * be read (cut, or not the shape), its check lines too, as a script that
 * reached its end.
 */
function checksRead(text) {
  const last = findResultLine(text)
  if (!last.error) {
    let obj = null
    try { obj = JSON.parse(last.json) } catch { /* read the check lines below */ }
    const r = obj ? checksShape(obj) : null
    if (r) return { results: [r] }
    const checks = checkLines(text)
    if (checks.length) return { results: [checksShape({ kind: 'checks', checks, ended: true, error: 'Its result line could not be read: these are the checks it printed.' })] }
    return { error: obj ? 'The result line was not the shape expected, so it was not used.' : 'The result line was not JSON.' }
  }
  const checks = checkLines(text)
  if (!checks.length) return { error: last.error }
  if (last.tooLong) return { results: [checksShape({ kind: 'checks', checks, ended: true, error: 'Its result line was longer than 64 KB: these are the checks it printed.' })] }
  return { results: [checksShape({ kind: 'checks', checks, ended: false, error: 'The script stopped before its last line: these are the checks it printed until then.' })] }
}

/** The PowerShell a Windows job ran, from its name: "Windows installer (pwsh)" -> "pwsh". */
export function shellOf(job) {
  const m = /\(([^()]{1,40})\)\s*$/.exec(String(job || ''))
  return m ? m[1] : null
}

function checksCombine(entries) {
  const shells = []
  const missing = []
  for (const e of entries) {
    if (!e.results?.length) { missing.push({ job: str(e.job, 200), error: str(e.error, 300) }); continue }
    const r = e.results[e.results.length - 1]
    shells.push({ job: str(e.job, 200), ...r, shell: r.shell || shellOf(e.job) })
  }
  if (!shells.length) return { error: missing.map(m => m.job + ': ' + (m.error || 'no result line')).join('; ').slice(0, 300) || 'No result line in the logs.' }
  return { result: { kind: 'checks', v: 1, shells, missing } }
}

/** One PowerShell's checks (what readResult gives for 'checks'): "pwsh: 12 of 14 passed (the failing ones)". */
function shellLine(s) {
  const n = s.passed + s.failed
  const head = (s.shell || s.job || 'The script') + ': ' + s.passed + ' of ' + n + ' passed'
  const failed = s.checks.filter(c => !c.ok).slice(0, 2).map(c => c.text)
  return (head + (failed.length ? ' (' + failed.join('; ') + ')' : '') + (s.ended ? '' : ', stopped before its end')).slice(0, 300)
}

/** A run's checks, every PowerShell (what checksCombine makes). */
function checksLine(r) {
  const each = (r.shells || []).map(shellLine)
  if (r.missing?.length) each.push('no results from ' + r.missing.map(m => m.job).join(', '))
  return each.join('; ').slice(0, 300)
}

// ── The fake-clock sweep (fake-clock.yml: a part of the API tests at a moment) ──
/** The sweep's job name in fake-clock.yml: "Risky hours (<label>, part <n> of <parts>)". */
const CLOCK_JOB = /^Risky hours \((.+), part (\d+) of (\d+)\)$/
/** Failing tests kept per moment. */
const CLOCK_FAILURES = 20
/** Skipped and to do tests kept per moment. */
const CLOCK_SKIPS = 50
/** Files kept per moment that did not simply pass (see clockCombine). */
const CLOCK_FILES = 50

/** A test step's line that carries its moment; anything else is not the sweep's. */
function clockShape(o) {
  const r = testsShape(o)
  return r && r.moment ? r : null
}

/** One part at one moment (what readResult gives for 'clock'): "03:30, part 2 of 4: 900 passed, 2 failed". */
function clockPartLine(r) {
  const m = r.moment
  const where = m.label + (m.part && m.parts ? ', part ' + m.part + ' of ' + m.parts : '')
  return (where + ': ' + testsLine(r)).slice(0, 300)
}

/**
 * A sweep run's jobs [{ job, conclusion, results, error }] by moment: each
 * moment's parts read, counts summed, failing tests (CLOCK_FAILURES at most,
 * each with its part and suite), skipped and to do tests (CLOCK_SKIPS at
 * most), the files that did not simply pass (CLOCK_FILES at most, each with
 * its counts: a file that failed outside its tests, one with a skipped or to
 * do test, or one whose line left rows out), each part's error (the
 * reporter wrote nothing), the parts with no line, and its status: failed
 * when a test failed or one of its jobs failed or ran out of time (a
 * migration that fails at that hour fails the job before any test),
 * incomplete when a part printed no line, else passed. A job with no line is
 * put to its moment by its name (CLOCK_JOB). A file not among `files` ran
 * every test it holds with no skip, so a test of it with no failure passed
 * there (testingResults.js clockMoments(), when momentKnown()); `files_total`
 * and `skips_total` say when some were cut.
 */
function clockCombine(entries) {
  const moments = new Map()
  const missing = []
  const zero = () => ({ tests: 0, passed: 0, failed: 0, skipped: 0, todo: 0, files: 0, files_failed: 0 })
  const total = zero()
  const momentFor = (key, seed) => {
    if (!moments.has(key)) {
      moments.set(key, {
        id: seed.id || null, label: seed.label, at: seed.at || null, parts: seed.parts || null,
        parts_read: [], counts: zero(), failures: [], failures_total: 0, skips: [], skips_total: 0, files: [], short_total: 0,
        missing: [], errors: [], job_failed: false,
      })
    }
    const m = moments.get(key)
    if (seed.parts && (!m.parts || seed.parts > m.parts)) m.parts = seed.parts
    return m
  }
  const byLabel = label => [...moments.entries()].find(([, m]) => m.label === label)?.[0]
  const jobFailed = e => e.conclusion === 'failure' || e.conclusion === 'timed_out'
  // Lines first, so a job with none finds its moment by the label the lines gave.
  for (const e of entries) {
    for (const r of e.results || []) {
      const m = momentFor('id:' + r.moment.id, r.moment)
      if (r.moment.part && !m.parts_read.includes(r.moment.part)) m.parts_read.push(r.moment.part)
      for (const k of Object.keys(total)) { m.counts[k] += r.counts[k] || 0; total[k] += r.counts[k] || 0 }
      const suites = new Map(r.files.map(f => [f.f, f.s]))
      m.failures.push(...r.failures.map(f => ({ ...f, part: r.moment.part, step: r.step, s: suites.get(f.f) || null })))
      m.skips.push(...r.skips.map(f => ({ f: f.f, n: f.n, path: f.path, k: f.k, r: f.r, d: f.d, m: f.m, part: r.moment.part })))
      if (r.error) m.errors.push({ part: r.moment.part, error: r.error })
      m.failures_total += r.failures_total
      m.skips_total += r.skips_total
      for (const f of r.files) {
        if (!f.e && f.l != null && f.p + f.x + f.k + f.t < f.l) m.short_total++
        if (f.e || f.k + f.t > 0 || f.c) m.files.push({ f: f.f, s: f.s, p: f.p, x: f.x, k: f.k, t: f.t, l: f.l, e: f.e, c: f.c, part: r.moment.part })
      }
      if (jobFailed(e)) m.job_failed = true
    }
  }
  for (const e of entries) {
    if (e.results?.length) continue
    const named = CLOCK_JOB.exec(String(e.job || ''))
    const miss = { job: str(e.job, 200), error: str(e.error, 300), part: named ? int(named[2]) : null }
    missing.push(miss)
    if (!named) continue
    const m = momentFor(byLabel(named[1]) || 'label:' + named[1], { label: str(named[1], 40), parts: int(named[3]) })
    m.missing.push(miss)
    if (jobFailed(e)) m.job_failed = true
  }
  if (!moments.size) return { error: missing.map(m => m.job + ': ' + (m.error || 'no result line')).join('; ').slice(0, 300) || 'No result line in the logs.' }
  const list = [...moments.values()].map(m => {
    const failing = m.counts.failed + m.counts.files_failed
    const status = failing || m.job_failed ? 'failed'
      : m.missing.length || (m.parts && m.parts_read.length < m.parts) ? 'incomplete' : 'passed'
    return {
      ...m, parts_read: m.parts_read.sort((a, b) => a - b), status,
      failures: m.failures.slice(0, CLOCK_FAILURES), failures_total: Math.max(m.failures_total, m.failures.length),
      skips: m.skips.slice(0, CLOCK_SKIPS), skips_total: Math.max(m.skips_total, m.skips.length),
      files: m.files.slice(0, CLOCK_FILES), files_total: m.files.length,
    }
  }).sort((a, b) => String(a.at || '9').localeCompare(String(b.at || '9')) || a.label.localeCompare(b.label))
  return { result: { kind: 'clock', v: 1, counts: total, moments: list, missing } }
}

/** "5 moments: 4 passed, 03:30 had 2 failing tests". */
function clockRunLine(r) {
  const ms = r.moments || []
  const passed = ms.filter(m => m.status === 'passed').length
  const parts = [ms.length + (ms.length === 1 ? ' moment: ' : ' moments: ') + passed + ' passed']
  for (const m of ms) {
    if (m.status === 'failed') {
      const tests = m.counts.failed
      const files = m.counts.files_failed
      const had = [
        tests ? fmt(tests) + (tests === 1 ? ' failing test' : ' failing tests') : null,
        files ? fmt(files) + (files === 1 ? ' file failing outside its tests' : ' files failing outside their tests') : null,
      ].filter(Boolean)
      parts.push(had.length ? m.label + ' had ' + had.join(' and ') : m.label + ' failed outside its tests')
    } else if (m.status === 'incomplete') parts.push(m.label + ' incomplete')
  }
  return parts.join(', ').slice(0, 300)
}

// ── The kinds ────────────────────────────────────────────────────────────

/** One result: the last line of a log, read as `kind`. */
function lastRead(text, kind) {
  const found = findResultLine(text)
  if (found.error) return found
  let obj
  try { obj = JSON.parse(found.json) } catch { return { error: 'The result line was not JSON.' } }
  const result = KINDS[kind].shape(obj)
  if (!result) return { error: 'The result line was not the shape expected, so it was not used.' }
  return { results: [result] }
}

/** The last job's last result, as the simulator's one job gives it. */
function lastCombine(entries) {
  const e = [...entries].reverse().find(x => x.results?.length)
  if (!e) return { error: entries.map(x => x.error).find(Boolean) || 'No result line in the log.' }
  return { result: e.results[e.results.length - 1] }
}

export const KINDS = {
  sim: { shape: simShape, line: simLine },
  tests: { shape: testsShape, line: testsLine, read: text => stepsRead(text, testsShape), combine: testsCombine, runLine: testsRunLine },
  checks: { shape: checksShape, line: shellLine, read: checksRead, combine: checksCombine, runLine: checksLine },
  clock: { shape: clockShape, line: clockPartLine, read: text => stepsRead(text, clockShape), combine: clockCombine, runLine: clockRunLine },
}

/** The last result line of `text` read as `kind`: { result, line } or { error }. */
export function readResult(text, kind) {
  const k = KINDS[kind]
  if (!k) return { error: 'This tool writes no result line.' }
  const read = lastRead(text, kind)
  if (read.error) return read
  const result = read.results[0]
  return { result, line: k.line(result) }
}

/** One job's results as `kind`: { results: [...] } or { error }. */
export function readJobResults(text, kind) {
  const k = KINDS[kind]
  if (!k) return { error: 'This tool writes no result line.' }
  return k.read ? k.read(text) : lastRead(text, kind)
}

/** A run's result from its jobs' entries [{ job, results, error }]: { result, line } or { error }. */
export function combineResults(kind, entries) {
  const k = KINDS[kind]
  if (!k) return { error: 'This tool writes no result line.' }
  const out = (k.combine || lastCombine)(entries)
  if (out.error) return out
  return { result: out.result, line: (k.runLine || k.line)(out.result) }
}
