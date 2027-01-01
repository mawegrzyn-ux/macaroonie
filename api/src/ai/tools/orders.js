// src/ai/tools/orders.js
//
// Online orders, sold out, the till and the kitchen, for Pepper (staff
// assistant and staff MCP). Permissions are the pages':
//
//   online_orders          a day's online orders (incl. GloriaFood on the board)   web_orders, view
//   online_order           one order in full, as its page shows it                 web_orders, view
//   update_online_order    accept / preparing / ready / collected or sent out /
//                          reject / cancel / retime / paid, to us or the driver    web_orders, manage
//   refund_online_order    give money back (all or part)                           web_orders, manage
//   pause_online_orders    stop / start taking online orders                        web_orders, manage
//   online_orders_report   orders, sales, payments, top dishes over dates           web_orders, view
//   sold_out               which dishes are sold out at a venue                     web_orders, view
//   set_sold_out           mark dishes sold out (today / until back) or back on     web_orders, manage
//   till_day               a trading day's till figures (X live, or the Z)          pos_reports, view
//   till_checks            a day's till checks                                       pos_reports, view
//   kitchen_report         speed of service per kitchen station, remakes, flow timers   pos_reports, view
//
// Reads and writes go through /api/orders and /api/pos (callApi); sold out
// goes through the same route as the orders board, which tells tills, the
// ordering page and the signage screens. The dish list for sold out is the
// venue's live published menus (loadMenuVersions, like the till).

import { z } from 'zod'
import { withTenant } from '../../config/db.js'
import { ToolError, callApi, requireStaffPermission } from '../context.js'
import { loadMenuVersions } from '../../services/menuReleases.js'
import { soldOutRows } from '../../services/soldOut.js'
import { numberText } from '../../../../shared/pos/numbers.js'
import { APPS } from '../../../../shared/deliveryApps.js'
import { addressLine } from '../../../../shared/delivery.js'
import { countParts } from '../../../../shared/combos.js'
import { dueWords, eventWords, methodWords, paymentWords, statusOf, stillDue } from '../../../../shared/orderWords.js'
import {
  DateStr, TimeStr, VenueText, venueFor, venueToday, longDate, shortDate, localParts, zonedInstant,
  pence, plural, pickByName, audited,
} from './util.js'

const STATUS_WORD = {
  pending_payment: 'waiting for payment', placed: 'new', accepted: 'accepted', preparing: 'preparing',
  ready: 'ready', completed: 'collected', rejected: 'rejected', cancelled: 'cancelled', expired: 'expired',
}
const OPEN = ['placed', 'accepted', 'preparing', 'ready']

const isGf = o => o.source === 'gloriafood'
// A Deliveroo or Just Eat order: a record of a past day, to look at only.
const isApp = o => Object.hasOwn(APPS, o.source ?? '')
const numberOf = o => (isGf(o) ? 'GF ' : isApp(o) ? APPS[o.source] + ' ' : '#') + (o.order_number ?? '?')
const guestOf = o => o.guest_name || null
const toHome = o => o.fulfilment === 'delivery' || o.order_type === 'delivery'
/** An order's status in a sentence: a delivery is sent out, not collected. */
const statusWord = o => (o.status === 'completed' && toHome(o) ? 'sent out' : STATUS_WORD[o.status]) || o.status
const PAID = { paid: 'paid', refunded: 'refunded', partially_refunded: 'part refunded', pending: 'paying', failed: 'payment failed' }

function orderLine(o, tz, cur) {
  const at = o.promised_at ? localParts(o.promised_at, tz).time : null
  const items = (o.items || []).map(i => (i.qty > 1 ? i.qty + ' x ' : '') + i.name).join(', ')
  return {
    order: numberOf(o),
    status: statusWord(o),
    ...(toHome(o) ? { delivery: o.delivery ? addressLine(o.delivery) || 'yes' : o.address || 'yes' } : {}),
    ...(o.delivery?.instructions ? { for_the_driver: o.delivery.instructions } : {}),
    ...(guestOf(o) ? { name: guestOf(o) } : {}),
    ...(at ? { time: at } : {}),
    ...(items ? { items } : {}),
    total: o.total_pence == null ? 'not shown' : pence(o.total_pence, cur),
    paid: isApp(o) ? o.payment_label : isGf(o) ? (o.paid_online ? 'paid online' : o.payment_label || 'pay on collection') : PAID[o.payment_status] || 'not paid',
    ...(isGf(o) ? { from: 'GloriaFood' + (o.imported ? ' (imported)' : '') } : {}),
    ...(isApp(o) ? { from: APPS[o.source], ...(o.counted ? {} : { not_counted: o.app_status || 'no status' }), ...(o.refunded_pence ? { refunded: pence(o.refunded_pence, cur) } : {}) } : {}),
    ...(o.notes ? { notes: o.notes } : {}),
    ...(o.allergy_note ? { allergies: o.allergy_note } : {}),
  }
}

/** One dish of an order as its page shows it: options, a meal deal's parts, its note, its price. */
function itemInFull(i, cur) {
  const options = list => list.map(x => x.label).join(', ')
  return {
    dish: (i.qty > 1 ? i.qty + ' x ' : '') + i.name,
    ...(i.options?.length ? { options: options(i.options) } : {}),
    ...(i.parts?.length ? { with: countParts(i.parts).map(({ part: p, count }) => (count > 1 ? count + ' x ' : '') + p.name + (p.options?.length ? ' (' + options(p.options) + ')' : '')) } : {}),
    ...(i.note ? { note: i.note } : {}),
    price: i.line_total_pence == null ? 'not shown' : pence(i.line_total_pence, cur),
  }
}

