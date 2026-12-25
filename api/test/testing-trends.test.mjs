// The test platform's wave 2 (docs/TESTING.md Part 1): the Trends tab's
// figures (services/testingTrends.js) worked by hand from runs written here,
// the weekly mail (services/testingWeekly.js) sent once across ticks and
// processes, only on Monday morning UK time, never with no key or no run,
// and its words; the Platform page's "Scheduled tests"
// (testingRuns.js scheduledTests()); and both new routes for platform admins
// only. Nothing here reaches GitHub: the runs are rows, and mail is caught
// at SendGrid's address.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { STANDIN_KEY } from '../../scripts/testing/github-standin.mjs'

process.env.SENDGRID_API_KEY ||= 'SG.testing-trends'
const { as, ok, closeApp, sql } = await import('./support/app.mjs')
const { resetAndSeed, A, B, PLATFORM } = await import('./support/seed.mjs')
const { testingTrends, percentile, trendsWindow } = await import('../src/services/testingTrends.js')
const { sendWeeklyReport, weekDue, weeklyReport } = await import('../src/services/testingWeekly.js')
const { scheduledTests } = await import('../src/services/testingRuns.js')
const { saveGithubKey, removeGithubKey } = await import('../src/services/testingKey.js')

const BASE = '/api/platform/testing'
const H = 3_600_000
const DAY = 24 * H
const realFetch = globalThis.fetch
const mails = []
let ids
let ghId = 1000

before(async () => {
  ids = await resetAndSeed()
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
  await closeApp()
})

beforeEach(async () => {
  mails.length = 0
  await removeGithubKey()
  await sql`DELETE FROM test_runs`
  await sql`UPDATE test_github SET weekly_week = NULL, weekly_claimed_at = NULL, weekly_claimed_by = NULL, weekly_sent_at = NULL, weekly_sent_to = NULL, weekly_error = NULL, tool_states = '{}'`
})

/**
 * test_github.tool_states as changeNotices() leaves it once it has read
 * these runs: each tool's latest run on main that passed or failed.
 */
async function statesFromRuns() {
  const rows = await sql`
    SELECT DISTINCT ON (tool) tool, gh_run_id, status, created_at FROM test_runs
    WHERE NOT fork AND ref = 'main' AND trigger NOT IN ('pull_request', 'pull_request_target') AND finished_at IS NOT NULL
      AND status IN ('passed', 'failed', 'timed_out', 'could_not_start')
    ORDER BY tool, created_at DESC, id DESC`
  const states = Object.fromEntries(rows.map(r => [r.tool, { state: r.status === 'passed' ? 'passed' : 'failed', run: Number(r.gh_run_id), created_at: r.created_at }]))
  await sql`UPDATE test_github SET tool_states = ${sql.json(states)} WHERE id = 1`
}

const watch = () => saveGithubKey(STANDIN_KEY, 'platform@test.local', null)

