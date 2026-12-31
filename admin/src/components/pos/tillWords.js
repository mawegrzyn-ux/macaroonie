// src/components/pos/tillWords.js
//
// Setting up the till, in words: the sentence each Store tech page opens with
// and the line under each thing on its lists. And the one rule those pages
// share for a form left open while the server's copy changes (carry(),
// changedOnly()).
// No React and relative imports only: api/test/till-setup-pages.test.mjs
// reads this file.

import { POS_PERMISSIONS } from '../../../../shared/pos/permissions.js'
import { chargeValueText, chargeOnText, onDishes, perDish } from '../../../../shared/pos/charges.js'
import { discountValueText } from '../../../../shared/pos/discounts.js'
import { streamReceiptMode, streamOrderPrompt } from '../../../../shared/pos/tillSettings.js'

/** "Eat in, Take out and Delivery". */
export const listWords = (a, word = 'and') => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' ' + word + ' ' + a[a.length - 1])
/** A long list, cut: "Eat in, Take out and 3 more". */
export const someOf = (a, max = 3) => (a.length <= max ? listWords(a) : a.slice(0, max).join(', ') + ' and ' + (a.length - max) + ' more')
/** "1 course", "4 courses". */
export const many = (n, one, more = one + 's') => n + ' ' + (n === 1 ? one : more)

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * A form open on `base` and now holding `draft`, when the server's copy
 * becomes `saved`: what was changed here stays, everything else follows the
 * server. So a save never loses what was typed after it, and a fresh copy
 * never puts old text back.
 */
export function carry(base, draft, saved) {
  if (same(draft, base) || same(draft, saved)) return saved
  const out = {}
  for (const k of Object.keys(saved)) out[k] = same(draft[k], base[k]) ? saved[k] : draft[k]
  return out
}

/**
 * What was changed here, of a form open on `base`: a save sends only this, so
 * that a page left open never puts back what someone else changed beside it.
 */
export const changedOnly = (base, form) => Object.fromEntries(Object.entries(form).filter(([k, v]) => !same(v, base[k])))

// Order types

export function typesSentence(types) {
  const on = types.filter(t => t.is_active)
  if (!on.length) return 'No order types yet.'
  return many(on.length, 'way', 'ways') + ' an order is served, at every venue: ' + someOf(on.map(t => t.name), 5) + '.'
}

// Discounts

export function discountsSentence(list) {
  if (!list.length) return 'The discounts staff can pick by name on every till. There are none yet.'
  const n = list.filter(d => d.needs_manager).length
  return many(list.length, 'discount') + ' to pick by name on every till. '
    + (!n ? 'None needs a manager.' : n === list.length ? (n === 1 ? 'It needs a manager.' : 'All of them need a manager.') : many(n, 'needs', 'need') + ' a manager.')
}

const DISCOUNT_ON = { any: 'the check or off items', check: 'the whole check', line: 'the items staff pick' }

/** "Takes 50% off the whole check. Anyone signed in on a till can use it." One that needs a manager says so in its chip. */
export function discountSays(d) {
  return 'Takes ' + discountValueText(d) + ' off ' + (DISCOUNT_ON[d.scope] || DISCOUNT_ON.any) + '.'
    + (d.needs_manager ? '' : ' Anyone signed in on a till can use it.')
}

/** What stops a discount being saved, or null. */
export function discountProblem(f, max) {
  if (!f.name.trim()) return 'Give it a name.'
  if (!(f.value > 0)) return f.kind === 'percent' ? 'Say how much it takes off, like 10%.' : 'Say how much it takes off, like £5.00.'
  if (f.kind === 'percent' && f.value > 100) return 'It can take off 100% at most.'
  if (f.kind === 'amount' && f.value > max) return 'It can take off £' + (max / 100).toLocaleString('en-GB') + ' at most.'
  return null
}

// Charges

/** "Adds 12.5% to checks of 6 or more guests. Staff can take it off. No VAT on it." */
export function chargeSays(x, { names, rate } = {}) {
  const value = x.kind === 'percent' ? chargeValueText(x) : chargeValueText({ ...x, per: 'check' })
  const on = onDishes(x) ? chargeOnText(x, names) : null
  const guests = x.min_covers ? x.min_covers + ' or more guests' : null
  const adds = x.kind === 'percent'
    ? on ? value + ' of ' + on : value + ' to ' + (guests ? 'checks of ' + guests : 'the check')
    : perDish(x) ? value + ' for each ' + (on ? 'of these: ' + on : 'dish')
      : on ? value + ' when the check has ' + on : value + ' to ' + (guests ? 'checks of ' + guests : 'the check')
  // The guests are said already where the sentence ends on the check.
  const said = !guests || (!on && !(x.kind === 'amount' && perDish(x)))
  return 'Adds ' + adds + (said ? '' : ', on checks of ' + guests) + '. '
    + (x.optional ? 'Staff can take it off.' : 'Only a manager can take it off.')
    + (rate ? ' VAT on it: ' + rate + '.' : ' No VAT on it.')
}

