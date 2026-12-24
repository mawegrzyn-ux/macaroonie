// A save sent again after a lost answer (stock outstanding 773, migration 410):
// logging waste, sending stock and an adjustment each carry the key their window
// made (save_key). The same save again answers with the record already made, a
// changed one is refused saying what did get there, two at once make one record,
// and a record undone, reversed or cancelled lets its key go. The plain forms
// say which field their key goes in. The kit's rules for the window are here too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')

let ids, owner, operator, soho, leeds, chicken, trim, gone
const onHand = async (venueId = soho) => (await ok(owner.get('/api/stock/venues/' + venueId))).items.find(i => i.item_id === chicken.id).on_hand
const rows = async table => (await sql`SELECT count(*)::int AS n FROM ${sql(table)} WHERE tenant_id = ${ids.a}`)[0].n

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  operator = as(A.operator, ids.a)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-once', timezone: 'Europe/London', currency: 'GBP' }))).id
  leeds = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds-once', timezone: 'Europe/London', currency: 'GBP' }))).id
  chicken = await ok(owner.post('/api/inventory/items', { name: 'Chicken thighs', base_unit: 'g' }))
  for (const v of [soho, leeds]) {
    await ok(owner.post(`/api/stock/venues/${v}/counts`, { lines: [{ item_id: chicken.id, qty: 20, unit: 'kg' }], counted_at: new Date(Date.now() - 5 * 86400000).toISOString() }))
  }
  const reasons = (await ok(owner.get(`/api/stock/venues/${soho}/waste/pickers`))).reasons
  gone = reasons.find(r => r.name === 'Gone off').id
  trim = reasons.find(r => r.name === 'Trim and peelings').id
})
test.after(async () => { await closeApp() })

test('waste logged again after a lost answer is the entry already made; a changed one is refused with what did get there', async () => {
  const before = await onHand()
  const url = `/api/stock/venues/${soho}/waste`
  const body = { what: 'item', item_id: chicken.id, qty: 2, unit: 'kg', reason_id: gone, note: 'Fridge off', save_key: randomUUID() }
  const first = await operator.post(url, body)
  assert.equal(first.status, 201)
  assert.equal(first.json.again, undefined)
  const second = await operator.post(url, body)
  assert.equal(second.status, 200)
  assert.deepEqual([second.json.id, second.json.again, second.json.can_undo], [first.json.id, true, true])
  assert.deepEqual(second.json.items.map(i => i.qty_base), [2000], 'the whole entry, as when it was logged')
  assert.equal(await onHand(), before - 2000, 'taken off once')
  // Changed since: nothing more is saved, and the words say what is.
  const changed = await operator.post(url, { ...body, qty: 3 })
  assert.deepEqual([changed.status, changed.json.code, changed.json.id], [409, 'saved_before', first.json.id])
  assert.match(changed.json.error, /^Your last try did get there: 2 kg of Chicken thighs is logged as waste\./)
  assert.equal((await operator.post(url, { ...body, reason_id: trim })).status, 409, 'any change counts, not only the amount')
  assert.equal(await onHand(), before - 2000)
  // Undone, its key is free: the changed one is logged.
  await ok(operator.post(`/api/stock/waste/${first.json.id}/undo`, {}))
  const three = await operator.post(url, { ...body, qty: 3 })
  assert.equal(three.status, 201)
  assert.equal(await onHand(), before - 3000)
  // With no key, or a new one, the same waste twice is two entries: two trays can go off alike.
  const { save_key: _none, ...plain } = body
  const n = await rows('stock_waste')
  for (const b of [plain, plain, { ...body, save_key: randomUUID() }]) assert.equal((await operator.post(url, b)).status, 201)
  assert.equal(await rows('stock_waste'), n + 3)
})

test('two of the same save at once make one record, whichever comes first', async () => {
  const n = [await rows('stock_waste'), await rows('stock_transfers'), await rows('stock_adjustments')]
  const waste = { what: 'item', item_id: chicken.id, qty: 100, unit: 'g', reason_id: gone, save_key: randomUUID() }
  const send = { to_venue_id: leeds, lines: [{ item_id: chicken.id, qty: 100, unit: 'g' }], save_key: randomUUID() }
  const adjust = { item_id: chicken.id, qty: -100, unit: 'g', reason: 'Sample or tasting', save_key: randomUUID() }
  for (const [path, body] of [['waste', waste], ['transfers', send], ['adjustments', adjust]]) {
    const both = await Promise.all([1, 2, 3].map(() => owner.post(`/api/stock/venues/${soho}/${path}`, body)))
    assert.deepEqual(both.map(r => r.status).sort(), [200, 200, 201], path + ': ' + JSON.stringify(both.map(r => r.json)))
    assert.equal(new Set(both.map(r => r.json.id)).size, 1)
  }
  assert.deepEqual([await rows('stock_waste'), await rows('stock_transfers'), await rows('stock_adjustments')], n.map(x => x + 1))
})

