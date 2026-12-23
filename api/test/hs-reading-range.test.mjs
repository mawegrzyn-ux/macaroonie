// Whether a fridge, freezer or hold reading is inside its limits: judged as
// numbers when it is logged and when its temperature is put right, and left as
// it was when someone only writes what they did or a note (23 Dec 2026: the
// edit compared the text Postgres sends, so a fridge at 12 degrees was marked
// in range, and a good freezer or hot hold reading out of it).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { withinRange } from '../src/services/readingRange.js'

const DAY = '2026-12-01'
let owner, V

before(async () => {
  const ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
})
after(closeApp)

const unit = (name, equipment_type, min_temp_c, max_temp_c) =>
  ok(owner.post('/api/food-safety/equipment', { venue_id: V, name, equipment_type, min_temp_c, max_temp_c }))
const station = (name, hold_type, min_temp_c, max_temp_c) =>
  ok(owner.post('/api/food-safety/hold-stations', { venue_id: V, name, hold_type, min_temp_c, max_temp_c }))
const fridgeLog = (u, temperature_c) =>
  ok(owner.post('/api/food-safety/temp-logs', { venue_id: V, equipment_id: u.id, log_date: DAY, temperature_c }))
const holdLog = (s, temperature_c) =>
  ok(owner.post('/api/food-safety/holds', { venue_id: V, station_id: s.id, check_date: DAY, temperature_c }))
const logOf = async id => (await ok(owner.get(`/api/food-safety/temp-logs?venue_id=${V}&date=${DAY}`))).find(r => r.id === id)
const holdOf = async id => (await ok(owner.get(`/api/food-safety/holds?venue_id=${V}&date=${DAY}`))).find(r => r.id === id)

test('the check compares numbers, whichever side comes as text', () => {
  assert.equal(withinRange('12.0', '-2.0', '8.0'), false)
  assert.equal(withinRange(12, '-2.0', '8.0'), false)
  assert.equal(withinRange('-18.0', '-30.0', '-15.0'), true)
  assert.equal(withinRange('-10.0', '-30.0', '-15.0'), false)
  assert.equal(withinRange('70.0', '63.0', '100.0'), true)
  assert.equal(withinRange('58.0', '63.0', '100.0'), false)
  assert.equal(withinRange('8.0', '-2.0', '8.0'), true, 'a limit itself is inside')
  assert.equal(withinRange('0.0', '0.0', null), true, 'a limit of 0 is a limit')
  assert.equal(withinRange('-1.0', '0.0', null), false)
  assert.equal(withinRange('400', null, null), true, 'no limits')
  assert.equal(withinRange(null, '1.0', '5.0'), null, 'no reading')
})

test('writing what was done leaves a fridge or freezer reading marked as it was', async () => {
  const fridge = await unit('Zq fridge', 'fridge', -2, 8)
  const freezer = await unit('Zq freezer', 'freezer', -30, -15)
  for (const [u, temp, inRange] of [[fridge, 12, false], [fridge, 9, false], [fridge, 4, true], [freezer, -18, true], [freezer, -10, false]]) {
    const row = await fridgeLog(u, temp)
    assert.equal(row.is_within_range, inRange, `${u.name} at ${temp} as logged`)
    const patched = await ok(owner.patch(`/api/food-safety/temp-logs/${row.id}`, { corrective_action: 'Moved the stock' }))
    assert.equal(patched.is_within_range, inRange, `${u.name} at ${temp} after the action`)
    await ok(owner.patch(`/api/food-safety/temp-logs/${row.id}`, { notes: 'Door was open' }))
    const after = await logOf(row.id)
    assert.equal(after.is_within_range, inRange, `${u.name} at ${temp} after a note`)
    assert.equal(after.corrective_action, 'Moved the stock')
    assert.equal(Number(after.temperature_c), temp)
  }
})

test('writing what was done leaves a hot or cold hold check marked as it was', async () => {
  const hot = await station('Zq bain-marie', 'hot_hold', 63, 100)
  const cold = await station('Zq salad bar', 'cold_hold', -2, 8)
  for (const [s, temp, inRange] of [[hot, 70, true], [hot, 58, false], [cold, 12, false], [cold, -1, true]]) {
    const row = await holdLog(s, temp)
    assert.equal(row.is_within_range, inRange, `${s.name} at ${temp} as logged`)
    const patched = await ok(owner.patch(`/api/food-safety/holds/${row.id}`, { corrective_action: 'Thrown away' }))
    assert.equal(patched.is_within_range, inRange, `${s.name} at ${temp} after the action`)
    assert.equal((await holdOf(row.id)).is_within_range, inRange)
  }
})

test('putting the temperature right judges it again; a change of limits does not', async () => {
  const fridge = await unit('Zq counter', 'fridge', -2, 8)
  const row = await fridgeLog(fridge, 12)
  assert.equal((await ok(owner.patch(`/api/food-safety/temp-logs/${row.id}`, { temperature_c: 4 }))).is_within_range, true)
  assert.equal((await ok(owner.patch(`/api/food-safety/temp-logs/${row.id}`, { temperature_c: 11, corrective_action: 'Called the engineer' }))).is_within_range, false)

  const hot = await station('Zq soup', 'hot_hold', 63, 100)
  const check = await holdLog(hot, 58)
  assert.equal((await ok(owner.patch(`/api/food-safety/holds/${check.id}`, { temperature_c: 75 }))).is_within_range, true)

  // The limits tighten after a reading was taken: a note on it doesn't judge it by the new ones.
  const old = await fridgeLog(fridge, 7)
  await ok(owner.patch(`/api/food-safety/equipment/${fridge.id}`, { max_temp_c: 5 }))
  assert.equal((await ok(owner.patch(`/api/food-safety/temp-logs/${old.id}`, { notes: 'Checked again' }))).is_within_range, true)
})
