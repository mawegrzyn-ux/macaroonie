// What a signage screen and a message on the screens say about themselves, in words: for
// the Digital signage pages (admin/src/components/screens/screenWords.js, which has the
// rest of their words) and Pepper's screen tools (api/src/ai/tools/screens.js). Whether a
// screen is working is shared/techBoard.js's answer; here it is only said.

import { SCREEN_ONLINE_MS, seenState } from './techBoard.js'
import { samePlace } from './signage.js'
import { agoWords } from './deviceWords.js'

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const unit = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

// ── A screen ──────────────────────────────────────────

/** How a screen stands now: { word, tone } for its Chip, and `todo` when it isn't working. */
export function screenNow(s, now = Date.now()) {
  if (!s.paired) return { word: 'Not linked', tone: 'due', todo: 'No screen is using it. Link one to start.' }
  const state = seenState(s.last_seen_at, SCREEN_ONLINE_MS, { now })
  if (state === 'never') return { word: 'Not seen yet', tone: 'due', todo: 'It hasn\'t been heard from since it was linked.' }
  if (state === 'offline') return { word: 'Last seen ' + agoWords(s.last_seen_at, now), tone: 'late', todo: 'Check it is switched on and on the internet.' }
  if (s.status?.error) return { word: 'Needs a look', tone: 'due', todo: 'It says: ' + s.status.error }
  return { word: 'Working', tone: 'done', todo: '' }
}

/** What a screen shows: "Shows Dinner board now, from the playlist Weekday menus." */
export function screenShows(s, now = Date.now()) {
  const on = seenState(s.last_seen_at, SCREEN_ONLINE_MS, { linked: !!s.paired, now }) === 'online'
  const showing = on ? s.status?.showing?.name : null
  if (!s.shows?.name) return showing ? 'Shows ' + showing + ' now.' : 'Nothing is picked for it to show yet.'
  const from = s.shows.kind === 'playlist' ? 'the playlist ' + s.shows.name : s.shows.name
  const part = s.wall ? 'its part of ' : ''
  if (showing && showing !== s.shows.name) return 'Shows ' + part + showing + ' now, from ' + from + '.'
  return (on ? 'Shows ' : 'Set to show ') + part + from + '.'
}

/** The places the screens hang in, each once, as first typed. */
export function placesUsed(screens) {
  const out = []
  for (const s of screens) if (s.place && !out.some(p => samePlace(p, s.place))) out.push(s.place)
  return out.sort((a, b) => a.localeCompare(b))
}

// ── Messages ──────────────────────────────────────────

const timeOf = (iso, now, timeZone) => {
  const [d, t] = [new Date(iso), new Date(now)]
  const day = x => x.toLocaleDateString('en-GB', { timeZone })
  const clock = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone })
  return day(d) === day(t) ? clock : clock + ' on ' + d.toLocaleDateString('en-GB', { weekday: 'long', timeZone })
}
/** Where a message is and until when: "On the screens in Window, until 21:30." timeZone: whose clock, the browser's when left out. */
export function messageWhere(m, now = Date.now(), timeZone = undefined) {
  return (m.places?.length ? 'On the screens in ' + list(m.places) : 'On every screen') + (m.ends_at ? ', until ' + timeOf(m.ends_at, now, timeZone) : ', until it is taken off') + '.'
}

/**
 * Which screens have a message, as they say themselves: "On all 3 screens.", "On 2 of 3
 * screens. Window hasn't answered." A screen shows one at a time, the newest of `all`.
 */
export function messageReach(m, screens, now = Date.now(), all = [m]) {
  const meant = screens.filter(s => s.paired && (!m.places?.length || m.places.some(p => samePlace(p, s.place))))
  if (!meant.length) return 'No linked screen hangs there.'
  const newer = all.slice(0, Math.max(0, all.findIndex(x => x.id === m.id)))
  const under = s => newer.some(x => !x.places?.length || x.places.some(p => samePlace(p, s.place)))
  const has = s => seenState(s.last_seen_at, SCREEN_ONLINE_MS, { now }) === 'online' && (s.status?.messages || []).includes(m.id)
  const [on, waits] = [meant.filter(has), meant.filter(s => !has(s) && under(s))]
  const none = meant.filter(s => !has(s) && !under(s))
  const n = meant.length
  const head = on.length === n ? (n === 1 ? 'It is on ' + meant[0].name + '.' : 'It is on all ' + n + ' screens.') : 'It is on ' + on.length + ' of ' + unit(n, 'screen') + '.'
  const later = waits.length ? ' A newer message is over it on ' + (waits.length > 2 ? waits.length + ' screens' : list(waits.map(s => s.name))) + '.' : ''
  return head + later + (none.length ? ' ' + (none.length > 3 ? none.length + ' screens haven\'t' : list(none.map(s => s.name)) + (none.length === 1 ? ' hasn\'t' : ' haven\'t')) + ' answered.' : '')
}