test('stock sent again after a lost answer is the transfer already made, received since or not; cancelled, its key is free', async () => {
  const before = await onHand()
  const url = `/api/stock/venues/${soho}/transfers`
  const body = { to_venue_id: leeds, lines: [{ item_id: chicken.id, qty: 4, unit: 'kg' }], note: 'For the weekend', save_key: randomUUID() }
  const t = await ok(operator.post(url, body))
  const again = await operator.post(url, body)
  assert.deepEqual([again.status, again.json.id, again.json.number, again.json.again], [200, t.id, t.number, true])
  assert.equal(again.json.lines.length, 1)
  assert.equal(await onHand(), before - 4000)
  const changed = await operator.post(url, { ...body, lines: [{ item_id: chicken.id, qty: 5, unit: 'kg' }] })
  assert.deepEqual([changed.status, changed.json.code, changed.json.id], [409, 'saved_before', t.id])
  assert.match(changed.json.error, new RegExp(`^Your last try did get there: ${t.label} to Leeds is saved, with 4 kg of Chicken thighs\\.`))
  // Received at the other end before the sender tried again: still the one transfer.
  await ok(owner.post(`/api/stock/transfers/${t.id}/receive`, { lines: [{ line_id: t.lines[0].id, qty: 4, unit: 'kg' }] }))
  assert.deepEqual([(await operator.post(url, body)).json.id, await onHand()], [t.id, before - 4000])
  const next = await ok(operator.post(url, { ...body, save_key: randomUUID() }))
  assert.equal(next.number, t.number + 1, 'no number is used up by a save sent again')
  // Cancelled: sending it again is a transfer of its own.
  const key = randomUUID()
  const wrong = await ok(operator.post(url, { ...body, save_key: key }))
  await ok(operator.post(`/api/stock/transfers/${wrong.id}/cancel`, { mistake: true }))
  const right = await operator.post(url, { ...body, save_key: key })
  assert.equal(right.status, 201)
  assert.notEqual(right.json.id, wrong.id)
})

test('an adjustment saved again after a lost answer is the one already made; reversed, its key is free', async () => {
  const before = await onHand()
  const url = `/api/stock/venues/${soho}/adjustments`
  const body = { item_id: chicken.id, qty: -1, unit: 'kg', reason: 'Used for staff food', note: null, save_key: randomUUID() }
  const a = await ok(owner.post(url, body))
  const again = await owner.post(url, body)
  assert.deepEqual([again.status, again.json.id, again.json.again, again.json.item_name, again.json.qty_base], [200, a.id, true, 'Chicken thighs', -1000])
  assert.equal(await onHand(), before - 1000)
  const changed = await owner.post(url, { ...body, qty: 1 })
  assert.deepEqual([changed.status, changed.json.code, changed.json.id], [409, 'saved_before', a.id])
  assert.match(changed.json.error, /^Your last try did get there: 1 kg of Chicken thighs taken off is saved\./)
  await ok(owner.post(`/api/stock/adjustments/${a.id}/reverse`, {}))
  assert.equal((await owner.post(url, { ...body, qty: 1 })).status, 201)
  assert.equal(await onHand(), before + 1000)
})

test('a key is one venue\'s and one group\'s: nobody is answered with another\'s record', async () => {
  const key = randomUUID()
  const body = { item_id: chicken.id, qty: -1, unit: 'kg', reason: 'Used for staff food', save_key: key }
  const a = await ok(owner.post(`/api/stock/venues/${soho}/adjustments`, body))
  const elsewhere = await owner.post(`/api/stock/venues/${leeds}/adjustments`, body)
  assert.equal(elsewhere.status, 409)
  assert.equal(JSON.stringify(elsewhere.json).includes(a.id), false)
  const bOwner = as(B.owner, ids.b)
  const v = await ok(bOwner.post('/api/venues', { name: 'Bath', slug: 'bath-once', timezone: 'Europe/London', currency: 'GBP' }))
  const item = await ok(bOwner.post('/api/inventory/items', { name: 'Beef', base_unit: 'g' }))
  const theirs = await bOwner.post(`/api/stock/venues/${v.id}/adjustments`, { ...body, item_id: item.id })
  assert.equal(theirs.status, 201)
  assert.equal(theirs.json.item_name, 'Beef')
  assert.equal((await owner.post(`/api/stock/venues/${soho}/adjustments`, { ...body, save_key: 'mine' })).status, 400, 'a key is a uuid')
})

test('the plain forms Log waste and Send stock carry a key of their own', async () => {
  for (const key of ['stock_waste', 'stock_transfer']) assert.equal((await ok(owner.get('/api/forms/' + key))).once, 'save_key')
  assert.equal((await ok(owner.get('/api/forms/stock_key_count'))).once, undefined)
})

test('the kit: no answer is a dropped line or a server error, never a refusal; a key is a uuid and new each time', async () => {
  const { noAnswer, savedBefore, newKey } = await import('../../admin/src/components/kit/rules.js')
  assert.deepEqual([null, new TypeError('Failed to fetch'), { status: 502 }, { status: 409 }, { status: 422 }].map(noAnswer), [false, true, true, false, false])
  assert.equal(savedBefore({ status: 409, body: { code: 'saved_before' } }), true)
  assert.equal(savedBefore({ status: 409, body: { code: 'changed_meanwhile' } }), false)
  assert.equal(savedBefore(null), false)
  const [x, y] = [newKey(), newKey()]
  assert.match(x, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.notEqual(x, y)
})
