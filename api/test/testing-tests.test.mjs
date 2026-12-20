// The Testing page's Tests tab routes (routes/testing.js): platform admins
// only; the list with its totals and suites, the filters, search, a suite's
// files and a file's tests. The list is made by the job's own service from a
// small git repository in the system's temp folder.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { as, ok, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { refreshTestList } from '../src/services/testingList.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BASE = '/api/platform/testing'

const REGISTRY = {
  groups: [
    { id: 'unit', name: 'Unit tests', counts: 'tests' },
    { id: 'api', name: 'API tests', counts: 'tests' },
    { id: 'hand', name: 'Run by hand', counts: 'suites' },
  ],
  automated: ['unit', 'api'],
  tags: [{ tag: 'near midnight', calls: ['sellTwoDays'] }],
  suites: [
    { id: 'shared', name: 'Shared rules', group: 'unit', kind: 'node', globs: ['shared/test/*.test.mjs'], needs: [],
      command: 'node --test shared/test/*.test.mjs', runs: { where: 'every-pr', trigger: 'Every pull request' } },
    { id: 'api', name: 'API tests', group: 'api', kind: 'node', globs: ['api/test/*.test.mjs'], needs: ['postgres-redis'],
      wipes: { database: 'A database of its own' }, parts: { total: 2, alone: [] }, runs: { where: 'every-pr' } },
    { id: 'eval', name: 'Pepper evaluation', group: 'hand', kind: 'tool', file: 'api/eval/run.mjs', needs: ['postgres-redis', 'paid-model'],
      wipes: { database: 'A test-env database' }, who: 'Developers, by hand', runs: { where: 'by-hand' } },
  ],
}
const AREAS = { templates: [], shared: [], areas: { money: { paths: ['shared/test/money.test.mjs'] }, till: { paths: ['api/test/till-*.test.mjs'] } } }

let dir, ids, sha
const git = (...args) => execFileSync('git', ['-c', 'user.name=Routes test', '-c', 'user.email=routes@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' })
function commit(files) {
  for (const [f, text] of Object.entries(files)) {
    const p = path.join(dir, f)
    if (text === null) { fs.rmSync(p); continue }
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, typeof text === 'string' ? text : JSON.stringify(text))
  }
  git('add', '-A')
  git('commit', '-q', '-m', 'a commit')
  return git('rev-parse', 'HEAD').trim()
}

before(async () => {
  ids = await resetAndSeed()
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tests-list-routes-'))
  git('init', '-q', '-b', 'main')
  sha = commit({
    'scripts/testing/suites.json': REGISTRY,
    'scripts/check-areas.mjs': fs.readFileSync(path.join(REPO, 'scripts/check-areas.mjs'), 'utf8'),
    'areas.json': AREAS,
    'api/eval/run.mjs': '// the evaluation\n',
    'shared/test/money.test.mjs': "test('adds pence', () => {})\n// a comment\nfor (const x of ['up', 'down']) {\n  test(`rounds half ${x}`, () => {})\n}\n",
    'shared/test/other.test.mjs': "test('something else', () => {})\n",
    'api/test/till-days.test.mjs': "before(async () => { await resetAndSeed() })\ntest('a till day closes', () => { sellTwoDays() })\ntest('a refund after midnight', () => {})\n",
    'api/test/core-pure.test.mjs': "test('reads a header', () => {})\n",
  })
  assert.equal((await refreshTestList({ root: dir })).listed, sha)
})
after(async () => {
  fs.rmSync(dir, { recursive: true, force: true })
  await closeApp()
})

test('a platform admin sees the list: its commit, the totals and the suites by group', async () => {
  const r = await ok(as(PLATFORM, null).get(BASE + '/tests'))
  assert.equal(r.list.commit, sha)
  assert.equal(r.list.branch, 'main')
  assert.ok(r.list.listed_at)
  assert.deepEqual(r.list.unlisted, [])
  assert.match(r.list.checked_out || '', /^[0-9a-f]{40}$/, 'what the server has checked out now')
  assert.deepEqual(r.totals.automated, { tests: 7, files: 4 })
  assert.deepEqual(r.groups.map(g => [g.id, g.suites.map(s => [s.id, s.files, s.tests])]), [
    ['unit', [['shared', 2, 4]]],
    ['api', [['api', 2, 3]]],
    ['hand', [['eval', 1, 1]]],
  ])
  const shared = r.groups[0].suites[0]
  assert.equal(shared.command, 'node --test shared/test/*.test.mjs')
  assert.equal(shared.runs.where, 'every-pr')
  assert.deepEqual(r.groups[1].suites[0].needs, ['postgres-redis'])
  // A shared/ file no area claims is area shared, as check-areas.mjs says.
  assert.deepEqual(r.filters.areas.map(a => a.area).sort(), ['money', 'none', 'shared', 'till'])
  assert.equal(r.filtered, false)
})

