// The checks (docs/SIMULATOR.md section 5 and 9.7, A1 to A7, A10 online
// orders and A11 kiosk orders): what the simulator did
// (the ledger) and the scenario against what Macaroonie reports (read back
// through the same doors). Pure: every input is passed in, so the tests can
// feed recorded answers with faults put in.
//
// An input the read-back did not reach is undefined (an empty list means it
// was read and empty). Each check then reports what it could not read once,
// and skips the comparisons that need it, so a run stopped before the
// read-back names its real fault instead of a mismatch per booking and check.

import { vatIncluded } from '../../shared/orderPricing.js'
import { checkTotal, checkPaid, checkTips, expectedDay, findOverlaps, kioskPlaced, lastStatus, onlinePlaced } from './ledger.mjs'
import { outcomeFloor } from './scenario.mjs'

export const CHECKS = [
  ['A1', 'Set-up'],
  ['A2', 'Bookings'],
  ['A3', 'Checks'],
  ['A4', 'Events'],
  ['A5', 'Kitchen'],
  ['A6', 'The Z'],
  ['A7', 'HTTP'],
  ['A10', 'Online'],
  ['A11', 'Kiosk'],
]

/** Online order statuses that count as a sale (the forecast reader's, onlineSalesSvc.js OWN_COUNTED). */
export const ONLINE_COUNTED = new Set(['placed', 'accepted', 'preparing', 'ready', 'completed'])
/** The only domain a simulated guest's email may have (D-g). */
export const SIM_MAIL = '@sim.invalid'
const isSimMail = v => typeof v === 'string' && v.toLowerCase().endsWith(SIM_MAIL)

const n = v => Number(v) || 0

/**
 * Each check's inputs from the read-back, with the words for one it could
 * not read, and (online's) whether the scenario needs it.
 */
const online = s => (s?.guests?.online || 0) > 0
const kiosk = s => (s?.guests?.kiosk || 0) > 0
const INPUTS = [
  ['A1', 'setup', 'the set-up snapshot'],
  ['A1', 'config', 'the till config'],
  ['A2', 'bookings', 'the bookings'],
  ['A3', 'checks', 'the checks'],
  ['A3', 'states', 'the check states'],
  ['A4', 'conflicts', 'the conflicts'],
  ['A5', 'kitchenOrders', 'the kitchen orders'],
  ['A5', 'syncSeq', 'the till sync'],
  ['A6', 'day', 'the day report'],
  ['A1', 'ordering', 'the ordering settings', online],
  ['A10', 'online', 'the online orders', online],
  ['A10', 'emails', 'the email log', online],
  ['A11', 'kiosk', 'the kiosks\' set-up and card machine attempts', kiosk],
]

