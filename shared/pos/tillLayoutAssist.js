// shared/pos/tillLayoutAssist.js (till): Pepper writes a till layout's words
// (the Pepper in the designers spec, 2.3; the pattern in
// shared/pepperAssist.js). Pure: no model call and no database. The service
// (api/src/services/tillLayoutAssistAi.js) gives it the layout as the
// designer sent it, normalised, and the names the picked venue's till setup
// gives dishes, discounts, tenders and charges; the designer
// (admin/src/pages/TillLayoutDesigner.jsx) shows what changed.
//
// The boxes (refs, never ids):
//   B1 ...  a button's words (buttons[].label, at most LABEL_MAX); empty, the
//           till works them out from what the button does (buttonLabel())
//   P1 ...  a pop-up's title (a Pop-up zone, or a zone shown as a pop-up; at
//           most LABEL_MAX); a Pop-up zone saved with none holds "Pop-up",
//           read as empty
//   L1 ...  a Label zone's words (text, line breaks kept, at most LABEL_TEXT_MAX)
// The layout's name is never written.
//
//   ASSIST_SCOPES                 'layout' (every box) or 'zone' (one zone's boxes)
//   assistBoxes(layout, opts)     -> { boxes, write, budget } | { error }
//       the boxes, the refs Pepper may write (empty ones only for one box
//       asked for, or with fillEmpty: emptyAllowed()) and the answer's budget
//   assistData(layout, input, { name })   what the model is given
//   applyWords(layout, answer, input, opts)
//       -> { proposal: { layout }, changed, notes } | { error: 'problems' }
//       only label, title and text change; words equal to what the till
//       works out are stored empty; the layout's problems stay the same and
//       its warnings only go down
//   wordsOnly(a, b), checksKept(before, after), wroteWords(changed)

import {
  LABEL_MAX, LABEL_TEXT_MAX, buttonLabel, popupTitle, isPopup, actionOf, zoneLabel,
  normaliseTillLayout, layoutProblems, layoutWarnings,
} from './tillLayout.js'
import { applyBoxes, emptyAllowed, factSet, orderNotes, plainChars, clip, tokenBudget } from '../pepperAssist.js'
import { ASSISTANT_NAME } from '../assistant.js'

export const ASSIST_SCOPES = Object.freeze(['layout', 'zone'])

// What a Pop-up zone saved with no title holds (normaliseTillLayout()).
const POPUP_EMPTY = 'Pop-up'
const arr = v => (Array.isArray(v) ? v : [])

// buttonLabel()'s names, with the layout's own pop-ups.
const labelNames = (layout, names = {}) => ({
  items: names.items || {}, presets: arr(names.presets), tenders: arr(names.tenders), charges: arr(names.charges),
  popups: arr(layout?.zones).filter(isPopup),
})

// The name of what a button acts on, from the venue's setup and the layout:
// undefined when it acts on nothing, null when it can't be named (a dish not
// on the picked venue's menus, or no venue picked).
function actsOn(b, ctx) {
  if (b.action === 'item') return ctx.items[b.item_id]?.name ?? null
  if (b.action === 'discount_preset') return ctx.presets.find(p => p.id === b.preset_id)?.name ?? null
  if (b.action === 'charge') return ctx.charges.find(c => c.id === b.charge_id)?.name ?? null
  if (b.action === 'tender') return ctx.tenders.find(t => t.key === b.tender)?.label ?? null
  if (b.action === 'open_popup') {
    const p = ctx.popups.find(z => z.id === b.popup_id)
    return p ? popupTitle(p) : null
  }
  return undefined
}

// A pop-up's title as typed: '' when it has none ("Pop-up" on a Pop-up zone).
const ownTitle = z => (z.type === 'popup' ? (z.title && z.title !== POPUP_EMPTY ? z.title : '') : (z.title || ''))

/**
 * Every word box of a layout, in screen order, with what each shows now:
 * [{ ref, kind: 'button' | 'title' | 'label', zone, zref, button?, words
 *   (what the till shows), old (the words as stored, '' for none), max,
 *   empty, does?, on? (button), named (false: an empty button whose dish,
 *   discount, tender or charge the venue's setup doesn't name) }]
 */
export function layoutBoxes(layout, names = {}) {
  const ctx = labelNames(layout, names)
  const out = []
  let nb = 0, np = 0, nl = 0
  arr(layout?.zones).forEach((z, i) => {
    const zref = 'Z' + (i + 1)
    if (isPopup(z)) {
      const own = ownTitle(z)
      out.push({ ref: 'P' + ++np, kind: 'title', zone: z.id, zref, words: popupTitle(z), old: own, max: LABEL_MAX, empty: !own, named: true, popupZone: z.type === 'popup' })
    }
    for (const b of arr(z.buttons)) {
      const on = actsOn(b, ctx)
      out.push({
        ref: 'B' + ++nb, kind: 'button', zone: z.id, zref, button: b.id,
        words: buttonLabel(b, ctx), old: b.label || '', max: LABEL_MAX, empty: !b.label,
        does: actionOf(b.action)?.label || b.action, on, named: on !== null,
      })
    }
    if (z.type === 'label') {
      out.push({ ref: 'L' + ++nl, kind: 'label', zone: z.id, zref, words: z.text || '', old: z.text || '', max: LABEL_TEXT_MAX, empty: !z.text, named: true, n: nl })
    }
  })
  return out
}

