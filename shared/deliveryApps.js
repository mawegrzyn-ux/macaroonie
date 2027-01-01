// shared/deliveryApps.js
//
// Deliveroo and Just Eat orders that another tool sends once a day (migration
// 448), shared by the API (stores them, works out a day's figures, fills
// Cash-up) and the admin (the mapping, the day's orders).
//
// Two things hold everywhere here:
//   - null is "not known", never nought. A figure any part of which isn't
//     known is null, and nothing is filled from it.
//   - what counts as a sale is decided only by statusKind() / countsAsSale().
// Money is whole pence, signed as the app sent it (a discount is a minus).
//
//   APPS, appLabel()                 the two apps
//   FIGURES                          the figures of each app a line can be filled from
//   isValidTerm(), termLabel(), termValue(), sumTerms()
//                                    a term is { sign, kind, ref: the app }
//   statusKind(), countsAsSale(), refundCounts()
//   moneyPence(v)                    pounds as sent -> pence, null, or undefined when it isn't money
//   orderFromPush(), refundFromPush()  one entry -> { order | refund } or { problem }
//   dayFromPush()                    an app's own figures for the day
//   summariseDay()                   one trading day of one app
//   salesPence(source, order)        an order's food after discounts: what sales by channel count
//   otherDays(orders, day)           a report that holds other days' orders too
//   asNamedOrder(order)              an order as the item mapping reads GloriaFood's
//   appTakes(link)                   'yes' | 'no' | 'ask': whether its orders are sales of their own
//   invoiceFromPush(source, inv), payoutState(invoice, today)   the weekly invoice, and its payout against the bank
//   reviewFromPush(r)                a review as the Reviews page keeps it
//   withoutPeople(body)              a push with people's names taken out

import { zonedInstant } from './localInfo.js'
import { webLink } from './links.js'

export const APPS = { deliveroo: 'Deliveroo', just_eat: 'Just Eat' }
export const APP_KEYS = Object.keys(APPS)
export const appLabel = k => APPS[k] || String(k || '')

export const FIGURES = {
  deliveroo: {
    orders:  { label: 'Orders', hint: 'Each order\'s subtotal added up, without cancelled, rejected and refunded ones. It is the only amount Deliveroo shows for an order.' },
    gross:   { label: 'Gross sales', hint: 'Deliveroo\'s own gross sales for the day.' },
    net:     { label: 'Net sales', hint: 'Deliveroo\'s own net sales for the day.' },
    refunds: { label: 'Refunds', hint: 'What you paid back that day, on orders from any day.' },
  },
  just_eat: {
    orders:        { label: 'Orders', hint: 'Each order\'s total added up: what the guest paid, with fees and after discounts. Without cancelled, rejected and refunded ones.' },
    subtotal:      { label: 'Food subtotal', hint: 'The dishes before fees and discounts.' },
    delivery_fees: { label: 'Delivery fees', hint: 'What guests paid for delivery.' },
    service_fees:  { label: 'Service fees', hint: 'Just Eat\'s service fee on the orders.' },
    discounts:     { label: 'Discounts', hint: 'Offers taken off. An amount to subtract.' },
    stampcards:    { label: 'StampCards', hint: 'StampCard rewards used. Just Eat\'s order totals don\'t seem to have them taken off: find out who pays for them before you use this.' },
    gross:         { label: 'Total revenue', hint: 'Just Eat\'s own total revenue for the day.' },
  },
}
/** The figures worked out from the orders (the others are the app's own, or refunds). */
const ORDER_FIGURES = {
  orders: null, subtotal: 'subtotal_pence', delivery_fees: 'delivery_fee_pence', service_fees: 'service_fee_pence',
  discounts: 'discount_pence', stampcards: 'stampcard_pence',
}

export function isValidTerm(t) {
  return !!t && (t.sign === 1 || t.sign === -1) && Object.hasOwn(FIGURES, t.ref ?? '') && Object.hasOwn(FIGURES[t.ref], t.kind ?? '')
}
/** "Deliveroo: Net sales". */
export const termLabel = t => appLabel(t.ref) + ': ' + (FIGURES[t.ref]?.[t.kind]?.label || t.kind)

