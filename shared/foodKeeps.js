// shared/foodKeeps.js
//
// How long food keeps, and the dates of a container of it (docs/PROCESS_FLOWS.md
// 4.7, migration 450). Plain ESM, no database: api/src/routes/stockReady.js
// loads the rows, the Stock page's Prep and Settings tabs show the same answers.
//
// A state is what was last done to the food. A made batch keeps for what its
// recipe says (recipes.shelf_life_hours); every other state has its own row in
// food_keeps, for an inventory item or a prep recipe. keepFor() reads both, and
// it is the only reader: nothing stands in for a figure nobody has given.
//
//   STATES, STATE_KEYS, KEEP_STATES   the states (made is the recipe's, so not one to set)
//   keepFor(thing, state, keeps)      thing: { kind: 'item' | 'recipe', id, shelf_life_hours } -> the keep or null
//   keepProblem(k)                    why a keep can't be saved, or null
//   keepWords(k)                      "ready after 24 hours, then keeps for 2 days"
//   datesOf({ keep, started_at, caps, use_by, zone, day_starts_at, now, name, state })
//        -> { ready_at, use_by, from, not_after, missing: [{ text, fix }], bad }
//   goodUntil(row)                    the last moment a container can be good, or null
//   readyState(row, { now, zone, day_starts_at })   { key, word, tone } of a container
//   soonerProblem(row, use_by, now)   why a container can't get that use-by, or null
//   tradingDay(at, zone, day_starts_at) / tradingDayEnd(day, zone, day_starts_at)
//   spanWords(mins) / spanParts(mins) / spanMins(n, unit)

import { zonedInstant, localDateTime } from './localInfo.js'

// did: what was done, for the label and the list ("Taken out Thu 15:02").
export const STATES = {
  made:      { label: 'Made', did: 'Made', past: 'made' },
  delivered: { label: 'Delivered', did: 'Delivered', past: 'delivered' },
  thawed:    { label: 'Thawed', did: 'Taken out', past: 'thawed' },
  opened:    { label: 'Opened', did: 'Opened', past: 'opened' },
  cut:       { label: 'Cut', did: 'Cut', past: 'cut' },
  portioned: { label: 'Portioned', did: 'Portioned', past: 'portioned' },
  out:       { label: 'Out on the counter', did: 'Put out', past: 'out on the counter' },
}
export const STATE_KEYS = Object.keys(STATES)
export const KEEP_STATES = STATE_KEYS.filter(k => k !== 'made')
export const TOP_UPS = { never: 'Never top it up', same_date: 'Top up only from one with the same use-by' }
export const ENDED = { used: 'Used', thrown: 'Thrown away', undone: 'Its batch was undone' }
export const CONTAINERS_MAX = 30
export const DAY_MINS = 1440
const READY_MAX = 30 * DAY_MINS
const KEEPS_MAX = 730 * DAY_MINS
// A container nobody has tapped is left off the list this long after its use-by, or after it was logged when it has none.
export const FORGET_DAYS = { past: 3, undated: 7 }
export const KEEPS_FIX = 'Someone with Manage on Stock can say it on the Stock page, Settings, How long food keeps.'

const words = (n, one) => n + ' ' + one + (n === 1 ? '' : 's')

/** Minutes as a person says them: { n, unit } with the biggest unit that fits (hours up to two days: "24 hours", "48 hours"). */
export function spanParts(mins) {
  if (mins >= 3 * DAY_MINS && mins % DAY_MINS === 0) return { n: mins / DAY_MINS, unit: 'day' }
  if (mins >= 60 && mins % 30 === 0) return { n: mins / 60, unit: 'hour' }
  return { n: mins, unit: 'minute' }
}
export const spanWords = mins => { const { n, unit } = spanParts(mins); return words(n, unit) }
export const spanMins = (n, unit) => Math.round(Number(n) * (unit === 'day' ? DAY_MINS : unit === 'hour' ? 60 : 1))

/** How long a thing keeps in a state, or null when nobody has said. */
export function keepFor(thing, state, keeps = []) {
  if (!thing) return null
  if (state === 'made') {
    if (thing.kind !== 'recipe' || !(thing.shelf_life_hours > 0)) return null
    return { state, ready_after_mins: 0, keeps_mins: Math.round(thing.shelf_life_hours * 60), counted_from: 'start', end_of_day: false, top_up: null }
  }
  return keeps.find(k => k.state === state && (thing.kind === 'item' ? k.item_id === thing.id : k.recipe_id === thing.id)) || null
}

