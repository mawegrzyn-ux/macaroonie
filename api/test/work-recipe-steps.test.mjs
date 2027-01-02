// How we work (migration 444, docs/PROCESS_FLOWS.md 12.1): the group's
// stations and the steps of its recipes and of its own processes, through the
// API, on the worked example of the plan.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { burger, mayo, lettuce, stations as NAMES, withIds } from '../../shared/test/data/lantern-street.mjs'

// An operator reads recipes, a viewer doesn't (the standard roles).
let t, owner, reader, viewer, other
const sid = {}, key = {}, rid = {}
after(closeApp)

const errOf = async (promise, status) => { const r = await promise; assert.equal(r.status, status, r.body); return r.json }
const edit = (doc, id, patch) => ({ parts: doc.parts.map(p => ({ ...p, steps: p.steps.map(s => (s.id === id ? { ...s, ...patch } : s)) })) })
const bodyOf = (r, over = {}) => ({ doc: r.work?.doc, status: r.work?.status, version: r.work?.version ?? null, ...over })

before(async () => {
  t = await resetAndSeed()
  owner = as(A.owner, t.a); reader = as(A.operator, t.a); viewer = as(A.viewer, t.a); other = as(B.owner, t.b)
  const list = await ok(owner.get('/api/work/stations'))
  const saved = await ok(owner.put('/api/work/stations', { version: list.version, stations: NAMES }))
  for (const s of saved.stations) sid[s.name] = s.id
  // The ingredients of the worked example, then its recipes: prep first.
  for (const name of ['Fish fillet', 'Burger bun', 'Mayonnaise', 'Lemon', 'Iceberg lettuce']) {
    key[name] = 'i:' + (await ok(owner.post('/api/inventory/items', { name, base_unit: 'each' }))).id
  }
  for (const d of [mayo, lettuce, burger]) {
    const r = await ok(owner.post('/api/recipes', {
      name: d.name, kind: d.kind, status: 'live', method: d === burger ? 'Fry the fish. Toast the bun. Build it.' : null,
      ...(d.kind === 'prep' ? { yield_qty: 1, yield_unit: 'l' } : { portions: 1 }),
      lines: d.takes.map(x => (key[x][0] === 'i' ? { item_id: key[x].slice(2), qty: 1, unit: 'each' } : { sub_recipe_id: key[x].slice(2), qty: 20, unit: 'ml' })),
    }))
    rid[d.name] = r.id
    if (d.kind === 'prep') key[d.name] = 'r:' + r.id
  }
})

test('the stations: kept in their order, and a list changed under you is refused', async () => {
  const list = await ok(reader.get('/api/work/stations'))
  assert.deepEqual(list.stations.map(s => s.name), NAMES.map(s => s.name))
  assert.equal(list.can.manage, false)
  await errOf(reader.put('/api/work/stations', { version: list.version, stations: [] }), 403)
  const turned = [...list.stations].reverse().map(({ id, name, type, colour }) => ({ id, name, type, colour }))
  const next = await ok(owner.put('/api/work/stations', { version: list.version, stations: turned }))
  assert.deepEqual(next.stations.map(s => s.id), turned.map(s => s.id), 'the same stations, in the new order')
  assert.equal((await errOf(owner.put('/api/work/stations', { version: list.version, stations: turned }), 409)).code, 'stale')
  const plain = await ok(owner.put('/api/work/stations', { version: next.version, stations: next.stations.map(({ id, name, type }) => ({ id, name, type })) }))
  assert.deepEqual(plain.stations.map(s => s.colour), next.stations.map(s => s.colour), 'a caller that leaves the colour out changes none')
  // Two that swap names, one new, and one taken away that nothing uses.
  const [x, y, ...rest] = next.stations.map(({ id, name, type, colour }) => ({ id, name, type, colour }))
  const gone = rest.find(s => s.name === 'Cold')
  const third = await ok(owner.put('/api/work/stations', { version: next.version, stations: [{ ...x, name: y.name }, { ...y, name: x.name }, ...rest.filter(s => s !== gone), { name: 'Bar', type: 'service' }] }))
  assert.deepEqual([third.stations.find(s => s.id === x.id).name, third.stations.find(s => s.id === y.id).name], [y.name, x.name])
  assert.ok(!third.stations.some(s => s.id === gone.id) && third.stations.some(s => s.name === 'Bar' && s.colour === 'slate'))
  assert.equal((await errOf(owner.put('/api/work/stations', { version: third.version, stations: [...third.stations.map(({ id, name, type, colour }) => ({ id, name, type, colour })), { name: ' bar ', type: 'service' }] }), 422)).code, 'name_twice')
  // Back to the plan's list for the rest of the file.
  const back = await ok(owner.put('/api/work/stations', { version: third.version, stations: NAMES.map(n => ({ ...n, id: third.stations.find(s => sid[n.name] === s.id)?.id })) }))
  for (const s of back.stations) sid[s.name] = s.id
})

