// Manual checks' changes since the last run, and the 13-month sweep
// (services/testingManual.js): counted on a small git repository made in the
// system's temp folder, with merges on main that touch a check's areas and
// merges that don't; a check never run, a commit the history doesn't have,
// an app version, a listed commit it doesn't have, a shallow clone, no git
// history and no git at all; then the job's refresh against that repository,
// and the sweep of runs over 13 months old, claimed once across two ticks.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { closeApp, sql } from './support/app.mjs'
import { resetAndSeed } from './support/seed.mjs'
import { refreshTestList } from '../src/services/testingList.js'
import { changesSince, refreshManualDue, sweepManualRuns, manualOverview, dueOf } from '../src/services/testingManual.js'
import { putBuffer, newRecordKey } from '../src/services/privateStore.js'
import { env } from '../src/config/env.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const AREAS = {
  templates: [], shared: [],
  areas: { hub: { paths: ['hub/**'] }, till: { paths: ['pos/**'] }, money: { paths: ['shared/money.js'] }, docs: { paths: ['docs/**'] } },
}
const check = (id, over) => ({
  id, name: id, group: 'manual', kind: 'manual', status: 'ready', file: 'hub/a.js', needs: [], runs: { where: 'by-hand' },
  proves: 'Something a person sees.', steps: ['Do the thing.'], evidence: 'A photo.', areas: [], ...over,
})
const REGISTRY = {
  groups: [{ id: 'manual', name: 'Manual checks', counts: 'suites' }],
  automated: [], tags: [],
  suites: [
    check('hub-check', { areas: ['hub'] }),
    check('office-check', { paths: ['office/**'] }),
    check('docs-check', { notCounted: 'A person reads the docs when they change.' }),
  ],
}
const manualRoot = () => path.join(path.resolve(env.PRIVATE_DIR), 'testing', 'manual')

let dir, shallow, plain, c0, m1, m2, m3, m4, d5
const git = (cwd, date, ...args) => execFileSync('git', [
  '-c', 'user.name=Due test', '-c', 'user.email=due@example.invalid', '-c', 'commit.gpgsign=false', ...args,
], { cwd, encoding: 'utf8', env: { ...process.env, ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) } })
function write(files) {
  for (const [f, text] of Object.entries(files)) {
    const p = path.join(dir, f)
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, typeof text === 'string' ? text : JSON.stringify(text, null, 1))
  }
}
const head = () => git(dir, null, 'rev-parse', 'HEAD').trim()
/** A branch with one commit, merged into main with --no-ff (a pull request's merge); a message of two paragraphs is GitHub's. */
function merge(branch, files, subject, date) {
  git(dir, date, 'checkout', '-q', '-b', branch)
  write(files)
  git(dir, date, 'add', '-A')
  git(dir, date, 'commit', '-q', '-m', 'work on ' + branch)
  git(dir, date, 'checkout', '-q', 'main')
  git(dir, date, 'merge', '-q', '--no-ff', ...[subject].flat().flatMap(m => ['-m', m]), branch)
  return head()
}
const run = (tested, recorded_at, tested_kind = 'commit') => ({ id: 1, tested_kind, tested, recorded_at })

before(async () => {
  await resetAndSeed()
  fs.rmSync(manualRoot(), { recursive: true, force: true })
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manual-due-'))
  git(dir, null, 'init', '-q', '-b', 'main')
  write({
    'scripts/check-areas.mjs': fs.readFileSync(path.join(REPO, 'scripts/check-areas.mjs'), 'utf8'),
    'scripts/testing/suites.json': REGISTRY,
    'areas.json': AREAS,
    'hub/a.js': '// the hub\n', 'pos/b.js': '// the till\n', 'docs/x.md': '# Docs\n', 'office/app.js': '// the office\n', 'shared/money.js': '// money\n',
  })
  git(dir, '2026-01-01T10:00:00Z', 'add', '-A')
  git(dir, '2026-01-01T10:00:00Z', 'commit', '-q', '-m', 'The start')
  c0 = head()
  m1 = merge('hub-fix', { 'hub/a.js': '// the hub, fixed\n' }, ['Merge pull request #1 from someone/hub-fix', 'Hub: printer fix'], '2026-02-01T10:00:00Z')
  m2 = merge('docs', { 'docs/x.md': '# Docs, again\n' }, 'Docs: words (#2)', '2026-03-01T10:00:00Z')
  m3 = merge('till', { 'pos/b.js': '// the till, again\n' }, 'Till: a button (#3)', '2026-04-01T10:00:00Z')
  m4 = merge('office', { 'office/app.js': '// the office, again\n' }, 'Office: sign-in (#4)', '2026-05-01T10:00:00Z')
  // A commit straight on main (no merge) that touches the hub: on the first-parent line too.
  write({ 'hub/a.js': '// the hub, by hand\n' })
  git(dir, '2026-06-01T10:00:00Z', 'commit', '-q', '-am', 'Hub: straight on main')
  d5 = head()

  shallow = fs.mkdtempSync(path.join(os.tmpdir(), 'manual-due-shallow-'))
  execFileSync('git', ['clone', '-q', '--depth', '3', 'file://' + dir, shallow], { encoding: 'utf8' })
  plain = fs.mkdtempSync(path.join(os.tmpdir(), 'manual-due-plain-'))
})
after(async () => {
  for (const d of [dir, shallow, plain]) if (d) fs.rmSync(d, { recursive: true, force: true })
  fs.rmSync(manualRoot(), { recursive: true, force: true })
  await closeApp()
})

