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
//   changePage(), changeMenu(), changeSlots(), changeByGuest()   the guest changes it before paying
// For the text itself (textSvc.js): stillRight()

import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import {
  loadSettings, loadOrderingMenu, publicItem, computeSlots, orderingDates, itemOffAt, createOrder, startPayment, applyPaymentResult,
  addEvent, changeStatus, collectsFrom, deliversTo, orderGateways, PAID_MEANWHILE, specialDay, dayWindows, localParts, loadPrivacy,
} from './orderSvc.js'
import { orderingPage, priceQuote, resolveVenue } from '../routes/orderApi.js'
import { getGateway, paymentContext } from './paymentGateways/index.js'
import { loadTillStaff } from './posSvc.js'
import { soldOutItemIds } from './soldOut.js'
import { canFind, findAddresses } from './addressLookup.js'
import { queueText, wake, textsReady, venueTexts } from './textSvc.js'
import { newOrderLink, orderOfLink } from './textLinks.js'
import { guestManageOrigin } from './guestEmails.js'
import { guestPageLook } from './guestBookingSvc.js'
import { loadBusinessNames } from './businessNamesSvc.js'
import { permissionProblem } from '../../../shared/pos/permissions.js'
import { areaMinimum, checkPostcode } from '../../../shared/delivery.js'
import { ukMobile } from '../../../shared/phone.js'
import { MOST_PARTS, fillWords, measure, nameForText } from '../../../shared/texts.js'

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

export const phoneSlots = async (device, q) => slotsOf(await venueOf(device), q)

function slotsOf(venue, { date, how, items, replaces = null }) {
  return withTenant(venue.tenant_id, async tx => {
    const settings = await loadSettings(tx, venue.id)
    const { itemMenus } = await loadOrderingMenu(tx, venue, settings, { fulfilment: how })
    const dow = new Date(date + 'T00:00:00Z').getUTCDay()
    const isOn = items.length ? minutes => !itemOffAt(items.filter(id => itemMenus[id]), itemMenus, settings, { date, dow, minutes }) : null
    const day = await computeSlots(tx, { venue, settings, date, isOn, fulfilment: how, exceptOrder: replaces })
    return { is_open: day.is_open, off_menu: day.off_menu, asap: day.asap, slots: day.slots.filter(s => s.available).map(({ time, at }) => ({ time, at })) }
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
    const values = { venue: venue.name, name: nameForText(order.guest_name), total: pounds(order.total_pence), time: clock(order.pay_by, venue.timezone) }
    // The venue's words; the standard ones if these come out too long to send, as the guest must get the link.
    const own = (await venueTexts(tx, venue.tenant_id, venue.id)).order_words
    const words = own && measure(fillWords(own, { ...values, link })).parts <= MOST_PARTS ? own : null
    const text = await queueText(tx, {
      tenantId: venue.tenant_id, venueId: venue.id, kind: 'order_pay', onceKey: 'order_pay:' + order.id + ':' + n, to: order.guest_phone, orderId: order.id, link,
      words, values,
    })
    // Nothing leaves a practice group: the till shows the link, to try the page with.
    if (!text && (await tx`SELECT 1 FROM text_messages WHERE venue_id = ${venue.id} AND tenant_id = ${venue.tenant_id} AND once_key = ${'order_pay:' + order.id + ':' + n}`).length) return {}
    return text && { ...text, practice_link: text.provider === 'practice' ? link : null }
  })
  if (!row) throw httpError(422, 'The text can\'t be sent: check the number, and that texts are switched on.')
  wake(row)
  return { practice_link: row.practice_link ?? null }
}

/** Before an unpaid order is changed or cancelled: the provider may have the money already, and our own record not yet. */
async function notPaying(order) {
  const pending = await withTenant(order.tenant_id, tx => tx`SELECT * FROM order_payments WHERE order_id = ${order.id} AND tenant_id = ${order.tenant_id} AND status = 'pending'`)
  for (const payment of pending) {
    // It can't say: a payment that turns out to have gone through is given back as it arrives.
    const r = await Promise.resolve(getGateway(payment.gateway)?.read?.({ payment })).catch(() => null)
    if (r?.status === 'succeeded') {
      await applyPaymentResult(order.tenant_id, payment.id, r)
      throw httpError(409, PAID_MEANWHILE, { code: 'paid' })
    }
    if (r?.raw?.pi_status === 'processing') throw httpError(409, 'The payment for this order is going through right now. Look again in a minute.', { code: 'paying' })
  }
}

