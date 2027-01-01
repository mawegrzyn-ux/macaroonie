// shared/procurement.js
//
// Purchasing maths, one implementation for the API and the admin (same idea
// as orderPricing.js). Dependency-free ESM.
//
// Units: every inventory item has a BASE unit (g, ml or each). A supplier
// quote sells it in a pack: pack_count x pack_qty pack_unit (e.g. 6 x 2 kg),
// stored as pack_base_qty = how many base units one pack holds (12000 g).
// Price is per pack, ex VAT, in the tenant's currency (no exchange rates).
// So price per base unit = price / pack_base_qty, and nothing stores a cost
// on the item: what an item costs comes from its quotes.
//
// Which quote a venue orders on (chooseQuote): the venue's preferred quote,
// else the company default, else the cheapest per base unit at that venue
// (a quote's venue price wins over its company price).

import { bankHolidayOn } from './holidays.js'

// Who sees purchasing prices (quotes, order totals, invoice prices): anyone
// with at least View on Supplier orders setup. The one rule (rule 12): the
// purchasing routes strip money with it, and a rule's notice leaves an
// order's total out for people it says no to (Pepper-first step 9a).
export const PRICES_MODULE = 'purchasing_setup'
export function seesPurchasingPrices(level) {
  return !!level && level !== 'none'
}

export const UNITS = {
  g:    { kind: 'mass',   factor: 1,    label: 'g' },
  kg:   { kind: 'mass',   factor: 1000, label: 'kg' },
  ml:   { kind: 'volume', factor: 1,    label: 'ml' },
  cl:   { kind: 'volume', factor: 10,   label: 'cl' },
  l:    { kind: 'volume', factor: 1000, label: 'l' },
  each: { kind: 'count',  factor: 1,    label: 'each' },
}

export const BASE_UNITS = [
  { key: 'g',    label: 'Weight (g, kg)' },
  { key: 'ml',   label: 'Volume (ml, l)' },
  { key: 'each', label: 'Count (each)' },
]

export const STORAGE = [
  { key: 'ambient', label: 'Ambient' },
  { key: 'chilled', label: 'Chilled' },
  { key: 'frozen',  label: 'Frozen' },
]

// What an option group (Menus > Variant groups, menu_variant_groups.
// variation_type, migration 206) does to a dish's recipe, for stock: changes
// the dish (things taken off or swapped), adds a side with its own recipe,
// or adds to the dish's own recipe. NULL = not set yet.
export const VARIATION_TYPES = [
  { key: 'modification', label: 'Changes the dish',     hint: 'Things go on and off the dish\'s recipe (Make it vegan, No bun).' },
  { key: 'side',         label: 'Adds a side',          hint: 'A separate item with its own recipe (a dip pot, fries, a drink).' },
  { key: 'addition',     label: 'Adds to the recipe',   hint: 'Something added to the dish\'s own recipe (extra cheese, a sauce on the wings).' },
]
export const VARIATION_TYPE_KEYS = VARIATION_TYPES.map(t => t.key)

export const SEND_METHODS = [
  { key: 'email', label: 'Email' },
  { key: 'print', label: 'Print' },
  { key: 'excel', label: 'Excel file' },
  { key: 'pdf',   label: 'PDF file' },
]

/** Times of the day a supplier's order can be due by, or its driver come: every quarter of an hour. */
export const ORDER_TIMES = Array.from({ length: 96 }, (_, i) => String(Math.floor(i / 4)).padStart(2, '0') + ':' + String((i % 4) * 15).padStart(2, '0'))

/** Days' notice in words: "the same day", "the day before", "3 days before". */
export const noticeWords = n => (Number(n) === 0 ? 'the same day' : Number(n ?? 1) === 1 ? 'the day before' : n + ' days before')

export const PO_STATUSES = {
  to_send:   'To send',
  sent:      'Sent',
  received:  'Booked in',
  cancelled: 'Cancelled',
}

export const RECEIVE_STATUSES = [
  { key: 'ok',          label: 'OK' },
  { key: 'short',       label: 'Short' },
  { key: 'damaged',     label: 'Damaged' },
  { key: 'substituted', label: 'Substituted' },
  { key: 'missing',     label: 'Not delivered' },
]

export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// Delivery temperatures (°C, at or below) for the H&S delivery check.
export const DELIVERY_TEMP_MAX = { chilled: 8, frozen: -15 }

/** Is a delivery probe reading fine for this storage? (null reading = not taken.) */
export function deliveryTempOk(storage, temp) {
  const max = DELIVERY_TEMP_MAX[storage]
  if (max == null || temp == null || temp === '') return true
  return Number(temp) <= max
}

/** A received line's status when the person didn't pick one. */
export function receiveStatusFor(ordered, received) {
  const o = num(ordered), r = num(received)
  if (r <= 0) return 'missing'
  return r + 1e-9 < o ? 'short' : 'ok'
}

/** What of a delivery line arrived: Not delivered is none of it, whatever quantity came with the word (the stock ledger adds it). */
export const arrivedQty = (received, status) => (status === 'missing' ? 0 : received)

/** The temperatures of an order's delivery check, { chilled, frozen }: its items carry them, by how each is stored. */
export function tempsOf(po) {
  const of = storage => po.delivery_check?.items?.find(i => i.temp_c != null && po.lines.find(l => l.item_name === i.name)?.storage === storage)?.temp_c ?? null
  return { chilled: of('chilled'), frozen: of('frozen') }
}

/** A line of the booking-in form ({ received_qty, status, note }) with another quantity: some of it came, so Not delivered goes. */
export const withArrived = (row, qty) => ({ ...row, received_qty: qty, status: Number(qty) > 0 && row.status === 'missing' ? null : row.status })

/**
 * Whether an order is still what somebody was shown before they ordered it: the same
 * items, each with the same quantity from the same price. shown, now: [{ item_id, qty,
 * quote_id }]; nothing shown (undefined) is always so, for a caller that shows none.
 */
export function asShown(shown, now) {
  if (!shown) return true
  const by = new Map(now.map(l => [l.item_id, l]))
  return shown.length === by.size && shown.every(s => {
    const l = by.get(s.item_id)
    return !!l && Math.abs(Number(l.qty) - Number(s.qty)) < 0.0005 && (!s.quote_id || s.quote_id === l.quote_id)
  })
}

const num = v => (v == null || v === '' ? 0 : Number(v))
export const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100
const round4 = n => Math.round(Number(n) * 10000) / 10000

/** Units a pack can be given in for an item with this base unit. */
export function unitsForBase(baseUnit) {
  const kind = UNITS[baseUnit]?.kind
  return Object.keys(UNITS).filter(k => UNITS[k].kind === kind)
}

/** Base units in one pack, or null when the pack unit doesn't fit the item. */
export function packBaseQty({ pack_count = 1, pack_qty, pack_unit }, baseUnit) {
  const u = UNITS[pack_unit], b = UNITS[baseUnit]
  if (!u || !b || u.kind !== b.kind) return null
  const qty = num(pack_count || 1) * num(pack_qty) * u.factor / b.factor
  return qty > 0 ? round4(qty) : null
}

/** A number without trailing zeros: 2, 2.5, 0.75. */
export function fmtNum(n, dp = 3) {
  const v = Number(n)
  if (!Number.isFinite(v)) return ''
  return String(Math.round(v * 10 ** dp) / 10 ** dp)
}

function cap(s) {
  const t = String(s || '').trim()
  return t ? t[0].toUpperCase() + t.slice(1) : 'Pack'
}

/** "Case · 6 × 2 kg", "Bag · 25 kg", "Tray · 30 each". */
export function packLabel(q) {
  if (!q) return ''
  const { name, size } = packParts(q)
  return `${name} · ${size}`
}

/** A pack's name and size apart: { name: "Case", size: "6 × 2.95 kg" }. */
export function packParts(q) {
  if (!q) return { name: '', size: '' }
  const one = `${fmtNum(q.pack_qty)} ${UNITS[q.pack_unit]?.label ?? q.pack_unit}`
  const count = num(q.pack_count || 1)
  return { name: cap(q.pack_name), size: count !== 1 ? `${fmtNum(count)} × ${one}` : one }
}

