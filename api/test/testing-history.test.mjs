// Per test over time (docs/TESTING.md Part 2, C4 and C9): each test's last 30
// results on main worked out from C2's test_file_results and test_failures
// (services/testingResults.js lastTestResults()), its last pass and last
// fail, the flaky tests by both rules (services/testingTrends.js
// flakyTests(), which the weekly mail reads too), the fake clock's moments
// per test and the tests that fail at a risky hour, and the routes for
// platform admins only. The runs and results are rows written here; the
// Tests list is made from a small git repository in the system's temp
// folder. Nothing reaches GitHub.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const { as, ok, closeApp, sql } = await import('./support/app.mjs')
const { resetAndSeed, A, B, PLATFORM } = await import('./support/seed.mjs')
const { refreshTestList } = await import('../src/services/testingList.js')
const { STRIP, KEEP_DAYS, resultsIn, momentKnown } = await import('../src/services/testingResults.js')
const { testingTrends, flakyTests, FLIP_DAYS } = await import('../src/services/testingTrends.js')
const { weeklyReport, linkText } = await import('../src/services/testingWeekly.js')

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BASE = '/api/platform/testing'
const H = 3_600_000
const DAY = 24 * H
const pa = as(PLATFORM, null)
const STRIP_FILE = 'shared/test/strip.test.mjs'
const FLAKY_FILE = 'shared/test/flaky.test.mjs'
const CLOCK_FILE = 'api/test/clocky.test.mjs'
const SWEEP_FILE = 'api/test/tenant-sweep.test.mjs'

const REGISTRY = {
  groups: [{ id: 'unit', name: 'Unit tests', counts: 'tests' }, { id: 'api', name: 'API tests', counts: 'tests' }],
  automated: ['unit', 'api'],
  tags: [],
  suites: [
    { id: 'shared', name: 'Shared rules', group: 'unit', kind: 'node', globs: ['shared/test/*.test.mjs'], needs: [], runs: { where: 'every-pr' } },
    { id: 'api', name: 'API tests', group: 'api', kind: 'node', globs: ['api/test/*.test.mjs'], needs: [], runs: { where: 'every-pr' } },
  ],
}

let dir, ids
let ghId = 5000
const git = (...args) => execFileSync('git', ['-c', 'user.name=History test', '-c', 'user.email=history@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' })
const sha = n => String(n).padStart(40, 'c')

before(async () => {
  ids = await resetAndSeed()
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tests-history-'))
  git('init', '-q', '-b', 'main')
  const files = {
    'scripts/testing/suites.json': JSON.stringify(REGISTRY),
    'scripts/check-areas.mjs': fs.readFileSync(path.join(REPO, 'scripts/check-areas.mjs'), 'utf8'),
    'areas.json': JSON.stringify({ templates: [], shared: [], areas: {} }),
    [STRIP_FILE]: "test('steady', () => {})\ntest('wobbly', () => {})\ntest('new one', () => {})\n",
    [FLAKY_FILE]: "test('flappy', () => {})\ntest('flipper', () => {})\ntest('broken', () => {})\n",
    [CLOCK_FILE]: "test('steady', () => {})\ntest('wobbly', () => {})\ntest('new one', () => {})\n",
    [SWEEP_FILE]: "test('every route', () => {})\n",
  }
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), text)
  }
  git('add', '-A')
  git('commit', '-q', '-m', 'the list')
  await refreshTestList({ root: dir })
})

after(async () => {
  fs.rmSync(dir, { recursive: true, force: true })
  await closeApp()
})

