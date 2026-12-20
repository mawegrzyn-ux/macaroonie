// src/testing/github.js
//
// The GitHub client of the test platform (docs/TESTING.md Part 1, section 6):
// plain fetch with the read-only key saved on the Testing page
// (services/testingKey.js). It reads only this repository's Actions:
// workflows, runs, a run's jobs and a job's log. The repository and, in
// production, the host api.github.com are fixed in code. A base URL from
// GITHUB_API_URL is taken only under NODE_ENV=test, for the stand-in server
// the tests run (scripts/testing/github-standin.mjs).
//
//   github(key)            a client: { workflows, runs, run, jobs, jobLog, check, meta }
//   GitHubError            kind: key (refused), forbidden, not_found, rate
//                          (with resetAt), network, answer
//   tokenExpiry(header)    GitHub's github-authentication-token-expiration
//                          header as a Date, or null
//
// Rate limits: a 403 or 429 that GitHub marks as a limit (x-ratelimit-
// remaining 0, retry-after, or a secondary limit message) throws kind
// 'rate' with resetAt, and the job waits until then (backoff_until).
// ETags: a list read with an etag answers { notModified: true } on 304,
// which GitHub does not count against the limit.
// Pages: Link rel="next" is followed only on the same host and only under
// this repository, so the key is never sent anywhere else. GitHub writes its
// next links in the canonical /repositories/<numeric id>/ form: that id is
// taken from a run's own answer (its repository, when it is this one), or
// read once from /repos/<this repository>, and only that id is followed.
// Logs: GitHub answers a job's log with a redirect to a storage host. The
// redirect is followed by hand without the Authorization header, asking for
// the last LOG_TAIL_BYTES only (Range), and the body is read keeping no more
// than that. The caller reads logs only of this repository's runs, never a
// fork's (services/testingRuns.js).

import { env } from '../config/env.js'
import { REPOSITORY } from './tools.js'

export const GITHUB_API = 'https://api.github.com'
export const LOG_TAIL_BYTES = 5 * 1024 * 1024
/** A log served without honouring Range is read this far at most, keeping its tail. */
export const LOG_READ_LIMIT = 64 * 1024 * 1024
const TIMEOUT_MS = 20_000
const LOG_TIMEOUT_MS = 60_000
const AGENT = 'macaroonie-test-platform'

/** The API's base: api.github.com, or the stand-in under the tests. */
export function apiBase() {
  if (env.NODE_ENV === 'test' && env.GITHUB_API_URL) return env.GITHUB_API_URL.replace(/\/+$/, '')
  return GITHUB_API
}

export class GitHubError extends Error {
  constructor(message, { kind = 'answer', status = null, resetAt = null } = {}) {
    super(message)
    this.name = 'GitHubError'
    this.kind = kind
    this.status = status
    this.resetAt = resetAt
  }
}

/** '2027-01-19 12:00:00 UTC' (or +0000, or ISO) as a Date; null when absent or unreadable. */
export function tokenExpiry(value) {
  const m = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d(?::\d\d)?)\s*(UTC|Z|[+-]\d\d:?\d\d)?$/.exec(String(value || '').trim())
  if (!m) return null
  let zone = m[3] || 'Z'
  if (zone === 'UTC') zone = 'Z'
  else if (/^[+-]\d{4}$/.test(zone)) zone = zone.slice(0, 3) + ':' + zone.slice(3)
  const d = new Date(m[1] + 'T' + m[2] + zone)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Scopes a classic key may have and still only read (x-oauth-scopes). Fine-grained keys send none. */
const READ_SCOPES = /^(read:[a-z_]+|user:email)$/
export function writeScopes(header) {
  if (header == null) return []
  return String(header).split(',').map(s => s.trim()).filter(Boolean).filter(s => !READ_SCOPES.test(s))
}

