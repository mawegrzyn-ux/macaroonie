// Results per test (docs/TESTING.md Part 2, C2): the test-runs job reads a
// finished run's result lines from its jobs' logs, served by a local stand-in
// for GitHub (scripts/testing/github-standin.mjs, never the real one), and
// writes test_file_results and test_failures; the Tests tab reads each file's
// and test's last result on main back; a run's page shows its failing tests.
// The Tests list is made from a small git repository in the system's temp folder.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { startGitHubStandin, makeRun, makeJob, STANDIN_KEY } from '../../scripts/testing/github-standin.mjs'

const gh = await startGitHubStandin()
process.env.GITHUB_API_URL = gh.url
const { as, ok, closeApp, sql } = await import('./support/app.mjs')
const { resetAndSeed, A, B, PLATFORM } = await import('./support/seed.mjs')
const { pollRuns } = await import('../src/services/testingRuns.js')
const { pruneResults, KEEP_DAYS } = await import('../src/services/testingResults.js')
const { saveGithubKey } = await import('../src/services/testingKey.js')
const { refreshTestList } = await import('../src/services/testingList.js')

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BASE = '/api/platform/testing'
const HUB = 'hub/test/windows/install-test.ps1'
const MIN = 60_000
const pa = as(PLATFORM, null)
const stamp = '2026-12-19T05:30:00.1234567Z '

const REGISTRY = {
  groups: [{ id: 'unit', name: 'Unit tests', counts: 'tests' }, { id: 'api', name: 'API tests', counts: 'tests' }, { id: 'pipeline', name: 'Other pipeline checks', counts: 'tests' }],
  automated: ['unit', 'api'],
  tags: [],
  suites: [
    { id: 'shared', name: 'Shared rules', group: 'unit', kind: 'node', globs: ['shared/test/*.test.mjs'], needs: [], runs: { where: 'every-pr' } },
    { id: 'api', name: 'API tests', group: 'api', kind: 'node', globs: ['api/test/*.test.mjs'], needs: ['postgres-redis'], parts: { total: 2, alone: [] }, runs: { where: 'every-pr' } },
    { id: 'hub-windows', name: 'Venue hub on Windows', group: 'pipeline', kind: 'count', file: HUB, pattern: '^\\s*Check\\s', nameFrom: 'last-string', needs: ['windows'], runs: { where: 'some-prs' } },
  ],
}

let dir, ids
const git = (...args) => execFileSync('git', ['-c', 'user.name=Results test', '-c', 'user.email=results@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' })

before(async () => {
  ids = await resetAndSeed()
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tests-results-'))
  git('init', '-q', '-b', 'main')
  const files = {
    'scripts/testing/suites.json': JSON.stringify(REGISTRY),
    'scripts/check-areas.mjs': fs.readFileSync(path.join(REPO, 'scripts/check-areas.mjs'), 'utf8'),
    'areas.json': JSON.stringify({ templates: [], shared: [], areas: {} }),
    'shared/test/money.test.mjs': "test('adds pence', () => {})\nfor (const x of ['up', 'down']) {\n  test(`rounds half ${x}`, () => {})\n}\n",
    'shared/test/other.test.mjs': "test('something else', () => {})\n",
    'api/test/till-days.test.mjs': "test('a till day closes', () => {})\ntest('a refund after midnight', () => {})\n",
    'api/test/core-pure.test.mjs': "test('reads a header', () => {})\n",
    [HUB]: "Step '1. Install'\nCheck (Install-Hub) 'the installer finished'\nCheck ($cim.StartMode -eq 'Auto') \"it starts with the computer ($($cim.StartMode))\"\n",
  }
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), text)
  }
  git('add', '-A')
  git('commit', '-q', '-m', 'the list')
  await refreshTestList({ root: dir })
  for (const [f, n] of [['ci.yml', 'CI'], ['deploy.yml', 'Deploy'], ['sim.yml', 'Simulator'], ['hub-windows.yml', 'Hub'], ['remote-windows.yml', 'Remote'], ['android-app.yml', 'Android'], ['office-app.yml', 'Office']]) gh.addWorkflow(f, n)
  await saveGithubKey(STANDIN_KEY, 'platform@test.local', null)
})

