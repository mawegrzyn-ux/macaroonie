// The Stock page in words: the sentence under its name on each tab, what
// needs doing first, and how a count, a review and a transfer are said. Every
// figure is the API's; only what is said about it, and in which order, is
// decided here. Relative imports only: api/test reads this file.

import { formatBase } from '../../../../shared/procurement.js'
import { pounds } from '../../../../shared/costing.js'
import { notCounted } from '../../../../shared/stock.js'
import { STATES, goodUntil } from '../../../../shared/foodKeeps.js'
import { FORECAST_WEEKS } from '../../../../shared/forecast.js'
import { DO, listSays, weekText } from '../../../../shared/prepList.js'

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
export const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const is = n => (n === 1 ? 'is' : 'are')
/** The first few names, then how many more. */
export const names = (all, most = 3) => (all.length > most ? all.slice(0, most).join(', ') + ' and ' + (all.length - most) + ' more' : list(all))

/** A day (2026-12-23) as "Wed 23 Dec", read as it is written wherever the browser is. */
export const dayName = d => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '') : '')
export const daysWords = (from, to) => (from === to ? dayName(from) : dayName(from) + ' to ' + dayName(to))

// ── On hand ──────────────────────────────────────────────────

/** data: GET /stock/venues/:id. */
export function onHandSays(data) {
  if (!data) return ''
  const items = data.items || []
  if (!items.length) return 'No items in use yet. Add them on the Items and prices page.'
  const never = items.filter(i => i.on_hand == null).length
  const low = items.filter(i => i.low).length
  const under = items.filter(i => i.on_hand < 0).length
  if (never === items.length) return count(items.length, 'item') + ', none of them counted yet. Start with a full count.'
  return count(items.length, 'item') + (data.total_value ? ', worth ' + pounds(data.total_value) : '') + '. '
    + ([under && under + ' ' + is(under) + ' below zero.', low && low + ' ' + is(low) + ' below the usual amount.'].filter(Boolean).join(' ') || 'Nothing is below its usual amount.')
}

/** What moved an item since its last count, a part each: ["2 kg delivered", "1 kg wasted"]. */
export function movedWords(i) {
  const q = n => formatBase(Math.abs(n), i.base_unit)
  return [
    i.received_since ? q(i.received_since) + ' delivered' : null,
    i.made_since ? q(i.made_since) + ' made here' : null,
    i.prepped_since ? q(i.prepped_since) + ' used to make batches' : null,
    i.used_since ? q(i.used_since) + (i.used_since > 0 ? ' given back by refunds' : ' taken by sales') : null,
    i.wasted_since ? q(i.wasted_since) + ' wasted' : null,
    i.transferred_since ? q(i.transferred_since) + (i.transferred_since > 0 ? ' in from other venues' : ' sent to other venues') : null,
    i.merged_since ? q(i.merged_since) + (i.merged_since > 0 ? ' in from an item merged into it' : ' gone to the item it was merged into') : null,
    i.returned_since ? q(i.returned_since) + ' returned to suppliers' : null,
    i.adjusted_since ? q(i.adjusted_since) + (i.adjusted_since > 0 ? ' added by an adjustment' : ' taken off by an adjustment') : null,
  ].filter(Boolean)
}

/**
 * What needs doing first at the venue: [{ key, text, more, button, go, show }],
 * go the address it opens, show the items the list is narrowed to ('zero',
 * 'low'). What can't be true comes first: less than nothing on the shelf. counts: the venue's counts, transfers: its transfers,
 * items: its stock list; can: whether the person may count (Stock use).
 */
