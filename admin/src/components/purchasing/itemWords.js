// Items and prices, Order lists and Suppliers in words: the sentence under each
// page's name, a pack and a price as people say them, who sells an item and
// which one is ordered, when a supplier delivers and by when to order. Which
// price is ordered and what it comes to per kg are shared/procurement.js's
// (chooseQuote(), unitPrice()); only what is said about them is decided here.
// Relative imports only: api/test/purchasing-item-words.test.mjs reads this file.

import { BASE_UNITS, chooseQuote, fmtNum, formatBase, noticeWords, packParts, slotText, unitPrice } from '../../../../shared/procurement.js'
import { pounds } from '../../../../shared/costing.js'

export const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
/** The first few names, then how many more. */
export const names = (all, most = 3) => (all.length > most ? all.slice(0, most).join(', ') + ' and ' + (all.length - most) + ' more' : list(all))
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s)
const hhmm = t => (t ? String(t).slice(0, 5) : '')

// ── A pack and its price ─────────────────────────────────────

/** "Case, 6 × 2 kg". q: a price as the catalogue has it, or as an order or a list has it (quoteView(): its name and size worked out). */
export function packWords(q) {
  if (!q) return ''
  const { name, size } = q.pack_size != null ? { name: q.pack_name, size: q.pack_size } : packParts(q)
  return size === '1 each' ? name : name + ', ' + size
}

const PER = { g: ' per kg', ml: ' per litre', each: ' each' }
/** What a pack's price comes to: "£5.90 per kg", "£0.187 each" (three places under a pound, to tell two apart). */
export function perWords(price, packBase, baseUnit) {
  const p = price == null || price === '' ? null : unitPrice(price, packBase, baseUnit)
  if (p == null) return ''
  return '£' + (p < 1 ? p.toFixed(3) : p.toFixed(2)) + (PER[baseUnit] || '')
}

/** A new price against the one it replaces: "5% more than now.", "The same as now.", or nothing to say. */
export function priceMove(was, now) {
  if (was == null || now == null || !(Number(was) > 0)) return ''
  const pct = ((Number(now) - Number(was)) / Number(was)) * 100
  if (Math.abs(pct) < 1e-9) return 'The same as now.'
  const n = Math.abs(pct) < 1 ? 'Under 1%' : Math.round(Math.abs(pct)) + '%'
  return n + (pct > 0 ? ' more than now.' : ' less than now.')
}

/** A price's place in a price's history: whose it was, and where the change came from. */
const FROM = { import: ', from a file', invoice: ', from an invoice' }
export const historyWho = h => (h.venue_name || 'Every venue') + (FROM[h.source] || '')

/** What a file of items and prices brings in, a line each and none for what it doesn't. r: POST /inventory/import. */
export function importLines(r) {
  return [
    r.items_created && count(r.items_created, 'new item'),
    r.items_matched && count(r.items_matched, 'item') + ' you have already',
    r.quotes_created && count(r.quotes_created, 'new price'),
    r.quotes_updated && count(r.quotes_updated, 'price') + ' you have already, ' + (r.prices_changed ? r.prices_changed + (r.prices_changed === 1 ? ' of them at a new amount' : ' of them at new amounts') : 'none at a new amount'),
    r.order_lines_converted && 'A new pack for ' + count(r.order_lines_converted, 'item') + ' on open orders, which keep the amount ordered',
    r.suppliers_created && count(r.suppliers_created, 'new supplier'),
    r.categories_created && count(r.categories_created, 'new category', 'new categories'),
  ].filter(Boolean)
}

// ── Who sells an item ────────────────────────────────────────

const orderable = q => q.is_active !== false && q.supplier_active !== false
const perOf = q => unitPrice(q.price, q.pack_base_qty, 'each')

