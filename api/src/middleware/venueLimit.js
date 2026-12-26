// src/middleware/venueLimit.js
//
// Venues per person (docs/VENUE_ACCESS.md): who is limited, and the check
// every route runs (app.js adds it last, beside refuseOtherTenantsVenues).
// The database is the real wall (migration 416); this refuses early, in
// words, and refuses any route nobody has given an answer.

import { sql, withTenant } from '../config/db.js'
import { runAs, VENUE_WORDS, GROUP_WORDS, LATER_WORDS } from '../config/venueLimit.js'
import { answerFor } from '../venueAccess/index.js'
import { headerOf, DEVICE_HEADER, findDevice } from './sharedDevice.js'
import { httpError } from './error.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_NODES = 20000

/**
 * One person's limit in a group, by their sub or users.id: null for every
 * venue, else the ids. An owner or admin has every venue whatever is stored.
 * Nobody by that name has none.
 */
export async function personLimit(tenantId, { sub = null, userId = null }) {
  const [u] = await runAs(null, () => withTenant(tenantId, tx => tx`
    SELECT u.venues_limited AND u.role NOT IN ('owner', 'admin') AS limited,
           ARRAY(SELECT uv.venue_id::text FROM user_venues uv WHERE uv.user_id = u.id AND uv.tenant_id = u.tenant_id) AS venues
      FROM users u
     WHERE u.tenant_id = ${tenantId} AND ${userId ? tx`u.id = ${userId}` : tx`u.auth0_user_id = ${sub}`}
     LIMIT 1`))
  if (!u) {
    // A platform admin works in groups they have no login in.
    const [pa] = sub ? await sql`SELECT 1 FROM platform_admins WHERE auth0_user_id = ${sub} AND is_active = true LIMIT 1` : []
    return pa ? null : []
  }
  return u.limited ? u.venues : null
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

/** The limit of the request's person: the login's, cut by who is switched in and by the device. */
export async function requestLimit(req) {
  let limit = req.isPlatformAdmin ? null : await personLimit(req.tenantId, { sub: req.user.sub })
  if (!headerOf(req, DEVICE_HEADER)) return limit
  if (req.acting?.kind === 'office') return bothLimits(limit, await personLimit(req.tenantId, { userId: req.acting.userId }))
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
  if (!asked.length) return
  const [other] = await runAs(null, () => withTenant(req.tenantId, tx => tx`
    SELECT 1 FROM venues WHERE tenant_id = ${req.tenantId} AND id = ANY(${asked}::uuid[]) LIMIT 1`))
  if (other) throw httpError(403, VENUE_WORDS, { code: 'venue_limit' })
}
