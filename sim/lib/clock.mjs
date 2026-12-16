// The service clock and the dates (docs/SIMULATOR.md D4). The server's clock
// is real; only the simulator's side runs fast: a service of N minutes is
// played in `realMinutes` real minutes, and every dwell is divided by the speed.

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
    /** Wait until the service clock reaches a minute. */
    until: async mins => {
      const wait = clock.realAt(mins) - Date.now()
      if (wait > 0) await sleep(wait)
    },
    /** Wait a span of service minutes. */
    pause: async mins => {
      const wait = clock.realMs(mins)
      if (wait > 0) await sleep(wait)
    },
  }
  return clock
}

/**
 * The service date: the venue's next open day after today on its own clock
 * (bookings follow the real clock, so guests book ahead: D4). openDays are
 * ISO weekdays, 1 = Monday.
 */
export function serviceDate(now, tz, openDays = [1, 2, 3, 4, 5, 6, 7]) {
  const today = localDateTime(now, tz).date
  for (let i = 1; i <= 7; i++) {
    const d = addDays(today, i)
    const wd = ((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1
    if (openDays.includes(wd)) return d
  }
  throw new Error('The venue is never open')
}

/**
 * A warning when the run starts before the trading day turns (04:00 venue
 * time by default): its sales then land on yesterday's trading day. The day
 * itself is always read from the server.
 */
export function tradingDayWarning(now, tz, dayStartsAt = '04:00') {
  const local = localDateTime(now, tz)
  if (toMins(local.time) < toMins(dayStartsAt)) {
    return `It is ${local.time} at the venue, before the trading day turns at ${dayStartsAt}: sales land on ${addDays(local.date, -1)}'s trading day.`
  }
  return null
}

export { sleep }
