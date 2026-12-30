// shared/signage.js: what makes the screens signage and not only menu boards
// (docs/SIGNAGE.md, 30 Dec 2026). No DOM and no database, for the player, the
// designer and the API:
//   SCREEN_PLACES          where a screen hangs, the usual words
//   LIVE_BLOCKS, blockLive(), fillBlocks()   the parts that fill themselves in from
//       the venue: the API puts what each needs into the board it sends a screen
//       (opts.live), so whatever draws a board draws them with nothing more to read.
//       In the designer they come from the venue it is shown as at (ctx.info).
//   hoursRows(), openNow() the opening times part's lines
//   offerNow(), reviewNow()  the offer that runs now, the review whose turn it is
//   messageNow(), messageHtml()   a message over everything on a screen

import { webLink } from './links.js'
import { menuOnAt } from './menuSchedule.js'

export const SCREEN_PLACES = ['Counter', 'Window', 'Dining room', 'Waiting area', 'Staff room']
export const PLACE_MAX = 40

/** Two places are the same however they were typed. */
export const samePlace = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()

// ── Parts that fill themselves in ───────────────────────────

/** Where a QR code can lead: an address, or one the venue has. */
export const QR_TARGETS = [
  { key: 'address', label: 'An address you type' },
  { key: 'website', label: 'The website' },
  { key: 'order', label: 'Order online' },
  { key: 'book', label: 'Book a table' },
  { key: 'review', label: 'Write a Google review' },
]
export const LIVE_BLOCKS = ['qr', 'opening_times', 'venue_details', 'review', 'offer']
/** Those whose words can change with the clock alone: a screen draws its board again now and then. */
export const CLOCK_BLOCKS = ['opening_times', 'review', 'offer']

/**
 * What a part needs of its venue, from info (services/signageSvc.js venueInfo()):
 * { venue: { name, address: [line], phone, website }, links: { website, order, book, review },
 *   hours: [{ day_of_week, opens_at, closes_at, is_closed }], special: [{ date, hours }],
 *   reviews: [{ rating, text, name }], offers: [{ id, name, text, terms, schedule, online_only }] }
 */
export function blockLive(block, info) {
  const o = block?.opts || {}
  switch (block?.type) {
    case 'qr': return { url: !o.to || o.to === 'address' ? null : info.links?.[o.to] || null }
    case 'opening_times': return { hours: info.hours || [], special: info.special || [] }
    case 'venue_details': return { venue: info.venue || {} }
    case 'review': {
      const least = Math.min(5, Math.max(1, Number(o.min_rating) || 4))
      return { reviews: (info.reviews || []).filter(r => r.rating >= least) }
    }
    // Left to pick itself, never one the till in the room won't give.
    case 'offer': return { offers: (info.offers || []).filter(p => (o.offer_id ? p.id === o.offer_id : !p.online_only)) }
    default: return null
  }
}

export const hasLiveBlocks = layout => (layout?.blocks || []).some(b => LIVE_BLOCKS.includes(b?.type))

/** A board as it is sent to a screen: its parts filled in for the screen's venue. */
export function fillBlocks(layout, info) {
  if (!hasLiveBlocks(layout)) return layout
  return { ...layout, blocks: layout.blocks.map(b => (LIVE_BLOCKS.includes(b?.type) ? { ...b, opts: { ...(b.opts || {}), live: blockLive(b, info) } } : b)) }
}

/** A board as it is saved: never with what was filled in. */
export function emptyBlocks(layout) {
  return { ...layout, blocks: (layout?.blocks || []).map(b => {
    if (!b?.opts || !('live' in b.opts)) return b
    const { live: _live, ...opts } = b.opts
    return { ...b, opts }
  }) }
}

/** The address a QR code part leads to, or null while it has none. */
export const qrAddress = (o, live) => webLink(!o.to || o.to === 'address' ? o.url : live?.url)

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const addDays = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)

/** The hours of a date: that day's own when it isn't as usual, else its weekday's. [] is closed. */
function hoursOn(live, date) {
  const own = (live.special || []).find(s => s.date === date)
  if (own && !own.usual) return { hours: own.hours || [], special: true }
  const dow = new Date(date + 'T12:00:00Z').getUTCDay()
  return { hours: (live.hours || []).filter(h => h.day_of_week === dow && !h.is_closed && h.opens_at && h.closes_at), special: false }
}

