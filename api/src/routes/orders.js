// src/routes/orders.js
//
// Admin web-ordering API (migration 122). Mounted at /api/orders.
// Modules: web_orders (handle orders, sold out, pause) and
// web_ordering_setup (ordering settings).
//
//   GET    /gateways                         payment gateways the platform knows
//   GET    /settings/:venueId                ordering settings (+ the menus online, set on Menus > Menu times)
//   PUT    /settings/:venueId                save ordering settings
//   GET    /address-lookup                   the group's Ideal Postcodes key (its last four), limit and use
//   PUT    /address-lookup                   { api_key? , daily_limit? }: the key is checked with the service
//   DELETE /address-lookup                   guests type their address again
//   POST   /pause/:venueId                   pause / resume taking orders (message: null clears the one
//                                            guests are told, left out keeps it)
//   POST   /hours/:venueId                   { until: 'HH:MM' | null } take orders later
//                                            today (or back to the usual hours), migration 223
//   GET    /availability/:venueId            orderable dishes with sold-out state
//   PUT    /availability/:venueId/:itemId    { sold_out: 'today' | 'indefinite' | false }
//   GET    /report?venue_id=&from=&to=       totals, by day, by payment, top dishes, promotions
//   GET    /transactions?venue_id=&from=&to=[&source=&tender=&counted=1]
//                                            every online sale (own + GloriaFood) with its
//                                            tender, totals by tender and source
//   GET    /transactions.csv?...             the same rows as a spreadsheet
//   GET    /?venue_id=&date=&include_unpaid= orders for a day
//   GET    /:id                              one order with its events and payments
//   POST   /:id/status                       { to, reason?, prep_minutes? }
//   POST   /:id/promised                     { promised_at }
//   POST   /:id/mark-paid                    { method: 'cash' | 'card_terminal' }
//   POST   /:id/refund                       { amount_pence?, reason? }
//   POST   /gloriafood/:id/status            { to: accepted | preparing | ready | completed }
//
// GET / also returns the venue's GloriaFood orders for the day (migration
// 159) when the venue's GloriaFood link has show_on_board on: same shape,
// source 'gloriafood', mixed in by ready time. Their board status is ours
// only (GloriaFood isn't told); a cancelled GloriaFood order shows as
// cancelled and can't be moved. Orders imported from GloriaFood's export
// (migration 162) are added on days before today, marked imported, and
// can't be moved either.

import { z } from 'zod'
import { ensureTaxDefaults, loadOrderTypes } from '../services/taxSvc.js'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { listGateways, COUNTER_METHODS } from '../services/paymentGateways/index.js'
import { GUEST_MAY } from '../services/phoneOrderSvc.js'
import {
  loadSettings, loadOrderingMenu, loadAdminOrder, adminOrder, localParts,
  changeStatus, changePromisedTime, markPaid, refundOrder, todayHours, extensionFor,
} from '../services/orderSvc.js'
import { broadcast } from '../config/ws.js'
import { boardAppOrders } from '../services/deliveryAppsSvc.js'
import { boardOrders, boardOrder } from '../services/gloriafoodSvc.js'
import { kitchenOnGloriaFood } from '../services/kitchenSvc.js'
import { setSoldOut, soldOutItemIds, announceSoldOut } from '../services/soldOut.js'
import { onlineTransactions, transactionsCsv, MAX_DAYS, SOURCES } from '../services/onlineSalesSvc.js'
import { isScheduled, scheduleLabel } from '../../../shared/menuSchedule.js'
import { lookupView, removeKey, saveKey, saveLimit } from '../services/addressLookup.js'
import { areasProblem, MAX_AREAS, MAX_POSTCODES } from '../../../shared/delivery.js'

const uuid = z.string().uuid()
const hm = z.string().regex(/^\d{2}:\d{2}$/)
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

// shared/menuSchedule.js has the rules; migration 130.
export const MenuSchedule = z.object({
  from:  ymd.nullable().optional(),
  until: ymd.nullable().optional(),
  times: z.array(z.object({
    days:  z.array(z.number().int().min(0).max(6)).max(7),
    start: hm,
    end:   hm,
  })).max(14).default([]),
})

