// How long food keeps and the containers of it in the kitchen (migration 450,
// docs/PROCESS_FLOWS.md step 7): the group's figures set, changed and taken away
// by Manage; a thawed tray logged with its dates and its label printed, once for
// one save sent twice; no figure, no made-up date; never later than the pack or
// what it was made from, also through one with no use-by; a label again with the
// allergens it was logged with; made sooner, never later; a printer that can't
// print doesn't stop the log; used, thrown away and put back; a batch's tubs
// listed with it and ended by its undo;
// a merged item's rows moved; no stock moved; permissions, venues and groups.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { toText } from '../../shared/pos/tickets.js'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')

let ids, owner, operator, viewer, bOwner, soho, leeds, bVenue, thighs, wings, box, sauce, printer, broken
const keep = (body, who = owner) => who.put('/api/stock/keeps', body)
const log = (body, who = owner, venue = soho) => who.post(`/api/stock/venues/${venue}/ready`, body)
const preview = (body, who = owner, venue = soho) => who.post(`/api/stock/venues/${venue}/ready/preview`, body)
const list = (who = owner, venue = soho) => ok(who.get(`/api/stock/venues/${venue}/ready`))
const end = (body, who = owner, venue = soho) => who.post(`/api/stock/venues/${venue}/ready/end`, body)
const back = (body, who = owner, venue = soho) => who.post(`/api/stock/venues/${venue}/ready/reopen`, body)
const hoursOn = (at, h) => new Date(new Date(at).getTime() + h * 3600_000).toISOString()
const jobs = () => sql`SELECT title, ops FROM pos_print_jobs WHERE tenant_id = ${ids.a} AND kind = 'label' ORDER BY created_at`

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); viewer = as(A.viewer, ids.a); bOwner = as(B.owner, ids.b)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-ready', timezone: 'Europe/London', currency: 'GBP' }))).id
  leeds = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds-ready', timezone: 'Europe/London', currency: 'GBP' }))).id
  bVenue = (await ok(bOwner.post('/api/venues', { name: 'Away', slug: 'away-ready', timezone: 'Europe/London' }))).id
  await sql`INSERT INTO pos_settings (tenant_id, venue_id) SELECT ${ids.a}, x FROM unnest(${[soho, leeds]}::uuid[]) x ON CONFLICT DO NOTHING`
  const item = (name, more = {}) => ok(owner.post('/api/inventory/items', { name, base_unit: 'g', ...more }))
  thighs = await item('Chicken thighs', { storage: 'frozen' })
  wings = await item('Chicken thighs (old)', { storage: 'frozen' })
  box = await item('Burger box', { base_unit: 'each' })
  await ok(owner.patch('/api/inventory/items/' + box.id, { not_food: true }))
  sauce = await ok(owner.post('/api/recipes', { name: 'Chicken mix', kind: 'prep', status: 'live', yield_qty: 4, yield_unit: 'kg', shelf_life_hours: 48, lines: [{ item_id: thighs.id, qty: 4, unit: 'kg' }] }))
  await sql`INSERT INTO pos_devices (tenant_id, venue_id, name, kind, short_code, secret_hash) VALUES (${ids.a}, ${soho}, 'Hub', 'hub', 'HB', 'x')`
  ;[{ id: printer }] = await sql`INSERT INTO pos_printers (tenant_id, venue_id, name, connection, host, columns) VALUES (${ids.a}, ${soho}, 'Prep printer', 'hub', '10.0.0.9', 42) RETURNING id`
  ;[{ id: broken }] = await sql`INSERT INTO pos_printers (tenant_id, venue_id, name, connection, host, columns) VALUES (${ids.a}, ${leeds}, 'Leeds printer', 'hub', '10.0.0.8', 42) RETURNING id`
})
test.after(async () => { await closeApp() })

const THAW = () => ({ item_id: thighs.id, state: 'thawed', ready_after_mins: 1440, keeps_mins: 2880, counted_from: 'ready', top_up: 'never' })