/** Why a keep can't be saved as sent, or null. */
export function keepProblem({ state, ready_after_mins = 0, keeps_mins, end_of_day = false, counted_from = 'start' }) {
  if (!KEEP_STATES.includes(state)) return state === 'made' ? 'How long a made batch keeps is in its recipe (Keeps for)' : 'Pick what was done to it'
  if (ready_after_mins < 0 || ready_after_mins > READY_MAX) return 'It can take up to 30 days to be ready'
  if (end_of_day) { if (!(keeps_mins >= 0) || keeps_mins % DAY_MINS) return 'To the end of a day, it keeps for whole days' } else if (!(keeps_mins > 0)) return 'Say how long it keeps'
  if (keeps_mins > KEEPS_MAX) return 'It can keep for up to two years'
  // Counted from the start, food that is ready only once its time is up would never be good to use. The end of a
  // day can be a minute after the start, so what is left of the first one doesn't count.
  if (counted_from === 'start' && ready_after_mins > 0 && ready_after_mins >= keeps_mins) return 'It would be past its use-by before it is ready. Count how long it keeps from when it is ready, or give it longer'
  return null
}

/** A keep in words: "ready after 24 hours, then keeps for 2 days" / "keeps until the end of the day". */
export function keepWords(k) {
  if (!k) return 'not said'
  const wait = k.ready_after_mins > 0
  const days = k.keeps_mins / DAY_MINS
  const keeps = !k.end_of_day ? 'keeps for ' + spanWords(k.keeps_mins)
    : days === 0 ? 'keeps until the end of the day' : 'keeps until the end of the ' + (days === 1 ? 'next day' : ordinal(days) + ' day after')
  return (wait ? 'ready after ' + spanWords(k.ready_after_mins) + ', ' + (k.counted_from === 'ready' ? 'then ' : 'and ') : '') + keeps
    + (wait && k.counted_from === 'start' ? ' from when it starts' : '')
}
const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th')

const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400_000).toISOString().slice(0, 10)

/**
 * The end of the day `days` after the one a moment falls in. The day is the
 * venue's trading day, so food put out at 00:30 on a Friday night is Friday's;
 * it ends at 23:59, which is what someone reading "use by Friday" takes it to
 * be, or for what starts after that, when the trading day does.
 */
function endOfDay(at, days, zone, dayStartsAt) {
  const day = addDays(tradingDay(at, zone, dayStartsAt), days)
  const end = zonedInstant(day, '23:59', zone)
  return end > at ? end : tradingDayEnd(day, zone, dayStartsAt)
}
const startsAt = dayStartsAt => String(dayStartsAt || '00:00').slice(0, 5)
/** The trading day a moment falls in, and the moment one ends. */
export function tradingDay(at, zone, dayStartsAt) {
  const here = localDateTime(at, zone)
  return here.time < startsAt(dayStartsAt) ? addDays(here.date, -1) : here.date
}
export const tradingDayEnd = (day, zone, dayStartsAt) => zonedInstant(addDays(day, 1), startsAt(dayStartsAt), zone)

/** The last moment of a day written on a pack ("use by 4 Jan"). */
export const packEnd = (day, zone) => zonedInstant(day, '23:59', zone || 'Europe/London')

/**
 * The dates of a container: when it is ready and its use-by. caps: the dates it
 * can't be later than, [{ at, from: 'pack' | 'source', what }], whatever it
 * keeps for; the first of them is not_after, kept also when there is no use-by.
 * One with no date (at: null) is said, since nothing else can hold it to it.
 * use_by: a person's own, sooner and never later. With no keep a person's own is
 * all there is, and missing says so. bad: it can't be logged or printed like
 * this (missing says why).
 */
