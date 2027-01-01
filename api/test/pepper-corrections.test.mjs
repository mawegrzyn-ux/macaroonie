// What Pepper's tools do with a detail they can't take, and with a record
// they put right (1 Jan 2027, no migration; docs/claude/outstanding/pepper.md 860):
//   - a detail a tool has no place for is refused by name and nothing is done,
//     from the staff connector and in the chat; what the app itself adds (a
//     card's pin) is not;
//   - add_dishes adds a dish and a section (it failed on every call);
//   - a fridge or hold reading put right keeps the corrective action and notes
//     written with it, and with no check times there is still one reading a day;
//   - a delivery corrected keeps its checks, temperatures, Rejected, corrective
//     action and notes unless they are said again;
//   - close_dates says when online orders stay open on the days it closes.
import test from 'node:test'
import assert from 'node:assert/strict'

const { getApp, as, ok, closeApp } = await import('./support/app.mjs')
const { A } = await import('./support/seed.mjs')
const { cleanTenant } = await import('../eval/harness.mjs')
const { makeContext } = await import('../src/ai/context.js')
const { audienceTools, calledWith, parseInput } = await import('../src/ai/tools/index.js')
const { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } = await import('../src/middleware/auth.js')
const { addDays, nowAt } = await import('../../shared/procurement.js')

const quiet = { info() {}, warn() {}, error() {}, debug() {} }
const today = nowAt('Europe/London').date
const yesterday = addDays(today, -1)
let t, app, owner, V, V2, token, slug

const tool = name => audienceTools('staff').find(x => x.name === name)
const ctx = () => makeContext({
  app, channel: 'staff_chat', tenantId: t.tenantId, log: quiet,
  auth: { authorization: 'Bearer test:' + A.owner }, principal: { sub: A.owner, email: A.owner + '@test.local' }, actor: A.owner + '@test.local',
})
const cardOf = (name, input) => tool(name).describe(ctx(), parseInput(tool(name), input))

