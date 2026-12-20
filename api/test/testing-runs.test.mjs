// The test-runs job's GitHub side (services/testingRuns.js pollRuns(), wave 1
// of docs/TESTING.md): runs recorded and followed from a local stand-in for
// GitHub (scripts/testing/github-standin.mjs), never the real one. Covers a
// run recorded and followed to the end, progress, stuck, a fork's run
// counted only, the log redirect followed without the key, the 5 MB tail, a
// bad result line, the mail on a change sent once, the workflow switched off,
// the key's expiry, the rate limit and the 13 months kept; then the review
// round: a result tried again while its log is not stored yet, a run GitHub
// no longer has, no stuck runs on a failed read, a stuck pull request run,
// GitHub's /repositories/<id>/ next links, the lease renewed and lost, a key
// saved during a cycle, and the state claimed with each run.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { startGitHubStandin, makeRun, makeJob, STANDIN_KEY, setClockRun } from '../../scripts/testing/github-standin.mjs'

const gh = await startGitHubStandin()
process.env.GITHUB_API_URL = gh.url
process.env.SENDGRID_API_KEY ||= 'SG.testing-runs'
const { closeApp, sql } = await import('./support/app.mjs')
const { resetAndSeed } = await import('./support/seed.mjs')
const { pollRuns, KEEP_MONTHS, READ_TRIES, mailDay } = await import('../src/services/testingRuns.js')
const { saveGithubKey, removeGithubKey } = await import('../src/services/testingKey.js')

const MIN = 60_000
const BUILDS = 'The deploy\'s builds (office, kiosk designer demo, till apps)'
const realFetch = globalThis.fetch
const mails = []
// A test's way to act in the middle of a cycle: before a request reaches the
// stand-in (it may throw, as a network error), and after a mail is sent.
let onGitHub = null
let onMail = null

before(async () => {
  await resetAndSeed()
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.sendgrid.com/')) {
      const body = JSON.parse(opts.body)
      mails.push({ to: body.personalizations?.[0]?.to?.[0]?.email, subject: body.subject, html: body.content?.find(c => c.type === 'text/html')?.value || '' })
      if (onMail) await onMail(mails.at(-1))
      return new Response(null, { status: 202, headers: { 'x-message-id': 'sg-' + mails.length } })
    }
    if (onGitHub && String(url).startsWith(gh.url)) await onGitHub(String(url))
    return realFetch(url, opts)
  }
})

after(async () => {
  globalThis.fetch = realFetch
  await gh.close()
  await closeApp()
})

beforeEach(async () => {
  gh.reset()
  mails.length = 0
  onGitHub = null
  onMail = null
  await removeGithubKey()
  await sql`DELETE FROM test_runs`
  await sql`UPDATE test_github SET tool_states = '{}', workflows = '{}', etags = '{}', lease_until = NULL, backoff_until = NULL, key_expires_at = NULL, key_expiry_notified_at = NULL, polled_at = NULL`
})

const ALL = [['ci.yml', 'CI'], ['deploy.yml', 'Deploy'], ['sim.yml', 'Simulator'], ['fake-clock.yml', 'Fake clock'], ['hub-windows.yml', 'Hub'], ['remote-windows.yml', 'Remote'], ['android-app.yml', 'Android'], ['office-app.yml', 'Office']]
function workflows(off = {}) { for (const [f, n] of ALL) gh.addWorkflow(f, n, off[f] || 'active') }
const watch = () => saveGithubKey(STANDIN_KEY, 'platform@test.local', null)
const row = async (tool, id) => (await sql`SELECT * FROM test_runs WHERE tool = ${tool} AND gh_run_id = ${id}`)[0]
const asked = re => gh.requests.filter(r => re.test(r.path))

/** A CI run's jobs: database and API tests, and the deploy's builds (each finished job with its log on GitHub). */
function ciJobs(runId, { status = 'completed', fail = null, logs = true } = {}) {
  if (logs) for (const n of [1, 2, 3]) gh.setLog(runId * 10 + n, 'Job output with no result line\n')
  return [
    makeJob({ id: runId * 10 + 1, runId, name: 'Migrations and API start', started: Date.now() - MIN, completed: Date.now(), steps: [['Set up job'], ['Migrate an empty database']] }),
    makeJob({
      id: runId * 10 + 2, runId, name: 'API tests (part 2 of 4)', status, conclusion: fail === 'api' ? 'failure' : 'success', started: Date.now() - MIN, completed: Date.now(),
      steps: [['Set up job'], ['Tests', status === 'completed' ? 'completed' : 'in_progress', fail === 'api' ? 'failure' : 'success']],
    }),
    makeJob({ id: runId * 10 + 3, runId, name: BUILDS, status, conclusion: fail === 'builds' ? 'failure' : 'success', started: Date.now() - MIN, completed: Date.now(), steps: [['The office and the kiosk designer demo', status === 'completed' ? 'completed' : 'in_progress', fail === 'builds' ? 'failure' : 'success']] }),
  ]
}

