// shared/kioskAssist.js (kiosk): Pepper writes a kiosk design's words, in
// the Kiosk designer (the Pepper in the designers spec, 2.2). Pure: no model
// call and no database. The server (api/src/services/kioskAssistAi.js) reads
// the group's names and saved translations, calls the model once and runs
// the answer through applyKioskWords(); the designer loads the proposal as
// unsaved changes and only its Save stores it.
//
//   ASSIST_SCOPES, DESIGN_CHARS_MAX
//       'box' (Write this with Pepper) or 'design' (the whole design); the
//       longest draft the route takes, as JSON characters.
//   kioskBoxes(design, ctx)        the design's word boxes with their refs
//       (H, Q, T1, B1, F1, F1s, S1, C, U, K, D, D1), in the designer's order.
//   boxesToWrite(boxes, { scope, box, fillEmpty })   the refs Pepper may
//       write, or an error ('box' | 'nothing' | 'too_long'), with the budget.
//   kioskData(design, boxes, write, { brand, designName })   what the model is
//       sent: refs and names, never an id or a price.
//   kioskFacts(boxes, ctx, brief), kioskClaims(design, tagLabels)
//       what Pepper may repeat (facts), the allergen and diet words it may
//       not add (claims, in the design's own language too).
//   applyKioskWords(design, boxes, answer, opts)   the keep rule
//       (applyBoxes() in shared/pepperAssist.js): a copy of the design with
//       only the written boxes changed, what changed and the notes.
//   translationNotes(changed, saved)   a note for each changed box that has
//       saved translations (they still hold the old words).
//
// The boxes come from designWords() in shared/kiosk.js, the list
// translationSources() makes the translation keys from, so a box's key is
// TK.design(design id, box.path) with no second list (rule 12).

import { designWords, normaliseDesign, uiText, KIOSK_LANGUAGES, WORD_MAX } from './kiosk.js'
import { ALLERGEN_NAMES } from './kioskText.js'
import { applyBoxes, claimWords, emptyAllowed, factSet, orderNotes, tokenBudget } from './pepperAssist.js'

export const ASSIST_SCOPES = Object.freeze(['box', 'design'])

/** The longest draft (its settings as JSON) the route takes. */
export const DESIGN_CHARS_MAX = 200000

// Each kind of box: its ref's letter and where it shows on the kiosk (for
// the model). The limits are WORD_MAX's (shared/kiosk.js).
const KINDS = Object.freeze({
  headline: { letter: 'H', where: 'the big heading on the start screen' },
  question: { letter: 'Q', where: 'the start screen, above the order type buttons' },
  type: { letter: 'T', where: 'an order type button on the start screen' },
  banner: { letter: 'B', where: 'over a banner picture at the top of the menu\'s first page' },
  featured: { letter: 'F', where: 'a featured tile on the menu\'s first page, its first line' },
  featured_sub: { letter: 'F', where: 'a featured tile on the menu\'s first page, its second line' },
  tile: { letter: 'S', where: 'a section tile on the menu\'s first page' },
  counter_note: { letter: 'C', where: 'the order placed screen, when the guest pays at the counter' },
  upsell_title: { letter: 'U', where: 'the heading over the dishes offered before the guest pays ("Anything else?")' },
  thanks: { letter: 'K', where: 'the big heading on the order placed screen' },
  done_message: { letter: 'D', where: 'the order done screen, under the order number, for every order type' },
  done_type: { letter: 'D', where: 'the order done screen, under the order number, for one order type' },
})

// The kiosk's built-in words for a box left empty (UI_TEXT keys), as the
// kiosk app shows them (pos/src/kiosk/Start.jsx, Checkout.jsx).
const BUILT_IN = Object.freeze({ headline: 'order_here', question: 'staying_or_going', upsell_title: 'anything_else', thanks: 'thank_you' })
const builtInKey = (kind, d) => (kind === 'counter_note' ? (d.checkout.send_counter ? 'counter_note_sent' : 'counter_note') : BUILT_IN[kind])

const LANGUAGE = (() => {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }) } catch { return null }
})()
/** A kiosk language's name in English ('es' -> 'Spanish'). */
export function languageName(code) {
  let name = null
  try { name = LANGUAGE?.of(code) } catch { name = null }
  return name && name !== code ? name : (KIOSK_LANGUAGES.find(l => l.code === code)?.name || code)
}

const has = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k)
const quote = s => '"' + s + '"'

