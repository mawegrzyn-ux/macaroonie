// The Deliveries side of Supplier orders in words: the sentence under the page's
// name, what an order's state and its email are said as, what is still to do before
// a delivery can be booked in. Every figure is the API's and every rule is
// shared/procurement.js's or shared/returns.js's; only what is said about them is
// decided here. Relative imports only: api/test reads this file
// (api/test/purchasing-delivery-words.test.mjs).

import {
  addDays, dayText, deadlinePassed, deadlineText, deliveryTempOk, DELIVERY_TEMP_MAX, fmtNum, itsName, itsNo, nowAt, orderNo, orderNoIn, RECEIVE_STATUSES,
} from '../../../../shared/procurement.js'

export const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const cap = s => s.slice(0, 1).toUpperCase() + s.slice(1)

/** An order by its number, as people say it ("Order 10", "order 10"), and a delivery that came without one. Paper says PO-00010. */
export { itsNo, orderNo, orderNoIn }
/** A pack as it is said: "Bag, 1 kg" for "Bag · 1 kg". */
export const packWords = label => String(label ?? '').replace(/\s*·\s*/g, ', ')

/** A pack's two parts, for a column of its own: ['Bag', '1 kg'] for "Bag · 1 kg". */
export const packSplit = label => {
  const [name, ...size] = String(label ?? '').split(/\s*·\s*/)
  return [name, size.join(', ')]
}

/** A moment in full, as the device's own clock says it. */
export const when = t => (t ? new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '')

/** A day beside today: "today", "tomorrow", "yesterday", else "Fri 25 Dec". */
export function nearDay(date, now) {
  if (date === now.date) return 'today'
  if (date === addDays(now.date, 1)) return 'tomorrow'
  if (date === addDays(now.date, -1)) return 'yesterday'
  return dayText(date)
}

/** A moment at the venue: "today at 14:05", "Mon 21 Dec at 10:22". */
export function nearTime(at, now, tz) {
  if (!at) return ''
  const t = nowAt(tz, new Date(at))
  return nearDay(t.date, now) + ' at ' + t.time
}

const who = by => (by ? ' by ' + by : '')

// ── The list ───────────────────────────────────────────────────

/**
 * An order running late at the venue's time: one still to send once the supplier's cut-off for its day
 * has passed ('send'), or one sent whose delivery day has gone without being booked in ('book_in').
 * Null otherwise. The same rules as Home's tasks.
 */
export function poLateness(po, now = nowAt(po.venue_timezone || po.timezone)) {
  if (po.status === 'to_send' && deadlinePassed(po, po.delivery_date, now)) return 'send'
  if (po.status === 'sent' && po.delivery_date < now.date) return 'book_in'
  return null
}

/** The open orders in the order they are wanted: due today, late, still to send, on their way. */
export function deliveryGroups(pos, now) {
  const soonest = (a, b) => a.delivery_date.localeCompare(b.delivery_date) || a.number - b.number
  const sent = pos.filter(p => p.status === 'sent').sort(soonest)
  return {
    today: sent.filter(p => p.delivery_date === now.date),
    late: sent.filter(p => p.delivery_date < now.date),
    toSend: pos.filter(p => p.status === 'to_send').sort(soonest),
    coming: sent.filter(p => p.delivery_date > now.date),
  }
}

/** The Deliveries tab's sentence. groups: deliveryGroups()'s answer. */
export function deliveriesSays(groups, now) {
  if (!groups) return ''
  const { today, late, toSend, coming } = groups
  if (!today.length && !late.length && !toSend.length && !coming.length) return 'Nothing is on its way.'
  const parts = []
  if (today.length) parts.push(count(today.length, 'delivery', 'deliveries') + ' due today.')
  if (late.length) parts.push((today.length ? late.length : count(late.length, 'delivery', 'deliveries')) + (late.length === 1 ? ' is' : ' are') + ' late and not booked in.')
  if (toSend.length) parts.push(count(toSend.length, 'order') + ' still to send.')
  if (!today.length && !late.length) parts.unshift('Nothing due today.')
  if (!parts.length || (!toSend.length && !today.length && !late.length)) parts.push(coming.length + ' on ' + (coming.length === 1 ? 'its' : 'their') + ' way, the next ' + nearDay(coming[0].delivery_date, now) + '.')
  return parts.join(' ')
}

