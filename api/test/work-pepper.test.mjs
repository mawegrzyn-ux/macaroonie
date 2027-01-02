// Pepper and How we work (api/src/ai/tools/work.js) through the chat, against
// a stand-in Claude: the steps read by name and number, written whole as a
// draft, changed one at a time, undone, deleted with a typed word, the
// stations, and the refusals. Never an id in what the model is given.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'
import { burger, lettuce, mayo, stations as NAMES, withIds } from '../../shared/test/data/lantern-street.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const { audienceTools } = await import('../src/ai/tools/index.js')

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/
const COOK = 'a-work-cook'
let ids, owner, cook
const sid = {}, key = {}, rid = {}
const text = s => [{ type: 'text', text: s }]

async function call(who, tool, input, attachments = []) {
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_w' + Math.random().toString(36).slice(2, 10), name: tool, input }] }),
    () => ({ stop_reason: 'end_turn', content: text('Done.') }),
  )
  const r = await ok(who.post('/api/ai/chat', { message: 'go', attachments }))
  const card = r.items.filter(i => i.type === 'action' && i.status === 'pending').at(-1)
  const sent = claude.requests.at(-1).body.messages.flatMap(m => (Array.isArray(m.content) ? m.content : [])).filter(b => b.type === 'tool_result').at(-1)
  const result = sent?.content?.[0]?.text ?? ''
  assert.doesNotMatch(result, UUID, tool + ' gives no id')
  return { card, result, error: !!sent?.is_error }
}
const read = async (name) => JSON.parse((await call(owner, 'process_steps', { name })).result)
const confirm = (id, body = {}) => ok(owner.post(`/api/ai/actions/${id}/confirm`, body))
const undo = id => owner.post(`/api/ai/actions/${id}/undo`, {})
const steps = async name => (await ok(owner.get('/api/work/recipes/' + rid[name]))).work
const wordsOf = work => work.doc.parts.map(p => p.steps.map(s => s.words))

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  await ok(owner.patch('/api/ai/settings', { staff_enabled: true }))
  const role = await ok(owner.post('/api/access/roles', { key: 'workcook', label: 'Cook', permissions: { recipes: 'view', ai_assistant: 'view' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, ${COOK + '@test.local'}, 'operator', ${COOK}, ${role.id})`
  cook = as(COOK, ids.a)
  for (const name of ['Fish fillet', 'Burger bun', 'Mayonnaise', 'Lemon', 'Iceberg lettuce']) key[name] = 'i:' + (await ok(owner.post('/api/inventory/items', { name, base_unit: 'each' }))).id
  for (const d of [mayo, lettuce, burger]) {
    const r = await ok(owner.post('/api/recipes', {
      name: d.name, kind: d.kind, status: 'live', method: d === burger ? 'Fry the fish 5 minutes. Toast the bun. Build it.' : null, ...(d.kind === 'prep' ? { yield_qty: 1, yield_unit: 'l' } : { portions: 1 }),
      lines: d.takes.map(x => (key[x][0] === 'i' ? { item_id: key[x].slice(2), qty: 1, unit: 'each' } : { sub_recipe_id: key[x].slice(2), qty: 20, unit: 'ml' })),
    }))
    rid[d.name] = r.id
    if (d.kind === 'prep') key[d.name] = 'r:' + r.id
  }
})
test.after(async () => { await claude.close(); await closeApp() })

test('the tools: their classes, and nobody with View gets a change', async () => {
  const tools = Object.fromEntries(audienceTools('staff').filter(t => t.section === 'work').map(t => [t.name, t]))
  assert.deepEqual(Object.fromEntries(Object.values(tools).map(t => [t.name, t.class])), {
    find_processes: 'read', process_steps: 'read', write_process: 'reversible', change_process: 'reversible', change_stations: 'reversible', station_page: 'read', change_station_page: 'reversible', delete_process: 'destructive',
  })
  const no = await call(cook, 'write_process', { name: burger.name, parts: [{ steps: [{ what: 'Fry' }] }] })
  assert.equal(no.card, undefined)
  assert.match(no.result, /recipes/i)
  assert.match((await call(cook, 'find_processes', {})).result, /Crispy fish burger/)
})

test('stations first: added in one go from names, and undone', async () => {
  const empty = await read(burger.name)
  assert.match(empty.note, /name those first/)
  const { card } = await call(owner, 'change_stations', { add: NAMES.map(({ name, type }) => ({ name, type })) })
  assert.equal(card.lines.length, NAMES.length)
  await confirm(card.id)
  const list = await ok(owner.get('/api/work/stations'))
  assert.deepEqual(list.stations.map(s => s.name), NAMES.map(s => s.name))
  for (const s of list.stations) sid[s.name] = s.id
  // Renamed, turned round and one taken away, then undone: the same stations as before.
  const more = await call(owner, 'change_stations', { change: [{ station: 'Cold', name: 'Salad', colour: 'teal' }], remove: ['Receiving'], order: ['Pass', 'Build'] })
  assert.deepEqual(more.card.lines.slice(0, 2), ['Cold: is called Salad, is teal', 'Receiving goes'])
  await confirm(more.card.id)
  const now = (await ok(owner.get('/api/work/stations'))).stations.map(s => s.name)
  assert.deepEqual(now, ['Pass', 'Build', ...NAMES.map(s => s.name).filter(n => !['Pass', 'Build', 'Receiving'].includes(n)).map(n => (n === 'Cold' ? 'Salad' : n))])
  await ok(undo(more.card.id))
  const back = (await ok(owner.get('/api/work/stations'))).stations
  assert.deepEqual(back.map(s => s.name), NAMES.map(s => s.name))
  assert.deepEqual(back.filter(s => s.name !== 'Receiving').map(s => s.id), back.filter(s => s.name !== 'Receiving').map(s => sid[s.name]))
  for (const s of back) sid[s.name] = s.id
})

test('write_process: the card shows every step, what has no time and what is left out; a draft; undone', async () => {
  const input = {
    name: 'crispy fish', parts: [
      { name: 'The fish', steps: [{ what: 'Fish into the basket', station: 'Fry', kind: 'take_out', hands: '0:10', goes_in: ['fish'] }, { what: 'Fry the fillet', station: 'fry', kind: 'cook', hands: '0', waiting: '5 min' }, { what: 'Drain', station: 'Fry', hands: '20 sec' }] },
      { name: 'The bun', at_the_same_time: true, steps: [{ what: 'Toast, cut side down', station: 'Build', kind: 'cook', hands: '0', goes_in: ['Burger bun'] }] },
      { name: 'Together', steps: [{ what: 'Sauce, leaf, fish, lid', station: 'Build', kind: 'assemble', goes_in: ['lemon mayo'] }] },
    ],
  }
  const { card } = await call(owner, 'write_process', input)
  assert.equal(card.title, 'Write the steps of Crispy fish burger?')
  assert.deepEqual(card.lines, [
    'The fish:', '1. Fry: Fish into the basket (10 sec hands; goes in: Fish fillet)', '2. Fry: Fry the fillet (5 min waiting)', '3. Fry: Drain (20 sec hands, waiting not known)',
    'The bun, at the same time as The fish:', '4. Build: Toast, cut side down (waiting not known; goes in: Burger bun)', 'Together:', '5. Build: Sauce, leaf, fish, lid (hands not known; goes in: Lemon mayo)',
    'From start to ready: at least 5 min 30 sec. Somebody\'s hands: at least 30 sec.', 'It is a draft until someone checks it on How we work.',
  ])
  assert.deepEqual(card.warnings, ['In no step yet: Shredded lettuce.', 'Nobody has said how long 3 steps take: it will show as not known.'])
  assert.equal(await steps(burger.name), null, 'nothing is saved before Confirm')
  await confirm(card.id)
  const work = await steps(burger.name)
  assert.equal(work.status, 'draft')
  assert.deepEqual(work.doc.parts.map(p => p.together), [false, true, false])
  // Toasting takes time nobody gave; building waits for nothing; of the draining nobody said what it is, so nobody knows.
  assert.deepEqual([work.doc.parts[1].steps[0].wait_secs, work.doc.parts[2].steps[0].hands_secs, work.doc.parts[2].steps[0].wait_secs, work.doc.parts[0].steps[2].wait_secs], [null, null, 0, null])
  assert.deepEqual(work.doc.parts[0].steps[0].takes, [key['Fish fillet']])
  await ok(undo(card.id))
  assert.equal(await steps(burger.name), null, 'there were none before')
})

test('a name that is no station, no ingredient or no time is said, and nothing is made', async () => {
  const one = s => ({ name: burger.name, parts: [{ steps: [{ what: 'Fry', ...s }] }] })
  for (const [s, says] of [[{ station: 'Oven' }, /No station called .*Oven.*Fry/s], [{ goes_in: ['Caviar'] }, /No ingredient of Crispy fish burger called .*Caviar/s], [{ hands: 'a while' }, /isn't a time/]]) {
    const r = await call(owner, 'write_process', one(s))
    assert.ok(r.error && !r.card, JSON.stringify(s))
    assert.match(r.result, says)
  }
})

test('change_process: by number as they were shown, with the totals before and after', async () => {
  const path = '/api/work/recipes/' + rid[burger.name]
  await ok(owner.put(path, { doc: withIds(burger.doc, sid, key), status: 'live', version: null }))
  const shown = await read(burger.name)
  assert.deepEqual(shown.parts.flatMap(p => p.steps.map(s => s.step)), [1, 2, 3, 4, 5, 6])
  assert.deepEqual([shown.status, shown.from_start_to_ready, shown.parts[1].at_the_same_time_as], ['checked', '6 min 15 sec', 'The fish'])
  const { card } = await call(owner, 'change_process', { name: burger.name, changes: [
    { do: 'change_step', step: 2, waiting: '6 min', what: 'Fry until golden' },
    { do: 'remove_step', step: 3 },
    { do: 'add_step', after: 5, what: 'Wrap it', station: 'Build', kind: 'pass', hands: '0:15' },
    { do: 'move_step', step: 4, after: 1 },
  ] })
  assert.deepEqual(card.lines, [
    'Step 2 (Fry the fillet): now says "Fry until golden"; waiting 6 min, was 5 min', 'Step 3 (Drain) goes', 'New step after step 5: Build: Wrap it (15 sec hands)',
    'Step 4 (Toast, cut side down) moves after step 1', 'From start to ready: 8 min 10 sec, was 6 min 15 sec', 'Somebody\'s hands: 1 min 10 sec, was 1 min 15 sec',
  ])
  // The bun's part has no step left, so it goes back to a draft, and the card says so.
  assert.match(card.warnings[0], /goes back to a draft .* The bun has no steps/)
  await confirm(card.id)
  const work = await steps(burger.name)
  assert.equal(work.status, 'draft')
  assert.deepEqual(wordsOf(work), [['Fish into the basket', 'Toast, cut side down', 'Fry until golden'], [], ['Sauce, leaf, fish, lid', 'Wrap it', 'Check with the ticket']])
  await ok(undo(card.id))
  const back = await steps(burger.name)
  assert.deepEqual([back.status, wordsOf(back)], ['live', burger.doc.parts.map(p => p.steps.map(s => s.words))])
})

test('change_process: every line of the card says what Confirm does', async () => {
  const lines = async changes => { const r = await call(owner, 'change_process', { name: burger.name, changes }); return r.card ? r.card.lines : r.result }
  // Two put after the same step stay in the order they were said.
  const wrap = await call(owner, 'change_process', { name: burger.name, changes: [
    { do: 'add_step', after: 5, what: 'Wrap it', kind: 'assemble', hands: '0:10' }, { do: 'add_step', after: 5, what: 'Put it in a bag', kind: 'assemble', hands: '0:10' },
    { do: 'add_step', after: 0, what: 'Wash your hands', kind: 'clean', hands: '0:20' }, { do: 'add_step', after: 0, what: 'Gloves on', kind: 'clean', hands: '0:10' },
    { do: 'move_step', step: 6, after: 1 }, { do: 'move_step', step: 4, after: 1 },
  ] })
  await confirm(wrap.card.id)
  assert.deepEqual(wordsOf(await steps(burger.name)), [
    ['Wash your hands', 'Gloves on', 'Fish into the basket', 'Check with the ticket', 'Toast, cut side down', 'Fry the fillet', 'Drain'], [], ['Sauce, leaf, fish, lid', 'Wrap it', 'Put it in a bag'],
  ])
  await ok(undo(wrap.card.id))
  // Where it goes names the part.
  assert.match((await lines([{ do: 'add_step', part: 1, what: 'Salt it', kind: 'other' }]))[0], /^New step at the end of The fish: no station: Salt it/)
  assert.match((await lines([{ do: 'add_step', part: 3, after: 0, what: 'Lay out the box', kind: 'other' }]))[0], /^New step at the start of Together: /)
  assert.equal((await lines([{ do: 'move_step', step: 1, part: 3, after: 0 }]))[0], 'Step 1 (Fish into the basket) moves to the start of Together')
  // What goes in, and the kind of work, with what they were.
  assert.equal((await lines([{ do: 'change_step', step: 1, kind: 'wash', goes_in: ['Burger bun'] }]))[0], 'Step 1 (Fish into the basket): kind of work Wash, was Take out; goes in: Burger bun, was Fish fillet')
  // A part taken out says every step that goes with it, one moved there included; nothing is put into it afterwards.
  assert.equal((await lines([{ do: 'move_step', step: 1, part: 2 }, { do: 'remove_part', part: 2 }]))[1], 'The bun goes, with its 2 steps: Toast, cut side down; Fish into the basket')
  assert.match(await lines([{ do: 'remove_part', part: 2 }, { do: 'add_step', part: 2, after: 0, what: 'Toast it', kind: 'cook' }]), /taken out by another/)
  assert.deepEqual((await lines([{ do: 'change_part', part: 3, name: 'Build it', at_the_same_time: true }, { do: 'add_part', name: 'The tray', at_the_same_time: true }])).slice(0, 2), [
    'Together: is called Build it from now on, and is made at the same time as The bun', 'New part: The tray, at the same time as Build it'])
  for (const changes of [[{ do: 'move_step', step: 1, after: 3 }, { do: 'move_step', step: 1, after: 5 }], [{ do: 'change_step', step: 2, kind: 'cook' }]]) assert.equal(typeof await lines(changes), 'string')
  // A detail a change has no place for is refused by name, never dropped.
  assert.match(await lines([{ do: 'move_step', step: 1, after: 3, station: 'Build' }]), /move_step has no place for station, so nothing was done\. It takes: step, after, part/)
  assert.match(await lines([{ do: 'remove_part', part: 2, name: 'The bun' }]), /remove_part has no place for name/)
  assert.match(await lines([{ do: 'add_step', after: 5, part: 1, what: 'Wrap it', kind: 'assemble' }]), /Step 5 isn't in part 1/)
  assert.equal((await lines([{ do: 'add_step', after: 5, part: 3, what: 'Wrap it', kind: 'assemble' }]))[0], 'New step after step 5: no station: Wrap it (hands not known)')
  // A whole part moves too.
  const parts = await call(owner, 'change_process', { name: burger.name, changes: [{ do: 'move_part', part: 3, after_part: 1 }] })
  assert.equal(parts.card.lines[0], 'Together moves after The fish')
  await confirm(parts.card.id)
  assert.deepEqual((await steps(burger.name)).doc.parts.map(p => p.name), ['The fish', 'Together', 'The bun'])
  await ok(undo(parts.card.id))
  assert.equal((await lines([{ do: 'move_part', part: 2, after_part: 0 }]))[0], 'The bun moves to the top')
  // Put behind each other, they don't go round for ever.
  assert.equal((await lines([{ do: 'move_step', step: 3, after: 5 }, { do: 'move_step', step: 5, after: 3 }, { do: 'add_step', after: 5, what: 'Wipe', kind: 'clean', hands: '0:05' }])).length, 5)
})

test('a checked process stays checked when nothing is missing, and is marked so only when it may be', async () => {
  const a = await call(owner, 'change_process', { name: burger.name, changes: [{ do: 'change_step', step: 2, waiting: '5:30' }] })
  await confirm(a.card.id)
  assert.equal((await steps(burger.name)).status, 'live')
  const b = await call(owner, 'change_process', { name: burger.name, checked: false })
  assert.deepEqual(b.card.lines, ['Back to a draft'])
  await confirm(b.card.id)
  const broken = await call(owner, 'change_process', { name: burger.name, checked: true, changes: [{ do: 'add_part', name: 'Extra' }] })
  assert.ok(broken.error)
  assert.match(broken.result, /Extra has no steps/)
  const c = await call(owner, 'change_process', { name: burger.name, checked: true })
  await confirm(c.card.id)
  assert.equal((await steps(burger.name)).status, 'live')
  for (const changes of [[{ do: 'change_step', step: 9, hands: '1' }], [{ do: 'remove_step' }], [{ do: 'remove_step', step: 1 }, { do: 'change_step', step: 1, hands: '1' }], []]) assert.ok((await call(owner, 'change_process', { name: burger.name, changes })).error, JSON.stringify(changes))
})

test('a card made before someone else\'s save changes nothing, and neither does its Undo after one', async () => {
  const path = '/api/work/recipes/' + rid[burger.name]
  const { card } = await call(owner, 'change_process', { name: burger.name, changes: [{ do: 'change_step', step: 1, hands: '0:30' }] })
  const now = await steps(burger.name)
  const other = structuredClone(now.doc)
  other.parts[0].name = 'The cod'
  const saved = (await ok(owner.put(path, { doc: other, status: 'live', version: now.version }))).work
  const r = await confirm(card.id)
  assert.match(JSON.stringify(r.items.filter(i => i.type === 'action').at(-1)), /changed since this card was made/)
  assert.equal((await steps(burger.name)).version, saved.version)
  const next = await call(owner, 'change_process', { name: burger.name, changes: [{ do: 'change_step', step: 1, hands: '0:30' }] })
  await confirm(next.card.id)
  const after = await steps(burger.name)
  await ok(owner.put(path, { doc: { ...after.doc, parts: after.doc.parts.map((p, i) => (i ? p : { ...p, name: 'The fish' })) }, status: 'live', version: after.version }))
  const kept = await steps(burger.name)
  await undo(next.card.id)
  assert.equal((await steps(burger.name)).version, kept.version, 'the later save stays')
})

test('Confirm saves the station and the ingredient the card showed, never one named since', async () => {
  const own = await call(owner, 'write_process', { name: 'Set up the line', new_process: true, parts: [{ steps: [{ what: 'Lay out the lettuce', station: 'col', kind: 'other', goes_in: ['iceberg'] }] }] })
  assert.match(own.card.lines[0], /^1\. Cold: .*goes in: Iceberg lettuce\)/)
  const change = await call(owner, 'change_process', { name: burger.name, changes: [{ do: 'change_step', step: 1, station: 'col' }] })
  const list = await ok(owner.get('/api/work/stations')), bare = list.stations.map(({ id, name, type, colour }) => ({ id, name, type, colour }))
  const more = await ok(owner.put('/api/work/stations', { version: list.version, stations: [...bare, { name: 'Col', type: 'store', colour: 'blue' }] }))
  for (const { card } of [own, change]) assert.match(JSON.stringify((await confirm(card.id)).items.filter(i => i.type === 'action').at(-1)), /changed since this card was made/)
  assert.ok(!(await ok(owner.get('/api/work'))).works.some(w => w.name === 'Set up the line'))
  await ok(owner.put('/api/work/stations', { version: more.version, stations: more.stations.filter(s => s.name !== 'Col').map(({ id, name, type, colour }) => ({ id, name, type, colour })) }))
})

test('Undo works also when something the old steps took has been deleted since', async () => {
  const sauce = await ok(owner.post('/api/recipes', { name: 'Old sauce', kind: 'prep', status: 'live', yield_qty: 1, yield_unit: 'l', lines: [{ item_id: key.Lemon.slice(2), qty: 1, unit: 'each' }] }))
  const made = await ok(owner.post('/api/work/own', { name: 'Sauce the line', status: 'draft', doc: { parts: [{ id: 'p1', name: '', together: false, steps: [{ id: 's1', kind: 'other', station_id: sid.Build, words: 'Fill the bottles', hands_secs: 60, wait_secs: 0, takes: ['r:' + sauce.id], picture: null }] }] } }))
  await ok(owner.delete('/api/recipes/' + sauce.id))
  const { card } = await call(owner, 'change_process', { name: 'Sauce the line', changes: [{ do: 'change_step', step: 1, hands: '2 min' }] })
  await confirm(card.id)
  await ok(undo(card.id))
  const back = (await ok(owner.get('/api/work/own/' + made.work.id))).work.doc.parts[0].steps[0]
  assert.deepEqual([back.hands_secs, back.takes], [60, []])
  await ok(owner.delete('/api/work/own/' + made.work.id))
})

test('a process of the group\'s own: written, renamed, deleted with a typed word', async () => {
  const no = await call(owner, 'write_process', { name: 'Close the bar', parts: [{ steps: [{ what: 'Lock up' }] }] })
  assert.match(no.result, /No recipe or process called .*Close the bar/s)
  const made = await call(owner, 'write_process', { name: 'Close the bar', new_process: true, parts: [{ steps: [{ what: 'Cover the lemons', station: 'Fridge', goes_in: ['lemon'] }, { what: 'Wipe down' }] }] })
  assert.match(made.card.warnings.join(' '), /1 step with no station/)
  assert.match(made.card.lines[0], /goes in: Lemon\)/, 'which one was meant is on the card')
  await confirm(made.card.id)
  const list = (await ok(owner.get('/api/work'))).works
  const row = list.find(w => w.name === 'Close the bar')
  assert.deepEqual([row.kind, row.status, row.steps], ['own', 'draft', 2])
  const again = await call(owner, 'change_process', { name: 'Close the bar', rename: 'Close the bar at night' })
  await confirm(again.card.id)
  assert.match((await call(owner, 'change_process', { name: burger.name, rename: 'Cod burger' })).result, /is a recipe/)
  const gone = await call(owner, 'delete_process', { name: 'Close the bar at night' })
  assert.equal(gone.card.class, 'destructive')
  await owner.post(`/api/ai/actions/${gone.card.id}/confirm`, {})
  assert.ok((await ok(owner.get('/api/work'))).works.some(w => w.name === 'Close the bar at night'), 'not without the word')
  await confirm(gone.card.id, { word: gone.card.confirm_word })
  assert.ok(!(await ok(owner.get('/api/work'))).works.some(w => w.name === 'Close the bar at night'))
})

test('a variation follows its head recipe until it is given steps of its own', async () => {
  await ok(owner.post(`/api/recipes/${rid[burger.name]}/copy`, { name: 'Fish burger to go', variant: true }))
  assert.match((await read('Fish burger to go')).status, /follows the steps of Crispy fish burger/)
  const live = await steps(burger.name)
  const draft = (await ok(owner.put('/api/work/recipes/' + rid[burger.name], { doc: live.doc, status: 'draft', version: live.version }))).work
  assert.match((await read('Fish burger to go')).status, /which it varies\. They are a draft, not checked yet$/)
  await ok(owner.put('/api/work/recipes/' + rid[burger.name], { doc: live.doc, status: live.status, version: draft.version }))
  assert.match((await call(owner, 'change_process', { name: 'Fish burger to go', changes: [{ do: 'remove_step', step: 1 }] })).result, /follows the steps of Crispy fish burger/)
  const own = await call(owner, 'write_process', { name: 'Fish burger to go', parts: [{ steps: [{ what: 'Box it', station: 'Build', kind: 'assemble' }] }] })
  assert.match(own.card.warnings[0], /^It follows the steps of Crispy fish burger now\. After this it has its own/)
})

test('a recipe named after a process of the group\'s own: each can still be asked for', async () => {
  const doc = { parts: [{ id: 'p1', name: '', together: false, steps: [{ id: 's1', kind: 'other', station_id: sid.Build, words: 'Wipe it', hands_secs: 60, wait_secs: 0, takes: [], picture: null }] }] }
  const made = await ok(owner.post('/api/work/own', { name: 'Tartare', status: 'draft', doc }))
  const sauce = await ok(owner.post('/api/recipes', { name: 'Tartare', kind: 'prep', status: 'live', yield_qty: 1, yield_unit: 'l', lines: [{ item_id: key.Lemon.slice(2), qty: 1, unit: 'each' }] }))
  assert.deepEqual(JSON.parse((await call(owner, 'find_processes', { words: 'tartare' })).result).processes.map(p => p.name), ['Tartare', 'Tartare (process of your own)'])
  assert.equal((await read('Tartare')).what, 'prep recipe')
  assert.equal((await read('Tartare (process of your own)')).what, 'process of your own')
  await ok(owner.delete('/api/work/own/' + made.work.id)); await ok(owner.delete('/api/recipes/' + sauce.id))
})

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex')
const media = name => sql`SELECT url, scope FROM media_items WHERE tenant_id = ${ids.a} AND filename = ${name}`

test('a picture sent in the chat goes on a step, into Media only on Confirm, and comes off again', async () => {
  const [{ id: file }] = await sql`INSERT INTO ai_attachments (tenant_id, user_sub, kind, media_type, filename, bytes, data) VALUES (${ids.a}, ${A.owner}, 'image', 'image/png', 'fillet.png', ${PNG.length}, ${PNG}) RETURNING id`
  await ok(owner.put('/api/work/recipes/' + rid[mayo.name], { doc: withIds(mayo.doc, sid, key), status: 'draft', version: null }))
  const { card } = await call(owner, 'change_process', { name: mayo.name, changes: [{ do: 'change_step', step: 1, picture: { attached: 'fillet' } }, { do: 'add_step', after: 1, what: 'Taste it', kind: 'other', picture: { attached: 'fillet.png' } }] }, [file])
  assert.match(card.lines[0], /^Step 1 \(.+\): picture: fillet\.png$/)
  assert.match(card.lines[1], /picture: fillet\.png\)$/)
  assert.equal((await media('fillet.png')).length, 0)
  await confirm(card.id)
  const [item, twice] = await media('fillet.png')
  assert.deepEqual([item.scope, twice], ['recipes', undefined])
  const now = (await steps(mayo.name)).doc.parts[0].steps
  assert.deepEqual([now[0].picture, now[1].words, now[1].picture, now[2].picture], [item.url, 'Taste it', item.url, null])
  assert.equal((await read(mayo.name)).parts[0].steps[0].has_a_picture, true)
  // Written anew: the card says that the picture goes with the old steps.
  const anew = await call(owner, 'write_process', { name: mayo.name, parts: [{ steps: [{ what: 'Whisk', kind: 'mix' }] }] })
  assert.ok(anew.card.warnings.some(w => /^The 1 picture on the steps there now goes/.test(w)), anew.card.warnings.join(' | '))
  const off = await call(owner, 'change_process', { name: mayo.name, changes: [{ do: 'change_step', step: 1, picture: { remove: true } }] })
  assert.match(off.card.lines[0], /its picture goes$/)
  await confirm(off.card.id)
  assert.equal((await steps(mayo.name)).doc.parts[0].steps[0].picture, null)
  assert.match((await call(owner, 'change_process', { name: mayo.name, changes: [{ do: 'change_step', step: 1, picture: { remove: true } }] })).result, /no picture to take off/)
  assert.match((await call(owner, 'change_process', { name: mayo.name, changes: [{ do: 'change_step', step: 1, picture: { media: 'nothing like it' } }] })).result, /Media library picture/)
  // One in Media by its name, and undone.
  const named = await call(owner, 'change_process', { name: mayo.name, changes: [{ do: 'change_step', step: 1, picture: { media: 'fillet.png' } }] })
  await confirm(named.card.id)
  assert.equal((await steps(mayo.name)).doc.parts[0].steps[0].picture, item.url)
  await ok(undo(named.card.id))
  assert.equal((await steps(mayo.name)).doc.parts[0].steps[0].picture, null)
  await ok(owner.delete('/api/work/recipes/' + rid[mayo.name]))
})

test('a station\'s page: read by a cook, changed by name, undone, and it goes and comes back with its station', async () => {
  const page = async name => { const s = (await ok(owner.get('/api/work/stations'))).stations.find(x => x.name === name); return s && ok(owner.get('/api/work/stations/' + s.id)) }
  const input = { station: 'fry', about: 'Everything that is fried', kit: [{ name: 'Blue tongs', note: 'fish only' }, { name: 'Timer' }], always: ['Drain before you salt'], never: ['Leave hot oil alone'] }
  assert.equal((await call(cook, 'change_station_page', input)).card, undefined)
  const { card } = await call(owner, 'change_station_page', input)
  assert.deepEqual(card.lines, ['What it is for: Everything that is fried', 'Its kit, new: Blue tongs: fish only; Timer', 'Always, new: Drain before you salt', 'Never, new: Leave hot oil alone'])
  await confirm(card.id)
  const seen = JSON.parse((await call(cook, 'station_page', { station: 'Fry' })).result)
  assert.deepEqual([seen.what_it_is_for, seen.kit, seen.never], ['Everything that is fried', ['Blue tongs: fish only', 'Timer'], ['Leave hot oil alone']])
  assert.ok(seen.done_here.some(w => w.name === burger.name && /^steps? \d/.test(w.at)))
  // Only what was said changes; the same again is refused; the order counts.
  assert.match((await call(owner, 'change_station_page', input)).result, /already/)
  const mixed = await call(owner, 'change_station_page', { station: 'Fry', kit: [{ name: 'Timer' }, { name: 'Salt' }, { name: 'Blue tongs', note: 'fish only' }] })
  assert.deepEqual(mixed.card.lines, ['Its kit, new: Salt', 'Its kit, in this order: Timer; Salt; Blue tongs: fish only'])
  const turned = await call(owner, 'change_station_page', { station: 'Fry', kit: [{ name: 'Timer' }, { name: 'Blue tongs', note: 'fish only' }] })
  assert.deepEqual(turned.card.lines, ['Its kit, in this order: Timer; Blue tongs: fish only'])
  await confirm(turned.card.id)
  const now = await page('Fry')
  assert.deepEqual([now.page.about, now.page.kit.map(k => k.name), now.page.always], [input.about, ['Timer', 'Blue tongs'], input.always])
  // Changed by someone else between the card and Confirm: refused, and so is an Undo after it.
  const late = await call(owner, 'change_station_page', { station: 'Fry', about: 'Fried things' })
  await ok(owner.put('/api/work/stations/' + now.station.id, { ...now.page, never: [], version: now.version }))
  await confirm(late.card.id)
  assert.deepEqual([(await page('Fry')).page.about, (await page('Fry')).page.never], [input.about, []])
  // A station nobody uses goes with its page, and Undo brings both back.
  await ok(owner.put('/api/work/stations/' + (await page('Receiving')).station.id, { about: 'The back door', picture: null, kit: [], always: ['Look at the dates'], never: [], version: (await page('Receiving')).version }))
  // Renamed on its way out: its page is found by the station, not by a name.
  const gone = await call(owner, 'change_stations', { change: [{ station: 'Receiving', name: 'Back door' }], remove: ['Back door'] })
  assert.deepEqual(gone.card.lines, ['Receiving: is called Back door', 'Back door goes, with what its own page says'])
  await confirm(gone.card.id)
  assert.equal(await page('Receiving'), undefined)
  await ok(undo(gone.card.id))
  const back = await page('Receiving')
  assert.deepEqual([back.page.about, back.page.always], ['The back door', ['Look at the dates']])
  sid.Receiving = back.station.id
  // Its page first written after the card was made: Confirm takes nothing nobody was told of.
  await ok(owner.put('/api/work/stations/' + back.station.id, { ...back.page, about: '', always: [], version: back.version }))
  const blind = await call(owner, 'change_stations', { remove: ['Receiving'] })
  assert.deepEqual(blind.card.lines, ['Receiving goes'])
  const bare = await page('Receiving')
  await ok(owner.put('/api/work/stations/' + back.station.id, { ...bare.page, about: 'Written meanwhile', version: bare.version }))
  await confirm(blind.card.id)
  assert.equal((await page('Receiving')).page.about, 'Written meanwhile')
})

test('two photos of one name in one chat are two pictures, and an Undo does without one that has left Media', async () => {
  const PNG2 = Buffer.concat([PNG, Buffer.from([0])])
  const attach = async data => (await sql`INSERT INTO ai_attachments (tenant_id, user_sub, kind, media_type, filename, bytes, data) VALUES (${ids.a}, ${A.owner}, 'image', 'image/png', 'image.png', ${data.length}, ${data}) RETURNING id`)[0].id
  await ok(owner.put('/api/work/recipes/' + rid[mayo.name], { doc: withIds(mayo.doc, sid, key), status: 'draft', version: null }))
  const put = (step, picture, files) => call(owner, 'change_process', { name: mayo.name, changes: [{ do: 'change_step', step, picture }] }, files)
  const files = [await attach(PNG), await attach(PNG2)]
  const both = await call(owner, 'change_process', { name: mayo.name, changes: [{ do: 'change_step', step: 1, picture: { attached: 'image.png' } }, { do: 'change_step', step: 2, picture: { attached: 'image 2.png' } }] }, files)
  await confirm(both.card.id)
  const now = (await steps(mayo.name)).doc.parts[0].steps.map(s => s.picture)
  assert.ok(now[0] && now[1] && now[0] !== now[1])
  assert.match((await put(1, { media: 'fillet.png' })).result, /has that picture already/)
  const off = await put(1, { remove: true })
  await confirm(off.card.id)
  await sql`DELETE FROM media_items WHERE tenant_id = ${ids.a} AND url = ${now[0]}`
  const r = await ok(undo(off.card.id)), said = r.items.find(i => i.type === 'action' && i.id === off.card.id)
  assert.equal(said.status, 'undone', JSON.stringify(said))
  assert.deepEqual((await steps(mayo.name)).doc.parts[0].steps.slice(0, 2).map(s => s.picture), [null, now[1]])
  await ok(owner.delete('/api/work/recipes/' + rid[mayo.name]))
})

test('find_processes: what has no steps, what goes through a station', async () => {
  const none = JSON.parse((await call(owner, 'find_processes', { only: 'without_steps' })).result)
  assert.equal(none.draft_many_at_once, '/how-we-work?tab=draft')
  assert.equal(JSON.parse((await call(cook, 'find_processes', {})).result).draft_many_at_once, undefined, 'not for someone who can\'t use it')
  assert.deepEqual(none.processes.map(p => p.name), [mayo.name, lettuce.name])
  const fry = JSON.parse((await call(owner, 'find_processes', { station: 'Fry' })).result)
  assert.deepEqual(fry.processes.map(p => p.name), [burger.name, 'Fish burger to go'])
})