/** One order as its page shows it (the order's window on Online orders), in words. */
function orderInFull(o, venue, now = Date.now()) {
  const tz = venue.timezone, cur = o.currency || venue.currency
  const at = i => localParts(i, tz)
  const home = toHome(o)
  const due = dueWords(o, now)
  // GloriaFood's, Deliveroo's and Just Eat's orders: the amounts as they give them, in fields of their own.
  const other = isGf(o) || isApp(o)
  const owed = other ? 0 : stillDue(o)
  const promised = o.promised_at ? at(o.promised_at) : null
  const held = o.voucher_pence > 0 && ['pending_payment', 'expired'].includes(o.status)
  return {
    order: numberOf(o), venue: venue.name, status: statusOf(o)?.label ?? o.status,
    ...(isGf(o) ? { from: 'GloriaFood' + (o.imported ? ' (imported)' : ''), ...(o.is_test ? { test_order: 'a GloriaFood test order, not counted in Cash-up' } : {}) } : {}),
    ...(isApp(o) ? { from: APPS[o.source] + ', sent here after the day to look at only', ...(o.counted ? {} : { not_counted: 'not a sale: ' + (o.app_status || 'no status came with it') }) } : {}),
    how: (other && o.type_label) || (home ? 'delivery' : 'collection'), ...(o.table_number ? { table: o.table_number } : {}),
    ...(promised && isApp(o) ? { placed: longDate(promised.date) + ' at ' + promised.time } : promised ? { for: longDate(promised.date) + ' at ' + promised.time + (o.is_asap ? ' (as soon as possible)' : ''), ...(due ? { due: due.text } : {}) } : {}),
    ...(home && o.delivery ? {
      address: addressLine(o.delivery) || 'The address was erased',
      ...(o.delivery.area_name ? { area: o.delivery.area_name } : {}),
      ...(o.delivery.travel_mins && o.promised_at ? { leaves_about: at(new Date(new Date(o.promised_at).getTime() - o.delivery.travel_mins * 60_000)).time } : {}),
      ...(o.delivery.instructions ? { for_the_driver: o.delivery.instructions } : {}),
    } : home && o.address ? { address: o.address } : {}),
    name: guestOf(o), phone: o.guest_phone || null, email: o.guest_email || null,
    ...(o.allergy_note ? { allergies: o.allergy_note } : {}),
    ...(o.notes ? { notes: o.notes } : {}),
    items: (o.items || []).map(i => itemInFull(i, cur)),
    ...(o.subtotal_pence != null ? { subtotal: pence(o.subtotal_pence, cur) } : {}),
    ...(o.promotions?.length ? { discounts: o.promotions.map(p => p.name + (p.code ? ' (' + p.code + ')' : '') + ': -' + pence(p.discount_pence, cur)) } : {}),
    ...(o.charges?.length ? { charges: o.charges.map(c => (c.label || c.name) + ': ' + pence(c.amount_pence, cur)) } : {}),
    ...(other && o.discount_pence > 0 ? { discounts: '-' + pence(o.discount_pence, cur) } : {}),
    ...(other && o.delivery_fee_pence > 0 ? { delivery_fee: pence(o.delivery_fee_pence, cur) } : {}),
    ...(other && o.service_fee_pence > 0 ? { service_fee: pence(o.service_fee_pence, cur) } : {}),
    ...(o.tip_pence > 0 ? { tip: pence(o.tip_pence, cur) } : {}),
    total: o.total_pence == null ? 'not shown' : pence(o.total_pence, cur),
    payment: isApp(o) ? o.payment_label : isGf(o) ? (o.paid_online ? 'Paid online' : o.payment_label || 'Pay on collection')
      : [paymentWords(o), methodWords(o.payment_method, home)].filter(Boolean).join(', '),
    ...(o.voucher_pence > 0 ? { gift_voucher: pence(o.voucher_pence, cur) + (held ? (o.status === 'expired' ? ' held, then let go' : ' held until the order is paid') : ' paid by gift voucher') } : {}),
    ...(o.refunded_pence > 0 ? { refunded: pence(o.refunded_pence, cur) } : {}),
    ...(owed > 0 ? { still_to_take: pence(owed, cur) + (home ? ' by the driver' : ' at the counter') } : {}),
    ...(o.events?.length ? {
      // The day as well when it isn't the day it is for: an order can be placed days ahead.
      history: o.events.map(e => (promised && at(e.created_at).date !== promised.date ? shortDate(at(e.created_at).date) + ' ' : '') + at(e.created_at).time + ' ' + eventWords(e, cur, o) + (e.actor && e.actor !== 'system' ? ', by ' + e.actor : '')),
    } : {}),
  }
}

async function dayOrders(ctx, venue, date) {
  return callApi(ctx, 'GET', `/api/orders?venue_id=${venue.id}&date=${date}`)
}