export function datesOf({ keep = null, started_at, caps = [], use_by = null, zone = 'Europe/London', day_starts_at = null, now = null, name = 'it', state = 'made' }) {
  const start = new Date(started_at)
  const at = new Date(now ?? Date.now())
  const ready_at = keep?.ready_after_mins > 0 ? new Date(start.getTime() + keep.ready_after_mins * 60_000) : null
  const base = keep?.counted_from === 'ready' && ready_at ? ready_at : start
  let last = !keep ? null : keep.end_of_day ? endOfDay(base, keep.keeps_mins / DAY_MINS, zone, day_starts_at) : new Date(base.getTime() + keep.keeps_mins * 60_000)
  let from = last ? 'keeps' : null
  const cap = caps.filter(c => c?.at).map(c => ({ ...c, at: new Date(c.at) })).sort((a, b) => a.at - b.at)[0] || null
  const capped = !!cap && (!last || cap.at < last)
  if (last && capped) { last = cap.at; from = cap.from }
  const limit = last || cap?.at || null
  const asked = use_by ? new Date(use_by) : null
  const out = (by, why, missing, bad = false) => ({ ready_at, use_by: by, from: by ? why : null, not_after: cap?.at || null, missing, bad })
  const no = (text, fix) => out(last, from, [{ text, fix }], true)
  if (asked && asked <= start) return no('That use-by is before it was ' + STATES[state].past, 'Pick a later one.')
  if (asked && limit && asked > limit) {
    return no(capped ? 'That use-by is later than ' + cap.what : 'That use-by is later than it keeps for', 'It can be sooner, never later.')
  }
  const by = asked || last
  const why = asked ? 'typed' : from
  // With no use-by of its own it still can't outlive its pack, or what it was made from.
  const end = by || limit
  const gone = (text, fix) => ({ ...no(text, fix), use_by: by, from: by ? why : null })
  if (end && end <= at) return gone('Its use-by has passed', 'Throw it away and log it as waste, or put right when it was ' + STATES[state].past + '.')
  if (end && ready_at && ready_at >= end) {
    return gone('It would be past its use-by before it is ready', asked ? 'Pick a later use-by.' : capped ? 'It can\'t be good for longer than ' + cap.what + '.'
      : 'On the Stock page, Settings, How long food keeps, count it from when it is ready.')
  }
  const missing = keep ? [] : [{
    text: 'How long ' + name + ' keeps once ' + STATES[state].past + ' isn\'t known',
    fix: state === 'made' ? 'Put it in its recipe on the Recipes page (Keeps for).' : KEEPS_FIX,
  }]
  for (const c of caps) if (c && !c.at) missing.push({ text: 'No use-by is known for ' + c.what, fix: 'Look at its own label: this is never good for longer.' })
  return out(by, why, missing)
}

/** The last moment a container can be good: its use-by, or with none the date on its pack or of what it was made from. */
export const goodUntil = r => r.use_by || r.not_after || null

/** Why a container on the list can't get that use-by, or null: sooner than it has, never later, and not gone already. */
export function soonerProblem(r, use_by, now = null) {
  const by = new Date(use_by)
  if (by <= new Date(now ?? Date.now())) return 'That has passed already: throw it away, or pick a later one'
  if (goodUntil(r) && by > new Date(goodUntil(r))) return 'It can be used sooner than its label says, never later'
  if (r.ready_at && by <= new Date(r.ready_at)) return 'It would be past its use-by before it is ready'
  return null
}

/**
 * How a container stands: past its use-by (late), to use today (due), not ready
 * yet, ready, or with no date on it. Today is the venue's trading day: at 20:00
 * on a Friday, a use-by of 01:00 is tonight's.
 */
export function readyState(r, { now = null, zone = 'Europe/London', day_starts_at = null } = {}) {
  const at = new Date(now ?? Date.now())
  const end = goodUntil(r) ? new Date(goodUntil(r)) : null
  if (end && end <= at) return { key: 'past', word: 'Past its use-by', tone: 'late' }
  if (r.ready_at && new Date(r.ready_at) > at) return { key: 'waiting', word: 'Not ready yet', tone: 'plain' }
  if (end && end <= tradingDayEnd(tradingDay(at, zone, day_starts_at), zone, day_starts_at)) return { key: 'today', word: 'Use today', tone: 'due' }
  if (!r.use_by) return { key: 'undated', word: 'No use-by', tone: 'due' }
  return { key: 'ready', word: 'Ready', tone: 'done' }
}
