// Pepper changes a recipe and sets a draft live (1 Jan 2027, no migration;
// docs/claude/outstanding/pepper.md 860). A recipe is saved whole, so what matters here is that
// nothing else moves, that a card is held to the recipe it showed, and that Undo puts all of it
// back. No model: the tools run as a chat runs them.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
let ids, app, owner, cheddar, gherkin, beef, bun, sauce, burger
const tool = name => audienceTools('staff').find(t => t.name === name)
const ctxOf = (sub = A.owner) => makeContext({
  app, channel: 'staff_chat', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + sub },
  principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
})
const run = (name, input = {}, sub) => tool(name).run(ctxOf(sub), parseInput(tool(name), input))
const card = (name, input = {}, sub) => tool(name).describe(ctxOf(sub), parseInput(tool(name), input))
const undo = (name, out) => tool(name).inverse(ctxOf(), out._undo)
const read = id => ok(owner.get('/api/recipes/' + id))
const kept = r => ({ ...r, updated_at: null, lines: r.lines.map(l => [l.name, l.qty, l.unit, l.yield_pct, l.note]) })
const plain = r => { const { name, kind, category, code, status, portions, yield_qty, yield_unit, loss_pct, method, photo_url, shelf_life_hours, notes, lines } = kept(r); return { name, kind, category, code, status, portions, yield_qty, yield_unit, loss_pct, method, photo_url, shelf_life_hours, notes, lines } }

before(async () => {
  ids = await resetAndSeed()
  app = await getApp()
  owner = as(A.owner, ids.a)
  const item = (name, base_unit) => ok(owner.post('/api/inventory/items', { name, base_unit }))
  cheddar = await item('Cheddar', 'g'); gherkin = await item('Gherkin', 'g'); beef = await item('Beef patty', 'each'); bun = await item('Brioche bun', 'each')
  sauce = await ok(owner.post('/api/recipes', { name: 'Burger sauce', kind: 'prep', status: 'live', yield_qty: 500, yield_unit: 'g', lines: [{ item_id: gherkin.id, qty: 100, unit: 'g' }] }))
  const sup = await ok(owner.post('/api/suppliers', { name: 'Brakes', send_method: 'print' }))
  for (const [i, pack_unit, price] of [[cheddar, 'kg', 10], [beef, 'each', 1], [gherkin, 'kg', 5]]) await ok(owner.post(`/api/inventory/items/${i.id}/quotes`, { supplier_id: sup.id, pack_name: 'Pack', pack_qty: 1, pack_unit, price }))
  burger = await ok(owner.post('/api/recipes', { name: 'Burger', kind: 'dish', status: 'live', category: 'Mains', code: 'B1', portions: 1, method: 'Grill it.', notes: 'House burger', shelf_life_hours: 4,
    lines: [{ item_id: beef.id, qty: 1, unit: 'each' }, { item_id: cheddar.id, qty: 30, unit: 'g', note: 'sliced' }, { item_id: gherkin.id, qty: 10, unit: 'g', yield_pct: 90 }] }))
})
after(closeApp)

test('an amount changed, one taken out, one added: the before and after, nothing else moved, Undo', async () => {
  const was = plain(await read(burger.id))
  const input = { recipe: 'burger', ingredients: [{ do: 'change', ingredient: 'cheddar', qty: 40 }, { do: 'take_out', ingredient: 'gherkin' }, { do: 'add', ingredient: 'burger sauce', qty: 15, unit: 'g' }, { do: 'add', ingredient: 'Brioche bun', qty: 1, unit: 'each' }] }
  const c = await card('change_recipe', input)
  assert.equal(c.title, 'Change Burger?')
  assert.deepEqual(c.before.slice(1, 5), ['30 g Cheddar, sliced', '10 g Gherkin, 90% usable', 'no Burger sauce', 'no Brioche bun'])
  assert.deepEqual(c.after.slice(1, 5), ['40 g Cheddar, sliced', 'Gherkin taken out', '15 g Burger sauce (prep recipe)', '1 each Brioche bun'])
  const out = await run('change_recipe', { ...input, ...c.pin })
  const now = plain(await read(burger.id))
  assert.deepEqual(now.lines, [['Beef patty', 1, 'each', null, null], ['Cheddar', 40, 'g', null, 'sliced'], ['Burger sauce', 15, 'g', null, null], ['Brioche bun', 1, 'each', null, null]])
  assert.deepEqual({ ...now, lines: 0 }, { ...was, lines: 0 }, 'every other field is as it was')
  assert.equal((await undo('change_recipe', out)).message, 'Burger is as it was before.')
  assert.deepEqual(plain(await read(burger.id)), was)
})

