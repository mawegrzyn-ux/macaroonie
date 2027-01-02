// shared/reminders.js
//
// A person's own reminders ("remind me at five to ring the gas man",
// migration 453): the rules, with no database and no clock of their own. Every
// function that needs the time is given `now`.
//
// A reminder is { words, at, timezone, repeat, next_at, sent_at, done_at,
// removed_at }: moments are Dates or ISO text, `repeat` is null or a timing of
// shared/reports/schedule.js with its time in it. Its state is in two of them:
//
//   waiting    sent_at null, `at` to come
//   gone off   `at` has come. The minute job sets sent_at and, for a repeating
//              one, next_at: the moment after. When next_at comes and the
//              person hasn't ticked this one, that one goes off in its place,
//              so a repeat never piles up.
//
// next_at is set only while repeat and sent_at are. Whatever moves `at` (Done on
// a repeating one, Later, a new day or time) clears sent_at and next_at: it
// waits again. Changing only the words changes only the words.
//
//   firstMoment({ date, time, repeat, zone }, now)  { at, repeat } | { problem }
//   changeReminder(row, patch, now)                 { set } | { problem }
//   laterReminder(row, { minutes | tomorrow | until }, now)   { set } | { problem }
//   doneReminder(row, now)                          { set }
//   goOff(row, now)                                 { set, late } | null
//   clock(at, zone), dayWords(), momentText(), dueText(), repeatText(), placeOf()

import { nextRunAt, normaliseTiming, timingProblem, timingText } from './reports/schedule.js'
import { zonedInstant, localDateTime } from './localInfo.js'
import { addDays, isYmd } from './reports/period.js'

export const WORDS_MAX = 200
/** How many a person may have waiting at once. */
export const WAITING_MAX = 100
export const AHEAD_YEARS = 2
/** Longest "later" in one go: a week. */
export const LATER_MAX = 7 * 24 * 60
/** One that went off longer ago than this (the server was down) is shown, not sent. */
export const LATE_HOURS = 6
/** The clock for a group with no venue yet. */
export const DEFAULT_ZONE = 'Europe/London'

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const MINUTE = 60_000
const ms = v => (v instanceof Date ? v : new Date(v)).getTime()

