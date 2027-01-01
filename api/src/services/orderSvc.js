// src/services/orderSvc.js
//
// Web ordering (migration 122): the one place orders are priced, created,
// moved through their statuses, paid and refunded. The public ordering
// API (routes/orderApi.js) and the admin orders API (routes/orders.js)
// both call into this file; neither touches the order tables directly.
//
// Prices come only from shared/orderPricing.js (priceBasket), applied to
// the live menu on the server. Payments go only through the gateway
// interface in services/paymentGateways/.

import { sql, withTenant, systemSql } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { broadcast } from '../config/ws.js'
import { notificationQueue } from '../jobs/queues.js'
import { upsertCustomer, linkCustomer } from '../routes/customers.js'
import { loadMenuVersions } from './menuReleases.js'
import { loadOpeningHours } from './siteDataSvc.js'
import { getGateway, checkoutGateways, paymentContext, onlinePart, leastCharge, COUNTER_METHODS } from './paymentGateways/index.js'
import {
  checkOrderCodes, planOrderVouchers, holdOrderVouchers, useOrderVouchers, settleOrderVouchers,
  MAX_ORDER_VOUCHERS, HOLD_AFTER_EXPIRY_MINUTES, GIFT_VOUCHER,
} from './orderVouchers.js'
import { itemChoices, variantRules, fromPrice, priceVaries, isPriced, priceBasket } from '../../../shared/orderPricing.js'
import { normaliseCombo, stepChoices, dealSwapIds } from '../../../shared/combos.js'
import { menuOnAt, menuOnDate, scheduleLabel, isScheduled } from '../../../shared/menuSchedule.js'
import { webSchedules } from './menuTimesSvc.js'
import { venuePromotions, findByCode, lockUses } from './promoSvc.js'
import { menuTags } from '../../../shared/menuTags.js'
import { taxFor } from '../../../shared/tax.js'
import { loadTaxRates, saleContext } from './taxSvc.js'
import { onlineFlows } from './orderFlowSvc.js'
import { cleanFlowsOff, cleanFlowsAsked } from '../../../shared/pos/orderFlows.js'
import { loadBusinessNames, wordsFingerprint, privacyPagePath } from './businessNamesSvc.js'
import { fillNames } from '../../../shared/businessNames.js'
import { checkPostcode, areaMinimum, areaName, travelOf } from '../../../shared/delivery.js'

// An unpaid online order holds its slot this long, then expires.
export const PENDING_TTL_MINS = 30

// Until when a waiting order can be paid: a phone order's own time (migration 445), else the website's.
const payBy = tx => tx`COALESCE(pay_by, created_at + make_interval(mins => ${PENDING_TTL_MINS}))`

// Statuses that take up a collection slot.
const ACTIVE_STATUSES = ['placed', 'accepted', 'preparing', 'ready', 'completed']

// Allowed status changes by staff. 'placed' is reached only through
// placement (payment or pay at venue), 'expired' only by the sweep.
export const TRANSITIONS = {
  pending_payment: ['cancelled'],
  placed:          ['accepted', 'rejected', 'cancelled'],
  accepted:        ['preparing', 'ready', 'cancelled'],
  preparing:       ['ready', 'cancelled'],
  ready:           ['completed', 'cancelled'],
}

// ── Time helpers (venue local time <-> UTC) ────────────────────

function tzOffsetMs(date, tz) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date)
  const m = Object.fromEntries(parts.map(p => [p.type, p.value]))
  const asUtc = Date.UTC(+m.year, +m.month - 1, +m.day, +m.hour % 24, +m.minute, +m.second)
  return asUtc - (date.getTime() - date.getMilliseconds())
}

export function zonedToUtc(dateStr, hhmm, tz) {
  const [y, mo, d] = dateStr.split('-').map(Number)
  const [h, mi] = hhmm.split(':').map(Number)
  const guess = Date.UTC(y, mo - 1, d, h, mi)
  const off = tzOffsetMs(new Date(guess), tz)
  let t = guess - off
  const off2 = tzOffsetMs(new Date(t), tz)
  if (off2 !== off) t = guess - off2
  return new Date(t)
}

export function localParts(date, tz) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short',
  }).formatToParts(date)
  const m = Object.fromEntries(parts.map(p => [p.type, p.value]))
  const dateStr = `${m.year}-${m.month}-${m.day}`
  return {
    date: dateStr,
    time: `${m.hour}:${m.minute}`,
    minutes: Number(m.hour) * 60 + Number(m.minute),
    dow: new Date(Date.UTC(+m.year, +m.month - 1, +m.day)).getUTCDay(),
  }
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

const hhmm = mins => String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0')
const toMins = t => { const [h, m] = String(t).slice(0, 5).split(':').map(Number); return h * 60 + m }

// ── Settings ────────────────────────────────────────────────────

const SETTINGS_DEFAULTS = {
  is_enabled: false, is_paused: false, pause_message: null, hours: [], hours_extension: null, menu_ids: [],
  allow_asap: true, lead_time_mins: 20, slot_interval_mins: 15, max_orders_per_slot: null,
  max_days_ahead: 0, min_order_pence: 0, auto_accept: false,
  order_type_ids: {}, revenue_stream_id: null,
  tips_enabled: false, tip_percents: [10, 12, 15], payment_methods: ['pay_at_venue'],
  collection_instructions: null, confirmation_note: null,
  collection_enabled: true, delivery_enabled: false, delivery_areas: [], delivery_travel_mins: 20, max_deliveries_per_slot: null,
  delivery_pay_on_arrival: false, delivery_instructions: null, special_days: [],
  phone_orders: false, phone_pay_mins: PENDING_TTL_MINS, phone_guest_may: [],
}

function normaliseSettings(row, venueId) {
  const s = { ...SETTINGS_DEFAULTS, ...(row || {}), venue_id: venueId }
  s.order_type_ids = s.order_type_ids && typeof s.order_type_ids === 'object' ? s.order_type_ids : {}
  s.hours = Array.isArray(s.hours) ? s.hours : []
  s.delivery_areas = Array.isArray(s.delivery_areas) ? s.delivery_areas : []
  s.special_days = Array.isArray(s.special_days) ? s.special_days : []
  return s
}

/** Whether guests can order to collect (migration 435): a venue may only deliver. */
export const collectsFrom = settings => settings.collection_enabled !== false

/** Whether guests can pick Delivery: switched on, with somewhere to deliver to (migration 433). */
export const deliversTo = settings => (settings.delivery_enabled ? settings.delivery_areas.filter(a => a.postcodes?.length) : [])

/**
 * How a guest may pay for an order: the venue's payment methods that can be
 * used now. A delivery is paid online, or on arrival where the venue takes
 * that (its own switch: paying at the counter says nothing about the door).
 */
export function orderGateways(settings, ctx, fulfilment = 'collection') {
  const all = checkoutGateways(settings, ctx)
  if (fulfilment !== 'delivery') return all
  const atDoor = settings.delivery_pay_on_arrival ? getGateway('pay_at_venue') : null
  return [...all.filter(g => g.online), ...(atDoor ? [atDoor] : [])]
}

// Ordering hours default to the venue's opening hours (website hours or
// the booking schedule), one window per sitting.
export async function defaultHours(tx, venueId) {
  const [cfg] = await tx`SELECT id, opening_hours_source FROM website_config WHERE venue_id = ${venueId} LIMIT 1`
  const rows = await loadOpeningHours(tx, venueId, cfg || null)
  const out = []
  for (let day = 0; day < 7; day++) {
    const windows = rows
      .filter(r => r.day_of_week === day && !r.is_closed && r.opens_at && r.closes_at)
      .map(r => ({ open: r.opens_at, close: r.closes_at }))
      .sort((a, b) => toMins(a.open) - toMins(b.open))
    out.push({ day, windows })
  }
  return out
}

export async function loadSettings(tx, venueId, { withDefaultHours = false } = {}) {
  const [row] = await tx`SELECT * FROM ordering_settings WHERE venue_id = ${venueId}`
  const s = normaliseSettings(row, venueId)
  s.exists = !!row
  // When each online menu is on (migration 230, Menus > Menu times): the
  // menu's own times or the website's own, { menuId: schedule }. A menu
  // with none is on whenever ordering is open.
  s.menu_schedules = await webSchedules(tx, venueId)
  if (withDefaultHours && !s.hours.length) s.hours = await defaultHours(tx, venueId)
  await fillOrderTypes(tx, venueId, s)
  return s
}

// A fulfilment Ordering setup hasn't given an order type uses the tenant's
// type of the same name (Collection, Delivery, Eat in), so tax exceptions
// for takeaway apply before anyone opens the settings.
const FULFILMENT_TYPE_NAMES = { collection: 'collection', delivery: 'delivery', eat_in: 'eat in' }
async function fillOrderTypes(tx, venueId, s) {
  const missing = Object.keys(FULFILMENT_TYPE_NAMES).filter(k => !s.order_type_ids[k])
  if (!missing.length) return
  const rows = await tx`
    SELECT o.id, lower(o.name) AS name FROM order_types o
      JOIN venues v ON v.tenant_id = o.tenant_id
     WHERE v.id = ${venueId} AND o.is_active
       AND lower(o.name) = ANY(${missing.map(k => FULFILMENT_TYPE_NAMES[k])}::text[])
     ORDER BY o.sort_order`
  s.order_type_ids = { ...s.order_type_ids }
  for (const k of missing) {
    const hit = rows.find(r => r.name === FULFILMENT_TYPE_NAMES[k])
    if (hit) s.order_type_ids[k] = hit.id
  }
}

// ── Menu for ordering ──────────────────────────────────────────

// An online order's sale context (shared/tax.js): the order type Ordering
// setup picked for its fulfilment (collection, delivery, table) and the
// revenue stream online orders count under, if any.
export function orderContext(venueId, settings, fulfilment = 'collection') {
  return saleContext(venueId, settings.order_type_ids?.[fulfilment] || null, settings.revenue_stream_id || null)
}

async function soldOutIds(tx, venueId) {
  const rows = await tx`
    SELECT item_id FROM ordering_item_availability
     WHERE venue_id = ${venueId} AND (sold_out_until IS NULL OR sold_out_until > now())
  `
  return new Set(rows.map(r => r.item_id))
}

