// The test-runs job's GitHub side (services/testingRuns.js pollRuns(), wave 1
// of docs/TESTING.md): runs recorded and followed from a local stand-in for
// GitHub (scripts/testing/github-standin.mjs), never the real one. Covers a
// run recorded and followed to the end, progress, stuck, a fork's run
// counted only, the log redirect followed without the key, the 5 MB tail, a
// bad result line, the mail on a change sent once, the workflow switched off,
// the key's expiry, the rate limit and the 13 months kept.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { startGitHubStandin, makeRun, makeJob, STANDIN_KEY } from '../../scripts/testing/github-standin.mjs'

const gh = await startGitHubStandin()
process.env.GITHUB_API_URL = gh.url
process.env.SENDGRID_API_KEY ||= 'SG.testing-runs'
const { closeApp, sql } = await import('./support/app.mjs')
const { resetAndSeed } = await import('./support/seed.mjs')
const { pollRuns, KEEP_MONTHS } = await import('../src/services/testingRuns.js')
const { saveGithubKey, removeGithubKey } = await import('../src/services/testingKey.js')

const MIN = 60_000
const BUILDS = 'The deploy\'s builds (office, kiosk designer demo, till apps)'
const realFetch = globalThis.fetch
const mails = []

before(async () => {
  await resetAndSeed()
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.sendgrid.com/')) {
      const body = JSON.parse(opts.body)
      mails.push({ to: body.personalizations?.[0]?.to?.[0]?.email, subject: body.subject, html: body.content?.find(c => c.type === 'text/html')?.value || '' })
      return new Response(null, { status: 202, headers: { 'x-message-id': 'sg-' + mails.length } })
    }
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
  await removeGithubKey()
  await sql`DELETE FROM test_runs`
  await sql`UPDATE test_github SET tool_states = '{}', workflows = '{}', etags = '{}', lease_until = NULL, backoff_until = NULL, key_expires_at = NULL, key_expiry_notified_at = NULL`
})

const ALL = [['ci.yml', 'CI'], ['deploy.yml', 'Deploy'], ['sim.yml', 'Simulator'], ['hub-windows.yml', 'Hub'], ['remote-windows.yml', 'Remote'], ['android-app.yml', 'Android'], ['office-app.yml', 'Office']]
function workflows(off = {}) { for (const [f, n] of ALL) gh.addWorkflow(f, n, off[f] || 'active') }
const watch = () => saveGithubKey(STANDIN_KEY, 'platform@test.local', null)
const row = async (tool, id) => (await sql`SELECT * FROM test_runs WHERE tool = ${tool} AND gh_run_id = ${id}`)[0]
const asked = re => gh.requests.filter(r => re.test(r.path))

/** A CI run's jobs: database and API tests, and the deploy's builds. */
function ciJobs(runId, { status = 'completed', fail = null } = {}) {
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
  const stuckMails = mails.filter(m => /looks stuck/.test(m.subject))
  assert.ok(stuckMails.some(m => m.subject === 'A CI run looks stuck'))
  assert.equal(stuckMails.filter(m => m.subject === 'A CI run looks stuck').length, 1, 'one platform admin, one mail')
  assert.equal(stuckMails[0].to, 'platform@test.local')
  assert.match(stuckMails[0].html, /testing\/runs\/\d+/)
  const before = mails.length
  await pollRuns()
  assert.equal(mails.filter(m => /looks stuck/.test(m.subject)).length, stuckMails.length, 'not mailed again')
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
  assert.deepEqual(mails.map(m => m.subject).sort(), ['A test workflow is switched off on GitHub', 'The Testing page\'s GitHub key expires on ' + gh.expires.slice(0, 10)].sort())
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
