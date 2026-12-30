// shared/pos/checks.js
//
// The check rules. Every change on the till is an event; applyEvent() turns
// events into check state. ONE implementation used by:
//   - the till: applies its own events at once (local first) and refuses
//     what the rules refuse before anything is sent
//   - the sequencer (shared/pos/sequencer.js), run by the cloud now and by
//     the venue hub later: re-checks each event against the current state,
//     numbers it and stores it; an event that no longer applies (made
//     offline, the check changed elsewhere) is refused and listed as a
//     conflict for a manager
//   - replay: a check's state is its events applied in order
//
// An event: { id, venue_id, device_id, staff_id, approved_by, check_id, type,
//             payload, client_at, assigned }
//   id          ULID made on the device (shared/pos/ids.js)
//   approved_by staff id of the person who typed their PIN to allow it
//   assigned    filled in by the sequencer: { day_id }, plus on check.opened the
//               device's code (number_code). The check and order numbers come
//               from the device itself (payload number, order_no; numbers.js)
//
// Pure: no I/O, no clock (times come from the event: client_at).

import { isId } from './ids.js'
import { permissionProblem, managerProblem, MANAGER_ALWAYS } from './permissions.js'
import { checkTotals, isActiveLine, lineGross } from './pricing.js'
import { CHECK_NO_MAX, ORDER_NO_MAX, numberText } from './numbers.js'
import { chargeProblem, chargeMismatch, chargeList, onCheck, switchCharges, CHECK_CHARGES_MAX } from './charges.js'
import { discountList, presetMismatch } from './discounts.js'
import { looksLikeCode, normaliseVoucherNo, money, moneyShort, voucherLineProblem, localDay } from '../vouchers.js'
import { allergyProblem, cleanAllergy, mergeAllergy } from './allergy.js'
import { flowChargeAdd, cleanFlowsOff, isFlowKey, FLOWS_OFF_MAX } from './orderFlows.js'
import { CHECK_TABLES_MAX, joinedTables, tablesOf, joinedElsewhere, heldElsewhere, withJoined } from './tables.js'

export const CHECK_EVENTS = [
  'check.opened', 'check.covers_set', 'check.table_moved', 'check.server_changed',
  // Combined tables (shared/pos/tables.js): the other tables a party sits at.
  'check.tables_joined', 'check.tables_split',
  'check.stream_set', 'check.order_type_set', 'check.tent_set',
  'check.renamed', 'check.note_set', 'check.allergy_set', 'check.member_set',
  // An order flow's prompt asked (shared/pos/orderFlows.js): not asked again.
  'check.flow_asked',
  'line.added', 'line.changed', 'line.deleted', 'lines.sent', 'course.fired', 'line.voided',
  'discount.applied', 'discount.removed', 'promotions.set',
  'charge.added', 'charge.removed', 'charge.restored',
  'lines.moved', 'check.merged', 'bill.printed',
  'payment.added', 'payment.voided', 'check.closed', 'check.reopened', 'refund.added',
  // Gift vouchers sold on the check (docs/VOUCHERS.md 6.1): each names the
  // sale the server reserved (voucher_issues), checked by the sequencer.
  'voucher.added', 'voucher.removed',
  // What a guest entered on a customer display (docs/CUSTOMER_DISPLAY.md 4).
  'check.guest_entry',
]
export const VENUE_EVENTS = ['drawer.opened', 'day.closed']
export const EVENT_TYPES = [...CHECK_EVENTS, ...VENUE_EVENTS]

export const TENDERS = [
  { key: 'cash',          label: 'Cash' },
  { key: 'card_external', label: 'Card' },
  // Taken on a card machine through its provider (migration 193): the
  // payment names its attempt (card_payment_id), checked by the sequencer.
  { key: 'card_integrated', label: 'Card machine' },
  // Someone else's voucher (a third-party scheme), or one of ours taken
  // while the till is offline with its number or last 4 (voucher_no, D3).
  { key: 'voucher',       label: 'Other voucher' },
  { key: 'account',       label: 'On account' },
  { key: 'other',         label: 'Other' },
  // One of our gift vouchers (docs/VOUCHERS.md 6.2): the payment names the
  // hold the server reserved (voucher_hold_id), checked by the sequencer.
  // Tracked: not one of the venue's own tenders (VENUE_TENDERS). Tills offer
  // it from T2 while gift vouchers are on or any was sold, named by the Gift
  // vouchers settings (posSvc.js tillConfig(), voucherSvc.tillVoucherConfig()).
  { key: 'gift_voucher',  label: 'Gift voucher', tracked: true },
]
export const TENDER_KEYS = TENDERS.map(t => t.key)
/** The tenders a venue switches on and labels in Store tech (posSvc.js settingsView()). */
export const VENUE_TENDERS = TENDERS.filter(t => !t.tracked)
/** Money (D6): vouchers sold on a check are paid with these, and a refund can't turn voucher value into them (D9). */
export const MONEY_TENDERS = ['cash', 'card_external', 'card_integrated']
export const GIFT_VOUCHER = 'gift_voucher'

/**
 * What an Other voucher payment may say about one of our vouchers (D3): its
 * number (V and 8 digits) or the last 4 characters of its code, as stored,
 * or null. A whole code never: it would sit in plain text in the events.
 */
export function otherVoucherRef(raw) {
  const s = String(raw ?? '').trim()
  if (!s || s.length > 20 || looksLikeCode(s)) return null
  const no = normaliseVoucherNo(s)
  if (no) return no
  const four = s.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1')
  return /^[0-9A-HJKMNP-TV-Z]{4}$/.test(four) ? four : null
}

/**
 * An event's payload as it may be kept when the event is refused
 * (pos_event_rejections): an Other voucher reference that isn't a number or
 * a last 4, such as a whole code typed in, is left out (D3).
 */
export function withoutVoucherCode(payload) {
  const x = payload?.payment
  if (!x || x.voucher_no == null || (typeof x.voucher_no === 'string' && otherVoucherRef(x.voucher_no))) return payload
  return { ...payload, payment: { ...x, voucher_no: null } }
}

export const CHECK_MODES = ['table', 'tab', 'counter']

// Self-order kiosks (shared/kiosk.js, docs/POS.md section 10). A kiosk is in
// staffById under its device id as { kiosk: true }, with no permissions. It
// opens counter orders and works on its own orders only: dishes from the
// menu at their menu price, the offers that apply, sending to the kitchen,
// a gift voucher the server held for the order and one card payment for the
// rest (gift vouchers K1), and closing. Staff on a till can do anything else to a
// kiosk order (take payment at the counter, add, void, discount ...).
// A kiosk may also put the guest's loyalty card on its order and spend a
// reward the server reserved (shared/loyalty.js), nothing else of discounts.
export const KIOSK_EVENTS = ['check.opened', 'line.added', 'promotions.set', 'lines.sent', 'payment.added', 'check.closed',
  'check.member_set', 'discount.applied',
  // Order flows (shared/pos/orderFlows.js): the prompts the guest answered,
  // and the charges the kiosk's flows put on.
  'check.flow_asked', 'charge.added']

function kioskProblem(checks, e) {
  if (!KIOSK_EVENTS.includes(e.type)) return 'A kiosk can\'t do this'
  if (e.approved_by) return 'A kiosk can\'t be approved for anything'
  // Only the kiosk itself sends its events (the API names the device).
  if (e.device_id && e.device_id !== e.staff_id) return 'Only the kiosk itself can do this'
  const p = e.payload || {}
  if (e.type === 'check.opened') {
    // No charges on kiosk orders yet (shared/pos/charges.js).
    if (p.mode !== 'counter' || p.table_id || p.from_check_id || (p.charges && p.charges.length) || (p.server_id && p.server_id !== e.staff_id)) {
      return 'A kiosk only opens counter orders'
    }
    return null
  }
  const c = checks[e.check_id]
  if (c && c.opened_by !== e.staff_id) return 'A kiosk only changes its own orders'
  if (e.type === 'check.closed' && p.cancel_reason != null) return 'A kiosk can\'t cancel orders'
  if (e.type === 'line.added' && (!p.line?.item_id || p.line.price_override || p.line.open_item)) return 'A kiosk only adds dishes from the menu'
  if (e.type === 'discount.applied' && !p.discount?.loyalty_redemption_id) return 'A kiosk only takes off loyalty rewards'
  // From the list, put on by an order flow (judged against the flows below).
  if (e.type === 'charge.added' && !(p.charge?.list && p.charge?.flow)) return 'A kiosk only adds the charges its order flows put on'
  if (e.type === 'payment.added') {
    const x = p.payment || {}
    // A card, or a gift voucher the server held for this order (gift vouchers
    // K1, docs/VOUCHERS.md 6.6): no tip and no change either way.
    const card = ['card_external', 'card_integrated'].includes(x.tender)
    const voucher = x.tender === GIFT_VOUCHER && !!x.voucher_hold_id
    if (!(card || voucher) || (x.tip || 0) > 0 || x.tendered != null) return 'A kiosk only takes card payments and gift vouchers'
  }
  return null
}

// What a guest may enter on a customer display that goes on the check.
export const GUEST_ENTRIES = ['receipt', 'signature', 'answer']
const GUEST_ENTRIES_MAX = 30
/** A customer display as the rules know it: no permissions, and one event of its own. */
export const displayStaff = d => ({ id: d.id, name: d.name || 'Customer display', is_active: true, permissions: {}, display: true })

// ── Shape checks ───────────────────────────────────────────────

const isUuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const isRef = v => isUuid(v) || isId(v)
const isPence = v => Number.isInteger(v) && v >= 0 && v <= 100_000_000
const DAY = /^\d{4}-\d{2}-\d{2}$/
const isText = (v, max = 300) => typeof v === 'string' && v.length <= max
const optText = (v, max) => v == null || isText(v, max)
const isQty = v => Number.isInteger(v) && v >= 1 && v <= 999

