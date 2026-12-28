// Order approval and splitting (migration 180). Someone who can order
// but has no Order approval sends an order for approval (status
// requested, with the days wanted); a second person with approval changes
// it, places it, splits it into a second request for another day or sends
// it back. A placed purchase order can be split into a second order for
// another day; one the supplier already had goes back to To send as
// amended. Checked here: who may do what, what each step writes, the
// refusals (same day, the whole order, another tenant), and the amended /
// split wording on the purchase order the supplier gets; and Pepper's
// purchasing tools doing the same through the routes. Since 29 Nov 2026 (the
// owner's decision) Purchasing Use is enough to start, fill in and send an
// order for approval and take one's own request back: a Supervisor role with
// Use is checked doing all of it, through the routes and Pepper, and refused
// placing, sending a purchase order, booking a delivery in, prices and
// someone else's request, with words that say Manage is needed.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { addDays } from '../../shared/procurement.js'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput, toolAllowed } from '../src/ai/tools/index.js'
import { FORMS } from '../../shared/forms.js'
import { longDate } from '../src/ai/tools/util.js'

let ids, owner, operator, viewer, otherOwner, supervisor, V, rice, oil, supplier, list
const SUPERVISOR = 'a-supervisor'
const today = new Date().toISOString().slice(0, 10)
const day = n => addDays(today, n)

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  V = filled.ids.venue
  owner = as(A.owner, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  otherOwner = as(B.owner, ids.b)

  // Operators may order but not approve: they send orders for approval.
  const roles = await ok(owner.get('/api/access/roles'))
  const op = roles.find(r => r.key === 'operator')
  await ok(owner.patch(`/api/access/roles/${op.id}`, { permissions: { purchasing_approve: 'none' } }), 'operator role')

  supplier = await ok(owner.post('/api/suppliers', { name: 'Approval Farm', send_method: 'print', lead_days: 1 }), 'supplier')
  rice = await ok(owner.post('/api/inventory/items', { name: 'Jasmine rice', base_unit: 'g' }), 'rice')
  oil = await ok(owner.post('/api/inventory/items', { name: 'Peanut oil', base_unit: 'ml' }), 'oil')
  await ok(owner.post(`/api/inventory/items/${rice.id}/quotes`, { supplier_id: supplier.id, pack_name: 'Sack', pack_qty: 20, pack_unit: 'kg', price: 30 }), 'rice price')
  await ok(owner.post(`/api/inventory/items/${oil.id}/quotes`, { supplier_id: supplier.id, pack_name: 'Tin', pack_qty: 5, pack_unit: 'l', price: 12 }), 'oil price')
  list = await ok(owner.post('/api/purchasing/lists', { name: 'Approval list', venue_ids: [V], item_ids: [rice.id, oil.id] }), 'list')

  // A supervisor: Purchasing Use only (no approval, no setup, so no prices), the owner's report.
  const role = await ok(owner.post('/api/access/roles', { key: 'supervisor', label: 'Supervisor', permissions: { purchasing: 'use', purchasing_approve: 'none', purchasing_setup: 'none' } }), 'supervisor role')
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, ${SUPERVISOR + '@test.local'}, 'viewer', ${SUPERVISOR}, ${role.id})`
  supervisor = as(SUPERVISOR, ids.a)
})
after(closeApp)

let requestId, splitId, poId

test('who may approve: operators order, owners also approve, viewers neither', async () => {
  const opMeta = await ok(operator.get('/api/purchasing/meta'))
  assert.equal(opMeta.can_order, true)
  assert.equal(opMeta.can_approve, false)
  const ownMeta = await ok(owner.get('/api/purchasing/meta'))
  assert.equal(ownMeta.can_approve, true)
  const viewMeta = await ok(viewer.get('/api/purchasing/meta'))
  assert.equal(viewMeta.can_order, false)
  assert.equal(viewMeta.can_approve, false)
})

test('an operator sends an order for approval and can no longer change it', async () => {
  const draft = await ok(operator.post('/api/purchasing/orders', { venue_id: V, list_id: list.id }))
  assert.equal(draft.can_request, true)
  assert.equal(draft.can_place, false)
  requestId = draft.id
  await ok(operator.put(`/api/purchasing/orders/${draft.id}/lines`, { lines: [{ item_id: rice.id, qty: 6 }, { item_id: oil.id, qty: 4 }] }))

  const place = await operator.post(`/api/purchasing/orders/${draft.id}/submit`, {})
  assert.equal(place.status, 403, 'an operator cannot place it')
  assert.equal((await viewer.post(`/api/purchasing/orders/${draft.id}/request`, {})).status, 403, 'a viewer cannot send it')
  assert.equal((await operator.post(`/api/purchasing/orders/${draft.id}/request`, { suppliers: { [supplier.id]: { delivery_date: day(-1) } } })).status, 422, 'a past day is refused')

  const asked = await ok(operator.post(`/api/purchasing/orders/${draft.id}/request`, {
    suppliers: { [supplier.id]: { delivery_date: day(3), notes: 'Back door' } }, note: 'Busy weekend',
  }))
  assert.equal(asked.status, 'requested')
  assert.equal(asked.requested_by, A.operator + '@test.local')
  assert.equal(asked.notes, 'Busy weekend')
  assert.deepEqual(asked.supplier_options, { [supplier.id]: { delivery_date: day(3), notes: 'Back door' } })
  assert.equal(asked.can_edit, false)
  assert.equal(asked.can_withdraw, true, 'the person who asked can take it back')
  assert.equal(asked.items.find(i => i.item_id === rice.id).requested_qty, 6)

  const edit = await operator.put(`/api/purchasing/orders/${draft.id}/lines`, { lines: [{ item_id: rice.id, qty: 9 }] })
  assert.equal(edit.status, 403, 'only an approver changes a request')
  assert.equal((await operator.delete(`/api/purchasing/orders/${draft.id}`)).status, 403)
  assert.equal((await operator.post(`/api/purchasing/orders/${draft.id}/split`, { lines: [{ item_id: rice.id, qty: 1 }], suppliers: {} })).status, 403)

  const waiting = (await ok(owner.get(`/api/purchasing/orders?venue_id=${V}&status=requested`))).filter(o => o.list_id === list.id)
  assert.deepEqual(waiting.map(o => o.id), [draft.id])
  assert.equal(waiting[0].line_count, 2)
})

test('the approver changes the request and splits it into a second order for another day', async () => {
  await ok(owner.put(`/api/purchasing/orders/${requestId}/lines`, { lines: [{ item_id: rice.id, qty: 5 }] }), 'amend')
  const seen = await ok(owner.get(`/api/purchasing/orders/${requestId}`))
  const riceLine = seen.items.find(i => i.item_id === rice.id)
  assert.equal(riceLine.qty, 5)
  assert.equal(riceLine.requested_qty, 6, 'what was asked for still shows')
  assert.equal(seen.can_split, true)

  const sameDay = await owner.post(`/api/purchasing/orders/${requestId}/split`, {
    lines: [{ item_id: rice.id, qty: 2 }], suppliers: { [supplier.id]: { delivery_date: day(3) } },
  })
  assert.equal(sameDay.status, 422, 'the second order must be for another day')
  const whole = await owner.post(`/api/purchasing/orders/${requestId}/split`, {
    lines: [{ item_id: rice.id, qty: 5 }, { item_id: oil.id, qty: 4 }], suppliers: { [supplier.id]: { delivery_date: day(6) } },
  })
  assert.equal(whole.status, 422, 'moving everything is a change of day, not a split')
  const tooMany = await owner.post(`/api/purchasing/orders/${requestId}/split`, {
    lines: [{ item_id: rice.id, qty: 7 }], suppliers: { [supplier.id]: { delivery_date: day(6) } },
  })
  assert.equal(tooMany.status, 422)
  const noDay = await owner.post(`/api/purchasing/orders/${requestId}/split`, { lines: [{ item_id: rice.id, qty: 2 }], suppliers: {} })
  assert.equal(noDay.status, 422)

  const res = await ok(owner.post(`/api/purchasing/orders/${requestId}/split`, {
    lines: [{ item_id: rice.id, qty: 2 }, { item_id: oil.id, qty: 4 }], suppliers: { [supplier.id]: { delivery_date: day(6) } },
  }), 'split')
  splitId = res.new_order_id
  assert.equal(res.order.items.find(i => i.item_id === rice.id).qty, 3)
  assert.equal(res.order.items.find(i => i.item_id === oil.id).qty, 0)

  const second = await ok(owner.get(`/api/purchasing/orders/${splitId}`))
  assert.equal(second.status, 'requested')
  assert.equal(second.split_from, requestId)
  assert.equal(second.requested_by, A.operator + '@test.local')
  assert.equal(second.supplier_options[supplier.id].delivery_date, day(6))
  assert.equal(second.supplier_options[supplier.id].notes, 'Back door', 'the supplier note goes with it')
  assert.deepEqual(second.items.filter(i => i.qty > 0).map(i => [i.item_id, i.qty]).sort(), [[rice.id, 2], [oil.id, 4]].sort())
  assert.equal(second.items.find(i => i.item_id === oil.id).requested_qty, 4)
})

test('the approver sends one back with a note; the operator changes it and sends it again', async () => {
  assert.equal((await owner.post(`/api/purchasing/orders/${splitId}/return`, { note: '' })).status, 400, 'a reason is needed')
  const back = await ok(owner.post(`/api/purchasing/orders/${splitId}/return`, { note: 'Oil is still in stock' }))
  assert.equal(back.status, 'draft')
  assert.equal(back.return_note, 'Oil is still in stock')
  assert.equal(back.returned_by, A.owner + '@test.local')
  const drafts = await ok(operator.get(`/api/purchasing/orders?venue_id=${V}&status=draft`))
  assert.ok(drafts.some(d => d.id === splitId && d.return_note === 'Oil is still in stock'))

  await ok(operator.put(`/api/purchasing/orders/${splitId}/lines`, { lines: [{ item_id: oil.id, qty: 0 }] }))
  const again = await ok(operator.post(`/api/purchasing/orders/${splitId}/request`, { suppliers: { [supplier.id]: { delivery_date: day(6) } } }))
  assert.equal(again.status, 'requested')
  assert.equal(again.return_note, null)

  // Taken back by the person who asked, then sent again.
  const mine = await ok(operator.post(`/api/purchasing/orders/${splitId}/withdraw`, {}))
  assert.equal(mine.status, 'draft')
  await ok(operator.post(`/api/purchasing/orders/${splitId}/request`, { suppliers: { [supplier.id]: { delivery_date: day(6) } } }))
})

test('the approver places the request for the day asked for, and the purchase order records who asked', async () => {
  const placed = await ok(owner.post(`/api/purchasing/orders/${requestId}/submit`, {}), 'place')
  assert.equal(placed.purchase_orders.length, 1)
  const po = placed.purchase_orders[0]
  poId = po.id
  assert.equal(po.delivery_date, day(3), 'the day the request asked for')
  assert.equal(po.requested_by, A.operator + '@test.local')
  const detail = await ok(owner.get(`/api/purchasing/pos/${po.id}`))
  assert.equal(detail.created_by, A.owner + '@test.local')
  assert.equal(detail.notes, 'Back door')
  assert.deepEqual(detail.lines.map(l => [l.item_name, l.qty]), [['Jasmine rice', 3]])
  assert.ok(Array.isArray(detail.delivery_choices) && detail.delivery_choices.length > 1)
  assert.equal((await owner.post(`/api/purchasing/orders/${requestId}/split`, { lines: [{ item_id: rice.id, qty: 1 }], suppliers: { [supplier.id]: { delivery_date: day(8) } } })).status, 409, 'a placed order splits from its purchase order')
})

test('a purchase order splits into a second order for another day; only approvers may', async () => {
  const body = { lines: [], delivery_date: day(5) }
  const d = await ok(owner.get(`/api/purchasing/pos/${poId}`))
  const line = d.lines[0]
  body.lines = [{ id: line.id, qty: 1 }]
  assert.equal((await operator.post(`/api/purchasing/pos/${poId}/split`, body)).status, 403)
  assert.equal((await viewer.post(`/api/purchasing/pos/${poId}/split`, body)).status, 403)
  assert.equal((await operator.post(`/api/purchasing/pos/${poId}/cancel`, {})).status, 403, 'cancelling needs approval too')
  assert.equal((await operator.put(`/api/purchasing/pos/${poId}/lines`, { lines: [{ id: line.id, qty: 2 }] })).status, 403, 'and changing quantities')
  assert.equal((await owner.post(`/api/purchasing/pos/${poId}/split`, { ...body, delivery_date: day(3) })).status, 422, 'same day refused')
  assert.equal((await owner.post(`/api/purchasing/pos/${poId}/split`, { ...body, lines: [{ id: line.id, qty: 3 }] })).status, 422, 'whole order refused')
  assert.equal((await owner.post(`/api/purchasing/pos/${poId}/split`, { ...body, delivery_date: day(-2) })).status, 422, 'past day refused')
  assert.equal((await otherOwner.post(`/api/purchasing/pos/${poId}/split`, body)).status, 404, 'another tenant')

  const res = await ok(owner.post(`/api/purchasing/pos/${poId}/split`, body), 'split po')
  assert.equal(res.was_sent, false)
  assert.deepEqual(res.results, [], 'nothing is sent by itself before the order went out')
  assert.equal(res.po.status, 'to_send')
  assert.deepEqual(res.po.lines.map(l => l.qty), [2])
  assert.equal(res.po.subtotal, 60)
  assert.equal(res.new_po.status, 'to_send')
  assert.equal(res.new_po.delivery_date, day(5))
  assert.equal(res.new_po.split_from, poId)
  assert.equal(res.new_po.requested_by, A.operator + '@test.local')
  assert.deepEqual(res.new_po.lines.map(l => [l.item_name, l.qty, l.price]), [['Jasmine rice', 1, 30]])
  assert.equal(res.new_po.subtotal, 30)
  assert.equal(res.new_po.split_from_po.id, poId)
  assert.deepEqual(res.po.split_into.map(x => x.id), [res.new_po.id])
  const html = await owner.get(`/api/purchasing/pos/${res.new_po.id}/file?format=html`)
  assert.match(html.body, /Split off PO-\d{5} to come on another day/)
})

test('splitting an order the supplier already has sends it back to To send as amended', async () => {
  // Operators can still send an approved order and book deliveries in.
  await ok(operator.post(`/api/purchasing/pos/${poId}/mark-sent`, { via: 'phone' }), 'mark sent')
  const d = await ok(owner.get(`/api/purchasing/pos/${poId}`))
  assert.equal(d.status, 'sent')
  const res = await ok(owner.post(`/api/purchasing/pos/${poId}/split`, { lines: [{ id: d.lines[0].id, qty: 1 }], delivery_date: day(7) }))
  assert.equal(res.was_sent, true)
  assert.equal(res.po.status, 'to_send', 'it goes back to To send')
  assert.ok(res.po.amended_at)
  assert.equal(res.po.amended_by, A.owner + '@test.local')
  assert.equal(res.results.length, 2, 'both copies are listed to send again')
  assert.ok(res.results.every(r => !r.emailed && !r.error), 'a supplier that takes printed orders is not emailed')
  const html = await owner.get(`/api/purchasing/pos/${poId}/file?format=html`)
  assert.match(html.body, /\(amended\)/)
  assert.match(html.body, /replaces any earlier copy/)
  const open = await ok(owner.get(`/api/purchasing/pos?venue_id=${V}&status=to_send`))
  assert.ok(open.find(p => p.id === poId)?.amended_at)
  await ok(operator.post(`/api/purchasing/pos/${poId}/mark-sent`, { via: 'phone' }), 'sent again')

  // A supplier that takes email gets both straight away.
  await ok(owner.patch(`/api/suppliers/${supplier.id}`, { send_method: 'email', email: 'orders@approval.test' }))
  const again = await ok(owner.get(`/api/purchasing/pos/${poId}`))
  const res2 = await ok(owner.post(`/api/purchasing/pos/${poId}/split`, { lines: [{ id: again.lines[0].id, qty: 0.5 }], delivery_date: day(9) }))
  assert.equal(res2.results.length, 2, 'both copies are emailed (or the failure is reported)')
  assert.deepEqual(res2.results.map(r => r.id).sort(), [poId, res2.new_po.id].sort())
})

test('the approver changes the delivery day and the note of a request without ordering it', async () => {
  const ask = async (qty, delivery_date) => {
    const d = await ok(operator.post('/api/purchasing/orders', { venue_id: V, list_id: list.id }))
    await ok(operator.put(`/api/purchasing/orders/${d.id}/lines`, { lines: [{ item_id: rice.id, qty }] }))
    return ok(operator.post(`/api/purchasing/orders/${d.id}/request`, { suppliers: { [supplier.id]: { delivery_date, notes: 'Back door' } } }))
  }
  const path = id => `/api/purchasing/orders/${id}`
  const set = (id, c, who = owner) => who.patch(path(id), { suppliers: { [supplier.id]: c } })
  const detailsOf = o => o.supplier_options[supplier.id]
  const draft = await ok(operator.post('/api/purchasing/orders', { venue_id: V, list_id: null }))
  assert.equal(draft.can_details, false, 'a draft picks its days in the review')
  assert.equal((await set(draft.id, { delivery_date: day(20) })).status, 409)

  const r = await ask(3, day(20))
  assert.equal(r.can_details, false, 'not the person who asked')
  assert.equal((await set(r.id, { delivery_date: day(21) }, operator)).status, 403)
  assert.equal((await set(r.id, { delivery_date: day(21) }, otherOwner)).status, 404)
  assert.equal((await set(r.id, { delivery_date: day(-1) })).status, 422, 'a past day')
  const others = await ok(owner.post('/api/suppliers', { name: 'Not on it', send_method: 'print' }))
  assert.equal((await owner.patch(path(r.id), { suppliers: { [others.id]: { notes: 'Hello' } } })).status, 422, 'nothing on it comes from them')

  // The day alone: the note stays, and the day asked for is kept beside it.
  const moved = await ok(set(r.id, { delivery_date: day(22) }))
  assert.equal(moved.status, 'requested')
  assert.equal(moved.can_details, true)
  assert.deepEqual([detailsOf(moved).delivery_date, detailsOf(moved).asked_date, detailsOf(moved).day_set_by, detailsOf(moved).notes], [day(22), day(20), A.owner + '@test.local', 'Back door'])
  const again = await ok(set(r.id, { delivery_date: day(23) }))
  assert.equal(detailsOf(again).asked_date, day(20), 'still the day first asked for')
  // The note alone leaves the day, and the order's own note stays too.
  const noted = await ok(set(r.id, { notes: 'Side door' }))
  assert.deepEqual([detailsOf(noted).delivery_date, detailsOf(noted).notes], [day(23), 'Side door'])
  assert.equal(noted.notes, r.notes)
  // Back to what was asked for: nothing to say about it any more.
  assert.equal(detailsOf(await ok(set(r.id, { delivery_date: day(20) }))).asked_date, undefined)

  // A suggestion made before the day was picked gives way to it; one made after wins, as everywhere.
  await ok(owner.put(`/api/purchasing/lists/${list.id}/pars`, { pars: [{ item_id: rice.id, venue_id: V, par_base: 60000 }] }))
  await ok(owner.post(`${path(r.id)}/suggest`, { supplier_id: supplier.id, delivery_date: day(25) }))
  assert.equal((await ok(owner.get(path(r.id)))).suggested_for[supplier.id], day(25))
  const picked = await ok(set(r.id, { delivery_date: day(24) }))
  assert.equal(picked.suggested_for[supplier.id], undefined)

  // Ordered with nothing said again: the day and the note saved.
  const placed = await ok(owner.post(`${path(r.id)}/submit`, {}))
  assert.equal(placed.purchase_orders[0].delivery_date, day(24))
  assert.equal((await ok(owner.get(`/api/purchasing/pos/${placed.purchase_orders[0].id}`))).notes, 'Side door')
  assert.equal((await set(r.id, { delivery_date: day(26) })).status, 409, 'ordered already')
})

test('a day the supplier can\'t make needs their agreement, which goes onto the order', async () => {
  const s = await ok(owner.post('/api/suppliers', { name: 'One Day Dairy', send_method: 'print', lead_days: 1, delivery_days: [new Date(day(28) + 'T12:00:00Z').getUTCDay()] }), 'supplier')
  const milk = await ok(owner.post('/api/inventory/items', { name: 'Milk for approval', base_unit: 'ml' }), 'milk')
  await ok(owner.post(`/api/inventory/items/${milk.id}/quotes`, { supplier_id: s.id, pack_name: 'Crate', pack_qty: 10, pack_unit: 'l', price: 9 }), 'milk price')
  const d = await ok(operator.post('/api/purchasing/orders', { venue_id: V, list_id: null }))
  await ok(operator.put(`/api/purchasing/orders/${d.id}/lines`, { lines: [{ item_id: milk.id, qty: 2 }] }))
  await ok(operator.post(`/api/purchasing/orders/${d.id}/request`, { suppliers: { [s.id]: { delivery_date: day(28) } } }))
  const set = c => owner.patch(`/api/purchasing/orders/${d.id}`, { suppliers: { [s.id]: c } })
  const refused = await set({ delivery_date: day(29) })
  assert.equal(refused.status, 422)
  assert.equal(refused.json.code, 'delivery_day')
  const agreed = await ok(set({ delivery_date: day(29), agreed: true, agreed_with: 'Sam' }))
  assert.equal(agreed.supplier_options[s.id].agreed.day_agreed_with, 'Sam')
  assert.equal((await ok(set({ delivery_date: day(29) }))).supplier_options[s.id].agreed.day_agreed_with, 'Sam', 'the agreement stands for its day')
  const placed = await ok(owner.post(`/api/purchasing/orders/${d.id}/submit`, {}), 'ordered without asking again')
  const po = await ok(owner.get(`/api/purchasing/pos/${placed.purchase_orders[0].id}`))
  assert.deepEqual([po.delivery_date, po.day_agreed_with, po.day_agreed_by], [day(29), 'Sam', A.owner + '@test.local'])
})

test('the other tenant can see none of it', async () => {
  assert.equal((await otherOwner.get(`/api/purchasing/orders/${splitId}`)).status, 404)
  assert.equal((await otherOwner.post(`/api/purchasing/orders/${splitId}/return`, { note: 'x' })).status, 404)
  assert.equal((await otherOwner.post(`/api/purchasing/orders/${splitId}/withdraw`, {})).status, 404)
  assert.equal((await otherOwner.post(`/api/purchasing/orders/${splitId}/split`, { lines: [{ item_id: rice.id, qty: 1 }], suppliers: { [supplier.id]: { delivery_date: day(10) } } })).status, 404)
  const theirs = await ok(otherOwner.get('/api/purchasing/orders?status=requested'))
  assert.equal(theirs.length, 0)
})

test('Purchasing Use: a supervisor starts, fills in and sends an order for approval, and takes it back', async () => {
  const meta = await ok(supervisor.get('/api/purchasing/meta'))
  assert.equal(meta.can_draft, true, 'Use fills in orders')
  assert.equal(meta.can_order, false, 'the purchase-order side stays Manage')
  assert.equal(meta.can_approve, false)
  assert.equal(meta.show_prices, false)
  assert.equal((await ok(viewer.get('/api/purchasing/meta'))).can_draft, false, 'View only looks')
  assert.equal((await ok(operator.get('/api/purchasing/meta'))).can_draft, true, 'Manage fills in too')

  const supList = await ok(owner.post('/api/purchasing/lists', { name: 'Supervisor list', venue_ids: [V], item_ids: [rice.id, oil.id] }))
  assert.equal((await viewer.post('/api/purchasing/orders', { venue_id: V, list_id: supList.id })).status, 403, 'a viewer starts nothing')
  const draft = await ok(supervisor.post('/api/purchasing/orders', { venue_id: V, list_id: supList.id }), 'start')
  assert.equal(draft.status, 'draft')
  assert.equal(draft.created_by, SUPERVISOR + '@test.local')
  assert.deepEqual([draft.can_edit, draft.can_request, draft.can_place, draft.can_delete], [true, true, false, true])
  assert.equal(draft.show_prices, false)
  assert.ok(draft.items.every(i => i.quote && !('price' in i.quote)), 'no prices without Supplier orders setup view')

  await ok(supervisor.put(`/api/purchasing/orders/${draft.id}/lines`, { lines: [{ item_id: rice.id, qty: 2 }, { item_id: oil.id, qty: 1 }] }), 'fill in')
  await ok(supervisor.patch(`/api/purchasing/orders/${draft.id}`, { notes: 'For the weekend' }), 'notes')
  await ok(supervisor.delete(`/api/purchasing/orders/${draft.id}/lines/${oil.id}`), 'a line off')
  const basket = await ok(supervisor.post(`/api/purchasing/orders/${draft.id}/reconcile`, { supplier_id: supplier.id, rows: [{ code: 'NO-SUCH-1', qty: 1 }], dry_run: true }), 'a basket checked')
  assert.deepEqual(basket.unknown.map(u => u.code), ['NO-SUCH-1'])
  const suggest = await supervisor.post(`/api/purchasing/orders/${draft.id}/suggest`, { supplier_id: supplier.id })
  assert.equal(suggest.status, 403)
  assert.match(suggest.json.error, /Stock view/, 'past the order guard: Suggest itself needs Stock view')

  // Placing is Order approval's.
  const place = await supervisor.post(`/api/purchasing/orders/${draft.id}/submit`, {})
  assert.equal(place.status, 403)
  assert.equal(place.json.error, 'Only someone with Order approval can do that. Send the order for approval instead.')

  const asked = await ok(supervisor.post(`/api/purchasing/orders/${draft.id}/request`, { suppliers: { [supplier.id]: { delivery_date: day(12) } }, note: 'Please check the rice' }), 'send for approval')
  assert.equal(asked.status, 'requested')
  assert.equal(asked.requested_by, SUPERVISOR + '@test.local')
  assert.deepEqual([asked.can_edit, asked.can_withdraw, asked.can_place, asked.can_delete], [false, true, false, false])
  assert.equal((await supervisor.put(`/api/purchasing/orders/${draft.id}/lines`, { lines: [{ item_id: rice.id, qty: 9 }] })).status, 403, 'a request is the approver\'s to change')

  const back = await ok(supervisor.post(`/api/purchasing/orders/${draft.id}/withdraw`, {}), 'taken back')
  assert.equal(back.status, 'draft')
  assert.equal(back.can_request, true)
  await ok(supervisor.put(`/api/purchasing/orders/${draft.id}/lines`, { lines: [{ item_id: rice.id, qty: 3 }] }), 'changed again')
  await ok(supervisor.post(`/api/purchasing/orders/${draft.id}/request`, { suppliers: { [supplier.id]: { delivery_date: day(12) } } }), 'sent again')

  // Someone else's request: seen, never changed or taken back.
  const theirs = await ok(operator.post('/api/purchasing/orders', { venue_id: V, list_id: supList.id }))
  assert.notEqual(theirs.id, draft.id, 'a new draft: the supervisor\'s is waiting')
  await ok(operator.put(`/api/purchasing/orders/${theirs.id}/lines`, { lines: [{ item_id: oil.id, qty: 2 }] }))
  await ok(operator.post(`/api/purchasing/orders/${theirs.id}/request`, { suppliers: { [supplier.id]: { delivery_date: day(13) } } }))
  const seen = await ok(supervisor.get(`/api/purchasing/orders/${theirs.id}`))
  assert.deepEqual([seen.can_edit, seen.can_withdraw, seen.can_delete], [false, false, false])
  const taken = await supervisor.post(`/api/purchasing/orders/${theirs.id}/withdraw`, {})
  assert.equal(taken.status, 403)
  assert.equal(taken.json.error, 'Only the person who asked, or an approver, can take this request back')
  assert.equal((await supervisor.put(`/api/purchasing/orders/${theirs.id}/lines`, { lines: [{ item_id: oil.id, qty: 5 }] })).status, 403)
  assert.equal((await supervisor.delete(`/api/purchasing/orders/${theirs.id}`)).status, 403)
  assert.equal((await supervisor.post(`/api/purchasing/orders/${theirs.id}/split`, { lines: [{ item_id: oil.id, qty: 1 }], suppliers: {} })).status, 403)
  assert.equal((await supervisor.post(`/api/purchasing/orders/${theirs.id}/return`, { note: 'no' })).status, 403)
  await ok(owner.delete(`/api/purchasing/orders/${theirs.id}`), 'declined')

  // The approver places it; the purchase order side stays Manage.
  const placed = await ok(owner.post(`/api/purchasing/orders/${draft.id}/submit`, {}), 'placed by the approver')
  const po = placed.purchase_orders[0]
  assert.equal(po.requested_by, SUPERVISOR + '@test.local')
  const words = 'Your role can use Supplier orders, but this needs Supplier orders or Order approval at Manage.'
  for (const [what, res] of [
    ['send', await supervisor.post(`/api/purchasing/pos/${po.id}/send`, {})],
    ['mark sent', await supervisor.post(`/api/purchasing/pos/${po.id}/mark-sent`, { via: 'phone' })],
    ['move the day', await supervisor.patch(`/api/purchasing/pos/${po.id}`, { notes: 'x' })],
    ['book in', await supervisor.post(`/api/purchasing/pos/${po.id}/receive`, { lines: [] })],
    ['without an order', await supervisor.post(`/api/purchasing/venues/${V}/deliveries`, { supplier_id: supplier.id, lines: [] })],
    ['invoices waiting', await supervisor.get('/api/purchasing/invoices/waiting')],
  ]) {
    assert.equal(res.status, 403, what)
    assert.equal(res.json.error, words, what)
  }
  for (const [what, res] of [
    ['cancel', await supervisor.post(`/api/purchasing/pos/${po.id}/cancel`, {})],
    ['split', await supervisor.post(`/api/purchasing/pos/${po.id}/split`, { lines: [], delivery_date: day(14) })],
    ['quantities', await supervisor.put(`/api/purchasing/pos/${po.id}/lines`, { lines: [] })],
  ]) assert.equal(res.status, 403, what)
  const poSeen = await ok(supervisor.get(`/api/purchasing/pos/${po.id}`))
  assert.ok(poSeen.lines.every(l => !('price' in l) || l.price == null), 'no prices on the purchase order either')
  // What the supplier said is anyone's to record who fills in orders (the owner's decision, 26 Dec 2026), also on an order they can't change.
  const marked = await ok(supervisor.put(`/api/purchasing/quotes/${poSeen.lines[0].quote_id}/stock`, { until: day(5) }), 'marked by the supervisor')
  assert.deepEqual([marked.out_of_stock_until, marked.out_of_stock_by], [day(5), SUPERVISOR + '@test.local'])
  assert.ok(!('price' in marked), 'no price comes back')
  await ok(supervisor.put(`/api/purchasing/quotes/${poSeen.lines[0].quote_id}/stock`, { until: null }), 'and back in stock')
  assert.equal((await otherOwner.get(`/api/purchasing/orders/${draft.id}`)).status, 404)
})

test('the words: the Access page\'s Purchasing Use line, and Use marks a price out of stock', async () => {
  const purchasing = (await ok(owner.get('/api/access/modules'))).find(m => m.key === 'purchasing')
  assert.equal(purchasing.use, 'Fill in orders and send them for approval, say when a supplier is out of a product, and return goods from a booked-in delivery. '
    + 'Sending orders to suppliers and booking deliveries in need Manage. '
    + 'Placing an order (Manage may place small ones when Supplier orders settings give an amount), sending a return and recording its credit note need Order approval.', 'the credit note is recorded, not sent')
  // Help says marking a price out of stock needs Use on Supplier orders, or Manage on one of the other two.
  const meta = await ok(supervisor.get('/api/purchasing/meta'))
  assert.deepEqual([meta.can_draft, meta.can_order, meta.can_mark_stock], [true, false, true])
  assert.equal((await ok(operator.get('/api/purchasing/meta'))).can_mark_stock, true, 'Purchasing Manage marks it')
})

// ── Pepper ──────────────────────────────────────────────

const quiet = { info() {}, warn() {}, error() {}, debug() {} }

/** A staff tool as the person, the way the staff connector runs it: the card first, then the change. */
async function pepper(sub, name, input) {
  const app = await getApp()
  const ctx = makeContext({
    app, channel: 'staff_mcp', tenantId: ids.a, log: quiet,
    auth: { authorization: 'Bearer test:' + sub }, principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
  })
  const tool = audienceTools('staff').find(t => t.name === name)
  assert.ok(tool, name)
  const parsed = parseInput(tool, input)
  const card = tool.describe ? await tool.describe(ctx, parsed) : null
  return { card, out: await tool.run(ctx, parsed) }
}

async function refused(sub, name, input, status, pattern) {
  await assert.rejects(pepper(sub, name, input), err => {
    assert.equal(err.status, status, err.message)
    if (pattern) assert.match(err.message, pattern)
    return true
  })
}

test('Pepper: an operator sends for approval; the approver splits, sends back and places', async () => {
  const target = { venue_id: V, list: 'Approval list' }
  await refused(A.operator, 'place_order', { ...target, lines: [{ item: 'Jasmine rice', quantity: 4 }] }, 403, /request_order/)

  const asked = await pepper(A.operator, 'request_order', {
    ...target, lines: [{ item: 'Jasmine rice', quantity: 4 }, { item: 'Peanut oil', quantity: 2 }],
    deliveries: [{ supplier: 'Approval Farm', date: day(4) }], note: 'From Pepper',
  })
  assert.equal(asked.card.title, 'Send this order for approval?')
  assert.ok(asked.card.lines.some(l => l.includes('wanted ' + longDate(day(4)))), asked.card.lines.join('\n'))
  assert.equal(asked.out.status, 'waiting for approval')
  const orderId = asked.out.order_id

  const seen = (await pepper(A.operator, 'order_requests', { venue_id: V })).out
  assert.equal(seen.you_can_approve, false)
  const mine = seen.waiting_for_approval.find(o => o.order_id === orderId)
  assert.equal(mine.asked_by, A.operator + '@test.local')
  assert.equal(mine.note, 'From Pepper')
  await refused(A.operator, 'update_order', { order_id: orderId, lines: [{ item: 'Jasmine rice', quantity: 9 }] }, 403, /waiting for approval/)
  await refused(A.operator, 'split_order', { order_id: orderId, lines: [{ item: 'rice', quantity: 1 }], delivery_date: day(6) }, 403)
  await refused(A.operator, 'send_back_order', { order_id: orderId, note: 'no' }, 403)

  const form = (await pepper(A.owner, 'order_form', { order_id: orderId })).out
  assert.equal(form.status, 'waiting for approval, not sent to suppliers')
  assert.ok(form.you_can.some(x => x.includes('place_order')))

  await refused(A.owner, 'split_order', { order_id: orderId, lines: [{ item: 'rice', quantity: 1 }], delivery_date: day(4) }, 422, /another day/)
  const split = await pepper(A.owner, 'split_order', { order_id: orderId, lines: [{ item: 'oil', quantity: 2 }], delivery_date: day(6) })
  assert.ok(split.card.lines.some(l => l.includes('second order ' + longDate(day(6)))), split.card.lines.join('\n'))
  const back = await pepper(A.owner, 'send_back_order', { order_id: split.out.new_order_id, note: 'Oil can wait' })
  assert.match(back.out.message, /Sent back/)

  const placed = await pepper(A.owner, 'place_order', { order_id: orderId })
  assert.ok(placed.card.lines.some(l => l.includes(longDate(day(4)) + ' (as asked)')), placed.card.lines.join('\n'))
  const po = placed.out.purchase_orders[0]
  assert.equal(po.delivery, longDate(day(4)))

  // A placed purchase order: approvers split it, operators can only send it.
  await refused(A.operator, 'split_order', { po: po.po, lines: [{ item: 'rice', quantity: 1 }], delivery_date: day(8) }, 403)
  await refused(A.operator, 'cancel_purchase_order', { po: po.po }, 403)
  const poSplit = await pepper(A.owner, 'split_order', { po: po.po, lines: [{ item: 'rice', quantity: 1 }], delivery_date: day(8) })
  assert.match(po.po, /^Order \d+$/)
  assert.equal(poSplit.card.title, 'Split ' + po.po.replace('Order', 'order') + '?')
  assert.match(poSplit.out.new_po, /^Order \d+$/)
  const marked = await pepper(A.operator, 'send_purchase_order', { po: poSplit.out.new_po, how: 'phone' })
  assert.match(marked.out.message, /Marked as sent/)
})

test('Pepper: Purchasing Use sends an order for approval, fills it in, and is refused placing it', async () => {
  const tool = name => audienceTools('staff').find(t => t.name === name)
  for (const name of ['request_order', 'update_order', 'import_supplier_basket']) {
    assert.equal(toolAllowed(tool(name), { purchasing: 'use' }), true, name + ' is listed for Purchasing Use')
    assert.equal(toolAllowed(tool(name), { purchasing: 'view' }), false, name + ' is not for View')
  }
  assert.equal(toolAllowed(tool('place_order'), { purchasing: 'use' }), false, 'placing is approval\'s')
  assert.equal(toolAllowed(tool('send_purchase_order'), { purchasing: 'use' }), false)
  assert.equal(FORMS.order.edit, 'use', 'the order form opens fillable for Use')

  const target = { venue_id: V, list: 'Supervisor list' }
  await refused(SUPERVISOR, 'place_order', { ...target, lines: [{ item: 'Jasmine rice', quantity: 2 }] }, 403, /request_order/)
  const form = (await pepper(SUPERVISOR, 'order_form', target)).out
  assert.ok(!/needs Purchasing/.test(form.message || ''), 'a draft is opened for them')
  const filled = await pepper(SUPERVISOR, 'update_order', { ...target, lines: [{ item: 'Jasmine rice', quantity: 2 }] })
  assert.match(filled.out.message, /Nothing has gone to suppliers/)
  const asked = await pepper(SUPERVISOR, 'request_order', { ...target, lines: [{ item: 'Peanut oil', quantity: 1 }], deliveries: [{ supplier: 'Approval Farm', date: day(15) }] })
  assert.equal(asked.card.title, 'Send this order for approval?')
  assert.ok(!asked.card.lines.some(l => /£/.test(l)), 'no money on the supervisor\'s card')
  assert.equal(asked.out.status, 'waiting for approval')
  const order = await ok(owner.get(`/api/purchasing/orders/${asked.out.order_id}`))
  assert.equal(order.requested_by, SUPERVISOR + '@test.local')
  assert.deepEqual(order.items.filter(i => i.qty > 0).map(i => [i.name, i.qty]).sort(), [['Jasmine rice', 2], ['Peanut oil', 1]])
  await refused(SUPERVISOR, 'update_order', { order_id: asked.out.order_id, lines: [{ item: 'Jasmine rice', quantity: 4 }] }, 403, /waiting for approval/)
  await refused(A.viewer, 'request_order', { ...target, lines: [{ item: 'Jasmine rice', quantity: 1 }] }, 403, /fill in supplier orders or send them for approval/)
  await ok(owner.delete(`/api/purchasing/orders/${asked.out.order_id}`), 'declined')
})
