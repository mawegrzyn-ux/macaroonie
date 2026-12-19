// The Tests list's job (services/testingList.js refreshTestList(), run by
// jobs/test-runs.js): a new checked-out commit rebuilds test_cases, a test
// gone from the code gets gone_at and goes after 30 days, and one process at
// a time makes the list under the lease in test_list. Each test makes a
// small git repository in the system's temp folder for the job to list.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { closeApp, sql } from './support/app.mjs'
import { resetAndSeed } from './support/seed.mjs'
import { refreshTestList, listAt, checkedOut } from '../src/services/testingList.js'

const REGISTRY = {
  groups: [{ id: 'unit', name: 'Unit tests', counts: 'tests' }, { id: 'api', name: 'API tests', counts: 'tests' }],
  automated: ['unit', 'api'],
  tags: [{ tag: 'near midnight', calls: ['sellTwoDays'] }],
  suites: [
    { id: 'shared', name: 'Shared rules', group: 'unit', kind: 'node', globs: ['shared/test/*.test.mjs'], needs: [] },
    { id: 'api', name: 'API tests', group: 'api', kind: 'node', globs: ['api/test/*.test.mjs'], needs: ['postgres-redis'],
      wipes: { database: 'its own' }, parts: { total: 4, alone: [] } },
  ],
}

let dir
const git = (...args) => execFileSync('git', ['-c', 'user.name=Job test', '-c', 'user.email=job@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' })
function commit(files, message) {
  for (const [f, text] of Object.entries(files)) {
    const p = path.join(dir, f)
    if (text === null) { fs.rmSync(p); continue }
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, typeof text === 'string' ? text : JSON.stringify(text))
  }
  git('add', '-A')
  git('commit', '-q', '-m', message)
  return git('rev-parse', 'HEAD').trim()
}
const listRow = async () => (await sql`SELECT * FROM test_list WHERE id = 1`)[0]
const cases = async () => sql`SELECT suite, file, name, kind, made, wipes, tags, first_commit, seen_commit, gone_at, gone_commit FROM test_cases ORDER BY file, name`

before(async () => {
  await resetAndSeed()
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tests-list-job-'))
  git('init', '-q', '-b', 'main')
})
after(async () => {
  fs.rmSync(dir, { recursive: true, force: true })
  await closeApp()
})

let first
test('a new commit makes the list; the same commit does nothing', async () => {
  first = commit({
    'scripts/testing/suites.json': REGISTRY,
    'shared/test/money.test.mjs': "test('adds pence', () => {})\nfor (const x of [1, 2, 3]) test(`rounds ${x}`, () => {})\n",
    'api/test/a-thing.test.mjs': "before(async () => { await resetAndSeed() })\ntest('a', () => { sellTwoDays() })\ntest('b', () => {})\n",
  }, 'one')
  assert.deepEqual(checkedOut(dir), { commit: first, branch: 'main' })
  const r = await refreshTestList({ root: dir })
  assert.deepEqual(r, { listed: first, rows: 4 })
  const rows = await cases()
  assert.deepEqual(rows.map(x => [x.file, x.name, x.kind, x.made]), [
    ['api/test/a-thing.test.mjs', 'a', 'test', null],
    ['api/test/a-thing.test.mjs', 'b', 'test', null],
    ['shared/test/money.test.mjs', 'adds pence', 'test', null],
    ['shared/test/money.test.mjs', 'rounds ${x}', 'loop', 3],
  ])
  assert.ok(rows.filter(x => x.file.startsWith('api/')).every(x => x.wipes && x.tags.includes('near midnight')))
  assert.ok(rows.every(x => x.first_commit === first && x.seen_commit === first && !x.gone_at))
  const l = await listRow()
  assert.equal(l.commit_sha, first)
  assert.equal(l.branch, 'main')
  assert.equal(l.totals.automated.tests, 6, '1 + 3 made in a loop + 2')
  assert.equal(l.lease_until, null, 'the lease is given back')
  assert.deepEqual(await refreshTestList({ root: dir }), { skipped: 'listed' })
})

test('a changed commit rebuilds the rows: a renamed test is new, the old one is gone, and goes after 30 days', async () => {
  const second = commit({ 'api/test/a-thing.test.mjs': "before(async () => { await resetAndSeed() })\ntest('a', () => {})\ntest('b again', () => {})\n" }, 'two')
  assert.deepEqual(await refreshTestList({ root: dir }), { listed: second, rows: 4 })
  const rows = await cases()
  const row = name => rows.find(x => x.name === name)
  assert.ok(row('b').gone_at, 'b is gone')
  assert.equal(row('b').gone_commit, second)
  assert.equal(row('b again').first_commit, second)
  assert.equal(row('a').first_commit, first, 'a test kept keeps when it was first seen')
  assert.equal(row('a').seen_commit, second)
  assert.deepEqual(row('a').tags, [], 'the file no longer calls the clock helper')

  await sql`UPDATE test_cases SET gone_at = now() - interval '31 days' WHERE name = 'b'`
  const third = commit({ 'shared/test/money.test.mjs': "test('adds pence', () => {})\n" }, 'three')
  assert.deepEqual(await refreshTestList({ root: dir }), { listed: third, rows: 3 })
  const now = await cases()
  assert.ok(!now.some(x => x.name === 'b'), 'gone over 30 days: removed')
  assert.ok(now.find(x => x.name === 'rounds ${x}').gone_at, 'the loop went in this commit')
  assert.equal((await listRow()).totals.automated.tests, 3)

  // A test that comes back is listed again.
  const fourth = commit({ 'shared/test/money.test.mjs': "test('adds pence', () => {})\nfor (const x of [1, 2]) test(`rounds ${x}`, () => {})\n" }, 'four')
  await refreshTestList({ root: dir })
  const back = (await cases()).find(x => x.name === 'rounds ${x}')
  assert.equal(back.gone_at, null)
  assert.equal(back.made, 2)
  assert.equal(back.seen_commit, fourth)
})