after(async () => {
  fs.rmSync(dir, { recursive: true, force: true })
  await gh.close()
  await closeApp()
})

/** A step's result line as scripts/testing/tests-result.mjs prints it. */
function line(step, files, failures = [], skips = []) {
  const counts = { tests: 0, passed: 0, failed: 0, skipped: 0, todo: 0, files: files.length, files_failed: 0 }
  for (const f of files) { counts.passed += f.p; counts.failed += f.x; counts.skipped += f.k; counts.files_failed += f.e ? 1 : 0 }
  counts.tests = counts.passed + counts.failed + counts.skipped
  return 'TESTPLAT-RESULT ' + JSON.stringify({ kind: 'tests', v: 1, step, counts, ms: 1200, files: files.map(f => ({ t: 0, ms: 10, ...f })), failures, failures_total: failures.length, skips, skips_total: skips.length })
}
const log = (...lines) => ['▶ the tests as spec prints them', ...lines, 'Post job cleanup.'].map(l => stamp + l).join('\n') + '\n'

/** A CI run's jobs, each test job with its log. */
function ciRun(id, { created, branch = 'main', event = 'push', pr = null, conclusion = 'failure', shared, api }) {
  gh.addRun('ci.yml', makeRun({ id, branch, event, pr, conclusion, created }))
  const job = (n, name, c = 'success') => makeJob({ id: id * 10 + n, runId: id, name, conclusion: c, started: created, completed: created + MIN, steps: [['Set up job'], ['Tests', 'completed', c]] })
  gh.setJobs(id, [job(1, 'API tests (part 1 of 4)'), job(2, 'Shared unit tests', conclusion), job(3, 'Areas (map, imports, what this changes)'), job(4, 'Migrations and API start')])
  gh.setLog(id * 10 + 1, log(api))
  gh.setLog(id * 10 + 2, log(shared))
  gh.setLog(id * 10 + 3, log('The map: every file has its area'))
}

const API_LINE = line('api-1', [
  { f: 'api/test/till-days.test.mjs', s: 'api', p: 1, x: 0, k: 0, l: 2 },
  { f: 'api/test/core-pure.test.mjs', s: 'api', p: 0, x: 0, k: 0, l: 1, e: 1 },
], [{ f: 'api/test/core-pure.test.mjs', n: 'api/test/core-pure.test.mjs', k: 'file', at: 1, e: 'SyntaxError: Unexpected token \'}\'' }])

