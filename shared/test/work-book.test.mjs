// How we work, read (shared/work/book.js): a station's page and what goes in at a step.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as B from '../work/book.js'

const step = (id, station_id, takes, picture = null) => ({ id, station_id, words: id, takes, picture })
const doc = { parts: [{ id: 'p', steps: [step('a', 'fry', ['i:1', 'i:2'], '/x.jpg'), step('b', 'pass', ['i:2'])] }, { id: 'q', steps: [step('c', 'fry', ['i:3'], '/x.jpg')] }] }
const lines = [{ key: 'i:1', qty: 20, unit: 'ml' }, { key: 'i:1', qty: 0.5, unit: 'l' }, { key: 'i:2', qty: 2, unit: 'each' }, { key: 'i:3', qty: 3, unit: 'each' }]

test('the amount is given only where it can mean just this step', () => {
  const names = { 'i:1': 'Mayo', 'i:2': 'Bun' }
  assert.deepEqual(B.goesIn(doc, doc.parts[0].steps[0], lines, names), [
    { key: 'i:1', name: 'Mayo', amount: '20 ml and 0.5 litre', shared: false }, { key: 'i:2', name: 'Bun', amount: '', shared: true }])
  assert.deepEqual(B.goesIn(doc, doc.parts[1].steps[0], lines, names), [{ key: 'i:3', name: 'Something deleted since', amount: '3', shared: false }])
  assert.equal(B.goesIn(doc, doc.parts[1].steps[0], null, names)[0].amount, '', 'a process of its own has no amounts')
})

test('what the amounts make', () => {
  assert.equal(B.makesWords({ kind: 'dish', portions: 1 }), '1 portion')
  assert.equal(B.makesWords({ kind: 'dish', portions: 4 }), '4 portions')
  assert.equal(B.makesWords({ kind: 'prep', yield_qty: 2.5, yield_unit: 'kg' }), '2.5 kg')
  assert.equal(B.makesWords({ kind: 'dish', portions: null }), '')
  assert.equal(B.makesWords(null), '')
})

test('a station\'s page has every field, whatever was saved, and its steps are numbered through all parts', () => {
  assert.deepEqual(B.stationPage({}), { about: '', picture: null, kit: [], always: [], never: [] })
  assert.deepEqual(B.stationPage({ kit: [{ name: 'Tongs' }] }).kit, [{ name: 'Tongs', note: '' }])
  assert.equal(B.pageWritten(B.stationPage({})), false)
  assert.equal(B.pageWritten(B.stationPage({ never: ['Run'] })), true)
  assert.deepEqual(B.stepsAt(doc, 'fry'), [{ no: 1, words: 'a' }, { no: 3, words: 'c' }])
  assert.deepEqual([B.stepsWords([2]), B.stepsWords([1, 2]), B.stepsWords([1, 2, 5])], ['step 2', 'steps 1 and 2', 'steps 1, 2 and 5'])
  assert.equal(B.kitLine({ name: 'Red board', note: 'raw meat only' }), 'Red board: raw meat only')
  assert.deepEqual(B.photosOf(doc), ['/x.jpg'])
})
