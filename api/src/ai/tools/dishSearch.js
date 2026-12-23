// src/ai/tools/dishSearch.js
//
// The one dish search (rule 12), for Pepper's find_dishes (staff, tools/
// menus.js) and the guests' find_dishes (the website chat and the guest
// connector, tools/guest.js). A helper file: it exports no `tools`, so
// tools/index.js doesn't gather it.
//
//   norm(), sameName()        names compared without case, accents or marks
//   findTag(tags, text, kind) the tag a name means (allergen | dietary)
//   dishTags(tags, item)      a dish's allergens (with their level) and dietary tags, in words
//   allergensKnown(tags, item) can anyone go by what is recorded on a dish?
//   dishOptions(item)         a dish's option groups with their prices, in words
//   matchDish(item, section, menu, filters)
//                             does a dish match: search words over its name,
//                             native name, description and its option and
//                             choice names; has (every tag); free (allergens:
//                             'removable' stays, to ask for it without;
//                             'may_contain' counts as having it); retail goods
//                             and services never answer a tag question
//   readWants(tags, dietary, avoid)
//                             a guest's words ("vegan", "veggie", "no nuts",
//                             "dairy free") as the tenant's tags, and the
//                             words not understood
//   spicyTags(tags), spiceChoice(item)
//                             the tenant's spicy kind of dietary tags, and a
//                             dish's own spice choice in its options
//
// Menus come in loadMenuFull()'s shape (a live release or the draft): items
// carry `dietary` (tag codes) and `allergen_levels` ({ code: level } for
// levels other than contains), `variant_groups` ({ name, options: [{ label,
// price_pence }] }, the dish's own prices) and `variants` (older one-off
// options).

import { itemType, needsAllergens } from '../../../../shared/catalogue.js'
import { dishLevels } from '../../../../shared/kiosk.js'

export const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
export const sameName = (a, b) => norm(a) === norm(b) || norm(a).replace(/s$/, '') === norm(b).replace(/s$/, '')
export const money = p => (p == null ? 'no price' : '£' + (Number(p) / 100).toFixed(2))

const LEVEL_TEXT = { may_contain: 'may contain', removable: 'can be left out' }

// Words people use for the 14 allergens (shared/menuTags.js standard keys).
export const ALLERGEN_WORDS = {
  soy: 'soya', soybean: 'soya', soybeans: 'soya', 'tree nut': 'nuts', 'tree nuts': 'nuts', nut: 'nuts',
  shellfish: 'crustaceans', crustacean: 'crustaceans', prawn: 'crustaceans', prawns: 'crustaceans',
  'sulphur dioxide': 'sulphites', sulfites: 'sulphites', sulphite: 'sulphites', sulfite: 'sulphites',
  wheat: 'gluten', dairy: 'milk', lactose: 'milk', 'sesame seeds': 'sesame', egg: 'eggs', peanut: 'peanuts',
  mollusc: 'molluscs', mollusk: 'molluscs', molluscs: 'molluscs', lupine: 'lupin',
}

/** The tag a name means, of the given kind (allergen | dietary), or null. */
export function findTag(tags, text, kind) {
  const pool = tags.filter(t => (kind === 'allergen' ? t.kind === 'allergen' : t.kind !== 'allergen'))
  const raw = String(text ?? '').trim()
  const t = norm(raw)
  const key = kind === 'allergen' ? (ALLERGEN_WORDS[t] || t) : t
  return pool.find(g => g.code.toLowerCase() === raw.toLowerCase())
    ?? pool.find(g => g.standard_key && g.standard_key === key)
    ?? pool.find(g => sameName(g.label, raw) || sameName(g.label.replace(/\(.*?\)/g, ''), raw) || norm(g.label) === key)
    ?? null
}

export function tagName(tags, code, level) {
  const t = tags.find(x => x.code === code)
  const name = t ? t.label : code
  return level && level !== 'contains' ? name + ' (' + LEVEL_TEXT[level] + ')' : name
}

/** A dish's tags as words: allergens with their level, then dietary. */
export function dishTags(tags, item) {
  const allergens = [], dietary = []
  for (const code of item.dietary || []) {
    const t = tags.find(x => x.code === code)
    if (t?.kind === 'allergen') allergens.push(tagName(tags, code, item.allergen_levels?.[code]))
    else dietary.push(tagName(tags, code))
  }
  return { allergens, dietary }
}

/**
 * Can anyone go by what is recorded on a dish? Not when no allergen is
 * recorded on it (a diet says nothing about allergens), nor when a code on it
 * names no tag any more: something was recorded, and nobody can say what. A
 * dish like that is never an answer to "free from".
 */
