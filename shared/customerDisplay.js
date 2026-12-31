// shared/customerDisplay.js
//
// Customer displays (migration 440, docs/CUSTOMER_DISPLAY.md): a screen that
// faces the guest, on its own or linked to a till or a kiosk. The one set of
// rules for the API, the display (pos/src/display), the till and kiosk that
// send it their order, and the designer (admin DisplayDesigner.jsx):
//
//   a design        its size, its grid, its four pages of zones, what it asks
//                   normaliseDisplay(), displayProblems(), displayWarnings(),
//                   DISPLAY_TEMPLATES, templateDisplay()
//   placing         a zone takes a rectangle of cells, as on a till layout
//                   (overlaps() of shared/pos/tillLayout.js); placeDisplayZone()
//   what is shown   displayView(): what a guest may see of an order
//                   pageOf(): which page a view opens
//   what is entered entryProblem(): an email, a signature, an answer
//
// What a zone looks like is shared/customerDisplayHtml.js.

import { overlaps, BORDER_STYLE_KEYS, ALIGN_KEYS, VALIGN_KEYS } from './pos/tillLayout.js'
import { checkTotals, isActiveLine, groupModifiers, modifierText } from './pos/pricing.js'
import { chargeLabel } from './pos/charges.js'
import { soldVoucherText } from './pos/checks.js'
import { lineName } from './pos/printing.js'
import { countParts } from './combos.js'
import { isFontName } from './fonts.js'
import { DISPLAY_INK } from './themeKit.js'
import { webLink } from './links.js'

// ── Sizes ──────────────────────────────────────────────────────────

export const SIDE = { min: 240, max: 7680 }
export const GRID_COLS = { min: 2, max: 24, default: 12 }
export const GRID_ROWS = { min: 2, max: 24, default: 8 }
export const TEXT_SIZE = { min: 10, max: 400 }
export const MAX_DISPLAY_ZONES = 20

export const DISPLAY_SIZES = [
  { key: '1280x800', width: 1280, height: 800, label: 'Tablet, 1280 x 800' },
  { key: '1024x600', width: 1024, height: 600, label: 'Small display, 1024 x 600' },
  { key: '800x480', width: 800, height: 480, label: 'Till display, 800 x 480' },
  { key: '1024x768', width: 1024, height: 768, label: 'Square-ish display, 1024 x 768' },
  { key: '1920x1080', width: 1920, height: 1080, label: 'Full HD, 1920 x 1080' },
  { key: '1920x360', width: 1920, height: 360, label: 'Narrow bar, 1920 x 360' },
]
// A proportion: the longer side is kept, the other follows.
export const PROPORTIONS = [
  { key: '16:9', w: 16, h: 9 }, { key: '16:10', w: 16, h: 10 }, { key: '4:3', w: 4, h: 3 }, { key: '3:2', w: 3, h: 2 }, { key: '1:1', w: 1, h: 1 },
]
const clampSide = v => Math.min(SIDE.max, Math.max(SIDE.min, Math.round(v)))
/** The size with this proportion, as long as it is now and the same way up. */
export function sizeFor(proportion, { width, height }) {
  const p = PROPORTIONS.find(x => x.key === proportion)
  if (!p) return { width, height }
  const long = Math.max(width, height)
  const short = clampSide(long * p.h / p.w)
  return height > width ? { width: short, height: long } : { width: long, height: short }
}
/** Which proportion a size is, or null. */
export const proportionOf = ({ width, height }) =>
  PROPORTIONS.find(p => Math.abs(Math.max(width, height) * p.h - Math.min(width, height) * p.w) < p.w)?.key || null

/** Where a design sits on a real screen: scaled to fit whole, in the middle. */
export function fitDisplay(design, screenW, screenH) {
  const scale = Math.min(screenW / design.width, screenH / design.height) || 1
  return { scale, left: Math.round((screenW - design.width * scale) / 2), top: Math.round((screenH - design.height * scale) / 2) }
}

