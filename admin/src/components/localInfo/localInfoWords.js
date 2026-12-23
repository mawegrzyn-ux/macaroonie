// src/components/localInfo/localInfoWords.js
//
// The Local info page in words: what is coming up around the venue, a day's
// name, and what Pepper looks up (a capture, in the API's words): what it is,
// how it stands, what it learned and what deleting would take.
// Relative imports only: api/test reads this file.

import {
  addDays, everyHours, isWeatherDay, localDateTime, weatherSeverity, weatherText,
} from '../../../../shared/localInfo.js'

export const DAYS_AHEAD = 7

const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const named = (day, opts) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...opts }).format(new Date(day + 'T12:00:00Z')).replace(/,/g, '')
const SEV = { warning: 0, notice: 1, info: 2 }

/** "Friday 25 December". */
const longDay = day => named(day, { weekday: 'long', day: 'numeric', month: 'long' })
/** "Fri 25 Dec". */
export const shortDay = day => named(day, { weekday: 'short', day: 'numeric', month: 'short' }).replace('Sept', 'Sep')

/** "December 2026", from '2026-12'. */
export const monthName = month => named(month + '-01', { month: 'long', year: 'numeric' })

/** A day's name in a list: Today, Tomorrow, else "Fri 25 Dec". */
export function dayName(day, today) {
  if (day === today) return 'Today'
  if (day === addDays(today, 1)) return 'Tomorrow'
  return shortDay(day)
}

/** A day's window: "Today, Wednesday 23 December". The year is said when it isn't this one. */
export function dayTitle(day, today) {
  const long = longDay(day) + (day.slice(0, 4) === today.slice(0, 4) ? '' : ' ' + day.slice(0, 4))
  const near = dayName(day, today)
  return near === 'Today' || near === 'Tomorrow' ? near + ', ' + long : long
}

/** The days an entry runs: "Today", "Fri 25 Dec to Sun 27 Dec". */
export const rangeWords = (it, today) => (it.ends_on && it.ends_on !== it.starts_on
  ? dayName(it.starts_on, today) + ' to ' + dayName(it.ends_on, today)
  : dayName(it.starts_on, today))

// ── What is coming up ────────────────────────────────────────────────────────

/** In a sentence, for a day of the week ahead: "today", "tomorrow", "on Friday". */
const whenWords = (day, today) => (day === today ? 'today' : day === addDays(today, 1) ? 'tomorrow' : 'on ' + named(day, { weekday: 'long' }))

/** An entry's title in a sentence: cut at a word when it is long, with no full stop of its own. */
function short(title) {
  const t = String(title || '').trim().replace(/[.\s]+$/, '')
  if (t.length <= 48) return t
  return t.slice(0, 48).replace(/\s+\S*$/, '').replace(/[,;:.\s]+$/, '') + '…'
}

/**
 * Why a weather day stands out: its weather when that alone does ("Heavy
 * snow"), else the wind or the rain (a gale under a grey sky is not
 * "Overcast").
 */
export function roughWords(d = {}) {
  const how = weatherSeverity(d)
  if (weatherSeverity({ weather_code: d.weather_code }) === how) return weatherText(d.weather_code)
  if ((d.wind_kph || 0) >= (how === 'warning' ? 60 : 45)) return 'Strong wind'
  return how === 'warning' ? 'Heavy rain' : 'Rain'
}

const lower = s => s.charAt(0).toLowerCase() + s.slice(1)

/**
 * The sentence under the page's name: warnings in the next seven days first,
 * then what else is on nearby. Ordinary weather isn't news and weather worth
 * knowing comes last, as one thing. `venueName(id)` names the venue where the
 * page shows every venue together.
 */
