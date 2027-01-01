// shared/foodLabels.js
//
// Food labels (inventory.labels; docs/INVENTORY.md 8.3). Plain ESM, no
// database: api/src/routes/foodLabels.js loads the rows, and the preview is
// drawn from the very lines that print.
//
// Two kinds, and they are not the same promise:
//   a guest's label   a dish packed before anyone orders it: its name, its
//                     ingredients heaviest first with the allergens in bold
//                     capitals, what it may contain, and a use-by. It prints only
//                     when everything on it is known and it agrees with what the
//                     dish says on the live menu. Anything missing is said, with
//                     where to put it right, and nothing prints.
//   a kitchen label   a tray, tub or box of a prep batch, or of something thawed,
//                     opened, cut, portioned, delivered or put out: its name, what was
//                     done and when, when it is ready, its use-by (the dates are
//                     shared/foodKeeps.js's datesOf()) and its allergens. It says
//                     "Kitchen use only", and when an ingredient's allergens aren't
//                     known it says that too, in place of a list that would look
//                     complete. It is one container's (work_ready), and its label
//                     again is read from that row (was).
//
// What is in the food and its allergens are madeOf()'s (shared/allergenCheck.js:
// the cost engine's walk and the allergen check's own roll-up): never another
// one. How a product is written in the list is kept on the product
// (inv_quotes.ingredients_text): never made up from its name.
//
//   dishLabel({ dish, live_declared, options, scope, results, made_at, use_by }, ctx)   (now: a test's clock)
//        -> { kind, title, ingredients, contains, may_contain, made_at, use_by, missing: [{ text, fix }], can_print }
//   readyLabel({ thing, state, started_at, dates, holds, top_up, was }, venueId, ctx)   thing: { kind: 'item' | 'recipe', id, name }
//                                was: { contains, may_contain, allergens_known } as they were when it was logged
//   writtenAs(text, keys)        a product's words with its allergens picked out: { parts, missing, extra }
//   labelTextProblem(text)       why words can't be kept for a label, or null
//   labelOps(label, { zone, copies })   the lines a printer prints (shared/pos/tickets.js's operations)

import { STANDARD_ALLERGENS } from './menuTags.js'
import { ALLERGEN_LABELS, itemHolds, madeOf, productsIn } from './allergenCheck.js'
import { itemChoices } from './orderPricing.js'
import { ruleFor, ruleText, scopeText } from './costing.js'
import { STATES, TOP_UPS } from './foodKeeps.js'

export const LABEL_TEXT_MAX = 2000
export const LABEL_COPIES_MAX = 30
const KEYS = STANDARD_ALLERGENS.map(a => a.key)
const get = (coll, id) => (coll == null || id == null ? undefined : coll instanceof Map ? coll.get(id) : coll[id])