export function stockToDo({ counts = [], transfers, items = [], can = false }) {
  const out = []
  const some = (which, key, more = '') => which.length && out.push({
    key, text: count(which.length, 'item') + ' ' + is(which.length) + (key === 'zero' ? ' below zero' : ' below the usual amount'),
    more: names(which.map(i => i.name)) + more, button: 'Show ' + (which.length === 1 ? 'it' : 'them'), show: key,
  })
  some(items.filter(i => i.on_hand < 0), 'zero', '. A delivery not booked in, or a recipe that takes too much.')
  for (const t of transfers?.incoming || []) {
    out.push({
      key: 'in:' + t.id, text: t.from_name + ' has sent stock here' + (t.transit_late ? ', and it is late' : ''),
      more: linesWords(t.lines) + (t.part_received ? '. Part of it has arrived' : ''),
      button: t.can_receive ? 'Receive' : 'Look at it', go: { tab: 'transfers', transfer: t.id }, late: !!t.transit_late,
    })
  }
  for (const c of counts.filter(x => x.status === 'draft')) {
    out.push({ key: 'draft:' + c.id, text: 'A count is half done', more: countName(c) + ', ' + count(c.items, 'item') + ' counted so far', button: can ? 'Carry on counting' : 'Look at it', go: { tab: 'counts', count: c.id } })
  }
  for (const c of counts.filter(x => x.status === 'submitted')) {
    out.push({ key: 'wait:' + c.id, text: 'A count is waiting for approval', more: countName(c) + (c.submitted_by ? ', sent in by ' + c.submitted_by : ''), button: 'Look at it', go: { tab: 'counts', count: c.id } })
  }
  some(items.filter(i => i.low), 'low')
  return out
}

// ── Counts ───────────────────────────────────────────────────

/** A count by name: "Full count", "Key items: Proteins". */
export const countName = c => (c.kind === 'full' ? 'Full count' : c.key_list_name ? 'Key items: ' + c.key_list_name : 'Key items')

export const COUNT_WHAT = {
  full: 'Every item here. Whatever you leave out, you are asked if there is none of it.',
  key: 'A short list, such as proteins and cheese. Items not on it keep their figures.',
}

/** The Counts tab's sentence. counts: the venue's, when: writes a time. */
export function countsSays(counts, when) {
  if (!counts) return ''
  const draft = counts.find(c => c.status === 'draft')
  const wait = counts.filter(c => c.status === 'submitted').length
  const parts = []
  if (draft) parts.push('A count is being taken: ' + count(draft.items, 'item') + ' counted so far.')
  if (wait) parts.push(count(wait, 'count') + ' ' + is(wait) + ' waiting for approval.')
  if (parts.length) return parts.join(' ')
  const last = counts.filter(c => c.status === 'approved').sort((a, b) => new Date(b.counted_at) - new Date(a.counted_at))
  const full = last.find(c => c.kind === 'full')
  if (full) return 'The last full count was ' + when(full.counted_at) + '.'
  return last.length ? 'No full count yet. The last count was ' + when(last[0].counted_at) + '.' : 'Nothing has been counted here yet.'
}

/** Every item on a count's sheet, once each. */
export const sheetItems = c => [...new Set([...c.areas.flatMap(a => a.item_ids), ...c.other])]

/** Whether a line counts its item in this area: a line of the area's own, or one counted outside the areas (Everything). */
export const countsIn = (l, areaId) => !areaId || !l.area_id || l.area_id === areaId

/**
 * How far a count is: { done, of, left } of the items on its sheet, and in
 * each area. An item kept in two areas is counted in both: one area's count
 * doesn't do for the other's.
 */
export function countProgress(c) {
  const part = (ids, areaId = null) => {
    const has = new Set(c.lines.filter(l => countsIn(l, areaId)).map(l => l.item_id))
    const done = ids.filter(id => has.has(id)).length
    return { done, of: ids.length, left: ids.length - done }
  }
  return {
    ...part(sheetItems(c)),
    areas: Object.fromEntries(c.areas.map(a => [a.id, part(a.item_ids, a.id)])), other: part(c.other),
    allDone: c.areas.length > 0 && c.areas.every(a => a.done),
  }
}

/**
 * Where to go from this area: { id, name } of the next in walking order not
 * done yet, round to the start, then the items kept in no area while some
 * aren't counted (id 'other'); null when that is all.
 */
export function nextArea(c, id) {
  const at = c.areas.findIndex(a => a.id === id)
  const next = [...c.areas.slice(at + 1), ...c.areas.slice(0, Math.max(at, 0))].find(a => !a.done)
  return next || (countProgress(c).other.left ? { id: 'other', name: NO_AREA } : null)
}
export const NO_AREA = 'Not in an area'