/**
 * An item's supplier prices as they are shown: the one ordered first, then the
 * others from the cheapest, then the ones switched off.
 *   pick, how   chooseQuote()'s answer for no one venue ('default': the group's choice, 'cheapest')
 *   cheapest    the cheapest of those that can be ordered, when there is more than one
 *   cheaper     that one, when what is ordered costs more than it
 */
export function sellers(item) {
  const quotes = item?.quotes || []
  const live = quotes.filter(orderable)
  const chosen = chooseQuote(live, null, item?.preferred)
  const pick = chosen?.quote ?? null
  const best = live.length > 1 ? chooseQuote(live, null, {})?.quote ?? null : null
  const cheaper = best && pick && perOf(best) < perOf(pick) - 1e-9 ? best : null
  // Two at one price: the one ordered is as cheap as any.
  const cheapest = best && !cheaper ? pick : best
  const rest = live.filter(q => q !== pick).sort((a, b) => perOf(a) - perOf(b))
  return { pick, how: chosen?.how ?? null, cheapest, cheaper, live, rows: [...(pick ? [pick] : []), ...rest, ...quotes.filter(q => !orderable(q))] }
}

/** The lists the page can show; each one's items. */
export const WHICH = {
  active: i => i.is_active,
  no_price: i => i.is_active && !sellers(i).pick,
  cheaper: i => i.is_active && !!sellers(i).cheaper,
  off: i => !i.is_active,
  all: () => true,
}
const WHICH_WORDS = { active: 'In use', no_price: 'No price yet', cheaper: 'Cheaper elsewhere', off: 'Switched off', all: 'All items' }
/** The choices, each with how many; one with none isn't offered, but the one chosen always is. */
export function whichChoices(items, chosen) {
  return Object.keys(WHICH).map(k => ({ value: k, n: items.filter(WHICH[k]).length }))
    .filter(o => o.value === 'active' || o.value === chosen || (o.n && !(o.value === 'all' && !items.some(WHICH.off))))
    .map(o => ({ value: o.value, label: WHICH_WORDS[o.value] + ' (' + o.n + ')' }))
}

/** The page's sentence. items: GET /inventory/items. */
export function itemsSays(items) {
  if (!items) return ''
  const on = items.filter(WHICH.active)
  if (!items.length) return 'What you buy, who sells it and what each one charges.'
  if (!on.length) return 'Every item is switched off.'
  const from = new Set(on.flatMap(i => sellers(i).live.map(q => q.supplier_id))).size
  const none = on.filter(WHICH.no_price).length
  const dear = on.filter(WHICH.cheaper).length
  return count(on.length, 'item') + (from ? ' from ' + count(from, 'supplier') : '') + '. '
    + (none === on.length ? 'None of them has a price yet, so nothing can be ordered.'
      : none ? none + (none === 1 ? ' has no price yet, so it can\'t be ordered.' : ' have no price yet, so they can\'t be ordered.')
        : 'Every one has a price.')
    + (dear ? ' ' + dear + (dear === 1 ? ' is' : ' are') + ' cheaper from another supplier.' : '')
}

/** The small line under an item's name: "Vegetables, chilled, on 2 order lists". */
export function itemLine(i) {
  return cap([
    i.category_name || 'no category',
    i.storage && i.storage !== 'ambient' ? i.storage : null,
    i.code ? 'code ' + i.code : null,
    i.list_count ? 'on ' + count(i.list_count, 'order list') : null,
  ].filter(Boolean).join(', '))
}

/** What tells two items apart beside their names: "Our code TOM. From Brakes. In 2 recipes, on 1 order list." */
export function itemMarks(i) {
  const from = [...new Set(sellers(i).live.map(q => q.supplier_name))]
  return [
    i.code ? 'Our code ' + i.code : 'No code of ours',
    from.length ? 'from ' + names(from, 3) + ', ' + pounds(Math.min(...sellers(i).live.map(q => q.price))) + (sellers(i).live.length > 1 ? ' and up' : '') : 'nobody sells it',
    i.list_count ? 'on ' + count(i.list_count, 'order list') : 'on no order list',
  ].map(cap).join('. ') + '.'
}