const id = v => {
  const n = Number(v)
  if (!Number.isSafeInteger(n) || n <= 0) throw new GitHubError('Not a GitHub id: ' + String(v).slice(0, 40), { kind: 'answer' })
  return n
}
const workflowFile = f => {
  if (!/^[A-Za-z0-9_.-]+\.ya?ml$/.test(String(f))) throw new GitHubError('Not a workflow file: ' + String(f).slice(0, 60), { kind: 'answer' })
  return f
}

function rateReset(res, at = Date.now()) {
  const after = Number(res.headers.get('retry-after'))
  if (Number.isFinite(after) && after > 0) return new Date(at + after * 1000)
  const reset = Number(res.headers.get('x-ratelimit-reset'))
  if (Number.isFinite(reset) && reset > 0) return new Date(Math.max(reset * 1000, at + 1000))
  return new Date(at + 60_000)   // a secondary limit with no time given: a minute, as GitHub advises
}

/** The next link of a Link header on `origin`, as a URL, or null. */
function nextUrl(link, origin) {
  const m = /<([^>]+)>\s*;\s*rel="next"/.exec(String(link || ''))
  if (!m) return null
  let url
  try { url = new URL(m[1]) } catch { return null }
  return url.origin === origin ? url : null
}

/** The numeric repository id a next link names (/repositories/<id>/...), or null. */
export function pageRepositoryId(link, origin) {
  const m = /^\/repositories\/(\d{1,15})\//.exec(nextUrl(link, origin)?.pathname || '')
  return m ? Number(m[1]) : null
}

/**
 * The next page's address from a Link header, only on `origin` and only under
 * this repository: /repos/<this repository>/, or /repositories/<its id>/ when
 * its numeric id is known (`repositoryId`).
 */
export function nextPage(link, origin, repositoryId = null) {
  const url = nextUrl(link, origin)
  if (!url) return null
  if (url.pathname.startsWith('/repos/' + REPOSITORY + '/')) return url.href
  if (repositoryId && url.pathname.startsWith('/repositories/' + repositoryId + '/')) return url.href
  return null
}

/** This repository's numeric id from an answer's repository object, when it is this one. */
const ownId = repo => (repo && String(repo.full_name || '').toLowerCase() === REPOSITORY.toLowerCase() && Number.isSafeInteger(repo.id) && repo.id > 0 ? repo.id : null)

/**
 * Reads a response body keeping its last `keep` bytes, reading `limit` at
 * most (then it stops and says so). A tail that starts mid-line drops the
 * part line, so a cut never splits a character or a result line.
 */
export async function readTail(res, keep = LOG_TAIL_BYTES, limit = LOG_READ_LIMIT) {
  const chunks = []
  let held = 0
  let read = 0
  let cut = false
  let tooLong = false
  if (res.body) {
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      read += value.length
      chunks.push(Buffer.from(value))
      held += value.length
      while (held - chunks[0].length >= keep) { held -= chunks[0].length; chunks.shift(); cut = true }
      if (read >= limit) { tooLong = true; try { await reader.cancel() } catch { /* gone */ } break }
    }
  }
  let buf = Buffer.concat(chunks)
  if (buf.length > keep) { buf = buf.subarray(buf.length - keep); cut = true }
  // A 206 that starts past byte 0 began mid-line (Content-Range: bytes 123-.../...).
  const partial = cut || (res.status === 206 && !/^bytes 0-/.test(res.headers?.get?.('content-range') || ''))
  let text = buf.toString('utf8')
  if (partial) {
    const nl = text.indexOf('\n')
    text = nl < 0 ? '' : text.slice(nl + 1)
  }
  return { text, bytes: buf.length, partial, tooLong }
}

/**
 * A client for one key. `meta` gathers what the answers said about the key
 * and the limit: { expiresAt, rateRemaining, rateReset, scopes, calls }.
 */