/** Where a charge goes on by itself at this venue: "Zqx Bar (Eat in, Take out), Terrace (Eat in)". */
export function chargeWhere(x, streams, types) {
  const at = id => { const i = types.findIndex(t => t.id === id); return i < 0 ? types.length : i }
  const name = id => types.find(t => t.id === id)?.name || 'an order type taken off'
  return streams.map(s => {
    const ids = (x.where || []).filter(w => w.stream === s.id).map(w => w.type).sort((a, b) => at(a) - at(b))
    return ids.length ? s.name + ' (' + ids.map(name).join(', ') + ')' : null
  }).filter(Boolean).join(', ')
}

export function chargesSentence(charges, venue) {
  if (!charges.length) return 'What checks have added: a service charge, a packaging fee, a cup deposit. There are none yet.'
  const auto = charges.filter(x => (x.where || []).length).map(x => x.name)
  return many(charges.length, 'charge') + '. ' + (auto.length
    ? someOf(auto) + (auto.length === 1 ? ' goes' : ' go') + ' on checks by ' + (auto.length === 1 ? 'itself' : 'themselves') + ' at ' + venue + '.'
    : 'None goes on a check by itself at ' + venue + '.')
}

/** What stops a charge being saved, or null. */
export function chargeProblem(f, { maxPercent, maxAmount }) {
  if (!f.name.trim()) return 'Give it a name.'
  if (!(f.value > 0)) return f.kind === 'percent' ? 'Say how much it adds, like 12.5%.' : 'Say how much it adds, like £0.50.'
  if (f.kind === 'percent' && f.value > maxPercent) return 'It can add ' + maxPercent + '% at most.'
  if (f.kind === 'amount' && f.value > maxAmount) return 'It can add £' + (maxAmount / 100).toLocaleString('en-GB') + ' at most.'
  if (f.basis === 'dishes' && !f.item_ids.length && !f.section_ids.length) return 'Pick the dishes or menu sections it is on.'
  return null
}

// Courses

export function coursesSentence(courses) {
  const on = courses.filter(c => c.is_active)
  if (!courses.length) return 'The order dishes go to the kitchen in, like Starters, then Mains. There are none yet.'
  if (!on.length) return courses.length === 1 ? 'The one course isn\'t in use.' : 'None of the ' + courses.length + ' courses is in use.'
  const held = on.filter(c => c.hold_by_default).map(c => c.name)
  return many(on.length, 'course') + ', in the order they go to the kitchen.' + (held.length
    ? ' ' + someOf(held) + (held.length === 1 ? ' waits' : ' wait') + ' until staff fire ' + (held.length === 1 ? 'it' : 'them') + '.' : '')
}

export function courseSays(c) {
  return [
    !c.is_active && 'Not in use.',
    c.short_name && 'Printed as ' + c.short_name + '.',
    c.hold_by_default ? 'Waits until staff fire it.' : 'Goes to the kitchen with the rest.',
  ].filter(Boolean).join(' ')
}

// Revenue streams

export function streamsSentence(streams, venue) {
  if (!streams.length) return 'Where sales are counted, like Restaurant, Bar or Terrace. Add one before you add a till.'
  const on = streams.filter(s => s.is_active)
  const off = streams.length - on.length
  return 'Sales at ' + venue + ' are counted under ' + (on.length ? someOf(on.map(s => s.name), 4) : 'nothing') + '.'
    + (off ? ' ' + many(off, 'stream is', 'streams are') + ' switched off.' : '')
}

const ASKS = { ask: 'asks for', required: 'must have' }

/** One order type of a stream: "Take out (asks for a name, must have a tent number)". */
function typeAsks(x, name) {
  const asks = [
    ASKS[x.ask_name] && ASKS[x.ask_name] + ' a name',
    ASKS[x.ask_tent] && ASKS[x.ask_tent] + ' a tent number',
  ].filter(Boolean)
  return name + (asks.length ? ' (' + asks.join(', ') + ')' : '')
}

const COVERS = { off: 'Doesn\'t ask how many guests', ask: 'Asks how many guests', must: 'Must know how many guests' }
const RECEIPTS = { ask: 'Asks about the receipt', always: 'Always prints a receipt', never: 'Prints no receipt' }