// ── Pages and zones ────────────────────────────────────────────────

export const DISPLAY_PAGES = [
  { key: 'welcome', label: 'Welcome', hint: 'When nobody is being served, and always on a display that isn\'t linked to a till or kiosk.' },
  { key: 'order', label: 'Order', hint: 'While an order is on the till or kiosk.' },
  { key: 'pay', label: 'Paying', hint: 'While Pay is open on the till, or the guest pays at the kiosk.' },
  { key: 'thanks', label: 'Thank you', hint: 'Once the order is paid, for the seconds you set.' },
]
export const PAGE_KEYS = DISPLAY_PAGES.map(p => p.key)
const ORDER_PAGES = ['order', 'pay', 'thanks']

export const DISPLAY_ZONES = [
  { key: 'order', label: 'The order', hint: 'The dishes with their prices, as staff add them.', pages: ORDER_PAGES, touch: false, want: [7, 6], font: 22 },
  { key: 'totals', label: 'Totals', hint: 'Discounts, charges, the total and what is paid.', pages: ORDER_PAGES, touch: false, want: [5, 3], font: 22 },
  { key: 'amount', label: 'One big amount', hint: 'The total, what is left to pay, or the change: by the page it is on.', pages: ORDER_PAGES, touch: false, want: [5, 2], font: 64 },
  { key: 'pictures', label: 'Pictures', hint: 'One picture, or several taking turns.', touch: false, want: [6, 6] },
  { key: 'text', label: 'Words', hint: 'A greeting or a note. {venue} and {order_no} are filled in.', touch: false, want: [6, 1], font: 36 },
  { key: 'clock', label: 'Clock', hint: 'The time at the venue.', touch: false, want: [2, 1], font: 28 },
  { key: 'qr', label: 'QR code', hint: 'A web address guests scan with their phone.', touch: false, want: [3, 3], font: 18 },
  { key: 'email', label: 'Email box', hint: 'A guest types their email address: for the receipt, or for the newsletter.', touch: true, want: [6, 3], font: 22 },
  { key: 'question', label: 'A question', hint: 'A question with buttons to answer it.', pages: ORDER_PAGES, touch: true, want: [6, 3], font: 26 },
]
export const DISPLAY_ZONE_KEYS = DISPLAY_ZONES.map(z => z.key)
export const displayZone = type => DISPLAY_ZONES.find(z => z.key === type) || null
export const zoneFitsPage = (type, page) => { const z = displayZone(type); return !!z && (!z.pages || z.pages.includes(page)) }

export const EMAIL_FOR = [{ key: 'receipt', label: 'The receipt' }, { key: 'newsletter', label: 'The newsletter' }]
export const AMOUNTS = [
  { key: 'auto', label: 'By the page' }, { key: 'total', label: 'Total' }, { key: 'left', label: 'Left to pay' }, { key: 'change', label: 'Change' },
]
export const PICTURE_FITS = [{ key: 'cover', label: 'Fill the zone' }, { key: 'contain', label: 'Show all of it' }]
export const MAX_PICTURES = 12
export const MAX_QUESTIONS = 10
export const ANSWERS = { min: 2, max: 4 }

const HEX = /^#[0-9a-f]{6}$/i
const ID = /^[a-z0-9_-]{1,24}$/i
const int = (v, min, max, dflt) => {
  const n = Number(v)
  return v == null || v === '' || !Number.isFinite(n) ? dflt : Math.min(max, Math.max(min, Math.round(n)))
}
const words = (v, max, dflt = '') => (typeof v === 'string' ? v.slice(0, max) : dflt)
const hex = (v, dflt = null) => (HEX.test(String(v || '')) ? String(v).toLowerCase() : dflt)
const pick = (v, list, dflt) => (list.includes(v) ? v : dflt)
/** A picture's address: ours (/uploads/...) or a web address. */
export const pictureUrl = u => {
  const s = String(u || '').trim()
  return s.startsWith('/') && !s.startsWith('//') ? s : webLink(s) || ''
}