/** A term's value in a day ({ [app]: summariseDay() }), or null when it isn't known. */
export const termValue = (day, t) => day?.[t.ref]?.figures?.[t.kind] ?? null

/** A line's value: the signed sum of its terms, or null when any of them isn't known. */
export function sumTerms(day, terms) {
  let sum = 0
  for (const t of terms || []) {
    const v = termValue(day, t)
    if (v == null) return null
    sum += t.sign * v
  }
  return sum
}

// ── What a status means ──────────────────────────────────────

const words = s => String(s ?? '').toLowerCase().replace(/[^a-z]+/g, ' ').trim()

/**
 * 'sale', 'cancelled', 'rejected', 'refunded', or 'unknown' for words we don't
 * know: an unknown one is not counted and is shown as needing a look.
 */
export function statusKind(status) {
  const s = words(status)
  if (!s) return 'unknown'
  if (/\b(partial|partially|partly|part) refund/.test(s)) return 'sale'
  if (/\brefund/.test(s)) return 'refunded'
  if (/\bcancel/.test(s)) return 'cancelled'
  if (/\b(reject|declin|fail|missed|undeliver|not accepted|not delivered)/.test(s)) return 'rejected'
  if (/\bnot\b/.test(s)) return 'unknown'
  if (/\b(delivered|complete|completed|collected|picked up|accepted|confirmed|preparing|in progress|ready|on its way|on the way|out for delivery|dispatched)\b/.test(s)) return 'sale'
  return 'unknown'
}
export const countsAsSale = o => statusKind(o.status) === 'sale'
export const KIND_WORDS = { cancelled: 'Cancelled', rejected: 'Rejected', refunded: 'Refunded', unknown: 'Not a status we know' }

/** A refund that was turned down or isn't decided yet is no refund. */
export const refundCounts = r => !/\b(reject|declin|denied|disput|pending|cancel|not)/.test(words(r.status))

// ── Reading a push ───────────────────────────────────────────

const MAX_POUNDS = 1_000_000

/** Pounds (19.99, "19.99") as whole pence; null when not shown; undefined when it isn't an amount. */
export function moneyPence(v) {
  if (v == null || v === '') return null
  if (typeof v !== 'number' && typeof v !== 'string') return undefined
  const s = typeof v === 'string' ? v.trim().replace(/^(-?)£/, '$1').replace(/,/g, '') : v
  if (typeof s === 'string' && !/^-?\d+(\.\d+)?$/.test(s)) return undefined
  const n = Number(s)
  if (!Number.isFinite(n) || Math.abs(n) > MAX_POUNDS) return undefined
  const p = Math.round(Math.abs(n) * 100 + 1e-7)
  return n < 0 && p ? -p : p
}

const text = (v, max = 200) => (v == null || typeof v === 'object' || String(v).trim() === '' ? null : String(v).trim().slice(0, max))
const count = v => { const n = Number(v); return v != null && v !== '' && Number.isInteger(n) && n >= 0 && n < 1e6 ? n : null }

/**
 * A moment as sent. With an offset it is that moment; without one it is the
 * venue's own clock. null when it isn't a date and time.
 */
export function momentOf(v, timezone = 'Europe/London') {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(String(v ?? '').trim())
  if (!m) return null
  const [, date, time, zone] = m
  const real = new Date(date + 'T' + time + ':00Z')
  if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== date) return null
  const at = zone ? new Date(String(v).trim().replace(' ', 'T')) : zonedInstant(date, time, timezone)
  return Number.isNaN(at.getTime()) ? null : at
}

/** The calendar day of a moment on the venue's clock. */
export const localDay = (at, timezone = 'Europe/London') => new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)

/** The dishes, in the shape GloriaFood's are kept in (shared/gloriafood.js). */
function itemsOf(list) {
  return (Array.isArray(list) ? list : []).filter(i => i && typeof i === 'object').slice(0, 300).map(i => {
    const qty = Number(i.quantity) > 0 ? Number(i.quantity) : 1
    const price = moneyPence(i.price) ?? null
    const total = moneyPence(i.subtotal) ?? null
    return {
      name: text(i.name) || 'Item', qty, category: text(i.category), price_pence: price,
      total_pence: total ?? (price == null ? null : Math.round(price * qty)),
    }
  })
}

