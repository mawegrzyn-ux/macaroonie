// src/components/menus/removeAsk.js
//
// What the menu editor asks before it takes something out of a menu, and which
// removals ask at all (design rule 6). Menus.jsx draws it with RemoveAsk.
//
// Always asks: a dish, a section with its dishes, a footer note.
// Asks only when something typed goes too: Take off on a dish's option group.
// Never asks (put back in a tap or two): a picture's cross (it stays in Media)
// and Reset on one option's price.

/** The last sentence of every question: when guests see it. */
export const WHEN = 'Guests see the change only once you save the menu and publish it.'

const named = s => String(s ?? '').trim()
const NOW = ' off the draft straight away. '

function question(what, detail, yes = 'Yes, delete') {
  return { question: what, detail: detail + WHEN, yes, no: 'Cancel' }
}

/** A dish, from its row or its panel: always asked, by name. */
export function dishAsk(item) {
  return question('Delete ' + (named(item?.name) || 'this dish') + '?', 'It comes' + NOW)
}

/** A section: always asked, saying how many dishes go with it. */
export function sectionAsk(section) {
  const n = (section?.items || []).length
  const dishes = n ? ' and its ' + n + (n === 1 ? ' dish' : ' dishes') : ''
  return question('Delete ' + (named(section?.title) || 'this section') + dishes + '?', (n ? 'They come' : 'It comes') + NOW)
}

/**
 * A footer note: always asked. The allergen notice's words are set on
 * Allergens & dietary, so it only comes off this menu.
 */
export function noteAsk(note) {
  if (note?.kind === 'allergens') return question('Take the allergen notice off this menu?', 'It comes' + NOW, 'Yes, take it off')
  const title = named(note?.title)
  return question('Delete ' + (title ? 'the note ' + title : 'this note') + '?', 'It comes' + NOW)
}

/**
 * Take off on a dish's option group (mergeAttachedGroup()'s shape). Null, no
 * question, when the dish has no prices of its own on it (Add a group of
 * options puts it back) or the library no longer has it (it can't be saved on the dish).
 */
export function groupAsk(group) {
  if (!group || group.missing) return null
  const n = (group.options || []).filter(o => o.overridden).length
  if (!n) return null
  const prices = n === 1 ? 'The price you changed for this dish goes' : 'The ' + n + ' prices you changed for this dish go'
  return question('Take ' + (named(group.name) || 'this group') + ' off this dish?', prices + ' with it. ', 'Yes, take it off')
}
