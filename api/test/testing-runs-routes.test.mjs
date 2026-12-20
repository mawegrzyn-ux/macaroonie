// The Testing page's Tools, Runs and Settings routes (routes/testing.js, wave
// 1 of docs/TESTING.md): platform admins only, the GitHub key's routes for
// the admin in person; the key sealed, shown by its last four, never sent
// back; the runs list, a run and a job's log tail read on demand from a local
// stand-in for GitHub (scripts/testing/github-standin.mjs), never a fork's.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startGitHubStandin, makeRun, makeJob, STANDIN_KEY } from '../../scripts/testing/github-standin.mjs'

const gh = await startGitHubStandin()
process.env.GITHUB_API_URL = gh.url
const { as, ok, closeApp, sql } = await import('./support/app.mjs')
const { resetAndSeed, A, B, PLATFORM } = await import('./support/seed.mjs')
const { pollRuns } = await import('../src/services/testingRuns.js')

const BASE = '/api/platform/testing'
const pa = as(PLATFORM, null)
let ids

before(async () => {
  ids = await resetAndSeed()
  for (const [f, n] of [['ci.yml', 'CI'], ['deploy.yml', 'Deploy'], ['sim.yml', 'Simulator'], ['hub-windows.yml', 'Hub'], ['remote-windows.yml', 'Remote'], ['android-app.yml', 'Android'], ['office-app.yml', 'Office']]) {
    gh.addWorkflow(f, n, f === 'remote-windows.yml' ? 'disabled_manually' : 'active')
  }
})

after(async () => {
  await gh.close()
  await closeApp()
})

test('every route is for platform admins: a group\'s owner and someone signed out are refused', async () => {
  const urls = [
    ['GET', '/tools'], ['GET', '/runs'], ['GET', '/runs/1'], ['GET', '/runs/1/log?job=1'],
    ['GET', '/github-key'], ['PUT', '/github-key'], ['DELETE', '/github-key'],
  ]
  for (const [method, url] of urls) {
    const body = method === 'PUT' ? { key: STANDIN_KEY } : undefined
    assert.equal((await as(A.owner, ids.a).request(method, BASE + url, body)).status, 403, method + ' ' + url + ' as an owner')
    assert.equal((await as(B.owner, ids.b).request(method, BASE + url, body)).status, 403, method + ' ' + url + ' as another owner')
    assert.equal((await as(null, null).request(method, BASE + url, body)).status, 401, method + ' ' + url + ' signed out')
  }
  assert.equal(gh.requests.length, 0, 'nothing reached GitHub')
  assert.equal((await sql`SELECT count(*)::int AS n FROM platform_secrets WHERE name = 'github_read_key'`)[0].n, 0)
})

test('with no key the pages say so and nothing is recorded', async () => {
  const tools = await ok(pa.get(BASE + '/tools'))
  assert.equal(tools.watch.key_saved, false)
  assert.equal(tools.tools.length, 9)
  const ci = tools.tools.find(t => t.id === 'ci')
  assert.equal(ci.html, 'https://github.com/mawegrzyn-ux/macaroonie/actions/workflows/ci.yml')
  assert.equal(ci.latest, null)
  const builds = tools.tools.find(t => t.id === 'builds')
  assert.equal(builds.job, 'The deploy\'s builds (office, kiosk designer demo, till apps)')
  assert.equal(tools.tools.find(t => t.id === 'sim').dispatch, true)
  const runs = await ok(pa.get(BASE + '/runs'))
  assert.deepEqual(runs.runs, [])
  assert.equal(runs.watch.key_saved, false)
  const key = await ok(pa.get(BASE + '/github-key'))
  assert.equal(key.saved, null)
})