/** A call from a connected AI app: { ok, text, out }. */
async function call(name, args) {
  const res = await app.inject({
    method: 'POST', url: '/mcp/staff/' + slug,
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET },
    payload: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  const r = res.json().result
  return { ok: !r.isError, text: r.content[0].text, out: r.structuredContent }
}
async function done(name, args) {
  const r = await call(name, args)
  assert.ok(r.ok, name + ': ' + r.text)
  return r.out
}

test.before(async () => {
  t = await cleanTenant()
  app = await getApp()
  owner = t.owner
  V = t.venue; V2 = t.venue2
  token = (await ok(owner.post('/api/ai/tokens', { name: 'Corrections' }))).token
  slug = (await t.sql`SELECT slug FROM tenants WHERE id = ${t.tenantId}`)[0].slug
})
test.after(closeApp)

test('a detail a tool has no place for is refused by name, and nothing is done', async () => {
  const entries = async () => (await t.sql`SELECT count(*)::int AS n FROM stock_waste WHERE tenant_id = ${t.tenantId}`)[0].n
  const before = await entries()
  const waste = { venue: V.name, thing: 'Oak Rice', what: 'item', qty: 1, unit: 'kg', reason: 'Dropped or spilt' }
  const r = await call('log_waste', { ...waste, undo: true })
  assert.equal(r.ok, false)
  assert.match(r.text, /^log_waste has no place for "undo", so nothing was done\. There it takes: venue, thing, what, .*tell the person plainly/)
  assert.equal(await entries(), before, 'no second entry')
  await done('log_waste', waste)
  assert.equal(await entries(), before + 1, 'the same call without it goes through')
  // A look-up too: the answer would be about something else than was asked.
  assert.match((await call('waste_summary', { venue: V.name, to: yesterday })).text, /^waste_summary has no place for "to", so nothing was looked up/)
})

test('which details are strays: inside lists, in unions, never in an open map; the right name is offered', () => {
  const says = (name, input) => { try { calledWith(tool(name), input); return null } catch (e) { return e.message } }
  assert.match(says('create_menu', { name: 'Lunch', shown_to_guests: true }), /"shown_to_guests", so nothing was done\. There it takes: name, venue, published/)
  const dish = says('add_dishes', { menu: 'Lunch', sections: [{ section: 'Mains', dishes: [{ name: 'Curry', photo: 'x.jpg' }] }] })
  assert.match(dish, /"sections\[0\]\.dishes\[0\]\.photo"/)
  assert.match(dish, /There it takes: name, .*price/)
  assert.match(says('list_venues', { near: 'me' }), /It takes nothing there\. Call it again without it/)
  // open_form's values are a map of each form's own fields: checked there, not here.
  assert.equal(says('open_form', { form: 'temps', values: { anything: 1 } }), null)
  // A drawing leaves a stray style out: nothing the person said is lost, and a deck isn't written twice.
  assert.deepEqual(audienceTools('staff').filter(x => x.drawing).map(x => x.name).sort(), ['make_deck', 'show_chart', 'show_diagram', 'show_table'])
  assert.equal(says('show_table', { title: 'Covers', columns: [{ label: 'Day', colour: 'red' }], rows: [['Mon']] }), null)
  // What else is wrong is said with it, so the call is put right in one go.
  assert.match(says('log_waste', { venue: V.name, undo: true }), /^Invalid input: thing: Required.*\. log_waste has no place for "undo"/)
  // A wrong value is still said as before.
  assert.match(says('log_waste', { venue: V.name }), /^Invalid input: thing: Required/)
})

test('no tool\'s own words name an input it would refuse', () => {
  // create_menu's did: "shown_to_guests (default off)", for the field called published.
  for (const who of ['staff', 'guest']) {
    for (const x of audienceTools(who)) {
      for (const [, name] of x.description.matchAll(/\b([a-z]+(?:_[a-z]+)+) \(default/g)) assert.ok(name in x.input.shape, x.name + ' says ' + name + ' (default ...)')
    }
  }
})

test('add_dishes: a dish in a section there is, and a new section', async () => {
  const menu = (await ok(owner.get('/api/menus'))).find(m => (m.sections?.length ?? m.section_count ?? 1) > 0)
  const full = await ok(owner.get('/api/menus/' + menu.id))
  const section = full.sections[0].title
  const card = await cardOf('add_dishes', { menu: full.name, sections: [{ section, dishes: [{ name: 'Mango Sticky Rice', price: 6.5 }] }] })
  assert.ok(card.lines.some(l => /Mango Sticky Rice/.test(l)), card.lines.join(' | '))
  await done('add_dishes', { menu: full.name, sections: [
    { section, dishes: [{ name: 'Mango Sticky Rice', price: 6.5 }] },
    { section: 'Specials of the week', dishes: [{ name: 'Crab curry', price: 14 }] },
  ] })
  const now = await ok(owner.get('/api/menus/' + menu.id))
  assert.ok(now.sections.find(s => s.title === section).items.some(i => i.name === 'Mango Sticky Rice'))
  assert.deepEqual(now.sections.find(s => s.title === 'Specials of the week').items.map(i => i.name), ['Crab curry'])
})

test('a reading put right keeps what was written with it, until it is said again', async () => {
  for (const [name, place, path, key] of [['log_temperature', { fridge: 'Oak Walk-in' }, 'temp-logs', 'equipment_name'], ['log_hold_check', { station: 'Oak Pass' }, 'holds', 'station_name']]) {
    const at = { venue_id: V.id, ...place, check_time: name === 'log_temperature' ? 'Morning' : 'Lunch', date: yesterday }
    const rows = async () => (await ok(owner.get(`/api/food-safety/${path}?venue_id=${V.id}&date=${yesterday}`))).filter(r => r[key] === Object.values(place)[0])
    const start = (await rows()).length
    await done(name, { ...at, temperature_c: 14, corrective_action: 'Moved to the other unit', notes: 'Door was open' })
    const card = await cardOf(name, { ...at, temperature_c: 4 })
    assert.ok(card.lines.includes('Keeps the corrective action: Moved to the other unit'), card.lines.join(' | '))
    assert.ok(card.lines.some(l => l === 'Replaces 14.0°C already logged for this check'), card.lines.join(' | '))
    const out = await done(name, { ...at, temperature_c: 4 })
    assert.equal(out.replaced, '14.0°C')
    assert.equal(out.kept_corrective_action, 'Moved to the other unit')
    let [r] = await rows()
    assert.deepEqual([Number(r.temperature_c), r.corrective_action, r.notes], [4, 'Moved to the other unit', 'Door was open'])
    assert.ok((await rows()).length <= start + 1, 'one reading for the check')
    await done(name, { ...at, temperature_c: 5, corrective_action: 'Engineer called' })
    ;[r] = await rows()
    assert.deepEqual([Number(r.temperature_c), r.corrective_action, r.notes], [5, 'Engineer called', 'Door was open'])
  }
})

test('with no check times set there is one reading a day, as on the page', async () => {
  const unit = await ok(owner.post('/api/food-safety/equipment', { venue_id: V2.id, name: 'Side fridge', equipment_type: 'fridge', min_temp_c: 0, max_temp_c: 5 }))
  for (const c of await ok(owner.get(`/api/food-safety/capture-times?venue_id=${V2.id}`))) await ok(owner.delete('/api/food-safety/capture-times/' + c.id))
  const log = (temperature_c, more) => done('log_temperature', { venue_id: V2.id, fridge: 'Side fridge', temperature_c, date: yesterday, ...more })
  await log(9, { corrective_action: 'Turned down' })
  assert.ok((await cardOf('log_temperature', { venue_id: V2.id, fridge: 'Side fridge', temperature_c: 3, date: yesterday })).lines.includes('Replaces 9.0°C already logged for this day'))
  await log(3)
  const rows = (await ok(owner.get(`/api/food-safety/temp-logs?venue_id=${V2.id}&date=${yesterday}`))).filter(r => r.equipment_id === unit.id)
  assert.deepEqual(rows.map(r => [Number(r.temperature_c), r.corrective_action]), [[3, 'Turned down']])
})

test('a delivery corrected stays rejected, with its checks, its temperature, what was done and its notes', async () => {
  const cheddar = (await ok(owner.get('/api/inventory/items'))).find(i => i.name === 'Oak Cheddar')
  await ok(owner.patch('/api/inventory/items/' + cheddar.id, { storage: 'chilled' }))
  const made = await done('book_in_without_order', { supplier: 'Oak Dairy Co', venue: V.name, lines: [{ item: 'Oak Cheddar', received: 4 }],
    packaging_ok: false, damage_ok: false, quality_ok: true, accepted: false, chilled_temp_c: 3, corrective_action: 'Sent back two', notes: 'Pallet tipped over' })
  const [{ id, number }] = await t.sql`SELECT id, number FROM purchase_orders WHERE tenant_id = ${t.tenantId} ORDER BY number DESC LIMIT 1`
  assert.ok(made, 'booked in')
  const input = { po: String(number), lines: [{ item: 'Oak Cheddar', received: 3, status: 'ok' }] }
  const card = await cardOf('receive_delivery', input)
  for (const l of ['Chilled goods: 3.0°C', 'Not OK: packaging, damage', 'Rejected', 'Corrective action: Sent back two', 'Notes: Pallet tipped over']) assert.ok(card.lines.includes(l), l + ' in ' + card.lines.join(' | '))
  assert.ok(card.warnings.includes('Already booked in: this corrects it. What you don\'t say again stays as it was.'))
  const out = await done('receive_delivery', input)
  assert.match(out.message, /^Corrected: what wasn't said again stays/)
  let po = await ok(owner.get('/api/purchasing/pos/' + id))
  const c = po.delivery_check
  assert.deepEqual([c.packaging_ok, c.damage_ok, c.quality_ok, c.accepted, c.corrective_action], [false, false, true, false, 'Sent back two'])
  assert.equal(po.receive_notes, 'Pallet tipped over')
  assert.equal(Number(po.lines[0].received_qty), 3)
  assert.equal(c.items[0].temp_c, 3)
  // Said again, it changes.
  await done('receive_delivery', { ...input, accepted: true, damage_ok: true, notes: '' })
  po = await ok(owner.get('/api/purchasing/pos/' + id))
  assert.deepEqual([po.delivery_check.packaging_ok, po.delivery_check.damage_ok, po.delivery_check.accepted, po.delivery_check.corrective_action, po.receive_notes],
    [false, true, true, 'Sent back two', null])
  // Nothing was ordered, so fewer packs is not short: with no status said it was refused.
  await done('receive_delivery', { po: String(number), lines: [{ item: 'Oak Cheddar', received: 2 }] })
  po = await ok(owner.get('/api/purchasing/pos/' + id))
  assert.deepEqual([Number(po.lines[0].received_qty), po.lines[0].receive_status], [2, 'ok'])
})

test('a delivery booked in for the first time: the checks are as they were when left out', async () => {
  await done('receive_delivery', { po: 'order 3' })
  const [{ id }] = await t.sql`SELECT id FROM purchase_orders WHERE tenant_id = ${t.tenantId} AND number = 3`
  const c = (await ok(owner.get('/api/purchasing/pos/' + id))).delivery_check
  assert.deepEqual([c.packaging_ok, c.damage_ok, c.quality_ok, c.accepted, c.corrective_action], [true, true, true, true, null])
})

test('close_dates: says online orders stay open, on the days they are, and nothing when they aren\'t', async () => {
  const from = addDays(today, 40), to = addDays(from, 1)
  const close = (day, last) => ({ venue: V.name, name: 'Staff party', from: day, ...(last ? { to: last } : {}) })
  const card = await cardOf('close_dates', close(from, to))
  assert.match(card.warnings[0], /^Online orders stay open on .+, .+: this closes table bookings only\. To stop them too, .*Days with times of their own\.$/)
  const out = await done('close_dates', close(from, to))
  assert.deepEqual(out.online_orders_still_open, [from, to])
  assert.match(out.message, /^Closed for table bookings\. Online orders stay open/)
  // One of the days closed for online orders on its own page: only the other is said.
  const settings = await ok(owner.get('/api/orders/settings/' + V.id))
  const body = s => { const { venue_id, ...rest } = s.settings ?? s; return rest }
  await ok(owner.put('/api/orders/settings/' + V.id, { ...body(settings), special_days: [{ date: addDays(from, 5), name: 'Shut', windows: [], early: false }] }))
  assert.equal((await done('close_dates', close(addDays(from, 5)))).online_orders_still_open, undefined)
  // Ordering switched off: nothing to say.
  await ok(owner.put('/api/orders/settings/' + V.id, { ...body(settings), is_enabled: false }))
  const off = await cardOf('close_dates', close(addDays(from, 10)))
  assert.doesNotMatch(JSON.stringify(off), /Online orders/)
})
