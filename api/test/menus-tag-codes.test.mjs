// A published menu keeps the codes its dishes' tags had that day, and is read
// with the tags of today (migration 406, shared/menuTags.js). An allergen
// whose code was changed, or that was joined to another, used to drop off
// every live menu at once, with nothing said: the website, online ordering,
// the kiosk, the till, the menu screens, the Deliveroo file, the Allergy check.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { withTenant } from '../src/config/db.js'
import { menuSaveBody } from '../src/routes/menus.js'
import { loadMenuVersion, loadMenuVersions } from '../src/services/menuReleases.js'
import { tillConfig } from '../src/services/posSvc.js'
import { designerData } from '../src/services/screenSvc.js'
import { dishLevels } from '../../shared/kiosk.js'

let ids, owner, other, guest, V, menu, satay, rice
const tags = async () => ok(owner.get('/api/menus/dietary/all'), 'tags')
const tag = async key => (await tags()).find(t => t.standard_key === key || t.code === key)
const publish = () => ok(owner.post(`/api/menus/${menu.id}/publish`, {}), 'publish')

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); other = as(B.owner, ids.b); guest = as(null, null)
  V = (await ok(owner.post('/api/venues', { name: 'Zqx Codes', slug: 'zqx-codes', timezone: 'Europe/London' }), 'venue')).id
  await ok(owner.post('/api/menus/dietary/standard-allergens', {}))
  await ok(other.post('/api/menus/dietary/standard-allergens', {}))
  menu = await ok(owner.post('/api/menus', { name: 'Zqx Codes', slug: 'zqx-codes' }))
  await ok(owner.patch(`/api/menus/${menu.id}`, {
    ...menuSaveBody(await ok(owner.get(`/api/menus/${menu.id}`))), is_published: true,
    sections: [{ title: 'Mains', items: [
      { name: 'Zqx Satay', price_pence: 900, is_orderable: true, dietary: ['peanuts', 'milk'], allergen_levels: { milk: 'may_contain' } },
      { name: 'Zqx Rice', price_pence: 300, is_orderable: true, dietary: ['sesame'] },
    ] }],
  }), 'dishes')
  ;[satay, rice] = (await ok(owner.get(`/api/menus/${menu.id}`))).sections[0].items
  await publish()
  await ok(owner.put('/api/orders/settings/' + V, {
    is_enabled: true, hours: [0, 1, 2, 3, 4, 5, 6].map(day => ({ day, windows: [{ open: '00:00', close: '23:59' }] })),
    lead_time_mins: 15, slot_interval_mins: 15, max_orders_per_slot: 10, max_days_ahead: 2, min_order_pence: 0, payment_methods: ['pay_at_venue'],
  }), 'online ordering')
  await ok(owner.put(`/api/menu-times/venues/${V}`, { rows: [{ menu_id: menu.id, web: { use: 'menu' } }] }), 'on the website')
})
after(closeApp)

/** What every reader of the live menu has recorded on a dish, by the allergen's name. */
async function everywhere(dish = satay) {
  const named = (item, list) => Object.fromEntries(Object.entries(dishLevels(item)).map(([c, l]) => [list.find(t => t.code === c)?.label ?? '?' + c, l]))
  const find = (menus, list) => named(menus.flatMap(m => m.sections || []).flatMap(s => s.items || []).find(i => i.id === dish.id), list)
  const out = {}
  await withTenant(ids.a, async tx => {
    const live = await loadMenuVersions(tx, ids.a, { publishedOnly: true })
    out.website = find(live, live[0].dietary_tags)
    const one = await loadMenuVersion(tx, menu.id, ids.a)
    out.printed = find([one], one.dietary_tags)
    const till = await tillConfig(tx, ids.a, V)
    out.till = named(till.items[dish.id], till.dietary_tags)
    const screens = await designerData(tx, ids.a, { venueId: V })
    const s = JSON.parse(JSON.stringify(screens))
    out.screens = find(s.menus, s.tags || live[0].dietary_tags)
  })
  const online = await ok(guest.get('/order-api/venues/' + V), 'online ordering')
  const menus = online.menus || online.menu?.menus || [online.menu || online]
  out.online = find(menus, online.dietary_tags || online.menu?.dietary_tags)
  const check = await ok(owner.get(`/api/menus/${menu.id}/allergens?version=live`), 'allergy check')
  out.check = Object.fromEntries(Object.entries(check.sections[0].items.find(i => i.id === dish.id).levels).map(([id, l]) => [check.tags.find(t => t.id === id).label, l]))
  return out
}
/** Nothing to publish: the list, the publish window and the allergens say the same. */
async function nothingToPublish(why) {
  assert.equal((await ok(owner.get('/api/menus?status=1'))).find(m => m.id === menu.id).publish.changed, false, why + ': the list')
  const st = await ok(owner.get(`/api/menus/${menu.id}/publish`))
  assert.deepEqual([st.in_sync, st.changes], [true, []], why + ': the publish window')
  assert.deepEqual((await ok(owner.get('/api/menus/allergens/unpublished'))).menus, [], why + ': the allergens')
}
async function everywhereIs(want, why, dish) {
  for (const [where, got] of Object.entries(await everywhere(dish))) assert.deepEqual(got, want, where + ': ' + why)
}

