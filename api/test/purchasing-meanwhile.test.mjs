// What changed meanwhile (23 Dec 2026). A page works from what it showed; the
// order may have moved on since, by somebody else or by the same person's own
// try whose answer was lost. Checked here:
//   - an order is placed only with the lines its review showed, else 409
//     order_changed and nothing is placed; Pepper's card too;
//   - a split, a part ordered from another supplier and a return, each sent
//     twice with the same body, happen once (409 changed_meanwhile);
//   - a delivery booked in, corrected or changed since the form was opened is
//     refused (409 booked_in, changed_meanwhile), and what was booked in stays;
//   - correcting a delivery keeps its food safety check on the day it came;
//   - a caller that says nothing of what it showed works as before.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp, sql } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { addDays, nowAt, poNumberLabel } from '../../shared/procurement.js'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'

let ids, owner, V, farm, dairy, milk, milkCrate, dairyCrate, oil, oilCase
const day = n => addDays(nowAt('Europe/London').date, n)
const priceOf = async (item, body) => (await ok(owner.post(`/api/inventory/items/${item.id}/quotes`, body), item.name + ' price')).quotes.find(q => q.supplier_id === body.supplier_id)
const refused = async (p, code) => {
  const r = await p
  assert.equal(r.status, 409, r.body)
  assert.equal(r.json?.code, code, r.body)
  return r.json.error
}
const po = id => ok(owner.get(`/api/purchasing/pos/${id}`), 'order')
const amounts = async id => Object.fromEntries((await po(id)).lines.map(l => [l.item_name, Number(l.qty)]))
const check = { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true }

/** A draft with milk and oil on it. */
async function draftOf(milkQty, oilQty) {
  const list = await ok(owner.post('/api/purchasing/lists', { name: 'List ' + Math.random().toString(36).slice(2, 8), venue_ids: [V], item_ids: [milk.id, oil.id] }), 'list')
  const o = await ok(owner.post('/api/purchasing/orders', { venue_id: V, list_id: list.id }), 'draft')
  await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: milk.id, qty: milkQty, quote_id: milkCrate.id }, { item_id: oil.id, qty: oilQty, quote_id: oilCase.id }] }), 'lines')
  return o
}
const submit = (o, body) => owner.post(`/api/purchasing/orders/${o.id}/submit`, { suppliers: { [farm.id]: { delivery_date: day(o.days ?? 5), existing: 'separate' } }, ...body })
const placed = async (milkQty, oilQty, days) => (await ok(submit({ ...(await draftOf(milkQty, oilQty)), days }, {}), 'placed')).purchase_orders[0]
const shown = (milkQty, oilQty) => [{ item_id: milk.id, qty: milkQty, quote_id: milkCrate.id }, { item_id: oil.id, qty: oilQty, quote_id: oilCase.id }]

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  V = filled.ids.venue
  owner = as(A.owner, ids.a)
  farm = await ok(owner.post('/api/suppliers', { name: 'Hill Farm', send_method: 'print', lead_days: 1 }), 'farm')
  dairy = await ok(owner.post('/api/suppliers', { name: 'Vale Dairy', send_method: 'print', lead_days: 1 }), 'dairy')
  milk = await ok(owner.post('/api/inventory/items', { name: 'Whole milk', base_unit: 'ml' }), 'milk')
  oil = await ok(owner.post('/api/inventory/items', { name: 'Frying oil', base_unit: 'ml' }), 'oil')
  milkCrate = await priceOf(milk, { supplier_id: farm.id, pack_name: 'Crate', pack_qty: 10, pack_unit: 'l', price: 8 })
  dairyCrate = await priceOf(milk, { supplier_id: dairy.id, pack_name: 'Crate', pack_qty: 10, pack_unit: 'l', price: 9 })
  oilCase = await priceOf(oil, { supplier_id: farm.id, pack_name: 'Case', pack_qty: 15, pack_unit: 'l', price: 20 })
})
after(closeApp)

test('an order goes out with what its review showed, or not at all', async () => {
  const o = await draftOf(3, 2)
  // Somebody else makes it 9 while the review is open.
  await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: milk.id, qty: 9 }] }), 'changed')
  assert.match(await refused(submit(o, { lines: shown(3, 2) }), 'order_changed'), /nothing was ordered/)
  assert.equal((await ok(owner.get(`/api/purchasing/orders/${o.id}`))).status, 'draft')
  // Another supplier for a line, a line more and a line less count too.
  await refused(submit(o, { lines: shown(9, 2).map(l => (l.item_id === milk.id ? { ...l, quote_id: dairyCrate.id } : l)) }), 'order_changed')
  await refused(submit(o, { lines: shown(9, 2).slice(0, 1) }), 'order_changed')
  await refused(submit(o, { lines: [...shown(9, 2), { item_id: V, qty: 1 }] }), 'order_changed')
  const out = await ok(submit(o, { lines: shown(9, 2) }), 'as shown')
  assert.deepEqual(await amounts(out.purchase_orders[0].id), { 'Whole milk': 9, 'Frying oil': 2 })
})