test('with no figure nothing is made up: it is logged with no use-by, or with a person\'s own', async () => {
  const p = await ok(preview({ item_id: thighs.id, state: 'thawed' }))
  assert.equal(p.label.use_by, null); assert.equal(p.label.can_print, true)
  assert.match(p.label.missing.map(m => m.text).join(' '), /How long Chicken thighs keeps once thawed isn't known/)
  assert.match(toText(p.ops, 42), /USE BY ____/)
  const own = hoursOn(new Date(), 20)
  const r = await ok(log({ item_id: thighs.id, state: 'thawed', use_by: own }), 201)
  assert.equal(r.rows[0].use_by, own); assert.equal(r.rows[0].use_by_from, 'typed')
  await ok(end({ ids: [r.rows[0].id], how: 'used' }))
})

test('a product no recipe uses still says its allergens, or that nobody has', async () => {
  const sup = await ok(owner.post('/api/suppliers', { name: 'Ready Foods', send_method: 'print' }))
  const mayo = await ok(owner.post('/api/inventory/items', { name: 'Mayonnaise', base_unit: 'g' }))
  const q = (await ok(owner.post(`/api/inventory/items/${mayo.id}/quotes`, { supplier_id: sup.id, pack_name: 'Tub', pack_count: 1, pack_qty: 10, pack_unit: 'kg', price: 20 }))).quotes[0]
  const before = await ok(preview({ item_id: mayo.id, state: 'opened' }))
  assert.equal(before.label.allergens_known, false)
  assert.doesNotMatch(before.label.missing.map(m => m.text).join(' '), /no longer on Items/)
  await ok(owner.put(`/api/inventory/quotes/${q.id}/allergens`, { known: true, contains: ['eggs'], may_contain: [], source: 'Spec' }))
  const p = await ok(preview({ item_id: mayo.id, state: 'opened' }))
  assert.equal(p.label.allergens_known, true); assert.match(toText(p.ops, 42), /Contains: EGGS/)
  const r = await ok(log({ item_id: mayo.id, state: 'opened', printer_id: printer }), 201)
  assert.match(toText((await jobs()).at(-1).ops, 42), /Contains: EGGS/)
  const [tub] = r.rows
  const again = async () => { await ok(owner.post(`/api/stock/venues/${soho}/ready/${tub.id}/label`, { printer_id: printer }), 201); return toText((await jobs()).at(-1).ops, 42).replace(/\s+/g, ' ') }
  assert.match(await again(), /Contains: EGGS\./)
  // Another mayonnaise from now on, with mustard and no egg: the one in the tub is the old one.
  await ok(owner.put(`/api/inventory/quotes/${q.id}/allergens`, { known: true, contains: ['mustard'], may_contain: [], source: 'Spec' }))
  assert.deepEqual((await ok(preview({ item_id: mayo.id, state: 'opened' }))).label.contains, ['mustard'])
  assert.match(await again(), /Contains: EGGS, MUSTARD\./, 'never fewer than it was logged with')
  const small = await ok(log({ item_id: mayo.id, state: 'portioned', from_id: tub.id }), 201)
  assert.deepEqual([small.rows[0].contains, small.rows[0].allergens_known], [['eggs', 'mustard'], true], 'nor is a pot filled from it')
  await ok(owner.put(`/api/inventory/quotes/${q.id}/allergens`, { known: false, contains: [], may_contain: [], source: null }))
  const text = await again()
  assert.match(text, /ALLERGENS NOT ALL KNOWN/); assert.match(text, /Known so far: EGGS\./)
  await ok(end({ ids: [tub.id, small.rows[0].id], how: 'used' }))
})

test('the group\'s figures: one a thing and state, changed in place, for Manage', async () => {
  const k = await ok(keep(THAW()))
  assert.equal(k.name, 'Chicken thighs'); assert.equal(k.keeps_mins, 2880)
  const again = await ok(keep({ ...THAW(), keeps_mins: 1440 }))
  assert.equal(again.id, k.id); assert.equal(again.keeps_mins, 1440)
  await ok(keep(THAW()))
  assert.equal((await ok(viewer.get('/api/stock/keeps'))).keeps.length, 1)
  assert.equal((await keep(THAW(), operator)).status, 403)
  assert.equal((await keep({ ...THAW(), recipe_id: sauce.id })).json.code, 'thing')
  assert.equal((await keep({ ...THAW(), item_id: box.id })).json.code, 'not_food')
  assert.equal((await keep({ ...THAW(), counted_from: 'start', keeps_mins: 1440 })).json.code, 'keep')
  assert.equal((await keep({ item_id: thighs.id, state: 'made', keeps_mins: 60 })).status, 400)
  assert.equal((await keep({ recipe_id: sauce.id, state: 'delivered', keeps_mins: 60 })).json.code, 'state')
  assert.equal((await bOwner.put('/api/stock/keeps', THAW())).status, 404, 'another group\'s item')
  assert.equal((await bOwner.delete('/api/stock/keeps/' + k.id)).status, 404)
  const out = await ok(keep({ recipe_id: sauce.id, state: 'out', keeps_mins: 120 }))
  assert.equal((await owner.delete('/api/stock/keeps/' + out.id)).status, 204)
})

test('four trays thawed: four rows with their dates, four labels, and once for one save sent twice', async () => {
  const at = new Date(Date.now() - 30 * 60_000).toISOString()
  const before = (await jobs()).length
  const moves = (await sql`SELECT 1 FROM stock_adjustments WHERE tenant_id = ${ids.a}`).length
  const body = { item_id: thighs.id, state: 'thawed', started_at: at, holds_qty: 2.5, holds_unit: 'kg', containers: 4, printer_id: printer, save_key: randomUUID() }
  const r = await ok(log(body, operator), 201)
  assert.equal(r.rows.length, 4); assert.equal(r.printed.copies, 4); assert.equal(r.print_problem, null)
  for (const x of r.rows) {
    assert.equal(x.ready_at, hoursOn(at, 24)); assert.equal(x.use_by, hoursOn(at, 72)); assert.equal(x.use_by_from, 'keeps')
    assert.equal(x.holds_qty, 2.5); assert.equal(x.holds_unit, 'kg'); assert.equal(x.top_up, 'never')
  }
  const all = await jobs()
  assert.equal(all.length, before + 1)
  const text = toText(all.at(-1).ops, 42)
  assert.match(text, /THAWED/); assert.match(text, /READY/); assert.match(text, /Holds 2\.5 kg/); assert.equal((text.match(/USE BY/g) || []).length, 4)
  const twice = await ok(log(body, operator))
  assert.equal(twice.again, true); assert.deepEqual(twice.rows.map(x => x.id).sort(), r.rows.map(x => x.id).sort())
  assert.equal((await jobs()).length, before + 1, 'not printed again')
  assert.equal((await log({ ...body, containers: 3 }, operator)).json.code, 'saved_before')
  assert.equal((await list(viewer)).ready.length, 4)
  assert.equal((await sql`SELECT 1 FROM stock_adjustments WHERE tenant_id = ${ids.a}`).length, moves, 'no stock moved')
})

test('used, thrown away, put back; the label again with its first dates', async () => {
  const { ready } = await list()
  const [a, b, c] = ready
  assert.equal((await ok(end({ ids: [a.id], how: 'used' }, operator))).rows[0].ended_how, 'used')
  await ok(end({ ids: [b.id, c.id], how: 'thrown' }))
  assert.equal((await end({ ids: [a.id], how: 'used' })).json.code, 'ended')
  let now = await list()
  assert.equal(now.ready.length, 1); assert.equal(now.ended.filter(x => x.ended_how === 'thrown').length, 2)
  await ok(back({ ids: [b.id] }, operator))
  now = await list()
  assert.equal(now.ready.length, 2); assert.equal(now.ready.find(x => x.id === b.id).use_by, b.use_by)
  assert.equal((await back({ ids: [b.id] })).json.code, 'open')
  const again = (id, body = { printer_id: printer }, who = owner, venue = soho) => who.post(`/api/stock/venues/${venue}/ready/${id}/label`, body)
  assert.equal((await ok(again(b.id), 201)).title, 'Chicken thighs')
  assert.match(toText((await jobs()).at(-1).ops, 42), /USE BY/)
  assert.equal((await again(a.id)).json.code, 'ended')
  assert.equal((await again(b.id, { printer_id: broken })).status, 404, 'another venue\'s printer')
  assert.equal((await again(b.id, { printer_id: printer }, owner, leeds)).status, 404, 'another venue\'s tray')
  assert.equal((await list()).ready.length, 2, 'a label again makes no tray')
  await sql`UPDATE work_ready SET ended_at = now() - interval '2 days' WHERE id = ${a.id}`
  assert.equal((await back({ ids: [a.id] })).json.code, 'late')
})

test('never later than the pack, or what it was made from', async () => {
  const day = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10)
  const p = await ok(preview({ item_id: thighs.id, state: 'thawed', pack_day: day }))
  assert.equal(p.use_by_from, 'pack'); assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(p.label.use_by)), day)
  const [tray] = (await list()).ready
  const mix = await ok(log({ recipe_id: sauce.id, state: 'made', from_id: tray.id, started_at: new Date().toISOString(), containers: 2 }), 201)
  assert.equal(mix.rows[0].use_by_from, 'keeps', 'two days is sooner than the tray\'s three')
  await sql`UPDATE work_ready SET use_by = now() + interval '5 hours' WHERE id = ${tray.id}`
  const near = await ok(log({ recipe_id: sauce.id, state: 'made', from_id: tray.id }), 201)
  assert.equal(near.rows[0].use_by_from, 'source'); assert.equal(near.rows[0].from_name, 'Chicken thighs')
  assert.equal((await log({ recipe_id: sauce.id, state: 'made', from_id: tray.id, use_by: hoursOn(new Date(), 30) })).json.code, 'dates')
  await ok(end({ ids: [tray.id], how: 'thrown' }))
  assert.equal((await log({ recipe_id: sauce.id, state: 'made', from_id: tray.id })).json.code, 'from')
  assert.equal((await log({ recipe_id: sauce.id, state: 'made', from_id: randomUUID() })).status, 404)
  await ok(end({ ids: [...mix.rows, ...near.rows].map(r => r.id), how: 'used' }))
})

