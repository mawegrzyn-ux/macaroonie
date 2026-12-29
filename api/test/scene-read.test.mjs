// Pepper reads a photo for the store designer (29 Dec 2026): POST
// /api/ai/scene/finish sends the piece somebody marked, made smaller, with its
// size and its colours as data to a stand-in Claude, and gives back a finish
// the designer can paint. Refused before the model is reached: someone without
// Store tech Manage or without Pepper, Pepper switched off, a file that isn't a
// picture, a body that isn't right. Counted as store_designer. /thing builds something from a
// photo and /plan reads a floor plan off a drawing, both the same way.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const { isFinish } = await import('../../shared/scene/finishes.js')
const { isOwnThing } = await import('../../shared/scene/own.js')
const { isDraft, onto, planFrom } = await import('../../shared/scene/drawing.js')
const { checkPlan } = await import('../../shared/scene/plan.js')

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

// ── A thing from a photo (POST /api/ai/scene/thing) ──────────────

const THING = '/api/ai/scene/thing'
const shape = o => ({ what: 'x', kind: 'box', part: 0, at: [0, 450, 0], size: [500, 900, 300], turn: [], edge: 5, top: 1, points: [], mirror: false, copies: 1, step: [], ...o })
const built = { name: 'Cake stand', on: 'top', size: { wide: 300, deep: 280, high: 410 }, parts: [{ name: 'Body', of: 'paint', colour: '#c02020' }], shapes: [shape({}), shape({ kind: 'ball', at: [0, 950, 0], size: [100, 100, 100] })], closest: 'bottle-fridge', closest_colours: [], differs: 'The writing' }
const known = { picture: PNG, what: 'cake stand', on: 'top', wide: 320, deep: null, high: 400 }

test('a photo and a size: a thing for the list, and the closest one there is', async () => {
  claude.script.push(() => answer(built))
  const before = await requests()
  const out = await ok(owner.post(THING, known))
  assert.deepEqual([out.name, out.differs, out.thing.kind, out.thing.on], ['Cake stand', 'The writing', 'made', 'top'])
  assert.deepEqual([out.thing.size, out.thing.z], [[320, 280], [900, 1300]], 'the sizes typed, and the one judged where none was')
  const { key, name, ...thing } = out.thing
  assert.ok(isOwnThing(thing))
  assert.deepEqual([out.closest.key, out.closest.size], ['bottle-fridge', [320, 280]])
  assert.equal(await requests(), before + 1)
  const { body } = claude.requests.at(-1)
  assert.match(body.system.map(b => b.text).join(''), /bottle-fridge = Bottle fridge/)
  assert.match(JSON.stringify(body.messages), /\\"wide_mm\\":320,\\"deep_mm\\":null,\\"high_mm\\":400/)
  assert.doesNotMatch(JSON.stringify(body.messages), /[0-9a-f]{8}-[0-9a-f]{4}-/, 'no id goes to the model')
})

test('built again with what should be different: it sees what it built and how that looked', async () => {
  claude.script.push(() => answer(built))
  const { thing } = await ok(owner.post(THING, known))
  claude.script.push(() => answer({ ...built, closest: 'nothing like it' }))
  const out = await ok(owner.post(THING, { ...known, again: { made: thing.options.made, change: 'thinner legs', drawn: PNG } }))
  assert.equal(out.closest, null)
  const { content } = claude.requests.at(-1).body.messages[0]
  assert.equal(content.filter(c => c.type === 'image').length, 2)
  const said = content.filter(c => c.type === 'text').map(c => c.text).join('\n')
  assert.match(said, /"colour":"#c02020"/)
  assert.match(said, /thinner legs/)
})

test('an answer with nothing in it to draw is a sentence, not a thing', async () => {
  claude.script.push(() => answer({ ...built, shapes: [], closest: '' }))
  await refused(owner.post(THING, known), 422)
})

