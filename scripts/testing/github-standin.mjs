// scripts/testing/github-standin.mjs
//
// A stand-in for GitHub's REST API and its log storage, for the test
// platform's tests and browser checks (docs/TESTING.md Part 1, section 7).
// Nothing here reaches GitHub. Two local servers:
//
//   api      the routes api/src/testing/github.js calls, under
//            /repos/mawegrzyn-ux/macaroonie/actions/: workflows, a workflow's
//            runs (pages with Link, ETag and 304), a run, its jobs (an
//            attempt's too), and a job's log, answered with a 302 to storage.
//            Next links are written as GitHub writes them, under
//            /repositories/<REPO_ID>/, and served there too; /repos/<REPO>
//            answers the repository with its id.
//            Every request needs Authorization: Bearer <key>. Each answer
//            carries the key's expiry, the rate limit left and, when set, the
//            classic key's scopes. `limitNext` answers that many requests
//            with a rate-limit 403.
//   storage  the log host: refuses any request that carries Authorization
//            (and records it in `refused`), answers Range: bytes=-N with the
//            last N bytes (206), or ignores Range when `ignoreRange` is set.
//
// In a test:
//   const gh = await startGitHubStandin()
//   process.env.GITHUB_API_URL = gh.url             (read only under NODE_ENV=test)
//   gh.addRun('ci.yml', makeRun({ id: 1, ... }))      gh.setJobs(1, [makeJob(...)])
//   gh.setLog(11, 'text')                             gh.requests, gh.storage, gh.refused
//
// From the command line, for a browser check (prints the URL and the key):
//   node scripts/testing/github-standin.mjs serve [--port 3072] [--scenario browser]
// The browser scenario's CI and Windows logs carry result lines made from
// real files of this checkout (their tests as the lister reads them), so the
// Tests tab shows last results on main for files it lists.

import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { readTests, countOf } from './catalogue.mjs'

export const REPO = 'mawegrzyn-ux/macaroonie'
export const REPO_ID = 1234567
export const STANDIN_KEY = 'github_pat_standin_' + 'Abc123'.repeat(10)
const BASE = '/repos/' + REPO + '/actions'
const CANONICAL = '/repositories/' + REPO_ID

const iso = d => new Date(d).toISOString().replace(/\.\d{3}Z$/, 'Z')

/** A run as GitHub's API gives it. */
export function makeRun({
  id, file = 'ci.yml', name = null, number = id, attempt = 1, status = 'completed', conclusion = 'success',
  branch = 'main', sha = null, event = 'push', fork = false, title = 'A commit', actor = 'someone',
  created = Date.now() - 600_000, started = null, updated = null, pr = null,
}) {
  const repoName = fork ? 'stranger/macaroonie' : REPO
  return {
    id, name: name || file.replace(/\.ya?ml$/, ''), run_number: number, run_attempt: attempt,
    event, status, conclusion: status === 'completed' ? conclusion : null,
    head_branch: branch, head_sha: sha || crypto.createHash('sha1').update('c' + id).digest('hex'),
    display_title: title, path: '.github/workflows/' + file,
    actor: { login: actor }, triggering_actor: { login: actor },
    created_at: iso(created), run_started_at: iso(started ?? created + 5_000),
    updated_at: iso(updated ?? (status === 'completed' ? created + 300_000 : Date.now())),
    pull_requests: pr && !fork ? [{ number: pr }] : [],
    head_repository: { full_name: repoName },
    repository: { id: REPO_ID, full_name: REPO },
    html_url: 'https://github.com/' + REPO + '/actions/runs/' + id,
  }
}

/** A job of a run, with its steps: [[name, status, conclusion], ...]. */
export function makeJob({ id, runId, name, status = 'completed', conclusion = 'success', steps = [], started = Date.now() - 300_000, completed = null }) {
  return {
    id, run_id: runId, name, status, conclusion: status === 'completed' ? conclusion : null,
    started_at: iso(started), completed_at: status === 'completed' ? iso(completed ?? started + 120_000) : null,
    steps: steps.map(([n, s = 'completed', c = 'success'], i) => ({
      number: i + 1, name: n, status: s, conclusion: s === 'completed' ? c : null,
      started_at: iso(started + i * 1000), completed_at: s === 'completed' ? iso(started + i * 1000 + 900) : null,
    })),
  }
}