/** What a card says under the supplier's name: "Order 10, due today, 3 items, £19.90". money: writes a price, or null when they aren't seen. */
export function cardWords(po, now, money = null) {
  const day = nearDay(po.delivery_date, now)
  const due = po.status === 'received' ? (po.no_order ? 'came ' : 'for ') + day
    : po.status === 'cancelled' ? 'was for ' + day
      : po.status === 'sent' ? (po.delivery_date < now.date ? 'was due ' : 'due ') + day : 'for ' + day
  return [itsName(po), due, count(po.line_count, 'item'), money && po.total != null && money(po.total)].filter(Boolean).join(', ')
}

// ── One order ──────────────────────────────────────────────────

/** An order's lines that weren't right when it was booked in. */
const wrongLines = po => po.lines.filter(l => !l.added_on_receipt && l.receive_status && l.receive_status !== 'ok')

/** An order's state in a sentence, under its name. */
export function orderSays(po, now) {
  const day = nearDay(po.delivery_date, now)
  const email = po.email?.status
  if (po.status === 'cancelled') return 'Cancelled' + (po.cancelled_at ? ' ' + nearTime(po.cancelled_at, now, po.timezone) + who(po.cancelled_by) : '') + '.'
  if (po.status === 'received') {
    const wrong = wrongLines(po).length
    const all = po.lines.filter(l => !l.added_on_receipt).length
    return 'Booked in' + (po.received_at ? ' ' + nearTime(po.received_at, now, po.timezone) + who(po.received_by) : '') + '. '
      + (po.no_order ? 'It came without an order.' : wrong ? (all === 1 ? 'It wasn\'t right.' : wrong + ' of ' + count(all, 'item') + (wrong === 1 ? ' wasn\'t' : ' weren\'t') + ' right.') : 'Everything ordered came.')
  }
  if (po.status === 'sent') {
    if (po.delivery_date < now.date) return 'It was due ' + day + ' and isn\'t booked in. Did it come?'
    if (po.delivery_date === now.date) return 'Due today. Book it in when it arrives.'
    return 'Sent' + (po.sent_at ? ' ' + nearTime(po.sent_at, now, po.timezone) : '') + ', and due ' + day + '.'
  }
  const goes = email === 'waiting' || email === 'sending'
  if (goes) return 'On its way to ' + po.supplier_name + ' by email, for ' + day + '.'
  const late = deadlinePassed(po, po.delivery_date, now)
  const by = po.delivery_date < now.date ? ' That day has gone: pick another.'
    : late ? ' Their cut-off for that day has passed: ring them, or pick another day.' : ' ' + cap(deadlineText(po, po.delivery_date, now)) + '.'
  return (po.amended_at ? 'To send again' : 'Not sent yet') + ', for ' + day + '.' + by
}

/**
 * What an order's email is doing, in one line, and what to do about it: { state, tone, text }, or null with
 * nothing to say. waiting and sending are on their way; late is still tried; failed didn't go; unsure may have.
 */
export function emailSays(po, at) {
  const state = po?.email?.status
  const them = po?.supplier_name
  if (state === 'waiting' || state === 'sending') return { state, tone: 'busy', text: 'Emailing it to ' + (po.supplier_email || them) + '. You can leave this page.' }
  if (state === 'late') {
    return { state, tone: 'due', text: 'The email to ' + them + ' hasn\'t gone yet. We are still trying.' + (po.status === 'to_send' ? ' If it can\'t wait, send it another way: then the email doesn\'t go.' : '') }
  }
  // Marked sent another way, booked in or cancelled since: there is nothing left to put right.
  if ((state === 'failed' || state === 'unsure') && po.send_error) {
    if (state === 'unsure') return { state, tone: 'late', text: po.send_error + (po.status === 'to_send' ? ' If they have it, mark it as sent.' : '') }
    return {
      state, tone: 'late',
      text: (po.status === 'sent' ? 'The new copy didn\'t go. ' + them + ' still has the one sent ' + at(po.sent_at) + '. ' : 'Not emailed. ') + po.send_error
        + (po.status === 'to_send' ? ' Email it again, or send it another way.' : ''),
    }
  }
  if (state === 'sent') return { state, tone: 'done', text: 'Emailed to ' + (po.sent_to || them) + ' ' + at(po.sent_at) + '.' }
  return null
}

/**
 * The one next step of an order, and the step beside it when there are two ways on: 'email', 'send' (the window
 * with the other ways, and Mark as sent) or 'book'. ask: they may have it already, so another email is asked about.
 */
export function nextStep(po) {
  if (po.status === 'sent') return { main: 'book' }
  if (po.status !== 'to_send') return {}
  const email = po.email?.status
  if (email === 'waiting' || email === 'sending') return { other: 'send' }
  if (!po.supplier_email || email === 'late') return { main: 'send' }
  if (email === 'unsure' && po.send_error) return { main: 'send', other: 'email', ask: true }
  return { main: 'email', other: 'send' }
}

