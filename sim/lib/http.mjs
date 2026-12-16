// Every request the simulator makes goes through here (docs/SIMULATOR.md D1,
// D8, D10, D-c): the address guard, the identities, one X-Forwarded-For per
// actor, each actor pinned to one of the bases (one API process each), the
// statuses a call may answer with, and a record of every call, per base and
// per actor.

import { setTimeout as sleep } from 'node:timers/promises'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Why a base address is refused, or null. Only plain http to this computer. */
export function baseProblem(base) {
  let u
  try { u = new URL(String(base)) } catch { return 'Not an address: ' + base }
  if (u.protocol !== 'http:') return 'Only http to this computer is allowed (S1 runs against a local API)'
  if (!LOCAL_HOSTS.has(u.hostname)) return `Not a local address: ${u.hostname} (allowed: localhost, 127.0.0.1, [::1])`
  if (u.username || u.password) return 'No user or password in the address'
  if (u.pathname !== '/' && u.pathname !== '') return 'Give the API\'s root, with no path'
  return null
}

/**
 * The --base argument as a list (docs/SIMULATOR.md 9.3, the runner): a comma
 * list; when not given, SIM_BASES from the environment (stack.sh run sets
 * it), else S1's address. Returns { bases, problems }: each base's origin, and
 * what is wrong with any of them (the run exits 2 before any request then).
 */
export function parseBases(arg, env = {}) {
  const text = arg != null && String(arg).trim() !== '' ? String(arg) : (env.SIM_BASES || DEFAULT_BASE)
  const parts = text.split(',').map(x => x.trim())
  const problems = []
  const bases = []
  if (parts.some(x => !x)) problems.push('An empty base in the list: ' + text)
  for (const b of parts.filter(Boolean)) {
    const why = baseProblem(b)
    if (why) { problems.push(b + ': ' + why); continue }
    const origin = new URL(b).origin
    if (bases.includes(origin)) problems.push(b + ': listed twice')
    else bases.push(origin)
  }
  if (!bases.length && !problems.length) problems.push('No base given')
  return { bases, problems }
}

export const DEFAULT_BASE = 'http://127.0.0.1:3093'

/**
 * Which base (0 to count - 1) an actor of venue n is pinned to (docs/SIMULATOR.md
 * 9.3, set-up step 5): the till, host, office, auditors and the manager on
 * n mod N, the kitchen screen on (n + 1) mod N, the counter on (n + N - 1) mod
 * N, a guest by its number. With two bases the till and the kitchen screen are
 * apart and the counter shares the kitchen screen's; with three all three are
 * apart. The chain's own calls (venue 0) are on base 0.
 */
export function pinOf(role, { venue = 1, count = 1, guest = 0 } = {}) {
  if (!(count > 1)) return 0
  if (!venue) return 0
  const mod = x => ((x % count) + count) % count
  if (role === 'kitchen') return mod(venue + 1)
  if (role === 'counter') return mod(venue + count - 1)
  if (role === 'guest') return mod(venue + guest)
  return mod(venue)
}

export class HttpError extends Error {
  constructor(call, data) {
    super(`${call.method} ${call.path} answered ${call.status}${data?.error ? ': ' + data.error : ''}`)
    this.call = call
    this.data = data
  }
}

/**
 * An actor: who calls (its name, for the record), from which address, and on
 * which base (an index into the client's bases; 0 with one). The API trusts
 * X-Forwarded-For from loopback, so each actor gets its own rate limit.
 */
export function actor(name, n, base = 0) {
  return { name, ip: `10.77.${Math.floor(n / 250)}.${(n % 250) + 1}`, base }
}

/**
 * The client. base is one address or bases a list (one per API process);
 * every one must pass baseProblem(). record = { errors, counts } is filled as
 * it goes, with record.byBase (calls, errors and statuses per base) and
 * record.actors (each actor's base, addresses and calls). Statuses outside
 * `expect` are recorded as errors and thrown; a 429 or a 5xx is never
 * expected, and a redirect is not followed. Network failures are retried only
 * where the same request is safe to repeat (a read, or device events with
 * their ids: D12). An answer carries the server's Date header (ms, or null)
 * and the runner's moment half way through the call, for the clock checks.
 */