// The words that name each allergen outright. A word that only suggests one ("cheese", "cod") isn't here:
// the allergen's own name is then added after the product, so it is always on the label by name.
const PLANT = '(?<!(?:coconut|almond|oat|soya|soy|rice|cashew|hazelnut|pea|nut)[ -])'
const MILK = '(?:' + PLANT + 'milk\\w*|milk(?= chocolate)|buttermilk)'
const WORDS = {
  celery: ['celery', 'celeriac'],
  gluten: ['(?:whole-?)?wheat\\w*', 'rye', 'barley', 'oats?', 'oatmeal', 'spelt', 'kamut'],
  crustaceans: ['crustaceans?', 'prawns?', 'shrimps?', 'crabs?', 'crabmeat', 'lobsters?', 'crayfish', 'langoustines?', 'krill'],
  eggs: ['eggs?'],
  fish: ['fish'],
  lupin: ['lupin'],
  milk: [MILK],
  molluscs: ['molluscs?', 'mussels?', 'oysters?(?! mushroom)', 'squid', 'octopus', 'clams?', 'scallops?', 'whelks?', 'cockles?', 'cuttlefish'],
  mustard: ['mustard'],
  nuts: ['almonds?', 'hazelnuts?', 'walnuts?', 'cashews?', 'pecans?', 'brazil nuts?', 'pistachios?', 'macadamias?'],
  peanuts: ['peanuts?', 'groundnuts?'],
  sesame: ['sesame'],
  soya: ['soya', 'soy', 'soybeans?', 'soyabeans?'],
  sulphites: ['sulphites?', 'sulfites?', 'sulphur dioxide', 'sulfur dioxide', 'metabisulphites?', 'metabisulfites?'],
}
const FINDERS = KEYS.map(key => ({ key, re: new RegExp('\\b(?:' + WORDS[key].join('|') + ')\\b(?![ -]free\\b)', 'gi') }))
// Words that give an allergen away without naming it. They never count as naming one: they only say that a
// product's words and its allergens don't agree, when it is ticked as having none of them.
const FREE = '(?<!(?:vegan|plant[- ]based|(?:dairy|egg|milk|gluten|fish)[- ]free)[ -])'
const VEGAN = FREE + '(?<!(?:coconut|coconut milk|cocoa|peanut|nut|almond|cashew|shea|soya|soy|oat|rice|sunflower|plant|apple)[ -])'
const HINTS = {
  gluten: ['gluten', 'semolina', 'durum', 'couscous', 'bulgh?ur', 'malt', 'malted', 'breadcrumbs?'],
  crustaceans: ['shellfish', 'scampi'],
  eggs: ['albumen', 'mayonnaise', 'meringue'],
  fish: ['anchov(?:y|ies)', 'cod', 'haddock', 'salmon', 'tuna', 'mackerel', 'sardines?', 'pollock', 'hake', 'trout'],
  milk: [VEGAN + 'butter(?! beans?)', VEGAN + 'cheese', VEGAN + 'cream(?! of tartar)', VEGAN + 'yogh?urt', 'whey', 'casein\\w*', 'lactose', 'ghee', 'mozzarella', 'cheddar', 'parmesan'],
  nuts: ['(?<!(?:pine|tiger|coco|kola)[ -]?)nuts?', 'marzipan', 'praline', 'frangipane'],
  sesame: ['tahini'],
  soya: ['tofu', 'edamame', 'miso', 'tempeh'],
}
const HINTED = Object.entries(HINTS).map(([key, words]) => ({ key, re: new RegExp(FREE + '\\b(?:' + words.join('|') + ')\\b(?![ -]free\\b)', 'i') }))
// "Gluten" and "nuts" don't tell a guest which cereal or which nut: the product's words have to.
const WHICH = { gluten: 'which cereal (wheat, rye, barley or oats)', nuts: 'which nut' }

// What a receipt printer can print: code page 1252 (hub/src/escpos.js encode()).
const PRINTABLE = /^[\x20-\x7e\u00a0-\u00ff\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178]*$/
const cantPrint = text => [...String(text ?? '')].find(c => !PRINTABLE.test(c)) || null

/** Words as a label has them: a line break copied from a pack, or any odd space, is one space. */
export const labelWords = text => String(text ?? '').replace(/\s+/g, ' ').trim()

/** Why a product's words can't be kept for a label, or null (empty: not known, which is fine to save). */
export function labelTextProblem(text) {
  const t = labelWords(text)
  if (!t) return null
  if (t.length > LABEL_TEXT_MAX) return 'That is too long for a label: ' + LABEL_TEXT_MAX + ' characters at most'
  const c = cantPrint(t)
  if (c) return 'A receipt printer can\'t print "' + c + '": write it another way'
  if (/\bmay contain\b/i.test(t)) return 'Leave out "may contain": tick what it may contain in the list of allergens, and the label says it'
  return null
}

/**
 * A product's words with its allergens picked out. -> { parts: [{ text, key }]
 * (key: the allergen it names, null for the rest), missing: [key] (gluten or
 * nuts, with no cereal or nut named), extra: [key] (named or given away, and
 * not among the product's allergens) }. name: the item's, put before a product
 * made of several things, which go in brackets after it: "Brioche bun (WHEAT
 * flour, water, yeast; contains MILK)". An allergen it contains whose name isn't in the
 * words is added in brackets, so none is ever left out of the list.
 */