/** One item's name, with a mark when the other has the same one: "Basil (from Brakes)". */
export function nameApart(i, other) {
  if (i.name.trim().toLowerCase() !== other.name.trim().toLowerCase()) return i.name
  const of = x => [...new Set(sellers(x).live.map(q => q.supplier_name))]
  const mine = of(i)
  const mark = i.code !== other.code && i.code ? 'code ' + i.code
    : mine.join() !== of(other).join() ? (mine.length ? 'from ' + names(mine, 2) : 'which nobody sells')
      : i.list_count !== other.list_count ? (i.list_count ? 'on ' + count(i.list_count, 'order list') : 'on no order list') : ''
  return mark ? i.name + ' (' + mark + ')' : i.name
}

/** Under the name in an open item: "Vegetables, chilled. Counted by weight." */
const COUNTED = { g: 'Counted by weight', ml: 'Counted by volume', each: 'Counted one by one' }
export const itemSubtitle = i => itemLine({ ...i, list_count: 0, code: null }) + '. ' + (COUNTED[i.base_unit] || '') + '.'
/** BASE_UNITS as choices: "Weight (g, kg)". */
export const COUNTED_IN = BASE_UNITS.map(b => ({ value: b.key, label: b.label }))

/** What an item with several prices is ordered on, in a sentence under them. */
export function orderedWords({ pick, how, live, cheaper }, baseUnit, canPick = true) {
  if (!pick) return ''
  if (live.length < 2) return how === 'default' ? pick.supplier_name + ' stays your choice when somebody else sells it too.' : ''
  if (how === 'cheapest') return 'You order the cheapest, by ' + (baseUnit === 'g' ? 'the kg' : baseUnit === 'ml' ? 'the litre' : 'the piece') + '.' + (canPick ? ' Pick another if you would rather.' : '')
  return pick.supplier_name + ' is your choice for every venue.' + (cheaper ? ' ' + cheaper.supplier_name + ' is cheaper.' : ' It is the cheapest too.')
}

/** The rest about a supplier's price: "At least 4. In steps of 2. VAT 20%." */
export function quoteRules(q) {
  return [
    q.min_qty && 'At least ' + fmtNum(q.min_qty), q.order_multiple && 'In steps of ' + fmtNum(q.order_multiple),
    Number(q.vat_rate) ? 'VAT ' + fmtNum(q.vat_rate) + '%' : 'No VAT',
  ].filter(Boolean).join('. ') + '.'
}

// ── When a supplier delivers ─────────────────────────────────

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0]

/** Delivery days (0 = Sunday) in words: "Monday to Friday", "Tuesday and Friday", "Monday to Wednesday and Saturday". */
export function daysWords(days) {
  const at = MON_FIRST.map((d, i) => ((days || []).map(Number).includes(d) ? i : -1)).filter(i => i >= 0)
  if (!at.length) return 'any day'
  if (at.length === 7) return 'every day'
  const runs = []
  for (const i of at) { const r = runs[runs.length - 1]; if (r && r[r.length - 1] === i - 1) r.push(i); else runs.push([i]) }
  const say = i => DAY_NAMES[MON_FIRST[i]]
  return list(runs.flatMap(r => (r.length > 2 ? [say(r[0]) + ' to ' + say(r[r.length - 1])] : r.map(say))))
}

/** By when to order: "Order by 14:00 the day before". */
export const orderBy = s => (s.cutoff_time ? 'Order by ' + hhmm(s.cutoff_time) + (Number(s.lead_days) > 1 ? ', ' : ' ') : 'Order ') + noticeWords(s.lead_days)

/** "Delivers Monday to Friday. Order by 14:00 the day before." */
export const deliverySays = s => 'Delivers ' + daysWords(s.delivery_days) + '. ' + orderBy(s) + '.'