export function reconcile({ scenario, ledger, read, httpErrors = [] }) {
  const mismatches = []
  const miss = (check, what, expected, actual, ids = []) => mismatches.push({ check, what, expected, actual, ids })
  const has = key => read[key] !== undefined

  // ── Not read: once per check, naming each input it lacks ──
  for (const [id] of CHECKS) {
    const lacking = INPUTS.filter(([check, key, , when]) => check === id && (!when || when(scenario)) && !has(key)).map(([, , words]) => words)
    if (lacking.length) miss(id, 'read back: ' + lacking.join(', '), 'read', 'not read')
  }

  // ── A1 Set-up ──
  if (has('setup')) {
    const ex = read.expect || {}
    const setup = read.setup || {}
    const stream = (setup.revenue_streams || []).find(s => s.id === ex.stream_id)
    if (!stream) miss('A1', 'the revenue stream is in the till set-up', ex.stream_id, null)
    else if (!(stream.menu_ids || []).includes(ex.menu_id)) miss('A1', 'the stream sells the menu', ex.menu_id, stream.menu_ids)
    const staffIds = new Set((setup.staff || []).filter(s => s.pos_role_id || s.role_id).map(s => s.id))
    for (const id of ex.staff_ids || []) if (!staffIds.has(id)) miss('A1', 'a staff member with a till role', id, null, [id])
    const deviceIds = new Set((setup.devices || []).filter(d => !d.revoked_at).map(d => d.id))
    for (const id of ex.device_ids || []) if (!deviceIds.has(id)) miss('A1', 'a linked device', id, null, [id])
    const tableIds = new Set((setup.tables || []).map(t => t.id))
    for (const id of ex.table_ids || []) if (!tableIds.has(id)) miss('A1', 'a table on the till', id, null, [id])
  }
  if (has('config')) {
    const dishes = (scenario.menu.sections || []).flatMap(s => s.items)
    const items = Object.values(read.config?.items || {})
    if (items.length !== dishes.length) miss('A1', 'dishes on the till', dishes.length, items.length)
    for (const d of dishes) {
      const found = items.filter(i => i.name === d.name)
      if (found.length !== 1) miss('A1', 'one till dish named ' + d.name, 1, found.length)
      else if (found[0].price_pence !== d.price_pence) miss('A1', 'price of ' + d.name, d.price_pence, found[0].price_pence, [found[0].id])
    }
    for (const i of items) if (!dishes.some(d => d.name === i.name)) miss('A1', 'a till dish the scenario has', null, i.name, [i.id])
  }
  for (const t of read.taxes || []) {
    if (t.vat_rate !== 20) miss('A1', 'VAT rate of ' + t.dish + ' (' + t.context + ')', 20, t.vat_rate)
    if (t.rate_name && t.rate_name !== 'Standard') miss('A1', 'tax rate of ' + t.dish + ' (' + t.context + ')', 'Standard', t.rate_name)
  }
  // Online ordering (S3a, 9.4 story 1): the settings as sent, both payment
  // methods kept (the PUT drops one it does not know), the menu online.
  if (online(scenario) && read.ordering) {
    const ex = read.expect || {}
    const got = read.ordering.settings || {}
    const sent = read.ordering.sent || {}
    if (got.is_enabled !== true) miss('A1', 'online ordering is on', true, got.is_enabled ?? null)
    for (const m of sent.payment_methods || []) if (!(got.payment_methods || []).includes(m)) miss('A1', 'the payment method ' + m + ' was kept', m, got.payment_methods ?? null)
    if (got.auto_accept !== true) miss('A1', 'online orders are accepted by themselves', true, got.auto_accept ?? null)
    if ((got.order_type_ids?.collection ?? null) !== (ex.collection_id ?? null)) miss('A1', 'online orders are the Collection order type', ex.collection_id ?? null, got.order_type_ids?.collection ?? null)
    if ((got.revenue_stream_id ?? null) !== (ex.stream_id ?? null)) miss('A1', 'online orders count under the venue\'s stream', ex.stream_id ?? null, got.revenue_stream_id ?? null)
    if (!(read.ordering.online_menus || []).includes(ex.menu_id)) miss('A1', 'the menu is online', ex.menu_id, read.ordering.online_menus ?? null)
  }
  // Kiosks (S3a, 9.4 story 5): each kiosk's config names the venue's stream
  // and its own test card machine, made at the venue.
  if (kiosk(scenario) && read.kiosk) {
    const ex = read.expect || {}
    const setup = read.kiosk.setup || []
    if (!setup.length) miss('A1', 'a kiosk at the venue', 'a kiosk', null)
    for (const k of setup) {
      if (k.stream_id !== (ex.stream_id ?? null)) miss('A1', k.key + ' sells the venue\'s stream', ex.stream_id ?? null, k.stream_id, [k.id])
      if (!(ex.card_readers || []).includes(k.reader)) miss('A1', k.key + '\'s card machine is one made at the venue', ex.card_readers || [], k.reader ?? null, [k.id])
      if (!k.card_machine || k.card_machine.id !== k.reader) miss('A1', k.key + '\'s config names its card machine', k.reader ?? null, k.card_machine?.id ?? null, [k.id])
      else if (!k.card_machine.test) miss('A1', k.key + '\'s card machine is a test one', true, false, [k.id])
    }
  }

  // ── A2 Bookings ──
  const mine = Object.values(ledger.bookings)
  const server = new Map((read.bookings || []).map(b => [b.id, b]))
  if (has('bookings')) {
    for (const b of mine) {
      const s = server.get(b.id)
      if (!s) { miss('A2', 'a booking made is listed', b.id, null, [b.id]); continue }
      if (s.status !== lastStatus(b)) miss('A2', 'booking status', lastStatus(b), s.status, [b.id])
      if (n(s.covers) !== n(b.covers)) miss('A2', 'booking covers', b.covers, s.covers, [b.id])
    }
    for (const s of read.bookings) if (!ledger.bookings[s.id]) miss('A2', 'a booking the simulator did not make', null, s.id, [s.id])
  }
  // The outcome floor: a server that offers no slot, or refuses every hold,
  // must not pass because no booking means no double booking.
  const floor = outcomeFloor(scenario)
  const widget = mine.filter(b => b.source === 'widget').length
  const walkIns = mine.filter(b => b.source === 'walk_in').length
  const away = ledger.turnedAway || []
  if (widget < floor.min_widget_bookings) miss('A2', 'widget bookings made (at least)', floor.min_widget_bookings, widget, away.map(t => t.who))
  if (walkIns < floor.min_walk_ins) miss('A2', 'walk-ins given a table (at least)', floor.min_walk_ins, walkIns, away.map(t => t.who))
  if (floor.max_turned_away != null && away.length > floor.max_turned_away) {
    miss('A2', 'guests turned away (at most)', floor.max_turned_away, away.length, away.map(t => t.who))
  }
  for (const o of ledger.overlaps || []) miss('A2', 'two occupying bookings on one table (' + o.when + ')', 'none', o.tables, [o.a, o.b])
  const combos = read.combos || {}
  const unallocated = new Set(read.unallocated || [])
  const finalRows = mine.map(b => {
    const s = server.get(b.id)
    return s ? { ...b, table_id: s.table_id ?? null, combination_id: s.combination_id ?? null, starts_at: new Date(s.starts_at).toISOString(), ends_at: new Date(s.ends_at).toISOString() } : b
  })
  for (const o of findOverlaps(finalRows, { combos, unallocated, byTimes: true })) {
    miss('A2', 'two bookings held one table at once (end of run)', 'none', o.tables, [o.a, o.b])
  }

  // ── A3 Checks ──
  const rows = new Map((read.checks || []).map(c => [c.id, c]))
  for (const c of Object.values(ledger.checks)) {
    if (!c.opened || !has('checks')) continue
    const r = rows.get(c.id)
    if (!r) { miss('A3', 'a check opened is on the server', c.id, null, [c.id]); continue }
    if (r.status !== (c.closed ? 'closed' : 'open')) miss('A3', 'check status', c.closed ? 'closed' : 'open', r.status, [c.id])
    if (n(r.covers) !== n(c.covers)) miss('A3', 'check covers', n(c.covers), n(r.covers), [c.id])
    if ((r.table_id ?? null) !== (c.table_id ?? null)) miss('A3', 'check table', c.table_id, r.table_id, [c.id])
    if (n(r.total) !== checkTotal(c)) miss('A3', 'check total', checkTotal(c), n(r.total), [c.id])
    if (n(r.paid) !== checkPaid(c)) miss('A3', 'check paid', checkPaid(c), n(r.paid), [c.id])
    if (n(r.tips) !== checkTips(c)) miss('A3', 'check tips', checkTips(c), n(r.tips), [c.id])
    if (!has('states')) continue
    const state = read.states[c.id]
    if (!state) { miss('A3', 'the check\'s state is readable', c.id, null, [c.id]); continue }
    const live = (state.lines || []).filter(l => l.status !== 'voided')
    if (live.length !== c.lines.length) miss('A3', 'lines on the check', c.lines.length, live.length, [c.id])
    for (const l of c.lines) {
      const s = live.find(x => x.id === l.id)
      if (!s) { miss('A3', 'a line sent is on the check', l.id, null, [c.id, l.id]); continue }
      if (s.item_id !== l.item_id || n(s.qty) !== l.qty || n(s.unit_price) !== l.unit_price || n(s.vat_rate) !== l.vat_rate) {
        miss('A3', 'a line as sent', { item_id: l.item_id, qty: l.qty, unit_price: l.unit_price, vat_rate: l.vat_rate },
          { item_id: s.item_id, qty: s.qty, unit_price: s.unit_price, vat_rate: s.vat_rate }, [c.id, l.id])
      }
    }
  }
  for (const r of read.checks || []) {
    if (!ledger.checks[r.id]?.opened) miss('A3', 'a check the simulator did not open', null, r.id, [r.id])
    else if (r.status === 'open') miss('A3', 'no check open at the end', 'closed', 'open', [r.id])
  }

  // ── A4 Events ──
  for (const e of ledger.refused || []) miss('A4', 'event accepted: ' + e.type, 'ok', (e.code || '') + ' ' + (e.error || ''), [e.id, e.check_id].filter(Boolean))
  for (const c of has('conflicts') ? read.conflicts : []) miss('A4', 'no conflicts at the venue', 'none', (c.type || '') + ': ' + (c.error || ''), [c.id])
  for (const f of ledger.failures || []) miss('A4', 'a step finished: ' + f.step, 'done', f.error, [f.who])

  // ── A5 Kitchen ──
  const orders = new Map((read.kitchenOrders || []).map(o => [o.id, o]))
  const station = read.station_id
  for (const c of has('kitchenOrders') ? Object.values(ledger.checks) : []) {
    const sent = c.rounds.flatMap(r => r.line_ids)
    if (!sent.length) continue
    const o = orders.get(c.id)
    if (!o) { miss('A5', 'a kitchen order for the check', c.id, null, [c.id]); continue }
    for (const id of sent) {
      const it = (o.items || []).find(i => i.id === id)
      if (!it) miss('A5', 'a sent line is on the kitchen order', id, null, [c.id, id])
      else if (!it.done?.[station]) miss('A5', 'a dish done at the station', 'done', 'not done', [c.id, id])
    }
    const live = (o.bumps || []).filter(b => b.station_id === station && !b.recalled_at)
    if (live.length !== c.kitchen.length) miss('A5', 'live bump records (one per round finished)', c.kitchen.length, live.length, [c.id])
    c.kitchen.forEach((k, i) => {
      const b = live[i]
      if (b && !!b.by_items !== (k.path === 'items')) miss('A5', 'how round ' + (i + 1) + ' was finished', k.path === 'items' ? 'by_items' : 'bumped', b.by_items ? 'by_items' : 'bumped', [c.id])
    })
  }
  const given = ledger.maxSeq
  for (const [name, s] of Object.entries(read.sockets || {})) {
    if (!(n(s.highest) >= given)) miss('A5', name + '\'s socket heard the last seq it was given', '>= ' + given, s.highest)
    if (read.syncSeq != null && n(s.highest) !== n(read.syncSeq)) miss('A5', name + '\'s socket heard the final seq', read.syncSeq, s.highest)
  }

  // ── A6 The Z ──
  const want = expectedDay(ledger)
  const day = read.day
  if (has('day') && !day) miss('A6', 'the day report', 'a report', null)
  else if (day) {
    const f = day.figures || {}
    if (!day.closed_at) miss('A6', 'the day is closed', 'closed', 'open', [day.id])
    if (n(f.counts?.closed) !== want.closed) miss('A6', 'closed checks', want.closed, n(f.counts?.closed))
    if (n(f.covers) !== want.covers) miss('A6', 'covers', want.covers, n(f.covers))
    if (n(f.sales?.total) !== want.total) miss('A6', 'sales total', want.total, n(f.sales?.total))
    const tenders = new Map((f.tenders || []).map(t => [t.tender, t]))
    for (const [k, t] of Object.entries(want.tenders)) {
      const got = tenders.get(k)
      if (!got) { miss('A6', 'tender ' + k, t, null); continue }
      if (n(got.count) !== t.count) miss('A6', k + ' count', t.count, n(got.count))
      if (n(got.amount) !== t.amount) miss('A6', k + ' amount', t.amount, n(got.amount))
      if (n(got.tips) !== t.tips) miss('A6', k + ' tips', t.tips, n(got.tips))
    }
    for (const [k, t] of tenders) if (!want.tenders[k] && (n(t.count) || n(t.amount))) miss('A6', 'a tender the simulator did not take', null, k)
    if (n(f.cash_expected) !== want.cash_expected) miss('A6', 'cash expected', want.cash_expected, n(f.cash_expected))
    const open = Array.isArray(f.open_checks) ? f.open_checks.length : n(f.open_checks)
    if (open !== 0) miss('A6', 'open checks', 0, open)
    const vat = new Map((f.vat || []).map(v => [String(n(v.rate)), n(v.vat)]))
    for (const [rate, v] of Object.entries(want.vat)) if (vat.get(rate) !== v) miss('A6', 'VAT at ' + rate + '%', v, vat.get(rate) ?? null)
    for (const [rate, v] of vat) if (!(rate in want.vat) && v) miss('A6', 'VAT at a rate the simulator did not use', 0, rate + '%: ' + v)
    const vatSum = [...vat.values()].reduce((s, v) => s + v, 0)
    if (vatSum !== n(f.sales?.vat_total)) miss('A6', 'VAT lines add up to the VAT total', n(f.sales?.vat_total), vatSum)
  }

  // ── A10 Online ──
  if (online(scenario)) checkOnline({ scenario, ledger, read, has, miss })

  // ── A11 Kiosk ──
  if (kiosk(scenario)) checkKiosk({ scenario, ledger, read, has, miss })

  // ── A7 HTTP ──
  for (const e of httpErrors) miss('A7', 'an expected answer to ' + e.method + ' ' + e.path, 'expected', e.status + (e.error ? ' ' + e.error : ''), [e.actor])

  const checks = CHECKS.map(([id, name]) => {
    const count = mismatches.filter(m => m.check === id).length
    return { id, name, ok: count === 0, mismatches: count }
  })
  return { checks, mismatches, expected: want }
}