test('one process at a time: a held lease waits, one past its time is free, two at once make it once', async () => {
  const before = (await listRow()).commit_sha
  const fifth = commit({ 'shared/test/new.test.mjs': "test('n', () => {})\n" }, 'five')
  await sql`UPDATE test_list SET lease_until = now() + interval '5 minutes', lease_by = 'another process' WHERE id = 1`
  assert.deepEqual(await refreshTestList({ root: dir }), { skipped: 'another process is making it' })
  assert.equal((await listRow()).commit_sha, before, 'the list waits')
  assert.equal((await listRow()).lease_by, 'another process', 'and the lease is left alone')

  await sql`UPDATE test_list SET lease_until = now() - interval '1 second' WHERE id = 1`
  assert.deepEqual(await refreshTestList({ root: dir }), { listed: fifth, rows: 5 })

  const sixth = commit({ 'shared/test/new.test.mjs': "test('n', () => {})\ntest('m', () => {})\n" }, 'six')
  let lists = 0
  const slow = async (root, c) => { lists++; await new Promise(r => setTimeout(r, 300)); return listAt(root, c) }
  const results = await Promise.all([refreshTestList({ root: dir, list: slow }), refreshTestList({ root: dir, list: slow }), refreshTestList({ root: dir, list: slow })])
  assert.equal(lists, 1, 'the lister ran once')
  assert.equal(results.filter(r => r.listed === sixth).length, 1)
  assert.ok(results.filter(r => !r.listed).every(r => r.skipped === 'another process is making it'))
  assert.equal((await listRow()).commit_sha, sixth)
})

test('a lister that fails is kept with its error, the list stays, and the commit is tried again later', async () => {
  const listed = (await listRow()).commit_sha
  const seventh = commit({ 'shared/test/new.test.mjs': "test('n', () => {})\n" }, 'seven')
  const r = await refreshTestList({ root: dir, list: async () => { throw new Error('the lister broke') } })
  assert.deepEqual(r, { error: 'the lister broke' })
  let l = await listRow()
  assert.equal(l.commit_sha, listed, 'the last good list stays')
  assert.equal(l.tried_sha, seventh)
  assert.equal(l.error, 'the lister broke')
  assert.equal(l.lease_until, null)
  assert.deepEqual(await refreshTestList({ root: dir }), { skipped: 'failed a moment ago' })
  await sql`UPDATE test_list SET tried_at = now() - interval '11 minutes' WHERE id = 1`
  assert.deepEqual(await refreshTestList({ root: dir }), { listed: seventh, rows: 5 })
  l = await listRow()
  assert.equal(l.error, null)
})

test('a row the lister names twice is written once, the first standing, with how many tests each row counts', async () => {
  const eighth = commit({ 'shared/test/new.test.mjs': "test('n', () => {})\ntest('o', () => {})\n" }, 'eight')
  const twice = async (root, c) => {
    const doc = await listAt(root, c)
    const f = doc.files.find(x => x.file === 'shared/test/new.test.mjs')
    doc.files.push({ ...f, tests: f.tests.map(t => ({ ...t, line: 99 })) })
    return doc
  }
  assert.deepEqual(await refreshTestList({ root: dir, list: twice }), { listed: eighth, rows: 6 })
  assert.deepEqual((await sql`SELECT name, line, counts FROM test_cases WHERE file = 'shared/test/new.test.mjs' AND gone_at IS NULL ORDER BY name`)
    .map(r => [r.name, r.line, r.counts]), [['n', 1, 1], ['o', 2, 1]])
  assert.deepEqual((await sql`SELECT made, counts FROM test_cases WHERE name = ${'rounds ${x}'}`).map(r => [r.made, r.counts]), [[2, 2]])
  assert.equal((await listRow()).error, null)
})

test('no git checkout: nothing to do', async () => {
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'tests-list-none-'))
  try {
    assert.deepEqual(checkedOut(bare), { commit: null, branch: null })
    assert.deepEqual(await refreshTestList({ root: bare }), { skipped: 'no checkout' })
  } finally { fs.rmSync(bare, { recursive: true, force: true }) }
})

test('the checkout the API runs from is read, a worktree too', () => {
  const here = checkedOut()
  assert.match(here.commit || '', /^[0-9a-f]{40}$/)
  assert.equal(here.commit, execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim())
})