test('a finished run on main: its files and failing tests are written, and its line has the counts', async () => {
  const created = Date.now() - 60 * MIN
  ciRun(201, {
    created,
    api: API_LINE,
    shared: line('shared', [
      { f: 'shared/test/money.test.mjs', s: 'shared', p: 1, x: 2, k: 0, l: 3 },
      { f: 'shared/test/other.test.mjs', s: 'shared', p: 0, x: 0, k: 1, l: 1 },
    ], [
      { f: 'shared/test/money.test.mjs', n: 'adds pence', k: 'test', at: 1, e: 'AssertionError: 1 !== 2' },
      { f: 'shared/test/money.test.mjs', n: 'rounds half up', k: 'test', at: 3, e: 'Error: up went down' },
    ], [{ f: 'shared/test/other.test.mjs', n: 'something else', k: 'skipped', r: 'not on this machine' }]),
  })
  // A pull request's failure: on its own run page only.
  ciRun(202, {
    created: created + 5 * MIN, branch: 'feature-x', event: 'pull_request', pr: 77, api: API_LINE,
    shared: line('shared', [{ f: 'shared/test/other.test.mjs', s: 'shared', p: 0, x: 1, k: 0, l: 1 }], [{ f: 'shared/test/other.test.mjs', n: 'something else', k: 'hook', at: 1, e: 'Error: no database' }]),
  })
  assert.equal((await pollRuns()).error, undefined)

  const [run] = await sql`SELECT * FROM test_runs WHERE tool = 'ci' AND gh_run_id = 201`
  assert.equal(run.status, 'failed')
  assert.equal(run.result_line, '2 passed, 2 failed, 1 skipped, 1 file failed outside its tests; 1 file\'s results incomplete; no results from Areas (map, imports, what this changes)')
  assert.equal(run.error, null, 'a job with no result line (Areas) is named in the result, not an error')
  const files = await sql`SELECT file, step, suite, passed, failed, skipped, listed, file_failed, on_main FROM test_file_results WHERE run_id = ${run.id} ORDER BY file`
  assert.deepEqual(files.map(f => [f.file, f.step, f.suite, f.passed, f.failed, f.skipped, f.listed, f.file_failed, f.on_main]), [
    ['api/test/core-pure.test.mjs', 'api-1', 'api', 0, 0, 0, 1, true, true],
    ['api/test/till-days.test.mjs', 'api-1', 'api', 1, 0, 0, 2, false, true],
    ['shared/test/money.test.mjs', 'shared', 'shared', 1, 2, 0, 3, false, true],
    ['shared/test/other.test.mjs', 'shared', 'shared', 0, 0, 1, 1, false, true],
  ])
  const fails = await sql`SELECT file, name, status, kind, line, error FROM test_failures WHERE run_id = ${run.id} ORDER BY id`
  assert.deepEqual(fails.map(f => [f.name, f.status, f.kind, f.line]), [
    ['api/test/core-pure.test.mjs', 'failed', 'file', 1],
    ['adds pence', 'failed', 'test', 1],
    ['rounds half up', 'failed', 'test', 3],
    ['something else', 'skipped', 'test', null],
  ])
  assert.equal(fails[3].error, 'not on this machine')
  const [pr] = await sql`SELECT id FROM test_runs WHERE tool = 'ci' AND gh_run_id = 202`
  assert.deepEqual((await sql`SELECT DISTINCT on_main FROM test_file_results WHERE run_id = ${pr.id}`).map(r => r.on_main), [false])

  // The run's page: the failing tests with their file's suite and step, the job with no result.
  const page = await ok(pa.get(BASE + '/runs/' + run.id))
  assert.equal(page.run.result.kind, 'tests')
  assert.deepEqual(page.run.result.failures.map(f => [f.n, f.s, f.step]), [
    ['api/test/core-pure.test.mjs', 'api', 'api-1'], ['adds pence', 'shared', 'shared'], ['rounds half up', 'shared', 'shared'],
  ])
  assert.deepEqual(page.run.result.missing.map(m => m.job), ['Areas (map, imports, what this changes)'])
  assert.deepEqual(page.run.result.short.map(s => [s.f, s.reported, s.listed]), [['api/test/till-days.test.mjs', 1, 2]])
})

test('the Tests tab: the last run on main, each file\'s last result, each test\'s with its error, and loops apart', async () => {
  const list = await ok(pa.get(BASE + '/tests'))
  assert.equal(list.last_main.run_number, 201, 'a pull request\'s run never counts')
  assert.equal(list.last_main.status, 'failed')
  assert.match(list.last_main.result_line, /^2 passed, 2 failed/)

  const shared = await ok(pa.get(BASE + '/tests/shared'))
  assert.equal(shared.has_results, true)
  assert.deepEqual(shared.files.map(f => [f.file, f.last?.status, f.last?.failed]), [['shared/test/money.test.mjs', 'failed', 2], ['shared/test/other.test.mjs', 'skipped', 0]])
  const apiSuite = await ok(pa.get(BASE + '/tests/api'))
  assert.deepEqual(apiSuite.files.map(f => [f.file, f.last?.status]), [['api/test/core-pure.test.mjs', 'not_run'], ['api/test/till-days.test.mjs', 'incomplete']])

  const money = await ok(pa.get(BASE + '/tests/shared/file?path=' + encodeURIComponent('shared/test/money.test.mjs')))
  assert.equal(money.file.last.status, 'failed')
  assert.equal(money.file.last.run_number, 201)
  assert.deepEqual(money.tests.map(t => [t.name, t.last.status, t.last.error]), [
    ['adds pence', 'failed', 'AssertionError: 1 !== 2'],
    ['rounds half ${x}', 'failed', null],
  ])
  assert.deepEqual(money.other_results.map(t => [t.name, t.status, t.error]), [['rounds half up', 'failed', 'Error: up went down']], 'a loop\'s tests come by their run names')

  const core = await ok(pa.get(BASE + '/tests/api/file?path=' + encodeURIComponent('api/test/core-pure.test.mjs')))
  assert.deepEqual([core.tests[0].last.status, core.tests[0].last.error], ['not_run', 'SyntaxError: Unexpected token \'}\''])
  const till = await ok(pa.get(BASE + '/tests/api/file?path=' + encodeURIComponent('api/test/till-days.test.mjs')))
  assert.deepEqual(till.tests.map(t => t.last.status), ['no_result', 'no_result'], 'the file stopped short: no test can be said to have passed')

  // The hub's suite has no run on main yet.
  const hub = await ok(pa.get(BASE + '/tests/hub-windows'))
  assert.equal(hub.has_results, false)
  assert.equal(hub.files[0].last, null)
})