function lineProblem(l) {
  if (!l || typeof l !== 'object') return 'line missing'
  if (!isId(l.id)) return 'line.id'
  if (l.item_id != null && !isUuid(l.item_id)) return 'line.item_id'
  if (!isText(l.name, 200) || !l.name) return 'line.name'
  if (!isQty(l.qty)) return 'line.qty'
  if (!isPence(l.unit_price)) return 'line.unit_price'
  if (l.modifiers != null && !Array.isArray(l.modifiers)) return 'line.modifiers'
  if (l.combo != null && !Array.isArray(l.combo)) return 'line.combo'
  for (const m of l.modifiers || []) if (!isText(m.label, 120) || !Number.isInteger(m.price)) return 'line.modifier'
  for (const c of l.combo || []) if (!isText(c.name, 200) || !Number.isInteger(c.upcharge ?? 0)) return 'line.combo item'
  if (l.seat != null && !(Number.isInteger(l.seat) && l.seat >= 0 && l.seat <= 99)) return 'line.seat'
  if (l.course_id != null && !isUuid(l.course_id)) return 'line.course_id'
  if (l.no_kitchen != null && typeof l.no_kitchen !== 'boolean') return 'line.no_kitchen'
  if (!optText(l.note, 300)) return 'line.note'
  if (l.allergies != null && !(Array.isArray(l.allergies) && l.allergies.every(a => isText(a, 60)))) return 'line.allergies'
  if (typeof l.vat_rate !== 'number' || l.vat_rate < 0 || l.vat_rate > 100) return 'line.vat_rate'
  if (l.revenue_stream_id != null && !isUuid(l.revenue_stream_id)) return 'line.revenue_stream_id'
  if (l.tax_rate_id != null && !isUuid(l.tax_rate_id)) return 'line.tax_rate_id'
  // Put on by an order flow (shared/pos/orderFlows.js).
  if (l.flow != null && !flowMarkProblem(l.flow, true)) return 'line.flow'
  return null
}

// What an order flow's dish or charge carries: { id, key, removable? }.
function flowMarkProblem(x, withRemovable) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false
  if (!isUuid(x.id) || !isText(x.key, 160) || !x.key.startsWith(x.id + ':')) return false
  if (withRemovable && typeof x.removable !== 'boolean') return false
  return true
}

// New rates for lines when the order type or stream changes: { [lineId]: { vat_rate, tax_rate_id } }.
function ratesProblem(lines) {
  if (lines == null) return null
  if (typeof lines !== 'object' || Array.isArray(lines)) return 'lines'
  for (const [k, v] of Object.entries(lines)) {
    if (!isId(k) || !v || typeof v !== 'object') return 'lines'
    if (typeof v.vat_rate !== 'number' || v.vat_rate < 0 || v.vat_rate > 100) return 'lines.vat_rate'
    if (v.tax_rate_id != null && !isUuid(v.tax_rate_id)) return 'lines.tax_rate_id'
  }
  return null
}

// A check's charges as an event carries them (check.opened, check.order_type_set, check.stream_set).
function chargesProblem(list) {
  if (list == null) return null
  if (!Array.isArray(list) || list.length > CHECK_CHARGES_MAX) return 'charges'
  const ids = new Set()
  for (const x of list) {
    const why = chargeProblem(x)
    if (why) return why
    if (ids.has(x.id)) return 'charges: the same charge twice'
    ids.add(x.id)
  }
  return null
}