/**
 * The boxes of an ask and the refs Pepper may write (2.0.1): scope 'layout'
 * covers every box, 'zone' the boxes of zoneId. An empty box is written only
 * when the zone asked for has that one box, or with fillEmpty; an empty
 * button whose dish, discount, tender or charge can't be named is never
 * written (Pepper would have to make a name up).
 * -> { boxes, write, budget } | { error: 'scope' | 'zone' | 'nothing' | 'empty' | 'too_long' }
 */
export function assistBoxes(layout, { scope, zoneId = null, fillEmpty = false, names = {} } = {}) {
  if (!ASSIST_SCOPES.includes(scope)) return { error: 'scope' }
  const boxes = layoutBoxes(layout, names)
  let asked = boxes
  if (scope === 'zone') {
    if (!arr(layout?.zones).some(z => z.id === zoneId)) return { error: 'zone' }
    asked = boxes.filter(b => b.zone === zoneId)
    if (!asked.length) return { error: 'zone' }
  }
  if (!asked.length) return { error: 'nothing' }
  const oneBox = scope === 'zone' && asked.length === 1
  const write = asked.filter(b => emptyAllowed(b, { oneBox, fillEmpty, empty: b.empty }) && (!b.empty || b.named)).map(b => b.ref)
  if (!write.length) return { error: asked.some(b => b.empty && b.named) ? 'empty' : 'nothing' }
  const budget = tokenBudget(boxes, write)
  if (budget == null) return { error: 'too_long' }
  return { boxes, write, budget }
}

/**
 * What the model is given: the layout's name and every zone in screen order
 * with its ref, kind and pop-up title, its buttons (ref, what each does, the
 * name of what it acts on, its words now and whether they are its own) and
 * a Label zone's words, each box with its limit; the refs to write. Never an
 * id or a price.
 */
export function assistData(layout, input, { name = '' } = {}) {
  const byZone = new Map()
  for (const b of input.boxes) {
    if (!byZone.has(b.zone)) byZone.set(b.zone, [])
    byZone.get(b.zone).push(b)
  }
  const zones = arr(layout?.zones).map((z, i) => {
    const boxes = byZone.get(z.id) || []
    const out = { ref: 'Z' + (i + 1), kind: zoneLabel(z.type) }
    if (z.type !== 'popup' && isPopup(z)) out.pop_up = true
    const title = boxes.find(b => b.kind === 'title')
    if (title) out.title = { ref: title.ref, words: title.words, max: title.max }
    const buttons = boxes.filter(b => b.kind === 'button')
    if (buttons.length) {
      out.buttons = buttons.map(b => ({
        ref: b.ref, does: b.does, ...(b.on ? { acts_on: b.on } : {}), words: b.words, own_words: !b.empty, max: b.max,
      }))
    }
    const text = boxes.find(b => b.kind === 'label')
    if (text) out.text = { ref: text.ref, words: text.words, max: text.max }
    return out
  })
  return { layout: String(name || ''), zones, write: input.write }
}

// A box's name in a note.
function boxName(b) {
  if (b.kind === 'button') return 'the "' + clip(b.words) + '" button'
  if (b.kind === 'title') return 'the title of the "' + clip(b.words) + '" pop-up'
  const first = b.words.split('\n')[0].trim()
  return first ? 'the label "' + clip(first) + '"' : 'label ' + b.n
}

// Pepper's words as a box takes them: one line for a button or a title, the
// lines kept for a label; cleaned (plainChars()) and trimmed as the designer
// stores them. A Pop-up zone's title "Pop-up" is no title.
function readWords(box, words) {
  const clean = plainChars(words)
  const value = box.kind === 'label' ? clean.trim() : clean.replace(/\s+/g, ' ').trim()
  return { value, empty: !value || (box.kind === 'title' && box.popupZone && value === POPUP_EMPTY), wasEmpty: box.empty }
}

// A layout without its words: what must come back exactly as sent.
function withoutWords(layout) {
  return {
    ...layout,
    zones: arr(layout?.zones).map(z => {
      const { title, text, ...rest } = z
      return rest.buttons ? { ...rest, buttons: rest.buttons.map(({ label, ...b }) => b) } : rest
    }),
  }
}

