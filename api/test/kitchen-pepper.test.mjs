// Pepper and the kitchen flow (api/src/ai/tools/kitchen.js) through the chat,
// against a stand-in Claude: a flow read in words, a dish's way, a section
// sent to another station with a card that says which dishes move, the switch,
// a copy, a delete, Undo, and what is refused. What the cards say is held
// against the way the kitchen's own sequencer sends a dish.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const { linkDevice } = await import('./support/devices.mjs')
const { audienceTools } = await import('../src/ai/tools/index.js')
const { sequencer } = await import('../src/services/posSvc.js')
const { ulid } = await import('../../shared/pos/ids.js')

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/
const COOK = 'a-kitchen-cook'
let ids, owner, cook, V, V2
const st = {}, dish = {}
const text = s => [{ type: 'text', text: s }]

async function call(who, tool, input) {
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_k' + Math.random().toString(36).slice(2, 10), name: tool, input }] }),
    () => ({ stop_reason: 'end_turn', content: text('Done.') }),
  )
  const r = await ok(who.post('/api/ai/chat', { message: 'go' }))
  const card = r.items.filter(i => i.type === 'action' && i.status === 'pending').at(-1)
  const sent = claude.requests.at(-1).body.messages.flatMap(m => (Array.isArray(m.content) ? m.content : [])).filter(b => b.type === 'tool_result').at(-1)
  const result = sent?.content?.[0]?.text ?? ''
  assert.doesNotMatch(result, UUID, tool + ' gives no id')
  return { card, result, error: !!sent?.is_error }
}
const read = async (input = {}) => JSON.parse((await call(owner, 'kitchen_flows', { venue: 'Ware', ...input })).result)
const change = (changes, more = {}) => call(owner, 'change_kitchen_flow', { venue: 'Ware', changes, ...more })
const confirm = (id, body = {}) => ok(owner.post(`/api/ai/actions/${id}/confirm`, body))
const last = r => r.items.filter(i => i.type === 'action').at(-1)
const undo = id => owner.post(`/api/ai/actions/${id}/undo`, {})
const setup = (v = V) => ok(owner.get(`/api/pos/venues/${v}/setup`))
const flow = async name => (await setup()).kds_flows.find(f => f.name === name)
const shape = f => f.links.map(l => [l.from, l.to, l.targets.map(t => t.id || t.name), l.exclude, l.always])

