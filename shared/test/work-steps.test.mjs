// The steps of a process (shared/work/steps.js), on the worked example of
// docs/PROCESS_FLOWS.md 11.

import test from 'node:test'
import assert from 'node:assert/strict'
import * as W from '../work/steps.js'
import { burger, mayo, lettuce, plate, stations, withIds } from './data/lantern-street.mjs'

const uuid = i => '00000000-0000-4000-8000-' + String(i).padStart(12, '0')
const sid = Object.fromEntries(stations.map((s, i) => [s.name, uuid(i + 1)]))
const all = [burger, mayo, lettuce, plate]
const key = Object.fromEntries([...new Set(all.flatMap(d => d.takes))].map((x, i) => [x, (x === 'Lemon mayo' || x === 'Shredded lettuce' ? 'r:' : 'i:') + uuid(100 + i)]))
const docOf = d => withIds(d.doc, sid, key)
const linesOf = d => d.takes.map(name => ({ key: key[name], name }))
const known = (d, extra = {}) => ({ stations: new Set(Object.values(sid)), lines: linesOf(d), names: Object.fromEntries(Object.entries(key).map(([a, b]) => [b, a])), ...extra })
const edit = (doc, id, patch) => ({ parts: doc.parts.map(p => ({ ...p, steps: p.steps.map(s => (s.id === id ? { ...s, ...patch } : s)) })) })

test('the worked example: hands, clock and nothing missing', () => {
  for (const d of all) {
    const t = W.timesOf(docOf(d))
    assert.deepEqual([d.name, t.hands, t.clock], [d.name, { secs: d.hands, known: true }, { secs: d.clock, known: true }])
    assert.deepEqual(W.docProblems(docOf(d), known(d)), [], d.name)
    assert.equal(W.docShape(docOf(d)), null)
  }
})

test('the clock: the bun starts late, so that it is ready with the fish', () => {
  const doc = docOf(burger), { bars, secs } = W.clockOf(doc)
  const bun = bars.find(b => b.step_id === doc.parts[1].steps[0].id)
  assert.equal(bun.start, burger.bunStarts)
  assert.equal(bun.end, bars.find(b => b.step_id === doc.parts[0].steps[2].id).end)
  assert.equal(secs, burger.clock)
  assert.equal(Math.max(...bars.map(b => b.end)), burger.clock)
})

test('what each station does', () => {
  const t = W.timesOf(docOf(burger)).stations
  assert.deepEqual(t.find(s => s.station_id === sid.Fry), { station_id: sid.Fry, hands: 30, hands_known: true, secs: 330, steps: 3, known: true })
  assert.deepEqual(t.find(s => s.station_id === sid.Build), { station_id: sid.Build, hands: 30, hands_known: true, secs: 90, steps: 2, known: true })
})

test('a time nobody knows counts as 0, says at least, and starts nothing late', () => {
  const doc = edit(docOf(burger), docOf(burger).parts[1].steps[0].id, { wait_secs: null })
  const t = W.timesOf(doc)
  assert.deepEqual(t.clock, { secs: 375, known: false })
  assert.deepEqual(t.hands, { secs: 75, known: true })
  assert.equal(W.timeSays(t.clock), 'at least 6 min 15 sec')
  assert.equal(W.timeSays(t.hands), '1 min 15 sec')
  assert.equal(W.timeSays({ secs: 0, known: false }), 'not known')
  const bun = W.clockOf(doc).bars.find(b => b.step_id === doc.parts[1].steps[0].id)
  assert.deepEqual([bun.start, bun.known], [0, false])
  assert.deepEqual(W.docProblems(doc, known(burger)), [], 'an empty time never keeps it a draft')
  assert.deepEqual(W.untimedSteps(doc).map(s => s.id), [doc.parts[1].steps[0].id])
})

