// src/middleware/stockLevel.js
//
// A person's Stock level at each of their venues (docs/VENUE_ACCESS.md 5,
// migration 418): Manage at one, Use at another. Their role is the ceiling
// (requirePermission('stock', ...) has asked that already); this lowers it at
// the venue the change is at, found from the address or from the record it
// names, never from the page. enforceVenueLimit() calls it on every
// /api/stock route for someone limited to certain venues; nobody else has a
// level of their own per venue.
//
// A transfer has two venues: its routes ask stockAt() of the end the person
// acts at (venueProblem() in routes/stock.js).

import { withTenant } from '../config/db.js'
import { LATER_WORDS } from '../config/venueLimit.js'
import { permissionAtLeast } from '../config/modules.js'
import { httpError } from './error.js'

// The record a stock route names, and its table. A new one that isn't here is refused.
const RECORDS = {
  counts: 'stock_counts', areas: 'stock_areas', adjustments: 'stock_adjustments', periods: 'stock_periods',
  production: 'stock_production', waste: 'stock_waste', 'key-lists': 'stock_key_lists',
}

const HAS = { view: 'can see stock', use: 'can count and log stock' }
export const stockWords = level => 'At this venue your login ' + (HAS[level] || HAS.view) + ', but not do this. An owner can change it on Logins.'

/** The most the person has on Stock at a venue: null when only their role says. */
export const stockAt = (req, venueId) => req.venueStock?.[String(venueId).toLowerCase()] ?? null   // Postgres takes an id in capitals too

async function venueOfRecord(req) {
  const [, , , kind, name] = req.routeOptions.url.split('/')   // /api/stock/<kind>/:id
  if (!name?.startsWith(':')) return { none: true }
  const table = RECORDS[kind]
  if (!table) return { unknown: true }
  const [row] = await withTenant(req.tenantId, tx => tx`
    SELECT venue_id FROM ${tx(table)} WHERE id = ${req.params[name.slice(1)]} AND tenant_id = ${req.tenantId}`)
  return { venueId: row?.venue_id ?? null }
}

export async function enforceStockLevel(req) {
  if (!req.routeOptions.url.startsWith('/api/stock/') || !Object.keys(req.venueStock || {}).length) return
  const need = req.routeOptions.config?.stockLevel || 'view'
  let venueId = req.params?.venueId ?? null
  if (!venueId) {
    if (req.routeOptions.url.startsWith('/api/stock/transfers/')) return
    const r = await venueOfRecord(req)
    if (r.unknown && need !== 'view') throw httpError(403, LATER_WORDS, { code: 'venue_limit' })
    // The record's own venue, whatever venue the address adds; that only counts
    // on a read that names no record (what the page may show, /meta).
    venueId = r.none ? (need === 'view' ? req.query?.venue_id ?? null : null) : r.venueId
  }
  // stockAccess() shows and allows no more than this.
  const at = [venueId, need !== 'view' ? req.body?.venue_id : null].filter(Boolean).map(v => stockAt(req, v)).filter(Boolean)
  req.stockHere = at.length ? at.reduce((a, b) => (permissionAtLeast(a, b) ? b : a)) : null
  if (req.stockHere && !permissionAtLeast(req.stockHere, need)) throw httpError(403, stockWords(req.stockHere), { code: 'stock_level' })
}
