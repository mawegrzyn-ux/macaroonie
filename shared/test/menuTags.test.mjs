// A published menu read with the tags as they are now (shared/menuTags.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tagsByAnyCode, withCodesNow } from '../menuTags.js'

const tag = (code, more = {}) => ({ id: 'id-' + code, code, kind: 'allergen', standard_key: null, old_codes: [], ...more })

test('a code finds its tag: its own first, then one a tag had before, then a standard allergen\'s key', () => {
  const nuts = tag('n', { standard_key: 'nuts', old_codes: ['nut', 'fish'] }), fish = tag('fish', { standard_key: 'fish' })
  const by = tagsByAnyCode([nuts, fish])
  assert.equal(by.n, nuts)
  assert.equal(by.nut, nuts, 'a code it had before')
  assert.equal(by.nuts, nuts, 'the standard allergen\'s key')
  assert.equal(by.fish, fish, 'a tag\'s own code wins over one another had')
  assert.equal(by.milk, undefined)
  assert.equal(by.__proto__, undefined)
})

test('a dish keeps its allergens and their levels under the codes they have now', () => {
  const by = tagsByAnyCode([tag('n', { old_codes: ['nut'] }), tag('milk'), tag('veg', { kind: 'dietary', old_codes: ['vg'] })])
  const dish = { name: 'Satay', dietary: ['nut', 'milk'], allergen_levels: { nut: 'may_contain', milk: 'removable' } }
  assert.deepEqual(withCodesNow(dish, by), { name: 'Satay', dietary: ['n', 'milk'], allergen_levels: { n: 'may_contain', milk: 'removable' } })
  assert.deepEqual(dish.dietary, ['nut', 'milk'], 'the release itself is not changed')
  // Nothing to change: the very same dish.
  const as = { dietary: ['n', 'gone'], allergen_levels: {} }
  assert.equal(withCodesNow(as, by), as)
  assert.deepEqual(withCodesNow({ dietary: ['gone', 'nut'] }, by).dietary, ['gone', 'n'], 'a code no tag knows stays')
  assert.deepEqual(withCodesNow({}, by), {})
})

test('two codes that are one tag now keep the stronger level; a diet tag has none', () => {
  const by = tagsByAnyCode([tag('nuts', { old_codes: ['n', 'cashew'] }), tag('veg', { kind: 'dietary', old_codes: ['soy'] })])
  const level = (dietary, allergen_levels) => withCodesNow({ dietary, allergen_levels }, by)
  assert.deepEqual(level(['nuts', 'n'], { nuts: 'removable', n: 'may_contain' }), { dietary: ['nuts'], allergen_levels: { nuts: 'may_contain' } })
  assert.deepEqual(level(['n', 'nuts'], { nuts: 'removable' }), { dietary: ['nuts'], allergen_levels: {} }, 'contains is the strongest')
  assert.deepEqual(level(['soy'], { soy: 'may_contain' }), { dietary: ['veg'], allergen_levels: {} })
})
