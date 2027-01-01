// src/services/addressLookup.js
//
// The addresses at a delivery postcode, for a guest to pick theirs from (29 Dec
// 2026, migration 436; docs/claude/areas/ordering.md): Ideal Postcodes, on the
// group's own key.
//
//   findAddresses(venue, postcode, { ip })  { addresses } | { off: reason }
//   canFind(tx, tenantId)                   whether the page offers it now
//   lookupView(tx, tenantId)                what the office sees, never the key
//   saveKey(), saveLimit(), removeKey()     Online ordering setup > Delivery
//
// What it costs: GET /postcodes/:postcode takes one credit when the postcode has
// addresses, however many, and none when it isn't found or the key is refused.
// Picking one from the list costs nothing more. So the page asks when the guest
// taps Find my address, never by itself.
//
// Nobody can run up the group's bill: the postcode is one the venue delivers to
// (the route checks), a visitor has VISITOR lookups, and the group its daily
// limit, taken before the service is asked so guests at the same moment can't
// pass it together. With none left, or the service slow, down or refusing the
// key, the guest types the address: every way out of here is an answer, never an
// error.
//
// The list goes to the guest who asked and is kept nowhere: Royal Mail's data is
// licensed for finding one guest's address, not for keeping. Only the postcode is
// sent, with nothing of the guest's.

import { withTenant } from '../config/db.js'
import { env } from '../config/env.js'
import { httpError } from '../middleware/error.js'
import { seal, unseal } from './vault.js'
import { mayAsk } from './postcodeCheck.js'

const TIMEOUT_MS = 4000
const VISITOR = [{ max: 5, seconds: 3600 }, { max: 12, seconds: 86400 }]
/** After the service refused the key, guests aren't offered the list for this long; then one tries it again. */
const REST_MINUTES = 15
export const DEFAULT_LIMIT = 50