export function aheadSentence(items, today, { venueName } = {}) {
  const to = addDays(today, DAYS_AHEAD - 1)
  const on = items.filter(it => !it.hidden && it.starts_on <= to && (it.ends_on || it.starts_on) >= today)
  if (!on.length) return 'Nothing is known for the next 7 days yet.'
  const things = new Map()
  for (const it of on) {
    const weather = isWeatherDay(it)
    if (weather && (it.severity || 'info') === 'info') continue
    const day = it.starts_on < today ? today : it.starts_on
    const words = weather ? lower(roughWords(it.data)) : short(it.title)
    const key = day + words
    const t = things.get(key) || { day, words, weather, severity: it.severity || 'info', at: new Set() }
    if ((SEV[it.severity] ?? 2) < SEV[t.severity]) t.severity = it.severity
    if (venueName && it.venue_id) t.at.add(venueName(it.venue_id))
    things.set(key, t)
  }
  const at = t => { const v = [...t.at].filter(Boolean); return !v.length ? '' : v.length === 1 ? ' (' + v[0] + ')' : ' (' + v.length + ' venues)' }
  const say = t => t.words + ' ' + whenWords(t.day, today) + at(t)
  const all = [...things.values()].sort((a, b) => a.day.localeCompare(b.day) || SEV[a.severity] - SEV[b.severity] || a.words.localeCompare(b.words))
  const warnings = all.filter(t => t.severity === 'warning')
  const news = all.filter(t => t.severity !== 'warning' && !t.weather).map(say)
  const rough = all.filter(t => t.severity !== 'warning' && t.weather)
  const roughDays = new Set(rough.map(t => t.day)).size
  if (roughDays === 1) news.push(say(rough[0]))
  else if (roughDays) news.push((rough.every(t => t.words === rough[0].words) ? rough[0].words : 'rough weather') + ' on ' + roughDays + ' days')

  const more = (a, most) => (a.length <= most ? list(a) : a.slice(0, most - 1).join(', ') + ' and ' + (a.length - most + 1) + ' more')
  const loud = !warnings.length ? '' : warnings.length === 1 ? 'Warning: ' + say(warnings[0]) + '.'
    : warnings.length === 2 && warnings[0].day === warnings[1].day ? '2 warnings for ' + whenWords(warnings[0].day, today).replace(/^on /, '') + ': ' + list(warnings.map(t => t.words + at(t))) + '.'
    : warnings.length === 2 ? '2 warnings: ' + list(warnings.map(say)) + '.'
    : warnings.length + ' warnings in the next 7 days, the first ' + say(warnings[0]) + '.'
  if (loud) return loud + (news.length ? ' Also ' + more(news, 2) + '.' : '')
  if (!news.length) return 'No warnings in the next 7 days, and nothing on nearby that is known.'
  return 'Coming up: ' + more(news, 3) + '. No warnings in the next 7 days.'
}

/** A month or a day with nothing on it, by whether the person can add to it. */
export const emptyText = canManage => (canManage
  ? 'Add an event you know about, or set up what Pepper looks up: the weather, traffic, events and incidents nearby.'
  : 'What Pepper finds and the events your team adds show here.')

// ── What Pepper looks up ─────────────────────────────────────────────────────

const LOOK_UP = { weather: 'Weather for ', traffic: 'Traffic around ', events: 'Events around ', incidents: 'Incidents around ' }

/** "Weather for Ware". */
export const lookUpName = s => (LOOK_UP[s.kind] || '') + s.place

/** "every day", "every 4 hours", "every Monday". */
export function howOften(s) {
  if (s.frequency === 'weekly') return 'every Monday'
  if (s.frequency !== 'hours') return 'every day'
  const n = everyHours(s)
  return n === 1 ? 'every hour' : 'every ' + n + ' hours'
}

/** One look-up as a sentence: "Weather for Ware, every day". */
export const lookUpSentence = s => lookUpName(s) + ', ' + howOften(s)

/** What narrows a search: "Only on bbc.co.uk. Also looks for markets." */
export const searchWords = s => [s.site && 'Only on ' + s.site + '.', s.query && 'Also looks for: ' + s.query + '.'].filter(Boolean).join(' ')

/** Its status, or null while it simply works. */
export function lookUpState(s) {
  if (s.running) return { tone: 'info', label: 'Looking now' }
  if (!s.enabled) return { tone: 'plain', label: 'Switched off' }
  if (s.last_error) return { tone: 'late', label: "Didn't work" }
  return null
}

/** A moment on the venue's own clock: "today at 05:30", "on Fri 25 Dec at 05:30". */
export function clockWords(at, tz, now = new Date()) {
  const t = localDateTime(new Date(at), tz)
  const today = localDateTime(now, tz).date
  const day = t.date === today ? 'today' : t.date === addDays(today, 1) ? 'tomorrow' : t.date === addDays(today, -1) ? 'yesterday' : 'on ' + shortDay(t.date)
  return day + ' at ' + t.time
}