// The orderable menus of a venue, shaped for the guest page, plus an
// { itemId: item } map for pricing and { itemId: [menuId] } for menu
// schedules. Dishes that are switched off for ordering, or have no price,
// are left out; sold-out dishes stay in (shown as sold out) but can't be
// priced. With `dates` (the ordering dates) a menu scheduled on none of
// them is left out (migration 130); each menu then carries its schedule
// label and whether it is on at `now`.
export async function loadOrderingMenu(tx, venue, settings, { fulfilment = 'collection', dates = null, now = null } = {}) {
  const ids = settings.menu_ids || []
  // The live version of each chosen menu (migration 165): what has been
  // published and is shown to guests, for this venue or all venues.
  const live = ids.length ? await loadMenuVersions(tx, venue.tenant_id, { menuIds: ids, venueId: venue.id, publishedOnly: true }) : []
  const liveById = new Map(live.map(m => [m.id, m]))
  const soldOut = await soldOutIds(tx, venue.id)
  // Tax per dish for this order type (migration 170): dish, section, menu.
  const rates = await loadTaxRates(tx, venue.tenant_id)
  const ctx = orderContext(venue.id, settings, fulfilment)
  // The guest page prices both ways to order from one menu: a dish whose VAT
  // differs on a delivery carries that rate too (vat_rate_delivery).
  const deliveryCtx = settings.delivery_enabled && fulfilment !== 'delivery' ? orderContext(venue.id, settings, 'delivery') : null
  const menus = []
  const itemsById = {}
  const itemMenus = {}
  // Combos (migration 171) can offer a menu's dishes that aren't sold
  // alone online (switched off for ordering, or in a section hidden on the
  // website), so every dish of these menus is a possible combo part.
  const partsById = {}
  const partMenus = {}   // the menus each of those is in (order flows' dishes, migration 236)
  const sectionItems = {}
  const comboPartIds = new Set()
  let dietaryTags = []
  const schedules = settings.menu_schedules || {}
  const nowParts = now ? localParts(now, venue.timezone) : null
  // Groups a meal deal asks instead of a picked dish's own (shared/combos.js
  // dealChoices() 'swap'): from the library as it is now (option groups
  // aren't published with menus), each combo carrying the ones it uses as
  // choices (deal_groups), with its menu's option display settings.
  const swapIds = [...new Set(live.flatMap(m => (m.sections || []).flatMap(s => (s.items || [])
    .filter(i => i.kind === 'combo').flatMap(i => dealSwapIds({ kind: 'combo', combo: i.combo })))))]
  const swapGroups = new Map((swapIds.length ? await tx`
    SELECT g.id, g.id AS group_id, COALESCE(g.display_name, g.name) AS name, g.price_mode, g.min_select, g.max_select, g.allow_repeat, g.on_request,
           COALESCE(json_agg(json_build_object('option_id', o.id, 'label', o.label, 'price_pence', o.price_pence)
             ORDER BY o.sort_order, o.label) FILTER (WHERE o.id IS NOT NULL), '[]') AS options
      FROM menu_variant_groups g
      LEFT JOIN menu_variant_options o ON o.group_id = g.id AND o.tenant_id = g.tenant_id
     WHERE g.tenant_id = ${venue.tenant_id} AND g.id = ANY(${swapIds}::uuid[])
     GROUP BY g.id` : []).map(g => [g.id, g]))
  const dealGroupsOf = (combo, rules) => {
    const out = {}
    for (const id of dealSwapIds({ kind: 'combo', combo })) {
      const c = swapGroups.has(id) ? itemChoices({ variant_groups: [swapGroups.get(id)] }, rules)[0] : null
      if (c) out[id] = c
    }
    return Object.keys(out).length ? out : null
  }
  const shapeItem = (it, s, full, rules, shownCodes) => {
    const choices = itemChoices(it, rules)
    const combo = it.kind === 'combo' ? normaliseCombo(it.combo) : null
    const dealGroups = combo ? dealGroupsOf(combo, rules) : null
    const taxes = [it.tax, s.tax, full.tax]
    const vatRate = taxFor(taxes, ctx, rates).vat_rate
    const deliveryRate = deliveryCtx ? taxFor(taxes, deliveryCtx, rates).vat_rate : vatRate
    return {
      id: it.id, section_id: s.id, name: it.name, native_name: it.native_name || null, kind: it.kind === 'combo' ? 'combo' : 'dish',
      description: it.description || null, notes: it.notes || null,
      image_url: it.image_url || null, calories: it.calories ?? null,
      item_type: it.item_type || 'food',   // resolved by loadMenuVersions() (migration 267)
      dietary: (it.dietary || []).filter(c => shownCodes.has(c)),
      allergen_levels: Object.fromEntries(Object.entries(it.allergen_levels || {}).filter(([c]) => shownCodes.has(c))),
      price_pence: it.price_pence ?? null,
      featured: !!it.is_featured,   // House favourite (Menus page)
      choices,
      combo,
      ...(dealGroups ? { deal_groups: dealGroups } : {}),
      sold_out: soldOut.has(it.id),
      min_qty: it.min_order_qty > 1 ? it.min_order_qty : null,   // migration 133
      vat_rate: vatRate,
      ...(deliveryRate !== vatRate ? { vat_rate_delivery: deliveryRate } : {}),
      variants: it.variants || [], variant_groups: it.variant_groups || [],
    }
  }
  for (const id of ids) {
    const full = liveById.get(id)
    if (!full) continue
    const sched = schedules[id]
    if (dates && !dates.some(d => menuOnDate(sched, d, new Date(d + 'T00:00:00Z').getUTCDay()))) continue
    // Guests only see tags shown on menus (migration 146).
    dietaryTags = menuTags(full.dietary_tags || dietaryTags)
    const shownCodes = new Set(dietaryTags.map(t => t.code))
    const rules = variantRules(full)
    for (const s of full.sections || []) {
      if ((s.visibility || 'show') === 'hidden') continue
      for (const it of s.items || []) {
        if (it.kind === 'combo') continue
        if (!partsById[it.id]) partsById[it.id] = shapeItem(it, s, full, rules, shownCodes)
        if (!(partMenus[it.id] ||= []).includes(id)) partMenus[it.id].push(id)
        sectionItems[s.id] = [...new Set([...(sectionItems[s.id] || []), it.id])]
      }
    }
    const sections = []
    for (const s of full.sections || []) {
      // Online ordering is part of the website: sections hidden on the
      // website (or everywhere) can't be ordered (migration 136).
      if ((s.visibility || 'show') !== 'show') continue
      const items = []
      for (const it of s.items || []) {
        if (it.is_orderable === false) continue
        const item = itemsById[it.id] || shapeItem(it, s, full, rules, shownCodes)
        if (!isPriced(item, item.choices)) continue
        item.from_pence = fromPrice(item, item.choices, { itemsById: partsById, sectionItems })
        item.from_varies = priceVaries(item, item.choices, { itemsById: partsById, sectionItems })
        if (item.combo) {
          for (const st of item.combo.steps) {
            for (const c of stepChoices(st, { itemsById: partsById, sectionItems, selfId: item.id })) if (c.item_id) comboPartIds.add(c.item_id)
          }
        }
        if (!itemsById[it.id]) itemsById[it.id] = item
        ;(itemMenus[it.id] ??= []).push(id)
        items.push(item)
      }
      if (items.length) sections.push({ id: s.id, title: s.title, subtitle: s.subtitle || null, image_url: s.image_url || null, items })
    }
    if (sections.length) {
      menus.push({
        id: full.id, name: full.name, tagline: full.tagline || null, sections,
        schedule: isScheduled(sched) ? scheduleLabel(sched) : null,
        on_now: nowParts ? menuOnAt(sched, nowParts) : true,
      })
    }
  }
  return {
    menus,
    itemsById,
    itemMenus,
    partsById,
    partMenus,
    sectionItems,
    comboPartIds,
    dietary_tags: (dietaryTags || []).map(t => ({ code: t.code, label: t.label, glyph: t.glyph, colour: t.colour, kind: t.kind, in_key: t.in_key })),
  }
}

/**
 * What priceBasket() needs for order flows (services/orderFlowSvc.js
 * onlineFlows(), migration 236), or null: their dishes from every dish of the
 * chosen menus (one in a section hidden on the website too, like a paper
 * bag), each only while one of its menus is on at `at` (venue-local { date,
 * dow, minutes }: the collection time; none = any time), and what the guest
 * took off (off: { [key]: true }).
 */
export function basketFlows(flows, menu, settings, { off = {}, at = null } = {}) {
  if (!flows) return null
  return {
    ...flows, off: off || {}, items: menu.partsById,
    itemOk: at ? id => !itemOffAt([id], menu.partMenus || {}, settings, at) : null,
  }
}

/** What priceBasket() needs for combos: their dishes, and the automatic ones to spot. */
export function basketCombos(menu) {
  return {
    ctx: { itemsById: menu.partsById, sectionItems: menu.sectionItems },
    auto: Object.values(menu.itemsById).filter(i => i.kind === 'combo' && i.combo?.mode === 'auto'),
  }
}

/**
 * First dish in `itemIds` that none of its menus offers at venue-local
 * `parts` ({ date, dow, minutes }), or null when every dish is on.
 */
export function itemOffAt(itemIds, itemMenus, settings, parts) {
  const schedules = settings.menu_schedules || {}
  for (const id of itemIds) {
    const menuIds = itemMenus[id] || []
    if (!menuIds.some(m => menuOnAt(schedules[m], parts))) return id
  }
  return null
}

// What the guest page gets for a dish: prepared choices, not the raw
// variant rows. vat_rate stays (the order type's rate), so the basket and
// checkout can show "Includes VAT"; it used to be stripped too, which left
// the guest page's VAT at 0. The server still re-prices every order.
export function publicItem(item) {
  const { variants, variant_groups, ...rest } = item
  return rest
}

// ── Collection and delivery times ──────────────────────────────

function slotMinutesFor(windows, interval) {
  const out = []
  for (const w of windows || []) {
    const open = toMins(w.open)
    const close = toMins(w.close)
    for (let t = open; t <= close; t += interval) out.push(t)
  }
  return [...new Set(out)].sort((a, b) => a - b)
}

// The slot an order counts against: the first slot at or after it.
function bucketOf(minutes, slotMins) {
  for (const s of slotMins) if (s >= minutes) return s
  return slotMins[slotMins.length - 1]
}

async function slotCounts(tx, venueId, date, tz, slotMins, excludeOrderId = null) {
  const rows = await tx`
    SELECT promised_at, fulfilment FROM orders
     WHERE venue_id = ${venueId} AND service_date = ${date}
       AND (status = ANY(${ACTIVE_STATUSES})
            OR (status = 'pending_payment' AND ${payBy(tx)} > now()))
       AND (${excludeOrderId}::uuid IS NULL OR id <> ${excludeOrderId}::uuid)
  `
  const counts = { all: {}, delivery: {} }
  for (const r of rows) {
    const b = bucketOf(localParts(new Date(r.promised_at), tz).minutes, slotMins)
    if (b == null) continue
    counts.all[b] = (counts.all[b] || 0) + 1
    if (r.fulfilment === 'delivery') counts.delivery[b] = (counts.delivery[b] || 0) + 1
  }
  return counts
}

/** A date with hours of its own (migration 433), or null: { date, name, windows, early }. */
export const specialDay = (settings, date) => (settings.special_days || []).find(d => d?.date === date) || null

// A day's ordering windows (venue time, sorted): the week's, or a special
// day's own (migration 433: none = no orders that day), with that day's
// extension from the orders board (migration 223): the last window closes at
// `until`, or a day with none opens at `open` until `until`. The one rule:
// slots, ASAP, order placement and the board's hours all come from it.
export function dayWindows(settings, date) {
  const dow = new Date(date + 'T00:00:00Z').getUTCDay()
  const day = specialDay(settings, date) || (settings.hours || []).find(h => Number(h.day) === dow)
  let windows = (day?.windows || [])
    .filter(w => w.open && w.close && toMins(w.close) >= toMins(w.open))
    .map(w => ({ open: hhmm(toMins(w.open)), close: hhmm(toMins(w.close)) }))
    .sort((a, b) => toMins(a.open) - toMins(b.open))
  const ext = extensionOn(settings, date)
  if (ext) {
    const until = toMins(ext.until)
    if (windows.length) {
      const last = windows[windows.length - 1]
      if (until > toMins(last.close)) windows = [...windows.slice(0, -1), { open: last.open, close: hhmm(until) }]
    } else if (ext.open && until > toMins(ext.open)) {
      windows = [{ open: hhmm(toMins(ext.open)), close: hhmm(until) }]
    }
  }
  return windows
}