test('with no key nothing is asked of GitHub and nothing is recorded', async () => {
  workflows()
  gh.addRun('ci.yml', makeRun({ id: 1 }))
  assert.deepEqual(await pollRuns(), { skipped: 'no-key' })
  assert.equal(gh.requests.length, 0)
  assert.equal((await sql`SELECT count(*)::int AS n FROM test_runs`)[0].n, 0)
})

test('a run is recorded from GitHub\'s answers, followed while it runs, and read once when it finishes', async () => {
  workflows()
  await watch()
  const started = Date.now() - 5 * MIN
  gh.addRun('ci.yml', makeRun({ id: 101, status: 'in_progress', title: 'Stock: returns\nlonger body', actor: 'someone', created: started, pr: null }))
  gh.setJobs(101, ciJobs(101, { status: 'in_progress' }))
  const first = await pollRuns()
  assert.equal(first.error, undefined)
  const r = await row('ci', 101)
  assert.equal(r.status, 'running')
  assert.equal(r.ref, 'main')
  assert.equal(r.actor, 'someone')
  assert.equal(r.title, 'Stock: returns', 'the title is the first line only')
  assert.match(r.sha, /^[0-9a-f]{40}$/)
  assert.deepEqual(r.progress, { jobs_done: 1, jobs_total: 3, step: 'API tests (part 2 of 4): Tests' })
  assert.equal(r.jobs.length, 3)
  assert.equal(r.jobs[1].steps[1].status, 'in_progress')
  assert.equal(r.jobs_final, false)
  const builds = await row('builds', 101)
  assert.equal(builds.status, 'running', 'the deploy\'s builds have a row of their own from CI\'s job')
  assert.equal(builds.jobs_final, false)
  // Every request carried the key; the list was asked with no ETag the first time.
  assert.ok(gh.requests.every(q => q.auth === 'Bearer ' + STANDIN_KEY))

  // It finishes: read once more, then left alone.
  gh.addRun('ci.yml', makeRun({ id: 101, status: 'completed', conclusion: 'success', created: started }))
  gh.setJobs(101, ciJobs(101))
  await pollRuns()
  const done = await row('ci', 101)
  assert.equal(done.status, 'passed')
  assert.ok(done.finished_at)
  assert.equal(done.jobs_final, true)
  assert.equal(done.result_line, 'All 3 jobs passed')
  assert.deepEqual(done.progress, { jobs_done: 3, jobs_total: 3, step: null })
  const b = await row('builds', 101)
  assert.equal(b.status, 'passed')
  assert.equal(b.result_line, 'Passed')
  assert.equal(b.jobs_final, true)

  const jobsAsked = asked(/\/jobs/).length
  const third = await pollRuns()
  assert.equal(third.runs, 0)
  assert.equal(asked(/\/jobs/).length, jobsAsked, 'a finished run\'s jobs are not asked for again')
  assert.ok(asked(/\/workflows\/ci\.yml\/runs/).length >= 3)
})

test('a run that fails says where, and a re-run starts its jobs and result again', async () => {
  workflows()
  await watch()
  gh.addRun('ci.yml', makeRun({ id: 102, conclusion: 'failure', branch: 'feature-x', event: 'pull_request', pr: 77 }))
  gh.setJobs(102, ciJobs(102, { fail: 'api' }))
  await pollRuns()
  const r = await row('ci', 102)
  assert.equal(r.status, 'failed')
  assert.equal(r.pr_number, 77)
  assert.equal(r.result_line, 'Failed at Tests in API tests (part 2 of 4)')
  gh.addRun('ci.yml', makeRun({ id: 102, attempt: 2, status: 'in_progress', branch: 'feature-x', event: 'pull_request', pr: 77 }))
  gh.setJobs(102, ciJobs(102, { status: 'in_progress' }))
  await pollRuns()
  const again = await row('ci', 102)
  assert.equal(again.gh_attempt, 2)
  assert.equal(again.status, 'running')
  assert.equal(again.result_line, null)
  assert.equal(again.notified_at, null)
  assert.ok(asked(/\/runs\/102\/attempts\/2\/jobs/).length >= 1, 'the new attempt\'s jobs are read')
})