/** What came of a line, when it wasn't as ordered: "Short: 5 came of 8 (one box crushed)". */
export function lineCame(l) {
  const word = RECEIVE_STATUSES.find(s => s.key === l.receive_status)?.label
  const got = l.received_qty ?? 0
  return word + (l.receive_status === 'missing' ? '' : ': ' + fmtNum(got) + ' came' + (got !== l.qty ? ' of ' + fmtNum(l.qty) : '')) + (l.receive_note ? ' (' + l.receive_note + ')' : '')
}

/** The delivery check kept with an order: { ok, text }. */
export function checkSays(check) {
  const wrong = [!check.packaging_ok && 'the packaging', !check.damage_ok && 'damage', !check.quality_ok && 'quality or dates', !check.temp_ok && 'the temperature'].filter(Boolean)
  return {
    ok: !wrong.length && !!check.accepted,
    text: (wrong.length ? 'Something was wrong: ' + list(wrong) : 'Every check was fine') + (check.product_temp_c != null ? ', at ' + check.product_temp_c + ' °C' : '') + '. '
      + (check.accepted ? 'The delivery was accepted.' : 'The delivery was not accepted.') + (check.corrective_action ? ' What was done: ' + check.corrective_action + '.' : ''),
  }
}

// ── Booking in ─────────────────────────────────────────────────

export const TEMP_WORDS = {
  chilled: { label: 'Chilled goods', limit: DELIVERY_TEMP_MAX.chilled + ' °C or colder' },
  frozen: { label: 'Frozen goods', limit: DELIVERY_TEMP_MAX.frozen + ' °C or colder' },
}

/** The sentence under "Book in Market Greens". */
export function bookingSays(po, now) {
  if (po.no_order && !po.id) return 'It came without an order. Add what is here, then book it in.'
  if (po.status === 'received') return cap(itsNo(po)) + ' is booked in. Put right what was wrong, then save it.'
  const items = count(po.lines.filter(l => !l.added_on_receipt).length, 'item')
  return orderNo(po.number) + ', ' + (po.delivery_date < now.date ? 'was due ' : 'due ') + nearDay(po.delivery_date, now) + ', ' + items + '. Tick what came, change what didn\'t.'
}

/**
 * A line of the booking-in form once an invoice was read over it. row: { received_qty, status, note, ticked, changed };
 * said: what the invoice says of it. A line nobody touched takes all of it. One counted by hand keeps its count (the
 * invoice says what was charged, not what is on the pallet) and takes only that another product came, which its price
 * and its allergens go by, unless it has a word of its own. Without an order nothing came instead of anything.
 */
export function readOver(row, said, { noOrder = false } = {}) {
  if (!row?.changed) return { ...row, ...said, note: said.note ?? row?.note ?? '', ticked: !!row?.ticked && said.received_qty === row?.received_qty && !said.status }
  const instead = said.status === 'substituted' && !noOrder && !row.status && Number(row.received_qty) > 0
  return instead ? { ...row, status: 'substituted', note: row.note || said.note, ticked: false } : row
}

/**
 * What still stops a delivery from being booked in, in the order it is on the page: [{ key, text }], empty when
 * nothing does. key: the part of the page it is in.
 *   lines: [{ ticked }], extras: how many aren't decided, nothing: a delivery without an order with nothing on it
 *   has: { chilled, frozen } whether any came, temps: { chilled, frozen }, problem: a check failed, done: what was done about it
 */
export function bookingLeft({ noOrder = false, lines = [], extras = 0, nothing = false, has = {}, temps = {}, problem = false, done = '' }) {
  const out = []
  const left = noOrder ? 0 : lines.filter(l => !l.ticked).length
  if (nothing) out.push({ key: 'extras', text: 'Add what came.' })
  if (left) out.push({ key: 'lines', text: left === lines.length ? 'Tick what came, or say everything did.' : count(left, 'item') + ' to tick or change.' })
  if (extras) out.push({ key: 'extras', text: noOrder ? count(extras, 'item') + (extras === 1 ? ' isn\'t' : ' aren\'t') + ' finished.' : count(extras, 'line') + ' on the invoice ' + (extras === 1 ? 'needs' : 'need') + ' a decision.' })
  for (const k of ['chilled', 'frozen']) if (has[k] && temps[k] == null) out.push({ key: k, text: 'Take the temperature of the ' + k + ' goods.' })
  if (problem && !String(done).trim()) out.push({ key: 'done', text: 'Say what was done about it.' })
  return out
}