/**
 * A10 (9.7): every order placed is in the day's list with the ledger's
 * lines, total and VAT, completed and paid by the planned method; a failed
 * demo payment left no placed order, no kitchen order and no sale; each
 * placed order reached the kitchen once as web-<id> and was finished once,
 * the planned way; no order is a check; every email is at sim.invalid and
 * none was sent; the floor (only slot_unavailable is a turn-away).
 */
function checkOnline({ scenario, ledger, read, has, miss }) {
  const rows = Object.values(ledger.online || {})
  const placed = onlinePlaced(ledger)
  const declined = rows.filter(r => r.state === 'declined')
  const away = ledger.onlineTurnedAway || []
  const floor = outcomeFloor(scenario)
  if (placed.length < floor.min_online_orders) miss('A10', 'online orders placed (at least)', floor.min_online_orders, placed.length, away.map(t => t.who))
  if (floor.max_online_turned_away != null && away.length > floor.max_online_turned_away) {
    miss('A10', 'online guests turned away (at most)', floor.max_online_turned_away, away.length, away.map(t => t.who))
  }
  const list = has('online') ? (read.online.orders || []).filter(o => o.source !== 'gloriafood') : null
  const details = read.online?.details || {}
  const byToken = new Map((list || []).map(o => [o.public_token, o]))
  const kitchen = has('kitchenOrders') ? read.kitchenOrders : null
  const station = read.station_id
  if (list) {
    for (const r of placed) {
      const o = byToken.get(r.token)
      if (!o) { miss('A10', 'an online order placed is in the day\'s orders', r.order_number, null, [r.token]); continue }
      const ids = [o.id]
      if (o.status !== 'completed') miss('A10', 'online order status', 'completed', o.status, ids)
      if (Number(o.total_pence) !== r.total) miss('A10', 'online order total', r.total, Number(o.total_pence), ids)
      if (Number(o.vat_pence) !== r.vat) miss('A10', 'online order VAT', r.vat, Number(o.vat_pence), ids)
      if (o.payment_method !== r.method) miss('A10', 'online order payment method', r.method, o.payment_method, ids)
      if (o.payment_status !== 'paid') miss('A10', 'online order paid', 'paid', o.payment_status, ids)
      if (!isSimMail(o.guest_email)) miss('A10', 'the guest\'s email is at sim.invalid', SIM_MAIL, o.guest_email ?? null, ids)
      const items = o.items || []
      if (items.length !== r.lines.length) miss('A10', 'lines on the online order', r.lines.length, items.length, ids)
      for (const l of r.lines) {
        const it = items.find(i => i.menu_item_id === l.item_id)
        if (!it) { miss('A10', 'a dish ordered is on the online order', l.dish, null, ids); continue }
        const want = { qty: l.qty, unit_price: l.unit_price, line_total: l.qty * l.unit_price, vat_rate: l.vat_rate, vat: vatIncluded(l.qty * l.unit_price, l.vat_rate) }
        const got = { qty: Number(it.qty), unit_price: Number(it.unit_price_pence), line_total: Number(it.line_total_pence), vat_rate: Number(it.vat_rate), vat: Number(it.vat_pence) }
        if (Object.keys(want).some(k => want[k] !== got[k])) miss('A10', 'an online order line as ordered (' + l.dish + ')', want, got, ids)
      }
      const d = details[o.id]
      if (!d) miss('A10', 'the online order reads whole', o.id, null, ids)
      else {
        const gateway = r.method === 'pay_at_venue' ? r.collect : 'demo'
        const ok = (d.payments || []).filter(p => p.status === 'succeeded')
        if (ok.length !== 1 || ok[0].gateway !== gateway || Number(ok[0].amount_pence) !== r.total) {
          miss('A10', 'paid once by the planned method', { gateway, amount: r.total }, ok.map(p => ({ gateway: p.gateway, amount: Number(p.amount_pence) })), ids)
        }
      }
      if (kitchen) {
        const kid = 'web-' + o.id
        const ko = kitchen.filter(k => k.id === kid)
        if (ko.length !== 1) { miss('A10', 'the online order reached the kitchen once as web-<id>', 1, ko.length, [kid]); continue }
        const live = (ko[0].bumps || []).filter(b => b.station_id === station && !b.recalled_at)
        if (live.length !== 1 || r.kitchen.length !== 1) miss('A10', 'the online order was finished once', 1, { bumps: live.length, finished: r.kitchen.length }, [kid])
        else if (!!live[0].by_items !== (r.kitchen[0].path === 'items')) miss('A10', 'how the online order was finished', r.kitchen[0].path === 'items' ? 'by_items' : 'bumped', live[0].by_items ? 'by_items' : 'bumped', [kid])
      }
    }
    for (const r of declined) {
      const o = byToken.get(r.token)
      const ids = o ? [o.id] : [r.token]
      if (o && ONLINE_COUNTED.has(o.status)) miss('A10', 'a failed demo payment left no placed order', 'not placed', o.status, ids)
      if (o && o.payment_status === 'paid') miss('A10', 'a failed demo payment left no sale', 'not paid', o.payment_status, ids)
      if (o && kitchen && kitchen.some(k => k.id === 'web-' + o.id)) miss('A10', 'a failed demo payment left no kitchen order', 'none', 'web-' + o.id, ids)
    }
    const mine = new Set(rows.map(r => r.token).filter(Boolean))
    for (const o of list) if (!mine.has(o.public_token)) miss('A10', 'an online order the simulator did not place', null, o.order_number, [o.id])
    // No online order is a check (the Z reads checks only: A6).
    const orderIds = new Set(list.map(o => o.id))
    for (const c of read.checks || []) if (orderIds.has(c.id) || String(c.id).startsWith('web-')) miss('A10', 'no online order is a check', 'none', c.id, [c.id])
  }
  if (has('emails')) {
    const local = read.emails.summary?.local || {}
    if (Number(local.sent) > 0) miss('A10', 'emails sent (none may be: the stack has no mail key)', 0, Number(local.sent))
    for (const e of read.emails.log || []) {
      if (!isSimMail(e.recipient)) miss('A10', 'an email to an address outside sim.invalid', SIM_MAIL, e.recipient ?? null, [e.id])
      if (e.status === 'sent') miss('A10', 'an email logged as sent', 'failed', e.status, [e.id])
    }
  }
}