/** The rule tried on its first delivery day: "For Tuesday, order by 14:00 on Monday." */
export function deliveryExample({ delivery_days, cutoff_time, lead_days }) {
  const n = Number(lead_days ?? 1)
  if (n < 1 || n > 6) return ''
  const day = MON_FIRST.find(d => (delivery_days || []).map(Number).includes(d)) ?? 1
  return 'For ' + DAY_NAMES[day] + ', order ' + (cutoff_time ? 'by ' + hhmm(cutoff_time) + ' ' : '') + 'on ' + DAY_NAMES[(day - n + 7) % 7] + '.'
}

/** How a supplier gets its orders. */
export function sendWords(s) {
  if (s.send_method === 'email') return s.email ? 'Orders are emailed to ' + s.email : 'Orders go by email, but there is no address yet'
  return { print: 'You print the order', excel: 'You send an Excel file', pdf: 'You send a PDF' }[s.send_method] || ''
}
/** A supplier an order can't reach: by email with no address. */
export const cantReach = s => s.is_active && s.send_method === 'email' && !s.email

/** The last line of a supplier in the list: how orders go, what it sells, its minimum. */
export const supplierLine = s => sendWords(s) + '. ' + count(s.quote_count || 0, 'item') + (s.min_order ? ', minimum order ' + pounds(s.min_order) : '') + '.'

/** The Suppliers page's sentence. */
export function suppliersSays(all) {
  if (!all) return ''
  if (!all.length) return 'Who you buy from, when they deliver and by when to order.'
  const on = all.filter(s => s.is_active)
  if (!on.length) return 'Every supplier is switched off.'
  const lost = on.filter(cantReach), empty = on.filter(s => !s.quote_count)
  return count(on.length, 'supplier') + '. '
    + (lost.length ? names(lost.map(s => s.name)) + (lost.length === 1 ? ' gets its orders by email and has no address.' : ' get their orders by email and have no address.')
      : empty.length ? names(empty.map(s => s.name)) + (empty.length === 1 ? ' has no items yet.' : ' have no items yet.')
        : 'Orders can reach every one.')
}

/** One venue's own settings with a supplier: what differs from the supplier's, else that nothing does. */
export function venueSays(row, s) {
  if (!row) return 'Everything as the supplier has it.'
  const own = row.delivery_days != null || !!row.cutoff_time || row.lead_days != null
  const slot = slotText(row)
  const out = [
    row.account_ref && 'Account ' + row.account_ref,
    own && deliverySays({ delivery_days: row.delivery_days ?? s.delivery_days, cutoff_time: row.cutoff_time ?? s.cutoff_time, lead_days: row.lead_days ?? s.lead_days }).slice(0, -1),
    slot && 'Drivers come ' + slot.replace('-', ' to '),
    row.delivery_phone && 'Drivers ring ' + row.delivery_phone,
    row.driver_instructions && '"' + row.driver_instructions.trim() + '"',
  ].filter(Boolean)
  return out.length ? out.join('. ') + '.' : 'Everything as the supplier has it.'
}

// ── Order lists ──────────────────────────────────────────────

/** The Order lists page's sentence. */
export function listsSays(lists) {
  if (!lists) return ''
  if (!lists.length) return 'What your venues order from: the items, and the usual amount of each.'
  const on = lists.filter(l => l.is_active)
  if (!on.length) return 'Every list is switched off, so nobody can order from one.'
  const nobody = on.filter(l => !l.venue_ids.length), empty = on.filter(l => !l.item_count)
  return count(on.length, 'list') + (on.length === lists.length ? '. ' : ' in use. ')
    + (nobody.length ? names(nobody.map(l => l.name)) + (nobody.length === 1 ? ' has' : ' have') + ' no venue yet, so nobody can order from ' + (nobody.length === 1 ? 'it.' : 'them.')
      : empty.length ? names(empty.map(l => l.name)) + (empty.length === 1 ? ' has' : ' have') + ' nothing on ' + (empty.length === 1 ? 'it' : 'them') + ' yet.'
        : 'Every one has items and a venue.')
}