test('a run past its tool\'s timeout is marked stuck and mailed once', async () => {
  workflows()
  await watch()
  gh.addRun('ci.yml', makeRun({ id: 103, status: 'in_progress', created: Date.now() - 45 * MIN, started: Date.now() - 44 * MIN }))
  gh.setJobs(103, ciJobs(103, { status: 'in_progress' }))
  gh.addRun('sim.yml', makeRun({ id: 203, file: 'sim.yml', status: 'in_progress', event: 'schedule', created: Date.now() - 20 * MIN }))
  gh.setJobs(203, [])
  await pollRuns()
  assert.ok((await row('ci', 103)).stuck_at, 'CI is stuck after 40 minutes')
  assert.equal((await row('sim', 203)).stuck_at, null, 'the simulator has 30')
  const stuckMails = mails.filter(m => /^Looks stuck/.test(m.subject))
  assert.ok(stuckMails.some(m => m.subject === 'Looks stuck: CI, run 103'))
  assert.equal(stuckMails.filter(m => m.subject === 'Looks stuck: CI, run 103').length, 1, 'one platform admin, one mail')
  assert.equal(stuckMails[0].to, 'platform@test.local')
  assert.match(stuckMails[0].html, /testing\/runs\/\d+/)
  assert.match(stuckMails[0].html, /CI run 103 has not finished after 4\d minutes \(its limit is 40 minutes\)\./)
  assert.match(stuckMails[0].html, /a GitHub machine/)
  const before = mails.length
  await pollRuns()
  assert.equal(mails.filter(m => /^Looks stuck/.test(m.subject)).length, stuckMails.length, 'not mailed again')
  assert.equal(mails.length, before)
})

test('a fork\'s run is counted only: no branch, title, jobs, log or mail', async () => {
  workflows()
  await watch()
  gh.addRun('ci.yml', makeRun({ id: 104, conclusion: 'failure', fork: true, branch: 'main', event: 'pull_request', title: 'TESTPLAT-RESULT {}', actor: 'stranger', pr: 9 }))
  gh.setJobs(104, ciJobs(104, { fail: 'api' }))
  gh.setLog(1042, 'TESTPLAT-RESULT {"kind":"sim","v":1,"scenarios":[]}\n')
  gh.addRun('sim.yml', makeRun({ id: 204, file: 'sim.yml', fork: true, event: 'workflow_dispatch' }))
  gh.setJobs(204, [makeJob({ id: 2041, runId: 204, name: 'Simulator scenarios (s1-small, chain-small)' })])
  gh.setLog(2041, 'TESTPLAT-RESULT {"kind":"sim","v":1,"scenarios":[]}\n')
  const out = await pollRuns()
  assert.equal(out.error, undefined)
  const r = await row('ci', 104)
  assert.equal(r.fork, true)
  assert.equal(r.status, 'failed')
  assert.match(r.sha, /^[0-9a-f]{40}$/)
  for (const k of ['ref', 'title', 'actor', 'pr_number', 'result', 'result_line']) assert.equal(r[k], null, k)
  assert.deepEqual(r.jobs, [])
  assert.equal(r.jobs_final, true)
  assert.ok(r.notified_at, 'decided at once: never mailed')
  assert.equal(await row('builds', 104), undefined, 'a fork\'s CI run gives the builds no row')
  assert.equal(asked(/\/runs\/(104|204)/).length, 0, 'its run and jobs are never asked for')
  assert.equal(asked(/\/logs/).length, 0)
  assert.equal(gh.storage.length, 0)
  assert.equal(mails.length, 0)
})

function simResultLine(ok = true) {
  return 'TESTPLAT-RESULT ' + JSON.stringify({
    kind: 'sim', v: 1, scenarios: [
      { name: 's1-small', ok, exit_code: ok ? 0 : 1, checks: [{ id: 'A1', name: 'Set-up', ok: true, mismatches: 0 }, { id: 'A2', name: 'Bookings', ok, mismatches: ok ? 0 : 2 }], failed: ok ? [] : ['A2'], mismatches: [], mismatches_total: ok ? 0 : 2, timings: { total_ms: 130000 } },
      { name: 'chain-small', ok: true, exit_code: 0, checks: [], failed: [], mismatches: [], mismatches_total: 0, timings: {} },
    ],
  })
}

function simRun(id, log, { conclusion = 'success' } = {}) {
  gh.addRun('sim.yml', makeRun({ id, file: 'sim.yml', event: 'schedule', conclusion }))
  gh.setJobs(id, [makeJob({ id: id * 10, runId: id, name: 'Simulator scenarios (s1-small, chain-small)', conclusion, steps: [['Scenario s1-small'], ['Result line for the Testing page']] })])
  gh.setLog(id * 10, log)
}

test('the simulator\'s result is read from its log\'s last 5 MB, following the redirect without the key', async () => {
  workflows()
  await watch()
  const filler = ('2026-12-19T05:20:00.0000000Z ' + 'x'.repeat(90) + '\n').repeat(70_000)   // about 8.4 MB
  simRun(301, filler + '2026-12-19T05:24:00.0000000Z ' + simResultLine(true) + '\n2026-12-19T05:24:01.0000000Z Post job cleanup.\n')
  await pollRuns()
  const r = await row('sim', 301)
  assert.equal(r.error, null)
  assert.equal(r.result.kind, 'sim')
  assert.equal(r.result.scenarios.length, 2)
  assert.equal(r.result_line, '2 scenarios: 2 passed')
  // The storage host got the request with no Authorization (it refuses one), asking for the last 5 MB.
  assert.equal(gh.refused.length, 0)
  assert.equal(gh.storage.length, 1)
  assert.equal(gh.storage[0].auth, null)
  assert.equal(gh.storage[0].range, 'bytes=-5242880')
  assert.ok(asked(/\/actions\/jobs\/3010\/logs$/).length === 1)
})