test('the key is checked with GitHub, refused when wrong or able to write, and saved sealed for the admin in person', async () => {
  // Wrong, or not a key at all.
  const bad = await pa.put(BASE + '/github-key', { key: 'github_pat_' + 'Z'.repeat(60) })
  assert.equal(bad.status, 422)
  assert.match(bad.json.error, /GitHub refused this key/)
  assert.equal((await pa.put(BASE + '/github-key', { key: 'short' })).status, 422)
  assert.equal((await pa.put(BASE + '/github-key', { key: 'has spaces in it and is long enough' })).status, 422)
  // A classic key that can write is refused.
  gh.scopes = 'repo, workflow'
  const writes = await pa.put(BASE + '/github-key', { key: STANDIN_KEY })
  assert.equal(writes.status, 422)
  assert.match(writes.json.error, /can change the repository \(repo, workflow\)/)
  gh.scopes = 'read:org'
  // A platform admin's connector token gets through the platform gate, not to the key.
  const [member] = await sql`
    INSERT INTO users (tenant_id, email, role, auth0_user_id) VALUES (${ids.a}, 'platform@test.local', 'operator', ${PLATFORM}) RETURNING id`
  try {
    const made = await ok(as(PLATFORM, ids.a).post('/api/ai/tokens', { name: 'Claude' }))
    const tok = { authorization: 'Bearer ' + made.token }
    assert.equal((await as(null, null).get(BASE + '/tools', undefined, tok)).status, 200, 'it reads the page')
    assert.equal((await as(null, null).put(BASE + '/github-key', { key: STANDIN_KEY }, tok)).status, 403)
    assert.equal((await as(null, null).delete(BASE + '/github-key', undefined, tok)).status, 403)
    await sql`DELETE FROM ai_access_tokens WHERE id = ${made.id}`
  } finally {
    await sql`DELETE FROM users WHERE id = ${member.id}`
  }
  assert.equal((await sql`SELECT count(*)::int AS n FROM platform_secrets WHERE name = 'github_read_key'`)[0].n, 0)

  const saved = await pa.put(BASE + '/github-key', { key: STANDIN_KEY })
  assert.equal(saved.status, 200)
  assert.equal(saved.json.saved.hint, STANDIN_KEY.slice(-4))
  assert.match(saved.json.saved.updated_by, /test-platform-admin/, 'who saved it')
  assert.equal(new Date(saved.json.expires_at).toISOString(), new Date(gh.expires.replace(' UTC', 'Z').replace(' ', 'T')).toISOString(), 'the expiry GitHub reported')
  assert.ok(saved.json.watching_since)
  assert.ok(!saved.body.includes(STANDIN_KEY), 'never sent back')
  const [stored] = await sql`SELECT value FROM platform_secrets WHERE name = 'github_read_key'`
  assert.ok(!String(stored.value).includes(STANDIN_KEY), 'stored sealed')
  const info = await pa.get(BASE + '/github-key')
  assert.ok(!info.body.includes(STANDIN_KEY))
  assert.equal(info.json.saved.hint, STANDIN_KEY.slice(-4))
})

