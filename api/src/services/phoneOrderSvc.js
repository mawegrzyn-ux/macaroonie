// src/services/phoneOrderSvc.js
//
// Phone orders (docs/TEXT_MESSAGES.md 5; migration 445): staff take an order at
// the till while the guest is on the phone, the guest pays through a link sent by
// text, and only then it goes to the kitchen. It is an online order of the channel
// 'phone': prices, times, delivery areas, payment, refunds and the kitchen are
// orderSvc.js's.
//
// At the till (routes/phoneOrders.js, a linked till only):
//   phoneMenu(), phoneSlots(), phoneQuote(), phoneAddresses()   what staff pick from
//   placePhoneOrder(), resendLink(), cancelPhoneOrder(), phoneOrders()
// The guest's page (/manage/order/<the text's token>):
//   payPage(), startPaying(), confirmPaying()
// For the text itself (textSvc.js): stillRight()

import { withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import {
  loadSettings, loadOrderingMenu, publicItem, computeSlots, orderingDates, itemOffAt, createOrder, startPayment, applyPaymentResult,
  changeStatus, collectsFrom, deliversTo, orderGateways, PAID_MEANWHILE, specialDay, dayWindows, localParts, loadPrivacy,
} from './orderSvc.js'
import { priceQuote, resolveVenue } from '../routes/orderApi.js'
import { getGateway, paymentContext } from './paymentGateways/index.js'
import { loadTillStaff } from './posSvc.js'
import { soldOutItemIds } from './soldOut.js'
import { canFind, findAddresses } from './addressLookup.js'
import { queueText, wake, textsReady } from './textSvc.js'
import { newOrderLink, orderOfLink } from './textLinks.js'
import { guestManageOrigin } from './guestEmails.js'
import { guestPageLook } from './guestBookingSvc.js'
import { loadBusinessNames } from './businessNamesSvc.js'
import { permissionProblem } from '../../../shared/pos/permissions.js'
import { areaMinimum, checkPostcode } from '../../../shared/delivery.js'
import { ukMobile } from '../../../shared/phone.js'

export const NOT_MOBILE = 'Type a UK mobile number, like 07700 900123: the link goes there by text.'
const pounds = p => '\u00a3' + ((Number(p) || 0) / 100).toFixed(2)
const clock = (at, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(at))

async function venueOf(device) {
  const venue = await resolveVenue(device.venue_id)
  if (!venue) throw httpError(404, 'Venue not found')
  return venue
}

/** Whether the tills of a venue show Phone orders (their config). */
export async function takesPhoneOrders(tx, venueId) {
  const [s] = await tx`SELECT phone_orders FROM ordering_settings WHERE venue_id = ${venueId}`
  return !!s?.phone_orders
}

/** What still stops phone orders here, in words for staff; null when nothing does. */
async function problemOf(tx, venue, settings) {
  if (!settings.phone_orders) return 'Phone orders are switched off here. They are under Online ordering setup.'
  if (!(await textsReady(tx, venue.tenant_id))) return 'No texting account is connected, so the link can\'t be sent. Set it up on Texts.'
  if (!orderGateways(settings, { venue, ...(await paymentContext(venue)) }).some(g => g.online)) return 'No card payments are set up for online orders here. See Online ordering setup, Payment.'
  if (!settings.menu_ids?.length) return 'No menu is on the website here, and phone orders use that menu.'
  return null
}

// ── What staff pick from ─────────────────────────────────────

/** The online menu with its times and areas, or { problem }. */
export async function phoneMenu(device) {
  const venue = await venueOf(device)
  return withTenant(venue.tenant_id, async tx => {
    const settings = await loadSettings(tx, venue.id)
    const problem = await problemOf(tx, venue, settings)
    if (problem) return { problem }
    const dates = orderingDates(venue, settings)
    const menu = await loadOrderingMenu(tx, venue, settings, { dates, now: new Date() })
    const areas = deliversTo(settings)
    return {
      menus: menu.menus.map(m => ({ id: m.id, name: m.name, on_now: m.on_now, schedule: m.schedule, sections: m.sections.map(s => ({ id: s.id, title: s.title, items: s.items.map(publicItem) })) })),
      parts: Object.fromEntries(Object.entries(menu.partsById).filter(([id]) => menu.comboPartIds.has(id)).map(([id, it]) => [id, publicItem(it)])),
      section_items: menu.sectionItems,
      timezone: venue.timezone, today: localParts(new Date(), venue.timezone).date,
      dates: dates.map(date => ({ date, name: specialDay(settings, date)?.name || '' })).filter(d => dayWindows(settings, d.date).length),
      collection: collectsFrom(settings), delivery: areas.length > 0, find_address: areas.length > 0 && await canFind(tx, venue.tenant_id),
      pay_mins: settings.phone_pay_mins,
    }
  })
}

export async function phoneSlots(device, { date, how, items, replaces = null }) {
  const venue = await venueOf(device)
  return withTenant(venue.tenant_id, async tx => {
    const settings = await loadSettings(tx, venue.id)
    const { itemMenus } = await loadOrderingMenu(tx, venue, settings, { fulfilment: how })
    const dow = new Date(date + 'T00:00:00Z').getUTCDay()
    const isOn = items.length ? minutes => !itemOffAt(items.filter(id => itemMenus[id]), itemMenus, settings, { date, dow, minutes }) : null
    const day = await computeSlots(tx, { venue, settings, date, isOn, fulfilment: how, exceptOrder: replaces })
    return { asap: day.asap, slots: day.slots.filter(s => s.available).map(({ time, at }) => ({ time, at })) }
  })
}

export async function phoneQuote(device, body) {
  const venue = await venueOf(device)
  const settings = await withTenant(venue.tenant_id, tx => loadSettings(tx, venue.id))
  const q = await priceQuote(venue, settings, body)
  return {
    lines: q.lines.filter(l => !l.flow).map(l => ({ line_total_pence: l.line_total_pence })), errors: q.errors.map(e => ({ index: e.index ?? null, error: e.error })),
    added: q.lines.filter(l => l.flow).map(l => ({ name: l.name, qty: l.qty, pence: l.line_total_pence })),
    charges: (q.charges || []).map(c => ({ name: c.label || c.name, pence: c.amount_pence })), discount_pence: q.discount_pence, total_pence: q.total_pence,
    short_pence: Math.max(0, q.min_order_pence - q.own_subtotal_pence), min_order_pence: q.min_order_pence, delivery: q.delivery ?? null,
  }
}

/** Find my address, for staff: on the group's own limit for the day, not a visitor's. */
export async function phoneAddresses(device, postcode) {
  const venue = await venueOf(device)
  const where = checkPostcode(await withTenant(venue.tenant_id, async tx => deliversTo(await loadSettings(tx, venue.id))), postcode)
  if (!where.ok) throw httpError(422, where.error)
  return findAddresses(venue, where.postcode, { staff: true })
}

// ── Taking one ───────────────────────────────────────────────

/** The person at the till, when they may (themselves or with an approver's PIN). */
async function mayTake(device, { staff_id, approved_by }) {
  const staff = await withTenant(device.tenant_id, tx => loadTillStaff(tx, device.tenant_id, device.venue_id, { signIn: true }))
  const problem = permissionProblem(Object.fromEntries(staff.map(s => [s.id, s])), { staff_id, approved_by: approved_by || null }, 'phone_orders')
  if (problem) throw httpError(403, problem)
  return staff.find(s => s.id === staff_id).name
}

const waitingOnly = async (tx, device, id) => {
  const [o] = await tx`SELECT *, service_date::text AS service_date FROM orders WHERE id = ${id} AND tenant_id = ${device.tenant_id} AND venue_id = ${device.venue_id} AND channel = 'phone'`
  if (!o) throw httpError(404, 'Order not found')
  return o
}

/** The text with a new link; every link of the order goes on working. */
async function textLink(venue, order) {
  const row = await withTenant(venue.tenant_id, async tx => {
    const [site] = await tx`SELECT subdomain_slug, custom_domain, custom_domain_verified FROM tenant_site WHERE tenant_id = ${venue.tenant_id} LIMIT 1`
    const [{ n }] = await tx`SELECT count(*)::int AS n FROM text_messages WHERE order_id = ${order.id} AND tenant_id = ${venue.tenant_id}`
    const link = guestManageOrigin(site) + '/manage/' + await newOrderLink(tx, order)
    const text = await queueText(tx, {
      tenantId: venue.tenant_id, venueId: venue.id, kind: 'order_pay', onceKey: 'order_pay:' + order.id + ':' + n, to: order.guest_phone, orderId: order.id, link,
      values: { venue: venue.name, total: pounds(order.total_pence), time: clock(order.pay_by, venue.timezone) },
    })
    // Nothing leaves a practice group: the till shows the link, to try the page with.
    if (!text && (await tx`SELECT 1 FROM text_messages WHERE venue_id = ${venue.id} AND tenant_id = ${venue.tenant_id} AND once_key = ${'order_pay:' + order.id + ':' + n}`).length) return {}
    return text && { ...text, practice_link: text.provider === 'practice' ? link : null }
  })
  if (!row) throw httpError(422, 'The text can\'t be sent: check the number, and that texts are switched on.')
  wake(row)
  return { practice_link: row.practice_link ?? null }
}

const sameKey = async (tx, venue, key) => (await tx`
  SELECT o.*, EXISTS (SELECT 1 FROM text_messages m WHERE m.order_id = o.id AND m.tenant_id = o.tenant_id) AS texted
    FROM orders o WHERE o.venue_id = ${venue.id} AND o.tenant_id = ${venue.tenant_id} AND o.channel = 'phone' AND o.consent->'phone'->>'key' = ${key}`)[0]
/** The same order sent again: its text goes now if the first try stopped before it. */
async function again(venue, order) {
  if (order.texted || order.status !== 'pending_payment') return { id: order.id, practice_link: null }
  return { id: order.id, ...(await textLink(venue, order)) }
}

/** body: PhoneOrderBody (routes/phoneOrders.js). `key` is the till's own: sent again after no answer, it is the same order. */
export async function placePhoneOrder(device, body) {
  const by = await mayTake(device, body)
  const venue = await venueOf(device)
  if (!ukMobile(body.phone)) throw httpError(422, NOT_MOBILE, { code: 'phone' })
  const [problem, before, old] = await withTenant(venue.tenant_id, async tx => {
    const s = await loadSettings(tx, venue.id)
    return [await problemOf(tx, venue, s), await sameKey(tx, venue, body.key), body.replaces ? await waitingOnly(tx, device, body.replaces) : null]
  })
  if (before) return again(venue, before)
  if (problem) throw httpError(422, problem)
  let order
  try { ({ order } = await createOrder({
    venue, phone: { by, key: body.key, replaces: old?.id ?? null },
    body: {
      lines: body.lines, fulfilment: body.fulfilment, when: body.when, delivery: body.delivery, notes: body.notes, allergy_note: body.allergy_note,
      customer: { name: body.name, phone: body.phone, email: null }, flows_off: [], flows_asked: [],
    },
  })) } catch (err) {
    // The same tap twice at once: the other one made it (orders_phone_key).
    const twin = err.code === '23505' && await withTenant(venue.tenant_id, tx => sameKey(tx, venue, body.key))
    if (!twin) throw err
    return again(venue, twin)
  }
  if (old?.status === 'pending_payment') {
    // Paid while it was being changed: that one stands, and the new one goes.
    const gone = await changeStatus(venue.tenant_id, old.id, 'cancelled', { actor: by, reason: 'Changed: a new order took its place', only: 'pending_payment' }).then(() => true, () => false)
    if (!gone) {
      await changeStatus(venue.tenant_id, order.id, 'cancelled', { actor: by, reason: 'The order it was to replace was paid', only: 'pending_payment' }).catch(() => {})
      await withTenant(venue.tenant_id, tx => tx`UPDATE orders SET replaces_id = NULL WHERE id = ${order.id} AND tenant_id = ${venue.tenant_id}`)
      throw httpError(409, PAID_MEANWHILE, { code: 'paid' })
    }
  }
  return { id: order.id, ...(await textLink(venue, order)) }
}

export async function resendLink(device, id, who) {
  await mayTake(device, who)
  const venue = await venueOf(device)
  const order = await withTenant(venue.tenant_id, tx => waitingOnly(tx, device, id))
  if (order.status !== 'pending_payment' || new Date(order.pay_by) <= new Date()) throw httpError(409, 'That order isn\'t waiting for payment any more.')
  return textLink(venue, order)
}

export async function cancelPhoneOrder(device, id, who) {
  const by = await mayTake(device, who)
  await withTenant(device.tenant_id, tx => waitingOnly(tx, device, id))
  await changeStatus(device.tenant_id, id, 'cancelled', { actor: by, reason: 'Cancelled at the till', only: 'pending_payment' })
}

/** Today's, newest first: waiting, paid and run out. One changed into another isn't listed. */
export async function phoneOrders(device) {
  const rows = await withTenant(device.tenant_id, tx => tx`
    SELECT o.id, o.order_number, o.status, o.fulfilment, o.is_asap, o.requested_for, o.promised_at, o.placed_at, o.pay_by, o.created_at, o.guest_name, o.guest_phone, o.total_pence,
           o.payment_status, o.paid_pence, o.refunded_pence, o.delivery, o.notes, o.allergy_note, o.basket, o.taken_by, t.status AS text_status, t.reason AS text_reason
      FROM orders o
      LEFT JOIN LATERAL (SELECT m.status, m.reason FROM text_messages m WHERE m.order_id = o.id AND m.tenant_id = o.tenant_id ORDER BY m.created_at DESC, m.id LIMIT 1) t ON true
     WHERE o.tenant_id = ${device.tenant_id} AND o.venue_id = ${device.venue_id} AND o.channel = 'phone'
       AND (o.created_at > now() - interval '12 hours' OR o.status = 'pending_payment')
       AND NOT EXISTS (SELECT 1 FROM orders n WHERE n.replaces_id = o.id AND n.tenant_id = o.tenant_id AND n.venue_id = o.venue_id)
     ORDER BY (o.status = 'pending_payment') DESC, o.created_at DESC, o.id LIMIT 60`)
  const now = Date.now()
  return rows.map(o => ({
    ...o, state: o.status === 'pending_payment' ? (new Date(o.pay_by).getTime() > now ? 'waiting' : 'over')
      : o.status === 'expired' ? 'over' : ['cancelled', 'rejected'].includes(o.status) ? 'cancelled' : 'paid',
  }))
}

/** A text about to go: still waiting to be paid. */
export async function stillRight(tx, row) {
  const [o] = await tx`SELECT status, pay_by FROM orders WHERE id = ${row.order_id} AND tenant_id = ${row.tenant_id}`
  return o?.status === 'pending_payment' && new Date(o.pay_by) > new Date() ? null : 'order_closed'
}

// ── The guest's page ─────────────────────────────────────────

async function byToken(token) {
  const at = await orderOfLink(token)
  if (!at) return null
  const { order, items, promotions } = await withTenant(at.tenant_id, async tx => ({
    order: (await tx`SELECT *, service_date::text AS service_date FROM orders WHERE id = ${at.id} AND tenant_id = ${at.tenant_id}`)[0],
    items: await tx`SELECT name, options, parts, qty, line_total_pence, menu_item_id, note FROM order_items WHERE order_id = ${at.id} AND tenant_id = ${at.tenant_id} ORDER BY sort_order`,
    promotions: await tx`SELECT name, discount_pence FROM order_promotions WHERE order_id = ${at.id} AND tenant_id = ${at.tenant_id} ORDER BY created_at, name`,
  }))
  const venue = await resolveVenue(order.venue_id)
  return venue ? { order, items, promotions, venue } : null
}

/** Why it can't be paid: { state, message }, or null when it can. */
function closedWords({ order, venue }) {
  const ring = venue.phone ? ' Please ring us on ' + venue.phone + '.' : ' Please ring us.'
  if (['expired', 'cancelled', 'rejected'].includes(order.status)) {
    // Paid in time, and cancelled by the restaurant since.
    if (order.placed_at && order.paid_pence > 0) {
      return { state: 'refunded', message: 'We are sorry: we had to cancel this order' + (order.cancel_reason ? ' (' + order.cancel_reason + ')' : '') + (order.refunded_pence >= order.paid_pence ? '. Your money is on its way back to your card. It can take a few days to show.' : '. We are giving your money back.') + ring }
    }
    if (order.paid_pence > 0 && order.refunded_pence >= order.paid_pence) return { state: 'refunded', message: 'This order was closed when your payment came in, so your money is on its way back to your card. It can take a few days to show.' + ring }
    if (order.paid_pence > 0) return { state: 'refunding', message: 'This order is closed. We are giving your money back.' + ring }
    return order.status === 'expired' ? { state: 'over', message: 'The time to pay for this order has run out, and nothing was taken.' + ring } : { state: 'cancelled', message: 'This order was cancelled, and nothing was taken.' + ring }
  }
  if (order.status !== 'pending_payment') return { state: 'paid', message: null }
  if (new Date(order.pay_by) <= new Date()) return { state: 'over', message: 'The time to pay for this order has run out, and nothing was taken.' + ring }
  return null
}

export async function payPage(token) {
  const found = await byToken(token)
  if (!found) return null
  const { venue } = found
  const extra = await withTenant(venue.tenant_id, async tx => ({
    names: await loadBusinessNames(tx, venue.tenant_id, { venueId: venue.id }), look: await guestPageLook(tx, venue.tenant_id, venue.id),
    privacy: await loadPrivacy(tx, venue.tenant_id), settings: await loadSettings(tx, venue.id),
  }))
  return { ...found, ...extra, closed: closedWords(found) }
}

/** The card form's start: looked at once more before anything is charged. */
export async function startPaying(token) {
  const found = await byToken(token)
  if (!found) throw httpError(404, 'This link isn\'t valid.')
  const { order, items, venue } = found
  const closed = closedWords(found)
  if (closed) return { status: closed.state, message: closed.message }
  const [settings, soldOut] = await withTenant(venue.tenant_id, async tx => [await loadSettings(tx, venue.id), new Set(await soldOutItemIds(tx, venue.tenant_id, venue.id))])
  const ring = venue.phone ? ' Please ring us on ' + venue.phone + ' to change it.' : ' Please ring us to change it.'
  const gone = items.find(i => soldOut.has(i.menu_item_id) || (i.parts || []).some(p => soldOut.has(p.item_id)))
  if (gone) throw httpError(409, gone.name + ' has sold out since you ordered, so we haven\'t taken any money.' + ring, { code: 'sold_out' })
  // Asked for as soon as possible, and closed by now. A chosen time was held for it.
  if (order.is_asap) {
    const now = localParts(new Date(), venue.timezone)
    const last = dayWindows(settings, order.service_date).at(-1)
    if (now.date !== order.service_date || (last && now.time > last.close)) throw httpError(409, 'We have closed for the day, so we haven\'t taken any money.', { code: 'closed' })
  }
  const gateway = getGateway(order.payment_method)
  if (!gateway) throw httpError(422, 'Paying online isn\'t possible right now.' + ring)
  const started = await startPayment(venue, order, settings, gateway)
  if (!started.client) {
    const now = closedWords(await byToken(token))
    return { status: now?.state ?? 'over', message: now?.message ?? null }
  }
  return { status: 'pay', payment: started.client }
}

export async function confirmPaying(token, { payment_id, ...rest }) {
  const found = await byToken(token)
  if (!found) throw httpError(404, 'This link isn\'t valid.')
  const { order } = found
  const [payment] = await withTenant(order.tenant_id, tx => tx`SELECT * FROM order_payments WHERE id = ${payment_id} AND order_id = ${order.id} AND tenant_id = ${order.tenant_id}`)
  const gateway = payment && getGateway(payment.gateway)
  if (!gateway?.confirmFromClient) throw httpError(404, 'Payment not found')
  const result = await gateway.confirmFromClient({ payment, body: rest })
  await applyPaymentResult(order.tenant_id, payment.id, result)
  if (result.status === 'failed') return { status: 'failed', message: 'The payment didn\'t go through. Please try again.' }
  const closed = closedWords(await byToken(token))
  return closed ? { status: closed.state, message: closed.message } : { status: 'checking' }
}
