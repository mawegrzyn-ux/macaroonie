// A person's own reminders (shared/reminders.js, migration 453): when one is
// due, and what the minute job, Done, Later, a change and its clocks do, worked
// through by hand. 2027: 4 January is a Monday; the clocks change on 28 March and
// 31 October in London.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  WORDS_MAX, cleanWords, wordsProblem, clock, dayWords, momentText, shortMoment, dueText, placeOf, firstMoment, changeReminder, laterReminder,
  doneReminder, goOff, hasGoneOff, isNight, wholeMinute, momentOf,
} from '../reminders.js'

const L = 'Europe/London'
const t = (day, time, zone = L) => momentOf(day, time, zone)
const at = (d, zone = L) => { const c = clock(d, zone); return c.date + ' ' + c.time }
const DAILY = { every: 'day', time: '17:00' }
const MONDAYS = { every: 'week', days: [1], time: '09:00' }
const row = (o = {}) => ({ words: 'Ring the gas man', at: t('2027-01-05', '17:00'), timezone: L, repeat: null, next_at: null, sent_at: null, reached: null, done_at: null, removed_at: null, ...o })
const after = (r, out) => { assert.ok(out && !out.problem, out?.problem); return { ...r, ...out.set } }
// What the table's check holds every row to.
const sound = r => assert.ok(r.next_at == null || (r.repeat && r.sent_at), 'next_at only while it repeats and has gone off')

test('words: one line, trimmed, 200 letters at most', () => {
  assert.equal(cleanWords('  Ring\n the\tgas   man '), 'Ring the gas man')
  assert.match(wordsProblem(' \n '), /Say what/)
  assert.match(wordsProblem('x'.repeat(WORDS_MAX + 1)), /under 200/)
  assert.equal(wordsProblem('x'.repeat(WORDS_MAX)), null)
})

test('the first moment: a day and time to come, a repeat from now or from a day on', () => {
  const now = t('2027-01-05', '14:00')
  assert.equal(at(firstMoment({ date: '2027-01-05', time: '17:00', zone: L }, now).at), '2027-01-05 17:00')
  assert.match(firstMoment({ date: '2027-01-05', time: '13:59', zone: L }, now).problem, /Today at 13:59 has gone by: it is 14:00 now/)
  assert.match(firstMoment({ date: '2027-01-05', time: '14:00', zone: L }, now).problem, /gone by/, 'this very minute has gone')
  assert.match(firstMoment({ date: '2027-02-30', time: '17:00', zone: L }, now).problem, /no such day/)
  assert.match(firstMoment({ date: '2027-01-06', zone: L }, now).problem, /Give a time/, 'never 08:00 by itself')
  assert.match(firstMoment({ date: '2030-01-06', time: '17:00', zone: L }, now).problem, /2 years/)
  assert.match(firstMoment({ time: '17:00', zone: L }, now).problem, /Pick a day/)
  assert.equal(at(firstMoment({ time: '17:00', repeat: { every: 'day' }, zone: L }, now).at), '2027-01-05 17:00')
  assert.equal(at(firstMoment({ time: '09:00', repeat: { every: 'day' }, zone: L }, now).at), '2027-01-06 09:00')
  assert.equal(at(firstMoment({ date: '2027-02-01', time: '09:00', repeat: { every: 'week', days: [1] }, zone: L }, now).at), '2027-02-01 09:00', 'the day it starts from counts')
  assert.equal(at(firstMoment({ date: '2027-02-02', time: '09:00', repeat: { every: 'week', days: [1] }, zone: L }, now).at), '2027-02-08 09:00')
  assert.equal(at(firstMoment({ date: '2027-01-07', time: '00:00', repeat: { every: 'day' }, zone: L }, now).at), '2027-01-07 00:00', 'midnight on its first day isn\'t skipped')
  assert.deepEqual(firstMoment({ time: '09:00', repeat: { every: 'week', days: [1], time: '08:00' }, zone: L }, now).repeat, MONDAYS, 'its time is the one given')
  assert.match(firstMoment({ time: '09:00', repeat: { every: 'week', days: [] }, zone: L }, now).problem, /at least one day/)
})

