// The digital signage pages in words: the screens, the boards, the playlists,
// the walls and the messages. Relative imports only, no React:
// api/test/screens-office-pages.test.mjs reads this file. Whether a screen is
// working is shared/techBoard.js's answer; here it is only said.

import { SCREEN_ONLINE_MS, seenState } from '../../../../shared/techBoard.js'
import { samePlace } from '../../../../shared/signage.js'
import { isScheduled } from '../../../../shared/menuSchedule.js'
import { agoWords } from '../../../../shared/deviceWords.js'
import { scheduleWords } from '../orders/promotionWords.js'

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

/** A playlist's first board: a venue's turn has none of its own. */
export const firstBoard = p => p?.items?.find(i => i.design_id)?.design_id || p?.fallback_design_id || null

/** The board to draw for a screen: the one it shows now, else the one picked for it (or its playlist's first), its wall's when it is in one. An id, or null. */
export function boardToDraw(s, playlists, now = Date.now()) {
  const on = seenState(s.last_seen_at, SCREEN_ONLINE_MS, { linked: !!s.paired, now }) === 'online'
  const { design_id, playlist_id } = s.wall || s
  return (on && s.status?.showing?.design_id) || (playlist_id ? firstBoard(playlists.find(p => p.id === playlist_id)) : design_id) || null
}

/** The size a screen with no device yet starts with: that of the board it is given, or of its playlist's first; else Full HD. */
export function sizeForContent({ design_id, playlist_id }, designs, playlists) {
  const id = playlist_id ? firstBoard(playlists.find(p => p.id === playlist_id)) : design_id
  const d = designs.find(x => x.id === id)
  return d ? { width: d.width, height: d.height } : { width: 1920, height: 1080 }
}

const COL_NAMES = n => (n === 2 ? ['left', 'right'] : n === 3 ? ['left', 'middle', 'right'] : null)
const ROW_NAMES = n => (n === 2 ? ['top', 'bottom'] : n === 3 ? ['top', 'middle', 'bottom'] : null)
/** A screen's place in a wall: "left", "top right", "row 2 screen 3". */
export function placeName({ cols, rows, col, row }) {
  const c = cols > 1 ? (COL_NAMES(cols)?.[col] || `screen ${col + 1}`) : ''
  const r = rows > 1 ? (ROW_NAMES(rows)?.[row] || `row ${row + 1}`) : ''
  return [r, c].filter(Boolean).join(' ') || 'the whole wall'
}

/** The flag on a screen that is part of a wall: the wall, and its place there. */
export const screenWall = s => (s.wall ? 'Wall: ' + s.wall.name + ', ' + placeName(s.wall) : '')

/** The page's sentence: "3 signage screens, 2 working. Window was last seen 3 hours ago." */
export function screensSentence(screens, now = Date.now()) {
  const n = screens.length
  if (!n) return 'No screens here yet.'
  const bad = screens.filter(s => screenNow(s, now).tone !== 'done')
  if (!bad.length) return n === 1 ? screens[0].name + ' is working.' : (n === 2 ? 'Both' : 'All ' + n) + ' screens are working.'
  const head = n === 1 ? '' : n + ' screens, ' + (n - bad.length || 'none') + ' working. '
  if (bad.length > 2) return head + bad.length + ' need a look.'
  const how = s => (!s.paired ? 'isn\'t linked' : !s.last_seen_at ? 'hasn\'t been heard from yet'
    : seenState(s.last_seen_at, SCREEN_ONLINE_MS, { now }) === 'online' ? 'needs a look' : 'was last seen ' + agoWords(s.last_seen_at, now))
  return head + list(bad.map(s => s.name + ' ' + how(s))) + '.'
}

/** The places the screens hang in, each once, as first typed. */
export function placesUsed(screens) {
  const out = []
  for (const s of screens) if (s.place && !out.some(p => samePlace(p, s.place))) out.push(s.place)
  return out.sort((a, b) => a.localeCompare(b))
}

// ── Messages ──────────────────────────────────────────