test('a split sent twice splits once: a placed order, a request, and a part ordered from another supplier', async () => {
  const order = await placed(8, 2, 6)
  const line = (await po(order.id)).lines.find(l => l.item_name === 'Whole milk')
  const split = { lines: [{ id: line.id, qty: 3, of: 8 }], delivery_date: day(9) }
  await ok(owner.post(`/api/purchasing/pos/${order.id}/split`, split), 'split')
  assert.match(await refused(owner.post(`/api/purchasing/pos/${order.id}/split`, split), 'changed_meanwhile'), /Whole milk is 5 now, not 8/)
  assert.deepEqual(await amounts(order.id), { 'Whole milk': 5, 'Frying oil': 2 })

  // Part of it from another supplier; then all of the line, by a split, which leaves none to point at.
  const move = { supplier_id: dairy.id, delivery_date: day(6), separate: true, lines: [{ id: line.id, qty: 2, of: 5 }] }
  await ok(owner.post(`/api/purchasing/pos/${order.id}/move`, move), 'moved')
  await refused(owner.post(`/api/purchasing/pos/${order.id}/move`, move), 'changed_meanwhile')
  const rest = { lines: [{ id: line.id, qty: 3, of: 3 }], delivery_date: day(10) }
  await ok(owner.post(`/api/purchasing/pos/${order.id}/split`, rest), 'the rest split off')
  await refused(owner.post(`/api/purchasing/pos/${order.id}/split`, rest), 'changed_meanwhile')
  assert.deepEqual(await amounts(order.id), { 'Frying oil': 2 })

  const o = await draftOf(8, 2)
  await ok(owner.post(`/api/purchasing/orders/${o.id}/request`, {}), 'asked for')
  const ask = { lines: [{ item_id: milk.id, qty: 3, of: 8 }], suppliers: { [farm.id]: { delivery_date: day(10) } } }
  await ok(owner.post(`/api/purchasing/orders/${o.id}/split`, ask), 'request split')
  assert.match(await refused(owner.post(`/api/purchasing/orders/${o.id}/split`, ask), 'changed_meanwhile'), /5 now, not 8/)
  assert.equal((await ok(owner.get(`/api/purchasing/orders/${o.id}`))).items.find(i => i.item_id === milk.id).qty, 5)
})

test('a return sent twice takes the goods off stock once', async () => {
  const order = await placed(6, 1, 6)
  const { lines } = await po(order.id)
  await ok(owner.post(`/api/purchasing/pos/${order.id}/receive`, { lines: lines.map(l => ({ id: l.id, received_qty: Number(l.qty) })), check }), 'booked in')
  const before = await ok(owner.get(`/api/purchasing/pos/${order.id}/returns`))
  const l = before.lines.find(x => x.item_name === 'Whole milk')
  const body = { lines: [{ po_line_id: l.id, qty: 2, of: l.left, reason: 'damaged' }] }
  assert.equal((await owner.post(`/api/purchasing/pos/${order.id}/returns`, body)).status, 201)
  assert.match(await refused(owner.post(`/api/purchasing/pos/${order.id}/returns`, body), 'changed_meanwhile'), /4 of Whole milk can still go back, not 6/)
  const now = await ok(owner.get(`/api/purchasing/pos/${order.id}/returns`))
  assert.equal(now.returns.length, 1)
  assert.equal(now.lines.find(x => x.id === l.id).left, 4)
})

test('a delivery somebody else booked in, corrected or changed while the form was open is never overwritten', async () => {
  const order = await placed(4, 2, 7)
  const opened = await po(order.id)
  const line = name => opened.lines.find(l => l.item_name === name)
  const came = (milkQty, stamp) => owner.post(`/api/purchasing/pos/${order.id}/receive`, {
    ...(stamp ? { stamp } : {}), check,
    lines: [{ id: line('Whole milk').id, received_qty: milkQty, status: milkQty < 4 ? 'short' : 'ok' }, { id: line('Frying oil').id, received_qty: 2 }],
    ...(stamp === opened.stamp && milkQty === 4 ? { add: [{ item_id: oil.id, quote_id: oilCase.id, received_qty: 1 }] } : {}),
  })
  // A reference typed on it meanwhile is no reason to refuse.
  await ok(owner.patch(`/api/purchasing/pos/${order.id}`, { supplier_ref: 'REF-1' }), 'their reference')
  assert.equal((await po(order.id)).stamp, opened.stamp)
  const first = await ok(came(1, opened.stamp), 'booked in by somebody else')
  assert.match(await refused(came(4, opened.stamp), 'booked_in'), /booked in while you had it open, by /)
  const after = await po(order.id)
  assert.deepEqual(after.lines.map(l => [l.item_name, Number(l.received_qty)]).sort(), [['Frying oil', 2], ['Whole milk', 1]], 'theirs stays, and nothing was added')

  // Two people correct it: the second one is told.
  await ok(came(2, first.stamp), 'corrected')
  assert.match(await refused(came(3, first.stamp), 'booked_in'), /corrected while you had it open/)
  assert.equal(Number((await po(order.id)).lines.find(l => l.id === line('Whole milk').id).received_qty), 2)
  // A caller that sends no stamp corrects it, as before.
  await ok(came(3), 'no stamp')

  // Split while the form was open: 8 can't be booked in on an order of 5.
  const other = await placed(8, 2, 8)
  const was = await po(other.id)
  const l = was.lines.find(x => x.item_name === 'Whole milk')
  await ok(owner.post(`/api/purchasing/pos/${other.id}/split`, { lines: [{ id: l.id, qty: 3, of: 8 }], delivery_date: day(12) }), 'split')
  const all = { stamp: was.stamp, check, lines: was.lines.map(x => ({ id: x.id, received_qty: Number(x.qty) })) }
  assert.match(await refused(owner.post(`/api/purchasing/pos/${other.id}/receive`, all), 'changed_meanwhile'), /changed while you had it open/)
  assert.notEqual((await po(other.id)).status, 'received')
})