test('a start that leans on a time nobody knows is never given as sure', () => {
  const sure = doc => W.clockOf(doc).bars.map(b => b.sure)
  assert.deepEqual(sure(docOf(burger)), [true, true, true, true, true, true])
  // The bun's time is missing: when to start either part of that run, or anything after it, nobody can say.
  assert.deepEqual(sure(edit(docOf(burger), docOf(burger).parts[1].steps[0].id, { wait_secs: null })), [false, false, false, false, false, false])
  // One part after another: sure up to and with the step that has no time.
  const row = { parts: docOf(burger).parts.map(p => ({ ...p, together: false })) }
  assert.deepEqual(sure(edit(row, row.parts[0].steps[1].id, { hands_secs: null })), [true, true, false, false, false, false])
})

test('nothing written is no time of 0', () => {
  const doc = { parts: [...docOf(burger).parts, { id: 'extra', name: '', together: false, steps: [] }] }, t = W.timesOf(doc)
  assert.deepEqual([t.parts[3].known, t.clock.known], [false, true], 'an empty part says nothing about the others')
  assert.equal(W.timeSays(W.timesOf(W.emptyDoc()).clock), 'not known')
  const half = W.timesOf(edit(docOf(burger), docOf(burger).parts[0].steps[0].id, { hands_secs: null })).stations.find(s => s.station_id === sid.Fry)
  assert.deepEqual([half.hands, half.hands_known], [20, false])
})

test('a new step waits for nothing, unless its kind of work always does', () => {
  assert.deepEqual(['cut', 'other', 'cook', 'rest', 'cool'].map(W.startingWait), [0, 0, null, null, null])
})

test('a time in words can\'t be read as hours, and is read back the same', () => {
  for (const [secs, text] of [[null, ''], [0, '0 min'], [10, '10 sec'], [60, '1 min'], [375, '6 min 15 sec'], [2170, '36 min 10 sec'], [3600, '1 h'], [5400, '1 h 30 min']]) {
    assert.equal(W.timeWords(secs), text)
    assert.equal(W.parseStepTime(text), secs)
  }
})

test('the first part has nothing above it, whatever it says', () => {
  const doc = docOf(burger)
  const first = { parts: [{ ...doc.parts[0], together: true }, ...doc.parts.slice(1)] }
  assert.deepEqual(W.timesOf(first).clock, W.timesOf(doc).clock)
  // The bun moved to the top: the fish now follows it.
  assert.equal(W.timesOf(W.movePart(doc, doc.parts[1].id, 0)).clock.secs, 60 + 330 + 45)
})

test('what is missing, and what keeps it a draft', () => {
  const doc = docOf(burger), ask = (d, extra) => W.docProblems(d, known(burger, extra)).map(p => [p.text, p.stops])
  assert.deepEqual(ask(W.emptyDoc()), [['There are no steps yet.', true]])
  const fry = doc.parts[0].steps[1].id
  assert.deepEqual(ask(edit(doc, fry, { station_id: null })), [['"Fry the fillet" has no station.', true]])
  assert.deepEqual(ask(edit(doc, fry, { station_id: uuid(999) })), [['"Fry the fillet" has no station.', true]], 'a station taken away')
  assert.deepEqual(ask(edit(doc, fry, { words: ' ' })), [['Step 2 has no words.', true]])
  assert.equal(W.stepName(edit(doc, doc.parts[2].steps[1].id, { words: '' }), doc.parts[2].steps[1].id), 'Step 6', 'counted through every part')
  assert.deepEqual(ask({ parts: [...doc.parts, { id: 'extra', name: '', together: false, steps: [] }] }), [['Part 4 has no steps.', true]])
  // An ingredient in no step, and one the recipe lost: said, and neither stops.
  assert.deepEqual(ask(edit(doc, doc.parts[2].steps[0].id, { takes: [key['Lemon mayo']] })), [['In no step yet: Shredded lettuce.', false]])
  assert.deepEqual(ask(doc, { lines: linesOf(burger).filter(l => l.name !== 'Burger bun') }), [['"Toast, cut side down" takes Burger bun, which isn\'t in the recipe any more.', false]])
  // A process of its own has no recipe to hold it against.
  assert.deepEqual(ask(doc, { lines: null }), [])
})

test('a recipe line twice is said once', () => {
  const lines = [{ key: 'i:' + uuid(1), name: 'Salt' }, { key: 'i:' + uuid(1), name: 'Salt' }]
  assert.deepEqual(W.linesLeftOut(W.emptyDoc(), lines), [lines[0]])
})