// A time of day as HH:MM, 00:00 to 23:59.
const isTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '')
function extensionOn(settings, date) {
  const ext = settings.hours_extension
  if (!ext || ext.date !== date || !isTime(ext.until)) return null
  if (ext.open != null && !isTime(ext.open)) return null
  return ext
}

// Today's ordering hours for the board's clock button: the usual windows,
// the windows with any extension, and the extension itself.
export function todayHours(settings, venue, now = new Date()) {
  const { date, minutes } = localParts(now, venue.timezone)
  const usual = dayWindows({ ...settings, hours_extension: null }, date)
  const ext = extensionOn(settings, date)
  return {
    date, now: hhmm(minutes), usual,
    windows: dayWindows(settings, date),
    extended: ext ? { until: ext.until, open: ext.open ?? null, by: ext.by ?? null, at: ext.at ?? null } : null,
  }
}

// Extending today's hours (or putting them back with until = null). `until`
// must be later than now and, on a day with windows, later than its usual
// close; nothing past 23:59 (windows don't cross midnight).
export function extensionFor(settings, venue, until, { now = new Date(), by = null } = {}) {
  if (until == null) return null
  const { date, minutes } = localParts(now, venue.timezone)
  if (!isTime(until)) throw httpError(400, 'Pick a time today, up to 23:59')
  const usual = dayWindows({ ...settings, hours_extension: null }, date)
  const at = toMins(until)
  if (at <= minutes) throw httpError(422, `Pick a time later than now (${hhmm(minutes)})`)
  if (usual.length) {
    const close = usual[usual.length - 1].close
    if (at <= toMins(close)) throw httpError(422, `Online ordering already runs until ${close} today: pick a later time`)
    return { date, until, open: null, by, at: now.toISOString() }
  }
  return { date, until, open: hhmm(Math.floor(minutes / 5) * 5), by, at: now.toISOString() }
}

/** Minutes on the road for an order: none for a collection. */
export const travelMins = (settings, fulfilment) => (fulfilment === 'delivery' ? Number(settings.delivery_travel_mins) || 0 : 0)

// Collection times for one day, or delivery times (fulfilment 'delivery':
// when the food arrives). `now` is a Date. `isOn(minutes)` (optional)
// says whether the basket's dishes are on the menu at that minute of the
// day (menu schedules, migration 130); times when they aren't are left out.
// A delivery needs the ready time and the time on the road, so the first one
// is that long after opening; the last arrives by closing time.
// exceptOrder: an order being replaced, whose place is free for the new one.
export async function computeSlots(tx, { venue, settings, date, now = new Date(), isOn = null, fulfilment = 'collection', exceptOrder = null }) {
  const tz = venue.timezone
  const today = localParts(now, tz).date
  const travel = travelMins(settings, fulfilment)
  const lead = settings.lead_time_mins + travel
  const windows = dayWindows(settings, date)
  const interval = settings.slot_interval_mins
  const slotMins = slotMinutesFor(windows, interval)
  if (!orderingDates(venue, settings, now).includes(date) || !slotMins.length) {
    return { date, is_open: false, asap: { available: false }, slots: [] }
  }
  const counts = await slotCounts(tx, venue.id, date, tz, slotMins, exceptOrder)
  const cap = settings.max_orders_per_slot
  const drops = fulfilment === 'delivery' ? settings.max_deliveries_per_slot : null
  const isFull = m => (cap != null && (counts.all[m] || 0) >= cap) || (drops != null && (counts.delivery[m] || 0) >= drops)
  const reachable = m => !travel || windows.some(w => m >= toMins(w.open) + travel && m <= toMins(w.close))
  const earliest = new Date(now.getTime() + lead * 60000)
  let offMenu = 0
  const slots = slotMins.filter(reachable).filter(m => {
    if (!isOn || isOn(m)) return true
    offMenu++
    return false
  }).map(m => {
    const at = zonedToUtc(date, hhmm(m), tz)
    const full = isFull(m)
    return { time: hhmm(m), at: at.toISOString(), available: at >= earliest && !full, full }
  })

  // ASAP: today only, while a window is open (or opens within the lead
  // time), promised at the later of "now + lead time" and the opening.
  let asap = { available: false }
  if (date === today && settings.allow_asap) {
    for (const w of windows) {
      const openAt = zonedToUtc(date, w.open, tz)
      const closeAt = zonedToUtc(date, w.close, tz)
      if (now.getTime() < openAt.getTime() - settings.lead_time_mins * 60000) continue
      const ready = new Date(Math.max(earliest.getTime(), openAt.getTime() + travel * 60000))
      if (ready > closeAt) continue
      const rounded = new Date(Math.ceil(ready.getTime() / 300000) * 300000)
      if (isOn && !isOn(localParts(rounded, tz).minutes)) break
      const b = bucketOf(localParts(rounded, tz).minutes, slotMins)
      const full = isFull(b)
      asap = { available: !full, full, promised_at: rounded.toISOString(), ready_in_mins: Math.max(0, Math.round((rounded - now) / 60000)) }
      break
    }
  }
  return { date, is_open: true, asap, slots, off_menu: offMenu }
}

/** The dates guests can order for: today to max_days_ahead, and special days taken early (migration 433). */
export function orderingDates(venue, settings, now = new Date()) {
  const today = localParts(now, venue.timezone).date
  const out = []
  for (let i = 0; i <= settings.max_days_ahead; i++) out.push(addDays(today, i))
  for (const d of settings.special_days || []) {
    if (d?.early && d.windows?.length && d.date > today && !out.includes(d.date)) out.push(d.date)
  }
  return out.sort()
}

// ── Serialisers ────────────────────────────────────────────────

const int = v => (v == null ? v : Number(v))

function shapeItems(items) {
  return items.map(i => ({
    id: i.id, menu_item_id: i.menu_item_id, name: i.name, options: i.options || [], parts: i.parts || null,
    qty: i.qty, unit_price_pence: i.unit_price_pence, line_total_pence: i.line_total_pence,
    discount_pence: i.discount_pence || 0,
    vat_rate: Number(i.vat_rate), vat_pence: i.vat_pence, note: i.note,
    // Put on by an order flow (migration 236): { removable } (by itself).
    ...(i.flow ? { flow: { removable: !!i.flow.removable } } : {}),
  }))
}

// The charges an order flow put on an online order (migration 236), as the guest and staff see them.
const shapeCharges = rows => (Array.isArray(rows) ? rows : []).map(x => ({
  name: x.name, label: x.label || x.name, amount_pence: int(x.amount_pence) || 0, vat_rate: Number(x.vat_rate) || 0, vat_pence: int(x.vat_pence) || 0,
}))

// Where a delivery order goes, as the guest and staff see it (migration 433).
const shapeDelivery = order => (order.fulfilment === 'delivery' ? {
  line1: '', line2: null, town: null, postcode: null, instructions: null, area_name: null, ...(order.delivery || {}),
} : null)

const shapePromos = rows => (rows || []).map(p => ({ name: p.name, code: p.code, discount_pence: p.discount_pence, combo: !!p.combo_item_id }))

export function publicOrder(order, items, venue, promotions = []) {
  return {
    token: order.public_token,
    order_number: order.order_number,
    status: order.status,
    fulfilment: order.fulfilment,
    is_asap: order.is_asap,
    promised_at: order.promised_at,
    placed_at: order.placed_at,
    ready_at: order.ready_at,
    guest_name: order.guest_name,
    currency: order.currency,
    subtotal_pence: order.subtotal_pence, discount_pence: order.discount_pence || 0, tip_pence: order.tip_pence,
    promotions: shapePromos(promotions),
    charges: shapeCharges(order.charges), charges_pence: int(order.charges_pence) || 0,
    delivery: shapeDelivery(order),
    total_pence: order.total_pence, vat_pence: order.vat_pence,
    // What gift vouchers pay (O1, migration 358) and what is paid so far: the rest is due at collection.
    voucher_pence: int(order.voucher_pence) || 0, paid_pence: int(order.paid_pence) || 0,
    payment_method: order.payment_method,
    payment_status: order.payment_status,
    refunded_pence: order.refunded_pence,
    cancel_reason: order.status === 'rejected' || order.status === 'cancelled' ? order.cancel_reason : null,
    items: shapeItems(items).map(({ id, menu_item_id, ...rest }) => rest),
    venue: venue ? { name: venue.name, timezone: venue.timezone } : null,
  }
}

export function adminOrder(order, items = [], extra = {}, promotions = []) {
  return {
    ...order,
    service_date: order.service_date,
    subtotal_pence: int(order.subtotal_pence), total_pence: int(order.total_pence),
    discount_pence: int(order.discount_pence) || 0,
    items: shapeItems(items),
    promotions: shapePromos(promotions),
    charges: shapeCharges(order.charges), charges_pence: int(order.charges_pence) || 0,
    delivery: shapeDelivery(order), delivery_fee_pence: int(order.delivery_fee_pence) || 0,
    ...extra,
  }
}

const ORDER_COLS = sql`*, service_date::text AS service_date`

async function loadOrderRow(tx, id) {
  const [o] = await tx`SELECT ${ORDER_COLS} FROM orders WHERE id = ${id}`
  return o || null
}

async function loadItems(tx, orderId) {
  return tx`SELECT * FROM order_items WHERE order_id = ${orderId} ORDER BY sort_order`
}

export async function loadOrderPromotions(tx, orderId) {
  return tx`SELECT name, code, discount_pence, combo_item_id FROM order_promotions WHERE order_id = ${orderId} ORDER BY created_at, name`
}

export async function addEvent(tx, order, type, { from = null, to = null, detail = {}, actor = 'system' } = {}) {
  await tx`
    INSERT INTO order_events (order_id, tenant_id, type, from_status, to_status, detail, actor)
    VALUES (${order.id}, ${order.tenant_id}, ${type}, ${from}, ${to}, ${tx.json(detail)}, ${actor})
  `
}

// ── Notifications (after commit) ──────────────────────────────

function notify(order, type) {
  settleLoyalty(order)
  broadcast(order.venue_id, {
    type: type === 'created' ? 'order.created' : 'order.updated',
    data: { id: order.id, status: order.status, order_number: order.order_number, payment_status: order.payment_status },
  })
}

// Loyalty (migration 211, services/loyaltySvc.js): an order with a member or
// a reward on it is settled after every change (points, stamps, rewards
// used or put back). Best effort; the minute sweep catches anything missed.
function settleLoyalty(order) {
  if (!order?.id || !order.tenant_id) return
  import('./loyaltySvc.js').then(m => m.settleOrder(order.tenant_id, order.id)).catch(() => {})
}

/**
 * The one job id of an order's email of a type (order_confirmation,
 * order_ready, order_sent, order_cancelled: each goes at most once per order). BullMQ
 * keeps one job per id, so adding it again (the catch-up sweep, a step run
 * twice) is a no-op while the first is kept; the worker also skips an email
 * email_log already has (jobs/orderEmailWorker.js).
 */