test('changing an allergen\'s code leaves it on every live menu', async () => {
  const was = { Peanuts: 'contains', Milk: 'may_contain' }
  await everywhereIs(was, 'as published')
  const nuts = await tag('peanuts'), milk = await tag('milk')
  await ok(owner.patch('/api/menus/dietary/' + nuts.id, { code: 'p' }))
  await ok(owner.patch('/api/menus/dietary/' + milk.id, { code: 'dairy' }))
  await everywhereIs(was, 'after the codes changed')
  await nothingToPublish('after the codes changed')
  // Again, and back to the first: still the same allergen.
  await ok(owner.patch('/api/menus/dietary/' + nuts.id, { code: 'pn' }))
  await everywhereIs(was, 'after a second change')
  await ok(owner.patch('/api/menus/dietary/' + nuts.id, { code: 'peanuts' }))
  await everywhereIs(was, 'after the first code came back')
})

test('a code another tag had can\'t be taken, so it never claims that tag\'s dishes', async () => {
  const other = { label: 'Zqx other', glyph: 'Z', kind: 'allergen' }
  for (const code of ['milk', 'p', 'pn']) {
    const res = await owner.post('/api/menus/dietary', { ...other, code })
    assert.equal(res.status, 422, code)
    assert.match(res.json.error, /means (Milk|Peanuts) on menus you published before/)
  }
  const zqx = await ok(owner.post('/api/menus/dietary', { ...other, code: 'zqx' }))
  assert.equal((await owner.patch('/api/menus/dietary/' + zqx.id, { code: 'milk' })).status, 422)
  await ok(owner.patch('/api/menus/dietary/' + zqx.id, { code: 'zqx2' }))
  await ok(owner.delete('/api/menus/dietary/' + zqx.id))
  // Another group's codes are its own.
  await ok(as(B.owner, ids.b).post('/api/menus/dietary', { ...other, code: 'pn' }))
})

test('an allergen joined to another stays on the live menus as that one, at the stronger level', async () => {
  const milk = await tag('milk'), cream = await ok(owner.post('/api/menus/dietary', { code: 'cream', label: 'Zqx Cream', glyph: 'C', kind: 'allergen' }))
  await ok(owner.post(`/api/menus/dietary/${milk.id}/merge`, { into_id: cream.id }))
  await everywhereIs({ Peanuts: 'contains', 'Zqx Cream': 'may_contain' }, 'joined')
  await nothingToPublish('joined')
  assert.ok((await tag('cream')).old_codes.includes('milk') && (await tag('cream')).old_codes.includes('dairy'))
})

test('a dish with both of two joined allergens keeps the stronger level, in the draft and for guests', async () => {
  const [oats, wheat] = await Promise.all(['zqx-oats', 'zqx-wheat'].map(code =>
    ok(owner.post('/api/menus/dietary', { code, label: code, glyph: 'O', kind: 'allergen' }))))
  const on = { [oats.id]: 'contains', [wheat.id]: 'may_contain' }
  const before = (await ok(owner.get(`/api/menus/${menu.id}/allergens`))).sections[0].items.find(i => i.id === rice.id).levels
  await ok(owner.put(`/api/menus/${menu.id}/allergens`, { items: [{ item_id: rice.id, levels: { ...before, ...on } }] }))
  await publish()
  await ok(owner.post(`/api/menus/dietary/${oats.id}/merge`, { into_id: wheat.id }))
  await everywhereIs({ Sesame: 'contains', 'zqx-wheat': 'contains' }, 'both joined', rice)
  await nothingToPublish('both joined')
  await ok(owner.put(`/api/menus/${menu.id}/allergens`, { items: [{ item_id: rice.id, levels: before }] }))
  await publish()
  await ok(owner.delete('/api/menus/dietary/' + wheat.id))
})

