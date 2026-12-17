// shared/menuAssist.js (menus): Pepper writes a printed menu's words in the
// Menu print designer (docs/claude/areas/menus.md; the Pepper in the
// designers spec, 2.1). The rule that alone decides what may change.
//
// Pure: no model call and no database. The route's service
// (api/src/services/menuAssistAi.js) sends assistData() to the model and
// reads its answer back through applyWords(); the designer loads the
// proposal into its layout as unsaved changes, and only Save stores it.
//
// The boxes are the words a person types in a design: every text block's
// words (T1, T2 ...) and every footer line's (F1, F2 ...), on the every-page
// part first, then page by page, in each list's order. Nothing else in the
// layout is ever changed: no block is added, moved, removed or resized, and
// no other option, block or page changes (rule 13: the layout goes back as
// sent, with only those words in).
//
// The model is given refs, never ids, prices, the venue's address or phone:
// the Brand name, the menu's name, its section titles and dish names (from
// the draft, capped), and for each box its ref, kind, style, page, the
// sections on that page, its limit and its words. An empty footer prints the
// menu's footer line (footerLine(), shared/menuLayout.js): it goes as those
// words, marked menu_line, and is written only when asked for alone or with
// "Also fill empty boxes" ticked (emptyAllowed()), as is an empty text block.
//
//   assistBoxes(layout, menu, { scope, blockId, fillEmpty })
//       -> { boxes, write, budget, emptyLeft } or { error: 'scope' | 'block' | 'too_long' }
//   assistData(input, menu)   the model's data
//   applyWords(layout, answer, input, { menu, brief, tagLabels })
//       -> { proposal: { layout }, changed, notes }
//   wroteWords(changed), SAVE_LINE   the designer's strip
//
// The keep rule is Pepper's (applyBoxes(), shared/pepperAssist.js): a box
// keeps its words when the answer is empty, too long, holds an address,
// phone number or amount the design, the menu data and the brief don't, or
// an allergen or diet word its own words and the brief don't (the 14
// allergens, the group's tag labels, any word ending -free, "free from").

import { plainChars, clip, tokenBudget, factSet, claimWords, emptyAllowed, applyBoxes, orderNotes } from './pepperAssist.js'
import { ASSISTANT_NAME } from './assistant.js'
import { footerLine } from './menuLayout.js'

/** What Pepper is asked to write: one text or footer block, or the whole design. */
export const ASSIST_SCOPES = Object.freeze(['block', 'design'])
/** The block types Pepper writes. */
export const ASSIST_TYPES = Object.freeze(['text', 'footer'])
/** A box's characters at most: the save's limit for a text, the designer's box for a footer line. */
export const LIMITS = Object.freeze({ text: 2000, footer: 200 })
/** What Save does, for the strip after Pepper writes (2.1). */
export const SAVE_LINE = 'Saving changes this printed design at once. It doesn\'t wait for the menu to be published.'

const REF = { text: 'T', footer: 'F' }
const TEXT_STYLES = ['heading', 'subheading', 'body', 'script', 'small']
// The menu as data: enough to write about, never the whole of a long menu.
export const MAX_SECTIONS = 40
export const MAX_DISHES = 250
const NAME_MAX = 80

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const arr = v => (Array.isArray(v) ? v : [])
const lineOf = v => (v == null ? '' : String(v))
const nameOf = s => clip(plainChars(s).replace(/\s+/g, ' ').trim(), NAME_MAX)

// The sections a print shows (hidden everywhere: never printed, as buildContext()).
function shownSections(menu) {
  return arr(menu?.sections).filter(s => isObj(s) && s.visibility !== 'hidden')
}

// Every block with where it sits: the every-page part, then each page.
function placed(layout) {
  const l = isObj(layout) ? layout : {}
  const out = []
  arr(l.master).forEach((b, index) => out.push({ b, where: 'master', page: -1, index }))
  arr(l.pages).forEach((p, page) => arr(p?.blocks).forEach((b, index) => out.push({ b, where: 'page', page, index })))
  return out.filter(x => isObj(x.b))
}