export const orderEmailJobId = (orderId, type) => 'order_email-' + type + '-' + orderId

// Fire and forget in a request (rule 17: Redis may be down); the sweep awaits it.
function queueEmail(order, type) {
  if (!order.guest_email) return Promise.resolve(false)
  return notificationQueue.add('order_email', { orderId: order.id, tenantId: order.tenant_id, type }, { jobId: orderEmailJobId(order.id, type) })
    .then(() => true, () => false)
}

// An order just became 'placed' (paid, or pay at venue): tell the kitchen
// and the guest. Each step runs after the commit, so a worker killed in
// between leaves it undone: catchUpOnlineOrders() (the online-catch-up job)
// does it again a minute later, and every step is safe to run twice.
function afterPlaced(order) {
  notify(order, 'created')
  queueEmail(order, 'order_confirmation')
  toKitchen(order)
}

// Kitchen screens (services/kitchenSvc.js): an accepted order goes to the
// kitchen; ready / completed / cancelled are copied there. Loaded on demand
// (kitchenSvc -> posSvc -> soldOut -> this file) and best effort.
function toKitchen(order) {
  import('./kitchenSvc.js').then(m => m.kitchenOnOnlineOrder(order)).catch(() => {})
}

function afterStatus(order, from) {
  notify(order, 'updated')
  toKitchen(order)
  // A collection's guest hears that it's ready; a delivery's that it has left.
  const delivers = order.fulfilment === 'delivery'
  if (order.status === 'ready' && from !== 'ready' && !delivers) queueEmail(order, 'order_ready')
  if (order.status === 'completed' && delivers) queueEmail(order, 'order_sent')
  if ((order.status === 'rejected' || order.status === 'cancelled') && order.placed_at) {
    queueEmail(order, 'order_cancelled')
  }
}

// ── Placement ──────────────────────────────────────────────────

async function placeOrder(tx, order, settings, actor) {
  // A phone order was accepted by whoever took it: paid, it goes to the kitchen.
  const accept = settings.auto_accept || order.channel === 'phone'
  const to = accept ? 'accepted' : 'placed'
  const [o] = await tx`
    UPDATE orders
       SET status = ${to}, placed_at = now(),
           accepted_at = ${accept ? sql`now()` : null}
     WHERE id = ${order.id}
     RETURNING ${ORDER_COLS}
  `
  await addEvent(tx, o, 'status', { from: order.status, to: 'placed', actor })
  if (accept) await addEvent(tx, o, 'status', { from: 'placed', to: 'accepted', actor: 'system', detail: { auto: true } })
  return o
}

// An order whose payment is settled for now is placed: its gift vouchers
// used first (O1, services/orderVouchers.js), in the same transaction, then
// paid when what is paid covers the total (else the rest is due at
// collection: unpaid, as Pay when you collect). A voucher put back in the
// office meanwhile can't be used: the order is still placed, with a note.
async function placeWithVouchers(tx, order, settings, actor, { unpaid = order.payment_status } = {}) {
  let o = order
  if (Number(o.voucher_pence) > 0) {
    const { used, failed } = await useOrderVouchers(tx, o)
    const lost = failed.reduce((n, f) => n + f.amount_pence, 0)
    const [u] = await tx`
      UPDATE orders SET paid_pence = paid_pence + ${used}, voucher_pence = voucher_pence - ${lost}
       WHERE id = ${o.id} RETURNING ${ORDER_COLS}
    `
    o = u
    if (used) await addEvent(tx, o, 'payment', { detail: { gateway: GIFT_VOUCHER, amount_pence: used, status: 'succeeded' }, actor })
    for (const f of failed) {
      await addEvent(tx, o, 'note', {
        detail: { message: 'Gift voucher ' + (f.code_hint ? '...' + f.code_hint + ' ' : '') + 'was put back before the order was placed: take ' + pounds(f.amount_pence) + (o.fulfilment === 'delivery' ? ' on delivery' : ' when the guest collects'), payment_id: f.payment_id },
        actor: 'system',
      })
    }
  }
  const [p] = await tx`
    UPDATE orders SET payment_status = CASE WHEN paid_pence > 0 AND paid_pence >= total_pence THEN 'paid' ELSE ${unpaid} END
     WHERE id = ${o.id} RETURNING ${ORDER_COLS}
  `
  return placeOrder(tx, p, settings, actor)
}
const pounds = p => '\u00a3' + ((Number(p) || 0) / 100).toFixed(2)

// Until when a phone order can be paid: the venue's minutes, and for a time the
// guest chose no later than the kitchen can still make it for. Five at the least.
function phonePayBy(settings, { now, promisedAt, isAsap, fulfilment }) {
  const mins = m => m * 60_000
  const until = now.getTime() + mins(settings.phone_pay_mins)
  const start = promisedAt.getTime() - mins(settings.lead_time_mins + travelMins(settings, fulfilment))
  return new Date(Math.max(now.getTime() + mins(5), isAsap ? until : Math.min(until, start)))
}

const CreateError = (status, message, extra) => Object.assign(httpError(status, message), extra || {})

// ── GDPR (migration 125) ───────────────────────────────────────
// The wording the guest sees at checkout. The server owns it: the guest
// page shows what GET /order-api/venues/:id returns, and createOrder()
// records this same text on the order, so what was agreed to can be shown
// later. Change the wording here only.
//
// Business names (docs/BUSINESS_NAMES.md, decisions 6 and 8): the order
// sentence is fixed (not an editable box yet), and names the Legal business
// name through the names rule; the newsletter sentence is the group's own
// (Settings > Your business, else its default), with {brand} and
// {legal_name} filled in. Both come from loadBusinessNames() (website,
// public), never from tenant_site or tenants.name read here.

/** What a guest agrees to for an online order. {legal_name}: the Legal business name, else the Brand name. */
export const ORDER_CONSENT =
  'I agree that {legal_name} uses my details, including any allergy information I give, only to prepare this order and to contact me about it.'

/** The same for a delivery: the driver gets the address and the phone number too. */
export const DELIVERY_CONSENT =
  'I agree that {legal_name} uses my details, including my address and any allergy information I give, only to prepare and deliver this order and to contact me about it.'

/** The answer to an order whose words changed while the guest was on the page (409 words_changed). */
export const WORDS_CHANGED_WORDS = 'The words you agree to have changed since this page opened: please read them and tick again'

// The fingerprint of the two sentences the guest is shown (wordsFingerprint(),
// businessNamesSvc.js, the same one the gift voucher shop uses): the page
// sends it back with the order, and an order whose words changed since the
// page loaded asks the guest to tick again (decision 8).

/**
 * The checkout's privacy words: { business (the Brand name), policy_url
 * (the published privacy page, or null), data_text (ORDER_CONSENT filled),
 * marketing_text (the group's newsletter sentence, filled), delivery_text
 * (DELIVERY_CONSENT filled: shown in data_text's place for a delivery),
 * fingerprint }. The fingerprint is of the collection sentences: the delivery
 * one changes only with the names in them, so it changes with it.
 */
export async function loadPrivacy(tx, tenantId) {
  const names = await loadBusinessNames(tx, tenantId)
  const policyUrl = await privacyPagePath(tx, tenantId)
  const words = {
    data_text: fillNames(ORDER_CONSENT, names?.values).text,
    marketing_text: names?.newsletter.filled ?? '',
  }
  return {
    business: names?.brand.name || '',
    policy_url: policyUrl,
    ...words,
    delivery_text: fillNames(DELIVERY_CONSENT, names?.values).text,
    fingerprint: wordsFingerprint(words.data_text, words.marketing_text),
  }
}

// A guest's own change gets them no more time to pay than they had.
const earlier = (a, b) => (b && new Date(b) < new Date(a) ? new Date(b) : a)

export const PAID_MEANWHILE = 'The guest has just paid that order, so it can\'t be changed any more.'