test('the minute job: a plain one goes off once; a repeating one left alone is replaced by its next', () => {
  const r = row()
  assert.equal(goOff(r, t('2027-01-05', '16:59')), null)
  const off = after(r, goOff(r, t('2027-01-05', '17:00')))
  assert.equal(off.next_at, null)
  assert.equal(goOff(off, t('2027-01-09', '17:00')), null, 'only once')
  const d = row({ repeat: DAILY })
  const tue = after(d, goOff(d, t('2027-01-05', '17:00')))
  assert.equal(at(tue.next_at), '2027-01-06 17:00')
  assert.equal(goOff(tue, t('2027-01-06', '16:59')), null)
  const wed = after(tue, goOff(tue, t('2027-01-06', '17:00')))
  assert.equal(at(wed.at), '2027-01-06 17:00')
  assert.equal(at(wed.next_at), '2027-01-07 17:00')
  assert.equal(goOff({ ...tue, done_at: new Date() }, t('2027-01-06', '17:00')), null)
  assert.equal(goOff({ ...tue, removed_at: new Date() }, t('2027-01-06', '17:00')), null, 'a deleted one never comes back')
})

test('after an outage: once, for its latest moment; over six hours late it is shown, not sent', () => {
  const r = row({ repeat: DAILY, at: t('2027-01-04', '17:00'), sent_at: t('2027-01-04', '17:00'), next_at: t('2027-01-05', '17:00') })
  const out = goOff(r, t('2027-01-06', '18:00'))
  assert.equal(at(out.set.at), '2027-01-06 17:00', 'Wednesday\'s, an hour late, not Tuesday\'s')
  assert.equal(at(out.set.next_at), '2027-01-07 17:00')
  assert.equal(out.late, false)
  assert.equal(goOff(row(), t('2027-01-05', '23:00')).late, false)
  assert.equal(goOff(row(), t('2027-01-05', '23:01')).late, true)
})

test('Done: a plain one is over; a repeating one waits for its next time, after now and after itself', () => {
  assert.ok(doneReminder(row(), t('2027-01-05', '16:00')).set.done_at, 'early too')
  const off = row({ repeat: DAILY, sent_at: t('2027-01-05', '17:00'), next_at: t('2027-01-06', '17:00') })
  const done = after(off, doneReminder(off, t('2027-01-05', '17:05')))
  assert.equal(at(done.at), '2027-01-06 17:00'); assert.equal(done.sent_at, null); sound(done)
  const late = after(off, doneReminder(off, t('2027-01-07', '09:00')))
  assert.equal(at(late.at), '2027-01-07 17:00')
  const early = row({ repeat: DAILY })
  assert.equal(at(after(early, doneReminder(early, t('2027-01-05', '15:00'))).at), '2027-01-06 17:00', 'done early is done for today')
})

