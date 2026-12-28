// The Order tab of Supplier orders in words: what waits, what a list says about its next
// deliveries, how an order being filled in and one just ordered are said; and how a number typed
// in a purchasing box is read. Every figure is the API's; only what is said about it, and in
// which order, is decided here. Relative imports only: api/test reads this file.

import { amountKeys, isAmount, readAmount } from '../../../../shared/amounts.js'
import { dayText, deadlineText, fmtNum, formatBase, nowAt, orderDay, orderDeadline } from '../../../../shared/procurement.js'
import { count, packWords } from './deliveryWords.js'
import { names } from './itemWords.js'

export { count, names }
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const upper = s => (s ? s[0].toUpperCase() + s.slice(1) : '')
const pounds = n => '£' + Number(n || 0).toFixed(2)

/** What an order from a list is called; one with no list is for other items. */
export const OTHER_ITEMS = 'Other items'
export const orderName = o => o?.list_name || OTHER_ITEMS

// ── Numbers ──────────────────────────────────────────────────

/**
 * What a quantity or price box keeps of what was typed, and the number it is: { text, value }, value
 * null while there is no number yet. Null in place of it all for a key the box doesn't take. One comma
 * is the decimal point, whatever follows it: "2,345" kg off a scale is 2.345, never 2,345. Anything
 * else is read as every amount is (shared/amounts.js: "1,240.50" is 1240.5).
 */
export function numberFrom(typed, { minus = false } = {}) {
  const text = amountKeys(typed, { minus })
  if (!text) return String(typed ?? '').trim() ? null : { text: '', value: null }
  if (!/\d/.test(text)) return /^-?[.,]?$/.test(text) ? { text, value: null } : null
  if (!isAmount(text)) return null
  return { text, value: /^-?\d*,\d*$/.test(text) ? Number(text.replace(',', '.')) : readAmount(text) }
}

// ── What waits ───────────────────────────────────────────────

/** The orders on the Deliveries tab that wait for somebody: not sent yet, due today or late. today: the venue's day. */
export const deliveriesWaiting = (orders, today) =>
  (orders || []).filter(p => p.status === 'to_send' || (p.status === 'sent' && p.delivery_date <= today)).length

/** Drafts somebody began: opening a list makes an empty one, and that isn't work left. */
export const begun = drafts => (drafts || []).filter(d => d.line_count > 0 || d.return_note)

/** The drafts begun, the one whose supplier has to be ordered from first at the top. */
export function toFinish(drafts, lists, at = new Date()) {
  const when = d => { const n = nextToOrder((lists || []).filter(l => l.id === d.list_id), at); return n ? byWhen(n.supplier) : '9' }
  return begun(drafts).map(d => ({ d, w: when(d) })).sort((a, b) => a.w.localeCompare(b.w)).map(x => x.d)
}

/** The orders not with their supplier yet, in one line: whose, and what stopped the ones that didn't go. */
export function unsentWords(orders) {
  const who = names([...new Set(orders.map(p => p.supplier_name))])
  const failed = orders.filter(p => p.email_status === 'failed' && p.send_error).length
  const unsure = orders.filter(p => p.email_status === 'unsure' && p.send_error).length
  return who + '.'
    + (failed ? ' ' + count(failed, 'email') + " didn't go." : '')
    + (unsure ? ' ' + count(unsure, 'email') + ' may not have gone: check.' : '')
}

/**
 * The sentence under Supplier orders on the Order tab. requests, drafts: GET /purchasing/orders;
 * unsent: the orders still to send; lists: GET /purchasing/lists?venue_id=.
 */
export function homeSays({ lists, requests = [], drafts = [], unsent = [], canApprove = false, canOrder = false }, at = new Date()) {
  if (!lists) return ''
  const open = begun(drafts)
  const waits = [
    requests.length && count(requests.length, 'order') + (canApprove ? ' to approve' : ' waiting for approval'),
    unsent.length && (requests.length ? unsent.length : count(unsent.length, 'order')) + ' not sent yet',
    open.length && (requests.length || unsent.length ? open.length : count(open.length, 'order')) + ' to finish',
  ].filter(Boolean)
  if (waits.length) return list(waits) + '.'
  if (!lists.length) return 'Order from your suppliers, and book in what arrives.'
  const next = nextToOrder(lists, at)
  if (!next) return canOrder ? 'Nothing is waiting. Pick a list to order from.' : 'Nothing is waiting.'
  return 'Nothing is waiting. Next is ' + next.supplier.name + ': ' + deadlineText(next.supplier, next.supplier.next_delivery, next.now) + ' for ' + dayText(next.supplier.next_delivery) + '.'
}