function normaliseZone(z, page, grid, i) {
  if (!z || typeof z !== 'object' || !zoneFitsPage(z.type, page)) return null
  const kind = displayZone(z.type)
  const x = int(z.x, 0, grid.cols - 1, 0)
  const y = int(z.y, 0, grid.rows - 1, 0)
  const out = {
    id: ID.test(String(z.id || '')) ? String(z.id) : 'z' + (i + 1),
    type: z.type, x, y, w: int(z.w, 1, grid.cols - x, 1), h: int(z.h, 1, grid.rows - y, 1),
    background: hex(z.background), colour: hex(z.colour),
    border: { style: pick(z.border?.style, BORDER_STYLE_KEYS, 'none'), colour: hex(z.border?.colour) },
  }
  if (kind.font) Object.assign(out, { font: int(z.font, TEXT_SIZE.min, TEXT_SIZE.max, kind.font), bold: z.bold == null ? ['text', 'amount'].includes(z.type) : !!z.bold })
  if (['text', 'amount', 'clock', 'qr'].includes(z.type)) {
    out.align = pick(z.align, ALIGN_KEYS, 'center')
    out.valign = pick(z.valign, VALIGN_KEYS, 'middle')
  }
  if (z.type === 'order') out.prices = z.prices !== false
  if (z.type === 'amount') out.amount = pick(z.amount, AMOUNTS.map(a => a.key), 'auto')
  if (z.type === 'text') out.text = words(z.text, 400)
  if (z.type === 'pictures') {
    out.pictures = (Array.isArray(z.pictures) ? z.pictures : []).map(p => pictureUrl(typeof p === 'string' ? p : p?.url)).filter(Boolean).slice(0, MAX_PICTURES)
    out.fit = pick(z.fit, PICTURE_FITS.map(f => f.key), 'cover')
    out.secs = int(z.secs, 3, 120, 8)
  }
  if (z.type === 'qr') Object.assign(out, { url: webLink(z.url) || '', text: words(z.text, 80) })
  if (z.type === 'email') {
    // A receipt belongs to an order: on the Welcome page there is only the newsletter.
    out.for = page === 'welcome' ? 'newsletter' : pick(z.for, ['receipt', 'newsletter'], 'receipt')
    out.title = words(z.title, 120)
    out.news = out.for === 'receipt' && !!z.news
  }
  if (z.type === 'question') out.question_id = ID.test(String(z.question_id || '')) ? String(z.question_id) : null
  return out
}

/** The words over an email box, and over the signature: the design's own, else these. */
export const emailTitle = zone => zone.title.trim() || (zone.for === 'receipt' ? 'Your receipt by email?' : 'News and offers by email?')
export const signatureTitle = design => design.signature_text.trim() || 'Please sign here'

/** A design as every reader has it: whole, in range, nothing unknown. */
export function normaliseDisplay(raw) {
  const d = raw && typeof raw === 'object' ? raw : {}
  const grid = { cols: int(d.cols, GRID_COLS.min, GRID_COLS.max, GRID_COLS.default), rows: int(d.rows, GRID_ROWS.min, GRID_ROWS.max, GRID_ROWS.default) }
  const font = isFontName(d.font) ? d.font : 'Inter'
  const taken = new Set()
  const questions = (Array.isArray(d.questions) ? d.questions : []).slice(0, MAX_QUESTIONS).map((q, i) => ({
    id: ID.test(String(q?.id || '')) ? String(q.id) : 'q' + (i + 1),
    text: words(q?.text, 200),
    answers: (Array.isArray(q?.answers) ? q.answers : ['Yes', 'No']).slice(0, ANSWERS.max).map(a => words(a, 40)),
  })).filter(q => !taken.has(q.id) && taken.add(q.id))
  return {
    width: int(d.width, SIDE.min, SIDE.max, 1280), height: int(d.height, SIDE.min, SIDE.max, 800), ...grid,
    background: hex(d.background, '#ffffff'), text: hex(d.text, '#111827'), accent: hex(d.accent, DISPLAY_INK),
    // The words' font, and the one for headings and big amounts (the same until another is picked).
    font, font_heading: isFontName(d.font_heading) ? d.font_heading : font,
    thanks_secs: int(d.thanks_secs, 3, 120, 15),
    signature_text: words(d.signature_text, 200),
    questions,
    pages: Object.fromEntries(PAGE_KEYS.map(page => {
      const ids = new Set()
      const zones = (Array.isArray(d.pages?.[page]?.zones) ? d.pages[page].zones : []).slice(0, MAX_DISPLAY_ZONES)
        .map((z, i) => normaliseZone(z, page, grid, i)).filter(Boolean)
      for (const z of zones) { let id = z.id; for (let n = 2; ids.has(id); n++) id = z.id.slice(0, 20) + n; z.id = id; ids.add(id) }
      return [page, { zones }]
    })),
  }
}