test('a recipe\'s steps: saved whole, its times worked out, and read by someone who only reads', async () => {
  for (const d of [mayo, lettuce, burger]) {
    const before = await ok(owner.get('/api/work/recipes/' + rid[d.name]))
    assert.deepEqual([before.work, before.lines.map(l => l.name)], [null, d.takes])
    const saved = await ok(owner.put('/api/work/recipes/' + rid[d.name], { doc: withIds(d.doc, sid, key), status: 'live', version: null }))
    assert.equal(saved.work.status, 'live')
    assert.deepEqual(saved.problems, [])
  }
  const list = await ok(reader.get('/api/work'))
  for (const d of [mayo, lettuce, burger]) {
    const row = list.works.find(w => w.name === d.name)
    assert.deepEqual([row.kind, row.status, row.hands.secs, row.clock.secs, row.clock.known, row.problems], [d.kind, 'live', d.hands, d.clock, true, 0], d.name)
  }
  const seen = await ok(reader.get('/api/work/recipes/' + rid[burger.name]))
  assert.equal(seen.recipe.method, 'Fry the fish. Toast the bun. Build it.')
  await errOf(reader.put('/api/work/recipes/' + rid[burger.name], bodyOf(seen)), 403)
  await errOf(reader.delete('/api/work/recipes/' + rid[burger.name]), 403)
  assert.equal((await ok(owner.get('/api/work/stations'))).stations.find(s => s.name === 'Prep').used_by, 2)
})

test('the steps outlive a save of the recipe, which makes its lines anew', async () => {
  const r = await ok(owner.get('/api/recipes/' + rid[burger.name]))
  const lineIds = r.lines.map(l => l.id)
  const body = { name: r.name, kind: r.kind, category: r.category, code: r.code, status: r.status, yield_qty: r.yield_qty, yield_unit: r.yield_unit, portions: r.portions, loss_pct: r.loss_pct, method: r.method, photo_url: r.photo_url, shelf_life_hours: r.shelf_life_hours, variant_of: r.variant_of, notes: r.notes, is_active: r.is_active }
  const line = l => ({ item_id: l.item_id, sub_recipe_id: l.sub_recipe_id, qty: l.qty, unit: l.unit, yield_pct: l.yield_pct, note: l.note })
  const again = await ok(owner.put('/api/recipes/' + r.id, { ...body, lines: r.lines.map(line) }))
  assert.ok(again.lines.every(l => !lineIds.includes(l.id)), 'the recipe\'s lines have new ids')
  assert.deepEqual((await ok(owner.get('/api/work/recipes/' + r.id))).problems, [])
  // The bun goes out of the recipe: the step that takes it says so, and it stays checked.
  await ok(owner.put('/api/recipes/' + r.id, { ...body, lines: r.lines.filter(l => 'i:' + l.item_id !== key['Burger bun']).map(line) }))
  const less = await ok(owner.get('/api/work/recipes/' + r.id))
  assert.deepEqual(less.problems.map(p => [p.text, p.stops]), [['"Toast, cut side down" takes Burger bun, which isn\'t in the recipe any more.', false]])
  await ok(owner.put('/api/recipes/' + r.id, { ...body, lines: r.lines.map(line) }))
})