/** A finished CI run, as the job writes it. */
async function run({ created, number, commit, attempt = 1, ref = 'main', trigger = 'push', tool = 'ci', status = 'passed', fork = false, result = null }) {
  const [r] = await sql`
    INSERT INTO test_runs (tool, workflow, gh_run_id, gh_attempt, run_number, fork, trigger, ref, sha, title, status, created_at, started_at, finished_at, jobs_final, result)
    VALUES (${tool}, ${'.github/workflows/' + tool + '.yml'}, ${++ghId}, ${attempt}, ${number ?? ghId}, ${fork}, ${trigger}, ${fork ? null : ref}, ${commit || sha(ghId)},
      ${'A change'}, ${status}, ${created}, ${created}, ${new Date(created.getTime() + 600_000)}, true, ${result ? sql.json(result) : null})
    RETURNING id, created_at, gh_attempt, ref, trigger`
  return r
}

/**
 * One attempt's result for a file, as writeResults() keeps it: counts, and
 * the failing and skipped tests ([name, line written on, status, error]).
 */
async function result(r, file, { passed = 0, failed = 0, skipped = 0, listed = 3, fileFailed = false, complete = true, attempt = r.gh_attempt, rows = [] }) {
  const onMain = r.ref === 'main' && !['pull_request', 'pull_request_target'].includes(r.trigger)
  await sql`
    INSERT INTO test_file_results (run_id, attempt, tool, kind, step, suite, file, passed, failed, skipped, todo, listed, file_failed, rows_complete, on_main, created_at)
    VALUES (${r.id}, ${attempt}, 'ci', 'tests', 'shared', 'shared', ${file}, ${passed}, ${failed}, ${skipped}, 0, ${listed}, ${fileFailed}, ${complete}, ${onMain}, ${r.created_at})`
  for (const [name, decl, status, error, kind = 'test'] of rows) {
    await sql`
      INSERT INTO test_failures (run_id, attempt, step, file, name, status, kind, line, decl_line, error, on_main, created_at)
      VALUES (${r.id}, ${attempt}, 'shared', ${file}, ${name}, ${status}, ${kind}, ${decl}, ${kind === 'file' ? null : decl}, ${error}, ${onMain}, ${r.created_at})`
  }
}

const fileView = (p, suite = 'shared') => ok(pa.get(BASE + '/tests/' + suite + '/file?path=' + encodeURIComponent(p)))
const testOf = (data, name) => data.tests.find(t => t.name === name)