export function allergensKnown(tags, item) {
  const found = Object.keys(dishLevels(item)).map(code => tags.find(t => t.code === code))
  return found.every(Boolean) && found.some(t => t.kind === 'allergen')
}

/** Groups attached to a loaded dish (each option has this dish's price), in words. */
export function dishOptions(item) {
  const out = (item.variant_groups || []).map(g => (g.name || 'Options') + ' (' + (g.price_mode === 'extra' ? 'extra' : 'choice') + '): ' +
    ((g.options || []).map(o => o.label + ' ' + money(o.price_pence)).join(', ') || 'no choices'))
  if (item.variants?.length) out.push('Options: ' + item.variants.map(v => v.label + ' ' + money(v.price_pence)).join(', '))
  return out
}

/** A dish's options as { group, label } pairs (option groups, then one-off options). */
function choicesOf(item) {
  const out = []
  for (const g of item.variant_groups || []) for (const o of g.options || []) out.push({ group: g.name || 'Options', label: o.label })
  for (const v of item.variants || []) out.push({ group: 'Options', label: v.label })
  return out
}

/**
 * Does a dish match? Returns null, or { ask, options }: `ask` the allergens
 * of `free` it has at the level 'removable' (it stays in: ask for it
 * without), `options` the options a search word was found in and not in
 * the dish's own words ("Protein: Tofu").
 *   words     normalised search words; every one must be in the dish's name,
 *             native name, description, or an option group or choice name
 *   has       tags the dish must all carry
 *   free      allergen tags it must not have ('may_contain' counts as having)
 *   foodOnly  a dish that isn't food (retail goods, services) never matches;
 *             on by default whenever has or free is given
 */
export function matchDish(it, section, menu, { words = [], has = [], free = [], foodOnly = has.length > 0 || free.length > 0 } = {}) {
  const own = norm(it.name + ' ' + (it.native_name || '') + ' ' + (it.description || ''))
  const options = []
  if (words.length) {
    const choices = choicesOf(it).map(c => ({ ...c, text: norm(c.group + ' ' + c.label), labelText: norm(c.label) }))
    for (const w of words) {
      if (own.includes(w)) continue
      const inChoice = choices.filter(c => c.labelText.includes(w))
      const inGroup = choices.filter(c => c.text.includes(w))
      if (!inGroup.length) return null
      const found = inChoice.length ? inChoice.map(c => c.group + ': ' + c.label) : [...new Set(inGroup.map(c => c.group))]
      for (const f of found) if (!options.includes(f)) options.push(f)
    }
  }
  // Retail goods and services aren't food: never an answer to an allergen or dietary question.
  if (foodOnly && !needsAllergens(itemType(it, section, menu))) return null
  const codes = it.dietary || []
  if (!has.every(t => codes.includes(t.code))) return null
  const ask = []
  const blocked = free.some(t => {
    if (!codes.includes(t.code)) return false
    if (it.allergen_levels?.[t.code] === 'removable') { ask.push(t.label); return false }
    return true
  })
  if (blocked) return null
  return { ask, options }
}

// ── A guest's words ──────────────────────────────────────────

// Words guests use for a dietary wish, as the word a tag is likely labelled with.
const DIETARY_WORDS = {
  veggie: 'vegetarian', veg: 'vegetarian', 'plant based': 'vegan', plantbased: 'vegan',
  gf: 'gluten free', coeliac: 'gluten free', celiac: 'gluten free', 'no gluten': 'gluten free',
}
// "no nuts", "nut free", "without dairy", "allergic to sesame": the allergen named.
const AVOID_FORM = /^(?:no|without|avoid|allergic to|allergy to|not)\s+(.+)$|^(.+?)\s*(?:free|allergy|allergies)$/

/**
 * A dietary tag by a guest's word: findTag() on the word, then on the word
 * guests mean by it (veggie: vegetarian). Never a tag whose label only starts
 * with the word: "Vegan on request" or "Gluten free option" is not the wish,
 * so such a word is not understood and the model asks (review, 16 Dec 2026).
 */
function dietTag(tags, word) {
  const t = norm(word)
  return findTag(tags, word, 'dietary') ?? findTag(tags, DIETARY_WORDS[t] ?? t, 'dietary')
}

/** An allergen by a guest's word, with "no nuts", "dairy free", "allergic to sesame" read as the allergen. */
function allergenTag(tags, word) {
  const direct = findTag(tags, word, 'allergen')
  if (direct) return direct
  const m = norm(word).match(AVOID_FORM)
  const inner = m && (m[1] || m[2])
  return inner ? findTag(tags, inner, 'allergen') : null
}

