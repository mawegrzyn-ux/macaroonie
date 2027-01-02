// Pepper while the kitchen is working, and what it did (1 Jan 2027, no migration;
// docs/claude/outstanding/pepper.md 860): what is on the screens now, a station closed when
// something breaks and opened again, tickets that didn't print; the changes made through Pepper
// and what waits for the person. No model: the tools run as a chat runs them.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { linkDevice } from './support/devices.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'
import { sequencer } from '../src/services/posSvc.js'
import { ulid } from '../../shared/pos/ids.js'

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
let ids, app, owner, V, n = 0
const st = {}
const tool = name => audienceTools('staff').find(t => t.name === name)
const ctxOf = (sub = A.owner) => makeContext({
  app, channel: 'staff_chat', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + sub },
  principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
})
const run = (name, input = {}, sub) => tool(name).run(ctxOf(sub), parseInput(tool(name), input))
const card = (name, input = {}, sub) => tool(name).describe(ctxOf(sub), parseInput(tool(name), input))
const undo = (name, out) => tool(name).inverse(ctxOf(), out._undo)
const link = (from, to) => ({ from: from?.id || null, to: to.id, targets: [] })
const stations = async () => Object.fromEntries((await ok(owner.get(`/api/pos/venues/${V.id}/setup`))).kds_stations.map(s => [s.name, s]))

/** An online order sent to the kitchen. */
async function order(number, dish, { more = {}, item = {} } = {}) {
  const id = crypto.randomUUID(), at = new Date().toISOString()
  const r = await sequencer(ids.a, V.id).submit({ id: ulid(), venue_id: V.id, device_id: null, staff_id: null, type: 'kitchen.order_in', client_at: at,
    payload: { order: { id: 'web-' + id, order_id: id, number: String(number), guest: 'Sam', items: [{ id: 'i' + ++n, item_id: null, section_id: null, name: dish, qty: 2, ...item }], ...more } } })
  assert.ok(r.ok, r.error)
}

before(async () => {
  ids = await resetAndSeed()
  app = await getApp()
  owner = as(A.owner, ids.a)
  V = await ok(owner.post('/api/venues', { name: 'Zql First', slug: 'zql-first', timezone: 'Europe/London' }))
  for (const [name, kind, settings] of [['Grill', 'prep', { target_mins: 5, late_mins: 9 }], ['Cold', 'prep', {}], ['Pass', 'expo', {}]]) st[name] = await ok(owner.post(`/api/pos/venues/${V.id}/kds-stations`, { name, kind, settings }))
  const flow = (await ok(owner.get(`/api/pos/venues/${V.id}/setup`))).kds_flows[0].id
  await ok(owner.put('/api/pos/kds-flows/' + flow, { links: [link(null, st.Grill), link(st.Grill, st.Pass)], off_station_ids: [st.Cold.id], layout: {}, timers: [] }))
  await linkDevice(owner, V.id, { kind: 'kds', name: 'Line screen' })
})
after(closeApp)

