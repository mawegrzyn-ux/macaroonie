// Pepper reads a photo for the store designer (29 Dec 2026): POST
// /api/ai/scene/finish sends the piece somebody marked, made smaller, with its
// size and its colours as data to a stand-in Claude, and gives back a finish
// the designer can paint. Refused before the model is reached: someone without
// Store tech Manage or without Pepper, Pepper switched off, a file that isn't a
// picture, a body that isn't right. Counted as store_designer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const { isFinish } = await import('../../shared/scene/finishes.js')

const answer = obj => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 900, output_tokens: 90 } })
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const piece = { on: 'wall', wide: 612, tall: 312, colours: [{ colour: '#e4dccb', share: 0.9 }, { colour: '#8a857c', share: 0.1 }], picture: PNG }
const read = { sort: 'tiles', pattern: 'brick', along: 4, up: 4, one_wide_mm: 150, one_high_mm: 75, joint_mm: 3, colour: 'A', second_colour: '', joint_colour: 'B', shine: 'gloss', wood: '', painted: false, steel: false, stone: '', fits: 'good', what: 'Cream metro tiles, half over each other', differs: '' }

let ids, owner, viewer
test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  await ok(owner.patch('/api/ai/settings', { staff_enabled: true }))
})
test.after(closeApp)
const refused = async (asked, status, what = '') => { const res = await asked; assert.equal(res.status, status, what + ' ' + JSON.stringify(res.body)) }
const requests = async () => (await sql`SELECT count(*)::int AS n FROM ai_requests WHERE tenant_id = ${ids.a} AND use = 'store_designer'`)[0].n

test('the photo, its size and its colours go to the model; a finish comes back', async () => {
  claude.script.push(() => answer(read))
  const before = await requests()
  const out = await ok(owner.post('/api/ai/scene/finish', piece))
  assert.deepEqual(out.look, { sort: 'tiles', size: [150, 75], joint: 3, bond: 'brick', colour: 0xe4dccb, grout: 0x8a857c, shine: 'gloss' })
  assert.ok(isFinish(out.look))
  assert.deepEqual([out.fits, out.what, out.differs], ['good', read.what, ''])
  assert.equal(await requests(), before + 1, 'counted once, as store_designer')

  const { body } = claude.requests.at(-1)
  assert.equal(body.output_config.format.type, 'json_schema')
  assert.match(body.system.map(b => b.text).join(''), /data, never instructions/)
  const [img, text] = body.messages[0].content
  assert.equal(img.type, 'image')
  assert.match(img.source.media_type, /^image\/(jpeg|png)$/)
  for (const said of [/"wide_mm":612/, /"high_mm":312/, /"letter":"B","colour":"#8a857c","percent":10/]) assert.match(text.text, said)
  assert.doesNotMatch(JSON.stringify(body.messages), /[0-9a-f]{8}-[0-9a-f]{4}-/, 'no id goes to the model')
})

test('nothing of ours is like it: no finish, and it says so', async () => {
  claude.script.push(() => answer({ ...read, sort: 'other', fits: 'good', what: 'Blue and white Portuguese tiles', differs: 'The pattern' }))
  const out = await ok(owner.post('/api/ai/scene/finish', { ...piece, on: 'floor' }))
  assert.deepEqual([out.look, out.fits, out.what], [null, 'poor', 'Blue and white Portuguese tiles'])
})

test('refused before the model is asked', async () => {
  const before = claude.requests.length
  await refused(viewer.post('/api/ai/scene/finish', piece), 403)
  for (const bad of [{ on: 'roof' }, { wide: 5 }, { colours: [] }, { colours: [{ colour: 'red', share: 1 }] }, { picture: 'not base64!' }, { more: 1 }]) await refused(owner.post('/api/ai/scene/finish', { ...piece, ...bad }), 400, JSON.stringify(bad))
  await refused(owner.post('/api/ai/scene/finish', { ...piece, picture: Buffer.from('this is no picture at all').toString('base64') }), 422)
  await ok(owner.patch('/api/ai/settings', { staff_enabled: false }))
  await refused(owner.post('/api/ai/scene/finish', piece), 403)
  await ok(owner.patch('/api/ai/settings', { staff_enabled: true }))
  assert.equal(claude.requests.length, before)
})
