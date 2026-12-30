// Pepper reads a photo for the store designer (29 Dec 2026): POST
// /api/ai/scene/finish sends the piece somebody marked, made smaller, with its
// size and its colours as data to a stand-in Claude, and gives back a finish
// the designer can paint. Refused before the model is reached: someone without
// Store tech Manage or without Pepper, Pepper switched off, a file that isn't a
// picture, a body that isn't right. Counted as store_designer. /thing/look finds things and their written sizes
// in pictures and pages, /thing builds one from them and puts its own work right, and /plan reads a floor plan off a drawing, both the same way.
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

// ── A thing from pictures and pages (POST /api/ai/scene/thing/look and /thing) ──

const THING = '/api/ai/scene/thing'
const LOOK = THING + '/look'
const shape = o => ({ n: -1, what: 'x', kind: 'box', part: 0, at: [0, 450, 0], size: [500, 900, 300], turn: [], edge: 5, top: 1, wall: 0, points: [], text: '', mirror: false, copies: 1, step: [], rows: 1, apart: [], ...o })
const built = { better: 'now', wrong: [], done: false, name: 'Cake stand', on: 'top', size: { wide: 300, deep: 280, high: 410 }, parts: [{ name: 'Body', of: 'paint', colour: '#c02020' }], drop: [], shapes: [shape({}), shape({ kind: 'ball', at: [0, 950, 0], size: [100, 100, 100] })], closest: 'bottle-fridge', closest_colours: [], differs: 'The writing' }
const photo = { picture: PNG }
const page = { picture: PNG, page: true, words: 'W 320 x H 400 mm' }
const known = { pictures: [photo, page], what: 'cake stand', on: 'top', wide: 320, deep: null, high: 400 }
const contentOf = () => claude.requests.at(-1).body.messages[0].content
const wordsOf = content => content.map(c => c.text || '').join('\n')

test('pictures and pages looked through: what is shown, where, and only the sizes written there', async () => {
  claude.script.push(() => answer({ found: [
    { name: 'Tall fridge', pictures: [2, 2, 9, 1], wide_mm: 600.4, deep_mm: 0, high_mm: 1850, says: 'W600 H1850' },
    { name: 'Stool', pictures: [], wide_mm: 5, deep_mm: 99999, high_mm: null, says: '' }, { name: ' ', pictures: [1] },
  ] }))
  const before = await requests()
  const out = await ok(owner.post(LOOK, { pictures: [photo, page], what: '' }))
  assert.deepEqual(out.found, [
    { name: 'Tall fridge', says: 'W600 H1850', wide: 600, deep: null, high: 1850, pictures: [1, 0] },
    { name: 'Stool', says: '', wide: null, deep: null, high: null, pictures: [] },
  ])
  assert.equal(await requests(), before + 1)
  assert.equal(contentOf().filter(c => c.type === 'image').length, 2)
  assert.match(wordsOf(contentOf()), /Picture 1:[\s\S]*Picture 2, a page of a PDF\. Its own words \(data\):\n"W 320 x H 400 mm"/)
})

test('pictures and a size: a thing for the list, and the closest one there is', async () => {
  claude.script.push(() => answer(built))
  const before = await requests()
  const out = await ok(owner.post(THING, known))
  assert.deepEqual([out.name, out.differs, out.thing.kind, out.thing.on, out.better, out.done], ['Cake stand', 'The writing', 'made', 'top', 'now', false])
  assert.deepEqual([out.thing.size, out.thing.z], [[320, 280], [900, 1300]], 'the sizes typed, and the one judged where none was')
  const { key, name, ...thing } = out.thing
  assert.ok(isOwnThing(thing))
  assert.deepEqual([out.closest.key, out.closest.size], ['bottle-fridge', [320, 280]])
  assert.equal(await requests(), before + 1)
  const { body } = claude.requests.at(-1)
  assert.match(body.system.map(b => b.text).join(''), /bottle-fridge = Bottle fridge/)
  assert.match(JSON.stringify(body.messages), /\\"wide_mm\\":320,\\"deep_mm\\":null,\\"high_mm\\":400/)
  assert.doesNotMatch(JSON.stringify(body.messages), /[0-9a-f]{8}-[0-9a-f]{4}-/, 'no id goes to the model')
  assert.ok(JSON.stringify(body).split('"cache_control"').length - 1 <= 4, 'the API takes four marks at most')
})