// Create an order from the guest's basket. Returns { order, items, payment }.
// Pricing, slot and minimum-order checks all run here, against the live
// menu, under a per-venue-per-day lock so two guests can't both take the
// last place in a slot.
// The guest's words: body.consent_words is the fingerprint of the privacy
// words the page showed (loadPrivacy()); when today's differ, 409
// words_changed with them ({ privacy }) and nothing is stored, so the guest
// reads and ticks again. An order without it (a page from before) records
// the words worked out now.
//
// phone: { by, key, replaces, payBy, change, keep } an order staff take at the till while the guest is on
// the phone (docs/TEXT_MESSAGES.md 5, services/phoneOrderSvc.js): the venue's own
// switch, not the website's; paid online only, by body.pay_by at the latest; its
// payment starts when the guest opens the link, so it is returned unpaid.
export async function createOrder({ venue, body, gatewayCtx = {}, ip = null, phone = null }) {
  // Gift voucher codes (O1, docs/VOUCHERS.md 6.7): up to two, wrong ones
  // counted against the address in a transaction of their own first (D14).
  const codes = [...new Set((body.voucher_codes || []).map(c => String(c).trim()).filter(Boolean))]
  if (codes.length > MAX_ORDER_VOUCHERS) throw CreateError(422, 'Use up to ' + MAX_ORDER_VOUCHERS + ' gift vouchers on one order', { code: 'voucher' })
  if (codes.length) await checkOrderCodes(venue, codes, ip)
  // The group's payment accounts (Stripe, migration 215) for the gateways.
  gatewayCtx = { ...(await paymentContext(venue)), ...gatewayCtx }
  const tz = venue.timezone
  const now = new Date()
  // A guest signed in to loyalty (the ordering page's loyalty box): their
  // order earns, and may spend rewards (loyaltySvc.js; migration 211).
  const loyalty = body.loyalty?.session ? await import('./loyaltySvc.js') : null
  const loyaltyMember = loyalty ? await loyalty.sessionMember(venue.tenant_id, body.loyalty.session) : null
  if (loyalty && !loyaltyMember) throw CreateError(401, 'Sign in to your loyalty card again', { code: 'loyalty_signed_out' })

  const created = await withTenant(venue.tenant_id, async tx => {
    const settings = await loadSettings(tx, venue.id)
    if (phone && !settings.phone_orders) throw CreateError(422, 'Phone orders are switched off here (Online ordering setup)')
    if (!phone && !settings.is_enabled) throw CreateError(422, 'Online ordering is not available here')
    if (!phone && settings.is_paused) throw CreateError(422, settings.pause_message || 'We are not taking online orders right now')
    // Changed on two tills at once, or paid meanwhile: one new order for each.
    if (phone?.replaces) {
      const [was] = await tx`SELECT status FROM orders WHERE id = ${phone.replaces} AND tenant_id = ${venue.tenant_id} AND venue_id = ${venue.id} FOR UPDATE`
      if (!['pending_payment', 'expired', 'cancelled'].includes(was?.status)) throw CreateError(409, PAID_MEANWHILE, { code: 'paid' })
      const [taken] = await tx`
        SELECT id FROM orders WHERE replaces_id = ${phone.replaces} AND tenant_id = ${venue.tenant_id} AND venue_id = ${venue.id}
           AND status NOT IN ('cancelled', 'expired', 'rejected') LIMIT 1`
      if (taken) throw CreateError(409, 'This order was already changed, by the guest or on another till. Look at the list.', { code: 'paid' })
    }
    // The words the guest agrees to, checked against what the page showed
    // before anything is taken or stored (business names, decision 8).
    const privacy = await loadPrivacy(tx, venue.tenant_id)
    if (body.consent_words && body.consent_words !== privacy.fingerprint) {
      throw httpError(409, WORDS_CHANGED_WORDS, { code: 'words_changed', privacy })
    }

    // Delivery (migration 433): the server finds the area from the postcode,
    // never from what the page sends: its charge and minimum follow from it.
    const fulfilment = body.fulfilment === 'delivery' ? 'delivery' : 'collection'
    let area = null
    let delivery = null
    if (fulfilment === 'delivery') {
      const areas = deliversTo(settings)
      if (!areas.length) throw CreateError(422, "We don't deliver online orders right now: please choose collection", { code: 'delivery_off' })
      const where = checkPostcode(areas, body.delivery?.postcode)
      if (!where.ok) throw CreateError(422, where.error, { code: 'delivery_area' })
      if (!body.delivery.line1?.trim()) throw CreateError(422, 'Type the address to deliver to', { code: 'delivery_address' })
      area = where.area
      delivery = {
        line1: body.delivery.line1.trim(), line2: body.delivery.line2?.trim() || null, town: body.delivery.town?.trim() || null,
        postcode: where.postcode, instructions: body.delivery.instructions?.trim() || null,
        area_id: area.id, area_name: areaName(area), travel_mins: travelMins(settings, fulfilment),
      }
    } else if (!collectsFrom(settings)) {
      throw CreateError(422, 'We only deliver online orders right now: please choose delivery', { code: 'collection_off' })
    }

    // No payment method is needed when gift vouchers pay for everything (checked once the order is priced).
    let gateway = null
    if (phone) {
      gateway = orderGateways(settings, { venue, ...gatewayCtx }, fulfilment).find(g => g.online)
      if (!gateway) throw CreateError(422, 'No card payments are set up for online orders here')
    } else if (body.payment_method) {
      gateway = orderGateways(settings, { venue, ...gatewayCtx }, fulfilment).find(g => g.key === body.payment_method)
      if (!gateway) throw CreateError(422, 'That payment method is not available')
    } else if (!codes.length) throw CreateError(422, 'Choose how to pay')

    // Collection or delivery time
    let promisedAt
    let isAsap
    let requestedFor = null
    const serviceDate = phone?.keep ? phone.keep.service_date : body.when === 'asap' ? localParts(now, tz).date : localParts(new Date(body.when), tz).date
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${venue.id + ':' + serviceDate}, 0))`
    const day = phone?.keep ? null : await computeSlots(tx, { venue, settings, date: serviceDate, now, fulfilment, exceptOrder: phone?.replaces ?? null })
    if (phone?.keep) {
      // The guest changes something else of an unpaid order: it has its time already.
      promisedAt = new Date(phone.keep.promised_at)
      requestedFor = phone.keep.requested_for
      isAsap = phone.keep.is_asap
    } else if (body.when === 'asap') {
      if (!day.asap.available) throw CreateError(422, `ASAP ${fulfilment} is not available now: please choose a time`, { code: 'slot_unavailable' })
      promisedAt = new Date(day.asap.promised_at)
      isAsap = true
    } else {
      const wanted = new Date(body.when).toISOString()
      const slot = day.slots.find(s => s.at === wanted)
      if (!slot || !slot.available) throw CreateError(422, `That ${fulfilment} time is no longer available: please choose another`, { code: 'slot_unavailable' })
      promisedAt = new Date(slot.at)
      requestedFor = promisedAt
      isAsap = false
    }

    // Prices, and every dish must be on its menu at the collection time.
    const orderingMenu = await loadOrderingMenu(tx, venue, settings, { fulfilment })
    const { itemsById, itemMenus } = orderingMenu
    const off = itemOffAt(body.lines.map(l => l.item_id), itemMenus, settings, localParts(promisedAt, tz))
    if (off && itemsById[off]) {
      throw CreateError(422, `${itemsById[off].name} isn't on the menu at that ${fulfilment} time: please choose another time or remove it`, { code: 'slot_unavailable' })
    }
    const tipPercent = settings.tips_enabled && settings.tip_percents.includes(Number(body.tip_percent))
      ? Number(body.tip_percent) : 0

    // Promotions (migration 131): automatic ones, manual ones the guest
    // applied, code ones whose code the guest entered. Timed by when the
    // order is placed. The rules are shared/promotions.js.
    const nowParts = localParts(now, tz)
    const promos = await venuePromotions(tx, venue, nowParts.date)
    const unlocked = []
    for (const code of body.promo_codes || []) {
      const p = findByCode(promos, code)
      if (!p) throw CreateError(422, `The promo code "${String(code).trim()}" isn't valid or has run out: please remove it`, { code: 'promo_invalid' })
      unlocked.push(p.id)
    }
    const promoCtx = { at: nowParts, venueId: venue.id, unlocked, chosen: body.promo_ids || [] }
    // Loyalty rewards: taken out now (points off, held rewards reserved);
    // the whole order rolls back if anything below refuses it.
    let reserved = []
    let programme = null
    if (loyaltyMember) {
      programme = await loyalty.ensureProgramme(tx, venue.tenant_id)
      const picks = await loyalty.onlineRewardPicks(tx, loyaltyMember, programme, venue.id, body.loyalty.rewards || [])
      for (const p of picks) {
        const member = await loyalty.loadMember(tx, venue.tenant_id, loyaltyMember.id, { lock: true })
        reserved.push(await loyalty.reserveReward(tx, { member, programme, want: p.want, where: { channel: 'online', venue_id: venue.id } }))
      }
    }
    // Order flows (migration 236): what they put on by themselves, worked
    // out again here from the guest's own dishes, at the collection time; the
    // guest's word counts only for what may be taken off.
    const flows = await onlineFlows(tx, venue, settings, fulfilment)
    const priced = priceBasket(itemsById, body.lines, {
      tipPercent, promos, promoCtx, combos: basketCombos(orderingMenu),
      rewards: reserved.map(r => ({ ...r.reward, id: r.redemption.id })),
      flows: basketFlows(flows, orderingMenu, settings, { off: cleanFlowsOff(body.flows_off), at: localParts(promisedAt, tz) }),
      delivery: area ? { fee_pence: area.fee_pence } : null,
    })
    const rewardErr = priced.errors.find(e => e.code === 'reward')
    if (rewardErr) throw CreateError(422, rewardErr.error, { code: 'reward_invalid' })
    if (priced.errors.length) throw CreateError(422, priced.errors[0].error, { code: 'basket_invalid', errors: priced.errors })
    if (!priced.lines.length) throw CreateError(422, 'Your basket is empty')
    // The minimum order is on the guest's own dishes' full price, before promotions
    // (a delivery: its area's, where it has one).
    const minimum = area ? areaMinimum(area, settings.min_order_pence) : settings.min_order_pence
    if (priced.own_subtotal_pence < minimum) {
      throw CreateError(422, 'The minimum order ' + (area ? 'for delivery to ' + delivery.postcode + ' ' : '') + 'is £' + (minimum / 100).toFixed(2), { code: 'min_order' })
    }
    const usedUp = await lockUses(tx, venue.tenant_id, priced.promotions.map(p => p.id), phone?.replaces ?? null)
    if (usedUp) throw CreateError(422, `Sorry, ${usedUp} has just run out: please check your basket`, { code: 'promo_invalid' })
    // Gift vouchers (O1): each voucher row locked, then its holds; each takes
    // what it has, up to what is still due, leaving a card at least its
    // least charge (Stripe's 30p). Covering it all, no card is needed.
    const vouchers = codes.length
      ? await planOrderVouchers(tx, venue, { codes, due: priced.total_pence, minimum: leastCharge(gateway?.key, venue.currency) })
      : []
    const voucherPence = vouchers.reduce((n, v) => n + v.take, 0)
    if (voucherPence > 0 && voucherPence >= priced.total_pence) gateway = getGateway(GIFT_VOUCHER)
    else if (!gateway) throw CreateError(422, 'Your gift vouchers don\'t cover the whole order now: choose how to pay the rest', { code: 'voucher_short' })

    const [{ next }] = await tx`
      SELECT COALESCE(MAX(order_number), 0) + 1 AS next FROM orders
       WHERE venue_id = ${venue.id} AND service_date = ${serviceDate}
    `
    const [{ ordering_fee_percent: feePct }] = await tx`SELECT ordering_fee_percent FROM tenants WHERE id = ${venue.tenant_id}`
    // No platform fee for a group on its own Stripe account (migration 332):
    // Stripe takes an application fee only through Connect, so it is recorded as 0.
    const feePercent = gatewayCtx.tenant?.stripe?.fee_allowed === false ? 0 : (Number(feePct) || 0)
    // The platform fee is on what the guest pays for the dishes (after promotions, before tips),
    // less what gift vouchers pay: a voucher pays for the food first (D16).
    const feePence = Math.round(Math.max(0, priced.subtotal_pence - priced.discount_pence - voucherPence) * feePercent / 100)
    // On the phone the number is what is known: the guest it belongs to, else a new one.
    const customerId = phone
      ? await linkCustomer(tx, venue.tenant_id, { name: body.customer.name, email: null, phone: body.customer.phone })
      : body.customer.email
      ? await upsertCustomer(tx, venue.tenant_id, { name: body.customer.name, email: body.customer.email, phone: body.customer.phone })
      : null
    // Newsletter opt-in goes on the customer. Not ticking the box is not
    // an unsubscribe, so an unticked box leaves an earlier opt-in alone.
    if (customerId && body.marketing_opt_in) {
      await tx`
        UPDATE customers
           SET marketing_opt_in = true, marketing_opt_in_at = now(),
               marketing_opt_in_source = 'web_order', updated_at = now()
         WHERE id = ${customerId}
      `
    }
    const consentAt = now.toISOString()
    // Nobody ticked anything on the phone: who took it, and the page behind the link shows the words.
    const consent = phone ? { data: null, marketing: null, policy_url: privacy.policy_url, phone: { by: phone.by, at: consentAt, key: phone.key } } : {
      data: { text: area ? privacy.delivery_text : privacy.data_text, at: consentAt },
      marketing: body.marketing_opt_in ? { text: privacy.marketing_text, at: consentAt } : null,
      policy_url: privacy.policy_url,
    }

    const [order] = await tx`
      INSERT INTO orders (tenant_id, venue_id, channel, fulfilment, service_date, order_number,
                          status, is_asap, requested_for, promised_at, customer_id,
                          guest_name, guest_email, guest_phone, notes, allergy_note, marketing_opt_in,
                          data_consent_at, consent,
                          currency, subtotal_pence, discount_pence, tip_pence, total_pence, vat_pence,
                          platform_fee_percent, platform_fee_pence, voucher_pence,
                          payment_method, payment_status, order_type_id, revenue_stream_id,
                          charges, charges_pence, delivery, delivery_fee_pence, flows, pay_by, taken_by, basket, replaces_id, guest_change)
      VALUES (${venue.tenant_id}, ${venue.id}, ${phone ? 'phone' : 'web'}, ${fulfilment}, ${serviceDate}, ${Number(next)},
              'pending_payment', ${isAsap}, ${requestedFor}, ${promisedAt}, ${customerId},
              ${body.customer.name}, ${body.customer.email || null}, ${body.customer.phone || null},
              ${body.notes || null}, ${body.allergy_note || null}, ${!!body.marketing_opt_in},
              ${phone ? null : consentAt}, ${tx.json(consent)},
              ${venue.currency || 'GBP'}, ${priced.subtotal_pence}, ${priced.discount_pence}, ${priced.tip_pence}, ${priced.total_pence}, ${priced.vat_pence},
              ${feePercent}, ${feePence}, ${voucherPence},
              ${gateway.key}, 'unpaid', ${settings.order_type_ids?.[fulfilment] || null}, ${settings.revenue_stream_id || null},
              ${tx.json(priced.charges || [])}, ${priced.charges_pence || 0},
              ${delivery ? tx.json(delivery) : null}, ${priced.delivery_fee_pence || 0},
              ${flows ? tx.json({
                asked: cleanFlowsAsked(body.flows_asked, new Set(flows.list.map(f => f.id))),
                off: Object.fromEntries((priced.flows_off || []).map(w => [w.key, true])),
              }) : null},
              ${phone ? earlier(phonePayBy(settings, { now, promisedAt, isAsap, fulfilment }), phone.payBy) : null}, ${phone?.by ?? null},
              ${phone ? tx.json(body.lines) : null}, ${phone?.replaces ?? null}, ${phone?.change ? tx.json(phone.change) : null})
      RETURNING ${ORDER_COLS}
    `
    for (const [i, l] of priced.lines.entries()) {
      await tx`
        INSERT INTO order_items (order_id, tenant_id, menu_item_id, name, options, parts, qty,
                                 unit_price_pence, line_total_pence, discount_pence, vat_rate, vat_pence, note, sort_order, flow)
        VALUES (${order.id}, ${venue.tenant_id}, ${l.item_id}, ${l.name}, ${tx.json(l.options)}, ${l.parts ? tx.json(l.parts) : null}, ${l.qty},
                ${l.unit_pence}, ${l.line_total_pence}, ${l.discount_pence || 0}, ${l.vat_rate}, ${l.vat_pence}, ${l.note}, ${i},
                ${l.flow ? tx.json(l.flow) : null})
      `
    }
    for (const p of priced.promotions) {
      await tx`
        INSERT INTO order_promotions (order_id, tenant_id, promotion_id, name, code, discount_pence)
        VALUES (${order.id}, ${venue.tenant_id}, ${p.id}, ${p.name}, ${p.code}, ${p.discount_pence})
      `
    }
    // Automatic combos found in the basket (migration 171).
    for (const c of priced.combos || []) {
      await tx`
        INSERT INTO order_promotions (order_id, tenant_id, promotion_id, combo_item_id, name, code, discount_pence)
        VALUES (${order.id}, ${venue.tenant_id}, NULL, ${c.combo_id}, ${c.name}, NULL, ${c.discount_pence})
      `
    }
    if (loyaltyMember) {
      // What it earns is decided when it is settled (channel and venue switches).
      await tx`UPDATE orders SET loyalty_member_id = ${loyaltyMember.id} WHERE id = ${order.id} AND tenant_id = ${venue.tenant_id}`
      for (const r of reserved) {
        const off = (priced.rewards || []).find(x => x.id === r.redemption.id)?.discount_pence ?? null
        await tx`UPDATE loyalty_redemptions SET order_id = ${order.id}, discount_pence = ${off}, expires_at = now() + interval '1 day'
                  WHERE id = ${r.redemption.id} AND tenant_id = ${venue.tenant_id}`
      }
    }
    // The vouchers' holds last the order's own expiry and a little more (docs/VOUCHERS.md 4).
    if (vouchers.length) {
      await holdOrderVouchers(tx, venue, order, vouchers, {
        expires_at: new Date(now.getTime() + (PENDING_TTL_MINS + HOLD_AFTER_EXPIRY_MINUTES) * 60_000),
      })
    }
    await addEvent(tx, order, 'status', { to: 'pending_payment', actor: phone ? phone.by : 'guest', detail: { channel: order.channel } })
    return { order, settings, gateway }
  })
  if (phone) return created

  // The gateway may call an outside service, so it runs after the order
  // is committed. A failure gives the order up at once (the guest never got
  // its link, so nothing could pay it): its gift vouchers' holds are let go,
  // so placing it again with the same voucher works.
  try {
    return await startPayment(venue, created.order, created.settings, created.gateway, gatewayCtx)
  } catch (err) {
    await giveUpUnstarted(venue.tenant_id, created.order.id)
      .catch(e => console.warn('Order not given up after its payment failed to start', created.order.id, e?.message))
    throw err
  }
}