/** What stops a design being saved: [{ page, zones: [id], message }]. */
export function displayProblems(design) {
  const out = []
  for (const { key, label } of DISPLAY_PAGES) {
    const zones = design.pages[key].zones
    zones.forEach((a, i) => zones.slice(i + 1).forEach(b => {
      if (overlaps(a, b)) out.push({ page: key, zones: [a.id, b.id], message: `${label}: ${displayZone(a.type).label} and ${displayZone(b.type).label} are on top of each other.` })
    }))
    for (const z of zones) {
      if (z.type === 'question' && !design.questions.some(q => q.id === z.question_id)) out.push({ page: key, zones: [z.id], message: `${label}: pick which question it asks.` })
    }
  }
  design.questions.forEach((q, i) => {
    if (!q.text.trim()) out.push({ page: null, zones: [], message: `Question ${i + 1} has no words.` })
    else if (q.answers.length < ANSWERS.min || q.answers.some(a => !a.trim())) out.push({ page: null, zones: [], message: `"${q.text.trim()}" needs at least two answers, each with words.` })
  })
  return out
}

/** What may be meant, but looks forgotten. */
export function displayWarnings(design) {
  const out = []
  for (const { key, label } of DISPLAY_PAGES) {
    const zones = design.pages[key].zones
    if (!zones.length) out.push({ page: key, zones: [], message: `${label} is empty: the display shows only its background colour then.` })
    for (const z of zones) {
      if (z.type === 'pictures' && !z.pictures.length) out.push({ page: key, zones: [z.id], message: `${label}: add a picture to Pictures.` })
      if (z.type === 'qr' && !z.url) out.push({ page: key, zones: [z.id], message: `${label}: the QR code has no web address.` })
      if (z.type === 'email') {
        const px = Math.min(z.h * design.height / design.rows, z.w * design.width / design.cols)
        if (px < 150) out.push({ page: key, zones: [z.id], message: `${label}: the Email box is small to touch. Make it bigger.` })
      }
    }
  }
  return out
}

/** A free place for a new zone, as near the size it wants as there is; null when the page is full. */
export function placeDisplayZone(design, page, type) {
  const { cols, rows } = design
  const zones = design.pages[page].zones
  const [w0, h0] = displayZone(type).want
  const want = { w: Math.max(1, Math.round(w0 * cols / 12)), h: Math.max(1, Math.round(h0 * rows / 8)) }
  for (let h = Math.min(rows, want.h); h >= 1; h--) {
    for (let w = Math.min(cols, want.w); w >= 1; w--) {
      for (let y = 0; y + h <= rows; y++) for (let x = 0; x + w <= cols; x++) if (!zones.some(z => overlaps(z, { x, y, w, h }))) return { x, y, w, h }
    }
  }
  return null
}