test('changed as somebody asked: it sees what it built and how that looked, and only what it names changes', async () => {
  claude.script.push(() => answer(built))
  const { thing } = await ok(owner.post(THING, known))
  claude.script.push(() => answer({ ...built, closest: 'nothing like it', parts: [], shapes: [shape({ n: 1, kind: 'ball', at: [0, 380, 0], size: [40, 40, 40] })] }))
  const out = await ok(owner.post(THING, { ...known, asked: ['a red body'], again: { made: thing.options.made, change: 'a smaller ball', drawn: PNG } }))
  assert.equal(out.closest, null)
  assert.deepEqual(out.thing.options.made.shapes.map(s => s.kind), ['box', 'ball'])
  assert.notDeepEqual(out.thing.options.made.shapes[1], thing.options.made.shapes[1])
  assert.equal(contentOf().filter(c => c.type === 'image').length, 3)
  for (const w of [/"colour":"#c02020"/, /"n":1,"kind":"ball"/, /a smaller ball/, /already done \(data\):\n\["a red body"\]/]) assert.match(wordsOf(contentOf()), w)
  claude.script.push(() => answer({ ...built, parts: [], shapes: [] }))
  await refused(owner.post(THING, { ...known, again: { made: thing.options.made, change: 'nothing', drawn: null } }), 422, 'nothing changed')
})

test('its own work looked at: changes go on the better one, and the pictures before it stay the same to the letter', async () => {
  claude.script.push(() => answer(built))
  const a = (await ok(owner.post(THING, known))).thing.options.made
  const first = contentOf()
  const work = made => ({ made, drawn: PNG })
  claude.script.push(() => answer({ ...built, wrong: ['The ball is too large', ' '], shapes: [], drop: [1] }))
  const out = await ok(owner.post(THING, { ...known, check: { now: work(a), before: null, last: false } }))
  const b = out.thing.options.made
  assert.deepEqual([b.shapes.length, out.wrong, out.better, out.done], [1, ['The ball is too large'], 'now', false])
  assert.deepEqual(contentOf().slice(0, first.length), first, 'so it is read from the model\'s cache')
  // The best one was better: what changes is changed on that one.
  claude.script.push(() => answer({ ...built, better: 'before', shapes: [shape({ n: 0, size: [400, 900, 300] })] }))
  const two = await ok(owner.post(THING, { ...known, check: { now: work(b), before: work(a), last: false } }))
  assert.deepEqual([two.better, two.thing.options.made.shapes.length], ['before', 2])
  assert.match(wordsOf(contentOf()), /The best one before, as it was drawn[\s\S]*The one now, as it was drawn/)
  // The last look only chooses, and a look that changes nothing says so.
  claude.script.push(() => answer({ ...built, better: 'before' }))
  const last = await ok(owner.post(THING, { ...known, check: { now: work(b), before: work(a), last: true } }))
  assert.deepEqual([last.better, last.thing, last.done], ['before', null, true])
  claude.script.push(() => answer({ ...built, better: 'before', parts: [], shapes: [], done: true }))
  const none = await ok(owner.post(THING, { ...known, check: { now: work(a), before: null, last: false } }))
  assert.deepEqual([none.thing, none.better, none.done], [null, 'now', true])
})

test('an answer with nothing in it to draw is a sentence, not a thing', async () => {
  claude.script.push(() => answer({ ...built, shapes: [], closest: '' }))
  await refused(owner.post(THING, known), 422)
})

test('a thing: refused before the model is asked', async () => {
  const before = claude.requests.length
  await refused(viewer.post(THING, known), 403)
  await refused(viewer.post(LOOK, { pictures: [photo] }), 403)
  for (const bad of [{ wide: null, high: null }, { on: 'roof' }, { wide: 5 }, { pictures: [] }, { pictures: Array(7).fill(photo) }, { pictures: [{ picture: 'x!' }] }, { again: { made: {}, change: 'a', drawn: null } }, { check: { now: { made: {}, drawn: PNG }, before: null, last: false } }, { asked: Array(7).fill('a') }, { more: 1 }]) await refused(owner.post(THING, { ...known, ...bad }), 400, JSON.stringify(bad).slice(0, 80))
  for (const bad of [{ pictures: Array(13).fill(photo) }, { pictures: [{ ...page, words: 'x'.repeat(3001) }] }, { more: 1 }]) await refused(owner.post(LOOK, { pictures: [photo], ...bad }), 400, JSON.stringify(bad).slice(0, 80))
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