test('Later: from now once it has gone off, from its own time before; a repeat keeps its own', () => {
  const off = row({ repeat: DAILY, sent_at: t('2027-01-05', '17:00'), next_at: t('2027-01-06', '17:00') })
  const now = t('2027-01-05', '17:20')
  const hour = after(off, laterReminder(off, { minutes: 60 }, now))
  assert.equal(at(hour.at), '2027-01-05 18:20'); assert.deepEqual(hour.repeat, DAILY); sound(hour)
  // Put off on the next day, past the moment it would have been replaced: what was asked for wins.
  const wed = after(off, laterReminder(off, { minutes: 60 }, t('2027-01-06', '16:30')))
  assert.equal(goOff(wed, t('2027-01-06', '17:00')), null)
  assert.equal(at(goOff(wed, t('2027-01-06', '17:30')).set.at), '2027-01-06 17:30')
  const coming = row()
  assert.equal(at(after(coming, laterReminder(coming, { minutes: 60 }, t('2027-01-05', '14:00'))).at), '2027-01-05 18:00', 'push it back an hour, said at two')
  assert.equal(at(after(off, laterReminder(off, { tomorrow: true }, now)).at), '2027-01-06 17:00')
  assert.equal(at(after(off, laterReminder(off, { tomorrow: true }, t('2027-01-06', '09:00'))).at), '2027-01-07 17:00', 'tomorrow is the day after today, not after it went off')
  const mon = row({ at: t('2027-01-04', '09:00'), repeat: MONDAYS, sent_at: t('2027-01-04', '09:00'), next_at: t('2027-01-11', '09:00') })
  assert.equal(at(after(mon, laterReminder(mon, { tomorrow: true }, t('2027-01-04', '09:20'))).at), '2027-01-05 09:00', 'a Monday one tomorrow is Tuesday, not next Monday')
  const sat = row({ at: t('2027-10-30', '17:00'), sent_at: t('2027-10-30', '17:00') })
  assert.equal(at(after(sat, laterReminder(sat, { tomorrow: true }, t('2027-10-30', '17:05'))).at), '2027-10-31 17:00', 'over the clock change too')
  assert.equal(at(after(off, laterReminder(off, { minutes: 10 }, new Date(now.getTime() + 20_000))).at), '2027-01-05 17:31', 'never a minute short')
  assert.match(laterReminder(off, { minutes: 0 }, now).problem, /1 minute to 7 days/)
  const wait8 = row({ at: t('2027-01-08', '17:00') })
  const until = after(mon, laterReminder(mon, { until: t('2027-01-07', '11:00').toISOString() }, t('2027-01-04', '09:20')))
  assert.equal(at(until.at), '2027-01-07 11:00', 'this week\'s on Thursday'); assert.deepEqual(until.repeat, MONDAYS); sound(until)
  assert.match(laterReminder(off, { until: t('2027-01-05', '17:10') }, now).problem, /Today at 17:10 has gone by/)
  assert.match(laterReminder(off, { until: t('2029-02-05', '17:10') }, now).problem, /2 years/)
  // Brought forward, it would come at its usual time as well: nothing says which time was moved.
  const friday = row({ at: t('2027-01-08', '09:00'), repeat: { every: 'week', days: [5], time: '09:00' } })
  assert.match(laterReminder(friday, { until: t('2027-01-07', '09:00') }, now).problem, /not brought forward/)
  assert.match(laterReminder(row({ repeat: DAILY }), { until: t('2027-01-05', '15:00') }, t('2027-01-05', '14:00')).problem, /not brought forward/)
  const moved = after(friday, laterReminder(friday, { until: t('2027-01-09', '10:00') }, now))
  assert.equal(at(after(moved, laterReminder(moved, { until: t('2027-01-08', '18:00') }, now)).at), '2027-01-08 18:00', 'one put off to Saturday may come on the Friday evening')
  assert.equal(at(after(wait8, laterReminder(wait8, { tomorrow: true }, now)).at), '2027-01-06 17:00', 'tomorrow is tomorrow, also for one set for Friday')
})

test('a change: words alone move nothing; a time keeps the day; a repeat keeps its start', () => {
  const now = t('2027-01-05', '17:10')
  const off = row({ sent_at: t('2027-01-05', '17:00') })
  assert.deepEqual(changeReminder(off, { words: 'Ring the  plumber' }, now), { set: { words: 'Ring the plumber' } })
  assert.equal(at(after(off, changeReminder(off, { time: '18:00' }, now)).at), '2027-01-05 18:00')
  assert.equal(at(after(off, changeReminder(off, { time: '10:00' }, t('2027-01-06', '09:00'))).at), '2027-01-06 10:00', '"make it ten" the next morning is today')
  assert.match(changeReminder(off, { time: '16:00' }, now).problem, /gone by/)
  const wait = row({ at: t('2027-01-08', '17:00') })
  assert.equal(at(after(wait, changeReminder(wait, { time: '09:00' }, now)).at), '2027-01-08 09:00')
  const d = row({ repeat: DAILY, at: t('2027-01-05', '18:20') })   // put off an hour and twenty
  assert.equal(at(after(d, changeReminder(d, { date: '2027-01-07' }, now)).at), '2027-01-07 17:00', 'a repeating one\'s own time, not the one it was put off to')
  const feb = row({ at: t('2027-02-01', '09:00'), repeat: MONDAYS })
  const ten = after(feb, changeReminder(feb, { time: '10:00' }, now))
  assert.equal(at(ten.at), '2027-02-01 10:00', 'its start stays'); assert.equal(ten.repeat.time, '10:00')
})