export function writtenAs(text, contains = [], name = null) {
  const t = labelWords(text).replace(/[.;,\s]+$/, '')
  const hits = []
  for (const { key, re } of FINDERS) {
    for (const m of t.matchAll(re)) hits.push({ at: m.index, end: m.index + m[0].length, key })
  }
  hits.sort((a, b) => a.at - b.at || b.end - a.end)
  const has = new Set(contains)
  const named = new Set(hits.map(h => h.key))
  const parts = []
  let at = 0
  for (const h of hits) {
    if (h.at < at || !has.has(h.key)) continue
    if (h.at > at) parts.push({ text: t.slice(at, h.at), key: null })
    parts.push({ text: t.slice(h.at, h.end), key: h.key })
    at = h.end
  }
  if (at < t.length) parts.push({ text: t.slice(at), key: null })
  const left = KEYS.filter(k => has.has(k) && !named.has(k))
  const add = left.filter(k => !WHICH[k])
  const several = !!name && /[,;]/.test(t)
  if (several) parts.unshift({ text: name + ' (', key: null })
  if (add.length) {
    parts.push({ text: several ? '; contains ' : ' (', key: null })
    add.forEach((k, i) => { if (i) parts.push({ text: ', ', key: null }); parts.push({ text: ALLERGEN_LABELS[k], key: k }) })
    if (!several) parts.push({ text: ')', key: null })
  }
  if (several) parts.push({ text: ')', key: null })
  const hinted = new Set(HINTED.filter(h => h.re.test(t)).map(h => h.key))
  if (has.has('molluscs')) hinted.delete('crustaceans')   // "shellfish" is either
  return { parts, missing: left.filter(k => WHICH[k]), extra: KEYS.filter(k => (named.has(k) || hinted.has(k)) && !has.has(k)) }
}

const ITEM_PAGE = 'on the Items and prices page'

/** What goes in, heaviest first, each once whichever recipe it came through: { list, missing }. */
function ingredientsOf(entries, venueId, ctx) {
  const byItem = new Map()
  for (const e of entries) {
    const item = get(ctx.items, e.item_id)
    if (!item) continue   // an item that is gone is a gap of madeOf()'s
    const was = byItem.get(item.id) || { item, qty: 0 }
    was.qty = was.qty == null || e.qty == null ? null : was.qty + e.qty
    byItem.set(item.id, was)
  }
  const missing = []
  const list = []
  for (const { item, qty } of byItem.values()) {
    if (qty === 0) continue
    const products = productsIn(item.id, venueId, ctx)
    if (item.not_food) {
      if (products.some(p => (p.allergens_contains || []).length || (p.allergens_may_contain || []).length)) {
        missing.push({ text: item.name + ' is marked as not food, and its product has allergens', fix: 'Put one or the other right ' + ITEM_PAGE + '.', item_id: item.id })
      }
      continue
    }
    const q = products[0]
    const holds = p => JSON.stringify([labelWords(p.ingredients_text), [...(p.allergens_contains || [])].sort(), [...(p.allergens_may_contain || [])].sort()])
    if (products.some(p => holds(p) !== holds(q))) {
      missing.push({ text: 'Another product came in place of the usual ' + item.name + ' lately, and they aren\'t the same, so which went in isn\'t known', fix: 'If only the new one is in the kitchen, make it the product this venue orders ' + ITEM_PAGE + '. Else it can print once ' + item.name + ' is delivered as ordered.', item_id: item.id })
    }
    const contains = q?.allergens_checked_at ? KEYS.filter(k => (q.allergens_contains || []).includes(k)) : []
    const product = q ? [q.supplier_name, q.product_name || item.name].filter(Boolean).join(': ') : null
    // Millilitres stand for grams: close enough to put a list in order, and what a kitchen has.
    const grams = qty == null ? null : item.base_unit === 'each' ? (item.each_weight_g > 0 ? qty * item.each_weight_g : null) : qty
    if (qty == null) missing.push({ text: 'How much ' + item.name + ' goes in isn\'t known', fix: 'Give its line on the Recipes page a quantity and a unit it knows.', item_id: item.id })
    else if (grams == null) missing.push({ text: 'What one ' + item.name + ' weighs isn\'t known, so it can\'t be put in order', fix: 'Open ' + item.name + ' ' + ITEM_PAGE + ' and say what one weighs (Units and yield).', item_id: item.id })
    if (q && !String(q.ingredients_text ?? '').trim()) {
      missing.push({ text: 'How ' + item.name + ' is written on a label isn\'t known (' + product + ')', fix: 'Open its allergens ' + ITEM_PAGE + ' and copy its ingredients from the pack.', item_id: item.id })
      continue
    }
    if (!q) continue   // no supplier product: a gap of madeOf()'s already
    const w = writtenAs(q.ingredients_text, contains, item.name)
    for (const k of w.missing) missing.push({ text: item.name + ' contains ' + ALLERGEN_LABELS[k].toLowerCase() + ', and its words for a label don\'t say ' + WHICH[k], fix: 'Name it in its ingredients ' + ITEM_PAGE + ' (its allergens).', item_id: item.id })
    if (w.extra.length && q.allergens_checked_at) {
      missing.push({ text: item.name + '\'s words for a label name ' + w.extra.map(k => ALLERGEN_LABELS[k].toLowerCase()).join(' and ') + ', and its allergens don\'t', fix: 'Check the pack. Put its allergens right ' + ITEM_PAGE + ', or write its words another way.', item_id: item.id })
    }
    const named = labelTextProblem(item.name)
    if (named) missing.push({ text: 'The name ' + item.name + ' goes on the label. ' + named, fix: 'Rename the item ' + ITEM_PAGE + '.', item_id: item.id })
    const problem = labelTextProblem(q.ingredients_text)
    if (problem) missing.push({ text: item.name + ': ' + problem, fix: 'Change its words ' + ITEM_PAGE + '.', item_id: item.id })
    list.push({ item_id: item.id, name: item.name, grams, parts: w.parts })
  }
  list.sort((a, b) => (b.grams ?? 0) - (a.grams ?? 0) || a.name.localeCompare(b.name))
  return { list, missing }
}

