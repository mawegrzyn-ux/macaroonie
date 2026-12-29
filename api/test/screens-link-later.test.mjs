// A menu screen added before there is one to link (POST /api/screens/screens): it
// waits with its name, boards, size and wall place, and the code of a real one
// links it later. And the size it starts with (screenWords.js sizeForContent()).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { sizeForContent } from '../../admin/src/components/screens/screenWords.js'

let owner, other, viewer, V, V2, board, playlist
const list = async () => (await ok(owner.get('/api/screens/screens'))).screens

before(async () => {
  const ids = await resetAndSeed()
  owner = as(A.owner, ids.a); viewer = as(A.viewer, ids.a); other = as(B.owner, ids.b)
  const venue = async (who, name) => (await ok(who.post('/api/venues', { name, slug: name.toLowerCase().replace(' ', '-'), timezone: 'Europe/London' }))).id
  V = await venue(owner, 'Screens A'); V2 = await venue(other, 'Screens B')
  board = await ok(owner.post('/api/screens/designs', { name: 'Window board', width: 1080, height: 1920 }))
  playlist = await ok(owner.post('/api/screens/playlists', { name: 'Day' }))
})
after(closeApp)

test('added with no code, then linked: it keeps its name, boards, size and wall place', async () => {
  const s = await ok(owner.post('/api/screens/screens', { name: ' Window ', venue_id: V, design_id: board.id, width: 1080, height: 1920 }))
  assert.deepEqual([s.name, s.venue_id, s.width, s.height, s.shows, s.paired, s.online, s.paired_at], ['Window', V, 1080, 1920, { kind: 'board', name: 'Window board' }, false, false, null])
  const plain = await ok(owner.post('/api/screens/screens', { name: 'Counter', venue_id: V }))
  assert.deepEqual([plain.width, plain.height, plain.shows], [1920, 1080, null])
  assert.notEqual(plain.short_code, s.short_code)
  assert.deepEqual((await list()).map(x => x.name), ['Window', 'Counter'], 'in the order they were added')

  // It takes its place in a wall and its settings change while it waits.
  const wall = await ok(owner.post('/api/screens/walls', { venue_id: V, name: 'Front', cols: 2, rows: 1 }))
  await ok(owner.put(`/api/screens/walls/${wall.id}`, { name: 'Front', venue_id: V, cols: 2, rows: 1, gap: 0, playlist_id: playlist.id, places: [{ col: 1, row: 0, screen_id: s.id }] }))
  await ok(owner.patch(`/api/screens/screens/${s.id}`, { name: 'Window right' }))

  const shown = await ok(as(null, null).post('/screen-api/pairings', { device_info: { width: 1920, height: 1080, dpr: 2 } }))
  const linked = await ok(owner.post('/api/screens/screens/claim', { code: shown.code, screen_id: s.id }))
  assert.deepEqual([linked.id, linked.name, linked.width, linked.height, linked.design_id, linked.wall?.name, linked.wall?.col, linked.paired],
    [s.id, 'Window right', 1080, 1920, board.id, 'Front', 1, true])
  assert.equal((await list()).length, 2, 'no second screen')
})

test('what it refuses', async () => {
  const before = (await list()).length
  const add = (body, who = owner) => who.post('/api/screens/screens', { name: 'No', venue_id: V, ...body })
  assert.equal((await add({ name: '  ' })).status, 400)
  assert.equal((await add({ venue_id: undefined })).status, 400)
  assert.equal((await add({ width: 10 })).status, 400)
  assert.equal((await add({ venue_id: V2 })).status >= 400, true, 'another group\'s venue')
  assert.equal((await add({ design_id: board.id, playlist_id: playlist.id })).status, 422)
  assert.equal((await add({}, viewer)).status, 403)
  // The other group can't add one here, or show this group's board on its own.
  assert.equal((await add({}, other)).status >= 400, true)
  assert.equal((await add({ venue_id: V2, design_id: board.id }, other)).status, 422)
  assert.equal((await list()).length, before)
  assert.equal((await ok(other.get('/api/screens/screens'))).screens.length, 0)
})

test('the size it starts with is its board\'s', () => {
  const designs = [{ id: 'd1', width: 1080, height: 1920 }, { id: 'd2', width: 1280, height: 720 }]
  const playlists = [{ id: 'p1', items: [{ design_id: 'd2' }, { design_id: 'd1' }] }, { id: 'p2', items: [] }]
  const size = c => Object.values(sizeForContent(c, designs, playlists)).join(' x ')
  assert.equal(size({ design_id: 'd1', playlist_id: null }), '1080 x 1920')
  assert.equal(size({ design_id: null, playlist_id: 'p1' }), '1280 x 720', 'a playlist\'s first board')
  for (const c of [{ design_id: null, playlist_id: 'p2' }, { design_id: null, playlist_id: null }, { design_id: 'gone', playlist_id: null }]) assert.equal(size(c), '1920 x 1080')
})