test('the Windows checks: each PowerShell\'s checks, a failing one by its line, one stopped before its end', async () => {
  const created = Date.now() - 30 * MIN
  gh.addRun('hub-windows.yml', makeRun({ id: 301, file: 'hub-windows.yml', conclusion: 'failure', created }))
  gh.setJobs(301, [
    makeJob({ id: 3011, runId: 301, name: 'Windows installer (powershell)', conclusion: 'failure', started: created }),
    makeJob({ id: 3012, runId: 301, name: 'Windows installer (pwsh)', conclusion: 'failure', started: created }),
  ])
  const checks = [
    { step: '1. Install', text: 'the installer finished', ok: true, line: 2 },
    { step: '1. Install', text: 'it starts with the computer (Manual)', ok: false, line: 3 },
  ]
  gh.setLog(3011, [...checks.map(c => 'TESTPLAT-CHECK ' + JSON.stringify(c)), 'TESTPLAT-RESULT ' + JSON.stringify({ kind: 'checks', v: 1, script: HUB, shell: 'powershell', checks })].map(l => stamp + l).join('\n'))
  gh.setLog(3012, [stamp + 'TESTPLAT-CHECK ' + JSON.stringify(checks[0]), stamp + 'Exception: the service did not start'].join('\n'))
  await pollRuns()
  const [run] = await sql`SELECT * FROM test_runs WHERE tool = 'hub-windows' AND gh_run_id = 301`
  assert.equal(run.result_line, 'powershell: 1 of 2 passed (it starts with the computer (Manual)); pwsh: 1 of 1 passed, stopped before its end')
  const rows = await sql`SELECT step, suite, file, passed, failed, file_failed FROM test_file_results WHERE run_id = ${run.id} ORDER BY step`
  assert.deepEqual(rows.map(r => [r.step, r.suite, r.file, r.passed, r.failed, r.file_failed]), [['powershell', 'hub-windows', HUB, 1, 1, false], ['pwsh', 'hub-windows', HUB, 1, 0, true]])

  const page = await ok(pa.get(BASE + '/runs/' + run.id))
  assert.deepEqual([page.run.tool_suite, page.run.tool_script], ['hub-windows', HUB])
  const file = await ok(pa.get(BASE + '/tests/hub-windows/file?path=' + encodeURIComponent(HUB)))
  assert.equal(file.file.last.status, 'failed')
  assert.deepEqual(file.tests.map(t => [t.line, t.last.status]), [[2, 'passed'], [3, 'failed']], 'a check is matched by its line: its listed name holds the script\'s own words')
})

