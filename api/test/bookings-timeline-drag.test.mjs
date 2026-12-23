// The office Timeline's drag (outstanding 740): what a drag does to a booking,
// in admin/src/components/bookings/timelineDrag.js. The rule alone first, then
// its Undo against the API.
//   1 a row change with a wobble keeps the time, whatever the grid scrolled
//     (the old sum made 3 px and 336 px of scroll into 4 h 15 min)
//   2 a sideways drag changes the time by the pointer's travel, in steps of 15
//     minutes; after a deliberate scroll it lands where the tile is
//   3 the grid scrolls sideways only for a deliberate drag, at that edge
//   4 what the tile says is what is saved; off the rows nothing is
//   5 the words of the line after the move and after its Undo
//   6 Undo: the booking, a join, and whoever was moved to make room, all back
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import {
  DRAG_AUTO_SCROLL, WOBBLE_PX, SCROLL_AFTER_PX, dragMinutes, dropOf, dropWords, movedWords, sameDrop, sideScroll, undoMove,
} from '../../admin/src/components/bookings/timelineDrag.js'

const DAY = (new Date().getUTCFullYear() + 1) + '-03-10'
const at = t => `${DAY}T${t}:00.000Z`
const clock = iso => new Date(iso).toISOString().slice(11, 16)
const TABLES = [
  { id: 't1', label: 'T1', max_covers: 2 }, { id: 't2', label: 'T2', max_covers: 4 },
  { id: 't3', label: 'T3', max_covers: 4 }, { id: 'un', label: 'Unallocated', max_covers: 999, is_unallocated: true },
]
const alice = { id: 'a', guest_name: 'Zqx Alice', covers: 4, table_id: 't2', starts_at: at('19:00'), ends_at: at('20:30') }
const mins = o => dragMinutes({ hourWidth: 80, ...o }).mins

test('1: a wobble keeps the time, whatever the grid scrolled', () => {
  // The rule as it was: the pointer's travel and the scroll, always.
  const old = (travel, scrolled) => Math.round(((travel + scrolled) / 80) * 60 / 15) * 15
  assert.equal(old(3, 336), 255, 'the fault: 19:00 became 23:15')
  assert.equal(mins({ travel: 3, scrolled: 336 }), 0)
  assert.equal(mins({ travel: -(WOBBLE_PX - 1), scrolled: -400 }), 0)
  assert.equal(mins({ travel: WOBBLE_PX - 1, hourWidth: 120 }), 0)
})

test('2: a sideways drag moves the time by the pointer, and by a deliberate scroll', () => {
  assert.equal(mins({ travel: 20 }), 15)
  assert.equal(mins({ travel: 60 }), 45)
  assert.equal(mins({ travel: -85 }), -60)
  assert.equal(mins({ travel: 60, hourWidth: 120 }), 30)
  assert.equal(mins({ travel: 100, scrolled: 300 }), 300)
  // Sideways once, it stays so: near the press again after a scroll, the time
  // is where the tile is, not back at the old one; without a scroll it is.
  const on = dragMinutes({ travel: 200, scrolled: 0, hourWidth: 80 }).sideways
  assert.equal(on, true)
  assert.equal(mins({ travel: 4, scrolled: 160, sideways: on }), 120)
  assert.equal(mins({ travel: 4, scrolled: 0, sideways: on }), 0)
})

test('3: the grid scrolls sideways only for a deliberate drag, at the edge it goes to', () => {
  const grid = { left: 300, right: 850 }
  assert.equal(sideScroll({ ...grid, travel: 3, x: 840 }), 0)
  assert.equal(sideScroll({ ...grid, travel: SCROLL_AFTER_PX - 1, x: 849 }), 0)
  assert.equal(sideScroll({ ...grid, travel: 200, x: 600 }), 0)
  assert.equal(sideScroll({ ...grid, travel: 200, x: 840 }), 1)
  assert.equal(sideScroll({ ...grid, travel: 400, x: 1000 }), 1, 'past the edge too')
  assert.equal(sideScroll({ ...grid, travel: -200, x: 310 }), -1)
  assert.equal(sideScroll({ ...grid, travel: -60, x: 840 }), 0, 'going left by the right edge')
  assert.ok(DRAG_AUTO_SCROLL.threshold.x < 0, 'dnd-kit never scrolls sideways itself')
})