/** A job of a run, as the job keeps them, lasting `secs`. */
function job(name, secs, { at, conclusion = 'success', status = 'completed' } = {}) {
  const start = new Date(at)
  return {
    id: ++ghId, name, status, conclusion,
    started_at: start.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    completed_at: new Date(start.getTime() + secs * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    steps: [],
  }
}

/** A finished (or not) run, written as the job would: created, started a minute later, `secs` long. */
async function run({ tool = 'ci', status = 'passed', created, secs = 60, trigger = 'push', ref = 'main', fork = false, jobs = [], result = null, line = null, finished = true }) {
  const c = new Date(created)
  const started = new Date(c.getTime() + 60_000)
  const [r] = await sql`
    INSERT INTO test_runs (tool, workflow, gh_run_id, fork, trigger, ref, sha, title, status, jobs, created_at, started_at, finished_at, result, result_line, jobs_final)
    VALUES (${tool}, ${'.github/workflows/' + tool + '.yml'}, ${++ghId}, ${fork}, ${trigger}, ${fork ? null : ref}, ${'a'.repeat(40)}, ${fork ? null : 'A change'},
      ${status}, ${sql.json(jobs)}, ${c}, ${started}, ${finished ? new Date(started.getTime() + secs * 1000) : null},
      ${result ? sql.json(result) : null}, ${line}, ${finished})
    RETURNING id`
  return r.id
}

const simResult = scenarios => ({ kind: 'sim', v: 1, scenarios: scenarios.map(([name, p95, ok = true]) => ({ name, scenario: name, ok, p95_ms: p95, checks: [], failed: [], mismatches: [], mismatches_total: 0 })) })

test('percentile and the window: interpolated as Postgres does, the last days to now', () => {
  assert.equal(percentile([300, 360, 420, 600, 900], 0.5), 420)
  assert.equal(percentile([300, 360, 420, 600, 900], 0.9), 780)
  assert.equal(percentile([89.2, 80], 0.5), 84.6)
  assert.equal(percentile([], 0.5), null)
  assert.deepEqual(trendsWindow({ days: 7, now: new Date('2026-12-20T12:00:00Z') }),
    { days: 7, from: '2026-12-13T12:00:00.000Z', to: '2026-12-20T12:00:00.000Z' })
})

test('the trends: pass rates, durations, CI\'s slowest part and the simulator\'s p95, worked by hand', async () => {
  const now = new Date('2026-12-20T12:00:00Z')
  const d = n => new Date(now.getTime() - n * DAY)
  // CI on main: passed 600 s, passed 300 s, failed 900 s, passed 420 s, cancelled.
  await run({ created: d(1), secs: 600, jobs: [job('API tests (part 1 of 4)', 200, { at: d(1) }), job('Migrations and API start', 60, { at: d(1) })] })
  await run({ created: d(2), secs: 300, jobs: [job('API tests (part 1 of 4)', 240, { at: d(2) }), job('Migrations and API start', 90, { at: d(2) })] })
  await run({ created: d(3), secs: 900, status: 'failed', jobs: [job('API tests (part 1 of 4)', 260, { at: d(3), conclusion: 'failure' }), job('Builds', 999, { at: d(3), conclusion: 'skipped' })] })
  await run({ created: d(4), secs: 420, jobs: [job('Builds', 999, { at: d(4), status: 'in_progress', conclusion: null })] })
  await run({ created: d(5), secs: 30, status: 'cancelled' })
  // A pull request's run passed in 360 s: in the tool's figures, not main's.
  await run({ created: d(6), secs: 360, trigger: 'pull_request', ref: 'feature' })
  // Left out: a fork's run, one from before the window, one not finished.
  await run({ created: d(1), secs: 50, status: 'failed', fork: true, jobs: [job('API tests (part 1 of 4)', 5000, { at: d(1) })] })
  await run({ created: d(40), secs: 5000, status: 'failed' })
  await run({ created: d(0.5), secs: 5000, status: 'running', finished: false })
  // The simulator, nightly: chain-small 92.4, 110, 100; s1-small 89.2, 80 (failing).
  await run({ tool: 'sim', trigger: 'schedule', created: d(3), secs: 1200, result: simResult([['chain-small', 92.4], ['s1-small', 89.2]]) })
  await run({ tool: 'sim', trigger: 'schedule', created: d(2), secs: 1300, status: 'failed', result: simResult([['chain-small', 110], ['s1-small', 80, false]]) })
  await run({ tool: 'sim', trigger: 'workflow_dispatch', created: d(1), secs: 1100, result: simResult([['chain-small', 100]]) })

  const t = await testingTrends({ days: 30, now })
  assert.deepEqual(t.window, { days: 30, from: '2026-11-20T12:00:00.000Z', to: '2026-12-20T12:00:00.000Z' })
  const ci = t.tools.find(x => x.id === 'ci')
  assert.deepEqual({ runs: ci.runs, passed: ci.passed, failed: ci.failed, other: ci.other, pass_rate: ci.pass_rate }, { runs: 6, passed: 4, failed: 1, other: 1, pass_rate: 80 })
  assert.deepEqual(ci.main, { runs: 5, passed: 3, failed: 1, pass_rate: 75 })
  // Durations of the five that passed or failed: 300 360 420 600 900.
  assert.deepEqual(ci.duration, { median_s: 420, p90_s: 780, runs: 5 })
  assert.deepEqual(ci.triggers, [
    { trigger: 'push', runs: 5, passed: 3, failed: 1 },
    { trigger: 'pull_request', runs: 1, passed: 1, failed: 0 },
  ])
  assert.equal(ci.days.length, 6)
  assert.deepEqual(ci.days.find(x => x.day === '2026-12-17'), { day: '2026-12-17', passed: 0, failed: 1 })

  // CI's parts: API tests 200 240 260 (median 240, p90 256); migrations 60 90 (75, 87).
  // A skipped job, one still running and a fork's are not counted.
  assert.deepEqual(t.ci.parts, [
    { name: 'API tests (part 1 of 4)', runs: 3, median_s: 240, p90_s: 256 },
    { name: 'Migrations and API start', runs: 2, median_s: 75, p90_s: 87 },
  ])
  assert.equal(t.ci.slowest.name, 'API tests (part 1 of 4)')

  const sim = t.tools.find(x => x.id === 'sim')
  assert.equal(sim.pass_rate, 66.7)
  assert.deepEqual(sim.duration, { median_s: 1200, p90_s: 1280, runs: 3 })
  assert.deepEqual(sim.triggers.map(g => [g.trigger, g.runs]), [['schedule', 2], ['workflow_dispatch', 1]])
  assert.deepEqual(t.sim.scenarios.map(s => ({ ...s, series: s.series.map(x => x.p95_ms) })), [
    { name: 'chain-small', runs: 3, latest_ms: 100, median_ms: 100, max_ms: 110, series: [92.4, 110, 100] },
    { name: 's1-small', runs: 2, latest_ms: 80, median_ms: 84.6, max_ms: 89.2, series: [89.2, 80] },
  ])
  assert.deepEqual(t.sim.scenarios[1].series.map(x => x.ok), [true, false])

  // A tool with no run; no failing test, so no flaky test (C4: testing-history.test.mjs) and none at a risky hour.
  const clock = t.tools.find(x => x.id === 'fake-clock')
  assert.deepEqual({ runs: clock.runs, pass_rate: clock.pass_rate, duration: clock.duration, days: clock.days }, { runs: 0, pass_rate: null, duration: { median_s: null, p90_s: null, runs: 0 }, days: [] })
  assert.deepEqual([t.flaky.built, t.flaky.total, t.flaky.tests], [true, 0, []])
  assert.deepEqual(t.clock, { nights: 0, tests: [] })

  // A shorter window: seven days hold all six; three hold d(1), d(2) and
  // d(3), made exactly at the window's start (its start is in, its end out).
  assert.equal((await testingTrends({ days: 7, now })).tools.find(x => x.id === 'ci').runs, 6)
  assert.equal((await testingTrends({ days: 3, now })).tools.find(x => x.id === 'ci').runs, 3)
})

test('the weekly mail is due on Monday from 07:00 UK time, summer time too, for the week before', async () => {
  assert.equal((await weekDue(new Date('2026-12-21T06:59:00Z'))).due, false, 'Monday 06:59 in winter')
  const w = await weekDue(new Date('2026-12-21T07:00:00Z'))
  assert.deepEqual(w, { week: '2026-12-14', from: '2026-12-14T00:00:00.000Z', to: '2026-12-21T00:00:00.000Z', due: true })
  assert.equal((await weekDue(new Date('2026-12-21T23:59:00Z'))).due, true, 'all Monday')
  assert.equal((await weekDue(new Date('2026-12-20T23:00:00Z'))).due, false, 'Sunday night')
  assert.equal((await weekDue(new Date('2026-12-22T08:00:00Z'))).due, false, 'Tuesday')
  // British Summer Time: 06:30 UTC is 07:30 there; the week starts at 23:00 UTC.
  assert.equal((await weekDue(new Date('2027-06-07T05:59:00Z'))).due, false)
  assert.deepEqual(await weekDue(new Date('2027-06-07T06:30:00Z')),
    { week: '2027-05-31', from: '2027-05-30T23:00:00.000Z', to: '2027-06-06T23:00:00.000Z', due: true })
})

test('the weekly mail: never with no key or no run, once across ticks and two processes, with its words', async () => {
  const monday = new Date('2026-12-21T07:00:00Z')
  const inWeek = h => new Date(Date.parse('2026-12-14T00:00:00Z') + h * H)
  const [{ admins }] = await sql`SELECT count(*)::int AS admins FROM platform_admins WHERE is_active`
  assert.ok(admins >= 1)
  const claimed = async () => (await sql`SELECT weekly_week::text AS w, weekly_sent_to AS n, weekly_sent_at AS at FROM test_github WHERE id = 1`)[0]

  // A run that week, but no key: nothing is claimed or sent.
  await run({ tool: 'sim', trigger: 'schedule', created: inWeek(29), secs: 1200, result: simResult([['chain-small', 92.4]]), line: '1 scenario: 1 passed' })
  assert.deepEqual(await sendWeeklyReport({ now: monday }), { skipped: 'no-key' })
  assert.equal((await claimed()).w, null)

  // A key, but no run that week (only one before it): nothing either.
  await sql`DELETE FROM test_runs`
  await watch()
  await run({ created: new Date('2026-12-13T23:59:00Z'), secs: 400 })
  assert.deepEqual(await sendWeeklyReport({ now: monday }), { skipped: 'no-runs', week: '2026-12-14' })
  assert.equal((await claimed()).w, null)
  assert.equal(mails.length, 0)

  // The week: the simulator three nights and once by hand, the fake clock one night (failing at 03:30), CI.
  await run({ tool: 'sim', trigger: 'schedule', created: inWeek(29), secs: 1200, result: simResult([['chain-small', 92.4]]), line: '1 scenario: 1 passed' })
  await run({ tool: 'sim', trigger: 'schedule', created: inWeek(53), secs: 1300, status: 'failed', result: simResult([['chain-small', 120, false]]), line: '1 scenario: chain-small failed' })
  await run({ tool: 'sim', trigger: 'workflow_dispatch', created: inWeek(60), secs: 1100, result: simResult([['chain-small', 95]]), line: '1 scenario: 1 passed' })
  await run({ tool: 'sim', trigger: 'schedule', created: inWeek(77), secs: 1250, result: simResult([['chain-small', 99]]), line: '1 scenario: 1 passed' })
  const clockId = await run({
    tool: 'fake-clock', trigger: 'schedule', created: inWeek(98), secs: 2400, status: 'failed', line: '5 moments: 4 passed, 03:30 had 1 failing test',
    result: {
      kind: 'clock', v: 1, counts: { tests: 10, passed: 9, failed: 1, skipped: 0, todo: 0, files: 2 }, missing: [],
      moments: [{ id: 'early', label: '03:30', at: '2027-01-14 03:30:00', parts: 4, parts_read: 4, counts: {}, failures: [{ f: 'api/test/rota-week.test.mjs', n: 'a week starts on Monday', path: 'rota > a week starts on Monday', part: 2 }], failures_total: 1, short_total: false, missing: [], errors: [], job_failed: false, status: 'failed' }],
    },
  })
  await run({ created: inWeek(10), secs: 500, jobs: [job('API tests (part 3 of 4)', 372, { at: inWeek(10) }), job('Migrations and API start', 80, { at: inWeek(10) })] })
  await run({ created: inWeek(40), secs: 520, jobs: [job('API tests (part 3 of 4)', 400, { at: inWeek(40) }), job('Migrations and API start', 85, { at: inWeek(40) })] })
  // What is failing on main is each tool's state as the mail on a change keeps it.
  await statesFromRuns()

  // Not before Monday 07:00.
  assert.deepEqual(await sendWeeklyReport({ now: new Date('2026-12-21T06:59:00Z') }), { skipped: 'not-due' })
  assert.deepEqual(await sendWeeklyReport({ now: new Date('2026-12-20T12:00:00Z') }), { skipped: 'not-due' })
  assert.equal(mails.length, 0)

  // Two processes at the same minute: one claim takes, one mail to each admin.
  const both = await Promise.all([sendWeeklyReport({ now: monday }), sendWeeklyReport({ now: monday })])
  assert.deepEqual(both.map(r => r.sent ?? r.skipped).sort(), [admins, 'sent'].sort())
  assert.equal(mails.length, admins)
  const c = await claimed()
  assert.equal(c.w, '2026-12-14')
  assert.equal(c.n, admins)
  assert.ok(c.at)
  // The next ticks, and a restart later that Monday: nothing more.
  assert.deepEqual(await sendWeeklyReport({ now: new Date('2026-12-21T07:01:00Z') }), { skipped: 'sent', week: '2026-12-14' })
  assert.deepEqual(await sendWeeklyReport({ now: new Date('2026-12-21T15:00:00Z') }), { skipped: 'sent', week: '2026-12-14' })
  assert.equal(mails.length, admins)

  // Its words.
  const m = mails[0]
  assert.equal(m.to, 'platform@test.local')
  assert.equal(m.subject, 'Testing, week of 14 Dec 2026: 1 tool failing on main')
  const text = m.html.replace(/<[^>]+>/g, '\n').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  for (const words of [
    'The test platform\'s week: 14 Dec 2026 to 20 Dec 2026.',
    '7 runs finished: 5 passed, 2 failed.',
    'Tools with a schedule',
    'CI: 2 runs on a push (2 passed, 0 failed).',
    'Simulator: 3 runs on the schedule (2 passed, 1 failed); 1 run started by hand (1 passed, 0 failed).',
    'Fake clock: 1 run on the schedule (0 passed, 1 failed).',
    'Failing on main now',
    'Fake clock: 5 moments: 4 passed, 03:30 had 1 failing test (run of 18 Dec 2026).',
    'Failed at 03:30: rota > a week starts on Monday (api/test/rota-week.test.mjs)',
    'Slowest part of CI',
    'API tests (part 3 of 4): 6 min 26 s in the middle run, 6 min 37 s at the 90th percentile, over 2 runs.',
    'Flaky tests',
    'None this week: no test both failed and passed with nothing changed.',
    'Open the Trends tab',
  ]) assert.ok(text.includes(words), 'the mail says: ' + words + '\n---\n' + text)
  assert.ok(m.html.includes('/testing/runs/' + clockId + '"'), 'a link to the failing run')
  assert.match(m.html, /href="https?:\/\/[^"]+\/testing\/trends"/)
  // The simulator's latest run on main passed: it is not failing now.
  assert.ok(!/Simulator: 1 scenario: chain-small failed \(run of/.test(text))

  // The next week is its own claim.
  await run({ created: new Date('2026-12-23T10:00:00Z'), secs: 450 })
  await statesFromRuns()
  const next = await sendWeeklyReport({ now: new Date('2026-12-28T07:05:00Z') })
  assert.deepEqual(next, { sent: admins, week: '2026-12-21' })
  assert.equal(mails.length, 2 * admins)
  assert.equal(mails.at(-1).subject, 'Testing, week of 21 Dec 2026: 1 tool failing on main')
})

test('the weekly report of a quiet week says so', async () => {
  await run({ tool: 'ci', created: new Date('2026-12-15T10:00:00Z'), secs: 300, trigger: 'pull_request', ref: 'feature' })
  const r = await weeklyReport({ from: '2026-12-14T00:00:00Z', to: '2026-12-21T00:00:00Z' })
  assert.equal(r.subject, 'Testing, week of 14 Dec 2026')
  const lines = Object.fromEntries(r.sections.map(s => [s.title, s.lines]))
  assert.deepEqual(lines['Tools with a schedule'], ['CI: 1 run on pull requests (1 passed, 0 failed).', 'Simulator: no run this week.', 'Fake clock: no run this week.'])
  assert.deepEqual(lines['Failing on main now'], ['Nothing has run on main yet.'])
  assert.deepEqual(lines['Slowest part of CI'], ['No CI run finished this week.'])
  // Once a tool's latest run on main passed, it says so.
  await run({ tool: 'ci', created: new Date('2026-12-10T10:00:00Z'), secs: 300 })
  await statesFromRuns()
  const after = await weeklyReport({ from: '2026-12-14T00:00:00Z', to: '2026-12-21T00:00:00Z' })
  assert.deepEqual(after.sections.find(s => s.title === 'Failing on main now').lines, ['Nothing: every tool\'s latest run on main passed.'])
})

test('scheduled tests: each tool\'s run its schedule started in the last night, or the last week', async () => {
  const now = Date.now()
  const simId = await run({ tool: 'sim', trigger: 'schedule', created: now - 6 * H, secs: 1200, line: '2 scenarios: 2 passed' })
  await run({ tool: 'sim', trigger: 'schedule', created: now - 30 * H - 60_000, secs: 1200, status: 'failed', line: 'older' })
  await run({ tool: 'sim', trigger: 'workflow_dispatch', created: now - 1 * H, secs: 1200, status: 'failed', line: 'by hand' })
  await run({ tool: 'sim', trigger: 'schedule', created: now - 2 * H, secs: 1200, status: 'failed', fork: true })
  const clockId = await run({ tool: 'fake-clock', trigger: 'schedule', created: now - 6 * DAY, secs: 2400, line: 'on Sunday' })
  await run({ tool: 'fake-clock', trigger: 'schedule', created: now - 13 * DAY, secs: 2400, status: 'failed', line: 'the Sunday before' })
  // CI's last scheduled run is over a week old: its pull requests' and by-hand runs are not one.
  await run({ tool: 'ci', trigger: 'schedule', created: now - 7 * DAY - 7 * H, secs: 600 })
  await run({ tool: 'ci', trigger: 'workflow_dispatch', created: now - 1 * DAY, secs: 600 })
  await run({ tool: 'ci', trigger: 'pull_request', ref: 'feature', created: now - 1 * H, secs: 600 })

  // No key: nothing is recorded, so no run is shown either.
  const none = await scheduledTests()
  assert.equal(none.key_saved, false)
  assert.deepEqual(none.tools.map(t => [t.id, t.every, t.run]), [['ci', 'week', null], ['sim', 'night', null], ['fake-clock', 'week', null]])

  await watch()
  const pa = as(PLATFORM, null)
  const got = await ok(pa.get(BASE + '/scheduled-tests'))
  assert.equal(got.key_saved, true)
  assert.deepEqual(got.tools.map(t => [t.id, t.name, t.run?.id ?? null]), [['ci', 'CI', null], ['sim', 'Simulator', simId], ['fake-clock', 'Fake clock', clockId]])
  const sim = got.tools[1].run
  assert.equal(sim.status, 'passed')
  assert.equal(sim.result_line, '2 scenarios: 2 passed')
  assert.equal(sim.trigger, 'schedule')
  assert.equal(sim.duration_s, 1200)
})

test('the trends route: a window of 7, 30 or 90 days, nothing else', async () => {
  const pa = as(PLATFORM, null)
  await run({ created: Date.now() - 2 * DAY, secs: 300 })
  await run({ created: Date.now() - 20 * DAY, secs: 500, status: 'failed' })
  const def = await ok(pa.get(BASE + '/trends'))
  assert.equal(def.window.days, 30)
  assert.equal(def.tools.find(t => t.id === 'ci').runs, 2)
  assert.equal(def.watch.key_saved, false)
  assert.deepEqual([def.flaky.built, def.flaky.tests], [true, []])
  const seven = await ok(pa.get(BASE + '/trends?days=7'))
  assert.equal(seven.window.days, 7)
  assert.deepEqual(seven.tools.find(t => t.id === 'ci').main, { runs: 1, passed: 1, failed: 0, pass_rate: 100 })
  assert.equal((await ok(pa.get(BASE + '/trends?days=90'))).window.days, 90)
  for (const bad of ['14', '0', 'all', '30.5']) assert.equal((await pa.get(BASE + '/trends?days=' + bad)).status, 400, bad)
})

test('the new routes are for platform admins: a group\'s owner and someone signed out are refused', async () => {
  for (const url of ['/trends', '/trends?days=7', '/scheduled-tests']) {
    assert.equal((await as(A.owner, ids.a).get(BASE + url)).status, 403, url + ' as an owner')
    assert.equal((await as(B.owner, ids.b).get(BASE + url)).status, 403, url + ' as another owner')
    assert.equal((await as(null, null).get(BASE + url)).status, 401, url + ' signed out')
  }
})
