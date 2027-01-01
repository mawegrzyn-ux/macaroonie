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
  orderFromPush, refundFromPush, dayFromPush, summariseDay, withoutPeople, momentOf,
} from '../../../shared/deliveryApps.js'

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
export async function takePush(link, sent, { now = new Date() } = {}) {
  const { tenant_id: tenantId, venue_id: venueId } = link
  const refuse = async message => { await noteError(tenantId, venueId, message); throw new PushError(message) }
  if (!sent || typeof sent !== 'object' || Array.isArray(sent)) return refuse('Send a JSON object with report_date and sources.')
  const body = storable(sent)
  const reportDate = isDay(body.report_date) ? body.report_date : null
  const [push] = await withTenant(tenantId, tx => tx`
    INSERT INTO delivery_app_pushes (tenant_id, venue_id, report_date, body)
    VALUES (${tenantId}, ${venueId}, ${reportDate}::date, ${tx.json(body)}) RETURNING id`)
  let result = null, problem = null
  try {
    if (!reportDate) throw new PushError('report_date must be a day, such as 2027-01-31.')
    if (reportDate > addDays(now.toISOString().slice(0, 10), 1)) throw new PushError('report_date is in the future.')
    if (!body.sources || typeof body.sources !== 'object' || Array.isArray(body.sources)) throw new PushError('sources is missing.')
    result = await withTenant(tenantId, tx => readPush(tx, { link, body, reportDate, now }))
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
    const [before] = await tx`SELECT * FROM delivery_app_days WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND source = ${source} AND report_date = ${reportDate}::date`
    const older = !!(before?.generated_at && generated && new Date(before.generated_at) > new Date(generated))
    if (!older) newer++
    // Nor does "signed out" wipe a day that was read before.
    if (!older && !(before?.status === 'ok' && d.status !== 'ok')) {
      const figures = ['gross_pence', 'net_pence', 'app_orders', 'app_cancelled']
      const n = Object.fromEntries(figures.map(k => [k, d[k] ?? before?.[k] ?? null]))
      await tx`
        INSERT INTO delivery_app_days (tenant_id, venue_id, source, report_date, status, orders_given, refunds_given, gross_pence, net_pence, app_orders, app_cancelled, generated_at)
        VALUES (${tenantId}, ${venueId}, ${source}, ${reportDate}::date, ${d.status}, ${d.orders_given || !!before?.orders_given}, ${d.refunds_given || !!before?.refunds_given},
                ${n.gross_pence}, ${n.net_pence}, ${n.app_orders}, ${n.app_cancelled}, ${generated})
        ON CONFLICT (venue_id, source, report_date) DO UPDATE SET
          status = EXCLUDED.status, orders_given = EXCLUDED.orders_given, refunds_given = EXCLUDED.refunds_given, gross_pence = EXCLUDED.gross_pence, net_pence = EXCLUDED.net_pence,
          app_orders = EXCLUDED.app_orders, app_cancelled = EXCLUDED.app_cancelled,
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
            ...next, items: tx.json(items), report_date: reportDate, generated_at: generated,
            missing_since: older ? now : null, // the newer copy didn't have it
          })}`
        out.added++
        touched.add(dayOf(o.placed_at))
        continue
      }
      await tx`
        UPDATE delivery_app_orders
           SET ${tx({ ...next, items: tx.json(items), placed_at: o.placed_at, report_date: reportDate, generated_at: generated ?? old.generated_at })},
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
        INSERT INTO delivery_app_refunds ${tx({ tenant_id: tenantId, venue_id: venueId, source, seq, ...f, report_date: reportDate, generated_at: generated })}
        ON CONFLICT (venue_id, source, order_number, refunded_on, seq) DO UPDATE SET
          refunded_at = EXCLUDED.refunded_at, status = COALESCE(EXCLUDED.status, delivery_app_refunds.status),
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
           (SELECT min(p.report_date)::text FROM delivery_app_pushes p WHERE p.tenant_id = l.tenant_id AND p.venue_id = l.venue_id) AS first_report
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
         AND o.placed_at < r.refunded_at + interval '1 day' AND o.placed_at > r.refunded_at - interval '60 days'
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