test('a date on the pack is kept where nobody has said how long it keeps, and passed on', async () => {
  const day = new Date(Date.now() + 86400_000).toISOString().slice(0, 10)
  const cut = await ok(log({ item_id: thighs.id, state: 'cut', pack_day: day, printer_id: printer }), 201)
  const [c] = cut.rows
  assert.equal(c.use_by, null, 'how long it keeps once cut isn\'t known'); assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(c.not_after)), day)
  assert.match(toText((await jobs()).at(-1).ops, 42), /USE BY ____[\s\S]*Never after/)
  const mix = await ok(log({ recipe_id: sauce.id, state: 'made', from_id: c.id }), 201)
  assert.equal(mix.rows[0].use_by, c.not_after, 'its recipe says two days, the chicken in it has one'); assert.equal(mix.rows[0].use_by_from, 'source')
  const portion = await ok(log({ item_id: thighs.id, state: 'portioned', from_id: c.id }), 201)
  assert.deepEqual([portion.rows[0].use_by, portion.rows[0].not_after], [null, c.not_after], 'and on again')
  assert.equal((await log({ item_id: thighs.id, state: 'portioned', from_id: c.id, use_by: hoursOn(c.not_after, 1) })).json.code, 'dates')
  const [bare] = (await ok(log({ item_id: thighs.id, state: 'cut' }), 201)).rows
  const from = await ok(preview({ recipe_id: sauce.id, state: 'made', from_id: bare.id }))
  assert.match(from.label.missing.map(m => m.text).join(' '), /No use-by is known for the Chicken thighs it was made from/); assert.equal(from.label.can_print, true)
  await sql`UPDATE work_ready SET not_after = now() - interval '1 hour' WHERE id = ${c.id}`
  assert.equal((await log({ recipe_id: sauce.id, state: 'made', from_id: c.id })).json.code, 'dates')
  assert.equal((await owner.post(`/api/stock/venues/${soho}/ready/${c.id}/label`, { printer_id: printer })).json.code, 'past')
  await ok(end({ ids: [c, bare, mix.rows[0], portion.rows[0]].map(r => r.id), how: 'used' }))
})

