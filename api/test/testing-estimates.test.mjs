// The Testing page's Estimates tab (docs/TESTING.md, migration 431):
// services/testingEstimates.js makes test_estimates from a checkout's estimate
// files, with each pull request's merge and size from its git history, once a
// commit and by one process at a time; GET /estimates adds when the pull
// request opened and its rounds of checks from the recorded runs. A small git
// repository in the system's temp folder stands in for the checkout.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { as, ok, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A, PLATFORM } from './support/seed.mjs'
import { refreshEstimates } from '../src/services/testingEstimates.js'

const URL = '/api/platform/testing/estimates'
let ids
let dir
let clock = Date.parse('2026-12-28T09:00:00Z')
function git(...args) {
  const at = new Date(clock).toISOString()
  return execFileSync('git', ['-c', 'user.name=Job test', '-c', 'user.email=job@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } })
}
const estimate = (over = {}, title = 'A thing') => '---\n' + Object.entries({
  estimate: '40 to 60 min', started: '2026-12-28T09:00Z', built: '2026-12-28T09:25Z', model: 'a-model-1', effort: 'high', ...over,
}).map(([k, v]) => k + ': ' + v).join('\n') + '\n---\n# ' + title + '\n\nNotes.\n'

/** Files on a branch of their own, merged as GitHub merges pull request `pr`, `min` minutes later. Gives the branch's commit. */
function pull(pr, files, min = 60) {
  git('checkout', '-q', '-b', 'work-' + pr)
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), text)
  }
  git('add', '-A')
  git('commit', '-q', '-m', 'work')
  const sha = git('rev-parse', 'HEAD').trim()
  clock += min * 60_000
  git('checkout', '-q', 'main')
  git('merge', '-q', '--no-ff', '-m', 'Merge pull request #' + pr + ' from someone/work-' + pr, 'work-' + pr)
  return sha
}
const read = async () => ok(as(PLATFORM, null).get(URL), 'estimates')
const E = 'docs/claude/estimates/'

before(async () => {
  ids = await resetAndSeed()
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'estimates-job-'))
  git('init', '-q', '-b', 'main')
  fs.mkdirSync(path.join(dir, 'docs/claude/areas'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'docs/claude/areas/hs.md'), '# H&S\n')
  fs.mkdirSync(path.join(dir, E), { recursive: true })
  fs.writeFileSync(path.join(dir, E, 'README.md'), 'How\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'start')
})
after(async () => {
  fs.rmSync(dir, { recursive: true, force: true })
  await closeApp()
})

test('before the first read the page is empty and says so', async () => {
  const r = await read()
  assert.deepEqual([r.commit, r.read_at, r.error, r.rows], [null, null, null, []])
  assert.equal(r.watch.key_saved, false)
})

let sha7
test('a deploy fills the table from the files and the git history', async () => {
  sha7 = pull(7, { [E + '2026-12-28-hs-fridge.md']: estimate({ findings: '3', 'review rounds': '1' }, 'Fridge checks'), 'a.txt': 'one\ntwo\n' })
  const r = await refreshEstimates({ root: dir })
  assert.equal(r.rows, 1)
  const page = await read()
  assert.equal(page.commit, r.made)
  const [row] = page.rows
  assert.deepEqual(
    [row.name, row.day, row.area, row.title, row.estimate, row.buildMin, row.model, row.reviewRounds, row.findings, row.problems],
    ['2026-12-28-hs-fridge.md', '2026-12-28', 'hs', 'Fridge checks', { from: 40, to: 60 }, 25, 'a-model-1', 1, 3, []])
  assert.deepEqual([row.pr, row.mergedAt, row.files, row.added, row.removed], [7, '2026-12-28T10:00:00.000Z', 2, 14, 0])
  assert.ok(row.prUrl.endsWith('/pull/7') && row.fileUrl.endsWith('/' + r.made + '/docs/claude/estimates/2026-12-28-hs-fridge.md'))
  assert.deepEqual([row.toMergeMin, row.rounds], [null, null], 'no run recorded, so not known')
  assert.deepEqual(await refreshEstimates({ root: dir }), { skipped: 'made' })
})

test('the opening and the rounds come from the runs recorded for the pull request', async () => {
  const run = (id, sha, at, over = {}) => sql`
    INSERT INTO test_runs ${sql({ tool: 'ci', workflow: 'ci.yml', gh_run_id: id, sha, pr_number: 7, status: 'passed', trigger: 'pull_request', created_at: at, ...over })}`
  await run(1, 'a'.repeat(40), '2026-12-28T09:20:00Z')
  await run(2, sha7, '2026-12-28T09:40:00Z')
  await run(3, sha7, '2026-12-28T09:45:00Z')                                   // the same commit again
  await run(4, 'b'.repeat(40), '2026-12-28T08:00:00Z', { fork: true })
  await run(5, 'c'.repeat(40), '2026-12-28T08:00:00Z', { tool: 'office-app' })
  const [row] = (await read()).rows
  assert.deepEqual([row.toMergeMin, row.rounds], [40, 2])
})

test('a file put right later keeps the pull request that brought it, and one that goes leaves the page', async () => {
  pull(8, { [E + '2026-12-28-hs-fridge.md']: estimate({}, 'Fridge checks, again'), [E + '2026-12-28-hs-open.md']: estimate({ built: '', estimate: 'soon' }, 'Still open') })
  await refreshEstimates({ root: dir })
  let rows = (await read()).rows
  assert.deepEqual(rows.map(r => [r.name, r.pr, r.title]).sort(), [['2026-12-28-hs-fridge.md', 7, 'Fridge checks, again'], ['2026-12-28-hs-open.md', 8, 'Still open']])
  const open = rows.find(r => r.pr === 8)
  assert.equal(open.buildMin, null)
  assert.match(open.problems.join(), /estimate: "soon" should be/)
  git('rm', '-q', E + '2026-12-28-hs-open.md')
  git('commit', '-q', '-m', 'gone')
  await refreshEstimates({ root: dir })
  rows = (await read()).rows
  assert.deepEqual(rows.map(r => r.pr), [7])
})

test('a read that fails keeps the rows, says why and is tried again later; a held lease waits', async () => {
  pull(9, { 'b.txt': 'x\n' })
  await sql`UPDATE test_list SET lease_by = 'another', lease_until = now() + interval '1 minute' WHERE id = 1`
  assert.deepEqual(await refreshEstimates({ root: dir }), { skipped: 'another process holds the list' })
  await sql`UPDATE test_list SET lease_by = NULL, lease_until = NULL WHERE id = 1`
  const broke = async () => { throw new Error('git is not there') }
  assert.deepEqual(await refreshEstimates({ root: dir, read: broke }), { error: 'git is not there' })
  const page = await read()
  assert.equal(page.error, 'git is not there')
  assert.equal(page.rows.length, 1)
  assert.deepEqual(await refreshEstimates({ root: dir }), { skipped: 'failed a moment ago' })
  await sql`UPDATE test_list SET estimates_failed_at = now() - interval '11 minutes' WHERE id = 1`
  assert.equal((await refreshEstimates({ root: dir })).rows, 1)
  assert.equal((await read()).error, null)
  const [{ lease_by }] = await sql`SELECT lease_by FROM test_list WHERE id = 1`
  assert.equal(lease_by, null)
})

test('platform admins only', async () => {
  assert.equal((await as(A.owner, ids.a).get(URL)).status, 403)
})