/** What is wrong with an event's shape, or null. Doesn't look at state. */
export function eventProblem(e) {
  if (!e || typeof e !== 'object') return 'Not an event'
  if (!isId(e.id)) return 'Bad event id'
  if (!EVENT_TYPES.includes(e.type)) return 'Unknown event type'
  if (!isUuid(e.staff_id)) return 'Missing staff member'
  if (e.approved_by != null && !isUuid(e.approved_by)) return 'Bad approver'
  if (CHECK_EVENTS.includes(e.type) && !isId(e.check_id)) return 'Missing check'
  const p = e.payload || {}
  const bad = what => 'Bad ' + e.type + ': ' + what
  switch (e.type) {
    case 'check.opened':
      if (!CHECK_MODES.includes(p.mode)) return bad('mode')
      if (p.table_id != null && !isUuid(p.table_id)) return bad('table_id')
      if (!optText(p.tab_name, 80)) return bad('tab_name')
      if (p.covers != null && !(Number.isInteger(p.covers) && p.covers >= 0 && p.covers <= 500)) return bad('covers')
      if (p.revenue_stream_id != null && !isUuid(p.revenue_stream_id)) return bad('revenue_stream_id')
      if (p.order_type_id != null && !isUuid(p.order_type_id)) return bad('order_type_id')
      if (!optText(p.tent, 20)) return bad('tent')
      if (p.server_id != null && !isUuid(p.server_id)) return bad('server_id')
      // The device's own numbers (numbers.js).
      if (p.number != null && !(Number.isInteger(p.number) && p.number >= 1 && p.number <= CHECK_NO_MAX)) return bad('number')
      if (p.order_no != null && !(Number.isInteger(p.order_no) && p.order_no >= 1 && p.order_no <= ORDER_NO_MAX)) return bad('order_no')
      if (!optText(p.number_code, 12)) return bad('number_code')
      // What a guest took off that order flows would put on (a kiosk's order).
      if (p.flows_off != null) {
        const o = p.flows_off
        if (typeof o !== 'object' || Array.isArray(o)) return bad('flows_off')
        const keys = Object.keys(o)
        if (keys.length > FLOWS_OFF_MAX || keys.some(k => !isFlowKey(k) || o[k] !== true)) return bad('flows_off')
      }
      {
        const why = chargesProblem(p.charges)
        return why ? bad(why) : null
      }
    case 'check.covers_set':
      return Number.isInteger(p.covers) && p.covers >= 0 && p.covers <= 500 ? null : bad('covers')
    case 'check.table_moved':
      if (p.table_id != null && !isUuid(p.table_id)) return bad('table_id')
      return optText(p.tab_name, 80) ? null : bad('tab_name')
    case 'check.tables_joined':
    case 'check.tables_split': {
      // Tables joined to the check, or split off it again (shared/pos/tables.js).
      const ids = p.table_ids
      if (!Array.isArray(ids) || !ids.length || ids.length >= CHECK_TABLES_MAX || !ids.every(isUuid)) return bad('table_ids')
      return new Set(ids).size === ids.length ? null : bad('table_ids: the same table twice')
    }
    case 'check.server_changed':
      return isUuid(p.server_id) ? null : bad('server_id')
    case 'check.stream_set': {
      if (!isUuid(p.revenue_stream_id)) return bad('revenue_stream_id')
      const r = ratesProblem(p.lines) || chargesProblem(p.charges)
      return r ? bad(r) : null
    }
    case 'check.order_type_set': {
      if (!isUuid(p.order_type_id)) return bad('order_type_id')
      if (p.tab_name !== undefined && !optText(p.tab_name, 80)) return bad('tab_name')
      if (p.tent !== undefined && !optText(p.tent, 20)) return bad('tent')
      const r = ratesProblem(p.lines) || chargesProblem(p.charges)
      return r ? bad(r) : null
    }
    case 'check.tent_set':
      return optText(p.tent, 20) ? null : bad('tent')
    case 'check.renamed':
      return optText(p.tab_name, 80) ? null : bad('tab_name')
    case 'check.note_set':
      return optText(p.note, 500) ? null : bad('note')
    case 'check.allergy_set': {
      // The order's allergy flag (shared/pos/allergy.js), or null to take it off.
      if (p.allergy === undefined) return bad('allergy')
      const a = allergyProblem(p.allergy)
      return a ? bad(a) : null
    }
    case 'check.member_set': {
      // The loyalty member on the check (shared/loyalty.js), or null to take them off.
      const m = p.member
      if (m === null) return null
      if (!m || typeof m !== 'object' || !isUuid(m.id)) return bad('member.id')
      if (!optText(m.no, 20) || !optText(m.name, 120)) return bad('member')
      return null
    }
    case 'check.flow_asked':
      // An order flow's prompt, and what came of it (shared/pos/orderFlows.js).
      if (!isUuid(p.flow_id)) return bad('flow_id')
      if (!['added', 'declined'].includes(p.answer)) return bad('answer')
      if (p.item_ids != null && !(Array.isArray(p.item_ids) && p.item_ids.length <= 24 && p.item_ids.every(isUuid))) return bad('item_ids')
      return null
    case 'check.guest_entry':
      // What kind of entry and its id, never what was typed or drawn: events are kept for good.
      if (!isUuid(p.entry_id)) return bad('entry_id')
      if (!GUEST_ENTRIES.includes(p.kind)) return bad('kind')
      if (Object.keys(p).some(k => !['entry_id', 'kind', 'question', 'answer'].includes(k))) return bad('more than it may hold')
      return p.kind === 'answer' ? (isText(p.question, 200) && isText(p.answer, 40) ? null : bad('answer'))
        : p.question == null && p.answer == null ? null : bad('answer')
    case 'line.added': {
      const why = lineProblem(p.line)
      return why ? bad(why) : null
    }
    case 'line.changed':
      if (!isId(p.line_id)) return bad('line_id')
      if (p.qty != null && !isQty(p.qty)) return bad('qty')
      if (p.unit_price != null && !isPence(p.unit_price)) return bad('unit_price')
      if (p.seat !== undefined && p.seat !== null && !(Number.isInteger(p.seat) && p.seat >= 0 && p.seat <= 99)) return bad('seat')
      if (p.course_id != null && !isUuid(p.course_id)) return bad('course_id')
      if (p.note !== undefined && !optText(p.note, 300)) return bad('note')
      if (p.modifiers != null && !Array.isArray(p.modifiers)) return bad('modifiers')
      return null
    case 'line.deleted':
      if (!isId(p.line_id)) return bad('line_id')
      if (p.cancel != null && typeof p.cancel !== 'boolean') return bad('cancel')
      // Taken off by its order flow (the order stopped matching).
      if (p.by_flow != null && typeof p.by_flow !== 'boolean') return bad('by_flow')
      // Made into a combo (the till's Make it a combo): the line that replaced it.
      return p.replaced_by == null || (isId(p.replaced_by) && p.replaced_by !== p.line_id) ? null : bad('replaced_by')
    case 'lines.sent':
      if (!isId(p.send_id)) return bad('send_id')
      if (!Array.isArray(p.line_ids) || !p.line_ids.length || !p.line_ids.every(isId)) return bad('line_ids')
      if (p.held_course_ids != null && !(Array.isArray(p.held_course_ids) && p.held_course_ids.every(isUuid))) return bad('held_course_ids')
      return null
    case 'course.fired':
      return isUuid(p.course_id) ? null : bad('course_id')
    case 'line.voided':
      if (!isId(p.line_id)) return bad('line_id')
      if (p.cancel != null && typeof p.cancel !== 'boolean') return bad('cancel')
      if (p.qty != null && !isQty(p.qty)) return bad('qty')
      if (p.qty != null && !isId(p.new_line_id)) return bad('new_line_id')
      if (!isText(p.reason, 200) || !p.reason.trim()) return bad('reason')
      return null
    case 'discount.applied': {
      const d = p.discount || {}
      if (!isId(d.id)) return bad('discount.id')
      if (!['line', 'check'].includes(d.scope)) return bad('discount.scope')
      if (d.scope === 'line' && !(Array.isArray(d.line_ids) && d.line_ids.length && d.line_ids.every(isId))) return bad('discount.line_ids')
      if (!d.comp && !['percent', 'amount'].includes(d.type)) return bad('discount.type')
      if (!d.comp && d.type === 'percent' && !(typeof d.value === 'number' && d.value > 0 && d.value <= 100)) return bad('discount.value')
      if (!d.comp && d.type === 'amount' && !(isPence(d.value) && d.value > 0)) return bad('discount.value')
      if (!isText(d.name || '', 80)) return bad('discount.name')
      if (!isText(d.reason || '', 200)) return bad('discount.reason')
      if (d.loyalty_redemption_id != null && (!isUuid(d.loyalty_redemption_id) || d.comp)) return bad('discount.loyalty_redemption_id')
      // One of the discounts set up in Store tech (shared/pos/discounts.js).
      if (d.preset_id != null && (!isUuid(d.preset_id) || d.comp || d.loyalty_redemption_id != null)) return bad('discount.preset_id')
      // An item gift voucher (docs/VOUCHERS.md 6.2): the dishes' own price off, the hold reserved for it.
      if (d.voucher_hold_id != null) {
        if (!isUuid(d.voucher_hold_id)) return bad('discount.voucher_hold_id')
        if (d.comp || d.scope !== 'line' || d.type !== 'amount' || d.loyalty_redemption_id != null || d.preset_id != null) return bad('discount.voucher_hold_id')
      }
      if (d.comp && !(d.reason || '').trim()) return bad('a comp needs a reason')
      return null
    }
    case 'discount.removed':
      return isId(p.discount_id) ? null : bad('discount_id')
    case 'promotions.set':
      if (!Array.isArray(p.promotions)) return bad('promotions')
      for (const x of p.promotions) {
        if (!isUuid(x.promotion_id) || !isText(x.name || '', 120)) return bad('promotion')
        // An automatic combo (shared/combos.js) found among the check's dishes.
        if (x.kind != null && x.kind !== 'combo') return bad('promotion kind')
        if (x.count != null && !(Number.isInteger(x.count) && x.count >= 1 && x.count <= 99)) return bad('promotion count')
        if (typeof x.lines !== 'object' || Object.entries(x.lines || {}).some(([k, v]) => !isId(k) || !isPence(v))) return bad('promotion lines')
      }
      return null
    // Charges (shared/pos/charges.js).
    case 'charge.added': {
      const why = chargeProblem(p.charge)
      return why ? bad(why) : null
    }
    case 'charge.removed':
      if (!isRef(p.charge_id)) return bad('charge_id')
      // Taken off by its order flow: off the check altogether, no reason.
      if (p.by_flow != null && typeof p.by_flow !== 'boolean') return bad('by_flow')
      if (p.by_flow) return null
      return isText(p.reason, 200) && p.reason.trim() ? null : bad('reason')
    case 'charge.restored':
      return isRef(p.charge_id) ? null : bad('charge_id')
    case 'lines.moved':
      if (!isId(p.to_check_id) || p.to_check_id === e.check_id) return bad('to_check_id')
      return Array.isArray(p.line_ids) && p.line_ids.length && p.line_ids.every(isId) ? null : bad('line_ids')
    case 'check.merged':
      return isId(p.into_check_id) && p.into_check_id !== e.check_id ? null : bad('into_check_id')
    case 'bill.printed':
      return null
    case 'payment.added': {
      const x = p.payment || {}
      if (!isId(x.id)) return bad('payment.id')
      if (!TENDER_KEYS.includes(x.tender)) return bad('payment.tender')
      if (!isPence(x.amount) || x.amount <= 0) return bad('payment.amount')
      if (x.tip != null && !isPence(x.tip)) return bad('payment.tip')
      if (x.tendered != null && !isPence(x.tendered)) return bad('payment.tendered')
      if (!optText(x.ref, 120) || !optText(x.label, 80)) return bad('payment.ref')
      if ((x.tender === 'card_integrated') !== (x.card_payment_id != null)) return bad('payment.card_payment_id')
      if (x.card_payment_id != null && !isUuid(x.card_payment_id)) return bad('payment.card_payment_id')
      // A gift voucher: the hold reserved for it, no tip and no change (D5).
      if ((x.tender === GIFT_VOUCHER) !== (x.voucher_hold_id != null)) return bad('payment.voucher_hold_id')
      if (x.voucher_hold_id != null && !isUuid(x.voucher_hold_id)) return bad('payment.voucher_hold_id')
      if (x.tender === GIFT_VOUCHER && ((x.tip || 0) > 0 || x.tendered != null)) return bad('a gift voucher takes no tip and gives no change')
      // Other voucher: one of ours by its number or last 4, never its code (D3).
      if (x.voucher_no != null) {
        if (x.tender !== 'voucher' || typeof x.voucher_no !== 'string') return bad('payment.voucher_no')
        if (looksLikeCode(x.voucher_no)) return 'A whole voucher code can\'t be taken here: type the voucher number or its last 4 characters'
        if (!otherVoucherRef(x.voucher_no)) return 'Type the voucher number (V and 8 digits) or the last 4 characters of its code'
      }
      return null
    }
    case 'payment.voided':
      if (!isId(p.payment_id)) return bad('payment_id')
      if (p.card_refund_id != null && !isUuid(p.card_refund_id)) return bad('card_refund_id')
      return isText(p.reason, 200) && p.reason.trim() ? null : bad('reason')
    case 'check.closed':
      if (p.print_receipt != null && typeof p.print_receipt !== 'boolean') return bad('print_receipt')
      // Cancel order: the whole order called off, with why.
      if (p.cancel_reason != null && !(isText(p.cancel_reason, 200) && p.cancel_reason.trim())) return bad('cancel_reason')
      return null
    case 'check.reopened':
      return isText(p.reason, 200) && p.reason.trim() ? null : bad('reason')
    case 'refund.added': {
      const r = p.refund || {}
      if (!isId(r.id)) return bad('refund.id')
      if (!TENDER_KEYS.includes(r.tender)) return bad('refund.tender')
      if (!isPence(r.amount) || r.amount <= 0) return bad('refund.amount')
      if (r.line_ids != null && !(Array.isArray(r.line_ids) && r.line_ids.every(isId))) return bad('refund.line_ids')
      if ((r.tender === 'card_integrated') !== (r.card_refund_id != null)) return bad('refund.card_refund_id')
      if (r.card_refund_id != null && !isUuid(r.card_refund_id)) return bad('refund.card_refund_id')
      // Back on a gift voucher: the payment it paid (D9).
      if ((r.tender === GIFT_VOUCHER) !== (r.payment_id != null)) return bad('refund.payment_id')
      if (r.payment_id != null && !isId(r.payment_id)) return bad('refund.payment_id')
      // A sale refund: the vouchers sold on the check it gives the money back for.
      if (r.voucher_ids != null) {
        if (!(Array.isArray(r.voucher_ids) && r.voucher_ids.length && r.voucher_ids.length <= 20 && r.voucher_ids.every(isUuid))) return bad('refund.voucher_ids')
        if (new Set(r.voucher_ids).size !== r.voucher_ids.length) return bad('refund.voucher_ids')
        if (!MONEY_TENDERS.includes(r.tender)) return 'A voucher sale is refunded in cash, card or card machine'
        if (r.line_ids != null && r.line_ids.length) return bad('refund.line_ids')
      }
      return isText(r.reason, 200) && r.reason.trim() ? null : bad('refund.reason')
    }
    case 'voucher.added': {
      const v = p.voucher || {}
      if (!isUuid(v.id)) return bad('voucher.id')
      if (!isUuid(v.voucher_id)) return bad('voucher.voucher_id')
      if (v.design_id != null && !isUuid(v.design_id)) return bad('voucher.design_id')
      if (!['money', 'item'].includes(v.kind)) return bad('voucher.kind')
      if (!['digital', 'card'].includes(v.form)) return bad('voucher.form')
      if (!isPence(v.amount) || v.amount <= 0) return bad('voucher.amount')
      if (v.vat_rate != null && !(typeof v.vat_rate === 'number' && v.vat_rate >= 0 && v.vat_rate <= 100)) return bad('voucher.vat_rate')
      if (!optText(v.name, 120) || !optText(v.for, 80)) return bad('voucher.name')
      if (v.hint != null && !(typeof v.hint === 'string' && /^[0-9A-Z]{4}$/.test(v.hint))) return bad('voucher.hint')
      if (v.voucher_no != null && !normaliseVoucherNo(v.voucher_no)) return bad('voucher.voucher_no')
      // A digital voucher emailed on a later day (its send date, for the receipt's words, T2).
      if (v.send_on != null && !(typeof v.send_on === 'string' && DAY.test(v.send_on))) return bad('voucher.send_on')
      return null
    }
    case 'voucher.removed':
      return isUuid(p.id) ? null : bad('id')
    case 'drawer.opened':
      return isText(p.reason || '', 200) ? null : bad('reason')
    case 'day.closed':
      if (p.declared_cash != null && !isPence(p.declared_cash)) return bad('declared_cash')
      return optText(p.notes, 500) ? null : bad('notes')
    default:
      return null
  }
}