// An order whose payment could not be started (createOrder()): expired now,
// as expireStaleOrders() would in half an hour, unless something paid it.
async function giveUpUnstarted(tenantId, orderId) {
  const reason = 'The payment could not be started'
  const [o] = await withTenant(tenantId, async tx => {
    const rows = await tx`
      UPDATE orders SET status = 'expired', cancelled_at = now(), cancel_reason = ${reason}
       WHERE id = ${orderId} AND tenant_id = ${tenantId} AND status = 'pending_payment' AND paid_pence = 0
       RETURNING id, tenant_id, venue_id, status, order_number, payment_status, voucher_pence`
    if (rows[0]) await addEvent(tx, rows[0], 'status', { from: 'pending_payment', to: 'expired', actor: 'system', detail: { reason } })
    return rows
  })
  if (!o) return
  if (Number(o.voucher_pence) > 0) await settleOrderVouchers(tenantId, o.id)
  notify(o, 'updated')
}

// Start (or restart) the payment for a pending order.
export async function startPayment(venue, order, settings, gateway, gatewayCtx = null) {
  const ctx = gatewayCtx || await paymentContext(venue)
  if (gateway.isAvailable && !gateway.isAvailable({ venue, ...ctx })) {
    throw httpError(422, 'That payment method is not available now')
  }
  let result
  try {
    result = await gateway.start({ order, venue, ...ctx })
  } catch (err) {
    console.warn('Payment start failed', gateway.key, order.id, err?.message)
    throw httpError(502, 'The payment could not be started: please try again')
  }

  return withTenant(venue.tenant_id, async tx => {
    await tx`SELECT id FROM orders WHERE id = ${order.id} FOR NO KEY UPDATE`
    let o = await loadOrderRow(tx, order.id)
    let client = null
    // Paid on another tab, or over, while the gateway answered: this payment isn't wanted.
    if (o.status !== 'pending_payment' && !['none', 'succeeded'].includes(result.status)) return { order: o, client, unwanted: true }
    if (result.status === 'none') {
      // Pay when you collect, or gift vouchers pay it all: the vouchers are used now.
      o = await placeWithVouchers(tx, o, settings, 'guest')
    } else {
      const status = result.status === 'succeeded' ? 'succeeded' : 'pending'
      // The gateway charges what gift vouchers don't pay (onlinePart()).
      const amount = result.amount_pence ?? onlinePart(o)
      const [p] = await tx`
        INSERT INTO order_payments (order_id, tenant_id, gateway, gateway_ref, amount_pence, status, raw)
        VALUES (${o.id}, ${o.tenant_id}, ${gateway.key}, ${result.ref ?? null},
                ${amount}, ${status}, ${tx.json(result.raw ?? {})})
        RETURNING id
      `
      if (status === 'succeeded') {
        const [paid] = await tx`
          UPDATE orders SET paid_pence = paid_pence + ${amount}
           WHERE id = ${o.id} RETURNING ${ORDER_COLS}
        `
        await addEvent(tx, paid, 'payment', { detail: { gateway: gateway.key, payment_id: p.id, status }, actor: 'guest' })
        o = await placeWithVouchers(tx, paid, settings, 'guest', { unpaid: 'unpaid' })
      } else {
        const [pending] = await tx`UPDATE orders SET payment_status = 'pending' WHERE id = ${o.id} RETURNING ${ORDER_COLS}`
        o = pending
        client = { ...(result.client || {}), payment_id: p.id }
      }
    }
    return { order: o, client }
  }).then(({ unwanted, ...res }) => {
    if (unwanted) Promise.resolve(gateway.cancel?.({ payment: { tenant_id: order.tenant_id, gateway_ref: result.ref, raw: result.raw ?? {} } })).catch(() => {})
    else if (res.order.status !== 'pending_payment') afterPlaced(res.order)
    return res
  })
}

// A gateway reports a payment's outcome (from the browser via
// confirmFromClient, or from a webhook). Idempotent: a payment that has
// already succeeded is left alone, and so is a repeat of its webhook: the
// steps after the commit (afterPlaced()) aren't run again here. A worker
// killed between the commit and those steps is caught up by the minute
// sweep (catchUpOnlineOrders()), not by the repeat: the repeat only comes
// when the first answer never reached the sender, and these steps can be
// cut after it has (the browser's confirm, then a webhook answered at once).
export async function applyPaymentResult(tenantId, paymentId, result) {
  const { res, placed, updated, duplicate, late } = await commitPaymentResult(tenantId, paymentId, result)
  if (placed) afterPlaced(placed)
  else if (updated) notify(updated, 'updated')
  if (duplicate) await refundDuplicate(tenantId, duplicate)
  // Failed, it is on the order's history, and staff refund it on Online orders.
  if (late) await refundOrder(tenantId, late.id, { reason: 'Paid after the order had ' + late.status, actor: 'system' })
    .catch(err => withTenant(tenantId, tx => addEvent(tx, late, 'refund', { detail: { error: err.message }, actor: 'system' })))
  return res
}

/**
 * applyPaymentResult()'s transaction alone: the payment and the order as
 * they are committed, and what the steps after the commit need ({ res,
 * placed, updated, duplicate }). Only applyPaymentResult() calls it; the
 * tests call it to leave an order as a worker killed after the commit does.
 */
