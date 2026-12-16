// The chain's and the run's own checks (docs/SIMULATOR.md 9.7): C1 the
// chain's set-up, C2 the group figures, C3 every venue, K1 the clock and P1
// the processes. Pure, like reconcile.mjs: every input is passed in, so the
// tests can feed readings with faults put in.

import { nextOpenDay, weekdayOf } from './clock.mjs'
import { addDays } from '../../shared/localInfo.js'

export const RUN_CHECKS = [
  ['C1', 'Chain set-up'],
  ['C2', 'Group figures'],
  ['C3', 'Every venue'],
  ['K1', 'Clock'],
  ['P1', 'Processes'],
]

const num = v => Number(v) || 0
/** Pounds (as the reports engine gives money) to whole pence. */
export const pence = v => Math.round(num(v) * 100)

/**
 * C1. One tenant; GET /api/venues holds exactly the venues made, with their
 * names and slugs (and the tenant's id where the row has one); one menu,
 * tenant-wide, published, named by every venue's stream; every tenant-level
 * call answered as expected and every chain step finished.
 * planned: the venues the run meant to make; made: [{ n, id, name, slug }];
 * venues, menus: the answers (undefined when not read); menuLive: the live
 * read's status; streams: [{ n, menu_ids }] (each venue's stream in its
 * snapshot, null when not found); errors: the chain's own HTTP errors;
 * failures: the chain's own failed steps.
 */
export function checkC1({ tenantId = null, planned = 0, made = [], venues, menus, menuId = null, menuLive, streams = [], errors = [], failures = [] }) {
  const out = []
  const miss = (what, expected, actual, ids = [], extra = {}) => out.push({ check: 'C1', what, expected, actual, ids, ...extra })
  if (!tenantId) miss('the tenant', 'made', 'not made')
  if (made.length !== planned) miss('venues set up', planned, made.length, made.map(v => v.id))
  if (venues === undefined) miss('read back: the venues', 'read', 'not read')
  else {
    const rows = Array.isArray(venues) ? venues : []
    const byId = new Map(rows.map(r => [r.id, r]))
    for (const v of made) {
      const r = byId.get(v.id)
      const tag = { venue: v.n }
      if (!r) { miss('a venue made is listed', v.id, null, [v.id], tag); continue }
      if (r.name !== v.name) miss('the venue\'s name', v.name, r.name, [v.id], tag)
      if (r.slug !== v.slug) miss('the venue\'s slug', v.slug, r.slug, [v.id], tag)
      if (r.tenant_id !== undefined && r.tenant_id !== tenantId) miss('the venue is the tenant\'s', tenantId, r.tenant_id, [v.id], tag)
    }
    for (const r of rows) if (!made.some(v => v.id === r.id)) miss('a venue the simulator did not make', null, r.id + ' ' + (r.name || ''), [r.id])
  }
  if (menus === undefined) miss('read back: the menus', 'read', 'not read')
  else {
    const rows = Array.isArray(menus) ? menus : []
    if (rows.length !== 1) miss('menus in the tenant', 1, rows.length, rows.map(m => m.id))
    const m = rows.find(x => x.id === menuId)
    if (!m) miss('the chain\'s menu is listed', menuId, null)
    else if (m.venue_id != null) miss('the menu is tenant-wide (no venue)', null, m.venue_id, [m.id])
  }
  if (menuLive === undefined) miss('read back: the live menu', 'read', 'not read')
  else if (menuLive !== 200) miss('the menu is published (its live version reads)', 200, menuLive, [menuId])
  for (const s of streams) {
    if (!s.menu_ids) miss('the venue\'s revenue stream is in its till set-up', 'a stream', null, [], { venue: s.n })
    else if (!s.menu_ids.includes(menuId)) miss('the venue\'s stream names the chain\'s menu', menuId, s.menu_ids, [], { venue: s.n })
  }
  for (const e of errors) miss('an expected answer to ' + e.method + ' ' + e.path, 'expected', e.status + (e.error ? ' ' + e.error : ''), [e.actor])
  for (const f of failures) miss('a chain step finished: ' + f.step, 'done', f.error, [f.who])
  return out
}

/** Whether a forecast mark on the venue's trading day is acceptable for the till (or the kiosk): final, or "so far" on the day itself. */
export function tillMarkOk(row, channel = 'till') {
  if (!row) return true
  if (row.final === true) return true
  const m = row.waiting?.[channel]
  return m === undefined || m === true || m === 'so far'
}