/** A base quantity in a readable unit: 12000 g -> "12 kg". */
export function formatBase(qty, baseUnit) {
  const v = num(qty)
  if (baseUnit === 'g')  return v >= 1000 ? `${fmtNum(v / 1000)} kg` : `${fmtNum(v)} g`
  if (baseUnit === 'ml') return v >= 1000 ? `${fmtNum(v / 1000)} l`  : `${fmtNum(v)} ml`
  return `${fmtNum(v)} each`
}

/** The unit prices are compared in: per kg, per litre, or each. */
export function perUnitLabel(baseUnit) {
  return baseUnit === 'g' ? 'kg' : baseUnit === 'ml' ? 'l' : 'each'
}

/** Price per kg / litre / each for a pack price. */
export function unitPrice(price, packBase, baseUnit) {
  const per = num(price) / num(packBase)
  if (!Number.isFinite(per)) return null
  return baseUnit === 'g' || baseUnit === 'ml' ? per * 1000 : per
}

/** A quote's price at a venue: the venue's own price, else the company price. */
export function quotePrice(quote, venueId) {
  const v = venueId != null ? quote?.venue_prices?.[venueId] : undefined
  return v != null ? num(v) : num(quote?.price)
}

/**
 * The quote a venue orders an item on, from that item's active quotes.
 * preferred = { default: quoteId|null, venues: { [venueId]: quoteId } }.
 * Returns { quote, how: 'venue' | 'default' | 'cheapest' } or null.
 */
export function chooseQuote(quotes, venueId, preferred = {}) {
  const live = (quotes || []).filter(q => q.is_active !== false)
  if (!live.length) return null
  const byId = id => live.find(q => q.id === id)
  const venuePick = venueId != null ? byId(preferred.venues?.[venueId]) : null
  if (venuePick) return { quote: venuePick, how: 'venue' }
  const defPick = byId(preferred.default)
  if (defPick) return { quote: defPick, how: 'default' }
  let best = null, bestPer = Infinity
  for (const q of live) {
    const per = quotePrice(q, venueId) / num(q.pack_base_qty)
    if (per < bestPer) { best = q; bestPer = per }
  }
  return best ? { quote: best, how: 'cheapest' } : null
}

/** Round a quantity up to the quote's minimum and multiple (0 stays 0). */
export function fitQty(qty, quote) {
  let q = num(qty)
  if (q <= 0) return 0
  const min = num(quote?.min_qty), mult = num(quote?.order_multiple)
  if (min > 0 && q < min) q = min
  if (mult > 0) q = Math.ceil(q / mult - 1e-9) * mult
  return round4(q)
}

/** What stops a quantity on this quote: { kind: 'min' | 'step', value }, or null. */
function qtyIssue(qty, quote) {
  const q = num(qty)
  if (q <= 0) return null
  const min = num(quote?.min_qty), mult = num(quote?.order_multiple)
  if (min > 0 && q < min - 1e-9) return { kind: 'min', value: min }
  if (mult > 0 && Math.abs(q / mult - Math.round(q / mult)) > 1e-6) return { kind: 'step', value: mult }
  return null
}

/** Why a quantity can't be ordered on this quote, or null. */
export function qtyProblem(qty, quote) {
  const i = qtyIssue(qty, quote)
  if (!i) return null
  return i.kind === 'min' ? `Minimum ${fmtNum(i.value)}` : `In steps of ${fmtNum(i.value)}`
}

// "would be below the minimum of 20" / "wouldn't be in steps of 2"; both:
// "would both be below the minimum of 20".
const issueWords = (i, both) => (i.kind === 'min'
  ? `would ${both ? 'both ' : ''}be below the minimum of ${fmtNum(i.value)}`
  : `wouldn't be in steps of ${fmtNum(i.value)}`)

/**
 * Why moving `moved` of a line of `total` packs to another order leaves
 * either part below the quote's minimum or off its steps, or null (moving
 * none or all of it is always fine): splitting a minimum of 20 into 10 + 10
 * leaves both orders below it.
 */
export function splitProblem(total, moved, quote) {
  const t = num(total), m = num(moved)
  if (m <= 0 || m >= t - 1e-9) return null
  const keep = round4(t - m)
  const a = qtyIssue(m, quote), b = qtyIssue(keep, quote)
  if (!a && !b) return null
  if (a && b) {
    return a.kind === b.kind && a.value === b.value
      ? `${fmtNum(keep)} left and ${fmtNum(m)} moved ${issueWords(a, true)}`
      : `${fmtNum(keep)} left ${issueWords(b)} and ${fmtNum(m)} moved ${issueWords(a)}`
  }
  return b ? `${fmtNum(keep)} left ${issueWords(b)}` : `${fmtNum(m)} moved ${issueWords(a)}`
}

/**
 * Why taking `moved` of a line of `total` packs away to another supplier
 * leaves an amount this one won't take, or null. Only what stays is theirs:
 * the part that goes is judged by the other supplier's own minimum and steps
 * (convertQty()).
 */
export function leftProblem(total, moved, quote) {
  const t = num(total), m = num(moved)
  if (m <= 0 || m >= t - 1e-9) return null
  const keep = round4(t - m)
  const i = qtyIssue(keep, quote)
  return i ? `${fmtNum(keep)} left ${issueWords(i)}` : null
}

/**
 * The packs of `to` holding at least what `qty` packs of `from` held
 * (3 x 5 kg is 15 kg: 2 x 10 kg), then up to to's minimum and steps:
 * changing supplier or pack never changes the amount by surprise. Without
 * both pack sizes, the same count fitted to `to`.
 */
export function convertQty(qty, from, to) {
  const q = num(qty)
  if (q <= 0) return 0
  const a = num(from?.pack_base_qty), b = num(to?.pack_base_qty)
  if (!(a > 0) || !(b > 0) || Math.abs(a - b) < 1e-9) return fitQty(q, to)
  const raw = q * a / b
  const step = num(to?.order_multiple)
  // Whole packs, unless the quote is ordered in steps under one pack.
  return fitQty(step > 0 && step < 1 ? raw : Math.ceil(raw - 1e-9), to)
}

/** Packs a par (in base units) comes to on a quote, e.g. 1.5. */
export function parPacks(parBase, quote) {
  const pb = num(quote?.pack_base_qty)
  return pb > 0 && parBase != null ? round4(num(parBase) / pb) : null
}

/**
 * Packs to order to reach a par: whole packs, then min/multiple. stock
 * (inventory phase 5, docs/INVENTORY.md 9: order up to par): { on_hand,
 * on_order } in the item's base unit, both taken off the par first (on hand
 * below zero or never counted is none; on order is what placed orders not
 * yet received bring); null orders the par as it is (from nothing).
 */
export function packsToPar(parBase, quote, stock = null) {
  if (parBase == null) return 0
  const need = stock
    ? num(parBase) - Math.max(0, num(stock.on_hand)) - Math.max(0, num(stock.on_order))
    : num(parBase)
  if (!(need > 0)) return 0
  const p = parPacks(need, quote)
  return p ? fitQty(Math.ceil(p - 1e-9), quote) : 0
}

// How a venue's order lists read their pars (stock_venue_settings.par_mode, migration 311).
export const PAR_MODES = {
  up_to: { label: 'Order up to the usual amount', hint: 'What is on hand and on its way in time is taken off it.' },
  order: { label: 'Order the usual amount', hint: 'It is what to order, whatever is on the shelf.' },
}

/** A venue's par mode: its setting, else up to par once it has an approved stock count, else the par as it is. */
export const parModeOf = (setting, counted) => (PAR_MODES[setting] ? setting : counted ? 'up_to' : 'order')

/** The stock a line's par is filled against in a par mode: { on_hand, on_order } for up to par, else null. */
export const parStock = (mode, stock) => (mode === 'up_to' && stock ? { on_hand: stock.on_hand ?? null, on_order: stock.on_order ?? 0 } : null)