test('merges on main since the run\'s commit that touch the check\'s areas are counted, with their subjects; others are not', async () => {
  const hub = await changesSince({ root: dir, head: d5, run: run(c0, '2026-01-01T12:00:00Z'), check: { areas: ['hub'] } })
  assert.equal(hub.state, 'counted')
  assert.equal(hub.changes, 2, 'the hub merge and the commit straight on main')
  assert.deepEqual(hub.merges.map(m => [m.sha, m.subject]), [[d5, 'Hub: straight on main'], [m1, 'Hub: printer fix (#1)']])
  assert.equal(hub.merges[1].date, '2026-02-01T10:00:00+00:00')
  assert.equal(hub.since_sha, c0)
  assert.deepEqual([hub.by_date, hub.at_least, hub.note], [false, false, null])

  const both = await changesSince({ root: dir, head: d5, run: run(c0, '2026-01-01T12:00:00Z'), check: { areas: ['hub', 'till'] } })
  assert.equal(both.changes, 3)
  const money = await changesSince({ root: dir, head: d5, run: run(c0, '2026-01-01T12:00:00Z'), check: { areas: ['money'] } })
  assert.deepEqual([money.state, money.changes, money.merges], ['counted', 0, []])
  // A path glob counts on its own, for files no area claims.
  const office = await changesSince({ root: dir, head: d5, run: run(c0, '2026-01-01T12:00:00Z'), check: { paths: ['office/**'] } })
  assert.deepEqual(office.merges.map(m => m.subject), ['Office: sign-in (#4)'])
  // Since a later commit: only what came after it; a short sha is found too.
  const later = await changesSince({ root: dir, head: d5, run: run(m3.slice(0, 9), '2026-04-02T00:00:00Z'), check: { areas: ['hub', 'till'] } })
  assert.deepEqual([later.changes, later.since_sha], [1, m3])
  const none = await changesSince({ root: dir, head: m4, run: run(m4, '2026-05-02T00:00:00Z'), check: { areas: ['hub'] } })
  assert.equal(none.changes, 0)
  // As the page shows it.
  assert.equal(dueOf({ ...both, head_sha: 'h', basis: 'b' }, 'h', 'b').headline, '3 changes since last run')
  assert.equal(dueOf({ ...later, head_sha: 'h', basis: 'b' }, 'h', 'b').headline, '1 change since last run')
  assert.equal(dueOf({ ...none, head_sha: 'h', basis: 'b' }, 'h', 'b').headline, 'No changes since last run')
  assert.equal(dueOf({ ...none, head_sha: 'h', basis: 'b' }, 'other', 'b').stale, true)
})