/** A stream in three lines: what it offers, what it sells, what its tills ask. */
export function streamSays(s, { types, menus }) {
  const named = id => types.find(t => t.id === id)?.name || 'An order type taken off'
  const offers = (s.order_types || []).filter(x => x.enabled).map(x => typeAsks(x, named(x.order_type_id)))
  const start = types.find(t => t.id === s.default_order_type_id)?.name
  const sells = (s.menu_ids || []).map(id => menus.find(m => m.id === id)?.name).filter(Boolean)
  return [
    (offers.length ? 'Offers ' + listWords(offers) + '.' : 'Offers no order types.') + (start && offers.length > 1 ? ' New checks start as ' + start + '.' : ''),
    sells.length ? 'Sells ' + listWords(sells) + '.' : 'Sells every menu.',
    [
      COVERS[s.covers || 'ask'],
      RECEIPTS[streamReceiptMode(s)].replace(/^./, c => c.toLowerCase()),
      s.seats === false && 'no seat numbers',
      s.courses === false && 'no courses',
      streamOrderPrompt(s) === 'two' && 'asks for the order type first, then the details',
    ].filter(Boolean).join(', ') + '.',
  ]
}

// Till roles

/** What a role may do, by when it comes up. Every permission is in one of these (the test holds it). */
export const ROLE_GROUPS = [
  { key: 'check', title: 'While an order is open', keys: ['void', 'comp', 'price_override', 'transfer', 'take_over', 'phone_orders', 'sold_out'] },
  { key: 'money', title: 'Money', keys: ['open_discount', 'refund', 'reopen', 'open_drawer'] },
  { key: 'day', title: 'The day\'s figures', keys: ['reports', 'close_day'] },
  { key: 'others', title: 'For other people', keys: ['manager'] },
]

const MAY = {
  void: 'take back items the kitchen has',
  comp: 'give items free',
  price_override: 'change prices',
  transfer: 'move items between checks',
  take_over: 'work on other people\'s checks',
  sold_out: 'mark dishes sold out',
  open_discount: 'type a discount',
  refund: 'refund',
  reopen: 'reopen closed checks',
  open_drawer: 'open the drawer',
  phone_orders: 'take phone orders',
  reports: 'see reports',
  close_day: 'close the day',
  manager: 'approve for others',
}

/** The permissions as the window lists them: the shared list, in groups, each with its words. */
export function roleGroups() {
  const by = Object.fromEntries(POS_PERMISSIONS.map(p => [p.key, p]))
  const placed = new Set(ROLE_GROUPS.flatMap(g => g.keys))
  const rest = POS_PERMISSIONS.filter(p => !placed.has(p.key))
  return [
    ...ROLE_GROUPS.map(g => ({ ...g, items: g.keys.map(k => by[k]).filter(Boolean) })),
    ...(rest.length ? [{ key: 'more', title: 'Also', items: rest }] : []),
  ]
}

/** "Can take back items the kitchen has, give items free and approve for others." */
export function roleSays(p = {}) {
  const on = roleGroups().flatMap(g => g.items).filter(x => p[x.key]).map(x => {
    const words = MAY[x.key] || x.label.toLowerCase()
    return x.key === 'open_discount' ? words + (p.discount_max_pct ? ' up to ' + p.discount_max_pct + '%' : ' of nothing yet') : words
  })
  return on.length === POS_PERMISSIONS.length ? 'Can do everything on the till' + (p.discount_max_pct < 100 ? ', with a typed discount up to ' + (p.discount_max_pct || 0) + '%' : '') + '.'
    : on.length ? 'Can take orders and payments, ' + (on.length === 1 ? 'and ' : '') + listWords(on) + '.' : 'Can take orders and payments, nothing more.'
}

export function rolesSentence(roles) {
  if (!roles.length) return 'What each person may do on a till without a manager. There are none yet.'
  const n = roles.filter(r => r.permissions?.manager).map(r => r.name)
  return many(roles.length, 'role') + ', the same at every venue. ' + (n.length
    ? someOf(n) + ' can approve what someone else\'s role doesn\'t allow.'
    : 'None can approve for others, so nobody\'s PIN can allow what a role doesn\'t.')
}

// Till staff and PINs

export function staffSentence(staff, venue) {
  if (!staff.length) return 'Nobody works at ' + venue + ' yet.'
  const no = staff.filter(p => !p.has_pin).length
  return (staff.length === 1 ? '1 person' : staff.length + ' people') + ' at ' + venue + '. '
    + (!no ? 'Everyone has a PIN.' : no === staff.length ? 'Nobody has a PIN yet, so nobody can sign in on a till.'
      : many(no, 'has', 'have') + ' no PIN, so can\'t sign in on a till.')
}