test('an older copy is refused, and the newer one stays', async () => {
  const one = await ok(owner.get('/api/work/recipes/' + rid[burger.name]))
  const doc = structuredClone(one.work.doc)
  doc.parts[0].steps[1].wait_secs = 360
  const next = await ok(owner.put('/api/work/recipes/' + rid[burger.name], bodyOf(one, { doc })))
  assert.notEqual(next.work.version, one.work.version)
  for (const version of [one.work.version, null]) assert.equal((await errOf(owner.put('/api/work/recipes/' + rid[burger.name], bodyOf(one, { version })), 409)).code, 'stale')
  assert.equal((await ok(owner.get('/api/work/recipes/' + rid[burger.name]))).work.doc.parts[0].steps[1].wait_secs, 360)
  await ok(owner.put('/api/work/recipes/' + rid[burger.name], bodyOf(one, { version: next.work.version })))
})

test('a time nobody knows is kept empty, and doesn\'t stop it being checked', async () => {
  const one = await ok(owner.get('/api/work/recipes/' + rid[mayo.name]))
  const doc = structuredClone(one.work.doc)
  doc.parts[0].steps[1].hands_secs = null
  const saved = await ok(owner.put('/api/work/recipes/' + rid[mayo.name], bodyOf(one, { doc })))
  assert.deepEqual([saved.work.status, saved.work.doc.parts[0].steps[1].hands_secs], ['live', null])
  const row = (await ok(owner.get('/api/work'))).works.find(w => w.name === mayo.name)
  assert.deepEqual([row.clock, row.hands], [{ secs: mayo.clock - 120, known: false }, { secs: mayo.hands - 120, known: false }])
  // Left out altogether, it is refused: a caller that forgets it would empty it.
  delete doc.parts[0].steps[1].hands_secs
  await errOf(owner.put('/api/work/recipes/' + rid[mayo.name], bodyOf(saved, { doc })), 400)
})

test('what is missing keeps it a draft, and any other field is refused', async () => {
  const one = await ok(owner.get('/api/work/recipes/' + rid[burger.name]))
  const doc = structuredClone(one.work.doc)
  doc.parts[0].steps[0].station_id = null
  const no = await errOf(owner.put('/api/work/recipes/' + rid[burger.name], bodyOf(one, { doc })), 422)
  assert.deepEqual([no.code, no.problems], ['not_ready', ['"Fish into the basket" has no station.']])
  const draft = await ok(owner.put('/api/work/recipes/' + rid[burger.name], bodyOf(one, { doc, status: 'draft' })))
  assert.deepEqual(draft.problems.map(p => p.stops), [true])
  const extra = structuredClone(one.work.doc)
  extra.parts[0].steps[1].equipment = { kind: 'fryer' }
  await errOf(owner.put('/api/work/recipes/' + rid[burger.name], bodyOf(draft, { doc: extra })), 400)
  const twice = structuredClone(one.work.doc)
  twice.parts[1].id = twice.parts[0].id
  assert.equal((await errOf(owner.put('/api/work/recipes/' + rid[burger.name], bodyOf(draft, { doc: twice })), 422)).code, 'shape')
  await ok(owner.put('/api/work/recipes/' + rid[burger.name], bodyOf(one, { version: draft.work.version })))
})

test('a station in use can\'t be taken away, and says what uses it', async () => {
  const list = await ok(owner.get('/api/work/stations'))
  const no = await errOf(owner.put('/api/work/stations', { version: list.version, stations: list.stations.filter(s => s.name !== 'Fry').map(({ id, name, type, colour }) => ({ id, name, type, colour })) }), 409)
  assert.deepEqual([no.code, no.used_by], ['in_use', [burger.name]])
  assert.match(no.error, /Fry is in the steps of Crispy fish burger/)
})