/**
 * The next seven days from Monday round, today among them:
 * [{ date, day, note, times, closed, today }]. A day that isn't as usual (Christmas,
 * a private party) says its date and has that day's own times.
 */
export function hoursRows(live, { date, dow }) {
  const rows = []
  for (let i = 0; i < 7; i++) {
    const on = addDays(date, i)
    const d = (dow + i) % 7
    const { hours, special } = hoursOn(live, on)
    rows.push({
      date: on, dow: d, day: DAYS[d], today: i === 0, closed: !hours.length,
      note: special ? Number(on.slice(8)) + ' ' + MONTHS[Number(on.slice(5, 7)) - 1] : '',
      times: hours.map(h => h.opens_at + ' to ' + h.closes_at).join(', '),
    })
  }
  return rows.sort((a, b) => ((a.dow + 6) % 7) - ((b.dow + 6) % 7))
}

/** "Open until 22:00", "Opens at 17:00", "Closed today": what a passer-by asks. */
export function openNow(live, { date, minutes }) {
  // Past midnight it can still be yesterday's evening.
  for (const h of hoursOn(live, addDays(date, -1)).hours) {
    if (mins(h.closes_at) <= mins(h.opens_at) && minutes < mins(h.closes_at)) return 'Open until ' + h.closes_at
  }
  const today = [...hoursOn(live, date).hours].sort((a, b) => a.opens_at.localeCompare(b.opens_at))
  for (const h of today) {
    const over = mins(h.closes_at) <= mins(h.opens_at)
    if (minutes >= mins(h.opens_at) && (over || minutes < mins(h.closes_at))) return 'Open until ' + h.closes_at
  }
  const next = today.find(h => mins(h.opens_at) > minutes)
  if (next) return 'Opens at ' + next.opens_at
  return today.length ? 'Closed now' : 'Closed today'
}

/** The offer to show now: the first of those that run at this moment. */
export const offerNow = (live, parts) => (live.offers || []).find(p => menuOnAt(p.schedule || {}, parts)) || null

/** Whose turn it is among the reviews: each has `secs`, from the clock, so screens side by side agree. */
export function reviewNow(live, atMs, secs = 20) {
  const list = live.reviews || []
  return list.length ? list[Math.floor(atMs / (Math.max(5, secs) * 1000)) % list.length] : null
}

// ── A message over everything ───────────────────────────────

export const MESSAGE_MAX = 200
export const MESSAGE_TIMES = [
  { key: '15', label: '15 minutes', minutes: 15 },
  { key: '60', label: 'An hour', minutes: 60 },
  { key: 'day', label: 'The rest of today' },
  { key: 'off', label: 'Until it is taken off' },
]

/** The message a screen shows now, newest first (services/signageSvc.js sends them so), or null. */
export const messageNow = (messages, atMs) => (messages || []).find(m => !m.ends_at || Date.parse(m.ends_at) > atMs) || null

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** A message as HTML for a screen w by h pixels, the letters as large as fit. */
export function messageHtml(m, w, h) {
  const words = String(m.words || '').trim()
  const base = Math.min(w, h)
  const colours = m.urgent ? 'background:#b91c1c;color:#ffffff' : 'background:#111827;color:#ffffff'
  const all = 'box-sizing:border-box;position:absolute;left:0;right:0;display:flex;align-items:center;justify-content:center;text-align:center;' +
    'font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-weight:700;line-height:1.2;overflow-wrap:anywhere;' + colours
  if (m.look === 'full') {
    const room = w * h * 0.5
    const size = Math.round(Math.min(base * 0.16, Math.max(base * 0.045, Math.sqrt(room / (Math.max(8, words.length) * 0.75)))))
    return '<div class="sm-full" style=\'' + all + ';top:0;bottom:0;padding:' + Math.round(base * 0.08) + 'px;font-size:' + size + 'px\'><span>' + esc(words) + '</span></div>'
  }
  // One to three lines along the bottom.
  const size = Math.round(Math.min(base * 0.065, Math.max(base * 0.034, (w * 0.92 * 2) / (Math.max(20, words.length) * 0.56))))
  return '<div class="sm-strip" style=\'' + all + ';bottom:0;padding:' + Math.round(size * 0.55) + 'px ' + Math.round(w * 0.04) + 'px;font-size:' + size + 'px\'><span>' + esc(words) + '</span></div>'
}