const ORDER_MONEY = [
  ['subtotal', 'subtotal_pence'], ['delivery_fee', 'delivery_fee_pence'], ['service_fee', 'service_fee_pence'],
  ['discounts', 'discount_pence'], ['stampcards', 'stampcard_pence'], ['total', 'total_pence'],
]
const numberOf = o => text(o?.order_number, 40)?.replace(/^#/, '') || null
const DAY_MS = 86_400_000

/** One entry of orders[] as the row we keep, or what is wrong with it. */
export function orderFromPush(o, { timezone = 'Europe/London', now = new Date() } = {}) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { problem: 'not an order' }
  const order_number = numberOf(o)
  if (!order_number) return { problem: 'no order_number' }
  const at = momentOf(o.placed_at, timezone)
  if (!at) return { order_number, problem: 'placed_at is not a date and time' }
  if (at.getTime() > now.getTime() + DAY_MS) return { order_number, problem: 'placed_at is in the future' }
  const money = {}
  for (const [from, to] of ORDER_MONEY) {
    const p = moneyPence(o[from])
    if (p === undefined) return { order_number, problem: from + ' is not an amount' }
    money[to] = p
  }
  return {
    order: {
      order_number, placed_at: at.toISOString(), placed_on: localDay(at, timezone), status: text(o.status, 60),
      service: text(o.service, 60), payment: text(o.payment, 60), ...money, items: itemsOf(o.items),
    },
  }
}

/** One entry of refunds[] as the row we keep, or what is wrong with it. */
export function refundFromPush(r, { timezone = 'Europe/London', now = new Date() } = {}) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { problem: 'not a refund' }
  const order_number = numberOf(r)
  if (!order_number) return { problem: 'no order_number' }
  // A refund may give its day alone: noon of that day on the venue's clock.
  const timed = momentOf(r.date, timezone)
  const at = timed || momentOf(String(r.date ?? '') + 'T12:00', timezone)
  if (!at) return { order_number, problem: 'date is not a date' }
  if (at.getTime() > now.getTime() + DAY_MS) return { order_number, problem: 'date is in the future' }
  const order_total_pence = moneyPence(r.order_total)
  const refund_pence = moneyPence(r.partner_refund_value)
  if (order_total_pence === undefined || refund_pence === undefined) return { order_number, problem: 'an amount is not an amount' }
  return {
    refund: {
      order_number, refunded_at: at.toISOString(), refunded_on: localDay(at, timezone), day_only: !timed, status: text(r.status, 60),
      order_total_pence, refund_pence: refund_pence == null ? null : Math.abs(refund_pence), reason: text(r.reason, 300),
    },
  }
}

/** What an app said of its own day: amounts null when it didn't say. */
export function dayFromPush(source, block) {
  const s = block?.sales && typeof block.sales === 'object' ? block.sales : {}
  const p = v => moneyPence(v) ?? null
  return {
    status: block?.status === 'ok' ? 'ok' : block?.status === 'signed_out' ? 'signed_out' : 'error',
    orders_given: Array.isArray(block?.orders),
    refunds_given: Array.isArray(block?.refunds),
    gross_pence: p(source === 'deliveroo' ? s.gross_sales : s.total_revenue),
    net_pence: source === 'deliveroo' ? p(s.net_sales) : null,
    app_orders: count(source === 'deliveroo' ? s.orders : s.successful_orders),
    app_cancelled: count(s.cancelled_orders),
  }
}

/** Do an order's shown parts explain its total? (A StampCard isn't in Just Eat's totals.) */
const addsUp = o => o.subtotal_pence != null && o.total_pence != null
  && o.subtotal_pence + (o.delivery_fee_pence || 0) + (o.service_fee_pence || 0) + (o.discount_pence || 0) === o.total_pence

// ── A day's figures ──────────────────────────────────────────

/** What an order took: Just Eat's total; Deliveroo shows its subtotal only. */
export const orderAmount = (source, o) => (source === 'deliveroo' ? o.subtotal_pence ?? o.total_pence : o.total_pence) ?? null