/** The unpaid order makes way for the new one. Paid while it was being changed: that one stands, and the new one goes. */
async function takesPlace(venue, old, order, { actor, reason, also = null }) {
  const gone = await changeStatus(venue.tenant_id, old.id, 'cancelled', { actor, reason, only: 'pending_payment', also }).then(() => true, () => false)
  if (gone) return
  await changeStatus(venue.tenant_id, order.id, 'cancelled', { actor, reason: 'The order it was to replace was paid', only: 'pending_payment' }).catch(() => {})
  await withTenant(venue.tenant_id, tx => tx`UPDATE orders SET replaces_id = NULL WHERE id = ${order.id} AND tenant_id = ${venue.tenant_id}`)
  throw httpError(409, PAID_MEANWHILE, { code: 'paid' })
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
  if (old?.status === 'pending_payment') await notPaying(old)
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
  if (old?.status === 'pending_payment') await takesPlace(venue, old, order, { actor: by, reason: 'Changed: a new order took its place' })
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
  const order = await withTenant(device.tenant_id, tx => waitingOnly(tx, device, id))
  if (order.status === 'pending_payment') await notPaying(order)
  await changeStatus(device.tenant_id, id, 'cancelled', { actor: by, reason: 'Cancelled at the till', only: 'pending_payment' })
}

