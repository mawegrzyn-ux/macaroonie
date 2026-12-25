// Pepper for stock, ordering and costing (inventory wave 10; no migration):
// approving a count, adjusting stock, storage areas, closing a period, cost
// alerts seen, a scenario's prices pushed, an allergen difference accepted,
// returns sent and credited, and the order form's Suggest. Checked here, on
// the fixtures' tenant:
//   - each card shows what will change, in names (never an id), and pins a stamp
//     of it: when that changed by Confirm, nothing is done (409); the routes that
//     take a stamp of their own refuse it too;
//   - each refusal is in run() as well as describe() (the staff connector calls
//     run() alone), and the page's permissions hold;
//   - an allergen difference is accepted only as named, on a destructive card, in
//     the staff chat only, into the draft; the rest stays open;
//   - Suggest is kept only on Confirm.
// The evaluation tasks (api/eval/tasks/stock.mjs, purchasing.mjs, costing.mjs)
// run the same tools through the chat and its Confirm.
import test from 'node:test'
import assert from 'node:assert/strict'

const { getApp, as, ok, sql, closeApp } = await import('./support/app.mjs')
const { A } = await import('./support/seed.mjs')
const { cleanTenant } = await import('../eval/harness.mjs')
const { makeContext } = await import('../src/ai/context.js')
const { audienceTools, parseInput, classFor, toolAllowed } = await import('../src/ai/tools/index.js')

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/
const quiet = { info() {}, warn() {}, error() {}, debug() {} }
const mails = []
const realFetch = globalThis.fetch
let t, owner, operator, V, V2, app, item

const tool = name => audienceTools('staff').find(x => x.name === name)
const ctxOf = (sub, channel = 'staff_chat') => makeContext({
  app, channel, tenantId: t.tenantId, log: quiet,
  auth: { authorization: 'Bearer test:' + sub }, principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
})
/** The card, with the input Confirm would run (its pin merged in, as the chat stores it). */
async function card(name, input, sub = A.owner) {
  const ctx = ctxOf(sub)
  const c = await tool(name).describe(ctx, parseInput(tool(name), input))
  const { pin, ...shown } = c
  assert.doesNotMatch(JSON.stringify(shown), UUID, name + ': no ids on the card')
  return { ...shown, lines: c.lines || [], stored: parseInput(tool(name), { ...input, ...pin }), confirm: () => tool(name).run(ctx, parseInput(tool(name), { ...input, ...pin })) }
}
const run = (name, input, sub = A.owner, channel) => tool(name).run(ctxOf(sub, channel), parseInput(tool(name), input))
const clean = out => { const { _undo, ...rest } = out; assert.doesNotMatch(JSON.stringify(rest), UUID, 'no ids in the answer'); return out }
const count = lines => ok(operator.post(`/api/stock/venues/${V.id}/counts`, { lines }))
const onHand = async name => (await ok(owner.get(`/api/stock/venues/${V.id}`))).items.find(i => i.name === name).on_hand

test.before(async () => {
  t = await cleanTenant()
  app = await getApp()
  owner = t.owner
  operator = as(A.operator, t.tenantId)
  V = t.venue; V2 = t.venue2
  item = Object.fromEntries((await ok(owner.get('/api/inventory/items'))).map(i => [i.name, i]))
  await ok(owner.post(`/api/email-templates/settings/${V.id}`, { email_provider: 'sendgrid', provider_api_key: 'SG.wave10-test', from_name: 'Oak', from_email: 'orders@oak.example' }))
  globalThis.fetch = async (url, opts) => {
    if (!String(url).startsWith('https://api.sendgrid.com/')) return realFetch(url, opts)
    mails.push(JSON.parse(opts.body))
    return new Response('', { status: 202, headers: { 'x-message-id': 'sg' + mails.length } })
  }
})
test.after(async () => { globalThis.fetch = realFetch; await closeApp() })