const SettingsBody = z.object({
  is_enabled:              z.boolean(),
  is_paused:               z.boolean().default(false),
  pause_message:           z.string().max(300).nullable().optional(),
  hours: z.array(z.object({
    day:     z.number().int().min(0).max(6),
    windows: z.array(z.object({ open: hm, close: hm })).max(6).default([]),
  })).max(7),
  allow_asap:              z.boolean().default(true),
  lead_time_mins:          z.number().int().min(0).max(240),
  slot_interval_mins:      z.union([z.literal(5), z.literal(10), z.literal(15), z.literal(20), z.literal(30), z.literal(60)]),
  max_orders_per_slot:     z.number().int().min(1).max(500).nullable(),
  max_days_ahead:          z.number().int().min(0).max(14),
  min_order_pence:         z.number().int().min(0).max(1000000),
  auto_accept:             z.boolean().default(false),
  // Which order type each kind of online order is (migration 170): decides
  // the dishes' tax (shared/tax.js) and the kitchen flow. Optional revenue
  // stream the orders count under.
  order_type_ids:          z.object({ collection: uuid.nullable().optional(), delivery: uuid.nullable().optional(), eat_in: uuid.nullable().optional() }).default({}),
  revenue_stream_id:       uuid.nullable().optional(),
  tips_enabled:            z.boolean().default(false),
  tip_percents:            z.array(z.number().int().min(1).max(50)).max(5).default([10, 12, 15]),
  payment_methods:         z.array(z.string().max(40)).min(1).max(10),
  collection_instructions: z.string().max(1000).nullable().optional(),
  confirmation_note:       z.string().max(1000).nullable().optional(),
  // What the venue offers (migration 435): collection, delivery or both.
  collection_enabled:      z.boolean().default(true),
  // Delivery (migration 433): the areas' rules are shared/delivery.js.
  delivery_enabled:        z.boolean().default(false),
  delivery_areas: z.array(z.object({
    id:              z.string().min(1).max(40),
    name:            z.string().trim().max(60).default(''),
    postcodes:       z.array(z.string().max(10)).max(MAX_POSTCODES),
    fee_pence:       z.number().int().min(0).max(100000),
    min_order_pence: z.number().int().min(0).max(1000000).nullable().default(null),
  })).max(MAX_AREAS).default([]),
  delivery_travel_mins:    z.number().int().min(0).max(180).default(20),
  max_deliveries_per_slot: z.number().int().min(1).max(500).nullable().default(null),
  delivery_pay_on_arrival: z.boolean().default(false),
  delivery_instructions:   z.string().max(500).nullable().optional(),
  // Dates with hours of their own: none = no orders that day.
  special_days: z.array(z.object({
    date:    ymd,
    name:    z.string().trim().max(60).default(''),
    windows: z.array(z.object({ open: hm, close: hm })).max(6).default([]),
    early:   z.boolean().default(false),
  })).max(60).default([]),
  // Phone orders at the till, paid by a texted link (migration 445).
  phone_orders:            z.boolean().default(false),
  phone_pay_mins:          z.number().int().min(5).max(240).default(30),
  phone_guest_may:         z.array(z.enum(GUEST_MAY)).max(GUEST_MAY.length).default([]).transform(a => [...new Set(a)]),
})

const StatusBody = z.object({
  to:           z.enum(['accepted', 'preparing', 'ready', 'completed', 'rejected', 'cancelled']),
  reason:       z.string().max(300).nullable().optional(),
  prep_minutes: z.number().int().min(0).max(240).nullable().optional(),
})

const actorOf = req => req.user?.email || req.user?.sub || 'staff'

// The caller's own venue only: filtered by tenant, not left to RLS.
async function venueOf(tx, venueId) {
  const [v] = await tx`
    SELECT id, tenant_id, name, timezone, currency FROM venues
     WHERE id = ${venueId} AND tenant_id = current_setting('app.tenant_id', true)::uuid`
  if (!v) throw httpError(404, 'Venue not found')
  return v
}

