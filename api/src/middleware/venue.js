// src/middleware/venue.js
//
// requireOwnVenue(param): a preHandler that refuses (404) unless the venue
// id in the URL belongs to the caller's tenant. RLS isn't a tenant filter
// the app can rely on (CLAUDE.md, Common mistakes), and several older venue
// routes look rows up, or upsert them, by venue id alone (e.g. ON CONFLICT
// (venue_id) DO UPDATE), so without this one tenant could read or change
// another tenant's venue setup by its id. Register it after requireAuth:
//
//   app.addHook('preHandler', requireAuth)
//   app.addHook('preHandler', requireOwnVenue('venueId'))
//
// Routes without that param pass straight through. A venue of the other world
// (docs/PRACTICE_LOCATION.md) isn't found: the practice location from a real one,
// a real one from the practice location.

import { withTenant, withSystem } from '../config/db.js'
import { asSystem, atPractice, practiceNow } from '../config/venueLimit.js'
import { httpError } from './error.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function requireOwnVenue(param = 'venueId') {
  return async function (req) {
    const id = req.params?.[param]
    if (id === undefined) return
    if (!req.tenantId || !UUID_RE.test(String(id))) throw httpError(404, 'Venue not found')
    const [v] = await withTenant(req.tenantId, tx => tx`SELECT 1 FROM venues WHERE id = ${id} AND tenant_id = ${req.tenantId}`)
    if (!v) throw httpError(404, 'Venue not found')
  }
}

// refuseOtherTenantsVenues: app.js adds it to every route, after the
// route's own preHandlers. It refuses (404) a request that names another
// tenant's venue in its query string or JSON body: any key venue_id /
// *_venue_id (one id) or venue_ids / *_venue_ids (a list), at any depth.
// Many routes insert a body venue_id as given, so without this one tenant
// could make rows (fridges, checklists, reviews ...) pointing at another
// tenant's venue. Ids that are no venue at all pass, for the route to deal
// with (a stale id in saved page blocks mustn't stop a save). Requests with
// no tenant (public pages, devices without one) are left alone.
const VENUE_KEY = /(^|_)venue_ids?$/
const MAX_NODES = 5000

function venueIdsIn(value, out, state, depth = 0) {
  if (value === null || typeof value !== 'object' || depth > 8 || ++state.nodes > MAX_NODES) return
  if (Array.isArray(value)) {
    for (const v of value) venueIdsIn(v, out, state, depth + 1)
    return
  }
  for (const [k, v] of Object.entries(value)) {
    if (VENUE_KEY.test(k)) {
      for (const id of [].concat(v)) if (typeof id === 'string' && UUID_RE.test(id)) out.add(id.toLowerCase())
    } else if (v && typeof v === 'object') {
      venueIdsIn(v, out, state, depth + 1)
    }
  }
}

export async function refuseOtherTenantsVenues(req) {
  if (!req.tenantId) return
  const ids = new Set()
  const state = { nodes: 0 }
  venueIdsIn(req.query, ids, state)
  venueIdsIn(req.body, ids, state)
  if (!ids.size) return
  // System mode, both worlds: it has to see other tenants' venues to refuse them.
  const here = practiceNow()
  const why = 'only whether an id is another group\'s venue, or the other world\'s'
  const venues = await asSystem(why, () => atPractice('both', why, () => withSystem(tx => tx`
      SELECT v.id, v.tenant_id = ${req.tenantId} AS own, p.venue_id IS NOT NULL AS practice,
             EXISTS (SELECT 1 FROM practice_venues h WHERE h.tenant_id = ${req.tenantId} AND h.venue_id::text = ${here}) AS at_practice
        FROM venues v LEFT JOIN practice_venues p ON p.venue_id = v.id WHERE v.id = ANY(${[...ids]}::uuid[])`)))
  // The one world never names the other's: a real venue's row would point at a practice copy, or one copy's at another.
  if (venues.some(v => !v.own || (v.at_practice ? v.id !== here : v.practice))) throw httpError(404, 'Venue not found')
}
