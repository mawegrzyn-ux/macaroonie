// The office's Health and safety pages, redrawn (Counter step 7). The words
// are plain modules beside the pages.
//   1  Food safety: a range, a reading, a delivery, the day (safetyWords.js)
//   2  Checklists: a list, the day, how often (checklistWords.js)
//   3  the action log (actionWords.js)
//   4  the day a page is on (hs/dayRules.js)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as safety from '../../admin/src/components/foodSafety/safetyWords.js'
import * as lists from '../../admin/src/components/checklists/checklistWords.js'
import * as actions from '../../admin/src/components/hsActionLog/actionWords.js'
import * as days from '../../admin/src/components/hs/dayRules.js'

test('1: what is safe, as a person says it', () => {
  assert.equal(safety.rangeWords('0.0', '8.0'), '0 to 8°C')
  assert.equal(safety.rangeWords('63.0', null), '63°C or hotter')
  assert.equal(safety.rangeWords(null, '-15.0'), '-15°C or colder')
  assert.equal(safety.rangeWords(null, null), '')
})

test('1: a reading is logged only once it is kept, whatever its box shows', () => {
  const say = o => safety.readingState(o).word
  assert.equal(say({ log: null, value: '0' }), 'Not logged')
  assert.equal(say({ log: { temperature_c: '4.0', is_within_range: true }, value: '4' }), 'Logged')
  assert.equal(say({ log: { temperature_c: '4.0', is_within_range: true }, value: '5' }), 'Saving')
  assert.equal(say({ log: { temperature_c: '4.0', is_within_range: true }, value: '' }), 'Still 4°C')
  assert.equal(say({ log: { temperature_c: '12.0', is_within_range: false }, value: '12' }), 'Out of range')
  assert.equal(say({ log: { temperature_c: '12.0', is_within_range: false, corrective_action: 'Moved' }, value: '12' }), 'Action noted')
  assert.equal(say({ log: null, value: '4', failed: true }), 'Not saved')
  assert.equal(say({ log: { temperature_c: '64.3', is_within_range: true }, value: '64.25' }), 'Logged', 'the record keeps one decimal')
  assert.equal(say({ log: { temperature_c: '64.3', is_within_range: true }, value: '64.2' }), 'Saving')
})

test('1: two figures are one reading when the record would keep them the same', () => {
  assert.equal(safety.sameReading('4', '4.0'), true)
  assert.equal(safety.sameReading(-18.25, '-18.3'), true)
  assert.equal(safety.sameReading(4, 4.1), false)
  for (const none of [null, undefined, '']) assert.equal(safety.sameReading(none, 0), false, 'none is never nought')
})

test('1: a check that is corrected sends only what changed, so nobody else\'s words are written over', () => {
  const kept = { core_temp_c: 60, corrective_action: null, session_id: 's1' }
  assert.equal(safety.changesSince(kept, { ...kept }), null)
  assert.deepEqual(safety.changesSince(kept, { ...kept, core_temp_c: 78 }), { core_temp_c: 78 })
  assert.deepEqual(safety.changesSince(kept, { ...kept, session_id: null }), { session_id: null })
})

test('1: the review goes past a reading somebody else has put right', () => {
  const queue = ['a', 'b', 'c'].map(key => ({ key }))
  assert.equal(safety.nextWaiting(queue, 0, new Set(['b', 'c'])), 1)
  assert.equal(safety.nextWaiting(queue, 0, new Set(['c'])), 2)
  assert.equal(safety.nextWaiting(queue, 0, new Set(['a'])), -1, 'never back to one before')
})

test('1: only what was wrong with a delivery is said, and it needs an action until one is written', () => {
  const fine = { packaging_ok: true, damage_ok: true, quality_ok: true, temp_ok: true, accepted: true }
  assert.deepEqual(safety.deliveryFaults(fine), [])
  assert.deepEqual(safety.deliveryFaults({ ...fine, temp_ok: false, accepted: false }), ['Wrong temperature', 'Rejected'])
  assert.equal(safety.deliveryNeedsAction({ ...fine, temp_ok: false }), true)
  assert.equal(safety.deliveryNeedsAction({ ...fine, temp_ok: false, corrective_action: 'Sent back' }), false)
})

test('1: the day is all clear only when something is logged, nothing is left and nothing is out', () => {
  const none = { done: 0, total: 0 }
  const day = o => safety.daySentence({ fridges: none, holding: none, cooking: none, ...o })
  assert.equal(day({}), 'Nothing is set up to check yet.')
  assert.equal(day({ fridges: { done: 0, total: 4 } }), '4 temperatures are still to take.')
  assert.equal(day({ fridges: { done: 2, total: 4 }, holding: { done: 1, total: 2 }, logged: 3 }), '3 of 6 temperatures taken.')
  assert.equal(day({ fridges: { done: 4, total: 4 }, cooking: { done: 2, total: 2 }, logged: 6 }), 'All 4 temperatures taken. All clear.')
  assert.equal(day({ fridges: { done: 4, total: 4 }, logged: 4, out: 1 }), 'All 4 temperatures taken. 1 reading is out of range and needs an action.')
  assert.equal(day({ closed: true }), 'Closed on this day, so no checks are needed.')
})