/** Today's, newest first: waiting, paid and run out. One changed into another isn't listed. */
export async function phoneOrders(device) {
  const rows = await withTenant(device.tenant_id, tx => tx`
    SELECT o.id, o.order_number, o.status, o.fulfilment, o.is_asap, o.requested_for, o.promised_at, o.placed_at, o.pay_by, o.created_at, o.guest_name, o.guest_phone, o.total_pence,
           o.payment_status, o.paid_pence, o.refunded_pence, o.delivery, o.notes, o.allergy_note, o.basket, o.taken_by, o.guest_change, o.replaces_id, t.status AS text_status, t.reason AS text_reason
      FROM orders o
      LEFT JOIN LATERAL (SELECT m.status, m.reason FROM text_messages m WHERE m.order_id = o.id AND m.tenant_id = o.tenant_id ORDER BY m.created_at DESC, m.id LIMIT 1) t ON true
     WHERE o.tenant_id = ${device.tenant_id} AND o.venue_id = ${device.venue_id} AND o.channel = 'phone'
       AND (o.created_at > now() - interval '12 hours' OR o.status = 'pending_payment')
       AND NOT (o.status IN ('cancelled', 'expired') AND o.paid_pence <= o.refunded_pence
                AND EXISTS (SELECT 1 FROM orders n WHERE n.replaces_id = o.id AND n.tenant_id = o.tenant_id AND n.venue_id = o.venue_id))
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
    order: (await tx`
      SELECT o.*, o.service_date::text AS service_date,
             EXISTS (SELECT 1 FROM orders n WHERE n.replaces_id = o.id AND n.tenant_id = o.tenant_id AND n.venue_id = o.venue_id AND n.status <> 'cancelled') AS replaced
        FROM orders o WHERE o.id = ${at.id} AND o.tenant_id = ${at.tenant_id}`)[0],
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
    // Changed by staff: the new order has a text of its own, to the number they typed then.
    if (order.replaced) return { state: 'changed', message: 'We have changed this order with you, so this link is over. Open the newest text from us.' + ring }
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
  return { ...found, ...extra, closed: closedWords(found), mayChange: mayOf(extra.settings, found.order).length > 0 && (found.order.guest_change?.n || 0) < MOST_CHANGES }
}

/** The card form's start: looked at once more before anything is charged. */
export async function startPaying(token, shown = null) {
  const found = await byToken(token)
  if (!found) throw httpError(404, 'This link isn\'t valid.')
  // Changed on another tab since this page was drawn: its total is another.
  if (shown && shown !== found.order.id) return { status: 'changed', message: null }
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
  // Also one of an order this one took the place of: paid on a page that was open meanwhile.
  const [payment] = await withTenant(order.tenant_id, tx => tx`
    WITH RECURSIVE was AS (
      SELECT id, replaces_id FROM orders WHERE id = ${order.id} AND tenant_id = ${order.tenant_id}
      UNION SELECT o.id, o.replaces_id FROM orders o JOIN was ON o.id = was.replaces_id WHERE o.tenant_id = ${order.tenant_id})
    SELECT p.* FROM order_payments p JOIN was ON was.id = p.order_id WHERE p.id = ${payment_id} AND p.tenant_id = ${order.tenant_id}`)
  const gateway = payment && getGateway(payment.gateway)
  if (!gateway?.confirmFromClient) throw httpError(404, 'Payment not found')
  const result = await gateway.confirmFromClient({ payment, body: rest })
  await applyPaymentResult(order.tenant_id, payment.id, result)
  if (payment.order_id !== order.id) {
    return { status: 'failed', message: result.status === 'succeeded' ? 'Your order was changed while you paid, so that money is on its way back to your card. Look at the order again before you pay.' : 'Your order was changed. Look at it again before you pay.', reload: true }
  }
  if (result.status === 'failed') return { status: 'failed', message: 'The payment didn\'t go through. Please try again.' }
  const closed = closedWords(await byToken(token))
  return closed ? { status: closed.state, message: closed.message } : { status: 'checking' }
}

// ── The guest changes it ─────────────────────────────────────

/** What a guest may change at a venue, when it allows it (ordering_settings.phone_guest_may). */
export const GUEST_MAY = ['dishes', 'time', 'address', 'notes']
const WHAT = { dishes: 'dishes', time: 'time', address: 'address', notes: 'note', allergies: 'allergies' }
const MOST_CHANGES = 10

const mayOf = (settings, order) => (settings.phone_orders ? GUEST_MAY.filter(k => settings.phone_guest_may.includes(k) && (k !== 'address' || order.fulfilment === 'delivery')) : [])

/** An order the guest may still change: { order, items, venue, settings, may }; throws in words otherwise. */
async function changeable(token) {
  const found = await byToken(token)
  if (!found) throw httpError(404, 'This link isn\'t valid.')
  const closed = closedWords(found)
  if (closed) throw httpError(409, closed.message || 'This order is paid, so it can\'t be changed any more.', { code: 'closed' })
  const settings = await withTenant(found.venue.tenant_id, tx => loadSettings(tx, found.venue.id))
  const may = mayOf(settings, found.order)
  if (!may.length || (found.order.guest_change?.n || 0) >= MOST_CHANGES) throw httpError(409, 'Please ring us' + (found.venue.phone ? ' on ' + found.venue.phone : '') + ' to change this order.', { code: 'closed' })
  return { ...found, settings, may }
}

/** The page a guest changes their order on, or null when they can't (any more). */
export async function changePage(token) {
  const found = await changeable(token).catch(err => { if (err.statusCode === 404 || err.statusCode === 409) return null; throw err })
  if (!found) return null
  const { order: o, venue, may } = found
  const look = await withTenant(venue.tenant_id, async tx => ({ ...(await guestPageLook(tx, venue.tenant_id, venue.id)), name: (await loadBusinessNames(tx, venue.tenant_id, { venueId: venue.id }))?.website.name || venue.name }))
  return {
    venue, look,
    // No more of the address than the order's page shows, and never the number.
    change: {
      order: o.id, may, how: o.fulfilment, when: o.is_asap ? 'asap' : new Date(o.requested_for).toISOString(), date: o.service_date, promised_at: o.promised_at,
      line1: o.delivery?.line1 || '', postcode: o.delivery?.postcode || '', notes: may.includes('notes') ? o.notes || '' : '', allergy: o.allergy_note || '',
      basket: o.basket, pay_by: clock(o.pay_by, venue.timezone),
    },
  }
}

/** The ordering page's data for it: the website may be off, and only what a phone order can use. */
export async function changeMenu(token) {
  const { venue, settings } = await changeable(token)
  const page = await orderingPage(venue, settings)
  return {
    ...page, loyalty: null, has_promo_codes: false, promotions: page.promotions.filter(p => p.apply_mode === 'auto'),
    ordering: { ...page.ordering, is_paused: false, pause_message: null, tips_enabled: false, tip_percents: [], gift_vouchers: false, ...(page.ordering.delivery ? { delivery: { ...page.ordering.delivery, find_address: false } } : {}) },
  }
}

export async function changeSlots(token, { date, items }) {
  const { venue, order } = await changeable(token)
  return slotsOf(venue, { date, how: order.fulfilment, items, replaces: order.id })
}

/**
 * body: ChangeBody (routes/phoneOrders.js); what is left out stays as it was. `order` is the one
 * the page was opened with: changed since, by the guest on another tab, it is looked at again.
 * A new order takes the old one's place, as when staff change it, and the links go with it.
 */
export async function changeByGuest(token, body) {
  const { order: o, venue, may } = await changeable(token)
  if (body.order !== o.id) throw httpError(409, 'This order has changed since you opened this page. Look at it again.', { code: 'closed' })
  const not = k => { if (!may.includes(k)) throw httpError(422, 'Please ring us to change that.') }
  const was = o.is_asap ? 'asap' : new Date(o.requested_for).toISOString()
  const what = []
  const next = { lines: o.basket, when: was, delivery: o.delivery, notes: o.notes, allergy_note: o.allergy_note }
  if (body.lines && !isDeepStrictEqual(JSON.parse(JSON.stringify(body.lines)), o.basket)) { not('dishes'); next.lines = body.lines; what.push('dishes') }
  if (body.when && (body.when === 'asap' ? 'asap' : new Date(body.when).toISOString()) !== was) { not('time'); next.when = body.when; what.push('time') }
  if (body.delivery) { not('address'); next.delivery = body.delivery; what.push('address') }
  if (body.notes !== undefined && (body.notes || null) !== (o.notes || null)) { not('notes'); next.notes = body.notes || null; what.push('notes') }
  // Added to what was said on the phone, which is never taken away here.
  if (body.allergy_add) {
    next.allergy_note = o.allergy_note ? o.allergy_note + '. Added online: ' + body.allergy_add : body.allergy_add
    if (next.allergy_note.length > 500) throw httpError(422, 'That is too long. Please ring us about the allergies.')
    what.push('allergies')
  }
  if (!what.length) return { ok: true, changed: false }
  await notPaying(o)
  const before = o.guest_change
  const { order } = await createOrder({
    venue,
    phone: {
      by: o.taken_by, key: randomUUID(), replaces: o.id, payBy: o.pay_by,
      keep: what.includes('time') ? null : { service_date: o.service_date, promised_at: o.promised_at, requested_for: o.requested_for, is_asap: o.is_asap },
      change: { n: (before?.n || 0) + 1, what: [...new Set([...(before?.what || []), ...what])], from_pence: before?.from_pence ?? o.total_pence },
    },
    body: { ...next, fulfilment: o.fulfilment, customer: { name: o.guest_name, phone: o.guest_phone, email: null }, flows_off: [], flows_asked: [] },
  })
  await takesPlace(venue, o, order, {
    actor: 'guest', reason: 'Changed by the guest: a new order took its place',
    // With the old order's end, so the guest's link is never without an order.
    also: async tx => {
      await tx`UPDATE text_links SET order_id = ${order.id} WHERE order_id = ${o.id} AND tenant_id = ${venue.tenant_id}`
      await tx`UPDATE text_messages SET order_id = ${order.id} WHERE order_id = ${o.id} AND tenant_id = ${venue.tenant_id}`
      await addEvent(tx, order, 'note', { detail: { message: 'Changed by the guest before paying (' + what.map(k => WHAT[k]).join(', ') + '). Order ' + o.order_number + ' was ' + pounds(o.total_pence) + '.' }, actor: 'guest' })
    },
  })
  return { ok: true, changed: true }
}