/** Ids of the checks an event reads or changes. */
export function checksTouched(e) {
  const ids = []
  if (e.check_id) ids.push(e.check_id)
  const p = e.payload || {}
  if (e.type === 'lines.moved' && p.to_check_id) ids.push(p.to_check_id)
  if (e.type === 'check.merged' && p.into_check_id) ids.push(p.into_check_id)
  return [...new Set(ids)]
}

// ── Applying events ────────────────────────────────────────────

const fail = (error, code = 'refused') => ({ ok: false, error, code })
const clone = v => (v == null ? v : JSON.parse(JSON.stringify(v)))

// ── Gift vouchers on a check (docs/VOUCHERS.md 6.1 to 6.3) ─────
// Sold: c.vouchers (voucher.added). Spent: a payment in tender gift_voucher
// (its voucher_hold_id), or an item voucher's discount (voucher_hold_id) on
// the dishes it covers. The sequencer checks each against what the server
// reserved (shared/vouchers.js voucherProblem()); these rules keep the check
// right around them, on the till, the hub and the cloud alike.

const sum = (list, f = x => x.amount) => list.reduce((s, x) => s + (Number(f(x)) || 0), 0)
const livePayments = c => (c.payments || []).filter(x => !x.voided)
/** What cash, card and the card machine paid (D6: vouchers sold are paid with these). */
export const moneyPaid = c => sum(livePayments(c).filter(x => MONEY_TENDERS.includes(x.tender)))
/** The item voucher discounts on a check. */
export const voucherDiscounts = c => (c.discounts || []).filter(d => d.voucher_hold_id)
/** The gift vouchers sold and kept: locked at a close (activated) and not refunded. */
const keptVouchers = c => sum((c.vouchers || []).filter(v => v.locked && !v.refunded))

/**
 * Why this payment can't be taken off the check, or null (T1 review fixes).
 * A payment something was refunded against (a gift voucher's, D9) stays: the
 * voucher got that back already, and taking the payment off would give it
 * back again. A cash or card payment the gift vouchers sold and kept still
 * need (D6: what the money left pays must cover them) stays too: the guest
 * would have the voucher and the money back; a voucher sale is refunded
 * instead. { error, code } or null. The till's void and the card machine's
 * refund for a void (routes/posApi.js) both ask this.
 */
export function voidProblem(c, x) {
  if (!c || !x) return null
  if ((c.refunds || []).some(r => r.payment_id === x.id)) {
    return { error: 'Part of this payment was refunded already: it can\'t be taken off', code: 'refunded' }
  }
  const kept = keptVouchers(c)
  if (MONEY_TENDERS.includes(x.tender) && kept > 0 && moneyPaid(c) - (x.voided ? 0 : x.amount) < kept) {
    return { error: 'The gift vouchers sold on this check were paid with this: refund the voucher sale instead', code: 'voucher_money' }
  }
  return null
}
/**
 * What a tender other than cash or card may pay on the check now (D6): what
 * is left to pay, less the gift vouchers sold that money hasn't paid yet.
 * payment.added refuses more; the till's Pay offers a gift voucher this much.
 */
export function nonMoneyLeft(c) {
  const t = checkTotals(c)
  return Math.max(0, t.balance - Math.max(0, t.vouchers.total - moneyPaid(c)))
}

/**
 * What can go back on a gift voucher payment of a closed check (D9): what it
 * paid less its earlier refunds, or 0 when it isn't one of the check's.
 */
export function giftRefundLeft(c, paymentId) {
  const pay = livePayments(c).find(x => x.id === paymentId && x.tender === GIFT_VOUCHER)
  return pay ? Math.max(0, pay.amount - sum((c.refunds || []).filter(x => x.payment_id === pay.id))) : 0
}

/**
 * What can go back in money (every tender but a gift voucher) on a closed
 * check (D9): what was paid, less the gift voucher payments, less the
 * vouchers sold that stay live (all but those refunded and those this refund
 * names, voucherIds), less the money refunded already. May be below 0.
 */
export function moneyRefundLeft(c, voucherIds = []) {
  const t = checkTotals(c)
  const giftPaid = sum(livePayments(c).filter(x => x.tender === GIFT_VOUCHER))
  const live = sum((c.vouchers || []).filter(v => !v.refunded && !voucherIds.includes(v.voucher_id)))
  return t.paid - giftPaid - live - sum((c.refunds || []).filter(x => x.tender !== GIFT_VOUCHER))
}

/**
 * A gift voucher sold on a check in words, as the check and the receipt show
 * it (docs/VOUCHERS.md 6.1): "Gift voucher, card ...8RWC" or "Gift voucher
 * for Sam, emailed 12 Dec" (its send date, else the day it was sold, on the
 * venue's clock: `tz` is the venue's time zone, so a receipt the server or
 * hub prints says what the till says). An item voucher names what it buys.
 * The amount goes beside it. A day that isn't a real day is left out.
 */
export function soldVoucherText(v, tz = 'Europe/London') {
  const what = v?.kind === 'item' && v.name ? 'Gift voucher: ' + v.name : 'Gift voucher'
  if (v?.form === 'card') return what + ', card' + (v.hint ? ' ...' + v.hint : '')
  const day = shortDay(v?.send_on || dayOf(v?.at, tz))
  return what + (v?.for ? ' for ' + v.for : '') + (day ? ', emailed ' + day : ', emailed')
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** The venue's day (YYYY-MM-DD) a time falls on, or null. */
function dayOf(at, tz) {
  if (!at || Number.isNaN(new Date(at).getTime())) return null
  return localDay(at, tz || 'Europe/London')
}
/** "12 Dec" from a real YYYY-MM-DD day, else ''. */
function shortDay(x) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(x || ''))
  if (!m) return ''
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  if (d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return ''
  return Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1]
}

/**
 * Whether a gift voucher event's voucher, payment or discount is still on the
 * check as it now stands (D28; docs/VOUCHERS.md 6.1: a check waits for the
 * cloud's answer "or until staff take it off"): a sale not taken off
 * (voucher.removed), a gift payment not taken off (payment.voided), an item
 * voucher's discount not taken off (discount.removed). The till's close guard
 * (pos/src/lib/store.js voucherWaiting()) waits only on these. Anything else,
 * and a check it can't see, counts as on.
 */
export function voucherEventOn(c, e) {
  const p = e?.payload || {}
  if (!c) return true
  if (e?.type === 'voucher.added') return (c.vouchers || []).some(v => v.id === p.voucher?.id)
  if (e?.type === 'payment.added') return (c.payments || []).some(x => x.id === p.payment?.id && !x.voided)
  if (e?.type === 'discount.applied') return (c.discounts || []).some(d => d.id === p.discount?.id)
  return true
}

/** Whether a check has gift vouchers sold, paid with or taken off dishes. */
export const hasVouchers = c => !!c && ((c.vouchers || []).length > 0
  || livePayments(c).some(x => x.tender === GIFT_VOUCHER) || voucherDiscounts(c).length > 0)
const TAKE_VOUCHER_OFF = 'This dish has a gift voucher on it: take the gift voucher off first'
const hintWords = v => (v.hint ? ' ...' + v.hint : '')

function newCheck(e) {
  const p = e.payload || {}
  return {
    id: e.check_id,
    venue_id: e.venue_id ?? null,
    // The device numbered it (numbers.js); the sequencer stamps the device's code.
    number: p.number ?? null,
    number_code: e.assigned?.number_code ?? p.number_code ?? null,
    order_no: p.order_no ?? null,
    day_id: e.assigned?.day_id ?? null,
    mode: p.mode,
    table_id: p.table_id ?? null,
    tab_name: p.tab_name ?? null,
    covers: p.covers ?? null,
    server_id: p.server_id || e.staff_id,
    revenue_stream_id: p.revenue_stream_id ?? null,
    order_type_id: p.order_type_id ?? null,
    tent: p.tent || null,
    status: 'open',
    opened_at: e.client_at ?? null,
    opened_by: e.staff_id,
    opened_device_id: e.device_id ?? null,
    closed_at: null,
    closed_by: null,
    note: null,
    allergy: null,
    lines: [],
    courses: {},
    sends: [],
    discounts: [],
    promotions: [],
    loyalty: null,
    // The order type's charges (shared/pos/charges.js), as the till worked them out.
    charges: (p.charges || []).map(x => onCheck(x)),
    // Order flows' things the guest took off before ordering (a kiosk).
    ...(p.flows_off && Object.keys(p.flows_off).length ? { flows_off: cleanFlowsOff(p.flows_off) } : {}),
    payments: [],
    refunds: [],
    // Gift vouchers sold on it (voucher.added).
    vouchers: [],
    bills: 0,
    billed: false,
    reopened: 0,
    split_from: p.from_check_id || null,
    merged_into: null,
    cancelled: null,
    events: 0,
    updated_at: e.client_at ?? null,
  }
}

const OPEN_ONLY = new Set([
  'check.covers_set', 'check.table_moved', 'check.tables_joined', 'check.tables_split', 'check.server_changed', 'check.stream_set',
  'check.order_type_set', 'check.tent_set', 'check.renamed', 'check.allergy_set', 'check.flow_asked',
  'line.added', 'line.changed', 'line.deleted', 'lines.sent', 'course.fired', 'line.voided',
  'discount.applied', 'discount.removed', 'promotions.set',
  'charge.added', 'charge.removed', 'charge.restored',
  'lines.moved', 'check.merged', 'payment.added', 'payment.voided', 'check.closed',
  'voucher.added', 'voucher.removed',
])

/**
 * Apply one check event.
 *   checks  { [id]: check } with every check in checksTouched(event) that exists
 *   ctx     { staffById, settings } (shared/pos/permissions.js shapes; settings
 *           = the venue's till settings: its approvals switches, its list
 *           of discounts, settings.discounts, shared/pos/discounts.js, and
 *           of charges, settings.charges, shared/pos/charges.js)
 *           For tables (shared/pos/tables.js), when the caller knows them:
 *           holders = the open checks holding any of tablesAsked(event)
 *           (tableHolders(): the sequencer's from its store, the till's from
 *           the checks it has), and tables (or print.tables) = the venue's
 *           tables { [id]: { label } }. Without them those rules are skipped
 *           (a replay, the Test data page).
 * Returns { ok: true, checks: { [id]: check } } with only the checks it
 * changed (new objects; the input is never changed), or { ok: false, error, code }.
 */