/** The words as kept: one line, no control characters. */
export const cleanWords = v => String(v ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim()

/** What is wrong with the words, as a sentence, or null. */
export function wordsProblem(v) {
  const w = cleanWords(v)
  if (!w) return 'Say what to be reminded of'
  return w.length > WORDS_MAX ? 'Keep it under ' + WORDS_MAX + ' letters' : null
}

/** { date: 'YYYY-MM-DD', time: 'HH:MM' } of a moment on a place's clock. */
export function clock(at, zone) {
  const { date, time } = localDateTime(new Date(ms(at)), zone || DEFAULT_ZONE)
  return { date, time }
}

/** The moment rounded up to a whole minute: "in 10 minutes" is never nine and a bit. */
export const wholeMinute = at => new Date(Math.ceil(ms(at) / MINUTE) * MINUTE)

/** A day and time on a place's clock as a moment, or null when there is no such day or time. */
export function momentOf(date, time, zone) {
  return isYmd(date) && TIME.test(String(time)) ? zonedInstant(date, time, zone || DEFAULT_ZONE) : null
}

/* ------------------------------------------------------------------- words */

const DAY_LONG = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const DAY_SHORT = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
const DAY_SHORT_YEAR = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const noon = ymd => new Date(ymd + 'T12:00:00Z')

/** "today", "tomorrow", "yesterday", else "Mon 4 Jan" (with the year when it isn't this one). */
export function dayWords(date, today) {
  if (date === today) return 'today'
  if (date === addDays(today, 1)) return 'tomorrow'
  if (date === addDays(today, -1)) return 'yesterday'
  return (date.slice(0, 4) === today.slice(0, 4) ? DAY_SHORT : DAY_SHORT_YEAR).format(noon(date)).replace(',', '')
}

/** "Saturday 2 January 2027 at 17:00": a moment in full, on its own place's clock. */
export function momentText(at, zone) {
  const c = clock(at, zone)
  return DAY_LONG.format(noon(c.date)).replace(',', '') + ' at ' + c.time
}

/** "today at 17:00", "Mon 4 Jan at 09:00". */
export function shortMoment(at, zone, now) {
  const c = clock(at, zone)
  return dayWords(c.date, clock(now, zone).date) + ' at ' + c.time
}

/** One that has gone off: "Due 17:00", "Due yesterday, 17:00", "Due Mon 4 Jan, 17:00". */
export function dueText(at, zone, now) {
  const c = clock(at, zone), today = clock(now, zone).date
  return 'Due ' + (c.date === today ? '' : dayWords(c.date, today) + ', ') + c.time
}

/** "Every Monday at 09:00", or null for one that doesn't repeat. */
export const repeatText = repeat => (repeat ? timingText(repeat) : null)

/** "Dubai" for Asia/Dubai: the place a clock is named for, said where it isn't the group's usual one. */
export const placeOf = zone => String(zone || '').split('/').pop().replace(/_/g, ' ')

/* ------------------------------------------------------------------- state */

/** Neither ticked off nor deleted. */
export const isLive = r => !r.done_at && !r.removed_at
/** Its moment has come (whether or not the job has got to it yet). */
export const hasGoneOff = (r, now) => !!r.sent_at || ms(r.at) <= ms(now)

const goneBy = (at, zone, now) => {
  const here = clock(now, zone)
  return shortMoment(at, zone, now).replace(/^./, c => c.toUpperCase()) + ' has gone by: it is ' + here.time + ' now'
}

const farthest = now => { const d = new Date(ms(now)); d.setUTCFullYear(d.getUTCFullYear() + AHEAD_YEARS); return d }
const TOO_FAR = 'Up to ' + AHEAD_YEARS + ' years ahead'

/** Just before a day starts: nextRunAt() answers strictly after the moment it is given. */
const beforeDay = (date, zone) => zonedInstant(date, '00:00', zone).getTime() - 1

/**
 * The first moment of a new reminder. Without a repeat: that day and time, which
 * must be to come. With one: the first time it runs from now, or from `date` on.
 * `repeat` is { every, days | on } with or without its time: `time` decides.
 */
export function firstMoment({ date = null, time, repeat = null, zone = DEFAULT_ZONE }, now) {
  if (!TIME.test(String(time ?? ''))) return { problem: 'Give a time, as HH:MM' }
  if (date != null && !isYmd(date)) return { problem: 'There is no such day' }
  let at, timing = null
  if (repeat) {
    const wrong = timingProblem({ ...repeat, time })
    if (wrong) return { problem: wrong }
    timing = normaliseTiming({ ...repeat, time })
    at = nextRunAt(timing, new Date(Math.max(ms(now), date ? beforeDay(date, zone) : 0)), zone)
    if (!at) return { problem: 'Pick when it repeats' }
  } else {
    if (date == null) return { problem: 'Pick a day' }
    at = momentOf(date, time, zone)
    if (at.getTime() <= ms(now)) return { problem: goneBy(at, zone, now) }
  }
  return at > farthest(now) ? { problem: TOO_FAR } : { at, repeat: timing }
}

const waitsAgain = at => ({ at, sent_at: null, next_at: null, reached: null })

/**
 * A change by the person: `patch` holds only what changes ({ words, date, time,
 * repeat }; repeat null stops it). What isn't named stays:
 *   words alone            nothing else moves, whether it has gone off or not
 *   a time alone           the day it is set for, or today once that day is past
 *   a time, repeating      every time from now on, from its own next day
 *   a repeat alone         one that has gone off stays due; the new repeat says
 *                          when it comes again
 *   repeat null alone      one more: the one that waits, or the one that is due
 */
export function changeReminder(row, patch, now) {
  const zone = row.timezone
  const set = {}
  if (patch.words !== undefined) {
    const wrong = wordsProblem(patch.words)
    if (wrong) return { problem: wrong }
    set.words = cleanWords(patch.words)
  }
  const moves = patch.date !== undefined || patch.time !== undefined
  if (!moves && patch.repeat === undefined) return { set }
  const here = clock(row.at, zone), today = clock(now, zone).date
  const repeat = patch.repeat === undefined ? row.repeat : patch.repeat
  const time = patch.time ?? row.repeat?.time ?? here.time
  if (!repeat) {
    if (!moves) return { set: { ...set, repeat: null, next_at: null } }
    const date = patch.date ?? (here.date > today ? here.date : today)
    const first = firstMoment({ date, time, zone }, now)
    return first.problem ? first : { set: { ...set, repeat: null, ...waitsAgain(first.at) } }
  }
  const off = hasGoneOff(row, now)
  const first = firstMoment({ date: patch.date ?? (off ? null : here.date), time, repeat, zone }, now)
  if (first.problem) return first
  if (!moves && off) {
    return { set: { ...set, repeat: first.repeat, ...(row.sent_at ? { next_at: nextRunAt(first.repeat, new Date(ms(now)), zone) } : {}) } }
  }
  return { set: { ...set, repeat: first.repeat, ...waitsAgain(first.at) } }
}

/**
 * Put off. By minutes: from now once it has gone off, else from its own time
 * ("push it back an hour" at two, for one set for five, is six). tomorrow: the
 * day after today, at its own time. until: that very moment, which must be to come.
 * Only this time moves: a repeat and its time stay. So a repeating one can't be
 * brought forward past its usual time: nothing says which time was moved, and it
 * would come then as well.
 */
export function laterReminder(row, { minutes = null, tomorrow = false, until = null }, now) {
  const zone = row.timezone
  if (until != null) {
    const at = new Date(ms(until))
    if (at.getTime() <= ms(now)) return { problem: goneBy(at, zone, now) }
    if (at > farthest(now)) return { problem: TOO_FAR }
    if (row.repeat && ms(nextRunAt(row.repeat, at, zone)) <= ms(row.at)) return { problem: 'One that repeats can be put off, not brought forward: it would come at its usual time as well' }
    return { set: waitsAgain(at) }
  }
  if (tomorrow) {
    return laterReminder(row, { until: momentOf(addDays(clock(now, zone).date, 1), row.repeat?.time ?? clock(row.at, zone).time, zone) }, now)
  }
  const n = Number(minutes)
  if (!Number.isInteger(n) || n < 1 || n > LATER_MAX) return { problem: 'Put it off by 1 minute to 7 days' }
  return { set: waitsAgain(wholeMinute(Math.max(ms(row.at), ms(now)) + n * MINUTE)) }
}

/** Ticked off: a repeating one waits for its next time, after now and after the one ticked. */
export function doneReminder(row, now) {
  if (!row.repeat) return { set: { done_at: new Date(ms(now)) } }
  return { set: waitsAgain(nextRunAt(row.repeat, new Date(Math.max(ms(row.at), ms(now))), row.timezone)) }
}

/**
 * The minute job: what changes when a reminder goes off at `now`, or null when
 * it doesn't. After an outage a repeating one goes off once, for its latest
 * moment. late: too long ago to send a notice about (it still shows).
 */
export function goOff(row, now) {
  if (!isLive(row)) return null
  const t = ms(now)
  const first = !row.sent_at && ms(row.at) <= t
  const again = !!row.next_at && ms(row.next_at) <= t
  if (!first && !again) return null
  let at = new Date(ms(again ? row.next_at : row.at)), next = null
  if (row.repeat) {
    next = nextRunAt(row.repeat, at, row.timezone)
    while (next && next.getTime() <= t) { at = next; next = nextRunAt(row.repeat, at, row.timezone) }
  }
  return { set: { at, next_at: next, sent_at: new Date(t) }, late: t - at.getTime() > LATE_HOURS * 3_600_000 }
}

/* -------------------------------------------------------------- the night */

/** Whether a time of day is in the night (22:00 to 06:00): said before one is set for it. */
export const isNight = time => time >= '22:00' || time < '06:00'