test('a card is held to the recipe it showed, and so is Undo', async () => {
  const input = { recipe: 'burger', ingredients: [{ do: 'change', ingredient: 'cheddar', qty: 50 }] }
  const c = await card('change_recipe', input)
  // 20 g more cheddar at 10 a kilo is 20p on the portion.
  const cost = v => Number(/£(\d+\.\d+)/.exec(v[0])[1])
  assert.match(c.before[0], /^Cost: £/); assert.equal(Math.round((cost(c.after) - cost(c.before)) * 100), 20)
  const out = await run('change_recipe', { recipe: 'burger', portions: 2, category: null, method: 'Grill it, then rest it.' })
  assert.deepEqual(out.now, ['Makes 2 portions', 'Category: none', 'Method: Grill it, then rest it.'])
  await assert.rejects(run('change_recipe', { ...input, ...c.pin }), /changed since/)
  await run('change_recipe', { recipe: 'burger', name: 'Cheeseburger' })
  await assert.rejects(undo('change_recipe', out), /changed again since/)
  await run('change_recipe', { recipe: 'cheeseburger', name: 'Burger', portions: 1, category: 'Mains', method: 'Grill it.' })
})

test('what can\'t be done is said: an unknown ingredient, one in twice, the wrong kind of amount, nothing to change, a loop', async () => {
  const no = (input, why) => assert.rejects(card('change_recipe', input), why)
  await no({ recipe: 'burger', ingredients: [{ do: 'add', ingredient: 'Unicorn', qty: 1 }] }, /no item or prep recipe called Unicorn/)
  await no({ recipe: 'burger', ingredients: [{ do: 'add', ingredient: 'Cheddar', qty: 1, unit: 'g' }] }, /in the recipe already/)
  await no({ recipe: 'burger', ingredients: [{ do: 'add', ingredient: 'Brioche bun' }] }, /How much/)
  await no({ recipe: 'burger', ingredients: [{ do: 'take_out', ingredient: 'bacon' }] }, /ingredient of Burger/)
  await no({ recipe: 'burger', makes_qty: 2, makes_unit: 'kg' }, /is a dish/)
  await no({ recipe: 'burger sauce', portions: 2 }, /is a prep recipe/)
  await no({ recipe: 'burger', loss_pct: 10 }, /only a prep recipe has a cooking loss/)
  await no({ recipe: 'burger', ingredients: [{ do: 'change', ingredient: 'cheddar', qty: 30 }], portions: 1 }, /nothing to change/)
  await no({ recipe: 'burger sauce', ingredients: [{ do: 'add', ingredient: 'Burger sauce', qty: 5, unit: 'g' }] }, /itself|inside/)
  await assert.rejects(card('change_recipe', { recipe: 'burger', portions: 3 }, A.viewer))
  // The same item twice, as the page allows: each goes by its amount and note.
  const pickle = await ok(owner.post('/api/recipes', { name: 'Pickle', kind: 'dish', status: 'live', lines: [{ item_id: gherkin.id, qty: 50, unit: 'g', note: 'chopped' }, { item_id: gherkin.id, qty: 5, unit: 'g', note: 'to top' }] }))
  await no({ recipe: 'pickle', ingredients: [{ do: 'take_out', ingredient: 'gherkin' }] }, /is in Pickle twice: 50 g Gherkin, chopped; 5 g Gherkin, to top\. Which one/)
  // Never a longer name in its place.
  const relish = await ok(owner.post('/api/inventory/items', { name: 'Gherkin relish', base_unit: 'g', code: 'GR1' }))
  await run('change_recipe', { recipe: 'pickle', ingredients: [{ do: 'add', ingredient: 'GR1', qty: 30, unit: 'g' }] })
  await no({ recipe: 'pickle', ingredients: [{ do: 'take_out', ingredient: 'Gherkin' }] }, /is in Pickle twice/)
  const one = await card('change_recipe', { recipe: 'pickle', ingredients: [{ do: 'take_out', ingredient: 'gherkin, to top' }, { do: 'take_out', ingredient: 'gherkin relish' }] })
  assert.deepEqual(one.after.slice(-2), ['5 g Gherkin, to top taken out; still in it: 50 g Gherkin, chopped', 'Gherkin relish taken out'])
  await run('change_recipe', { recipe: 'pickle', ingredients: [{ do: 'take_out', ingredient: 'gherkin relish' }] }); assert.ok(relish.id)
  await run('change_recipe', { recipe: 'pickle', ingredients: [{ do: 'change', ingredient: '5 g Gherkin, to top', qty: 8 }] })
  assert.deepEqual((await read(pickle.id)).lines.map(l => l.qty), [50, 8])
  // A prep recipe says how many recipes change with it.
  await run('change_recipe', { recipe: 'burger', ingredients: [{ do: 'add', ingredient: 'burger sauce', qty: 15, unit: 'g' }] })
  const c = await card('change_recipe', { recipe: 'burger sauce', makes_qty: 1, makes_unit: 'kg', loss_pct: 5, keeps_hours: 72 })
  assert.match(c.lines[0], /used inside 1 recipe/); assert.deepEqual(c.after.slice(1, 4), ['Makes 1 kg', 'Lost in cooking: 5%', 'Keeps for: 72 hours'])
})