test('a repeat given, changed and stopped, waiting or gone off', () => {
  const now = t('2027-01-05', '18:00')
  const once = row({ sent_at: t('2027-01-05', '17:00') })
  const daily = after(once, changeReminder(once, { repeat: { every: 'day' } }, now))
  assert.equal(at(daily.at), '2027-01-05 17:00', 'still due'); assert.equal(at(daily.next_at), '2027-01-06 17:00', 'and it comes again'); assert.deepEqual(daily.repeat, DAILY); sound(daily)
  const mondays = after(daily, changeReminder(daily, { repeat: { every: 'week', days: [1] } }, now))
  assert.equal(at(mondays.next_at), '2027-01-11 17:00', 'not on Wednesday any more')
  const stopped = after(daily, changeReminder(daily, { repeat: null }, now))
  assert.equal(stopped.next_at, null); assert.equal(stopped.repeat, null); assert.ok(stopped.sent_at, 'this one is still due'); sound(stopped)
  const waiting = row({ repeat: MONDAYS, at: t('2027-01-11', '09:00') })
  const lastOne = after(waiting, changeReminder(waiting, { repeat: null }, now))
  assert.equal(at(lastOne.at), '2027-01-11 09:00', 'once more'); sound(lastOne)
  const unswept = row({ repeat: null, at: t('2027-01-05', '17:59') })   // its moment came a few seconds ago
  const r = after(unswept, changeReminder(unswept, { repeat: { every: 'day' } }, now)); sound(r)
  assert.equal(at(goOff(r, now).set.next_at), '2027-01-06 17:59')
})

test('months: the 31st falls back to the last day and comes back', () => {
  let r = row({ at: t('2027-01-31', '09:00'), repeat: { every: 'month', on: { day: 31 }, time: '09:00' } })
  const seen = []
  for (let i = 0; i < 4; i++) { seen.push(at(r.at).slice(0, 10)); r = after(r, doneReminder(r, r.at)) }
  assert.deepEqual(seen, ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
})

test('its words: the day said as people say it, on its own clock', () => {
  const now = t('2027-01-05', '17:30')
  assert.equal(dayWords('2027-01-06', '2027-01-05'), 'tomorrow')
  assert.equal(shortMoment(t('2027-01-08', '09:00'), L, now), 'Fri 8 Jan at 09:00')
  assert.equal(shortMoment(t('2028-01-07', '09:00'), L, now), 'Fri 7 Jan 2028 at 09:00')
  assert.equal(momentText(t('2027-01-08', '09:00'), L), 'Friday 8 January 2027 at 09:00')
  assert.equal(dueText(t('2027-01-05', '17:00'), L, now), 'Due 17:00')
  assert.equal(dueText(t('2027-01-04', '17:00'), L, now), 'Due yesterday, 17:00')
  assert.equal(momentText(t('2027-01-08', '17:00', 'Asia/Dubai'), 'Asia/Dubai'), 'Friday 8 January 2027 at 17:00')
  assert.equal(placeOf('America/New_York'), 'New York')
  assert.equal(hasGoneOff(row(), now), true, 'due by the clock, before the job has got to it')
  assert.deepEqual(['21:59', '22:00', '05:59', '06:00'].map(isNight), [false, true, true, false])
  assert.equal(wholeMinute('2027-01-05T17:00:00.000Z').toISOString(), '2027-01-05T17:00:00.000Z')
})
