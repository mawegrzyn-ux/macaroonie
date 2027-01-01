// src/routes/gloriafoodMapping.js
//
// The Item mapping page's GloriaFood part (inventory.gloriafood-usage,
// migration 413). Mounted at /api/gloriafood/mapping.
//
// Deliveroo's and Just Eat's names (migration 449) are the same page with
// source=delivery_apps (in the query, or beside rules): rules of their own.
//
//   GET    /?venue_id=        the dishes and options of the last 30 days'
//                             GloriaFood orders with their state and a suggested
//                             match (services/gloriafoodMappingSvc.js), our
//                             dishes and options to pick from, and the venues
//                             with GloriaFood: whether another till's sales come
//                             in there, and whether its GloriaFood orders are
//                             rung up on a till too
//   GET    /venues            those venues alone
//   PUT    /rules             { rules: [rule] }: each made, or the one for the
//                             same name and scope replaced (all or none)
//   DELETE /rules/:gloriaRuleId
//   PUT    /venues/:venueId/till   { rung_up_on_till: true | false | null }
//
// Cash-up view reads; manage changes. A change works the open days' usage out
// again (stock's marksUsageOnChange()); a closed period's days never change.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { httpError } from '../middleware/error.js'
import { gfDishRef, gfOptionRef, gfTakes, GF_ACTIONS } from '../../../shared/gloriafoodMapping.js'
import { gloriaThings, otherTills, MAP_SOURCES } from '../services/gloriafoodMappingSvc.js'
import { appVenues } from '../services/deliveryAppsSvc.js'
import { venueOurs } from '../services/itemMappingSvc.js'
import { marksUsageOnChange } from '../services/stockUsageSvc.js'

const UUID = z.string().uuid()
const canView   = [requirePermission('cash_recon', 'view')]
const canManage = [requirePermission('cash_recon', 'manage')]

const Source = z.enum(Object.keys(MAP_SOURCES)).default('gloriafood')

export const GloriaRuleBody = z.object({
  venue_id:          UUID.nullable(),
  what:              z.enum(['dish', 'option']),
  name:              z.string().trim().min(1).max(200),
  group_name:        z.string().trim().max(200).nullable(),
  action:            z.enum(Object.keys(GF_ACTIONS)),
  target_item_id:    UUID.nullable(),
  target_combo_id:   UUID.nullable(),
  target_option_ids: z.array(UUID).max(10),
}).strict()
export const GloriaRulesBody = z.object({ source: Source, rules: z.array(GloriaRuleBody).min(1).max(200) }).strict()
export const GloriaTillBody = z.object({ rung_up_on_till: z.boolean().nullable() }).strict()

/** A rule's targets, each on a menu its venue sells (every menu for the group's); what goes in the table. */
function checked(rule, ours) {
  if (rule.action !== 'map') return { ...rule, target_item_id: null, target_combo_id: null, target_option_ids: [] }
  const name = '"' + rule.name + '"'
  const dish = id => ours.dishes.find(d => d.id === id)
  const id = rule.target_combo_id || rule.target_item_id
  if (rule.target_combo_id && rule.target_item_id) throw httpError(422, name + ': pick one dish', { code: 'target' })
  if (id && !dish(id)) throw httpError(422, name + ': that dish isn\'t on a menu sold there', { code: 'target' })
  if (rule.target_option_ids.some(o => !ours.options.some(x => x.id === o))) throw httpError(422, name + ': that option isn\'t on a menu sold there', { code: 'target' })
  if (rule.what === 'option') {
    if (!!id === rule.target_option_ids.length > 0 || rule.target_option_ids.length > 1) throw httpError(422, name + ': pick one option, or one dish', { code: 'target' })
    if (id && dish(id).kind === 'combo') throw httpError(422, name + ': an option can\'t be a meal deal', { code: 'target' })
  } else if (!id) throw httpError(422, name + ': pick a dish', { code: 'target' })
  const deal = !!id && dish(id).kind === 'combo'
  return { ...rule, target_item_id: deal ? null : id || null, target_combo_id: deal ? id : null, target_option_ids: deal ? [] : [...new Set(rule.target_option_ids)] }
}

/** The venues with GloriaFood (linked, or with orders kept), each with what is known of its other tills. */
async function gloriaVenues(tx, tenantId, source) {
  if (source === 'delivery_apps') {
    const apps = await appVenues(tx, tenantId)
    const rows = await tx`SELECT id AS venue_id, name AS venue_name FROM venues WHERE tenant_id = ${tenantId} AND id = ANY(${[...apps.keys()]}::uuid[]) ORDER BY name`
    return rows.map(v => ({ ...v, linked: true, takes: apps.get(v.venue_id).takes }))
  }
  const [venues, tills] = await Promise.all([
    tx`SELECT v.id AS venue_id, v.name AS venue_name, l.rung_up_on_till, l.id IS NOT NULL AS linked
         FROM venues v LEFT JOIN gloriafood_venue_links l ON l.venue_id = v.id AND l.tenant_id = v.tenant_id
        WHERE v.tenant_id = ${tenantId}
          AND (l.id IS NOT NULL OR EXISTS (SELECT 1 FROM gloriafood_orders g WHERE g.venue_id = v.id AND g.tenant_id = v.tenant_id))
        ORDER BY v.name`,
    otherTills(tx, tenantId),
  ])
  return venues.map(v => ({ ...v, other_till: tills.has(v.venue_id), takes: gfTakes({ rung_up_on_till: v.rung_up_on_till, other_till: tills.has(v.venue_id) }) }))
}