/** GitHub's expiry header for a key that lasts `days` from now ('YYYY-MM-DD HH:MM:SS UTC'). */
export const expiresIn = (days = 90) => new Date(Date.now() + days * 86_400_000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'

// The key's expiry moves with the clock: a fixed date passes, and from about two weeks
// before it the job mails a warning and the tests that don't expect one fail.
export async function startGitHubStandin({ key = STANDIN_KEY, expires = expiresIn(90), scopes = null, port = 0, storagePort = 0, host = '127.0.0.1' } = {}) {
  const s = {
    key, expires, scopes,
    workflows: [],
    runs: new Map(),      // file -> runs, newest first
    jobs: new Map(),      // run id -> jobs
    logs: new Map(),      // job id -> text
    requests: [],         // { method, path, auth }
    storage: [],          // { path, range, auth }
    refused: [],          // storage requests that carried Authorization
    limitNext: 0,
    ignoreRange: false,
    rateLeft: 4999,
  }
  s.addWorkflow = (file, name, state = 'active') => {
    const at = s.workflows.findIndex(w => w.path === '.github/workflows/' + file)
    const wf = { id: 1000 + s.workflows.length, name, path: '.github/workflows/' + file, state }
    if (at >= 0) s.workflows[at] = { ...s.workflows[at], state } ; else s.workflows.push(wf)
  }
  s.addRun = (file, run) => {
    const list = (s.runs.get(file) || []).filter(r => r.id !== run.id)
    list.push(run)
    list.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
    s.runs.set(file, list)
    return run
  }
  s.setJobs = (runId, jobs) => { s.jobs.set(Number(runId), jobs) }
  s.setLog = (jobId, text) => { s.logs.set(Number(jobId), text) }
  s.findRun = id => [...s.runs.values()].flat().find(r => r.id === Number(id)) || null
  /** Back to empty between tests (the same servers and key). */
  s.reset = () => {
    s.workflows = []; s.runs.clear(); s.jobs.clear(); s.logs.clear()
    s.requests.length = 0; s.storage.length = 0; s.refused.length = 0
    s.limitNext = 0; s.ignoreRange = false; s.expires = expires; s.scopes = scopes; s.key = key
  }

  const storage = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const entry = { path: url.pathname, range: req.headers.range || null, auth: req.headers.authorization || null }
    s.storage.push(entry)
    if (req.headers.authorization) {
      s.refused.push(entry)
      res.writeHead(400, { 'content-type': 'text/plain' })
      return res.end('The key was sent to the storage host.')
    }
    const m = /^\/logs\/(\d+)$/.exec(url.pathname)
    const text = m ? s.logs.get(Number(m[1])) : undefined
    if (text === undefined || url.searchParams.get('sig') !== 'standin') { res.writeHead(404); return res.end('not found') }
    const buf = Buffer.from(text, 'utf8')
    const range = /^bytes=-(\d+)$/.exec(req.headers.range || '')
    if (range && !s.ignoreRange) {
      const n = Math.min(Number(range[1]), buf.length)
      const start = buf.length - n
      res.writeHead(206, { 'content-type': 'text/plain', 'content-range': 'bytes ' + start + '-' + (buf.length - 1) + '/' + buf.length })
      return res.end(buf.subarray(start))
    }
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end(buf)
  })

  let storageUrl = ''
  const api = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    s.requests.push({ method: req.method, path: url.pathname + url.search, auth: req.headers.authorization || null })
    const headers = {
      'content-type': 'application/json',
      'x-ratelimit-remaining': String(Math.max(0, s.rateLeft--)),
      'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600),
    }
    if (s.expires) headers['github-authentication-token-expiration'] = s.expires
    if (s.scopes != null) headers['x-oauth-scopes'] = s.scopes
    const send = (status, body, extra = {}) => {
      res.writeHead(status, { ...headers, ...extra })
      res.end(body === undefined ? '' : JSON.stringify(body))
    }
    if (req.headers.authorization !== 'Bearer ' + s.key) return send(401, { message: 'Bad credentials' })
    if (s.limitNext > 0) {
      s.limitNext--
      return send(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 120) })
    }
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
    const per = Math.max(1, Math.min(100, Number(url.searchParams.get('per_page')) || 30))
    const paged = (field, all) => {
      const body = { total_count: all.length, [field]: all.slice((page - 1) * per, page * per) }
      const extra = {}
      if (page * per < all.length) {
        // GitHub writes next links under the repository's numeric id.
        const next = new URL(req.url, 'http://' + req.headers.host)
        next.pathname = next.pathname.replace('/repos/' + REPO + '/', CANONICAL + '/')
        next.searchParams.set('page', String(page + 1))
        extra.link = '<' + next.href + '>; rel="next"'
      }
      const etag = 'W/"' + crypto.createHash('sha1').update(JSON.stringify(body)).digest('hex') + '"'
      if (req.headers['if-none-match'] === etag) return send(304, undefined, { etag, ...extra })
      return send(200, body, { etag, ...extra })
    }
    const p = url.pathname.startsWith(CANONICAL + '/') ? '/repos/' + REPO + url.pathname.slice(CANONICAL.length) : url.pathname
    let m
    if (p === '/repos/' + REPO) return send(200, { id: REPO_ID, full_name: REPO })
    if (p === BASE + '/workflows') return paged('workflows', s.workflows)
    if ((m = /^\/workflows\/([A-Za-z0-9_.-]+)\/runs$/.exec(p.slice(BASE.length))) && p.startsWith(BASE)) return paged('workflow_runs', s.runs.get(m[1]) || [])
    if ((m = new RegExp('^' + BASE + '/runs/(\\d+)$').exec(p))) {
      const run = s.findRun(m[1])
      return run ? send(200, run) : send(404, { message: 'Not Found' })
    }
    if ((m = new RegExp('^' + BASE + '/runs/(\\d+)(?:/attempts/(\\d+))?/jobs$').exec(p))) {
      if (!s.findRun(m[1])) return send(404, { message: 'Not Found' })
      return paged('jobs', s.jobs.get(Number(m[1])) || [])
    }
    if ((m = new RegExp('^' + BASE + '/jobs/(\\d+)/logs$').exec(p))) {
      if (!s.logs.has(Number(m[1]))) return send(404, { message: 'Not Found' })
      return send(302, undefined, { location: storageUrl + '/logs/' + m[1] + '?sig=standin' })
    }
    return send(404, { message: 'Not Found' })
  })

  const listen = (srv, p) => new Promise((resolve, reject) => {
    srv.once('error', reject)
    srv.listen(p, host, () => resolve(srv.address().port))
  })
  const sp = await listen(storage, storagePort)
  storageUrl = 'http://' + host + ':' + sp
  const ap = await listen(api, port)
  s.url = 'http://' + host + ':' + ap
  s.storageUrl = storageUrl
  s.close = () => Promise.all([new Promise(r => api.close(r)), new Promise(r => storage.close(r))])
  return s
}

