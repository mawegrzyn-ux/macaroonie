// Whether a fridge, freezer or hold reading is inside its limits: judged as
// numbers when it is logged and when its temperature is put right, and left as
// it was when someone only writes what they did or a note (23 Dec 2026: the
// edit compared the text Postgres sends, so a fridge at 12 degrees was marked
// in range, and a good freezer or hot hold reading out of it). The readings it
// had marked wrongly are put right by migration 406, run here again over rows
// marked as the fault marked them.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { as, ok, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { withinRange } from '../src/services/readingRange.js'

const DAY = '2026-12-01'
const SQL_406 = fs.readFileSync(new URL('../../migrations/406_hs_reading_marks.sql', import.meta.url), 'utf8')
let owner, other, V, VB

before(async () => {
  const ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  other = as(B.owner, ids.b)
  VB = (await ok(other.post('/api/venues', { name: 'Zq B venue', slug: 'zq-b-venue', timezone: 'Europe/London' }))).id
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

// ── The stored readings (migration 406) ──────────────────────────

const TABLES = { log: 'fs_temp_logs', hold: 'fs_hold_checks' }
const rowOf = async (kind, id) => (await sql`SELECT * FROM ${sql(TABLES[kind])} WHERE id = ${id}`)[0]
/** What the fault did: the action or note written, and the reading marked by comparing text. */
async function faulty(kind, row, { min, max, action = null, note = null }) {
  const f = n => n.toFixed(1)
  const t = f(Number(row.temperature_c))
  const mark = !(min != null && t < f(min)) && !(max != null && t > f(max))
  await sql`UPDATE ${sql(TABLES[kind])} SET is_within_range = ${mark}, corrective_action = ${action}, notes = ${note} WHERE id = ${row.id}`
  return mark
}

test('migration 406 puts the marks right that the fault left, and nothing else on the row', async () => {
  const fridge = await unit('Zq 406 fridge', 'fridge', -2, 8)
  const freezer = await unit('Zq 406 freezer', 'freezer', -30, -15)
  const hot = await station('Zq 406 hot', 'hot_hold', 63, 100)
  const cases = [
    ['log', await fridgeLog(fridge, 12), { min: -2, max: 8, action: 'Moved the stock' }, false],
    ['log', await fridgeLog(fridge, 10), { min: -2, max: 8, note: 'Door open' }, false],
    ['log', await fridgeLog(freezer, -18), { min: -30, max: -15, note: 'Defrosted' }, true],
    ['hold', await holdLog(hot, 70), { min: 63, max: 100, action: 'Stirred' }, true],
  ]
  // Rightly out of range when it was logged, and stored as the limit itself (one decimal): never made a pass.
  const rounded = [['log', await fridgeLog(freezer, -14.96)], ['hold', await holdLog(hot, 62.96)]]
  const noted = await fridgeLog(freezer, -14.95)
  await ok(owner.patch(`/api/food-safety/temp-logs/${noted.id}`, { corrective_action: 'Door shut' }))
  rounded.push(['log', noted])
  for (const [kind, r] of rounded) assert.equal((await rowOf(kind, r.id)).is_within_range, false, 'out of range as logged')
  const before = []
  for (const [kind, row, how, right] of cases) {
    assert.equal(await faulty(kind, row, how), !right, `${row.temperature_c} was marked wrongly`)
    before.push(await rowOf(kind, row.id))
  }
  // Marked right, by either comparison or by the numbers alone: not touched.
  const good = [await fridgeLog(fridge, 4), await fridgeLog(fridge, 9), await fridgeLog(fridge, 12), await fridgeLog(freezer, -10)]
  const goodBefore = await Promise.all(good.map(r => rowOf('log', r.id)))
  // Another group's reading is put right too.
  const uB = await ok(other.post('/api/food-safety/equipment', { venue_id: VB, name: 'Zq B fridge', equipment_type: 'fridge', min_temp_c: 1, max_temp_c: 5 }))
  const rB = await ok(other.post('/api/food-safety/temp-logs', { venue_id: VB, equipment_id: uB.id, log_date: DAY, temperature_c: 15 }))
  assert.equal(await faulty('log', rB, { min: 1, max: 5, action: 'Called out' }), true)

  await sql.unsafe(SQL_406)
  for (const [i, [kind, row, , right]] of cases.entries()) {
    const now = await rowOf(kind, row.id)
    assert.equal(now.is_within_range, right, `${row.temperature_c} is marked right`)
    assert.ok(now.mark_corrected_at, 'and says it was corrected')
    assert.deepEqual({ ...now, is_within_range: null, mark_corrected_at: null }, { ...before[i], is_within_range: null, mark_corrected_at: null }, 'the rest of the row is as it was')
  }
  assert.deepEqual(await Promise.all(good.map(r => rowOf('log', r.id))), goodBefore)
  assert.equal((await rowOf('log', rB.id)).is_within_range, false)
  for (const [kind, r] of rounded) {
    const now = await rowOf(kind, r.id)
    assert.deepEqual([now.is_within_range, now.mark_corrected_at], [false, null], `${now.temperature_c} was logged just past the limit`)
  }

  // Run again it finds nothing: the marks and the times stay.
  const first = await rowOf('log', cases[0][1].id)
  await sql.unsafe(SQL_406)
  assert.deepEqual(await rowOf('log', cases[0][1].id), first)

  // A reading judged again is no longer one the migration corrected: turning those round would be wrong for it.
  const fixed = await ok(owner.patch(`/api/food-safety/temp-logs/${cases[0][1].id}`, { notes: 'Checked at noon' }))
  assert.ok(fixed.mark_corrected_at, 'a note leaves it')
  const again = await ok(owner.patch(`/api/food-safety/temp-logs/${cases[0][1].id}`, { temperature_c: 4 }))
  assert.deepEqual([again.is_within_range, again.mark_corrected_at], [true, null])
  assert.equal((await ok(owner.patch(`/api/food-safety/holds/${cases[3][1].id}`, { temperature_c: 50 }))).mark_corrected_at, null)
})

test('logging the same check time again clears the correction', async () => {
  const fridge = await unit('Zq 406 slot', 'fridge', -2, 8)
  const [time] = await ok(owner.get(`/api/food-safety/capture-times?venue_id=${V}`))
  const log = temperature_c => ok(owner.post('/api/food-safety/temp-logs', { venue_id: V, equipment_id: fridge.id, capture_time_id: time.id, log_date: DAY, temperature_c }))
  const row = await log(12)
  await faulty('log', row, { min: -2, max: 8, action: 'Moved the stock' })
  await sql.unsafe(SQL_406)
  assert.ok((await rowOf('log', row.id)).mark_corrected_at)
  const next = await log(4)
  assert.equal(next.id, row.id, 'the same row')
  assert.deepEqual([next.is_within_range, next.mark_corrected_at], [true, null])
})

test('migration 406 leaves a reading alone when its limits may have changed since', async () => {
  // A unit moved in the list since: with an action on a reading out of range, the fault is plain; with a note only, or a mark
  // the other way, the reading may have been judged by older limits.
  const fridge = await unit('Zq 406 moved fridge', 'fridge', -2, 8)
  const freezer = await unit('Zq 406 moved freezer', 'freezer', -30, -15)
  const acted = await fridgeLog(fridge, 12)
  const noted = await fridgeLog(fridge, 11)
  const cold = await fridgeLog(freezer, -18)
  await faulty('log', acted, { min: -2, max: 8, action: 'Moved the stock' })
  await faulty('log', noted, { min: -2, max: 8, note: 'Busy' })
  await faulty('log', cold, { min: -30, max: -15, action: 'Checked' })
  // Judged in range by the limits of the day, which were tightened since.
  const old = await fridgeLog(fridge, 7)
  await ok(owner.patch(`/api/food-safety/temp-logs/${old.id}`, { notes: 'Fine' }))
  await ok(owner.patch(`/api/food-safety/equipment/${fridge.id}`, { max_temp_c: 5 }))
  await ok(owner.patch(`/api/food-safety/equipment/${freezer.id}`, { name: 'Zq 406 moved chest' }))
  // A check time logged again carries the action on it onto the new reading (TempCell): 11 was rightly in range while the
  // limit was 12, so an action on a reading logged twice shows nothing once the limit is 8.
  const wide = await unit('Zq 406 wide', 'fridge', 0, 12)
  const [time] = await ok(owner.get(`/api/food-safety/capture-times?venue_id=${V}`))
  const slot = (temperature_c, more) => ok(owner.post('/api/food-safety/temp-logs', { venue_id: V, equipment_id: wide.id, capture_time_id: time.id, log_date: DAY, temperature_c, ...more }))
  const first = await slot(14)
  await ok(owner.patch(`/api/food-safety/temp-logs/${first.id}`, { corrective_action: 'Door was open' }))
  const carried = await slot(11, { corrective_action: 'Door was open' })
  assert.deepEqual([carried.id, carried.is_within_range], [first.id, true])
  await ok(owner.patch(`/api/food-safety/equipment/${wide.id}`, { max_temp_c: 8 }))
  await sql.unsafe(SQL_406)
  assert.equal((await rowOf('log', acted.id)).is_within_range, false, 'put right')
  for (const [row, mark] of [[noted, true], [cold, false], [old, true], [carried, true]]) {
    const now = await rowOf('log', row.id)
    assert.equal(now.is_within_range, mark, `${row.temperature_c} is left`)
    assert.equal(now.mark_corrected_at, null)
  }
})

test('migration 406 compares text just as the fault did, over every kind of limit', async () => {
  // A reading on the limit itself that was marked out may have been logged just past it: it is left.
  const onLimit = (temp, min, max) => temp === min || temp === max
  for (const [type, min, max] of [['fridge', -2, 8], ['fridge', 1, 5], ['freezer', -30, -15], ['other', null, 10], ['other', 0, null], ['hot_hold', 63, 100], ['cold_hold', 0, 12.5]]) {
    const u = await unit(`Zq grid ${type} ${min} ${max}`, type, min, max)
    const rows = []
    for (const temp of [-31, -30, -22.5, -15, -9.5, -2, -0.5, 0, 0.5, 4, 5, 8, 9.9, 10, 12.5, 40, 63, 70, 99.9, 100, 120]) {
      const row = await fridgeLog(u, temp)
      rows.push([temp, row.id, await faulty('log', row, { min, max, note: 'x' })])
    }
    await sql.unsafe(SQL_406)
    for (const [temp, id, was] of rows) {
      const right = withinRange(temp, min, max)
      assert.equal((await rowOf('log', id)).is_within_range, onLimit(temp, min, max) ? was : right, `${type} ${min} to ${max} at ${temp}`)
    }
  }
})