test('a newer run on main that passes: the test passes, with when it last failed', async () => {
  // The API part: till-days now fails one test and stops short of the other.
  const api = line('api-1', [
    { f: 'api/test/till-days.test.mjs', s: 'api', p: 0, x: 1, k: 0, l: 2 },
    { f: 'api/test/core-pure.test.mjs', s: 'api', p: 1, x: 0, k: 0, l: 1 },
  ], [{ f: 'api/test/till-days.test.mjs', n: 'a till day closes', k: 'test', at: 1, e: 'Error: the day stayed open' }])
  ciRun(203, {
    created: Date.now() - 10 * MIN, conclusion: 'success', api,
    shared: line('shared', [{ f: 'shared/test/money.test.mjs', s: 'shared', p: 3, x: 0, k: 0, l: 3 }]),
  })
  await pollRuns()
  const [old] = await sql`SELECT id FROM test_runs WHERE tool = 'ci' AND gh_run_id = 201`
  const list = await ok(pa.get(BASE + '/tests'))
  assert.equal(list.last_main.run_number, 203)
  const money = await ok(pa.get(BASE + '/tests/shared/file?path=' + encodeURIComponent('shared/test/money.test.mjs')))
  assert.equal(money.file.last.run_number, 203)
  assert.deepEqual(money.tests.map(t => [t.name, t.last.status, t.last.last_fail?.run_id ?? null]), [['adds pence', 'passed', Number(old.id)], ['rounds half ${x}', 'passed', null]])
  assert.deepEqual(money.other_results, [])
  // A file the newer run left out keeps its last result from the run before.
  const other = await ok(pa.get(BASE + '/tests/shared/file?path=' + encodeURIComponent('shared/test/other.test.mjs')))
  assert.deepEqual([other.file.last.run_number, other.tests[0].last.status, other.tests[0].last.error], [201, 'skipped', 'not on this machine'])
  // A file that failed and also stopped short: the test with no row of its own has no result, not a pass.
  const till = await ok(pa.get(BASE + '/tests/api/file?path=' + encodeURIComponent('api/test/till-days.test.mjs')))
  assert.equal(till.file.last.status, 'failed')
  assert.deepEqual(till.tests.map(t => [t.name, t.last.status]), [['a till day closes', 'failed'], ['a refund after midnight', 'no_result']])
  const core = await ok(pa.get(BASE + '/tests/api/file?path=' + encodeURIComponent('api/test/core-pure.test.mjs')))
  assert.deepEqual([core.tests[0].last.status, core.tests[0].last.last_fail], ['passed', null], 'a file that failed outside its tests is no test\'s failure')
})

test('a re-run starts its results again, keeping the earlier attempt\'s, and results are kept 30 days while runs stay', async () => {
  const [pr] = await sql`SELECT id FROM test_runs WHERE tool = 'ci' AND gh_run_id = 202`
  const before = (await sql`SELECT count(*)::int AS n FROM test_file_results WHERE run_id = ${pr.id}`)[0].n
  assert.ok(before > 0)
  gh.addRun('ci.yml', makeRun({ id: 202, attempt: 2, status: 'in_progress', branch: 'feature-x', event: 'pull_request', pr: 77 }))
  await pollRuns()
  // C4: the earlier attempt's rows stay under attempt 1 (flaky tests compare them); the new one has none yet.
  assert.deepEqual((await sql`SELECT attempt, count(*)::int AS n FROM test_file_results WHERE run_id = ${pr.id} GROUP BY 1`).map(r => [r.attempt, r.n]), [[1, before]])
  assert.deepEqual((await sql`SELECT DISTINCT attempt FROM test_failures WHERE run_id = ${pr.id}`).map(r => r.attempt), [1])

  const [old] = await sql`SELECT id FROM test_runs WHERE tool = 'ci' AND gh_run_id = 201`
  await sql`UPDATE test_file_results SET created_at = now() - make_interval(days => ${KEEP_DAYS + 1}) WHERE run_id = ${old.id}`
  await sql`UPDATE test_failures SET created_at = now() - make_interval(days => ${KEEP_DAYS + 1}) WHERE run_id = ${old.id}`
  await pruneResults()
  assert.equal((await sql`SELECT count(*)::int AS n FROM test_file_results WHERE run_id = ${old.id}`)[0].n, 0)
  assert.equal((await sql`SELECT count(*)::int AS n FROM test_failures WHERE run_id = ${old.id}`)[0].n, 0)
  assert.equal((await sql`SELECT count(*)::int AS n FROM test_runs WHERE id = ${old.id}`)[0].n, 1, 'the run itself is kept 13 months')
})