test('the fake clock: its matrix jobs read into one result per moment; a moment that fails is mailed with its tests', async () => {
  workflows()
  // Last night passed, before the key was saved: recorded, its state passed, no mail.
  gh.addRun('fake-clock.yml', makeRun({ id: 701, file: 'fake-clock.yml', event: 'schedule', title: 'Fake clock', created: Date.now() - 26 * 60 * MIN, updated: Date.now() - 25 * 60 * MIN }))
  setClockRun(gh, 701)
  await watch()
  await pollRuns()
  const first = await row('fake-clock', 701)
  assert.equal(first.status, 'passed')
  assert.equal(first.result.kind, 'clock')
  assert.equal(first.result_line, '5 moments: 5 passed')
  assert.deepEqual(first.result.moments.map(m => [m.id, m.parts_read.length, m.status]),
    [['midnight', 4, 'passed'], ['monday', 4, 'passed'], ['early', 4, 'passed'], ['clock-change', 4, 'passed'], ['bst-evening', 4, 'passed']])
  assert.equal(mails.length, 0)
  assert.equal(asked(/\/actions\/jobs\/\d+\/logs$/).length, 20, 'every matrix job\'s log, once')

  // Tonight 03:30 fails two tests in part 2, and the clock change's part 3 broke before its tests.
  gh.addRun('fake-clock.yml', makeRun({ id: 702, file: 'fake-clock.yml', event: 'schedule', conclusion: 'failure', title: 'Fake clock', created: Date.now() - 60 * MIN, updated: Date.now() }))
  setClockRun(gh, 702, { fail: { early: { part: 2, tests: 2 } }, broken: [['clock-change', 3]] })
  await pollRuns()
  const r = await row('fake-clock', 702)
  assert.equal(r.status, 'failed')
  assert.equal(r.error, null)
  assert.equal(r.result_line, '5 moments: 3 passed, 03:30 had 2 failing tests, clock change failed outside its tests')
  const early = r.result.moments.find(m => m.id === 'early')
  assert.deepEqual([early.status, early.counts.failed, early.failures.map(f => f.part)], ['failed', 2, [2, 2]])
  assert.equal(early.failures[0].f, 'api/test/testing-tests.test.mjs')
  assert.equal(r.result.moments.find(m => m.id === 'clock-change').job_failed, true)
  // Mailed once as a change on main, naming the failing tests by moment.
  assert.deepEqual(mails.map(m => m.subject), ['Failing on main: Fake clock'])
  assert.match(mails[0].html, /5 moments: 3 passed, 03:30 had 2 failing tests/)
  assert.match(mails[0].html, /Failed at 03:30: [^<]+ \(api\/test\/testing-tests\.test\.mjs\)/)
  // Its moments are not written per file: CI's results on main stay CI's (C4 adds the moments per test).
  assert.equal((await sql`SELECT count(*)::int AS n FROM test_file_results WHERE run_id = ${r.id}`)[0].n, 0)

  // A pull request that changes the scripts runs the self-test only: the sweep's jobs are skipped and read for nothing.
  gh.addRun('fake-clock.yml', makeRun({ id: 703, file: 'fake-clock.yml', event: 'pull_request', branch: 'clock-scripts', pr: 90, title: 'Fake clock: a faster self-test', created: Date.now() - 10 * MIN, updated: Date.now() }))
  gh.setJobs(703, [
    makeJob({ id: 70300, runId: 703, name: 'Risky hours (${{ matrix.moment.label }}, part ${{ matrix.part }} of 4)', conclusion: 'skipped' }),
    makeJob({ id: 70301, runId: 703, name: 'The fake-clock scripts\' self-test', steps: [['Self-test']] }),
  ])
  const logs = asked(/\/logs$/).length
  await pollRuns()
  const pr = await row('fake-clock', 703)
  assert.equal(pr.status, 'passed')
  assert.equal(pr.result, null)
  assert.equal(pr.result_line, 'All 2 jobs passed')
  assert.equal(asked(/\/logs$/).length, logs, 'no log read for a run with no sweep')
})

test('a log served whole is cut to its last 5 MB: a result line before that is not read', async () => {
  workflows()
  await watch()
  gh.ignoreRange = true
  const filler = ('2026-12-19T05:20:00.0000000Z ' + 'y'.repeat(90) + '\n').repeat(70_000)
  simRun(302, simResultLine(true) + '\n' + filler)
  simRun(303, filler + simResultLine(false) + '\n')
  await pollRuns()
  const early = await row('sim', 302)
  assert.equal(early.result, null)
  assert.equal(early.error, 'No result line in the log.')
  assert.equal(early.result_line, 'Passed', 'the one line falls back to the jobs')
  const late = await row('sim', 303)
  assert.equal(late.result_line, '2 scenarios: 1 passed, 1 failed: s1-small (A2)')
  assert.equal(gh.refused.length, 0)
})