/**
 * One trading day of one app, from its stored orders, the app's own reading
 * of the day (delivery_app_days, or null) and the refunds dated that day (each
 * with order_counts false when its order is itself left out, so money is never
 * taken off twice). `reported`: the app's report for the day came in with its
 * orders (an empty list beside the app's own count of some is no list). Without
 * it, orders that came with another day's report are only part of the day, so
 * the figures are not known. Nor are they when one of the report's orders could
 * not be read: a sum without it is wrong.
 */
export function summariseDay(source, { orders = [], reading = null, refunds = [] } = {}) {
  const reported = reading?.status === 'ok' && reading.orders_given === true && !(reading.app_orders > 0 && !orders.length)
  const sales = orders.filter(countsAsSale)
  const kinds = { cancelled: 0, rejected: 0, refunded: 0, unknown: 0 }
  for (const o of orders) { const k = statusKind(o.status); if (k !== 'sale') kinds[k]++ }
  const unread = (reading?.unread_orders || []).length
  const known = reported && !unread
  const noAmount = sales.filter(o => orderAmount(source, o) == null).length
  const figures = {}
  for (const kind of Object.keys(FIGURES[source])) {
    if (kind === 'gross') figures[kind] = reading?.gross_pence ?? null
    else if (kind === 'net') figures[kind] = reading?.net_pence ?? null
    else if (kind === 'refunds') {
      const list = refunds.filter(r => refundCounts(r) && r.order_counts !== false)
      figures[kind] = reading?.status === 'ok' && reading.refunds_given === true && !reading.unread_refunds && list.every(r => r.refund_pence != null) ? list.reduce((a, r) => a + r.refund_pence, 0) : null
    } else if (!known) figures[kind] = null
    else if (kind === 'orders') figures[kind] = noAmount ? null : sales.reduce((a, o) => a + orderAmount(source, o), 0)
    else {
      const col = ORDER_FIGURES[kind]
      // A fee or a discount not shown is nought only when the order's other
      // parts add up to its total without it.
      const parts = sales.map(o => o[col] ?? (['subtotal', 'stampcards'].includes(kind) || !addsUp(o) ? null : 0))
      figures[kind] = parts.includes(null) ? null : parts.reduce((a, v) => a + (['discounts', 'stampcards'].includes(kind) ? Math.abs(v) : v), 0)
    }
  }
  return {
    several_days: reading?.several_days === true,
    reported, known, status: reading?.status ?? null, orders: sales.length, listed: orders.length, no_amount: noAmount, unread, ...kinds,
    app_orders: reading?.app_orders ?? null, missing: orders.filter(o => o.missing_since).length, figures,
  }
}

/**
 * An order's sales: its food after discounts, without delivery and service
 * fees, as every other channel counts (docs/FORECAST.md D1). null when the app
 * didn't show enough to say. A StampCard is not taken off: who pays for one
 * isn't known.
 */
export function salesPence(source, o) {
  if (o.subtotal_pence == null) return source === 'deliveroo' ? o.total_pence ?? null : null
  return source === 'deliveroo' ? o.subtotal_pence : Math.max(0, o.subtotal_pence - Math.abs(o.discount_pence || 0))
}

/**
 * Whether a report's orders are of other days than its own (a week sent as one
 * report): then what the app says of "the day" is of all of them. Up to 06:00
 * the next morning is still its night.
 */
export const otherDays = (orders, reportDate, timezone = 'Europe/London') =>
  (orders || []).some(o => localDay(new Date(o.placed_at), timezone) !== reportDate
    && localDay(new Date(new Date(o.placed_at).getTime() - 6 * 3600_000), timezone) !== reportDate)

/** An order's service as GloriaFood's order types: what isn't said is a delivery. */
export const serviceType = s => (/collect|pick ?up|take ?away/i.test(String(s || '')) ? 'pickup' : 'delivery')

/** An order as shared/gloriafoodMapping.js reads one: dishes by name, no options, no VAT known. */
export function asNamedOrder(source, o) {
  const items = (o.items || []).map(i => ({ ...i, options: [] }))
  const items_pence = items.reduce((s, i) => s + (i.total_pence || 0), 0)
  return { ...o, status: 'accepted', source, order_type: serviceType(o.service), items, items_pence, subtotal_pence: salesPence(source, o) ?? items_pence, discount_pence: 1, tax_pence: 0, delivery_fee_pence: 0, service_fee_pence: 0 }
}