export default async function gloriafoodMappingRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireOwnVenue('venueId'))
  marksUsageOnChange(app)

  app.get('/', { preHandler: canView }, async req => {
    const { venue_id = null, source } = z.object({ venue_id: UUID.optional(), source: Source }).parse(req.query || {})
    return withTenant(req.tenantId, async tx => {
      const [things, ours, venues] = await Promise.all([
        gloriaThings(tx, req.tenantId, { venueId: venue_id, source }),
        venueOurs(tx, req.tenantId, venue_id),
        gloriaVenues(tx, req.tenantId, source),
      ])
      return {
        venue_id, source, source_label: MAP_SOURCES[source], actions: GF_ACTIONS, ...things,
        venues,
        our_dishes: ours.dishes.map(d => ({ id: d.id, name: d.name, kind: d.kind, section: d.section, menu: d.menu, group_ids: d.group_ids })),
        our_options: ours.options.map(o => ({ id: o.id, label: o.label, group_id: o.group_id, group_name: o.group_name })),
      }
    })
  })

  app.get('/venues', { preHandler: canView }, async req => {
    const { source } = z.object({ source: Source }).parse(req.query || {})
    return withTenant(req.tenantId, async tx => ({ venues: await gloriaVenues(tx, req.tenantId, source) }))
  })

  app.put('/rules', { preHandler: canManage }, async req => {
    const { source, rules } = GloriaRulesBody.parse(req.body)
    const by = req.user?.email ?? req.user?.sub ?? null
    return withTenant(req.tenantId, async tx => {
      const at = new Map()
      for (const id of new Set(rules.map(r => r.venue_id))) {
        if (id && !(await tx`SELECT 1 FROM venues WHERE id = ${id} AND tenant_id = ${req.tenantId}`).length) throw httpError(422, 'Venue not found')
        at.set(id, await venueOurs(tx, req.tenantId, id))
      }
      const saved = []
      for (const r of rules.map(x => checked(x, at.get(x.venue_id)))) {
        const ref = r.what === 'dish' ? gfDishRef(r.name) : gfOptionRef(r.group_name, r.name)
        const [row] = await tx`
          INSERT INTO gloriafood_map_rules (tenant_id, source, venue_id, what, ref, name, group_name, action, target_item_id, target_combo_id, target_option_ids, created_by)
          VALUES (${req.tenantId}, ${source}, ${r.venue_id}, ${r.what}, ${ref}, ${r.name}, ${r.what === 'option' ? r.group_name : null}, ${r.action},
                  ${r.target_item_id}, ${r.target_combo_id}, ${r.target_option_ids}::uuid[], ${by})
          ON CONFLICT (tenant_id, source, venue_id, what, ref) DO UPDATE
             SET name = EXCLUDED.name, group_name = EXCLUDED.group_name, action = EXCLUDED.action, target_item_id = EXCLUDED.target_item_id,
                 target_combo_id = EXCLUDED.target_combo_id, target_option_ids = EXCLUDED.target_option_ids, created_by = EXCLUDED.created_by, updated_at = now()
          RETURNING id, venue_id, what, ref, name, group_name, action, target_item_id, target_combo_id, target_option_ids`
        saved.push(row)
      }
      return { saved: saved.length, rules: saved }
    })
  })

  app.delete('/rules/:gloriaRuleId', { preHandler: canManage }, async req => {
    const id = UUID.parse(req.params.gloriaRuleId)
    const rows = await withTenant(req.tenantId, tx => tx`DELETE FROM gloriafood_map_rules WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING id`)
    if (!rows.length) throw httpError(404, 'Rule not found')
    return { ok: true }
  })

  app.put('/venues/:venueId/till', { preHandler: canManage }, async req => {
    const { rung_up_on_till } = GloriaTillBody.parse(req.body)
    const [row] = await withTenant(req.tenantId, tx => tx`
      UPDATE gloriafood_venue_links SET rung_up_on_till = ${rung_up_on_till}, updated_at = now()
       WHERE venue_id = ${req.params.venueId} AND tenant_id = ${req.tenantId} RETURNING venue_id, rung_up_on_till`)
    if (!row) throw httpError(422, 'This venue isn\'t linked to GloriaFood: link it in Cash-up settings, GloriaFood', { code: 'not_linked' })
    return row
  })
}
