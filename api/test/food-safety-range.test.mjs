// A reading out of range stays out of range when what was done is written on
// it. The stored temperature and limits come back from Postgres as text, and
// "12.0" is less than "8.0" as text: the note marked the reading as fine.
// Then: a corrected reading says who took it and when, and sets off the
// group's rules; and two people ticking one checklist.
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

/** Waits for something a route starts and doesn't wait for. */
async function until(what, tries = 50) {
  for (let i = 0; i < tries; i++) { const got = await what(); if (got) return got; await new Promise(r => setTimeout(r, 100)) }
  return null
}

test('a temperature taken again: who and when are of that one, and the rules hear of it; a note changes neither', async () => {
  const fridge = await ok(owner.post(FS + '/equipment', { venue_id: venue, name: 'Zqx larder', equipment_type: 'fridge', min_temp_c: 0, max_temp_c: 5 }))
  await ok(owner.post('/api/ai/rules', { rule: {
    name: 'Zqx warm', trigger: 'fridge_reading', conditions: { above: 8 }, venue_id: venue, per_day: 5,
    action_tool: 'add_hs_action', action_input: { task: 'Check {equipment}: it read {temperature}', priority: 'high' },
  } }))
  const log = await ok(owner.post(FS + '/temp-logs', { venue_id: venue, equipment_id: fridge.id, log_date: day, temperature_c: 4 }))
  const later = await ok(as(A.operator, ids.a).patch(FS + '/temp-logs/' + log.id, { temperature_c: 15 }))
  assert.equal(later.recorded_by, 'a-operator@test.local')
  assert.ok(new Date(later.recorded_at) > new Date(log.recorded_at))
  const jobs = () => ok(owner.get('/api/hs-action-log/entries?status=open&venue_id=' + venue)).then(all => all.filter(e => /Zqx larder/.test(e.task)))
  const [job] = (await until(async () => { const j = await jobs(); return j.length ? j : null })) ?? []
  assert.equal(job?.task, 'Check Zqx larder: it read 15')
  const noted = await ok(owner.patch(FS + '/temp-logs/' + log.id, { corrective_action: 'Called the engineer' }))
  assert.equal(noted.recorded_by, 'a-operator@test.local')
  assert.equal(noted.recorded_at, later.recorded_at)
  // The range is set up differently later: a note still changes nothing, a temperature is judged by it.
  await ok(owner.patch(FS + '/equipment/' + fridge.id, { max_temp_c: 20 }))
  assert.equal((await ok(owner.patch(FS + '/temp-logs/' + log.id, { notes: 'New seal' }))).is_within_range, false)
  assert.equal((await ok(owner.patch(FS + '/temp-logs/' + log.id, { temperature_c: 15 }))).is_within_range, true)

  const pass = await ok(owner.post(FS + '/hold-stations', { venue_id: venue, name: 'Zqx counter', hold_type: 'hot_hold', min_temp_c: 63, max_temp_c: 100 }))
  const check = await ok(owner.post(FS + '/holds', { venue_id: venue, station_id: pass.id, check_date: day, temperature_c: 70 }))
  assert.equal((await ok(as(A.operator, ids.a).patch(FS + '/holds/' + check.id, { temperature_c: 66 }))).recorded_by, 'a-operator@test.local')
})

test('a checklist save sets the tasks it names and leaves the rest: two people never undo each other', async () => {
  const list = await ok(owner.post('/api/checklists/templates', { venue_id: venue, name: 'Zqx closing', frequency: 'daily' }))
  const [a, b, c] = await Promise.all(['Lock up', 'Gas off', 'Alarm on'].map((label, sort_order) => ok(owner.post(`/api/checklists/templates/${list.id}/items`, { label, sort_order }))))
  const put = (who, items, more = {}) => who.put('/api/checklists/instance', { template_id: list.id, date: day, items: items.map(([it, checked]) => ({ template_item_id: it.id, checked })), ...more })
  const read = async () => {
    const r = await ok(owner.get(`/api/checklists/instance?template_id=${list.id}&date=${day}`))
    return { ticked: r.items.filter(it => r.item_values[it.id]?.checked).map(it => it.label), rows: Object.keys(r.item_values).length, notes: r.instance.notes, status: r.instance.status, by: r.instance.completed_by }
  }
  const other = as(A.operator, ids.a)
  // At the same moment, the first of the day.
  await Promise.all([ok(put(owner, [[a, true]], { notes: 'Gas man on Friday' })), ok(put(other, [[b, true]]))])
  assert.deepEqual(await read(), { ticked: ['Lock up', 'Gas off'], rows: 3, notes: 'Gas man on Friday', status: 'in_progress', by: null })
  assert.equal((await ok(put(other, [[c, true]]))).status, 'completed')
  assert.equal((await ok(put(owner, [], { notes: null }))).completed_by, 'a-operator@test.local', 'who finished it stays')
  assert.deepEqual(await read(), { ticked: ['Lock up', 'Gas off', 'Alarm on'], rows: 3, notes: null, status: 'completed', by: 'a-operator@test.local' })
  await ok(put(owner, [[b, false]]))
  assert.deepEqual((await read()).ticked, ['Lock up', 'Alarm on'])
  // A task taken off the list since: refused, and nothing else changes.
  await ok(owner.delete(`/api/checklists/templates/${list.id}/items/${a.id}`))
  assert.equal((await put(other, [[a, true], [b, true]])).status, 404)
  assert.deepEqual((await read()).ticked, ['Alarm on'])
})