/** A new grid: every zone keeps its share of the screen. */
export function regrid(design, cols, rows) {
  const edge = (v, from, to) => Math.round(v * to / from)
  const pages = Object.fromEntries(PAGE_KEYS.map(p => [p, {
    zones: design.pages[p].zones.map(z => {
      const x = Math.min(cols - 1, edge(z.x, design.cols, cols))
      const y = Math.min(rows - 1, edge(z.y, design.rows, rows))
      return { ...z, x, y, w: Math.max(1, edge(z.x + z.w, design.cols, cols) - x), h: Math.max(1, edge(z.y + z.h, design.rows, rows) - y) }
    }),
  }]))
  return normaliseDisplay({ ...design, cols, rows, pages })
}

// ── Starting points ────────────────────────────────────────────────

const z = (id, type, x, y, w, h, more = {}) => ({ id, type, x, y, w, h, ...more })
const INK = DISPLAY_INK
export const DISPLAY_TEMPLATES = [
  { key: 'tablet', label: 'Tablet beside the till', hint: 'Lying down, 1280 x 800. The order on the left, the total big on the right.' },
  { key: 'upright', label: 'Upright tablet', hint: 'Standing, 800 x 1280. The order on top, the total under it.' },
  { key: 'small', label: 'Small till display', hint: '800 x 480. The total big, the last dishes beside it.' },
  { key: 'signup', label: 'Newsletter sign-up', hint: 'On its own, no till needed: words and a box for an email address.' },
]
const BUILT = {
  tablet: {
    width: 1280, height: 800, cols: 12, rows: 8,
    welcome: [z('hello', 'text', 0, 2, 12, 2, { text: 'Welcome to {venue}', font: 72 }), z('clock', 'clock', 9, 7, 3, 1)],
    order: [z('order', 'order', 0, 0, 7, 8), z('amount', 'amount', 7, 0, 5, 3, { background: INK, font: 80 }), z('totals', 'totals', 7, 3, 5, 5)],
    pay: [z('amount', 'amount', 0, 0, 7, 5, { background: INK, font: 110 }), z('totals', 'totals', 7, 0, 5, 5), z('note', 'text', 0, 5, 12, 3, { text: 'Card, cash or phone', font: 44, bold: false })],
    thanks: [z('thanks', 'text', 0, 0, 12, 2, { text: 'Thank you!', font: 80 }), z('amount', 'amount', 0, 2, 5, 3, { font: 56 }), z('email', 'email', 5, 2, 7, 5, {})],
  },
  upright: {
    width: 800, height: 1280, cols: 8, rows: 12,
    welcome: [z('hello', 'text', 0, 4, 8, 3, { text: 'Welcome to {venue}', font: 64 }), z('clock', 'clock', 5, 11, 3, 1)],
    order: [z('order', 'order', 0, 0, 8, 7), z('totals', 'totals', 0, 7, 8, 3), z('amount', 'amount', 0, 10, 8, 2, { background: INK, font: 80 })],
    pay: [z('amount', 'amount', 0, 0, 8, 5, { background: INK, font: 110 }), z('totals', 'totals', 0, 5, 8, 4), z('note', 'text', 0, 9, 8, 3, { text: 'Card, cash or phone', font: 44, bold: false })],
    thanks: [z('thanks', 'text', 0, 0, 8, 3, { text: 'Thank you!', font: 80 }), z('amount', 'amount', 0, 3, 8, 2, { font: 56 }), z('email', 'email', 0, 6, 8, 5, {})],
  },
  small: {
    width: 800, height: 480, cols: 12, rows: 8,
    welcome: [z('hello', 'text', 0, 2, 12, 4, { text: 'Welcome to {venue}', font: 48 })],
    order: [z('order', 'order', 0, 0, 7, 8, { font: 20 }), z('amount', 'amount', 7, 0, 5, 8, { background: INK, font: 56 })],
    pay: [z('amount', 'amount', 0, 0, 12, 8, { background: INK, font: 96 })],
    thanks: [z('thanks', 'text', 0, 0, 5, 8, { text: 'Thank you!', font: 44 }), z('email', 'email', 5, 0, 7, 8, { font: 18 })],
  },
  signup: {
    width: 1280, height: 800, cols: 12, rows: 8,
    welcome: [z('hello', 'text', 0, 0, 12, 2, { text: 'News and offers from {venue}', font: 56 }), z('email', 'email', 2, 2, 8, 5, { for: 'newsletter' })],
    order: [z('order', 'order', 0, 0, 7, 8), z('amount', 'amount', 7, 0, 5, 3, { background: INK, font: 80 }), z('totals', 'totals', 7, 3, 5, 5)],
    pay: [z('amount', 'amount', 0, 0, 12, 8, { background: INK, font: 120 })],
    thanks: [z('thanks', 'text', 0, 0, 12, 8, { text: 'Thank you!', font: 90 })],
  },
}
export function templateDisplay(key) {
  const { welcome, order, pay, thanks, ...size } = BUILT[key] || BUILT.tablet
  const zones = list => ({ zones: list.map(x => ({ ...x })) })
  return normaliseDisplay({ ...size, pages: { welcome: zones(welcome), order: zones(order), pay: zones(pay), thanks: zones(thanks) } })
}