test('correcting a delivery later keeps its food safety check on the day the goods came', async () => {
  const order = await placed(4, 2, 7)
  const { lines } = await po(order.id)
  const bookIn = (qty, extra = {}) => ok(owner.post(`/api/purchasing/pos/${order.id}/receive`, { lines: lines.map(l => ({ id: l.id, received_qty: Math.min(qty, Number(l.qty)) })), check, ...extra }), 'booked in')
  assert.equal((await bookIn(4)).delivery_check.delivery_date, day(0))
  // It came the day before yesterday.
  await sql`UPDATE purchase_orders SET received_at = received_at - interval '2 days' WHERE id = ${order.id}`
  await sql`UPDATE fs_delivery_checks SET delivery_date = ${day(-2)}::date, recorded_at = recorded_at - interval '2 days', recorded_by = 'the driver took it' WHERE purchase_order_id = ${order.id}`
  const was = (await po(order.id)).delivery_check
  const { delivery_check: now } = await bookIn(3, { check: { ...check, quality_ok: false, corrective_action: 'Two crates put aside' } })
  assert.deepEqual([now.delivery_date, now.recorded_at, now.recorded_by], [was.delivery_date, was.recorded_at, was.recorded_by])
  assert.deepEqual([now.quality_ok, now.corrective_action], [false, 'Two crates put aside'], 'its answers are the correction\'s')
  // The check taken off on the Food safety page: written again for that day.
  await sql`DELETE FROM fs_delivery_checks WHERE purchase_order_id = ${order.id}`
  assert.equal((await bookIn(3)).delivery_check.delivery_date, day(-2))
  // Pepper's card, with no day given, keeps it too.
  const { card } = await pepper('receive_delivery', { po: poNumberLabel((await po(order.id)).number), lines: [{ item: 'Whole milk', received: 2 }] })
  assert.ok(card.lines.length)
  assert.equal((await po(order.id)).delivery_check.delivery_date, day(-2))
})

// ── Pepper's cards ──

const quiet = { info() {}, warn() {}, error() {}, debug() {} }
/** The card, then Confirm with what the card pinned, as the chat does; `between` runs while the card is on screen. */
async function pepper(name, input, between = null) {
  const ctx = makeContext({
    app: await getApp(), channel: 'staff_mcp', tenantId: ids.a, log: quiet,
    auth: { authorization: 'Bearer test:' + A.owner }, principal: { sub: A.owner, email: A.owner + '@test.local' }, actor: A.owner + '@test.local',
  })
  const tool = audienceTools('staff').find(t => t.name === name)
  const parsed = parseInput(tool, input)
  const card = await tool.describe(ctx, parsed)
  await between?.()
  return { card, out: await tool.run(ctx, parseInput(tool, { ...parsed, ...card.pin })) }
}

test('Pepper orders and books in what the card showed, or says it changed', async () => {
  const o = await draftOf(3, 2)
  const deliveries = [{ supplier: 'Hill Farm', date: day(20) }]
  await assert.rejects(pepper('place_order', { order_id: o.id, deliveries }, () => ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: milk.id, qty: 9 }] }))),
    /changed after the card was shown, so nothing was ordered/)
  const { out } = await pepper('place_order', { order_id: o.id, deliveries })
  const id = out.purchase_orders[0].po_id
  assert.deepEqual(await amounts(id), { 'Whole milk': 9, 'Frying oil': 2 })

  const number = poNumberLabel((await po(id)).number)
  const { lines } = await po(id)
  await assert.rejects(pepper('receive_delivery', { po: number }, () => ok(owner.post(`/api/purchasing/pos/${id}/receive`, { lines: lines.map(l => ({ id: l.id, received_qty: 1 })), check }))),
    /booked in while you had it open/)
  assert.deepEqual((await po(id)).lines.map(l => Number(l.received_qty)), [1, 1])
})
