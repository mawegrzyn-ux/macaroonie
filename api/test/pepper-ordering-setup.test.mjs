// How a venue takes online orders, by chat (1 Jan 2027, no migration;
// docs/claude/outstanding/pepper.md 860): the setup read, a postcode and a date checked, tonight
// made longer, and the everyday parts changed, each with Undo. The settings are saved whole, so
// what matters is that nothing else moves. And every venue ranked as Home has them. No model.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
let ids, app, owner, V, V2
const tool = name => audienceTools('staff').find(t => t.name === name)
const ctxOf = (sub = A.owner) => makeContext({
  app, channel: 'staff_chat', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + sub },
  principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
})
const run = (name, input = {}, sub) => tool(name).run(ctxOf(sub), parseInput(tool(name), input))
const card = (name, input = {}, sub) => tool(name).describe(ctxOf(sub), parseInput(tool(name), input))
const undo = (name, out) => tool(name).inverse(ctxOf(), out._undo)
const saved = async () => { const { updated_at: _at, ...s } = (await ok(owner.get('/api/orders/settings/' + V.id))).settings; return s }
const AHEAD = new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10)
const every = (open, close) => [0, 1, 2, 3, 4, 5, 6].map(day => ({ day, windows: [{ open, close }] }))

before(async () => {
  ids = await resetAndSeed()
  app = await getApp()
  owner = as(A.owner, ids.a)
  V = await ok(owner.post('/api/venues', { name: 'Zql First', slug: 'zql-first', timezone: 'Europe/London' }))
  V2 = await ok(owner.post('/api/venues', { name: 'Zql Second', slug: 'zql-second', timezone: 'Europe/London' }))
  await ok(owner.put('/api/orders/settings/' + V.id, {
    is_enabled: true, hours: every('00:00', '00:01'), allow_asap: true, lead_time_mins: 20, slot_interval_mins: 15, max_orders_per_slot: null, max_days_ahead: 7, min_order_pence: 1000,
    payment_methods: ['pay_at_venue'], tips_enabled: true, tip_percents: [10, 15], collection_instructions: 'Ring the bell', delivery_travel_mins: 25, delivery_pay_on_arrival: true, delivery_enabled: true,
    delivery_areas: [{ id: 'a1', name: 'Near', postcodes: ['SG12'], fee_pence: 250, min_order_pence: 1500 }, { id: 'a2', name: '', postcodes: ['SG13 7'], fee_pence: 0 }], phone_orders: false,
  }))
})
after(closeApp)