async function call(key, path) {
  const res = await fetch(env.IDEAL_POSTCODES_API_URL.replace(/\/+$/, '') + path, {
    headers: { authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

// Why the service refused: 402 is no credit left (4020) or a limit set on the
// key in their account; 401 is a key it doesn't know, or one held to certain
// websites (we ask from a server).
const refusal = ({ status, body }) => (body?.code === 4020 ? 'credit' : status === 402 ? 'limit' : status === 401 ? 'key' : null)

const clean = v => String(v ?? '').trim()

/**
 * One of the service's addresses as the page's boxes have it: line1 the line
 * with the street, line2 the others (a flat, a building, a business), so both
 * read as their labels say. No street in it: the lines as they come.
 */
export function toBoxes(a) {
  const lines = [a.line_1, a.line_2, a.line_3].map(clean).filter(Boolean)
  const at = [a.dependant_thoroughfare, a.thoroughfare].map(clean).filter(Boolean)
    .map(street => lines.findIndex(l => l.toLowerCase().endsWith(street.toLowerCase()))).find(i => i >= 0) ?? 0
  return { line1: (lines[at] || '').slice(0, 160), line2: lines.filter((_, i) => i !== at).join(', ').slice(0, 160), town: clean(a.post_town).slice(0, 80) }
}

const inOrder = new Intl.Collator('en-GB', { numeric: true }).compare

// The day the limit counts by: only UK postcodes are looked up.
const ukDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())

/** The postcode is whole, and in one of the venue's areas. */
export async function findAddresses(venue, postcode, { ip, staff = false }) {
  const today = ukDay()
  const tenantId = venue.tenant_id
  const key = await withTenant(tenantId, async tx => ((await canFind(tx, tenantId))
    ? (await tx`SELECT api_key FROM address_lookup_settings WHERE tenant_id = ${tenantId}`)[0]?.api_key : null))
  if (!key) return { off: 'unavailable' }
  // Staff at a till (a phone order) are nobody's visitor: the group's day holds for them.
  if (!staff && !(await mayAsk('address', ip, VISITOR))) return { off: 'visitor' }
  const taken = await withTenant(tenantId, tx => tx`
    INSERT INTO address_lookup_days AS d (tenant_id, day, lookups) VALUES (${tenantId}, ${today}, 1)
    ON CONFLICT (tenant_id, day) DO UPDATE SET lookups = d.lookups + 1
     WHERE d.lookups < (SELECT daily_limit FROM address_lookup_settings WHERE tenant_id = ${tenantId})
    RETURNING lookups`)
  if (!taken.length) return { off: 'limit' }

  let r = null
  try {
    r = await call(unseal(key), '/postcodes/' + encodeURIComponent(postcode) + '?filter=line_1,line_2,line_3,thoroughfare,dependant_thoroughfare,post_town')
  } catch { /* slow or down: it may have been charged, so it stays counted */ }
  const found = r?.status === 200 && Array.isArray(r.body?.result) ? r.body.result : null
  const problem = r && !found ? refusal(r) : null
  await withTenant(tenantId, async tx => {
    // It answered, and not with addresses: nothing was charged.
    if (r && !found?.length) await tx`UPDATE address_lookup_days SET lookups = lookups - 1 WHERE tenant_id = ${tenantId} AND day = ${today} AND lookups > 0`
    // Only for the key that was asked with: it may have been changed meanwhile.
    if (problem) await tx`UPDATE address_lookup_settings SET problem = ${problem}, problem_at = now() WHERE tenant_id = ${tenantId} AND api_key = ${key}`
    else if (found) await tx`UPDATE address_lookup_settings SET problem = NULL, problem_at = NULL WHERE tenant_id = ${tenantId} AND api_key = ${key} AND problem IS NOT NULL`
  })
  if (found || r?.status === 404) {
    const addresses = (found || []).map(toBoxes).filter(a => a.line1)
    return { addresses: addresses.sort((a, b) => inOrder(a.line1, b.line1) || inOrder(a.line2, b.line2)) }
  }
  return { off: 'unavailable' }
}

/** Whether guests are offered the list: a key is saved, and the service didn't refuse it a moment ago. */
export async function canFind(tx, tenantId) {
  const [s] = await tx`
    SELECT problem IS NULL OR problem_at < now() - make_interval(mins => ${REST_MINUTES}) AS ok
      FROM address_lookup_settings WHERE tenant_id = ${tenantId}`
  return !!s?.ok
}

/** { saved, key_hint, daily_limit, problem, used: { today, month, last_month } } */
export async function lookupView(tx, tenantId) {
  const today = ukDay()
  const [s] = await tx`SELECT key_hint, daily_limit, problem FROM address_lookup_settings WHERE tenant_id = ${tenantId}`
  const [used] = await tx`
    SELECT COALESCE(sum(lookups) FILTER (WHERE day = ${today}::date), 0)::int AS today,
           COALESCE(sum(lookups) FILTER (WHERE day >= date_trunc('month', ${today}::date)), 0)::int AS month,
           COALESCE(sum(lookups) FILTER (WHERE day < date_trunc('month', ${today}::date)), 0)::int AS last_month
      FROM address_lookup_days
     WHERE tenant_id = ${tenantId} AND day >= date_trunc('month', ${today}::date) - interval '1 month'`
  return { saved: !!s, key_hint: s?.key_hint ?? null, daily_limit: s?.daily_limit ?? DEFAULT_LIMIT, problem: s?.problem ?? null, used }
}

/**
 * Saves the group's key, once the service knows it (asking that is free).
 * { checked: false } when the service didn't answer: saved all the same, and the
 * first guest's lookup says whether it works.
 */
export async function saveKey(tenantId, typed, by) {
  const key = clean(typed)
  if (/^uk_/i.test(key)) throw httpError(422, 'That is the management key. Use the API key, which starts with ak_')
  if (!/^(ak|sl)_\w+$/.test(key)) throw httpError(422, 'That doesn\'t look like an Ideal Postcodes API key: it starts with ak_')
  let r = null
  try { r = await call(key, '/keys/' + key) } catch { /* not checked */ }
  if (r && r.status >= 400 && r.status < 500 && r.status !== 429) throw httpError(422, 'Ideal Postcodes doesn\'t know that key. Copy it again from your account there')
  const checked = r?.status === 200
  // Known, and can't be used now: most often no credit yet.
  const problem = checked && r.body?.result?.available === false ? 'credit' : null
  await withTenant(tenantId, tx => tx`
    INSERT INTO address_lookup_settings (tenant_id, api_key, key_hint, problem, problem_at, updated_by)
    VALUES (${tenantId}, ${seal(key)}, ${key.slice(-4)}, ${problem}, ${problem ? new Date() : null}, ${by})
    ON CONFLICT (tenant_id) DO UPDATE SET api_key = EXCLUDED.api_key, key_hint = EXCLUDED.key_hint,
      problem = EXCLUDED.problem, problem_at = EXCLUDED.problem_at, updated_by = EXCLUDED.updated_by, updated_at = now()`)
  return { checked }
}

export async function saveLimit(tenantId, limit, by) {
  const done = await withTenant(tenantId, tx => tx`
    UPDATE address_lookup_settings SET daily_limit = ${limit}, updated_by = ${by}, updated_at = now() WHERE tenant_id = ${tenantId} RETURNING tenant_id`)
  if (!done.length) throw httpError(409, 'Save an Ideal Postcodes key first')
}

export const removeKey = tenantId => withTenant(tenantId, tx => tx`DELETE FROM address_lookup_settings WHERE tenant_id = ${tenantId}`)