/** Whether two layouts differ only in button words, pop-up titles and label words. */
export function wordsOnly(a, b) {
  return JSON.stringify(withoutWords(a)) === JSON.stringify(withoutWords(b))
}

// A problem or warning by what it is about, not its words (a pop-up's title is in some).
const keysOf = list => arr(list).map(p => p.code + '|' + arr(p.zones).join(',') + '|' + (p.button || '')).sort()

/**
 * Whether new words keep the layout's checks: its problems the same, its
 * warnings the same or fewer (an empty label filled). -> null, or 'problems'.
 */
export function checksKept(before, after) {
  if (JSON.stringify(keysOf(layoutProblems(before))) !== JSON.stringify(keysOf(layoutProblems(after)))) return 'problems'
  const had = keysOf(layoutWarnings(before))
  for (const k of keysOf(layoutWarnings(after))) {
    const i = had.indexOf(k)
    if (i < 0) return 'problems'
    had.splice(i, 1)
  }
  return null
}

/**
 * The model's answer into a copy of the layout (2.3): the keep rule
 * (applyBoxes()), then words equal to what the till works out stored empty
 * (a button keeps following its dish's name; a zone shown as a pop-up its
 * kind's name), then the checks: only words changed, the problems the same
 * and the warnings no more.
 *   layout  the draft, normalised; input: assistBoxes()'s result
 *   opts    { brief, claims (claimWords()), names (as for assistBoxes()), name (the layout's) }
 * -> { proposal: { layout }, changed: [{ ref, kind, zone, button?, name }], notes } | { error: 'problems', notes }
 */
export function applyWords(layout, answer, input, { brief = '', claims = null, names = {}, name = '' } = {}) {
  const boxes = input.boxes
  const facts = factSet([...boxes.map(b => b.words), ...boxes.map(b => b.on || ''), brief, name])
  const r = applyBoxes(boxes, answer, { write: input.write, read: readWords, facts, claims, brief, where: 'the layout', name: boxName })

  const before = normaliseTillLayout(layout)
  const next = normaliseTillLayout(layout)
  const zoneOf = id => next.zones.find(z => z.id === id)
  for (const b of boxes) {
    if (!r.changed.has(b.ref)) continue
    const value = r.changed.get(b.ref)
    const z = zoneOf(b.zone)
    if (b.kind === 'button') z.buttons.find(x => x.id === b.button).label = value || null
    else if (b.kind === 'title') z.title = value || (z.type === 'popup' ? POPUP_EMPTY : null)
    else z.text = value
  }
  // Words the till would show anyway are stored empty, so they keep
  // following what they name (with the pop-ups' new titles).
  const ctx = labelNames(next, names)
  for (const b of boxes) {
    if (!r.changed.has(b.ref)) continue
    const z = zoneOf(b.zone)
    if (b.kind === 'button') {
      const btn = z.buttons.find(x => x.id === b.button)
      if (btn.label && btn.label === buttonLabel({ ...btn, label: null }, ctx)) btn.label = null
    } else if (b.kind === 'title' && z.type !== 'popup' && z.title && z.title === popupTitle({ ...z, title: null })) {
      z.title = null
    }
  }
  const proposal = normaliseTillLayout(next)
  const notes = orderNotes(r.notes)
  if (!wordsOnly(before, proposal) || checksKept(before, proposal)) return { error: 'problems', notes }

  // What changed, as stored.
  const stored = (l, b) => {
    const z = l.zones.find(x => x.id === b.zone)
    if (b.kind === 'button') return z.buttons.find(x => x.id === b.button).label || ''
    return b.kind === 'title' ? ownTitle(z) : z.text || ''
  }
  const changed = boxes.filter(b => r.changed.has(b.ref) && stored(before, b) !== stored(proposal, b))
    .map(b => ({ ref: b.ref, kind: b.kind, zone: b.zone, ...(b.button ? { button: b.button } : {}), name: boxName(b) }))
  return { proposal: { layout: proposal }, changed, notes }
}

// 'a', 'a and b', 'a, b and c'.
const andList = parts => (parts.length <= 1 ? (parts[0] || '') : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1])
const count = (n, one, many) => (n === 1 ? 'a ' + one : n + ' ' + many)

/** What Pepper wrote, for the designer's strip. */
export function wroteWords(changed) {
  const list = arr(changed)
  const n = kind => list.filter(c => c.kind === kind).length
  const parts = []
  if (n('button')) parts.push(count(n('button'), 'button', 'buttons'))
  if (n('title')) parts.push(count(n('title'), 'pop-up title', 'pop-up titles'))
  if (n('label')) parts.push(count(n('label'), 'label', 'labels'))
  return ASSISTANT_NAME + ' wrote new words for ' + (andList(parts) || 'the layout') + '. Not saved: check them in the preview, then Save.'
}
