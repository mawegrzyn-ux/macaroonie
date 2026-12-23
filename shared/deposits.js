// shared/deposits.js (bookings): what a table booking asks the guest for,
// the one rule (CLAUDE.md rule 12) the API (services/depositSvc.js: the
// widget's hold, the deposit link, the no-show charge) and the admin (the
// Booking rules page's preview, the booking drawer's request) both use.
//
// A venue's deposit rule (deposit_rules, migrations 004, 220 and 390):
//   requires_deposit    the switch: off = nothing is asked of anyone
//   deposit_type        'fixed' (one amount a booking) | 'per_cover' (a guest)
//   deposit_amount      in pounds (major units), for everyone no band covers
//   currency            'GBP'...
//   bands               [{ min_covers, max_covers, from_time, until_time,
//                          type: 'none' | 'fixed' | 'per_cover', amount }]
//                       checked top to bottom, the first that fits the party
//                       (and the booking's time, when it names times: a
//                       sitting) wins; none fits = the rule above
//   collect             'charge' (take the deposit now) | 'card_hold' (save
//                       the card, charge only a no-show or a late cancel;
//                       migration 391)
//   refund_hours_before deposits: given back when the guest cancels at least
//                       this many hours before (null = kept)
//   cancel_charge_hours card holds: a cancel less than this many hours before
//                       can be charged (null = only a no-show)

export const COLLECT = ['charge', 'card_hold']
export const BAND_TYPES = ['none', 'fixed', 'per_cover']
export const MAX_BANDS = 20
export const MAX_COVERS = 99

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/** Minutes after midnight of 'HH:MM' (or 'HH:MM:SS'), else null. */
function minutes(t) {
  const m = /^(\d{2}):(\d{2})/.exec(String(t || ''))
  if (!m || !TIME.test(m[1] + ':' + m[2])) return null
  return Number(m[1]) * 60 + Number(m[2])
}

const pence = amount => {
  const n = Math.round(Number(amount) * 100)
  return Number.isFinite(n) && n > 0 ? n : 0
}

const coversOf = covers => Math.max(1, Math.trunc(Number(covers)) || 1)

/** Whether a band's times hold a booking at `time` ('HH:MM'). No times = all day; until is not included; from after until runs past midnight. */
function inTimes(band, time) {
  const from = minutes(band.from_time)
  const until = minutes(band.until_time)
  if (from == null && until == null) return true
  const at = minutes(time)
  if (at == null) return false
  if (from != null && until != null) return from <= until ? (at >= from && at < until) : (at >= from || at < until)
  if (from != null) return at >= from
  return at < until
}

/** Whether a band fits a party of `covers` at `time`. */
export function bandFits(band, covers, time) {
  const n = coversOf(covers)
  const min = Number(band?.min_covers) || 1
  const max = band?.max_covers == null || band.max_covers === '' ? null : Number(band.max_covers)
  if (n < min) return false
  if (max != null && n > max) return false
  return inTimes(band, time)
}

/** The index of the first band that fits, or null. */
export function bandFor(rule, covers, time) {
  const bands = Array.isArray(rule?.bands) ? rule.bands : []
  const i = bands.findIndex(b => bandFits(b, covers, time))
  return i < 0 ? null : i
}

/**
 * What a booking of `covers` at `time` (the venue's clock, 'HH:MM') is asked
 * for: { pence, each_pence, type, band, collect, currency }. pence 0 = none.
 * band: the index of the band that set it, null for the rule's own amount.
 */
export function depositPlan(rule, covers, time) {
  const collect = rule?.collect === 'card_hold' ? 'card_hold' : 'charge'
  const currency = rule?.currency || 'GBP'
  const none = { pence: 0, each_pence: 0, type: null, band: null, collect, currency }
  if (!rule?.requires_deposit) return none
  const band = bandFor(rule, covers, time)
  const src = band == null ? { type: rule.deposit_type, amount: rule.deposit_amount } : rule.bands[band]
  if (!src || src.type === 'none') return { ...none, band, type: band == null ? null : 'none' }
  const each = pence(src.amount)
  if (!each) return { ...none, band }
  const type = src.type === 'per_cover' ? 'per_cover' : 'fixed'
  return { pence: type === 'per_cover' ? each * coversOf(covers) : each, each_pence: each, type, band, collect, currency }
}

/** The deposit (or a card hold's no-show fee), in pence, for `covers` at `time`; 0 = none. */
export function depositFor(rule, covers, time) {
  return depositPlan(rule, covers, time).pence
}

/** Whether a rule asks anything of anyone (the venue takes deposits or holds cards at all). */
export function asksAnything(rule) {
  if (!rule?.requires_deposit) return false
  if (pence(rule.deposit_amount)) return true
  return (rule.bands || []).some(b => b.type !== 'none' && pence(b.amount))
}