const byLevel = (levels, level) => KEYS.filter(k => levels[k] === level)
const lower = keys => keys.map(k => ALLERGEN_LABELS[k].toLowerCase()).join(', ')

/** The use-by of something made then: what its recipe says it keeps, or sooner when a person says so. { use_by, missing } */
function useBy({ made_at, use_by, recipe, name, now }) {
  const shelf_life_hours = recipe?.shelf_life_hours
  const made = new Date(made_at)
  const last = shelf_life_hours > 0 ? new Date(made.getTime() + shelf_life_hours * 3600_000) : null
  const asked = use_by ? new Date(use_by) : null
  // With nothing in the recipe a person's own use-by is all there is (a guest's label still stops for it).
  if (!last) return { use_by: asked && asked > made && asked > new Date(now ?? Date.now()) ? asked : null, missing: [{ text: 'How long ' + name + ' keeps isn\'t known', fix: 'Put it in its recipe on the Recipes page (Keeps for).' }] }
  if (asked && asked > last) return { use_by: last, bad: true, missing: [{ text: 'That use-by is later than its recipe allows', fix: 'It can be sooner, never later. How long it keeps is in its recipe.' }] }
  if (asked && asked <= made) return { use_by: last, bad: true, missing: [{ text: 'That use-by is before it was made', fix: 'Pick a later one.' }] }
  const by = asked || last
  if (by <= new Date(now ?? Date.now())) return { use_by: by, bad: true, missing: [{ text: 'Its use-by has passed', fix: 'Throw it away and log it as waste, or put right when it was made.' }] }
  return { use_by: by, missing: [] }
}

const once = list => list.filter((m, i) => list.findIndex(x => x.text === m.text) === i).map(m => ({ text: m.text, fix: m.fix ?? null, ...(m.item_id ? { item_id: m.item_id } : {}) }))
// Something that isn't food (a box) has no allergens to find out.
const foodGaps = (gaps, ctx) => gaps.filter(g => !(['unknown', 'no_product', 'substitute'].includes(g.reason) && get(ctx.items, g.item_id)?.not_food))

/**
 * A guest's label for one of a dish, made at the scope's venue with the
 * options picked. live_declared: what the live menu says it holds
 * (declaredOf()), null when it isn't live. results: the check's own answers
 * for every way the dish is sold (dishResults()), so an allergen the menu
 * says because of another option or another venue goes under may contain, and
 * one nothing explains stops the label. also: allergens of the group's own the
 * live menu gives it, outside the 14 ([{ label, level }]): no recipe knows
 * them, so they are printed as the menu says them.
 */
