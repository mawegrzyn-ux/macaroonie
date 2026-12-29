// A venue's menu screens in its practice copy (services/practicePlace.js): each
// is there with its boards, its wall and its place on the floor plan; copied
// again it is as the real one is now, and one made there stays. The boards are
// the group's, so one with a menu only the real venue has shows the copy's.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { SAMPLE_PLAN } from '../../shared/scene/plans/sample.js'

let ids, owner, V, P, at, board, own, wall, menu
const S = {}
// Straight at the rows, where the practice copy's are seen too.
const inBoth = fn => sql.begin(async tx => { await tx`SELECT set_config('app.practice_venue', 'both', true)`; return fn(tx) })
const rowsAt = v => inBoth(tx => tx`SELECT (SELECT count(*) FROM screens WHERE venue_id = ${v})::int AS screens, (SELECT count(*) FROM screen_walls WHERE venue_id = ${v})::int AS walls`).then(r => r[0])
const copy = () => ok(owner.post('/api/practice-location', { copy: V }))
const list = async (h = {}) => (await ok(owner.get('/api/screens/screens', undefined, h))).screens
const there = () => list(at)
const scene = async (v = P, h = at) => ok(owner.get('/api/scene/venues/' + v, undefined, h))
const placed = r => Object.fromEntries(r.links.filter(l => l.screen_id).map(l => [l.place, r.screens.find(s => s.id === l.screen_id).name]))
const newBoard = async (name, blocks) => {
  const { id } = await ok(owner.post('/api/screens/designs', { name }))
  await ok(owner.put('/api/screens/designs/' + id, { name, width: 1920, height: 1080, layout: { blocks } }))
  return id
}
const setWall = places => ok(owner.put('/api/screens/walls/' + wall, { name: 'Counter', venue_id: V, cols: 2, rows: 1, gap: 0, design_id: board, places: places.map((screen_id, col) => ({ col, row: 0, screen_id })) }))

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Ware', slug: 'ware', timezone: 'Europe/London' }))).id
  const section = crypto.randomUUID()
  menu = (await ok(owner.post('/api/menus', { name: 'Only here', slug: 'only-here', venue_id: V }))).id
  await ok(owner.patch('/api/menus/' + menu, { ...await ok(owner.get('/api/menus/' + menu)), is_published: true, sections: [{ id: section, title: 'Mains', items: [{ id: crypto.randomUUID(), name: 'Zq noodles', price_pence: 900 }] }] }))
  await ok(owner.post(`/api/menus/${menu}/publish`, {}))
  board = await newBoard('Wide', [])
  own = await newBoard('Mains', [{ id: 'b1', type: 'menu', x: 0, y: 0, w: 1, h: 1, opts: { menu_id: menu, section_id: section } }])
  for (const [name, design_id] of [['Left', null], ['Right', null], ['Window', own], ['Door', board]]) S[name] = (await ok(owner.post('/api/screens/screens', { venue_id: V, name, design_id }))).id
  wall = (await ok(owner.post('/api/screens/walls', { name: 'Counter', venue_id: V, cols: 2, rows: 1 }))).id
  await setWall([S.Left, S.Right])
  await ok(owner.put(`/api/scene/venues/${V}/plan`, { plan: SAMPLE_PLAN }))
  await ok(owner.put(`/api/scene/venues/${V}/links`, { links: [{ place: 'menu-screens:1', screen_id: S.Window }] }))
})
after(closeApp)

test('the copy has the venue\'s menu screens, its wall and where they hang, none with a TV', async () => {
  const made = await copy()
  P = made.id
  at = { 'x-practice-venue': P }
  assert.equal(made.screens, 4)
  const said = l => l.map(s => [s.short_code, s.name, s.shows?.name ?? null, s.wall ? [s.wall.name, s.wall.cols, s.wall.col] : null])
  const [real, copied] = [await list(), await there()]
  assert.deepEqual(said(copied), said(real))
  assert.ok(copied.every(s => s.venue_id === P && !s.paired && !real.some(r => r.id === s.id)))
  assert.equal((await ok(owner.get('/api/screens/walls', undefined, at)))[0].places.length, 2)
  const now = await scene()
  assert.deepEqual(placed(now), { 'menu-screens:1': 'Window' })
  // A wall's screens come side by side, where the picture hangs them by itself.
  assert.deepEqual(now.screens.map(s => s.name), ['Left', 'Right', 'Window', 'Door'])
  assert.deepEqual(now.screens.map(s => s.wall), ['Counter', 'Counter', null, null])
})

