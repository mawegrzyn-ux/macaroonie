// Pepper's first drafts of the steps of recipes (POST /api/ai/work/recipes/:id/draft)
// against a stand-in Claude: what it is sent (refs, never ids), and what of its
// answer counts: a time only when the method says it, a figure of its own
// pointed at, a ref nobody has dropped. Nothing is saved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { toDraft } = await import('../src/services/workDraftAi.js')

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/
const METHOD = 'Fry the fish for 4 to 5 minutes at 180 degrees until golden.\nRest it for half a minute. Toast the bun, cut side down, while the fish fries. Build it.'
let ids, owner, operator, other, sid = {}, key = {}, rid = {}
const answer = o => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 900, output_tokens: 300 } })
const S = (o = {}) => ({ words: 'Do it', station: '', kind: 'other', hands: '', hands_said: '', wait: '', wait_said: '', takes: [], ...o })
const draft = (who, id) => who.post('/api/ai/work/recipes/' + id + '/draft', {})
const errOf = async (promise, status) => { const r = await promise; assert.equal(r.status, status, r.body); return r.json }

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); other = as(B.owner, ids.b)
  await ok(owner.patch('/api/ai/settings', { staff_enabled: true }))
  for (const name of ['Fish fillet', 'Burger bun', 'Lemon']) key[name] = 'i:' + (await ok(owner.post('/api/inventory/items', { name, base_unit: 'each' }))).id
  const recipe = async (name, method, takes, more = {}) => {
    rid[name] = (await ok(owner.post('/api/recipes', { name, kind: 'dish', status: 'live', portions: 1, method, lines: takes.map(x => ({ item_id: key[x].slice(2), qty: 1, unit: 'each' })), ...more }))).id
  }
  await recipe('Fish burger', METHOD, ['Fish fillet', 'Burger bun', 'Lemon'])
  await recipe('Lemon wedges', null, ['Lemon'])
  await recipe('Nothing yet', null, [])
})
test.after(async () => { await claude.close(); await closeApp() })

test('stations first, something to go on, and only who may write', async () => {
  assert.equal((await errOf(draft(owner, rid['Fish burger']), 422)).code, 'no_stations')
  const now = await ok(owner.get('/api/work/stations'))
  const saved = await ok(owner.put('/api/work/stations', { version: now.version, stations: [{ name: 'Fry', type: 'work', colour: 'teal' }, { name: 'Build', type: 'work', colour: 'plum' }] }))
  for (const s of saved.stations) sid[s.name] = s.id
  assert.equal((await errOf(draft(owner, rid['Nothing yet']), 422)).code, 'nothing_to_go_on')
  await errOf(draft(operator, rid['Fish burger']), 403)
  await ok(other.patch('/api/ai/settings', { staff_enabled: false }))
  await errOf(draft(other, rid['Fish burger']), 403)
  await ok(other.patch('/api/ai/settings', { staff_enabled: true }))
  await errOf(draft(other, rid['Fish burger']), 404)
  assert.equal(claude.requests.length, 0, 'nobody asked Claude')
  const rows = (await ok(owner.get('/api/work'))).works
  assert.deepEqual(rows.map(w => [w.name, w.has_method, w.ingredients]), [['Fish burger', true, 3], ['Lemon wedges', false, 1], ['Nothing yet', false, 0]])
})

test('a draft: refs out, steps back, times only as the method says them, and nothing saved', async () => {
  claude.script.push(() => answer({
    notes: 'The method doesn\'t say how to build it.',
    parts: [
      { name: 'The fish', at_the_same_time: true, steps: [
        S({ words: 'Fry the fish at 180 degrees until golden', station: 's1', kind: 'cook', wait: '5 min', wait_said: 'Fry the fish for 4 to 5 minutes', takes: ['i1', 'i9'] }),
        S({ words: 'Rest it', station: 'S1', kind: 'rest', wait: '30 sec', wait_said: 'for half a minute' }),
      ] },
      { name: 'The bun', at_the_same_time: true, steps: [S({ words: 'Toast the bun, cut side down', station: 's7', kind: 'cook', wait: '1 min', wait_said: 'Toast the bun for 1 minute', takes: ['i2', 'i1'] })] },
      { name: 'Empty', at_the_same_time: false, steps: [S({ words: '  ' })] },
      { name: 'Together', at_the_same_time: false, steps: [S({ words: 'Build it with 2 slices of lemon at 63 degrees', station: 's2', kind: 'assemble', hands: '20 sec', hands_said: 'Build it', takes: ['i3'] })] },
    ],
  }))
  const d = await ok(draft(owner, rid['Fish burger']))
  const sent = JSON.stringify(claude.requests.at(-1).body)
  assert.doesNotMatch(sent, UUID, 'no id goes out')
  assert.match(sent, /Fish fillet/)
  assert.match(sent, /half a minute/)
  const [fish, bun, together] = d.doc.parts
  assert.equal(d.doc.parts.length, 3, 'a part with no steps is none')
  assert.deepEqual([fish.together, bun.together, together.together], [false, true, false])
  const [fry, rest] = fish.steps, [toast] = bun.steps, [build] = together.steps
  assert.deepEqual([fry.station_id, fry.hands_secs, fry.wait_secs, fry.takes], [sid.Fry, null, 300, [key['Fish fillet']]])
  assert.deepEqual([rest.station_id, rest.wait_secs], [sid.Fry, 30])
  assert.deepEqual([toast.station_id, toast.wait_secs, toast.takes], [null, null, [key['Burger bun']]], 'no such station, a time the method doesn\'t say, an ingredient that went in before')
  assert.deepEqual([build.hands_secs, build.wait_secs], [null, 0], 'words that say no time give none')
  assert.deepEqual(d.said, { [fry.id]: { wait: 'Fry the fish for 4 to 5 minutes' }, [rest.id]: { wait: 'for half a minute' } })
  assert.deepEqual(d.unsaid, [{ step_id: build.id, figures: ['63 degrees', '2'] }])
  assert.deepEqual([d.guess, d.notes], [false, 'The method doesn\'t say how to build it.'])
  assert.ok(d.problems.some(p => /has no station/.test(p.text)))
  assert.equal((await ok(owner.get('/api/work/recipes/' + rid['Fish burger']))).work, null, 'nothing is saved')
  // The page keeps it with its own save, as a draft.
  const kept = await ok(owner.put('/api/work/recipes/' + rid['Fish burger'], { doc: d.doc, status: 'draft', version: null }))
  assert.equal(kept.work.status, 'draft')
  assert.equal((await errOf(draft(owner, rid['Fish burger']), 409)).code, 'has_steps')
  assert.equal((await sql`SELECT count(*)::int AS n FROM ai_requests WHERE tenant_id = ${ids.a} AND use = 'process_writer'`)[0].n, 1)
})

