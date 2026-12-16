// Every request the simulator makes goes through here (docs/SIMULATOR.md D1,
// D8, D10): the address guard, the identities, one X-Forwarded-For per actor,
// the statuses a call may answer with, and a record of every call.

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

export class HttpError extends Error {
  constructor(call, data) {
    super(`${call.method} ${call.path} answered ${call.status}${data?.error ? ': ' + data.error : ''}`)
    this.call = call
    this.data = data
  }
}

/**
 * An actor: who calls (its name, for the record) and from which address. The
 * API trusts X-Forwarded-For from loopback, so each actor gets its own rate
 * limit, as real devices do.
 */
export function actor(name, n) {
  return { name, ip: `10.77.${Math.floor(n / 250)}.${(n % 250) + 1}` }
}

/**
 * The client. record = { calls, errors } is filled as it goes. Statuses
 * outside `expect` are recorded as errors and thrown; a 429 or a 5xx is
 * never expected, and a redirect is not followed. Network failures are retried only where the same request
 * is safe to repeat (a read, or device events with their ids: D12).
 */
export function makeClient({ base, record }) {
  const problem = baseProblem(base)
  if (problem) throw new Error(problem)
  const root = new URL(base)
  const counts = record.counts || (record.counts = { calls: 0, byStatus: {} })

  async function call(who, method, path, opts = {}) {
    const { body, auth, tenant, expect = [200, 201], retry } = opts
    const url = new URL(path, root)
    if (url.origin !== root.origin) throw new Error('A call left the base address: ' + path)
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
          const entry = { actor: who.name, method, path: url.pathname + url.search, status: 0, error: String(err?.cause?.code || err?.message || err) }
          record.errors.push(entry)
          throw new HttpError({ ...entry }, { error: entry.error })
        }
        await sleep(200 * (attempt + 1))
      }
    }
    let data = null
    if (text) { try { data = JSON.parse(text) } catch { data = { raw: text.slice(0, 300) } } }
    const entry = { actor: who.name, method, path: url.pathname + url.search, status: res.status, ms: Date.now() - t0 }
    counts.calls++
    counts.byStatus[res.status] = (counts.byStatus[res.status] || 0) + 1
    const allowed = res.status !== 429 && res.status < 500 && expect.includes(res.status)
    if (!allowed) {
      const err = { ...entry, error: data?.error || data?.message || data?.raw || null }
      record.errors.push(err)
      throw new HttpError(entry, data)
    }
    return { status: res.status, data }
  }

  return { base: root.origin, call }
}