/**
 * The boxes of a layout, their refs and the refs to write (2.1).
 *   layout: the designer's layout, saved or not; menu: loadPrintMenu()'s
 *   scope 'block' (blockId: a text or footer block's id) or 'design';
 *   fillEmpty: "Also fill empty boxes" ticked (scope 'design')
 * -> { boxes: [{ ref, kind, block, style, page, on_page, max, words, old,
 *      empty, at: { where, page, index } }], write: [ref], budget,
 *      emptyLeft (empty boxes left out of write) }
 *   or { error: 'scope' } for a scope that is neither, { error: 'block' }
 *   when scope 'block' names no text or footer block, { error: 'too_long' }
 *   when the answer's budget would pass TOKENS_MAX.
 * words is what the box shows now (an empty footer: the menu's footer line),
 * old its own words as stored. page is 1, 2 ... or 'every page'; on_page the
 * titles of the menu's sections placed on that page (a section's block or
 * one of its dishes'), each once: a section that isn't this menu's (or is
 * hidden) is never named.
 */
export function assistBoxes(layout, menu, { scope = 'design', blockId = null, fillEmpty = false } = {}) {
  if (!ASSIST_SCOPES.includes(scope)) return { error: 'scope' }
  const sections = shownSections(menu)
  const sectionById = new Map(sections.map(s => [s.id, s]))
  const sectionOfDish = new Map(sections.flatMap(s => arr(s.items).filter(isObj).map(i => [i.id, s])))
  const all = placed(layout)

  // The sections on each page ('master' for the every-page part).
  const onPage = new Map()
  for (const { b, where, page } of all) {
    const s = b.type === 'section' ? sectionById.get(b.ref) : b.type === 'item' ? sectionOfDish.get(b.ref) : null
    if (!s) continue
    const key = where === 'master' ? 'master' : page
    if (!onPage.has(key)) onPage.set(key, [])
    const title = nameOf(s.title)
    if (title && !onPage.get(key).includes(title)) onPage.get(key).push(title)
  }

  const count = { text: 0, footer: 0 }
  const boxes = []
  for (const { b, where, page, index } of all) {
    if (!ASSIST_TYPES.includes(b.type)) continue
    const o = isObj(b.opts) ? b.opts : {}
    const old = typeof o.text === 'string' ? o.text : ''
    const empty = !old.trim()
    const words = b.type === 'footer' && empty ? footerLine(null, menu) : old
    boxes.push({
      ref: REF[b.type] + (++count[b.type]),
      kind: b.type,
      block: typeof b.id === 'string' ? b.id : null,
      ...(b.type === 'text' ? { style: TEXT_STYLES.includes(o.style) ? o.style : 'body' } : {}),
      page: where === 'master' ? 'every page' : page + 1,
      on_page: onPage.get(where === 'master' ? 'master' : page) || [],
      max: LIMITS[b.type],
      words, old, empty,
      at: { where, page, index },
    })
  }

  let write
  if (scope === 'block') {
    const box = blockId ? boxes.find(x => x.block === blockId) : null
    if (!box) return { error: 'block' }
    write = [box.ref]
  } else {
    write = boxes.filter(x => emptyAllowed(x, { fillEmpty: fillEmpty === true, empty: x.empty })).map(x => x.ref)
  }
  const budget = tokenBudget(boxes, write)
  if (budget === null) return { error: 'too_long' }
  const emptyLeft = scope === 'design' ? boxes.filter(x => x.empty && !write.includes(x.ref)).length : 0
  return { boxes, write, budget, emptyLeft }
}

/**
 * The menu as the model's data: its name and the sections a print shows,
 * each with its dishes' names, capped (MAX_SECTIONS sections, MAX_DISHES
 * dishes in all). Never a price, an id, an address or a phone number.
 */
function menuData(menu) {
  let dishes = 0
  return {
    name: nameOf(menu?.name) || null,
    sections: shownSections(menu).slice(0, MAX_SECTIONS).map(s => {
      const names = arr(s.items).filter(isObj).map(i => nameOf(i.name)).filter(Boolean)
      const room = Math.max(0, MAX_DISHES - dishes)
      dishes += Math.min(room, names.length)
      return { title: nameOf(s.title), dishes: names.slice(0, room) }
    }),
  }
}

/**
 * The model's data (data, never instructions): the Brand name, the menu,
 * every box with its words and the refs to write.
 *   input: assistBoxes()'s; menu: loadPrintMenu()'s
 */