test('a variation shows its head recipe\'s steps until it has its own', async () => {
  const copy = await ok(owner.post(`/api/recipes/${rid[burger.name]}/copy`, { name: 'Crispy fish burger, takeaway', variant: true }))
  const v = await ok(owner.get('/api/work/recipes/' + copy.id))
  const head = await ok(owner.get('/api/work/recipes/' + rid[burger.name]))
  assert.deepEqual([v.work, v.head_doc, v.recipe.head.name], [null, head.work.doc, burger.name])
  const row = (await ok(owner.get('/api/work'))).works.find(w => w.recipe_id === copy.id)
  assert.deepEqual([row.status, row.head, row.clock.secs], ['head', burger.name, burger.clock])
  // Its head's steps made a draft: the variation shows them as one, on its own and at each station.
  const drafts = async () => [(await ok(owner.get('/api/work/recipes/' + copy.id))).draft, (await ok(owner.get('/api/work'))).works.find(w => w.recipe_id === copy.id).draft,
    (await ok(owner.get('/api/work/stations/' + sid.Fry))).here.find(w => w.recipe_id === copy.id).draft]
  assert.deepEqual(await drafts(), [false, false, false])
  const unchecked = await ok(owner.put('/api/work/recipes/' + rid[burger.name], bodyOf(head, { status: 'draft' })))
  assert.deepEqual(await drafts(), [true, true, true])
  await ok(owner.put('/api/work/recipes/' + rid[burger.name], bodyOf(unchecked, { status: 'live' })))
  const own = await ok(owner.put('/api/work/recipes/' + copy.id, { doc: v.head_doc, status: 'draft', version: null }))
  assert.deepEqual([own.work.status, own.head_doc], ['draft', null])
  await ok(owner.delete('/api/work/recipes/' + copy.id))
  assert.equal((await ok(owner.get('/api/work/recipes/' + copy.id))).work, null)
  assert.ok((await ok(owner.get('/api/work/recipes/' + rid[burger.name]))).work, 'the head keeps its own')
})

test('a process of the group\'s own', async () => {
  const doc = { parts: [{ id: 'p1', name: '', together: false, steps: [{ id: 's1', kind: 'other', station_id: sid.Receiving, words: 'Check the boxes against the order', hands_secs: null, wait_secs: null, takes: [], picture: null }] }] }
  const made = await ok(owner.post('/api/work/own', { name: 'Receive a delivery', doc, status: 'live' }))
  assert.deepEqual([made.kind, made.recipe, made.lines, made.name], ['own', null, null, 'Receive a delivery'])
  assert.equal((await errOf(owner.post('/api/work/own', { name: 'receive a delivery', doc, status: 'draft' }), 409)).code, 'name_taken')
  assert.equal((await errOf(owner.post('/api/work/own', { name: burger.name.toUpperCase(), doc, status: 'draft' }), 409)).code, 'name_taken', 'a recipe has that name')
  const renamed = await ok(owner.put('/api/work/own/' + made.work.id, { name: 'Take in a delivery', doc, status: 'draft', version: made.work.version }))
  assert.equal(renamed.name, 'Take in a delivery')
  const row = (await ok(reader.get('/api/work'))).works.find(w => w.work_id === made.work.id)
  assert.deepEqual([row.name, row.kind, row.status, row.recipe_id], ['Take in a delivery', 'own', 'draft', null])
  // A recipe's steps are not found as one of these.
  await errOf(owner.get('/api/work/own/' + (await ok(owner.get('/api/work/recipes/' + rid[burger.name]))).work.id), 404)
  await ok(owner.delete('/api/work/own/' + made.work.id))
  await errOf(owner.get('/api/work/own/' + made.work.id), 404)
})