test('4: the tile says what the drop saves', () => {
  const says = d => dropWords(d, TABLES, clock)
  const down = dropOf({ booking: alice, row: { tableId: 't3' }, mins: 0 })
  assert.deepEqual([down.saves, down.newTable, down.tableIds, down.startsAt], [true, true, ['t3'], at('19:00')])
  assert.equal(says(down), '19:00 to 20:30 · T3')
  const later = dropOf({ booking: alice, row: { tableId: 't2' }, mins: 45 })
  assert.deepEqual([later.saves, later.newTable, later.startsAt, later.endsAt], [true, false, at('19:45'), at('21:15')])
  assert.equal(says(later), '19:45 to 21:15 · T2')
  // Too big for the table alone: the server joins it to more.
  assert.equal(says(dropOf({ booking: alice, row: { tableId: 't1' } })), '19:00 to 20:30 · T1 + more')
  // A join stays joined on any of its own rows.
  const joined = { ...alice, table_id: 't1', combination_id: 'c', member_table_ids: ['t1', 't2'] }
  assert.equal(dropOf({ booking: joined, row: { tableId: 't2' } }).saves, false)
  assert.equal(says(dropOf({ booking: joined, row: { tableId: 't2' }, mins: 15 })), '19:15 to 20:45 · T1 + T2')
  // Nothing under the tile, or the Unallocated row: nothing saved, and it says where it stays.
  for (const row of [null, { tableId: 'un', isUnallocated: true }]) {
    const d = dropOf({ booking: alice, row, mins: 60 })
    assert.equal(d.saves, false)
    assert.equal(says(d), '19:00 to 20:30 · T2')
  }
  assert.equal(sameDrop(down, dropOf({ booking: { ...alice }, row: { tableId: 't3' } })), true)
  assert.equal(sameDrop(down, later), false)
  assert.equal(sameDrop(null, later), false)
})

test('5: the line after a move and after its Undo', () => {
  const booking = { ...alice, table_id: 't3' }
  const others = [{ id: 'b', guest_name: 'Zqx Bob', table_id: 't2' }, { id: 'c', guest_name: 'Zqx Cat', table_id: 'new', table_is_unallocated: true }]
  assert.equal(movedWords({ booking }, TABLES, clock), 'Moved Zqx Alice to T3, 19:00 to 20:30.')
  assert.equal(movedWords({ booking, others }, TABLES, clock),
    'Moved Zqx Alice to T3, 19:00 to 20:30. To make room: Zqx Bob moved to T2, Zqx Cat moved to Unallocated.')
  assert.equal(movedWords({ booking: alice, back: true }, TABLES, clock), 'Put Zqx Alice back on T2, 19:00 to 20:30.')
  assert.equal(movedWords({ booking: alice, others: [{ ...others[0], table_id: 't3' }], back: true }, TABLES, clock),
    'Put Zqx Alice back on T2, 19:00 to 20:30. Zqx Bob is back on T3.')
})

// ── Undo against the API ───────────────────────────────────────
let ids, owner, V, T, combo
const patch = (path, body) => ok(owner.patch('/api' + path, body), path)
const get = path => ok(owner.get('/api' + path), path)
const list = () => ok(owner.get(`/api/bookings?venue_id=${V}&date=${DAY}`), 'the day')
const place = async () => Object.fromEntries((await list()).map(b => [b.guest_name, [b.table_id, b.combination_id, b.starts_at, b.ends_at].join()]))
async function book(guest_name, time, covers, on) {
  const { id } = await ok(owner.post('/api/bookings/admin-override', { venue_id: V, date: DAY, time, covers, table_ids: on.map(l => T[l]), guest_name }), guest_name)
  return id
}
const clear = async () => { for (const b of await list()) await owner.delete('/api/bookings/' + b.id) }
/** Drop `name` on a table row with `shift` minutes as the page does; what undoMove() takes. */
async function drag(name, onto, shift = 0) {
  const day = await list()
  const d = dropOf({ booking: day.find(b => b.guest_name === name), row: { tableId: T[onto] }, mins: shift })
  if (!d.newTable) return { before: d.booking, after: await patch(`/bookings/${d.booking.id}/move`, { table_id: d.booking.table_id, starts_at: d.startsAt }), displaced: [] }
  const res = await patch(`/bookings/${d.booking.id}/relocate`, { target_table_id: d.tableIds[0], starts_at: d.startsAt })
  return { before: d.booking, after: res.moved, others: res.displaced, displaced: res.displaced.map(o => day.find(b => b.id === o.id)) }
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Zqdr Venue', slug: 'zqdr-venue', timezone: 'Europe/London' }), 'venue')).id
  const section = await ok(owner.post(`/api/venues/${V}/sections`, { name: 'Zqdr Room' }), 'section')
  T = {}
  for (const [label, max_covers] of [['T1', 2], ['T2', 4], ['T3', 4], ['T4', 4]]) {
    T[label] = (await ok(owner.post(`/api/venues/${V}/tables`, { label, min_covers: 1, max_covers, section_id: section.id }), label)).id
  }
  combo = await ok(owner.post(`/api/venues/${V}/combinations`, { name: 'T1+T2', min_covers: 3, max_covers: 6, table_ids: [T.T1, T.T2] }), 'combination')
})
after(async () => { await closeApp() })