/** What a full count asks about before it is sent in: [{ id, name }] by name, by the API's own rule. */
export const leftOut = (c, lines) => (c.kind !== 'full' ? [] : notCounted(sheetItems(c), lines)
  .map(id => ({ id, name: c.items[id]?.name || 'An item' })).sort((a, b) => a.name.localeCompare(b.name)))

/** What the sheet says of its saves: { tone, text } from how many lines are on their way and how many didn't get there. */
export function savesSay({ busy = 0, failed = 0, saved = 0 }) {
  if (failed) return { tone: 'late', text: count(failed, 'line') + ' not saved' }
  if (busy) return { tone: 'busy', text: 'Saving' }
  return saved ? { tone: 'done', text: 'Everything is saved' } : { tone: 'none', text: 'Each line saves by itself' }
}

/**
 * Why a count wasn't sent in: { says, refused }. `says` is the sentence, `refused`
 * the lines the server said no to, each with its item, where it was counted and why
 * ({ key, text, about }): trying again doesn't help those. failed: lineSaver.js's.
 */
export function notSaved(failed, areaName) {
  const refused = failed.filter(x => x.refused)
  const away = failed.length - refused.length
  return {
    says: 'Not sent in: ' + count(failed.length, 'line') + " didn't save."
      + (away ? (refused.length ? ' For ' + away + ' of them, check' : ' Check') + ' the connection and try again.' : '')
      + (refused.length ? (away ? ' The rest have' : failed.length === 1 ? ' It has' : ' They have') + ' to be put right, or left out:' : ''),
    refused: refused.map(x => ({ key: x.key, about: x.about, text: (x.about?.name || 'An item') + (x.about?.area_id ? ' in ' + areaName(x.about.area_id) : '') + ': ' + x.error })),
  }
}

/**
 * A review's rows, those that differ first and the biggest first: in pounds
 * where that is known (the API's order), then by how much of what was
 * expected; then what wasn't expected at all (no count before this one), then
 * what matches. -> { off, fresh, same }
 */
export function reviewParts(rows) {
  const share = r => Math.abs(r.diff) / Math.max(Math.abs(r.expected || 0), 1)
  const off = rows.filter(r => r.diff).sort((a, b) => Math.abs(b.value ?? 0) - Math.abs(a.value ?? 0) || share(b) - share(a) || String(a.name).localeCompare(String(b.name)))
  return { off, fresh: rows.filter(r => r.diff == null), same: rows.filter(r => r.diff === 0) }
}

/** One count's sentence once it is sent in. */
export function reviewSays(c) {
  if (c.status === 'cancelled') return 'This count was cancelled. It changed nothing.'
  const { off, fresh, same } = reviewParts(c.review?.rows || [])
  const known = off.length + same.length
  const said = !known ? (fresh.length ? 'These items had no figure before this count.' : 'Nothing was counted.')
    : !off.length ? 'Everything counted is what was expected.' : off.length + ' of ' + count(known, 'item') + (off.length === 1 ? ' differs' : ' differ') + ' from what was expected.'
  return said + (c.status === 'submitted' ? ' Waiting for approval.' : '')
}

// ── Waste ────────────────────────────────────────────────────

/** How much of what: "2.5 kg", "1 tray (2.5 kg) of the batch", "2". */
/** A batch as it was logged: "2 batches (4 kg)" or "3.5 kg". */
export const batchAmount = b => (b.unit === 'batch' ? count(b.qty, 'batch', 'batches') + ' (' + formatBase(b.qty_base, b.base_unit) + ')' : b.qty + ' ' + b.unit)

/** A container's name on the list: what it is and what was done to it ("Chicken thighs, thawed"). */
export const readyName = r => (r.state === 'made' ? r.name : r.name + ', ' + STATES[r.state].past)

/** Containers logged together and still alike (the same dates, gone the same way) as one row: [{ key, row, ids }], in their order. */
export function readyGroups(rows = []) {
  const by = new Map()
  for (const r of rows) {
    const key = [r.log_id, r.use_by, r.ended_how].join('|')
    if (!by.has(key)) by.set(key, { key, row: r, ids: [] })
    by.get(key).ids.push(r.id)
  }
  return [...by.values()]
}

