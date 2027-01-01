// The allergy check in words: what is recorded on a dish, and how a dish
// stands against what a guest can't have. The Allergy check page, the phone,
// the dashboards and Pepper's find_dishes all answer with it (rule 12).
//
// It only knows what somebody recorded. So nothing here says "safe": a dish
// without the allergen has "none recorded", and a dish nobody recorded any
// allergen on is a group of its own, to check first. May contain counts as
// having it; "can be left out" is a dish to ask for without it.

const list = (a, and = 'and') => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' ' + and + ' ' + a[a.length - 1])
const norm = s => String(s || '').toLowerCase()
const isAllergen = t => t.kind === 'allergen'

/** An allergen's name inside a sentence: the 14 in lower case, a group's own as it is written. */
const name = t => (t.standard_key ? t.label.toLowerCase() : t.label)

// What the next tap on a tag asks, on every Allergy check (the page, the
// phone, the dashboards): an allergen is one tap, "can't have it". It must
// never list the dishes that have it, or a waiter reads those out.
const NEXT = { allergen: { undefined: 'not' }, diet: { undefined: 'has', has: 'not' } }

/** A tag's mode after a tap: 'not' | 'has' | undefined (not asked). */
export const nextPick = (tag, mode) => NEXT[isAllergen(tag) ? 'allergen' : 'diet'][mode]

/** What was asked, on the tag's tile. '' when nothing was. */
export const pickSays = (tag, mode) => (!mode ? '' : isAllergen(tag) ? "Can't have it" : mode === 'has' ? 'Must be' : 'Must not be')

/** What was asked, on its own: "No peanuts recorded", "Marked Vegan". */
export const pickChip = (tag, mode) => (isAllergen(tag) ? 'No ' + name(tag) + ' recorded' : (mode === 'has' ? 'Marked ' : 'Not marked ') + tag.label)

/** Is the dish's name what was typed? q is lower case. */
export const matchesDish = (item, q) => !q || norm(item.name).includes(q) || norm(item.native_name).includes(q)

/**
 * No allergen of any level recorded on it. A diet tag doesn't count: it says
 * nothing about allergens.
 */
export const nothingRecorded = (levels, tags) => !tags.some(t => isAllergen(t) && (levels || {})[t.id])

/**
 * Is there something about the dish nobody can go by: no allergen recorded, one
 * recorded that isn't among the tags any more (lost), or a combo with a dish
 * like that in it (combo.gaps)?
 */
export const needsCheck = (item, tags) => !!item.lost || (item.combo ? item.combo.gaps : nothingRecorded(item.levels, tags))

const COMBO_GAPS = 'Some of its dishes have nothing recorded: check them.'
const LOST = 'An allergen or diet recorded on it isn\'t in your list any more: check it.'

/**
 * What is recorded on a dish, one sentence each: contains, may contain, can be
 * made without, its diets. A combo's levels are those of every dish it can hold.
 * options: nothing is recorded on a choice (a sauce, a side), so a dish with
 * choices says so, whatever is recorded on the dish itself.
 */
export function recordedWords(item, tags) {
  const levels = item.levels || {}, combo = item.combo
  const at = level => tags.filter(t => isAllergen(t) && levels[t.id] === level).map(name)
  const contains = at('contains'), may = at('may_contain'), without = at('removable')
  const diets = tags.filter(t => !isAllergen(t) && levels[t.id]).map(t => t.label)
  return {
    allergens: [
      contains.length && (combo ? 'Some of its dishes contain ' : 'Contains ') + list(contains) + '.',
      may.length && (combo ? 'Some may contain ' : 'May contain ') + list(may) + '.',
      without.length && (combo ? 'Some contain ' : 'Contains ') + list(without) + ', which can be left out.',
      combo?.gaps && COMBO_GAPS,
      item.lost && LOST,
    ].filter(Boolean).join(' ') || 'No allergens recorded: check before you serve it.',
    options: item.options ? "Its options aren't checked: ask the kitchen." : '',
    diets: diets.length ? 'Marked ' + list(diets) + '.' : '',
  }
}

/**
 * What to say beside the tags of a dish that something is missing from: a combo
 * with a dish nobody recorded, or an allergen that isn't among the tags any
 * more. The tags alone would read as the whole story. '' when they are.
 */
export const missingWords = item => [item.combo?.gaps && COMBO_GAPS, item.lost && LOST].filter(Boolean).join(' ')