test('the strip: each test\'s last 30 results on main, oldest first, worked out from the files\' results and failures', async () => {
  // Ten days ago, an hour apart: inside the 30 days results are kept, outside the flaky tests' 7 below.
  const now = Date.now() - 10 * DAY
  const at = n => new Date(now - (40 - n) * H)
  // Older than results are kept: never counted.
  const old = await run({ created: new Date(now - (KEEP_DAYS + 2) * DAY), number: 1 })
  await result(old, STRIP_FILE, { passed: 2, failed: 1, rows: [['steady', 1, 'failed', 'Error: long ago']] })
  // 32 runs on main (numbers 101 to 132): the strip shows the last 30.
  const made = []
  for (let n = 1; n <= 32; n++) made.push(await run({ created: at(n), number: 100 + n, commit: sha(100 + n) }))
  const kinds = {
    1: { failed: 1, passed: 2, rows: [['wobbly', 2, 'failed', 'Error: the first, out of the strip']] },
    5: { passed: 0, fileFailed: true, rows: [[STRIP_FILE, 1, 'failed', 'SyntaxError: on import', 'file']] }, // the file failed first
    9: { passed: 2, failed: 1, complete: false, rows: [['steady', 1, 'failed', 'Error: one of more than 100']] }, // the line was cut
    12: { passed: 1 }, // short: 1 of 3 reported
    15: { passed: 2, skipped: 1, rows: [['steady', 1, 'skipped', 'not on this machine']] },
    20: { passed: 2, failed: 1, rows: [['wobbly', 2, 'failed', 'Error: wobbled at 20']] },
    31: { passed: 2, failed: 1, rows: [['wobbly', 2, 'failed', ('AssertionError: wobbled at 31\n' + 'x'.repeat(3000)).slice(0, 2048)]] }, // as the writer cuts it
  }
  for (let n = 1; n <= 32; n++) await result(made[n - 1], STRIP_FILE, kinds[n] || { passed: 3 })
  // Run 132's first attempt failed "steady"; its second, the current one, passed it.
  await result(made[31], STRIP_FILE, { attempt: 2, passed: 3 })
  await sql`UPDATE test_runs SET gh_attempt = 2 WHERE id = ${made[31].id}`
  await sql`UPDATE test_file_results SET passed = 2, failed = 1 WHERE run_id = ${made[31].id} AND attempt = 1`
  await sql`INSERT INTO test_failures (run_id, attempt, step, file, name, status, kind, line, decl_line, error, on_main, created_at)
    VALUES (${made[31].id}, 1, 'shared', ${STRIP_FILE}, 'steady', 'failed', 'test', 1, 1, 'Error: the first attempt', true, ${made[31].created_at})`
  // A pull request's run in between failed everything: never on the strip.
  const pr = await run({ created: at(25.5), number: 900, ref: 'feature', trigger: 'pull_request' })
  await result(pr, STRIP_FILE, { failed: 3, rows: [['steady', 1, 'failed', 'Error: in a PR'], ['wobbly', 2, 'failed', 'Error: in a PR'], ['new one', 3, 'failed', 'Error: in a PR']] })
  // "new one" was first listed after run 129 was made, at run 129's commit.
  await sql`UPDATE test_cases SET first_seen = ${at(29.5)}, first_commit = ${sha(129)} WHERE file = ${STRIP_FILE} AND name = 'new one'`
  await sql`UPDATE test_cases SET first_seen = ${new Date(now - 60 * DAY)} WHERE file = ${STRIP_FILE} AND name <> 'new one'`

  const data = await fileView(STRIP_FILE)
  const h = data.file.history
  assert.equal(STRIP, 30)
  assert.equal(h.kept_days, KEEP_DAYS)
  assert.equal(h.counted, 32, 'every run on main in the 30 days, not the PR\'s or the old one')
  assert.deepEqual(h.runs.map(r => r.number), Array.from({ length: 30 }, (_, i) => 103 + i), 'the last 30, oldest first')
  assert.equal(h.runs[29].id, Number(made[31].id))

  const cells = name => {
    const s = testOf(data, name).history.strip
    assert.equal(s.length, 30)
    return Object.fromEntries(s.map((st, i) => [h.runs[i].number, st]).filter(([, st]) => st !== 'passed'))
  }
  // Run 105: the file failed before its tests; 109: steady failed, the rest can't be told (the line was cut);
  // 112: 1 of 3 reported, none can be told; 115: steady skipped. 132's current attempt passed.
  assert.deepEqual(cells('steady'), { 105: 'not_run', 109: 'failed', 112: 'no_result', 115: 'skipped' })
  assert.deepEqual(cells('wobbly'), { 105: 'not_run', 109: 'no_result', 112: 'no_result', 120: 'failed', 131: 'failed' })
  // Before it was listed it shows not listed, never a pass; run 129, made before it was listed but at the commit it was first listed at, counts.
  const fresh = testOf(data, 'new one').history.strip
  assert.deepEqual(fresh.slice(0, 26), Array(26).fill('not_listed'))
  assert.deepEqual(fresh.slice(26), ['passed', 'passed', 'passed', 'passed'])
  assert.deepEqual(testOf(data, 'new one').history, { strip: fresh, counted: 4, passed: 4, failed: 0 })

  // Last pass and last fail, with links and the failure's first 2 KB.
  const wobbly = testOf(data, 'wobbly')
  assert.equal(wobbly.last.status, 'passed')
  assert.deepEqual([wobbly.last.last_pass.run_id, wobbly.last.last_pass.run_number], [Number(made[31].id), 132])
  assert.deepEqual([wobbly.last.last_fail.run_id, wobbly.last.last_fail.run_number], [Number(made[30].id), 131])
  assert.equal(wobbly.last.last_fail.error.length, 2048, 'the failure\'s first 2 KB, as the writer keeps it')
  assert.match(wobbly.last.last_fail.error, /^AssertionError: wobbled at 31/)
  assert.deepEqual([wobbly.history.counted, wobbly.history.passed, wobbly.history.failed], [32, 26, 3], 'run 101\'s fail counts, though out of the strip')
  const steady = testOf(data, 'steady')
  assert.equal(steady.last.last_fail.run_number, 109, 'the current attempt of 132 passed: its first attempt is not the last fail')
  assert.equal(steady.last.last_fail.error, 'Error: one of more than 100')
})

