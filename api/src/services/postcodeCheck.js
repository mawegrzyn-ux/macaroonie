// src/services/postcodeCheck.js
//
// Whether a postcode a guest typed for a delivery really exists (29 Dec 2026;
// docs/claude/areas/ordering.md): postcodes.io, the free list made from the
// ONS Postcode Directory. Only the postcode is sent, from here, never from the
// guest's browser.
//
//   postcodeState(postcode, { ip })  'found' | 'retired' | 'unknown' | null
//   mayAsk(kind, ip, limits)         counts one ask of a visitor's: false once
//                                    a limit is reached, or it can't be counted
//
// The list can be three months behind Royal Mail, so 'unknown' is only ever a
// reason to ask the guest to look again: nothing here stops an order. null is
// everything else (a slow answer, the service down, Northern Ireland, a visitor
// who asked too often), and the page says nothing then.
//
// Answers and counts are kept in Redis, which the API's processes share. The
// answers hold no guest and no venue; a visitor is counted under a keyed
// hash of their address (it can't be worked back), gone when the count is.

import { createHmac } from 'node:crypto'
import IORedis from 'ioredis'
import { env } from '../config/env.js'
import { deriveKey } from './vault.js'

const TIMEOUT_MS = 2000
const DAY_S = 86400
/** How long an answer is kept: a postcode that exists goes on existing; a new street's gets on the list. */
const KEEP_S = { found: 60 * DAY_S, retired: DAY_S, unknown: DAY_S }
/** Asks of the service one visitor can cause. An answer already kept isn't one. */
const VISITOR = [{ max: 20, seconds: 3600 }]

let secret = null
let redis = null
function client() {
  if (!redis) {
    redis = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: 1, commandTimeout: 1000 })
    redis.on('error', () => {})   // down: nothing is said about the postcode
  }
  return redis
}

export async function mayAsk(kind, ip, limits) {
  const who = createHmac('sha256', (secret ||= deriveKey('visitor-asks'))).update(kind + ':' + ip).digest('base64url').slice(0, 22)
  try {
    for (const { max, seconds } of limits) {
      const key = 'mac:asks:' + kind + ':' + seconds + ':' + who
      // The count and its end are set together: one without an end would shut the visitor out for good.
      const [, [, n]] = await client().multi().set(key, 0, 'EX', seconds, 'NX').incr(key).exec()
      if (!(n <= max)) return false
    }
    return true
  } catch { return false }
}

// What the service says: 200 found; 404 with `terminated` retired; a 404 that
// says the postcode wasn't found, unknown. Any other answer (another 404 too:
// a page that moved must not doubt every postcode) isn't one.
async function ask(postcode) {
  try {
    const res = await fetch(env.POSTCODES_API_URL.replace(/\/+$/, '') + '/postcodes/' + encodeURIComponent(postcode), { signal: AbortSignal.timeout(TIMEOUT_MS) })
    const body = await res.json()
    if (res.status === 200 && body?.result?.postcode) return 'found'
    if (res.status !== 404) return null
    if (body?.terminated) return 'retired'
    return /postcode not found|invalid postcode/i.test(body?.error || '') ? 'unknown' : null
  } catch { return null }
}

/** `postcode`: whole and as it is written (fullPostcode()), in one of the venue's areas. */
export async function postcodeState(postcode, { ip }) {
  // Northern Ireland's part of the list needs a licence for business use.
  if (/^BT\d/.test(postcode)) return null
  const key = 'mac:postcode:' + postcode
  let kept = null
  try { kept = await client().get(key) } catch { return null }
  if (kept) return kept
  if (!(await mayAsk('postcode', ip, VISITOR))) return null
  const state = await ask(postcode)
  if (state) client().set(key, state, 'EX', KEEP_S[state]).catch(() => {})
  return state
}