/** Still good to use: not past its use-by, nor past the date of its pack or of what it was made from. */
export const stillGood = (r, now = Date.now()) => !goodUntil(r) || new Date(goodUntil(r)).getTime() > now

/** The containers of a batch that are on the list and still good, as one: { row, ids }, or null when none is left. Its label is the soonest one's. */
export function batchTubs(data, productionId, now = Date.now()) {
  const rows = (data?.ready || []).filter(r => r.production_id === productionId && stillGood(r, now))
  return rows.length ? { row: rows[0], ids: rows.map(r => r.id) } : null
}

/** data: GET /stock/venues/:id/ready. What the list says in a sentence, empty when there is nothing on it. */
export function readySays(data, now = Date.now()) {
  if (!data?.ready.length) return ''
  const past = data.ready.filter(r => !stillGood(r, now)).length
  return ' ' + count(data.ready.length, 'container') + ' on the kitchen\'s list' + (past ? ', ' + past + ' past ' + (past === 1 ? 'its' : 'their') + ' use-by: throw ' + (past === 1 ? 'it' : 'them') + ' away.' : '.')
}

// ── Today's prep and thaw list ───────────────────────────────
// (shared/prepList.js works the lines out; times are written by the caller's clock, as "11:00")

/** The day a line is for: "today", "tomorrow", "Sunday". */
export const prepDay = l => (l.ahead === 0 ? 'today' : l.ahead === 1 ? 'tomorrow' : new Date(l.day + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }))
/** A line's button: "Make 4", "Take out 4". */
export const prepDo = l => DO[l.state] + ' ' + l.make
/** What is left of it: "By 11:00. 2 batches, for tomorrow at 11:00." */
export function prepDue(l, clock) {
  const need = 'for ' + prepDay(l) + ' at ' + clock(l.need_at)
  const when = !l.ahead && !l.wait_mins ? 'Ready by ' + clock(l.need_at) : l.start_by ? 'By ' + clock(l.start_by) + ', ' + need : 'Any time today, ' + need
  return when + (l.make_batches ? ', ' + count(l.make_batches, 'batch', 'batches') : '') + '.'
}
/** How many are really there: the ones used since it had to be ready did their job, and are gone. */
export const prepHere = l => Math.round((l.there - (l.used || 0)) * 100) / 100
/** What was wanted and what is there, and how that is known. */
export function prepThere(l, clock) {
  const here = prepHere(l)
  const there = (here || 'none') + ' there' + (l.ahead ? ' for ' + prepDay(l) : '')
    + (l.from === 'count' ? ', counted' + (l.counted_by ? ' by ' + l.counted_by : '') + ' at ' + clock(l.counted_at) : l.ahead && l.here_now > l.there ? ' (' + l.here_now + ' here now, for before then)' : '')
  return l.wanted + ' wanted, ' + there + (l.used ? ', ' + l.used + ' used since ' + clock(l.need_at) : '') + '.'
}
/** What to look at before it can be relied on, or ''. */
export const prepCheck = (l, clock) => (l.too_late ? 'Too late: what you start now won\'t be ready before the day ends.'
  : l.wait_unknown ? 'How long it takes to thaw isn\'t known, so this can\'t say when to take it out. Check it is thawed before you use it.'
  : l.ready_late ? 'Some of it is only ready after ' + clock(l.need_at) + '.' : '')
