// services/tillLayoutSvc.js
//
// Till layouts (migration 228; shared/pos/tillLayout.js): the layouts a
// venue's tills use, for their config, and the company's own ids check a
// saved layout goes through (sections, menus, dishes, discounts). And the
// clean-up of the taps counted on them (cleanUpTillTaps(), migration 266).
// venueMenus(): the menus, sections and dishes a venue's tills show, the one
// reader for the setup snapshot (GET /api/pos/venues/:venueId/setup) and
// Pepper's till words (services/tillLayoutAssistAi.js). layoutTaps(): the
// taps counted on a layout's buttons, the one reader for the heat map
// (GET /api/pos/till-layouts/:id/taps) and Pepper's reorder
// (services/tillReorderAi.js).

import { normaliseTillLayout, ownLayout, layoutIds } from '../../../shared/pos/tillLayout.js'
import { TAPS_KEEP_DAYS } from '../../../shared/pos/tillTaps.js'
import { systemSql } from '../config/db.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A till's own layout setting names a layout (not 'venue' or 'standard'). */
export const ownLayoutId = s => (typeof s?.till_layout === 'string' && UUID.test(s.till_layout) ? s.till_layout : null)

/**
 * The layouts a venue's tills use, by id: the venue's (pos_settings.till_layout_id),
 * its layout for phones (phone_layout_id, migration 246) and each till's own
 * (settings.till_layout). Each is { id, name, cols, rows, zones }.
 */
export async function venueTillLayouts(tx, tenantId, settings, devices = []) {
  const ids = new Set()
  if (settings?.till_layout_id) ids.add(settings.till_layout_id)
  if (settings?.phone_layout_id) ids.add(settings.phone_layout_id)
  for (const d of devices) {
    const own = ownLayoutId(d.settings)
    if (own) ids.add(own)
  }
  if (!ids.size) return {}
  const rows = await tx`
    SELECT id, name, layout FROM pos_till_layouts WHERE tenant_id = ${tenantId} AND id = ANY(${[...ids]}::uuid[])`
  return Object.fromEntries(rows.map(r => [r.id, { id: r.id, name: r.name, ...normaliseTillLayout(r.layout) }]))
}

/**
 * The menus a venue's tills can show (the company's and the venue's own,
 * { id, name, venue_id, is_published }), their sections ({ id, menu_id,
 * title }) and their dishes ({ id, section_id, name, price_pence, kind,
 * combo }), each in menu order.
 */
export async function venueMenus(tx, tenantId, venueId) {
  const menus = await tx`
    SELECT id, name, venue_id, is_published FROM menus WHERE tenant_id = ${tenantId} AND (venue_id IS NULL OR venue_id = ${venueId})
     ORDER BY sort_order, name`
  const menuIds = menus.map(m => m.id)
  const [sections, items] = await Promise.all([
    tx`SELECT id, menu_id, title FROM menu_sections
        WHERE tenant_id = ${tenantId} AND menu_id = ANY(${menuIds}::uuid[]) ORDER BY sort_order, title`,
    tx`SELECT i.id, i.section_id, i.name, i.price_pence, i.kind, i.combo FROM menu_items i
         JOIN menu_sections s ON s.id = i.section_id AND s.tenant_id = i.tenant_id
        WHERE i.tenant_id = ${tenantId} AND s.menu_id = ANY(${menuIds}::uuid[]) ORDER BY i.sort_order, i.name`,
  ])
  return { menus, sections, items }
}

/** A layout as stored: normalised, naming only the company's own sections, menus, dishes, discounts and charges. */
export async function ownTillLayout(tx, tenantId, raw) {
  const layout = normaliseTillLayout(raw)
  const ids = layoutIds(layout)
  const [sections, items, presets, menus, charges] = await Promise.all([
    ids.sections.length ? tx`SELECT id FROM menu_sections WHERE tenant_id = ${tenantId} AND id = ANY(${ids.sections}::uuid[])` : [],
    ids.items.length ? tx`SELECT id FROM menu_items WHERE tenant_id = ${tenantId} AND id = ANY(${ids.items}::uuid[])` : [],
    ids.presets.length ? tx`SELECT id FROM pos_discounts WHERE tenant_id = ${tenantId} AND id = ANY(${ids.presets}::uuid[])` : [],
    ids.menus.length ? tx`SELECT id FROM menus WHERE tenant_id = ${tenantId} AND id = ANY(${ids.menus}::uuid[])` : [],
    ids.charges.length ? tx`SELECT id FROM pos_charges WHERE tenant_id = ${tenantId} AND id = ANY(${ids.charges}::uuid[])` : [],
  ])
  return ownLayout(layout, {
    sectionIds: new Set(sections.map(r => r.id)),
    itemIds: new Set(items.map(r => r.id)),
    presetIds: new Set(presets.map(r => r.id)),
    menuIds: new Set(menus.map(r => r.id)),
    chargeIds: new Set(charges.map(r => r.id)),
  })
}