test('no method: a guess, with every time empty and every figure pointed at', async () => {
  claude.script.push(() => answer({ notes: '', parts: [{ name: '', at_the_same_time: false, steps: [S({ words: 'Cut the lemon into eight', kind: 'cut', station: 's2', hands: '2 min', hands_said: '2 min', takes: ['i1'] })] }] }))
  const d = await ok(draft(owner, rid['Lemon wedges']))
  assert.equal(d.guess, true)
  assert.deepEqual([d.doc.parts[0].steps[0].hands_secs, d.said, d.unsaid[0].figures], [null, {}, ['8']])
  claude.script.push(() => answer({ notes: '', parts: [] }))
  assert.equal((await errOf(draft(owner, rid['Lemon wedges']), 422)).code, 'no_steps')
})

const K = key => ({ key, name: 'Tortilla 12 inch' })
const bare = method => ({ name: 'X', recipe: { method }, lines: Array.from({ length: 45 }, (_, i) => K('i:00000000-0000-4000-8000-0000000000' + (10 + i))), stations: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Fry', type: 'work' }] })
const oneStep = (method, step, part = {}) => { const d = toDraft({ parts: [{ name: '', steps: [S(step)], ...part }], notes: '' }, bare(method)); return { ...d, step: d.doc.parts[0].steps[0] } }

test('a wait the method names and doesn\'t time isn\'t known, never none', () => {
  const method = 'Rub in the salt for 5 minutes, then leave it in the fridge overnight. Bake for 1 hour 30 minutes.'
  const rub = oneStep(method, { words: 'Rub in the salt and leave it', kind: 'mix', hands: '5 min', hands_said: '"Rub in the salt for 5 minutes,"', wait_said: 'overnight' })
  assert.deepEqual([rub.step.hands_secs, rub.step.wait_secs, Object.values(rub.said)[0]], [300, null, { hands: 'Rub in the salt for 5 minutes' }])
  assert.equal(oneStep(method, { kind: 'mix', wait: '12 h', wait_said: 'overnight' }).step.wait_secs, null)
  assert.equal(oneStep(method, { kind: 'mix' }).step.wait_secs, 0, 'nothing said about waiting')
  assert.equal(oneStep(method, { kind: 'cook', wait: '1 h 30 min', wait_said: '1 hour 30 minutes' }).step.wait_secs, 5400)
  assert.equal(oneStep(method, { kind: 'cook', wait: '30 min', wait_said: '30 minutes' }).step.wait_secs, null, 'half of a time is none')
})

test('a figure in a part\'s name is looked at, one in an ingredient\'s name is known, and nothing is too much to save', () => {
  assert.deepEqual(oneStep('Fry the chips', { words: 'Fry them' }, { name: 'Chips at 190 degrees' }).unsaid[0].figures, ['190 degrees'])
  assert.deepEqual(oneStep('Warm it', { words: 'Warm the 12 inch tortilla' }).unsaid, [])
  const all = oneStep('Put it all in', { words: 'Put it all in', takes: Array.from({ length: 45 }, (_, i) => 'i' + (i + 1)) })
  assert.equal(all.step.takes.length, 40)
  const long = toDraft({ notes: 'Long.', parts: [{ name: '', steps: Array.from({ length: 70 }, () => S()) }] }, bare('Do it'))
  assert.equal(long.notes, 'Long. It has more steps than a process can hold: the last 10 are left out.')
})

test('whatever the model answers makes a process that can be kept, or none', () => {
  const one = { name: 'X', recipe: { method: 'Stir for 2 minutes' }, lines: [{ key: key.Lemon, name: 'Lemon' }, { key: key.Lemon, name: 'Lemon' }], stations: [{ id: sid.Fry, name: 'Fry', type: 'work' }] }
  for (const raw of [null, {}, { parts: 'no' }, { parts: [null, { steps: [null, 4] }] }]) assert.throws(() => toDraft(raw, one), /found no steps/)
  const many = toDraft({ parts: Array.from({ length: 20 }, () => ({ name: 'P'.repeat(200), steps: Array.from({ length: 9 }, () => S({ words: 'w'.repeat(900), kind: 'nonsense', takes: ['i1', 'i1', 7] })) })) }, one)
  assert.ok(many.doc.parts.length <= 12 && many.doc.parts.flatMap(p => p.steps).length === 60)
  assert.ok(many.doc.parts.every(p => p.name.length <= 60 && p.steps.length && p.steps.every(s => s.words.length <= 300 && s.kind === 'other')))
  assert.equal(many.doc.parts.flatMap(p => p.steps).filter(s => s.takes.length).length, 1)
})