// ── What is shown ──────────────────────────────────────────────────

export const STAGES = ['idle', 'order', 'pay', 'thanks']
export const MAX_VIEW_LINES = 200
/** After this long without a word from the till or kiosk, its order is not shown any more. */
export const VIEW_KEPT_MS = 15 * 60_000
/** A paid order goes sooner: longer than its page stays (120 seconds at most) and the typing of an email address. */
export const THANKS_KEPT_MS = 4 * 60_000
/** Whether a view first shown (or said again) then is still to be shown. */
export const viewOver = (view, shownAt, now = Date.now()) => now - new Date(shownAt).getTime() > (view?.stage === 'thanks' ? THANKS_KEPT_MS : VIEW_KEPT_MS)

/**
 * What a guest may see of a check: names, quantities and money, never a note,
 * a name or who served. stage: 'order' | 'pay' | 'thanks'. null check: nobody
 * is being served.
 */
export function displayView(check, stage = 'order', { timezone = 'Europe/London', orderNo = null } = {}) {
  if (!check) return { stage: 'idle' }
  const t = checkTotals(check)
  const change = (check.payments || []).filter(p => !p.voided).reduce((n, p) => n + (Number(p.change) || 0), 0)
  const part = c => (Number(c.upcharge) || 0) + (c.modifiers || []).reduce((n, m) => n + (m.base ? 0 : Number(m.price) || 0), 0)
  return {
    stage,
    check_id: check.id || null,
    order_no: orderNo ?? check.order_no ?? null,
    lines: (check.lines || []).filter(isActiveLine).slice(-MAX_VIEW_LINES).map(l => ({
      id: String(l.id || ''), qty: Number(l.qty) || 1, name: String(lineName(l)).slice(0, 200), total: (Number(l.unit_price) || 0) * (Number(l.qty) || 1),
      parts: [
        ...groupModifiers(l.modifiers).filter(m => !m.base).map(m => ({ text: modifierText(m), price: (Number(m.price) || 0) * l.qty })),
        ...countParts(l.combo).map(({ part: c, count }) => ({ text: (count > 1 ? count + ' x ' : '') + c.name, price: part(c) * count * l.qty })),
      ].slice(0, 30).map(p => ({ text: String(p.text).slice(0, 200), price: Math.round(p.price) || 0 })),
    })),
    offs: t.discounts.filter(d => d.amount > 0).map(d => ({ label: String(d.name || 'Discount').slice(0, 120), amount: d.amount })).slice(0, 40),
    adds: [
      ...t.charges.filter(x => x.amount > 0).map(x => ({ label: chargeLabel(x), amount: x.amount })),
      ...(check.vouchers || []).map(v => ({ label: soldVoucherText({ ...v, for: null }, timezone), amount: Number(v.amount) || 0 })),
    ].slice(0, 40).map(a => ({ label: String(a.label).slice(0, 200), amount: a.amount })),
    subtotal: t.subtotal, total: t.due, paid: t.paid, left: Math.max(0, t.balance), change,
  }
}