/** When a supplier's next delivery has to be ordered by, as something to sort on: a day with no time is its end. */
const byWhen = s => { const d = orderDeadline(s, s.next_delivery); return d.date + ' ' + (d.time || '24:00') }

/** The list whose supplier has to be ordered from first: { list, supplier, now }, or null while no list says. */
export function nextToOrder(lists, at = new Date()) {
  let first = null
  for (const l of lists || []) {
    for (const s of l.suppliers || []) {
      if (s.next_delivery && (!first || byWhen(s) < byWhen(first.supplier))) first = { list: l, supplier: s, now: nowAt(l.timezone, at) }
    }
  }
  return first
}

/**
 * A list's next deliveries, the one to order for first at the top: { rows: [{ id, name, day, by, today }],
 * more }, more how many suppliers aren't said. today: it has to be ordered today.
 */
export function listDeliveries(l, at = new Date(), most = 3) {
  const now = nowAt(l.timezone, at)
  const all = (l.suppliers || []).filter(s => s.next_delivery).sort((a, b) => byWhen(a).localeCompare(byWhen(b)) || a.name.localeCompare(b.name))
  return {
    rows: all.slice(0, most).map(s => ({
      id: s.id, name: s.name, day: dayText(s.next_delivery), by: deadlineText(s, s.next_delivery, now),
      today: orderDeadline(s, s.next_delivery).date === now.date,
    })),
    more: Math.max(0, all.length - most),
  }
}

// ── Filling one in ───────────────────────────────────────────

/** The sentence under an order's name while it is filled in or waits. when: a moment in words. */
export function formSays(o, when) {
  if (!o) return ''
  if (o.status === 'requested') return 'Asked for by ' + (o.requested_by || 'someone') + (o.requested_at ? ' on ' + when(o.requested_at) : '') + '. ' + (o.can_place ? 'Check it, change what you need, then order it.' : 'A manager checks it and orders it.')
  if (o.return_note) return 'Sent back' + (o.returned_by ? ' by ' + o.returned_by : '') + '. Change it, then ' + (o.can_place ? 'order it.' : 'send it for approval again.')
  return o.can_edit ? 'Say how many packs you want. Each one is saved as you type it.' : 'You can look at this order but not change it.'
}

/** Whether everything typed is saved. tone: busy, late, done. */
export function savesSay({ busy = 0, failed = 0 } = {}) {
  if (failed) return { tone: 'late', text: count(failed, 'item') + ' not saved' }
  return busy ? { tone: 'busy', text: 'Saving' } : { tone: 'done', text: 'Saved' }
}

/**
 * What is known about an item beside its quantity, in one line. view: which of it is asked for; counted: the venue
 * counts its stock; said: the usual amount is on its button already, in packs, so it isn't said twice in two units.
 */
export function itemFacts(it, { quote = null, view = {}, suggested = null, counted = true, said = false } = {}) {
  const base = n => formatBase(n, it.base_unit)
  const s = it.stock
  const last = view.last && it.last
  return [
    it.kitchen_name && 'comes from ' + it.kitchen_name + ': ask them for it',
    view.supplier && quote && 'From ' + quote.supplier_name,
    s && (s.on_hand != null ? 'on hand ' + base(s.on_hand) : counted && 'not counted yet'),
    it.par_base != null && !said && 'usual ' + base(it.par_base),
    s?.on_order > 0 && base(s.on_order) + ' on its way',
    s?.on_order_later > 0 && base(s.on_order_later) + ' more coming later',
    s?.used_7d > 0 && 'sales used ' + base(s.used_7d) + ' in 7 days',
    last && 'last time ' + fmtNum(last.qty) + (quote && last.pack_label !== quote.pack_label ? ' (' + packWords(last.pack_label) + ')' : '') + ' for ' + dayText(last.delivery_date),
    suggested != null && 'suggested ' + fmtNum(suggested),
  ].filter(Boolean).map((t, i) => (i ? t : upper(t))).join(', ')
}