const timeOf = (iso, now) => {
  const [d, t] = [new Date(iso), new Date(now)]
  const clock = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === t.toDateString() ? clock : clock + ' on ' + d.toLocaleDateString('en-GB', { weekday: 'long' })
}
/** Where a message is and until when: "On the screens in Window, until 21:30." */
export function messageWhere(m, now = Date.now()) {
  return (m.places?.length ? 'On the screens in ' + list(m.places) : 'On every screen') + (m.ends_at ? ', until ' + timeOf(m.ends_at, now) : ', until it is taken off') + '.'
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

/**
 * A new order of the screens shown (one venue's) as an order of all of them:
 * the others keep their places, the shown ones take theirs in turn.
 */
export function mergeOrder(all, shownIds) {
  const shown = new Set(shownIds)
  const next = [...shownIds]
  return all.map(s => (shown.has(s.id) ? next.shift() : s.id))
}

// ── Boards ────────────────────────────────────────────

/** A venue's own playlist with the group's playlists it takes its turn in counted as its use (turn_count). */
export const withTurns = (p, playlists) => (p.venue_id && p.in_turn
  ? { ...p, turn_count: playlists.filter(x => (x.items || []).some(i => i.venue_turn) && (x.screen_count || x.wall_count)).length } : p)

/** Where a board or a playlist is used: "On 2 screens, 1 playlist and 1 wall." */
export function usedOn({ screen_count = 0, playlist_count = 0, wall_count = 0, turn_count = 0 }) {
  const parts = [screen_count && unit(screen_count, 'screen'), playlist_count && unit(playlist_count, 'playlist'), wall_count && unit(wall_count, 'wall')].filter(Boolean)
  const turn = turn_count ? 'its turn in ' + unit(turn_count, 'playlist') : ''
  if (!parts.length) return turn ? 'Takes ' + turn + '.' : 'Not used yet.'
  return 'On ' + list(parts) + (turn ? ', and takes ' + turn : '') + '.'
}

/** What deleting a board or a playlist does where it is used: "On 1 screen, which goes dark." ('' when it isn't). */
export function goesFrom(used, one, many) {
  const n = (used.screen_count || 0) + (used.playlist_count || 0) + (used.wall_count || 0) + (used.turn_count || 0)
  return n ? usedOn(used).replace(/\.$/, '') + ', which ' + (n === 1 ? one : many) + '.' : ''
}

export function boardsSentence(boards) {
  if (!boards.length) return 'A board is what a screen shows: a menu, an offer, a notice.'
  const idle = boards.filter(b => !(b.screen_count + b.playlist_count + (b.wall_count || 0)))
  const head = unit(boards.length, 'board') + '. '
  if (!idle.length) return head + (boards.length === 1 ? 'It is on a screen, a playlist or a wall.' : 'Every one is on a screen, a playlist or a wall.')
  return head + (idle.length === boards.length ? (boards.length === 1 ? 'It isn\'t used yet.' : 'None is used yet.') : idle.length > 2 ? idle.length + ' aren\'t used yet.' : list(idle.map(b => b.name)) + (idle.length === 1 ? ' isn\'t' : ' aren\'t') + ' used yet.')
}

// ── Playlists ─────────────────────────────────────────

const sameDays = (a, b) => a.length === b.length && a.every(d => b.includes(d))

/**
 * What a playlist does, in a sentence: "Lunch board until 15:00, then Dinner
 * board until 23:00." for boards that hand over on the same days, "Lunch
 * board and Offers take turns." for boards on all the time, else each with
 * its own times. nameOf(design_id) names a board.
 */
export function playlistSays(items, name, today = null) {
  const nameOf = id => (id ? name(id) : 'The venue\'s own')
  if (!items?.length) return 'No boards in it yet, so its screens show nothing.'
  const timed = items.filter(i => isScheduled(i.schedule))
  if (!timed.length) return items.length === 1 ? nameOf(items[0].design_id) + ', all the time.' : list(items.map(i => nameOf(i.design_id))) + ' take turns.'
  // One stretch of the day each, on the same days, none over another.
  const one = items.map(i => ({ i, s: i.schedule, t: i.schedule?.times?.length === 1 ? i.schedule.times[0] : null }))
  if (one.every(x => x.t && !x.s.from && !x.s.until && sameDays(x.t.days, one[0].t.days))) {
    const day = [...one].sort((a, b) => a.t.start.localeCompare(b.t.start))
    if (day.every((x, n) => !n || x.t.start >= day[n - 1].t.end)) {
      const said = day.map((x, n) => nameOf(x.i.design_id) + (!n || x.t.start === day[n - 1].t.end ? '' : ' from ' + x.t.start) + ' until ' + x.t.end)
      const every = one[0].t.days.length === 7
      const days = every ? '' : ' ' + scheduleWords({ times: [one[0].t] }, today).replace(/ \d\d:\d\d.*$/, '') + ' only.'
      return said[0].replace(' until ', ' from ' + day[0].t.start + ' until ') + (said.length > 1 ? ', then ' + said.slice(1).join(', then ') : '') + '.' + days
    }
  }
  return items.map(i => nameOf(i.design_id) + ' ' + (isScheduled(i.schedule) ? scheduleWords(i.schedule, today).replace(/^(Every|Until|From)\b/, w => w.toLowerCase()) : 'all the time')).join('. ') + '.'
}

export function playlistsSentence(playlists) {
  if (!playlists.length) return 'Boards that take turns on a screen, or change with the time of day.'
  const idle = playlists.filter(p => !(p.screen_count + (p.wall_count || 0) + (p.turn_count || 0)))
  return unit(playlists.length, 'playlist') + '. ' + (!idle.length ? (playlists.length === 1 ? 'It is on a screen.' : 'Every one is on a screen.')
    : idle.length === playlists.length ? (playlists.length === 1 ? 'It isn\'t on a screen yet.' : 'None is on a screen yet.')
      : (idle.length > 3 ? idle.length : list(idle.map(p => p.name))) + (idle.length === 1 ? ' isn\'t' : ' aren\'t') + ' on a screen yet.')
}

// ── Walls ─────────────────────────────────────────────

/** A wall's row: "2 across, 1 down. 1 of 2 places has a screen." */
export function wallSays(w) {
  const n = w.cols * w.rows, on = w.places.length
  return w.cols + ' across, ' + w.rows + ' down. ' + (on === n ? 'Every place has a screen.' : !on ? 'No screens in it yet.' : on + ' of ' + n + ' places ' + (on === 1 ? 'has' : 'have') + ' a screen.')
}

export function wallsSentence(walls) {
  if (!walls.length) return 'Several screens side by side that show one picture between them.'
  const gaps = walls.filter(w => w.places.length < w.cols * w.rows)
  const bare = walls.filter(w => !w.shows)
  const head = unit(walls.length, 'wall') + '. '
  if (gaps.length) return head + (gaps.length === 1 ? gaps[0].name + ' has places with no screen.' : gaps.length + ' have places with no screen.')
  if (bare.length) return head + (bare.length === 1 ? bare[0].name + ' has nothing to show yet.' : bare.length + ' have nothing to show yet.')
  return head + (walls.length === 1 ? 'It is all set.' : 'They are all set.')
}
