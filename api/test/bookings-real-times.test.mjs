// When a booking's guests arrived, sat down and left (migration 454): kept by the
// trigger from the status route and the walk-in, never made up, put right after a
// mis-tap, and real beside planned length in the bookings report. A moment is made
// by moving a booking and the times it has, never by waiting.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { rowsOf } from './support/reports.mjs'

let ids, owner, V, table
const MIN = 60_000
const near = (at, mins, what) => assert.ok(Math.abs(new Date(at) - (Date.now() + mins * MIN)) < 20_000, `${what}: ${at}`)
const row = async id => (await sql`SELECT * FROM bookings WHERE id = ${id}`)[0]
const to = (id, status) => ok(owner.patch(`/api/bookings/${id}/status`, { status }))
/** A booking that started `ago` minutes ago, planned for `long`. */
async function booking(ago = 0, long = 90, over = {}) {
  const at = new Date(Date.now() - ago * MIN)
  const [b] = await sql`
    INSERT INTO bookings (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, status, is_generated)
    VALUES (${ids.a}, ${V}, ${table}, ${at}, ${new Date(+at + long * MIN)}, 2, 'Zqr Guest', ${over.status ?? 'confirmed'}, ${over.is_generated ?? false}) RETURNING id`
  return b.id
}
/** Time passes: everything the booking has is that much older, what a step back set aside too. */
const later = async (id, mins) => {
  const old = at => at && new Date(new Date(at) - mins * MIN)
  const b = await row(id)
  const aside = b.times_undone && Object.fromEntries(Object.entries(b.times_undone).map(([k, v]) => [k, k === 'planned_mins' ? v : old(v)]))
  await sql`UPDATE bookings SET arrived_at = ${old(b.arrived_at)}, seated_at = ${old(b.seated_at)}, left_at = ${old(b.left_at)}, times_undone = ${aside ? sql.json(aside) : null} WHERE id = ${id}`
}
const times = b => [b.arrived_at, b.seated_at, b.left_at].map(x => !!x)

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  await sql`DELETE FROM bookings WHERE venue_id = ${V}`
  table = (await ok(owner.get(`/api/venues/${V}/tables`))).find(t => !t.is_unallocated).id
})
after(closeApp)

test('arrived, seated, left: each has its time, and the plan is the one they sat down with', async () => {
  const id = await booking(10)
  await to(id, 'arrived')
  assert.deepEqual(times(await row(id)), [true, false, false])
  await later(id, 8)
  await to(id, 'seated')
  await sql`UPDATE bookings SET ends_at = ends_at + interval '30 minutes' WHERE id = ${id}`   // stretched during service
  await later(id, 100)
  await to(id, 'checked_out')
  const b = await row(id)
  near(b.arrived_at, -108, 'arrived'); near(b.seated_at, -100, 'seated'); near(b.left_at, 0, 'left')
  assert.equal(b.planned_mins, 90)
  await to(id, 'checked_out')
  near((await row(id)).left_at, 0, 'the same status again changes nothing')
  await sql`DELETE FROM bookings WHERE id = ${id}`
})

test('a status jumped over has no time', async () => {
  const id = await booking(5)
  await to(id, 'seated')
  assert.deepEqual(times(await row(id)), [false, true, false])
  const other = await booking(5)
  await to(other, 'checked_out')
  assert.deepEqual(times(await row(other)), [false, false, true])
})

test('a mis-tap put right within ten minutes keeps the first times; later it is a new time', async () => {
  const id = await booking(20)
  await to(id, 'arrived'); await later(id, 15)
  await to(id, 'seated'); await later(id, 6)
  await to(id, 'confirmed')
  assert.deepEqual(times(await row(id)), [false, false, false], 'a step back clears what comes after it')
  await to(id, 'arrived'); await later(id, 4)
  await to(id, 'seated')
  let b = await row(id)
  near(b.seated_at, -10, 'seated as before'); near(b.arrived_at, -25, 'arrived as before')
  assert.equal(b.planned_mins, 90)
  await to(id, 'arrived')
  b = await row(id)
  assert.deepEqual(times(b), [true, false, false], 'the earlier time stays')
  await later(id, 11)
  await to(id, 'seated')
  near((await row(id)).seated_at, 0, 'after ten minutes')
})

test('cancelled and no-show have no times', async () => {
  for (const s of ['cancelled', 'no_show']) {
    const id = await booking(5)
    await to(id, 'arrived')
    await to(id, s)
    assert.deepEqual(times(await row(id)), [false, false, false], s)
  }
})

test('never made up: a list tidied the next day, a booking typed in afterwards, and test data', async () => {
  const old = await booking(24 * 60)
  for (const s of ['arrived', 'seated', 'checked_out']) await to(old, s)
  const typed = await booking(24 * 60, 90, { status: 'checked_out' })
  const generated = await booking(5, 90, { status: 'seated', is_generated: true })
  for (const id of [old, typed, generated]) assert.deepEqual(times(await row(id)), [false, false, false])
})

test('a walk-in sits down as it is made', async () => {
  const id = await booking(0, 60, { status: 'seated' })
  const b = await row(id)
  near(b.seated_at, 0, 'seated')
  assert.equal(b.planned_mins, 60)
})

test('the report: real beside planned length, over the bookings that have both times', async () => {
  await sql`DELETE FROM bookings WHERE venue_id = ${V}`
  const timed = async (real, planned) => {
    const id = await booking(0, planned)
    await to(id, 'arrived'); await later(id, 10)
    await to(id, 'seated'); await later(id, real)
    await to(id, 'checked_out')
    return id
  }
  await timed(120, 90)
  await timed(60, 90)
  await timed(2, 90)        // seated and left tapped together: no length
  await booking(0)          // nothing tapped
  const day = (await sql`SELECT (starts_at AT TIME ZONE (SELECT timezone FROM venues WHERE id = ${V}))::date::text AS d FROM bookings WHERE venue_id = ${V} ORDER BY starts_at LIMIT 1`)[0].d
  const tomorrow = new Date(Date.parse(day + 'T12:00:00Z') + 86400_000).toISOString().slice(0, 10)
  const r = await ok(owner.post('/api/reports/starter%3Abookings_real_length/run', { params: { period: { from: day, to: tomorrow }, venues: [V] }, fresh: true }))
  const rows = rowsOf(r)
  assert.equal(rows.length, 1, JSON.stringify(rows))
  const x = rows[0]
  assert.equal(x.timed, 2)
  for (const [k, secs] of [['average_planned_length', 5400], ['average_real_length', 5400], ['average_wait', 600]]) assert.ok(Math.abs(x[k] - secs) < 20, k + ' ' + x[k])
})