/** What sales suggest for a level as it stands now (suggested: GET .../prep-levels/suggested's levels), or null: one worked out for another size of tub is wrong. */
export const suggestionFor = (suggested, { id, each_qty, each_unit }) => suggested?.find(s => s.level_id === id && s.each_qty === each_qty && s.each_unit === each_unit) || null
/** The same beside what is wanted on a line's day, or '' where that is the same or not known. */
export function prepSuggest(l, suggested) {
  const n = suggestionFor(suggested, { ...l, id: l.level_id })?.days[l.day]
  return n == null || n === l.wanted ? '' : 'Sales suggest ' + n + '.'
}
/** For a level's week, a weekday nothing is known of left out, or what has to be known first (told to whoever can say it). */
export function levelSuggest(s, amounts, here, canManage) {
  if (!s || s.week?.every(n => n == null)) return ''
  if (!s.why) return s.week.every((n, d) => n == null || n === amounts[d]) ? 'Sales at ' + here + ' suggest the same.' : 'Sales at ' + here + ' suggest ' + weekText(s.week) + '.'
  if (s.why === 'no_sales') return 'Sales at ' + here + ' used none of it in the last ' + FORECAST_WEEKS + ' weeks.'
  if (s.why === 'kept_lately') return 'Kept as stock only lately: sales have used none of it since, so they suggest nothing yet.'
  return !canManage ? '' : s.why === 'size' ? 'Say what each holds to see what sales suggest.' : 'Keep it as stock on the Prep tab to see what sales suggest.'
}
/** Lines by station, in the order they come; the ones with no station last, under null. */
export function prepStations(lines) {
  const by = new Map()
  for (const l of lines) by.set(l.station_id, [...(by.get(l.station_id) || []), l])
  return [...by.values()].map(ls => ({ id: ls[0].station_id, name: ls[0].station, lines: ls }))
}
/** data: GET /stock/venues/:id/prep-list. */
export function prepListSays(data, clock) {
  const s = listSays(data.lines)
  if (!data.lines.length) return 'Nothing is wanted today.'
  const look = s.check ? ' ' + count(s.check, 'thing') + ' to check.' : ''
  if (!s.todo) return s.check ? 'Nothing left to do.' + look : 'All done.'
  return count(s.todo, 'thing') + ' left' + (s.late ? ', ' + s.late + ' late' : s.by ? ', the first by ' + clock(s.by) : '') + '.' + look
}

/** data: GET /stock/venues/:id/production. */
export function prepSays(data) {
  if (!data) return ''
  if (!data.kept.length) return 'No prep recipes are kept as stock.'
  const made = data.batches.filter(b => !b.undone_at).length
  const under = data.kept.filter(k => k.on_hand < 0).length
  return count(data.kept.length, 'prep recipe') + ' kept as stock, ' + (made ? count(made, 'batch', 'batches') : 'none') + ' made in the last ' + data.days + ' days.'
    + (under ? ' ' + under + ' ' + is(under) + ' below zero: a batch may not be logged.' : '')
}

export const wasteAmount = e => (e.what === 'item' ? e.qty + ' ' + e.unit : e.what === 'recipe' ? e.qty + ' ' + e.unit + ' of the batch' : String(e.qty))

/** data: GET /stock/venues/:id/waste for one day. */
export function wasteSays(data) {
  if (!data) return ''
  const n = data.entries.filter(e => !e.undone_at && !e.reverses_id && !e.reversed).length
  const day = data.from === data.today ? 'today' : 'on ' + dayName(data.from)
  if (!n) return 'Nothing wasted ' + day + (data.from === data.today ? ' so far.' : '.')
  return count(n, 'thing') + ' wasted ' + day + (data.value ? ', worth ' + pounds(data.value) : '') + '.'
}

// ── Transfers ────────────────────────────────────────────────

/** A transfer's lines in a sentence: "3 kg of Chicken, 2 l of Oil and 4 more". */
export const linesWords = (lines, most = 3) => names((lines || []).map(l => formatBase(l.qty_base, l.base_unit) + ' of ' + l.name), most)

/** How long it has been on its way: "3 hours", "2 days". */
export const sinceSent = hours => (hours < 48 ? count(Math.max(1, Math.round(hours)), 'hour') : count(Math.floor(hours / 24), 'day'))

/** data: GET /stock/venues/:id/transfers. */
export function transfersSays(data) {
  if (!data) return ''
  const here = data.incoming.length, away = data.outgoing.length
  const late = data.outgoing.filter(t => t.transit_late).length
  const parts = []
  if (here) parts.push(count(here, 'transfer') + ' ' + is(here) + ' on ' + (here === 1 ? 'its' : 'their') + ' way here.')
  if (away) parts.push(count(away, 'transfer') + ' you sent ' + (away === 1 ? 'hasn\'t' : 'haven\'t') + ' been received yet' + (late ? ', ' + (late === away ? '' : late + ' of them ') + 'late' : '') + '.')
  return parts.join(' ') || 'Nothing is on its way here, and nothing you sent is waiting.'
}