/** What stops a PIN being saved, or null: what it must be is said, never what it is. */
export function pinProblem(pin, again) {
  if (!pin && !again) return null
  if (!/^[0-9]{4,6}$/.test(pin)) return 'A PIN is 4 to 6 digits.'
  if (!again) return 'Type the PIN again, to be sure.'
  return pin === again ? null : 'The two PINs aren\'t the same. Type them again.'
}

// Receipts and payments, Till to cash-up

export function receiptsSentence(settings, venue) {
  const ways = (settings.tenders || []).filter(t => t.enabled).map(t => t.label)
  return venue + ' takes ' + (ways.length ? listWords(ways) : 'no payments yet') + '. Its trading day starts at ' + String(settings.day_starts_at || '04:00').slice(0, 5) + '.'
}

export function reconSentence(fields, map, auto, venue) {
  const all = ['income', 'takings', 'sc'].flatMap(g => (fields[g] || []).map(f => map?.[g]?.[f.id] || []))
  if (!all.length) return 'The cash-up at ' + venue + ' has nothing to fill in yet.'
  const n = all.filter(v => v.length).length
  if (!n) return 'The till fills nothing in the cash-up at ' + venue + ' yet.'
  return 'The till fills ' + (n === all.length ? (n === 1 ? 'the one line' : 'all ' + n + ' lines') : n + ' of ' + all.length + ' lines') + ' of the cash-up at ' + venue + ', '
    + (auto ? 'when the day is closed.' : 'when someone asks it to in Till reports.')
}

// Till layouts

/** Where a layout is used, in words. */
export function layoutUsedBy(used, venues = []) {
  const at = v => (venues.find(x => x.id === v.id)?.name || v.name)
  const parts = [
    ...(used?.venues || []).map(v => (v.phone ? 'phones at ' : 'the tills at ') + at(v)),
    ...(used?.tills || []).map(t => t.name + ' at ' + t.venue_name),
  ]
  return parts.length ? 'Used by ' + listWords(parts) : 'Not used yet'
}

/** What deleting a layout does to who uses it, or null when nobody does. */
export function layoutGoes(used, venues = []) {
  const at = v => (venues.find(x => x.id === v.id)?.name || v.name)
  const big = (used?.venues || []).filter(v => !v.phone).map(at)
  const phones = (used?.venues || []).filter(v => v.phone).map(at)
  const tills = (used?.tills || []).map(t => t.name)
  const parts = [
    big.length && 'The tills at ' + listWords(big) + ' go back to the standard screen.',
    phones.length && 'Phones at ' + listWords(phones) + ' go back to the built-in phone screen.',
    tills.length && listWords(tills) + (tills.length === 1 ? ' goes' : ' go') + ' back to what the venue uses.',
  ].filter(Boolean)
  return parts.length ? parts.join(' ') : null
}

export function layoutsSentence(layouts, settings, venue) {
  const name = id => layouts.find(l => l.id === id)?.name
  const big = name(settings.till_layout_id), phone = name(settings.phone_layout_id)
  return 'Tills at ' + venue + ' show ' + (big || 'the standard screen') + ', and ' + (phone || 'the built-in phone screen') + ' on a phone.'
}

// A till layout's folded settings

/** "4 across, 2 down, words at 16" or "A list, 6 rows, words at 16". */
export function buttonsSays(z) {
  return (z.view === 'list' ? 'A list, ' + many(z.rows, 'row') : z.cols + ' across, ' + z.rows + ' down') + ', text size ' + z.font
}

/** "6 wide and 2 high, 3 from the left, at the top". */
export function placeSays(z) {
  return z.w + ' wide and ' + z.h + ' high, ' + (z.x ? z.x + ' from the left' : 'at the left') + ', ' + (z.y ? z.y + ' from the top' : 'at the top')
}

const LINES = { thin: 'a thin line round it', bold: 'a bold line round it', dotted: 'a dotted line round it' }
export function lookSays(z) {
  const bits = [
    z.background && 'a colour behind it', LINES[z.border?.style],
    z.button_border && z.button_border.style !== 'standard' && 'its own line round the buttons',
  ].filter(Boolean)
  return bits.length ? listWords(bits).replace(/^./, c => c.toUpperCase()) : 'As the till draws it'
}

// The floor plan

/** here: tables on this area; off: tables on no area yet. */
export function floorSentence(area, here, off) {
  if (!area) return 'The map of tables staff see on the till.'
  return area.name + ' has ' + (here ? many(here, 'table') : 'no tables') + ' on it. '
    + (off ? many(off, 'table isn\'t', 'tables aren\'t') + ' on any plan yet.' : 'Every table is on a plan.')
}

/** A size on the plan in metres: one square is about half a metre. */
export const metres = n => (Math.round(Number(n) * 5) / 10).toLocaleString('en-GB') + ' m'