/**
 * The design's word boxes Pepper may be asked to write, in the designer's
 * order. design: a normalised design. ctx:
 *   orderTypes  [{ id, name, is_active }] the group's, in their order: a
 *               button for each active one (with words of its own or not),
 *               a done message for each with its own done look
 *   sections    { id: title } the group's sections: a tile for each listed one
 *   dishes      { id: name } the group's dishes a banner or tile links to
 *   overrides   { 'ui:<key>': text } the group's own built-in words in the
 *               design's source language (menu_translations)
 * -> [{ ref, kind, id, path, label, name, where, max, words, shows, about }]
 *   words  the box's words now ('' when empty); shows: what the guest sees
 *   when the box is empty, as words for the model; about: what the box is
 *   for (an order type's or section's name, a link's target), or null.
 * Ids that aren't the group's (another group's order type or section in the
 * draft) make no box, so their names are never looked up or sent; they go
 * back as the draft had them.
 */
export function kioskBoxes(design, { orderTypes = [], sections = {}, dishes = {}, overrides = null } = {}) {
  const d = design
  const lang = d.languages.source
  const typeName = new Map(orderTypes.map(t => [t.id, t.name]))
  const active = orderTypes.filter(t => t.is_active !== false).map(t => t.id)
  const count = {}
  const linkTo = l => {
    if (l?.kind === 'section' && has(sections, l.id)) return 'links to the ' + sections[l.id] + ' section'
    if (l?.kind === 'item' && has(dishes, l.id)) return 'links to the dish ' + dishes[l.id]
    return null
  }
  const out = []
  let featuredAt = 0
  for (const w of designWords(d, { typeIds: active })) {
    if (w.kind === 'tile' && !has(sections, w.id)) continue
    if (w.kind === 'done_type' && !typeName.has(w.id)) continue
    const k = KINDS[w.kind]
    let n
    if (w.kind === 'featured') n = featuredAt = (count.F = (count.F || 0) + 1)
    else if (w.kind === 'featured_sub') n = featuredAt
    else if (['type', 'banner', 'tile', 'done_type'].includes(w.kind)) n = (count[w.kind] = (count[w.kind] || 0) + 1)
    const ref = k.letter + (n ? String(n) : '') + (w.kind === 'featured_sub' ? 's' : '')
    const box = { ref, kind: w.kind, id: w.id, path: w.path, label: w.label, max: w.max, words: w.text || '', where: k.where, about: null }
    const key = builtInKey(w.kind, d)
    if (key) {
      box.name = ({ headline: 'the start screen headline', question: 'the start screen question', counter_note: 'the pay at the counter note', upsell_title: 'the "Anything else?" heading', thanks: 'the order placed heading' })[w.kind]
      box.shows = 'the kiosk\'s own words: ' + quote(uiText(lang, key, null, overrides))
    } else if (w.kind === 'type') {
      box.name = 'the ' + typeName.get(w.id) + ' button'
      box.about = 'the order type ' + typeName.get(w.id)
      box.shows = 'the order type\'s name: ' + quote(typeName.get(w.id))
    } else if (w.kind === 'tile') {
      box.name = 'the ' + sections[w.id] + ' section tile'
      box.about = 'the section ' + sections[w.id]
      box.shows = 'the section\'s name: ' + quote(sections[w.id])
    } else if (w.kind === 'banner') {
      box.name = 'banner ' + n
      box.about = linkTo(d.menu.banners.find(x => x.id === w.id)?.link)
      box.shows = 'nothing'
    } else if (w.kind === 'featured' || w.kind === 'featured_sub') {
      box.name = (w.kind === 'featured' ? 'featured tile ' : 'the second line of featured tile ') + n
      box.about = linkTo(d.menu.featured.find(x => x.id === w.id)?.link)
      box.shows = 'nothing'
    } else if (w.kind === 'done_message') {
      box.name = 'the order done message'
      box.shows = 'nothing'
    } else {
      box.name = 'the order done message for ' + typeName.get(w.id)
      box.about = 'the order type ' + typeName.get(w.id)
      box.shows = d.done.message ? 'the message for every order type: ' + quote(d.done.message) : 'nothing'
    }
    out.push(box)
  }
  return out
}

/**
 * The refs Pepper may write. scope 'box': the one box whose path is box
 * (empty or not, 2.0.1); 'design': every box, an empty one only with
 * fillEmpty. -> { write, budget } or { error: 'box' | 'nothing' | 'too_long' }
 */
export function boxesToWrite(boxes, { scope, box = null, fillEmpty = false } = {}) {
  let write
  if (scope === 'box') {
    const one = boxes.find(b => b.path === box)
    if (!one) return { error: 'box' }
    write = [one.ref]
  } else {
    write = boxes.filter(b => emptyAllowed(b, { fillEmpty })).map(b => b.ref)
  }
  if (!write.length) return { error: 'nothing' }
  const budget = tokenBudget(boxes, write)
  if (budget == null) return { error: 'too_long' }
  return { write, budget }
}

/**
 * What the model is sent: the kiosk (the design's name, its language and the
 * brand), every box by its ref with its name, where it shows, its limit and
 * its words (an empty one with what shows in its place), and the refs to
 * write. Never an id, a price or a picture.
 */