/** "£12.50" */
export function money(p, currency = 'GBP') {
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(p / 100)
  } catch {
    return (p / 100).toFixed(2) + ' ' + currency
  }
}

/** A band in words: "6 to 9 guests, 17:00 to 23:00: £10.00 a guest". */
export function bandText(band, currency = 'GBP') {
  const min = Number(band.min_covers) || 1
  const max = band.max_covers == null || band.max_covers === '' ? null : Number(band.max_covers)
  const who = max == null ? min + ' or more guests' : min === max ? min + (min === 1 ? ' guest' : ' guests') : min + ' to ' + max + ' guests'
  const from = band.from_time ? String(band.from_time).slice(0, 5) : null
  const until = band.until_time ? String(band.until_time).slice(0, 5) : null
  const when = from && until ? ', ' + from + ' to ' + until : from ? ', from ' + from : until ? ', before ' + until : ''
  const what = band.type === 'none' || !pence(band.amount) ? 'nothing'
    : money(pence(band.amount), currency) + (band.type === 'per_cover' ? ' a guest' : ' a booking')
  return who + when + ': ' + what
}

/**
 * What is wrong with a list of bands, in words: [{ index, field, message }]
 * (index null for the list). Empty = fine.
 */
export function bandProblems(bands) {
  const out = []
  if (bands == null) return out
  if (!Array.isArray(bands)) return [{ index: null, field: null, message: 'The bands are a list' }]
  if (bands.length > MAX_BANDS) out.push({ index: null, field: null, message: 'At most ' + MAX_BANDS + ' bands' })
  bands.forEach((b, index) => {
    const add = (field, message) => out.push({ index, field, message })
    const min = Number(b?.min_covers)
    const max = b?.max_covers == null || b.max_covers === '' ? null : Number(b.max_covers)
    if (!Number.isInteger(min) || min < 1 || min > MAX_COVERS) add('min_covers', 'From is a party size from 1 to ' + MAX_COVERS)
    if (max != null && (!Number.isInteger(max) || max < 1 || max > MAX_COVERS)) add('max_covers', 'To is a party size from 1 to ' + MAX_COVERS + ', or empty for no top')
    else if (max != null && Number.isInteger(min) && max < min) add('max_covers', 'To can\'t be below From')
    if (b?.from_time && minutes(b.from_time) == null) add('from_time', 'A time is HH:MM')
    if (b?.until_time && minutes(b.until_time) == null) add('until_time', 'A time is HH:MM')
    if (minutes(b?.from_time) != null && minutes(b.from_time) === minutes(b?.until_time)) add('until_time', 'From and until can\'t be the same time')
    if (!BAND_TYPES.includes(b?.type)) add('type', 'Pick none, a booking or a guest')
    else if (b.type !== 'none' && !pence(b.amount)) add('amount', 'Enter the amount')
  })
  return out
}

/** A band as it is stored: numbers and 'HH:MM' or null. */
export function cleanBand(b) {
  const max = b.max_covers == null || b.max_covers === '' ? null : Number(b.max_covers)
  const t = v => (v ? String(v).slice(0, 5) : null)
  return {
    min_covers: Number(b.min_covers),
    max_covers: max,
    from_time: t(b.from_time),
    until_time: t(b.until_time),
    type: b.type,
    amount: b.type === 'none' ? null : Math.round(Number(b.amount) * 100) / 100,
  }
}

/** The venue's clock time ('HH:MM') of an instant, in `timezone`. */
export function timeOfDay(instant, timezone) {
  let tz = 'UTC'
  try { if (timezone) { new Intl.DateTimeFormat('en-GB', { timeZone: timezone }); tz = timezone } } catch { tz = 'UTC' }
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(instant))
  const h = parts.find(p => p.type === 'hour')?.value || '00'
  const m = parts.find(p => p.type === 'minute')?.value || '00'
  return (h === '24' ? '00' : h) + ':' + m
}

/**
 * The words a guest agrees to before giving a card to hold (and the guest
 * page and the widget show): what is charged, when. `fee` in pence.
 */
export function cardPolicyText({ fee, currency = 'GBP', cancel_charge_hours = null }) {
  const amount = money(fee, currency)
  const late = cancel_charge_hours == null
    ? ''
    : ' The same is charged if you cancel less than ' + cancel_charge_hours + (cancel_charge_hours === 1 ? ' hour' : ' hours') + ' before your booking.'
  return 'Nothing is charged now: your card is kept to hold your table. If you don\'t come, ' + amount + ' is charged to it.' + late
}

/** Whether a cancel at `cancelledAt` of a booking starting at `startsAt` is late enough to charge under a card hold. */
export function lateCancel(cancelChargeHours, startsAt, cancelledAt) {
  if (cancelChargeHours == null || !cancelledAt) return false
  return new Date(cancelledAt).getTime() > new Date(startsAt).getTime() - cancelChargeHours * 3600_000
}