test('ordering_setup: what guests can have and when, where it delivers, and what stops them', async () => {
  const s = await run('ordering_setup', { venue: V.id, postcode: 'sg12 9dp' })
  assert.match(s.now, /guests can't order yet/); assert.ok(s.what_stops_guests.some(x => /No menu is on the website/.test(x)))
  assert.equal(s.guests_can_have, 'collection or delivery'); assert.equal(s.postcode, 'Yes, to SG12 9DP (Near): £2.50, from £15.00')
  assert.deepEqual(s.delivery.areas, ['Near (1 postcode): £2.50, from £15.00', 'SG13 7: free, from £10.00'])
  assert.deepEqual([s.usual_hours[0], s.times.an_order_takes, s.smallest_order, s.tips, s.ways_to_pay], ['Monday: 00:00 to 00:01', '20 minutes', '£10.00', '10%, 15%', ['Pay at the counter']])
  assert.deepEqual(s.messages, { on_collecting: 'Ring the bell' })
  assert.match((await run('ordering_setup', { venue: V.id, postcode: 'AB1 2CD' })).postcode, /doesn't deliver there/)
  assert.match((await run('ordering_setup', { venue: V.id, date: AHEAD })).that_day, /: 00:00 to 00:01$/)
  await assert.rejects(run('ordering_setup', { venue: V.id }, A.viewer))
})

test('a date closed, then with its own times, then the usual again; nothing else moves; Undo', async () => {
  const was = await saved()
  const c = await card('change_ordering_setup', { venue: V.id, date: { date: AHEAD, name: 'New Year\'s Eve', times: [] } })
  assert.match(c.before[0], /: the usual 00:00 to 00:01$/); assert.match(c.after[0], /\(New Year's Eve\): no online orders$/); assert.match(c.warnings[0], /Table bookings that day are apart/)
  const shut = await run('change_ordering_setup', { ...c.pin, date: { date: AHEAD, name: 'New Year\'s Eve', times: [] } })
  const now = await saved()
  assert.deepEqual(now.special_days, [{ date: AHEAD, name: 'New Year\'s Eve', windows: [], early: false }])
  assert.deepEqual({ ...now, special_days: 0 }, { ...was, special_days: 0 }, 'every other setting is as it was')
  await undo('change_ordering_setup', shut)
  assert.deepEqual(await saved(), was)
  await run('change_ordering_setup', { venue: V.id, date: { date: AHEAD, times: [{ from: '12:00', to: '21:00' }], order_early: true } })
  assert.match((await run('ordering_setup', { venue: V.id, date: AHEAD })).that_day, /12:00 to 21:00$/)
  await assert.rejects(undo('change_ordering_setup', shut), /changed again since/)
  await run('change_ordering_setup', { venue: V.id, date: { date: AHEAD, usual_again: true } })
  assert.deepEqual(await saved(), was)
  await assert.rejects(card('change_ordering_setup', { venue: V.id, date: { date: '2026-01-01', times: [] } }), /gone by/)
  await assert.rejects(card('change_ordering_setup', { venue: V.id, date: { date: AHEAD, times: [{ from: '18:00', to: '01:00' }] } }), /runs past midnight/)
  assert.throws(() => parseInput(tool('change_ordering_setup'), { venue: V.id, date: { date: '2027-02-30', times: [] } }), /no such day/)
})

test('no driver tonight: collection only; a weekday\'s hours, how long and the limits; a card held to what it showed', async () => {
  const was = await saved()
  const c = await card('change_ordering_setup', { venue: V.id, ways: 'collection', weekdays: { days: ['friday', 'saturday'], times: [{ from: '12:00', to: '22:30' }] }, takes_minutes: 35, orders_per_time: 6, smallest_order: 0 })
  assert.deepEqual(c.after, ['Guests can have: collection only', 'Fridays: 12:00 to 22:30', 'Saturdays: 12:00 to 22:30', 'An order takes: 35 minutes', 'Orders for each time: up to 6', 'Smallest order: none'])
  assert.deepEqual(c.lines, ['Guests see it at once', 'It stays like this until somebody changes it back.'])
  const out = await run('change_ordering_setup', { ...c.pin, ways: 'collection', weekdays: { days: ['friday', 'saturday'], times: [{ from: '12:00', to: '22:30' }] }, takes_minutes: 35, orders_per_time: 6, smallest_order: 0 })
  const now = await saved()
  assert.deepEqual([now.delivery_enabled, now.lead_time_mins, now.max_orders_per_slot, now.min_order_pence, now.delivery_areas.length, now.collection_instructions], [false, 35, 6, 0, 2, 'Ring the bell'])
  assert.equal(out.message, 'Changed. Guests see it now. It stays like this until somebody changes it back.'); assert.match(out.to_look_at[0], /still to go out/)
  await undo('change_ordering_setup', out)
  assert.deepEqual(await saved(), was)
  const held = await card('change_ordering_setup', { venue: V.id, takes_minutes: 30 })
  await run('change_ordering_setup', { venue: V.id, takes_minutes: 45 })
  await assert.rejects(run('change_ordering_setup', { ...held.pin, takes_minutes: 30 }), /changed since this card was made/)
  await run('change_ordering_setup', { venue: V.id, takes_minutes: 20 })
  await assert.rejects(card('change_ordering_setup', { venue: V.id, takes_minutes: 20 }), /nothing to change/)
  await assert.rejects(card('change_ordering_setup', { venue: V2.id, ways: 'delivery' }), /Add the postcodes/)
  // Delivery nobody can pay for is never offered: alone it would stop every order.
  const s = await saved(), put = over => ok(owner.put('/api/orders/settings/' + V.id, { ...s, ...over }))
  await put({ delivery_enabled: false, delivery_pay_on_arrival: false })
  await assert.rejects(card('change_ordering_setup', { venue: V.id, ways: 'delivery' }), /can't choose Delivery yet.*stop every order/)
  assert.match((await card('change_ordering_setup', { venue: V.id, ways: 'both' })).warnings[0], /can't choose Delivery yet/)
  await put({ delivery_enabled: true, delivery_pay_on_arrival: false })
  const near = await run('ordering_setup', { venue: V.id, postcode: 'SG12 9DP' })
  assert.match(near.postcode, /^Not yet\. SG12 9DP is in an area .*\(Near: £2\.50, from £15\.00\), but guests can't choose Delivery yet/); assert.match(near.delivery.not_offered_yet, /can't choose Delivery yet/)
  await put({})
  assert.match((await card('change_ordering_setup', { venue: V.id, takes_minutes: 5, ways: 'collection' })).warnings[0], /still to go out/)
  await assert.rejects(card('change_ordering_setup', { venue: V.id, takes_minutes: 5 }, A.operator))
})

test('a change that stops every order says so, and one nobody sees yet doesn\'t say they do', async () => {
  const s = await saved(), put = over => ok(owner.put('/api/orders/settings/' + V.id, { ...s, ...over }))
  const shut = { venue: V.id, weekdays: { days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'], times: [] } }
  const c = await card('change_ordering_setup', shut)
  assert.match(c.warnings[0], /can't order at all with this: There are no ordering hours/); assert.deepEqual(c.lines, [])
  const out = await run('change_ordering_setup', shut)
  assert.match(out.message, /^Changed\. Guests can't order at all with this/); assert.doesNotMatch(out.message, /see it now/)
  await undo('change_ordering_setup', out)
  await put({ is_enabled: false })
  const off = await run('change_ordering_setup', { venue: V.id, days_ahead: 3 })
  assert.match(off.message, /^Changed\. Online ordering is off at Zql First/)
  // A full list of dates: those gone by make room, and with none gone by it says why not.
  const day = n => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10)
  const dates = (from, n) => Array.from({ length: n }, (_, i) => ({ date: day(from + i), name: '', windows: [], early: false }))
  await put({})
  await sql`UPDATE ordering_settings SET special_days = ${sql.json(dates(-30, 60))} WHERE venue_id = ${V.id}`
  await run('change_ordering_setup', { venue: V.id, date: { date: day(50), times: [] } })
  assert.ok((await saved()).special_days.some(d => d.date === day(50)))
  await sql`UPDATE ordering_settings SET special_days = ${sql.json(dates(1, 60))} WHERE venue_id = ${V.id}`
  await assert.rejects(card('change_ordering_setup', { venue: V.id, date: { date: day(80), times: [] } }), /has 60 dates with times of their own already/)
  await put({})
})

test('tonight later, and the usual hours again', async t => {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
  if (clock >= '23:55') return t.skip('five minutes to midnight: there is no later today')
  const c = await card('change_ordering_hours', { venue: V.id, until: '23:58' })
  assert.deepEqual([c.before, c.after], [['Online orders: 00:00 to 00:01'], ['Online orders: 00:00 to 23:58']])
  const out = await run('change_ordering_hours', { ...c.pin, until: '23:58' })
  assert.match((await run('ordering_setup', { venue: V.id })).today, /00:00 to 23:58, made longer for today/)
  await undo('change_ordering_hours', out)
  await assert.rejects(card('change_ordering_hours', { venue: V.id, usual_again: true }), /usual hours today already/)
  await assert.rejects(card('change_ordering_hours', { venue: V.id }), /Until what time/)
  await run('change_ordering_hours', { venue: V.id, until: '23:58' })
  // While today is longer, its hours can't be made shorter here: the longer end would hold.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())
  await assert.rejects(card('change_ordering_setup', { venue: V.id, date: { date: today, times: [{ from: '00:00', to: '00:02' }] } }), /made longer, until 23:58/)
  // Its weekday's hours for good, past that end: nothing would still hold, so it isn't refused.
  const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(today + 'T12:00:00Z').getUTCDay()]
  const later = { venue: V.id, weekdays: { days: [weekday], times: [{ from: '00:00', to: '23:59' }] } }
  assert.match((await card('change_ordering_setup', later)).after[0], /00:00 to 23:59$/)
  await assert.rejects(card('change_ordering_setup', { ...later, weekdays: { days: [weekday], times: [{ from: '00:00', to: '00:02' }] } }), /made longer, until 23:58/)
  // A card about today left until tomorrow does nothing then; nor does one about hours somebody changed since, with its time changed on it or not.
  await assert.rejects(run('change_ordering_hours', { ...c.pin, until: '23:59' }), /changed since this card was made/)
  await assert.rejects(card('change_ordering_hours', { ...c.pin, until: '23:59' }), /changed since this card was made/)
  const back = await run('change_ordering_hours', { venue: V.id, usual_again: true })
  assert.equal(back.today, '00:00 to 00:01')
  await ok(owner.post('/api/orders/pause/' + V.id, { paused: true }))
  assert.ok((await card('change_ordering_hours', { venue: V.id, until: '23:58' })).warnings.some(w => /are paused/.test(w)))
  await ok(owner.post('/api/orders/pause/' + V.id, { paused: false }))
})

test('venues_ranked: the one that needs someone first, and why', async () => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())
  assert.match((await run('venues_ranked')).in_short, /^Nothing has been recorded at any venue yet today/)
  await sql`INSERT INTO ops_task_days (tenant_id, venue_id, day, task_key, area, kind, title, compliance, late_at)
            VALUES (${ids.a}, ${V2.id}, ${today}, 'zql:1', 'food_safety', 'check', 'Fridge check', true, now() - interval '1 hour')`
  const r = await run('venues_ranked')
  assert.equal(r.in_short, 'Needs someone first: Zql Second.'); assert.deepEqual(r.venues[0].needs, ['1 task late'])
  assert.equal(r.venues[0].done_in_time_today, '0% (0 of 1)')
  await assert.rejects(run('venues_ranked', {}, A.operator))
})