test('a re-run on main: the file\'s last result is its current attempt\'s, or the run before while the new one has none', async () => {
  const before = await fileView(STRIP_FILE)
  assert.equal(before.file.last.run_number, 132)
  assert.equal(before.file.last.attempt, 2)
  const [latest] = await sql`SELECT id FROM test_runs WHERE run_number = 132`
  await sql`UPDATE test_runs SET gh_attempt = 3, status = 'running', finished_at = NULL WHERE id = ${latest.id}`
  const during = await fileView(STRIP_FILE)
  assert.equal(during.file.last.run_number, 131, 'the third attempt has no rows yet')
  assert.equal(during.file.history.runs.at(-1).number, 131)
  assert.equal(testOf(during, 'wobbly').last.status, 'failed')
  const list = await ok(pa.get(BASE + '/tests'))
  assert.equal(list.last_main.run_number, 131)
  await sql`UPDATE test_runs SET gh_attempt = 2, status = 'passed', finished_at = now() WHERE id = ${latest.id}`
})

test('resultsIn: one run\'s result for each listed test, the rule the strip and flaky tests share', () => {
  const listed = [{ name: 'a', kind: 'test', line: 1 }, { name: 'a (2)', kind: 'test', line: 2 }, { name: 'b', kind: 'test', line: 3 }]
  const fr = { kind: 'tests', passed: 2, failed: 1, skipped: 0, todo: 0, listed: 3, file_failed: false, rows_complete: true }
  const got = resultsIn(fr, [{ name: 'a', kind: 'test', status: 'failed', decl_line: 2 }], listed)
  assert.deepEqual([...got.tests].map(([n, r]) => [n, r.status]), [['a', 'passed'], ['a (2)', 'failed'], ['b', 'passed']])
  assert.equal(resultsIn({ ...fr, rows_complete: false }, [], listed).tests.get('b').status, 'no_result')
  assert.equal(resultsIn({ ...fr, passed: 0, failed: 0, file_failed: true }, [], listed).tests.get('b').status, 'not_run')
  assert.equal(resultsIn({ ...fr, passed: 1, failed: 0 }, [], listed).tests.get('b').status, 'no_result')
})

