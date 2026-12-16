// The service clock and the dates (docs/SIMULATOR.md D4, D-a). The server
// runs at real speed, on the real clock or on a stack's faked one (one fixed
// offset for every process: stack.sh); only the simulator's side runs fast: a
// service of N minutes is played in `realMinutes` real minutes, and every
// dwell is divided by the speed. Also the clock checks: the offset written as
// libfaketime reads it, each API's skew from its Date header, a scenario's
// `clock`, and the dates K1 compares.

import { setTimeout as sleep } from 'node:timers/promises'
import { localDateTime, addDays } from '../../shared/localInfo.js'

/** 'HH:MM' to minutes after midnight. */
export function toMins(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm))
  if (!m) throw new Error('Not a time: ' + hhmm)
  return Number(m[1]) * 60 + Number(m[2])
}

/** Minutes after midnight to 'HH:MM'. */
export function fromMins(mins) {
  const m = Math.max(0, Math.round(mins))
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
}

/** A service minute rounded down to the slot interval. */
export function slotFloor(mins, interval) {
  return Math.floor(mins / interval) * interval
}

/**
 * The service clock. opens and closes are 'HH:MM'; the service runs from
 * `start` (real ms) at `speed` service minutes per real minute.
 */
export function makeServiceClock({ opens, closes, realMinutes, start = Date.now() }) {
  const opensMin = toMins(opens)
  const closesMin = toMins(closes)
  const span = closesMin - opensMin
  if (!(span > 0)) throw new Error('The service must close after it opens')
  if (!(realMinutes > 0)) throw new Error('Real minutes must be more than 0')
  const speed = span / realMinutes
  const clock = {
    opensMin, closesMin, speed, start,
    /** The real moment (ms) a service minute falls on. */
    realAt: mins => start + ((mins - opensMin) * 60000) / speed,
    /** The service minute at a real moment (ms). */
    minuteAt: ms => opensMin + ((ms - start) * speed) / 60000,
    now: () => clock.minuteAt(Date.now()),
    /** Real milliseconds for a span of service minutes. */
    realMs: mins => (mins * 60000) / speed,
    /**
     * Wait until the service clock reaches a minute. Returns how late the
     * wait ended, in real ms (0 when on time): a late start when the runner
     * is busy (S4, 9.5 story 5).
     */
    until: async mins => {
      const at = clock.realAt(mins)
      const wait = at - Date.now()
      if (wait > 0) await sleep(wait)
      return Math.max(0, Date.now() - at)
    },
    /** Wait a span of service minutes. */
    pause: async mins => {
      const wait = clock.realMs(mins)
      if (wait > 0) await sleep(wait)
    },
  }
  return clock
}