/** Is a temperature out of its limit, in words: null while it is fine or not taken. */
export const tempProblem = (storage, temp) => (deliveryTempOk(storage, temp) ? null : 'Too warm: ' + TEMP_WORDS[storage].label.toLowerCase() + ' should be ' + TEMP_WORDS[storage].limit + '.')

/**
 * An invoice beside what came, in a sentence. check: one of the order's invoice_checks; money: writes a price, or null
 * when they aren't seen (then the check only knows what didn't come).
 */
export function invoiceSays(check, money = null) {
  const open = check.credits.filter(c => !c.asked && !c.maybe)
  const maybe = check.credits.filter(c => !c.asked && c.maybe)
  const said = []
  if (open.length) said.push(money ? 'It charges ' + money(open.reduce((n, c) => n + c.net, 0)) + ' too much, before VAT.' : 'It charges for things that didn\'t come.')
  else if (check.credits.some(c => c.asked)) said.push('What it charged too much was asked for.')
  for (const w of check.wrong || []) {
    said.push(w.label + ' asks for ' + (money && w.asked != null ? money(w.asked) : 'a credit') + ' for ' + w.name + (w.now > 0 ? ', and it is ' + money(w.now) + ' now. Cancel it and ask again.' : money ? ', which isn\'t owed any more. Cancel it.' : ', and the delivery was changed since. Look at it again.'))
  }
  if (maybe.length) said.push(count(maybe.length, 'line') + ' on it ' + (maybe.length === 1 ? 'was' : 'were') + 'n\'t booked in. Did ' + (maybe.length === 1 ? 'it' : 'they') + ' come?')
  if (check.sums?.lines === false) said.push('Its lines don\'t add up to its total before VAT.')
  if (check.sums?.total === false) said.push('Its VAT and total don\'t add up.')
  if (said.length) return said.join(' ')
  return money ? 'It charges for what came, at the prices you ordered at.' : 'It charges for what came.'
}

/** The credits each supplier still owes, longest waiting first: [{ id, name, email, returns, total, overdue, chased_at }]. Those not sent yet aren't theirs to answer. */
export function creditsBySupplier(returns) {
  const by = new Map()
  for (const r of returns || []) {
    if (r.status !== 'sent') continue
    const s = by.get(r.supplier_id) || { id: r.supplier_id, name: r.supplier_name, email: r.supplier_email, returns: [], total: 0, overdue: 0, chased_at: null }
    s.returns.push(r)
    s.total = r.credit_expected == null || s.total == null ? null : s.total + Number(r.credit_expected)
    if (r.overdue) s.overdue++
    if (r.chased_at && (!s.chased_at || r.chased_at > s.chased_at)) s.chased_at = r.chased_at
    by.set(r.supplier_id, s)
  }
  return [...by.values()].sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name))
}

// ── Returns ────────────────────────────────────────────────────

/** The Returns tab's sentence. list: the returns shown, all: whether settled ones are in it. */
export function returnsSays(returns, all, money = null) {
  if (!returns) return ''
  const owed = returns.filter(r => ['open', 'sent'].includes(r.status))
  if (!owed.length) return all && !returns.length ? 'Goods you send back to a supplier are kept here, with their credit notes.' : 'No credit notes are owed to you.'
  const late = owed.filter(r => r.overdue).length
  const worth = money && owed.every(r => r.credit_expected != null) ? money(owed.reduce((n, r) => n + Number(r.credit_expected), 0)) : null
  return count(owed.length, 'credit note') + (owed.length === 1 ? ' is' : ' are') + ' owed to you' + (worth ? ', ' + worth + ' before VAT' : '') + '.'
    + (late ? ' ' + (late === owed.length ? (late === 1 ? 'It has' : 'They have') : late + (late === 1 ? ' has' : ' have')) + ' waited too long.' : '')
}

/** What a return's row says: "2 items, went back Mon 21 Dec, from order 10", or for a credit request "Asked for Mon 21 Dec, invoice INV-7, order 10". */
export function returnSays(ret, day) {
  if (ret.kind === 'claim') return cap(['asked for ' + day(ret.returned_at), ret.invoice_number && 'invoice ' + ret.invoice_number, orderNoIn(ret.po_number), ret.credit_note_number && 'credit note ' + ret.credit_note_number].filter(Boolean).join(', '))
  return cap([count(ret.line_count, 'item'), 'went back ' + day(ret.returned_at), 'from ' + orderNoIn(ret.po_number), ret.credit_note_number && 'credit note ' + ret.credit_note_number].filter(Boolean).join(', '))
}