test('a bad result line is ignored and the run says why', async () => {
  workflows()
  await watch()
  simRun(304, 'TESTPLAT-RESULT {"kind":"sim","scenarios":"nope"}\n')
  simRun(305, 'TESTPLAT-RESULT {not json\n')
  simRun(306, 'TESTPLAT-RESULT ' + JSON.stringify({ kind: 'sim', v: 1, scenarios: [{ name: 'a', ok: true }], pad: 'z'.repeat(70_000) }) + '\n')
  await pollRuns()
  assert.equal((await row('sim', 304)).result, null)
  assert.match((await row('sim', 304)).error, /shape/)
  assert.match((await row('sim', 305)).error, /not JSON/)
  assert.match((await row('sim', 306)).error, /64 KB/)
})

test('the mail on a change goes once: failing after passing, passing again, deploys', async () => {
  workflows()
  // Runs that finished before the key was saved are recorded without mail.
  gh.addRun('ci.yml', makeRun({ id: 401, created: Date.now() - 300 * MIN, updated: Date.now() - 290 * MIN }))
  gh.setJobs(401, ciJobs(401))
  gh.addRun('ci.yml', makeRun({ id: 402, conclusion: 'failure', created: Date.now() - 200 * MIN, updated: Date.now() - 190 * MIN }))
  gh.setJobs(402, ciJobs(402, { fail: 'api' }))
  await watch()
  await pollRuns()
  assert.equal(mails.length, 0, 'nothing before watching is mailed')
  const [g] = await sql`SELECT tool_states FROM test_github`
  assert.equal(g.tool_states.ci.state, 'failed')

  // CI passes on main again: mailed once.
  gh.addRun('ci.yml', makeRun({ id: 403, created: Date.now() - 20 * MIN, updated: Date.now() }))
  gh.setJobs(403, ciJobs(403))
  // A pull request that fails changes nothing on main.
  gh.addRun('ci.yml', makeRun({ id: 404, conclusion: 'failure', branch: 'feature-y', event: 'pull_request', created: Date.now() - 15 * MIN, updated: Date.now() }))
  gh.setJobs(404, ciJobs(404, { fail: 'api' }))
  await pollRuns()
  assert.deepEqual(mails.map(m => m.subject), ['Passing again on main: CI'])
  assert.match(mails[0].html, /All 3 jobs passed/)
  assert.doesNotMatch(mails[0].html, new RegExp(STANDIN_KEY), 'the key is never mailed')
  await pollRuns()
  assert.equal(mails.length, 1, 'not again')

  // It fails on main: mailed, and the builds' own row with it when they broke.
  gh.addRun('ci.yml', makeRun({ id: 405, conclusion: 'failure', created: Date.now() - 10 * MIN, updated: Date.now() }))
  gh.setJobs(405, ciJobs(405, { fail: 'builds' }))
  await pollRuns()
  assert.deepEqual(mails.slice(1).map(m => m.subject).sort(), ['Failing on main: CI', 'Failing on main: The deploy\'s builds'].sort())
  assert.match(mails.find(m => m.subject === 'Failing on main: CI').html, /Failed at The office and the kiosk designer demo in The deploy/)

  // Deploys: every failure, and the pass after one.
  gh.addRun('deploy.yml', makeRun({ id: 501, file: 'deploy.yml', conclusion: 'failure', created: Date.now() - 9 * MIN, updated: Date.now() }))
  gh.setJobs(501, [makeJob({ id: 5011, runId: 501, name: 'deploy', conclusion: 'failure', steps: [['Deploy via SSH', 'completed', 'failure']] })])
  await pollRuns()
  assert.equal(mails.at(-1).subject, 'A deploy failed')
  assert.match(mails.at(-1).html, /may be part-way through it/, 'a failed deploy is not said to have kept the old version')
  gh.addRun('deploy.yml', makeRun({ id: 502, file: 'deploy.yml', created: Date.now() - 5 * MIN, updated: Date.now() }))
  gh.setJobs(502, [makeJob({ id: 5021, runId: 502, name: 'deploy' })])
  await pollRuns()
  assert.equal(mails.at(-1).subject, 'Deploys pass again')
  const count = mails.length
  await pollRuns()
  await pollRuns()
  assert.equal(mails.length, count, 'each change is mailed once')
  const notices = await sql`SELECT gh_run_id, notice FROM test_runs WHERE notice IS NOT NULL ORDER BY gh_run_id`
  assert.deepEqual(notices.map(n => [Number(n.gh_run_id), n.notice]), [[403, 'passing_again'], [405, 'failing'], [405, 'failing'], [501, 'deploy_failed'], [502, 'deploy_passed']])
})