test('only the group\'s own stations, items and prep recipes', async () => {
  const mine = await ok(owner.get('/api/work/recipes/' + rid[burger.name]))
  const list = await ok(other.get('/api/work/stations'))
  const theirs = (await ok(other.put('/api/work/stations', { version: list.version, stations: [{ name: 'Fry', type: 'work' }] }))).stations[0]
  const item = await ok(other.post('/api/inventory/items', { name: 'Cod', base_unit: 'each' }))
  const prep = await ok(other.post('/api/recipes', { name: 'Batter', kind: 'prep', yield_qty: 1, yield_unit: 'l', lines: [{ item_id: item.id, qty: 1, unit: 'each' }] }))
  const save = change => { const doc = structuredClone(mine.work.doc); change(doc.parts[0].steps[0]); return owner.put('/api/work/recipes/' + rid[burger.name], bodyOf(mine, { doc })) }
  assert.equal((await errOf(save(s => { s.station_id = theirs.id }), 422)).code, 'unknown_station')
  for (const k of ['i:' + item.id, 'r:' + prep.id, 'r:' + rid[burger.name]]) assert.equal((await errOf(save(s => { s.takes = [k] }), 422)).code, 'unknown_takes', k)
  await errOf(other.get('/api/work/recipes/' + rid[burger.name]), 404)
  await errOf(other.put('/api/work/recipes/' + rid[burger.name], bodyOf(mine)), 404)
  assert.equal((await errOf(other.put('/api/work/stations', { version: (await ok(other.get('/api/work/stations'))).version, stations: [{ id: sid.Fry, name: 'Fry', type: 'work' }] }), 422)).code, 'unknown_station')
  assert.deepEqual((await ok(other.get('/api/work'))).works.map(w => w.name), ['Batter'])
})

const PIC = { a: '/uploads/a/fry.jpg', b: '/uploads/b/fry.jpg', film: '/uploads/a/fry.mp4' }
test('a picture on a step: the group\'s own from Media, kept when its file leaves Media', async () => {
  await sql`INSERT INTO media_items (tenant_id, filename, url, storage_key, mimetype, bytes) VALUES
    (${t.a}, 'fry.jpg', ${PIC.a}, 'a/fry.jpg', 'image/jpeg', 10), (${t.a}, 'fry.mp4', ${PIC.film}, 'a/fry.mp4', 'video/mp4', 10), (${t.b}, 'fry.jpg', ${PIC.b}, 'b/fry.jpg', 'image/jpeg', 10)`
  const path = '/api/work/recipes/' + rid[burger.name]
  const put = async (who, picture) => { const r = await ok(owner.get(path)); return who.put(path, bodyOf(r, { doc: edit(r.work.doc, r.work.doc.parts[0].steps[0].id, { picture }) })) }
  const shown = async () => (await ok(reader.get(path))).work.doc.parts[0].steps[0].picture
  assert.equal(await shown(), null, 'a step kept without one says so')
  for (const wrong of [PIC.b, PIC.film, 'https://example.com/fry.jpg']) assert.equal((await errOf(put(owner, wrong), 422)).code, 'unknown_picture', wrong)
  await errOf(put(reader, PIC.a), 403)
  await ok(put(owner, PIC.a))
  assert.equal(await shown(), PIC.a)
  // Cropped in Media since: the row has a new address, the step keeps the one it has, and another step may take it over.
  await sql`UPDATE media_items SET url = '/uploads/a/fry-2.jpg' WHERE url = ${PIC.a}`
  const r = await ok(owner.get(path)), [one, two] = r.work.doc.parts[0].steps
  await ok(owner.put(path, bodyOf(r, { doc: edit(edit(r.work.doc, one.id, { picture: null }), two.id, { picture: PIC.a }) })))
  // A step sent without saying is no step: nobody's picture goes by being forgotten.
  const again = await ok(owner.get(path)), { picture, ...rest } = again.work.doc.parts[0].steps[1]
  assert.equal(picture, PIC.a)
  await errOf(owner.put(path, bodyOf(again, { doc: { parts: [{ ...again.work.doc.parts[0], steps: [rest] }] } })), 400)
})