/** A list in the list of lists, and under its name when open: "13 items, for Ealing and Soho". */
export const listLine = (l, venueNames) => count(l.item_count ?? l.items?.length ?? 0, 'item') + ', ' + (venueNames.length ? 'for ' + names(venueNames) : 'no venue yet')

// ── Two items made one ───────────────────────────────────────

const boxOf = o => (o ? o.supplier + ', ' + o.pack.replace(' · ', ', ') + ' at ' + pounds(o.price) : 'nobody')

/**
 * What a merge does (POST /inventory/items/:id/merge, dry run), in lines:
 *   gets   what the kept item takes over
 *   look   what a person should check before saying yes
 *   stock  what each venue has of the two and after
 *   stays  what isn't touched
 */
export function mergeSays(p) {
  const m = p.moves, unit = p.keep.base_unit
  const gets = [
    m.prices && (m.prices === 1 ? 'Its price' : 'Its ' + m.prices + ' prices') + ', with the price history' + (m.prices_off ? '. ' + (m.prices === 1 ? 'It comes' : 'They come') + ' switched off, as ' + p.from.name + ' is' : ''),
    m.recipes.length && 'Its place in ' + count(m.recipes.length, 'recipe') + ': ' + names(m.recipes, 5),
    m.option_rules && 'Its place in ' + count(m.option_rules, 'option rule'),
    m.lists.length && 'Its place on ' + names(m.lists, 5),
    m.open_orders.length && 'Its line on the order being filled in at ' + names(m.open_orders, 5),
    m.coming.length && 'What is still to come on ' + names(m.coming, 5),
    p.units.length && 'Its own units: ' + names(p.units, 5),
    p.filled.length && 'What it doesn\'t have itself: ' + names(p.filled, 6),
  ].filter(Boolean)
  const look = [
    ...p.orders_on.map(o => (o.before && o.before.quote_id !== o.after?.quote_id
      ? o.venue + ' would order it from ' + boxOf(o.after) + ', not ' + boxOf(o.before) + '.'
      : o.other && o.other.quote_id !== o.after?.quote_id
        ? o.venue + ' orders ' + p.from.name + ' from ' + boxOf(o.other) + ' now. It would come from ' + boxOf(o.after) + ', and what uses it would cost at that.'
        : o.venue + ' would order it from ' + boxOf(o.after) + '.')),
    ...p.amounts.map(a => a.list + ' has a usual amount for both at ' + a.venue + ': ' + a.kept + ' stays, ' + a.dropped + ' goes.'),
    p.yield && 'The usable share differs, ' + fmtNum(p.yield.from) + '% against ' + fmtNum(p.yield.keep) + '%. The recipes that used ' + p.from.name + ' keep ' + fmtNum(p.yield.from) + '% on their own line, so they use as much as now.',
    ...(p.stock || []).filter(s => s.count_it).map(s => s.venue + ' never counted one of them, so what is left of it isn\'t known. Count ' + p.keep.name + ' there afterwards.'),
  ].filter(Boolean)
  const amount = q => (q == null ? 'not counted' : formatBase(q, unit))
  const stock = (p.stock || []).filter(s => s.from != null).map(s => s.venue + ': ' + (s.keep == null ? amount(s.from) + ' comes over' : amount(s.keep) + ' and ' + amount(s.from)) + (s.after == null ? '' : ', ' + amount(s.after) + ' after'))
  return {
    gets: gets.length ? gets : ['Nothing: ' + p.from.name + ' has no prices and isn\'t used anywhere.'], look, stock,
    stays: 'Past orders, deliveries, counts, waste and sales stay under ' + p.from.name + ', which is switched off for good. What is left of it counts as ' + p.keep.name + ' from now on.',
  }
}