/** Until somebody says whether the till rings them up too, they count nowhere: never twice. */
export const appTakes = link => (link?.rung_up_on_till === false ? 'yes' : link?.rung_up_on_till === true ? 'no' : 'ask')

// ── Weekly invoices ──────────────────────────────────────────

const dayText = v => { const d = String(v ?? '').trim().slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d ? d : null }

/** An app's latest_invoice as the row we keep: { invoice }, { problem }, or null when none was sent. What isn't shown, or isn't an amount, is null. */
export function invoiceFromPush(source, inv) {
  if (inv == null) return null
  if (typeof inv !== 'object' || Array.isArray(inv)) return { problem: 'not an invoice' }
  const number = text(inv.invoice_number, 80) ?? text(inv.invoice_id, 80)
  if (!number) return { problem: 'no invoice number' }
  const p = v => moneyPence(v) ?? null
  return {
    invoice: {
      number, period_start: dayText(inv.period_start), period_end: dayText(inv.period_end), issued_on: dayText(inv.issued), payout_on: dayText(inv.payout_date),
      orders: count(inv.orders), sales_pence: p(inv.total_sales), commission_pence: p(inv.commission), ads_pence: p(inv.toprank),
      vat_pence: p(inv.vat), invoice_pence: p(inv.invoice_total), payout_pence: p(inv.payout),
    },
  }
}

/** Days after the payout's date before somebody is asked to look: a weekend and a bank's own day. */
export const PAYOUT_GRACE_DAYS = 3
const plusDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

/**
 * How an invoice's payout stands: 'in' (in the bank, as said), 'short' or
 * 'over' (by diff_pence), 'check' (it should be there by now), 'coming', 'none'
 * (nothing to be paid out) or 'unknown' (the app didn't show a payout).
 */
export function payoutState(i, today) {
  if (i.in_bank_pence != null) {
    if (i.payout_pence == null || i.payout_pence === i.in_bank_pence) return { state: 'in' }
    const diff = i.in_bank_pence - i.payout_pence
    return { state: diff < 0 ? 'short' : 'over', diff_pence: Math.abs(diff) }
  }
  if (i.payout_pence == null) return { state: 'unknown' }
  if (i.payout_pence <= 0) return { state: 'none' }
  const from = i.payout_on || i.issued_on || (i.period_end ? plusDays(i.period_end, 7) : null)
  return { state: !from || today > plusDays(from, PAYOUT_GRACE_DAYS) ? 'check' : 'coming' }
}

// ── Reviews ──────────────────────────────────────────────────

const SITE_OF = { deliveroo: 'deliveroo', just_eat: 'justeat' } // as the Reviews page names them

/** One entry of reviews[]: { review } or { problem }. Stars are whole, 1 to 5, or not known. */
export function reviewFromPush(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { problem: 'not a review' }
  if (!Object.hasOwn(SITE_OF, r.source ?? '')) return { problem: 'not from deliveroo or just_eat' }
  const stars = Number(r.rating)
  const rating = r.rating != null && r.rating !== '' && stars >= 1 && stars <= 5 ? Math.round(stars) : null
  const words = text(r.comment, 8000)
  if (rating == null && !words) return { problem: 'no stars and no words' }
  const day = dayText(r.date)
  return {
    review: {
      platform: SITE_OF[r.source], id: text(r.id, 120), rating, text: words, reviewer: text(r.reviewer), date: day ? day + 'T12:00:00Z' : null,
      order_number: text(r.order_number, 60), customer_type: text(r.customer_type, 80), link: webLink(r.link),
      tags: (Array.isArray(r.tags) ? r.tags : []).map(t => text(t, 60)).filter(Boolean).slice(0, 12),
    },
  }
}

// ── People ───────────────────────────────────────────────────

const PERSON = /^(reviewer|reviewer_name|customer|customer_name|guest|guest_name|first_name|last_name|phone|phone_number|email|address|customer_(phone|email|address))$/i

/** A push with the names and contact details of people taken out; everything else as it came. */
export function withoutPeople(v) {
  if (Array.isArray(v)) return v.map(withoutPeople)
  if (!v || typeof v !== 'object') return v
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, PERSON.test(k) ? null : withoutPeople(x)]))
}