// ── A scenario for the browser check: each kind of run the pages show ──

const CI_JOBS = ['Migrations and API start', 'API tests (part 1 of 4)', 'API tests (part 2 of 4)', 'Areas (map, imports, what this changes)', 'Shared unit tests', 'The deploy\'s builds (office, kiosk designer demo, till apps)']
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const stamp = (i = 0) => '2026-12-19T05:20:' + String(i % 60).padStart(2, '0') + '.0000000Z '

/**
 * A CI step's result line (scripts/testing/tests-result.mjs's shape) for
 * real files of this checkout: [[file, suite, { fail: [names], skip: [names], short: n, error }]].
 * Each file's tests are the lister's; a file that is gone is left out.
 */
export function testsLine(step, files, sha = null, moment = null) {
  const counts = { tests: 0, passed: 0, failed: 0, skipped: 0, todo: 0, files: 0, files_failed: 0 }
  const out = { kind: 'tests', v: 1, step, sha, counts, ms: 0, files: [], failures: [], failures_total: 0, skips: [], skips_total: 0 }
  if (moment) out.moment = moment
  for (const [f, suite, o = {}] of files) {
    let rows
    try { rows = readTests(fs.readFileSync(path.join(ROOT, f), 'utf8')).tests } catch { continue }
    const listed = rows.reduce((n, t) => n + countOf(t), 0)
    const fail = (o.fail || []).filter(n => rows.some(t => t.name === n))
    const skip = (o.skip || []).filter(n => rows.some(t => t.name === n))
    const reported = listed - (o.short || 0)
    const row = { f, s: suite, p: reported - fail.length - skip.length, x: fail.length, k: skip.length, t: 0, l: listed, ms: 40 * reported }
    out.files.push(row)
    for (const n of fail) {
      const t = rows.find(x => x.name === n)
      out.failures.push({ f, n, k: 'test', at: t.line + 2, e: o.error || 'AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:\n\n2 !== 3' })
    }
    for (const n of skip) out.skips.push({ f, n, k: 'skipped', r: 'needs a Windows machine' })
    counts.tests += reported; counts.passed += row.p; counts.failed += row.x; counts.skipped += row.k; counts.files++
    out.ms += row.ms
  }
  out.failures_total = out.failures.length
  out.skips_total = out.skips.length
  return 'TESTPLAT-RESULT ' + JSON.stringify(out)
}