export function makeClient({ base, bases, record }) {
  const list = bases ?? [base]
  if (!list.length) throw new Error('No base given')
  for (const b of list) {
    const problem = baseProblem(b)
    if (problem) throw new Error(problem)
  }
  const roots = list.map(b => new URL(b))
  const counts = record.counts || (record.counts = { calls: 0, byStatus: {} })
  const byBase = record.byBase || (record.byBase = roots.map(r => ({ base: r.origin, calls: 0, errors: 0, byStatus: {} })))
  const actors = record.actors || (record.actors = {})
  const rootOf = who => {
    const i = who?.base ?? 0
    if (!Number.isInteger(i) || !roots[i]) throw new Error(`No base ${i} for ${who?.name} (there are ${roots.length})`)
    return i
  }

  async function call(who, method, path, opts = {}) {
    const { body, auth, tenant, expect = [200, 201], retry } = opts
    const bi = rootOf(who)
    const root = roots[bi]
    const url = new URL(path, root)
    if (url.origin !== root.origin) throw new Error('A call left the base address: ' + path)
    const seen = actors[who.name] || (actors[who.name] = { base: bi, addresses: [], calls: 0 })
    if (!seen.addresses.includes(who.ip)) seen.addresses.push(who.ip)
    const headers = { 'x-forwarded-for': who.ip, accept: 'application/json' }
    if (auth) headers.authorization = auth
    if (tenant) headers['x-tenant-id'] = tenant
    if (body !== undefined) headers['content-type'] = 'application/json'
    const safe = retry ?? method === 'GET'
    let res, text
    const t0 = Date.now()
    for (let attempt = 0; ; attempt++) {
      try {
        // A redirect is never followed (it could lead off the base address,
        // D1): its 3xx comes back as the answer and is unexpected.
        res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' })
        text = await res.text()
        break
      } catch (err) {
        if (!safe || attempt >= 3) {
          const entry = { actor: who.name, method, path: url.pathname + url.search, status: 0, error: String(err?.cause?.code || err?.message || err), ...(roots.length > 1 ? { base: root.origin } : {}) }
          record.errors.push(entry)
          byBase[bi].errors++
          throw new HttpError({ ...entry }, { error: entry.error })
        }
        await sleep(200 * (attempt + 1))
      }
    }
    const t1 = Date.now()
    let data = null
    if (text) { try { data = JSON.parse(text) } catch { data = { raw: text.slice(0, 300) } } }
    const entry = { actor: who.name, method, path: url.pathname + url.search, status: res.status, ms: t1 - t0, ...(roots.length > 1 ? { base: root.origin } : {}) }
    counts.calls++
    counts.byStatus[res.status] = (counts.byStatus[res.status] || 0) + 1
    byBase[bi].calls++
    byBase[bi].byStatus[res.status] = (byBase[bi].byStatus[res.status] || 0) + 1
    seen.calls++
    const allowed = res.status !== 429 && res.status < 500 && expect.includes(res.status)
    if (!allowed) {
      const err = { ...entry, error: data?.error || data?.message || data?.raw || null }
      record.errors.push(err)
      byBase[bi].errors++
      throw new HttpError(entry, data)
    }
    const header = res.headers?.get?.('date')
    const date = header ? Date.parse(header) : NaN
    return { status: res.status, data, date: Number.isFinite(date) ? date : null, mid: Math.round((t0 + t1) / 2) }
  }

  return {
    base: roots[0].origin,
    bases: roots.map(r => r.origin),
    /** The origin an actor's calls go to (its socket opens there too). */
    baseOf: who => roots[rootOf(who)].origin,
    call,
  }
}