/**
 * A11 (9.7): every kiosk order placed is a closed counter check from its
 * kiosk (server and opener the kiosk's device) with the ledger's lines and
 * total; a card order has one card_integrated payment naming an approved
 * attempt for its amount, put on that check (each attempt read by id as the
 * kiosk); a counter-paid order was closed by the counter's cash payment, by
 * a server; every tap the plan asked to decline was answered declined, reads
 * declined and was never put on a check (picked by the planned result, not
 * the answer), and a decline not tried again left no check and no kitchen
 * order; the floor.
 */
function checkKiosk({ scenario, ledger, read, has, miss }) {
  const rows = Object.values(ledger.kiosk || {})
  const placed = kioskPlaced(ledger)
  const floor = outcomeFloor(scenario)
  if (placed.length < floor.min_kiosk_orders) miss('A11', 'kiosk orders placed (at least)', floor.min_kiosk_orders, placed.length)
  const attempts = read.kiosk?.attempts
  if (read.kiosk && attempts === undefined) miss('A11', 'read back: the card machine attempts', 'read', 'not read')
  const checks = has('checks') ? new Map(read.checks.map(c => [c.id, c])) : null
  const states = has('states') ? read.states : null
  const kitchen = has('kitchenOrders') ? read.kitchenOrders : null
  for (const r of rows) {
    const ids = [r.check_id].filter(Boolean)
    const tag = 'kiosk order ' + r.n
    if (r.state === 'placed') {
      const c = ledger.checks[r.check_id]
      if (!c) { miss('A11', 'a kiosk order placed is a check in the ledger', r.check_id, null, ids); continue }
      if (c.mode !== 'counter') miss('A11', 'a kiosk order is a counter check (ledger)', 'counter', c.mode, ids)
      if (checkTotal(c) !== r.total) miss('A11', 'a kiosk order\'s check holds its lines at the scenario\'s prices (' + tag + ')', r.total, checkTotal(c), ids)
      const row = checks?.get(r.check_id)
      if (checks && !row) { miss('A11', 'a kiosk order placed is on the server', r.check_id, null, ids); continue }
      if (row) {
        if (row.status !== 'closed') miss('A11', 'a kiosk order\'s check is closed', 'closed', row.status, ids)
        if (row.mode !== undefined && row.mode !== 'counter') miss('A11', 'a kiosk order is a counter check', 'counter', row.mode, ids)
        if (row.server_id !== undefined && row.server_id !== r.device_id) miss('A11', 'a kiosk order\'s check is from its kiosk', r.device_id, row.server_id, ids)
        if (Number(row.total) !== r.total) miss('A11', 'a kiosk order\'s total', r.total, Number(row.total), ids)
      }
      const st = states?.[r.check_id]
      if (!st) continue
      if (st.opened_by !== undefined && st.opened_by !== r.device_id) miss('A11', 'a kiosk order was opened by its kiosk', r.device_id, st.opened_by, ids)
      const live = (st.lines || []).filter(l => l.status !== 'voided')
      if (live.length !== r.lines.length) miss('A11', 'lines on a kiosk order', r.lines.length, live.length, ids)
      const pays = st.payments || []
      if (r.method === 'card') {
        const card = pays.filter(p => p.tender === 'card_integrated')
        const ok = r.attempts.filter(a => a.result === 'approve' && a.status === 'approved')
        if (pays.length !== 1 || card.length !== 1) { miss('A11', 'one card_integrated payment on a card order', 1, pays.map(p => p.tender), ids); continue }
        const p = card[0]
        if (Number(p.amount) !== r.total) miss('A11', 'the card payment is the order\'s total', r.total, Number(p.amount), ids)
        if (!ok.some(a => a.card_payment_id === p.card_payment_id)) miss('A11', 'the card payment names the approved attempt', ok.map(a => a.card_payment_id), p.card_payment_id ?? null, ids)
        const seen = attempts?.[p.card_payment_id]
        if (attempts && !seen) miss('A11', 'the card machine\'s attempt reads by id as the kiosk', p.card_payment_id, null, ids)
        else if (seen) {
          if (seen.status !== 'approved') miss('A11', 'the attempt on the check was approved', 'approved', seen.status, ids)
          if (Number(seen.amount) !== r.total) miss('A11', 'the approved attempt is for the order\'s total', r.total, Number(seen.amount), ids)
          if (seen.on_check !== true) miss('A11', 'the approved attempt is on the check', true, seen.on_check ?? null, ids)
        }
      } else {
        const cash = pays.filter(p => p.tender === 'cash')
        if (pays.length !== 1 || cash.length !== 1) miss('A11', 'one cash payment on an order paid at the counter', 1, pays.map(p => p.tender), ids)
        else if (Number(cash[0].amount) !== r.total) miss('A11', 'the counter\'s cash is the order\'s total', r.total, Number(cash[0].amount), ids)
        if (st.closed_by !== undefined && st.closed_by === r.device_id) miss('A11', 'an order paid at the counter was closed by the counter, not the kiosk', 'a server', st.closed_by, ids)
      }
    }
    // Every tap the plan asked to decline was answered declined, reads
    // declined and stayed off every check: chosen by the planned result, not
    // by the answer, so a decline answered approved is never taken for a
    // payment. (A tap with no answer is its step's failure and A7's.)
    for (const a of r.attempts.filter(x => x.result === 'decline')) {
      if (a.status != null && a.status !== 'declined') miss('A11', 'a tap planned to decline was answered declined', 'declined', a.status, ids)
      const seen = attempts?.[a.card_payment_id]
      if (attempts && a.card_payment_id && !seen) miss('A11', 'a declined attempt reads by id as the kiosk', a.card_payment_id, null, ids)
      else if (seen && seen.status !== 'declined') miss('A11', 'a declined attempt stayed declined', 'declined', seen.status ?? null, ids)
      else if (seen && seen.on_check) miss('A11', 'a declined attempt is on no check', false, true, ids)
    }
    if (r.state === 'declined') {
      if (checks?.has(r.check_id)) miss('A11', 'a decline not tried again left no check', 'none', r.check_id, ids)
      if (kitchen && kitchen.some(k => k.id === r.check_id)) miss('A11', 'a decline not tried again left no kitchen order', 'none', r.check_id, ids)
    }
  }
  // No kiosk check the simulator did not place (a check from a kiosk is the kiosks' only way in).
  const kioskIds = new Set((read.kiosk?.setup || []).map(k => k.id))
  const mine = new Set(placed.map(r => r.check_id))
  for (const c of read.checks || []) if (kioskIds.has(c.server_id) && !mine.has(c.id)) miss('A11', 'a kiosk check the simulator did not place', null, c.id, [c.id])
}

/**
 * What the email log says for the report (A10): its totals by status and the
 * rows read. Both are the group's, not the venue's: the summary counts the
 * whole tenant's log (emailMonitoring.js), and the log is read without a
 * venue (its newest 500 rows), so every venue shows the same.
 */
export function emailCounts(read) {
  const local = read?.emails?.summary?.local || null
  const log = read?.emails?.log || []
  return local || log.length ? { group_wide: true, by_status: local, failed: Number(local?.failed) || 0, sent: Number(local?.sent) || 0, rows_read: log.length } : null
}
