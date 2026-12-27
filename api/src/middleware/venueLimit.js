// src/middleware/venueLimit.js
//
// Venues per person (docs/VENUE_ACCESS.md): who is limited, and the check
// every route runs (app.js adds it last, beside refuseOtherTenantsVenues).
// The database is the real wall (migration 416); this refuses early, in
// words, and refuses any route nobody has given an answer.

import { sql, withTenant } from '../config/db.js'
import { atPractice, runAs, VENUE_WORDS, GROUP_WORDS, LATER_WORDS } from '../config/venueLimit.js'
import { answerFor } from '../venueAccess/index.js'
import { headerOf, DEVICE_HEADER, findDevice } from './sharedDevice.js'
import { enforceStockLevel } from './stockLevel.js'
import { permissionAtLeast } from '../config/modules.js'
import { httpError } from './error.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_NODES = 20000

/**
 * One person's limit in a group, by their sub or users.id: null for every
 * venue, else the ids. An owner or admin has every venue whatever is stored.
 * Nobody by that name has none.
 */
export async function personLimit(tenantId, who) {
  return (await personVenues(tenantId, who)).limit
}

/** personLimit(), and the person's Stock level at the venues that have one: { limit, stock: { [venueId]: level } }. */
export async function personVenues(tenantId, { sub = null, userId = null }) {
  // In both worlds: at a practice copy the venues it is worked out from aren't there.
  const [u] = await atPractice('both', 'whose venues, wherever they are now', () => runAs(null, () => withTenant(tenantId, tx => tx`
    SELECT u.venues_limited AND u.role NOT IN ('owner', 'admin') AS limited,
           ARRAY(SELECT uv.venue_id::text FROM user_venues uv WHERE uv.user_id = u.id AND uv.tenant_id = u.tenant_id
                 UNION -- and their practice copies, seen only from there (docs/PRACTICE_LOCATION.md)
                 SELECT p.venue_id::text FROM user_venues uv JOIN practice_venues p ON p.copied_from = uv.venue_id AND p.tenant_id = uv.tenant_id
                  WHERE uv.user_id = u.id AND uv.tenant_id = u.tenant_id) AS venues,
           (SELECT COALESCE(jsonb_object_agg(uv.venue_id, uv.stock_level) FILTER (WHERE uv.stock_level IS NOT NULL), '{}'::jsonb)
              FROM user_venues uv WHERE uv.user_id = u.id AND uv.tenant_id = u.tenant_id) AS stock
      FROM users u
     WHERE u.tenant_id = ${tenantId} AND ${userId ? tx`u.id = ${userId}` : tx`u.auth0_user_id = ${sub}`}
     LIMIT 1`)))
  if (!u) {
    // A platform admin works in groups they have no login in.
    const [pa] = sub ? await sql`SELECT 1 FROM platform_admins WHERE auth0_user_id = ${sub} AND is_active = true LIMIT 1` : []
    return { limit: pa ? null : [], stock: {} }
  }
  return u.limited ? { limit: u.venues, stock: u.stock } : { limit: null, stock: {} }
}

/** What two limits share (null = every venue). */
export const bothLimits = (a, b) => (a === null ? b : b === null ? a : a.filter(id => b.includes(id)))
/** Whether everything made under `made` may be shown to someone with `mine`. */
export const within = (made, mine) => mine === null || (made !== null && made.every(id => mine.includes(id)))
export const hasVenue = (limit, venueId) => limit === null || limit.includes(venueId)

const groupHasLimited = tenantId => runAs(null, () => withTenant(tenantId, async tx => {
  const [r] = await tx`SELECT 1 FROM users WHERE tenant_id = ${tenantId} AND venues_limited AND is_active AND role NOT IN ('owner', 'admin') LIMIT 1`
  return !!r
}))

/** The lower of two people's Stock levels, venue by venue. */
function bothStock(a, b) {
  const out = { ...a }
  for (const [v, level] of Object.entries(b)) if (!out[v] || permissionAtLeast(out[v], level)) out[v] = level
  return out
}

/** The limit of the request's person: the login's, cut by who is switched in and by the device. Sets req.venueStock. */
export async function requestLimit(req) {
  const own = req.isPlatformAdmin ? { limit: null, stock: {} } : await personVenues(req.tenantId, { sub: req.user.sub })
  let limit = own.limit
  req.venueStock = own.stock
  if (!headerOf(req, DEVICE_HEADER)) return limit
  if (req.acting?.kind === 'office') {
    const theirs = await personVenues(req.tenantId, { userId: req.acting.userId })
    req.venueStock = bothStock(own.stock, theirs.stock)
    return bothLimits(limit, theirs.limit)
  }
  // Nobody switched in, or a till PIN (which is no login): whoever holds the
  // device sees its own venue only, once anyone in the group is limited.
  if (await groupHasLimited(req.tenantId)) {
    const device = await runAs(null, () => findDevice(req.tenantId, headerOf(req, DEVICE_HEADER)))
    limit = bothLimits(limit, device ? [device.venue_id] : [])
  }
  return limit
}

function idsIn(value, out, state, skip, depth = 0) {
  if (typeof value === 'string') {
    if (UUID_RE.test(value)) out.add(value.toLowerCase())
    // "a,b,c" in a query string.
    else if (value.includes(',') && value.length < 8000) for (const v of value.split(',')) if (UUID_RE.test(v.trim())) out.add(v.trim().toLowerCase())
    return
  }
  if (value === null || typeof value !== 'object') return
  if (depth > 20 || ++state.nodes > MAX_NODES) { state.tooBig = true; return }
  if (Buffer.isBuffer(value)) return
  for (const [k, v] of Object.entries(value)) {
    if (skip?.includes(k) && depth === 0) continue
    idsIn(k, out, state, null, depth + 1)
    idsIn(v, out, state, null, depth + 1)
  }
}

/** The preHandler on every route. async: Fastify awaits it (CLAUDE.md rule 7). */
export async function enforceVenueLimit(req) {
  if (!req.user || !req.tenantId) return
  req.venueLimit = await requestLimit(req)
  if (req.venueLimit === null) return
  const answer = answerFor(req.method === 'HEAD' ? 'GET' : req.method, req.routeOptions?.url)
  if (!answer || answer.is === 'later') throw httpError(403, LATER_WORDS, { code: 'venue_limit' })
  if (answer.is === 'group') throw httpError(403, GROUP_WORDS, { code: 'venue_limit' })
  // Any id that is a venue of the group and not theirs, under any name.
  const ids = new Set(), state = { nodes: 0 }
  idsIn(req.params, ids, state)
  idsIn(req.query, ids, state)
  idsIn(req.body, ids, state, answer.except)
  if (state.tooBig) throw httpError(413, 'That is too much to check at once. Save it in smaller parts.')
  const asked = [...ids].filter(id => !req.venueLimit.includes(id))
  if (!asked.length) return enforceStockLevel(req)
  const [other] = await runAs(null, () => withTenant(req.tenantId, tx => tx`
    SELECT 1 FROM venues WHERE tenant_id = ${req.tenantId} AND id = ANY(${asked}::uuid[]) LIMIT 1`))
  if (other) throw httpError(403, VENUE_WORDS, { code: 'venue_limit' })
  return enforceStockLevel(req)
}