test('never run, no areas, an unknown commit or an app version (by date), an unknown listed commit', async () => {
  assert.deepEqual(await changesSince({ root: dir, head: d5, run: null, check: { areas: ['hub'] } }), { state: 'never' })
  assert.deepEqual(await changesSince({ root: dir, head: d5, run: run(c0, '2026-01-01T12:00:00Z'), check: { areas: [], notCounted: 'Why not.' } }),
    { state: 'no_areas', note: 'Why not.' })

  // A commit this history doesn't have: from the run's date (after the till merge: the office and hub-on-main commits).
  const unknown = await changesSince({ root: dir, head: d5, run: run('0123456789abcdef0123456789abcdef01234567', '2026-04-15T09:00:00Z'), check: { areas: ['hub', 'till'] } })
  assert.equal(unknown.state, 'counted')
  assert.deepEqual([unknown.changes, unknown.by_date, unknown.since_sha, unknown.since_at], [1, true, null, '2026-04-15T09:00:00.000Z'])
  assert.match(unknown.note, /0123456789ab, is not in the server's git history: counted from the run's date, 15 Apr 2026/)
  // Words that aren't a commit are never handed to git.
  const odd = await changesSince({ root: dir, head: d5, run: run('--output=/tmp/x', '2026-04-15T09:00:00Z'), check: { areas: ['hub'] } })
  assert.equal(odd.by_date, true)

  const app = await changesSince({ root: dir, head: d5, run: run('1.4.0', '2026-01-15T09:00:00Z', 'app'), check: { areas: ['hub'] } })
  assert.deepEqual([app.changes, app.by_date], [2, true])
  assert.match(app.note, /an app version: counted from its date, 15 Jan 2026/)
  const hub = await changesSince({ root: dir, head: d5, run: run('hub 2.1', '2026-05-15T09:00:00Z', 'hub'), check: { areas: ['hub'] } })
  assert.deepEqual([hub.changes, hub.merges[0].sha], [1, d5])
  assert.match(hub.note, /a hub version/)

  const gone = await changesSince({ root: dir, head: 'f'.repeat(40), run: run(c0, '2026-01-01T12:00:00Z'), check: { areas: ['hub'] } })
  assert.equal(gone.state, 'unknown_head')
  assert.match(gone.note, /ffffff, is not in the server's git history/)
})

test('a shallow history counts what it has and says there may be more; no history and no git say so', async () => {
  // The clone has the last three commits: the run's commit isn't there, so by date, at least.
  const cut = await changesSince({ root: shallow, head: d5, run: run(c0, '2026-01-01T12:00:00Z'), check: { areas: ['hub', 'till'] } })
  assert.equal(cut.state, 'counted')
  assert.equal(cut.at_least, true)
  assert.equal(cut.by_date, true)
  assert.ok(cut.changes >= 1 && cut.changes <= 3)
  assert.match(cut.note, /cut short \(a shallow clone\), so there may be more/)
  assert.match(dueOf({ ...cut, head_sha: 'h', basis: 'b' }, 'h', 'b').headline, /^At least \d changes? since last run$/)

  const noHistory = await changesSince({ root: plain, head: d5, run: run(c0, '2026-01-01T12:00:00Z'), check: { areas: ['hub'] } })
  assert.equal(noHistory.state, 'no_git')

  // No git program at all: PATH with nothing on it, for this one call.
  const was = process.env.PATH
  process.env.PATH = plain
  let noGit
  try {
    noGit = await changesSince({ root: dir, head: d5, run: run(c0, '2026-01-01T12:00:00Z'), check: { areas: ['hub'] } })
  } finally {
    process.env.PATH = was
  }
  assert.equal(noGit.state, 'no_git')
  assert.equal(dueOf({ ...noGit, head_sha: 'h', basis: 'b' }, 'h', 'b').headline, 'Not counted: the server has no git history to read')
})

test('the job counts each check once per listed commit and last run, under the list\'s lease, and again when either moves', async () => {
  assert.equal((await refreshTestList({ root: dir })).listed, d5)
  const first = await refreshManualDue({ root: dir })
  assert.deepEqual(first, { counted: 3 })
  assert.deepEqual(await refreshManualDue({ root: dir }), { skipped: 'up to date' })
  let o = await manualOverview('someone')
  const due = id => o.checks.find(c => c.id === id).due
  assert.deepEqual([due('hub-check').state, due('office-check').state, due('docs-check').state], ['never', 'never', 'no_areas'])
  assert.equal(due('docs-check').note, 'A person reads the docs when they change.')

  // A run recorded at the start: the hub check is stale until counted, then 2 changes.
  await sql`INSERT INTO test_manual_runs (check_id, result, tested_kind, tested, recorded_by_sub, recorded_by)
            VALUES ('hub-check', 'passed', 'commit', ${c0}, 'someone', 'someone@example.invalid')`
  o = await manualOverview('someone')
  assert.equal(due('hub-check').stale, true)
  // Another process holding the list's lease: the job waits for the next tick.
  await sql`UPDATE test_list SET lease_by = 'another', lease_until = now() + interval '1 minute' WHERE id = 1`
  assert.deepEqual(await refreshManualDue({ root: dir }), { skipped: 'another process holds the list' })
  await sql`UPDATE test_list SET lease_by = NULL, lease_until = NULL WHERE id = 1`
  assert.deepEqual(await refreshManualDue({ root: dir }), { counted: 1 })
  o = await manualOverview('someone')
  assert.deepEqual([due('hub-check').headline, due('hub-check').stale], ['2 changes since last run', false])
  assert.deepEqual(due('hub-check').merges.map(m => m.subject), ['Hub: straight on main', 'Hub: printer fix (#1)'])
  const [lease] = await sql`SELECT lease_by FROM test_list WHERE id = 1`
  assert.equal(lease.lease_by, null, 'the lease is given back')

  // A save counts its own check at once (no lease needed).
  await sql`INSERT INTO test_manual_runs (check_id, result, tested_kind, tested, recorded_by_sub)
            VALUES ('office-check', 'failed', 'commit', ${m3}, 'someone')`
  assert.deepEqual(await refreshManualDue({ root: dir, only: 'office-check' }), { counted: 1 })
  o = await manualOverview('someone')
  assert.equal(due('office-check').headline, '1 change since last run')

  // A check taken out of the registry: its count goes; its runs still show.
  await sql`UPDATE test_list SET suites = (SELECT jsonb_agg(s) FROM jsonb_array_elements(suites) s WHERE s->>'id' <> 'office-check') WHERE id = 1`
  await refreshManualDue({ root: dir })
  assert.equal((await sql`SELECT count(*)::int AS n FROM test_manual_due WHERE check_id = 'office-check'`)[0].n, 0)
  o = await manualOverview('someone')
  const removed = o.checks.find(c => c.id === 'office-check')
  assert.equal(removed.removed, true)
  assert.equal(removed.runs.length, 1)
  assert.equal(removed.due.headline, 'No longer in the registry')

  // An error in one count is kept in words, never thrown at the job.
  await sql`UPDATE test_list SET commit_sha = ${m4} WHERE id = 1`
  fs.renameSync(path.join(dir, 'scripts', 'check-areas.mjs'), path.join(dir, 'scripts', 'check-areas.gone'))
  try {
    assert.deepEqual(await refreshManualDue({ root: dir }), { counted: 2 })
  } finally {
    fs.renameSync(path.join(dir, 'scripts', 'check-areas.gone'), path.join(dir, 'scripts', 'check-areas.mjs'))
  }
  o = await manualOverview('someone')
  assert.equal(due('hub-check').state, 'error')
  assert.equal(due('hub-check').headline, 'Not counted')
})

test('runs over 13 months old and their files are removed once a day, claimed once across two ticks; stray folders too', async () => {
  await sql`DELETE FROM test_manual_runs`
  await sql`UPDATE test_list SET manual_swept_on = NULL WHERE id = 1`
  const now = new Date('2027-03-10T04:00:00Z')
  const add = async (recordedAt) => {
    const [r] = await sql`INSERT INTO test_manual_runs (check_id, result, tested_kind, tested, recorded_by_sub, recorded_at)
                          VALUES ('hub-check', 'passed', 'app', '1.0', 'someone', ${recordedAt}) RETURNING id`
    const id = Number(r.id)
    await putBuffer(newRecordKey('testing', 'manual', id, 'txt'), Buffer.from('made up for the test\n'))
    return id
  }
  const old = await add('2026-02-09T23:00:00Z')      // 13 months and a bit before
  const young = await add('2026-02-10T05:00:00Z')    // just under 13 months
  // A folder no run points at (a save that failed half way), over a day old; and one made a moment ago.
  await putBuffer(newRecordKey('testing', 'manual', 999001, 'txt'), Buffer.from('stray\n'))
  const day = new Date(now.getTime() - 2 * 86400_000)
  fs.utimesSync(path.join(manualRoot(), '999001'), day, day)
  await putBuffer(newRecordKey('testing', 'manual', 999002, 'txt'), Buffer.from('in progress\n'))
  fs.utimesSync(path.join(manualRoot(), '999002'), now, now)

  const [a, b] = await Promise.all([sweepManualRuns({ now }), sweepManualRuns({ now })])
  const done = [a, b].find(x => !x.skipped)
  assert.deepEqual([a, b].filter(x => x.skipped), [{ skipped: 'swept today' }], 'one of two ticks claims the day')
  assert.deepEqual(done, { removed: 1, folders: 1 })
  assert.deepEqual((await sql`SELECT id FROM test_manual_runs ORDER BY id`).map(r => Number(r.id)), [young])
  assert.deepEqual(fs.readdirSync(manualRoot()).sort(), [String(young), '999002'].sort())
  assert.ok(!fs.existsSync(path.join(manualRoot(), String(old))))
  assert.deepEqual(await sweepManualRuns({ now }), { skipped: 'swept today' })
  // The next day: the other run has passed 13 months now, and the folder made a moment ago is a day old.
  const next = await sweepManualRuns({ now: new Date('2027-03-11T04:00:00Z') })
  assert.deepEqual(next, { removed: 1, folders: 1 })
  assert.deepEqual(fs.readdirSync(manualRoot()), [])
  assert.equal((await sql`SELECT count(*)::int AS n FROM test_manual_runs`)[0].n, 0)
})
