// src/services/deliveryAppsSvc.js
//
// Deliveroo and Just Eat orders sent once a day by another tool (migration
// 448): the key each venue has, keeping a push, and reading the orders back
// as trading days for Cash-up. The rules (what counts, what is not known) are
// in shared/deliveryApps.js.
//
//   newKey(), hashKey(), linkOfKey()   the venue's key: only its hash is kept
//   takePush()        a push: kept as it came first, then read. One bad order
//                     never loses the rest; what was refused is in the answer
//   readDays()        trading days: { [date]: { [app]: summariseDay() } }
//   dayOrders()       one day's orders and refunds, one by one
//   sentInDifferent() days already sent in whose mapped lines now say
//                     something else (orders that came or changed later)
//   readExtras()      a push's reviews and weekly invoices, apart from its orders
//   readWaitingExtras()  the job: pushes whose extras were never read
//   payouts()         the weekly invoices beside the orders held, for the bank
//   clearOldPushes()  the job: names out after NAMES_DAYS, pushes gone after
//                     PUSH_DAYS. The orders and the days are never deleted
//
// An order sits on the trading day it was placed on (day_starts_at, the
// venue's clock), never on the report's date. What the app says of a day as a
// whole (gross, net) is on the report's date, and refunds on their own day.

import crypto from 'node:crypto'
import { withTenant, systemSql } from '../config/db.js'
import { tradingDay } from './loyverseSvc.js'
import { reconFields } from './reconFill.js'
import { mappedFields, currentValues } from './reconMapping.js'
import {
  APP_KEYS, appLabel, isValidTerm, sumTerms, statusKind, countsAsSale, KIND_WORDS, orderAmount, refundCounts,
  orderFromPush, refundFromPush, dayFromPush, invoiceFromPush, reviewFromPush, payoutState, summariseDay, withoutPeople, momentOf, otherDays, salesPence, appTakes,
} from '../../../shared/deliveryApps.js'
import { keepSentReviews } from './reviewsSvc.js'

export const NAMES_DAYS = 30     // as GloriaFood's guest details (PERSONAL_DAYS)
export const PUSH_DAYS = 366     // a push as it came
const MAX_ENTRIES = 2000         // orders or refunds of one app in one push
const MAX_REFUSED = 50           // listed in the answer
const KEY = /^mdk_[A-Za-z0-9_-]{43}$/

export const newKey = () => 'mdk_' + crypto.randomBytes(32).toString('base64url')
export const hashKey = key => crypto.createHash('sha256').update(String(key)).digest('hex')

/** The venue a key belongs to, or null (unknown, replaced, switched off). */
export async function linkOfKey(key) {
  if (!KEY.test(String(key || ''))) return null
  const [link] = await systemSql`
    SELECT l.id, l.tenant_id, l.venue_id, v.timezone
      FROM delivery_app_links l
      JOIN venues v ON v.id = l.venue_id AND v.tenant_id = l.tenant_id
      JOIN tenants t ON t.id = l.tenant_id AND t.is_active
     WHERE l.key_hash = ${hashKey(key)} AND l.is_on`
  return link || null
}

/** jsonb can't hold a NUL or half a surrogate pair: out they go. */
function storable(v) {
  if (typeof v === 'string') return v.replaceAll('\u0000', '').toWellFormed()
  if (Array.isArray(v)) return v.map(storable)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [storable(k), storable(x)]))
  return v
}

const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d ?? '')) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

/** The trading day a moment is on. */
export function tradingDayOf(at, timezone, dayStartsAt) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  return at < tradingDay(day, timezone, dayStartsAt).start ? addDays(day, -1) : day
}

export class PushError extends Error {
  constructor(message) { super(message); this.statusCode = 422 }
}

async function noteError(tenantId, venueId, message) {
  await withTenant(tenantId, tx => tx`
    UPDATE delivery_app_links SET last_error = ${message}, last_error_at = now()
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`).catch(() => {})
}

/**
 * One push for the venue of `link` (linkOfKey()). Kept as it came in a
 * transaction of its own, then read in another. Returns the answer the tool
 * gets; throws PushError (422, with what is wrong) when nothing could be kept.
 */
