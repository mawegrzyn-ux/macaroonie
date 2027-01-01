// Food labels (shared/foodLabels.js, inventory.labels): a product's words with
// its allergens picked out, one never left out, one its allergens don't have
// said; ingredients heaviest first, prep recipes opened up, an item once; a
// guest's label printing only when all of it is known and it agrees with the
// live menu; options, another recipe for how it is sold, something that isn't
// food; the use-by never later than the recipe; a kitchen label saying what
// isn't known; the printed lines, bold within a line, and in capitals for a
// hub that knows nothing of bold.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dishLabel, readyLabel, writtenAs, labelTextProblem, labelOps, labelText } from '../foodLabels.js'
import { dishResults } from '../allergenCheck.js'
import { dishMap } from '../costing.js'
import { datesOf, keepFor } from '../foodKeeps.js'
import { toText, wrapSpans } from '../pos/tickets.js'
import { previewHtml } from '../pos/ticketHtml.js'

const V = 'v1', TAKE = 't-take'
const names = { venues: { [V]: 'Soho', v2: 'Leeds' }, streams: {}, types: { [TAKE]: 'Take out' } }
const item = (id, name, base_unit = 'g', extra = {}) => ({ id, name, base_unit, yield_pct: 100, units: [], ...extra })
const quote = (itemId, text, contains = [], may = [], extra = {}) => ({
  id: 'q-' + itemId, item_id: itemId, supplier_name: 'Brakes', product_name: null, pack_name: 'Pack', pack_count: 1, pack_qty: 1000, pack_unit: 'g', pack_base_qty: 1000,
  price: 5, venue_prices: {}, is_active: true, allergens_contains: contains, allergens_may_contain: may, allergens_checked_at: '2026-12-01T00:00:00Z', ingredients_text: text, ...extra,
})
const recipe = (id, name, kind, lines, extra = {}) => ({
  id, name, kind, portions: 1, yield_qty: kind === 'prep' ? 1000 : null, yield_unit: kind === 'prep' ? 'g' : null, loss_pct: 0, status: 'live', source: null, variant_of: null,
  lines: lines.map((l, i) => ({ id: id + i, sort_order: i, yield_pct: null, ...l })), ...extra,
})
const cheese = { group_id: 'g', name: 'Extras', price_mode: 'extra', min_select: 0, max_select: 2, options: [{ option_id: 'o-cheese', label: 'Cheese', price_pence: 80 }] }
const dishRow = (id, name, extra = {}) => ({ id, name, price_pence: 1200, kind: null, tax: null, variants: [], variant_groups: [], dietary: [], allergen_levels: {}, ...extra })
const menu = groups => ({ id: 'm', name: 'Lunch', item_type: null, sections: [{ id: 's', title: 'Mains', items: [dishRow('burger', 'Burger', { variant_groups: groups })] }] })
function world({ groups = [cheese], quotes = {}, itemsOver = {}, recipesOver = {}, links = [] } = {}) {
  const items = new Map(Object.entries({
    bun: item('bun', 'Brioche bun', 'each', { each_weight_g: 60 }), beef: item('beef', 'Beef patty', 'each', { each_weight_g: 120 }), mayo: item('mayo', 'Mayonnaise'),
    ketchup: item('ketchup', 'Ketchup'), cheddar: item('cheddar', 'Cheddar'), box: item('box', 'Burger box', 'each', { not_food: true }), ...itemsOver,
  }))
  const q = {
    bun: quote('bun', 'wheat flour, water, butter, egg, yeast', ['gluten', 'milk', 'eggs']), beef: quote('beef', 'beef, salt'),
    mayo: quote('mayo', 'rapeseed oil, pasteurised egg yolk, mustard.', ['eggs', 'mustard'], ['celery']), ketchup: quote('ketchup', 'tomatoes, sugar, vinegar'),
    cheddar: quote('cheddar', 'cheddar cheese', ['milk']), box: quote('box', null, [], [], { allergens_checked_at: null }), ...quotes,
  }
  const recipes = new Map(Object.entries({
    sauce: recipe('sauce', 'Burger sauce', 'prep', [{ item_id: 'mayo', qty: 800, unit: 'g' }, { item_id: 'ketchup', qty: 200, unit: 'g' }], { shelf_life_hours: 72 }),
    r: recipe('r', 'Burger', 'dish', [{ item_id: 'bun', qty: 1, unit: 'each' }, { item_id: 'beef', qty: 1, unit: 'each' }, { sub_recipe_id: 'sauce', qty: 50, unit: 'g' }, { item_id: 'ketchup', qty: 15, unit: 'g' }, { item_id: 'box', qty: 1, unit: 'each' }], { shelf_life_hours: 48 }),
    plain: recipe('plain', 'Burger to go', 'dish', [{ item_id: 'beef', qty: 1, unit: 'each' }], { shelf_life_hours: 48 }), ...recipesOver,
  }))
  return {
    items, recipes, quotes: new Map(Object.entries(q).map(([k, v]) => [k, v ? [v] : []])), preferred: new Map(), names,
    options: new Map([['o-cheese', { id: 'o-cheese', label: 'Cheese', group_id: 'g', group_name: 'Extras', variation_type: 'addition', price_mode: 'extra', price_pence: 80 }]]),
    rules: [{ id: 'ru', option_id: 'o-cheese', dish_id: null, option_label: null, action: 'add', item_id: 'cheddar', qty: 20, unit: 'g', sub_recipe_id: null, swap_item_id: null, factor: null, recipe_id: null }],
    links: [{ id: 'l1', dish_id: 'burger', recipe_id: 'r', portions: 1, venue_id: null, revenue_stream_id: null, order_type_id: null }, ...links],
    dishes: dishMap([menu(groups)]), venueId: null, basis: 'standard',
  }
}
const MADE = '2026-12-25T12:00:00Z'
const LIVE = { gluten: 'contains', milk: 'contains', eggs: 'contains', mustard: 'contains', celery: 'may_contain' }
const make = (ctx, over = {}) => {
  const dish = ctx.dishes.get('burger')
  return dishLabel({ dish, live_declared: LIVE, scope: { venue_id: V }, results: dishResults(dish, ctx, [V]).results, made_at: MADE, now: MADE, ...over }, ctx)
}
const says = l => l.missing.map(m => m.text).join('\n')
/** A tub of a batch of a prep recipe, its dates by its recipe. */
const batch = (r, ctx, use_by = null, more = {}) => {
  const thing = { kind: 'recipe', id: r.id, name: r.name, shelf_life_hours: r.shelf_life_hours }
  return readyLabel({ thing, state: 'made', started_at: MADE, dates: datesOf({ keep: keepFor(thing, 'made'), started_at: MADE, now: MADE, use_by, name: r.name }), ...more }, V, ctx)
}