export function dishLabel({ dish, live_declared, options = [], also = [], scope = {}, results = [], made_at, use_by = null, now = null }, ctx = {}) {
  const missing = []
  const made = madeOf({ dish_id: dish.id, options }, scope, ctx)
  // How it is sold decides its recipe: with more than one here, which was packed has to be said.
  const ways = results.filter(r => r.recipe?.id && r.scope?.venue_id === (scope.venue_id ?? null))
  const recipes = new Set(ways.map(r => r.recipe.id))
  if (recipes.size > 1 && !scope.revenue_stream_id && !scope.order_type_id && !scope.said) {
    missing.push({ text: dish.name + ' is made by another recipe ' + ways.filter(r => r.recipe.id !== made.recipe?.id).map(r => 'for ' + scopeText({ ...r.scope, venue_id: null }, ctx.names)).join(' and '), fix: 'Say how these are sold.' })
  }
  const picked = new Set(options.map(o => String(o.option_id)))
  for (const c of itemChoices(dish, {})) {
    if (c.min > 0 && c.options.filter(o => picked.has(String(o.id))).length < c.min) missing.push({ text: dish.name + ' comes with a choice: ' + c.name, fix: 'Pick what went into these.' })
  }
  // An option with no rule costs nothing and is left alone in a cost; on a label nobody has said what it is.
  const own = get(ctx.recipes, made.recipe?.id)?.lines || []
  const changed = new Map()   // item -> the option that takes it out or swaps it
  for (const c of itemChoices(dish, {})) {
    for (const o of c.options.filter(x => picked.has(String(x.id)))) {
      const rule = ruleFor(dish.id, { id: o.id }, ctx.rules)?.rule
      const fix = 'Say what ' + o.label + ' does on the Recipes page, Options tab.'
      if (!rule) missing.push({ text: 'What ' + o.label + ' changes isn\'t said', fix })
      else if (['swap', 'remove'].includes(rule.action) && !own.some(l => l.item_id && l.item_id === rule.item_id)) {
        missing.push({ text: o.label + ' does nothing here: "' + ruleText(rule, ctx) + '", and that isn\'t a line of its recipe', fix })
      } else if (['swap', 'remove'].includes(rule.action)) {
        // The first one leaves nothing for the second to change, so what the second brings in would go unsaid.
        const before = changed.get(rule.item_id)
        if (before) missing.push({ text: before + ' and ' + o.label + ' both change the ' + (get(ctx.items, rule.item_id)?.name || 'same ingredient'), fix: 'Pick one of them, or write this one by hand.' })
        else changed.set(rule.item_id, o.label)
      }
      if (get(ctx.options, o.id)?.child_group_id || (dish.variant_groups || []).some(g => (g.options || []).some(x => String(x.option_id ?? x.id) === String(o.id) && x.child_group_id))) {
        missing.push({ text: o.label + ' asks for another choice, which a label can\'t take yet', fix: 'Write this one by hand.' })
      }
    }
  }
  missing.push(...foodGaps(made.gaps, ctx))
  const { list, missing: words } = ingredientsOf(made.entries, scope.venue_id ?? null, ctx)
  missing.push(...words)
  if (!list.length && !missing.length) missing.push({ text: dish.name + ' has no ingredients to print', fix: 'Fill in its recipe on the Recipes page.' })
  const bad = cantPrint(dish.name)
  if (bad) missing.push({ text: 'A receipt printer can\'t print "' + bad + '" in ' + dish.name, fix: 'Give the dish a name without it.' })

  const contains = byLevel(made.levels, 'contains')
  const may = new Set(byLevel(made.levels, 'may_contain'))
  if (!live_declared) missing.push({ text: dish.name + ' isn\'t on a live menu', fix: 'Publish its menu, so the label and the menu say the same.' })
  else {
    const said = Object.keys(live_declared)
    const holds = k => live_declared[k] === 'contains' || live_declared[k] === 'removable'
    const fix = 'Look at it on the Recipes page, Allergens, then publish the menu.'
    const undeclared = contains.filter(k => !live_declared[k])
    if (undeclared.length) missing.push({ text: 'Its recipe has ' + lower(undeclared) + ', and the live menu doesn\'t say so', fix })
    const weaker = contains.filter(k => live_declared[k] && !holds(k))
    if (weaker.length) missing.push({ text: 'Its recipe has ' + lower(weaker) + ', and the live menu only says it may', fix })
    const mayNot = [...may].filter(k => !live_declared[k])
    if (mayNot.length) missing.push({ text: 'Its recipe may contain ' + lower(mayNot) + ', and the live menu doesn\'t say so', fix })
    const elsewhere = k => results.some(r => r.levels?.[k])
    const nowhere = said.filter(k => holds(k) && !contains.includes(k) && !may.has(k) && !elsewhere(k))
    if (nowhere.length) missing.push({ text: 'The live menu says it contains ' + lower(nowhere) + ', and nothing in its recipe has it', fix })
    for (const k of said) if (KEYS.includes(k) && !contains.includes(k)) may.add(k)
  }
  // Whatever the reason, an allergen in it that no word on the label names stops it.
  const printed = new Set(list.flatMap(i => i.parts.map(p => p.key)).filter(Boolean))
  const unsaid = contains.filter(k => !printed.has(k))
  if (unsaid.length && !missing.length) missing.push({ text: 'It has ' + lower(unsaid) + ', and none of its ingredients\' words say so', fix: 'Look at its ingredients\' allergens and words ' + ITEM_PAGE + '.' })
  for (const a of also) if (cantPrint(a.label)) missing.push({ text: 'A receipt printer can\'t print "' + a.label + '", an allergen the live menu gives it', fix: 'Give that allergen a name it can print, on the menus\' allergens.' })
  const u = useBy({ made_at, use_by, now, recipe: get(ctx.recipes, made.recipe?.id), name: dish.name })
  missing.push(...u.missing)
  const all = once(missing)
  return {
    kind: 'dish', title: dish.name, recipe: made.recipe, ingredients: list, contains, may_contain: KEYS.filter(k => may.has(k)), also,
    made_at: new Date(made_at), use_by: u.use_by, missing: all, can_print: !all.length,
  }
}