/** The button that puts the usual amount on a line: what is missing up to it, or the amount as it is. */
export const usualLabel = (packs, mode) => (mode === 'up_to' ? 'Needs ' : 'Usual ') + count(packs, 'pack')

/** How this venue's usual amounts are read, for whoever wonders. o: the order. */
export function usualWords(o) {
  if (!o?.par_mode) return ''
  const change = o.sees_stock ? ' Change that on the Stock page, Settings.' : ''
  if (o.par_mode === 'up_to') return 'The usual amount (par) is what should be on the shelf. What is on hand and on its way in time is taken off it.' + change
  return 'The usual amount (par) is what to order, whatever is on the shelf.'
    + (o.par_mode_venue === 'up_to' ? ' This venue takes off what is on hand, but your role can\'t see Stock, so the whole amount is filled in here.'
      : !o.stock_counted ? ' Once this venue has an approved stock count, what is on hand can be taken off it.' : '')
    + change
}

/** What Fill in the usual amounts did, once. */
export function filledWords(n, mode) {
  if (!n) return mode === 'up_to' ? 'Nothing to fill in. Each item has an amount already, or there is enough of it.' : 'Nothing to fill in. Each item with a usual amount has one already.'
  return 'Filled in ' + count(n, 'item') + (mode === 'up_to' ? ' with what is missing up to the usual amount.' : ' with the usual amount.') + ' Change what you need.'
}

/** What Suggest filled in and why, once. note: { supplier, arrives, after, same, enough, none }; waiting: how many still wait for OK. */
export function suggestWords(note, waiting) {
  const what = 'to arrive ' + dayText(note.arrives) + ' and last until ' + dayText(note.after)
  return [
    waiting ? 'Suggested ' + count(waiting, 'amount') + ' from ' + note.supplier + ', ' + what + ': what sales should use until then, less what is here and on its way. ' + (waiting === 1 ? 'Check it, then OK it.' : 'Check them, then OK them.') + ' Nothing is saved until you do.'
      : 'Suggested from ' + note.supplier + ', ' + what + '.',
    note.same > 0 && count(note.same, 'item was', 'items were') + ' already right.',
    note.enough > 0 && count(note.enough, 'item needs', 'items need') + ' none.',
    note.none.length > 0 && 'Nothing suggested for ' + names(note.none, 6) + ': no sales use in four weeks and no usual amount.',
  ].filter(Boolean).join(' ')
}

// ── Each supplier's part ─────────────────────────────────────

/**
 * What a supplier's part of an order goes out with unless somebody says otherwise: { day, asked, by, agreed,
 * notes }. day: orderDay()'s; asked: the day the request asked for; by: who picked another one; agreed: { with }
 * when that day was agreed with the supplier; notes: what the request wrote (empty when it cleared it), else the
 * venue's driver instructions for the supplier (migration 233), the same rule the API uses on placing.
 */
export function partDetails(order, supplier) {
  const a = order.supplier_options?.[supplier.id]
  const day = orderDay({ suggested: order.suggested_for?.[supplier.id], asked: a?.delivery_date, next: supplier.next_delivery }, order.today) || order.today
  return {
    day, asked: a?.asked_date || a?.delivery_date || null, by: a?.asked_date ? a.day_set_by || null : null,
    agreed: a?.agreed && a.delivery_date === day ? { with: a.agreed.day_agreed_with || '' } : null,
    notes: (a && Object.prototype.hasOwnProperty.call(a, 'notes') ? a.notes : supplier.driver_instructions) || '',
  }
}

/** What was changed of a part's details, as the API takes it, or null. was, is: partDetails(). */
export function detailChanges(was, is) {
  const day = is.day !== was.day || !!is.agreed !== !!was.agreed || (is.agreed?.with || '').trim() !== (was.agreed?.with || '').trim()
  const notes = is.notes.trim() !== was.notes.trim()
  return day || notes ? { ...(day ? { delivery_date: is.day } : {}), ...(notes ? { notes: is.notes.trim() } : {}) } : null
}

// ── The bar, the review, and ordered ─────────────────────────

