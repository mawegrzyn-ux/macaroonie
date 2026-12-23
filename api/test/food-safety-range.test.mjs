// A reading out of range stays out of range when what was done is written on
// it. The stored temperature and limits come back from Postgres as text, and
// "12.0" is less than "8.0" as text: the note marked the reading as fine.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'

let ids, owner, venue
before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  venue = (await ok(owner.post('/api/venues', { name: 'Zqx Ware', slug: 'zqx-ware', timezone: 'Europe/London' }))).id
})
after(closeApp)

const FS = '/api/food-safety'
const day = '2026-12-21'

test('a fridge reading: a note on what was done leaves it out of range, a new reading is judged again', async () => {
  const fridge = await ok(owner.post(FS + '/equipment', { venue_id: venue, name: 'Zqx fridge', equipment_type: 'fridge', min_temp_c: 0, max_temp_c: 8 }))
  const log = await ok(owner.post(FS + '/temp-logs', { venue_id: venue, equipment_id: fridge.id, log_date: day, temperature_c: 12 }))
  assert.equal(log.is_within_range, false)
  const noted = await ok(owner.patch(FS + '/temp-logs/' + log.id, { corrective_action: 'Moved the food, called the engineer' }))
  assert.equal(noted.is_within_range, false)
  assert.equal(noted.corrective_action, 'Moved the food, called the engineer')
  assert.equal((await ok(owner.patch(FS + '/temp-logs/' + log.id, { temperature_c: 4 }))).is_within_range, true)
  // Below nought, where text gets the order wrong the other way.
  assert.equal((await ok(owner.patch(FS + '/temp-logs/' + log.id, { temperature_c: -2 }))).is_within_range, false)
  assert.equal((await ok(owner.patch(FS + '/temp-logs/' + log.id, { notes: 'Door was open' }))).is_within_range, false)
})

test('hot holding: the same', async () => {
  const pass = await ok(owner.post(FS + '/hold-stations', { venue_id: venue, name: 'Zqx pass', hold_type: 'hot_hold', min_temp_c: 63, max_temp_c: 100 }))
  const check = await ok(owner.post(FS + '/holds', { venue_id: venue, station_id: pass.id, check_date: day, temperature_c: 9 }))
  assert.equal(check.is_within_range, false)
  assert.equal((await ok(owner.patch(FS + '/holds/' + check.id, { corrective_action: 'Thrown away' }))).is_within_range, false)
  assert.equal((await ok(owner.patch(FS + '/holds/' + check.id, { temperature_c: 70 }))).is_within_range, true)
  assert.equal((await ok(owner.patch(FS + '/holds/' + check.id, { notes: 'New bulb' }))).is_within_range, true)
})
