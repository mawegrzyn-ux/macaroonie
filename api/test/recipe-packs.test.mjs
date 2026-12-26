// Recipe packs between groups (inventory.franchisor-recipes, migration 421;
// docs/INVENTORY.md 5.7). F publishes, A takes, C is nobody to either.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { getStorage } from '../src/services/storageSvc.js'
import { acceptCode, codeHash } from '../src/services/recipePackLinks.js'

const API = '/api/recipe-packs'
let ids, F, T, C, cId
const S = {} // what the franchisor made
const M = {} // what the franchisee had

const body = r => ({
  name: r.name, kind: r.kind, category: r.category, code: r.code, status: r.status, yield_qty: r.yield_qty, yield_unit: r.yield_unit, portions: r.portions,
  loss_pct: r.loss_pct, method: r.method, photo_url: r.photo_url, shelf_life_hours: r.shelf_life_hours, variant_of: r.variant_of, notes: r.notes, is_active: r.is_active,
  lines: r.lines.map(l => ({ item_id: l.item_id, sub_recipe_id: l.sub_recipe_id, qty: l.qty, unit: l.unit, yield_pct: l.yield_pct, note: l.note })),
})
const save = async (who, id, changes) => ok(who.put('/api/recipes/' + id, { ...body(await ok(who.get('/api/recipes/' + id))), ...changes }), 'save recipe')
const item = (who, name, base_unit, more = {}) => ok(who.post('/api/inventory/items', { name, base_unit, ...more }), 'item ' + name)
const recipe = (who, b) => ok(who.post('/api/recipes', { status: 'live', ...b }), 'recipe ' + b.name)
async function publish(who, packId) {
  const p = await ok(who.get(API + '/' + packId))
  return ok(who.post(`${API}/${packId}/publish`, { stamp: p.stamp, read: true }), 'publish')
}
const offer = async () => ok(T.get(`${API}/from/${S.link}`), 'offer')
const by = (o, name) => o.recipes.find(r => r.name === name)
async function matchAll(o) {
  const own = Object.fromEntries((await ok(T.get('/api/inventory/items'))).map(i => [i.name.toLowerCase(), i]))
  const matches = o.items.filter(i => i.state !== 'ready').map(i => { const o = i.own || own[i.name.toLowerCase()] || M.salt; return { key: i.key, stamp: i.stamp, item_id: o.id, own_name: o.name, yield_from: 'mine' } })
  return matches.length ? ok(T.put(`${API}/from/${S.link}/items`, { matches }), 'match') : o
}
const takeBody = (o, names, live = false) => ({ version: o.pack.version, live, recipes: names.map(n => ({ key: by(o, n).key, stamp: by(o, n).stamp })) })
const take = (o, names, live) => T.post(`${API}/from/${S.link}/take`, takeBody(o, names, live))

