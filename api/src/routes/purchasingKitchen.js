// src/routes/purchasingKitchen.js
//
// A venue asks the central kitchen that supplies it (inventory.central-kitchen,
// migration 420; docs/INVENTORY.md 6.5), mounted at /api/purchasing: the Order
// tab of Supplier orders. Not a supplier order: no price, number, email or
// approval. Supplier orders decides who may (Use to ask), not Stock; what is on
// hand and Suggest need Stock view, as on the order form. The kitchen is named
// by its own id, never its venue's (docs/VENUE_ACCESS.md).
//
//   GET  /venues/:venueId/kitchens                       the kitchens that supply it, each with its next day, and what
//                                                        was asked for (open, or for a day of the last week or later)
//   GET  /venues/:venueId/kitchens/:kitchenId?day=&ask_id=   the form: what it supplies, on hand, on its way, usual, last time
//   GET  /venues/:venueId/kitchens/:kitchenId/suggest?day=&ask_id=   what to ask for (suggestFor())
//   POST /venues/:venueId/kitchens/:kitchenId/asks       AskBody with save_key (409 already_asked, ask_id: that day has one)
//   PUT  /kitchen-asks/:askId                            AskBody with version, whole
//   POST /kitchen-asks/:askId/cancel                     { version }

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { wholeGroup } from '../config/venueLimit.js'
import { requireAuth, requirePermission, requireAnyPermission, permissionLevels } from '../middleware/auth.js'
import { permissionAtLeast } from '../config/modules.js'
import { httpError } from '../middleware/error.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { deliveryDateChoices, deliveryDayProblem, deadlineText, nextDeliveryDate, nowAt, addDays } from '../../../shared/procurement.js'
import { arrivingBefore, deliveryAfter } from '../../../shared/forecast.js'
import { entriesToBase } from '../../../shared/stock.js'
import { anySent, isOpen, changeProblem } from '../../../shared/centralKitchen.js'
import { loadVenue } from '../services/purchasingSvc.js'
import { changedSince, loadCountItems, loadStockOnHand, saveMark, savedBefore, stockPerson } from '../services/stockSvc.js'
import { loadIncoming, suggestFor, venuePars } from '../services/stockForecastSvc.js'
import { askView, changedMeanwhile, kitchensFor, kitchenSettings, loadAsks, lockAsk, suppliedItems } from '../services/stockKitchenSvc.js'

const canView = requireAnyPermission(['purchasing', 'purchasing_approve', 'purchasing_setup'], 'view')
const canAsk = requirePermission('purchasing', 'use')
const Id = z.string().uuid()
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const Fields = {
  day: Day,
  note: z.string().trim().max(500).nullable().optional(),
  lines: z.array(z.object({ item_id: Id, qty: z.number().positive().max(100000000), unit: z.string().trim().min(1).max(80) }).strict()).min(1).max(300),
}
export const AskBody = z.object({ ...Fields, save_key: Id.optional() }).strict()
export const ChangeBody = z.object({ ...Fields, version: z.number().int().positive() }).strict()
const FormQuery = z.object({ day: Day.optional(), ask_id: Id.optional() })
const BACK_DAYS = 7

/** Why the person can't ask for this venue: theirs by their login, and on a shared device the device's. Never their Stock level. */
function askProblem(req, venueId) {
  if (req.venueLimit && !req.venueLimit.includes(venueId)) return 'That venue isn\'t one of yours.'
  const device = req.sharedDevice
  if (device?.venue_id && device.venue_id !== venueId) return 'This shared device is ' + (device.venue_name || 'another venue') + '\'s: ask for the other venue on a device there, or signed in as yourself'
  return null
}
const mustAsk = (req, venueId) => { const why = askProblem(req, venueId); if (why) throw httpError(403, why, { code: 'venue' }) }

const daysOf = k => {
  const now = nowAt(k.timezone), next = nextDeliveryDate(k.settings, now)
  return { now, next, days: deliveryDateChoices({ ...k.settings, next_delivery: next }, 6).map(day => ({ day, by: deadlineText(k.settings, day, now).replace(/^order by/, 'ask by') })) }
}

