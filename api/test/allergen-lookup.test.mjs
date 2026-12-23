// The Allergen lookup without Menus access (migration 258, OUTSTANDING 44
// item 1): a role with the `allergens` module and no Menus reads the live
// allergens of a published menu, but not the draft; a role with neither is
// refused; the Overview tile and the dashboard widget follow the module, and
// Pepper's find_dishes answers from live menus for it.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { withTenant } from '../src/config/db.js'
import { menuSaveBody } from '../src/routes/menus.js'
import { toolAllowed, audienceTools, parseInput } from '../src/ai/tools/index.js'
import { makeContext } from '../src/ai/context.js'
import { WIDGET_MODULE } from '../src/routes/hsDashboards.js'
import { TILE_MODULE } from '../src/routes/dashboardTiles.js'

const HOST = 'a-host'
const NONE = 'a-nobody'
let ids, owner, host, nobody, other, menu

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  other = as(B.owner, ids.b)
  // A Host: answers allergy questions, has no Menus.
  const hostRole = await ok(owner.post('/api/access/roles', {
    key: 'host', label: 'Host', permissions: { allergens: 'view', menus: 'none', bookings: 'manage' },
  }), 'host role')
  const noneRole = await ok(owner.post('/api/access/roles', {
    key: 'runner', label: 'Runner', permissions: { allergens: 'none', menus: 'none' },
  }), 'runner role')
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
            VALUES (${ids.a}, ${HOST + '@test.local'}, 'operator', ${HOST}, ${hostRole.id}),
                   (${ids.a}, ${NONE + '@test.local'}, 'operator', ${NONE}, ${noneRole.id})`
  host = as(HOST, ids.a)
  nobody = as(NONE, ids.a)

  const m = await ok(owner.post('/api/menus', { name: 'Lunch', slug: 'lunch-al' }))
  const full = await ok(owner.get(`/api/menus/${m.id}`))
  await ok(owner.patch(`/api/menus/${m.id}`, {
    ...menuSaveBody(full),
    sections: [{ title: 'Mains', items: [{ name: 'Pad Thai', price_pence: 1000 }, { name: 'Jasmine Rice', price_pence: 300 }] }],
  }))
  menu = await ok(owner.get(`/api/menus/${m.id}`))
  const matrix = await ok(owner.get(`/api/menus/${m.id}/allergens`))
  const peanuts = matrix.tags.find(t => t.standard_key === 'peanuts')
  const pad = menu.sections[0].items.find(i => i.name === 'Pad Thai')
  await ok(owner.put(`/api/menus/${m.id}/allergens`, { items: [{ item_id: pad.id, levels: { [peanuts.id]: 'contains' } }] }))
  await ok(owner.post(`/api/menus/${m.id}/publish`, {}))
})
after(closeApp)

test('the lookup reads live allergens with the Allergen lookup alone; the draft needs Menus', async () => {
  const live = await ok(host.get(`/api/menus/${menu.id}/allergens?version=live`), 'live lookup')
  const pad = live.sections.flatMap(s => s.items).find(i => i.name === 'Pad Thai')
  assert.equal(Object.values(pad.levels)[0], 'contains', 'the live allergen is there')

  const draft = await host.get(`/api/menus/${menu.id}/allergens`)
  assert.equal(draft.status, 403, 'the draft is the matrix: Menus only')

  const none = await nobody.get(`/api/menus/${menu.id}/allergens?version=live`)
  assert.equal(none.status, 403, 'neither module: refused')

  // The owner still reads both; another tenant can't read this menu.
  await ok(owner.get(`/api/menus/${menu.id}/allergens`))
  const cross = await other.get(`/api/menus/${menu.id}/allergens?version=live`)
  assert.equal(cross.status, 404, 'another tenant gets nothing')
})

test('the matrix save stays Menus manage', async () => {
  const res = await host.put(`/api/menus/${menu.id}/allergens`, { items: [] })
  assert.equal(res.status, 403)
})

test('/me: the module, the menu link and the Overview tile follow Allergen lookup', async () => {
  await ok(owner.post('/api/dashboard-tiles', { tile_type: 'allergen_lookup' }), 'tile')
  const hostMe = await ok(host.get('/api/me'))
  assert.equal(hostMe.permissions.allergens, 'view')
  assert.ok(hostMe.dashboard_tiles.some(t => t.tile_type === 'allergen_lookup'), 'the tile for the host')
  const nobodyMe = await ok(nobody.get('/api/me'))
  assert.ok(!nobodyMe.dashboard_tiles.some(t => t.tile_type === 'allergen_lookup'), 'no tile without the module')
  const links = []
  const walk = list => { for (const n of list || []) { if (n.route) links.push(n.route); walk(n.children) } }
  walk(hostMe.nav_tree)
  assert.ok(links.includes('/allergens'), 'the Allergens link for the host')
  assert.ok(!links.includes('/menus/allergens'), 'not the matrix')
  const nobodyLinks = []
  const walk2 = list => { for (const n of list || []) { if (n.route) nobodyLinks.push(n.route); walk2(n.children) } }
  walk2(nobodyMe.nav_tree)
  assert.ok(!nobodyLinks.includes('/allergens'), 'no link without the module')
  // The built-in roles have it by default.
  const viewerMe = await ok(as(A.viewer, ids.a).get('/api/me'))
  assert.equal(viewerMe.permissions.allergens, 'view')
})

test('the dashboard widget and the tile are gated by the Allergen lookup', () => {
  assert.equal(WIDGET_MODULE.allergen_lookup, 'allergens')
  assert.equal(TILE_MODULE.allergen_lookup, 'allergens')
})

test('Pepper: find_dishes is listed and answers from live menus with the Allergen lookup alone', async () => {
  const find = audienceTools('staff').find(t => t.name === 'find_dishes')
  assert.ok(toolAllowed(find, { allergens: 'view', menus: 'none' }), 'listed with the lookup')
  assert.ok(toolAllowed(find, { menus: 'view' }), 'listed with Menus')
  assert.ok(!toolAllowed(find, { allergens: 'none', menus: 'none' }), 'not with neither')
  const getMenu = audienceTools('staff').find(t => t.name === 'get_menu')
  assert.ok(!toolAllowed(getMenu, { allergens: 'view', menus: 'none' }), 'other menu tools still need Menus')
})

/** A staff tool run as the owner (Pepper's chat). */
async function pepper(name, input) {
  const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
  const ctx = makeContext({
    app: await getApp(), channel: 'staff_chat', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + A.owner },
    principal: { sub: A.owner, email: A.owner + '@test.local' }, actor: A.owner + '@test.local',
  })
  const tool = audienceTools('staff').find(t => t.name === name)
  return tool.run(ctx, parseInput(tool, input))
}

test('a combo is looked up by the dishes it can hold, and says when one of them has nothing recorded', async () => {
  const m = await ok(owner.post('/api/menus', { name: 'Deals', slug: 'deals-al' }))
  const id = n => '00000000-0000-4000-8000-00000000000' + n
  const step = (n, name, ...options) => ({ id: id(n), name, min: 1, max: 1, options })
  const pick = (n, item) => ({ id: id(n), type: 'item', item_id: id(item), price_pence: 0 })
  await ok(owner.patch(`/api/menus/${m.id}`, {
    ...menuSaveBody(await ok(owner.get(`/api/menus/${m.id}`))),
    sections: [{ title: 'Mains', items: [
      { id: id(1), name: 'Satay', price_pence: 900 }, { id: id(2), name: 'Greens', price_pence: 700 }, { id: id(3), name: 'Rice', price_pence: 300 },
      { id: id(4), name: 'Sure deal', price_pence: 1200, kind: 'combo', combo: { mode: 'manual', steps: [step(5, 'Main', pick(6, 1), pick(7, 2))] } },
      { id: id(8), name: 'Rice deal', price_pence: 1100, kind: 'combo', combo: { mode: 'manual', steps: [step(9, 'Main', pick(0, 2)), { ...step(1, 'Side', { ...pick(2, 3), id: '10000000-0000-4000-8000-000000000001' }), id: '10000000-0000-4000-8000-000000000002' }] } },
    ] }],
  }))
  const { tags } = await ok(owner.get(`/api/menus/${m.id}/allergens`))
  const tag = key => tags.find(t => t.standard_key === key).id
  await ok(owner.put(`/api/menus/${m.id}/allergens`, { items: [
    { item_id: id(1), levels: { [tag('peanuts')]: 'contains', [tag('milk')]: 'may_contain' } },
    { item_id: id(2), levels: { [tag('milk')]: 'contains' } }] }))
  await ok(owner.post(`/api/menus/${m.id}/publish`, {}))
  const live = await ok(host.get(`/api/menus/${m.id}/allergens?version=live`))
  const row = name => live.sections[0].items.find(i => i.name === name)
  assert.deepEqual(row('Sure deal').levels, { [tag('peanuts')]: 'contains', [tag('milk')]: 'contains' })
  assert.deepEqual(row('Sure deal').combo, { gaps: false, diets: [] })
  assert.deepEqual(row('Rice deal').levels, { [tag('milk')]: 'contains' })
  assert.deepEqual(row('Rice deal').combo, { gaps: true, diets: [] }, 'nothing is recorded on the rice')
  assert.equal(row('Satay').combo, undefined)

  // Pepper: free from peanuts is only a dish somebody recorded allergens on. The rest are named apart, never as free.
  const names = list => (list || []).map(d => d.name).sort()
  const free = await pepper('find_dishes', { free_from: ['peanuts'], menu: 'Deals' })
  assert.deepEqual(names(free.dishes), ['Greens'], JSON.stringify(free))
  assert.deepEqual([names(free.no_allergens_recorded), free.no_allergens_recorded_total], [['Rice'], 1])
  assert.deepEqual(names(free.combos_left_out), ['Rice deal', 'Sure deal'])
  assert.deepEqual(names((await pepper('find_dishes', { has: ['peanuts'], menu: 'Deals' })).combos_left_out), ['Rice deal', 'Sure deal'], 'nor does it say which combos hold one')
  // By name: a dish with nothing recorded says so, and a combo says to check its dishes.
  const named = await pepper('find_dishes', { search: 'rice', menu: 'Deals' })
  assert.match(named.dishes.find(d => d.name === 'Rice').allergens, /^none recorded/)
  assert.match(named.dishes.find(d => d.name === 'Rice deal').combo, /check the allergens of each one/)
  assert.deepEqual((await pepper('find_dishes', { search: 'satay', menu: 'Deals' })).dishes[0].allergens, ['Milk (may contain)', 'Peanuts'])

  // An allergen on the combo itself doesn't cover for the rice; a diet of one dish is told apart.
  const diet = await ok(owner.post('/api/menus/dietary', { code: 'zqx-alc', label: 'Alcohol', glyph: 'A', kind: 'dietary' }))
  await ok(owner.put(`/api/menus/${m.id}/allergens`, { items: [
    { item_id: id(8), levels: { [tag('milk')]: 'contains' } }, { item_id: id(2), levels: { [tag('milk')]: 'contains', [diet.id]: 'contains' } }] }))
  await ok(owner.post(`/api/menus/${m.id}/publish`, {}))
  const again = (await ok(host.get(`/api/menus/${m.id}/allergens?version=live`))).sections[0].items
  assert.deepEqual(again.find(i => i.name === 'Rice deal').combo, { gaps: true, diets: [diet.id] })
  assert.deepEqual(again.find(i => i.name === 'Rice deal').levels, { [tag('milk')]: 'contains' })
  assert.equal(again.find(i => i.name === 'Greens').levels[diet.id], 'contains')
})

test('a dish with choices says so: nothing is recorded on them', async () => {
  const group = await ok(owner.post('/api/menus/variant-groups', { name: 'Zqx sauces', options: [{ label: 'Peanut sauce', price_pence: 0, sort_order: 0 }] }))
  const m = await ok(owner.post('/api/menus', { name: 'Choices', slug: 'choices-al' }))
  const id = n => '00000000-0000-4000-8000-0000000001' + n
  await ok(owner.patch(`/api/menus/${m.id}`, {
    ...menuSaveBody(await ok(owner.get(`/api/menus/${m.id}`))),
    sections: [{ title: 'Mains', items: [
      { id: id(11), name: 'Skewers', price_pence: 900, variant_groups: [{ group_id: group.id, overrides: [] }] },
      { id: id(12), name: 'Curry', price_pence: 800, variants: [{ label: 'Tofu', price_pence: 800, sort_order: 0 }] },
      { id: id(13), name: 'Rice', price_pence: 300 },
      { id: id(14), name: 'Skewer deal', price_pence: 1200, kind: 'combo', combo: { mode: 'manual', steps: [{ id: id(15), name: 'Main', min: 1, max: 1, options: [{ id: id(16), type: 'item', item_id: id(11), price_pence: 0 }] }] } },
    ] }],
  }))
  await ok(owner.post(`/api/menus/${m.id}/publish`, {}))
  const items = (await ok(host.get(`/api/menus/${m.id}/allergens?version=live`))).sections[0].items
  assert.deepEqual(items.map(i => [i.name, i.options]), [['Skewers', true], ['Curry', true], ['Rice', undefined], ['Skewer deal', true]])
})

test('a tag whose code changes, or that is joined to another, keeps its dishes on the live menus', async () => {
  const live = async () => (await ok(host.get(`/api/menus/${menu.id}/allergens?version=live`)))
  const pad = m => m.sections.flatMap(s => s.items).find(i => i.name === 'Pad Thai')
  const nuts = (await live()).tags.find(t => t.standard_key === 'peanuts')
  await ok(owner.patch('/api/menus/dietary/' + nuts.id, { code: 'zqx-nut' }))
  assert.equal(pad(await live()).levels[nuts.id], 'contains', 'read by its old code')
  assert.equal(pad(await live()).lost, undefined)
  // Nothing else may take the old code while the live menu reads it so.
  assert.equal((await owner.post('/api/menus/dietary', { code: nuts.code, label: 'Zqx other', glyph: 'Z', kind: 'allergen' })).status, 422)
  const zqx = await ok(owner.post('/api/menus/dietary', { code: 'zqx-all', label: 'Zqx all nuts', glyph: 'Z', kind: 'allergen' }))
  assert.equal((await owner.patch('/api/menus/dietary/' + zqx.id, { code: nuts.code })).status, 422)
  // Its own old code back is fine.
  await ok(owner.patch('/api/menus/dietary/' + nuts.id, { code: nuts.code }))
  await ok(owner.patch('/api/menus/dietary/' + nuts.id, { code: 'zqx-nut' }))
  await ok(owner.post(`/api/menus/dietary/${nuts.id}/merge`, { into_id: zqx.id }))
  assert.equal(pad(await live()).levels[zqx.id], 'contains', 'read as the tag it was joined to')
  // Guests see it, so it can't be deleted. One deleted before that rule: something was recorded that nobody can name now.
  assert.equal((await owner.delete('/api/menus/dietary/' + zqx.id)).status, 409)
  await withTenant(ids.a, tx => tx`DELETE FROM menu_dietary_tags WHERE id = ${zqx.id}`)
  assert.equal(pad(await live()).lost, true)
})