test('a tenant owner is refused everywhere, and no sign-in is asked to sign in', async () => {
  for (const url of ['/tests', '/tests/search?q=pence', '/tests/shared', '/tests/shared/file?path=shared/test/money.test.mjs']) {
    assert.equal((await as(A.owner, ids.a).get(BASE + url)).status, 403, url)
    assert.equal((await as(B.owner, ids.b).get(BASE + url)).status, 403, url)
    assert.equal((await as(null, null).get(BASE + url)).status, 401, url)
  }
})

test('the filters: area, where it runs, what it needs, wipes', async () => {
  const pa = as(PLATFORM, null)
  const suites = r => r.groups.flatMap(g => g.suites.map(s => [s.id, s.files, s.tests]))
  assert.deepEqual(suites(await ok(pa.get(BASE + '/tests?area=money'))), [['shared', 1, 3]])
  assert.deepEqual(suites(await ok(pa.get(BASE + '/tests?area=none'))), [['api', 1, 1], ['eval', 1, 1]])
  assert.deepEqual(suites(await ok(pa.get(BASE + '/tests?area=shared'))), [['shared', 1, 1]])
  // A node file wipes when it calls resetAndSeed; a tool that wipes, always.
  assert.deepEqual(suites(await ok(pa.get(BASE + '/tests?wipes=1'))), [['api', 1, 2], ['eval', 1, 1]])
  assert.deepEqual(suites(await ok(pa.get(BASE + '/tests?runs=by-hand'))), [['eval', 1, 1]])
  assert.deepEqual(suites(await ok(pa.get(BASE + '/tests?needs=nothing'))), [['shared', 2, 4]])
  assert.deepEqual(suites(await ok(pa.get(BASE + '/tests?needs=paid-model'))), [['eval', 1, 1]])
  const f = await ok(pa.get(BASE + '/tests?needs=postgres-redis&area=till'))
  assert.equal(f.filtered, true)
  assert.deepEqual(suites(f), [['api', 1, 2]])
  assert.deepEqual(f.totals.automated, { tests: 7, files: 4 }, 'the header totals stay the whole list\'s')
  assert.equal((await pa.get(BASE + '/tests?runs=sometimes')).status, 400)
  assert.equal((await pa.get(BASE + '/tests?area=Robert%27);')).status, 400)
})

test('search finds a test by its name or its file, names that start with the words first', async () => {
  const pa = as(PLATFORM, null)
  const r = await ok(pa.get(BASE + '/tests/search?q=' + encodeURIComponent('a till')))
  assert.equal(r.matched, 1)
  assert.deepEqual(r.results.map(x => [x.suite, x.suite_name, x.file, x.name, x.line]), [['api', 'API tests', 'api/test/till-days.test.mjs', 'a till day closes', 2]])
  const loop = await ok(pa.get(BASE + '/tests/search?q=rounds'))
  assert.deepEqual(loop.results.map(x => [x.name, x.kind, x.made, x.line]), [['rounds half ${x}', 'loop', 2, 4]])
  const byFile = await ok(pa.get(BASE + '/tests/search?q=till-days'))
  assert.equal(byFile.matched, 2)
  const order = await ok(pa.get(BASE + '/tests/search?q=day'))
  assert.deepEqual(order.results.map(x => x.name), ['a till day closes', 'a refund after midnight'], 'a name with the words before a file with them')
  assert.equal((await ok(pa.get(BASE + '/tests/search?q=%25%25'))).matched, 0, 'a % is a character, not a wildcard')
  assert.equal((await pa.get(BASE + '/tests/search?q=a')).status, 400, 'two characters at least')
})

test('a suite: what it is, then its files by area with their tests, part, wipes and tags', async () => {
  const pa = as(PLATFORM, null)
  const r = await ok(pa.get(BASE + '/tests/api'))
  assert.equal(r.suite.name, 'API tests')
  assert.deepEqual(r.suite.wipes, { database: 'A database of its own' })
  assert.deepEqual(r.files.map(f => [f.file, f.area, f.part, f.wipes, f.tests, f.tags]), [
    ['api/test/till-days.test.mjs', 'till', '2', true, 2, ['near midnight']],
    ['api/test/core-pure.test.mjs', null, '1', false, 1, []],
  ])
  const shared = await ok(pa.get(BASE + '/tests/shared?area=money'))
  assert.deepEqual(shared.files.map(f => [f.file, f.rows, f.tests, f.loops]), [['shared/test/money.test.mjs', 2, 3, 1]])
  assert.equal((await pa.get(BASE + '/tests/nope')).status, 404)
  assert.equal((await pa.get(BASE + '/tests/NOPE')).status, 400)
  const tool = await ok(pa.get(BASE + '/tests/eval'))
  assert.equal(tool.suite.who, 'Developers, by hand')
  assert.deepEqual(tool.files.map(f => [f.file, f.wipes]), [['api/eval/run.mjs', true]])
  assert.deepEqual(tool.gone_files, [])
})