export async function commitPaymentResult(tenantId, paymentId, { status, raw = {} }) {
  let placed = null
  let updated = null
  let duplicate = null
  let late = null
  const res = await withTenant(tenantId, async tx => {
    // One payment of an order at a time: two at the same moment would each find it unpaid, and both be kept.
    // The order before the payment, as everything else that takes both does.
    await tx`SELECT o.id FROM orders o JOIN order_payments p ON p.order_id = o.id WHERE p.id = ${paymentId} FOR NO KEY UPDATE OF o`
    const [p] = await tx`SELECT * FROM order_payments WHERE id = ${paymentId} FOR UPDATE`
    if (!p) throw httpError(404, 'Payment not found')
    if (p.status === 'succeeded' || p.status === 'refunded' || p.status === 'partially_refunded') {
      return { order: await loadOrderRow(tx, p.order_id), payment: p }
    }
    const next = status === 'succeeded' ? 'succeeded' : status === 'failed' ? 'failed' : status === 'cancelled' ? 'cancelled' : 'pending'
    const [pay] = await tx`
      UPDATE order_payments SET status = ${next}, raw = raw || ${tx.json(raw)}, updated_at = now()
       WHERE id = ${p.id} RETURNING *
    `
    let o = await loadOrderRow(tx, p.order_id)
    if (next === 'succeeded' && o.paid_pence >= o.total_pence) {
      // Already paid by another attempt (e.g. a retry went through first):
      // this money goes straight back.
      duplicate = { payment: pay, order: o }
      await addEvent(tx, o, 'note', { detail: { message: 'A second payment arrived for a paid order and is being refunded', payment_id: pay.id }, actor: 'system' })
      return { order: o, payment: pay }
    }
    if (next === 'succeeded') {
      // Placing it now: paid once the order's gift vouchers are used too
      // (placeWithVouchers(), same transaction); otherwise paid, as before.
      const placing = o.status === 'pending_payment'
      const [paid] = await tx`
        UPDATE orders SET paid_pence = paid_pence + ${pay.amount_pence}, payment_status = ${placing ? o.payment_status : 'paid'}
         WHERE id = ${o.id} RETURNING ${ORDER_COLS}
      `
      o = paid
      await addEvent(tx, o, 'payment', { detail: { gateway: pay.gateway, payment_id: pay.id, status: next }, actor: 'guest' })
      if (placing) {
        const settings = await loadSettings(tx, o.venue_id)
        // The kitchen starts now, not when the order was taken: a phone order's time moves on with the wait.
        if (o.channel === 'phone') {
          const [t] = await tx`
            UPDATE orders SET promised_at = GREATEST(promised_at, to_timestamp(ceil(extract(epoch FROM now() + make_interval(mins => ${settings.lead_time_mins + travelOf(o)})) / 300) * 300))
             WHERE id = ${o.id} RETURNING ${ORDER_COLS}`
          if (new Date(t.promised_at).getTime() !== new Date(o.promised_at).getTime()) await addEvent(tx, t, 'time', { detail: { promised_at: t.promised_at, paid_later: true }, actor: 'system' })
          o = t
        }
        o = await placeWithVouchers(tx, o, settings, 'guest', { unpaid: 'unpaid' })
        placed = o
      } else if (o.status === 'expired' || o.status === 'cancelled') {
        // Paid after the order was given up on: keep the record so staff
        // see it and can refund.
        await addEvent(tx, o, 'note', { detail: { message: 'Payment arrived after the order had ' + o.status }, actor: 'system' })
        updated = o
        // Nobody at the till sees that note: a phone order's money goes back by itself.
        if (o.channel === 'phone') late = o
      }
    } else if (next === 'failed') {
      const [f] = await tx`UPDATE orders SET payment_status = 'failed' WHERE id = ${o.id} AND payment_status <> 'paid' RETURNING ${ORDER_COLS}`
      o = f || o
      await addEvent(tx, o, 'payment', { detail: { gateway: pay.gateway, payment_id: pay.id, status: next }, actor: 'guest' })
    }
    return { order: o, payment: pay }
  })
  return { res, placed, updated, duplicate, late }
}

async function refundDuplicate(tenantId, { payment, order }) {
  const gateway = getGateway(payment.gateway)
  let ref = null
  let error = null
  try {
    if (!gateway?.refund) throw new Error('This gateway cannot refund online')
    ref = (await gateway.refund({ payment, amount_pence: payment.amount_pence }))?.ref ?? null
  } catch (err) {
    error = err.message
  }
  await withTenant(tenantId, async tx => {
    if (!error) {
      await tx`
        UPDATE order_payments SET status = 'refunded', refunded_pence = amount_pence,
               raw = raw || ${tx.json({ duplicate_refund: { ref } })}, updated_at = now()
         WHERE id = ${payment.id}
      `
    }
    await addEvent(tx, order, 'refund', {
      detail: { duplicate: true, payment_id: payment.id, amount_pence: payment.amount_pence, ref, error },
      actor: 'system',
    })
  })
  notify(order, 'updated')
}

// ── Staff actions ──────────────────────────────────────────────

export async function changeStatus(tenantId, orderId, to, { actor, reason = null, prepMinutes = null, only = null, also = null } = {}) {
  let from
  const res = await withTenant(tenantId, async tx => {
    const [o] = await tx`SELECT ${ORDER_COLS} FROM orders WHERE id = ${orderId} AND tenant_id = ${tenantId} FOR UPDATE`
    if (!o) throw httpError(404, 'Order not found')
    from = o.status
    // only: the status the caller saw; another by now is refused.
    if ((only && o.status !== only) || !(TRANSITIONS[o.status] || []).includes(to)) {
      throw httpError(409, `Can't change an order from ${o.status} to ${to}`)
    }
    const stamp = {
      accepted: sql`accepted_at = now()`, ready: sql`ready_at = now()`, completed: sql`completed_at = now()`,
      rejected: sql`cancelled_at = now()`, cancelled: sql`cancelled_at = now()`,
    }[to] ?? sql`updated_at = now()`
    const promised = to === 'accepted' && prepMinutes
      // For a delivery the time given is the kitchen's: the road comes on top.
      ? sql`, promised_at = GREATEST(promised_at, now() + make_interval(mins => ${Number(prepMinutes) + travelOf(o)}))`
      : sql``
    const [u] = await tx`
      UPDATE orders
         SET status = ${to}, ${stamp}${promised},
             cancel_reason = ${to === 'rejected' || to === 'cancelled' ? reason : o.cancel_reason}
       WHERE id = ${o.id}
       RETURNING ${ORDER_COLS}
    `
    await addEvent(tx, u, 'status', { from: o.status, to, actor, detail: reason ? { reason } : {} })
    // What belongs to the change and must not be left behind by a stop between the two.
    if (also) await also(tx)
    return u
  })

  // One nobody has paid: its link's card form is over too.
  if (from === 'pending_payment') await withTenant(tenantId, tx => cancelPending(tx, orderId)).catch(err => console.warn('Payments of a cancelled order not cancelled', orderId, err?.message))

  // Turning down or cancelling a paid order gives the money back.
  let refund = null
  if ((to === 'rejected' || to === 'cancelled') && res.paid_pence - res.refunded_pence > 0) {
    try {
      refund = await refundOrder(tenantId, orderId, { actor, reason: reason || (to === 'rejected' ? 'Order rejected' : 'Order cancelled'), notifyGuest: false })
    } catch (err) {
      refund = { error: err.message }
    }
  }
  // Its gift vouchers (O1): held ones released (used ones came back with the refund above).
  if ((to === 'rejected' || to === 'cancelled') && Number(res.voucher_pence) > 0) {
    await settleOrderVouchers(tenantId, orderId).catch(err => console.warn('Online order gift vouchers not settled', orderId, err?.message))
  }
  const order = refund?.order || res
  afterStatus(order, from)
  return { order, refund }
}

export async function changePromisedTime(tenantId, orderId, { promisedAt, actor }) {
  const o = await withTenant(tenantId, async tx => {
    const [u] = await tx`
      UPDATE orders SET promised_at = ${promisedAt}
       WHERE id = ${orderId} AND tenant_id = ${tenantId} AND status IN ('placed', 'accepted', 'preparing', 'ready')
       RETURNING ${ORDER_COLS}
    `
    if (!u) throw httpError(409, 'This order can no longer be retimed')
    await addEvent(tx, u, 'time', { detail: { promised_at: promisedAt }, actor })
    return u
  })
  notify(o, 'updated')
  return o
}

// Staff record a payment taken at the counter.
export async function markPaid(tenantId, orderId, { method, actor }) {
  if (!COUNTER_METHODS[method]) throw httpError(400, 'Unknown payment method')
  const o = await withTenant(tenantId, async tx => {
    const [cur] = await tx`SELECT ${ORDER_COLS} FROM orders WHERE id = ${orderId} AND tenant_id = ${tenantId} FOR UPDATE`
    if (!cur) throw httpError(404, 'Order not found')
    const due = cur.total_pence - cur.paid_pence
    if (due <= 0) throw httpError(409, 'This order is already paid')
    if (['pending_payment', 'rejected', 'cancelled', 'expired'].includes(cur.status)) {
      throw httpError(409, 'This order is not open')
    }
    await tx`
      INSERT INTO order_payments (order_id, tenant_id, gateway, amount_pence, status, raw)
      VALUES (${cur.id}, ${cur.tenant_id}, ${method}, ${due}, 'succeeded', ${tx.json({ recorded_by: actor })})
    `
    const [u] = await tx`
      UPDATE orders SET payment_status = 'paid', paid_pence = paid_pence + ${due}
       WHERE id = ${cur.id} RETURNING ${ORDER_COLS}
    `
    await addEvent(tx, u, 'payment', { detail: { method, amount_pence: due }, actor })
    return u
  })
  notify(o, 'updated')
  return o
}

// Refund some or all of what was paid. Online payments go back through
// their gateway; counter payments (cash, card terminal) are recorded as
// refunded by staff at the counter.
export async function refundOrder(tenantId, orderId, { amountPence = null, reason = null, actor, notifyGuest = true }) {
  const plan = await withTenant(tenantId, async tx => {
    const [o] = await tx`SELECT ${ORDER_COLS} FROM orders WHERE id = ${orderId} AND tenant_id = ${tenantId}`
    if (!o) throw httpError(404, 'Order not found')
    const refundable = o.paid_pence - o.refunded_pence
    if (refundable <= 0) throw httpError(409, 'Nothing left to refund')
    const want = amountPence == null ? refundable : Math.min(Number(amountPence), refundable)
    if (!(want > 0)) throw httpError(400, 'Refund amount must be more than zero')
    const payments = await tx`
      SELECT * FROM order_payments
       WHERE order_id = ${o.id} AND status IN ('succeeded', 'partially_refunded')
       ORDER BY created_at DESC, id DESC
    `
    return { order: o, want, payments }
  })

  let left = plan.want
  const done = []
  for (const p of plan.payments) {
    if (left <= 0) break
    const avail = p.amount_pence - p.refunded_pence
    if (avail <= 0) continue
    const amount = Math.min(avail, left)
    const gateway = getGateway(p.gateway)
    let ref = null
    if (gateway) {
      if (typeof gateway.refund !== 'function') throw httpError(422, `${gateway.adminLabel || gateway.label} payments can't be refunded online: refund at the counter`)
      const r = await gateway.refund({ payment: p, amount_pence: amount })
      ref = r?.ref ?? null
    }
    done.push({ payment: p, amount, ref })
    left -= amount
  }

  const order = await withTenant(tenantId, async tx => {
    for (const d of done) {
      await tx`
        UPDATE order_payments
           SET refunded_pence = refunded_pence + ${d.amount},
               status = CASE WHEN refunded_pence + ${d.amount} >= amount_pence THEN 'refunded' ELSE 'partially_refunded' END,
               raw = raw || ${tx.json({ refunds: [{ amount_pence: d.amount, ref: d.ref, at: new Date().toISOString() }] })},
               updated_at = now()
         WHERE id = ${d.payment.id}
      `
    }
    const total = done.reduce((s, d) => s + d.amount, 0)
    const [u] = await tx`
      UPDATE orders
         SET refunded_pence = refunded_pence + ${total},
             payment_status = CASE WHEN refunded_pence + ${total} >= paid_pence THEN 'refunded' ELSE 'partially_refunded' END
       WHERE id = ${orderId} AND tenant_id = ${tenantId}
       RETURNING ${ORDER_COLS}
    `
    await addEvent(tx, u, 'refund', { detail: { amount_pence: total, reason, payments: done.map(d => ({ id: d.payment.id, gateway: d.payment.gateway, amount_pence: d.amount, ref: d.ref })) }, actor })
    return u
  })
  if (notifyGuest) notify(order, 'updated')
  return { order, refunded_pence: plan.want - left }
}