test('flaky tests: failed and passed on one commit, or a flip on main with the file unchanged; never one that stays failing', async () => {
  const now = Date.now()
  const at = h => new Date(now - h * H)
  // Run 201 (main, commit A): flappy failed in attempt 1 and passed in attempt 2.
  const r201 = await run({ created: at(30), number: 201, commit: sha('a'), attempt: 2 })
  await result(r201, FLAKY_FILE, { attempt: 1, passed: 1, failed: 2, rows: [['flappy', 1, 'failed', 'Error: timed out'], ['broken', 3, 'failed', 'Error: broken']] })
  await result(r201, FLAKY_FILE, { attempt: 2, passed: 2, failed: 1, rows: [['broken', 3, 'failed', 'Error: broken']] })
  // Run 202 (main, commit B): flipper failed (and broken, as always).
  const r202 = await run({ created: at(20), number: 202, commit: sha('b') })
  await result(r202, FLAKY_FILE, { passed: 1, failed: 2, rows: [['flipper', 2, 'failed', 'Error: off by one'], ['broken', 3, 'failed', 'Error: broken']] })
  // Run 203 (main, commit C, next): flipper passed, the file still holds 3 tests: a flip.
  const r203 = await run({ created: at(10), number: 203, commit: sha('c') })
  await result(r203, FLAKY_FILE, { passed: 2, failed: 1, rows: [['broken', 3, 'failed', 'Error: broken']] })
  // A pull request's run of commit D failed flipper; a push of the same commit passed it: the same commit.
  const pr = await run({ created: at(8), number: 204, commit: sha('d'), ref: 'feature', trigger: 'pull_request' })
  await result(pr, FLAKY_FILE, { passed: 1, failed: 2, rows: [['flipper', 2, 'failed', 'Error: off by two'], ['broken', 3, 'failed', 'Error: broken']] })
  const push = await run({ created: at(7), number: 205, commit: sha('d') })
  await result(push, FLAKY_FILE, { passed: 2, failed: 1, rows: [['broken', 3, 'failed', 'Error: broken']] })

  const flaky = await flakyTests({ from: new Date(now - 7 * DAY).toISOString(), to: new Date(now).toISOString() })
  assert.equal(flaky.built, true)
  const got = Object.fromEntries(flaky.tests.filter(t => t.file === FLAKY_FILE).map(t => [t.name, t]))
  assert.deepEqual(Object.keys(got).sort(), ['flappy', 'flipper'], 'broken failed in every run: not flaky')
  assert.deepEqual([got.flappy.same_commit, got.flappy.flips, got.flappy.failed], [1, 0, 1])
  assert.deepEqual([got.flappy.last.rule, got.flappy.last.failed.attempt, got.flappy.last.passed.attempt, got.flappy.last.passed.run_id], ['same_commit', 1, 2, Number(r201.id)])
  assert.deepEqual([got.flipper.same_commit, got.flipper.flips, got.flipper.failed], [1, 1, 2])
  assert.deepEqual([got.flipper.last.rule, got.flipper.last.failed.run_id, got.flipper.last.passed.run_id], ['same_commit', Number(pr.id), Number(push.id)])
  assert.deepEqual([got.flipper.suite, got.flipper.file, got.flipper.line], ['shared', FLAKY_FILE, 2])
  assert.equal(flaky.total, 2)
})

test('flaky tests: no flip when the file changed, when the next run can\'t tell, or when it failed once and stayed failing', async () => {
  const now = Date.now()
  const at = h => new Date(now - h * H)
  const file = 'shared/test/steady-state.test.mjs'
  // Changed: failed, then the next run's file holds 4 tests (a test added) and it passed: not a flip.
  const a = await run({ created: at(60), number: 301, commit: sha('e') })
  await result(a, file, { listed: 3, passed: 2, failed: 1, rows: [['changed', 1, 'failed', 'Error']] })
  const b = await run({ created: at(59), number: 302, commit: sha('f') })
  await result(b, file, { listed: 4, passed: 4 })
  // Unknown: "cut" failed, then the next run's line left a failure out: no pass to see there.
  const c = await run({ created: at(58), number: 303, commit: sha('g') })
  await result(c, file, { listed: 4, passed: 2, failed: 2, rows: [['cut', 2, 'failed', 'Error'], ['stuck', 4, 'failed', 'Error: stuck']] })
  const d = await run({ created: at(57), number: 304, commit: sha('h') })
  await result(d, file, { listed: 4, passed: 2, failed: 2, complete: false, rows: [['stuck', 4, 'failed', 'Error: stuck']] })
  // Stays failing: "stuck" failed and failed in every run after it.
  for (const [n, h] of [[305, 56], [306, 55], [307, 54]]) {
    const r = await run({ created: at(h), number: n, commit: sha('s' + n) })
    await result(r, file, { listed: 4, passed: 3, failed: 1, rows: [['stuck', 4, 'failed', 'Error: stuck']] })
  }
  const flaky = await flakyTests({ from: new Date(now - 7 * DAY).toISOString(), to: new Date(now).toISOString() })
  assert.deepEqual(flaky.tests.filter(t => t.file === file), [])
  // Main's weekly runs: failed one week and passed the next, the file as long. Time enough for a fix: not a flip.
  const weekly = 'shared/test/weekly-state.test.mjs'
  const w1 = await run({ created: at(150), number: 298, commit: sha('w1') })
  await result(w1, weekly, { listed: 2, passed: 1, failed: 1, rows: [['mended', 1, 'failed', 'Error']] })
  const w2 = await run({ created: at(150 - FLIP_DAYS * 24 - 1), number: 299, commit: sha('w2') })
  await result(w2, weekly, { listed: 2, passed: 2 })
  assert.deepEqual((await flakyTests({ from: new Date(now - 7 * DAY).toISOString(), to: new Date(now).toISOString() })).tests.filter(t => t.file === weekly), [])
  // A window that ends before flipper passed sees only flappy, both of whose attempts are in it.
  const early = await flakyTests({ from: new Date(now - 7 * DAY).toISOString(), to: at(15).toISOString() })
  assert.deepEqual(early.tests.map(t => [t.name, t.same_commit, t.flips]), [['flappy', 1, 0]], 'flipper\'s passes were after the window')
})