test('moving a step and a part', () => {
  const doc = docOf(burger), [fish, bun, last] = doc.parts
  const order = d => d.parts.map(p => p.steps.map(s => s.id))
  const into = W.moveStep(doc, fish.steps[2].id, bun.id, 1)
  assert.deepEqual(order(into), [fish.steps.slice(0, 2).map(s => s.id), [bun.steps[0].id, fish.steps[2].id], last.steps.map(s => s.id)])
  assert.deepEqual(order(W.moveStep(doc, fish.steps[0].id, fish.id, 2)), [[fish.steps[1].id, fish.steps[2].id, fish.steps[0].id], ...order(doc).slice(1)])
  assert.equal(W.moveStep(doc, 'nope', bun.id, 0), doc)
  // Up and Down go over a part's edge, and stop at the ends.
  assert.deepEqual(order(W.nudgeStep(doc, bun.steps[0].id, -1)), [[...fish.steps.map(s => s.id), bun.steps[0].id], [], last.steps.map(s => s.id)])
  assert.deepEqual(order(W.nudgeStep(doc, bun.steps[0].id, 1))[2][0], bun.steps[0].id)
  assert.equal(W.nudgeStep(doc, fish.steps[0].id, -1), doc)
  assert.equal(W.nudgeStep(doc, last.steps[1].id, 1), doc)
  assert.deepEqual(W.movePart(doc, last.id, 0).parts.map(p => p.id), [last.id, fish.id, bun.id])
})

test('times as people type and read them', () => {
  for (const [typed, secs] of [['', null], ['0', 0], ['5', 300], ['0:10', 10], ['4:30', 270], ['4,5', 270], ['10 sec', 10], ['90s', 90], ['5 min', 300], ['24 h', 86400], ['1 h 30 min', 5400], ['1.5 hours', 5400], ['2 days', 172800], ['7 days', 604800], ['1h 30min', 5400]]) {
    assert.equal(W.parseStepTime(typed), secs, typed)
  }
  for (const bad of ['soon', '5 apples', '-3', '8 days', '1:75', 'h', '10 sec or so', '9999999 days']) assert.ok(Number.isNaN(W.parseStepTime(bad)), bad)
  for (const [secs, text] of [[null, ''], [0, '0:00'], [10, '0:10'], [270, '4:30'], [3599, '59:59'], [3600, '1 h'], [5400, '1 h 30 min'], [86400, '24 h'], [172800, '2 days'], [187200, '2 days 4 h'], [3605, '1 h 5 sec']]) assert.equal(W.stepTimeText(secs), text)
  // Whatever is shown can be typed back.
  for (let s = 0; s <= W.LIMITS.secs; s += 7919) assert.equal(W.parseStepTime(W.stepTimeText(s)), s, W.stepTimeText(s))
})

test('ids are never used twice, and a copy has its own', () => {
  const doc = docOf(burger)
  assert.match(W.docShape({ parts: [doc.parts[0], doc.parts[0]] }), /same id/)
  const ids = d => d.parts.flatMap(p => [p.id, ...p.steps.map(s => s.id)])
  const copy = W.copyDoc(doc)
  assert.equal(new Set([...ids(doc), ...ids(copy)]).size, 2 * ids(doc).length)
  assert.deepEqual(W.timesOf(copy).clock, W.timesOf(doc).clock)
  for (let i = 0; i < 500; i++) assert.ok(W.isStepId(W.newId(doc)))
  assert.ok(W.docShape({ parts: [{ id: 'a', name: '', together: false, steps: Array.from({ length: W.LIMITS.steps + 1 }, (_, i) => ({ id: 's' + i })) }] }))
})

test('every list a person picks from has a name for each key, once', () => {
  for (const list of [W.STATION_TYPES, W.STATION_COLOURS, W.STEP_KINDS]) {
    assert.equal(new Set(list.map(x => x.key)).size, list.length)
    assert.equal(new Set(list.map(x => x.label)).size, list.length)
  }
  for (const s of W.STARTER_STATIONS) assert.ok(W.STATION_TYPE_KEYS.includes(s.type) && W.STATION_COLOUR_KEYS.includes(s.colour), s.name)
})