/** Which of a design's pages a view opens. */
export function pageOf(view) {
  if (view?.stage === 'pay') return 'pay'
  if (view?.stage === 'thanks') return 'thanks'
  return view?.stage === 'order' && (view.lines?.length || view.adds?.length) ? 'order' : 'welcome'
}

/** An order for the designer's picture. */
export const SAMPLE_VIEW = {
  stage: 'order', check_id: null, order_no: 57,
  lines: [
    { id: '1', qty: 2, name: 'Pad Thai', total: 2500, parts: [{ text: 'Prawns', price: 300 }] },
    { id: '2', qty: 1, name: 'Green curry', total: 1150, parts: [{ text: 'Jasmine rice', price: 0 }] },
    { id: '3', qty: 3, name: 'Spring rolls', total: 1650, parts: [] },
    { id: '4', qty: 2, name: 'Lemonade', total: 700, parts: [] },
  ],
  offs: [{ label: 'Lunch offer', amount: 500 }], adds: [{ label: 'Service charge 10%', amount: 580 }],
  subtotal: 6300, total: 6380, paid: 0, left: 6380, change: 0,
}
export const sampleView = page => (page === 'welcome' ? { stage: 'idle' } : page === 'thanks'
  ? { ...SAMPLE_VIEW, stage: 'thanks', paid: 6380, left: 0, change: 620 } : { ...SAMPLE_VIEW, stage: page })

// ── What a guest enters ────────────────────────────────────────────

// receipt: an email address for this order's receipt; newsletter: one for the
// group's news, with their agreement; signature: the strokes of the pen;
// answer: to one of the design's questions; none: No thanks to what was asked.
export const ENTRY_KINDS = ['receipt', 'newsletter', 'signature', 'answer', 'none']
/** What the till can put on the display. */
export const ASK_KINDS = ['receipt', 'signature', 'question']
export const ASK_LABELS = { receipt: 'Email the receipt', signature: 'Signature', question: 'A question' }
/** Days kept, by kind (docs/CUSTOMER_DISPLAY.md 5). */
export const ENTRY_KEEP_DAYS = { signature: 90, answer: 400, receipt: 400, newsletter: 400 }
/** An entry left alone this long is cleared from the screen. */
export const ENTRY_IDLE_MS = 60_000

export const SIGNATURE = { strokes: 200, points: 4000, w: 1000, h: 400 }
/**
 * A signature as it is kept: strokes of [x, y, x, y ...] on a paper 1000 wide,
 * whole numbers. null when it isn't one, or is no more than a dot.
 */
export function cleanSignature(v) {
  if (!v || !Array.isArray(v.strokes) || v.strokes.length > SIGNATURE.strokes) return null
  let points = 0
  const strokes = []
  for (const s of v.strokes) {
    if (!Array.isArray(s) || s.length % 2 || !s.every(n => Number.isFinite(n))) return null
    points += s.length / 2
    if (points > SIGNATURE.points) return null
    if (s.length) strokes.push(s.map((n, i) => Math.min(i % 2 ? SIGNATURE.h : SIGNATURE.w, Math.max(0, Math.round(n)))))
  }
  const all = strokes.flat()
  const xs = all.filter((_, i) => !(i % 2))
  const ys = all.filter((_, i) => i % 2)
  if (points < 5 || (Math.max(...xs) - Math.min(...xs)) + (Math.max(...ys) - Math.min(...ys)) < 40) return null
  return { strokes }
}
/** A kept signature as an SVG path's d. */
export const signaturePath = v => (v?.strokes || []).map(s => {
  let d = ''
  for (let i = 0; i < s.length; i += 2) d += (i ? 'L' : 'M') + Number(s[i]) + ' ' + Number(s[i + 1])
  return s.length === 2 ? d + 'l0.1 0' : d
}).join('')