test('Trends and the weekly mail show the flaky tests with their counts and links', async () => {
  const t = await testingTrends({ days: 7 })
  assert.deepEqual(t.flaky.tests.map(x => x.name), ['flipper', 'flappy'], 'the most often flaky first')
  const route = await ok(pa.get(BASE + '/trends?days=7'))
  assert.deepEqual(route.flaky.tests.map(x => [x.name, x.suite, x.same_commit, x.flips]), [['flipper', 'shared', 1, 1], ['flappy', 'shared', 1, 0]])
  const now = Date.now()
  const report = await weeklyReport({ from: new Date(now - 7 * DAY).toISOString(), to: new Date(now).toISOString() })
  const sec = report.sections.find(s => s.title === 'Flaky tests')
  assert.deepEqual(sec.lines, [
    'flipper (shared/test/flaky.test.mjs): failed and passed on the same commit; failed on main, then passed on the next run with its file unchanged.',
    'flappy (shared/test/flaky.test.mjs): failed and passed on the same commit.',
  ])
  assert.ok(sec.links[0].href.endsWith('/testing/tests/shared/shared/test/flaky.test.mjs?test=flipper'))
  assert.deepEqual(sec.links.map(l => l.text), ['flipper', 'flappy'])
  assert.ok(report.html.includes('flappy (shared/test/flaky.test.mjs): failed and passed on the same commit.'))
  // Each flaky test's link on its own line, its words cut at a word when long.
  assert.match(report.html, /<p[^>]*><a [^>]*>flipper<\/a><\/p>/)
  const long = 'a product\'s allergens are unknown until checked, and a bad list is refused by name and reason in one go'
  assert.equal(linkText(long), 'a product\'s allergens are unknown until checked, and a bad list is refused by\u2026')
  assert.ok(linkText(long).length <= 80)
  assert.equal(linkText('short name'), 'short name')
})

/**
 * A fake-clock run's result, as resultLine.js combines it: moments with
 * their failing tests ([file, name, line, error, kind]), and in `extra` the
 * skips and the files that did not simply pass.
 */
function clockResult(moments) {
  return {
    kind: 'clock', v: 1, counts: { tests: 30, passed: 28, failed: 2, skipped: 0, todo: 0, files: 3 }, missing: [],
    moments: moments.map(([id, label, failures, extra = {}]) => ({
      id, label, at: '2027-01-01 00:05:00', parts: 4, parts_read: [1, 2, 3, 4], counts: { tests: 10, passed: 10 - failures.length, failed: failures.length },
      failures: failures.map(([f, n, d, e, k = 'test']) => ({ f, n, d, e, k, s: f.startsWith('api/') ? 'api' : 'shared', part: 1 })),
      failures_total: failures.length, skips: [], skips_total: 0, files: [], files_total: 0,
      short_total: 0, missing: [], errors: [], job_failed: false, status: failures.length ? 'failed' : 'passed', ...extra,
    })),
  }
}

