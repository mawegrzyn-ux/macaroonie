// The allergy check in words: what is recorded on a dish, and how a dish
// stands against what a guest can't have. Relative imports only: api/test
// reads this file.
//
// It only knows what somebody recorded. So nothing here says "safe": a dish
// without the allergen has "none recorded", and a dish nobody recorded any
// allergen on is a group of its own, to check first. May contain counts as
// having it; "can be removed" is a dish to ask for without it.

const list = (a, and = 'and') => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' ' + and + ' ' + a[a.length - 1])
const norm = s => String(s || '').toLowerCase()
const isAllergen = t => t.kind === 'allergen'

/** An allergen's name inside a sentence: the 14 in lower case, a group's own as it is written. */
const name = t => (t.standard_key ? t.label.toLowerCase() : t.label)

/** Is the dish's name what was typed? q is lower case. */
export const matchesDish = (item, q) => !q || norm(item.name).includes(q) || norm(item.native_name).includes(q)

/**
 * No allergen of any level recorded on it. A diet tag doesn't count: it says
 * nothing about allergens.
 */
export const nothingRecorded = (levels, tags) => !tags.some(t => isAllergen(t) && (levels || {})[t.id])

/**
 * What is recorded on a dish, one sentence each: contains, may contain, can be
 * made without, its diets. combo: null for a dish, else { gaps }, and the
 * levels are those of every dish it can hold.
 */
export function recordedWords(levels, tags, combo = null) {
  const at = level => tags.filter(t => isAllergen(t) && (levels || {})[t.id] === level).map(name)
  const contains = at('contains'), may = at('may_contain'), without = at('removable')
  const diets = tags.filter(t => !isAllergen(t) && (levels || {})[t.id]).map(t => t.label)
  return {
    allergens: [
      contains.length && (combo ? 'Some of its dishes contain ' : 'Contains ') + list(contains) + '.',
      may.length && (combo ? 'Some may contain ' : 'May contain ') + list(may) + '.',
      without.length && (combo ? 'Some contain ' : 'Contains ') + list(without) + ', which can be left out.',
      combo?.gaps && 'Some of its dishes have nothing recorded: check them.',
    ].filter(Boolean).join(' ') || 'No allergens recorded: check before you serve it.',
    diets: diets.length ? 'Marked ' + list(diets) + '.' : '',
  }
}

/**
 * How a dish stands for a guest. picks: { tag id: 'not' (can't have it, or
 * must not be marked so) | 'has' (must be marked so) }.
 * { key, why }:
 *   no       has it, may contain it, or isn't marked with the diet they need
 *   ask      only if the kitchen leaves something out
 *   unknown  no allergen recorded on it at all, so there is nothing to go by
 *   clear    allergens are recorded on it, and theirs isn't one of them
 * A combo ({ gaps }) goes by every dish it can hold: one of them with it is
 * enough for no, and one with nothing recorded is enough to check first.
 */
export function dishFit(levels, tags, picks, combo = null) {
  const has = levels || {}
  const picked = tags.filter(t => picks[t.id])
  const cant = picked.filter(t => isAllergen(t) && picks[t.id] === 'not')
  const at = level => cant.filter(t => has[t.id] === level).map(name)
  const contains = at('contains'), may = at('may_contain'), without = at('removable')
  const lacks = picked.filter(t => picks[t.id] === 'has' && !has[t.id]).map(t => t.label)
  const marked = picked.filter(t => !isAllergen(t) && picks[t.id] === 'not' && has[t.id]).map(t => t.label)
  const why = [
    contains.length && (combo ? 'Some of its dishes contain ' : 'Contains ') + list(contains) + '.',
    may.length && (combo ? 'Some may contain ' : 'May contain ') + list(may) + '.',
    !combo && lacks.length && 'Not marked ' + list(lacks, 'or') + '.',
    marked.length && 'Marked ' + list(marked) + '.',
  ].filter(Boolean)
  if (why.length) return { key: 'no', why: [...why, without.length && 'Contains ' + list(without) + ', which can be left out.'].filter(Boolean).join(' ') }
  if (without.length) return { key: 'ask', why: 'Ask for it without ' + list(without) + '.' }
  if (combo && lacks.length) return { key: 'unknown', why: 'Check each dish in it is marked ' + list(lacks) + '.' }
  if (combo?.gaps && cant.length) return { key: 'unknown', why: 'Some of its dishes have nothing recorded.' }
  if (cant.length && nothingRecorded(has, tags)) return { key: 'unknown', why: 'No allergens recorded on it.' }
  return { key: 'clear', why: '' }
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
    { key: 'unknown', tone: 'due', title: 'Nothing recorded: check first', hint: 'No allergens are recorded on these dishes. They may have none, or nobody has filled them in. For a combo, check each dish in it.' },
    { key: 'no', tone: 'late', title: 'Not for this guest', hint: '' },
  ]
}

const dishes = n => n + (n === 1 ? ' dish' : ' dishes')

/** The sentence under the page's name. counts: { clear, ask, unknown, no }. */
export function allergySentence(tags, picks, counts) {
  const { cant, diets } = picksWords(tags, picks)
  if (!cant && !diets.length) return "Tap what the guest can't have, and see which dishes have it recorded."
  const out = [
    counts.clear && dishes(counts.clear) + ' ' + list([cant && 'with no ' + cant + ' recorded', ...diets].filter(Boolean)),
    counts.ask && counts.ask + ' to ask for without it',
    counts.unknown && counts.unknown + ' with nothing recorded',
    counts.no && counts.no + ' to avoid',
  ].filter(Boolean)
  return out.length ? out.join(', ') + '.' : 'No dishes here.'
}