test('the classes, and who the tools are listed for', () => {
  const cls = n => tool(n).class
  assert.deepEqual(['approve_count', 'change_storage_areas', 'close_stock_period', 'mark_cost_alerts_seen', 'push_scenario_prices', 'send_return', 'record_credit_note', 'fill_suggested_order'].map(cls),
    Array(8).fill('consequential'))
  assert.equal(cls('adjust_stock'), 'reversible')
  assert.equal(classFor(tool('accept_allergen_check'), {}), 'destructive')
  assert.equal(tool('accept_allergen_check').chatOnly, true)
  assert.equal(toolAllowed(tool('approve_count'), { stock: 'use' }), false)
  assert.equal(toolAllowed(tool('send_return'), { purchasing: 'manage' }), false, 'sending a return is Order approval')
  assert.equal(toolAllowed(tool('push_scenario_prices'), { recipes: 'manage' }), false)
  assert.equal(toolAllowed(tool('fill_suggested_order'), { purchasing: 'use' }), true)
})

test('approve_count: what was counted against what was expected; a count sent back and counted again is refused', async () => {
  await count([{ item_id: item['Oak Cheddar'].id, qty: 3, unit: 'kg' }, { item_id: item['Oak Rice'].id, qty: 5, unit: 'kg' }])
  const before = await onHand('Oak Cheddar')
  const seen = clean(await run('stock_counts', { venue: V.name }))
  assert.equal(seen.waiting_for_approval.length, 1)
  assert.ok(seen.differences.some(d => /^Oak Cheddar: 3 kg counted, 4 kg expected \(-1 kg/.test(d)), seen.differences.join(' | '))
  assert.equal(seen.you_can_approve, true)
  assert.equal((await run('stock_counts', { venue: V.name }, A.operator)).you_can_approve, false)
  await assert.rejects(card('approve_count', { venue: V.name }, A.operator), /permission/)
  await assert.rejects(run('approve_count', { venue: V.name }, A.operator, 'staff_mcp'), /permission/)
  const old = await card('approve_count', { venue: V.name })
  assert.ok(old.lines.some(l => /^Oak Cheddar: 3 kg counted, 4 kg expected/.test(l)), old.lines.join(' | '))
  // Sent back, counted again and sent in: the card showed another count.
  const [c] = (await ok(owner.get(`/api/stock/venues/${V.id}/counts`))).filter(x => x.status === 'submitted')
  const shown = (await ok(owner.get('/api/stock/counts/' + c.id))).stamp
  await ok(owner.post(`/api/stock/counts/${c.id}/reopen`, {}))
  await ok(owner.put(`/api/stock/counts/${c.id}/lines`, { item_id: item['Oak Cheddar'].id, area_id: null, entries: [{ qty: 3.5, unit: 'kg' }] }))
  await ok(owner.post(`/api/stock/counts/${c.id}/submit`, {}))
  await assert.rejects(old.confirm(), /changed since this card was made/)
  const late = await owner.post(`/api/stock/counts/${c.id}/approve`, { stamp: shown })
  assert.deepEqual([late.status, late.json.code], [409, 'changed_meanwhile'], 'the route refuses the old stamp under its lock')
  assert.equal(await onHand('Oak Cheddar'), before, 'nothing approved')
  const now = await card('approve_count', { venue: V.name, kind: 'key' })
  assert.match(clean(await now.confirm()).message, /^Approved/)
  assert.equal(await onHand('Oak Cheddar'), 3500)
  await assert.rejects(card('approve_count', { venue: V.name }), /No count is waiting/)
})

test('approve_count: the count on the card, though another was sent in since; not over a later count nobody saw', async () => {
  await count([{ item_id: item['Oak Cheddar'].id, qty: 3, unit: 'kg' }])
  const first = await card('approve_count', { venue: V.name })
  assert.ok(first.lines.includes('On hand becomes what was counted'))
  await count([{ item_id: item['Oak Rice'].id, qty: 6, unit: 'kg' }])
  await assert.rejects(card('approve_count', { venue: V.name }), /More than one count is waiting .* Which one\?/)
  await first.confirm()
  assert.equal(await onHand('Oak Cheddar'), 3000)
  const rice = await card('approve_count', { venue: V.name })
  // Somebody with approval counts the rice again meanwhile.
  await ok(owner.post(`/api/stock/venues/${V.id}/counts`, { lines: [{ item_id: item['Oak Rice'].id, qty: 7, unit: 'kg' }] }))
  await assert.rejects(rice.confirm(), /changed since/)
  const again = await card('approve_count', { venue: V.name })
  assert.ok(again.lines.includes('On hand changes only for items the later count didn\'t have'), again.lines.join(' | '))
  assert.match((await again.confirm()).message, /changed only for items/)
  assert.equal(await onHand('Oak Rice'), 7000)
  await assert.rejects(again.confirm(), /isn't waiting for approval any more/)
  await ok(owner.post(`/api/stock/venues/${V.id}/counts`, { lines: [{ item_id: item['Oak Cheddar'].id, qty: 3.5, unit: 'kg' }] }))
})

test('approve_count: a blind count shows nothing expected while it is counted, and the second person rule holds', async () => {
  const s = await ok(owner.get('/api/stock/settings'))
  const body = { second_person_approves: s.second_person_approves, blind_count: s.blind_count, refunds_return_stock: s.refunds_return_stock }
  await ok(owner.put('/api/stock/settings', { ...body, second_person_approves: true, blind_count: true }))
  try {
    const draft = await ok(owner.post(`/api/stock/venues/${V.id}/counts`, { kind: 'full' }))
    await ok(owner.put(`/api/stock/counts/${draft.id}/lines`, { item_id: item['Oak Rice'].id, area_id: null, entries: [{ qty: 4, unit: 'kg' }] }))
    const seen = await run('stock_counts', { venue: V.name })
    assert.equal(seen.being_counted.length, 1)
    assert.doesNotMatch(JSON.stringify(seen), /expected|kg/, 'nothing about its figures')
    await ok(owner.post(`/api/stock/counts/${draft.id}/submit`, { all_zero: true }))
    await assert.rejects(card('approve_count', { venue: V.name }), /second person/)
    await assert.rejects(run('approve_count', { venue: V.name }, A.owner, 'staff_mcp'), /second person/)
    await ok(owner.post(`/api/stock/counts/${draft.id}/cancel`, {}))
  } finally { await ok(owner.put('/api/stock/settings', body)) }
})

test('adjust_stock: now and after, Undo reverses it, and a count since the card refuses it', async () => {
  const was = await onHand('Oak Cheddar')
  const c = await card('adjust_stock', { venue: V.name, item: 'Oak Cheddar', change: 'take_off', qty: 50, unit: 'g', reason: 'Used at a tasting' })
  assert.deepEqual([c.before, c.after], [['On hand: 3.5 kg'], ['On hand: 3.45 kg']])
  const out = clean(await c.confirm())
  assert.equal(await onHand('Oak Cheddar'), was - 50)
  await tool('adjust_stock').inverse(ctxOf(A.owner), out._undo)
  assert.equal(await onHand('Oak Cheddar'), was)
  const old = await card('adjust_stock', { venue: V.name, item: 'Oak Cheddar', change: 'add', qty: 1, unit: 'kg', reason: 'Found one' })
  await ok(owner.post(`/api/stock/venues/${V.id}/counts`, { lines: [{ item_id: item['Oak Cheddar'].id, qty: 4, unit: 'kg' }] }))
  await assert.rejects(old.confirm(), /changed since/)
  assert.equal(await onHand('Oak Cheddar'), 4000)
  await assert.rejects(run('adjust_stock', { venue: V.name, item: 'Oak Cheddar', change: 'add', qty: 1, unit: 'barrel', reason: 'x' }), /no size for barrel/)
  await assert.rejects(run('adjust_stock', { venue: V.name, item: 'Oak Cheddar', change: 'add', qty: 1, reason: 'x' }, A.operator), /permission/)
})

test('change_storage_areas: new, renamed, filled and ordered; what isn\'t named stays', async () => {
  const areas = async () => (await ok(owner.get(`/api/stock/venues/${V.id}/areas`))).map(a => [a.name, a.items.map(i => i.name)])
  const had = await areas()
  assert.deepEqual(had.map(a => a[0]), ['Oak Dry store', 'Oak Walk-in fridge'])
  const input = { venue: V.name, areas: [{ name: 'Oak Freezer', add_items: ['Oak Chicken thighs'] }, { name: 'oak dry store', rename_to: 'Oak Store room', add_items: ['Oak Rice', 'Oak Oil'] }], order: ['Oak Walk-in fridge', 'Oak Freezer'] }
  const c = await card('change_storage_areas', input)
  assert.deepEqual(c.lines, ['New area: Oak Freezer, with Oak Chicken thighs', 'Oak Dry store renamed to Oak Store room', 'Oak Store room: put in Oak Rice, Oak Oil', 'In this order: Oak Walk-in fridge, Oak Freezer, Oak Store room'])
  clean(await c.confirm())
  assert.deepEqual(await areas(), [['Oak Walk-in fridge', had[1][1]], ['Oak Freezer', ['Oak Chicken thighs']], ['Oak Store room', [...had[0][1], 'Oak Rice', 'Oak Oil']]])
  await assert.rejects(c.confirm(), /./, 'the same card again does nothing')
  await assert.rejects(run('change_storage_areas', { venue: V.name, areas: [{ name: 'Oak Cellar', take_out_items: ['Oak Oil'] }] }), /No storage area called/)
  await assert.rejects(run('change_storage_areas', { venue: V.name, areas: [{ name: 'Oak Freezer', rename_to: 'oak store room' }] }), /another area's name now/)
  // Somebody changed the areas since the card.
  const old = await card('change_storage_areas', { venue: V.name, areas: [{ name: 'Oak Freezer', add_items: ['Oak Oil'] }] })
  const freezer = (await ok(owner.get(`/api/stock/venues/${V.id}/areas`))).find(a => a.name === 'Oak Freezer')
  await ok(owner.put(`/api/stock/areas/${freezer.id}/items`, { item_ids: [] }))
  await assert.rejects(old.confirm(), /changed since/)
})

test('close_stock_period: its figures on the card; closed only as shown', async () => {
  await assert.rejects(card('close_stock_period', { venue: V.name }), /no open stock period/)
  const full = await ok(owner.post(`/api/stock/venues/${V.id}/counts`, { kind: 'full' }))
  await ok(owner.put(`/api/stock/counts/${full.id}/lines`, { item_id: item['Oak Cheddar'].id, area_id: null, entries: [{ qty: 3, unit: 'kg' }] }))
  await ok(owner.post(`/api/stock/counts/${full.id}/submit`, { all_zero: true }))
  const appr = await card('approve_count', { venue: V.name, kind: 'full' })
  assert.ok(appr.warnings.some(w => /^Counted as none left: /.test(w)), JSON.stringify(appr.warnings))
  assert.match((await appr.confirm()).message, /ended a stock period/)
  const old = await card('close_stock_period', { venue: V.name })
  assert.match(old.title, /^Close the stock period .* at Oak Ware\?$/)
  await assert.rejects(card('close_stock_period', { venue: V.name }, A.operator), /permission/)
  // Waste logged inside the period moves its figures.
  const [p] = (await ok(owner.get(`/api/stock/venues/${V.id}/periods`))).periods.filter(x => x.status === 'open')
  const { stamp } = await ok(owner.get(`/api/stock/venues/${V.id}/variance?period=${p.id}`))
  const mid = new Date((new Date(p.from_at).getTime() + new Date(p.to_at).getTime()) / 2).toISOString()
  await ok(owner.post(`/api/stock/venues/${V.id}/adjustments`, { item_id: item['Oak Cheddar'].id, qty: -0.3, unit: 'kg', reason: 'Tasting', adjusted_at: mid }))
  await assert.rejects(old.confirm(), /changed since/)
  const late = await owner.post(`/api/stock/periods/${p.id}/close`, { stamp })
  assert.deepEqual([late.status, late.json.code], [409, 'changed_meanwhile'])
  const now = await card('close_stock_period', { venue: V.name })
  assert.match(clean(await now.confirm()).message, /^Closed/)
  assert.equal((await ok(owner.get(`/api/stock/venues/${V.id}/periods`))).periods.find(x => x.id === p.id).status, 'closed')
})

test('mark_cost_alerts_seen: the ones on the card, one venue\'s or one dish\'s', async () => {
  const unseen = async () => (await ok(owner.get('/api/cost-alerts?unseen=1'))).alerts
  const all = await unseen()
  const at = all.filter(a => a.venue === V.name)
  assert.ok(at.length && at.length < all.length, 'alerts at both venues')
  await assert.rejects(run('mark_cost_alerts_seen', {}, A.operator), /permission/)
  const everywhere = await card('mark_cost_alerts_seen', {})
  const c = await card('mark_cost_alerts_seen', { venue: V.name })
  assert.equal(c.lines.length, at.length)
  assert.equal(clean(await c.confirm()).seen, at.length)
  await assert.rejects(everywhere.confirm(), /changed since/, 'the wider card showed alerts seen since')
  const left = await unseen()
  assert.equal(left.length, all.length - at.length)
  assert.ok(left.every(a => a.venue === V2.name))
})

test('push_scenario_prices: every price now and after, into the draft only, refused when the draft moved', async () => {
  const menuId = (await sql`SELECT id FROM menus WHERE tenant_id = ${t.tenantId} AND name = 'Oak Lunch'`)[0].id
  const s = await ok(owner.post('/api/cost-scenarios', { name: 'Up fifty', menu_id: menuId, venue_id: null, revenue_stream_id: null, order_type_id: null, mix_days: 28, notes: null, basis: 'standard',
    changes: [{ what: 'price', applies: 'all', how: 'amount', value: 0.5 }] }))
  const price = async () => (await sql`SELECT i.price_pence FROM menu_items i WHERE i.tenant_id = ${t.tenantId} AND i.name = 'Oak Green Curry'`)[0].price_pence
  const live = JSON.stringify((await sql`SELECT count(*)::int AS n FROM menu_releases WHERE tenant_id = ${t.tenantId}`))
  const was = await price()
  await assert.rejects(run('push_scenario_prices', { scenario: 'Up fifty' }, A.operator), /permission/)
  const old = await card('push_scenario_prices', { scenario: 'Up fifty' })
  assert.ok(old.lines.includes('Oak Green Curry: £13.50 to £14.00'), old.lines.join(' | '))
  await ok(owner.put('/api/cost-scenarios/' + s.id, { name: 'Up fifty', menu_id: menuId, venue_id: null, revenue_stream_id: null, order_type_id: null, mix_days: 28, notes: null, basis: 'standard',
    changes: [{ what: 'price', applies: 'all', how: 'amount', value: 1 }] }))
  await assert.rejects(old.confirm(), /changed since/)
  assert.equal(await price(), was)
  const now = await card('push_scenario_prices', { scenario: 'Up fifty', menu: 'Oak Lunch' })
  assert.match(clean(await now.confirm()).message, /Nothing is live until the menu is published/)
  assert.equal(await price(), was + 100)
  assert.equal(JSON.stringify((await sql`SELECT count(*)::int AS n FROM menu_releases WHERE tenant_id = ${t.tenantId}`)), live, 'nothing published')
  await ok(owner.post(`/api/cost-scenarios/${s.id}/push/undo`, {}))
  assert.equal(await price(), was)
})

test('accept_allergen_check: a check somebody dismissed is opened again first, here and on the route', async () => {
  const r = (await ok(owner.get('/api/allergen-checks'))).rows.find(x => x.dish === 'Oak Pad Thai')
  await ok(owner.post(`/api/allergen-checks/dishes/${r.dish_id}/dismiss`, { fingerprint: r.fingerprint, note: 'Label checked' }))
  await assert.rejects(card('accept_allergen_check', { dish: 'Oak Pad Thai', allergens: ['milk'] }), /dismissed the check of Oak Pad Thai \("Label checked"\)/)
  const res = await owner.post(`/api/allergen-checks/dishes/${r.dish_id}/accept`, { fingerprint: r.fingerprint, allergens: ['milk'] })
  assert.deepEqual([res.status, res.json.code], [409, 'dismissed'])
  await ok(owner.post(`/api/allergen-checks/dishes/${r.dish_id}/reopen`, {}))
})

test('accept_allergen_check: only what was named, every change on the card, in the staff chat, into the draft', async () => {
  const row = async () => (await ok(owner.get('/api/allergen-checks'))).rows.find(r => r.dish === 'Oak Pad Thai')
  const before = await row()
  assert.deepEqual(before.differences.map(d => [d.allergen, d.kind]), [['milk', 'missing'], ['mustard', 'missing_may']])
  await assert.rejects(card('accept_allergen_check', { dish: 'Oak Pad Thai', allergens: ['milk', 'fish'] }), /Fish doesn't differ .* What differs: Milk, Mustard/)
  await assert.rejects(card('accept_allergen_check', { dish: 'Oak Pad Thai', allergens: ['milk'] }, A.operator), /permission/)
  await assert.rejects(run('accept_allergen_check', { dish: 'Oak Pad Thai', allergens: ['milk'] }, A.owner, 'staff_mcp'), /own chat/)
  await assert.rejects(run('accept_allergen_check', { dish: 'Oak Pad Thai', allergens: ['milk'] }), /card first/)
  const c = await card('accept_allergen_check', { dish: 'Oak Pad Thai', allergens: ['milk'] })
  assert.deepEqual([c.before, c.after], [['Milk: not declared'], ['Milk: contains']])
  assert.ok(c.lines.some(l => /Not changed, and noted as left by you: Mustard/.test(l)), c.lines.join(' | '))
  assert.doesNotMatch(JSON.stringify([c.title, c.lines, c.warnings]), /safe|free from/i)
  // What the dish declares changed since the card.
  await ok(owner.post('/api/allergen-checks/dishes/' + before.dish_id + '/accept', { fingerprint: before.fingerprint, allergens: ['mustard'] }))
  await assert.rejects(c.confirm(), /changed since/)
  assert.deepEqual((await row()).declared, { gluten: 'may_contain', mustard: 'may_contain' })
  const now = await card('accept_allergen_check', { dish: 'Oak Pad Thai', allergens: ['milk'] })
  clean(await now.confirm())
  const after = await row()
  assert.equal(after.declared.milk, 'contains')
  assert.equal(after.live_declared?.milk, undefined, 'guests are told only once it is published')
})

/** A return of one pack from the first of the fixtures' deliveries that has one left to return. */
async function aReturn() {
  for (const po of (await ok(owner.get('/api/purchasing/pos'))).filter(p => p.status === 'received')) {
    const line = (await ok(owner.get(`/api/purchasing/pos/${po.id}/returns`))).lines.find(l => l.left > 0)
    if (line) return ok(owner.post(`/api/purchasing/pos/${po.id}/returns`, { lines: [{ po_line_id: line.id, qty: 1, reason: 'quality' }] }))
  }
}

test('send_return and record_credit_note: emailed once, credited as said, changed without losing what wasn\'t said', async () => {
  const r = await aReturn()
  await assert.rejects(card('send_return', { return: r.label }, A.viewer), /permission/)
  const phoned = await card('send_return', { supplier: 'Oak Fresh', how: 'phone' })
  const mail = await card('send_return', { return: r.label })
  assert.equal(mail.lines[0], 'To orders@oak.test')
  const n = mails.length
  assert.equal(clean(await mail.confirm()).status, 'Sent')
  assert.equal(mails.length, n + 1)
  await assert.rejects(phoned.confirm(), /changed since|nothing to mark sent/)
  const list = clean(await run('supplier_returns', { status: 'owed' }))
  assert.deepEqual(list.returns.map(x => [x.return, x.status]), [[r.label, 'Sent']])
  assert.match(list.returns[0].credit_expected, /^£/)

  await assert.rejects(card('record_credit_note', { return: r.label, credit_note: 'CN 7', date: '2099-01-01' }), /after today/)
  await assert.rejects(card('record_credit_note', { return: r.label, credit_note: 'CN 7', date: '2026-02-31' }), /no such day/)
  const c = await card('record_credit_note', { supplier: 'Oak Fresh', credit_note: 'CN 7', date: t.today, amount: 1 })
  assert.ok(c.warnings.some(w => /less than expected$/.test(w)), JSON.stringify(c.warnings))
  assert.ok(c.lines.includes('Amount: £1.00 before VAT'), c.lines.join(' | '))
  // Another return of theirs since: the card still means the one it showed.
  const other = await aReturn()
  await assert.rejects(card('record_credit_note', { supplier: 'Oak Fresh', credit_note: 'X' }), /2 returns: .*, open .*, sent /)
  clean(await c.confirm())
  const [done] = await sql`SELECT venue_id FROM ai_actions WHERE tenant_id = ${t.tenantId} AND tool = 'record_credit_note' ORDER BY created_at DESC LIMIT 1`
  assert.equal(done.venue_id, V.id, 'Done by Pepper finds it by its venue')
  await ok(owner.post(`/api/purchasing/returns/${other.id}/cancel`, {}))
  const one = () => ok(owner.get('/api/purchasing/returns/' + r.id))
  assert.deepEqual([(await one()).status, (await one()).credit_note_number, (await one()).credit_amount], ['credited', 'CN 7', 1])
  await assert.rejects(c.confirm(), /changed since/)
  // Changed by its number: the date and the amount not said stay.
  const again = await card('record_credit_note', { return: r.label, credit_note: 'CN 70' })
  assert.deepEqual(again.before.length, again.after.length)
  await again.confirm()
  const last = await one()
  assert.deepEqual([last.credit_note_number, last.credit_note_date, last.credit_amount], ['CN 70', t.today, 1])
  await assert.rejects(card('send_return', { return: r.label }), /credited, so there is nothing to email/)
})

test('fill_suggested_order: the amounts on the card, kept only on Confirm, over what the order held then', async () => {
  const kept = async () => (await sql`SELECT count(*)::int AS n FROM supply_order_suggestions WHERE tenant_id = ${t.tenantId}`)[0].n
  const list = await ok(owner.post('/api/purchasing/lists', { name: 'Wave ten', venue_ids: [V.id], item_ids: [item['Oak Oil'].id, item['Oak Rice'].id] }))
  await ok(owner.put(`/api/purchasing/lists/${list.id}/pars`, { pars: [{ item_id: item['Oak Oil'].id, venue_id: V.id, par_base: 60000 }] }))
  const n = await kept()
  const input = { venue_id: V.id, list: 'Wave ten', supplier: 'Oak Fresh Co', items: ['Oak Oil'] }
  await assert.rejects(card('fill_suggested_order', input, A.viewer), /permission/)
  const old = await card('fill_suggested_order', input)
  assert.ok(old.lines.some(l => /^Oak Oil: \d+ x /.test(l)), old.lines.join(' | '))
  assert.equal(await kept(), n, 'a card keeps nothing')
  const order = await ok(owner.get('/api/purchasing/orders/' + old.stored.order_id))
  const oil = async () => (await ok(owner.get('/api/purchasing/orders/' + order.id))).items.find(i => i.name === 'Oak Oil')
  await ok(owner.put(`/api/purchasing/orders/${order.id}/lines`, { lines: [{ item_id: item['Oak Oil'].id, qty: 1 }] }))
  await assert.rejects(old.confirm(), /changed since/)
  assert.deepEqual([(await oil()).qty, await kept()], [1, n])
  const now = await card('fill_suggested_order', input)
  assert.ok(now.lines.some(l => /^Oak Oil: 1 to \d+ x /.test(l)), now.lines.join(' | '))
  clean(await now.confirm())
  const line = await oil()
  assert.ok(line.qty > 1)
  assert.equal(line.suggestion.qty, line.qty, 'kept beside the line, as the page keeps it')
  assert.equal(await kept(), n + 1)
  await assert.rejects(card('fill_suggested_order', input), /already has what would be suggested/)
  // A line somebody changed at the same moment isn't written over.
  const clash = await owner.put(`/api/purchasing/orders/${order.id}/lines`, { lines: [{ item_id: item['Oak Oil'].id, qty: 9 }], shown: [{ item_id: item['Oak Oil'].id, qty: 2.5 }] })
  assert.deepEqual([clash.status, clash.json.code], [409, 'order_changed'])
})