const atEach = (data, name) => testOf(data, name).moments.map(m => [m.id, m.status, m.error])

test('the fake clock: a test\'s result at each moment of the latest run on main, and the tests that fail at a risky hour', async () => {
  const now = Date.now()
  // Before any run is read, a file the sweep runs says so: no run, no moments.
  const none = await fileView(CLOCK_FILE, 'api')
  assert.deepEqual(none.file.clock, { run: null, moments: [], others: [], file_errors: [] })
  assert.equal(testOf(none, 'wobbly').moments, null)
  // The file's tests were in it long before the runs, but for 'new one', written after them.
  await sql`UPDATE test_cases SET first_seen = ${new Date(now - 60 * DAY)} WHERE file = ${CLOCK_FILE} AND name <> 'new one'`
  // An older night: steady failed at midnight.
  await run({ tool: 'fake-clock', trigger: 'schedule', status: 'failed', created: new Date(now - 3 * DAY), number: 41, result: clockResult([
    ['midnight', '00:05 on 1 January', [[CLOCK_FILE, 'steady', 1, 'Error: the year turned']]],
    ['early', '03:30', [[CLOCK_FILE, 'wobbly', 2, 'Error: too early']]],
  ]) })
  // A pull request's self-test and a fork's: never read.
  await run({ tool: 'fake-clock', trigger: 'pull_request', ref: 'feature', created: new Date(now - DAY), number: 43, result: clockResult([['early', '03:30', [[CLOCK_FILE, 'new one', 3, 'Error: a PR']]]]) })
  // Last night (started by hand): midnight passed; wobbly failed at 03:30 with a test made in a loop;
  // Monday's failures were cut to 20 (so not known); at the clock change the file failed on loading,
  // so none of its tests ran; in summer steady was skipped.
  const fileAt = (extra) => ({ f: CLOCK_FILE, s: 'api', p: 0, x: 0, k: 0, t: 0, l: 3, part: 1, ...extra })
  const last = await run({ tool: 'fake-clock', trigger: 'workflow_dispatch', status: 'failed', created: new Date(now - 2 * DAY), number: 42, result: clockResult([
    ['midnight', '00:05 on 1 January', []],
    ['early', '03:30', [[CLOCK_FILE, 'wobbly', 2, 'Error: at 03:30 the day is yesterday'], [CLOCK_FILE, 'made in a loop 3', 9, 'Error: the third']]],
    ['monday', 'Monday 00:05', [['api/test/other.test.mjs', 'elsewhere', 1, 'Error']], { failures_total: 25 }],
    ['clock-change', 'clock change', [[CLOCK_FILE, CLOCK_FILE, 1, 'SyntaxError: on import', 'file']],
      { counts: { tests: 7, passed: 7, failed: 0, files_failed: 1 }, files: [fileAt({ e: 1 })], files_total: 1 }],
    ['bst-evening', 'summer 23:30', [], {
      skips: [{ f: CLOCK_FILE, n: 'steady', k: 'skipped', r: 'not in summer', d: 1, m: 1, part: 1 }], skips_total: 1,
      files: [fileAt({ p: 2, k: 1 })], files_total: 1 }],
  ]) })
  assert.equal(momentKnown({ failures: [], failures_total: 0, files: [], counts: { tests: 3 } }), true)
  assert.equal(momentKnown({ failures: [], failures_total: 2, files: [], counts: { tests: 3 } }), false, 'failures cut')
  assert.equal(momentKnown({ failures: [], failures_total: 0, files: [], parts: 4, parts_read: [1, 2], counts: { tests: 3 } }), false, 'a part missing')
  assert.equal(momentKnown({ failures: [], failures_total: 0, files: [], short_total: 1, counts: { tests: 3 } }), false, 'a file short of its tests')
  assert.equal(momentKnown({ failures: [], failures_total: 0, files: [], files_total: 60, counts: { tests: 3 } }), false, 'the files that did not simply pass cut')
  assert.equal(momentKnown({ failures: [], failures_total: 0, counts: { tests: 3 } }), false, 'no list of the files that did not simply pass')

  // The sweep runs the API test files but the cross-tenant sweep: no moments for the others.
  assert.equal((await fileView(STRIP_FILE)).file.clock, null, 'a shared file is not run at the moments')
  assert.equal(testOf(await fileView(STRIP_FILE), 'wobbly').moments, null)
  assert.equal((await fileView(SWEEP_FILE, 'api')).file.clock, null, 'nor the cross-tenant sweep')

  const data = await fileView(CLOCK_FILE, 'api')
  assert.deepEqual([data.file.clock.run.id, data.file.clock.run.run_number, data.file.clock.run.trigger], [Number(last.id), 42, 'workflow_dispatch'])
  assert.deepEqual(data.file.clock.moments.map(m => [m.id, m.known]),
    [['midnight', true], ['early', true], ['monday', false], ['clock-change', true], ['bst-evening', true]])
  // Each test at each moment, by resultsIn() as on main.
  assert.deepEqual(atEach(data, 'wobbly'), [
    ['midnight', 'passed', null],
    ['early', 'failed', 'Error: at 03:30 the day is yesterday'],
    ['monday', 'no_result', null],
    ['clock-change', 'not_run', 'SyntaxError: on import'],
    ['bst-evening', 'passed', null],
  ])
  assert.deepEqual(atEach(data, 'steady'), [
    ['midnight', 'passed', null], ['early', 'passed', null], ['monday', 'no_result', null],
    ['clock-change', 'not_run', 'SyntaxError: on import'], ['bst-evening', 'skipped', 'not in summer'],
  ], 'the older night is not the latest; a skip is not a pass, nor a file that failed on loading')
  // A test written after the run was not in the file yet: never passed, at any moment.
  assert.deepEqual(atEach(data, 'new one').map(m => m[1]), ['not_listed', 'not_listed', 'not_listed', 'not_listed', 'not_listed'])
  // The file's own failure and the loop's, by moment.
  assert.deepEqual(data.file.clock.file_errors, [{ moment: 'clock-change', error: 'SyntaxError: on import' }])
  assert.deepEqual(data.file.clock.others, [{ moment: 'early', name: 'made in a loop 3', error: 'Error: the third' }])

  // Trends: each test that failed at a risky hour, its moments named, the most nights first.
  const t = await testingTrends({ days: 7 })
  assert.equal(t.clock.nights, 2)
  assert.deepEqual(t.clock.tests.map(x => [x.name, x.nights, x.moments.map(m => [m.label, m.nights])]), [
    ['wobbly', 2, [['03:30', 2]]],
    ['made in a loop 3', 1, [['03:30', 1]]],
    ['elsewhere', 1, [['Monday 00:05', 1]]],
    ['steady', 1, [['00:05 on 1 January', 1]]],
  ])
  assert.deepEqual([t.clock.tests[0].suite, t.clock.tests[0].file, t.clock.tests[0].last.run_id], ['api', CLOCK_FILE, Number(last.id)])
})

test('a group\'s owner is refused a file\'s history and the trends', async () => {
  for (const url of ['/tests/shared/file?path=' + encodeURIComponent(STRIP_FILE), '/trends?days=7']) {
    assert.equal((await as(A.owner, ids.a).get(BASE + url)).status, 403, url + ' as an owner')
    assert.equal((await as(B.owner, ids.b).get(BASE + url)).status, 403, url + ' as another owner')
    assert.equal((await as(null, null).get(BASE + url)).status, 401, url + ' signed out')
  }
})