test('a station\'s own page: written whole, read by everyone who reads recipes, with what is done there', async () => {
  const path = '/api/work/stations/' + sid.Fry, before = await ok(owner.get('/api/work/stations'))
  const first = await ok(reader.get(path))
  assert.deepEqual([first.station.name, first.page, first.can.manage], ['Fry', { about: '', picture: null, kit: [], always: [], never: [] }, false])
  const doc = (await ok(owner.get('/api/work/recipes/' + rid[burger.name]))).work.doc
  const steps = doc.parts.flatMap(p => p.steps).flatMap((s, i) => (s.station_id === sid.Fry ? [{ no: i + 1, words: s.words }] : []))
  assert.ok(steps.length >= 2)
  assert.deepEqual(first.here.find(w => w.name === burger.name)?.steps, steps)
  assert.ok(!first.here.some(w => w.name === mayo.name), 'only what has a step there')
  const page = { about: 'Everything that is fried', picture: '/uploads/a/fry-2.jpg', kit: [{ name: 'Blue tongs', note: 'fish only' }, { name: 'Timer', note: '' }], always: ['Drain before you salt'], never: ['Leave hot oil alone'] }
  await errOf(reader.put(path, { ...page, version: first.version }), 403)
  const saved = await ok(owner.put(path, { ...page, version: first.version }))
  assert.deepEqual(saved.page, page)
  assert.equal((await errOf(owner.put(path, { ...page, version: first.version }), 409)).code, 'stale')
  assert.equal((await errOf(owner.put(path, { ...page, picture: PIC.b, version: saved.version }), 422)).code, 'unknown_picture')
  await errOf(owner.put(path, { ...page, kit: [{ name: ' ', note: '' }], version: saved.version }), 400)
  await errOf(owner.put(path, { about: '', version: saved.version }), 400)
  // The list of stations says which have one, and a save of the list keeps it.
  // A list read before the page was written can't be saved: it might take the station, and the page, away unseen.
  const old = { version: before.version, stations: before.stations.map(({ id, name, type, colour }) => ({ id, name, type, colour })) }
  assert.equal((await errOf(owner.put('/api/work/stations', old), 409)).code, 'stale')
  const list = await ok(owner.get('/api/work/stations'))
  assert.deepEqual(list.stations.filter(s => s.has_page).map(s => s.name), ['Fry'])
  await ok(owner.put('/api/work/stations', { version: list.version, stations: [...list.stations].reverse().map(({ id, name, type, colour }) => ({ id, name: id === sid.Fry ? 'Fryers' : name, type, colour })) }))
  const after = await ok(owner.get(path))
  assert.deepEqual([after.station.name, after.page, after.version], ['Fryers', page, saved.version])
  await errOf(other.get(path), 404)
  await errOf(other.put(path, { ...page, version: saved.version }), 404)
  await errOf(viewer.get(path), 403)
})

test('a deleted recipe takes its steps with it', async () => {
  const r = await ok(owner.post('/api/recipes', { name: 'Gone tomorrow', kind: 'dish', portions: 1, lines: [{ item_id: key.Lemon.slice(2), qty: 1, unit: 'each' }] }))
  await ok(owner.put('/api/work/recipes/' + r.id, { doc: { parts: [{ id: 'p1', name: '', together: false, steps: [] }] }, status: 'draft', version: null }))
  await ok(owner.delete('/api/recipes/' + r.id))
  assert.equal((await sql`SELECT count(*)::int AS n FROM work_processes WHERE recipe_id = ${r.id}`)[0].n, 0)
})

test('someone without Recipes sees none of it', async () => {
  for (const path of ['', '/stations', '/recipes/' + rid[burger.name]]) await errOf(viewer.get('/api/work' + path), 403)
})