// A given up order's card payments can't be paid any more. Its gift vouchers'
// are settled with their holds (settleOrderVouchers()). A payment that comes all
// the same is still taken in by commitPaymentResult().
async function cancelPending(tx, orderId, log = null) {
  const pending = await tx`SELECT * FROM order_payments WHERE order_id = ${orderId} AND status = 'pending' AND gateway <> ${GIFT_VOUCHER}`
  for (const p of pending) {
    try { await getGateway(p.gateway)?.cancel?.({ payment: p }) } catch (err) { log?.warn?.({ err, payment: p.id }, 'Could not cancel payment') }
    await tx`UPDATE order_payments SET status = 'cancelled', updated_at = now() WHERE id = ${p.id} AND status = 'pending'`
  }
}

// ── Expiry sweep ───────────────────────────────────────────────
// Unpaid online orders older than PENDING_TTL_MINS give their slot back.
// Runs across tenants (bare sql, like the booking hold sweep).
export async function expireStaleOrders(log) {
  const rows = await systemSql`
    UPDATE orders
       SET status = 'expired', cancelled_at = now(), cancel_reason = 'Payment not completed'
     WHERE status = 'pending_payment'
       AND ${payBy(systemSql)} < now()
     RETURNING id, tenant_id, venue_id, status, order_number, payment_status, voucher_pence
  `
  for (const o of rows) {
    try {
      await withTenant(o.tenant_id, async tx => {
        await addEvent(tx, o, 'status', { from: 'pending_payment', to: 'expired', actor: 'system' })
        await cancelPending(tx, o.id, log)
      })
    } catch (err) {
      log?.warn?.({ err, order: o.id }, 'Order expiry follow-up failed')
    }
    // Its gift vouchers' holds released (O1); the vouchers job tries again if this fails.
    if (Number(o.voucher_pence) > 0) {
      await settleOrderVouchers(o.tenant_id, o.id).catch(err => log?.warn?.({ err, order: o.id }, 'Online order gift vouchers not settled'))
    }
    notify(o, 'updated')
  }
  return rows.length
}

// ── Catch-up sweep (the online-catch-up job) ──────────────────
// The steps after an online order's commit (afterPlaced(), afterStatus(), a
// kitchen screen's bump in routes/posApi.js afterKitchen()) run once the
// answer may already have gone, so a worker killed in between (a memory
// restart, a deploy) leaves them undone and nothing sends the request again.
// Every minute this does the ones that matter again, for orders whose step
// is between CATCH_UP_GRACE_SECS (the live step has had its chance) and
// CATCH_UP_MINS old: an accepted order with no kitchen ticket goes to the
// kitchen, an order the kitchen finished moves to ready (and collected), and
// a confirmation, ready or on its way email that email_log doesn't have is
// queued (its one job id, so never twice). It is also what sends an order for
// a later day to the kitchen on its day (kitchenSvc.js KITCHEN_AHEAD_HOURS):
// kitchenOnOnlineOrder() holds it back until then, whenever it was placed. The broadcast needs nothing: the Online orders
// board polls. Loyalty has its own sweep (sweepLoyalty()).
export const CATCH_UP_GRACE_SECS = 30
export const CATCH_UP_MINS = 15
// Who moved an order on, in its history, when the sweep did it.
export const CATCH_UP_ACTOR = 'Kitchen screen (caught up)'

/**
 * What the sweep does for one order (a row of catchUpOnlineOrders()'s
 * query): { kitchen: send it to the kitchen, moves: [{ source, order_id,
 * status }] for applyOnlineMoves(), emails: [type] }. Pure.
 */
export function catchUpSteps(r) {
  const preparing = ['accepted', 'preparing'].includes(r.status)
  const kitchen = preparing && r.has_kitchen && r.kitchen_takes && !r.kitchen_status && !!(r.accepted_due || r.kitchen_time)
  const moves = []
  if (r.kitchen_moves && r.kitchen_status === 'ready' && preparing && r.kitchen_ready_due) {
    moves.push({ source: 'online', order_id: r.id, status: 'ready' })
  }
  if (r.kitchen_moves && r.kitchen_status === 'collected' && r.kitchen_collected_due && (preparing || r.status === 'ready')) {
    if (preparing) moves.push({ source: 'online', order_id: r.id, status: 'ready' })
    moves.push({ source: 'online', order_id: r.id, status: 'completed' })
  }
  const emails = []
  if (r.guest_email && r.placed_due && !r.confirmation_logged) emails.push('order_confirmation')
  const delivers = r.fulfilment === 'delivery'
  if (r.guest_email && r.status === 'ready' && r.ready_due && !r.ready_logged && !delivers) emails.push('order_ready')
  if (r.guest_email && r.status === 'completed' && r.completed_due && !r.sent_logged && delivers) emails.push('order_sent')
  return { kitchen, moves, emails }
}

/**
 * The online-catch-up job's sweep, across tenants (system mode to find the
 * orders, each order's steps as its tenant). Online orders still in the
 * kitchen's hands (placed to ready) placed within the kitchen's day
 * (STALE_HOURS), deliveries that have just left, and orders placed on an
 * earlier day whose time in the kitchen has come (kitchen_time, until two
 * hours after they were due); each step only within its own window. Every step is safe to
 * run twice. Returns { kitchen, moved, emails }; never throws.
 */
export async function catchUpOnlineOrders({ log = console } = {}) {
  const out = { kitchen: 0, moved: 0, emails: 0 }
  try {
    const k = await import('./kitchenSvc.js')
    const { STALE_HOURS } = await import('../../../shared/pos/kitchen.js')
    const due = col => systemSql`(${col} < now() - make_interval(secs => ${CATCH_UP_GRACE_SECS})
                            AND ${col} > now() - make_interval(mins => ${CATCH_UP_MINS}))`
    const sent = type => systemSql`EXISTS (SELECT 1 FROM email_log e WHERE e.order_id = o.id AND e.tenant_id = o.tenant_id
                                      AND e.template_type = ${type} AND e.status <> 'failed')`
    const rows = await systemSql`
     SELECT * FROM (
      SELECT o.*, o.service_date::text AS service_date,
             k.status AS kitchen_status,
             EXISTS (SELECT 1 FROM kds_stations s
                      WHERE s.tenant_id = o.tenant_id AND s.venue_id = o.venue_id AND s.is_active
                        AND s.kind = ANY(${k.KITCHEN_KINDS}::text[])) AS has_kitchen,
             COALESCE(ps.kds_online_orders, true) AS kitchen_takes,
             COALESCE(ps.kds_online_ready, true) AS kitchen_moves,
             COALESCE(${due(systemSql`o.placed_at`)}, false) AS placed_due,
             COALESCE(${due(systemSql`o.accepted_at`)}, false) AS accepted_due,
             COALESCE(${due(systemSql`o.ready_at`)}, false) AS ready_due,
             COALESCE(${due(systemSql`o.completed_at`)}, false) AS completed_due,
             (o.status IN ('accepted', 'preparing') AND k.id IS NULL
               AND o.promised_at BETWEEN now() - interval '2 hours' AND now() + make_interval(hours => ${k.KITCHEN_AHEAD_HOURS})
             ) AS kitchen_time,
             COALESCE(${due(systemSql`k.ready_at`)}, false) AS kitchen_ready_due,
             COALESCE(${due(systemSql`k.collected_at`)}, false) AS kitchen_collected_due,
             ${sent('order_confirmation')} AS confirmation_logged,
             ${sent('order_ready')} AS ready_logged,
             ${sent('order_sent')} AS sent_logged
        FROM orders o
        LEFT JOIN kds_orders k ON k.id = 'web-' || o.id::text AND k.tenant_id = o.tenant_id
        LEFT JOIN pos_settings ps ON ps.venue_id = o.venue_id AND ps.tenant_id = o.tenant_id
       WHERE (o.status IN ('placed', 'accepted', 'preparing', 'ready')
              AND o.placed_at > now() - make_interval(hours => ${STALE_HOURS}))
          OR (o.status IN ('accepted', 'preparing')
              AND o.promised_at BETWEEN now() - interval '2 hours' AND now() + make_interval(hours => ${STALE_HOURS}))
          OR (o.status IN ('ready', 'completed') AND o.placed_at > now() - interval '61 days'
              AND GREATEST(o.ready_at, o.completed_at) > now() - make_interval(mins => ${CATCH_UP_MINS}))
     ) x
     WHERE placed_due OR accepted_due OR ready_due OR kitchen_ready_due OR kitchen_collected_due
        OR (completed_due AND fulfilment = 'delivery')
        OR (kitchen_time AND has_kitchen AND kitchen_takes)`
    for (const r of rows) {
      const steps = catchUpSteps(r)
      try {
        if (steps.kitchen && await k.kitchenOnOnlineOrder(r)) out.kitchen++
        if (steps.moves.length) {
          out.moved += await k.applyOnlineMoves(r.tenant_id, r.venue_id, steps.moves, { actor: CATCH_UP_ACTOR, log })
        }
        for (const type of steps.emails) {
          // One already queued (waiting, or failed and kept) is left to its job.
          if (await notificationQueue.getJob(orderEmailJobId(r.id, type))) continue
          if (await queueEmail(r, type)) out.emails++
        }
      } catch (err) {
        log.warn?.({ err, order: r.id }, 'Online order catch-up failed')
      }
    }
  } catch (err) {
    log.warn?.({ err }, 'Online order catch-up sweep failed')
  }
  return out
}

// ── Loading for the admin and the guest ───────────────────────

export async function loadAdminOrder(tx, id, tenantId) {
  const o = await loadOrderRow(tx, id)
  // RLS isn't relied on (see CLAUDE.md): the order must be the caller's tenant's.
  if (!o || o.tenant_id !== tenantId) return null
  const [items, events, payments, promos] = await Promise.all([
    loadItems(tx, id),
    tx`SELECT * FROM order_events WHERE order_id = ${id} ORDER BY created_at`,
    tx`SELECT id, gateway, gateway_ref, amount_pence, refunded_pence, status, created_at FROM order_payments WHERE order_id = ${id} ORDER BY created_at`,
    loadOrderPromotions(tx, id),
  ])
  return adminOrder(o, items, { events, payments }, promos)
}

export async function loadPublicOrderByToken(token) {
  const [meta] = await systemSql`
    SELECT o.id, o.tenant_id, v.name AS venue_name, v.timezone
      FROM orders o JOIN venues v ON v.id = o.venue_id
     WHERE o.public_token = ${token} LIMIT 1
  `
  if (!meta) return null
  return withTenant(meta.tenant_id, async tx => {
    const o = await loadOrderRow(tx, meta.id)
    const items = await loadItems(tx, meta.id)
    const promotions = await loadOrderPromotions(tx, meta.id)
    const [pending] = await tx`
      SELECT id, gateway FROM order_payments WHERE order_id = ${meta.id} AND status IN ('pending', 'failed') AND gateway <> ${GIFT_VOUCHER}
       ORDER BY created_at DESC LIMIT 1
    `
    return { order: o, items, promotions, venue: { name: meta.venue_name, timezone: meta.timezone }, pendingPayment: pending || null }
  })
}