/** A log of a CI test job: some spec lines, then the step's result lines. */
const testsLog = (job, lines) => [stamp(0) + job + ': ▶ the tests', stamp(1) + 'ℹ tests and suites as Node prints them', ...lines.map((l, i) => stamp(2 + i) + l), stamp(9) + 'Post job cleanup.'].join('\n') + '\n'

/**
 * A Windows installer test's log: each check's TESTPLAT-CHECK line from the
 * script's Check calls (its line and text), then the result line, unless the
 * script stops at `stopAt` (a check's text): then no result line, as when it throws.
 */
export function checksLog(script, shell, { fail = [], stopAt = null } = {}) {
  const src = fs.readFileSync(path.join(ROOT, script), 'utf8').split('\n')
  const checks = []
  const lines = []
  let step = ''
  src.forEach((l, i) => {
    const st = /^\s*Step\s+(['"])(.*)\1\s*$/.exec(l)
    if (st) { step = st[2]; return }
    if (!/^\s*Check\s/.test(l)) return
    const strings = [...l.matchAll(/'([^']*)'|"([^"]*)"/g)]
    const text = (strings.at(-1)?.[1] ?? strings.at(-1)?.[2] ?? 'check').replace(/\$\(.*?\)/g, 'x')
    if (stopAt && checks.some(c => c.text === stopAt)) return
    const c = { step, text, ok: !fail.includes(text), line: i + 1 }
    checks.push(c)
    lines.push((c.ok ? '  ok   ' : '  FAIL ') + text, 'TESTPLAT-CHECK ' + JSON.stringify(c))
  })
  if (!stopAt) lines.push('', 'TESTPLAT-RESULT ' + JSON.stringify({ kind: 'checks', v: 1, script, shell, checks }))
  else lines.push('Exception: the hub did not answer on :9180')
  return lines.map((l, i) => stamp(i) + l).join('\n') + '\n'
}

/** The fake-clock sweep's moments, as the matrix of .github/workflows/fake-clock.yml names them. */
export const CLOCK_MOMENTS = [
  { id: 'midnight', at: '2027-01-01 00:02:00', label: 'after midnight' },
  { id: 'early', at: '2027-01-14 03:30:00', label: '03:30' },
  { id: 'monday', at: '2027-01-11 00:05:00', label: 'Monday 00:05' },
  { id: 'clock-change', at: '2027-03-28 01:05:00', label: 'clock change' },
  { id: 'bst-evening', at: '2027-06-27 23:30:00', label: 'summer 23:30' },
]
export const CLOCK_PARTS = 4
/** Real API test files, one per part. */
const CLOCK_FILES = ['api/test/testing-runs.test.mjs', 'api/test/testing-tests.test.mjs', 'api/test/testing-refresh.test.mjs', 'api/test/testing-runs-routes.test.mjs']
export const clockJobName = (m, part) => 'Risky hours (' + m.label + ', part ' + part + ' of ' + CLOCK_PARTS + ')'

/**
 * A fake-clock sweep's jobs and logs for run `runId`: every moment and part,
 * each job's log ending with its step's line for its moment. fail: { [moment
 * id]: { part, tests: n } } fails the first n tests of that part's file;
 * broken: [[moment id, part]] fails the job before its tests (no tests, the
 * reporter's error); cancelled: [[moment id, part]] leaves no line.
 */
export function setClockRun(s, runId, { started = Date.now() - 50 * 60_000, fail = {}, broken = [], cancelled = [] } = {}) {
  const jobs = []
  const has = (list, m, part) => list.some(([id, p]) => id === m.id && p === part)
  let id = runId * 100
  for (const m of CLOCK_MOMENTS) {
    for (let part = 1; part <= CLOCK_PARTS; part++) {
      const jobId = id++
      const f = fail[m.id]?.part === part ? fail[m.id] : null
      const off = has(cancelled, m, part)
      const bad = has(broken, m, part)
      const conclusion = off ? 'cancelled' : f || bad ? 'failure' : 'success'
      jobs.push(makeJob({
        id: jobId, runId, name: clockJobName(m, part), conclusion, started: started + part * 1000, completed: started + (24 + 2 * part) * 60_000,
        steps: [['Set up job'], ['Run actions/checkout@v4'], ['What the fake-clock scripts need'], ['Tests at the moment', 'completed', conclusion], ['Complete job']],
      }))
      const moment = { ...m, part, parts: CLOCK_PARTS }
      if (off) { s.setLog(jobId, stamp(0) + 'The operation was canceled.\n'); continue }
      if (bad) {
        s.setLog(jobId, testsLog(clockJobName(m, part), ['migrate failed: /tmp/fakeclock-part' + part + '.log',
          'TESTPLAT-RESULT ' + JSON.stringify({ kind: 'tests', v: 1, step: 'clock-' + m.id + '-' + part, moment, counts: { tests: 0, passed: 0, failed: 0, skipped: 0, todo: 0, files: 0, files_failed: 0 }, files: [], failures: [], skips: [], error: 'The reporter wrote nothing: the tests did not start, or stopped before the first one ended.' })]))
        continue
      }
      const file = CLOCK_FILES[(part - 1) % CLOCK_FILES.length]
      let names = []
      if (f) { try { names = readTests(fs.readFileSync(path.join(ROOT, file), 'utf8')).tests.slice(0, f.tests || 1).map(t => t.name) } catch { names = [] } }
      s.setLog(jobId, testsLog(clockJobName(m, part), [testsLine('clock-' + m.id + '-' + part, [[file, 'api', { fail: names, error: 'AssertionError [ERR_ASSERTION]: the trading day at ' + m.at + ' was not the one expected' }]], null, moment)]))
    }
  }
  s.setJobs(runId, jobs)
  return jobs
}

/** Passed, failed, running and fork runs of the tools, with jobs and a simulator result line. */
export function browserScenario(s, now = Date.now()) {
  const min = 60_000
  for (const [file, name] of [['ci.yml', 'CI'], ['deploy.yml', 'Deploy'], ['sim.yml', 'Simulator'], ['hub-windows.yml', 'Hub on Windows'],
    ['remote-windows.yml', 'Remote on Windows'], ['android-app.yml', 'Android app'], ['office-app.yml', 'Office app']]) s.addWorkflow(file, name)
  s.addWorkflow('remote-windows.yml', 'Remote on Windows', 'disabled_manually')
  const ciJobs = (runId, failAt = null, running = false) => CI_JOBS.map((n, i) => makeJob({
    id: runId * 100 + i, runId, name: n,
    status: running && i >= 3 ? (i === 3 ? 'in_progress' : 'queued') : 'completed',
    conclusion: failAt === i ? 'failure' : 'success',
    started: now - 20 * min + i * 1000,
    steps: [['Set up job'], ['Run actions/checkout@v4'], [i === 2 && failAt === 2 ? 'Tests' : n.startsWith('The deploy') ? 'The office and the kiosk designer demo' : 'Run'
      , running && i === 3 ? 'in_progress' : 'completed', failAt === i ? 'failure' : 'success'], ['Complete job', running && i >= 3 ? 'queued' : 'completed']],
  }))
  // CI: passed on main, failed on a pull request, running on a branch, and a fork's.
  s.addRun('ci.yml', makeRun({ id: 9101, file: 'ci.yml', number: 801, title: 'Stock: returns to suppliers (purchasing)', created: now - 180 * min }))
  s.setJobs(9101, ciJobs(9101))
  s.addRun('ci.yml', makeRun({ id: 9102, file: 'ci.yml', number: 802, conclusion: 'failure', branch: 'vouchers-d3', event: 'pull_request', pr: 655, title: 'Vouchers: card batches by venue', created: now - 90 * min }))
  s.setJobs(9102, ciJobs(9102, 2))
  s.addRun('ci.yml', makeRun({ id: 9103, file: 'ci.yml', number: 803, status: 'in_progress', branch: 'testing-w1', event: 'pull_request', pr: 656, title: 'Testing: monitor and report', created: now - 6 * min }))
  s.setJobs(9103, ciJobs(9103, null, true))
  s.addRun('ci.yml', makeRun({ id: 9104, file: 'ci.yml', number: 804, conclusion: 'failure', branch: 'patch-1', event: 'pull_request', fork: true, title: 'A stranger\'s change', created: now - 40 * min }))
  // The tests' result lines (C2): runs on main set each test's last result.
  // Run 799 failed on main a day ago; 801 passed; 805, the newest, failed.
  s.addRun('ci.yml', makeRun({ id: 9099, file: 'ci.yml', number: 799, conclusion: 'failure', title: 'Menus: print designer fonts', created: now - 26 * 60 * min }))
  s.setJobs(9099, ciJobs(9099, 4))
  s.addRun('ci.yml', makeRun({ id: 9105, file: 'ci.yml', number: 805, conclusion: 'failure', title: 'Vouchers: card batches by venue', created: now - 50 * min }))
  s.setJobs(9105, ciJobs(9105, 2))
  const apiFiles = ['api/test/testing-runs.test.mjs', 'api/test/testing-tests.test.mjs', 'api/test/testing-refresh.test.mjs']
  const routes = 'api/test/testing-runs-routes.test.mjs'
  const shared = ['shared/test/allergenCheck.test.mjs', 'shared/test/blockAnchors.test.mjs', 'shared/test/blockChanges.test.mjs']
  const lister = ['scripts/testing/test/catalogue.test.mjs', 'scripts/testing/test/sim-result.test.mjs']
  const firstOf = f => { try { return readTests(fs.readFileSync(path.join(ROOT, f), 'utf8')).tests[0]?.name } catch { return null } }
  const ciLogs = (runId, o = {}) => {
    s.setLog(runId * 100 + 1, testsLog('API tests (part 1 of 4)', [testsLine('api-1', apiFiles.map(f => [f, 'api']))]))
    s.setLog(runId * 100 + 2, testsLog('API tests (part 2 of 4)', [testsLine('api-2', [[routes, 'api', o.routes || {}], ['api/test/testing-runs-tools.test.mjs', 'api', o.tools || {}]])]))
    s.setLog(runId * 100 + 3, testsLog('Areas (map, imports, what this changes)', [testsLine('lister', lister.map(f => [f, 'testing-lister']))]))
    s.setLog(runId * 100 + 4, testsLog('Shared unit tests', [
      testsLine('shared', shared.map((f, i) => [f, 'shared', i === 0 ? o.shared || {} : {}])),
      testsLine('hub', [['hub/test/hub.test.mjs', 'hub']]),
    ]))
  }
  ciLogs(9099, { shared: { fail: [firstOf(shared[0])], error: 'TypeError: Cannot read properties of undefined (reading \'allergens\')\n    at checkDish (shared/allergenCheck.js:41:18)' } })
  ciLogs(9101, { tools: { skip: [firstOf('api/test/testing-runs-tools.test.mjs')] } })
  ciLogs(9105, { routes: { fail: [firstOf(routes)], short: 1 } })
  ciLogs(9102, { routes: { fail: [firstOf(routes), 'removing the key stops the recording and the log reads'] } })
  // Deploys: one passed, one failed.
  s.addRun('deploy.yml', makeRun({ id: 9201, file: 'deploy.yml', number: 310, title: 'Stock: returns to suppliers (purchasing)', created: now - 170 * min }))
  s.setJobs(9201, [makeJob({ id: 920100, runId: 9201, name: 'deploy', started: now - 170 * min, steps: [['Set up job'], ['Deploy via SSH'], ['Complete job']] })])
  s.addRun('deploy.yml', makeRun({ id: 9200, file: 'deploy.yml', number: 309, conclusion: 'failure', title: 'Menus: print designer fonts', created: now - 26 * 60 * min }))
  s.setJobs(9200, [makeJob({ id: 920000, runId: 9200, name: 'deploy', conclusion: 'failure', started: now - 26 * 60 * min, steps: [['Set up job'], ['Deploy via SSH', 'completed', 'failure'], ['Complete job']] })])
  // The simulator, last night, with its result line.
  s.addRun('sim.yml', makeRun({ id: 9301, file: 'sim.yml', number: 41, event: 'schedule', title: 'Simulator', created: now - 14 * 60 * min }))
  s.setJobs(9301, [makeJob({ id: 930100, runId: 9301, name: 'Simulator scenarios (s1-small, chain-small)', started: now - 14 * 60 * min, steps: [['Set up job'], ['Scenario s1-small'], ['Scenario chain-small'], ['Result line for the Testing page'], ['Complete job']] })])
  const checks = ['Set-up', 'Bookings', 'Checks', 'Events', 'Kitchen', 'The Z', 'HTTP'].map((n, i) => ({ id: 'A' + (i + 1), name: n, ok: true, mismatches: 0 }))
  const result = {
    kind: 'sim', v: 1, scenarios: [
      { name: 'chain-small', scenario: 'chain-small', ok: true, exit_code: 0, seed: '42', run_id: '20261219T051700-42', checks: [...checks, { id: 'C1', name: 'Chain set-up', ok: true, mismatches: 0 }], failed: [], mismatches: [], mismatches_total: 0, timings: { set_up_ms: 8100, service_ms: 120400, total_ms: 141200 }, p95_ms: 92.4 },
      { name: 's1-small', scenario: 'friday-small', ok: true, exit_code: 0, seed: '42', run_id: '20261219T051930-42', checks, failed: [], mismatches: [], mismatches_total: 0, timings: { set_up_ms: 5200, service_ms: 120100, total_ms: 133800 }, p95_ms: 89.1 },
    ],
  }
  s.setLog(930100, '2026-12-19T05:20:00.0000000Z Scenario s1-small\n2026-12-19T05:24:00.0000000Z TESTPLAT-RESULT ' + JSON.stringify(result) + '\n2026-12-19T05:24:01.0000000Z Post job cleanup.\n')
  // Hub on Windows passed; the Office app is waiting for a runner.
  s.addRun('hub-windows.yml', makeRun({ id: 9401, file: 'hub-windows.yml', number: 77, branch: 'main', title: 'Hub: tray icon', created: now - 3 * 24 * 60 * min }))
  s.setJobs(9401, [makeJob({ id: 940100, runId: 9401, name: 'Windows installer (powershell)', started: now - 3 * 24 * 60 * min }), makeJob({ id: 940101, runId: 9401, name: 'Windows installer (pwsh)', started: now - 3 * 24 * 60 * min })])
  const hubScript = 'hub/test/windows/install-test.ps1'
  s.setLog(940100, checksLog(hubScript, 'powershell'))
  s.setLog(940101, checksLog(hubScript, 'pwsh'))
  // A pull request's run: one check failed in Windows PowerShell; PowerShell 7 stopped before its end.
  s.addRun('hub-windows.yml', makeRun({ id: 9402, file: 'hub-windows.yml', number: 78, conclusion: 'failure', branch: 'hub-tray', event: 'pull_request', pr: 658, title: 'Hub: tray icon menu', created: now - 30 * min }))
  s.setJobs(9402, [makeJob({ id: 940200, runId: 9402, name: 'Windows installer (powershell)', conclusion: 'failure', started: now - 30 * min }), makeJob({ id: 940201, runId: 9402, name: 'Windows installer (pwsh)', conclusion: 'failure', started: now - 30 * min })])
  s.setLog(940200, checksLog(hubScript, 'powershell', { fail: ['it asked the cloud for a code'] }))
  s.setLog(940201, checksLog(hubScript, 'pwsh', { stopAt: 'it asked the cloud for a code' }))
  s.addRun('office-app.yml', makeRun({ id: 9501, file: 'office-app.yml', number: 52, status: 'queued', branch: 'office-push', event: 'pull_request', pr: 657, title: 'Office: push sounds', created: now - 2 * min }))
  trendsScenario(s, now, result)
  for (const [runId, jobs] of s.jobs) for (const j of jobs) if (!s.logs.has(j.id)) {
    s.setLog(j.id, Array.from({ length: 40 }, (_, i) => '2026-12-19T05:20:' + String(i).padStart(2, '0') + '.0000000Z ' + j.name + ': line ' + (i + 1) + ' of run ' + runId).join('\n') + '\n')
  }
}

/**
 * Wave 2's runs for the Trends tab and the Platform page's "Tests last
 * night": six more nights of the simulator (its p95 moving, one night
 * failing), the fake clock two nights (the one before passed, last night
 * 03:30 failing in part 2), and CI on main over the last two weeks, each of
 * its parts taking its own time. Runs older than CI's 9099, so the Tests
 * tab's last results on main stay 9105's.
 */
function trendsScenario(s, now, simResult) {
  const min = 60_000
  const h = 60 * min
  s.addWorkflow('fake-clock.yml', 'Fake clock (risky hours)')
  const chain = [88.0, 95.2, 131.5, 90.3, 86.9, 93.8]
  const small = [84.0, 86.5, 97.0, 85.2, 83.1, 88.7]
  for (let k = 1; k <= 6; k++) {
    const id = 9301 + k
    const created = now - (14 + 24 * k) * h
    const failed = k === 3
    s.addRun('sim.yml', makeRun({ id, file: 'sim.yml', number: 41 - k, event: 'schedule', title: 'Simulator', conclusion: failed ? 'failure' : 'success', created, updated: created + (21 + k) * min }))
    s.setJobs(id, [makeJob({ id: id * 100, runId: id, name: 'Simulator scenarios (s1-small, chain-small)', conclusion: failed ? 'failure' : 'success', started: created + 10_000, completed: created + (21 + k) * min, steps: [['Set up job'], ['Scenario s1-small'], ['Scenario chain-small'], ['Result line for the Testing page'], ['Complete job']] })])
    const r = JSON.parse(JSON.stringify(simResult))
    r.scenarios[0].p95_ms = chain[k - 1]
    r.scenarios[1].p95_ms = small[k - 1]
    if (failed) { r.scenarios[0].ok = false; r.scenarios[0].exit_code = 1 }
    s.setLog(id * 100, stamp(0) + 'Scenario s1-small\n' + stamp(1) + 'TESTPLAT-RESULT ' + JSON.stringify(r) + '\n')
  }
  // The fake clock: the night before last passed; last night 03:30 failed in part 2.
  const before = now - 41 * h
  s.addRun('fake-clock.yml', makeRun({ id: 9600, file: 'fake-clock.yml', number: 1, event: 'schedule', title: 'Fake clock (risky hours)', created: before, updated: before + 38 * min }))
  setClockRun(s, 9600, { started: before + 10_000 })
  const last = now - 17 * h
  s.addRun('fake-clock.yml', makeRun({ id: 9601, file: 'fake-clock.yml', number: 2, event: 'schedule', conclusion: 'failure', title: 'Fake clock (risky hours)', created: last, updated: last + 36 * min }))
  setClockRun(s, 9601, { started: last + 10_000, fail: { early: { part: 2, tests: 1 } } })
  // CI on main, a run every other day: each part its own time, the second API part the slowest.
  const secs = [[95, 105, 88, 110, 99, 92], [410, 455, 398, 470, 425, 440], [520, 560, 505, 610, 540, 575], [40, 46, 38, 52, 44, 41], [130, 142, 126, 150, 138, 133], [300, 318, 296, 340, 305, 322]]
  for (let k = 0; k < 6; k++) {
    const id = 9090 - k
    const created = now - (2 + 2 * k) * 24 * h - 3 * h
    const fail = k === 2 ? 2 : null
    s.addRun('ci.yml', makeRun({ id, file: 'ci.yml', number: 798 - k, conclusion: fail != null ? 'failure' : 'success', title: 'An earlier change ' + (k + 1), created, updated: created + 11 * min }))
    s.setJobs(id, CI_JOBS.map((n, i) => makeJob({ id: id * 100 + i, runId: id, name: n, conclusion: fail === i ? 'failure' : 'success', started: created + 10_000, completed: created + 10_000 + secs[i][k] * 1000, steps: [['Set up job'], ['Run'], ['Complete job']] })))
  }
}

async function serve(argv) {
  const arg = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : dflt }
  const s = await startGitHubStandin({ port: Number(arg('port', 3072)), storagePort: Number(arg('storage-port', 0)) })
  if (arg('scenario', 'browser') === 'browser') browserScenario(s)
  console.log(JSON.stringify({ url: s.url, storage: s.storageUrl, key: s.key }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href && process.argv[2] === 'serve') {
  serve(process.argv.slice(3)).catch(err => { console.error(err); process.exit(1) })
}
