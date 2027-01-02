// A delivery said as one, and where a venue delivers, by chat (1 Jan 2027, no migration;
// docs/claude/outstanding/pepper.md 860): an order that goes out with a driver is sent out, not
// collected, and what is still to take is said; an order for a day to come is found, and asked
// about before it is changed; the areas, their charges and the rules of the road changed, with
// Undo. No model: the tools run as a chat runs them.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
let ids, app, owner, V
const tool = name => audienceTools('staff').find(t => t.name === name)
const ctxOf = (sub = A.owner) => makeContext({
  app, channel: 'staff_chat', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + sub },
  principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
})
const run = (name, input = {}, sub) => tool(name).run(ctxOf(sub), parseInput(tool(name), input))
const card = (name, input = {}, sub) => tool(name).describe(ctxOf(sub), parseInput(tool(name), input))
const undo = (name, out) => tool(name).inverse(ctxOf(), out._undo)
const saved = async () => { const { updated_at: _at, ...s } = (await ok(owner.get('/api/orders/settings/' + V.id))).settings; return s }
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())
const day = n => new Date(Date.parse(TODAY + 'T12:00:00Z') + n * 86400_000).toISOString().slice(0, 10)
const AREAS = [{ id: 'a1', name: 'Near', postcodes: ['SG12'], fee_pence: 250, min_order_pence: 1500 }, { id: 'a2', name: '', postcodes: ['SG13 7'], fee_pence: 0, min_order_pence: null }]

/** An order as the ordering page leaves it. */
async function order(number, { on = TODAY, status = 'ready', fulfilment = 'delivery', paid = 0, name = 'Sam' } = {}) {
  const [o] = await sql`
    INSERT INTO orders (tenant_id, venue_id, order_number, public_token, status, fulfilment, guest_name, guest_email, service_date, promised_at, subtotal_pence, total_pence, paid_pence, payment_method, payment_status, delivery)
    VALUES (${ids.a}, ${V.id}, ${number}, ${crypto.randomUUID()}, ${status}, ${fulfilment}, ${name}, 'sam@example.test', ${on}, ${on + 'T18:00:00Z'}, 2000, 2000, ${paid}, 'pay_at_venue', ${paid ? 'paid' : 'unpaid'},
            ${fulfilment === 'delivery' ? sql.json({ line1: '1 High Street', town: 'Ware', postcode: 'SG12 9DP' }) : null}) RETURNING id`
  return o.id
}

before(async () => {
  ids = await resetAndSeed()
  app = await getApp()
  owner = as(A.owner, ids.a)
  V = await ok(owner.post('/api/venues', { name: 'Zql First', slug: 'zql-first', timezone: 'Europe/London' }))
  const every = [0, 1, 2, 3, 4, 5, 6].map(d => ({ day: d, windows: [{ open: '12:00', close: '21:00' }] }))
  await ok(owner.put('/api/orders/settings/' + V.id, {
    is_enabled: true, hours: every, allow_asap: true, lead_time_mins: 20, slot_interval_mins: 15, max_orders_per_slot: null, max_days_ahead: 7, min_order_pence: 1000,
    payment_methods: ['pay_at_venue'], delivery_enabled: true, delivery_pay_on_arrival: true, delivery_travel_mins: 25, delivery_areas: AREAS, collection_instructions: 'Ring the bell',
  }))
})
after(closeApp)

