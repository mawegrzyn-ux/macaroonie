import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanText, recipeOf, prepsUnder, packChanges, writtenOf, ownChanges, itemSeen, suggestItem, itemNotes, lineOnItem, textFlags, keptShelfLife, packedName } from '../recipePacks.js'

const flour = { key: 'f', name: 'Flour', base_unit: 'g', yield_pct: 100, each_weight_g: null }
const egg = { key: 'e', name: 'Egg', base_unit: 'each', yield_pct: 100, each_weight_g: 60 }
const line = (item, qty, unit, base_qty, more = {}) => ({ item, qty, unit, base_qty, yield_pct: null, note: null, ...more })
const recipe = (key, lines, more = {}) => ({ key, name: key, kind: 'dish', category: null, yield_qty: null, yield_unit: null, portions: 1, loss_pct: 0, shelf_life_hours: null, method: null, photo: null, lines, ...more })
const content = (recipes, items = [flour, egg]) => ({ name: 'Core', about: null, recipes, items })

test('text from another group loses what cannot be seen', () => {
  assert.equal(cleanText('Nut\u200b\u202e free\u0007'), 'Nut free')
  assert.equal(cleanText('a\r\nb\tc'), 'a b c')
  assert.equal(cleanText('a\r\nb', { lines: true }), 'a\nb')
  assert.equal(cleanText(' \u2066 '), null)
})

test('a long method is read through at once', () => {
  const t = Date.now()
  for (const s of ['a-', 'no ', '1,1', 'milk ', 'suitable ']) textFlags(content([recipe('x', [line('f', 1, 'g', 1)], { method: s.repeat(20000 / s.length) })]), { suppliers: ['a-a'] })
  assert.ok(Date.now() - t < 400, 'took ' + (Date.now() - t) + ' ms')
})

test('prep recipes under a recipe, deepest first, and no loop hangs', () => {
  const prep = (key, ...subs) => recipe(key, [line('f', 1, 'g', 1), ...subs.map(s => ({ prep: s, qty: 1, unit: 'g', base_qty: null, yield_pct: null, note: null }))], { kind: 'prep' })
  assert.deepEqual(prepsUnder(content([prep('a', 'b'), prep('b', 'c'), prep('c')]), 'a'), ['c', 'b'])
  assert.deepEqual(prepsUnder(content([prep('a', 'b'), prep('b', 'a')]), 'a'), ['b'])
})

test('what the pack changed is said, a renamed item and a resized unit too', () => {
  const was = recipeOf(content([recipe('x', [line('f', 2, 'cup', 240)])]), 'x')
  assert.deepEqual(packChanges(was, was), [])
  const with_ = (r, items) => recipeOf(content([r], items), 'x')
  assert.match(packChanges(was, with_(recipe('x', [line('f', 3, 'cup', 360)])))[0], /Flour: 2 cup to 3 cup/)
  assert.match(packChanges(was, with_(recipe('x', [line('f', 2, 'cup', 300)])))[0], /was 240 g, now 300 g/)
  const renamed = packChanges(was, with_(recipe('x', [line('f', 2, 'cup', 240)]), [{ ...flour, name: 'Rye flour' }, egg]))
  assert.deepEqual(renamed, ['Added 2 cup Rye flour', 'Took out 2 cup Flour'])
  const more = packChanges(was, with_(recipe('x', [line('f', 2, 'cup', 240, { note: 'sifted' })], { method: 'Mix', shelf_life_hours: 24, portions: 2, photo: 'h' })))
  assert.equal(more.length, 5, more.join('; '))
})