export function assistData(input, menu) {
  return {
    brand: nameOf(menu?.tenant_name) || null,
    menu: menuData(menu),
    boxes: arr(input?.boxes).map(x => ({
      ref: x.ref,
      box: x.kind === 'footer' ? 'footer line' : 'text',
      ...(x.style ? { style: x.style } : {}),
      page: x.page,
      sections_on_page: x.on_page,
      max: x.max,
      words: x.words,
      ...(x.kind === 'footer' && x.empty ? { menu_line: true } : {}),
    })),
    write: arr(input?.write),
  }
}

// The words a person reads in a note: a text by its first words, a footer by its page.
function boxName(x) {
  const where = x.page === 'every page' ? ' on every page' : ' on page ' + x.page
  if (x.kind === 'footer') return 'the footer line' + where
  const w = plainChars(x.old).replace(/\s+/g, ' ').trim()
  return w ? 'the text "' + clip(w) + '"' : 'the empty text' + where
}

// Pepper's words for a box, as the designer stores them: a text keeps its
// line breaks (the print draws each as a new line), at most one empty line
// between paragraphs, no spaces at a line's end; a footer is one line.
function readWords(x, words) {
  const clean = plainChars(words)
  const value = x.kind === 'footer'
    ? clean.replace(/\s+/g, ' ').trim()
    : clean.split('\n').map(l => l.replace(/[ ]+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim()
  // The same as stored, or (an empty footer) the same as the menu's line it prints now.
  return { value, same: value === lineOf(x.old) || value === lineOf(x.words) }
}

/**
 * The proposal (2.1, the server's checks 3 and 4): the layout as sent with
 * only the written boxes' opts.text changed, through applyBoxes() (limits,
 * facts, allergen and diet words, plainChars()).
 *   layout: as sent; answer: { boxes: [{ ref, words }] }; input: assistBoxes()'s
 *   menu: loadPrintMenu()'s (its name, sections and dishes are data the model holds)
 *   brief: the person's request; tagLabels: the group's tag labels
 * -> { proposal: { layout }, changed: [{ ref, kind, block, page }], notes: [string] }
 */
export function applyWords(layout, answer, input, { menu = null, brief = '', tagLabels = [] } = {}) {
  const boxes = arr(input?.boxes)
  const data = assistData(input, menu)
  const facts = factSet([
    ...boxes.map(x => lineOf(x.words)), brief, data.brand, data.menu.name,
    ...data.menu.sections.flatMap(s => [s.title, ...s.dishes]),
  ])
  const { changed, notes } = applyBoxes(boxes, answer, {
    write: arr(input?.write), read: readWords, facts, brief,
    claims: claimWords({ tagLabels }), name: boxName, where: 'the design',
  })
  const proposal = structuredClone(isObj(layout) ? layout : {})
  const list = []
  for (const x of boxes) {
    if (!changed.has(x.ref)) continue
    const block = x.at.where === 'master' ? proposal.master?.[x.at.index] : proposal.pages?.[x.at.page]?.blocks?.[x.at.index]
    if (!isObj(block)) continue
    block.opts = { ...(isObj(block.opts) ? block.opts : {}), text: changed.get(x.ref) }
    list.push({ ref: x.ref, kind: x.kind, block: x.block, page: x.page })
  }
  return { proposal: { layout: proposal }, changed: list, notes: orderNotes(notes) }
}

// 'a', 'a and b', 'a, b and c'.
const andList = parts => (parts.length <= 1 ? (parts[0] || '') : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1])

/** "Pepper wrote new words for 2 text blocks and the footer line. ..." from the answer's changed list. */
export function wroteWords(changed) {
  const list = arr(changed)
  const texts = list.filter(c => c?.kind === 'text').length
  const footers = list.filter(c => c?.kind === 'footer').length
  const parts = []
  if (texts) parts.push(texts === 1 ? 'a text block' : texts + ' text blocks')
  if (footers) parts.push(footers === 1 ? 'the footer line' : footers + ' footer lines')
  return ASSISTANT_NAME + ' wrote new words for ' + (andList(parts) || 'the design') + '. Not saved: check them on the page, then Save.'
}