export function github(key, { base = apiBase() } = {}) {
  if (!key) throw new GitHubError('No GitHub key is saved.', { kind: 'key' })
  const origin = new URL(base).origin
  const repo = '/repos/' + REPOSITORY
  const meta = { expiresAt: null, rateRemaining: null, rateReset: null, scopes: null, calls: 0 }
  const headers = extra => ({
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': AGENT,
    authorization: 'Bearer ' + key,
    ...extra,
  })

  const note = res => {
    meta.calls++
    const exp = res.headers.get('github-authentication-token-expiration')
    if (exp) meta.expiresAt = tokenExpiry(exp)
    const left = res.headers.get('x-ratelimit-remaining')
    if (left != null && left !== '' && Number.isFinite(Number(left))) meta.rateRemaining = Number(left)
    const reset = Number(res.headers.get('x-ratelimit-reset'))
    if (Number.isFinite(reset) && reset > 0) meta.rateReset = new Date(reset * 1000)
    const scopes = res.headers.get('x-oauth-scopes')
    if (scopes != null) meta.scopes = scopes
  }

  async function failure(res) {
    let message = ''
    try { message = String((await res.json())?.message || '') } catch { /* not JSON */ }
    const limited = res.status === 429 || (res.status === 403 && (
      res.headers.get('x-ratelimit-remaining') === '0' || res.headers.get('retry-after') != null || /rate limit/i.test(message)))
    if (limited) return new GitHubError('GitHub\'s rate limit was reached.', { kind: 'rate', status: res.status, resetAt: rateReset(res) })
    if (res.status === 401) return new GitHubError('GitHub refused the key (it may have expired or been revoked).', { kind: 'key', status: 401 })
    if (res.status === 403) return new GitHubError('The key can\'t read this repository\'s Actions.', { kind: 'forbidden', status: 403 })
    if (res.status === 404 || res.status === 410) return new GitHubError('GitHub has no such thing (or the key can\'t see it).', { kind: 'not_found', status: res.status })
    return new GitHubError('GitHub answered ' + res.status + '.', { kind: 'answer', status: res.status })
  }

  async function call(url, { etag = null, redirect = 'error', timeout = TIMEOUT_MS } = {}) {
    let res
    try {
      res = await fetch(url, { headers: headers(etag ? { 'if-none-match': etag } : {}), redirect, signal: AbortSignal.timeout(timeout) })
    } catch (err) {
      throw new GitHubError('Couldn\'t reach GitHub' + (err?.name === 'TimeoutError' ? ' (it took too long)' : '') + '.', { kind: 'network' })
    }
    note(res)
    return res
  }

  /** GET one address: { notModified } on 304, else { body, etag, link }. */
  async function get(pathOrUrl, { etag = null } = {}) {
    const url = pathOrUrl.startsWith('/') ? base + pathOrUrl : pathOrUrl
    const res = await call(url, { etag })
    if (res.status === 304) return { notModified: true, etag }
    if (!res.ok) throw await failure(res)
    let body
    try { body = await res.json() } catch { throw new GitHubError('GitHub\'s answer wasn\'t JSON.', { kind: 'answer', status: res.status }) }
    return { body, etag: res.headers.get('etag'), link: res.headers.get('link') }
  }

  // This repository's numeric id, for GitHub's /repositories/<id>/ next links.
  let repositoryId = null
  const learn = repo => { repositoryId ||= ownId(repo) }

  /** The next page to read, or null: a /repositories/<id>/ link is followed only for this repository's id. */
  async function next(link) {
    const href = nextPage(link, origin, repositoryId)
    if (href) return href
    const asked = pageRepositoryId(link, origin)
    if (asked == null || repositoryId) return null
    learn((await get(repo)).body)
    return nextPage(link, origin, repositoryId)
  }

  /** Every page of a list, up to maxPages: the items under `field`. */
  async function all(path, field, { maxPages = 5, stop = null } = {}) {
    const items = []
    let url = base + path
    for (let page = 0; url && page < maxPages; page++) {
      const r = await get(url)
      const got = Array.isArray(r.body?.[field]) ? r.body[field] : []
      items.push(...got)
      if (stop && stop(got)) break
      url = await next(r.link)
    }
    return items
  }

  return {
    meta,
    /** The repository's workflows with their state (active, disabled_manually, disabled_inactivity). */
    async workflows({ etag = null } = {}) {
      const r = await get(repo + '/actions/workflows?per_page=100', { etag })
      if (r.notModified) return r
      return { workflows: Array.isArray(r.body?.workflows) ? r.body.workflows : [], etag: r.etag }
    },
    /**
     * A workflow's latest runs (page 1, with its etag), and older pages
     * while more() says to go on.
     */
    async runs(file, { perPage = 20, etag = null, more = null, maxPages = 5 } = {}) {
      const path = repo + '/actions/workflows/' + workflowFile(file) + '/runs?per_page=' + perPage
      const first = await get(path, { etag })
      if (first.notModified) return first
      const runs = Array.isArray(first.body?.workflow_runs) ? [...first.body.workflow_runs] : []
      for (const r of runs) learn(r?.repository)
      let page = 1
      let url = more && page < maxPages && more(runs) ? await next(first.link) : null
      while (url) {
        const r = await get(url)
        const got = Array.isArray(r.body?.workflow_runs) ? r.body.workflow_runs : []
        runs.push(...got)
        page++
        url = page < maxPages && more(runs) ? await next(r.link) : null
      }
      return { runs, etag: first.etag }
    },
    async run(runId) {
      const body = (await get(repo + '/actions/runs/' + id(runId))).body
      learn(body?.repository)
      return body
    },
    /** A run's jobs (the attempt's, or the latest), every page. */
    async jobs(runId, attempt = null) {
      const path = attempt
        ? repo + '/actions/runs/' + id(runId) + '/attempts/' + id(attempt) + '/jobs?per_page=100'
        : repo + '/actions/runs/' + id(runId) + '/jobs?filter=latest&per_page=100'
      return all(path, 'jobs', { maxPages: 5 })
    },
    /**
     * A job's log, its last `keep` bytes: { text, bytes, partial, tooLong }.
     * The redirect to the storage host is followed without the key.
     */
    async jobLog(jobId, { keep = LOG_TAIL_BYTES } = {}) {
      const res = await call(base + repo + '/actions/jobs/' + id(jobId) + '/logs', { redirect: 'manual', timeout: LOG_TIMEOUT_MS })
      let body = res
      if (res.status >= 300 && res.status < 400) {
        const where = res.headers.get('location')
        let url
        try { url = new URL(where, base) } catch { throw new GitHubError('GitHub\'s log redirect had no address.', { kind: 'answer', status: res.status }) }
        if (url.protocol !== 'https:' && !(env.NODE_ENV === 'test' && url.protocol === 'http:')) {
          throw new GitHubError('GitHub\'s log redirect wasn\'t https.', { kind: 'answer', status: res.status })
        }
        try {
          // No Authorization: the key stays with api.github.com.
          body = await fetch(url, { headers: { 'user-agent': AGENT, range: 'bytes=-' + keep }, redirect: 'error', signal: AbortSignal.timeout(LOG_TIMEOUT_MS) })
        } catch {
          throw new GitHubError('Couldn\'t reach GitHub\'s log storage.', { kind: 'network' })
        }
        if (body.status === 416) return { text: '', bytes: 0, partial: false, tooLong: false }
        if (!body.ok) throw new GitHubError('GitHub\'s log storage answered ' + body.status + '.', { kind: body.status === 404 ? 'not_found' : 'answer', status: body.status })
      } else if (!res.ok) {
        throw await failure(res)
      }
      return readTail(body, keep)
    },
    /** The key's check before it is saved: it can read the Actions; its scopes and expiry. */
    async check() {
      await get(repo + '/actions/workflows?per_page=1')
      return { expiresAt: meta.expiresAt, writeScopes: writeScopes(meta.scopes), rateRemaining: meta.rateRemaining }
    },
  }
}
