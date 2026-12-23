import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recipesAt, versionChanges, changeSplit, asRecipe } from '../recipeHistory.js'

const cur = (id, extra = {}) => ({ id, name: 'R ' + id, kind: 'dish', portions: 1, loss_pct: 0, status: 'live', is_active: true, method: 'today', created_at: '2026-01-01T00:00:00Z', lines: [], ...extra })
const ver = (recipe_id, valid_from, content, seeded = false) => ({ recipe_id, valid_from, content, seeded })
const line = (item_id, qty, unit = 'g', extra = {}) => ({ sort_order: 0, item_id, sub_recipe_id: null, qty, unit, yield_pct: null, ...extra })

test('recipesAt takes the latest version at the moment, keeping today\'s other fields', () => {
  const current = new Map([['a', cur('a', { lines: [line('i1', 150)] })]])
  const versions = [
    ver('a', '2026-03-01T10:00:00Z', { kind: 'dish', portions: 1, loss_pct: 0, status: 'live', is_active: true, lines: [line('i1', 100)] }),
    ver('a', '2026-04-01T10:00:00Z', { kind: 'dish', portions: 2, loss_pct: 0, status: 'live', is_active: true, lines: [line('i1', 150)] }),
  ]
  const { recipes, unknown, added } = recipesAt(current, versions, '2026-03-15T00:00:00Z')
  assert.equal(recipes.get('a').lines[0].qty, 100)
  assert.equal(recipes.get('a').portions, 1)
  assert.equal(recipes.get('a').method, 'today')
  assert.equal(recipes.get('a').lines[0].recipe_id, 'a')
  assert.deepEqual(unknown, [])
  assert.deepEqual(added, [])
  // At the second version's own moment: it counts, unless strict.
  assert.equal(recipesAt(current, versions, '2026-04-01T10:00:00Z').recipes.get('a').portions, 2)
  assert.equal(recipesAt(current, versions, '2026-04-01T10:00:00Z', { strict: true }).recipes.get('a').portions, 1)
})

test('a recipe made later is left out; one older than its first (seeded) version is unknown', () => {
  const current = new Map([
    ['new', cur('new', { created_at: '2026-05-01T00:00:00Z' })],
    ['old', cur('old', { created_at: '2026-01-01T00:00:00Z' })],
  ])
  const versions = [
    ver('new', '2026-05-01T00:00:00Z', { lines: [] }),
    ver('old', '2026-04-01T00:00:00Z', { portions: 3, lines: [line('i1', 5)] }, true),
  ]
  const { recipes, unknown, added } = recipesAt(current, versions, '2026-03-01T00:00:00Z')
  assert.deepEqual(added, ['new'])
  assert.deepEqual(unknown, ['old'])
  assert.equal(recipes.get('old').portions, 3)
  assert.equal(recipes.has('new'), false)
  const first = recipesAt(current, versions, '2026-03-01T00:00:00Z', { later: 'first' })
  assert.deepEqual(first.added, ['new'])
  assert.equal(first.recipes.has('new'), true)
})

test('asRecipe reads numbers and nulls the note', () => {
  const r = asRecipe(cur('a'), { lines: [{ id: 'l', item_id: 'i', qty: '2.5', unit: 'kg', yield_pct: '80' }] })
  assert.equal(r.lines[0].qty, 2.5)
  assert.equal(r.lines[0].yield_pct, 80)
  assert.equal(r.lines[0].note, null)
  assert.equal(r.lines[0].sub_recipe_id, null)
})

test('versionChanges says lines added, taken out and changed, and fields', () => {
  const names = { items: new Map([['i1', 'Cheddar'], ['i2', 'Bun'], ['i3', 'Lettuce']]), recipes: { s1: 'Burger sauce' } }
  const before = { kind: 'dish', portions: 1, loss_pct: 0, status: 'live', is_active: true, lines: [line('i1', 30), line('i2', 1, 'each'), line('i3', 10, 'g', { yield_pct: 90 })] }
  const after = { kind: 'dish', portions: 2, loss_pct: 0, status: 'live', is_active: true, lines: [line('i1', 40), line('i3', 10, 'g', { yield_pct: 80 }), { id: 'x', item_id: null, sub_recipe_id: 's1', qty: 20, unit: 'g' }] }
  const texts = versionChanges(before, after, names).map(c => c.text)
  assert.ok(texts.includes('Portions 1 to 2'), texts.join(' | '))
  assert.ok(texts.includes('Cheddar: 30 g to 40 g'))
  assert.ok(texts.includes('Lettuce: yield 90% to 80%'))
  assert.ok(texts.includes('Added 20 g Burger sauce'))
  assert.ok(texts.includes('Took out 1 each Bun'))
  assert.equal(versionChanges(before, before, names).length, 0)
  assert.deepEqual(versionChanges(null, after).map(c => c.kind), ['new'])
})

test('changeSplit adds up to the change', () => {
  assert.deepEqual(changeSplit(1, 1.2, 1.5), { change: 0.5, from_recipes: 0.2, from_prices: 0.3 })
  assert.deepEqual(changeSplit(null, 1.2, 1.5), { change: null, from_recipes: null, from_prices: 0.3 })
})