test('a repeated name by its line, a teardown after passing tests, and a file whose line left rows out', async () => {
  const more = {
    'shared/test/dupes.test.mjs': "test('same', () => {})\ntest('same', () => {})\ntest('later', () => {})\n",
    'shared/test/teardown.test.mjs': "test('one', () => {})\ntest('two', () => {})\n",
    'shared/test/many.test.mjs': "test('first', () => {})\ntest('second', () => {})\n",
  }
  for (const [f, text] of Object.entries(more)) fs.writeFileSync(path.join(dir, f), text)
  git('add', '-A')
  git('commit', '-q', '-m', 'more tests')
  await refreshTestList({ root: dir })
  ciRun(204, {
    created: Date.now() - 5 * MIN, conclusion: 'failure', api: line('api-1', []),
    shared: line('shared', [
      { f: 'shared/test/dupes.test.mjs', s: 'shared', p: 2, x: 1, k: 0, l: 3 },
      { f: 'shared/test/teardown.test.mjs', s: 'shared', p: 2, x: 0, k: 0, l: 2, e: 1 },
      { f: 'shared/test/many.test.mjs', s: 'shared', p: 1, x: 1, k: 0, l: 2, c: 1 },
    ], [
      { f: 'shared/test/dupes.test.mjs', n: 'same', k: 'test', at: 2, d: 2, e: 'Error: the second one' },
      { f: 'shared/test/teardown.test.mjs', n: 'shared/test/teardown.test.mjs', k: 'file', at: 4, e: 'Error: teardown broke' },
    ]),
  })
  await pollRuns()
  const [run] = await sql`SELECT id FROM test_runs WHERE tool = 'ci' AND gh_run_id = 204`
  const rows = await sql`SELECT file, rows_complete FROM test_file_results WHERE run_id = ${run.id} ORDER BY file`
  assert.deepEqual(rows.map(r => [r.file, r.rows_complete]), [['shared/test/dupes.test.mjs', true], ['shared/test/many.test.mjs', false], ['shared/test/teardown.test.mjs', true]])
  assert.deepEqual((await sql`SELECT decl_line FROM test_failures WHERE run_id = ${run.id} AND kind = 'test'`).map(r => r.decl_line), [2])

  const file = p => ok(pa.get(BASE + '/tests/shared/file?path=' + encodeURIComponent(p)))
  const dupes = await file('shared/test/dupes.test.mjs')
  assert.deepEqual(dupes.tests.map(t => [t.name, t.line, t.last.status, t.last.error]), [
    ['same', 1, 'passed', null], ['same (2)', 2, 'failed', 'Error: the second one'], ['later', 3, 'passed', null],
  ], 'the failure is the second "same", written on line 2')
  assert.deepEqual(dupes.other_results, [])
  // A teardown that failed after both tests passed: the file failed, its tests passed.
  const teardown = await file('shared/test/teardown.test.mjs')
  assert.equal(teardown.file.last.status, 'failed')
  assert.equal(teardown.file.last.error, 'Error: teardown broke')
  assert.deepEqual(teardown.tests.map(t => t.last.status), ['passed', 'passed'])
  // A failure the line left out: which test failed is not known, so neither passed.
  const many = await file('shared/test/many.test.mjs')
  assert.equal(many.file.last.status, 'failed')
  assert.deepEqual(many.tests.map(t => t.last.status), ['no_result', 'no_result'])
})

test('a group\'s owner is refused the results: the list, a suite, a file and a run', async () => {
  const [run] = await sql`SELECT id FROM test_runs WHERE tool = 'ci' AND gh_run_id = 203`
  for (const url of ['/tests', '/tests/shared', '/tests/shared/file?path=' + encodeURIComponent('shared/test/money.test.mjs'), '/runs/' + run.id]) {
    assert.equal((await as(A.owner, ids.a).get(BASE + url)).status, 403, url + ' as an owner')
    assert.equal((await as(B.owner, ids.b).get(BASE + url)).status, 403, url + ' as another owner')
    assert.equal((await as(null, null).get(BASE + url)).status, 401, url + ' signed out')
  }
})