/**
 * C2. Per venue, the ledger (closed checks: sales with VAT in, count, covers;
 * the cash expected) equals the forecast reader's till channel on its
 * business date and the reports engine's till.checks (net sales, total,
 * checks, guests) and till.days (days closed, cash expected); with online
 * in `channels` (S3a), the online orders placed equal the reader's online
 * channel and the venue's total is both; with kiosk (S3a), the till channel
 * is the checks not from a kiosk and the kiosk channel the kiosk's checks
 * (the reader tells them apart by the check's server: channelSalesSvc.js);
 * each reader's group total equals the sum of the ledgers. The till's (and
 * the kiosk's) forecast mark is final, or "so far" on the venue's trading day
 * today (the reader marks every channel so on the venue's today), nothing else.
 * venues: [{ n, id, name, date, expected: { closed, covers, total, cash_expected },
 * online: { orders, total, dates }, kiosk: { orders, total } }]; forecast: the /api/forecast/sales
 * answer; reports: { checks: { rows, totals }, days: { rows, totals } } by
 * 'venue.name'.
 */
export function checkC2({ venues = [], forecast, reports, channels = ['till'] }) {
  const out = []
  const miss = (what, expected, actual, ids = [], extra = {}) => out.push({ check: 'C2', what, expected, actual, ids, ...extra })
  const sum = f => venues.reduce((s, v) => s + num(f(v)), 0)
  const dated = venues.filter(v => v.date)
  const withOnline = channels.includes('online')
  const withKiosk = channels.includes('kiosk')
  const onlineOf = v => (withOnline ? num(v.online?.total) : 0)
  const kioskOf = v => (withKiosk ? num(v.kiosk?.total) : 0)
  // The till channel: every closed check less the kiosk's (the Z holds both).
  const tillOf = v => num(v.expected?.total) - kioskOf(v)
  for (const v of venues) if (!v.date && num(v.expected?.closed)) miss('the business date of the venue\'s closed day', 'a date', null, [v.id], { venue: v.n })
  for (const v of withOnline ? dated : []) {
    const other = (v.online?.dates || []).filter(d => d !== v.date)
    if (other.length) miss('online orders on the venue\'s closed day', v.date, other, [v.id], { venue: v.n })
  }

  if (forecast === undefined) miss('read back: the forecast reader', 'read', 'not read')
  else if (forecast?.sees_sales === false) miss('the forecast reader shows sales', true, false)
  else {
    const days = forecast?.days || {}
    for (const v of dated) {
      const tag = { venue: v.n }
      const row = days[v.date]?.venues?.[v.id]
      const want = tillOf(v)
      const wantOnline = onlineOf(v)
      const wantKiosk = kioskOf(v)
      const all = want + wantOnline + wantKiosk
      if (!row) {
        if (all) miss('the forecast reader has the venue\'s day (' + v.date + ')', all, null, [v.id], tag)
        continue
      }
      if (num(row.channels?.till) !== want) miss('the till channel (pence, forecast reader' + (withKiosk ? ': table and counter checks' : '') + ')', want, num(row.channels?.till), [v.id], tag)
      if (withKiosk && num(row.channels?.kiosk) !== wantKiosk) miss('the kiosk channel (pence, forecast reader: the kiosk\'s checks)', wantKiosk, num(row.channels?.kiosk), [v.id], tag)
      if (withOnline && num(row.channels?.online) !== wantOnline) miss('the online channel (pence, forecast reader: the orders placed)', wantOnline, num(row.channels?.online), [v.id], tag)
      for (const [ch, p] of Object.entries(row.channels || {})) {
        if (!channels.includes(ch) && num(p)) miss('a channel the simulator did not sell through: ' + ch, 0, num(p), [v.id], tag)
      }
      if (num(row.total_pence) !== all) miss('the venue\'s total (pence, forecast reader)', all, num(row.total_pence), [v.id], tag)
      if (!tillMarkOk(row)) miss('the till\'s mark (final, or so far on the day itself)', 'final or so far', row.waiting?.till ?? row.final, [v.id], tag)
      if (withKiosk && v.kiosk && !tillMarkOk(row, 'kiosk')) miss('the kiosk\'s mark (final, or so far on the day itself)', 'final or so far', row.waiting?.kiosk ?? row.final, [v.id], tag)
    }
    const group = [...new Set(dated.map(v => v.date))].reduce((s, d) => s + num(days[d]?.channels?.till), 0)
    if (group !== sum(tillOf)) miss('the group\'s till channel (pence, forecast reader) is the sum of the venues', sum(tillOf), group)
    if (withKiosk) {
      const groupKiosk = [...new Set(dated.map(v => v.date))].reduce((s, d) => s + num(days[d]?.channels?.kiosk), 0)
      if (groupKiosk !== sum(kioskOf)) miss('the group\'s kiosk channel (pence, forecast reader) is the sum of the venues', sum(kioskOf), groupKiosk)
    }
    if (withOnline) {
      const groupOnline = [...new Set(dated.map(v => v.date))].reduce((s, d) => s + num(days[d]?.channels?.online), 0)
      if (groupOnline !== sum(onlineOf)) miss('the group\'s online channel (pence, forecast reader) is the sum of the venues', sum(onlineOf), groupOnline)
    }
  }

  if (reports === undefined) miss('read back: the reports', 'read', 'not read')
  else {
    const byName = list => new Map((list || []).map(r => [r['venue.name'] ?? r.venue_name ?? r.venue, r]))
    const checks = byName(reports.checks?.rows)
    const days = byName(reports.days?.rows)
    for (const v of venues) {
      const tag = { venue: v.n }
      const e = v.expected || {}
      const c = checks.get(v.name)
      if (!c) { if (num(e.closed)) miss('a till.checks row for the venue', v.name, null, [v.id], tag) }
      else {
        if (num(c.checks) !== num(e.closed)) miss('checks closed (till.checks)', num(e.closed), num(c.checks), [v.id], tag)
        if (num(c.guests) !== num(e.covers)) miss('guests (till.checks)', num(e.covers), num(c.guests), [v.id], tag)
        if (pence(c.net_sales) !== num(e.total)) miss('net sales (pence, till.checks)', num(e.total), pence(c.net_sales), [v.id], tag)
        if (pence(c.total_sales) !== num(e.total)) miss('total sales (pence, till.checks)', num(e.total), pence(c.total_sales), [v.id], tag)
      }
      const d = days.get(v.name)
      if (!d) { if (v.date) miss('a till.days row for the venue', v.name, null, [v.id], tag) }
      else {
        if (num(d.days_closed) !== (v.date ? 1 : 0)) miss('days closed (till.days)', v.date ? 1 : 0, num(d.days_closed), [v.id], tag)
        if (pence(d.expected_total) !== num(e.cash_expected)) miss('cash expected (pence, till.days)', num(e.cash_expected), pence(d.expected_total), [v.id], tag)
      }
    }
    for (const name of checks.keys()) if (!venues.some(v => v.name === name)) miss('a till.checks row for a venue the simulator did not make', null, name)
    for (const name of days.keys()) if (!venues.some(v => v.name === name)) miss('a till.days row for a venue the simulator did not make', null, name)
    const ct = reports.checks?.totals
    if (ct) {
      if (num(ct.checks) !== sum(v => v.expected?.closed)) miss('the group\'s checks (till.checks) are the sum of the venues', sum(v => v.expected?.closed), num(ct.checks))
      if (num(ct.guests) !== sum(v => v.expected?.covers)) miss('the group\'s guests (till.checks) are the sum of the venues', sum(v => v.expected?.covers), num(ct.guests))
      if (pence(ct.net_sales) !== sum(v => v.expected?.total)) miss('the group\'s net sales (pence, till.checks) are the sum of the venues', sum(v => v.expected?.total), pence(ct.net_sales))
    }
    const dt = reports.days?.totals
    if (dt && pence(dt.expected_total) !== sum(v => v.expected?.cash_expected)) {
      miss('the group\'s cash expected (pence, till.days) is the sum of the venues', sum(v => v.expected?.cash_expected), pence(dt.expected_total))
    }
  }
  return out
}