test('kitchen_now: each station\'s tickets, what is late, what is on order, what is for later', async () => {
  const quietNow = await run('kitchen_now', { venue: V.id })
  assert.equal(quietNow.in_short, '0 orders in hand, none late.')
  await order(101, 'Ribs', { more: { allergy: 'Nuts' }, item: { note: 'well done' } })
  await order(102, 'Ribs')
  await order(103, 'Wings', { more: { promised_at: new Date(Date.now() + 5 * 3600_000).toISOString(), fire_at: new Date(Date.now() + 4 * 3600_000).toISOString() } })
  // The first came in 12 minutes ago.
  const [row] = await sql`SELECT id, state FROM kds_orders WHERE tenant_id = ${ids.a} AND state->>'number' = '101'`
  const then = new Date(Date.now() - 12 * 60000).toISOString(), i = row.state.items[0]
  const back = Object.fromEntries(Object.entries(i).map(([k, v]) => [k, /(_at|^since)$/.test(k) && v ? then : v]))
  await sql`UPDATE kds_orders SET state = ${sql.json({ ...row.state, created_at: then, items: [back] })} WHERE id = ${row.id} AND tenant_id = ${ids.a}`
  const out = await run('kitchen_now', { venue: V.id })
  const grill = out.stations.find(s => s.station === 'Grill')
  assert.deepEqual([grill.tickets, grill.late, grill.longest_wait, grill.on_order], [2, 1, '12 minutes', ['4 x Ribs']])
  assert.match(out.late_tickets[0].order, /^#101, Sam, online$/)
  assert.deepEqual([out.late_tickets[0].at, out.late_tickets[0].allergy, out.late_tickets[0].dishes], ['Grill', 'Nuts', ['2 x Ribs, "well done"']])
  assert.equal(out.for_later.length, 1); assert.match(out.for_later[0], /^#103, Sam, online, starts (.+ )?at \d\d:\d\d$/)
  // One for another day says which.
  await order(104, 'Wings', { more: { promised_at: new Date(Date.now() + 47 * 3600_000).toISOString(), fire_at: new Date(Date.now() + 46 * 3600_000).toISOString() } })
  assert.match((await run('kitchen_now', { venue: V.id })).for_later.at(-1), /^#104, Sam, online, starts .*\d.* at \d\d:\d\d$/)
  const one = await run('kitchen_now', { venue: V.id, station: 'grill' })
  assert.deepEqual(one.tickets.map(t => [t.order, !!t.late]), [['#101, Sam, online', true], ['#102, Sam, online', false]])
  await assert.rejects(run('kitchen_now', { venue: V.id }, A.viewer))
})

test('a station closed: where its dishes go, what is on its screen, every other setting kept; Undo opens it', async () => {
  const c = await card('switch_station', { venue: V.id, station: 'grill', in_use: false })
  assert.equal(c.title, 'Close Grill at Zql First?')
  assert.ok(c.lines.some(l => /^Every dish: Pass\. Was: Grill, then Pass\.$/.test(l)), c.lines.join(' | '))
  assert.match(c.warnings[0], /^2 tickets are on its screen now and go on to the next station/); assert.equal(c.warnings.length, 1)
  const before = (await stations()).Grill
  const out = await run('switch_station', { ...c.pin, station: 'grill', in_use: false })
  assert.deepEqual(out.dishes_that_go_another_way, ['Every dish: Pass. Was: Grill, then Pass.']); assert.match(out.to_look_at[0], /^2 tickets were on its screen and have gone on to the next station/)
  const now = (await stations()).Grill
  assert.equal(now.is_active, false); assert.deepEqual({ ...now, is_active: true }, { ...before, is_active: true })
  const closed = await run('kitchen_now', { venue: V.id })
  assert.deepEqual(closed.closed, ['Grill'])
  const pass = closed.stations.find(s => s.station === 'Pass')
  assert.equal(pass.tickets, 2, 'its tickets are at the pass')
  await assert.rejects(card('switch_station', { venue: V.id, station: 'grill', in_use: false }), /closed already/)
  // The Pass is the last one: with it closed too nothing would come in.
  await assert.rejects(card('switch_station', { venue: V.id, station: 'pass', in_use: false }), /no dish would reach any station/)
  assert.equal((await undo('switch_station', out)).message, 'Grill at Zql First is open again.')
  // Two cards made while both were open: the second doesn't close the last one.
  const grill = await card('switch_station', { venue: V.id, station: 'grill', in_use: false }), pass2 = await card('switch_station', { venue: V.id, station: 'pass', in_use: false })
  const closedGrill = await run('switch_station', { ...grill.pin, station: 'grill', in_use: false })
  await assert.rejects(run('switch_station', { ...pass2.pin, station: 'pass', in_use: false }), /no dish would reach any station/)
  // Nor does an Undo, once the other has been closed since.
  const opened = await run('switch_station', { venue: V.id, station: 'grill', in_use: true })
  await run('switch_station', { venue: V.id, station: 'pass', in_use: false })
  await assert.rejects(undo('switch_station', opened), /no dish would reach any station/)
  await run('switch_station', { venue: V.id, station: 'pass', in_use: true })
  assert.ok(closedGrill && c.lines.at(-1) === 'It counts for the next dish sent.')
  assert.match((await card('switch_station', { venue: V.id, station: 'cold', in_use: false })).lines.join(' '), /No dish goes another way/)
  assert.equal((await stations()).Grill.is_active, true)
  await assert.rejects(card('switch_station', { venue: V.id, station: 'grill', in_use: false }, A.operator))
})

test('a dish as its ticket has it: what was asked for, its own allergies, a meal deal\'s parts; the last station on its way closed', async () => {
  await order(201, 'Burger', { item: { options: [{ label: 'No onion' }, { label: 'Gluten free bun' }] } })
  await order(202, 'Burger meal', { item: { parts: [{ name: 'Burger', options: [{ label: 'No cheese' }] }, { name: 'Fries', options: [] }] } })
  // The dish's own allergies are typed on the till's line; an online order has them for the whole order.
  await sql`UPDATE kds_orders SET state = jsonb_set(state, '{items,0,allergies}', '["Sesame"]') WHERE tenant_id = ${ids.a} AND state->>'number' = '201'`
  const dishes = async () => Object.fromEntries((await run('kitchen_now', { venue: V.id, station: 'grill' })).tickets.map(t => [t.order.slice(0, 4), t.dishes[0]]))
  const on = await dishes()
  assert.equal(on['#201'], '2 x Burger (No onion, Gluten free bun), ALLERGY: Sesame'); assert.equal(on['#202'], '2 x Burger meal, with Burger (No cheese), with Fries')
  // Made and waiting at the pass: with the pass closed it is on no screen, so it isn't said to go on to one.
  await sql`UPDATE kds_orders SET state = jsonb_set(state, '{items,0,done}', ${sql.json({ [st.Grill.id]: new Date().toISOString() })}) WHERE tenant_id = ${ids.a} AND state->>'number' = '201'`
  const c = await card('switch_station', { venue: V.id, station: 'pass', in_use: false })
  assert.deepEqual(c.warnings, ['Off every screen at once, made or not, because nothing comes after Pass: 2 x Burger (#201, Sam, online). Tell the kitchen.'])
  // Opened again, a station where nothing is made doesn't ask who makes it.
  const shut = await run('switch_station', { venue: V.id, station: 'pass', in_use: false })
  assert.match((await card('switch_station', { venue: V.id, station: 'pass', in_use: true })).lines.at(-1), /check those orders by hand/)
  await undo('switch_station', shut)
  // Two cards made while both were open: the second would send dishes another way than it showed.
  const held = await card('switch_station', { venue: V.id, station: 'grill', in_use: false })
  const flow = (await ok(owner.get(`/api/pos/venues/${V.id}/setup`))).kds_flows[0], body = { off_station_ids: [], layout: {}, timers: [] }
  await ok(owner.put('/api/pos/kds-flows/' + flow.id, { ...body, links: [link(null, st.Cold), link(st.Cold, st.Grill), link(st.Grill, st.Pass)] }))
  await assert.rejects(run('switch_station', { ...held.pin, station: 'grill', in_use: false }), /The kitchen changed since this card was made/)
  await ok(owner.put('/api/pos/kds-flows/' + flow.id, { ...body, off_station_ids: [st.Cold.id], links: [link(null, st.Grill), link(st.Grill, st.Pass)] }))
})

test('a meal deal\'s part made at a station with nothing after it: gone from every screen, though the deal is still at another', async () => {
  const fryer = await ok(owner.post(`/api/pos/venues/${V.id}/kds-stations`, { name: 'Fryer', kind: 'prep' })), grill2 = await ok(owner.post(`/api/pos/venues/${V.id}/kds-stations`, { name: 'Flat top', kind: 'prep' }))
  await order(301, 'Lunch deal', { item: { qty: 1, parts: [{ name: 'Burger', options: [] }, { name: 'Fries', options: [] }] } })
  // Each part to its own station, and no pass after either.
  const at = id => ({ [id]: ['start'] })
  const [row] = await sql`SELECT id, state FROM kds_orders WHERE tenant_id = ${ids.a} AND state->>'number' = '301'`, i = row.state.items[0]
  const items = [{ ...i, parts: [{ ...i.parts[0], route: at(grill2.id) }, { ...i.parts[1], route: at(fryer.id) }], route: { ...at(grill2.id), ...at(fryer.id) } }]
  await sql`UPDATE kds_orders SET state = ${sql.json({ ...row.state, items })} WHERE id = ${row.id} AND tenant_id = ${ids.a}`
  const c = await card('switch_station', { venue: V.id, station: 'fryer', in_use: false })
  assert.deepEqual(c.warnings, ['Off every screen at once, made or not, because nothing comes after Fryer: 1 x Lunch deal: Fries (#301, Sam, online). Tell the kitchen.'])
})

test('tickets that didn\'t print are printed again: all, one printer\'s, or one', async () => {
  await assert.rejects(card('print_ticket_again', { venue: V.id }), /Every ticket of the last day/)
  const bar = await ok(owner.post(`/api/pos/venues/${V.id}/printers`, { name: 'Bar printer', kind: 'station', connection: 'hub', address: '192.168.1.60' }))
  const job = async (title, status, ago, error = null) => (await sql`INSERT INTO pos_print_jobs (tenant_id, venue_id, printer_id, kind, title, ops, status, error, created_at)
    VALUES (${ids.a}, ${V.id}, ${bar.id}, 'kitchen', ${title}, '[]', ${status}, ${error}, now() - make_interval(mins => ${ago})) RETURNING id`)[0].id
  const a = await job('Order 101', 'failed', 40, 'Out of paper'), b = await job('Order 102', 'failed', 3, 'Out of paper')
  await sql`INSERT INTO pos_print_jobs (tenant_id, venue_id, printer_id, kind, title, ops, status) VALUES (${ids.a}, ${V.id}, ${bar.id}, 'drawer', 'Open drawer', '[]', 'failed')`
  await job('Order 99', 'printed', 50); await job('Order 50', 'failed', 60 * 30)
  await sql`INSERT INTO pos_print_jobs (tenant_id, venue_id, printer_id, kind, title, ops, status) VALUES (${ids.a}, ${V.id}, ${bar.id}, 'test', 'Test', '[]', 'failed')`
  // A busy night: 200 tickets since, and the lost ones are still found.
  await sql`INSERT INTO pos_print_jobs (tenant_id, venue_id, printer_id, kind, title, ops, status) SELECT ${ids.a}, ${V.id}, ${bar.id}, 'kitchen', 'Order ' || n, '[]', 'printed' FROM generate_series(300, 510) n`
  const c = await card('print_ticket_again', { venue: V.id, printer: 'bar' })
  assert.equal(c.title, 'Print these 2 tickets again at Zql First?'); assert.deepEqual([...c.pin.ids].sort(), [a, b].sort())
  assert.match(c.warnings[0], /^One kitchen ticket is more than 15 minutes old/)
  const one = await card('print_ticket_again', { venue: V.id, ticket: '102' })
  assert.deepEqual(one.pin.ids, [b])
  await assert.rejects(card('print_ticket_again', { venue: V.id, ticket: '777' }), /"Order 102", |"Order 102" and/)
  const out = await run('print_ticket_again', c.pin)
  assert.equal(out.printed_again, 2)
  assert.deepEqual((await sql`SELECT status FROM pos_print_jobs WHERE id = ANY(${[a, b]}::uuid[])`).map(r => r.status), ['queued', 'queued'])
  await assert.rejects(run('print_ticket_again', c.pin), /None of those is waiting to be printed again/)
  // The card is for food being cooked now, and with no card (a connected AI app) the age is said before anything prints.
  assert.ok(new Date(c.expiresAt) - Date.now() <= 15 * 60000)
  await sql`UPDATE pos_print_jobs SET status = 'failed' WHERE id = ANY(${[a, b]}::uuid[])`
  await assert.rejects(run('print_ticket_again', { venue: V.id }), /may have made these already: Order 101, sent/)
  assert.deepEqual((await run('print_ticket_again', { venue: V.id, ticket: '102' })).tickets, ['Order 102'])
  assert.equal((await run('print_ticket_again', { venue: V.id, old_too: true })).message, '1 ticket is on the way to the printer.')
})

test('done_by_pepper: your own, a manager\'s view of everyone; waiting_for_me: what the review page has', async () => {
  const mine = await run('done_by_pepper')
  assert.equal(mine.whose, 'your own'); assert.ok(mine.changes.some(c => c.what === 'Printed tickets again'), JSON.stringify(mine.changes))
  assert.ok(mine.changes.every(c => c.when && c.went && c.who === undefined))
  assert.match((await run('done_by_pepper', { day: '2026-01-05' })).message, /No change was made through Pepper on/)
  assert.ok((await run('done_by_pepper', { who: 'all' })).changes.every(c => c.who))
  await assert.rejects(run('done_by_pepper', { who: 'all' }, A.operator), /manager/)
  assert.equal((await run('waiting_for_me')).in_short, 'Nothing is waiting for you.')
  const [conv] = await sql`INSERT INTO ai_conversations (tenant_id, user_sub, channel, title, system_prompt) VALUES (${ids.a}, ${A.owner}, 'staff_chat', 'Points for Sam', 'x') RETURNING id`
  await sql`INSERT INTO ai_pending_actions (tenant_id, conversation_id, tool_use_id, tool, input, card, status, expires_at)
            VALUES (${ids.a}, ${conv.id}, 'tu_1', 'change_points', '{}', ${sql.json({ title: 'Give Sam 50 points?', lines: ['Why: missed'], before: ['0 points'], after: ['50 points'] })}, 'pending', now() + interval '1 day')`
  const w = await run('waiting_for_me')
  assert.equal(w.in_short, '1 thing waits for you.'); assert.deepEqual([w.waiting[0].what, w.waiting[0].after], ['Give Sam 50 points?', ['50 points']])
  assert.ok(w.waiting[0].answer_by)
  assert.equal((await run('waiting_for_me', {}, A.operator)).waiting.length, 0, 'another person\'s card is theirs')
})