test('a product\'s words: allergens picked out, one not named added, one it can\'t have said', () => {
  const said = (t, k) => { const w = writtenAs(t, k); return [labelText('', [w.parts], '').text, w.missing, w.extra] }
  assert.deepEqual(said('Wheat flour, water, butter.', ['gluten', 'milk']), ['WHEAT flour, water, butter (MILK)', [], []])
  assert.deepEqual(said('coconut milk, sugar', ['milk']), ['coconut milk, sugar (MILK)', [], []], 'coconut milk names no milk')
  assert.deepEqual(said('cod', ['fish']), ['cod (FISH)', [], []])
  assert.deepEqual(said('mixed nuts', ['nuts']), ['mixed nuts', ['nuts'], []], 'which nut has to be said')
  assert.deepEqual(said('flour', ['gluten'])[1], ['gluten'])
  assert.deepEqual(said('oyster mushroom, nutmeg, eggplant, buckwheat', []), ['oyster mushroom, nutmeg, eggplant, buckwheat', [], []])
  assert.deepEqual(said('soya lecithin', [])[2], ['soya'])
  assert.deepEqual(said('milk-free spread', [])[2], [])
  assert.match(labelTextProblem('sugar. May contain nuts'), /may contain/)
  assert.match(labelTextProblem('p\u0159\u00edpravek'), /can't print/)
  assert.equal(labelTextProblem('cr\u00e8me fra\u00eeche (\u00a31)'), null)
  assert.equal(labelTextProblem(''), null)
})

test('a guest\'s label: heaviest first, the sauce opened up, ketchup once, the box left out', () => {
  const l = make(world())
  assert.equal(says(l), '')
  assert.equal(l.can_print, true)
  assert.deepEqual(l.ingredients.map(i => [i.item_id, i.grams]), [['beef', 120], ['bun', 60], ['mayo', 40], ['ketchup', 25]])
  assert.deepEqual(l.contains, ['gluten', 'eggs', 'milk', 'mustard'].sort((a, b) => ['celery', 'gluten', 'crustaceans', 'eggs', 'fish', 'lupin', 'milk', 'molluscs', 'mustard'].indexOf(a) - ['celery', 'gluten', 'crustaceans', 'eggs', 'fish', 'lupin', 'milk', 'molluscs', 'mustard'].indexOf(b)))
  assert.deepEqual(l.may_contain, ['celery'])
  assert.equal(l.use_by.toISOString(), '2026-12-27T12:00:00.000Z')
  const text = toText(labelOps(l, { zone: 'Europe/London' }), 42)
  assert.match(text.replace(/\s+/g, ' '), /Ingredients: Beef patty \(beef, salt\), Brioche bun \(WHEAT flour, water, butter, EGG, yeast; contains MILK\), Mayonnaise \(rapeseed oil, pasteurised EGG yolk, MUSTARD\), Ketchup \(tomatoes, sugar, vinegar\)\. May contain: CELERY\./)
  assert.match(text, /USE BY/)
  assert.ok(!/box/i.test(text))
})

test('anything not known stops it, and says where to put it right', () => {
  const stops = (over, re, more) => { const l = make(world(over), more); assert.equal(l.can_print, false, String(re)); assert.match(says(l), re); assert.ok(l.missing.every(m => m.fix)) }
  stops({ quotes: { bun: quote('bun', 'wheat flour', ['gluten'], [], { allergens_checked_at: null }) } }, /Allergens unknown for Brioche bun/)
  stops({ quotes: { bun: null } }, /Brioche bun.*no supplier product/)
  stops({ quotes: { ketchup: quote('ketchup', null) } }, /How Ketchup is written on a label isn't known/)
  stops({ quotes: { bun: quote('bun', 'flour, milk, egg', ['gluten', 'milk', 'eggs']) } }, /don't say which cereal/)
  stops({ quotes: { ketchup: quote('ketchup', 'tomatoes, celery') } }, /name celery, and its allergens don't/)
  stops({ itemsOver: { bun: item('bun', 'Brioche bun', 'each') } }, /What one Brioche bun weighs/)
  stops({ recipesOver: { r: recipe('r', 'Burger', 'dish', [{ item_id: 'beef', qty: 1, unit: 'handful' }]) } }, /Beef patty/)
  stops({ recipesOver: { r: recipe('r', 'Burger', 'dish', [{ item_id: 'beef', qty: 1, unit: 'each' }], { status: 'draft', source: 'reader' }) } }, /draft/)
  stops({ recipesOver: { r: recipe('r', 'Burger', 'dish', []) } }, /has nothing in it/)
  stops({ recipesOver: { r: { ...world().recipes.get('r'), shelf_life_hours: null } } }, /How long Burger keeps/)
  stops({}, /use-by has passed/, { now: '2026-12-28T00:00:00Z' })
  stops({}, /later than its recipe allows/, { use_by: '2026-12-28T12:00:00Z' })
  stops({}, /before it was made/, { use_by: '2026-12-25T11:00:00Z' })
  assert.equal(make(world(), { use_by: '2026-12-26T12:00:00Z' }).can_print, true, 'sooner is fine')
})

test('it never goes against the live menu', () => {
  const l = live => make(world(), { live_declared: live })
  assert.match(says(l(null)), /isn't on a live menu/)
  assert.match(says(l({ ...LIVE, milk: undefined })), /has milk, and the live menu doesn't say so/)
  assert.match(says(l({ ...LIVE, milk: 'may_contain' })), /only says it may/)
  assert.match(says(l({ ...LIVE, celery: undefined })), /may contain celery/)
  assert.match(says(l({ ...LIVE, sesame: 'contains' })), /says it contains sesame, and nothing in its recipe/)
  assert.equal(l({ ...LIVE, milk: 'removable' }).can_print, true)
  const may = l({ ...LIVE, sesame: 'may_contain' })
  assert.equal(may.can_print, true)
  assert.deepEqual(may.may_contain, ['celery', 'sesame'], 'what the menu says it may contain is on the label')
})

test('options: what was picked is in it, a choice that has to be made is asked for, one not picked goes under may contain', () => {
  const noMilk = { bun: quote('bun', 'wheat flour', ['gluten']) }
  const plain = make(world({ quotes: noMilk }))
  assert.equal(says(plain), '')
  assert.ok(!plain.contains.includes('milk'))
  assert.ok(plain.may_contain.includes('milk'), 'the menu says milk because of the cheese: never left off')
  const with_ = make(world({ quotes: noMilk }), { options: [{ option_id: 'o-cheese', qty: 1 }] })
  assert.ok(with_.contains.includes('milk'))
  assert.ok(with_.ingredients.some(i => i.item_id === 'cheddar'))
  assert.match(says(make(world({ groups: [{ ...cheese, min_select: 1 }] }))), /comes with a choice: Extras/)
  const ways = world({ links: [{ id: 'l2', dish_id: 'burger', recipe_id: 'plain', portions: 1, venue_id: null, revenue_stream_id: null, order_type_id: TAKE }] })
  assert.match(says(make(ways)), /another recipe for Take out/)
  assert.equal(make(ways, { scope: { venue_id: V, order_type_id: TAKE } }).recipe.id, 'plain')
  assert.equal(says(make(ways, { scope: { venue_id: V, said: true } })), '')
})

test('a kitchen label prints with something missing, and says so on itself', () => {
  const w = world()
  const l = batch(w.recipes.get('sauce'), w)
  assert.deepEqual([l.contains, l.may_contain, l.allergens_known, l.can_print], [['eggs', 'mustard'], ['celery'], true, true])
  assert.match(toText(labelOps(l), 42), /KITCHEN USE ONLY[\s\S]*Contains: EGGS, MUSTARD[\s\S]*Made /)
  const u = world({ quotes: { ketchup: quote('ketchup', null, [], [], { allergens_checked_at: null }) } })
  const k = batch({ ...u.recipes.get('sauce'), shelf_life_hours: null }, u)
  assert.equal(k.can_print, true); assert.equal(k.allergens_known, false)
  const text = toText(labelOps(k), 42)
  assert.match(text, /ALLERGENS NOT ALL KNOWN/); assert.match(text, /Known so far: EGGS, MUSTARD/); assert.match(text, /USE BY ____/)
  assert.ok(!/^Contains/m.test(text))
  const none = batch(recipe('x', 'Nothing', 'prep', []), { ...w, recipes: new Map(w.recipes).set('x', recipe('x', 'Nothing', 'prep', [])) })
  assert.equal(none.allergens_known, false)
  assert.equal(batch(w.recipes.get('sauce'), w, '2026-12-30T00:00:00Z').can_print, false)
})

test('a tub\'s label again says what it held when it was logged, whatever its recipe or supplier is now', () => {
  const w = world()
  const was = { contains: ['eggs', 'mustard'], may_contain: ['celery'], allergens_known: true, what: 'this Burger sauce' }
  const noMayo = world({ recipesOver: { sauce: recipe('sauce', 'Burger sauce', 'prep', [{ item_id: 'ketchup', qty: 1, unit: 'kg' }], { shelf_life_hours: 72 }) } })
  const plain = batch(noMayo.recipes.get('sauce'), noMayo)
  assert.deepEqual([plain.contains, plain.may_contain, plain.allergens_known], [[], [], true]); assert.match(toText(labelOps(plain), 42).replace(/\s+/g, ' '), /none of the 14 allergens, by its recipe/)
  const again = batch(noMayo.recipes.get('sauce'), noMayo, null, { was })
  assert.deepEqual([again.contains, again.may_contain, again.allergens_known], [['eggs', 'mustard'], ['celery'], true], 'the egg is still in the tub')
  const more = batch(w.recipes.get('sauce'), w, null, { was: { contains: ['milk'], may_contain: ['eggs'], allergens_known: true, what: 'this Burger sauce' } })
  assert.deepEqual([more.contains, more.may_contain], [['eggs', 'milk', 'mustard'], ['celery']], 'and what is found out since is said too, once')
  const unsure = batch(w.recipes.get('sauce'), w, null, { was: { ...was, allergens_known: false } })
  assert.equal(unsure.allergens_known, false); assert.match(says(unsure), /allergens of this Burger sauce weren't all known/)
  const gone = { ...w, recipes: new Map() }
  const old = batch(w.recipes.get('sauce'), gone, null, { was })
  assert.deepEqual([old.contains, old.allergens_known], [['eggs', 'mustard'], true], 'its recipe is gone, the tub is not')
  assert.equal(batch(w.recipes.get('sauce'), gone).allergens_known, false)
})

test('the bold words stay bold wherever the line breaks', () => {
  const { text, spans } = labelText('Ingredients: ', [[{ text: 'water, ', key: null }, { text: 'milk powder', key: 'milk' }], [{ text: 'salt', key: null }]])
  const lines = wrapSpans(text, 24, spans)
  assert.deepEqual(lines.map(l => l.map(p => p.text).join('')), ['Ingredients: water, MILK', 'POWDER, salt.'])
  assert.deepEqual(lines.flat().filter(p => p.bold).map(p => p.text), ['MILK', 'POWDER'])
  assert.match(previewHtml([{ t: 'text', text, spans }], 24), /<b>MILK<\/b>/)
  assert.deepEqual(wrapSpans('plain text', 40), [[{ text: 'plain text', bold: false }]])
  assert.equal(labelOps(make(world()), { copies: 3 }).filter(o => o.t === 'cut').length, 3)
})

// ── What the review of 25 Dec 2026 found: each printed as complete before ──

test('another product delivered in place of the usual one stops it, unless the two are the same', () => {
  const sub = (contains, text) => { const w = world(); w.substitutes = new Map([['bun|' + V, [{ known: true, quote: { ...quote('bun', text, contains), id: 'q-sub' }, day: '2026-12-24' }]]]); return make(w) }
  const l = sub(['gluten'], 'wheat flour, water')
  assert.equal(l.can_print, false)
  assert.match(says(l), /Another product came in place of the usual Brioche bun/)
  assert.equal(sub(['gluten', 'milk', 'eggs'], 'wheat flour,  water, butter, egg, yeast').can_print, true)
})

test('an item marked not food whose product has allergens stops it', () => {
  const l = make(world({ itemsOver: { bun: item('bun', 'Brioche bun', 'each', { each_weight_g: 60, not_food: true }) } }))
  assert.equal(l.can_print, false)
  assert.match(says(l), /marked as not food, and its product has allergens/)
})

test('a picked option nobody has said the meaning of, or whose swap finds nothing, stops it', () => {
  const pick = { options: [{ option_id: 'o-cheese', qty: 1 }] }
  const with_ = rule => { const w = world(); w.rules = rule ? [{ ...w.rules[0], ...rule }] : []; w.options.get('o-cheese').variation_type = 'modification'; w.options.get('o-cheese').price_pence = 0; return make(w, pick) }
  assert.match(says(with_(null)), /What Cheese changes isn't said/)
  assert.match(says(with_({ action: 'swap', item_id: 'mayo', swap_item_id: 'cheddar', qty: null, unit: null })), /isn't a line of its recipe/, 'the mayonnaise is inside the sauce')
  assert.equal(says(with_({ action: 'none', item_id: null, qty: null, unit: null })), '')
  const w = world(); w.options.get('o-cheese').child_group_id = 'g2'
  assert.match(says(make(w, pick)), /asks for another choice/)
})

test('two picks that change the same ingredient stop it, whichever came first', () => {
  for (const first of ['swap', 'remove']) {
    const g = { ...cheese, options: [{ option_id: 'o-a', label: 'A', price_pence: 0 }, { option_id: 'o-b', label: 'B', price_pence: 0 }] }
    const w = world({ groups: [g] })
    for (const id of ['o-a', 'o-b']) w.options.set(id, { id, label: id === 'o-a' ? 'A' : 'B', group_id: 'g', group_name: 'Extras', variation_type: 'modification', price_mode: 'extra', price_pence: 0 })
    const rule = (option_id, action) => ({ ...w.rules[0], id: option_id, option_id, action, item_id: 'ketchup', swap_item_id: action === 'swap' ? 'cheddar' : null, qty: null, unit: null })
    w.rules = [rule('o-a', first), rule('o-b', first === 'swap' ? 'remove' : 'swap')]
    assert.match(says(make(w, { options: [{ option_id: 'o-a' }, { option_id: 'o-b' }] })), /A and B both change the Ketchup/)
    assert.ok(!/both change/.test(says(make(w, { options: [{ option_id: 'o-a' }] }))))
  }
})

test('any draft stops a guest\'s label, and an empty recipe inside is never none of the 14', () => {
  const base = world().recipes.get('r')
  assert.match(says(make(world({ recipesOver: { r: { ...base, status: 'draft' } } }))), /Burger is still a draft/)
  const w = world({ recipesOver: { paste: recipe('paste', 'Chilli paste', 'prep', []), dip: recipe('dip', 'Dip', 'prep', [{ item_id: 'ketchup', qty: 100, unit: 'g' }, { sub_recipe_id: 'paste', qty: 1, unit: 'each' }], { shelf_life_hours: 24 }) } })
  const l = batch(w.recipes.get('dip'), w)
  assert.equal(l.allergens_known, false)
  assert.ok(!/none of the 14/.test(toText(labelOps(l), 42)))
})

test('words that give an allergen away without a tick are said, and look-alikes left alone', () => {
  const extra = (t, k = []) => writtenAs(t, k).extra
  assert.deepEqual(extra('mixed nuts, shellfish, gluten'), ['gluten', 'crustaceans', 'nuts'])
  assert.deepEqual(extra('wholewheat flour, buttermilk, crabmeat'), ['gluten', 'crustaceans', 'milk'])
  assert.deepEqual(extra('butter, whey powder, semolina, tahini, anchovies'), ['gluten', 'fish', 'milk', 'sesame'])
  assert.deepEqual(extra('hazelnut milk chocolate', ['nuts']), ['milk'])
  assert.deepEqual(extra('shellfish stock', ['molluscs']), [])
  assert.deepEqual(extra('cocoa butter, butter beans, coconut cream, cream of tartar, pine nuts, nutmeg, coconut milk, codium'), [])
  assert.deepEqual(extra('gluten-free breadcrumbs, vegan mayonnaise, egg-free mayonnaise, plant-based cheese, dairy free cheese, vegan mozzarella, coconut milk yoghurt, sunflower butter, rice cream'), [])
  assert.deepEqual(extra('malt vinegar, celery extract'), ['celery', 'gluten'])
  assert.deepEqual(writtenAs('wholewheat flour', ['gluten']).missing, [])
  assert.equal(labelTextProblem('wheat flour,\nwater,\u202fsalt'), null, 'copied from a pack over several lines')
})

test('an allergen of the group\'s own is printed as the menu says it, and a kitchen label takes a use-by typed in', () => {
  const l = make(world(), { also: [{ label: 'Kiwi', level: 'contains' }] })
  assert.equal(l.can_print, true)
  assert.match(toText(labelOps(l), 42), /Also contains: KIWI\./)
  const w = world()
  const k = batch({ ...w.recipes.get('sauce'), shelf_life_hours: null }, w, '2026-12-26T12:00:00Z')
  assert.equal(k.can_print, true)
  assert.match(toText(labelOps(k), 42), /USE BY Sat 26 Dec 2026/)
})