/** What happened to a transfer after it was sent, a sentence each. when: writes a time. */
export function transferStory(t, when) {
  const by = who => (who ? ' by ' + who : '')
  return [
    'Sent ' + when(t.sent_at) + by(t.sent_by) + '.',
    t.edited_at ? 'Changed ' + when(t.edited_at) + by(t.edited_by) + '.' : null,
    t.receipts?.length > (t.status === 'received' ? 1 : 0) ? 'Arrived in ' + count(t.receipts.length, 'part') + ': ' + t.receipts.map(r => when(r.received_at)).join(', ') + '.' : null,
    t.received_at ? 'Received ' + when(t.received_at) + by(t.received_by) + '.' : null,
    t.cancelled_at ? (t.cancel_mistake ? 'Cancelled as a mistake, it never left, ' : 'Cancelled ') + when(t.cancelled_at) + by(t.cancelled_by) + '.' : null,
  ].filter(Boolean)
}

// ── Usage and variance ───────────────────────────────────────

/** data: GET /stock/venues/:id/usage. */
export function usageSays(data) {
  if (!data) return ''
  const n = data.items.length, out = data.uncosted.length
  const days = data.from === data.to ? (data.to === data.today ? 'Today' : 'On ' + dayName(data.from)) : 'From ' + daysWords(data.from, data.to)
  return days + (n ? ', sales took ' + count(n, 'item') + ' off stock.' : ', sales took nothing off stock.')
    + (out ? ' ' + count(out, 'dish', 'dishes') + ' sold without a full recipe.' : '')
}

/** data: GET /stock/venues/:id/variance. */
export function varianceSays(data) {
  if (!data) return ''
  const p = data.period
  const flagged = data.rows.filter(r => r.flagged)
  const left = flagged.filter(r => !r.reviewed)
  if (left.length) {
    const worst = left[0]
    return (flagged.length === left.length ? count(left.length, 'item') : left.length + ' of ' + count(flagged.length, 'flagged item')) + ' to look at. Start with ' + worst.name + '.'
  }
  if (flagged.length) return 'Every flagged item has been reviewed.'
  const known = data.rows.filter(r => r.unexplained != null).length
  if (!known) return p?.current ? 'Nothing has been counted since the last full count, so what is missing isn\'t known yet.' : 'Nothing was counted at the start and the end of this period.'
  // Small gaps on many items: none is over the limits for an item, and together they are over the venue's.
  if (data.band?.over) return 'No single item is over your limits, but together they are: ' + Math.abs(data.band.unexplained_pct).toFixed(2) + '% of sales can\'t be explained.'
  return 'Nothing is over your limits in this period.'
}

/** Where a period stands: { label, tone, text }. when: writes a time. */
export function periodState(p, when) {
  const again = p.reopen_note ? ' Opened again ' + when(p.reopened_at) + ': ' + p.reopen_note + '.' : ''
  if (p.current) return { label: 'Running', tone: 'info', text: 'It ends with your next full count. Until then, only items counted since show what was really used. A key-item count is enough.' + again }
  if (p.status === 'closed') return { label: 'Closed', tone: 'plain', text: 'Closed ' + when(p.closed_at) + (p.closed_by ? ' by ' + p.closed_by : '') + '. These are the figures as they were then.' + again }
  return { label: 'Open', tone: 'due', text: 'Its figures still change with late sales, deliveries and corrections, until you close it.' + again }
}

/** A period in the list of periods. day: writes a moment as a day. */
export const periodName = (p, day) => (p.current ? 'Since the last full count, ' + day(p.from_at) : p.words + ', ' + p.status)

// ── Adjustments ──────────────────────────────────────────────

export function adjustmentsSays(rows) {
  if (!rows) return ''
  const n = rows.filter(r => !r.reversed && !r.reverses_id).length
  return n ? count(n, 'figure') + ' put right here.' : 'For stock that is out for a reason no count, delivery or waste entry covers.'
}