/** The allergen an allergen-free wish names ("gluten free", "no nuts"), by its words or its tag's label, or null. */
function freeFrom(tags, text) {
  const m = norm(String(text ?? '').replace(/\(.*?\)/g, ' ')).match(AVOID_FORM)
  const inner = m && (m[1] || m[2])
  return inner ? findTag(tags, inner, 'allergen') : null
}

/**
 * A guest's dietary wishes and allergens to avoid as the tenant's tags.
 * A dietary word that names no dietary tag but an allergen ("dairy free",
 * "no nuts") is an allergen to avoid; one that names a dietary tag and an
 * allergen ("gluten free" with a Gluten free tag) is both. A wish for vegetarian is met by a
 * vegan tag too. Words that name no tag are returned in `unknown`: a filter
 * is never dropped quietly.
 * Returns { has: [[tag, ...alternatives]], free: [tag], unknown: [word] }.
 */
export function readWants(tags, dietary = [], avoid = []) {
  const has = [], free = [], unknown = []
  const addOne = t => { if (!free.some(f => f.code === t.code)) free.push(t) }
  // A bare "nut" ("nut allergy", "no nuts", a "Nut free" tag) is read as
  // peanuts too: guests who say it often mean both, and the tree-nut key
  // alone would offer a peanut dish. "tree nut" stays tree nuts only.
  const addFree = (t, said) => {
    addOne(t)
    const nuts = t.standard_key === 'nuts' || /^(tree )?nuts?$/.test(norm(t.label))
    if (nuts && !/(^| )tree( |$)/.test(norm(said))) {
      const peanuts = findTag(tags, 'peanuts', 'allergen')
      if (peanuts) addOne(peanuts)
    }
  }
  for (const word of dietary) {
    const tag = dietTag(tags, word)
    if (tag) {
      const alts = [tag]
      if (/(^| )vegetarian( |$)/.test(norm(tag.label))) {
        // Only a tag that says vegan outright ("Vegan-able" is not one: it may need changing to be vegan).
        const vegan = findTag(tags, 'vegan', 'dietary')
        if (vegan && vegan.code !== tag.code) alts.push(vegan)
      }
      has.push(alts)
      // An allergen-free wish ("gluten free", "coeliac", "dairy free", a tag
      // labelled "Nut free") is read from the allergen record too: a dish
      // recorded as containing it, or that may contain it, never answers it,
      // and one with no allergen record is listed apart.
      const allergen = freeFrom(tags, DIETARY_WORDS[norm(word)] ?? word) ?? freeFrom(tags, tag.label)
      if (allergen) addFree(allergen, word + ' ' + tag.label)
      continue
    }
    // "coeliac" with no Gluten free tag: the allergen it means.
    const allergen = allergenTag(tags, word) ?? allergenTag(tags, DIETARY_WORDS[norm(word)] ?? word)
    if (allergen) addFree(allergen, word)
    else unknown.push(word)
  }
  for (const word of avoid) {
    const allergen = allergenTag(tags, word)
    if (allergen) addFree(allergen, word)
    else unknown.push(word)
  }
  return { has, free, unknown }
}

// ── Spice ────────────────────────────────────────────────────

const SPICY_WORDS = /(^| )(spicy|spice|spiced|hot|chilli|chillies|chili|chilies|chilli hot|fiery)( |$)/
const CHILLI_GLYPH = '\u{1F336}'
const SPICE_GROUP = /(^| )(spice|spicy|spiciness|heat|chilli|chili|hot)( |$)/
const SPICE_CHOICE = /(^| )(mild|medium|hot|extra hot|no chilli|no chili|not spicy)( |$)/

/** The tenant's dietary tags that mark a dish spicy: a code or label that says spicy or hot, or a chilli glyph. */
export function spicyTags(tags) {
  return (tags || []).filter(t => t.kind !== 'allergen' &&
    (SPICY_WORDS.test(norm(t.code)) || SPICY_WORDS.test(norm(t.label)) || String(t.glyph || '').includes(CHILLI_GLYPH)))
}

/** A dish's spice choice in its options ("Spice level: Mild, Medium, Hot"), or null. */
export function spiceChoice(item) {
  for (const g of item.variant_groups || []) {
    const labels = (g.options || []).map(o => o.label)
    if (SPICE_GROUP.test(norm(g.name)) || labels.filter(l => SPICE_CHOICE.test(norm(l))).length >= 2) {
      return (g.name || 'Options') + ': ' + labels.join(', ')
    }
  }
  const one = (item.variants || []).map(v => v.label)
  if (one.filter(l => SPICE_CHOICE.test(norm(l))).length >= 2) return 'Options: ' + one.join(', ')
  return null
}