test('runs: the list with its filters, a run with its jobs, and a job\'s log tail without the key at the storage host', async () => {
  gh.scopes = null
  gh.addRun('ci.yml', makeRun({ id: 801, number: 12, title: 'Main change', created: Date.now() - 30 * 60_000 }))
  gh.setJobs(801, [makeJob({ id: 8011, runId: 801, name: 'Areas', steps: [['The map']] })])
  gh.setLog(8011, '2026-12-19T05:20:00.0000000Z \u001b[36mThe map\u001b[0m\n2026-12-19T05:20:01.0000000Z <b>not html</b>\n')
  gh.addRun('ci.yml', makeRun({ id: 802, number: 13, conclusion: 'failure', branch: 'feature-z', event: 'pull_request', pr: 5, created: Date.now() - 20 * 60_000 }))
  gh.setJobs(802, [makeJob({ id: 8021, runId: 802, name: 'Areas', conclusion: 'failure', steps: [['The map', 'completed', 'failure']] })])
  gh.addRun('ci.yml', makeRun({ id: 803, number: 14, conclusion: 'failure', fork: true, event: 'pull_request', created: Date.now() - 15 * 60_000 }))
  gh.setJobs(803, [makeJob({ id: 8031, runId: 803, name: 'Areas' })])
  gh.setLog(8031, 'a stranger\'s log\n')
  gh.addRun('sim.yml', makeRun({ id: 804, file: 'sim.yml', status: 'in_progress', event: 'schedule', created: Date.now() - 10 * 60_000 }))
  gh.setJobs(804, [makeJob({ id: 8041, runId: 804, name: 'Simulator scenarios (s1-small, chain-small)', status: 'in_progress', steps: [['Scenario s1-small', 'in_progress']] })])
  const out = await pollRuns()
  assert.equal(out.error, undefined)

  const all = await ok(pa.get(BASE + '/runs'))
  assert.deepEqual(all.runs.map(r => r.gh_run_id).sort(), [801, 802, 804], 'forks hidden by default')
  assert.equal(all.forks_30_days, 1)
  assert.deepEqual((await ok(pa.get(BASE + '/runs?forks=only'))).runs.map(r => r.gh_run_id), [803])
  assert.deepEqual((await ok(pa.get(BASE + '/runs?tool=ci&status=failed'))).runs.map(r => r.gh_run_id), [802])
  assert.deepEqual((await ok(pa.get(BASE + '/runs?status=unfinished'))).runs.map(r => r.gh_run_id), [804])
  assert.deepEqual((await ok(pa.get(BASE + '/runs?branch=feature-z'))).runs.map(r => r.gh_run_id), [802])
  assert.equal((await pa.get(BASE + '/runs?tool=nope')).status, 400)
  assert.equal((await pa.get(BASE + '/runs?status=green')).status, 400)

  const failed = all.runs.find(r => r.gh_run_id === 802)
  assert.equal(failed.result_line, 'Failed at The map in Areas')
  assert.equal(failed.links.pr, 'https://github.com/mawegrzyn-ux/macaroonie/pull/5')
  const page = await ok(pa.get(BASE + '/runs/' + failed.id))
  assert.equal(page.run.tool_name, 'CI')
  assert.equal(page.run.jobs[0].steps[0].conclusion, 'failure')
  assert.equal(page.run.jobs[0].html, 'https://github.com/mawegrzyn-ux/macaroonie/actions/runs/802/job/8021')
  assert.equal(page.run.links.run, 'https://github.com/mawegrzyn-ux/macaroonie/actions/runs/802')
  assert.equal((await pa.get(BASE + '/runs/999999')).status, 404)

  const passed = all.runs.find(r => r.gh_run_id === 801)
  gh.storage.length = 0
  const log = await ok(pa.get(BASE + '/runs/' + passed.id + '/log?job=8011'))
  assert.equal(log.text, '2026-12-19T05:20:00.0000000Z The map\n2026-12-19T05:20:01.0000000Z <b>not html</b>\n', 'colours taken out, text kept as text')
  assert.equal(log.html, 'https://github.com/mawegrzyn-ux/macaroonie/actions/runs/801/job/8011')
  assert.equal(gh.storage.length, 1)
  assert.equal(gh.storage[0].auth, null, 'the key stays with the API host')
  assert.equal(gh.refused.length, 0)
  assert.equal((await pa.get(BASE + '/runs/' + passed.id + '/log?job=8021')).status, 404, 'a job of another run')
  // GitHub has a job's log only once the job has finished, and none for a skipped job.
  const going = all.runs.find(r => r.gh_run_id === 804)
  const early = await pa.get(BASE + '/runs/' + going.id + '/log?job=8041')
  assert.equal(early.status, 409)
  assert.match(early.json.error, /until it finishes/)
  assert.equal(gh.requests.filter(r => /jobs\/8041\/logs/.test(r.path)).length, 0, 'not asked of GitHub')
  const skipped = { id: 8019, name: 'Hub', status: 'completed', conclusion: 'skipped', steps: [] }
  const old = { id: 8018, name: 'Old', status: 'completed', conclusion: 'success', completed_at: new Date(Date.now() - 100 * 86_400_000).toISOString(), steps: [] }
  await sql`UPDATE test_runs SET jobs = jobs || ${sql.json([skipped, old])} WHERE id = ${passed.id}`
  const none = await pa.get(BASE + '/runs/' + passed.id + '/log?job=8019')
  assert.equal(none.status, 409)
  assert.match(none.json.error, /skipped, so it has no log/)
  // A finished job's log GitHub doesn't have: kept 90 days only when it is that old.
  assert.equal((await pa.get(BASE + '/runs/' + failed.id + '/log?job=8021')).json.error, 'GitHub has no log for this job.')
  assert.match((await pa.get(BASE + '/runs/' + passed.id + '/log?job=8018')).json.error, /kept 90 days/)

  const fork = (await ok(pa.get(BASE + '/runs?forks=only'))).runs[0]
  const forkPage = await ok(pa.get(BASE + '/runs/' + fork.id))
  assert.deepEqual(forkPage.run.jobs, [])
  assert.equal(forkPage.run.ref, null)
  assert.equal(forkPage.run.links.commit, null)
  const refused = await pa.get(BASE + '/runs/' + fork.id + '/log?job=8031')
  assert.equal(refused.status, 403)
  assert.equal(gh.requests.filter(r => /803/.test(r.path)).length, 0, 'a fork\'s run, jobs and log are never asked for')

  const tools = await ok(pa.get(BASE + '/tools'))
  const ci = tools.tools.find(t => t.id === 'ci')
  assert.equal(ci.latest.gh_run_id, 802)
  assert.equal(ci.latest_main.gh_run_id, 801)
  // Counted as the Trends tab counts its 30 days (toolFigures()): finished runs, a fork's apart.
  assert.deepEqual(ci.last_30_days, { runs: 2, passed: 1, failed: 1, forks: 1 })
  const trends = await ok(pa.get(BASE + '/trends?days=30'))
  const t = trends.tools.find(x => x.id === 'ci')
  assert.deepEqual([t.runs, t.passed, t.failed], [ci.last_30_days.runs, ci.last_30_days.passed, ci.last_30_days.failed])
  assert.equal(tools.tools.find(t => t.id === 'remote-windows').workflow_state, 'disabled_manually')
  assert.equal(tools.tools.find(t => t.id === 'sim').latest.status, 'running')
  assert.equal(tools.watch.key_saved, true)
  assert.ok(tools.watch.polled_at)
})

test('removing the key stops the recording and the log reads', async () => {
  const removed = await ok(pa.delete(BASE + '/github-key'))
  assert.equal(removed.saved, null)
  assert.equal(removed.watch.key_saved, false)
  assert.equal((await sql`SELECT count(*)::int AS n FROM platform_secrets WHERE name = 'github_read_key'`)[0].n, 0)
  const n = gh.requests.length
  assert.deepEqual(await pollRuns(), { skipped: 'no-key' })
  assert.equal(gh.requests.length, n)
  const run = (await ok(pa.get(BASE + '/runs'))).runs.find(r => r.gh_run_id === 801)
  const log = await pa.get(BASE + '/runs/' + run.id + '/log?job=8011')
  assert.equal(log.status, 409)
  assert.match(log.json.error, /No GitHub key is saved/)
})