let n = 700
/** The stations a dish sent now reaches, as the kitchen decides it; a name not on the menu is typed in by hand. */
async function sent(name, { v = V, section = dish[name]?.section_id ?? null, type = null } = {}) {
  const orderId = crypto.randomUUID(), number = String(++n)
  const r = await sequencer(ids.a, v).submit({ id: ulid(), venue_id: v, device_id: null, staff_id: null, type: 'kitchen.order_in', client_at: new Date().toISOString(),
    payload: { order: { id: 'web-' + orderId, order_id: orderId, number, ...(type ? { type } : {}), items: [{ id: 'i' + number, item_id: dish[name]?.id ?? null, section_id: section, name, qty: 1 }] } } })
  assert.ok(r.ok, r.error)
  const [row] = await sql`SELECT state FROM kds_orders WHERE tenant_id = ${ids.a} AND venue_id = ${v} AND state->>'number' = ${number}`
  const names = Object.fromEntries((await sql`SELECT id, name FROM kds_stations WHERE tenant_id = ${ids.a}`).map(s => [s.id, s.name]))
  return Object.keys(row.state.items[0].route).map(id => names[id]).sort()
}

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  await ok(owner.patch('/api/ai/settings', { staff_enabled: true }))
  V = (await ok(owner.post('/api/venues', { name: 'Ware', slug: 'ware-kp', timezone: 'Europe/London' }))).id
  V2 = (await ok(owner.post('/api/venues', { name: 'Hertford', slug: 'hertford-kp', timezone: 'Europe/London' }))).id
  const menu = await ok(owner.post('/api/menus', { name: 'Dinner', slug: 'dinner-kp' }))
  await ok(owner.patch('/api/menus/' + menu.id, { name: 'Dinner', slug: 'dinner-kp', sections: [
    { title: 'Mains', items: [{ name: 'Burger', price_pence: 1200 }, { name: 'Steak', price_pence: 2400 }, { name: 'Fries', price_pence: 400 }] },
    { title: 'Desserts', items: [{ name: 'Cheesecake', price_pence: 700 }, { name: 'Brownie', price_pence: 650 }] },
  ] }))
  for (const s of (await ok(owner.get('/api/menus/' + menu.id))).sections) for (const i of s.items) dish[i.name] = { ...i, section_id: s.id }
  for (const [name, kind] of [['Grill', 'prep'], ['Cold', 'prep'], ['Fryer', 'prep'], ['Pass', 'expo']]) st[name] = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name, kind }))
  await ok(owner.post(`/api/pos/venues/${V2}/kds-stations`, { name: 'Grill', kind: 'prep' }))
  const main = (await setup()).kds_flows[0]
  await ok(owner.put('/api/pos/kds-flows/' + main.id, { links: [{ from: null, to: st.Grill.id, targets: [] }, { from: st.Grill.id, to: st.Pass.id, targets: [] }], off_station_ids: [st.Fryer.id],
    layout: { start: { x: 10, y: 20 }, [st.Grill.id]: { x: 300, y: 20 } }, timers: [{ name: 'Whole way', from: 'start', to: st.Pass.id, per: 'ticket', target_mins: 12 }] }))
  await linkDevice(owner, V, { kind: 'kds', name: 'Line screen', settings: { station_ids: [st.Grill.id, st.Pass.id] } })
  const role = await ok(owner.post('/api/access/roles', { key: 'kitchencook', label: 'Cook', permissions: { pos_setup: 'view', ai_assistant: 'view' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, ${COOK + '@test.local'}, 'operator', ${COOK}, ${role.id})`
  cook = as(COOK, ids.a)
})
test.after(async () => { await claude.close(); await closeApp() })

test('the tools: their classes, and View reads and changes nothing', async () => {
  const tools = Object.fromEntries(audienceTools('staff').filter(t => t.section === 'kitchen').map(t => [t.name, t.class]))
  assert.deepEqual(tools, { kitchen_flows: 'read', switch_kitchen_flow: 'reversible', make_kitchen_flow: 'reversible', change_kitchen_flow: 'reversible', delete_kitchen_flow: 'destructive',
    // The kitchen while it works (tools/kitchenNow.js, pepper-kitchen-now.test.mjs).
    kitchen_now: 'read', switch_station: 'reversible', print_ticket_again: 'consequential' })
  assert.match((await call(cook, 'kitchen_flows', { venue: 'Ware' })).result, /Main flow/)
  const no = await call(cook, 'change_kitchen_flow', { venue: 'Ware', changes: [{ do: 'add_link', to: 'Cold' }] })
  assert.equal(no.card, undefined)
  assert.match(no.result, /permission/i)
})

test('kitchen_flows: the flow in words, its screens, what is left out, and a dish\'s way', async () => {
  const r = await read({ dish: 'Cheesecake' })
  assert.deepEqual([r.in_use, r.flow, r.flows], ['Main flow', 'Main flow', [{ name: 'Main flow', in_use: true }]])
  assert.deepEqual(r.steps[0], { at: 'Orders in', then: ['Every dish goes to Grill.'] })
  assert.deepEqual(r.left_out, ['Fryer'])
  assert.deepEqual(r.kitchen_screens, ['Grill: Line screen', 'Cold: on no screen', 'Fryer: on no screen', 'Pass: Line screen'])
  assert.deepEqual(r.the_dish, [{ name: 'Cheesecake', section: 'Desserts', goes: ['Grill, then Pass'] }])
  assert.match(r.to_look_at.join(), /Cold isn't on the way of any dish/)
})

test('desserts to Cold: the card says which dishes move and that no screen shows it; then the kitchen does it; then undone', async () => {
  const was = await flow('Main flow')
  const { card, result } = await change([{ do: 'add_link', to: 'Cold', sections: ['desserts'] }, { do: 'add_link', from: 'Cold', to: 'Pass' }])
  assert.ok(card, result)
  assert.deepEqual(card.lines, [
    'New link, Orders in to Cold: only dishes from Desserts', 'New link, Cold to Pass: every dish', 'Dishes that go another way:',
    'Everything in Desserts (2 dishes): Cold, then Pass. Was: Grill, then Pass.',
    'It is the flow in use at Ware. It counts for the next dish sent. Dishes already on the screens stay where they are.',
  ])
  assert.deepEqual(card.warnings, ['No kitchen screen shows Cold: set that on Kitchen screens, or nobody sees its tickets.'])
  assert.deepEqual(shape(await flow('Main flow')), shape(was), 'nothing before Confirm')
  assert.deepEqual(await sent('Cheesecake'), ['Grill', 'Pass'])
  await confirm(card.id)
  const now = await flow('Main flow')
  assert.deepEqual(await sent('Cheesecake'), ['Cold', 'Pass'], 'as the card said')
  assert.deepEqual(await sent('Steak'), ['Grill', 'Pass'])
  // What Pepper doesn't touch is sent back as it was.
  assert.deepEqual([now.layout[st.Grill.id], now.off_station_ids, now.timers.map(t => t.name)], [{ x: 300, y: 20 }, [st.Fryer.id], ['Whole way']])
  await ok(undo(card.id))
  assert.deepEqual(shape(await flow('Main flow')), shape(was))
  assert.deepEqual(await sent('Cheesecake'), ['Grill', 'Pass'])
})

test('a station put in, a link changed by its list, always, and one taken out with what led to it', async () => {
  const a = await change([{ do: 'put_in_station', station: 'Fryer' }, { do: 'add_link', to: 'Fryer', dishes: ['Fries'], always: true }, { do: 'add_link', from: 'Fryer', to: 'Pass' }])
  assert.deepEqual(a.card.lines.slice(0, 2), ['Fryer is in this flow again', 'New link, Orders in to Fryer: always only Fries'])
  assert.ok(a.card.lines.includes('Fries: Grill and Fryer, then Pass. Was: Grill, then Pass.'), a.card.lines.join('\n'))
  await confirm(a.card.id)
  assert.deepEqual(await sent('Fries'), ['Fryer', 'Grill', 'Pass'])
  const b = await change([{ do: 'change_link', to: 'Fryer', takes: 'also', dishes: ['Burger'], always: false }])
  assert.equal(b.card.lines[0], 'Link Orders in to Fryer: only Fries and Burger, was always only Fries')
  await confirm(b.card.id)
  assert.deepEqual(await sent('Burger'), ['Fryer', 'Pass'])
  const c = await change([{ do: 'change_link', to: 'Fryer', takes: 'no_longer', dishes: ['Burger'] }])
  await confirm(c.card.id)
  assert.deepEqual(await sent('Burger'), ['Grill', 'Pass'])
  const d = await change([{ do: 'take_out_station', station: 'Fryer' }])
  assert.equal(d.card.lines[0], 'Fryer is out of this flow, and so is what led to and from it: Orders in to Fryer; Fryer to Pass')
  await confirm(d.card.id)
  const now = await flow('Main flow')
  assert.deepEqual([now.links.length, now.off_station_ids], [2, [st.Fryer.id]])
  // Undone out of turn: b was changed again since.
  assert.match((await undo(b.card.id)).json?.error || JSON.stringify((await undo(b.card.id)).json), /changed again since/)
})

test('an order type told apart, and a dish left on no screen is said', async () => {
  const type = (await setup()).order_types.find(t => t.is_active !== false)
  const a = await change([{ do: 'add_link', to: 'Cold', order_types: [type.name] }])
  assert.ok(a.card.lines.some(l => l.startsWith('Every dish (' + type.name + ' orders): Cold. Was: Grill, then Pass.')), a.card.lines.join('\n'))
  const b = await change([{ do: 'change_link', to: 'Grill', takes: 'all_but', sections: ['Desserts'] }])
  assert.match(b.card.warnings[0], /^On no kitchen screen from then on: Everything in Desserts \(2 dishes\)\.$/)
  assert.ok(b.card.lines.includes('Everything in Desserts (2 dishes): no station. Was: Grill, then Pass.'))
})

test('what is refused: the kitchen left with nothing, circles, details with no place, names that aren\'t there', async () => {
  for (const [changes, says] of [
    [[{ do: 'remove_link', to: 'Grill' }], /No dish would reach any station at Ware, and Main flow is in use there/],
    [[{ do: 'take_out_station', station: 'Grill' }], /No dish would reach any station/],
    [[{ do: 'add_link', from: 'Pass', to: 'Grill' }], /goes round in a circle/],
    [[{ do: 'remove_link', to: 'Grill', dishes: ['Fries'] }], /remove_link has no place for dishes, so nothing was done/],
    [[{ do: 'add_link', to: 'Grill' }], /There is a link from Orders in to Grill already/],
    [[{ do: 'add_link', to: 'Fryer' }], /Fryer is out of this flow: put it in first/],
    [[{ do: 'add_link', to: 'Sushi bar' }], /No station in Main flow called .*Sushi bar/],
    [[{ do: 'add_link', to: 'Cold', dishes: ['Caviar'] }], /No dish called .*Caviar/],
    [[{ do: 'change_link', to: 'Grill', takes: 'also', dishes: ['Fries'] }], /takes every dish: say the whole list/],
    [[{ do: 'change_link', to: 'Grill', takes: 'every_dish' }], /already/],
    [[], /Say what to change/],
  ]) {
    const r = await change(changes)
    assert.ok(r.error && !r.card, JSON.stringify(changes) + r.result)
    assert.match(r.result, says)
  }
})

test('Confirm does what the card showed or nothing: the flow changed, or a station was named since', async () => {
  const a = await change([{ do: 'add_link', to: 'Col', sections: ['Desserts'] }])
  assert.equal(a.card.lines[0], 'New link, Orders in to Cold: only dishes from Desserts')
  const col = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Col', kind: 'prep' }))
  assert.match(JSON.stringify(last(await confirm(a.card.id))), /changed since this card was made, so nothing was done/)
  assert.equal((await flow('Main flow')).links.length, 2)
  await ok(owner.delete('/api/pos/kds-stations/' + col.id))
})

test('a copy, changed, then put in use and back; the copy undone only while it is as it was made', async () => {
  const made = await call(owner, 'make_kitchen_flow', { venue: 'Ware', name: 'Grill down', copy_of: 'Main' })
  assert.deepEqual(made.card.lines, ['A copy of Main flow.', 'For Ware.', 'Nothing changes in the kitchen until it is put in use.'])
  await confirm(made.card.id)
  const ch = await call(owner, 'change_kitchen_flow', { venue: 'Ware', flow: 'grill down', changes: [{ do: 'remove_link', to: 'Grill' }, { do: 'add_link', to: 'Cold' }, { do: 'add_link', from: 'Cold', to: 'Pass' }] })
  assert.ok(ch.card.lines.includes('It isn\'t in use: nothing changes in the kitchen until it is.'))
  assert.ok(ch.card.lines.includes('Every dish: Cold, then Pass. Was: Grill, then Pass.'))
  await confirm(ch.card.id)
  assert.match(JSON.stringify((await undo(made.card.id)).json), /changed again since/)
  const sw = await call(owner, 'switch_kitchen_flow', { venue: 'Ware', flow: 'Grill down' })
  assert.deepEqual(sw.card.lines.slice(0, 3), ['In use now: Main flow.', 'Dishes that go another way:', 'Every dish: Cold, then Pass. Was: Grill, then Pass.'])
  await confirm(sw.card.id)
  assert.deepEqual(await sent('Steak'), ['Cold', 'Pass'])
  assert.match((await call(owner, 'switch_kitchen_flow', { venue: 'Ware', flow: 'Grill down' })).result, /already/)
  assert.match((await call(owner, 'delete_kitchen_flow', { venue: 'Ware', flow: 'Grill down' })).result, /in use at Ware: switch to another flow there first/)
  await ok(undo(sw.card.id))
  assert.equal((await read()).in_use, 'Main flow')
  assert.deepEqual(await sent('Steak'), ['Grill', 'Pass'])
})

test('a flow with nothing linked can\'t be put in use; renamed, and deleted with a typed word', async () => {
  const made = await call(owner, 'make_kitchen_flow', { venue: 'Ware', name: 'Bare' })
  await confirm(made.card.id)
  assert.match((await call(owner, 'switch_kitchen_flow', { venue: 'Ware', flow: 'Bare' })).result, /sends dishes nowhere at Ware/)
  const name = await call(owner, 'change_kitchen_flow', { venue: 'Ware', flow: 'Bare', rename: 'Christmas' })
  assert.deepEqual(name.card.lines, ['Called Christmas from now on, was Bare'])
  await confirm(name.card.id)
  assert.ok(await flow('Christmas'))
  await ok(undo(name.card.id))
  const gone = await call(owner, 'delete_kitchen_flow', { venue: 'Ware', flow: 'Bare' })
  assert.equal(gone.card.class, 'destructive')
  await owner.post(`/api/ai/actions/${gone.card.id}/confirm`, {})
  assert.ok(await flow('Bare'), 'not without the word')
  await confirm(gone.card.id, { word: gone.card.confirm_word })
  assert.equal(await flow('Bare'), undefined)
})

test('a flow shared by every venue: a box by name, what another venue lacks, and not for a login limited to some', async () => {
  const made = await call(owner, 'make_kitchen_flow', { venue: 'Ware', name: 'Everywhere', copy_of: 'Main flow', for_every_venue: true })
  await confirm(made.card.id)
  const ch = await call(owner, 'change_kitchen_flow', { venue: 'Ware', flow: 'Everywhere', changes: [{ do: 'put_in_station', station: 'Fryer' }, { do: 'add_link', to: 'Fryer', dishes: ['Fries'] }, { do: 'add_link', from: 'Fryer', to: 'Pass' }] })
  // Hertford has no flow of its own, so it is on this one; nothing changes there, and Ware isn't on it.
  assert.ok(['Every venue shares this flow.', 'No dish goes another way at Hertford.'].every(l => ch.card.lines.includes(l)), ch.card.lines.join('\n'))
  assert.ok(ch.card.warnings.some(w => /^Hertford has no .*Fryer/.test(w)), ch.card.warnings.join())
  await confirm(ch.card.id)
  const f = await flow('Everywhere')
  assert.deepEqual(f.boxes.map(b => b.name).sort(), ['Cold', 'Fryer', 'Grill', 'Pass'])
  await ok(undo(ch.card.id))
  assert.deepEqual((await flow('Everywhere')).boxes.map(b => b.name).sort(), ['Cold', 'Grill', 'Pass'])
  const role = await ok(owner.post('/api/access/roles', { key: 'linelead', label: 'Line lead', permissions: { pos_setup: 'manage', ai_assistant: 'view' } }))
  const [who] = await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'lead@test.local', 'operator', 'a-line-lead', ${role.id}) RETURNING id`
  await ok(owner.put(`/api/team/${who.id}/venues`, { venue_ids: [V], stock: {} }))
  const some = as('a-line-lead', ids.a)
  assert.match((await call(some, 'change_kitchen_flow', { venue: 'Ware', flow: 'Everywhere', changes: [{ do: 'remove_link', from: 'Grill', to: 'Pass' }] })).result, /shared by every venue/)
  assert.ok((await call(some, 'change_kitchen_flow', { venue: 'Ware', flow: 'Main flow', changes: [{ do: 'add_link', to: 'Cold', sections: ['Desserts'] }] })).card, 'their own venue\'s flow they can')
})

// ── What a review found the card could hide, each held against the kitchen ──

const link = (from, to, targets = [], more = {}) => ({ from: from?.id || null, to: to.id, targets, ...more })
const sec = name => [{ kind: 'section', id: dish[name].section_id }]
/** Main flow in use at Ware: everything to Grill, then Pass, unless given. */
async function mainFlow(more = {}) {
  const id = (await flow('Main flow')).id
  await ok(owner.put('/api/pos/kds-flows/' + id, { links: [link(null, st.Grill), link(st.Grill, st.Pass)], off_station_ids: [], layout: {}, timers: [], ...more }))
  return id
}
const use = async (name, v = V) => ok(owner.put(`/api/pos/venues/${v}/kds-flows/active`, { flow_id: (await flow(name)).id }))
const station = (s, more) => ok(owner.patch('/api/pos/kds-stations/' + s.id, { name: s.name, kind: s.kind, colour: s.colour, settings: s.settings, is_active: true, ...more }))
const refusedUndo = async (id, says) => assert.match(JSON.stringify((await undo(id)).json.items.at(-1)), says)
const make = async (name, more = {}) => confirm((await call(owner, 'make_kitchen_flow', { venue: 'Ware', name, ...more })).card.id)
const SWEET = [{ do: 'change_link', to: 'Grill', takes: 'all_but', sections: ['Desserts'] }, { do: 'add_link', to: 'Cold', sections: ['Desserts'] }, { do: 'add_link', from: 'Cold', to: 'Pass' }]

test('a flow shared with another venue: what that venue\'s kitchen gets is on the card, and its kitchen is never emptied', async () => {
  await mainFlow()
  st.HGrill = (await setup(V2)).kds_stations[0]
  await make('Shared', { copy_of: 'Main flow', for_every_venue: true })
  await use('Shared', V2)
  assert.deepEqual(await sent('Cheesecake', { v: V2 }), ['Grill'])
  const r = await change(SWEET, { flow: 'Shared' })
  assert.ok(r.card.lines.includes('Dishes that go another way at Hertford:') && r.card.lines.includes('Everything in Desserts (2 dishes): no station. Was: Grill.'), r.card.lines.join('\n'))
  assert.ok(r.card.warnings.includes('On no kitchen screen at Hertford from then on: Everything in Desserts (2 dishes).'), r.card.warnings.join('\n'))
  assert.ok(r.card.warnings.some(w => /^Hertford has no Cold/.test(w)), 'said though it was so before')
  await confirm(r.card.id)
  assert.deepEqual(await sent('Cheesecake', { v: V2 }), [], 'as the card said')
  assert.match((await change([{ do: 'change_link', to: 'Cold', takes: 'every_dish' }, { do: 'remove_link', to: 'Grill' }], { flow: 'Shared' })).result, /No dish would reach any station at Hertford, and Shared is in use there/)
  await ok(undo(r.card.id))
  // Put in use at one more venue since the card: nothing is done unseen.
  const late = await change(SWEET, { flow: 'Shared' })
  await use('Shared')
  assert.match(JSON.stringify(last(await confirm(late.card.id))), /changed since this card was made, so nothing was done/)
  // Both on it: each with what it gets.
  const both = (await change(SWEET, { flow: 'Shared' })).card
  assert.deepEqual(both.lines.filter(l => /^Dishes that go|^Everything/.test(l)).sort(), ['Dishes that go another way at Hertford:', 'Dishes that go another way at Ware:', 'Everything in Desserts (2 dishes): Cold, then Pass. Was: Grill, then Pass.', 'Everything in Desserts (2 dishes): no station. Was: Grill.'])
  await use('Main flow')
})

test('a station a shared flow takes from several venues is of this venue\'s kind, and the other kind is said', async () => {
  st.Wok = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Wok', kind: 'prep' }))
  await ok(owner.post(`/api/pos/venues/${V2}/kds-stations`, { name: 'Wok', kind: 'printer' }))
  const r = await change([{ do: 'put_in_station', station: 'Wok' }, { do: 'add_link', to: 'Wok', dishes: ['Fries'] }], { flow: 'Shared' })
  assert.equal(r.card.lines[0], 'Wok (Prep station) is in this flow')
  assert.ok(r.card.warnings.includes('At Hertford, Wok is set up as Kitchen printer, not Prep station, and works as that.'), r.card.warnings.join('\n'))
  await ok(owner.delete('/api/pos/kds-stations/' + st.Wok.id))
})

test('Confirm is refused when a station was switched off, or a screen stopped showing it, since the card', async () => {
  await mainFlow()
  const a = await change(SWEET)
  await station(st.Cold, { is_active: false })
  assert.match(JSON.stringify(last(await confirm(a.card.id))), /changed since this card was made, so nothing was done/)
  assert.deepEqual(await sent('Cheesecake'), ['Grill', 'Pass'])
  await station(st.Cold)
  const b = await change([{ do: 'add_link', to: 'Fryer', dishes: ['Fries'] }, { do: 'add_link', from: 'Fryer', to: 'Pass' }])
  const screen = (await setup()).devices.find(d => d.name === 'Line screen')
  await ok(owner.patch('/api/pos/devices/' + screen.id, { name: screen.name, settings: { ...screen.settings, station_ids: [st.Grill.id] } }))
  assert.match(JSON.stringify(last(await confirm(b.card.id))), /changed since this card was made/)
  await ok(owner.patch('/api/pos/devices/' + screen.id, { name: screen.name, settings: screen.settings }))
})

test('Undo never leaves a kitchen with nothing, nor moves dishes nobody has looked at, and keeps the picture', async () => {
  await make('Cold only')
  const ch = await change([{ do: 'add_link', to: 'Cold' }, { do: 'add_link', from: 'Cold', to: 'Pass' }], { flow: 'Cold only' })
  await confirm(ch.card.id)
  const sw = await call(owner, 'switch_kitchen_flow', { venue: 'Ware', flow: 'Cold only' })
  await confirm(sw.card.id)
  await refusedUndo(ch.card.id, /was put in use at Ware since/)
  assert.deepEqual(await sent('Steak'), ['Cold', 'Pass'])
  // The flow it was on sends nothing any more: the switch stays.
  await mainFlow({ links: [] })
  await refusedUndo(sw.card.id, /Main flow sends dishes nowhere at Ware now/)
  assert.deepEqual(await sent('Steak'), ['Cold', 'Pass'])
  const id = await mainFlow()
  await use('Main flow')
  // In use and empty before the change: back to that would stop the kitchen.
  await mainFlow({ links: [] })
  const first = await change([{ do: 'add_link', to: 'Grill' }])
  await confirm(first.card.id)
  await refusedUndo(first.card.id, /no dish would reach any station at Ware/)
  // The boxes moved since stay where they are.
  await mainFlow()
  const c = await change([{ do: 'add_link', to: 'Cold', sections: ['Desserts'] }])
  await confirm(c.card.id)
  const f = await flow('Main flow')
  await ok(owner.put('/api/pos/kds-flows/' + id, { links: f.links.map(({ from, to, targets, exclude, always }) => ({ from, to, targets, exclude, always })), off_station_ids: [], timers: [], layout: { start: { x: 500, y: 500 } } }))
  await ok(undo(c.card.id))
  const now = await flow('Main flow')
  assert.deepEqual([now.links.length, now.layout.start], [2, { x: 500, y: 500 }])
})

test('a dish typed in by hand, an order with no type, a station that had a link but no screen', async () => {
  await mainFlow()
  const types = (await setup()).order_types.filter(t => t.is_active)
  const a = await change([{ do: 'change_link', to: 'Grill', takes: 'only', sections: ['Mains', 'Desserts'] }])
  assert.ok(a.card.warnings.includes('On no kitchen screen from then on: Dishes typed in by hand.'), a.card.warnings.join('\n'))
  await confirm(a.card.id)
  assert.deepEqual([await sent('Something special'), await sent('Steak')], [[], ['Grill', 'Pass']])
  await mainFlow()
  const b = await change([{ do: 'change_link', to: 'Grill', takes: 'only', order_types: types.map(t => t.name) }])
  assert.ok(b.card.lines.includes('Every dish (orders with no type): no station. Was: Grill, then Pass.'), b.card.lines.join('\n'))
  await confirm(b.card.id)
  assert.deepEqual([await sent('Steak'), await sent('Steak', { type: types[0].id })], [[], ['Grill', 'Pass']])
  await mainFlow({ links: [link(null, st.Grill), link(st.Grill, st.Pass), link(null, st.Cold, [{ kind: 'item', id: dish.Brownie.id }])] })
  const c = await change([{ do: 'change_link', to: 'Cold', takes: 'also', dishes: ['Steak'] }])
  assert.deepEqual(c.card.warnings, ['On no kitchen screen from then on: Steak.', 'No kitchen screen shows Cold: set that on Kitchen screens, or nobody sees its tickets.'])
})

test('what a flow still names that is gone is tidied, and the card says so', async () => {
  const gone = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Smoker', kind: 'prep' }))
  const { id: till } = await linkDevice(owner, V, { kind: 'terminal', name: 'Bar till' })
  await mainFlow({ off_station_ids: [gone.id], links: [link(null, st.Grill), link(st.Grill, st.Pass), link(null, st.Fryer, [{ kind: 'device', id: till }]), link(null, st.Cold, [{ kind: 'device', id: till }, { kind: 'item', id: dish.Brownie.id }])] })
  await ok(owner.delete('/api/pos/kds-stations/' + gone.id))
  await ok(owner.delete('/api/pos/devices/' + till))
  const r = await change([{ do: 'add_link', from: 'Cold', to: 'Pass' }])
  assert.deepEqual(r.card.lines.slice(1, 3), ['Tidied: the link Orders in to Fryer named only things that are gone, so it goes', 'Tidied: the link Orders in to Cold no longer names something that is gone'])
  assert.match(JSON.stringify(last(await confirm(r.card.id))), /Changed\. The next dish sent follows it/)
  const f = await flow('Main flow')
  assert.deepEqual([f.off_station_ids, f.links.length, f.links.find(l => l.to === st.Cold.id).targets], [[], 4, [{ kind: 'item', id: dish.Brownie.id }]])
  await ok(undo(r.card.id))
  assert.deepEqual([(await flow('Main flow')).links.length, await sent('Brownie')], [3, ['Cold']])
})

test('a flow whose only station is switched off can\'t be put in use, and it reads as what the kitchen does', async () => {
  await mainFlow()
  await make('Fry')
  await confirm((await change([{ do: 'add_link', to: 'Fryer' }], { flow: 'Fry' })).card.id)
  await station(st.Fryer, { is_active: false })
  const r = await read({ flow: 'Fry', dish: 'Steak' })
  assert.deepEqual([r.steps[1].does, r.the_dish[0].goes], ['Switched off: dishes skip it, and nobody is asked to make them', ['no station (on no kitchen screen)']])
  assert.ok(r.kitchen_screens.includes('Fryer: switched off, so dishes skip it'))
  assert.match((await call(owner, 'switch_kitchen_flow', { venue: 'Ware', flow: 'Fry' })).result, /sends dishes nowhere at Ware/)
  await mainFlow({ links: [link(null, st.Grill), link(st.Grill, st.Fryer), link(st.Fryer, st.Pass)] })
  assert.deepEqual([await sent('Steak'), (await read({ dish: 'Steak' })).the_dish[0].goes], [['Grill', 'Pass'], ['Grill, then Pass']], 'skipped, and said as the kitchen does it')
  await station(st.Fryer)
})

test('the card goes by the menu the tills use, not its draft', async () => {
  await mainFlow()
  const [{ id }] = (await ok(owner.get('/api/menus'))).filter(m => m.name === 'Dinner')
  await ok(owner.post(`/api/menus/${id}/publish`, {}))
  const menu = await ok(owner.get('/api/menus/' + id)), steak = menu.sections[0].items.find(i => i.name === 'Steak')
  await ok(owner.patch('/api/menus/' + id, { name: 'Dinner', slug: 'dinner-kp', sections: menu.sections.map(s => ({ ...s, items: s.title === 'Mains' ? s.items.filter(i => i !== steak) : [...s.items, steak] })) }))
  const r = await change([{ do: 'add_link', to: 'Cold', sections: ['Desserts'] }, { do: 'add_link', from: 'Cold', to: 'Pass' }])
  assert.ok(r.card.lines.includes('Everything in Desserts (2 dishes): Cold, then Pass. Was: Grill, then Pass.'), r.card.lines.join('\n'))
  assert.ok(r.card.warnings.some(w => w.startsWith('Steak is in another section in the menu\'s draft.')), r.card.warnings.join('\n'))
  await confirm(r.card.id)
  assert.deepEqual([await sent('Steak', { section: dish.Steak.section_id }), await sent('Cheesecake')], [['Grill', 'Pass'], ['Cold', 'Pass']])
})

test('a station closed under some dishes: the second of two cards, the answer with no card, and Undo say which would show nowhere', async () => {
  const main = await flow('Main') ?? (await setup()).kds_flows[0], keep = { layout: main.layout || {}, timers: [] }
  const to = (from, t, targets = []) => ({ from: from?.id ?? null, to: t.id, targets })
  const mains = [{ kind: 'section', id: dish.Burger.section_id }], sweet = [{ kind: 'section', id: dish.Cheesecake.section_id }]
  await ok(owner.put('/api/pos/kds-flows/' + main.id, { ...keep, off_station_ids: [st.Fryer.id], links: [to(null, st.Grill, mains), to(null, st.Cold, sweet), to(st.Grill, st.Pass)] }))
  await ok(owner.put(`/api/pos/venues/${V}/kitchen`, { flow_id: main.id })).catch(() => {})
  const shut = name => call(owner, 'switch_station', { venue: 'Ware', station: name, in_use: false })
  const grill = (await shut('Grill')).card, pass = (await shut('Pass')).card
  assert.ok(![...(grill.warnings || []), ...(pass.warnings || [])].some(w => /On no kitchen screen/.test(w)))
  const done = last(await confirm(grill.id)); assert.equal(done.status, 'done', done.error)
  const second = last(await confirm(pass.id)); assert.equal(second.status, 'failed'); assert.match(second.error, /changed since this card was made/)
  const again = (await shut('Pass')).card
  assert.ok(again.warnings.some(w => /^On no kitchen screen from then on: .*Mains/i.test(w)), JSON.stringify(again.warnings))
  const lost = last(await confirm(again.id)); assert.match(lost.result, /On no kitchen screen from now on: .*Mains/i)
  // Undo of the first is fine: it opens the grill. Undone the other way round, a closing that loses dishes is refused.
  assert.equal(last(await ok(undo(grill.id))).status, 'undone')
  const open = (await call(owner, 'switch_station', { venue: 'Ware', station: 'Pass', in_use: true })).card
  await confirm(open.id)
})