test('own changes are against what was written, and a merge is nobody\'s edit', () => {
  const mine = { name: 'X', kind: 'dish', portions: 1, loss_pct: 0, method: 'Mix', lines: [{ item_id: 'old', qty: 2, unit: 'g', yield_pct: null, note: null }] }
  const written = writtenOf(mine)
  const now = { ...mine, lines: [{ ...mine.lines[0], item_id: 'new' }] }
  const names = { items: { new: 'Flour', old: 'Flour' }, recipes: {} }
  assert.deepEqual(ownChanges(written, now, names, id => (id === 'old' ? 'new' : id)), [])
  const pinned = { ...mine, lines: [{ ...mine.lines[0], item_id: 'new', yield_pct: 100 }] }
  assert.deepEqual(ownChanges(written, pinned, names, id => (id === 'old' ? 'new' : id), () => 100), [])
  assert.equal(ownChanges(written, { ...pinned, lines: [{ ...pinned.lines[0], yield_pct: 50 }] }, names, id => (id === 'old' ? 'new' : id), () => 100).length, 1)
  assert.deepEqual(ownChanges(written, { ...now, method: 'Whisk' }, names, () => 'new'), ['The method changed'])
})

test('one item of exactly the name and kind of unit is suggested, never a near one or one of two', () => {
  const own = (id, name, base_unit = 'g') => ({ id, name, base_unit, units: [] })
  assert.equal(suggestItem(flour, [own(1, ' flour '), own(2, 'Rye flour')]).id, 1)
  assert.equal(suggestItem(flour, [own(2, 'Flour (gluten free)')]), null)
  assert.equal(suggestItem(flour, [own(1, 'Flour'), own(2, 'FLOUR')]), null)
  assert.equal(suggestItem(flour, [own(1, 'Flour', 'each')]), null)
  assert.notEqual(itemSeen(flour, own(1, 'Flour')), itemSeen(flour, own(1, 'Flour, plain')))
})

test('a different usable part and weight are pointed out', () => {
  assert.deepEqual(itemNotes(flour, { base_unit: 'g', yield_pct: 80 }), { yields: { pack: 100, mine: 80 }, each: null })
  assert.deepEqual(itemNotes(egg, { base_unit: 'each', yield_pct: 100, each_weight_g: null }).each, { pack: 60, mine: null })
  assert.equal(itemNotes(egg, { base_unit: 'each', yield_pct: 100, each_weight_g: 60 }).each, null)
})

test('an amount is kept, turned into the base unit, or refused', () => {
  const own = (base_unit, units = []) => ({ name: 'Mine', base_unit, units })
  const cup = line('f', 2, 'cup', 240)
  assert.deepEqual(lineOnItem(cup, flour, own('g', [{ name: 'Cup', base_qty: 120 }])), { qty: 2, unit: 'cup', problem: null })
  assert.deepEqual(lineOnItem(cup, flour, own('g', [{ name: 'cup', base_qty: 100 }])), { qty: 240, unit: 'g', problem: null })
  assert.deepEqual(lineOnItem(cup, flour, own('g')), { qty: 240, unit: 'g', problem: null })
  assert.match(lineOnItem(cup, flour, own('ml')).problem, /no size for/)
  assert.deepEqual(lineOnItem(line('f', 0.5, 'kg', 500), flour, own('g')), { qty: 0.5, unit: 'kg', problem: null })
})

test('words that look like a supplier, a price, a claim or a file are pointed at', () => {
  const c = content([recipe('x', [line('f', 1, 'g', 1, { note: 'Booker, £4.20' })], { method: 'See /uploads/abc. Nut free.' })], [{ ...flour, name: 'Gluten-free flour' }])
  const f = textFlags(c, { suppliers: ['Booker'] })
  assert.deepEqual(f.map(x => x.what), ['an allergen or diet claim', 'an allergen or diet claim, a web or file address', 'a supplier\'s name, a price'])
  assert.deepEqual(textFlags(content([recipe('x', [line('f', 1, 'g', 1)], { method: 'Add the nuts and milk.' })])), [])
})

test('shelf life takes the shorter; a name in use gets the pack\'s behind it', () => {
  assert.equal(keptShelfLife(24, 72), 24)
  assert.equal(keptShelfLife(null, 72), 72)
  assert.equal(keptShelfLife(24, null), 24)
  assert.equal(packedName('Curry', 'Core', ['Soup']), 'Curry')
  assert.equal(packedName('Curry', 'Core', ['curry', 'Curry (Core)']), 'Curry (Core 2)')
})