test('a draft set live: the whole recipe on the card, what wasn\'t matched named; back to draft keeps it', async () => {
  await run('make_recipe', { name: 'Garlic butter', kind: 'prep', makes_qty: 300, makes_unit: 'g', method: 'Beat together.', lines: [{ ingredient: 'Cheddar', qty: 250, unit: 'g' }, { ingredient: 'Wild garlic', qty: 50, unit: 'g' }] })
  const c = await card('set_recipe_live', { recipe: 'garlic butter' })
  assert.equal(c.title, 'Is Garlic butter right? Set it live?')
  assert.ok(c.lines.includes('250 g Cheddar') && c.lines.includes('Method: Beat together.') && c.lines.some(l => /^Nobody has checked it yet/.test(l)), c.lines.join(' | '))
  assert.match(c.warnings[0], /^1 line read but not matched to anything, so not in it: 50 g Wild garlic/)
  // A sign-off: with no card (a connected AI app calls run() alone) nothing goes live, and such an app isn't offered it.
  await assert.rejects(run('set_recipe_live', { recipe: 'garlic butter' }), /on a card first/); assert.equal(tool('set_recipe_live').chatOnly, true)
  const out = await run('set_recipe_live', { ...c.pin })
  assert.equal(out.status, 'live')
  const id = (await ok(owner.get('/api/recipes?q=garlic'))).recipes[0].id
  assert.equal((await read(id)).status, 'live'); assert.equal((await read(id)).method, 'Beat together.')
  await assert.rejects(card('set_recipe_live', { recipe: 'garlic butter' }), /live already/)
  assert.ok((await card('set_recipe_live', { recipe: 'garlic butter', live: false })).lines.some(l => /^It counts as not checked again: the dishes that use it show as partly costed/.test(l)))
  await run('set_recipe_live', { recipe: 'garlic butter', live: false })
  const back = await read(id)
  assert.deepEqual([back.status, back.lines.length], ['draft', 1])
})

test('a long method: the card shows where it differs and how long each is, and one cut short is pointed out', async () => {
  const long = Array.from({ length: 60 }, (_, i) => 'Step ' + (i + 1) + ': stir it well and keep it moving.').join('\n') + '\nCore must reach 75 C.'
  await run('change_recipe', { recipe: 'burger', method: long })
  assert.equal((await run('recipe', { recipe: 'burger' })).method, long, 'read whole, so it can be sent back whole')
  const c = await card('change_recipe', { recipe: 'burger', method: long.replace('75 C', '70 C') })
  const [b, a] = [c.before.at(-1), c.after.at(-1)]
  assert.match(b, /^Method \([\d,]+ characters\): \.\.\..*Core must reach 75 C\.$/); assert.match(a, /Core must reach 70 C\.$/); assert.equal(c.warnings, undefined)
  const cut = await card('change_recipe', { recipe: 'burger', method: long.slice(0, 1200) })
  assert.match(cut.warnings[0], /^The new method is much shorter: 1,200 characters where there were /)
  assert.match((await run('change_recipe', { recipe: 'burger', method: 'Grill it.' })).to_look_at[0], /much shorter/, 'said without a card too')
})

test('an item and a prep recipe of one name: asked which, never told there is none', async () => {
  const item = await ok(owner.post('/api/inventory/items', { name: 'House relish', base_unit: 'g' }))
  await ok(owner.post('/api/recipes', { name: 'House Relish', kind: 'prep', status: 'live', yield_qty: 100, yield_unit: 'g', lines: [{ item_id: gherkin.id, qty: 100, unit: 'g' }] }))
  const add = { do: 'add', ingredient: 'house relish', qty: 10, unit: 'g' }
  await assert.rejects(card('change_recipe', { recipe: 'pickle', ingredients: [add] }), /more than one house relish: an inventory item.* and a prep recipe\. Which one/)
  const c = await card('change_recipe', { recipe: 'pickle', ingredients: [{ ...add, is: 'prep recipe' }] })
  assert.match(c.after.at(-1), /^10 g House Relish \(prep recipe\)$/); assert.ok(item.id)
  // Asked for as a prep recipe, a bought-in item of that name isn't put in instead.
  await assert.rejects(card('change_recipe', { recipe: 'pickle', ingredients: [{ ...add, ingredient: 'Cheddar', is: 'prep recipe' }] }), /There is no prep recipe called Cheddar/)
})
