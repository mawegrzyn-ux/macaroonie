// shared/channelSales.js
//
// Sales by channel: the channel list and their words, who may see each
// channel, the one grouping of the reader's rows into days, parts of the day
// and weeks, and money in few characters for the calendar's cells. No I/O.
// The reader is salesByChannel() in api/src/services/channelSalesSvc.js; the
// design is docs/FORECAST.md section 1.
//
//   CHANNELS            the channel keys, in the order they are shown
//   CHANNEL_MODULES     the modules that show each channel (View on any one)
//   SALES_MODULES       every module visibleChannels() reads
//   visibleChannels()   the channels a person may see, from their levels
//   channelLabel()      a channel in the operator's words (the other till by name)
//   isFinal()           a day's final mark (true, or the reason it is waiting)
//   slotOf()            a moment's half-hour slot (0 to 47) of the local clock
//   slotTime()          a slot as HH:MM
//   partOfSlot()        which part of the day a slot falls in
//   groupSales()        the reader's rows by day, part of the day or week
//   moneyWords()        "£1,240", or "£1.2k" compact

import { mondayOf } from './reports/period.js'
import { SYSTEMS } from './externalSales.js'

// Delivery apps (typed into Cash Recon) join as `delivery` in wave 2 (F2).
export const CHANNELS = ['till', 'kiosk', 'online', 'gloriafood', 'imported']

export const CHANNEL_LABELS = {
  till: 'Till',
  kiosk: 'Kiosk',
  online: 'Online orders',
  gloriafood: 'GloriaFood',
  imported: 'Other till',
}

/**
 * Each channel follows the modules that already show it (View on any one):
 * the till and kiosks with Till reports; online orders with Online orders;
 * GloriaFood and the other tills with Cash Recon or Till reports, so a group
 * that switches the Till group off still sees its imported sales.
 */
export const CHANNEL_MODULES = {
  till: ['pos_reports'],
  kiosk: ['pos_reports'],
  online: ['web_orders'],
  gloriafood: ['cash_recon', 'pos_reports'],
  imported: ['cash_recon', 'pos_reports'],
}

export const SALES_MODULES = ['pos_reports', 'web_orders', 'cash_recon']

// The till's day may still be on its way (offline tills, a hub that sends
// its events later): with no day row it counts as final, at 0, after these.
export const TILL_WAIT_DAYS = 3
// A venue whose till has opened no day in this many days doesn't use our till.
export const TILL_TRADED_DAYS = 28
// A GloriaFood link that never polls: final this long after the day's end.
export const GLORIA_WAIT_HOURS = 24
// The longest range the calendar's route reads at once.
export const MAX_RANGE_DAYS = 62

const seesByDefault = lv => lv != null && lv !== 'none'

/**
 * The channels someone may see, from their levels ({ module: level }, as
 * permissionLevels() answers). atLeast(level) says whether a level is View
 * or more: the API passes permissionAtLeast(level, 'view').
 */
export function visibleChannels(levels = {}, atLeast = seesByDefault) {
  return CHANNELS.filter(ch => CHANNEL_MODULES[ch].some(m => atLeast(levels?.[m])))
}

/** A channel in the operator's words; the other till takes its systems' names ("Loyverse and Square"). */
export function channelLabel(key, systems = []) {
  if (key !== 'imported') return CHANNEL_LABELS[key] || String(key || '')
  const names = [...new Set((systems || []).map(s => SYSTEMS[s]?.label).filter(Boolean))]
  if (!names.length) return CHANNEL_LABELS.imported
  return names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
}

/** A day's mark from the reader: final only when it is exactly true; anything else is the reason it waits. */
export const isFinal = v => v === true

const clockParts = new Map()
function clockFormat(timeZone) {
  const tz = timeZone || 'Europe/London'
  if (!clockParts.has(tz)) {
    let f
    try { f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) }
    catch { f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) }
    clockParts.set(tz, f)
  }
  return clockParts.get(tz)
}

/** The half-hour slot (0 = 00:00 to 00:30, 47 = 23:30 to midnight) of a moment on the local clock; null for no moment. */
export function slotOf(at, timeZone = 'Europe/London') {
  if (at == null || at === '') return null
  const d = at instanceof Date ? at : new Date(at)
  if (Number.isNaN(d.getTime())) return null
  const parts = clockFormat(timeZone).formatToParts(d)
  const h = Number(parts.find(p => p.type === 'hour')?.value) % 24
  const m = Number(parts.find(p => p.type === 'minute')?.value)
  return h * 2 + (m >= 30 ? 1 : 0)
}

/** A slot as the clock time it starts: 0 -> "00:00", 47 -> "23:30". */
export const slotTime = slot => String(Math.floor(slot / 2)).padStart(2, '0') + (slot % 2 ? ':30' : ':00')

const minutes = hhmm => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''))
  return m ? (Number(m[1]) % 24) * 60 + Number(m[2]) : null
}

/** The part that takes what falls in no part, and the channels that carry no times. */
export const REST_PART = { key: 'rest', label: 'Rest of the day' }