test('6a: Undo puts back a new table, a new time, and both', async () => {
  for (const [onto, shift] of [['T3', 0], ['T2', 45], ['T3', -60]]) {
    await clear()
    await book('Zqdr Alice', '19:00', 4, ['T2'])
    const was = await place()
    const change = await drag('Zqdr Alice', onto, shift)
    assert.notDeepEqual(await place(), was, 'moved')
    await undoMove({ get, patch }, change)
    assert.deepEqual(await place(), was, onto + ' ' + shift)
  }
  // Dragged out of the Unallocated row: back to it.
  await clear()
  await book('Zqdr Alice', '19:00', 4, [])
  const was = await place()
  const change = await drag('Zqdr Alice', 'T3')
  assert.equal(change.before.table_is_unallocated, true)
  await undoMove({ get, patch }, change)
  assert.deepEqual(await place(), was, 'Unallocated')
})

test('6b: a join is put back as the join, and a single table as the single table', async () => {
  await clear()
  await book('Zqdr Alice', '19:00', 4, ['T1', 'T2'])
  let was = await place()
  assert.ok(was['Zqdr Alice'].includes(combo.id))
  await undoMove({ get, patch }, await drag('Zqdr Alice', 'T3', 30))
  assert.deepEqual(await place(), was)
  // Five on T3 and dropped on T2 become T1 + T2.
  await clear()
  await book('Zqdr Alice', '19:00', 5, ['T3'])
  was = await place()
  const change = await drag('Zqdr Alice', 'T2', 15)
  assert.equal(change.after.combination_id, combo.id)
  await undoMove({ get, patch }, change)
  assert.deepEqual(await place(), was)
})

test('6c: whoever was moved to make room goes back too, also from the old table', async () => {
  await clear()
  await book('Zqdr Alice', '19:00', 4, ['T2'])
  await book('Zqdr Bob', '19:00', 4, ['T3'])
  await book('Zqdr Cat', '19:00', 4, ['T4'])   // so the only room for Bob is Alice's old table
  const was = await place()
  const change = await drag('Zqdr Alice', 'T3')
  assert.deepEqual(change.displaced.map(b => b.guest_name), ['Zqdr Bob'])
  assert.ok((await place())['Zqdr Bob'].startsWith(T.T2))
  await undoMove({ get, patch }, change)
  assert.deepEqual(await place(), was)
})

test('6d: an Undo never takes a table someone else has now', async () => {
  await clear()
  await book('Zqdr Alice', '19:00', 4, ['T2'])
  let change = await drag('Zqdr Alice', 'T3')
  await book('Zqdr New', '19:00', 4, ['T2'])
  let now = await place()
  const refused = (path, body) => owner.patch('/api' + path, body).then(r => { if (r.status >= 400) throw new Error(r.json.error); return r.json })
  await assert.rejects(undoMove({ get, patch: refused }, change), /table is occupied/)
  assert.deepEqual(await place(), now, 'nothing changed')

  // The same when someone had been moved to make room: Dan, later on Alice's
  // old table, leaves Bob only T4.
  await clear()
  await book('Zqdr Alice', '18:00', 4, ['T2'])
  await book('Zqdr Bob', '19:00', 4, ['T3'])
  await book('Zqdr Dan', '20:00', 4, ['T2'])
  change = await drag('Zqdr Alice', 'T3')
  assert.deepEqual(change.others.map(b => [b.guest_name, b.table_id]), [['Zqdr Bob', T.T4]])
  await book('Zqdr New', '18:00', 4, ['T2'])
  now = await place()
  await assert.rejects(undoMove({ get, patch: refused }, change), /Another booking has the old table now/)
  assert.deepEqual(await place(), now, 'nothing changed')
})

test('6e: a booking changed since the drag is left alone, and so is everyone else', async () => {
  // Another screen gave it a new time.
  await clear()
  await book('Zqdr Alice', '19:00', 4, ['T2'])
  let change = await drag('Zqdr Alice', 'T3')
  await patch(`/bookings/${change.after.id}/move`, { table_id: T.T3, starts_at: new Date(new Date(change.after.starts_at).getTime() + 90 * 60_000).toISOString() })
  let now = await place()
  await assert.rejects(undoMove({ get, patch }, change), /Zqdr Alice has been changed since/)
  assert.deepEqual(await place(), now)
  // Someone who made room was given another table.
  await clear()
  await book('Zqdr Alice', '19:00', 4, ['T2'])
  await book('Zqdr Bob', '19:00', 4, ['T3'])
  await book('Zqdr Cat', '19:00', 4, ['T4'])
  change = await drag('Zqdr Alice', 'T3')
  const cat = (await list()).find(b => b.guest_name === 'Zqdr Cat')
  await owner.delete('/api/bookings/' + cat.id)
  await patch(`/bookings/${change.others[0].id}/tables`, { table_id: T.T4 })
  now = await place()
  await assert.rejects(undoMove({ get, patch }, change), /Zqdr Bob has been changed since/)
  assert.deepEqual(await place(), now)
  // A new note or status is no new place.
  await clear()
  await book('Zqdr Alice', '19:00', 4, ['T2'])
  const was = await place()
  change = await drag('Zqdr Alice', 'T3')
  await patch(`/bookings/${change.after.id}/status`, { status: 'arrived' })
  await undoMove({ get, patch }, change)
  assert.deepEqual(await place(), was)
})
