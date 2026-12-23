// A count sheet's lines (admin/src/components/stock/countLines.js): one store for each count, for as
// long as the app is open, so a figure typed is never lost without a word.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countLines, refusesLine, unsent } from '../../admin/src/components/stock/countLines.js'
import { notSaved } from '../../admin/src/components/stock/stockWords.js'

const tick = () => new Promise(r => setTimeout(r, 0))
const refusal = (status, message) => Object.assign(new Error(message), { status })
const body = qty => ({ entries: [{ qty, unit: 'kg' }] })
const boxes = qty => [{ qty, unit: 'kg' }]

/** A store with a server that answers when it is told to, and timers run by hand. */
function sheet() {
  const timers = [], asked = []
  const lines = countLines((b, key) => new Promise((resolve, reject) => { asked.push({ key, body: b, resolve, reject }) }), {
    setTimer: (fn, ms) => timers.push({ fn, ms }) - 1, clearTimer: i => { if (timers[i]) timers[i].fn = null },
  })
  const run = ms => { for (const t of timers) if (t.ms === ms && t.fn) { const { fn } = t; t.fn = null; fn() } }
  return { lines, asked, typedNow: () => { run(900); return tick() }, aWhile: () => run(1000) }
}
const PRAWNS = 'prawns|walk-in'
const about = { item_id: 'prawns', name: 'Prawns', area_id: 'walk-in' }

test('a sheet closed while a save hangs and opened again still knows the line, and it stops the count when it fails', async () => {
  const { lines, asked, typedNow, aWhile } = sheet()
  lines.save(PRAWNS, body(12), boxes(12), about)
  await typedNow()
  assert.equal(lines.now().state[PRAWNS], 'saving')
  aWhile()
  assert.equal(lines.now().state[PRAWNS], 'slow', 'no answer for a while: leaving the page asks')
  lines.tidy()   // the sheet is closed and opened again
  assert.deepEqual(lines.now(), { typed: { [PRAWNS]: boxes(12) }, state: { [PRAWNS]: 'slow' } }, 'the figure is in its box, on its way')
  assert.deepEqual(unsent(lines.now().state), { busy: 1, slow: true, failed: [] })
  let sentIn = null
  const flushed = lines.flush().then(v => { sentIn = v })
  await tick()
  assert.equal(sentIn, null, 'Send in waits for the save that began before the sheet was closed')
  asked[0].reject(new Error('Failed to fetch'))
  await flushed
  assert.equal(sentIn, false)
  assert.deepEqual(unsent(lines.now().state).failed, [{ key: PRAWNS, error: 'Failed to fetch', refused: false, about }])
  assert.deepEqual(lines.now().typed[PRAWNS], boxes(12))
})

test('a line refused because the count was sent in elsewhere is still there once it is put back to counting', async () => {
  const { lines, asked, typedNow } = sheet()
  lines.save(PRAWNS, body(12), boxes(12), about)
  await typedNow()
  asked[0].reject(refusal(409, 'This count is waiting for approval'))
  await tick()
  lines.tidy()
  assert.deepEqual(lines.now().typed[PRAWNS], boxes(12), 'the figure is on the sheet')
  assert.equal(unsent(lines.now().state).failed[0].refused, false, 'the count refused, not the line')
  const flushed = lines.flush()
  await tick()
  assert.deepEqual(asked[1].body, body(12))
  asked[1].resolve()
  assert.equal(await flushed, true)
  assert.deepEqual(lines.now(), { typed: {}, state: { [PRAWNS]: 'saved' } })
})

test('a line the server says no to is named with its reason, and can be left out', async () => {
  const { lines, asked, typedNow } = sheet()
  lines.save(PRAWNS, body(12), boxes(12), about)
  lines.save('oil|', body(3), boxes(3), { item_id: 'oil', name: 'Oil', area_id: null })
  await typedNow()
  asked[0].reject(refusal(422, 'This item is switched off'))
  asked[1].reject(new Error('Failed to fetch'))
  await tick()
  const { says, refused } = notSaved(unsent(lines.now().state).failed, () => 'Walk-in')
  assert.equal(says, "Not sent in: 2 lines didn't save. For 1 of them, check the connection and try again. The rest have to be put right, or left out:")
  assert.deepEqual(refused, [{ key: PRAWNS, about, text: 'Prawns in Walk-in: This item is switched off' }])
  lines.drop(PRAWNS)
  const flushed = lines.flush()
  await tick()
  assert.deepEqual(asked.slice(2).map(a => a.key), ['oil|'], 'what was left out is not sent again')
  asked[2].resolve()
  assert.equal(await flushed, true)
  assert.equal(lines.now().typed[PRAWNS], undefined)
})

test('typed over while its save is on its way: the newer figure goes after it, and an older failure says nothing', async () => {
  const { lines, asked, typedNow } = sheet()
  lines.save(PRAWNS, body(1), boxes(1), about)
  await typedNow()
  lines.save(PRAWNS, body(12), boxes(12), about)
  asked[0].reject(new Error('Failed to fetch'))
  await tick()
  assert.equal(lines.now().state[PRAWNS], 'waiting')
  const flushed = lines.flush()
  await tick()
  assert.deepEqual(asked[1].body, body(12))
  asked[1].resolve()
  assert.equal(await flushed, true)
  // Cancelling the count lets everything go.
  lines.save(PRAWNS, body(5), boxes(5), about)
  lines.forget()
  assert.equal(await lines.flush(), true)
  assert.equal(asked.length, 2)
})

test('which answers are about the line itself, and what a count that was not sent in says', () => {
  assert.deepEqual([400, 404, 422].map(status => refusesLine({ status })), [true, true, true])
  assert.deepEqual([undefined, 401, 403, 408, 409, 429, 500, 503].map(status => refusesLine({ status })).some(Boolean), false)
  const no = { refused: false, about }, yes = { key: 'x', refused: true, error: 'Too much', about: { name: 'Oil', area_id: null } }
  assert.equal(notSaved([no], () => '').says, "Not sent in: 1 line didn't save. Check the connection and try again.")
  assert.deepEqual(notSaved([yes], () => ''), { says: "Not sent in: 1 line didn't save. It has to be put right, or left out:", refused: [{ key: 'x', about: yes.about, text: 'Oil: Too much' }] })
})