export default async function ordersRoutes(app) {
  app.addHook('preHandler', requireAuth)

  const view = requirePermission('web_orders', 'view')
  const manage = requirePermission('web_orders', 'manage')
  const setupView = requirePermission('web_ordering_setup', 'view')
  const setupManage = requirePermission('web_ordering_setup', 'manage')

  app.get('/gateways', { preHandler: setupView }, async () => ({
    gateways: listGateways(),
    counter_methods: Object.entries(COUNTER_METHODS).map(([key, label]) => ({ key, label })),
  }))

  // ── Settings ─────────────────────────────────────────────

  app.get('/settings/:venueId', { preHandler: setupView }, async (req) => {
    if (!uuid.safeParse(req.params.venueId).success) throw httpError(404, 'Venue not found')
    return withTenant(req.tenantId, async tx => {
      await venueOf(tx, req.params.venueId)
      const settings = await loadSettings(tx, req.params.venueId, { withDefaultHours: true })
      const menus = await tx`
        SELECT id, name, venue_id, is_published FROM menus
         WHERE tenant_id = ${req.tenantId} AND (venue_id IS NULL OR venue_id = ${req.params.venueId})
         ORDER BY sort_order, name
      `
      // Order types and revenue streams to pick from (migration 170).
      await ensureTaxDefaults(tx, req.tenantId)
      const [orderTypes, streams] = await Promise.all([
        loadOrderTypes(tx, req.tenantId),
        tx`SELECT id, name, is_active FROM pos_revenue_streams WHERE tenant_id = ${req.tenantId} AND venue_id = ${req.params.venueId} ORDER BY sort_order, name`,
      ])
      // Which menus are online, and when, is Menus > Menu times (migration
      // 230, routes/menuTimes.js): this page shows them and never saves
      // them, so an older copy of this form can't put a menu back online.
      const byId = new Map(menus.map(m => [m.id, m]))
      const online = (settings.menu_ids || []).filter(id => byId.has(id)).map(id => ({
        id, name: byId.get(id).name,
        times: isScheduled(settings.menu_schedules?.[id]) ? scheduleLabel(settings.menu_schedules[id]) : null,
      }))
      const { menu_ids: _ids, menu_schedules: _times, ...rest } = settings
      return { settings: rest, menus, online_menus: online, gateways: listGateways(), order_types: orderTypes, revenue_streams: streams }
    })
  })

  app.put('/settings/:venueId', { preHandler: setupManage }, async (req) => {
    if (!uuid.safeParse(req.params.venueId).success) throw httpError(404, 'Venue not found')
    const b = SettingsBody.parse(req.body)
    const known = new Set(listGateways().map(g => g.key))
    const methods = [...new Set(b.payment_methods)].filter(k => known.has(k))
    if (!methods.length) throw httpError(400, 'Choose at least one payment method')
    for (const d of b.hours) {
      for (const w of d.windows) {
        if (w.close < w.open) throw httpError(400, 'An ordering window closes before it opens')
      }
    }
    const areasWrong = areasProblem(b.delivery_areas)
    if (areasWrong) throw httpError(400, areasWrong.text)
    if (b.delivery_enabled && !b.delivery_areas.length) throw httpError(400, 'Add the postcodes you deliver to, or offer collection only')
    if (!b.collection_enabled && !b.delivery_enabled) throw httpError(400, 'Offer collection, delivery or both. To stop every online order, switch online ordering off')
    if (new Set(b.delivery_areas.map(a => a.id)).size !== b.delivery_areas.length) throw httpError(400, 'Two delivery areas have the same id')
    if (new Set(b.special_days.map(d => d.date)).size !== b.special_days.length) throw httpError(400, 'A special day is there twice: keep one')
    if (b.special_days.some(d => d.windows.some(w => w.close < w.open))) throw httpError(400, 'A special day closes before it opens')
    // Days gone by are dropped: nothing reads them again.
    const yesterday = new Date(Date.now() - 36 * 3600_000).toISOString().slice(0, 10)
    const days = b.special_days.filter(d => d.date >= yesterday).sort((x, y) => (x.date < y.date ? -1 : 1))
    const row = await withTenant(req.tenantId, async tx => {
      const venue = await venueOf(tx, req.params.venueId)
      const typeIds = Object.fromEntries(Object.entries(b.order_type_ids || {}).filter(([, v]) => v))
      if (Object.keys(typeIds).length) {
        const found = await tx`SELECT id FROM order_types WHERE tenant_id = ${req.tenantId} AND id = ANY(${Object.values(typeIds)}::uuid[])`
        if (found.length !== new Set(Object.values(typeIds)).size) throw httpError(422, 'Order type not found')
      }
      if (b.revenue_stream_id) {
        const [rs] = await tx`SELECT id FROM pos_revenue_streams WHERE id = ${b.revenue_stream_id} AND tenant_id = ${req.tenantId} AND venue_id = ${venue.id}`
        if (!rs) throw httpError(422, 'Revenue stream not found')
      }
      const [s] = await tx`
        INSERT INTO ordering_settings (venue_id, tenant_id, is_enabled, is_paused, pause_message, hours,
                                       allow_asap, lead_time_mins, slot_interval_mins, max_orders_per_slot, max_days_ahead,
                                       min_order_pence, auto_accept, order_type_ids, revenue_stream_id,
                                       tips_enabled, tip_percents,
                                       payment_methods, collection_instructions, confirmation_note,
                                       collection_enabled, delivery_enabled, delivery_areas, delivery_travel_mins, max_deliveries_per_slot,
                                       delivery_pay_on_arrival, delivery_instructions, special_days,
                                       phone_orders, phone_pay_mins, phone_guest_may)
        VALUES (${req.params.venueId}, ${req.tenantId}, ${b.is_enabled}, ${b.is_paused}, ${b.pause_message ?? null},
                ${tx.json(b.hours)},
                ${b.allow_asap}, ${b.lead_time_mins}, ${b.slot_interval_mins}, ${b.max_orders_per_slot}, ${b.max_days_ahead},
                ${b.min_order_pence}, ${b.auto_accept}, ${tx.json(typeIds)}, ${b.revenue_stream_id ?? null},
                ${b.tips_enabled}, ${b.tip_percents}::int[],
                ${methods}::text[], ${b.collection_instructions ?? null}, ${b.confirmation_note ?? null},
                ${b.collection_enabled}, ${b.delivery_enabled}, ${tx.json(b.delivery_areas)}, ${b.delivery_travel_mins}, ${b.max_deliveries_per_slot},
                ${b.delivery_pay_on_arrival}, ${b.delivery_instructions ?? null}, ${tx.json(days)},
                ${b.phone_orders}, ${b.phone_pay_mins}, ${b.phone_guest_may})
        ON CONFLICT (venue_id) DO UPDATE SET
          is_enabled = EXCLUDED.is_enabled, is_paused = EXCLUDED.is_paused, pause_message = EXCLUDED.pause_message,
          hours = EXCLUDED.hours, allow_asap = EXCLUDED.allow_asap,
          lead_time_mins = EXCLUDED.lead_time_mins, slot_interval_mins = EXCLUDED.slot_interval_mins,
          max_orders_per_slot = EXCLUDED.max_orders_per_slot, max_days_ahead = EXCLUDED.max_days_ahead,
          min_order_pence = EXCLUDED.min_order_pence, auto_accept = EXCLUDED.auto_accept,
          order_type_ids = EXCLUDED.order_type_ids,
          revenue_stream_id = EXCLUDED.revenue_stream_id, tips_enabled = EXCLUDED.tips_enabled,
          tip_percents = EXCLUDED.tip_percents, payment_methods = EXCLUDED.payment_methods,
          collection_instructions = EXCLUDED.collection_instructions, confirmation_note = EXCLUDED.confirmation_note,
          collection_enabled = EXCLUDED.collection_enabled, delivery_enabled = EXCLUDED.delivery_enabled, delivery_areas = EXCLUDED.delivery_areas,
          delivery_travel_mins = EXCLUDED.delivery_travel_mins, max_deliveries_per_slot = EXCLUDED.max_deliveries_per_slot,
          delivery_pay_on_arrival = EXCLUDED.delivery_pay_on_arrival, delivery_instructions = EXCLUDED.delivery_instructions,
          special_days = EXCLUDED.special_days,
          phone_orders = EXCLUDED.phone_orders, phone_pay_mins = EXCLUDED.phone_pay_mins, phone_guest_may = EXCLUDED.phone_guest_may,
          updated_at = now()
        RETURNING *
      `
      return s
    })
    broadcast(req.params.venueId, { type: 'ordering.settings', data: { is_paused: row.is_paused, is_enabled: row.is_enabled } })
    return row
  })

  // ── Guests pick their address from a list (migration 436), one key for the group ──

  const lookup = tenantId => withTenant(tenantId, tx => lookupView(tx, tenantId))
  app.get('/address-lookup', { preHandler: setupView }, async req => lookup(req.tenantId))
  app.put('/address-lookup', { preHandler: setupManage, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async req => {
    const b = z.object({ api_key: z.string().trim().min(1, 'Type the key').max(200).optional(), daily_limit: z.number().int().min(1).max(2000).optional() }).parse(req.body)
    const key = b.api_key ? await saveKey(req.tenantId, b.api_key, actorOf(req)) : null
    if (b.daily_limit) await saveLimit(req.tenantId, b.daily_limit, actorOf(req))
    return { ...(await lookup(req.tenantId)), ...(key || {}) }
  })
  app.delete('/address-lookup', { preHandler: setupManage }, async req => {
    await removeKey(req.tenantId)
    return lookup(req.tenantId)
  })

  // Staff can pause from the orders board without setup rights.
  app.post('/pause/:venueId', { preHandler: manage }, async (req) => {
    const b = z.object({ paused: z.boolean(), message: z.string().max(300).nullable().optional() }).parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      await venueOf(tx, req.params.venueId)
      const [s] = await tx`
        INSERT INTO ordering_settings (venue_id, tenant_id, is_paused, pause_message)
        VALUES (${req.params.venueId}, ${req.tenantId}, ${b.paused}, ${b.message ?? null})
        ON CONFLICT (venue_id) DO UPDATE SET
          is_paused = EXCLUDED.is_paused,
          pause_message = ${b.message === undefined ? tx`ordering_settings.pause_message` : tx`EXCLUDED.pause_message`},
          updated_at = now()
        RETURNING is_paused, pause_message, is_enabled
      `
      return s
    })
    broadcast(req.params.venueId, { type: 'ordering.settings', data: row })
    return row
  })

  // Today's online ordering hours, later than usual (the board's clock
  // button), or back to the usual hours with until = null. Today only:
  // dayWindows() ignores the extension on any other date.
  app.post('/hours/:venueId', { preHandler: manage }, async (req) => {
    const b = z.object({ until: hm.nullable() }).parse(req.body)
    const today = await withTenant(req.tenantId, async tx => {
      const venue = await venueOf(tx, req.params.venueId)
      const settings = await loadSettings(tx, venue.id)
      const ext = extensionFor(settings, venue, b.until, { by: req.user?.email ?? null })
      await tx`
        INSERT INTO ordering_settings (venue_id, tenant_id, hours_extension)
        VALUES (${venue.id}, ${req.tenantId}, ${ext ? tx.json(ext) : null})
        ON CONFLICT (venue_id) DO UPDATE SET hours_extension = EXCLUDED.hours_extension, updated_at = now()
      `
      return todayHours({ ...settings, hours_extension: ext }, venue)
    })
    broadcast(req.params.venueId, { type: 'ordering.settings', data: { hours_today: today } })
    return today
  })

  // ── Sold out ─────────────────────────────────────────────

  app.get('/availability/:venueId', { preHandler: view }, async (req) => {
    return withTenant(req.tenantId, async tx => {
      const venue = await venueOf(tx, req.params.venueId)
      const settings = await loadSettings(tx, venue.id)
      const menu = await loadOrderingMenu(tx, venue, settings)
      const rows = await tx`
        SELECT item_id, sold_out_until FROM ordering_item_availability
         WHERE venue_id = ${venue.id} AND (sold_out_until IS NULL OR sold_out_until > now())
      `
      const until = Object.fromEntries(rows.map(r => [r.item_id, r.sold_out_until]))
      return {
        menus: menu.menus.map(m => ({
          id: m.id, name: m.name,
          sections: m.sections.map(s => ({
            id: s.id, title: s.title,
            items: s.items.map(i => ({ id: i.id, name: i.name, sold_out: i.sold_out, sold_out_until: until[i.id] ?? null })),
          })),
        })),
      }
    })
  })

  app.put('/availability/:venueId/:itemId', { preHandler: manage }, async (req) => {
    if (!uuid.safeParse(req.params.itemId).success) throw httpError(404, 'Dish not found')
    const b = z.object({ sold_out: z.union([z.literal('today'), z.literal('indefinite'), z.literal(false)]) }).parse(req.body)
    const { venue, res, ids } = await withTenant(req.tenantId, async tx => {
      const venue = await venueOf(tx, req.params.venueId)
      const res = await setSoldOut(tx, venue, req.params.itemId, b.sold_out)
      return { venue, res, ids: await soldOutItemIds(tx, req.tenantId, venue.id) }
    })
    // Online orders board, tills and menu screens (services/soldOut.js).
    announceSoldOut(venue.id, req.params.itemId, res, ids)
    return res
  })

  // ── Report ───────────────────────────────────────────────

  app.get('/report', { preHandler: view }, async (req) => {
    const q = z.object({
      venue_id: uuid,
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      to:   z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }).parse(req.query || {})
    return withTenant(req.tenantId, async tx => {
      // The venue must be this tenant's: the queries below filter by venue only.
      await venueOf(tx, q.venue_id)
      const counted = ['placed', 'accepted', 'preparing', 'ready', 'completed']
      const [days, byMethod, top, statuses, promos] = await Promise.all([
        tx`
          SELECT service_date::text AS date, count(*)::int AS orders,
                 COALESCE(sum(total_pence), 0)::int AS total_pence,
                 COALESCE(sum(tip_pence), 0)::int AS tip_pence,
                 COALESCE(sum(discount_pence), 0)::int AS discount_pence,
                 COALESCE(sum(vat_pence), 0)::int AS vat_pence,
                 COALESCE(sum(refunded_pence), 0)::int AS refunded_pence,
                 COALESCE(sum(platform_fee_pence), 0)::int AS platform_fee_pence
            FROM orders
           WHERE venue_id = ${q.venue_id} AND service_date BETWEEN ${q.from} AND ${q.to}
             AND status = ANY(${counted})
           GROUP BY service_date ORDER BY service_date
        `,
        tx`
          SELECT p.gateway AS method, count(DISTINCT p.order_id)::int AS orders,
                 COALESCE(sum(p.amount_pence), 0)::int AS paid_pence,
                 COALESCE(sum(p.refunded_pence), 0)::int AS refunded_pence
            FROM order_payments p JOIN orders o ON o.id = p.order_id
           WHERE o.venue_id = ${q.venue_id} AND o.service_date BETWEEN ${q.from} AND ${q.to}
             AND p.status IN ('succeeded', 'partially_refunded', 'refunded')
           GROUP BY p.gateway ORDER BY paid_pence DESC
        `,
        tx`
          SELECT i.name, sum(i.qty)::int AS qty, sum(i.line_total_pence)::int AS total_pence
            FROM order_items i JOIN orders o ON o.id = i.order_id
           WHERE o.venue_id = ${q.venue_id} AND o.service_date BETWEEN ${q.from} AND ${q.to}
             AND o.status = ANY(${counted})
           GROUP BY i.name ORDER BY qty DESC, total_pence DESC LIMIT 15
        `,
        tx`
          SELECT status, count(*)::int AS n FROM orders
           WHERE venue_id = ${q.venue_id} AND service_date BETWEEN ${q.from} AND ${q.to}
           GROUP BY status
        `,
        tx`
          SELECT op.name, count(*)::int AS orders, COALESCE(sum(op.discount_pence), 0)::int AS discount_pence
            FROM order_promotions op JOIN orders o ON o.id = op.order_id
           WHERE o.venue_id = ${q.venue_id} AND o.service_date BETWEEN ${q.from} AND ${q.to}
             AND o.status = ANY(${counted})
           GROUP BY op.name ORDER BY discount_pence DESC
        `,
      ])
      const totals = days.reduce((t, d) => ({
        orders: t.orders + d.orders, total_pence: t.total_pence + d.total_pence,
        tip_pence: t.tip_pence + d.tip_pence, discount_pence: t.discount_pence + d.discount_pence,
        vat_pence: t.vat_pence + d.vat_pence,
        refunded_pence: t.refunded_pence + d.refunded_pence,
        platform_fee_pence: t.platform_fee_pence + d.platform_fee_pence,
      }), { orders: 0, total_pence: 0, tip_pence: 0, discount_pence: 0, vat_pence: 0, refunded_pence: 0, platform_fee_pence: 0 })
      totals.average_pence = totals.orders ? Math.round(totals.total_pence / totals.orders) : 0
      return { totals, days, by_method: byMethod, top_items: top, promotions: promos, statuses: Object.fromEntries(statuses.map(s => [s.status, s.n])) }
    })
  })

  // ── Transactions: every online sale, own and GloriaFood, with tender ──
  // services/onlineSalesSvc.js has the rules; the CSV is the same rows.

  const TxQuery = z.object({
    venue_id: uuid,
    from:     ymd,
    to:       ymd,
    source:   z.enum(Object.keys(SOURCES)).optional(),
    tender:   z.string().min(1).max(120).optional(),
    counted:  z.enum(['0', '1']).optional(),
  })

  async function transactions(req) {
    const q = TxQuery.parse(req.query || {})
    if (q.from > q.to) throw httpError(400, 'The range ends before it starts')
    const days = Math.round((Date.parse(q.to) - Date.parse(q.from)) / 86400000) + 1
    if (days > MAX_DAYS) throw httpError(400, `Pick at most ${MAX_DAYS} days`)
    return withTenant(req.tenantId, async tx => {
      const venue = await venueOf(tx, q.venue_id)
      return onlineTransactions(tx, {
        tenantId: req.tenantId, venue, from: q.from, to: q.to,
        source: q.source ?? null, tender: q.tender ?? null, countedOnly: q.counted === '1',
      })
    })
  }

  app.get('/transactions', { preHandler: view }, async (req) => transactions(req))

  app.get('/transactions.csv', { preHandler: view }, async (req, reply) => {
    const report = await transactions(req)
    const slug = String(report.venue.name || 'venue').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'venue'
    reply.header('content-type', 'text/csv; charset=utf-8')
    reply.header('content-disposition', `attachment; filename="online-sales-${slug}-${report.from}-to-${report.to}.csv"`)
    return transactionsCsv(report)
  })

  // ── Orders ───────────────────────────────────────────────

  app.get('/', { preHandler: view }, async (req) => {
    const q = z.object({
      venue_id: uuid,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      include_unpaid: z.enum(['0', '1']).optional(),
    }).parse(req.query || {})
    return withTenant(req.tenantId, async tx => {
      const venue = await venueOf(tx, q.venue_id)
      const date = q.date || localParts(new Date(), venue.timezone).date
      const hideUnpaid = q.include_unpaid !== '1'
      const orders = await tx`
        SELECT *, service_date::text AS service_date FROM orders
         WHERE venue_id = ${venue.id} AND service_date = ${date}
           -- One that ran out and still holds money: its refund didn't go through, so staff must see it.
           AND (${!hideUnpaid} OR status NOT IN ('pending_payment', 'expired') OR paid_pence > refunded_pence)
         ORDER BY promised_at, order_number
      `
      const ids = orders.map(o => o.id)
      const items = ids.length
        ? await tx`SELECT * FROM order_items WHERE order_id = ANY(${ids}::uuid[]) ORDER BY sort_order`
        : []
      const byOrder = {}
      for (const i of items) (byOrder[i.order_id] ||= []).push(i)
      const promos = ids.length
        ? await tx`SELECT order_id, name, code, discount_pence FROM order_promotions WHERE order_id = ANY(${ids}::uuid[]) ORDER BY created_at, name`
        : []
      const promosByOrder = {}
      for (const p of promos) (promosByOrder[p.order_id] ||= []).push(p)
      const settings = await loadSettings(tx, venue.id)
      const [gf] = await tx`
        SELECT show_on_board FROM gloriafood_venue_links
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venue.id}`
      // Imported GloriaFood orders (migration 162) show on past days only.
      const gfOrders = gf?.show_on_board
        ? await boardOrders(tx, {
          tenantId: req.tenantId, venueId: venue.id, date, timezone: venue.timezone,
          includeImported: date < localParts(new Date(), venue.timezone).date,
        })
        : []
      // Deliveroo and Just Eat orders come the next morning: on past days, to look at only.
      const appOrders = date < localParts(new Date(), venue.timezone).date
        ? await boardAppOrders(tx, { tenantId: req.tenantId, venueId: venue.id, date, timezone: venue.timezone, currency: venue.currency })
        : []
      const all = [
        ...orders.map(o => adminOrder(o, byOrder[o.id] || [], {}, promosByOrder[o.id] || [])),
        ...gfOrders, ...appOrders,
      ]
      if (gfOrders.length || appOrders.length) all.sort((a, b) => new Date(a.promised_at) - new Date(b.promised_at))
      // Orders for the days after today (New Year's Eve ordered on the 29th):
      // today's board says they are there, whatever day it shows.
      const later = await tx`
        SELECT service_date::text AS date, count(*)::int AS orders,
               count(*) FILTER (WHERE status = 'placed')::int AS fresh,
               max(placed_at) FILTER (WHERE status = 'placed') AS newest
          FROM orders
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venue.id}
           AND service_date > ${localParts(new Date(), venue.timezone).date}
           AND status IN ('placed', 'accepted', 'preparing', 'ready')
         GROUP BY service_date ORDER BY service_date`
      return {
        date,
        venue: { id: venue.id, name: venue.name, timezone: venue.timezone },
        ordering: {
          is_enabled: settings.is_enabled, is_paused: settings.is_paused, pause_message: settings.pause_message,
          hours_today: todayHours(settings, venue),
        },
        gloriafood: { show_on_board: !!gf?.show_on_board },
        later,
        orders: all,
      }
    })
  })

  // GloriaFood orders: our own board status only (migration 159).
  app.post('/gloriafood/:id/status', { preHandler: manage }, async (req) => {
    if (!uuid.safeParse(req.params.id).success) throw httpError(404, 'Order not found')
    const b = z.object({ to: z.enum(['accepted', 'preparing', 'ready', 'completed']) }).parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      const [o] = await tx`
        SELECT id, status, venue_id, received_via FROM gloriafood_orders
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      if (!o) throw httpError(404, 'Order not found')
      if (o.received_via === 'import') throw httpError(422, 'This order was imported from GloriaFood\'s order export. It can be looked at but not moved.')
      if (o.status !== 'accepted') throw httpError(422, 'This order was cancelled in GloriaFood.')
      const [u] = await tx`
        UPDATE gloriafood_orders
           SET board_status = ${b.to}, board_status_by = ${actorOf(req)}, board_status_at = now(), updated_at = now()
         WHERE id = ${o.id} AND tenant_id = ${req.tenantId}
        RETURNING *`
      return u
    })
    broadcast(row.venue_id, { type: 'order.updated', source: 'gloriafood' })
    // Ready / Collected on the board finishes it on the kitchen screens too
    // (migration 178). Best effort, after the move is saved.
    kitchenOnGloriaFood(req.tenantId, row.venue_id, [row.id]).catch(() => {})
    return { order: boardOrder(row) }
  })

  app.get('/:id', { preHandler: view }, async (req) => {
    if (!uuid.safeParse(req.params.id).success) throw httpError(404, 'Order not found')
    const o = await withTenant(req.tenantId, tx => loadAdminOrder(tx, req.params.id, req.tenantId))
    if (!o) throw httpError(404, 'Order not found')
    return o
  })

  const reload = async (req, id) => withTenant(req.tenantId, tx => loadAdminOrder(tx, id, req.tenantId))

  app.post('/:id/status', { preHandler: manage }, async (req) => {
    if (!uuid.safeParse(req.params.id).success) throw httpError(404, 'Order not found')
    const b = StatusBody.parse(req.body)
    const res = await changeStatus(req.tenantId, req.params.id, b.to, {
      actor: actorOf(req), reason: b.reason ?? null, prepMinutes: b.prep_minutes ?? null,
    })
    return { order: await reload(req, req.params.id), refund: res.refund }
  })

  app.post('/:id/promised', { preHandler: manage }, async (req) => {
    const b = z.object({ promised_at: z.string().datetime() }).parse(req.body)
    await changePromisedTime(req.tenantId, req.params.id, { promisedAt: b.promised_at, actor: actorOf(req) })
    return reload(req, req.params.id)
  })

  app.post('/:id/mark-paid', { preHandler: manage }, async (req) => {
    const b = z.object({ method: z.enum(Object.keys(COUNTER_METHODS)) }).parse(req.body)
    await markPaid(req.tenantId, req.params.id, { method: b.method, actor: actorOf(req) })
    return reload(req, req.params.id)
  })

  app.post('/:id/refund', { preHandler: manage }, async (req) => {
    const b = z.object({
      amount_pence: z.number().int().min(1).nullable().optional(),
      reason: z.string().max(300).nullable().optional(),
    }).parse(req.body)
    await refundOrder(req.tenantId, req.params.id, { amountPence: b.amount_pence ?? null, reason: b.reason ?? null, actor: actorOf(req) })
    return reload(req, req.params.id)
  })
}