export function applyEvent(checks, e, ctx = {}) {
  const shape = eventProblem(e)
  if (shape) return fail(shape, 'invalid')
  if (!CHECK_EVENTS.includes(e.type)) return fail('Not a check event', 'invalid')
  const staffById = ctx.staffById || {}
  if (!staffById[e.staff_id]) return fail('Unknown staff member', 'staff')
  if (staffById[e.staff_id].kiosk) {
    const why = kioskProblem(checks, e)
    if (why) return fail(why, 'kiosk')
  }
  // A customer display puts what its guest entered on the check, and does nothing else; nobody else does that.
  if (!!staffById[e.staff_id].display !== (e.type === 'check.guest_entry')) {
    return fail(e.type === 'check.guest_entry' ? 'Only a customer display can do this' : 'A customer display can\'t do this', 'display')
  }
  const p = e.payload || {}
  const need = (key, amount) => {
    const why = permissionProblem(staffById, e, key, amount)
    return why ? fail(why, 'permission') : null
  }
  // The venue's "needs a manager" switches (settings.approvals, permissions.js).
  const needManager = action => {
    const why = managerProblem(staffById, e, action, ctx.settings || null)
    return why ? fail(why, 'manager') : null
  }

  // The venue's tables and who holds the ones this event asks for, when known.
  const venueTables = ctx.tables || ctx.print?.tables || null
  const tableName = id => (venueTables?.[id]?.label != null ? 'Table ' + venueTables[id].label : 'That table')
  // A table joined to another open check is that party's: no new check
  // opens on it and none moves to it until it is split off.
  const takenProblem = tableId => {
    if (!tableId || !ctx.holders || !joinedElsewhere(ctx.holders, tableId, e.check_id)) return null
    return fail(tableName(tableId) + ' is combined with another order: split it off that order first', 'table_held')
  }

  if (e.type === 'check.opened') {
    if (checks[e.check_id]) return fail('This check already exists', 'duplicate')
    const taken = takenProblem(p.table_id)
    if (taken) return taken
    return done({ [e.check_id]: newCheck(e) }, e)
  }

  const current = checks[e.check_id]
  if (!current) return fail('Check not found', 'missing')
  if (current.status === 'merged') return fail('This check was merged into another one', 'closed')
  if (OPEN_ONLY.has(e.type) && current.status !== 'open') return fail('This check is closed', 'closed')
  const c = clone(current)
  const findLine = id => c.lines.find(l => l.id === id)
  // New tax for lines (order type or stream changed). Paid-for lines keep
  // their rate only if the till sent none for them.
  const rerate = rates => {
    for (const [lineId, r] of Object.entries(rates || {})) {
      const l = findLine(lineId)
      if (!l || l.status === 'voided') continue
      l.vat_rate = r.vat_rate
      l.tax_rate_id = r.tax_rate_id ?? null
    }
  }
  // The charges a new order type or stream brings (shared/pos/charges.js):
  // one taken off stays off, also after a round trip; ones added on the till stay.
  const switchTo = list => {
    const next = switchCharges(c.charges || [], list || [], c.charges_off)
    c.charges = next.charges
    if (Object.keys(next.off).length) c.charges_off = next.off
    else delete c.charges_off
  }

  switch (e.type) {
    case 'check.covers_set':
      c.covers = p.covers
      break

    case 'check.table_moved': {
      const taken = takenProblem(p.table_id)
      if (taken) return taken
      // The party moves, its joined tables stay with it: only a joined
      // table it moves to stops being one (the old main table is freed),
      // and a check made a tab holds no tables at all.
      const kept = p.table_id ? joinedTables(c).filter(id => id !== p.table_id) : []
      c.table_id = p.table_id ?? null
      withJoined(c, kept)
      if (p.tab_name !== undefined) c.tab_name = p.tab_name
      if (c.table_id) c.mode = c.mode === 'counter' ? 'counter' : 'table'
      else if (c.mode === 'table') c.mode = 'tab'
      break
    }

    case 'check.tables_joined': {
      // No permission of its own, as moving a table has none.
      if (!c.table_id || c.mode === 'counter') return fail('Put the order on a table first', 'no_table')
      if (p.table_ids.includes(c.table_id)) return fail('That is the order\'s own table', 'invalid')
      const have = new Set(tablesOf(c))
      const add = p.table_ids.filter(id => !have.has(id))
      if (have.size + add.length > CHECK_TABLES_MAX) return fail('An order holds ' + CHECK_TABLES_MAX + ' tables at most', 'invalid')
      if (venueTables) {
        const unknown = add.find(id => !venueTables[id])
        if (unknown) return fail('That table isn\'t one of this venue\'s', 'table')
      }
      if (ctx.holders) {
        const held = add.find(id => heldElsewhere(ctx.holders, id, c.id))
        if (held) return fail(tableName(held) + ' has an open order: merge it into this one first', 'table_held')
      }
      withJoined(c, [...joinedTables(c), ...add])
      break
    }

    case 'check.tables_split': {
      const drop = new Set(p.table_ids)
      const joined = joinedTables(c)
      if (p.table_ids.some(id => !joined.includes(id))) return fail('That table isn\'t combined with this order', 'missing')
      withJoined(c, joined.filter(id => !drop.has(id)))
      break
    }

    case 'check.server_changed': {
      if (c.server_id !== e.staff_id) { const no = need('take_over'); if (no) return no }
      if (!staffById[p.server_id]) return fail('Unknown staff member', 'staff')
      c.server_id = p.server_id
      break
    }

    case 'check.stream_set':
      c.revenue_stream_id = p.revenue_stream_id
      for (const l of c.lines) if (l.status !== 'voided') l.revenue_stream_id = p.revenue_stream_id
      rerate(p.lines)
      // The charges of the new stream and the check's order type (the
      // location's matrix, shared/pos/charges.js), as for an order type change.
      if (p.charges !== undefined) switchTo(p.charges)
      c.billed = false
      break

    case 'check.order_type_set':
      c.order_type_id = p.order_type_id
      if (p.tab_name !== undefined) c.tab_name = p.tab_name || null
      if (p.tent !== undefined) c.tent = p.tent || null
      rerate(p.lines)
      // The new type's charges; one taken off stays off (also after a round
      // trip through another type), ones added on the till stay.
      if (p.charges !== undefined) switchTo(p.charges)
      c.billed = false
      break

    case 'check.tent_set':
      c.tent = p.tent || null
      break

    case 'check.renamed':
      c.tab_name = p.tab_name ?? null
      break

    case 'check.note_set':
      c.note = p.note ?? null
      break

    case 'check.allergy_set':
      c.allergy = cleanAllergy(p.allergy)
      break

    case 'check.member_set': {
      // Open or closed: a guest who shows their card after paying still earns.
      if (current.status === 'void') return fail('This check was voided', 'closed')
      const m = p.member
      if (!m && c.discounts.some(d => d.loyalty_redemption_id)) return fail('Take the reward off the check first', 'loyalty')
      if (m && c.loyalty?.member_id && c.loyalty.member_id !== m.id && c.discounts.some(d => d.loyalty_redemption_id)) {
        return fail('Take the reward off the check first', 'loyalty')
      }
      c.loyalty = m ? { member_id: m.id, no: m.no || null, name: (m.name || '').trim() || null, by: e.staff_id, at: e.client_at ?? null } : null
      break
    }

    case 'check.guest_entry': {
      // Open or closed: a guest gives an email address for the receipt after paying.
      if (current.status === 'void') return fail('This check was voided', 'closed')
      const list = c.guest_entries || []
      if (list.length >= GUEST_ENTRIES_MAX) return fail('This check has enough of these', 'full')
      c.guest_entries = [...list, {
        id: p.entry_id, kind: p.kind, at: e.client_at ?? null, display_id: e.staff_id,
        ...(p.kind === 'answer' ? { question: p.question, answer: p.answer } : {}),
      }]
      break
    }

    case 'check.flow_asked': {
      // An order flow's prompt was shown (shared/pos/orderFlows.js): it isn't
      // asked again on this order (unless the flow asks every time), and
      // what came of it is kept for reports.
      const prev = (c.flows_asked || {})[p.flow_id]
      c.flows_asked = {
        ...(c.flows_asked || {}),
        [p.flow_id]: { n: (prev?.n || 0) + 1, answer: p.answer, item_ids: p.item_ids || [], at: e.client_at ?? null, by: e.staff_id },
      }
      break
    }

    case 'line.added': {
      if (findLine(p.line.id)) return fail('This item is already on the check', 'duplicate')
      if (p.line.price_override) { const no = need('price_override'); if (no) return no }
      c.lines.push({
        id: p.line.id, item_id: p.line.item_id ?? null, section_id: p.line.section_id ?? null,
        name: p.line.name, kitchen_name: p.line.kitchen_name || null,
        qty: p.line.qty, unit_price: p.line.unit_price,
        modifiers: p.line.modifiers || [], combo: p.line.combo || null,
        seat: p.line.seat ?? null, course_id: p.line.course_id ?? null,
        note: p.line.note || null, allergies: p.line.allergies || [],
        vat_rate: p.line.vat_rate, tax_rate_id: p.line.tax_rate_id ?? null,
        revenue_stream_id: p.line.revenue_stream_id ?? c.revenue_stream_id,
        price_override: !!p.line.price_override, open_item: !!p.line.open_item,
        // Retail goods and services (migration 267): never on a kitchen screen or ticket.
        ...(p.line.no_kitchen ? { no_kitchen: true } : {}),
        // Put on by an order flow: which, and whether staff may take it off.
        ...(p.line.flow ? { flow: { id: p.line.flow.id, key: p.line.flow.key, removable: p.line.flow.removable } } : {}),
        status: 'new', held: false, send_id: null, sent_at: null,
        added_by: e.staff_id, added_at: e.client_at ?? null, voided: null,
      })
      c.billed = false
      break
    }

    case 'line.changed': {
      const l = findLine(p.line_id)
      if (!l) return fail('Item not found on this check', 'missing')
      if (l.status === 'voided') return fail('This item was voided', 'voided')
      const sentOnly = ['seat']
      const keys = Object.keys(p).filter(k => k !== 'line_id')
      if (l.status !== 'new' && keys.some(k => !sentOnly.includes(k))) {
        return fail('This item was sent to the kitchen: void it instead of changing it', 'sent')
      }
      // Under an item gift voucher: its price stays, and no fewer than the units the voucher takes off.
      const cover = voucherDiscounts(c).find(d => d.line_ids.includes(l.id))
      if (cover) {
        if ((p.unit_price != null && p.unit_price !== l.unit_price) || p.price_override || p.combo !== undefined) return fail(TAKE_VOUCHER_OFF, 'voucher')
        if (p.qty != null && p.qty < l.qty) {
          const units = sum(cover.line_ids.map(findLine).filter(Boolean), x => (Number(x.unit_price) || 0) * (x.id === l.id ? p.qty : (Number(x.qty) || 0)))
          if (units < cover.value) return fail(TAKE_VOUCHER_OFF, 'voucher')
        }
      }
      if (p.price_override || (p.unit_price != null && p.unit_price !== l.unit_price && !p.modifiers)) {
        const no = need('price_override'); if (no) return no
        l.price_override = true
      } else if (p.price_override === false && p.modifiers != null) {
        // Its options priced again at the menu's price (Change options with
        // Use menu price): no longer a typed price.
        l.price_override = false
      }
      if (p.qty != null && p.qty < l.qty) {
        const no = needManager('delete_unsent'); if (no) return no
        // Fewer of a dish an order flow put on that staff may not take off: a manager every time.
        if (l.flow && l.flow.removable === false) { const m = needManager(MANAGER_ALWAYS); if (m) return m }
      }
      if (p.qty != null) l.qty = p.qty
      if (p.unit_price != null) l.unit_price = p.unit_price
      if (p.modifiers != null) l.modifiers = p.modifiers
      if (p.combo !== undefined) l.combo = p.combo
      if (p.seat !== undefined) l.seat = p.seat
      if (p.course_id !== undefined) l.course_id = p.course_id
      if (p.note !== undefined) l.note = p.note || null
      if (p.allergies !== undefined) l.allergies = p.allergies || []
      c.billed = false
      break
    }

    case 'line.deleted': {
      const l = findLine(p.line_id)
      if (!l) return fail('Item not found on this check', 'missing')
      if (l.status !== 'new') return fail('This item was sent to the kitchen: void it instead', 'sent')
      if (voucherDiscounts(c).some(d => d.line_ids.includes(l.id))) return fail(TAKE_VOUCHER_OFF, 'voucher')
      // Swapped for the combo that replaced it: nothing is taken off the order.
      const swapped = p.replaced_by && c.lines.some(x => x.id === p.replaced_by && x.status === 'new')
      if (p.by_flow) {
        // Its order flow took it off (the order stopped matching): only a
        // dish a flow put on, and with no manager (shared/pos/orderFlows.js).
        if (!l.flow) return fail('Only a dish an order flow put on comes off by itself', 'flow')
      } else {
        if (!swapped) { const no = needManager('delete_unsent'); if (no) return no }
        // One a flow put on that staff may not take off: a manager every time
        // (taking off the whole order with Cancel order, or a combo swap, aside).
        if (l.flow && l.flow.removable === false && !p.cancel && !swapped) { const no = needManager(MANAGER_ALWAYS); if (no) return no }
        // Taken off by staff: its flow doesn't put it back on this order.
        if (l.flow) c.flows_off = { ...(c.flows_off || {}), [l.flow.key]: true }
      }
      // Taken off by Cancel order: what the order was worth when cancelled.
      if (p.cancel) c.cancelling = (c.cancelling || 0) + lineGross(l)
      c.lines = c.lines.filter(x => x.id !== p.line_id)
      c.discounts = c.discounts
        .map(d => (d.scope === 'line' ? { ...d, line_ids: d.line_ids.filter(id => id !== p.line_id) } : d))
        .filter(d => d.scope !== 'line' || d.line_ids.length)
      c.billed = false
      break
    }

    case 'lines.sent': {
      const held = new Set(p.held_course_ids || [])
      let sent = 0
      for (const id of p.line_ids) {
        const l = findLine(id)
        if (!l) return fail('Item not found on this check', 'missing')
        if (l.status !== 'new') continue
        l.status = 'sent'
        l.send_id = p.send_id
        l.sent_at = e.client_at ?? null
        l.held = !!(l.course_id && held.has(l.course_id) && !c.courses[l.course_id]?.fired_at)
        sent++
      }
      if (!sent) return fail('Nothing new to send', 'nothing')
      for (const id of held) {
        if (!c.courses[id]?.fired_at) c.courses[id] = { ...(c.courses[id] || {}), held: true, fired_at: null }
      }
      c.sends.push({ id: p.send_id, at: e.client_at ?? null, by: e.staff_id, line_ids: p.line_ids, held_course_ids: [...held] })
      break
    }

    case 'course.fired': {
      const lines = c.lines.filter(l => l.course_id === p.course_id && l.status === 'sent' && l.held)
      if (!lines.length) return fail('Nothing is waiting in this course', 'nothing')
      for (const l of lines) l.held = false
      c.courses[p.course_id] = { held: false, fired_at: e.client_at ?? null, fired_by: e.staff_id }
      break
    }

    case 'line.voided': {
      const l = findLine(p.line_id)
      if (!l) return fail('Item not found on this check', 'missing')
      if (l.status === 'voided') return fail('This item was already voided', 'voided')
      if (l.status === 'new') return fail('This item hasn\'t been sent: delete it instead', 'not_sent')
      if (voucherDiscounts(c).some(d => d.line_ids.includes(l.id))) return fail(TAKE_VOUCHER_OFF, 'voucher')
      const no = need('void') || needManager('void_sent'); if (no) return no
      // A dish an order flow put on that staff may not take off: a manager every time.
      if (l.flow && l.flow.removable === false && !p.cancel) { const m = needManager(MANAGER_ALWAYS); if (m) return m }
      const voided = { at: e.client_at ?? null, day_id: e.assigned?.day_id ?? null, by: e.staff_id, approved_by: e.approved_by || null, reason: p.reason.trim(), waste: p.waste !== false }
      if (p.qty != null && p.qty < l.qty) {
        if (findLine(p.new_line_id)) return fail('This item is already on the check', 'duplicate')
        l.qty -= p.qty
        const part = { ...clone(l), id: p.new_line_id, qty: p.qty, status: 'voided', voided }
        c.lines.splice(c.lines.indexOf(l) + 1, 0, part)
        if (p.cancel) c.cancelling = (c.cancelling || 0) + lineGross(part)
      } else {
        if (p.cancel) c.cancelling = (c.cancelling || 0) + lineGross(l)
        l.status = 'voided'
        l.voided = voided
        // Its order flow doesn't put it on this order again.
        if (l.flow) c.flows_off = { ...(c.flows_off || {}), [l.flow.key]: true }
      }
      c.billed = false
      break
    }

    case 'discount.applied': {
      const d = p.discount
      if (c.discounts.some(x => x.id === d.id)) return fail('This discount is already on the check', 'duplicate')
      if (d.scope === 'line') {
        for (const id of d.line_ids) {
          const l = findLine(id)
          if (!l) return fail('Item not found on this check', 'missing')
          if (l.status === 'voided') return fail('This item was voided', 'voided')
        }
      }
      const covered = voucherDiscounts(c)
      if (d.voucher_hold_id) {
        // An item gift voucher: on dishes nothing else takes off, a check no
        // comp is on (D10, D22), by voucherLineProblem(), the rule the till's
        // picker and the hold (itemCoverProblem()) use too; the sequencer
        // checks the hold, so no discount permission is needed.
        if (covered.some(x => x.voucher_hold_id === d.voucher_hold_id)) return fail('This gift voucher is already on the check', 'duplicate')
        for (const id of d.line_ids || []) {
          const why = voucherLineProblem(c, findLine(id))
          if (why) return fail(why, 'voucher')
        }
        const units = sum(d.line_ids.map(findLine), x => (Number(x.unit_price) || 0) * (Number(x.qty) || 0))
        if (d.value > units) return fail('The gift voucher takes off more than these dishes cost', 'voucher')
      } else if (d.scope === 'line' && covered.some(x => x.line_ids.some(id => d.line_ids.includes(id)))) {
        return fail(TAKE_VOUCHER_OFF, 'voucher')
      } else if (d.comp && covered.length) {
        return fail('A gift voucher is on this check: take it off before comping', 'voucher')
      }
      if (d.voucher_hold_id) {
        // Checked above.
      } else if (d.loyalty_redemption_id) {
        // A reward the member spends: the sequencer checks the reservation
        // (shared/loyalty.js loyaltyProblem); no discount permission needed.
        if (!c.loyalty?.member_id) return fail('Add the member to the check first', 'loyalty')
        if (c.discounts.some(x => x.loyalty_redemption_id === d.loyalty_redemption_id)) return fail('This reward is already on the check', 'duplicate')
      } else if (d.preset_id) {
        // One of the discounts set up in Store tech (shared/pos/discounts.js):
        // its own type, value and scope; a manager only when it says so.
        const preset = discountList(ctx.settings).find(x => x.id === d.preset_id)
        if (!preset) return fail('This discount isn\'t on the till\'s list any more', 'preset')
        const why = presetMismatch(preset, d)
        if (why) return fail(why, 'preset')
        if (preset.needs_manager) { const no = needManager(MANAGER_ALWAYS); if (no) return no }
      } else if (d.comp) {
        const no = need('comp'); if (no) return no
      } else {
        let pct = d.type === 'percent' ? d.value : 100
        if (d.type === 'amount') {
          const t = checkTotals(c)
          const base = d.scope === 'line'
            ? t.lines.filter(x => d.line_ids.includes(x.id)).reduce((s, x) => s + x.net, 0)
            : t.net
          if (base <= 0) return fail('Nothing left to discount', 'nothing')
          pct = Math.min(100, Math.ceil(d.value * 100 / base))
        }
        // Typed in on the till: the role's Type a discount, up to its limit
        // (shared/pos/permissions.js, migration 246); else a manager's PIN.
        const no = need('open_discount', pct); if (no) return no
      }
      c.discounts.push({
        id: d.id, scope: d.scope, line_ids: d.scope === 'line' ? d.line_ids : [],
        type: d.comp ? 'percent' : d.type, value: d.comp ? 100 : d.value, comp: !!d.comp,
        name: (d.name || (d.comp ? 'Comp' : 'Discount')).trim(), reason: (d.reason || '').trim() || null,
        ...(d.loyalty_redemption_id ? { loyalty_redemption_id: d.loyalty_redemption_id } : {}),
        ...(d.preset_id ? { preset_id: d.preset_id } : {}),
        // An item gift voucher: what it was sold for (its face), as the cloud
        // found it when it took the hold (sequencer.js assigned.voucher_face),
        // for the day's figures (Item vouchers redeemed, R1).
        ...(d.voucher_hold_id ? { voucher_hold_id: d.voucher_hold_id, face: Number.isInteger(e.assigned?.voucher_face) ? e.assigned.voucher_face : null } : {}),
        by: e.staff_id, approved_by: e.approved_by || null, at: e.client_at ?? null, day_id: e.assigned?.day_id ?? null,
      })
      c.billed = false
      break
    }

    case 'discount.removed': {
      if (!c.discounts.some(d => d.id === p.discount_id)) return fail('Discount not found', 'missing')
      c.discounts = c.discounts.filter(d => d.id !== p.discount_id)
      c.billed = false
      break
    }

    case 'promotions.set':
      c.promotions = p.promotions.map(x => ({ promotion_id: x.promotion_id, name: x.name, ...(x.kind === 'combo' ? { kind: 'combo', count: x.count || 1 } : {}), lines: x.lines }))
      break

    case 'charge.added': {
      const list = c.charges || []
      if (list.some(x => x.id === p.charge.id)) return fail('This charge is on the check already', 'duplicate')
      if (list.length >= CHECK_CHARGES_MAX) return fail('This check has as many charges as it can take', 'charges')
      const by = { added: true, added_by: e.staff_id, added_at: e.client_at ?? null }
      if (p.charge.list) {
        // From the company's list (the Charges window, a till layout button):
        // as it is on the list the venue's settings carry, or refused. One an
        // order flow put on (shared/pos/orderFlows.js) is optional as the
        // flow says when the venue's flows say so, else as the list has it.
        const fromFlow = p.charge.flow ? flowChargeAdd(ctx.settings?.flows, p.charge) : null
        const listed = fromFlow ? chargeList(ctx.settings?.charges).find(y => y.id === p.charge.id) : null
        const why = chargeMismatch(listed ? { ...p.charge, optional: listed.optional } : p.charge, ctx.settings?.charges)
        if (why) return fail(why, 'charge')
        const mark = p.charge.flow ? { flow: { id: p.charge.flow.id, key: p.charge.flow.key } } : {}
        c.charges = [...list, onCheck(p.charge, { ...by, ...mark })]
      } else {
        // Typed in on the till: always one staff may take off again, on the
        // whole check, without VAT.
        c.charges = [...list, onCheck({
          id: p.charge.id, name: p.charge.name, kind: p.charge.kind, value: p.charge.value,
          optional: true, min_covers: 0, vat_rate: 0, tax_rate_id: null,
        }, by)]
      }
      c.billed = false
      break
    }

    case 'charge.removed': {
      const x = (c.charges || []).find(y => y.id === p.charge_id)
      if (!x) return fail('Charge not found', 'missing')
      if (p.by_flow) {
        // Its order flow took it off (the order stopped matching): off the
        // check altogether, only a charge a flow put on, no manager.
        if (!x.flow) return fail('Only a charge an order flow put on comes off by itself', 'flow')
        c.charges = c.charges.filter(y => y.id !== x.id)
        c.billed = false
        break
      }
      if (x.removed) return fail('This charge is off the check already', 'duplicate')
      // Optional ones by anyone (unless the venue's switch says a manager);
      // ones that aren't optional by a manager every time.
      const no = needManager(x.optional ? 'remove_charge' : MANAGER_ALWAYS)
      if (no) return no
      c.charges = c.charges.map(y => y.id !== x.id ? y : {
        ...y, removed: true, reason: p.reason.trim(), removed_by: e.staff_id,
        approved_by: e.approved_by || null, removed_at: e.client_at ?? null,
      })
      // Taken off by staff: its order flow doesn't put it back on this order.
      if (x.flow) c.flows_off = { ...(c.flows_off || {}), [x.flow.key]: true }
      c.billed = false
      break
    }

    case 'charge.restored': {
      const x = (c.charges || []).find(y => y.id === p.charge_id)
      if (!x) return fail('Charge not found', 'missing')
      if (!x.removed) return fail('This charge is on the check', 'duplicate')
      c.charges = c.charges.map(y => y.id !== x.id ? y : {
        ...y, removed: false, reason: null, removed_by: null, approved_by: null, removed_at: null,
      })
      // Put back: its order flow looks after it again (and takes it off when
      // the order stops matching).
      if (x.flow && c.flows_off?.[x.flow.key]) {
        const { [x.flow.key]: _, ...rest } = c.flows_off
        c.flows_off = rest
      }
      c.billed = false
      break
    }

    case 'lines.moved': {
      const target = checks[p.to_check_id]
      if (!target) return fail('The other check wasn\'t found', 'missing')
      if (target.status !== 'open') return fail('The other check is closed', 'closed')
      if (hasVouchers(c) || hasVouchers(target)) return fail('Gift vouchers are on one of these checks: they can\'t be moved between checks', 'vouchers')
      const no = need('transfer'); if (no) return no
      const ids = new Set(p.line_ids)
      const moving = c.lines.filter(l => ids.has(l.id))
      if (moving.length !== ids.size) return fail('Item not found on this check', 'missing')
      const t = clone(target)
      if (moving.some(l => t.lines.some(x => x.id === l.id))) return fail('Already on the other check', 'duplicate')
      c.lines = c.lines.filter(l => !ids.has(l.id))
      t.lines.push(...moving.map(l => ({ ...l, moved_from: c.id })))
      // Line discounts go with their lines.
      const keep = [], carry = []
      for (const d of c.discounts) {
        if (d.scope !== 'line') { keep.push(d); continue }
        const stay = d.line_ids.filter(id => !ids.has(id))
        const go = d.line_ids.filter(id => ids.has(id))
        if (stay.length) keep.push({ ...d, line_ids: stay })
        if (go.length) carry.push({ ...d, id: stay.length ? d.id.slice(0, 20) + go[0].slice(-6) : d.id, line_ids: go })
      }
      c.discounts = keep
      t.discounts = [...t.discounts.filter(d => !carry.some(x => x.id === d.id)), ...carry]
      // Courses carry their fired / held state.
      for (const l of moving) if (l.course_id && c.courses[l.course_id] && !t.courses[l.course_id]) t.courses[l.course_id] = c.courses[l.course_id]
      // The order's allergy flag goes with its dishes (they were made under it).
      if (c.allergy) t.allergy = mergeAllergy(t.allergy, c.allergy)
      c.promotions = []
      t.promotions = []
      c.billed = false
      t.billed = false
      t.events = (t.events || 0) + 1
      t.updated_at = e.client_at ?? t.updated_at
      return done({ [c.id]: c, [t.id]: t }, e)
    }

    case 'check.merged': {
      const target = checks[p.into_check_id]
      if (!target) return fail('The other check wasn\'t found', 'missing')
      if (target.status !== 'open') return fail('The other check is closed', 'closed')
      if (c.payments.some(x => !x.voided)) return fail('This check has payments: move its items instead', 'paid')
      if (hasVouchers(c) || hasVouchers(target)) return fail('Gift vouchers are on one of these checks: they can\'t be merged', 'vouchers')
      const no = need('transfer'); if (no) return no
      const t = clone(target)
      t.lines.push(...c.lines.map(l => ({ ...l, moved_from: c.id })))
      t.discounts.push(...c.discounts.filter(d => d.scope === 'line'))
      for (const [id, s] of Object.entries(c.courses)) if (!t.courses[id]) t.courses[id] = s
      t.covers = (Number(t.covers) || 0) + (Number(c.covers) || 0) || t.covers
      if (c.allergy) t.allergy = mergeAllergy(t.allergy, c.allergy)
      t.promotions = []
      t.billed = false
      t.events = (t.events || 0) + 1
      t.updated_at = e.client_at ?? t.updated_at
      c.lines = []
      c.discounts = []
      c.promotions = []
      // Merged away, it holds no tables (the check it went into keeps its own).
      withJoined(c, [])
      c.status = 'merged'
      c.merged_into = t.id
      c.closed_at = e.client_at ?? null
      c.closed_by = e.staff_id
      return done({ [c.id]: c, [t.id]: t }, e)
    }

    case 'bill.printed':
      c.bills = (c.bills || 0) + 1
      if (c.status === 'open') c.billed = true
      break

    case 'payment.added': {
      const x = p.payment
      if (c.payments.some(y => y.id === x.id)) return fail('This payment is already on the check', 'duplicate')
      const t = checkTotals(c)
      if (t.balance <= 0) return fail('Nothing left to pay', 'paid')
      if (x.amount > t.balance) return fail('That is more than is left to pay (' + (t.balance / 100).toFixed(2) + ')', 'overpaid')
      if (x.tendered != null && x.tendered < x.amount) return fail('Less cash given than the amount', 'invalid')
      if (x.voucher_hold_id && livePayments(c).some(y => y.voucher_hold_id === x.voucher_hold_id)) return fail('This gift voucher is already paying on the check', 'duplicate')
      // Gift vouchers sold are paid in money (D6): another tender pays only what they leave.
      if (!MONEY_TENDERS.includes(x.tender)) {
        const may = nonMoneyLeft(c)
        if (x.amount > may) {
          return fail(may <= 0
            ? 'The gift vouchers sold on this check are paid in cash or by card'
            : 'Only ' + moneyShort(may) + ' can be paid this way: the gift vouchers sold are paid in cash or by card', 'voucher_money')
        }
      }
      c.payments.push({
        id: x.id, tender: x.tender, label: x.label || null, amount: x.amount, tip: x.tip || 0,
        tendered: x.tendered ?? null, change: x.tendered != null ? x.tendered - x.amount : 0,
        ref: x.ref || null, seat: x.seat ?? null, card_payment_id: x.card_payment_id || null,
        ...(x.voucher_hold_id ? { voucher_hold_id: x.voucher_hold_id } : {}),
        ...(x.voucher_no != null ? { voucher_no: otherVoucherRef(x.voucher_no) } : {}),
        by: e.staff_id, at: e.client_at ?? null, day_id: e.assigned?.day_id ?? null, voided: false,
      })
      break
    }

    case 'payment.voided': {
      const x = c.payments.find(y => y.id === p.payment_id)
      if (!x) return fail('Payment not found', 'missing')
      if (x.voided) return fail('This payment was already taken off', 'voided')
      // A card machine payment comes off only once its money is back on the card.
      if (x.tender === 'card_integrated' && !p.card_refund_id) return fail('Refund it to the card first', 'card_refund')
      // Refunded against, or paying for vouchers sold and kept (D9, D6).
      const why = voidProblem(c, x); if (why) return fail(why.error, why.code)
      const no = need('void'); if (no) return no
      x.voided = true
      if (p.card_refund_id) x.card_refund_id = p.card_refund_id
      x.void_reason = p.reason.trim()
      x.voided_by = e.staff_id
      x.voided_at = e.client_at ?? null
      break
    }

    case 'check.closed': {
      if (p.cancel_reason != null) {
        // Cancel order: the till voids what was sent and takes the rest off
        // first (in the same batch), so nothing is left on it to pay for.
        if (c.lines.some(isActiveLine)) return fail('Take the items off the order first', 'items')
        if (c.payments.some(x => !x.voided)) return fail('Take the payments off first', 'paid')
        if ((c.vouchers || []).length) return fail('Take the gift vouchers sold off the order first', 'vouchers')
        if (voucherDiscounts(c).length) return fail('Take the gift voucher off the dishes first', 'vouchers')
        const no = needManager('cancel_order'); if (no) return no
        c.status = 'void'
        c.cancelled = { reason: p.cancel_reason.trim(), value: c.cancelling || 0, by: e.staff_id, approved_by: e.approved_by || null, at: e.client_at ?? null, day_id: e.assigned?.day_id ?? null }
        delete c.cancelling
        c.closed_at = e.client_at ?? null
        c.closed_by = e.staff_id
        c.billed = false
        c.final = summary(c)
        break
      }
      const t = checkTotals(c)
      const sold = c.vouchers || []
      const empty = !c.lines.some(isActiveLine) && !c.payments.some(x => !x.voided) && !sold.length
      if (!empty && t.balance !== 0) {
        return fail(t.balance > 0 ? 'There is still ' + (t.balance / 100).toFixed(2) + ' to pay' : 'More was paid than the total: take a payment off first', 'balance')
      }
      if (t.vouchers.total > moneyPaid(c)) {
        return fail('The gift vouchers sold are paid in cash or by card: ' + moneyShort(t.vouchers.total - moneyPaid(c)) + ' of them is paid another way', 'voucher_money')
      }
      // Sold: they stay on the check, also if it is opened again (refund them instead).
      for (const v of sold) v.locked = true
      c.status = empty && !c.lines.length ? 'void' : 'closed'
      c.closed_at = e.client_at ?? null
      c.closed_by = e.staff_id
      c.billed = false
      c.final = summary(c)
      break
    }

    case 'check.reopened': {
      if (current.status === 'open') return fail('This check is already open', 'open')
      const no = need('reopen'); if (no) return no
      c.status = 'open'
      c.closed_at = null
      c.closed_by = null
      c.reopened = (c.reopened || 0) + 1
      // Its joined tables come back with it, but for the ones another open
      // check has taken since.
      if (ctx.holders) withJoined(c, joinedTables(c).filter(id => !heldElsewhere(ctx.holders, id, c.id)))
      c.final = null
      c.cancelled = null
      delete c.cancelling
      break
    }

    case 'refund.added': {
      if (current.status !== 'closed') return fail('Refunds are made on a closed check', 'open')
      const no = need('refund') || needManager('refund'); if (no) return no
      const r = p.refund
      if (c.refunds.some(y => y.id === r.id)) return fail('This refund is already on the check', 'duplicate')
      const t = checkTotals(c)
      if (r.amount > t.paid - t.refunded) return fail('That is more than was paid', 'invalid')
      const sold = c.vouchers || []
      if (r.tender === GIFT_VOUCHER) {
        // Back on the gift voucher that paid it, at most what it paid less what went back already (D9).
        const pay = livePayments(c).find(x => x.id === r.payment_id && x.tender === GIFT_VOUCHER)
        if (!pay) return fail('Refund to a gift voucher that paid this check', 'voucher')
        const left = giftRefundLeft(c, pay.id)
        if (r.amount > left) return fail('That is more than this gift voucher paid (' + moneyShort(left) + ' can go back on it)', 'voucher_refund')
      } else {
        // A sale refund names the vouchers sold here, for what they were sold for.
        const named = (r.voucher_ids || []).map(id => sold.find(v => v.voucher_id === id))
        if (named.some(v => !v)) return fail('A voucher on this refund wasn\'t sold on this check', 'voucher')
        const again = named.find(v => v.refunded)
        if (again) return fail('Voucher' + hintWords(again) + ' was refunded already', 'voucher')
        if (named.length && r.amount !== sum(named)) return fail('The refund must be ' + money(sum(named)) + ', what the vouchers were sold for', 'voucher_refund')
        // Money back (D9, every tender but a gift voucher): what was paid that
        // way, less the vouchers sold that stay live, less what went back already.
        const live = sum(sold.filter(v => !v.refunded && !named.includes(v)))
        const cap = moneyRefundLeft(c, named.map(v => v.voucher_id))
        if (r.amount > cap) {
          if (cap <= 0) {
            return fail(live ? 'The gift vouchers sold on this check stay live: refund the vouchers themselves'
              : 'This was paid by gift voucher: refund it to the voucher', 'voucher_refund')
          }
          return fail('At most ' + moneyShort(cap) + ' can go back this way: '
            + (live ? 'the gift vouchers sold on this check stay live' : 'the rest was paid by gift voucher'), 'voucher_refund')
        }
        for (const v of named) v.refunded = r.id
      }
      c.refunds.push({
        id: r.id, tender: r.tender, amount: r.amount, reason: r.reason.trim(), line_ids: r.line_ids || [],
        card_refund_id: r.card_refund_id || null,
        ...(r.payment_id ? { payment_id: r.payment_id } : {}),
        ...(r.voucher_ids?.length ? { voucher_ids: [...r.voucher_ids] } : {}),
        by: e.staff_id, approved_by: e.approved_by || null, at: e.client_at ?? null, day_id: e.assigned?.day_id ?? null,
      })
      c.final = summary(c)
      break
    }

    case 'voucher.added': {
      // A sale the server reserved (POST /pos-api/vouchers/issues); the
      // sequencer checks it (voucherProblem()). No role permission (D19):
      // the venue's switch can make it need a manager.
      const v = p.voucher
      const list = c.vouchers || []
      if (list.some(x => x.id === v.id || x.voucher_id === v.voucher_id)) return fail('This voucher is on the check already', 'duplicate')
      const no = needManager('sell_voucher'); if (no) return no
      c.vouchers = [...list, {
        id: v.id, voucher_id: v.voucher_id, design_id: v.design_id ?? null, kind: v.kind, form: v.form, amount: v.amount,
        vat_rate: v.vat_rate ?? null, name: (v.name || '').trim() || null, for: (v.for || '').trim() || null, hint: v.hint || null,
        voucher_no: v.voucher_no ? normaliseVoucherNo(v.voucher_no) : null, send_on: v.send_on || null,
        by: e.staff_id, at: e.client_at ?? null, day_id: e.assigned?.day_id ?? null, locked: false, refunded: null,
      }]
      c.billed = false
      break
    }

    case 'voucher.removed': {
      const list = c.vouchers || []
      const v = list.find(x => x.id === p.id)
      if (!v) return fail('This voucher isn\'t on the check', 'missing')
      if (v.locked) return fail('This voucher was sold when the check closed: refund it instead', 'locked')
      c.vouchers = list.filter(x => x.id !== p.id)
      c.billed = false
      break
    }

    default:
      return fail('Not handled: ' + e.type, 'invalid')
  }
  return done({ [c.id]: c }, e)
}