async function kitchenOf(tx, tenantId, venueId, kitchenId) {
  const k = (await kitchensFor(tx, tenantId, venueId)).find(x => x.id === kitchenId)
  if (!k) throw httpError(404, 'That kitchen doesn\'t supply this venue')
  return k
}

/** A request of the venue's own (the kitchen's people can read it, never change it), its kitchen's settings and clock. */
async function ownAsk(tx, req, id) {
  const [a] = await loadAsks(tx, req.tenantId, { ids: [id] })
  if (!a) throw httpError(404, 'Request not found')
  mustAsk(req, a.to_venue_id)
  return a
}
async function clockOf(tx, tenantId, ask) {
  // Its set-up as it is now, switched off or no longer supplying the venue too.
  const [k] = await tx`SELECT delivery_days, lead_days, cutoff_time FROM central_kitchens WHERE id = ${ask.kitchen_id} AND tenant_id = ${tenantId}`
  const [v] = await wholeGroup(tx, () => tx`SELECT timezone FROM venues WHERE id = ${ask.from_venue_id} AND tenant_id = ${tenantId}`)
  return { settings: kitchenSettings(k), now: nowAt(v?.timezone) }
}
const viewOf = async (tx, tenantId, id) => {
  const [a] = await loadAsks(tx, tenantId, { ids: [id] })
  return askView(a, await clockOf(tx, tenantId, a))
}

/** The lines sized from the items' own units. had: what the request held, which may stay though it is no longer supplied. */
async function sizeLines(tx, tenantId, kitchen, lines, had = []) {
  if (new Set(lines.map(l => l.item_id)).size !== lines.length) throw httpError(422, 'An item is on the request twice', { code: 'twice' })
  const items = await loadCountItems(tx, tenantId, lines.map(l => l.item_id))
  const ok = new Set([...(kitchen ? await suppliedItems(tx, tenantId, kitchen.id) : []).map(s => s.item_id), ...had])
  const off = lines.find(l => !items.has(l.item_id) || !ok.has(l.item_id))
  if (off) throw httpError(422, (items.get(off.item_id)?.name || 'An item') + ' isn\'t supplied by the kitchen any more. Take it off.', { code: 'not_supplied', item_id: off.item_id })
  return lines.map((l, n) => {
    const item = items.get(l.item_id), r = entriesToBase([{ qty: l.qty, unit: l.unit }], item.count_units, item)
    if (r.problem || !(r.qty_base > 0)) throw httpError(422, r.problem || 'That is too little of ' + item.name, { code: 'unit' })
    return { item_id: l.item_id, sort_order: n, qty: l.qty, unit: String(r.entries[0]?.label || l.unit).slice(0, 80), qty_base: r.qty_base }
  })
}
const writeLines = (tx, tenantId, askId, lines) => tx`INSERT INTO kitchen_ask_lines ${tx(lines.map(l => ({ tenant_id: tenantId, ask_id: askId, ...l })))}`

function assertDay(kitchen, day) {
  const why = deliveryDayProblem(kitchen.settings, day, nowAt(kitchen.timezone), kitchen.name)
  if (why) throw httpError(422, why.message + (why.code === 'late' ? '. Ring them if you need it' : ''), { code: 'day', why: why.code })
}

/** What was asked for of each item last time, in its unit. */
async function lastAsked(tx, tenantId, venueId, itemIds, exceptAskId) {
  const rows = itemIds.length ? await tx`
    SELECT DISTINCT ON (l.item_id) l.item_id, l.qty::float8 AS qty, l.unit, l.qty_base::float8 AS qty_base, a.day::text AS day
      FROM kitchen_ask_lines l JOIN kitchen_asks a ON a.id = l.ask_id AND a.tenant_id = l.tenant_id
     WHERE l.tenant_id = ${tenantId} AND a.to_venue_id = ${venueId} AND a.cancelled_at IS NULL AND l.item_id = ANY(${itemIds}::uuid[])
       AND (${exceptAskId}::uuid IS NULL OR a.id <> ${exceptAskId}::uuid)
     ORDER BY l.item_id, a.day DESC, a.asked_at DESC` : []
  return new Map(rows.map(({ item_id, ...r }) => [item_id, r]))
}

