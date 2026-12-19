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

import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

export const REPO = 'mawegrzyn-ux/macaroonie'
export const STANDIN_KEY = 'github_pat_standin_' + 'Abc123'.repeat(10)
const BASE = '/repos/' + REPO + '/actions'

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
    repository: { full_name: REPO },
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

export async function startGitHubStandin({ key = STANDIN_KEY, expires = '2027-06-30 12:00:00 UTC', scopes = null, port = 0, storagePort = 0, host = '127.0.0.1' } = {}) {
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
        const next = new URL(req.url, 'http://' + req.headers.host)
        next.searchParams.set('page', String(page + 1))
        extra.link = '<' + next.href + '>; rel="next"'
      }
      const etag = 'W/"' + crypto.createHash('sha1').update(JSON.stringify(body)).digest('hex') + '"'
      if (req.headers['if-none-match'] === etag) return send(304, undefined, { etag, ...extra })
      return send(200, body, { etag, ...extra })
    }
    const p = url.pathname
    let m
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

const CI_JOBS = ['Migrations and API start', 'API tests (part 1 of 4)', 'API tests (part 2 of 4)', 'Areas', 'Shared unit tests', 'The deploy\'s builds (office, kiosk designer demo, till apps)']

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
  s.setJobs(9401, [makeJob({ id: 940100, runId: 9401, name: 'Install on Windows (powershell)', started: now - 3 * 24 * 60 * min }), makeJob({ id: 940101, runId: 9401, name: 'Install on Windows (pwsh)', started: now - 3 * 24 * 60 * min })])
  s.addRun('office-app.yml', makeRun({ id: 9501, file: 'office-app.yml', number: 52, status: 'queued', branch: 'office-push', event: 'pull_request', pr: 657, title: 'Office: push sounds', created: now - 2 * min }))
  for (const [runId, jobs] of s.jobs) for (const j of jobs) if (!s.logs.has(j.id)) {
    s.setLog(j.id, Array.from({ length: 40 }, (_, i) => '2026-12-19T05:20:' + String(i).padStart(2, '0') + '.0000000Z ' + j.name + ': line ' + (i + 1) + ' of run ' + runId).join('\n') + '\n')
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