/**
 * C3. Every venue passed A1 to A7, A10 and A11; each venue that did not is named
 * with the checks it failed. There is no floor: every venue must pass (9.7).
 * venues: [{ n, name, checks: [{ id, ok }] }].
 */
export function checkC3({ venues = [] }) {
  const out = []
  for (const v of venues) {
    const failed = (v.checks || []).filter(c => !c.ok).map(c => c.id)
    if (!(v.checks || []).length) failed.push('not checked')
    if (failed.length) out.push({ check: 'C3', what: v.name + ' passed A1 to A7, A10 and A11', expected: 'all passed', actual: 'failed ' + failed.join(', '), ids: [], venue: v.n })
  }
  return out
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/**
 * K1. Each base's clock within limitMs of the runner's at the start and the
 * end (skews: { start, end }, each a list of { base, skew_ms }). With a
 * scenario `clock` (the same-day service date): per venue, the bookings'
 * service date equals the business date of the day closed, on the weekday
 * asked. Without one (S1's next-open-day date): per venue, the bookings are on
 * the venue's next open day after its calendar date when they were made
 * (booked_on), and the day closed is that date's trading day, or the day
 * before when the run started before the trading day turned (early_hours:
 * sales then land on yesterday's trading day; the report keeps the warning).
 * venues: [{ n, name, service_date, business_date, booked_on, early_hours, open_days }].
 */
export function checkK1({ clock = null, skews = {}, venues = [], limitMs = 5000 }) {
  const out = []
  const miss = (what, expected, actual, extra = {}) => out.push({ check: 'K1', what, expected, actual, ids: [], ...extra })
  for (const when of ['start', 'end']) {
    const readings = skews[when]
    if (!readings) { miss('the clocks read at the ' + when, 'read', 'not read'); continue }
    for (const r of readings) {
      if (r.skew_ms == null) miss(`${r.base}'s clock at the ${when}`, 'a Date header', null)
      else if (Math.abs(r.skew_ms) > limitMs) miss(`${r.base}'s clock at the ${when} (ms from the runner's)`, `at most ${limitMs}`, r.skew_ms)
    }
  }
  for (const v of venues) {
    const tag = { venue: v.n }
    if (!v.service_date) { miss('the bookings\' service date', 'a date', null, tag); continue }
    if (!v.business_date) { miss('the business date of the day closed', 'a closed day', 'not read', tag); continue }
    if (clock) {
      if (v.service_date !== v.business_date) miss('bookings and sales on one date (service date against business date)', v.business_date, v.service_date, tag)
      const wd = weekdayOf(v.business_date)
      if (wd !== clock.weekday) miss('the business date is on the weekday asked', DAYS[clock.weekday - 1], DAYS[wd - 1] + ' ' + v.business_date, tag)
    } else {
      if (!v.booked_on) { miss('the venue\'s date when the bookings were made', 'a date', null, tag); continue }
      const want = nextOpenDay(v.booked_on, v.open_days || [1, 2, 3, 4, 5, 6, 7])
      if (v.service_date !== want) miss('the bookings are on the next open day after ' + v.booked_on, want, v.service_date, tag)
      const days = v.early_hours ? [addDays(v.booked_on, -1), v.booked_on] : [v.booked_on]
      if (!days.includes(v.business_date)) {
        miss('the day closed is the trading day of ' + v.booked_on + (v.early_hours ? ' (or the day before: the run started before the trading day turned)' : ''), days.join(' or '), v.business_date, tag)
      }
    }
  }
  return out
}

/**
 * P1. Every base answered the probe and /api/health with 200 at the end and
 * served calls. With two or more bases, each venue's till and kitchen screen
 * were on different bases and its A5 passed (so the kitchen heard the till
 * across the Redis relay); with three or more, its till and counter too (the
 * sequencer's locks tried across processes). From S3a, with two or more
 * bases, a venue with an online order placed on another base than its
 * kitchen screen had its A10 pass (the order reached the kitchen across
 * processes). A venue whose orders placed were all on the kitchen screen's
 * base is not a fault (the guests off it failed at payment or were turned
 * away): p1Untried() names it for the report. bases: [{ base, probe,
 * health_at_end, calls }]; venues: [{ n, till, kitchen, counter, a5_ok,
 * online_bases, a10_ok }], each device's base index and the bases online
 * orders were placed on.
 */
export function checkP1({ bases = [], venues = [] }) {
  const out = []
  const miss = (what, expected, actual, extra = {}) => out.push({ check: 'P1', what, expected, actual, ids: [], ...extra })
  if (!bases.length) miss('the bases', 'at least one', 0)
  for (const b of bases) {
    if (b.probe !== 200) miss(b.base + ' answered the probe', 200, b.probe ?? null)
    if (b.health_at_end !== 200) miss(b.base + ' answered /api/health at the end', 200, b.health_at_end ?? null)
    if (!(b.calls > 0)) miss(b.base + ' served calls', 'at least one', b.calls ?? 0)
  }
  const n = bases.length
  for (const v of venues) {
    const tag = { venue: v.n }
    if (n >= 2) {
      if (v.till === v.kitchen) miss('the till and the kitchen screen on different bases', 'different', 'both on base ' + v.till, tag)
      else if (!v.a5_ok) miss('A5 passed with the kitchen screen on another base than the till', 'A5 ok', 'A5 failed', tag)
      const online = v.online_bases || []
      if (online.some(b => b !== v.kitchen) && !v.a10_ok) miss('A10 passed with online orders placed on another base than the kitchen screen', 'A10 ok', 'A10 failed', tag)
    }
    if (n >= 3 && v.till === v.counter) miss('the till and the counter on different bases', 'different', 'both on base ' + v.till, tag)
  }
  return out
}

/**
 * The venues where P1's online part was not tried (9.14): with two or more
 * bases, online orders placed, but every one on the kitchen screen's base,
 * so none crossed processes there. Online guests are pinned so that guest 1
 * is off that base (pinOf), so this happens only when the guests off it all
 * failed at payment, were turned away or were not placed (the last is A10's
 * fault). Not a fault itself: the report names them on P1's row. Takes
 * checkP1's input; returns venue tags ('v03').
 */
export function p1Untried({ bases = [], venues = [] }) {
  if (bases.length < 2) return []
  return venues
    .filter(v => (v.online_bases || []).length && !v.online_bases.some(b => b !== v.kitchen))
    .map(v => 'v' + String(v.n).padStart(2, '0'))
}

/**
 * The check rows ({ id, name, ok, mismatches }) for a list of mismatches.
 * untried: P1's venues whose online part was not tried (p1Untried()), on
 * P1's row as online_not_tried when there are any.
 */
export function runCheckRows(mismatches, { untried = [] } = {}) {
  return RUN_CHECKS.map(([id, name]) => {
    const count = mismatches.filter(m => m.check === id).length
    return { id, name, ok: count === 0, mismatches: count, ...(id === 'P1' && untried.length ? { online_not_tried: untried } : {}) }
  })
}

/**
 * The group's figures for the report (chain.totals): the ledgers summed, the
 * forecast reader's till and online channels and total on the venues' days,
 * and the reports engine's totals, all in pence. Inputs as checkC2's; a
 * reader not read is null. The online keys only when a venue has online
 * orders planned (its `online`), the kiosk keys (with the till channel's own
 * sales, the checks not from a kiosk) only when a venue has kiosk orders
 * planned (its `kiosk`), so a run without them keeps S2's shape.
 */
export function groupFigures({ venues = [], forecast, reports }) {
  const sum = f => venues.reduce((s, v) => s + num(f(v)), 0)
  const withOnline = venues.some(v => v.online)
  const withKiosk = venues.some(v => v.kiosk)
  const days = forecast?.days || {}
  const dates = [...new Set(venues.map(v => v.date).filter(Boolean))]
  const ct = reports?.checks?.totals || {}
  const dt = reports?.days?.totals || {}
  return {
    ledger: {
      closed: sum(v => v.expected?.closed), covers: sum(v => v.expected?.covers),
      total: sum(v => v.expected?.total), cash_expected: sum(v => v.expected?.cash_expected),
      ...(withOnline ? { online_orders: sum(v => v.online?.orders), online: sum(v => v.online?.total) } : {}),
      ...(withKiosk ? { till: sum(v => num(v.expected?.total) - num(v.kiosk?.total)), kiosk_orders: sum(v => v.kiosk?.orders), kiosk: sum(v => v.kiosk?.total) } : {}),
    },
    forecast: forecast == null ? null : {
      till: dates.reduce((s, d) => s + num(days[d]?.channels?.till), 0),
      ...(withOnline ? { online: dates.reduce((s, d) => s + num(days[d]?.channels?.online), 0) } : {}),
      ...(withKiosk ? { kiosk: dates.reduce((s, d) => s + num(days[d]?.channels?.kiosk), 0) } : {}),
      total: dates.reduce((s, d) => s + num(days[d]?.total_pence), 0),
      so_far: dates.some(d => !!days[d]?.so_far),
    },
    reports: reports == null ? null : {
      checks: num(ct.checks), guests: num(ct.guests), net_sales: pence(ct.net_sales), total_sales: pence(ct.total_sales),
      days_closed: num(dt.days_closed), cash_expected: pence(dt.expected_total),
    },
  }
}