/**
 * How a dish stands for a guest. picks: { tag id: 'not' (can't have it, or
 * must not be marked so) | 'has' (must be marked so) }.
 * { key, why }:
 *   no       has it, may contain it, or isn't marked with the diet they need
 *   unknown  something about it nobody can go by (needsCheck()), whatever else is known
 *   ask      only if the kitchen leaves something out
 *   clear    allergens are recorded on it, and theirs isn't one of them
 * A combo goes by every dish it can hold: one of them with it is enough for no.
 */
export function dishFit(item, tags, picks) {
  const has = item.levels || {}, combo = item.combo
  const picked = tags.filter(t => picks[t.id])
  const cant = picked.filter(t => isAllergen(t) && picks[t.id] === 'not')
  const at = level => cant.filter(t => has[t.id] === level).map(name)
  const contains = at('contains'), may = at('may_contain'), without = at('removable')
  const lacks = picked.filter(t => picks[t.id] === 'has' && !has[t.id]).map(t => t.label)
  const marked = picked.filter(t => !isAllergen(t) && picks[t.id] === 'not' && (has[t.id] || combo?.diets?.includes(t.id))).map(t => t.label)
  const no = [
    contains.length && (combo ? 'Some of its dishes contain ' : 'Contains ') + list(contains) + '.',
    may.length && (combo ? 'Some may contain ' : 'May contain ') + list(may) + '.',
    !combo && lacks.length && 'Not marked ' + list(lacks, 'or') + '.',
    marked.length && (combo ? 'Some of its dishes are marked ' : 'Marked ') + list(marked) + '.',
  ].filter(Boolean)
  if (no.length) return { key: 'no', why: [...no, without.length && 'Contains ' + list(without) + ', which can be left out.'].filter(Boolean).join(' ') }
  const ask = without.length && 'Ask for it without ' + list(without) + '.'
  const check = [
    cant.length && item.lost && LOST,
    cant.length && combo?.gaps && 'Some of its dishes have nothing recorded.',
    cant.length && !item.lost && !combo && nothingRecorded(has, tags) && 'No allergens recorded on it.',
    combo && lacks.length && 'Check each dish in it is marked ' + list(lacks) + '.',
  ].filter(Boolean)
  if (check.length) return { key: 'unknown', why: [...check, ask].filter(Boolean).join(' ') }
  return ask ? { key: 'ask', why: ask } : { key: 'clear', why: '' }
}

/** "peanuts or sesame", "marked Vegan": what was picked, for a heading and the page's sentence. */
export function picksWords(tags, picks) {
  const of = (kind, mode) => tags.filter(t => isAllergen(t) === (kind === 'allergen') && picks[t.id] === mode)
  return {
    cant: list(of('allergen', 'not').map(name), 'or'),
    diets: [...of('diet', 'has').map(t => 'marked ' + t.label), ...of('diet', 'not').map(t => 'not marked ' + t.label)],
  }
}

/** The groups a check answers with, best first. */
export function fitGroups(tags, picks) {
  const { cant, diets } = picksWords(tags, picks)
  const head = [cant && 'No ' + cant + ' recorded', ...diets].filter(Boolean)
  const clear = list(head)
  return [
    { key: 'clear', tone: 'done', title: clear.charAt(0).toUpperCase() + clear.slice(1),
      hint: cant ? 'Other allergens are recorded on these dishes, but not this. It is only as good as what was recorded.' : 'Going by the diets marked on each dish.' },
    { key: 'ask', tone: 'due', title: 'Only if the kitchen leaves something out', hint: 'Tell the kitchen, and ask if they can.' },
    { key: 'unknown', tone: 'due', title: 'Check first', hint: 'Nothing is recorded on these dishes, or on one inside a combo. They may have none, or nobody has filled them in.' },
    { key: 'no', tone: 'late', title: 'Not for this guest', hint: '' },
  ]
}

const dishes = n => n + (n === 1 ? ' dish' : ' dishes')

/** The sentence under the page's name. counts: { clear, ask, unknown, no }. */
export function allergySentence(tags, picks, counts) {
  const { cant, diets } = picksWords(tags, picks)
  if (!cant && !diets.length) return "Tap what the guest can't have, and see which dishes have it recorded."
  const out = []
  const say = (n, words, noun = !out.length) => n && out.push((noun ? dishes(n) : n) + ' ' + words)
  say(counts.clear, list([cant && 'with no ' + cant + ' recorded', ...diets].filter(Boolean)))
  say(counts.ask, 'to ask for without it')
  say(counts.unknown, 'to check first')
  say(counts.no, 'to avoid', true)
  return out.length ? out.join(', ') + '.' : 'No dishes here.'
}