test('1: a cooking check goes into the session whose time has come', () => {
  const sessions = [{ id: 'dinner', time_of_day: '18:00:00' }, { id: 'lunch', time_of_day: '12:00:00' }]
  const at = (now, date = '2026-12-21') => safety.sessionForNow(sessions, { date, today: '2026-12-21', now })
  assert.equal(at('09:00'), 'lunch')
  assert.equal(at('12:00'), 'lunch')
  assert.equal(at('19:30'), 'dinner')
  assert.equal(at('19:30', '2026-12-20'), 'dinner')   // another day: the first in their order
})

test('2: a checklist with no tasks is never done, and the day names what is left', () => {
  const row = (name, item_count, checked_count, status) => ({ template: { name, item_count }, instance: { checked_count, status } })
  assert.equal(lists.runState(row('Open', 0, 0, 'completed')).label, 'No tasks yet')
  assert.equal(lists.runState(row('Open', 5, 2)).label, '3 left')
  assert.equal(lists.runState(row('Open', 5, 5, 'completed')).label, 'Done')
  assert.equal(lists.dueSentence([]), 'No checklists here yet.')
  assert.equal(lists.dueSentence([row('Opening', 3, 3, 'completed'), row('Closing', 4, 0), row('Toilets', 2, 1)]), '1 of 3 checklists done. Closing and Toilets are left.')
  assert.equal(lists.dueSentence([row('Opening', 3, 3, 'completed'), row('Closing', 4, 4, 'completed')]), 'All 2 done.')
  assert.equal(lists.dueSentence([{ ...row('Opening', 3, 0), not_required: true }]), 'Closed on this day: nothing needs doing.')
})

test('2: a weekly or monthly checklist with time left is no part of the day, and a late one says so', () => {
  const row = (name, due, do_by, status) => ({ template: { name, item_count: 2 }, instance: { checked_count: status ? 2 : 0, status }, due, do_by })
  const open = row('Opening', null, null, 'completed'), audit = row('Audit', 'early', '2027-01-31'), deep = row('Deep clean', 'soon', '2027-01-03')
  assert.equal(lists.runState(audit).label, 'Not started')
  assert.deepEqual([lists.runState(row('Filters', 'late', '2027-01-15')).label, lists.runState(row('Filters', 'late', '2027-01-15')).tone], ['Late', 'late'])
  assert.equal(lists.dueSentence([open, audit]), 'Done. Audit has until Sun 31 Jan.')
  assert.equal(lists.dueSentence([open, audit, deep]), 'Done. 2 more have until later.')
  assert.equal(lists.dueSentence([audit]), 'Nothing is due on this day. Audit has until Sun 31 Jan.')
  assert.equal(lists.dueSentence([open, row('Filters', 'late', '2027-01-15')]), '1 of 2 checklists done. Filters is left.')
})

test('2: how often a checklist is done', () => {
  assert.equal(lists.whenWords({ frequency: 'daily' }), 'Every day')
  assert.equal(lists.whenWords({ frequency: 'weekly', due_day_of_week: 1 }), 'Every week, by Monday')
  assert.equal(lists.whenWords({ frequency: 'weekly', due_day_of_week: null }), 'Every week, by Sunday')
  for (const last of [null, 31]) assert.equal(lists.whenWords({ frequency: 'monthly', due_day_of_month: last }), 'Every month, by the last day')
  for (const [n, says] of [[1, '1st'], [2, '2nd'], [3, '3rd'], [11, '11th'], [21, '21st'], [28, '28th']]) {
    assert.equal(lists.whenWords({ frequency: 'monthly', due_day_of_month: n }), 'Every month, by the ' + says)
  }
})

test('3: a job is late once its day has gone, not on it', () => {
  const today = '2026-12-21'
  assert.equal(actions.isLate({ due_date: '2026-12-21' }, today), false)
  assert.equal(actions.isLate({ due_date: '2026-12-20T00:00:00.000Z' }, today), true)
  assert.equal(actions.isLate({ due_date: '2026-12-20', is_completed: true }, today), false)
  assert.equal(actions.actionsSentence([], today), 'Nothing needs doing.')
  assert.equal(actions.actionsSentence([{ due_date: '2026-12-20' }, { due_date: today }, {}], today), '3 jobs to do. 1 is late. 1 is due today.')
})

test('2: the ticks on screen are the list as kept, with what was tapped here on top', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  const kept = { a: { checked: true }, b: { checked: true } }
  assert.deepEqual(lists.shownTicks(items, kept, {}), { a: true, b: true, c: false })
  assert.deepEqual(lists.shownTicks(items, kept, { b: false, c: true }), { a: true, b: false, c: true })
})

test('4: a page stays on the day the person came to it, past midnight', () => {
  const night = { picked: null, opened: '2026-12-23', today: '2026-12-24' }
  assert.equal(days.dayShown(night), '2026-12-23')
  assert.equal(days.newDayBegan(night), true)
  assert.equal(days.dayShown({ picked: null, opened: null, today: '2026-12-24' }), '2026-12-24', 'before the venue is known')
  const back = { picked: '2026-12-20', opened: '2026-12-23', today: '2026-12-24' }
  assert.equal(days.dayShown(back), '2026-12-20')
  assert.equal(days.newDayBegan(back), false, 'another day was picked on purpose')
  assert.equal(days.newDayBegan({ picked: null, opened: '2026-12-24', today: '2026-12-24' }), false)
})