/** When it last looked and when it looks again. */
export function lookedWords(s, tz, now = new Date()) {
  const last = s.last_run_at ? 'Last looked ' + clockWords(s.last_run_at, tz, now) + '.' : "Hasn't looked yet."
  if (!s.enabled || s.running || !s.next_run_at) return last
  return last + (new Date(s.next_run_at) <= now ? ' Looks in the next few minutes.' : ' Looks again ' + clockWords(s.next_run_at, tz, now) + '.')
}

/** How the venue's look-ups stand, for the page: { tone, text, action } (the button's words), or null when there is nothing to say. */
export function setUpWords(sources, venue) {
  if (!sources.length) return { tone: 'info', action: 'Set it up', text: "Pepper isn't looking anything up for " + venue + ' yet. Start with the weather, then what is on nearby.' }
  const on = sources.filter(s => s.enabled)
  if (!on.length) return { tone: 'info', action: 'Switch it on', text: 'Everything Pepper looks up for ' + venue + ' is switched off.' }
  const failed = on.filter(s => s.last_error && !s.running)
  if (!failed.length) return null
  return { tone: 'due', action: 'See why', text: list(failed.slice(0, 3).map(lookUpName)) + (failed.length > 3 ? ' and ' + (failed.length - 3) + ' more' : '') + " couldn't be looked up last time." }
}

// ── What it learned ──────────────────────────────────────────────────────────

export const flagCount = s => (s.flags?.relevant || 0) + (s.flags?.not_relevant || 0)
export const learnedSomething = l => !!l && !!((l.look_for || []).length || (l.leave_out || []).length)

/** How the learning stands, said while it is folded away. */
export function learnedLine(s) {
  const flags = flagCount(s)
  if (s.learn_auto === false) return 'Switched off: it searches with your words only.'
  if (s.learn_error) return "Pepper couldn't learn from the flags last time."
  if (learnedSomething(s.learned)) return 'Pepper learned from ' + count(s.learned.relevant + s.learned.not_relevant || flags, 'flag') + '.'
  if (s.learned && s.learned_at) return 'Pepper read the flags and found no pattern yet.'
  return flags ? count(flags, 'flag') + ' so far. Pepper learns from them before it looks again.' : 'No flags yet: tap Relevant or Not relevant on what it finds.'
}

/** What Learn now came back with. */
export function learnResult(res) {
  const l = res?.learned
  const n = (l?.relevant || 0) + (l?.not_relevant || 0)
  return learnedSomething(l)
    ? 'Pepper learned from ' + count(n, 'flag') + ', and searches with it from now on.'
    : 'Pepper read ' + count(n, 'flag') + ' and found no pattern yet: the search stays as you set it.'
}

// ── Deleting what it found ───────────────────────────────────────────────────

const stayHidden = n => n + ' that someone hid ' + (n === 1 ? 'stays' : 'stay') + ' hidden'

/**
 * What a delete would do (the route's dry run), before it is asked for:
 * how many go, how many are hidden instead, and what stays.
 */
export function clearWords(r, from, until) {
  const n = r.deleted + r.hidden
  const range = until ? 'between ' + shortDay(from) + ' and ' + shortDay(until) : 'from ' + shortDay(from) + ' on'
  if (!n) return 'Nothing it found starts ' + range + (r.kept ? ' (' + stayHidden(r.kept) + ')' : '') + '.'
  return n + (n === 1 ? ' entry starts ' : ' entries start ') + range + ': ' + r.deleted + ' will be deleted'
    + (r.hidden ? ', ' + r.hidden + ' that people flagged will be hidden instead, so Pepper keeps learning from the flags' : '') + '.'
    + (r.kept ? ' ' + stayHidden(r.kept) + '.' : '')
    + (r.handed_over ? ' ' + r.handed_over + (r.handed_over === 1 ? ' of them was' : ' of them were') + ' found by another search too: that report stays on the calendar.' : '')
}

/** How many of its entries are still to come, said while the delete is folded away. */
export const comingLine = r => (r.deleted + r.hidden ? count(r.deleted + r.hidden, 'entry', 'entries') + ' from today on.' : 'It has found nothing from today on.')

/** What was deleted. */
export const clearedWords = r => count(r.deleted, 'entry', 'entries') + ' deleted'
  + (r.hidden ? ', and ' + r.hidden + ' with flags hidden instead' : '') + '.'