/** What a prep recipe holds at a venue, for a kitchen label: { contains, may_contain, gaps }. */
function prepHolds(recipe, venueId, ctx) {
  const made = madeOf({ recipe, qty: 1 }, { venue_id: venueId }, ctx)
  // How much goes in doesn't change what it holds: only what leaves the allergens unknown counts here.
  const gaps = foodGaps(made.gaps, ctx).filter(g => ['draft', 'empty', 'missing', 'item_gone', 'no_product', 'unknown', 'substitute', 'cycle', 'too_deep'].includes(g.reason))
  if (!made.entries.length && !gaps.length) gaps.push({ text: recipe.name + ' has no ingredients yet', fix: 'Fill in its recipe on the Recipes page.' })
  return { contains: byLevel(made.levels, 'contains'), may_contain: byLevel(made.levels, 'may_contain'), gaps }
}

/** What an item or a prep recipe holds at a venue now: { contains, may_contain, gaps }, or null when it is gone. */
function holdsNow(thing, venueId, ctx) {
  if (thing.kind === 'recipe') {
    const recipe = get(ctx.recipes, thing.id)
    return recipe ? prepHolds(recipe, venueId, ctx) : null
  }
  if (!get(ctx.items, thing.id)) return null
  const { levels, gaps } = itemHolds(thing.id, venueId, ctx)
  return { contains: byLevel(levels, 'contains'), may_contain: byLevel(levels, 'may_contain'), gaps: foodGaps(gaps, ctx) }
}

/**
 * A kitchen label for a container of an item or a prep recipe in a state, with
 * the dates datesOf() gave it. It prints with its allergens or its use-by not
 * known and says so on itself; never with dates that can't be. was: what this
 * very food was known to hold, { contains, may_contain, allergens_known, what }:
 * the container's own row when its label is printed again, or the container it
 * was made from. A recipe or a supplier changed since takes nothing out of a
 * tub: the two are put together, and only known when both are.
 */