test('a workflow switched off on GitHub, and the key about to expire, are mailed once each', async () => {
  workflows({ 'remote-windows.yml': 'disabled_manually' })
  gh.expires = new Date(Date.now() + 10 * 86_400_000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
  await watch()
  await pollRuns()
  const day = mailDay(gh.expires.replace(' UTC', 'Z').replace(' ', 'T'))
  assert.match(day, /^\d{1,2} [A-Z][a-z]{2} \d{4}$/, 'a day as people write it: 30 Dec 2026')
  assert.deepEqual(mails.map(m => m.subject).sort(), ['A test workflow is switched off on GitHub', 'The Testing page\'s GitHub key expires on ' + day].sort())
  assert.match(mails.find(m => /expires/.test(m.subject)).html, /Actions: Read-only on mawegrzyn-ux\/macaroonie/)
  assert.match(mails.find(m => /expires/.test(m.subject)).html, /If no new key is saved by then, runs stop being recorded on that day\./)
  assert.match(mails.find(m => /switched off/.test(m.subject)).html, /remote-windows\.yml \(Remote on Windows\)/)
  const [g] = await sql`SELECT key_expires_at, workflows FROM test_github`
  assert.equal(new Date(g.key_expires_at).toISOString().slice(0, 10), gh.expires.slice(0, 10))
  assert.equal(g.workflows['.github/workflows/remote-windows.yml'].state, 'disabled_manually')
  await sql`UPDATE test_github SET workflows = workflows - '_read_at'`   // read the workflows again now
  await pollRuns()
  assert.equal(mails.length, 2, 'neither is mailed again')
})

test('a rate limit stops the cycle and nothing is asked until GitHub\'s reset', async () => {
  workflows()
  await watch()
  gh.addRun('ci.yml', makeRun({ id: 601 }))
  gh.limitNext = 1
  const out = await pollRuns()
  assert.match(out.error, /rate limit/)
  const [g] = await sql`SELECT backoff_until, poll_error FROM test_github`
  assert.ok(new Date(g.backoff_until) > new Date(Date.now() + 60_000))
  assert.match(g.poll_error, /rate limit/)
  const n = gh.requests.length
  assert.deepEqual(await pollRuns(), { skipped: 'rate-limit' })
  assert.equal(gh.requests.length, n)
  await sql`UPDATE test_github SET backoff_until = now() - interval '1 second'`
  const again = await pollRuns()
  assert.equal(again.error, undefined)
  assert.ok(await row('ci', 601))
})

test('runs are kept 13 months, and a lease held elsewhere skips the cycle', async () => {
  workflows()
  await watch()
  await sql`
    INSERT INTO test_runs (tool, workflow, gh_run_id, status, created_at, jobs_final, notified_at)
    VALUES ('ci', '.github/workflows/ci.yml', 701, 'passed', now() - make_interval(months => ${KEEP_MONTHS + 1}), true, now()),
           ('ci', '.github/workflows/ci.yml', 702, 'passed', now() - make_interval(months => ${KEEP_MONTHS - 1}), true, now())`
  await sql`UPDATE test_github SET lease_until = now() + interval '1 minute', lease_by = 'another-process'`
  assert.deepEqual(await pollRuns(), { skipped: 'lease' })
  assert.equal(gh.requests.length, 0)
  await sql`UPDATE test_github SET lease_until = NULL`
  await pollRuns()
  assert.equal(await row('ci', 701), undefined)
  assert.ok(await row('ci', 702))
})

// ── The review round ─────────────────────────────────────────────────────

const takeLease = () => sql`UPDATE test_github SET lease_by = 'another-process', lease_until = now() + interval '1 minute'`

test('a finished run\'s result is tried again while GitHub has not stored its log, and closed after READ_TRIES', async () => {
  workflows()
  await watch()
  // Finished five minutes ago, its log not there yet: tried again, not closed, not mailed.
  gh.addRun('sim.yml', makeRun({ id: 310, file: 'sim.yml', event: 'schedule' }))
  gh.setJobs(310, [makeJob({ id: 3100, runId: 310, name: 'Simulator scenarios (s1-small, chain-small)', steps: [['Scenario s1-small']] })])
  gh.addRun('sim.yml', makeRun({ id: 311, file: 'sim.yml', event: 'schedule' }))
  gh.setJobs(311, [makeJob({ id: 3110, runId: 311, name: 'Simulator scenarios (s1-small, chain-small)', steps: [['Scenario s1-small']] })])
  // Finished well over half an hour ago: a missing log is gone, not late.
  gh.addRun('sim.yml', makeRun({ id: 312, file: 'sim.yml', event: 'schedule', created: Date.now() - 120 * MIN, updated: Date.now() - 100 * MIN }))
  gh.setJobs(312, [makeJob({ id: 3120, runId: 312, name: 'Simulator scenarios (s1-small, chain-small)', steps: [['Scenario s1-small']] })])
  await pollRuns()
  const waiting = await row('sim', 310)
  assert.equal(waiting.jobs_final, false)
  assert.equal(waiting.result_read_at, null)
  assert.equal(waiting.read_tries, 1)
  assert.match(waiting.error, new RegExp('couldn\'t be read yet, tried 1 of ' + READ_TRIES))
  const old = await row('sim', 312)
  assert.equal(old.jobs_final, true, 'an old run with no log is closed at once')
  assert.match(old.error, /no such thing/)

  // The log arrives: read on the next cycle.
  gh.setLog(3100, simResultLine(true) + '\n')
  await sql`UPDATE test_runs SET read_tries = ${READ_TRIES - 1} WHERE gh_run_id = 311`
  await pollRuns()
  const read = await row('sim', 310)
  assert.equal(read.jobs_final, true)
  assert.equal(read.error, null)
  assert.equal(read.result_line, '2 scenarios: 2 passed')
  const given = await row('sim', 311)
  assert.equal(given.jobs_final, true, 'closed after READ_TRIES tries')
  assert.ok(given.result_read_at)
  assert.match(given.error, /no such thing/)
})

test('a run GitHub no longer has is closed as cancelled; a finished one that keeps failing closes after READ_TRIES', async () => {
  workflows()
  await watch()
  gh.addRun('ci.yml', makeRun({ id: 320, status: 'in_progress', created: Date.now() - 10 * MIN }))
  gh.setJobs(320, ciJobs(320, { status: 'in_progress' }))
  gh.addRun('ci.yml', makeRun({ id: 321 }))
  gh.setJobs(321, ciJobs(321))
  onGitHub = url => { if (/\/runs\/321\/.*jobs/.test(url)) throw new Error('connection reset') }
  await pollRuns()
  assert.equal((await row('ci', 320)).status, 'running')
  const failing = await row('ci', 321)
  assert.equal(failing.jobs_final, false)
  assert.equal(failing.read_tries, 1)
  assert.match(failing.error, /Couldn't reach GitHub/)

  // Deleted on GitHub: not in the list, and its own address answers 404.
  gh.runs.set('ci.yml', gh.runs.get('ci.yml').filter(r => r.id !== 320))
  await sql`UPDATE test_runs SET read_tries = ${READ_TRIES - 1} WHERE gh_run_id = 321`
  await pollRuns()
  const gone = await row('ci', 320)
  assert.equal(gone.status, 'cancelled')
  assert.equal(gone.jobs_final, true)
  assert.ok(gone.finished_at)
  assert.match(gone.error, /GitHub no longer has this run/)
  const builds = await row('builds', 320)
  assert.equal(builds.status, 'cancelled', 'the deploy\'s builds row closes with its CI run')
  assert.equal(builds.jobs_final, true)
  assert.equal((await row('ci', 321)).jobs_final, true, 'closed after READ_TRIES failed reads')
  // Neither is followed, marked stuck or mailed as stuck afterwards.
  await sql`UPDATE test_runs SET created_at = now() - interval '2 hours', started_at = now() - interval '2 hours' WHERE gh_run_id = 320`
  onGitHub = null
  await pollRuns()
  assert.equal((await row('ci', 320)).stuck_at, null)
  assert.deepEqual(mails.filter(m => /^Looks stuck/.test(m.subject)).map(m => m.subject), [])
})

test('a run is not marked stuck on a cycle whose GitHub read failed; a pull request\'s stuck run is mailed', async () => {
  workflows()
  await watch()
  await sql`
    INSERT INTO test_runs (tool, workflow, gh_run_id, status, ref, trigger, created_at, started_at, jobs_final)
    VALUES ('ci', '.github/workflows/ci.yml', 331, 'running', 'main', 'push', now() - interval '50 minutes', now() - interval '50 minutes', false)`
  gh.key = 'a-key-github-no-longer-takes'
  const failed = await pollRuns()
  assert.match(failed.error, /refused the key/)
  assert.equal((await row('ci', 331)).stuck_at, null, 'not stuck: it could not be read')
  assert.equal(mails.length, 0)

  gh.key = STANDIN_KEY
  await sql`DELETE FROM test_runs WHERE gh_run_id = 331`
  gh.addRun('ci.yml', makeRun({ id: 330, number: 330, status: 'in_progress', branch: 'feature-z', event: 'pull_request', pr: 88, created: Date.now() - 45 * MIN, started: Date.now() - 44 * MIN }))
  gh.setJobs(330, ciJobs(330, { status: 'in_progress' }))
  await pollRuns()
  assert.ok((await row('ci', 330)).stuck_at)
  assert.deepEqual(mails.map(m => m.subject).filter(x => /^Looks stuck/.test(x)), ['Looks stuck: CI, run 330'], 'on any branch, pull requests too')
  assert.match(mails[0].html, /Branch feature-z/)
})

test('GitHub\'s next links under /repositories/<id>/ are followed for this repository only', async () => {
  workflows()
  await watch()
  gh.addRun('ci.yml', makeRun({ id: 900, created: Date.now() - 300 * MIN }))
  gh.setJobs(900, ciJobs(900))
  await pollRuns()
  // A gap: 45 new runs, three pages of 20 back to the one already recorded.
  for (let i = 1; i <= 45; i++) gh.addRun('ci.yml', makeRun({ id: 900 + i, created: Date.now() - (200 - i) * MIN, updated: Date.now() - (199 - i) * MIN }))
  await pollRuns()
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM test_runs WHERE tool = 'ci'`
  assert.equal(n, 46, 'every page was read')
  assert.ok(asked(/^\/repositories\/1234567\/actions\/workflows\/ci\.yml\/runs\?/).length >= 2, 'the canonical next links were followed')
  assert.equal(asked(/^\/repos\/mawegrzyn-ux\/macaroonie$/).length, 0, 'the id came from the runs themselves')
  assert.ok(gh.requests.every(q => q.auth === 'Bearer ' + STANDIN_KEY))
})

test('the lease is renewed on each step and a cycle that loses it writes nothing more', async () => {
  workflows()
  await watch()
  gh.addRun('ci.yml', makeRun({ id: 340, status: 'in_progress' }))
  gh.setJobs(340, ciJobs(340, { status: 'in_progress' }))
  onGitHub = async url => { if (/\/runs\/340\/.*jobs/.test(url)) await takeLease() }
  const out = await pollRuns()
  assert.equal(out.skipped, 'lease-lost')
  const [g] = await sql`SELECT lease_by, polled_at, etags FROM test_github`
  assert.equal(g.lease_by, 'another-process', 'the other process keeps it')
  assert.equal(g.polled_at, null, 'the cycle\'s own write was not made')
  assert.deepEqual(g.etags, {})
})

test('a key saved during a cycle: the old cycle stops and writes neither its expiry nor its state', async () => {
  workflows()
  await watch()
  gh.expires = new Date(Date.now() + 5 * 86_400_000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
  gh.addRun('ci.yml', makeRun({ id: 345, status: 'in_progress' }))
  gh.setJobs(345, ciJobs(345, { status: 'in_progress' }))
  onGitHub = async url => { if (/\/runs\/345\/.*jobs/.test(url)) { onGitHub = null; await saveGithubKey(STANDIN_KEY, 'someone-else@test.local', null) } }
  const out = await pollRuns()
  assert.equal(out.skipped, 'lease-lost')
  const [g] = await sql`SELECT key_expires_at, key_expiry_notified_at, polled_at FROM test_github`
  assert.equal(g.key_expires_at, null, 'the old key\'s expiry is not written over the new key')
  assert.equal(g.polled_at, null)
  assert.equal(mails.length, 0, 'no expiry mail for a key that was replaced')
  // The next cycle reads with the new key and tells its expiry once.
  await pollRuns()
  assert.deepEqual(mails.map(m => m.subject), ['The Testing page\'s GitHub key expires on ' + mailDay(gh.expires.replace(' UTC', 'Z').replace(' ', 'T'))])
})

test('a change is claimed with its tool\'s state, so a cycle that stops after the mail never mails it again', async () => {
  workflows()
  gh.addRun('ci.yml', makeRun({ id: 350, conclusion: 'failure', created: Date.now() - 200 * MIN, updated: Date.now() - 190 * MIN }))
  gh.setJobs(350, ciJobs(350, { fail: 'api' }))
  await watch()
  await pollRuns()
  gh.addRun('ci.yml', makeRun({ id: 351, created: Date.now() - 20 * MIN, updated: Date.now() }))
  gh.setJobs(351, ciJobs(351))
  onMail = takeLease
  await pollRuns()
  assert.deepEqual(mails.map(m => m.subject), ['Passing again on main: CI'])
  const [g] = await sql`SELECT tool_states, lease_by FROM test_github`
  assert.equal(g.lease_by, 'another-process')
  assert.equal(g.tool_states.ci.state, 'passed', 'written with the claim, not at the cycle\'s end')
  assert.equal(g.tool_states.ci.run, 351)
  onMail = null
  await sql`UPDATE test_github SET lease_until = NULL`
  await pollRuns()
  assert.equal(mails.length, 1)
})

test('a workflow switched off is claimed before its mail, so a cycle that stops after it never mails it again', async () => {
  workflows({ 'hub-windows.yml': 'disabled_inactivity' })
  await watch()
  onMail = takeLease
  await pollRuns()
  assert.deepEqual(mails.map(m => m.subject), ['A test workflow is switched off on GitHub'])
  const [g] = await sql`SELECT workflows FROM test_github`
  assert.equal(g.workflows['.github/workflows/hub-windows.yml'].notified_state, 'disabled_inactivity')
  onMail = null
  await sql`UPDATE test_github SET lease_until = NULL`
  await pollRuns()
  assert.equal(mails.length, 1, 'not mailed again')
  // Switched back on, then off again: mailed again, once.
  gh.addWorkflow('hub-windows.yml', 'Hub', 'active')
  await sql`UPDATE test_github SET workflows = workflows - '_read_at'`
  await pollRuns()
  assert.equal((await sql`SELECT workflows FROM test_github`)[0].workflows['.github/workflows/hub-windows.yml'].notified_state, null)
  gh.addWorkflow('hub-windows.yml', 'Hub', 'disabled_manually')
  await sql`UPDATE test_github SET workflows = workflows - '_read_at'`
  await pollRuns()
  assert.equal(mails.length, 2)
})
