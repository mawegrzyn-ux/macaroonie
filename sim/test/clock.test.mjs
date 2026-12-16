// The clock's arithmetic and checks (docs/SIMULATOR.md D-a, 9.3, 9.7): the
// FAKETIME offset stack.sh writes, each base's skew from its Date header, the
// same-day service date a scenario `clock` asks for, and the sentences the run
// stops on. None of it needs a stack.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  bookingPhaseWarning, clockProblems, clockShapeProblem, fakeTimeOffset, nextOpenDay,
  offsetSeconds, scenarioClockProblem, serviceDate, skewMs, weekdayOf,
} from '../lib/clock.mjs'
import { loadScenario, scenarioProblems } from '../lib/scenario.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const small = loadScenario(path.join(here, '..', 'scenarios', 's1-small.json'))
const LONDON = 'Europe/London'
const at = iso => new Date(iso)

test('the offset is whole seconds with one sign, never +-', () => {
  const now = Date.parse('2026-12-16T10:15:44Z')
  assert.equal(fakeTimeOffset(now + 3600000, now), '+3600s')
  assert.equal(fakeTimeOffset(now - 3600000, now), '-3600s')
  assert.equal(fakeTimeOffset(now, now), '+0s')
  assert.equal(fakeTimeOffset(now + 1499, now), '+1s', 'rounded to the nearest second')
  assert.equal(fakeTimeOffset(now - 1501, now), '-2s')
  // Friday 18 December 2026 16:30 in London (GMT) from Wednesday 10:15:44.
  const friday = Date.parse('2026-12-18T16:30:00Z')
  assert.equal(fakeTimeOffset(friday, now), '+195256s')
  for (const ms of [-86400000 * 3, -1, -999, 0, 1, 86400000 * 3]) {
    const text = fakeTimeOffset(now + ms, now)
    assert.match(text, /^(\+\d+|-\d+)s$/, text)
    assert.ok(!text.includes('+-'), text)
    assert.equal(offsetSeconds(text), Math.round(ms / 1000) || 0, text)
  }
  assert.throws(() => fakeTimeOffset(NaN, now), /A target and a now/)
  assert.throws(() => fakeTimeOffset(now, undefined), /A target and a now/)
})

test('offsetSeconds reads only what libfaketime reads as an offset', () => {
  assert.equal(offsetSeconds('+3600s'), 3600)
  assert.equal(offsetSeconds('-3600s'), -3600)
  assert.equal(offsetSeconds('3600s'), 3600)
  for (const bad of ['+-3600s', '-+3600s', '+3600', '@2026-12-18 16:30:00', '+1d', '', null, undefined]) {
    assert.equal(offsetSeconds(bad), null, String(bad))
  }
})

test('a skew is the Date header plus half a second against the runner\'s mid-call moment', () => {
  const mid = Date.parse('2026-12-18T16:30:10.700Z')
  // The header cuts 16:30:10.9 down to 16:30:10; with 500 ms added back it is 200 ms off, not 700.
  assert.equal(skewMs(Date.parse('2026-12-18T16:30:10Z'), mid), -200)
  assert.equal(skewMs(Date.parse('2026-12-18T16:30:16Z'), mid), 5800)
  assert.equal(skewMs(null, mid), null)
  assert.equal(skewMs(undefined, mid), null)
  assert.equal(skewMs(NaN, mid), null)
})

test('clockProblems names each base more than 5 s off, or with no Date', () => {
  const t = Date.parse('2026-12-16T10:27:26Z')
  assert.deepEqual(clockProblems([
    { base: 'http://127.0.0.1:3111', skew_ms: -25, at: t },
    { base: 'http://127.0.0.1:3112', skew_ms: 5000, at: t },
    { base: 'http://127.0.0.1:3113', skew_ms: -4999, at: t },
  ]), [])
  const out = clockProblems([
    { base: 'http://127.0.0.1:3111', skew_ms: 194576700, at: t },
    { base: 'http://127.0.0.1:3112', skew_ms: -5001, at: t },
    { base: 'http://127.0.0.1:3113', skew_ms: null, at: t },
  ])
  assert.equal(out.length, 3)
  assert.match(out[0], /^http:\/\/127\.0\.0\.1:3111 reads 2026-12-18T/)
  assert.match(out[0], /194576\.7 s apart \(at most 5 s\)/)
  assert.match(out[1], /3112 .* -5\.0 s apart/)
  assert.equal(out[2], 'http://127.0.0.1:3113 sent no Date header')
  assert.equal(clockProblems([{ base: 'b', skew_ms: 1500, at: t }], 1000).length, 1, 'the limit can be narrowed')
})

test('weekdays and the next open day', () => {
  assert.equal(weekdayOf('2026-12-14'), 1)
  assert.equal(weekdayOf('2026-12-18'), 5)
  assert.equal(weekdayOf('2026-12-20'), 7)
  assert.equal(nextOpenDay('2026-12-16'), '2026-12-17')
  assert.equal(nextOpenDay('2026-12-18', [1, 2, 3, 4, 5]), '2026-12-21', 'Friday to Monday when closed at the weekend')
  assert.equal(nextOpenDay('2026-12-31', [5]), '2027-01-01')
  assert.equal(nextOpenDay('2026-12-18', [5]), '2026-12-25', 'a week on when open only on that weekday')
  assert.throws(() => nextOpenDay('2026-12-18', []), /never open/)
})