test('what can\'t be logged says why; a printer that can\'t print doesn\'t stop it', async () => {
  const code = async body => (await log({ item_id: thighs.id, state: 'thawed', ...body })).json.code
  assert.equal(await code({ started_at: hoursOn(new Date(), 2) }), 'started_at')
  assert.equal(await code({ started_at: hoursOn(new Date(), -24 * 20) }), 'started_at')
  assert.equal(await code({ started_at: hoursOn(new Date(), -24 * 5) }), 'dates', 'past its use-by already')
  assert.equal(await code({ state: 'made' }), 'state')
  assert.equal(await code({ holds_qty: 2, holds_unit: 'l' }), 'holds')
  assert.equal(await code({ holds_qty: 2 }), 'holds')
  assert.equal((await log({ item_id: box.id, state: 'opened' })).json.code, 'not_food')
  const r = await ok(log({ item_id: thighs.id, state: 'thawed', printer_id: broken }, owner, leeds), 201)
  assert.equal(r.printed, null); assert.match(r.print_problem, /./); assert.equal(r.rows.length, 1)
  const pick = await ok(owner.get(`/api/stock/venues/${soho}/ready/pickers`))
  assert.deepEqual(pick.things.map(t => t.name), ['Chicken mix', 'Chicken thighs', 'Chicken thighs (old)', 'Mayonnaise'], 'no box')
  assert.deepEqual(pick.printers.map(x => x.name), ['Prep printer'])
})