/**
 * Where each layout is used: { [id]: { venues: [{ id, name, phone }], tills: [{ id, name, venue_id, venue_name }] } }.
 * A venue's phone: true is its layout for phones (phone_layout_id).
 */
export async function layoutUses(tx, tenantId) {
  const [venues, tills] = await Promise.all([
    tx`SELECT u.layout_id, u.phone, v.id, v.name
         FROM (SELECT tenant_id, venue_id, till_layout_id AS layout_id, false AS phone FROM pos_settings WHERE tenant_id = ${tenantId} AND till_layout_id IS NOT NULL
               UNION ALL
               SELECT tenant_id, venue_id, phone_layout_id, true FROM pos_settings WHERE tenant_id = ${tenantId} AND phone_layout_id IS NOT NULL) u
         JOIN venues v ON v.id = u.venue_id AND v.tenant_id = u.tenant_id
        ORDER BY v.name, u.phone`,
    tx`SELECT d.settings->>'till_layout' AS layout_id, d.id, d.name, d.venue_id, v.name AS venue_name
         FROM pos_devices d JOIN venues v ON v.id = d.venue_id AND v.tenant_id = d.tenant_id
        WHERE d.tenant_id = ${tenantId} AND d.kind = 'terminal' AND d.revoked_at IS NULL
          AND d.settings->>'till_layout' IS NOT NULL AND d.settings->>'till_layout' NOT IN ('venue', 'standard')
        ORDER BY v.name, d.name`,
  ])
  const out = {}
  const at = id => (out[id] ||= { venues: [], tills: [] })
  for (const v of venues) at(v.layout_id).venues.push({ id: v.id, name: v.name, phone: v.phone })
  for (const t of tills) at(t.layout_id).tills.push({ id: t.id, name: t.name, venue_id: t.venue_id, venue_name: t.venue_name })
  return out
}

/**
 * The taps counted on a layout's buttons (pos_till_taps, migration 266) over
 * the last days (today and the days - 1 before it), by zone and cell, most
 * first, with the words each cell last showed. venueId, deviceId and staffId
 * narrow it (null: every venue, till and person). Rows of
 * { zone_id, zone_type, cell, taps, label }; heatOf() (shared/pos/tillTaps.js)
 * turns them into the heat map.
 */
export async function layoutTaps(tx, tenantId, layoutId, { days, venueId = null, deviceId = null, staffId = null }) {
  return tx`
    SELECT t.zone_id, t.zone_type, t.cell, sum(t.taps)::int AS taps, (array_agg(t.label ORDER BY t.updated_at DESC))[1] AS label
      FROM pos_till_taps t
     WHERE t.tenant_id = ${tenantId} AND t.layout_id = ${layoutId} AND t.day > current_date - ${days}::int
       ${venueId ? tx`AND t.venue_id = ${venueId}` : tx``}
       ${deviceId ? tx`AND t.device_id = ${deviceId}` : tx``}
       ${staffId ? tx`AND t.staff_id = ${staffId}` : tx``}
     GROUP BY 1, 2, 3 ORDER BY 4 DESC, 1, 3`
}

/**
 * The hourly clean-up (jobs/ai-cleanup.js): till tap counts (pos_till_taps,
 * migration 266) older than TAPS_KEEP_DAYS go, at every venue. POST
 * /pos-api/till-taps also clears its own venue's as it adds, but a venue whose
 * tills stop sending (closed, the till not used, the layout taken off) would
 * otherwise keep its counts by person for good. Across tenants on purpose
 * (system mode). Returns { removed }.
 */
export async function cleanUpTillTaps() {
  const gone = await systemSql`
    DELETE FROM pos_till_taps WHERE day < current_date - ${TAPS_KEEP_DAYS}::int
  `
  return { removed: gone.count }
}