test('the service date: next open day by default, today with sameDay', () => {
  const friday = at('2026-12-18T16:30:00Z')
  assert.equal(serviceDate(friday, LONDON), '2026-12-19')
  assert.equal(serviceDate(friday, LONDON, [1, 2, 3, 4, 5]), '2026-12-21')
  assert.equal(serviceDate(friday, LONDON, undefined, { sameDay: true }), '2026-12-18')
  assert.throws(() => serviceDate(friday, LONDON, [1, 2, 3, 4], { sameDay: true }), /not open today \(2026-12-18\)/)
  // The venue's own date: 23:30 UTC on 30 June is 1 July in London (BST).
  assert.equal(serviceDate(at('2026-06-30T23:30:00Z'), LONDON, undefined, { sameDay: true }), '2026-07-01')
})

test('a scenario clock: its shape', () => {
  assert.equal(clockShapeProblem(undefined), null)
  assert.equal(clockShapeProblem({ weekday: 5 }), null)
  assert.equal(clockShapeProblem({ weekday: 5, before: '17:15' }), null)
  for (const bad of [null, 'friday', [5], { weekday: 0 }, { weekday: 8 }, { weekday: '5' }, { weekday: 5.5 }, { weekday: 5, before: '5pm' }, { weekday: 5, before: '9:30' }]) {
    assert.ok(clockShapeProblem(bad), JSON.stringify(bad))
  }
  assert.deepEqual(scenarioProblems(small), [], 'S1\'s scenario has no clock and stays valid')
  assert.deepEqual(scenarioProblems({ ...small, clock: { weekday: 5, before: '17:15' } }), [])
  assert.deepEqual(scenarioProblems({ ...small, clock: { weekday: 9 } }), ['clock.weekday is 1 (Monday) to 7 (Sunday)'])
})

test('a scenario clock: the server must read that weekday, before the time asked', () => {
  const clock = { weekday: 5, before: '17:15' }
  assert.equal(scenarioClockProblem(null, at('2026-12-16T10:30:00Z'), LONDON), null, 'no clock, no check')
  assert.equal(scenarioClockProblem(clock, at('2026-12-18T16:30:00Z'), LONDON), null)
  assert.equal(scenarioClockProblem({ weekday: 5 }, at('2026-12-18T22:00:00Z'), LONDON), null, 'no before, any time that day')
  const wednesday = scenarioClockProblem(clock, at('2026-12-16T10:34:00Z'), LONDON)
  assert.match(wednesday, /runs on a Friday and the server's clock reads Wednesday 2026-12-16 10:34/)
  assert.match(wednesday, /stack\.sh start <name> --at 'friday 16:30'/)
  const late = scenarioClockProblem(clock, at('2026-12-18T17:15:00Z'), LONDON)
  assert.match(late, /starts before 17:15 and the server's clock reads 17:15/)
  // The weekday is the venue's: 20:00 UTC on Thursday 17 December is Friday 05:00 in Tokyo.
  assert.equal(scenarioClockProblem({ weekday: 5 }, at('2026-12-17T20:00:00Z'), 'Asia/Tokyo'), null)
  // Before the trading day turns (04:00 at the venue) the sales would land on
  // Thursday's day: refused (the review's K1 case). 23:30 UTC on Thursday 30
  // July is Friday 00:30 in London.
  const early = scenarioClockProblem({ weekday: 5 }, at('2026-07-30T23:30:00Z'), LONDON)
  assert.match(early, /reads 00:30 at the venue, before the trading day turns at 04:00/)
  assert.match(early, /--at 'friday 16:30'/)
  assert.match(scenarioClockProblem(clock, at('2026-12-18T02:00:00Z'), LONDON), /before the trading day turns/)
  assert.equal(scenarioClockProblem(clock, at('2026-12-18T04:00:00Z'), LONDON), null, 'from 04:00')
})

test('the booking phase on a same-day service must end before the first slot', () => {
  assert.equal(bookingPhaseWarning(at('2026-12-18T16:45:00Z'), LONDON, '2026-12-18', '17:00'), null)
  assert.equal(bookingPhaseWarning(at('2026-12-16T10:45:00Z'), LONDON, '2026-12-17', '17:00'), null, 'a day ahead is always in time')
  assert.match(bookingPhaseWarning(at('2026-12-18T17:00:00Z'), LONDON, '2026-12-18', '17:00'), /ended at 2026-12-18 17:00, not before the first slot at 2026-12-18 17:00/)
  assert.match(bookingPhaseWarning(at('2026-12-19T00:10:00Z'), LONDON, '2026-12-18', '17:00'), /ended at 2026-12-19 00:10/)
})