test('an editor left open since before the change doesn\'t drop the allergen', async () => {
  const body = menuSaveBody(await ok(owner.get(`/api/menus/${menu.id}`)))
  assert.deepEqual(body.sections[0].items[1].dietary, ['sesame'])
  await ok(owner.patch('/api/menus/dietary/' + (await tag('sesame')).id, { code: 'ses' }))
  await ok(owner.patch(`/api/menus/${menu.id}`, body))
  assert.deepEqual((await ok(owner.get(`/api/menus/${menu.id}`))).sections[0].items[1].dietary, ['ses'])
  await everywhereIs({ Sesame: 'contains' }, 'the rice', rice)
})

test('an allergen guests see can\'t be deleted, nor made a diet tag by joining it to one', async () => {
  const nuts = await tag('peanuts')
  const no = await owner.delete('/api/menus/dietary/' + nuts.id)
  assert.equal(no.status, 409)
  assert.match(no.json.error, /^Peanuts is on 1 dish of menus guests see now or soon \(Zqx Codes\).*publish first/)
  const diet = await ok(owner.post('/api/menus/dietary', { code: 'zqx-hot', label: 'Zqx Hot', glyph: 'H', kind: 'dietary' }))
  assert.equal((await owner.post(`/api/menus/dietary/${nuts.id}/merge`, { into_id: diet.id })).status, 409)
  await everywhereIs({ Peanuts: 'contains', 'Zqx Cream': 'may_contain' }, 'nothing went')
  // Another group can't, and learns nothing.
  assert.equal((await other.delete('/api/menus/dietary/' + nuts.id)).status, 404)

  // Off the dish, but guests see the published menu still.
  await ok(owner.put(`/api/menus/${menu.id}/allergens`, { items: [{ item_id: satay.id, levels: {} }] }))
  assert.equal((await owner.delete('/api/menus/dietary/' + nuts.id)).status, 409)
  await publish()
  await ok(owner.delete('/api/menus/dietary/' + nuts.id))
  // One nobody uses, and a diet tag, go as before.
  await ok(owner.delete('/api/menus/dietary/' + (await tag('lupin')).id))
  await ok(owner.delete('/api/menus/dietary/' + diet.id))
})

test('one on a menu set to go live later can\'t be deleted either', async () => {
  const eggs = await tag('eggs')
  await ok(owner.put(`/api/menus/${menu.id}/allergens`, { items: [{ item_id: satay.id, levels: { [eggs.id]: 'contains' } }] }))
  await ok(owner.post(`/api/menus/${menu.id}/publish`, { goes_live_at: new Date(Date.now() + 86400000).toISOString() }), 'scheduled')
  await ok(owner.put(`/api/menus/${menu.id}/allergens`, { items: [{ item_id: satay.id, levels: {} }] }))
  assert.equal((await owner.delete('/api/menus/dietary/' + eggs.id)).status, 409)
})

test('its translations and its Deliveroo codes go with it to the new code', async () => {
  const t = await ok(owner.post('/api/menus/dietary', { code: 'zqx-l', label: 'Zqx Lupin', glyph: 'L', kind: 'allergen' }))
  await ok(owner.put('/api/menus/translations', { lang: 'de', texts: { 'tag:zqx-l': 'Lupinen' } }))
  await ok(owner.put(`/api/deliveroo/venues/${V}/settings`, { menu_ids: [menu.id], allergen_map: { 'zqx-l': ['lupin'] } }), 'Deliveroo')
  await ok(owner.patch('/api/menus/dietary/' + t.id, { code: 'zqx-m' }))
  const de = await ok(owner.get('/api/menus/translations?lang=de'))
  assert.match(JSON.stringify(de), /"tag:zqx-m"[^}]*Lupinen|Lupinen[^}]*"tag:zqx-m"/)
  const d = await ok(owner.get(`/api/deliveroo/venues/${V}`))
  assert.deepEqual(d.settings.allergen_map['zqx-m'], ['lupin'])
  assert.equal(d.settings.allergen_map['zqx-l'], undefined)
})