test('a delivery goes out with the driver: the card, the answer and what is still to take; a collection is collected', async () => {
  await order(14); await order(15, { fulfilment: 'collection', paid: 2000 })
  for (const action of ['collected', 'sent_out']) {
    const c = await card('update_online_order', { venue: V.id, order: '14', action })
    assert.deepEqual([c.title, c.confirmLabel], ['Mark sent out #14?', 'Mark sent out'])
    assert.ok(c.lines.includes('A delivery to 1 High Street, Ware, SG12 9DP'), c.lines.join(' | '))
    assert.match(c.warnings[0], /^£20\.00 is still to take: say how the driver was paid/)
  }
  const out = await run('update_online_order', { venue: V.id, order: '14', action: 'sent_out' })
  assert.equal(out.status, 'sent out'); assert.match(out.to_look_at[0], /still to take/)
  await assert.rejects(card('update_online_order', { venue: V.id, order: '14', action: 'collected' }), /is sent out: it can't be marked sent out/)
  const paid = await card('update_online_order', { venue: V.id, order: '14', action: 'paid_card' })
  assert.equal(paid.title, 'Paid by card to the driver #14?'); assert.ok(paid.lines.includes('£20.00 taken by card by the driver'))
  const collected = await card('update_online_order', { venue: V.id, order: '15', action: 'sent_out' })
  assert.equal(collected.title, 'Mark collected #15?'); assert.equal(collected.warnings, undefined)
  assert.equal((await run('update_online_order', { venue: V.id, order: '15', action: 'collected' })).status, 'collected')
})

test('an order for a day to come: read without its day, and asked about before a change', async () => {
  await order(40, { on: day(5), status: 'placed', name: 'Kim' })
  assert.equal((await run('online_order', { venue: V.id, order: '40' })).name, 'Kim')
  await assert.rejects(card('update_online_order', { venue: V.id, order: '40', action: 'accept' }), new RegExp('No order 40 today\\. There is #40 \\(Kim\\) for .*' + day(5) + '\\): is it that one'))
  await assert.rejects(run('refund_online_order', { venue: V.id, order: '40' }), /No order 40 today/)
  const c = await card('update_online_order', { venue: V.id, order: '40', action: 'accept', date: day(5) })
  assert.ok(c.lines.some(l => /^For /.test(l))); assert.equal(c.pin.date, day(5))
  await assert.rejects(card('update_online_order', { venue: V.id, order: '99', action: 'accept' }), /No order 99 on/)
  assert.match((await run('day_briefing', { venue: V.id })).online_orders.days_to_come[0], /1 order, 1 to accept/)
  assert.equal((await run('online_orders', { venue: V.id, date: day(5) })).days_to_come, undefined, 'the day asked about is not still to come')
  assert.equal((await run('online_orders', { venue: V.id, date: day(6) })).days_to_come.length, 1, 'one before it still is')
  // Two of one name on a day to come: each with its day, so its number isn't taken for today's.
  await order(3, { on: day(4), status: 'placed', name: 'Lee Smith' }); await order(5, { on: day(4), status: 'placed', name: 'Lee Smith' })
  await assert.rejects(run('online_order', { venue: V.id, order: 'smith' }), new RegExp('#3 \\(Lee Smith\\) for .*' + day(4) + '\\), and #5 .*one of those'))
})

test('where it delivers: an area added, one widened, one dearer, one taken off; nothing else moves; Undo', async () => {
  const was = await saved()
  const input = { venue: V.id, areas: [{ add: 'sg14, SG13 8', charge: 3.5, smallest_order: 20, name: 'Out of town' }, { area: 'near', add: 'SG11', charge: 3 }, { area: 'SG13 7', remove: true }] }
  const c = await card('change_delivery', input)
  assert.equal(c.title, 'Change delivery at Zql First?')
  assert.deepEqual(c.before, ['no delivery to SG14, SG13 8', 'Near (SG12): £2.50, from £15.00', 'SG13 7: free, from £10.00'])
  assert.deepEqual(c.after, ['Out of town (SG14, SG13 8): £3.50, from £20.00', 'Near (SG12, SG11): £3.00, from £15.00', 'no delivery to SG13 7'])
  assert.deepEqual(c.lines, ['Guests see it at once', 'It stays like this until somebody changes it back.'])
  const out = await run('change_delivery', { ...input, ...c.pin })
  const now = await saved()
  assert.deepEqual(now.delivery_areas.map(({ id: _id, ...a }) => a), [{ name: 'Near', postcodes: ['SG12', 'SG11'], fee_pence: 300, min_order_pence: 1500 }, { name: 'Out of town', postcodes: ['SG14', 'SG13 8'], fee_pence: 350, min_order_pence: 2000 }])
  assert.deepEqual({ ...now, delivery_areas: 0 }, { ...was, delivery_areas: 0 }, 'every other setting is as it was')
  // What is said of SG13 7 once it is off is what guests there get then.
  assert.match((await run('ordering_setup', { venue: V.id, postcode: 'SG14 1AA' })).postcode, /^Yes, to SG14 1AA \(Out of town\): £3\.50, from £20\.00/)
  await undo('change_delivery', out)
  assert.deepEqual(await saved(), was)
})

test('a postcode moved between areas, in either order; the card says what it costs there before and after; one line an area', async () => {
  const move = async areas => { const c = await card('change_delivery', { venue: V.id, areas }); const out = await run('change_delivery', { venue: V.id, areas }); const now = (await saved()).delivery_areas; await undo('change_delivery', out); return { c, now } }
  for (const areas of [[{ area: 'Near', add: 'SG13 7' }, { area: 'SG13 7', remove: true }], [{ area: 'SG13 7', remove: true }, { area: 'Near', add: 'SG13 7' }]]) {
    const { c, now } = await move(areas)
    assert.deepEqual(now.map(a => [a.name, a.postcodes]), [['Near', ['SG12', 'SG13 7']]])
    assert.ok(c.after.includes('SG13 7: £2.50, from £15.00, in Near'), c.after.join(' | '))
    assert.ok(c.before.includes('Near (SG12): £2.50, from £15.00; SG13 7: free, from £10.00, in SG13 7'), c.before.join(' | '))
  }
  // A part of an area dearer than the rest was not without delivery before, nor is it once that goes.
  const part = { add: 'SG12 7', charge: 4 }, c = await card('change_delivery', { venue: V.id, areas: [part] })
  assert.deepEqual([c.before, c.after], [['SG12 7: £2.50, from £15.00, in Near'], ['SG12 7: £4.00, from £10.00']])
  const made = await run('change_delivery', { venue: V.id, areas: [part] })
  assert.deepEqual((await card('change_delivery', { venue: V.id, areas: [{ area: 'SG12 7', remove: true }] })).after, ['SG12 7: £2.50, from £15.00, in Near'])
  // And the other way round: the wide one taken off, its part still has delivery.
  assert.deepEqual((await card('change_delivery', { venue: V.id, areas: [{ area: 'Near', remove: true }] })).after, ['no delivery to SG12, except SG12 7 (£4.00, from £10.00, in SG12 7)'])
  await undo('change_delivery', made)
  const twice = await card('change_delivery', { venue: V.id, areas: [{ area: 'Near', charge: 3 }, { area: 'near', add: 'SG11' }] })
  assert.deepEqual([twice.before, twice.after], [['Near (SG12): £2.50, from £15.00'], ['Near (SG12, SG11): £3.00, from £15.00']])
  const many = await card('change_delivery', { venue: V.id, areas: [{ add: Array.from({ length: 12 }, (_, i) => 'AL' + (i + 1)).join(','), charge: 3 }] })
  assert.match(many.after[0], /AL9, AL10, AL11, AL12: £3\.00/)
})

test('what can\'t be done is said: no charge, a postcode that isn\'t one or is in two areas, the last area, a name nobody has', async () => {
  const no = (areas, why) => assert.rejects(card('change_delivery', { venue: V.id, areas }), why)
  await no([{ add: 'SG14' }], /What does delivery to SG14 cost the guest/)
  await no([{ add: 'London', charge: 2 }], /isn't a postcode/)
  await no([{ add: 'SG12-SG14', charge: 2 }], /type each one/)
  await no([{ add: 'SG12', charge: 2 }], /SG12 is in two areas/)
  await no([{ area: 'Near', take_off: 'SG14' }], /SG14 isn't in Near: it has SG12/)
  await no([{ area: 'Near', take_off: 'SG12' }], /take the area off instead/)
  await no([{ area: 'Mars', charge: 2 }], /No delivery area called "Mars"/)
  // E1 is never E14: a postcode no area has is said, not matched to a longer one.
  await no([{ area: 'SG1', remove: true }], /No delivery area has SG1\. There is: Near; SG13 7/)
  await no([{ area: 'SG12 7', charge: 4 }], /SG12 7 is part of Near \(SG12\): change that area, or add SG12 7 as one of its own/)
  const named = await run('change_delivery', { venue: V.id, areas: [{ add: 'AL1, AL2', charge: 5, name: 'AL3 and round it' }] })
  assert.match((await card('change_delivery', { venue: V.id, areas: [{ area: 'AL3', charge: 6 }] })).after[0], /^AL3 and round it \(AL1, AL2\): £6\.00/)
  await undo('change_delivery', named)
  await no([{ area: 'Near', add: Array.from({ length: 201 }, (_, i) => 'B' + (i % 99 + 1) + ' ' + (i % 10)).filter((x, i, all) => all.indexOf(x) === i).concat(Array.from({ length: 110 }, (_, i) => 'L' + (i % 11 + 1) + ' ' + (i % 10))).join(',') }], /an area takes 200/)
  await no([{ remove: true }], /Which area\? Near; SG13 7/)
  await no([{ area: 'Near', remove: true }, { area: 'SG13 7', remove: true }], /That is the last area/)
  await no([{ area: 'Near', charge: 2.5 }], /nothing to change/)
  // A whole postcode names the area it falls in.
  assert.match((await card('change_delivery', { venue: V.id, areas: [{ area: 'SG12 9DP', charge: 4 }] })).after[0], /^Near \(SG12\): £4\.00/)
  await assert.rejects(card('change_delivery', { venue: V.id, road_minutes: 30 }, A.operator))
})

test('the road, the most at a time and the driver: nobody able to pay is pointed out; collection only says nobody sees it', async () => {
  const c = await card('change_delivery', { venue: V.id, road_minutes: 35, deliveries_per_time: 4, message: 'We ring the bell.' })
  assert.deepEqual(c.after, ['On the road: 35 minutes', 'Deliveries for each time: up to 4', 'Message about a delivery: We ring the bell.'])
  const off = await card('change_delivery', { venue: V.id, pay_the_driver: false })
  assert.match(off.warnings[0], /can't choose Delivery yet/)
  await ok(owner.post('/api/orders/pause/' + V.id, { paused: true }))
  const both = (await card('change_delivery', { venue: V.id, pay_the_driver: false })).warnings
  assert.ok(/are paused/.test(both[0]) && /can't choose Delivery yet/.test(both[1]), both.join(' | '))
  await ok(owner.post('/api/orders/pause/' + V.id, { paused: false }))
  // Nobody could pay for a delivery already: a new area isn't said to be seen.
  const s = await saved(); await ok(owner.put('/api/orders/settings/' + V.id, { ...s, delivery_pay_on_arrival: false }))
  const unseen = await run('change_delivery', { venue: V.id, areas: [{ add: 'SG14', charge: 3.5 }] })
  assert.match(unseen.message, /^Changed\. Guests can't choose Delivery yet/); assert.doesNotMatch(unseen.message, /see it now/)
  await ok(owner.put('/api/orders/settings/' + V.id, s))
  const ways = await run('change_ordering_setup', { venue: V.id, ways: 'collection' })
  const quietly = await run('change_delivery', { venue: V.id, areas: [{ area: 'Near', charge: 2.75 }] })
  assert.match(quietly.message, /^Changed\. Zql First offers collection only, so no guest sees this until delivery is switched on\./)
  await undo('change_delivery', quietly); await undo('change_ordering_setup', ways)
  assert.equal((await saved()).delivery_enabled, true)
})