/** Net and VAT per line ({ price, qty, vat_rate }), rounded to pennies. */
export function lineAmounts(line) {
  const net = round2(num(line.price) * num(line.qty))
  const vat = round2(net * num(line.vat_rate) / 100)
  return { net, vat }
}

/** Purchase order totals: lines ex VAT, VAT, delivery charge (no VAT added), total. */
export function orderTotals(lines, deliveryCharge = 0) {
  let subtotal = 0, vat = 0
  for (const l of lines || []) {
    const a = lineAmounts(l)
    subtotal += a.net
    vat += a.vat
  }
  subtotal = round2(subtotal); vat = round2(vat)
  const delivery = round2(num(deliveryCharge))
  return { subtotal, vat, delivery_charge: delivery, total: round2(subtotal + vat + delivery) }
}

// ── Delivery dates ──────────────────────────────────────────────

export function addDays(dateStr, n) {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

export function weekdayOf(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

const hhmmOf = t => (t ? String(t).slice(0, 5) : null)

/**
 * A supplier's ordering settings for one venue (venue rows override): the
 * delivery days, cutoff, days' notice (lead_days, migration 233) and account
 * number fall back to the supplier's; the delivery phone, driver
 * instructions and delivery slot exist only per venue.
 */
export function supplierForVenue(supplier, venueRow) {
  return {
    delivery_days: venueRow?.delivery_days ?? supplier?.delivery_days ?? [],
    cutoff_time:   venueRow?.cutoff_time ?? supplier?.cutoff_time ?? null,
    lead_days:     num(venueRow?.lead_days ?? supplier?.lead_days ?? 1),
    account_ref:   venueRow?.account_ref || supplier?.account_ref || null,
    delivery_phone:      venueRow?.delivery_phone || null,
    driver_instructions: venueRow?.driver_instructions || null,
    slot_from:     hhmmOf(venueRow?.slot_from),
    slot_to:       hhmmOf(venueRow?.slot_to),
    closures:         supplier?.closures ?? [],
    no_bank_holidays: !!supplier?.no_bank_holidays,
  }
}

/** "07:00-10:00", "from 07:00", "by 10:00", or null: a delivery slot in words. */
export function slotText({ slot_from: from, slot_to: to } = {}) {
  const a = hhmmOf(from), b = hhmmOf(to)
  if (a && b) return `${a}-${b}`
  if (a) return `from ${a}`
  if (b) return `by ${b}`
  return null
}

/**
 * The delivery details for a supplier's checkout (their website or app),
 * one per line, for "Delivery details to copy": account, where and when, the
 * phone, the instructions (the order's note, else the venue's driver
 * instructions) and our order number as a reference.
 * po: { number, delivery_date, notes, account_ref, delivery_phone,
 * driver_instructions, slot_from, slot_to }; venue: { name, address_line1,
 * address_line2, city, postcode, phone }.
 */
export function checkoutText(po, venue) {
  const where = [venue?.name, venue?.address_line1, venue?.address_line2, venue?.city, venue?.postcode].filter(Boolean).join(', ')
  const slot = slotText(po || {})
  const say = po?.notes || po?.driver_instructions || null
  return [
    po?.account_ref && `Account: ${po.account_ref}`,
    where && `Deliver to: ${where}`,
    po?.delivery_date && `Delivery: ${dayText(po.delivery_date)}${slot ? ', ' + slot : ''}`,
    (po?.delivery_phone || venue?.phone) && `Phone: ${po?.delivery_phone || venue.phone}`,
    say && `Instructions: ${say}`,
    po?.number != null && `Our order: ${poNumberLabel(po.number)}`,
  ].filter(Boolean).join('\n')
}

/**
 * A supplier's quick order, for typing or pasting into their website or
 * app: each product code with the quantity in their packs, "MEA161:20"
 * entries joined by `sep` (a comma, or "\n" for one a line). The same code
 * twice is one entry with the sum. Lines without a supplier code can't be
 * entered by code: they come back in noCode to type in by hand.
 * lines: [{ code, name, qty }] (qty in packs; 0 or less left out).
 * Returns { text, coded: [{ code, name, qty }], noCode: [{ name, qty }] }.
 */
export function quickOrder(lines, { sep = ',' } = {}) {
  const byCode = new Map()
  const noCode = []
  for (const l of lines || []) {
    const qty = num(l.qty)
    if (!(qty > 0)) continue
    const code = String(l.code ?? '').trim()
    if (!code) { noCode.push({ name: l.name, qty }); continue }
    const key = code.toLowerCase()
    const had = byCode.get(key)
    if (had) had.qty = round4(had.qty + qty)
    else byCode.set(key, { code, name: l.name, ...(l.pack ? { pack: l.pack } : {}), qty })
  }
  const coded = [...byCode.values()]
  return { text: coded.map(l => `${l.code}:${fmtNum(l.qty)}`).join(sep), coded, noCode }
}

/** One CSV cell: quoted when needed; a leading = + - @ made harmless for spreadsheets. */
export function csvCell(v) {
  let t = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t
  return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t
}

/**
 * The quick order as a CSV of code, name, qty (a heading row, then one row
 * per code; lines without a code left out, as in quickOrder()).
 */
export function quickOrderCsv(lines) {
  const { coded } = quickOrder(lines)
  return [['code', 'name', 'qty'], ...coded.map(l => [l.code, l.name, fmtNum(l.qty)])]
    .map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

// ── A supplier's own quick order layout (26 Dec 2026) ──────────
//
// suppliers.quick_order: how one supplier's website wants its quick order,
// when the usual one (CODE:QTY, and a CSV of code, name, qty) isn't it.
//   { as: 'text' | 'file', separator, heading, columns: [{ key, title? }] }
// null is the usual layout.

export const QUICK_COLUMNS = [
  { key: 'code', label: 'Their product code', title: 'code' },
  { key: 'qty',  label: 'How many packs',     title: 'qty' },
  { key: 'name', label: 'Product name',       title: 'name' },
  { key: 'pack', label: 'Pack',               title: 'pack' },
]
// `plain`: made for a quick order box, not a table, so only the code and the quantity fit it.
export const QUICK_SEPARATORS = [
  { key: 'comma',     label: 'A comma',     char: ',' },
  { key: 'semicolon', label: 'A semicolon', char: ';' },
  { key: 'tab',       label: 'A tab',       char: '\t' },
  { key: 'colon',     label: 'A colon',     char: ':', plain: true },
  { key: 'space',     label: 'A space',     char: ' ', plain: true },
]
/** What a supplier's own layout starts from. */
export const QUICK_LAYOUT_START = { as: 'text', separator: 'comma', heading: false, columns: [{ key: 'code' }, { key: 'qty' }] }

/** Why a layout can't be used, or null. */
export function quickLayoutProblem(layout) {
  if (!layout) return null
  const keys = (layout.columns || []).map(c => c.key)
  if (new Set(keys).size !== keys.length) return 'Each column can be there once'
  if (!keys.includes('code') || !keys.includes('qty')) return 'A quick order needs their product code and how many packs'
  const sep = QUICK_SEPARATORS.find(s => s.key === layout.separator)
  if (!sep) return 'Pick what goes between the columns'
  if (sep.plain && keys.length > 2) return `${sep.label} between the columns only works with the code and the quantity`
  return null
}

/**
 * One cell of a layout: what csvCell() makes harmless, also when the program that opens it
 * splits on another mark than the layout's (a name with ";=" or ",=" in it), quoted when needed.
 */
function layoutCell(v, char) {
  let t = String(v ?? '').replace(/[\r\n]+/g, ' ').replace(/[,;\t]+(?=[\s"']*[=+\-@])/g, ' ').trim()
  if (/^[=+\-@]/.test(t)) t = "'" + t
  return t.includes(char) || t.includes('"') ? '"' + t.replace(/"/g, '""') + '"' : t
}

/**
 * A supplier's quick order in its own layout, or the usual one when it has none:
 * lines as quickOrder() takes them, with `pack` in words when a column asks for it.
 * -> { text, coded, noCode, own, file: { content, ext, type } }. sep is the usual
 * layout's alone (one line, or one a line).
 */
export function supplierQuickOrder(lines, layout, { sep = ',' } = {}) {
  const usual = quickOrder(lines, { sep })
  if (!layout || quickLayoutProblem(layout)) {
    return { ...usual, own: false, file: { content: quickOrderCsv(lines), ext: 'csv', type: 'text/csv' } }
  }
  const { char } = QUICK_SEPARATORS.find(s => s.key === layout.separator)
  const cell = (l, key) => layoutCell(key === 'qty' ? fmtNum(l.qty) : key === 'pack' ? String(l.pack ?? '').replace(/\s*\u00b7\s*/g, ' ') : l[key], char)
  const rows = [
    ...(layout.heading ? [layout.columns.map(c => layoutCell(c.title || QUICK_COLUMNS.find(x => x.key === c.key).title, char))] : []),
    ...usual.coded.map(l => layout.columns.map(c => cell(l, c.key))),
  ].map(r => r.join(char))
  const table = ['comma', 'semicolon'].includes(layout.separator)
  return {
    ...usual, own: true, text: usual.coded.length ? rows.join('\n') : '',
    file: { content: rows.map(r => r + '\r\n').join(''), ext: table ? 'csv' : 'txt', type: table ? 'text/csv' : 'text/plain' },
  }
}

// ── Products found by what was meant ───────────────────────────

const words = v => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
const isLive = q => q.live ?? !!(q.is_active && q.item_active)

/**
 * A supplier's prices a row with no code means: by the supplier's own name for the product, else the
 * item's; whole names only, never a likeness. More than one is told apart by its pack, as the file of
 * their prices now gives it. r = { product, item, pack }.
 */
export function quotesNamed(quotes, r) {
  const first = [r.product && (q => words(q.product_name) === words(r.product)), r.item && (q => words(q.item_name) === words(r.item)), r.product && (q => words(q.item_name) === words(r.product))]
    .filter(Boolean).map(t => quotes.filter(t)).find(l => l.length) || []
  // What the row says besides must agree: another product name or another pack is another product.
  const agrees = q => !(r.product && q.product_name && words(q.product_name) !== words(r.product) && words(q.item_name) !== words(r.product))
    && !(r.item && words(q.item_name) !== words(r.item)) && !(r.pack && words(packLabel(q)) !== words(r.pack))
  const found = first.filter(agrees)
  // One switched on among some switched off is the one meant.
  const live = found.filter(isLive)
  return live.length ? live : found
}

// A code without the marks people leave out, and with the letters read for figures.
const bareCode = c => String(c ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const LOOKS_LIKE = { o: '0', i: '1', l: '1', s: '5', b: '8', z: '2' }
const readCode = c => bareCode(c).replace(/[oilsbz]/g, ch => LOOKS_LIKE[ch]).replace(/^0+(?=.)/, '')

/** Typing slips between two texts (a letter missing, added, wrong, or two swapped), up to `most`, else null. */
function slips(a, b, most) {
  if (Math.abs(a.length - b.length) > most) return null
  let before = [], last = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1)
    }
    if (Math.min(...row) > most) return null
    before = last; last = row
  }
  return last[b.length] <= most ? last[b.length] : null
}

export const NEAR_MAX = 3

/**
 * The supplier prices a code that isn't one of theirs may have been meant for, the likeliest
 * first: only ever to be offered, never taken by themselves. Prices switched on, with a code.
 */
export function nearCodes(code, quotes) {
  const bare = bareCode(code), read = readCode(code)
  if (bare.length < 3) return []
  const most = bare.length >= 8 ? 2 : bare.length >= 4 ? 1 : 0
  return (quotes || []).flatMap(q => {
    const theirs = bareCode(q.supplier_code)
    if (!theirs || !isLive(q)) return []
    const off = theirs === bare ? 0 : readCode(q.supplier_code) === read ? 0.5 : most ? slips(bare, theirs, most) : null
    return off == null ? [] : [{ q, off }]
  }).sort((a, b) => a.off - b.off || (String(a.q.supplier_code) < String(b.q.supplier_code) ? -1 : 1)).slice(0, NEAR_MAX).map(x => x.q)
}

const nameWords = v => new Set(words(v).split(/[^\p{L}\p{N}.]+/u).filter(Boolean).map(w => (w.length > 3 ? w.replace(/s$/, '') : w)))

// The words of the names on the price list: the same few thousand, compared with every line of a basket.
const NAME_WORDS = new Map()

/** The supplier prices named most like this, at least half the words shared: to be offered, as nearCodes(). */
export function nearNames(name, quotes, most = NEAR_MAX) {
  const want = nameWords(name)
  if (!want.size) return []
  const like = t => {
    if (!t) return 0
    if (!NAME_WORDS.has(t)) { if (NAME_WORDS.size > 20_000) NAME_WORDS.clear(); NAME_WORDS.set(t, nameWords(t)) }
    const have = NAME_WORDS.get(t)
    const both = [...want].filter(w => have.has(w)).length
    return have.size ? (2 * both) / (want.size + have.size) : 0
  }
  return (quotes || []).filter(isLive).map(q => ({ q, like: Math.max(like(q.product_name), like(q.item_name)) }))
    .filter(x => x.like >= 0.5).sort((a, b) => b.like - a.like || (a.q.id < b.q.id ? -1 : 1)).slice(0, most).map(x => x.q)
}

// ── A supplier's basket, back into an order (1 Nov 2026) ───────
//
// What someone ordered on a supplier's website, pasted or as a file, read
// as rows of a product code and a quantity in packs, then compared with an
// order's lines for that supplier. basketFromText() reads the quick
// order's own form (MEA161:20,POR106:7), one a line ("MEA161, 20",
// "MEA161 20", "MEA161 x 20", "20 x MEA161") or a pasted table with
// headings; basketFromSheet() a spreadsheet's rows (a heading row naming the
// quantity and the code or the product, else a code then a quantity).
// Since 26 Dec 2026 a row may name its product instead of a code (or with a
// code nobody saved here): basketDiff() fills in only the one product with
// exactly that name, marked `by: 'name'`, and offers the rest to pick from.

const BASKET_HEADINGS = {
  code: ['code', 'suppliercode', 'productcode', 'itemcode', 'sku', 'ref', 'reference', 'productref', 'stockcode',
    'articlecode', 'articlenumber', 'artno', 'partnumber', 'productid', 'prodcode', 'catalogueno', 'catno', 'codes',
    'itemno', 'itemnumber', 'productno', 'productnumber', 'stockno'],
  // The surest first: an email's table has an Amount of money beside its Qty.
  qty: ['qty', 'quantity', 'orderqty', 'orderquantity', 'quantityordered', 'qtyordered', 'quantities', 'cases', 'packs',
    'units', 'noofunits', 'count', 'number', 'amount'],
  name: ['name', 'description', 'product', 'productname', 'productdescription', 'item', 'itemname', 'itemdescription',
    'desc', 'title'],
  pack: ['pack', 'packsize', 'packdescription', 'size', 'casesize', 'unitsize', 'packaging'],
}
// Count, number and amount: also what a table of sums is headed with.
const SURE_QTY = BASKET_HEADINGS.qty.indexOf('count')
/** Where a heading row has each column, or null when it isn't one a basket can be read by. */
function basketColumns(keys, cells, sure = false) {
  const at = {}
  for (const k of ['code', 'name', 'pack']) at[k] = keys.indexOf(k)
  const rank = i => BASKET_HEADINGS.qty.indexOf(String(cells[i]).toLowerCase().replace(/[^a-z]/g, ''))
  at.qty = keys.map((k, i) => (k === 'qty' ? i : -1)).filter(i => i >= 0 && !(sure && rank(i) >= SURE_QTY)).sort((a, b) => rank(a) - rank(b))[0] ?? -1
  return at.qty >= 0 && (at.code >= 0 || at.name >= 0) ? at : null
}
// How far down a page or an email's table its headings are looked for.
const HEADINGS_WITHIN = 60
const basketHeading = h => {
  const k = String(h ?? '').toLowerCase().replace(/[^a-z]/g, '')
  for (const [col, names] of Object.entries(BASKET_HEADINGS)) if (names.includes(k)) return col
  return null
}
const cleanCode = c => String(c ?? '').trim().replace(/^["']+|["']+$/g, '').trim()
const basketQty = v => {
  const t = String(v ?? '').trim()
  return /^\d+(?:\.\d+)?$/.test(t) ? round4(Number(t)) : null
}
export const BASKET_MAX_ROWS = 2000
// Lines not found that likely prices are looked for: with more than this the file is for something else.
const SUGGEST_ROWS = 200

/** One line of a CSV (quotes allowed) split on its delimiter. */
function splitCsvLine(line, delim) {
  const out = []
  let cur = '', quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ }
      else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"' && !cur.trim()) quoted = true
    else if (ch === delim) { out.push(cur); cur = '' }
    else cur += ch
  }
  out.push(cur)
  return out.map(c => c.trim())
}

/**
 * A spreadsheet's rows (arrays of cells) as basket rows: { rows: [{ row,
 * code?, qty, name?, pack? } | { row, code?, error }] } with the file's row
 * numbers (a code, a name or both), or { error } when nothing says which
 * columns hold them. headings: only a table that says so itself (a page's or an
 * email's, whose other tables hold addresses and sums).
 */
export function basketFromSheet(sheet, { headings = false } = {}) {
  const cells = (sheet || []).map(r => (Array.isArray(r) ? r : [r]).map(c => String(c ?? '').trim()))
  const first = cells.findIndex(r => r.some(Boolean))
  if (first < 0) return { rows: [] }
  const keysOf = i => cells[i].map(basketHeading)
  let start = first + 1
  let col = basketColumns(keysOf(first), cells[first], headings)
  if (!col && !headings && !keysOf(first).some(Boolean) && basketQty(cells[first][1]) != null) {
    col = { code: 0, qty: 1, name: -1, pack: -1 }; start = first
  }
  // Words above the table (an email's greeting, an address): its headings are further down.
  for (let i = first + 1; !col && i < cells.length && i <= first + HEADINGS_WITHIN; i++) {
    col = basketColumns(keysOf(i), cells[i], headings); start = i + 1
  }
  if (!col) return { error: 'No code and quantity columns found. Use the headings Code (or Product) and Qty, or a code then a quantity on each row.' }
  const rows = []
  for (let i = start; i < cells.length; i++) {
    const r = cells[i]
    if (!r.some(Boolean)) continue
    const code = col.code >= 0 ? cleanCode(r[col.code]) : ''
    const qty = basketQty(r[col.qty])
    const name = (col.name >= 0 && r[col.name]) || null
    const pack = (col.pack >= 0 && r[col.pack]) || null
    const text = r.filter(Boolean).join(', ').slice(0, 80)
    if (!code && !name) rows.push({ row: i + 1, text, error: 'No code or product name' })
    else if (qty == null) rows.push({ row: i + 1, ...(code ? { code } : {}), text, error: 'Quantity missing or not a number' })
    else rows.push({ row: i + 1, ...(code ? { code } : {}), qty, ...(name ? { name } : {}), ...(pack ? { pack } : {}) })
  }
  return { rows }
}

/** Pasted text as basket rows (see above); row = the line number. */
export function basketFromText(text) {
  const lines = String(text ?? '').split(/\r?\n/)
  const firstIdx = lines.findIndex(l => l.trim())
  if (firstIdx < 0) return { rows: [] }
  const head = lines[firstIdx]
  const delim = head.includes('\t') ? '\t' : head.includes(';') && !head.includes(',') ? ';' : ','
  const cells = splitCsvLine(head, delim)
  const heads = cells.map(basketHeading)
  // A CSV with headings (a first line of words), or three columns or more
  // without them: a sheet, with the code then the quantity first when it
  // has no headings for them (anything else is said once).
  const headWords = cells.length >= 2 && cells.every(c => c && basketQty(c) == null)
  if (basketColumns(heads, cells) || (!head.includes(':') && (headWords || cells.length >= 3))) {
    return basketFromSheet(lines.map(l => splitCsvLine(l, delim)))
  }
  // Copied with the words above it: a table's headings on a line further down.
  const below = lines.slice(0, firstIdx + HEADINGS_WITHIN).findIndex(l => l.includes('\t') && basketColumns(l.split('\t').map(basketHeading), l.split('\t').map(c => c.trim())))
  if (below > firstIdx) return basketFromSheet(lines.map(l => splitCsvLine(l, '\t')))
  const rows = []
  lines.forEach((line, i) => {
    const t = line.trim()
    if (!t) return
    // The quick order's form: pairs of code:qty separated by commas.
    const pieces = (t.includes(':') ? t.split(/[,;]/) : [t]).map(p => p.trim()).filter(Boolean).map(s => ({ s, r: basketPiece(s) }))
    // A piece that can't be read may be the start of the next one's name (Sauce, Sweet Chilli: 4).
    const broken = pieces.length > 1 && pieces.some(p => p.r.error)
    for (const { s, r } of pieces) rows.push({ row: i + 1, ...r, ...(r.error ? { text: s.slice(0, 80) } : broken ? { loose: true } : {}) })
  })
  return { rows }
}

// One "code and quantity" written by hand: MEA161:20, MEA161 20, MEA161 x 20,
// MEA161, 20 (a code then its quantity), or 20 x MEA161. Two numbers either
// side of an x could be either way round, so they are refused.
const QTY_FIRST = /^(\d+(?:\.\d+)?)\s*[x\u00d7*]\s*(\S.*)$/i
function basketPiece(s) {
  if (/^\d+(?:\.\d+)?\s*[x\u00d7*]\s*\d+(?:\.\d+)?$/i.test(s)) {
    return { error: 'Is that a code then a quantity, or a quantity then a code? Write it as code:quantity' }
  }
  let m = s.match(/^(\S(?:.*?\S)?)\s*(?:[:=,;\t]|\s[x\u00d7*]\s*|\s)\s*(\d+(?:\.\d+)?)$/i)
  // "4 x XYZ 9" is 4 of XYZ 9, not 9 of "4 x XYZ".
  // `loose`: only a space before the number, which may be the end of a product's name (Cola 330).
  if (m && !/^\d+(?:\.\d+)?\s*[x\u00d7*]\s/i.test(m[1])) {
    const between = s.slice(m[1].length, s.length - m[2].length)
    return { code: cleanCode(m[1]), qty: round4(Number(m[2])), ...(between.trim() ? {} : { loose: true }) }
  }
  m = s.match(QTY_FIRST)
  if (m) return { code: cleanCode(m[2]), qty: round4(Number(m[1])) }
  return { code: cleanCode(s.split(/[\s,;:]/)[0]), error: "Couldn't read a code and a quantity" }
}

/** What a basket line is known by between a look and the change: its code, else its product and pack. */
const basketKey = b => (b.code ? 'code:' + b.code.toLowerCase() + (b.name ? '|' + words(b.name) : '') : 'name:' + words(b.name) + '|' + words(b.pack))
// What a file puts in the code column when there is no code.
const NO_CODE = /^(?:[^\p{L}\p{N}]*|n\W?a|none|nil|null|tbc)$/iu

/**
 * Basket rows merged by code, or by product and pack without one (any case;
 * the first spelling kept, the quantities added up):
 * { lines: [{ code, qty, rows, name, pack?, loose?, parts? }], errors }. parts:
 * the rows apart, when one code came with several names (basketDiff() needs them
 * if it isn't a code of the supplier's).
 */
export function mergeBasket(rows) {
  const by = new Map()
  const errors = []
  for (const row of rows || []) {
    if (row.error) { errors.push(row); continue }
    // Cut to what a code, a name and a pack can be: a file is a stranger's.
    const r = { ...row, code: String(row.code || '').slice(0, 100), name: String(row.name || '').slice(0, 300), pack: String(row.pack || '').slice(0, 100) }
    if (r.name && NO_CODE.test(r.code)) r.code = ''
    const key = r.code ? 'code:' + r.code.toLowerCase() : basketKey(r)
    const had = by.get(key)
    if (had) {
      if (r.code && (had.parts || words(had.name) !== words(r.name) || words(had.pack) !== words(r.pack))) (had.parts ||= [{ ...had, rows: [...had.rows] }]).push({ code: had.code, qty: r.qty, rows: [r.row], name: r.name || null, ...(r.pack ? { pack: r.pack } : {}), ...(r.loose ? { loose: true } : {}) })
      had.qty = round4(had.qty + r.qty); had.rows.push(r.row); if (r.loose) had.loose = true
    } else {
      by.set(key, { code: r.code || null, qty: r.qty, rows: [r.row], name: r.name || null,
        ...(r.pack ? { pack: r.pack } : {}), ...(r.loose ? { loose: true } : {}) })
    }
  }
  return { lines: [...by.values()], errors }
}

// The whole of what is written about the pack: words, at most one count, one size, words.
const SIZE = /^(?:[a-z]+ )*(?:(\d+) ?[x\u00d7*] ?)?(\d+(?:\.\d+)?) ?(kgs?|g|gr|grams?|ml|cl|ltrs?|litres?|l)(?: [a-z]+)*$/
/** Whether a pack as a basket words it can be this price's: false only when it says another size. */
function packMayBe(text, q) {
  const t = words(text)
  if (!t || t === words(packLabel(q))) return true
  const m = t.replace(/[\u00b7,()]/g, ' ').replace(/ +/g, ' ').trim().match(SIZE)
  if (!m) return !/\d/.test(t)   // figures nobody can read may say another pack
  const unit = /^k/.test(m[3]) ? 'kg' : /^g/.test(m[3]) ? 'g' : /^(ml|cl)$/.test(m[3]) ? m[3] : 'l'
  const theirs = UNITS[q.pack_unit]
  return !!theirs && theirs.kind === UNITS[unit].kind &&
    Math.abs(num(m[1] || 1) * Number(m[2]) * UNITS[unit].factor - num(q.pack_count || 1) * num(q.pack_qty) * theirs.factor) < 1e-6
}

/**
 * Which of the supplier's prices a basket line without a known code names:
 * { q } only for the one price with exactly that name, else { near }, what a
 * person may pick from, and { may }, every price it may be. Two alike, one name in two packs, another pack or
 * another code printed on the line, or a number that may be part of the name
 * are all asked about.
 */
function basketNamed(b, quotes, byName, suggest) {
  const name = b.name || b.code
  const n = words(name)
  const same = byName.get(n) || []
  const live = same.filter(isLive)
  if (same.length && !live.length) return { off: same[0] }
  const told = live.length > 1 && b.pack ? live.filter(q => words(packLabel(q)) === words(b.pack)) : live
  const one = told.length === 1 ? told[0] : null
  const theirName = one && (one.product_name ? words(one.product_name) === n : true)
  const otherCode = one && b.code && b.name && String(one.supplier_code ?? '').trim()
  if (one && theirName && !otherCode && !b.loose && packMayBe(b.pack, one)) return { q: one }
  if (!suggest) return { near: live, may: live }
  const may = [...new Set([...live, ...nearCodes(b.code || b.name, quotes), ...(live.length ? [] : nearNames(name, quotes, quotes.length))])]
  return { near: may.slice(0, Math.min(10, Math.max(NEAR_MAX, live.length))), may }
}

/**
 * What a supplier's basket changes on an order.
 *   basket: mergeBasket()'s lines;
 *   quotes: the supplier's prices [{ id, item_id, item_name, supplier_code, live, product_name,
 *           pack_name, pack_count, pack_qty, pack_unit, min_qty, order_multiple }] (live = the price and its
 *           item switched on);
 *   lines:  the order's lines with a quantity [{ item_id, item_name, qty, quote }] (quote: the price the line
 *           is on, with supplier_id, supplier_name, supplier_code and its pack, or null);
 *   picks:  what a person said about lines that were asked about: { [key]: quote id };
 *   removeMissing: lines of this supplier the basket doesn't have are taken off.
 * Returns { added, changed, removed, kept, unchanged, picked, unknown, switched_off, ambiguous, errors }. qty is what
 * will be ordered: the basket's quantity up to the price's minimum and steps (basket_qty and qty_problem when
 * that changed it). A changed line on another price (another supplier, or another pack) says where it was
 * (from). A line not found by its code says so: by 'name' (the one product with exactly that name) or 'pick'
 * (a person said which), and `said`, the basket's own words; `picked` are the picks that change nothing. An unknown line has its `key` for picks and
 * `near`, the prices it may mean, which are never taken by themselves; an order's line on one of those isn't
 * taken off but `kept`, as the basket may well have it. An order has one line per item, so a second line in
 * the basket for the same item is an error.
 */
export function basketDiff({ basket, quotes, lines, supplierId, removeMissing = true, picks = {} }) {
  const all = quotes || []
  const byCode = new Map()
  for (const q of all) {
    const k = String(q.supplier_code ?? '').trim().toLowerCase()
    if (!k) continue
    if (!byCode.has(k)) byCode.set(k, [])
    byCode.get(k).push(q)
  }
  const lineBy = new Map((lines || []).filter(l => num(l.qty) > 0).map(l => [l.item_id, l]))
  const out = { added: [], changed: [], removed: [], kept: [], unchanged: 0, picked: [], unknown: [], switched_off: [], ambiguous: [], errors: [] }
  const seen = new Map()   // item_id -> how the basket line that has it is called
  const asked = new Set()  // item_ids a line that is asked about may mean
  const label = q => [q.product_name, packLabel(q)].filter(Boolean).join(' \u00b7 ')

  // Which price each line means. A code is surest, then what a person said, then a name: the surer one has the item.
  const byName = new Map()
  for (const q of all) for (const n of new Set([words(q.product_name), words(q.item_name)])) if (n) byName.set(n, [...(byName.get(n) || []), q])
  // One code with several names is one product only when it is a code of theirs.
  const each = (basket || []).flatMap(b => (b.parts && !byCode.has(b.code.toLowerCase()) ? b.parts : [b]))
  const found = []
  let looked = 0
  for (const b of each) {
    const at = { rows: b.rows, code: b.code, ...(b.code ? {} : { name: b.name }) }
    // A product column can hold the codes.
    const coded = byCode.get(String(b.code || b.name).toLowerCase()) || []
    const live = coded.filter(q => q.live)
    if (live.length === 1) { found.push({ b, at, q: live[0], rank: 0 }); continue }
    if (live.length > 1) {
      out.ambiguous.push({ ...at, items: [...new Set(live.map(q => q.item_name))] })
      for (const q of live) asked.add(q.item_id)
      continue
    }
    if (coded.length) { out.switched_off.push({ ...at, item_name: coded[0].item_name }); continue }
    const key = basketKey(b)
    const said = b.name || b.code
    const picked = Object.hasOwn(picks || {}, key) ? all.find(q => q.id === picks[key] && q.live) : null
    if (picked) { found.push({ b, at, q: picked, by: 'pick', said, rank: 1 }); continue }
    const named = basketNamed(b, all, byName, ++looked <= SUGGEST_ROWS)
    if (named.q) { found.push({ b, at, q: named.q, by: 'name', said, rank: 2 }); continue }
    if (named.off) { out.switched_off.push({ ...at, item_name: named.off.item_name }); continue }
    for (const q of named.may) asked.add(q.item_id)
    out.unknown.push({ ...at, qty: b.qty, ...(b.name ? { name: b.name } : {}), ...(b.pack ? { pack: b.pack } : {}), key,
      near: named.near.map(q => ({ quote_id: q.id, item_id: q.item_id, item_name: q.item_name, code: q.supplier_code || null, pack: label(q) })) })
  }

  for (const { b, at, q, by, said } of found.sort((x, y) => x.rank - y.rank)) {
    if (seen.has(q.item_id)) {
      out.errors.push({ ...at, ...(by ? { by, said, key: basketKey(b) } : {}), error: `${seen.get(q.item_id)} is ${q.item_name} too: an order has one line for each item` })
      continue
    }
    seen.set(q.item_id, q.supplier_code || said)
    const line = lineBy.get(q.item_id)
    // What will be ordered: the basket's quantity, up to the minimum and
    // steps here (as placing the order does), saying so when it changes.
    const problem = b.qty > 0 ? qtyProblem(b.qty, q) : null
    const entry = { ...at, code: q.supplier_code || null, item_id: q.item_id, item_name: q.item_name, quote_id: q.id, pack: label(q),
      ...(by ? { by, said, key: basketKey(b) } : {}),
      qty: b.qty > 0 ? fitQty(b.qty, q) : 0, ...(problem ? { basket_qty: b.qty, qty_problem: problem } : {}) }
    if (!line) {
      if (b.qty > 0) out.added.push(entry)
      else out.unchanged++
      continue
    }
    if (!(b.qty > 0)) { out.removed.push({ ...entry, qty: num(line.qty) }); continue }
    if (line.quote?.id === q.id) {
      if (Math.abs(num(line.qty) - entry.qty) < 1e-9) { out.unchanged++; if (by === 'pick') out.picked.push(entry) }
      else out.changed.push({ ...entry, from_qty: num(line.qty) })
    } else {
      out.changed.push({
        ...entry, from_qty: num(line.qty),
        from: line.quote ? { supplier_name: line.quote.supplier_name, code: line.quote.supplier_code || null, pack: label(line.quote) } : null,
      })
    }
  }
  if (removeMissing) {
    for (const l of lineBy.values()) {
      if (seen.has(l.item_id) || !l.quote || l.quote.supplier_id !== supplierId) continue
      // Too many lines unknown to look at each: none is said to be missing.
      ;(asked.has(l.item_id) || looked > SUGGEST_ROWS ? out.kept : out.removed).push({ item_id: l.item_id, item_name: l.item_name, quote_id: l.quote.id,
        code: l.quote.supplier_code || null, pack: label(l.quote), qty: num(l.qty) })
    }
  }
  return out
}

/**
 * The day a supplier's part of a restaurant order is for: the day its
 * quantities were last suggested for, else the day the order asks for, while
 * each can still come, else the supplier's next delivery.
 */
export const orderDay = ({ suggested, asked, next } = {}, today = null) =>
  [suggested, asked].find(d => d && (!today || d >= today)) || next || null

/**
 * Whether today is the day to order from a supplier the venue usually orders
 * from: its next delivery's order deadline is today (settings from
 * supplierForVenue() with next_delivery; only a supplier with delivery days),
 * nothing is ordered or asked for that day yet (`taken`), and it was ordered for
 * the same weekday in two or more of the last four weeks (`days`, the delivery
 * days of the venue's orders from it). now = { date, time } at the venue.
 * -> { delivery_date, by: 'HH:MM' | null } or null.
 */
export function orderDue(settings, { days = [], taken = false } = {}, now) {
  const day = settings?.next_delivery
  if (!day || taken || !settings.delivery_days?.length) return null
  const dl = orderDeadline(settings, day)
  if (dl.date !== now.date) return null
  const usual = [1, 2, 3, 4].filter(k => days.includes(addDays(day, -7 * k))).length
  return usual >= 2 ? { delivery_date: day, by: dl.time } : null
}

// Two orders this much alike are pointed out: this share of the longer one's items on both, in about the same amounts.
export const SIMILAR_SHARE = 0.7
const ABOUT = 0.25

/**
 * Open purchase orders much like the one about to be placed (inventory.
 * delivery-details-more): for the day before or after from the same supplier,
 * or for that day or one either side from another. The same supplier and day is
 * the duplicate guard's (409 po_exists). lines = [{ item_id, base }]; pos =
 * [{ id, supplier_id, delivery_date, items: [{ item_id, base }] }], amounts in
 * each item's base unit. -> the like ones, each with { same, of }.
 */
export function similarOrders(lines, pos, { supplier_id, date }) {
  const mine = new Map((lines || []).filter(l => l.base > 0).map(l => [l.item_id, l.base]))
  if (!mine.size || !date) return []
  const near = [addDays(date, -1), date, addDays(date, 1)]
  return (pos || []).filter(p => near.includes(p.delivery_date) && !(p.supplier_id === supplier_id && p.delivery_date === date)).flatMap(p => {
    const theirs = p.items || []
    const same = theirs.filter(i => mine.has(i.item_id) && Math.abs(i.base - mine.get(i.item_id)) <= ABOUT * Math.max(i.base, mine.get(i.item_id))).length
    const of = Math.max(mine.size, theirs.length)
    return same / of >= SIMILAR_SHARE - 1e-9 ? [{ ...p, same, of }] : []
  })
}

// How far ahead a day the supplier delivers is looked for (past any closed weeks).
const LOOK_AHEAD_DAYS = 120

/**
 * Why a supplier doesn't deliver on a day whatever its weekly days say
 * (migration 407): one of its closed days (closures: [{ date_from, date_to,
 * note }], both ends included), or a bank holiday when it stops for them
 * (no_bank_holidays). -> { kind: 'closure' | 'bank_holiday', name } or null.
 */
export function supplierClosedOn(settings, date) {
  const c = (settings?.closures || []).find(x => x.date_from <= date && date <= x.date_to)
  if (c) return { kind: 'closure', name: c.note || null, until: c.date_to }
  const h = settings?.no_bank_holidays ? bankHolidayOn(date) : null
  return h ? { kind: 'bank_holiday', name: h.name, until: date } : null
}

/** Whether the supplier delivers on a day: one of its delivery days (any when it lists none) it isn't closed on. */
export function deliversOn(settings, date) {
  const days = (settings?.delivery_days || []).map(Number)
  return (!days.length || days.includes(weekdayOf(date))) && !supplierClosedOn(settings, date)
}

/**
 * A word of warning about a day that has no problem: it is a bank holiday
 * and nothing says whether this supplier delivers on one. Null otherwise.
 */
export function bankHolidayNote(settings, date, name = 'the supplier') {
  const h = date && !settings?.no_bank_holidays ? bankHolidayOn(date) : null
  return h ? `${dayText(date)} is a bank holiday (${h.name}): check that ${name} delivers` : null
}

/**
 * The first delivery date an order placed now can make.
 * now = { date: 'YYYY-MM-DD', time: 'HH:MM' } at the venue.
 * Past the cutoff counts as ordering tomorrow; then lead_days; then the next
 * delivery day (any day when the supplier lists none) it isn't closed on.
 */
export function nextDeliveryDate(settings, now) {
  const { cutoff_time, lead_days = 1 } = settings
  let orderDay = now.date
  const cut = cutoff_time ? String(cutoff_time).slice(0, 5) : null
  if (cut && now.time >= cut) orderDay = addDays(orderDay, 1)   // at the cutoff it has passed (minutesToCutoff() <= 0)
  const first = addDays(orderDay, num(lead_days))
  for (let i = 0, d = first; i < LOOK_AHEAD_DAYS; i++, d = addDays(d, 1)) if (deliversOn(settings, d)) return d
  return first
}

/**
 * The supplier's next few delivery dates, starting from its next possible
 * one (`next_delivery`, already past today's cutoff when that has gone):
 * the quick choices when placing an order. Every day counts when the
 * supplier has no delivery days set, but the ones it is closed on.
 */
export function deliveryDateChoices(settings, count = 4) {
  let d = settings?.next_delivery
  if (!d) return []
  const out = []
  for (let i = 0; i < LOOK_AHEAD_DAYS && out.length < count; i++) {
    if (deliversOn(settings, d)) out.push(d)
    d = addDays(d, 1)
  }
  return out
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAY_PLURALS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']

/** "Tue 4 Nov" for a YYYY-MM-DD date. */
export function dayText(dateStr) {
  const [y, m, d] = String(dateStr || '').split('-').map(Number)
  if (!y || !m || !d) return String(dateStr || '')
  return `${DAY_LABELS[weekdayOf(dateStr)]} ${d} ${MONTHS[m - 1]}`
}

/**
 * The last moment an order can go in for delivery on `date`, with a
 * supplier's settings for the venue ({ cutoff_time, lead_days },
 * supplierForVenue()): lead_days before, by the cutoff time; time null =
 * any time that day (no cutoff). The rule nextDeliveryDate() follows.
 */
export function orderDeadline({ cutoff_time, lead_days = 1 } = {}, date) {
  return { date: addDays(date, -num(lead_days)), time: cutoff_time ? String(cutoff_time).slice(0, 5) : null }
}

/**
 * Whether the order deadline for a delivery date has passed at `now`
 * ({ date, time } at the venue): after the deadline day, or on it from the
 * cutoff minute. Without a cutoff the whole deadline day counts.
 */
export function deadlinePassed(settings, date, now) {
  if (!date || !now?.date) return false
  const dl = orderDeadline(settings, date)
  return dl.date < now.date || (dl.date === now.date && !!dl.time && String(now.time) >= dl.time)
}

// "today" / "tomorrow" / "yesterday" next to `now` (when given), else "Mon 3 Nov".
function nearDay(date, now) {
  if (now?.date) {
    if (date === now.date) return 'today'
    if (date === addDays(now.date, 1)) return 'tomorrow'
    if (date === addDays(now.date, -1)) return 'yesterday'
  }
  return dayText(date)
}

function deadlineWords(d, now) {
  const day = nearDay(d.date, now)
  if (!d.time) return `the end of ${day}`
  return day.includes(' ') ? `${day} ${d.time}` : `${d.time} ${day}`
}

/**
 * "order by Mon 3 Nov 18:00", "order by 18:00 tomorrow", "order by the end
 * of today" (no cutoff). now ({ date } at the venue) gives today and
 * tomorrow their names.
 */
export function deadlineText(settings, date, now) {
  return 'order by ' + deadlineWords(orderDeadline(settings, date), now)
}

/**
 * Whether an order can still be delivered on `date` (now = { date, time }
 * at the venue): null when it can, else { code, message }:
 *   past              before today: never
 *   closed            one of the supplier's closed days, or a bank holiday it stops for
 *   not_delivery_day  the supplier lists delivery days and this isn't one
 *   late              its order deadline (orderDeadline()) has passed
 * Placing for a closed, not_delivery_day or late day needs the person to say it was
 * agreed with the supplier (the API takes `agreed`); a past day never goes.
 * dated: the words name every day by its date, never today or tomorrow, for
 * words that are kept.
 */
export function deliveryDayProblem(settings = {}, date, now, name = 'The supplier', { dated = false } = {}) {
  if (!date) return null
  if (now?.date && date < now.date) return { code: 'past', message: `${dayText(date)} is in the past` }
  const closed = supplierClosedOn(settings, date)
  if (closed) {
    return {
      code: 'closed',
      message: closed.kind === 'bank_holiday'
        ? `${name} doesn't deliver on bank holidays: ${dayText(date)} is ${closed.name}`
        : `${name} is closed on ${dayText(date)}${closed.name ? ` (${closed.name})` : ''}${closed.until > date ? `, until ${dayText(closed.until)}` : ''}`,
    }
  }
  const days = (settings.delivery_days || []).map(Number)
  if (days.length && !days.includes(weekdayOf(date))) {
    const list = [1, 2, 3, 4, 5, 6, 0].filter(d => days.includes(d)).map(d => DAY_LABELS[d]).join(', ')
    return { code: 'not_delivery_day', message: `${name} doesn't deliver on ${DAY_PLURALS[weekdayOf(date)]} (they deliver ${list})` }
  }
  if (now?.date && deadlinePassed(settings, date, now)) {
    const dl = orderDeadline(settings, date)
    const said = deadlineWords(dl, dated ? null : now)
    return {
      code: 'late',
      message: dl.time
        ? `Too late for ${dayText(date)}: ${name}'s cut-off for it was ${said}`
        : `Too late for ${dayText(date)}: it had to be ordered by ${said}`,
    }
  }
  return null
}

// ── Out of stock (migration 234) ─────────────────────────────────

/**
 * Whether a supplier price can't be delivered on `date` (YYYY-MM-DD)
 * because the supplier said it's out of stock: null when it can (nothing
 * set, no date to judge, or the date is on or after out_of_stock_until,
 * the first day it can be delivered again), else { until, note }. A date
 * that has passed simply means it is back: nothing has to clear it.
 */
export function outOfStock(quote, date) {
  const until = quote?.out_of_stock_until ? String(quote.out_of_stock_until).slice(0, 10) : null
  if (!until || !date || String(date).slice(0, 10) >= until) return null
  return { until, note: quote.out_of_stock_note || null }
}

/**
 * "Out of stock at Brakes until Mon 10 Nov" for a price that can't be
 * delivered on `date` (outOfStock()), else null. The supplier's name is
 * left out when not given.
 */
export function outOfStockText(quote, date, supplierName) {
  const o = outOfStock(quote, date)
  if (!o) return null
  return `Out of stock${supplierName ? ` at ${supplierName}` : ''} until ${dayText(o.until)}`
}

/** The date and time now in a time zone: { date: 'YYYY-MM-DD', time: 'HH:MM' }. */
export function nowAt(tz, at = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz || 'Europe/London', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }).formatToParts(at)
  const m = Object.fromEntries(parts.map(p => [p.type, p.value]))
  return { date: `${m.year}-${m.month}-${m.day}`, time: `${m.hour}:${m.minute}` }
}

/** Is it still before today's cutoff? (null when the supplier has no cutoff.) */
export function minutesToCutoff(cutoffTime, now) {
  if (!cutoffTime) return null
  const [h, m] = String(cutoffTime).slice(0, 5).split(':').map(Number)
  const [nh, nm] = String(now.time).split(':').map(Number)
  return h * 60 + m - (nh * 60 + nm)
}

/**
 * Who may book in a delivery without an order from this supplier at this venue
 * (inventory.no-order-more, migration 411): the supplier's own answer, else the
 * venue's, else the group's. settings: { receive_without_order, no_order_rules:
 * [{ venue_id | supplier_id, who }] }.
 */
export function noOrderWho(settings, { venueId = null, supplierId = null } = {}) {
  const rules = settings?.no_order_rules || []
  return rules.find(r => supplierId && r.supplier_id === supplierId)?.who
    ?? rules.find(r => venueId && r.venue_id === venueId)?.who
    ?? settings?.receive_without_order ?? 'off'
}

/** An order's number on the paper, the email and the files a supplier or an accountant gets: PO-00010. */
export function poNumberLabel(n) {
  return 'PO-' + String(n ?? 0).padStart(5, '0')
}
/** The same order on a screen, as people say it: "Order 10", and "order 10" in the middle of a sentence. */
export const orderNo = n => 'Order ' + (n ?? '')
export const orderNoIn = n => 'order ' + (n ?? '')
/** An order, or a delivery that came without one: "Order 10" or "Delivery 21"; itsNo() in the middle of a sentence. */
export const itsName = po => (po.no_order ? 'Delivery ' : 'Order ') + (po.number ?? '')
export const itsNo = po => (po.no_order ? 'delivery ' : 'order ') + (po.number ?? '')

// ── Stock on hand (migration 287; inventory phase 4a, migrations 305 to 307)
// The rule is stockOnHand() in shared/stock.js (the stock area), re-exported
// here: an item's last approved count at the venue plus every move after it
// (deliveries, adjustments). Two helpers stay purchasing's:
//
//   countToBase(qty, unit, baseUnit)  a quantity in a standard unit (kg, l,
//                                     each...) as the item's base unit, or
//                                     null when they don't fit
//   stockLow(onHand, par)             below the venue's par (step 9b): false when either
//                                     is unknown (never counted, no par)

export { stockOnHand } from './stock.js'

export function countToBase(qty, unit, baseUnit) {
  const u = UNITS[unit], b = UNITS[baseUnit]
  const n = Number(qty)
  if (!u || !b || u.kind !== b.kind || !Number.isFinite(n) || n < 0) return null
  return round4(n * u.factor / b.factor)
}

export function stockLow(onHand, par) {
  if (onHand == null || par == null) return false
  const p = Number(par)
  return Number.isFinite(p) && p > 0 && Number(onHand) < p
}