test('a file: its tests in order with their lines, a loop as one line, and tests gone in the last 30 days', async () => {
  const pa = as(PLATFORM, null)
  const r = await ok(pa.get(BASE + '/tests/shared/file?path=' + encodeURIComponent('shared/test/money.test.mjs')))
  assert.deepEqual(r.file, {
    path: 'shared/test/money.test.mjs', area: 'money', part: null, wipes: false, tags: [], tests: 3, last: null,
    history: { runs: [], kept_days: 30, strip: 30, counted: 0 }, clock: null,
  })
  assert.deepEqual(r.tests.map(t => [t.name, t.kind, t.line, t.made]), [['adds pence', 'test', 1, null], ['rounds half ${x}', 'loop', 4, 2]])
  assert.equal(r.tests[0].first_commit, sha)
  assert.deepEqual(r.gone, [])
  assert.equal((await pa.get(BASE + '/tests/shared/file?path=' + encodeURIComponent('api/test/till-days.test.mjs'))).status, 404, 'a file of another suite')
  assert.equal((await pa.get(BASE + '/tests/shared/file')).status, 400)

  const next = commit({ 'shared/test/money.test.mjs': "test('adds pence', () => {})\n" })
  assert.equal((await refreshTestList({ root: dir })).listed, next)
  const after = await ok(pa.get(BASE + '/tests/shared/file?path=' + encodeURIComponent('shared/test/money.test.mjs')))
  assert.deepEqual(after.tests.map(t => t.name), ['adds pence'])
  assert.deepEqual(after.gone.map(t => [t.name, t.gone_commit]), [['rounds half ${x}', next]])
  // A file that went altogether still opens, with what it had.
  const gone = commit({ 'shared/test/other.test.mjs': null })
  await refreshTestList({ root: dir })
  const g = await ok(pa.get(BASE + '/tests/shared/file?path=' + encodeURIComponent('shared/test/other.test.mjs')))
  assert.deepEqual(g.tests, [])
  assert.deepEqual(g.gone.map(t => [t.name, t.gone_commit]), [['something else', gone]])
  const list = await ok(pa.get(BASE + '/tests'))
  assert.equal(list.list.commit, gone)
  assert.deepEqual(list.groups[0].suites.map(s => [s.id, s.files, s.tests]), [['shared', 1, 1]])
})

test('what went in the last 30 days still has a way in: the suite lists a gone file, search finds a gone test, a removed suite opens', async () => {
  const pa = as(PLATFORM, null)
  const shared = await ok(pa.get(BASE + '/tests/shared'))
  assert.deepEqual(shared.files.map(f => f.file), ['shared/test/money.test.mjs'])
  assert.deepEqual(shared.gone_files.map(f => [f.file, f.rows, f.gone_commit]), [['shared/test/other.test.mjs', 1, shared.list.commit]])
  const found = await ok(pa.get(BASE + '/tests/search?q=' + encodeURIComponent('something else')))
  assert.deepEqual(found.results.map(r => [r.file, r.name, !!r.gone_at]), [['shared/test/other.test.mjs', 'something else', true]])
  const listedFirst = await ok(pa.get(BASE + '/tests/search?q=test'))
  assert.ok(listedFirst.results.findIndex(r => r.gone_at) > listedFirst.results.findLastIndex(r => !r.gone_at), 'listed ones come before gone ones')

  // The evaluation is taken out of the registry: its rows go, and it still opens.
  const reg = structuredClone(REGISTRY)
  reg.suites = reg.suites.filter(x => x.id !== 'eval')
  const out = commit({ 'scripts/testing/suites.json': reg })
  assert.equal((await refreshTestList({ root: dir })).listed, out)
  const list = await ok(pa.get(BASE + '/tests'))
  assert.ok(!list.groups.some(g => g.suites.some(x => x.id === 'eval')))
  const removed = await ok(pa.get(BASE + '/tests/eval'))
  assert.equal(removed.suite.removed, true)
  assert.deepEqual(removed.files, [])
  assert.deepEqual(removed.gone_files.map(f => [f.file, f.gone_commit]), [['api/eval/run.mjs', out]])
  const file = await ok(pa.get(BASE + '/tests/eval/file?path=' + encodeURIComponent('api/eval/run.mjs')))
  assert.deepEqual(file.tests, [])
  assert.deepEqual(file.gone.map(t => [t.name, t.gone_commit]), [['Pepper evaluation', out]])
})

test('a commit the lister failed on: the header says so, and when it is tried again', async () => {
  const pa = as(PLATFORM, null)
  await sql`UPDATE test_list SET tried_sha = ${'f'.repeat(40)}, tried_at = now() - interval '2 minutes', error = 'the lister broke' WHERE id = 1`
  const r = await ok(pa.get(BASE + '/tests'))
  assert.equal(r.list.error.commit, 'f'.repeat(40))
  assert.equal(r.list.error.text, 'the lister broke')
  assert.equal(new Date(r.list.error.retry_at) - new Date(r.list.error.at), 10 * 60_000, 'ten minutes after the failed try')
})

test('before the job has made a list the page says so', async () => {
  await resetAndSeed()
  const r = await ok(as(PLATFORM, null).get(BASE + '/tests'))
  assert.equal(r.list.commit, null)
  assert.deepEqual(r.groups, [])
  assert.equal((await as(PLATFORM, null).get(BASE + '/tests/shared')).status, 404)
})