/** A request named in the query must be this venue's own. */
async function askInQuery(tx, tenantId, id, venueId, kitchenId) {
  if (!id) return null
  const [a] = await loadAsks(tx, tenantId, { ids: [id] })
  if (!a || a.to_venue_id !== venueId || a.kitchen_id !== kitchenId) throw httpError(404, 'Request not found')
  return a
}

export default async function purchasingKitchenRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireOwnVenue('venueId'))

  app.get('/venues/:venueId/kitchens', { preHandler: canView }, async req => {
    const lv = await permissionLevels(req, ['purchasing'])
    const venueId = req.params.venueId
    return withTenant(req.tenantId, async tx => {
      const venue = await loadVenue(tx, req.tenantId, venueId)
      const kitchens = await kitchensFor(tx, req.tenantId, venueId)
      const asks = await loadAsks(tx, req.tenantId, { to: venueId, since: addDays(nowAt(venue.timezone).date, -BACK_DAYS) })
      const views = []
      for (const a of asks) views.push({ ...askView(a, await clockOf(tx, req.tenantId, a)), open: isOpen(a) })
      const items = new Map()
      for (const k of kitchens) items.set(k.id, (await suppliedItems(tx, req.tenantId, k.id)).length)
      return {
        kitchens: kitchens.map(k => { const d = daysOf(k); return { id: k.id, name: k.name, item_count: items.get(k.id), next: d.days[0] || null } }),
        asks: views, can_ask: permissionAtLeast(lv.purchasing, 'use') && !askProblem(req, venueId),
      }
    })
  })

  app.get('/venues/:venueId/kitchens/:kitchenId', { preHandler: canView }, async req => {
    const q = FormQuery.parse(req.query || {})
    const lv = await permissionLevels(req, ['stock', 'purchasing'])
    const seesStock = permissionAtLeast(lv.stock, 'view')
    const venueId = req.params.venueId
    return withTenant(req.tenantId, async tx => {
      const ask = await askInQuery(tx, req.tenantId, q.ask_id, venueId, req.params.kitchenId)
      const k = (await kitchensFor(tx, req.tenantId, venueId)).find(x => x.id === req.params.kitchenId)
      if (!k && !ask) throw httpError(404, 'That kitchen doesn\'t supply this venue')
      const supplied = k ? await suppliedItems(tx, req.tenantId, k.id) : []
      const rows = [...supplied, ...(ask?.lines || []).filter(l => !supplied.some(s => s.item_id === l.item_id)).map(l => ({ item_id: l.item_id, name: l.name, base_unit: l.base_unit, gone: true }))]
      const ids = rows.map(r => r.item_id)
      const d = k ? daysOf(k) : null
      const day = q.day || ask?.day || d?.next || null
      const after = k && day ? deliveryAfter(k.settings, day) : null
      const [items, hand, incoming, pars, last] = await Promise.all([
        loadCountItems(tx, req.tenantId, ids),
        seesStock && ids.length ? loadStockOnHand(tx, req.tenantId, { venueIds: [venueId], itemIds: ids, allItems: true }) : [],
        loadIncoming(tx, req.tenantId, venueId, ids, { exceptAskId: ask?.id ?? null }),
        venuePars(tx, req.tenantId, venueId, ids),
        lastAsked(tx, req.tenantId, venueId, ids, ask?.id ?? null),
      ])
      const handOf = new Map(hand.map(h => [h.item_id, h.on_hand]))
      return {
        kitchen: { id: req.params.kitchenId, name: k?.name ?? ask.from_name }, day, days: d?.days || [], sees_stock: seesStock,
        ask: ask ? askView(ask, await clockOf(tx, req.tenantId, ask)) : null,
        can_ask: permissionAtLeast(lv.purchasing, 'use') && !askProblem(req, venueId),
        items: rows.map(r => ({
          item_id: r.item_id, name: r.name, base_unit: r.base_unit, gone: !!r.gone,
          units: items.get(r.item_id)?.count_units || [], default_unit: items.get(r.item_id)?.default_unit || r.base_unit,
          ...(seesStock ? { on_hand: handOf.get(r.item_id) ?? null } : {}),
          on_order: arrivingBefore(incoming.get(r.item_id), after).in_time, par_base: pars.get(r.item_id) ?? null, last: last.get(r.item_id) || null,
        })),
      }
    })
  })

  app.get('/venues/:venueId/kitchens/:kitchenId/suggest', { preHandler: canAsk }, async req => {
    const q = FormQuery.parse(req.query || {})
    const lv = await permissionLevels(req, ['stock'])
    if (!permissionAtLeast(lv.stock, 'view')) throw httpError(403, 'Suggesting amounts needs Stock view: it reads what is on hand')
    const venueId = req.params.venueId
    return withTenant(req.tenantId, async tx => {
      const k = await kitchenOf(tx, req.tenantId, venueId, req.params.kitchenId)
      const ask = await askInQuery(tx, req.tenantId, q.ask_id, venueId, k.id)
      const venue = await loadVenue(tx, req.tenantId, venueId)
      const supplied = await suppliedItems(tx, req.tenantId, k.id)
      const ids = supplied.map(s => s.item_id)
      const [items, pars, last] = await Promise.all([loadCountItems(tx, req.tenantId, ids), venuePars(tx, req.tenantId, venueId, ids), lastAsked(tx, req.tenantId, venueId, ids, ask?.id ?? null)])
      const s = await suggestFor(tx, req.tenantId, {
        venue, supplier: { id: k.id, name: k.name, ...k.settings, next_delivery: daysOf(k).next }, deliveryDate: q.day || ask?.day || null, exceptAskId: ask?.id ?? null,
        items: supplied.map(i => {
          const item = items.get(i.item_id), u = item?.count_units.find(c => c.key === item.default_unit)
          return { item_id: i.item_id, name: i.name, base_unit: i.base_unit, since: i.since, par_base: pars.get(i.item_id) ?? null, quote: u ? { id: null, pack_base_qty: u.base_qty, pack_label: u.label } : null }
        }),
      })
      return {
        day: s.next_delivery, after: s.after,
        lines: s.lines.map(l => {
          const item = items.get(l.item_id), unit = item?.default_unit, was = last.get(l.item_id)
          // In the unit it was asked in while that is still its size, else the same amount in the item's own.
          const same = was && item?.count_units.find(c => c.label === was.unit && Math.abs(c.base_qty * was.qty - was.qty_base) < 0.01)
          const own = item?.count_units.find(c => c.key === unit)
          // Nothing to go on: what was asked for last time, said so.
          const from = l.basis === 'none' && was ? { basis: 'last', qty: same || !own ? was.qty : Math.round((was.qty_base / own.base_qty) * 1000) / 1000, unit: same ? same.key : unit, summary: 'As last time: ' + was.qty + ' ' + was.unit } : null
          return { item_id: l.item_id, name: l.name, basis: l.basis, qty: l.qty, unit, summary: l.summary, words: l.words, ...from }
        }),
      }
    })
  })

  app.post('/venues/:venueId/kitchens/:kitchenId/asks', { preHandler: canAsk }, async (req, reply) => {
    const b = AskBody.parse(req.body || {})
    const venueId = req.params.venueId
    mustAsk(req, venueId)
    const { by } = await stockPerson(req)
    const mark = saveMark(b)
    const out = await withTenant(req.tenantId, async tx => {
      const made = await savedBefore(tx, req.tenantId, 'kitchen_asks', venueId, mark)
      if (made) {
        const v = await viewOf(tx, req.tenantId, made.id)
        if (!made.same) throw changedSince(v.id, 'the request is with ' + v.from_name, 'open that one and change it')
        return { ...v, again: true }
      }
      const k = await kitchenOf(tx, req.tenantId, venueId, req.params.kitchenId)
      assertDay(k, b.day)
      await tx`SELECT pg_advisory_xact_lock(hashtext(${'kitchen_ask:' + k.id + venueId + b.day}))`
      const [one] = await tx`SELECT id, asked_by FROM kitchen_asks WHERE tenant_id = ${req.tenantId} AND kitchen_id = ${k.id} AND to_venue_id = ${venueId} AND day = ${b.day}
                                AND cancelled_at IS NULL AND closed_at IS NULL AND settled_at IS NULL LIMIT 1`
      if (one) throw httpError(409, (one.asked_by || 'Somebody') + ' has asked ' + k.name + ' for that day already. Open that request and change it.', { code: 'already_asked', ask_id: one.id })
      const lines = await sizeLines(tx, req.tenantId, k, b.lines)
      const [a] = await tx`
        INSERT INTO kitchen_asks (tenant_id, kitchen_id, from_venue_id, to_venue_id, day, note, asked_by, save_key, save_hash)
        VALUES (${req.tenantId}, ${k.id}, ${k.venue_id}, ${venueId}, ${b.day}, ${b.note || null}, ${by}, ${mark.save_key}, ${mark.save_hash}) RETURNING id`
      await writeLines(tx, req.tenantId, a.id, lines)
      return viewOf(tx, req.tenantId, a.id)
    })
    return reply.code(out.again ? 200 : 201).send(out)
  })

  app.put('/kitchen-asks/:askId', { preHandler: canAsk }, async req => {
    const b = ChangeBody.parse(req.body || {})
    const { by } = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      const lock = await lockAsk(tx, req.tenantId, req.params.askId)
      const a = await ownAsk(tx, req, lock.id)
      if (lock.version !== b.version) throw changedMeanwhile('This request')
      const { settings, now } = await clockOf(tx, req.tenantId, a)
      const why = changeProblem(a, a.lines, settings, now, a.from_name)
      if (why) throw httpError(409, why, { code: 'too_late' })
      const k = (await kitchensFor(tx, req.tenantId, a.to_venue_id)).find(x => x.id === a.kitchen_id) || null
      if (b.day !== a.day) {
        if (!k) throw httpError(422, a.from_name + ' doesn\'t supply this venue any more, so the day can\'t move.', { code: 'day' })
        assertDay(k, b.day)
        await tx`SELECT pg_advisory_xact_lock(hashtext(${'kitchen_ask:' + k.id + a.to_venue_id + b.day}))`
        const [one] = await tx`SELECT id FROM kitchen_asks WHERE tenant_id = ${req.tenantId} AND kitchen_id = ${k.id} AND to_venue_id = ${a.to_venue_id} AND day = ${b.day} AND id <> ${a.id}
                                  AND cancelled_at IS NULL AND closed_at IS NULL AND settled_at IS NULL LIMIT 1`
        if (one) throw httpError(409, 'There is a request for that day already. Change that one.', { code: 'already_asked', ask_id: one.id })
      }
      const lines = await sizeLines(tx, req.tenantId, k, b.lines, a.lines.map(l => l.item_id))
      await tx`DELETE FROM kitchen_ask_lines WHERE ask_id = ${a.id} AND tenant_id = ${req.tenantId}`
      await writeLines(tx, req.tenantId, a.id, lines)
      await tx`UPDATE kitchen_asks SET day = ${b.day}, note = ${b.note || null}, changed_at = now(), changed_by = ${by}, version = version + 1 WHERE id = ${a.id} AND tenant_id = ${req.tenantId}`
      return viewOf(tx, req.tenantId, a.id)
    })
  })

  app.post('/kitchen-asks/:askId/cancel', { preHandler: canAsk }, async req => {
    const b = z.object({ version: z.number().int().positive() }).strict().parse(req.body || {})
    const { by } = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      const lock = await lockAsk(tx, req.tenantId, req.params.askId)
      const a = await ownAsk(tx, req, lock.id)
      if (lock.version !== b.version) throw changedMeanwhile('This request')
      if (a.cancelled_at || a.closed_at || anySent(a.lines, a.transfers)) {
        throw httpError(409, a.cancelled_at ? 'It is cancelled already.' : a.from_name + ' has sent some of it or closed it already.', { code: 'too_late' })
      }
      await tx`UPDATE kitchen_asks SET cancelled_at = now(), cancelled_by = ${by}, save_key = NULL, version = version + 1 WHERE id = ${a.id} AND tenant_id = ${req.tenantId}`
      return viewOf(tx, req.tenantId, a.id)
    })
  })
}