export function readyLabel({ thing, state, started_at, dates, holds = null, top_up = null, was = null }, venueId, ctx = {}) {
  const now = holdsNow(thing, venueId, ctx)
  const gaps = now ? [...now.gaps] : was ? [] : [{ text: 'What is in ' + thing.name + ' isn\'t known any more', fix: null }]
  if (was && !was.allergens_known) gaps.push({ text: 'The allergens of ' + was.what + ' weren\'t all known when it was logged', fix: 'Look at the pack, or ask whoever made it.' })
  const either = level => KEYS.filter(k => was?.[level].includes(k) || now?.[level].includes(k))
  const contains = either('contains')
  return {
    kind: 'ready', state, title: thing.name, bought: thing.kind === 'item', ingredients: [], contains, may_contain: either('may_contain').filter(k => !contains.includes(k)), allergens_known: !gaps.length,
    made_at: new Date(started_at), ready_at: dates.ready_at, use_by: dates.use_by, not_after: dates.not_after || null, holds, top_up, missing: once([...gaps, ...dates.missing]), can_print: !dates.bad,
  }
}

// ── What prints ───────────────────────────────────────────────

const whenIn = (at, zone) => new Intl.DateTimeFormat('en-GB', { timeZone: zone || 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(at)).replace(/,/g, '')

/** Parts as one line of text with the allergens in capitals, and where they are, for bold: { text, spans: [[start, length]] }. */
export function labelText(lead, groups, end = '.') {
  let text = lead
  const spans = []
  groups.forEach((parts, i) => {
    if (i) text += ', '
    for (const p of parts) {
      const t = p.key ? p.text.toUpperCase() : p.text
      if (p.key) spans.push([text.length, t.length])
      text += t
    }
  })
  return { text: text + end, spans }
}
const keyParts = keys => keys.map(k => [{ text: ALLERGEN_LABELS[k], key: k }])

/**
 * The label as print operations, `copies` times with a cut after each. The
 * allergens are in capitals in the text itself, so a hub from before labels
 * (which knows nothing of `spans`) still shows them.
 */
export function labelOps(label, { zone = null, copies = 1 } = {}) {
  const one = []
  const text = (t, extra = {}) => one.push({ t: 'text', text: t, ...extra })
  if (label.kind !== 'dish') text(' KITCHEN USE ONLY ', { align: 'center', invert: true, bold: true })
  text(label.title, { align: 'center', bold: true, tall: true })
  if (label.state && label.state !== 'made') text(STATES[label.state].label.toUpperCase(), { align: 'center', bold: true })
  one.push({ t: 'rule' })
  if (label.kind === 'dish') text(null, labelText('Ingredients: ', label.ingredients.map(i => i.parts)))
  else if (!label.allergens_known) {
    text('ALLERGENS NOT ALL KNOWN. Ask before you use it for a guest with an allergy.', { bold: true })
    if (label.contains.length) text(null, labelText('Known so far: ', keyParts(label.contains)))
  } else if (label.contains.length) text(null, labelText('Contains: ', keyParts(label.contains)))
  else text('Contains none of the 14 allergens, by ' + (label.bought ? 'what its supplier says.' : 'its recipe.'))
  if (label.may_contain.length) text(null, labelText('May contain: ', keyParts(label.may_contain)))
  for (const [level, lead] of [['contains', 'Also contains: '], ['may_contain', 'May also contain: ']]) {
    const of = (label.also || []).filter(a => (a.level === 'may_contain') === (level === 'may_contain'))
    if (of.length) text(null, labelText(lead, of.map(a => [{ text: a.label, key: 'own' }])))
  }
  one.push({ t: 'rule' })
  text(STATES[label.state || 'made'].did + ' ' + whenIn(label.made_at, zone))
  if (label.ready_at) text('READY ' + whenIn(label.ready_at, zone), { bold: true })
  text(label.use_by ? 'USE BY ' + whenIn(label.use_by, zone) : 'USE BY ____________', { bold: true, tall: true })
  if (!label.use_by && label.not_after) text('Never after ' + whenIn(label.not_after, zone), { bold: true })
  if (label.holds) text('Holds ' + label.holds)
  if (label.top_up) text(TOP_UPS[label.top_up])
  one.push({ t: 'cut' })
  const n = Math.max(1, Math.min(LABEL_COPIES_MAX, Math.round(copies) || 1))
  return Array.from({ length: n }, () => one).flat()
}