/** The orders on a day's board that a person's words fit: by number ("12", "#12", "GF 3"), id or the guest's name. */
function ordersLike(board, text) {
  const raw = String(text).trim()
  const byId = board.orders.find(o => o.id === raw)
  if (byId) return [byId]
  // Deliveroo and Just Eat by the app's name: their numbers are their own.
  const words = s => s.toLowerCase().replace(/#/g, ' ').replace(/\s+/g, ' ').trim()
  const app = board.orders.filter(o => isApp(o) && words(numberOf(o)) === words(raw))
  if (app.length === 1) return app
  const gf = /^gf\s*#?\s*(\d+)$/i.exec(raw)
  const n = /^#?\s*(\d+)$/.exec(raw)
  if (gf || n) return board.orders.filter(o => (gf ? isGf(o) && String(o.order_number) === gf[1] : String(o.order_number) === n[1] && !isGf(o) && !isApp(o)))
  return board.orders.filter(o => (guestOf(o) || '').toLowerCase().includes(raw.toLowerCase()))
}

/**
 * The order named: { order, date }. With no day given it is today's. One like it in for a day to
 * come (New Year's Eve, ordered for early) is given to read, and only named (ask) before a change:
 * the numbers start again each day, and "12" may be yesterday's. Our own orders only: GloriaFood's
 * for a day to come aren't counted on the board (board.later).
 */
async function findOrder(ctx, venue, text, asked, { ask = false } = {}) {
  const date = asked || venueToday(venue), board = await dayOrders(ctx, venue, date), hits = ordersLike(board, text)
  if (hits.length === 1) return { order: hits[0], date }
  if (hits.length > 1) throw new ToolError('More than one order for "' + text + '": ' + hits.map(numberOf).join(', ') + '.', 409)
  if (!asked && board.later?.length) {
    const days = (await Promise.all(board.later.map(async d => ordersLike(await dayOrders(ctx, venue, d.date), text).map(order => ({ order, date: d.date }))))).flat()
    if (days.length === 1 && !ask) return days[0]
    if (days.length) throw new ToolError('No order ' + text + ' today. There is ' + days.map(d => numberOf(d.order) + (guestOf(d.order) ? ' (' + guestOf(d.order) + ')' : '') + ' for ' + longDate(d.date) + ' (date ' + d.date + ')').join(', and ') + ': is it ' + (days.length === 1 ? 'that one' : 'one of those') + '?', 409)
  }
  throw new ToolError('No order ' + text + ' on ' + longDate(date) + '. Orders that day: ' + (board.orders.map(numberOf).join(', ') || 'none') + '.', 404)
}

/**
 * A day's sales on another till (Loyverse, Square), from its stored receipts
 * (GET /api/integrations/venues/:id/day): till_day's answer for a venue that
 * sells on it, or beside our till's figures. Its own terms: net sales are
 * after refunds and discounts.
 */
function otherTillDay(venue, o) {
  const cur = o.currency || venue.currency
  const f = o.figures
  const synced = o.synced_to ? localParts(o.synced_to, venue.timezone).date + ' ' + localParts(o.synced_to, venue.timezone).time : null
  return {
    venue: venue.name, day: longDate(o.date),
    source: o.label + ' (stored sales' + (synced ? ', synced to ' + synced : '') + ')',
    ...(o.synced ? {} : { note: o.label + ' hasn\'t synced this day yet: nothing is stored for it.' }),
    sales: {
      gross: pence(f.gross_sales, cur), refunds: pence(f.refunds, cur), discounts: pence(f.discounts, cur),
      net: pence(f.net_sales, cur), tax: pence(f.taxes, cur), tips: pence(f.tips, cur),
      ...(f.surcharges ? { surcharges: pence(f.surcharges, cur) } : {}),
      receipts: f.receipts, ...(f.refund_receipts ? { refund_receipts: f.refund_receipts } : {}),
    },
    takings: o.payments.map(p => p.name + ': ' + pence(p.amount, cur)),
    takings_total: pence(f.total_collected, cur),
    top_items: o.items.slice(0, 10).map(i => i.name + ': ' + pence(i.amount, cur)),
  }
}

// ── update_online_order ─────────────────────────────────────

const CHECKS_SHOWN = 300   // the most checks till_checks lists

const ACTIONS = ['accept', 'preparing', 'ready', 'collected', 'sent_out', 'reject', 'cancel', 'retime', 'paid_cash', 'paid_card']
const TO = { accept: 'accepted', preparing: 'preparing', ready: 'ready', collected: 'completed', sent_out: 'completed', reject: 'rejected', cancel: 'cancelled' }
const ACTION_WORD = {
  accept: 'Accept', preparing: 'Mark preparing', ready: 'Mark ready', collected: 'Mark collected', sent_out: 'Mark sent out',
  reject: 'Turn down', cancel: 'Cancel', retime: 'Change the time', paid_cash: 'Paid in cash', paid_card: 'Paid by card at the counter',
}

// What an order can't be, in a refusal: "it can't be marked ready".
const ACTION_DONE = {
  accept: 'accepted', preparing: 'marked preparing', ready: 'marked ready', collected: 'marked collected', sent_out: 'marked sent out', reject: 'turned down', cancel: 'cancelled',
}
/** The last step by what the order is, whichever word was used: a delivery goes out, a collection is collected. */
const stepOf = (action, order) => (TO[action] === 'completed' ? (toHome(order) ? 'sent_out' : 'collected') : action)
const actionWord = (action, order) => (action === 'paid_card' && toHome(order) ? 'Paid by card to the driver' : ACTION_WORD[stepOf(action, order)])

async function orderPlan(ctx, input) {
  const venue = await venueFor(ctx, input.venue)
  const { order, date } = await findOrder(ctx, venue, input.order, input.date, { ask: true })
  const cur = venue.currency
  const lines = [
    venue.name + ', ' + numberOf(order) + (guestOf(order) ? ' (' + guestOf(order) + ')' : '') + ', ' + pence(order.total_pence, cur),
    ...(date === venueToday(venue) ? [] : ['For ' + longDate(date)]),
    ...(toHome(order) ? ['A delivery' + (order.delivery ? ' to ' + (addressLine(order.delivery) || 'an address that was erased') : order.address ? ' to ' + order.address : '')] : []),
  ]
  // warnings are the card's; still: what is as true once it is done.
  const warnings = [], still = []
  let call
  if (isApp(order)) throw new ToolError('This came from ' + APPS[order.source] + ' after the day: it can be looked at but not changed here.', 422)
  if (isGf(order)) {
    if (!['accept', 'preparing', 'ready', 'collected', 'sent_out'].includes(input.action)) {
      throw new ToolError('A GloriaFood order can only be moved on the board here (accept, preparing, ready, collected or sent out); anything else is done in GloriaFood.', 422)
    }
    if (order.imported) throw new ToolError('This GloriaFood order was imported from their export: it can be looked at but not moved.', 422)
    call = { path: `/api/orders/gloriafood/${order.id}/status`, body: { to: TO[input.action] } }
    still.push('GloriaFood isn\'t told: this only moves it on our board.')
  } else if (TO[input.action]) {
    const to = TO[input.action]
    const allowed = { pending_payment: ['cancelled'], placed: ['accepted', 'rejected', 'cancelled'], accepted: ['preparing', 'ready', 'cancelled'], preparing: ['ready', 'cancelled'], ready: ['completed', 'cancelled'] }[order.status] || []
    if (!allowed.includes(to)) throw new ToolError(numberOf(order) + ' is ' + statusWord(order) + ': it can\'t be ' + ACTION_DONE[stepOf(input.action, order)] + '.', 409)
    if ((to === 'rejected' || to === 'cancelled') && !input.reason) throw new ToolError('Give a reason: the guest is told.', 422)
    const paid = Number(order.paid_pence || 0) - Number(order.refunded_pence || 0)
    if ((to === 'rejected' || to === 'cancelled') && paid > 0) warnings.push(pence(paid, cur) + ' paid is refunded to the guest.')
    // The page asks for the money first; here it is a step of its own.
    const owed = to === 'completed' ? stillDue(order) : 0
    if (owed > 0) still.push(pence(owed, cur) + ' is still to take: ' + (toHome(order) ? 'say how the driver was paid when they are back.' : 'say how it was paid (cash or card), or it stays unpaid.'))
    if (to === 'accepted' && input.prep_minutes) lines.push('Ready in ' + input.prep_minutes + ' minutes')
    call = { path: `/api/orders/${order.id}/status`, body: { to, reason: input.reason ?? null, prep_minutes: input.prep_minutes ?? null } }
  } else if (input.action === 'retime') {
    if (!input.time) throw new ToolError('What time (HH:MM)?', 422)
    if (!OPEN.includes(order.status)) throw new ToolError('This order can no longer be retimed.', 409)
    const at = await zonedInstant(order.service_date || date, input.time, venue.timezone)
    lines.push('New time: ' + input.time)
    call = { path: `/api/orders/${order.id}/promised`, body: { promised_at: new Date(at).toISOString() } }
  } else {
    const due = Number(order.total_pence || 0) - Number(order.paid_pence || 0)
    if (due <= 0) throw new ToolError(numberOf(order) + ' is already paid.', 409)
    lines.push(pence(due, cur) + ' taken ' + (input.action === 'paid_cash' ? 'in cash' : 'by card') + (toHome(order) ? ' by the driver' : ' at the counter'))
    call = { path: `/api/orders/${order.id}/mark-paid`, body: { method: input.action === 'paid_cash' ? 'cash' : 'card_terminal' } }
  }
  if (input.reason) lines.push('Reason: ' + input.reason)
  return { venue, date, order, lines, warnings: [...warnings, ...still], still, call }
}

// ── sold out ────────────────────────────────────────────────

/** The venue's live dishes, grouped by name: [{ name, ids, menus, sold_out_until }]. */
async function venueDishes(ctx, venue) {
  return withTenant(ctx.tenantId, async tx => {
    const menus = await loadMenuVersions(tx, ctx.tenantId, { venueId: venue.id, publishedOnly: true })
    const rows = await soldOutRows(tx, ctx.tenantId, venue.id)
    const out = new Map(rows.map(r => [r.item_id, r.sold_out_until]))
    const byName = new Map()
    for (const m of menus) {
      for (const s of m.sections || []) {
        for (const i of s.items || []) {
          const key = String(i.name).trim().toLowerCase()
          if (!byName.has(key)) byName.set(key, { name: i.name, ids: [], menus: new Set(), sold: [], until: [] })
          const d = byName.get(key)
          d.ids.push(i.id); d.menus.add(m.name)
          if (out.has(i.id)) { d.sold.push(i.id); d.until.push(out.get(i.id)) }
        }
      }
    }
    return [...byName.values()].map(d => ({ ...d, menus: [...d.menus] }))
  })
}

/** A dish's sold-out state now, in words (the card's before line). */
const soldOutState = (d, venue) => (!d.sold.length ? 'on'
  : 'sold out ' + untilText(d.until, venue.timezone) + (d.sold.length < d.ids.length ? ' on some menus' : ''))

const pauseLine = paused => (paused ? 'Online orders paused' : 'Taking online orders')

/** A venue's online ordering pause as it is now (the card's before line, and Undo). */
async function pauseState(ctx, venue) {
  const [row] = await withTenant(ctx.tenantId, tx => tx`
    SELECT is_paused, pause_message FROM ordering_settings WHERE venue_id = ${venue.id} AND tenant_id = ${ctx.tenantId}
  `)
  return { is_paused: !!row?.is_paused, pause_message: row?.pause_message ?? null }
}

const untilText = (until, tz) => (until.some(u => u == null) ? 'until put back'
  : 'until ' + localParts(new Date(Math.max(...until.map(u => new Date(u).getTime()))), tz).time + ' (end of today)')

// What Pepper is told about this file's tools, gathered by tools/index.js:
// the place in the list (order, then the file name), the areas the tools
// belong to, and the file's lines in the system prompt (prompts.js).
export { orderTools as tools }
export const order = 60
export const sections = {
  orders: { label: 'Online orders and sold out dishes', modules: ['web_orders'] },
  till: { label: 'Till and kitchen reports', modules: ['pos_reports'] },
}
// The file's line(s) in the list of what Pepper can do.
export const promptLines = [
  'Online orders and the till: online_orders, online_order (one in full), update_online_order, refund_online_order, pause_online_orders, ' +
    'online_orders_report, sold_out / set_sold_out (till, online and signage screens), till_day (X / Z figures), ' +
    'till_checks, kitchen_report.',
]
// How to use them: a paragraph each, after the list.
export const promptNotes = [
  'Online orders and sold out: an order is its number that day ("order 12"). A delivery is sent out, never collected. Turning down or cancelling a paid ' +
    'order refunds the guest. set_sold_out marks a dish sold out on the tills, online ordering and signage screens at ' +
    'once.',
]

export const orderTools = [
  {
    name: 'online_orders',
    activity: 'Looked at the online orders',
    section: 'orders',
    title: 'Online orders',
    description:
      'A day\'s online orders at a venue (default today): number, status, name, collection or delivery time, the address of a delivery, ' +
      'dishes, total, paid or not, plus GloriaFood orders when they show on the board, whether online ordering is paused, and how many ' +
      'orders are in for days to come. Open orders first.',
    input: z.object({
      venue: VenueText,
      date: DateStr.optional(),
      only_open: z.boolean().default(false).describe('Only orders still to be made or collected'),
    }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'view')
      const venue = await venueFor(ctx, input.venue)
      const date = input.date || venueToday(venue)
      const board = await dayOrders(ctx, venue, date)
      const list = board.orders.filter(o => !input.only_open || OPEN.includes(o.status))
      const open = list.filter(o => OPEN.includes(o.status))
      const rest = list.filter(o => !open.includes(o))
      return {
        venue: venue.name, date, day: longDate(date),
        ordering: board.ordering.is_enabled === false ? 'switched off' : board.ordering.is_paused ? 'paused' + (board.ordering.pause_message ? ' (' + board.ordering.pause_message + ')' : '') : 'taking orders',
        open: open.map(o => orderLine(o, venue.timezone, venue.currency)),
        ...(input.only_open ? {} : { done: rest.map(o => orderLine(o, venue.timezone, venue.currency)) }),
        count: plural(list.length, 'order'),
        ...(board.later?.some(d => d.date !== date) ? { days_to_come: board.later.filter(d => d.date !== date).map(d => longDate(d.date) + ': ' + plural(d.orders, 'order') + (d.fresh ? ', ' + d.fresh + ' to accept' : '')) } : {}),
      }
    },
  },

  {
    name: 'online_order',
    activity: 'Opened the order',
    section: 'orders',
    title: 'One online order',
    description:
      'One online order in full, as its page shows it: each dish with the options picked, a meal deal\'s dishes and any note, the ' +
      'guest\'s name, phone and email, allergies, when it is for and when a delivery should leave, discounts, charges, tip, how it was ' +
      'paid, a gift voucher, what is still to take, refunds, and who did what when. The order is its number on the day ("12"), ' +
      '"GF 3" for GloriaFood, "Deliveroo 1234" or "Just Eat 1234", or the guest\'s name. A day\'s orders in a list are online_orders.',
    input: z.object({
      venue: VenueText,
      order: z.string().trim().min(1).max(100),
      date: DateStr.optional().describe('The day it is for (default today)'),
    }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'view')
      const venue = await venueFor(ctx, input.venue)
      const { order } = await findOrder(ctx, venue, input.order, input.date)
      // GloriaFood's, Deliveroo's and Just Eat's have no page of their own: the board's row is all there is.
      return orderInFull(isGf(order) || isApp(order) ? order : await callApi(ctx, 'GET', '/api/orders/' + order.id), venue)
    },
  },

  {
    name: 'update_online_order',
    class: 'consequential',
    preconditions: [
      'The order must be at a step the action fits; rejecting or cancelling needs a reason, which the guest is told.',
    ],
    section: 'orders',
    title: 'Move an online order',
    description:
      'Moves an online order on the board: accept (with prep_minutes), preparing, ready, collected (a delivery: sent_out, when it goes ' +
      'with the driver, and the guest is told it is on its way), reject or cancel (a reason is needed and the guest is told; a paid order ' +
      'is refunded), retime (a new time to collect or to be delivered), or record payment taken at the counter or by the driver ' +
      '(paid_cash, paid_card). The order is its number on the day ("12"), "GF 3" for GloriaFood, or the guest\'s name.',
    input: z.object({
      venue: VenueText,
      order: z.string().trim().min(1).max(100),
      date: DateStr.optional().describe('The order\'s day, default today'),
      action: z.enum(ACTIONS),
      prep_minutes: z.number().int().min(0).max(240).optional(),
      time: TimeStr.optional().describe('retime: the new time to collect it, or for it to arrive'),
      reason: z.string().trim().max(300).optional(),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      const p = await orderPlan(ctx, input)
      return {
        title: actionWord(input.action, p.order) + ' ' + numberOf(p.order) + '?',
        lines: p.lines,
        ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
        confirmLabel: actionWord(input.action, p.order),
        destructive: input.action === 'reject' || input.action === 'cancel',
        pin: { date: p.date, order: p.order.id },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      return audited(ctx, 'update_online_order', input, async () => {
        const p = await orderPlan(ctx, input)
        const res = await callApi(ctx, 'POST', p.call.path, { body: p.call.body })
        const o = res?.order || res
        return {
          order: numberOf(p.order),
          ...(p.date === venueToday(p.venue) ? {} : { for: longDate(p.date) }),
          status: o?.status ? statusWord({ ...p.order, status: o.status }) : null,
          ...(p.still.length ? { to_look_at: p.still } : {}),
          ...(res?.refund?.refunded_pence ? { refunded: pence(res.refund.refunded_pence, p.venue.currency) } : {}),
          ...(res?.refund?.error ? { refund_problem: res.refund.error } : {}),
          message: 'Done.',
        }
      })
    },
  },

  {
    name: 'refund_online_order',
    class: 'consequential',
    preconditions: [
      'Only a paid order can be refunded, and only up to what is left to refund.',
      'GloriaFood orders are refunded in GloriaFood.',
    ],
    section: 'orders',
    title: 'Refund an online order',
    description:
      'Gives money back on an online order: all that is left, or an amount. Online payments go back through the payment provider; ' +
      'counter payments are recorded as refunded at the counter.',
    input: z.object({
      venue: VenueText,
      order: z.string().trim().min(1).max(100),
      date: DateStr.optional(),
      amount: z.number().positive().max(100000).optional().describe('In pounds; leave out for everything left'),
      reason: z.string().trim().max(300).optional(),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      const p = await refundPlan(ctx, input)
      return {
        title: 'Refund ' + numberOf(p.order) + '?',
        lines: [p.venue.name + ', ' + numberOf(p.order) + (guestOf(p.order) ? ' (' + guestOf(p.order) + ')' : ''),
          'Refund ' + pence(p.amount, p.venue.currency) + ' of ' + pence(p.left, p.venue.currency) + ' paid',
          ...(input.reason ? ['Reason: ' + input.reason] : [])],
        warningTitle: 'Money goes back',
        warnings: ['This can\'t be undone.'],
        confirmLabel: 'Refund',
        destructive: true,
        // The amount on the card, not "what's left" at Confirm: if the order was
        // refunded in between, the run refuses instead of refunding a different sum.
        pin: { date: p.date, order: p.order.id, amount: p.amount / 100 },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      return audited(ctx, 'refund_online_order', input, async () => {
        const p = await refundPlan(ctx, input)
        const o = await callApi(ctx, 'POST', `/api/orders/${p.order.id}/refund`, { body: { amount_pence: p.amount, reason: input.reason ?? null } })
        return { order: numberOf(p.order), refunded_in_total: pence(o.refunded_pence, p.venue.currency), message: 'Refunded.' }
      })
    },
  },

  {
    name: 'pause_online_orders',
    class: 'reversible',
    section: 'orders',
    title: 'Pause online orders',
    description: 'Stops (paused true) or starts again (paused false) taking online orders at a venue, with an optional message for guests (left out, the message from last time stays; "" takes it off).',
    input: z.object({ venue: VenueText, paused: z.boolean(), message: z.string().trim().max(300).optional() }),
    confirm: true,
    // Undo: the pause and its message as they were.
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      const row = await callApi(ctx, 'POST', `/api/orders/pause/${undo.venue_id}`, { body: { paused: undo.paused, message: undo.message ?? null } })
      return { message: row.is_paused ? 'Online orders paused again.' : 'Taking online orders again.' }
    },
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      const venue = await venueFor(ctx, input.venue)
      const was = await pauseState(ctx, venue)
      return {
        title: input.paused ? 'Pause online orders?' : 'Take online orders again?',
        // With no new one the last message is still there, and guests are told it again.
        lines: [venue.name, ...(input.message ? ['Message for guests: ' + input.message]
          : input.paused ? [was.pause_message ? 'Message for guests, the one from last time: ' + was.pause_message : 'No message for guests'] : [])],
        before: [pauseLine(was.is_paused)],
        after:  [pauseLine(input.paused)],
        ...(was.is_paused === input.paused ? { warningTitle: 'Check', warnings: [input.paused ? 'Online orders are already paused.' : 'Online orders are already being taken.'] } : {}),
        confirmLabel: input.paused ? 'Pause' : 'Start again',
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      return audited(ctx, 'pause_online_orders', input, async () => {
        const venue = await venueFor(ctx, input.venue)
        const was = await pauseState(ctx, venue)
        const row = await callApi(ctx, 'POST', `/api/orders/pause/${venue.id}`, { body: { paused: input.paused, ...(input.message !== undefined ? { message: input.message || null } : {}) } })
        return {
          venue: venue.name, paused: row.is_paused, message: row.is_paused ? 'Online orders paused.' : 'Taking online orders again.',
          _undo: { venue_id: venue.id, paused: was.is_paused, message: was.pause_message },
        }
      })
    },
  },

  {
    name: 'online_orders_report',
    activity: 'Looked at the online orders report',
    section: 'orders',
    title: 'Online orders report',
    description: 'Online orders over dates: orders, sales, tips, discounts, VAT, refunds, average order, by day, by payment method, top dishes and promotions used.',
    input: z.object({ venue: VenueText, from: DateStr.optional().describe('Default today'), to: DateStr.optional() }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'view')
      const venue = await venueFor(ctx, input.venue)
      const from = input.from || venueToday(venue)
      const to = input.to || from
      if (to < from) throw new ToolError('The end date is before the start date.', 422)
      const r = await callApi(ctx, 'GET', `/api/orders/report?venue_id=${venue.id}&from=${from}&to=${to}`)
      const cur = venue.currency
      const t = r.totals
      return {
        venue: venue.name, from, to,
        totals: {
          orders: t.orders, sales: pence(t.total_pence, cur), average: pence(t.average_pence, cur),
          tips: pence(t.tip_pence, cur), discounts: pence(t.discount_pence, cur), vat: pence(t.vat_pence, cur),
          refunded: pence(t.refunded_pence, cur),
        },
        by_day: r.days.map(d => ({ day: shortDate(d.date), orders: d.orders, sales: pence(d.total_pence, cur) })),
        by_payment: r.by_method.map(m => ({ method: m.method, orders: m.orders, paid: pence(m.paid_pence, cur) })),
        top_dishes: r.top_items.map(i => i.qty + ' x ' + i.name),
        promotions: r.promotions.map(p => p.name + ': ' + plural(p.orders, 'order') + ', ' + pence(p.discount_pence, cur) + ' off'),
        statuses: Object.fromEntries(Object.entries(r.statuses).map(([k, v]) => [STATUS_WORD[k] || k, v])),
      }
    },
  },

  {
    name: 'sold_out',
    activity: 'Looked at what is sold out',
    section: 'orders',
    title: 'Sold out dishes',
    description: 'Which dishes are sold out at a venue right now (on the till, online ordering and signage screens), and until when.',
    input: z.object({ venue: VenueText }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'view')
      const venue = await venueFor(ctx, input.venue)
      const dishes = await venueDishes(ctx, venue)
      const sold = dishes.filter(d => d.sold.length)
      return {
        venue: venue.name,
        sold_out: sold.map(d => d.name + ' (' + untilText(d.until, venue.timezone) + ')'),
        ...(sold.length ? {} : { note: 'Nothing is sold out.' }),
      }
    },
  },

  {
    name: 'set_sold_out',
    class: 'reversible',
    preconditions: [
      'Each dish must be on a live (published) menu at the venue.',
    ],
    section: 'orders',
    title: 'Mark dishes sold out',
    description:
      'Marks dishes sold out at a venue (today: back on at midnight; until_back: until someone puts it back) or back on. ' +
      'Tills, online ordering, the orders board and signage screens all show it straight away. Dishes are named as on the menu.',
    input: z.object({
      venue: VenueText,
      dishes: z.array(z.string().trim().min(1).max(200)).min(1).max(50),
      sold_out: z.enum(['today', 'until_back', 'back_on']),
    }),
    confirm: true,
    // Undo: every dish back to how it was before, through the same route.
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      for (const i of undo.items) {
        await callApi(ctx, 'PUT', `/api/orders/availability/${undo.venue_id}/${i.id}`, { body: { sold_out: i.sold_out } })
      }
      return { message: 'Back as it was.' }
    },
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      const p = await soldOutPlan(ctx, input)
      const word = { today: 'Sold out today', until_back: 'Sold out until put back', back_on: 'Back on' }[input.sold_out]
      return {
        title: input.sold_out === 'back_on' ? 'Put these back on?' : 'Mark these sold out?',
        lines: [p.venue.name + ': ' + word, ...p.picked.map(d => d.name + (d.menus.length > 1 ? ' (' + d.menus.length + ' menus)' : ''))],
        before: p.picked.map(d => d.name + ': ' + soldOutState(d, p.venue)),
        after:  p.picked.map(d => d.name + ': ' + { today: 'sold out until the end of today', until_back: 'sold out until put back', back_on: 'on' }[input.sold_out]),
        ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
        confirmLabel: input.sold_out === 'back_on' ? 'Put back on' : 'Mark sold out',
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      return audited(ctx, 'set_sold_out', input, async () => {
        const p = await soldOutPlan(ctx, input)
        const mode = input.sold_out === 'back_on' ? false : input.sold_out === 'today' ? 'today' : 'indefinite'
        for (const d of p.picked) {
          for (const id of d.ids) {
            await callApi(ctx, 'PUT', `/api/orders/availability/${p.venue.id}/${id}`, { body: { sold_out: mode } })
          }
        }
        // Undo (step 4d): each dish back to how it was, per menu item.
        const was = p.picked.flatMap(d => d.ids.map(id => {
          const at = d.sold.indexOf(id)
          return { id, sold_out: at < 0 ? false : d.until[at] == null ? 'indefinite' : 'today' }
        }))
        return {
          venue: p.venue.name, dishes: p.picked.map(d => d.name), message: input.sold_out === 'back_on' ? 'Back on.' : 'Marked sold out.',
          _undo: { venue_id: p.venue.id, items: was },
        }
      })
    },
  },

  {
    name: 'till_day',
    activity: 'Looked at the till figures',
    section: 'till',
    title: 'Till day figures',
    description:
      'A trading day\'s till figures at a venue (default: the latest day; live X figures while it is open, else its Z report): ' +
      'sales, VAT by rate, covers, average check, takings by payment type, tips, refunds, voids, discounts, top dishes, ' +
      'revenue streams, order types, staff, open checks, cash expected and declared, and whether Cash-up was filled. ' +
      'A venue on another till (Loyverse, Square) gets that till\'s stored sales, with its source.',
    input: z.object({ venue: VenueText, date: DateStr.optional().describe('The business date; default the latest trading day') }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'pos_reports', 'view')
      const venue = await venueFor(ctx, input.venue)
      const days = await callApi(ctx, 'GET', `/api/pos/venues/${venue.id}/days?limit=120`)
      const date = input.date || days[0]?.business_date || null
      // Sales from another till (sales import phase 4): its stored receipts for the day.
      const other = await callApi(ctx, 'GET', `/api/integrations/venues/${venue.id}/day${date ? '?date=' + date : ''}`)
      const day = date ? days.find(d => d.business_date === date) : null
      if (!day && other.linked) return otherTillDay(venue, other)
      if (!days.length) throw new ToolError(venue.name + ' has no till trading days yet.', 404)
      if (!day) throw new ToolError('No trading day on ' + longDate(input.date) + '. Latest: ' + days.slice(0, 5).map(d => shortDate(d.business_date)).join(', ') + '.', 404)
      const r = await callApi(ctx, 'GET', `/api/pos/venues/${venue.id}/days/${day.id}`)
      const f = r.figures
      const cur = venue.currency
      const nm = (map, id) => (id ? r.names?.[map]?.[id] : null) || (id ? 'Unknown' : 'None')
      return {
        venue: venue.name, day: longDate(r.business_date),
        ...(other.linked ? { other_till: otherTillDay(venue, other) } : {}),
        state: r.live ? 'open (live X figures)' : 'closed (Z ' + r.z_number + ')',
        sales: {
          total: pence(f.sales.total, cur), net: pence(f.sales.net, cur), vat: pence(f.sales.vat_total, cur),
          discounts: pence(f.sales.discounts, cur), service_charge: pence(f.sales.service_charge, cur),
          checks: f.counts.closed || 0, covers: f.covers, average_check: pence(f.sales.average_check, cur),
        },
        vat_by_rate: f.vat.map(v => (v.item_vouchers ? 'item vouchers sold ' : '') + v.rate + '%: ' + pence(v.vat, cur) + ' on ' + pence(v.net, cur)),
        takings: f.tenders.map(t => t.label + ': ' + pence(t.amount, cur) + (t.tips ? ' + tips ' + pence(t.tips, cur) : '') + (t.refunds ? ', refunds ' + pence(t.refunds, cur) : '')),
        takings_total: pence(f.takings, cur),
        tips: pence(f.tips, cur),
        ...(f.refunds.count ? { refunds: plural(f.refunds.count, 'refund') + ', ' + pence(f.refunds.amount, cur) } : {}),
        ...(f.voids.count ? { voids: plural(f.voids.count, 'void') + ', ' + pence(f.voids.value, cur) } : {}),
        discounts: f.discounts.map(d => d.name + ': ' + pence(d.amount, cur) + ' (' + d.count + ')'),
        top_dishes: f.items.slice(0, 10).map(i => i.qty + ' x ' + i.name),
        revenue_streams: f.revenue_streams.map(s => nm('revenue_streams', s.id) + ': ' + pence(s.net, cur)),
        order_types: f.order_types.map(t => nm('order_types', t.id) + ': ' + plural(t.checks, 'check') + ', ' + pence(t.net, cur)),
        net_note: 'Revenue streams and order types are net, as on the Z: after discounts, without VAT or charges. They add up to sales.net, not sales.total.',
        staff: f.staff.filter(s => s.checks || s.tips).map(s => nm('staff', s.id) + ': ' + plural(s.checks, 'check') + ', ' + pence(s.total, cur) + (s.tips ? ', tips ' + pence(s.tips, cur) : '')),
        ...(f.open_checks.length ? { open_checks: f.open_checks.map(c => (c.order_no != null ? 'order ' + c.order_no : 'check ' + c.number) + ' ' + pence(c.balance, cur) + ' to pay') } : {}),
        cash_expected: pence(f.cash_expected, cur),
        ...(r.declared_cash != null ? { cash_declared: pence(r.declared_cash, cur) } : {}),
        cash_recon: r.recon_filled_at ? 'filled' : r.recon_error ? 'not filled: ' + r.recon_error : !r.live ? 'not filled' : r.recon_auto_fill ? 'fills when the day is closed' : 'not filled by itself: Till to cash-up has the automatic fill switched off, so it is filled from the day\'s page',
      }
    },
  },

  {
    name: 'till_checks',
    activity: 'Looked at the till checks',
    section: 'till',
    title: 'Till checks',
    description: 'A trading day\'s till checks (default the latest day): number, table or name, server, order type, status, total, paid, tips.',
    input: z.object({
      venue: VenueText,
      date: DateStr.optional(),
      status: z.enum(['open', 'closed', 'void', 'merged']).optional(),
    }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'pos_reports', 'view')
      const venue = await venueFor(ctx, input.venue)
      const days = await callApi(ctx, 'GET', `/api/pos/venues/${venue.id}/days?limit=120`)
      const day = input.date ? days.find(d => d.business_date === input.date) : days[0]
      if (!day) throw new ToolError(input.date ? 'No trading day on ' + longDate(input.date) + '.' : venue.name + ' has no till trading days yet.', 404)
      const checks = await callApi(ctx, 'GET', `/api/pos/venues/${venue.id}/checks?day_id=${day.id}${input.status ? '&status=' + input.status : ''}&limit=${CHECKS_SHOWN + 1}`)
      const cur = venue.currency
      return {
        venue: venue.name, day: longDate(day.business_date),
        checks: checks.slice(0, CHECKS_SHOWN).map(c => ({
          number: numberText(c) + (c.order_no ? ' (order ' + c.order_no + ')' : ''),
          ...(c.table_label ? { table: c.table_label } : {}), ...(c.tab_name ? { name: c.tab_name } : {}),
          ...(c.server_name ? { server: c.server_name } : {}), ...(c.order_type_name ? { type: c.order_type_name } : {}),
          status: c.status, total: pence(c.total, cur), paid: pence(c.paid, cur),
          ...(Number(c.tips) ? { tips: pence(c.tips, cur) } : {}), ...(Number(c.refunded) ? { refunded: pence(c.refunded, cur) } : {}),
          opened: c.opened_at ? localParts(c.opened_at, venue.timezone).time : null,
        })),
        ...(checks.length <= CHECKS_SHOWN ? { count: plural(checks.length, 'check') } : {
          count: input.status ? 'more than ' + CHECKS_SHOWN : plural(day.checks, 'check'),
          note: 'Only the latest ' + CHECKS_SHOWN + ' are listed: the earlier ones are on the Till reports page.',
        }),
      }
    },
  },

  {
    name: 'kitchen_report',
    activity: 'Looked at kitchen speed',
    section: 'till',
    title: 'Kitchen speed report',
    description: 'Kitchen screen speed of service over dates (default today): per station tickets, average / median / slowest times, on time and late, by hour, remakes with their reasons, and the kitchen flow timers (time between two points of the flow, per dish or ticket, against a target).',
    input: z.object({ venue: VenueText, from: DateStr.optional(), to: DateStr.optional() }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'pos_reports', 'view')
      const venue = await venueFor(ctx, input.venue)
      const from = input.from || venueToday(venue)
      const to = input.to || from
      const r = await callApi(ctx, 'GET', `/api/pos/venues/${venue.id}/kitchen-report?from=${from}&to=${to}`)
      const mins = s => (s == null ? null : Math.round(s / 6) / 10 + ' min')
      const nameOf = new Map(r.stations.map(s => [s.station_id, s.name]))
      return {
        venue: venue.name, from, to,
        stations: r.stations.map(s => ({
          station: s.name, tickets: s.tickets, average: mins(s.avg_secs), median: mins(s.median_secs), slowest: mins(s.max_secs),
          on_time: s.tickets ? Math.round(s.on_time * 100 / s.tickets) + '%' : null, late: s.late, target: s.target_mins + ' min',
        })),
        busiest_hours: [...r.hours].sort((a, b) => b.tickets - a.tickets).slice(0, 5)
          .map(h => String(h.hour).padStart(2, '0') + ':00 ' + (nameOf.get(h.station_id) || 'station') + ': ' + plural(h.tickets, 'ticket') + ', ' + mins(h.avg_secs) + ' average'),
        remakes: r.remakes.slice(0, 30).map(m => m.item_name + ' at ' + m.station + (m.reason ? ' (' + m.reason + ')' : '')),
        // Flow timers (migration 265): drawn on a kitchen flow, worked out from the kitchen orders.
        ...((r.timers || []).length ? {
          timers: r.timers.map(t => ({
            timer: t.name, flow: t.flow_name + (t.flow_in_use ? ' (in use)' : ''),
            from: t.from_name === 'Orders in' ? 'order sent' : (t.from_when === 'done' ? t.from_name + ' done' : 'reaches ' + t.from_name),
            to: (t.to_name || 'a removed box') + ' tapped done', per: t.per,
            ...(t.missing ? { note: 'this venue has no station for one of its boxes' } : {
              counted: t.count, average: mins(t.avg_secs), median: mins(t.median_secs), slowest: mins(t.max_secs),
              on_time: t.on_time_pct == null ? null : t.on_time_pct + '%', target: t.target_mins + ' min',
            }),
          })),
        } : {}),
        ...(r.stations.length ? {} : { note: 'No kitchen screen tickets in these dates.' }),
      }
    },
  },
]