/** A date's ISO weekday, 1 = Monday. */
export function weekdayOf(dateStr) {
  return ((new Date(dateStr + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1
}

/** The first open day after a date (openDays are ISO weekdays). */
export function nextOpenDay(dateStr, openDays = [1, 2, 3, 4, 5, 6, 7]) {
  for (let i = 1; i <= 7; i++) {
    const d = addDays(dateStr, i)
    if (openDays.includes(weekdayOf(d))) return d
  }
  throw new Error('The venue is never open')
}

/**
 * The service date: the venue's next open day after today on its own clock
 * (bookings follow the server's clock, so guests book ahead: D4). With
 * sameDay (a scenario with a `clock`, on a stack whose clock is that day:
 * 9.3), today, so bookings and sales share one date. openDays are ISO
 * weekdays, 1 = Monday.
 */
export function serviceDate(now, tz, openDays = [1, 2, 3, 4, 5, 6, 7], { sameDay = false } = {}) {
  const today = localDateTime(now, tz).date
  if (sameDay) {
    if (!openDays.includes(weekdayOf(today))) throw new Error('The venue is not open today (' + today + ')')
    return today
  }
  return nextOpenDay(today, openDays)
}

/**
 * FAKETIME for a fixed relative offset from now to a target moment (D-a rule
 * 1): whole seconds, written +<n>s when n is 0 or more and -<n>s when it is
 * negative. libfaketime ignores +-<n>s without a word, so the sign is never
 * doubled. stack.sh calls this, so the arithmetic has one home.
 */
export function fakeTimeOffset(targetMs, nowMs) {
  if (!Number.isFinite(targetMs) || !Number.isFinite(nowMs)) throw new Error('A target and a now, in ms')
  const n = Math.round((targetMs - nowMs) / 1000)
  return (n >= 0 ? '+' : '') + n + 's'
}

/** The seconds in a FAKETIME offset ('+3600s', '-3600s'), or null when it is not one. */
export function offsetSeconds(text) {
  const m = /^([+-]?)(\d+)s$/.exec(String(text ?? ''))
  if (!m) return null
  return (m[1] === '-' ? -1 : 1) * Number(m[2])
}

/**
 * How far a server's clock is from the runner's, in ms: its Date header (whole
 * seconds, cut down, so half a second is added back) against the runner's
 * moment half way through the call. Null when the answer had no Date.
 */
export function skewMs(dateMs, midMs) {
  if (dateMs == null || !Number.isFinite(dateMs) || !Number.isFinite(midMs)) return null
  return Math.round(dateMs + 500 - midMs)
}

/** The bases whose clock is more than limitMs from the runner's, as sentences (K1, D-a rule 2). */
export function clockProblems(readings, limitMs = 5000) {
  const out = []
  for (const r of readings) {
    if (r.skew_ms == null) out.push(`${r.base} sent no Date header`)
    else if (Math.abs(r.skew_ms) > limitMs) {
      out.push(`${r.base} reads ${new Date(r.at + r.skew_ms).toISOString()}, the runner ${new Date(r.at).toISOString()}: ${(r.skew_ms / 1000).toFixed(1)} s apart (at most ${limitMs / 1000} s)`)
    }
  }
  return out
}

/** What is wrong with a scenario's `clock` ({weekday, before}) as a sentence, or null. */
export function clockShapeProblem(clock) {
  if (clock === undefined) return null
  if (!clock || typeof clock !== 'object' || Array.isArray(clock)) return 'clock is an object'
  if (!Number.isInteger(clock.weekday) || clock.weekday < 1 || clock.weekday > 7) return 'clock.weekday is 1 (Monday) to 7 (Sunday)'
  if (clock.before !== undefined && !/^\d{2}:\d{2}$/.test(String(clock.before))) return 'clock.before as HH:MM'
  return null
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
/** When the trading day turns at the venue (the till's default). */
export const DAY_STARTS_AT = '04:00'

/**
 * A scenario with a `clock` needs the server's venue-local now on that
 * weekday, after the trading day turns (before it, sales land on the day
 * before, so bookings and sales could not share a date) and before that
 * time (9.3, the runner), else the run cannot start. Returns the sentence
 * for the exit 2, or null.
 */
export function scenarioClockProblem(clock, serverNow, tz, dayStartsAt = DAY_STARTS_AT) {
  if (!clock) return null
  const local = localDateTime(serverNow, tz)
  const day = DAYS[clock.weekday - 1]
  if (local.weekday !== clock.weekday) {
    return `The scenario runs on a ${day} and the server's clock reads ${DAYS[local.weekday - 1]} ${local.date} ${local.time} at the venue: start a stack on that day (stack.sh start <name> --at '${day.toLowerCase()} 16:30') and run with stack.sh run`
  }
  if (toMins(local.time) < toMins(dayStartsAt)) {
    return `The scenario runs on a ${day} and the server's clock reads ${local.time} at the venue, before the trading day turns at ${dayStartsAt}: its sales would land on the day before. Start a stack later that day (stack.sh start <name> --at '${day.toLowerCase()} 16:30')`
  }
  if (clock.before && toMins(local.time) >= toMins(clock.before)) {
    return `The scenario starts before ${clock.before} and the server's clock reads ${local.time} at the venue: start a fresh stack (its clock runs on at real speed)`
  }
  return null
}

/**
 * Guests see only slots after now (migration 346), so on a same-day service
 * the booking phase must end before the first slot. A warning when it ended
 * at or after the opening, or null.
 */
export function bookingPhaseWarning(now, tz, date, opens) {
  const local = localDateTime(now, tz)
  if (local.date < date) return null
  if (local.date > date || toMins(local.time) >= toMins(opens)) {
    return `The booking phase ended at ${local.date} ${local.time}, not before the first slot at ${date} ${opens}: guests could not see the slots already gone.`
  }
  return null
}

/**
 * A warning when the run starts before the trading day turns (04:00 venue
 * time by default): its sales then land on yesterday's trading day. The day
 * itself is always read from the server; K1 then allows the day before
 * (checkK1, early_hours).
 */
export function tradingDayWarning(now, tz, dayStartsAt = DAY_STARTS_AT) {
  const local = localDateTime(now, tz)
  if (toMins(local.time) < toMins(dayStartsAt)) {
    return `It is ${local.time} at the venue, before the trading day turns at ${dayStartsAt}: sales land on ${addDays(local.date, -1)}'s trading day.`
  }
  return null
}

export { sleep }