before(async () => {
  ids = await resetAndSeed()
  const c = await ok(as(PLATFORM, null).post('/api/platform/tenants', { name: 'Third Co', slug: 'third-co', auto_provision: false }))
  cId = (c.tenant || c).id
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id) VALUES (${cId}, 'c@test.local', 'owner', 'c-owner')`
  F = as(B.owner, ids.b); T = as(A.owner, ids.a); C = as('c-owner', cId)

  const supplier = await ok(F.post('/api/suppliers', { name: 'Zqxsupplier', send_method: 'print' }))
  S.flour = await item(F, 'Flour', 'g')
  S.salmon = await item(F, 'Salmon', 'g', { yield_pct: 55, notes: 'zqxitemnote' })
  S.egg = await item(F, 'Egg', 'each', { each_weight_g: 60 })
  await ok(F.post(`/api/inventory/items/${S.flour.id}/quotes`, { supplier_id: supplier.id, pack_name: 'Sack', pack_qty: 16, pack_unit: 'kg', price: 98.76 }))
  await ok(F.post(`/api/inventory/items/${S.flour.id}/units`, { name: 'cup', base_qty: 120 }))
  const jpeg = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#a33' } }).withExif({ IFD0: { Copyright: 'zqxcamera' } }).jpeg().toBuffer()
  const file = await getStorage().put(ids.b, 'media', 'jpg', 'image/jpeg', jpeg)
  await sql`INSERT INTO media_items (tenant_id, scope, filename, url, storage_key, mimetype, bytes, hash) VALUES (${ids.b}, 'recipes', 'zqxfile.jpg', ${file.url}, ${file.key}, 'image/jpeg', ${jpeg.length}, ${codeHash('photo')})`
  S.batter = await recipe(F, { name: 'Batter', kind: 'prep', yield_qty: 1, yield_unit: 'l', shelf_life_hours: 24, lines: [{ item_id: S.flour.id, qty: 2, unit: 'cup' }, { item_id: S.egg.id, qty: 2, unit: 'each' }] })
  S.fish = await recipe(F, {
    name: 'Fish supper', kind: 'dish', portions: 1, code: 'zqxcode', notes: 'zqxstaffnote', method: 'Dip and fry.\u202e', photo_url: file.url, category: 'Mains',
    lines: [{ item_id: S.salmon.id, qty: 200, unit: 'g', note: 'skinned' }, { sub_recipe_id: S.batter.id, qty: 100, unit: 'ml' }],
  })
  S.pack = await ok(F.post(API, { name: 'Core menu', about: 'What every site cooks', recipe_ids: [S.fish.id] }))

  await ok(T.post('/api/venues', { name: 'Leeds', slug: 'leeds-rp', timezone: 'Europe/London', currency: 'GBP' }))
  M.flour = await item(T, 'Flour', 'g')
  M.salmon = await item(T, 'salmon', 'g')
  M.salt = await item(T, 'Salt', 'g')
  M.own = await recipe(T, { name: 'Fish supper', kind: 'dish', portions: 1, lines: [{ item_id: M.salt.id, qty: 1, unit: 'g' }] })
})
after(closeApp)

test('a pack goes out only when all of it is known, and as it was shown', async () => {
  const p = await ok(F.get(API + '/' + S.pack.id))
  assert.deepEqual(p.problems, [])
  assert.deepEqual(p.recipes.map(r => [r.name, r.picked]), [['Batter', false], ['Fish supper', true]])
  assert.equal((await F.post(`${API}/${S.pack.id}/links`, { label: 'Leeds' })).status, 422, 'nothing to share yet')
  assert.equal((await F.post(`${API}/${S.pack.id}/publish`, { stamp: '0'.repeat(32), read: true })).status, 409)
  await save(F, S.batter.id, { status: 'draft' })
  const bad = await ok(F.get(API + '/' + S.pack.id))
  assert.match(bad.problems[0].text, /still a draft/)
  assert.equal(bad.goes, null)
  assert.equal((await F.post(`${API}/${S.pack.id}/publish`, { stamp: p.stamp, read: true })).status, 422)
  await save(F, S.batter.id, { status: 'live', method: 'From Zqxsupplier' })
  const flagged = await ok(F.get(API + '/' + S.pack.id))
  assert.match(flagged.flags[0].what, /supplier/)
  assert.equal((await F.post(`${API}/${S.pack.id}/publish`, { stamp: flagged.stamp, read: false })).json.code, 'read')
  await save(F, S.batter.id, { method: null })
  assert.deepEqual(await publish(F, S.pack.id), { number: 1 })
  assert.equal((await F.post(`${API}/${S.pack.id}/publish`, { stamp: p.stamp, read: true })).json.code, 'nothing')
  await assert.rejects(sql`UPDATE recipe_pack_versions SET number = 9`, /never changes/)
})

test('sharing and accepting are an owner\'s or admin\'s, never a practice group\'s or a visiting platform admin\'s', async () => {
  for (const sub of [A.operator, A.viewer]) {
    for (const [url, b] of [['', { name: 'x', about: null, recipe_ids: [] }], ['/code', { code: 'x' }], ['/accept', { code: 'x' }]]) {
      assert.equal((await as(sub, ids.a).post(API + url, b)).status, 403, sub + url)
    }
  }
  assert.equal((await as(PLATFORM, ids.a).post(API + '/accept', { code: 'x' })).status, 403)
  await sql`UPDATE tenants SET is_practice = true WHERE id = ${ids.a}`
  assert.equal((await T.post(API + '/code', { code: 'x' })).json.code, 'practice')
  await sql`UPDATE tenants SET is_practice = false WHERE id = ${ids.a}`
})

test('no link, a code not accepted, a wrong, old, used or own code: nothing, and the same nothing', async () => {
  const link = await ok(F.post(`${API}/${S.pack.id}/links`, { label: 'Leeds' }))
  S.link = link.id; S.code = link.code
  const same = await C.post(API + '/code', { code: 'AAAA-AAAA-AAAA-AAAA' })
  assert.equal(same.status, 404)
  const [stored] = await sql`SELECT * FROM recipe_pack_links WHERE id = ${link.id}`
  assert.ok(!JSON.stringify(stored).includes(link.code) && !JSON.stringify(stored).includes(link.code.replaceAll('-', '')))
  assert.equal((await F.post(API + '/code', { code: link.code })).body, same.body, 'its own')
  await sql`UPDATE recipe_pack_links SET code_expires_at = now() - interval '1 minute' WHERE id = ${link.id}`
  assert.equal((await T.post(API + '/code', { code: link.code })).body, same.body, 'too old')
  assert.equal((await T.post(API + '/accept', { code: link.code })).body, same.body)
  await sql`UPDATE recipe_pack_links SET code_expires_at = now() + interval '1 day' WHERE id = ${link.id}`
  await sql`UPDATE tenants SET is_practice = true WHERE id = ${ids.b}`
  assert.equal((await T.post(API + '/code', { code: link.code })).body, same.body, 'a practice group\'s')
  await sql`UPDATE tenants SET is_practice = false WHERE id = ${ids.b}`

  const seen = await ok(T.post(API + '/code', { code: link.code.toLowerCase() }))
  assert.deepEqual(seen, { from: 'Other Co', name: 'Core menu', about: 'What every site cooks', recipes: 2, version: 1 })
  // Looking accepts nothing.
  await closed(T, 'not accepted yet')
  await closed(C, 'nobody')

  // Two groups at the same moment: one gets it.
  const got = await Promise.all([acceptCode(ids.a, link.code), acceptCode(ids.a, link.code)])
  assert.deepEqual(got.filter(Boolean), [link.id])
  for (const who of [C, T]) assert.equal((await who.post(API + '/accept', { code: link.code })).body, same.body, 'used')
  const again = await ok(F.post(`${API}/${S.pack.id}/links`, { label: 'Leeds again' }))
  assert.equal((await T.post(API + '/accept', { code: again.code })).json.code, 'has')
  assert.equal((await C.post(API + '/code', { code: again.code })).status, 200, 'the refused accept used nothing')
  await ok(F.post(`${API}/links/${again.id}/end`, {}))
  assert.equal((await C.post(API + '/code', { code: again.code })).body, same.body, 'taken back')
  await closed(C, 'still nobody')
})

/** Every door for a group that has no live link: 404, and not one word of the pack. */
async function closed(who, why) {
  const some = { key: '0'.repeat(32), stamp: '0'.repeat(32) }
  const calls = [
    who.get(`${API}/from/${S.link}`), who.put(`${API}/from/${S.link}/items`, { matches: [{ ...some, item_id: M.salt.id, own_name: 'Salt', yield_from: null }] }),
    who.post(`${API}/from/${S.link}/take`, { version: 1, live: false, recipes: [some] }), who.post(`${API}/from/${S.link}/end`, {}),
    who.get(`${API}/${S.pack.id}`), who.put(`${API}/${S.pack.id}`, { name: 'x', about: null, recipe_ids: [] }), who.delete(`${API}/${S.pack.id}`),
    who.post(`${API}/${S.pack.id}/publish`, { stamp: some.stamp, read: true }), who.post(`${API}/${S.pack.id}/links`, { label: 'x' }),
    who.post(`${API}/links/${S.link}/end`, {}), who.get('/api/recipes/' + S.fish.id), who.get(`${API}/from/${S.pack.id}`), who.get(`${API}/from/x`),
  ]
  for (const r of await Promise.all(calls)) { assert.equal(r.status, 404, why + ': ' + r.body); assert.ok(!/Core|Batter|Other Co|Zqx/i.test(r.body), r.body) }
  const list = await ok(who.get(API))
  assert.deepEqual(list.from, [], why)
}

test('the offer holds nothing it must not', async () => {
  const o = await matchFirst()
  const text = JSON.stringify(o).toLowerCase()
  const theirs = (await sql`
    SELECT id::text FROM recipes WHERE tenant_id = ${ids.b} UNION SELECT id::text FROM inv_items WHERE tenant_id = ${ids.b} UNION SELECT id::text FROM recipe_packs WHERE tenant_id = ${ids.b}
    UNION SELECT id::text FROM recipe_pack_versions UNION SELECT id::text FROM media_items WHERE tenant_id = ${ids.b} UNION SELECT id::text FROM users WHERE tenant_id = ${ids.b}`).map(r => r.id)
  for (const bad of [...theirs, ids.b, 'zqx', '98.76', B.owner, '/uploads/', '\u202e', 'recipe-packs/']) assert.ok(!text.includes(String(bad).toLowerCase()), 'the offer holds ' + bad)
  assert.equal(by(o, 'Fish supper').method, 'Dip and fry.')
  // And the franchisor learns a name and a day.
  const p = await ok(F.get(`${API}/${S.pack.id}`))
  assert.deepEqual(Object.keys(p.links[0]).sort(), ['accepted_at', 'code_expires_at', 'ended_at', 'ended_by', 'group', 'id', 'label'])
  assert.equal(p.links[0].group, 'Thai House')
})
const matchFirst = async () => { M.first = await offer(); return M.first }

test('items: one of the same name is suggested, what differs must be answered', async () => {
  const o = M.first
  const at = n => o.items.find(i => i.name === n)
  assert.deepEqual(['Egg', 'Flour', 'Salmon'].map(n => at(n).state), ['none', 'sure', 'sure'])
  const put = m => T.put(`${API}/from/${S.link}/items`, { matches: [{ stamp: o.items.find(i => i.key === m.key).stamp, own_name: { [M.salmon.id]: 'salmon', [M.flour.id]: 'Flour' }[m.item_id] || 'Egg', ...m }] })
  assert.equal((await put({ key: at('Salmon').key, item_id: M.salmon.id, yield_from: null })).json.code, 'yield')
  assert.equal((await put({ key: at('Egg').key, item_id: S.egg.id, yield_from: null })).status, 404, 'the franchisor\'s own item')
  assert.equal((await take(o, ['Batter', 'Fish supper'])).json.code, 'blocked', 'nothing is taken unmatched')
  M.egg = await item(T, 'Egg', 'each')
  await ok(put({ key: at('Salmon').key, item_id: M.salmon.id, yield_from: 'pack' }))
  await ok(put({ key: at('Egg').key, item_id: M.egg.id, yield_from: null }))
  const now = await ok(put({ key: at('Flour').key, item_id: M.flour.id, yield_from: null }))
  assert.ok(now.items.every(i => i.state === 'ready'))
  // Renamed on this side: asked again.
  await ok(T.patch('/api/inventory/items/' + M.flour.id, { name: 'Flour, strong' }))
  assert.equal((await offer()).items.find(i => i.name === 'Flour').state, 'again')
  await ok(T.patch('/api/inventory/items/' + M.flour.id, { name: 'Flour' }))
})

test('a first take is drafts of its own, its photo in its own library, its own recipe of the name untouched', async () => {
  const o = await offer()
  assert.equal(by(o, 'Fish supper').comes_as, 'Fish supper (Core menu)')
  assert.match((await take(o, ['Fish supper'])).json.error, /comes with Batter/)
  assert.equal((await as(A.viewer, ids.a).post(`${API}/from/${S.link}/take`, takeBody(o, ['Batter']))).status, 403)
  const got = await ok(take(o, ['Batter', 'Fish supper']))
  assert.deepEqual(got.taken.map(t => [t.name, t.updated, t.draft]).sort(), [['Batter', false, true], ['Fish supper (Core menu)', false, true]])
  M.fish = got.taken.find(t => t.name.startsWith('Fish')).id
  M.batter = got.taken.find(t => t.name === 'Batter').id
  const r = await ok(T.get('/api/recipes/' + M.fish))
  assert.equal(r.source, 'pack'); assert.equal(r.code, null); assert.equal(r.notes, null); assert.equal(r.method, 'Dip and fry.')
  assert.equal(r.pack.pack_name, 'Core menu'); assert.equal(r.pack.version, 1)
  assert.match(r.gaps.map(g => g.text).join(), /taken from a recipe pack, not checked yet/)
  assert.deepEqual(r.lines.map(l => [l.qty, l.unit, l.yield_pct]), [[200, 'g', 55], [100, 'ml', null]])
  // Two cups of 120 g, for an item that knows no cup.
  assert.deepEqual((await ok(T.get('/api/recipes/' + M.batter))).lines.map(l => [l.qty, l.unit]), [[240, 'g'], [2, 'each']])
  assert.ok(r.photo_url.includes(ids.a) && !r.photo_url.includes(ids.b))
  const [m] = await sql`SELECT * FROM media_items WHERE tenant_id = ${ids.a} AND url = ${r.photo_url}`
  assert.equal(m.mimetype, 'image/webp')
  const { mediaBytes } = await import('../src/services/printDesignSvc.js')
  assert.ok(!(await mediaBytes(m)).includes('zqxcamera'), 'no camera data')
  const own = await ok(T.get('/api/recipes/' + M.own.id))
  assert.equal(own.name, 'Fish supper'); assert.equal(own.lines.length, 1)
  assert.equal((await take(o, ['Batter', 'Fish supper'])).status, 422, 'nothing new to take')
  assert.ok((await offer()).recipes.every(x => x.state === 'same' && !x.yours.length))
})

test('a new version is an offer: shown against what they have, taken or left, nothing by itself', async () => {
  await save(T, M.fish, { status: 'live', method: 'Ours: bake it.' })
  await save(T, M.batter, { status: 'live', shelf_life_hours: 12 })
  const before = await ok(T.get('/api/recipes/' + M.fish))
  const b = await ok(F.get('/api/recipes/' + S.batter.id))
  await save(F, S.batter.id, { yield_qty: 10, shelf_life_hours: 48, lines: body(b).lines.map(l => ({ ...l, qty: l.qty * 10 })) })
  await save(F, S.fish.id, { portions: 2 })
  assert.ok((await offer()).recipes.every(r => r.state === 'same'), 'an edit goes nowhere before the publish')
  await publish(F, S.pack.id)
  const o = await offer()
  assert.equal((await ok(T.get('/api/recipes/' + M.fish))).updated_at, before.updated_at)
  const fish = by(o, 'Fish supper'), batter = by(o, 'Batter')
  assert.deepEqual([fish.state, batter.state], ['changed', 'changed'])
  assert.deepEqual(fish.changes, ['Portions 1 to 2'])
  assert.deepEqual(fish.yours, ['Status draft to live', 'The method changed'].filter(x => fish.yours.includes(x)))
  assert.ok(fish.yours.includes('The method changed'))
  assert.match(batter.shelf_life_note, /12 hours with you and 48/)
  assert.deepEqual(batter.used_by, ['Fish supper (Core menu)'])
  // An edit between the look and the tap: asked again.
  await save(T, M.fish, { method: 'Ours: grill it.' })
  assert.equal((await take(o, ['Batter', 'Fish supper'])).json.code, 'changed')
  await ok(take(await offer(), ['Batter', 'Fish supper']))
  const r = await ok(T.get('/api/recipes/' + M.fish)), p = await ok(T.get('/api/recipes/' + M.batter))
  assert.equal(r.status, 'live'); assert.equal(r.portions, 2); assert.equal(r.method, 'Dip and fry.'); assert.equal(r.name, 'Fish supper (Core menu)')
  assert.equal(r.pack.replaced.method, 'Ours: grill it.'); assert.equal(r.photo_url, before.photo_url, 'the same photo is not copied twice')
  assert.equal(p.yield_qty, 10); assert.equal(p.shelf_life_hours, 12); assert.equal(p.lines[0].qty, 2400)
})

test('a version that comes between the look and the tap is never taken unseen; a repurposed item is asked again', async () => {
  const f = body(await ok(F.get('/api/recipes/' + S.fish.id)))
  await save(F, S.fish.id, { method: 'Third way.' })
  await publish(F, S.pack.id)
  const o = await offer()
  await ok(F.patch('/api/inventory/items/' + S.flour.id, { name: 'Rye flour' }))
  await save(F, S.fish.id, { lines: [...f.lines, { item_id: (S.tamarind = await item(F, 'Tamarind', 'g')).id, qty: 5, unit: 'g', yield_pct: null, note: null }] })
  await publish(F, S.pack.id)
  assert.equal((await take(o, ['Fish supper'])).json.code, 'changed')
  const n = await offer()
  assert.equal(n.items.find(i => i.name === 'Rye flour').state, 'again')
  // A match made on the page as it was before: it named flour, not rye.
  const old = o.items.find(i => i.name === 'Flour')
  assert.equal((await T.put(`${API}/from/${S.link}/items`, { matches: [{ key: old.key, stamp: old.stamp, item_id: M.flour.id, own_name: 'Flour', yield_from: null }] })).json.code, 'changed')
  // How much of the salmon is usable is the item's, and still a change to the recipe.
  await ok(F.patch('/api/inventory/items/' + S.salmon.id, { yield_pct: 40 }))
  await publish(F, S.pack.id)
  assert.match(by(await offer(), 'Fish supper').changes.join(), /Salmon: 55% of it is usable before, 40% now/)
  assert.equal(by(n, 'Batter').state, 'changed')
  assert.match(by(n, 'Batter').changes.join(), /Rye flour/)
})

test('an accepted allergen check is asked again when a take brings something unknown', async () => {
  const cat = await ok(T.post('/api/menus', { name: 'Lunch', slug: 'lunch-rp' }), 'menu')
  await ok(T.patch('/api/menus/' + cat.id, { ...await ok(T.get('/api/menus/' + cat.id)), sections: [{ title: 'Mains', items: [{ name: 'Fish', price_pence: 1000, is_orderable: true, dietary: [], variant_groups: [], variants: [] }] }] }))
  const menu = await ok(T.get('/api/menus/' + cat.id))
  const dish = menu.sections[0].items[0]
  await ok(T.put(`/api/recipe-links/dishes/${dish.id}/cell`, { recipe_id: M.fish }), 'link')
  await sql`
    INSERT INTO allergen_checks (tenant_id, dish_id, menu_id, dish, menu, status, fingerprint, differences, decided_by, decided_at, complete)
    VALUES (${ids.a}, ${dish.id}, ${cat.id}, 'Fish', 'Lunch', 'accepted', 'x', '[]', 'someone', now(), true)
    ON CONFLICT (tenant_id, dish_id) DO UPDATE SET status = 'accepted', decided_by = 'someone', decided_at = now()`
  M.tamarind = await item(T, 'Tamarind', 'g')
  const o = await matchAll(await offer())
  const got = await ok(take(o, ['Batter', 'Fish supper']))
  assert.deepEqual(got.reopened, ['Fish'])
  const [c] = await sql`SELECT * FROM allergen_checks WHERE dish_id = ${dish.id}`
  assert.equal(c.status, 'open'); assert.equal(c.history.at(-1).by, 'someone'); assert.match(c.change, /Core menu/)
  // Opening the tab works it out again: still asked, with who had accepted it, until all is known.
  const tab = await ok(T.get('/api/allergen-checks'))
  const row = tab.rows.find(r => r.dish_id === dish.id)
  assert.equal(row.state, 'open'); assert.equal(row.history.at(-1).by, 'someone')
  const off = await ok(T.post(`/api/allergen-checks/dishes/${dish.id}/dismiss`, { fingerprint: row.fingerprint, note: 'Label read' }))
  assert.equal(off.state, 'dismissed')
  assert.equal((await ok(T.get('/api/allergen-checks/dishes/' + dish.id))).state, 'dismissed')
})

test('deleted, taken out and passed on', async () => {
  await sql`DELETE FROM recipe_links WHERE tenant_id = ${ids.a}`
  await ok(T.delete('/api/recipes/' + M.fish))
  assert.equal(by(await offer(), 'Fish supper').state, 'deleted')
  // A copy of a taken recipe carries the mark: neither goes in a pack of one's own, alone or inside another.
  const copy = await ok(T.post(`/api/recipes/${M.batter}/copy`, { name: 'Our batter' }))
  await save(T, copy.id, { status: 'live' })
  const outer = await recipe(T, { name: 'Our fish', kind: 'dish', portions: 1, lines: [{ sub_recipe_id: copy.id, qty: 10, unit: 'ml' }] })
  const mine = await ok(T.post(API, { name: 'Mine', about: null, recipe_ids: [outer.id] }))
  assert.match((await ok(T.get(`${API}/${mine.id}`))).problems.map(p => p.text).join(), /came from Core menu, from Other Co/)
  const vary = await recipe(T, { name: 'Varied', kind: 'prep', yield_qty: 1, yield_unit: 'l', variant_of: M.batter, lines: [{ item_id: M.salt.id, qty: 1, unit: 'g' }] })
  await save(T, vary.id, { variant_of: null })
  await ok(T.put(`${API}/${mine.id}`, { name: 'Mine', about: null, recipe_ids: [vary.id] }))
  assert.match((await ok(T.get(`${API}/${mine.id}`))).problems[0].text, /came from Core menu/)
  assert.equal((await T.put(`${API}/${mine.id}`, { name: 'Mine', about: null, recipe_ids: [S.fish.id] })).status, 404)
  // The franchisor's next version has another dish: theirs stays, said to be no longer in the pack.
  const soup = await recipe(F, { name: 'Soup', kind: 'dish', portions: 1, lines: [{ item_id: S.salmon.id, qty: 5, unit: 'g' }] })
  await ok(F.put(`${API}/${S.pack.id}`, { name: 'Core menu', about: null, recipe_ids: [soup.id] }))
  await publish(F, S.pack.id)
  const o = await offer()
  assert.deepEqual(o.gone, [{ id: M.batter, name: 'Batter' }])
  assert.deepEqual(o.recipes.map(r => [r.name, r.state]), [['Soup', 'new']])
})

test('a prep whose unit no longer fits their own recipe is refused by name', async () => {
  const pack2 = await ok(F.post(API, { name: 'Bases', about: null, recipe_ids: [S.batter.id] }))
  await save(F, S.batter.id, { yield_qty: 5, yield_unit: 'kg' })
  await publish(F, pack2.id)
  const l = await ok(F.post(`${API}/${pack2.id}/links`, { label: 'Leeds' }))
  const { link_id } = await ok(T.post(API + '/accept', { code: l.code }))
  const o = await ok(T.get(`${API}/from/${link_id}`))
  // The same prep in another pack of theirs is the one they have.
  assert.equal(o.recipes[0].state, 'changed'); assert.equal(o.recipes[0].own.pack, 'Core menu')
  const outer = await recipe(T, { name: 'Tempura', kind: 'dish', portions: 1, lines: [{ sub_recipe_id: M.batter, qty: 10, unit: 'ml' }] })
  const r = await T.post(`${API}/from/${link_id}/take`, takeBody(o, ['Batter']))
  assert.equal(r.json.code, 'blocked'); assert.match(r.json.error, /Tempura/)
  await ok(T.delete('/api/recipes/' + outer.id))
  await ok(T.post(`${API}/from/${link_id}/end`, {}))
  assert.equal((await T.get(`${API}/from/${link_id}`)).status, 404)
  assert.equal((await ok(F.get(`${API}/${pack2.id}`))).links[0].ended_by, 'them')
})

test('a group closed or made a practice one gets and gives nothing', async () => {
  for (const [col, on, off] of [['is_active', false, true], ['is_practice', true, false]]) {
    await sql`UPDATE tenants SET ${sql({ [col]: on })} WHERE id = ${ids.b}`
    assert.equal((await T.get(`${API}/from/${S.link}`)).status, 404, col)
    assert.deepEqual((await ok(T.get(API))).from, [])
    await sql`UPDATE tenants SET ${sql({ [col]: off })} WHERE id = ${ids.b}`
  }
  assert.equal((await T.get(`${API}/from/${S.link}`)).status, 200)
})

test('ended from either side: nothing arrives, what was taken stays', async () => {
  const o = await offer()
  await ok(F.post(`${API}/links/${S.link}/end`, {}))
  await closed(T, 'ended')
  assert.equal((await T.post(`${API}/from/${S.link}/take`, takeBody(o, ['Soup']))).status, 404)
  const list = await ok(T.get(API))
  assert.deepEqual(list.past, [{ name: 'Core menu', from: 'Other Co', recipes: 1 }])
  assert.equal((await ok(T.get('/api/recipes/' + M.batter))).name, 'Batter')
  const p = await ok(F.get(`${API}/${S.pack.id}`))
  assert.equal(p.links.find(l => l.id === S.link).ended_by, 'us')
  await sql`UPDATE tenants SET name = 'Renamed since' WHERE id = ${ids.a}`
  assert.ok(!(await F.get(`${API}/${S.pack.id}`)).body.includes('Renamed since'))
  await ok(F.delete(`${API}/${S.pack.id}`))
  assert.equal((await sql`SELECT count(*)::int AS n FROM recipe_pack_taken WHERE tenant_id = ${ids.a}`)[0].n > 0, true)
})
