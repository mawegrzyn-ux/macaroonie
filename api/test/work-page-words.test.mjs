/**
 * What the How we work page says (admin/src/components/work/workWords.js): the
 * line under its name, the times in the list and on a process's own page, and
 * what the search and the filters let through. No database, no browser.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { atOnce, lanesOf, listSentence, partHint, startSays, stationTime, stepFacts, stepTime, takesSays, timeLine, totalSays, draftSays, draftable, pickSays } from '../../admin/src/components/work/workWords.js'
import { statusNow, workMatches as matches } from '../../shared/work/steps.js'

const known = secs => ({ secs, known: true }), atLeast = secs => ({ secs, known: false })
const work = over => ({ name: 'Crispy fish burger', category: 'Burgers', kind: 'dish', status: 'draft', problems: 0, stations: ['s1'], steps: 3, ...over })

test('the line under the name counts recipes, processes of our own and drafts', () => {
  const stations = [{ id: 's1' }]
  assert.equal(listSentence({ works: [], stations: [] }), 'Name your stations first. Then write how each dish is made, step by step.')
  assert.equal(listSentence({ works: [], stations }), 'Write how each dish is made, step by step.')
  assert.equal(listSentence({ works: [work({ status: 'none' })], stations }), 'Your recipe has no steps yet. Open it to write them.')
  assert.equal(listSentence({ works: [work({ status: 'none' }), work({ status: 'none' })], stations }), 'None of your 2 recipes has its steps yet. Open one to write them.')
  assert.equal(listSentence({ works: [work(), work({ status: 'live' }), work({ status: 'none' }), work({ kind: 'own', status: 'live' })], stations }),
    '2 of 3 recipes have their steps. 1 process of your own. 1 draft to check.')
  assert.equal(listSentence({ works: [work({ kind: 'own', status: 'live' })], stations }), '1 process of your own.')
})

test('a time nobody knows is never shown as a figure', () => {
  assert.equal(timeLine(work({ clock: known(375), hands: known(75) })), '6 min 15 sec, with 1 min 15 sec of hands')
  assert.equal(timeLine(work({ clock: atLeast(300), hands: atLeast(0) })), 'at least 5 min, hands not known')
  assert.equal(timeLine(work({ clock: atLeast(0), hands: atLeast(0) })), 'No times yet')
  assert.equal(timeLine(work({ steps: 0, clock: known(0), hands: known(0) })), '')
  assert.deepEqual(totalSays({ clock: atLeast(0), hands: atLeast(0) }), { clock: '', rest: '' })
  assert.deepEqual(totalSays({ clock: known(375), hands: known(75) }), { clock: '6 min 15 sec', rest: ", with 1 min 15 sec of somebody's hands." })
  assert.match(totalSays({ clock: atLeast(300), hands: atLeast(0) }).rest, /Nobody has said how much/)
})

test('a step shows its hands and its wait, and says which of them nobody knows', () => {
  assert.equal(stepTime({ hands_secs: 30, wait_secs: 240 }), '0:30 + 4:00 wait')
  assert.equal(stepTime({ hands_secs: 0, wait_secs: 240 }), '4:00 wait')
  assert.equal(stepTime({ hands_secs: 30, wait_secs: 0 }), '0:30')
  assert.equal(stepTime({ hands_secs: null, wait_secs: 0 }), 'no time yet')
  assert.equal(stepTime({ hands_secs: null, wait_secs: null }), 'no time yet')
  assert.equal(stepTime({ hands_secs: null, wait_secs: 300 }), '5:00 wait, hands not known')
  assert.equal(stepTime({ hands_secs: 30, wait_secs: null }), '0:30, wait not known')
  assert.equal(stepTime({ hands_secs: 0, wait_secs: null }), 'wait not known')
})

test('a station says how much of its time is hands, unless it is all of it', () => {
  assert.equal(stationTime({ secs: 330, known: true, hands: 30, hands_known: true }), '5 min 30 sec, 30 sec of it hands')
  assert.equal(stationTime({ secs: 60, known: true, hands: 60, hands_known: true }), '1 min')
  assert.equal(stationTime({ secs: 330, known: false, hands: 30, hands_known: false }), 'at least 5 min 30 sec, at least 30 sec of it hands')
  assert.equal(stationTime({ secs: 0, known: false, hands: 0, hands_known: false }), 'not known')
})

test('the clock says no start and no length as sure that is not', () => {
  assert.deepEqual([{ sure: true, start: 0 }, { sure: true, start: 270 }, { sure: false, start: 270 }, { sure: false, start: 0 }].map(startSays), ['0:00', '4:30', 'not before 4:30', 'not known'])
  assert.deepEqual([{ known: true, start: 60, end: 90 }, { known: false, start: 60, end: 90 }, { known: false, start: 60, end: 60 }].map(takesSays), ['0:30', 'at least 0:30', 'not known'])
})

test('two bars of a station at once get a lane each', () => {
  const bar = (start, end, sure = true) => ({ start, end, sure })
  const lanes = (bars, least) => lanesOf(bars, least).placed.map(x => x.lane)
  assert.deepEqual(lanes([bar(0, 300), bar(30, 300), bar(300, 360)]), [0, 1, 0])
  assert.deepEqual(lanes([bar(0, 5), bar(5, 10)], 20), [0, 1], 'one too short to read takes the room it is drawn in')
  assert.equal(lanesOf([]).lanes, 1)
  assert.equal(atOnce([bar(0, 300), bar(30, 300), bar(300, 360)]), 2)
  assert.equal(atOnce([bar(0, 60), bar(60, 120)]), 1, 'one after the other')
  assert.equal(atOnce([bar(0, 60, false), bar(0, 60, false)]), 0, 'nobody can say when these are')
})

test('a step as facts, for someone who only reads', () => {
  const step = { words: 'Fry the fillet', kind: 'cook', hands_secs: 0, wait_secs: 300, takes: ['i:1', 'i:2'] }
  assert.deepEqual(Object.fromEntries(stepFacts(step, { station: 'Fry', names: { 'i:1': 'Fish fillet' } })), {
    'What happens': 'Fry the fillet', Station: 'Fry', 'Kind of work': 'Cook', "Somebody's hands": 'None', 'Waiting, nobody needed': '5 min', 'What goes in': 'Fish fillet, Something deleted since' })
  assert.equal(Object.fromEntries(stepFacts({ ...step, hands_secs: null, takes: [] }, { names: {} }))["Somebody's hands"], 'Not known')
})

test('a part says what it is made beside, and the first part never does', () => {
  assert.equal(partHint({ together: true, above: 'The fish', time: known(30) }), 'At the same time as The fish, to be ready together · 30 sec')
  assert.equal(partHint({ together: true, above: '', time: known(30) }), '30 sec')
  assert.equal(partHint({ together: false, above: 'The fish', time: atLeast(0) }), '')
})

test('search and filters', () => {
  assert.ok(matches(work(), { q: 'fish crispy' }))
  assert.ok(matches(work(), { q: 'burgers' }))
  assert.ok(!matches(work(), { q: 'soup' }))
  assert.ok(!matches(work(), { kind: 'prep' }))
  assert.ok(matches(work({ status: 'none' }), { state: 'without' }) && !matches(work(), { state: 'without' }))
  assert.ok(matches(work({ problems: 2 }), { state: 'missing' }) && !matches(work(), { state: 'missing' }))
  assert.ok(matches(work(), { station: 's1' }) && !matches(work(), { station: 's2' }))
})

test('checked goes back to a draft only for what stops it', () => {
  assert.equal(statusNow('live', [{ stops: false }]), 'live')
  assert.equal(statusNow('live', [{ stops: false }, { stops: true }]), 'draft')
  assert.equal(statusNow('draft', []), 'draft')
})

test('first drafts: what there is to go on, those with a method first', () => {
  const w = (name, o = {}) => ({ name, recipe_id: name, status: 'none', has_method: false, ingredients: 0, ...o })
  const works = [w('Chips', { ingredients: 2 }), w('Burger', { has_method: true, ingredients: 1 }), w('Nothing'), w('Done', { status: 'live', has_method: true }), w('As head', { status: 'head', has_method: true }), { ...w('Own'), recipe_id: null, has_method: true }]
  const { ready, nothing } = draftable(works)
  assert.deepEqual([ready.map(x => x.name), nothing.map(x => x.name)], [['Burger', 'Chips'], ['Nothing']])
  assert.equal(pickSays(ready[0]), 'A typed method and 1 ingredient')
  assert.match(pickSays(ready[1]), /^2 ingredients and no typed method, so it would be a guess$/)
  const draft = { doc: { parts: [{ id: 'p', steps: [{ id: 'a' }, { id: 'b' }] }] }, said: { a: { hands: 'x', wait: 'y' } } }
  assert.equal(draftSays('here', draft), '2 steps, 2 times from the method')
  assert.equal(draftSays('here', { ...draft, said: {} }), '2 steps, no times read from a method')
  assert.equal(draftSays('saved'), 'Saved as a draft')
})