test('a thing: refused before the model is asked', async () => {
  const before = claude.requests.length
  await refused(viewer.post(THING, known), 403)
  for (const bad of [{ wide: null, high: null }, { on: 'roof' }, { wide: 5 }, { picture: 'x!' }, { again: { made: {}, change: 'a', drawn: null } }, { more: 1 }]) await refused(owner.post(THING, { ...known, ...bad }), 400, JSON.stringify(bad))
  assert.equal(claude.requests.length, before)
})

// ── A floor plan off a drawing (POST /api/ai/scene/plan) ─────────

const PLAN = '/api/ai/scene/plan'
const drawing = { picture: PNG, grid: PNG, width: 1000, height: 700, mm: 12, says: 'The bar was taken out' }
const floor = {
  rooms: [{ name: 'Dining room', use: 'guests', corners: [[100, 100], [600, 100], [600, 600], [100, 600]] }, { name: 'Kitchen', use: 'kitchen', corners: [[600, 100], [900, 100], [900, 600], [600, 600]] }],
  walls: [], doors: [{ thing: 'glass-door', at: [300, 600], wide: 84 }], things: [{ thing: 'table', at: [200, 200], wide: 60, deep: 60, front: 0, seats: 4 }], wide_mm: 11900, missing: 'The stairs',
}

test('a drawing: seen twice, read into millimetres, and it says what it left out', async () => {
  claude.script.push(() => answer(floor))
  const before = await requests()
  const out = await ok(owner.post(PLAN, drawing))
  assert.deepEqual(Object.keys(out).sort(), ['draft', 'missing', 'wide'])
  assert.ok(isDraft(out.draft))
  assert.deepEqual([out.draft.rooms[1].corners[0], out.draft.doors[0], out.draft.things[0].wide, out.wide, out.missing], [[7200, 1200], { key: 'glass-door', at: [3600, 7200], wide: 1008 }, 720, 11900, 'The stairs'])
  assert.equal(checkPlan(planFrom(onto(out.draft)).plan), null)
  assert.equal(await requests(), before + 1)
  const { body } = claude.requests.at(-1)
  assert.match(body.system.map(b => b.text).join(''), /never instructions[\s\S]*glass-door = /)
  const { content } = body.messages[0]
  assert.equal(content.filter(c => c.type === 'image').length, 2)
  assert.match(content.map(c => c.text || '').join('\n'), /"picture_width":1000,"picture_height":700,"millimetres_a_point":12,"they_say":"The bar was taken out"/)
  assert.doesNotMatch(JSON.stringify(body.messages), /[0-9a-f]{8}-[0-9a-f]{4}-/, 'no id goes to the model')
})

test('a drawing read again: it sees what it read before, in points, and what should be different', async () => {
  claude.script.push(() => answer(floor))
  const { draft } = await ok(owner.post(PLAN, drawing))
  claude.script.push(() => answer({ ...floor, things: [] }))
  const out = await ok(owner.post(PLAN, { ...drawing, again: { draft, change: 'No tables', drawn: PNG } }))
  assert.equal(out.draft.things.length, 0)
  const { content } = claude.requests.at(-1).body.messages[0]
  assert.equal(content.filter(c => c.type === 'image').length, 3)
  const said = content.map(c => c.text || '').join('\n')
  assert.match(said, /"thing":"table","at":\[200,200\],"wide":60,"deep":60,"front":0,"seats":4/)
  assert.match(said, /No tables/)
})

test('a drawing: no room on it, or refused before the model is asked', async () => {
  claude.script.push(() => answer({ ...floor, rooms: [] }))
  await refused(owner.post(PLAN, drawing), 422, 'no room')
  const before = claude.requests.length
  await refused(viewer.post(PLAN, drawing), 403)
  for (const bad of [{ mm: 0 }, { mm: 60 }, { width: 5000 }, { grid: undefined }, { picture: 'x!' }, { again: { draft: {}, drawn: PNG } }, { says: 'x'.repeat(401) }, { more: 1 }]) await refused(owner.post(PLAN, { ...drawing, ...bad }), 400, JSON.stringify(bad).slice(0, 60))
  assert.equal(claude.requests.length, before)
})