export async function takePush(link, sent, { now = new Date(), onReviews = null, log = null } = {}) {
  const { tenant_id: tenantId, venue_id: venueId } = link
  const refuse = async message => { await noteError(tenantId, venueId, message); throw new PushError(message) }
  if (!sent || typeof sent !== 'object' || Array.isArray(sent)) return refuse('Send a JSON object with report_date and sources.')
  const body = storable(sent)
  const reportDate = isDay(body.report_date) ? body.report_date : null
  const [push] = await withTenant(tenantId, tx => tx`
    INSERT INTO delivery_app_pushes (tenant_id, venue_id, report_date, body)
    VALUES (${tenantId}, ${venueId}, ${reportDate}::date, ${tx.json(body)}) RETURNING id`)
  let result = null, problem = null
  // Apart from the orders, and first: neither loses the other.
  const extras = await readExtras(link, push.id, body).catch(err => { log?.error?.({ push: push.id, err }, 'A delivery app report\'s reviews and invoices could not be read'); return null })
  if (extras?.fresh.length) onReviews?.(extras.fresh)
  try {
    if (!reportDate) throw new PushError('report_date must be a day, such as 2027-01-31.')
    if (reportDate > addDays(now.toISOString().slice(0, 10), 1)) throw new PushError('report_date is in the future.')
    if (!body.sources || typeof body.sources !== 'object' || Array.isArray(body.sources)) throw new PushError('sources is missing.')
    result = await withTenant(tenantId, tx => readPush(tx, { link, body, reportDate, now }))
    if (extras) { result.reviews = extras.fresh.length; result.invoices = extras.invoices; result.warnings.push(...extras.warnings) } else result.warnings.push('The reviews and invoices could not be read. They are kept and will be tried again.')
    if (result.nothing) { problem = result.nothing; throw new PushError(problem) }
    return result
  } catch (e) {
    problem = e instanceof PushError ? e.message : 'Kept, but it could not be read: ' + (e?.message || e)
    if (e instanceof PushError && result?.refused?.length) e.extra = { refused: result.refused }
    throw e
  } finally {
    await withTenant(tenantId, async tx => {
      await tx`UPDATE delivery_app_pushes SET result = ${result ? tx.json(result) : null}, error = ${problem} WHERE id = ${push.id} AND tenant_id = ${tenantId}`
      if (result?.older_copy) { await tx`UPDATE delivery_app_links SET last_push_at = now() WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`; return }
      const some = problem || (result?.refused_count ? `${result.refused_count} of the entries sent for ${reportDate} could not be read: ` + result.refused.slice(0, 3).map(r => `${appLabel(r.source)} ${r.order_number || ''} (${r.problem})`).join(', ') : null)
      await tx`
        UPDATE delivery_app_links
           SET last_push_at = now(), sent_as = ${typeof body.restaurant === 'string' ? body.restaurant.slice(0, 200) : null},
               last_error = ${some}, last_error_at = ${some ? now : null}
         WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
    }).catch(() => {})
  }
}

const MAX_REVIEWS = 500

/**
 * A push's reviews (to the Reviews page, under To check) and each app's latest
 * invoice, in a transaction of their own. -> { fresh: the new reviews' rows,
 * invoices: how many were kept, warnings }
 */
async function readExtras({ tenant_id: tenantId, venue_id: venueId, timezone }, pushId, body) {
  const warnings = [], invoices = [], reviews = []
  for (const source of APP_KEYS) {
    const r = invoiceFromPush(source, body?.sources?.[source]?.latest_invoice)
    if (r?.problem) warnings.push(`${appLabel(source)}: its latest_invoice was not read (${r.problem}).`)
    if (r?.invoice) invoices.push({ source, ...r.invoice })
  }
  let bad = 0
  for (const entry of Array.isArray(body?.reviews) ? body.reviews.slice(0, MAX_REVIEWS) : []) {
    const r = reviewFromPush(entry)
    if (r.review) reviews.push(r.review)
    else bad++
  }
  if (body?.reviews?.length > MAX_REVIEWS) warnings.push(`More than ${MAX_REVIEWS} reviews: the rest were left out.`)
  if (bad) warnings.push(`${bad} of the reviews could not be read.`)
  const generated = momentOf(body?.generated_at, timezone || 'Europe/London')?.toISOString() ?? null
  return withTenant(tenantId, async tx => {
    for (const i of invoices) {
      const cols = Object.keys(i).filter(k => !['source', 'number'].includes(k))
      const [old] = await tx`SELECT * FROM delivery_app_invoices WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND source = ${i.source} AND number = ${i.number} FOR UPDATE`
      if (!old) {
        await tx`INSERT INTO delivery_app_invoices ${tx({ tenant_id: tenantId, venue_id: venueId, ...i, generated_at: generated })}
          ON CONFLICT (venue_id, source, number) DO NOTHING`
        continue
      }
      if (old.generated_at && (!generated || new Date(old.generated_at) > new Date(generated))) continue
      // What the page didn't show this time stays as it was known.
      const next = Object.fromEntries(cols.filter(k => i[k] != null).map(k => [k, i[k]]))
      await tx`UPDATE delivery_app_invoices SET ${tx({ ...next, generated_at: generated, updated_at: new Date() })} WHERE id = ${old.id} AND tenant_id = ${tenantId}`
    }
    const fresh = await keepSentReviews(tx, { tenantId, venueId, reviews })
    await tx`UPDATE delivery_app_pushes SET extras_read_at = now() WHERE id = ${pushId} AND tenant_id = ${tenantId}`
    return { fresh, invoices: invoices.length, warnings }
  })
}

/** The job: reviews and invoices of pushes that came before they were read, or whose reading failed. Oldest first; no rule is set off for a review that is old news. */
export async function readWaitingExtras({ limit = 200, log = null } = {}) {
  const rows = await systemSql`
    SELECT p.id, p.tenant_id, p.venue_id, p.body, v.timezone FROM delivery_app_pushes p
      JOIN venues v ON v.id = p.venue_id AND v.tenant_id = p.tenant_id
     WHERE p.extras_read_at IS NULL AND p.received_at < now() - interval '2 minutes' ORDER BY p.received_at LIMIT ${limit}`
  const out = { read: 0, reviews: 0 }
  for (const p of rows) {
    try { out.reviews += (await readExtras(p, p.id, p.body)).fresh.length; out.read++ } catch (err) { log?.warn?.({ push: p.id, err: err?.message }, 'A delivery app report\'s reviews and invoices could not be read') }
  }
  return out
}

/** A venue's weekly invoices, newest first, each with how its payout stands and the orders held for its days. */
export async function payouts(tx, { tenantId, venueId, today, limit = 60 }) {
  const rows = await tx`
    SELECT i.*, i.period_start::text AS period_start, i.period_end::text AS period_end, i.issued_on::text AS issued_on,
           i.payout_on::text AS payout_on, i.in_bank_on::text AS in_bank_on,
           o.orders AS held_orders, o.amount AS held_pence, o.no_amount AS held_no_amount, d.days AS held_days
      FROM delivery_app_invoices i
      LEFT JOIN LATERAL (
        SELECT count(*)::int AS orders, count(*) FILTER (WHERE a.amount IS NULL)::int AS no_amount, COALESCE(sum(a.amount), 0)::int AS amount
          FROM (SELECT CASE WHEN o.source = 'deliveroo' THEN COALESCE(o.subtotal_pence, o.total_pence) ELSE o.total_pence END AS amount
                  FROM delivery_app_orders o
                 WHERE o.tenant_id = i.tenant_id AND o.venue_id = i.venue_id AND o.source = i.source AND o.kind = 'sale'
                   AND o.placed_on BETWEEN i.period_start AND i.period_end) a) o ON true
      LEFT JOIN LATERAL (
        SELECT count(*)::int AS days FROM delivery_app_days d
         WHERE d.tenant_id = i.tenant_id AND d.venue_id = i.venue_id AND d.source = i.source AND d.status = 'ok' AND d.orders_given
           AND cardinality(d.unread_orders) = 0 AND NOT (COALESCE(d.app_orders, 0) > 0 AND NOT EXISTS (
             SELECT 1 FROM delivery_app_orders x WHERE x.tenant_id = d.tenant_id AND x.venue_id = d.venue_id AND x.source = d.source AND x.placed_on = d.report_date)) AND d.report_date BETWEEN i.period_start AND i.period_end) d ON true
     WHERE i.tenant_id = ${tenantId} AND i.venue_id = ${venueId}
     ORDER BY COALESCE(i.period_end, i.issued_on, i.payout_on) DESC NULLS LAST, i.source, i.number LIMIT ${limit}`
  return rows.map(i => {
    const span = i.period_start && i.period_end ? Math.round((Date.parse(i.period_end) - Date.parse(i.period_start)) / 86_400_000) + 1 : null
    const whole = span != null && i.held_days >= span
    return {
      ...Object.fromEntries(['id', 'source', 'number', 'period_start', 'period_end', 'issued_on', 'payout_on', 'orders', 'sales_pence', 'commission_pence', 'ads_pence', 'vat_pence', 'invoice_pence', 'payout_pence', 'in_bank_pence', 'in_bank_on', 'in_bank_by'].map(k => [k, i[k]])),
      source_label: appLabel(i.source), ...payoutState(i, today),
      // Only when every day of it came in: part of a week beside a whole one says nothing.
      held: whole ? { orders: i.held_orders, amount_pence: i.held_no_amount ? null : i.held_pence } : null,
    }
  })
}

const ORDER_COLS = ['status', 'service', 'payment', 'subtotal_pence', 'delivery_fee_pence', 'service_fee_pence', 'discount_pence', 'stampcard_pence', 'total_pence']
const MONEY_COLS = ['status', 'subtotal_pence', 'delivery_fee_pence', 'service_fee_pence', 'discount_pence', 'stampcard_pence', 'total_pence']

async function readPush(tx, { link, body, reportDate, now }) {
  const { tenant_id: tenantId, venue_id: venueId } = link
  const timezone = link.timezone || 'Europe/London'
  // One push at a time for a venue.
  const [own] = await tx`SELECT day_starts_at FROM delivery_app_links WHERE id = ${link.id} AND tenant_id = ${tenantId} FOR UPDATE`
  const generated = momentOf(body.generated_at, timezone)?.toISOString() ?? null
  const out = { ok: true, report_date: reportDate, added: 0, updated: 0, unchanged: 0, older: 0, refunds: 0, no_longer_sent: 0, sources: {}, refused: [], refused_count: 0, warnings: [] }
  const refused = (source, list, r) => { out.refused_count++; if (out.refused.length < MAX_REFUSED) out.refused.push({ source, list, order_number: r.order_number ?? null, problem: r.problem }) }
  if (!generated) out.warnings.push('generated_at is missing, so an older copy arriving late can\'t be told from a newer one.')
  let newer = 0 // the apps this copy is the newest of
  const touched = new Set()
  const dayOf = at => tradingDayOf(new Date(at), timezone, own.day_starts_at)

  for (const [source, block] of Object.entries(body.sources)) {
    if (!APP_KEYS.includes(source)) { out.warnings.push(`"${source.slice(0, 40)}" is kept but not read: only deliveroo and just_eat are.`); continue }
    if (block == null) continue
    if (typeof block !== 'object' || Array.isArray(block)) { refused(source, 'source', { problem: 'not an object' }); continue }
    out.sources[source] = typeof block.status === 'string' ? block.status.slice(0, 40) : 'no status'
    for (const list of ['orders', 'refunds']) {
      if (block[list] != null && !Array.isArray(block[list])) refused(source, list, { problem: 'not a list' })
      else if (block[list]?.length > MAX_ENTRIES) refused(source, list, { problem: `more than ${MAX_ENTRIES}: the rest were left out` })
    }

    // An older copy arriving late never puts a day, an order or a refund back.
    const d = dayFromPush(source, block)
    // A week sent as one report: its totals are the week's, never this day's.
    const sentOrders = (Array.isArray(block.orders) ? block.orders : []).map(o => orderFromPush(o, { timezone, now }).order).filter(Boolean)
    d.several_days = otherDays(sentOrders, reportDate, timezone)
    if (d.several_days) {
      Object.assign(d, { gross_pence: null, net_pence: null, app_orders: null, app_cancelled: null })
      out.warnings.push(`${appLabel(source)}: this report holds orders of other days too. Each order is on its own day, but the other days still need a report of their own, and this one's totals were not used. Send one report for each day.`)
    }
    const [before] = await tx`SELECT * FROM delivery_app_days WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND source = ${source} AND report_date = ${reportDate}::date`
    const older = !!(before?.generated_at && generated && new Date(before.generated_at) > new Date(generated))
    if (!older) newer++
    // Nor does "signed out" wipe a day that was read before.
    if (!older && !(before?.status === 'ok' && d.status !== 'ok')) {
      const figures = ['gross_pence', 'net_pence', 'app_orders', 'app_cancelled']
      const n = Object.fromEntries(figures.map(k => [k, d[k] ?? (before?.several_days ? null : before?.[k]) ?? null]))
      await tx`
        INSERT INTO delivery_app_days (tenant_id, venue_id, source, report_date, status, orders_given, refunds_given, gross_pence, net_pence, app_orders, app_cancelled, several_days, generated_at)
        VALUES (${tenantId}, ${venueId}, ${source}, ${reportDate}::date, ${d.status}, ${d.orders_given || !!before?.orders_given}, ${d.refunds_given || !!before?.refunds_given},
                ${n.gross_pence}, ${n.net_pence}, ${n.app_orders}, ${n.app_cancelled}, ${d.several_days}, ${generated})
        ON CONFLICT (venue_id, source, report_date) DO UPDATE SET
          status = EXCLUDED.status, orders_given = EXCLUDED.orders_given, refunds_given = EXCLUDED.refunds_given, gross_pence = EXCLUDED.gross_pence, net_pence = EXCLUDED.net_pence,
          several_days = EXCLUDED.several_days, app_orders = EXCLUDED.app_orders, app_cancelled = EXCLUDED.app_cancelled,
          generated_at = COALESCE(EXCLUDED.generated_at, delivery_app_days.generated_at), received_at = now()
        WHERE delivery_app_days.tenant_id = ${tenantId}`
      if (figures.some(k => (before?.[k] ?? null) !== n[k])) touched.add(reportDate)
    }

    const listed = Array.isArray(block.orders) ? block.orders.slice(0, MAX_ENTRIES) : null
    const unread = [], sentKeys = new Map() // number|day -> the entry as sent
    for (const entry of listed || []) {
      const r = orderFromPush(entry, { timezone, now })
      if (r.problem) { unread.push(r.order_number || '?'); refused(source, 'orders', r); continue }
      const o = r.order
      const key = o.order_number + '|' + o.placed_on
      if (sentKeys.has(key)) {
        // The very same entry twice is one order; two that differ may be two,
        // so the day's sum isn't known.
        if (sentKeys.get(key) !== JSON.stringify(o)) { unread.push(o.order_number); refused(source, 'orders', { order_number: o.order_number, problem: 'sent twice for one day with different details: the first was kept' }) }
        continue
      }
      sentKeys.set(key, JSON.stringify(o))
      const [old] = await tx`
        SELECT * FROM delivery_app_orders
         WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND source = ${source} AND order_number = ${o.order_number} AND placed_on = ${o.placed_on}::date`
      if (old && (older || (old.generated_at && generated && new Date(old.generated_at) > new Date(generated)))) { out.older++; continue }
      // What the page didn't show this time stays as it was known before.
      const next = Object.fromEntries(ORDER_COLS.map(c => [c, o[c] ?? old?.[c] ?? null]))
      const items = o.items.length ? o.items : old?.items || []
      if (!old) {
        await tx`
          INSERT INTO delivery_app_orders ${tx({
            tenant_id: tenantId, venue_id: venueId, source, order_number: o.order_number, placed_on: o.placed_on, placed_at: o.placed_at,
            ...next, kind: statusKind(next.status), items: tx.json(items), report_date: reportDate, generated_at: generated,
            missing_since: older ? now : null, // the newer copy didn't have it
          })}`
        out.added++
        touched.add(dayOf(o.placed_at))
        continue
      }
      await tx`
        UPDATE delivery_app_orders
           SET ${tx({ ...next, kind: statusKind(next.status), items: tx.json(items), placed_at: o.placed_at, report_date: reportDate, generated_at: generated ?? old.generated_at })},
               missing_since = NULL, updated_at = now()
         WHERE id = ${old.id} AND tenant_id = ${tenantId}`
      const moved = new Date(old.placed_at).getTime() !== new Date(o.placed_at).getTime()
      if (moved || MONEY_COLS.some(c => (old[c] ?? null) !== next[c])) {
        out.updated++
        touched.add(dayOf(o.placed_at)); touched.add(dayOf(old.placed_at))
      } else out.unchanged++
    }
    if (listed && d.status === 'ok' && !older) {
      // One that couldn't be read before and isn't in this copy at all is still not known.
      const read = new Set([...sentKeys.keys()].map(k => k.split('|')[0]))
      const still = (before?.unread_orders || []).filter(n => n !== '?' && !read.has(n) && !unread.includes(n))
      await tx`UPDATE delivery_app_days SET unread_orders = ${[...unread, ...still]}::text[] WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND source = ${source} AND report_date = ${reportDate}::date`
    }
    // An order of this report's first copy that the new one doesn't have: kept
    // and still counted, marked so that somebody looks.
    if (listed && d.status === 'ok' && !older) {
      const gone = await tx`
        UPDATE delivery_app_orders SET missing_since = now()
         WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND source = ${source} AND report_date = ${reportDate}::date
           AND missing_since IS NULL AND NOT (order_number || '|' || placed_on::text = ANY(${[...sentKeys.keys()]}::text[])) AND NOT (order_number = ANY(${unread}::text[]))
        RETURNING order_number`
      out.no_longer_sent += gone.length
      if (gone.length) out.warnings.push(`${appLabel(source)}: ${gone.length} ${gone.length === 1 ? 'order' : 'orders'} sent before for ${reportDate} ${gone.length === 1 ? 'is' : 'are'} not in this push (${gone.slice(0, 10).map(g => g.order_number).join(', ')}). Kept and still counted.`)
    }

    const taken = new Set()
    let badRefunds = 0
    for (const entry of Array.isArray(block.refunds) ? block.refunds.slice(0, MAX_ENTRIES) : []) {
      const r = refundFromPush(entry, { timezone, now })
      if (r.problem) { badRefunds++; refused(source, 'refunds', r); continue }
      const f = r.refund
      // An order can be refunded twice in a day: the same one is the one at the
      // same moment, else the next of this report's own; anything else is new.
      const had = await tx`
        SELECT id, seq, refunded_at, report_date::text AS report_date, status, refund_pence FROM delivery_app_refunds
         WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND source = ${source} AND order_number = ${f.order_number} AND refunded_on = ${f.refunded_on}::date
         ORDER BY seq`
      const free = had.filter(x => !taken.has(x.id))
      const was = free.find(x => new Date(x.refunded_at).getTime() === new Date(f.refunded_at).getTime()) || free.find(x => x.report_date === reportDate)
      const seq = was?.seq ?? Math.max(0, ...had.map(x => x.seq)) + 1
      const [kept] = await tx`
        INSERT INTO delivery_app_refunds ${tx({ tenant_id: tenantId, venue_id: venueId, source, seq, ...f, counts: refundCounts(f), report_date: reportDate, generated_at: generated })}
        ON CONFLICT (venue_id, source, order_number, refunded_on, seq) DO UPDATE SET
          refunded_at = EXCLUDED.refunded_at, day_only = EXCLUDED.day_only, status = COALESCE(EXCLUDED.status, delivery_app_refunds.status),
          counts = CASE WHEN EXCLUDED.status IS NULL THEN delivery_app_refunds.counts ELSE EXCLUDED.counts END,
          order_total_pence = COALESCE(EXCLUDED.order_total_pence, delivery_app_refunds.order_total_pence),
          refund_pence = COALESCE(EXCLUDED.refund_pence, delivery_app_refunds.refund_pence),
          reason = COALESCE(EXCLUDED.reason, delivery_app_refunds.reason), report_date = EXCLUDED.report_date,
          generated_at = COALESCE(EXCLUDED.generated_at, delivery_app_refunds.generated_at), updated_at = now()
        WHERE delivery_app_refunds.tenant_id = ${tenantId}
          AND (delivery_app_refunds.generated_at IS NULL OR EXCLUDED.generated_at IS NULL OR EXCLUDED.generated_at >= delivery_app_refunds.generated_at)
        RETURNING id, status, refund_pence`
      if (!kept) { if (was) taken.add(was.id); out.older++; continue }
      taken.add(kept.id)
      out.refunds++
      if (!was || was.status !== kept.status || was.refund_pence !== kept.refund_pence) touched.add(dayOf(f.refunded_at))
    }
    if (d.refunds_given && d.status === 'ok' && !older) await tx`UPDATE delivery_app_days SET unread_refunds = ${badRefunds} WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND source = ${source} AND report_date = ${reportDate}::date`
  }

  out.older_copy = Object.keys(out.sources).length > 0 && newer === 0
  const kept = out.added + out.updated + out.unchanged + out.older + out.refunds
  if (!Object.keys(out.sources).length) out.nothing = 'sources holds neither deliveroo nor just_eat.'
  else if (out.refused_count && !kept) out.nothing = 'None of it could be read.'
  // Stock takes their dishes off: the days they are on are worked out again.
  // (Loaded here: stock's readers read these orders in turn.)
  if (touched.size) await (await import('./stockUsageSvc.js')).markUsageDirty(tx, tenantId, { venueIds: [venueId], from: [...touched].sort()[0] })
  // A day already sent in never changes by itself: say so to whoever sent it.
  if (touched.size) {
    for (const d of await sentInDifferent(tx, { tenantId, venueId, dates: [...touched].sort() })) {
      out.warnings.push(`The cash-up for ${d.date} was already sent in, so it was not changed. It now differs on: ${d.lines.map(l => l.name).join(', ')}. Open the day again in Cash-up to fill it in.`)
    }
  }
  return out
}

// ── Reading days back ────────────────────────────────────────

export async function loadLink(tx, tenantId, venueId) {
  const [link] = await tx`
    SELECT l.*, v.timezone, v.currency,
           (SELECT LEAST((SELECT min(d.report_date) FROM delivery_app_days d WHERE d.tenant_id = l.tenant_id AND d.venue_id = l.venue_id),
                          (SELECT min(o.placed_on) FROM delivery_app_orders o WHERE o.tenant_id = l.tenant_id AND o.venue_id = l.venue_id)))::text AS first_report
      FROM delivery_app_links l JOIN venues v ON v.id = l.venue_id AND v.tenant_id = l.tenant_id
     WHERE l.tenant_id = ${tenantId} AND l.venue_id = ${venueId}`
  return link ? { ...link, timezone: link.timezone || 'Europe/London', currency: link.currency || 'GBP' } : null
}

/** The refunds of a span, each with whether the order it names is itself counted (the latest order of that number before it). */
const refundRows = (tx, { tenantId, venueId, first, last }) => tx`
  SELECT r.*, o.status AS order_status, o.id AS order_id
    FROM delivery_app_refunds r
    LEFT JOIN LATERAL (
      SELECT o.id, o.status FROM delivery_app_orders o
       WHERE o.tenant_id = r.tenant_id AND o.venue_id = r.venue_id AND o.source = r.source AND o.order_number = r.order_number
         AND (o.placed_at <= r.refunded_at OR (r.day_only AND o.placed_on <= r.refunded_on)) AND o.placed_at > r.refunded_at - interval '60 days'
       ORDER BY o.placed_at DESC LIMIT 1) o ON true
   WHERE r.tenant_id = ${tenantId} AND r.venue_id = ${venueId} AND r.refunded_at >= ${first} AND r.refunded_at < ${last}
   ORDER BY r.refunded_at, r.source, r.order_number, r.seq`
const withOrder = r => ({ ...r, order_counts: r.order_id ? countsAsSale({ status: r.order_status }) : true })

/** Trading days (consecutive, oldest first) from the stored orders: { [date]: { [app]: summariseDay() } }. */
export async function readDays(tx, { tenantId, venueId, link, dates }) {
  const windows = dates.map(date => ({ date, ...tradingDay(date, link.timezone, link.day_starts_at) }))
  const first = windows[0].start, last = windows[windows.length - 1].end
  const [orders, refunds, readings] = await Promise.all([
    tx`SELECT source, placed_at, status, subtotal_pence, delivery_fee_pence, service_fee_pence, discount_pence, stampcard_pence, total_pence, missing_since
         FROM delivery_app_orders WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND placed_at >= ${first} AND placed_at < ${last}`,
    refundRows(tx, { tenantId, venueId, first, last }),
    tx`SELECT *, report_date::text AS day FROM delivery_app_days WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND report_date = ANY(${dates}::date[])`,
  ])
  const inside = (w, at) => { const t = new Date(at); return t >= w.start && t < w.end }
  return Object.fromEntries(windows.map(w => [w.date, Object.fromEntries(APP_KEYS.map(source => [source, summariseDay(source, {
    orders: orders.filter(o => o.source === source && inside(w, o.placed_at)),
    reading: readings.find(r => r.source === source && r.day === w.date) || null,
    refunds: refunds.filter(r => r.source === source && inside(w, r.refunded_at)).map(withOrder),
  })]))]))
}

/** One trading day's orders and refunds, newest rules, with what each app says of the day. */
export async function dayOrders(tx, { tenantId, venueId, link, date }) {
  const { start, end } = tradingDay(date, link.timezone, link.day_starts_at)
  const [orders, refunds, days] = await Promise.all([
    tx`SELECT * FROM delivery_app_orders WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND placed_at >= ${start} AND placed_at < ${end}
        ORDER BY placed_at, source, order_number LIMIT 4000`,
    refundRows(tx, { tenantId, venueId, first: start, last: end }),
    readDays(tx, { tenantId, venueId, link, dates: [date] }),
  ])
  return {
    apps: days[date],
    orders: orders.map(o => {
      const kind = statusKind(o.status)
      return {
        id: o.id, source: o.source, source_label: appLabel(o.source), order_number: o.order_number, placed_at: o.placed_at,
        status: o.status, counts: kind === 'sale', why_not: kind === 'sale' ? null : KIND_WORDS[kind], unknown: kind === 'unknown',
        service: o.service, payment: o.payment, missing: !!o.missing_since, amount_pence: orderAmount(o.source, o),
        subtotal_pence: o.subtotal_pence, delivery_fee_pence: o.delivery_fee_pence, service_fee_pence: o.service_fee_pence,
        discount_pence: o.discount_pence, stampcard_pence: o.stampcard_pence, total_pence: o.total_pence, items: o.items || [],
      }
    }),
    refunds: refunds.map(withOrder).map(r => ({
      id: r.id, source: r.source, source_label: appLabel(r.source), order_number: r.order_number, status: r.status, reason: r.reason,
      refund_pence: r.refund_pence, order_total_pence: r.order_total_pence, counts: refundCounts(r) && r.order_counts, order_left_out: !r.order_counts,
    })),
  }
}

/**
 * Of these days, the ones already sent in whose mapped lines now say something
 * else: [{ date, lines: [{ name, now, orders }] }] in pounds. They never change by themselves.
 */
export async function sentInDifferent(tx, { tenantId, venueId, dates }) {
  const sent = (await tx`
    SELECT report_date::text AS date FROM cash_daily_reports
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND report_date = ANY(${dates}::date[]) AND status = 'submitted' ORDER BY report_date`).map(r => r.date)
  if (!sent.length) return []
  const link = await loadLink(tx, tenantId, venueId)
  const fields = link ? mappedFields(await reconFields(tx, tenantId, venueId), link.mappings, isValidTerm) : []
  if (!fields.length) return []
  const current = await currentValues(tx, tenantId, venueId, sent)
  const out = []
  for (const date of sent) {
    const day = (await readDays(tx, { tenantId, venueId, link, dates: [date] }))[date]
    const lines = []
    for (const f of fields) {
      const pence = sumTerms(day, f.terms)
      if (pence == null) continue
      const now = current[date].values[f.key] ?? 0
      if (Math.abs(Math.round(now * 100) - pence) >= 1) lines.push({ name: f.name, now, orders: pence / 100 })
    }
    if (lines.length) out.push({ date, lines })
  }
  return out
}

// ── For the readers of sales ─────────────────────────────────

/**
 * What was refunded on an order, in SQL (o: its alias): the refunds that name
 * its number after it was placed and before the number came round again, the
 * rule refundRows() reads the other way round.
 */
export const refundedOn = o => `COALESCE((
  SELECT sum(r.refund_pence)::int FROM delivery_app_refunds r
   WHERE r.tenant_id = ${o}.tenant_id AND r.venue_id = ${o}.venue_id AND r.source = ${o}.source AND r.order_number = ${o}.order_number AND r.counts
     AND (r.refunded_at >= ${o}.placed_at OR (r.day_only AND r.refunded_on >= ${o}.placed_on)) AND r.refunded_at < ${o}.placed_at + interval '60 days'
     AND NOT EXISTS (SELECT 1 FROM delivery_app_orders n
                      WHERE n.tenant_id = r.tenant_id AND n.venue_id = r.venue_id AND n.source = r.source AND n.order_number = r.order_number
                        AND n.placed_at > ${o}.placed_at AND (n.placed_at <= r.refunded_at OR (r.day_only AND n.placed_on <= r.refunded_on)))), 0)`

/** An order's trading day, in SQL (o the order, l its venue's link, v its venue). */
export const orderDay = (o, l, v) => `((${o}.placed_at AT TIME ZONE COALESCE(${v}.timezone, 'Europe/London')) - COALESCE(${l}.day_starts_at, '00:00')::interval)::date`

/**
 * The orders that count as sales at some venues on trading days from..to, for
 * sales by channel and stock: [{ id, venue_id, source, day, at, service,
 * sales_pence (null: not shown), items, updated_at }]. Every venue's, whatever
 * it said about its till: the caller asks appTakes().
 */
export async function appSales(tx, tenantId, venueIds, from, to, { items = false } = {}) {
  const rows = await tx`
    SELECT x.* FROM (
      SELECT o.id, o.venue_id, o.source, o.placed_at AS at, o.service, o.subtotal_pence, o.discount_pence, o.total_pence, o.updated_at,
             ${items ? tx`o.items,` : tx``} ${tx.unsafe(orderDay('o', 'l', 'v'))} AS d
        FROM delivery_app_orders o
        JOIN venues v ON v.id = o.venue_id AND v.tenant_id = o.tenant_id
        LEFT JOIN delivery_app_links l ON l.venue_id = o.venue_id AND l.tenant_id = o.tenant_id
       WHERE o.tenant_id = ${tenantId} AND o.venue_id = ANY(${venueIds}::uuid[]) AND o.kind = 'sale'
         AND o.placed_on BETWEEN ${from}::date AND ${to}::date + 1
    ) x WHERE x.d BETWEEN ${from}::date AND ${to}::date ORDER BY x.at, x.id`
  return rows.map(({ d, ...r }) => ({ ...r, day: d instanceof Date ? d.toISOString().slice(0, 10) : String(d), sales_pence: salesPence(r.source, r) }))
}

/** Each venue's answer about its till, and whether it has any of these orders or reports: Map venue_id -> { takes, is_on }. */
export async function appVenues(tx, tenantId, venueIds = null) {
  const rows = await tx`
    SELECT l.venue_id, l.rung_up_on_till, l.is_on FROM delivery_app_links l
     WHERE l.tenant_id = ${tenantId} ${venueIds ? tx`AND l.venue_id = ANY(${venueIds}::uuid[])` : tx``}
       AND EXISTS (SELECT 1 FROM delivery_app_days d WHERE d.tenant_id = l.tenant_id AND d.venue_id = l.venue_id)`
  return new Map(rows.map(r => [r.venue_id, { takes: appTakes(r), is_on: r.is_on }]))
}

/**
 * Why a day's sales on the apps are not all in, or true: (venueId, day) ->
 * true | reason | null (the apps weren't read then: no mark). A day whose
 * report never came stays open: what it sold is not known, never nought. An
 * app that has never once been read (a venue that isn't on it) keeps nothing open.
 */
export async function appFinal(tx, tenantId, venueIds, from, to) {
  const [reads, firsts, holes, on] = await Promise.all([
    tx`SELECT venue_id, source, report_date::text AS day, status, orders_given, app_orders, cardinality(unread_orders) AS unread
         FROM delivery_app_days WHERE tenant_id = ${tenantId} AND venue_id = ANY(${venueIds}::uuid[]) AND report_date BETWEEN ${from}::date AND ${to}::date`,
    tx`SELECT venue_id, source, min(report_date) FILTER (WHERE status = 'ok')::text AS first, max(report_date)::text AS last
         FROM delivery_app_days WHERE tenant_id = ${tenantId} AND venue_id = ANY(${venueIds}::uuid[]) GROUP BY venue_id, source`,
    tx`SELECT o.venue_id, o.source, ${tx.unsafe(orderDay('o', 'l', 'v'))}::text AS day, count(*)::int AS listed,
              count(*) FILTER (WHERE o.kind = 'sale' AND o.subtotal_pence IS NULL AND (o.source = 'just_eat' OR o.total_pence IS NULL))::int AS no_amount
         FROM delivery_app_orders o JOIN venues v ON v.id = o.venue_id AND v.tenant_id = o.tenant_id
         LEFT JOIN delivery_app_links l ON l.venue_id = o.venue_id AND l.tenant_id = o.tenant_id
        WHERE o.tenant_id = ${tenantId} AND o.venue_id = ANY(${venueIds}::uuid[]) AND o.placed_on BETWEEN ${from}::date AND ${to}::date + 1
        GROUP BY 1, 2, 3`,
    appVenues(tx, tenantId, venueIds),
  ])
  const k = (...a) => a.join('|')
  const read = new Map(reads.map(r => [k(r.venue_id, r.source, r.day), r]))
  const held = new Map(holes.map(r => [k(r.venue_id, r.source, r.day), r]))
  return (venueId, day) => {
    let any = null
    for (const f of firsts.filter(x => x.venue_id === venueId)) {
      const has = held.get(k(venueId, f.source, day))
      const name = appLabel(f.source)
      if (!f.first || day < f.first || (day > f.last && !on.get(venueId)?.is_on)) {
        if (has?.listed) return `Only part of ${name}'s orders came in`
        continue
      }
      const r = read.get(k(venueId, f.source, day))
      if (!r || r.status !== 'ok' || !r.orders_given || (r.app_orders > 0 && !has?.listed)) return `${name}'s orders have not come in`
      if (r.unread > 0) return `An order on ${name} could not be read`
      if (has?.no_amount) return `An order on ${name} has no amount`
      any = true
    }
    return any
  }
}

const BOARD = { sale: 'completed', cancelled: 'cancelled', refunded: 'cancelled', rejected: 'rejected', unknown: 'completed' }

/** The orders of a past calendar day for the Online orders page: to look at only. */
export async function boardAppOrders(tx, { tenantId, venueId, date, timezone, currency }) {
  const rows = await tx`
    SELECT *, ${tx.unsafe(refundedOn('o'))} AS refunded FROM delivery_app_orders o
     WHERE o.tenant_id = ${tenantId} AND o.venue_id = ${venueId} AND o.placed_on = ${date}::date ORDER BY o.placed_at, o.id`
  return rows.map(r => ({
    id: r.id, source: r.source, source_label: appLabel(r.source), order_number: r.order_number,
    status: BOARD[r.kind], counted: r.kind === 'sale', app_status: r.status, needs_look: r.kind === 'unknown',
    imported: true, guest_name: null, notes: null, allergy_note: null, is_asap: false,
    order_type: r.service && /collect|pick/i.test(r.service) ? 'pickup' : 'delivery', type_label: r.service || 'Delivery',
    promised_at: r.placed_at, accepted_at: r.placed_at, currency: currency || 'GBP',
    payment: r.payment, payment_label: r.payment || 'Paid on ' + appLabel(r.source), paid_online: true,
    items: (r.items || []).map((d, i) => ({ id: String(i), qty: d.qty, name: d.name, options: [], note: null, line_total_pence: d.total_pence ?? null })),
    subtotal_pence: r.subtotal_pence, discount_pence: Math.abs(r.discount_pence || 0), delivery_fee_pence: r.delivery_fee_pence || 0,
    service_fee_pence: r.service_fee_pence || 0, tip_pence: 0, tax_pence: 0, total_pence: orderAmount(r.source, r), refunded_pence: r.refunded,
  }))
}

/** The job: people's names out of pushes older than NAMES_DAYS, pushes older than PUSH_DAYS deleted. */
export async function clearOldPushes({ batch = 200 } = {}) {
  let cleared = 0
  for (;;) {
    const rows = await systemSql`
      SELECT id, tenant_id, body FROM delivery_app_pushes
       WHERE names_cleared_at IS NULL AND received_at < now() - make_interval(days => ${NAMES_DAYS}) ORDER BY received_at LIMIT ${batch}`
    for (const r of rows) {
      await systemSql`UPDATE delivery_app_pushes SET body = ${systemSql.json(withoutPeople(r.body))}, names_cleared_at = now() WHERE id = ${r.id} AND tenant_id = ${r.tenant_id}`
    }
    cleared += rows.length
    if (rows.length < batch) break
  }
  const gone = await systemSql`DELETE FROM delivery_app_pushes WHERE received_at < now() - make_interval(days => ${PUSH_DAYS}) RETURNING id`
  return { cleared, deleted: gone.length }
}