export function kioskData(design, boxes, write, { brand = null, designName = null } = {}) {
  const lang = design.languages.source
  return {
    kiosk: { design: designName || null, brand: brand || null, language: languageName(lang) },
    boxes: boxes.map(b => ({
      ref: b.ref, box: b.label, where: b.where, max: b.max, words: b.words,
      ...(b.words.trim() ? {} : { when_empty: b.shows }),
      ...(b.about ? { about: b.about } : {}),
    })),
    write,
  }
}

/**
 * What Pepper may repeat (2.0.2, facts): every box's words and what shows
 * in place of an empty one, the order types', sections' and dishes' names,
 * the brand, the design's name and the brief.
 */
export function kioskFacts(boxes, { orderTypes = [], sections = {}, dishes = {}, brand = null, designName = null } = {}, brief = '') {
  return factSet([
    ...boxes.flatMap(b => [b.words, b.shows]),
    ...orderTypes.map(t => t.name), ...Object.values(sections), ...Object.values(dishes),
    brand, designName, brief,
  ].filter(s => typeof s === 'string'))
}

/**
 * The allergen and diet words Pepper may not add (2.0.2, claims): the 14
 * allergens in English, the group's tag labels, and the 14 in the design's
 * own language, so a Spanish or French claim is held too.
 */
export function kioskClaims(design, tagLabels = []) {
  const lang = design.languages.source
  return claimWords({ tagLabels, names: Object.values(ALLERGEN_NAMES[lang] || {}) })
}

/**
 * The keep rule for a kiosk design (2.0 point 4): applyBoxes() decides which
 * boxes take Pepper's words (limits, empty, facts, claims); only those
 * paths are set, on a copy of the design. design: normalised.
 *   opts: { write, brief, facts, claims }
 * -> { proposal (the design with only the written boxes changed),
 *      changed: [{ ref, kind, id, path, name }], notes: [string] }
 */
export function applyKioskWords(design, boxes, answer, { write = [], brief = '', facts, claims } = {}) {
  const { changed, notes } = applyBoxes(boxes, answer, { write, brief, facts, claims, where: 'the design' })
  const proposal = structuredClone(design)
  const out = []
  for (const b of boxes) {
    if (!changed.has(b.ref)) continue
    setWords(proposal, b, changed.get(b.ref))
    out.push({ ref: b.ref, kind: b.kind, id: b.id, path: b.path, name: b.name })
  }
  return { proposal, changed: out, notes: orderNotes(notes) }
}

/** Sets one box's words on a normalised design, as normaliseDesign() keeps them. */
function setWords(d, box, words) {
  const v = words.slice(0, WORD_MAX[box.kind])
  switch (box.kind) {
    case 'headline': d.start.headline = v; break
    case 'question': d.start.question = v; break
    case 'type':
      // A button with no card yet gets one with no picture, as normaliseDesign() makes it.
      d.start.type_cards[box.id] = has(d.start.type_cards, box.id) ? { ...d.start.type_cards[box.id], label: v } : normaliseDesign({ start: { type_cards: { [box.id]: { label: v } } } }).start.type_cards[box.id]
      break
    case 'banner': d.menu.banners.find(x => x.id === box.id).title = v; break
    case 'featured': d.menu.featured.find(x => x.id === box.id).title = v; break
    case 'featured_sub': d.menu.featured.find(x => x.id === box.id).subtitle = v; break
    case 'tile': d.menu.section_tiles.find(x => x.section_id === box.id).title = v; break
    case 'counter_note': d.checkout.counter_note = v; break
    case 'upsell_title': d.checkout.upsell_title = v; break
    case 'thanks': d.checkout.thanks = v; break
    case 'done_message': d.done.message = v; break
    case 'done_type': d.done.types.find(x => x.order_type_id === box.id).message = v; break
  }
}

const cap = s => s.charAt(0).toUpperCase() + s.slice(1)
const andList = xs => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1])

/**
 * A note for each changed box with saved translations: the translations
 * still hold the old words (Pepper never changes them, 2.0.3).
 *   changed: applyKioskWords()'s changed, each with its translation key
 *            (TK.design(design id, path)) as key
 *   saved:   Map(key -> [lang]) the languages other than the design's own
 *            with a saved translation of that key
 * -> [string]
 */
export function translationNotes(changed, saved) {
  const out = []
  for (const c of changed) {
    const langs = [...new Set(saved.get(c.key) || [])].sort()
    if (!langs.length) continue
    const names = andList(langs.map(languageName))
    out.push(cap(c.name) + ': the ' + names + (langs.length === 1
      ? ' translation still holds the old words. Update it on Menus > Menu translations.'
      : ' translations still hold the old words. Update them on Menus > Menu translations.'))
  }
  return out
}