/**
 * The part of the day a slot falls in: the first part whose clock range
 * [from, to) holds the slot's start; a part whose end is at or before its
 * start runs past midnight. parts: [{ key, label, from: 'HH:MM', to: 'HH:MM' }].
 * A slot in no part, or no slot at all, is the Rest of the day.
 */
export function partOfSlot(slot, parts = []) {
  if (slot == null || !Number.isInteger(Number(slot))) return REST_PART
  const m = Number(slot) * 30
  for (const p of parts || []) {
    const a = minutes(p.from), b = minutes(p.to)
    if (a == null || b == null) continue
    const inside = b > a ? (m >= a && m < b) : (m >= a || m < b)
    if (inside) return p
  }
  return REST_PART
}

const addTo = (g, r) => {
  const sales = Number(r.sales_pence) || 0
  g.sales_pence += sales
  g.orders += Number(r.orders) || 0
  if (r.covers != null) g.covers += Number(r.covers) || 0
  if (r.seated_pence != null) g.seated_pence += Number(r.seated_pence) || 0
  if (r.test_pence != null) g.test_pence += Number(r.test_pence) || 0
  // Ex VAT only where every row knows it.
  if (r.ex_vat_pence == null) g.ex_vat_known = false
  else g.ex_vat_pence += Number(r.ex_vat_pence) || 0
  g.channels[r.channel] = (g.channels[r.channel] || 0) + sales
}

/**
 * The reader's rows ([{ venue_id, day, slot?, channel, orders, covers?,
 * seated_pence?, sales_pence, ex_vat_pence, test_pence? }]) grouped:
 * by 'day', by 'part' of the day (each slot by partOfSlot(); rows with no
 * slot go to the Rest of the day, so the parts add up to the day), or by
 * 'week', Monday to Sunday (mondayOf()). byVenue keeps venues apart.
 * Answers [{ key, day | week, part?, venue_id?, sales_pence, ex_vat_pence
 * (null when a row didn't know it), orders, covers, seated_pence,
 * test_pence, channels: { [channel]: sales_pence } }], in key order.
 */
export function groupSales(rows = [], { by = 'day', parts = [], byVenue = false } = {}) {
  const out = new Map()
  for (const r of rows || []) {
    if (!r?.day) continue
    let head
    if (by === 'week') head = { week: mondayOf(r.day) }
    else if (by === 'part') {
      const p = partOfSlot(r.slot, parts)
      head = { day: r.day, part: p.key }
    } else head = { day: r.day }
    const key = [byVenue ? r.venue_id : null, head.week || head.day, head.part].filter(v => v != null).join('|')
    let g = out.get(key)
    if (!g) {
      g = { key, ...head, ...(byVenue ? { venue_id: r.venue_id } : {}), sales_pence: 0, ex_vat_pence: 0, ex_vat_known: true, orders: 0, covers: 0, seated_pence: 0, test_pence: 0, channels: {} }
      out.set(key, g)
    }
    addTo(g, r)
  }
  return [...out.values()]
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ ex_vat_known, ...g }) => ({ ...g, ex_vat_pence: ex_vat_known ? g.ex_vat_pence : null }))
}

const moneyFormats = new Map()
function wholeMoney(currency) {
  const c = /^[A-Z]{3}$/.test(String(currency || '')) ? currency : 'GBP'
  if (!moneyFormats.has(c)) {
    let f
    try { f = new Intl.NumberFormat('en-GB', { style: 'currency', currency: c, minimumFractionDigits: 0, maximumFractionDigits: 0 }) }
    catch { f = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: 0, maximumFractionDigits: 0 }) }
    moneyFormats.set(c, f)
  }
  return moneyFormats.get(c)
}

/**
 * Money in whole units: "£1,240". compact: "£840", "£1.2k", "£12k",
 * "£1.4m" (the currency's symbol where it sits in en-GB). null for no figure.
 */
export function moneyWords(pence, currency = 'GBP', { compact = false } = {}) {
  if (pence == null || pence === '' || !Number.isFinite(Number(pence))) return null
  const units = Math.round(Number(pence) / 100)
  const f = wholeMoney(currency)
  if (!compact || Math.abs(units) < 1000) return f.format(units === 0 ? 0 : units)
  const a = Math.abs(units)
  let text
  if (a < 999_500) {
    const k = a / 1000
    const t = k < 9.95 ? Math.round(k * 10) / 10 : Math.round(k)
    text = String(t) + 'k'
  } else {
    const m = a / 1_000_000
    const t = m < 9.95 ? Math.round(m * 10) / 10 : Math.round(m)
    text = String(t) + 'm'
  }
  // The symbol where the currency puts it; the number replaced by the short one.
  const parts = f.formatToParts(units)
  let done = false
  return parts.map(p => {
    if (['integer', 'group', 'decimal', 'fraction'].includes(p.type)) {
      if (done) return ''
      done = true
      return text
    }
    return p.value
  }).join('')
}