async function refundPlan(ctx, input) {
  const venue = await venueFor(ctx, input.venue)
  const { order, date } = await findOrder(ctx, venue, input.order, input.date, { ask: true })
  if (isApp(order)) throw new ToolError(APPS[order.source] + ' orders are refunded on ' + APPS[order.source] + '.', 422)
  if (isGf(order)) throw new ToolError('GloriaFood orders are refunded in GloriaFood.', 422)
  const left = Number(order.paid_pence || 0) - Number(order.refunded_pence || 0)
  if (left <= 0) throw new ToolError(numberOf(order) + ' has nothing left to refund.', 409)
  const amount = input.amount != null ? Math.round(input.amount * 100) : left
  if (amount > left) throw new ToolError('Only ' + pence(left, venue.currency) + ' can be refunded.', 422)
  return { venue, date, order, left, amount }
}

async function soldOutPlan(ctx, input) {
  const venue = await venueFor(ctx, input.venue)
  const dishes = await venueDishes(ctx, venue)
  const picked = input.dishes.map(n => pickByName(dishes, n, d => d.name, 'dish on ' + venue.name + '\'s live menus', 'No published menus at this venue.'))
  if (new Set(picked.map(d => d.name)).size !== picked.length) throw new ToolError('A dish is named twice.', 422)
  const warnings = []
  for (const d of picked) {
    if (input.sold_out === 'back_on' && !d.sold.length) warnings.push(d.name + ' isn\'t sold out.')
    if (input.sold_out !== 'back_on' && d.sold.length === d.ids.length) warnings.push(d.name + ' is already sold out (' + untilText(d.until, venue.timezone) + ').')
  }
  return { venue, picked, warnings }
}