test('a batch goes on the list with its tubs, and leaves it when it is undone', async () => {
  await ok(owner.put('/api/stock/production/recipes/' + sauce.id, { keep: true }))
  const b = await ok(owner.post(`/api/stock/venues/${soho}/production`, { recipe_id: sauce.id, qty: 1, unit: 'batch', containers: 4 }), 201)
  const tubs = (await list()).ready.filter(r => r.production_id === b.id)
  assert.deepEqual([tubs[0].contains, tubs[0].allergens_known], [[], false], 'nobody has said what is in the chicken')
  assert.equal(tubs.length, 4); assert.equal(tubs[0].holds_qty, 1000); assert.equal(tubs[0].holds_unit, 'g'); assert.equal(tubs[0].use_by, b.use_by)
  await ok(end({ ids: [tubs[0].id], how: 'used' }))
  // Made sooner, its label and the list say the same; it never gets later.
  const sooner = (body, who = owner, venue = soho) => who.post(`/api/stock/venues/${venue}/ready/sooner`, body)
  const left = tubs.slice(1).map(r => r.id), by = hoursOn(new Date(), 10)
  const s = await ok(sooner({ ids: left, use_by: by }, operator))
  assert.deepEqual(s.rows.map(r => [r.use_by, r.use_by_from]), left.map(() => [by, 'typed']))
  assert.deepEqual((await list()).ready.filter(r => r.production_id === b.id).map(r => r.use_by), left.map(() => by))
  await ok(owner.post(`/api/stock/venues/${soho}/ready/${left[0]}/label`, { printer_id: printer }), 201)
  const at = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' }).format(new Date(by))
  assert.match(toText((await jobs()).at(-1).ops, 42), new RegExp('USE BY .* ' + at))
  assert.equal((await sooner({ ids: left, use_by: hoursOn(by, 1) })).json.code, 'dates', 'not even back to what it was')
  assert.equal((await sooner({ ids: left, use_by: hoursOn(new Date(), -1) })).json.code, 'dates')
  assert.equal((await sooner({ ids: [tubs[0].id], use_by: hoursOn(new Date(), 1) })).json.code, 'ended')
  assert.equal((await sooner({ ids: left, use_by: hoursOn(new Date(), 1) }, viewer)).status, 403)
  assert.equal((await sooner({ ids: left, use_by: hoursOn(new Date(), 1) }, owner, leeds)).status, 404)
  await ok(owner.post(`/api/stock/production/${b.id}/undo`, {}))
  const now = await list()
  assert.equal(now.ready.filter(r => r.production_id === b.id).length, 0)
  assert.deepEqual(now.ended.filter(r => r.production_id === b.id).map(r => r.ended_how).sort(), ['undone', 'undone', 'undone', 'used'])
  assert.equal((await back({ ids: [tubs[1].id] })).json.code, 'undone')
  assert.equal((await back({ ids: [tubs[0].id] })).json.code, 'undone', 'nor the one used before the undo')
  assert.equal((await log({ recipe_id: sauce.id, state: 'portioned', from_id: tubs[0].id })).json.code, 'from')
  const one = await ok(owner.post(`/api/stock/venues/${soho}/production`, { recipe_id: sauce.id, qty: 1, unit: 'batch' }), 201)
  assert.equal((await list()).ready.filter(r => r.production_id === one.id).length, 1)
  await ok(owner.post(`/api/stock/production/${one.id}/undo`, {}))
  const old = await ok(owner.post(`/api/stock/venues/${soho}/production`, { recipe_id: sauce.id, qty: 1, unit: 'batch' }), 201)
  assert.ok(old.id)
})

