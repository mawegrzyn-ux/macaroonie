// The simulator's own record of what it did (docs/SIMULATOR.md D7): the
// bookings with their status times, the checks with their lines, payments,
// kitchen rounds, and every event with its answer. Reconciliation compares
// this, and the scenario, with what Macaroonie reports.

import { vatIncluded } from '../../shared/orderPricing.js'

/** Statuses that free a table (the server's booking_is_occupying(), migration 070). */
export const FREEING = new Set(['cancelled', 'no_show', 'checked_out'])

export function makeLedger() {
  return {
    bookings: {},
    turnedAway: [],
    leftHolds: 0,
    checks: {},
    events: [],
    refused: [],
    failures: [],
    overlaps: [],
    maxSeq: 0,
  }
}

/** A booking made: by the widget (confirmed) or a walk-in (staff hold). */
export function addBooking(ledger, b, at = Date.now()) {
  const row = {
    id: b.id, source: b.source, plan_n: b.plan_n ?? null, name: b.name || null, covers: b.covers,
    table_id: b.table_id ?? null, combination_id: b.combination_id ?? null,
    starts_at: b.starts_at ?? null, ends_at: b.ends_at ?? null,
    made_at: at, freed_at: null, statuses: [{ status: b.status || 'confirmed', at }], check_id: null,
  }
  ledger.bookings[b.id] = row
  return row
}

export function lastStatus(b) {
  return b.statuses[b.statuses.length - 1]?.status ?? null
}

export function setBookingStatus(ledger, id, status, at = Date.now()) {
  const b = ledger.bookings[id]
  if (!b) throw new Error('No such booking in the ledger: ' + id)
  b.statuses.push({ status, at })
  if (FREEING.has(status) && b.freed_at == null) b.freed_at = at
  return b
}

/** Takes the server's place for a booking (a widget hold may have moved it). */
export function placeBooking(ledger, row) {
  const b = ledger.bookings[row.id]
  if (!b) return null
  b.table_id = row.table_id ?? null
  b.combination_id = row.combination_id ?? null
  b.starts_at = toIso(row.starts_at)
  b.ends_at = toIso(row.ends_at)
  return b
}

const toIso = v => (v == null ? null : new Date(v).toISOString())

export function addCheck(ledger, c) {
  ledger.checks[c.id] = {
    id: c.id, mode: c.mode, device: c.device, table_id: c.table_id ?? null, covers: c.covers ?? null,
    booking_id: c.booking_id ?? null, server_id: c.server_id, order_type_id: c.order_type_id,
    revenue_stream_id: c.revenue_stream_id, number: c.number ?? null, order_no: c.order_no ?? null,
    plan: c.plan || null, opened: false, closed: false,
    lines: [], rounds: [], kitchen: [], payments: [],
  }
  if (c.booking_id && ledger.bookings[c.booking_id]) ledger.bookings[c.booking_id].check_id = c.id
  return ledger.checks[c.id]
}

/**
 * Records a POST /pos-api/events answer against what was sent. Returns one
 * entry per event; refused ones also go on ledger.refused (D12: never resent).
 */
export function recordResults(ledger, device, events, answer) {
  const results = Array.isArray(answer?.results) ? answer.results : []
  const out = []
  events.forEach((e, i) => {
    const r = results.find(x => x && x.id === e.id) || results[i] || null
    const entry = {
      id: e.id, type: e.type, check_id: e.check_id || e.payload?.order_id || null, device,
      ok: !!r?.ok, seq: r?.seq != null ? Number(r.seq) : null, duplicate: !!r?.duplicate,
      day_id: r?.assigned?.day_id ?? null,
      code: r && !r.ok ? (r.code ?? null) : r ? null : 'no_answer',
      error: r && !r.ok ? (r.error ?? null) : r ? null : 'No answer for this event',
    }
    if (entry.seq != null && entry.seq > ledger.maxSeq) ledger.maxSeq = entry.seq
    ledger.events.push(entry)
    if (!entry.ok) ledger.refused.push(entry)
    out.push(entry)
  })
  return out
}

/** A step that could not finish (a refused event or an unexpected answer). */
export function addFailure(ledger, who, step, error) {
  ledger.failures.push({ who, step, error: String(error?.message || error) })
}

const sum = (list, f) => list.reduce((s, x) => s + f(x), 0)

export function checkTotal(c) { return sum(c.lines, l => l.qty * l.unit_price) }
export function checkPaid(c) { return sum(c.payments, p => p.amount) }
export function checkTips(c) { return sum(c.payments, p => p.tip || 0) }

/**
 * What the Z should say, from the ledger alone: closed checks, covers, the
 * total, each tender's count, amount and tips, the cash expected, and the
 * VAT per rate (each line's VAT inside its price, summed per rate, as the
 * till's checkTotals() does; shared/orderPricing.js vatIncluded()).
 */
export function expectedDay(ledger) {
  const closed = Object.values(ledger.checks).filter(c => c.closed)
  const tenders = {}
  const vat = {}
  for (const c of closed) {
    for (const p of c.payments) {
      const t = tenders[p.tender] || (tenders[p.tender] = { count: 0, amount: 0, tips: 0 })
      t.count++
      t.amount += p.amount
      t.tips += p.tip || 0
    }
    for (const l of c.lines) {
      const key = String(l.vat_rate)
      vat[key] = (vat[key] || 0) + vatIncluded(l.qty * l.unit_price, l.vat_rate)
    }
  }
  const cash = tenders.cash || { amount: 0, tips: 0 }
  return {
    closed: closed.length,
    covers: sum(closed, c => Number(c.covers) || 0),
    total: sum(closed, checkTotal),
    tips: sum(closed, checkTips),
    tenders,
    cash_expected: cash.amount + cash.tips,
    vat,
    vat_total: sum(Object.values(vat), v => v),
  }
}

/** The tables a booking takes: a combination's members, else its table; never the Unallocated table. */
export function physicalTables(b, combos = {}, unallocated = new Set()) {
  const ids = b.combination_id && combos[b.combination_id]?.length ? combos[b.combination_id] : b.table_id ? [b.table_id] : []
  return ids.filter(id => !unallocated.has(id))
}

/**
 * Pairs of bookings that share a table at the same time. With byTimes, a
 * pair counts only when both occupied at once by the ledger's own times
 * (made_at until freed_at): a table freed early by a checkout may rightly
 * take a walk-in before the first booking's end.
 */
export function findOverlaps(list, { combos = {}, unallocated = new Set(), byTimes = false } = {}) {
  const out = []
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j]
      if (!a.starts_at || !a.ends_at || !b.starts_at || !b.ends_at) continue
      const as = Date.parse(a.starts_at), ae = Date.parse(a.ends_at)
      const bs = Date.parse(b.starts_at), be = Date.parse(b.ends_at)
      if (!(as < be && bs < ae)) continue
      if (byTimes) {
        const af = a.freed_at ?? Infinity, bf = b.freed_at ?? Infinity
        if (!(a.made_at < bf && b.made_at < af)) continue
      }
      const ta = physicalTables(a, combos, unallocated)
      const tb = new Set(physicalTables(b, combos, unallocated))
      const shared = ta.filter(t => tb.has(t))
      if (shared.length) out.push({ a: a.id, b: b.id, tables: shared })
    }
  }
  return out
}