test('a board with a menu only the real venue has shows the copy\'s own', async () => {
  const shown = async (name, l, v, h) => (await ok(owner.get(`/api/scene/venues/${v}/screens/${l.find(s => s.name === name).id}`, undefined, h))).config
  const [real, copied] = [await shown('Window', await list(), V), await shown('Window', await there(), P, at)]
  const read = c => {
    const { opts } = Object.values(c.designs)[0].layout.blocks[0]
    const m = c.menus.find(x => x.id === opts.menu_id)
    return m.sections.find(s => s.id === opts.section_id).items.map(i => i.name)
  }
  assert.deepEqual([read(real), read(copied)], [['Zq noodles'], ['Zq noodles']])
  assert.equal(real.menus[0].id, menu)
  assert.notEqual(copied.menus[0].id, menu)
})

test('copied again it is as the real one is now; one made there stays, and nothing clashes', async () => {
  const mine = (await ok(owner.post(`/api/scene/venues/${P}/screens`, { name: 'Tried here', show: { orders: true }, place: 'menu-screens:2' }, at))).id
  const [window] = (await there()).filter(s => s.name === 'Window')
  assert.equal((await inBoth(tx => tx`UPDATE screens SET secret_hash = 'x' WHERE id = ${window.id} RETURNING id`)).length, 1)
  // Its wall the other way round, one gone, one new with the number the one made there has, and hung elsewhere.
  await setWall([S.Right, S.Left])
  await ok(owner.delete('/api/screens/screens/' + S.Door))
  S.New = (await ok(owner.post('/api/screens/screens', { venue_id: V, name: 'New', design_id: board }))).id
  await sql`UPDATE screens SET short_code = 'S5' WHERE id = ${S.New}`
  await ok(owner.put(`/api/scene/venues/${V}/links`, { links: [{ place: 'menu-screens:1', screen_id: S.New }, { place: 'menu-screens:3', screen_id: S.Window }] }))
  assert.equal((await there()).find(s => s.id === mine).short_code, 'S5')
  await copy()
  const l = await there()
  assert.deepEqual(l.map(s => s.name).sort(), ['Left', 'New', 'Right', 'Tried here', 'Window'])
  assert.deepEqual(l.filter(s => s.wall).map(s => [s.name, s.wall.col]).sort(), [['Left', 1], ['Right', 0]])
  assert.equal(l.find(s => s.name === 'New').short_code, 'S5')
  assert.equal(new Set(l.map(s => s.short_code)).size, 5)
  assert.ok(l.find(s => s.id === window.id).paired, 'a TV linked to it there still is')
  assert.deepEqual(placed(await scene()), { 'menu-screens:1': 'New', 'menu-screens:2': 'Tried here', 'menu-screens:3': 'Window' })
  // Nothing real changed.
  assert.deepEqual((await list()).map(s => s.short_code).sort(), ['S1', 'S2', 'S3', 'S5'])
  assert.deepEqual(placed(await scene(V, {})), { 'menu-screens:1': 'New', 'menu-screens:3': 'Window' })
})

test('what a screen in a wall shows isn\'t changed from the picture', async () => {
  const { json, status } = await owner.put(`/api/scene/venues/${V}/screens/${S.Left}`, { show: { orders: true } })
  assert.deepEqual([status, json.code], [409, 'in_wall'])
})

test('a copy taken away takes its screens and walls with it', async () => {
  assert.deepEqual({ ...await rowsAt(P) }, { screens: 5, walls: 1 })
  await ok(owner.delete('/api/practice-location/' + P))
  assert.deepEqual({ ...await rowsAt(P) }, { screens: 0, walls: 0 })
  assert.equal((await list()).length, 4)
  assert.equal((await ok(owner.get('/api/screens/walls'))).length, 1)
})