test('one nobody tapped goes off the list three days after its use-by', async () => {
  const r = await ok(log({ item_id: thighs.id, state: 'thawed' }), 201)
  const id = r.rows[0].id
  await sql`UPDATE work_ready SET use_by = now() - interval '2 days' WHERE id = ${id}`
  assert.ok((await list()).ready.some(x => x.id === id), 'past its use-by, and said so')
  assert.equal((await owner.post(`/api/stock/venues/${soho}/ready/${id}/label`, { printer_id: printer })).json.code, 'past')
  await sql`UPDATE work_ready SET use_by = now() - interval '4 days' WHERE id = ${id}`
  assert.ok(!(await list()).ready.some(x => x.id === id))
  // With no use-by it is a week from when it was logged, so one logged late is there.
  const [late] = (await ok(log({ item_id: thighs.id, state: 'cut', started_at: hoursOn(new Date(), -24 * 10) }), 201)).rows
  assert.ok((await list()).ready.some(x => x.id === late.id))
  await sql`UPDATE work_ready SET created_at = now() - interval '8 days' WHERE id = ${late.id}`
  const now = await list()
  assert.ok(!now.ready.some(x => x.id === late.id)); assert.match(now.day_starts_at, /^\d\d:\d\d/)
})

test('two items made one: the kept one\'s figure stands, and its trays are its own', async () => {
  await ok(keep({ item_id: wings.id, state: 'thawed', keeps_mins: 600 }))
  await ok(keep({ item_id: wings.id, state: 'cut', keeps_mins: 300 }))
  const r = await ok(log({ item_id: wings.id, state: 'cut' }), 201)
  const merge = more => ok(owner.post(`/api/inventory/items/${thighs.id}/merge`, { from_item_id: wings.id, ...more }))
  const { stamp } = await merge({ dry_run: true })
  await merge({ stamp })
  const { keeps } = await ok(owner.get('/api/stock/keeps'))
  assert.deepEqual(keeps.filter(k => k.item_id === thighs.id).map(k => [k.state, k.keeps_mins]).sort(), [['cut', 300], ['thawed', 2880]])
  assert.equal((await sql`SELECT item_id FROM work_ready WHERE id = ${r.rows[0].id}`)[0].item_id, thighs.id)
})

test('who may: View reads, Use logs at their venue, another group sees none of it', async () => {
  const body = { item_id: thighs.id, state: 'thawed' }
  assert.equal((await log(body, viewer)).status, 403)
  await ok(preview(body, viewer))
  assert.equal((await ok(viewer.get(`/api/stock/venues/${soho}/ready`))).can_log, false)
  const [tray] = (await ok(log(body), 201)).rows
  assert.equal((await end({ ids: [tray.id], how: 'used' }, viewer)).status, 403)
  assert.equal((await end({ ids: [tray.id], how: 'used' }, owner, leeds)).status, 404)
  assert.equal((await bOwner.get(`/api/stock/venues/${soho}/ready`)).status, 404)
  assert.equal((await end({ ids: [tray.id], how: 'used' }, bOwner, bVenue)).status, 404)
  assert.equal((await log(body, bOwner, bVenue)).status, 404)
  assert.equal((await ok(bOwner.get('/api/stock/keeps'))).keeps.length, 0)
})