/** What a supplier's part is short of its minimum by, before VAT, or 0. g: { supplier, totals }. */
export const shortOf = g => (g.totals && g.supplier.min_order && g.totals.subtotal < g.supplier.min_order ? g.supplier.min_order - g.totals.subtotal : 0)

/** The bar at the foot of an order: { main, parts: [{ id, text, short }] }, a part for each supplier. groups: [{ supplier, lines, totals }]. */
export function barWords(groups) {
  const lines = groups.reduce((n, g) => n + g.lines.length, 0)
  if (!lines) return { main: 'Nothing picked yet', parts: [] }
  const priced = groups.every(g => g.totals)
  return {
    main: count(lines, 'item') + ' from ' + count(groups.length, 'supplier') + (priced ? ', ' + pounds(groups.reduce((s, g) => s + g.totals.total, 0)) + ' with VAT' : ''),
    parts: groups.map(g => {
      const short = shortOf(g)
      return { id: g.supplier.id, short: short > 0, text: g.supplier.name + (g.totals ? ' ' + pounds(g.totals.total) : ' ' + count(g.lines.length, 'item')) + (short ? ', ' + pounds(short) + ' under their minimum' : '') }
    }),
  }
}

/** The review's button: who it orders from. */
export const orderLabel = groups => 'Order from ' + (groups.length === 1 ? groups[0].supplier.name : count(groups.length, 'supplier'))

/** What happens to a supplier's order once it is ordered. */
export function sendHint(s) {
  if (s.send_method === 'email') return s.email ? 'It is emailed to ' + s.email + '.' : 'There is no email address for them: send it yourself after this.'
  if (s.send_method === 'print') return 'You print it and give it to them after this.'
  if (s.send_method === 'excel') return 'You send them the Excel file after this.'
  return 'You send them the PDF after this.'
}

/** Why the review's button waits, or ''. */
export function reviewWaits({ blocked = [], unanswered = [] }) {
  if (blocked.length) return 'Look at the delivery day of ' + names(blocked) + ' first.'
  if (unanswered.length) return 'Say what to do about the order already open with ' + names(unanswered) + ' first.'
  return ''
}

/**
 * Just ordered. result: POST /purchasing/orders/:id/submit; now: { [order id]: the order as it was read
 * since }, so an email that went, or didn't, is said as it is.
 */
export function placedSays(result, now = {}) {
  const added = new Set(result.added_to || [])
  const all = result.purchase_orders
  const fresh = all.filter(p => !added.has(p.id)).length
  const how = p => {
    const email = now[p.id]?.email?.status
    if (['failed', 'unsure'].includes(email)) return 'failed'
    if (email === 'sent' || (now[p.id]?.status ?? p.status) === 'sent') return 'emailed'
    if (result.results.find(r => r.id === p.id)?.queued) return 'going'
    return p.status === 'to_send' ? 'yours' : ''
  }
  const said = (key, one, many = one) => {
    const n = all.filter(p => how(p) === key).length
    return n > 0 && (n === all.length ? (n === 1 ? 'It ' + one : 'They ' + many) : n + ' ' + (n === 1 ? one : many)) + '.'
  }
  return [
    upper(list([fresh && count(fresh, 'new order'), added.size && 'added to ' + count(added.size, 'order') + ' already open'].filter(Boolean))) + '.',
    said('failed', "didn't get emailed: see what to do below", "didn't get emailed: see what to do below"),
    said('going', 'is being emailed', 'are being emailed'),
    said('emailed', 'is emailed', 'are emailed'),
    said('yours', 'is yours to send', 'are yours to send'),
  ].filter(Boolean).join(' ')
}

/** Why the bar's button waits, or ''. gone: the names of the items that can't be ordered as they are; waiting: how many filled-in amounts nobody has OK'd. */
export function barWaits({ gone = [], waiting = 0 }) {
  if (gone.length) return names(gone) + ' can\'t be ordered: pick another price or take ' + (gone.length === 1 ? 'it' : 'them') + ' off.'
  if (waiting) return count(waiting, 'amount') + ' filled in for you: OK ' + (waiting === 1 ? 'it' : 'them') + ' or change ' + (waiting === 1 ? 'it' : 'them') + ' first.'
  return ''
}