function done(changed, e) {
  for (const c of Object.values(changed)) {
    if (c.id === e.check_id) {
      c.events = (c.events || 0) + 1
      c.updated_at = e.client_at ?? c.updated_at
      c.last_event_id = e.id
    }
  }
  return { ok: true, checks: changed }
}

/** The figures stored with a closed check (reports read these). */
export function summary(c) {
  const t = checkTotals(c)
  return {
    subtotal: t.subtotal, discount: t.discount, service_charge: t.service_charge, total: t.total,
    vat: t.vat_total, paid: t.paid, tips: t.tips, refunded: t.refunded, items: t.items,
    vouchers: t.vouchers.total,
  }
}

/** Apply a list of events in order; refused ones are returned, the rest applied. */
export function replay(checks, events, ctx) {
  let state = { ...checks }
  const refused = []
  for (const e of events) {
    const r = applyEvent(state, e, ctx)
    if (r.ok) state = { ...state, ...r.checks }
    else refused.push({ event: e, error: r.error, code: r.code })
  }
  return { checks: state, refused }
}

// ── For the till ───────────────────────────────────────────────

/** Lines added but not sent yet. */
export const unsentLines = c => (c?.lines || []).filter(l => l.status === 'new')

/** Courses on a check with items waiting to be fired. */
export function heldCourses(c) {
  const ids = new Set((c?.lines || []).filter(l => l.status === 'sent' && l.held && l.course_id).map(l => l.course_id))
  return [...ids]
}

/** Display number: a counter order's number (#112), else the check's (T2-47). */
export function checkLabel(c) {
  if (!c) return ''
  if (c.order_no != null) return '#' + c.order_no
  return numberText(c) || '…'
}

export { lineGross }
