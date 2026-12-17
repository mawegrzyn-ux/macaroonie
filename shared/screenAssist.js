// shared/screenAssist.js (screens): Pepper writes a menu screen board's words
// in the board designer (the Pepper in the designers spec, 2.4; the pattern
// in shared/pepperAssist.js). Pure: no model call and no database. The
// service (api/src/services/screenAssistAi.js) gives it the board as the
// designer sent it, normalised (normalizeBoard()), and the group's menus the
// designer shows (live or draft), read through loadMenuVersions(); the
// designer (admin/src/pages/ScreenDesigner.jsx) shows what changed.
//
// The boxes (refs, never ids), in the board's block order:
//   H1 ...  a heading block's words (opts.text, lines kept)
//   T1 ...  a text block's words (opts.text, lines kept)
//   K1 ...  a scrolling text block's words (opts.text, one line)
//   M1 ...  a menu block's title (opts.title), only while it shows (show_title
//           not false); empty, the block shows its section's name, or nothing
//           for a block of picked dishes
//   O1p, O1r ...  an order status block's column titles (preparing_title,
//           ready_title), only for the columns the block shows (orderShow());
//           missing, the screen shows "Preparing" or "Ready", empty no title:
//           both are empty for the rule (2.0.1)
// Limits are WORD_LIMITS (shared/screenLayout.js), the save's own. Never
// written: the price block's "from" word, the status words, the sold out
// words, the board's name, dish blocks (the menu's words), Store status
// blocks and every other setting.
//
//   ASSIST_SCOPES                 'board' (every box) or 'block' (one block's boxes)
//   boardBoxes(layout, { menus }) every word box with what it shows now
//   assistBoxes(layout, opts)     -> { boxes, write, budget } | { error }
//       the boxes, the refs Pepper may write (empty ones only for one box
//       asked for, or with fillEmpty: emptyAllowed()) and the answer's budget
//   assistData(layout, input, { name, brand })   what the model is given
//   applyWords(layout, answer, input, opts)
//       -> { proposal: { layout }, changed, notes } | { error: 'problems', notes }
//       only the listed keys of the listed blocks change; the block list,
//       its order and every other key come back as sent
//   wordsOnly(a, b, boxes), wroteWords(changed)

import { WORD_LIMITS, BLOCK_DEFAULTS, orderShow, boardContext, menuBlockItems, normalizeBoard } from './screenLayout.js'
import { applyBoxes, emptyAllowed, factSet, orderNotes, plainChars, clip, tokenBudget } from './pepperAssist.js'
import { ASSISTANT_NAME } from './assistant.js'

export const ASSIST_SCOPES = Object.freeze(['board', 'block'])

/** Picked dishes a menu block's box names for the model, at most. */
export const LISTED_MAX = 12

const arr = v => (Array.isArray(v) ? v : [])
const asWords = v => (v == null ? '' : String(v))
// A size from a block's options, as the renderer reads it (num() there).
const sizeOf = (v, dflt) => {
  const n = Number(v)
  return Number.isFinite(n) && n >= 6 ? Math.min(n, 1200) : dflt
}
// Characters that fit across w px at a font size: the ticker's own estimate
// (renderBlockInner(): text.length x size x 0.55).
const across = (w, size) => Math.max(1, Math.floor(w / (size * 0.55)))
// Lines that fit down h px at a font size (line height about 1.2).
const down = (h, size) => Math.max(1, Math.floor(h / (size * 1.2)))

// The words a new heading or text block starts with (BLOCK_DEFAULTS): they
// show on the screen, so Pepper writes them like any words, told they are
// placeholders.
const PLACEHOLDERS = { heading: BLOCK_DEFAULTS.heading.opts.text, text: BLOCK_DEFAULTS.text.opts.text }

// The kinds of box: its ref letter, the option it writes, what the model and the notes call it.
const KIND = {
  heading:      { letter: 'H', what: 'heading', lines: true },
  text:         { letter: 'T', what: 'text', lines: true },
  ticker:       { letter: 'K', what: 'scrolling text', lines: false },
  menu_title:   { letter: 'M', what: 'menu title', lines: false },
  order_title:  { letter: 'O', what: 'order status column title', lines: false },
}

/**
 * Every word box of a board, in block order:
 * [{ ref, kind, block (the block's id), key, n (the kind's number), max,
 *    words (what the screen shows: the box's own words, else what shows in
 *    their place, '' for nothing), old (the words as stored, '' for none),
 *    own (the words are the box's own), empty, column? ('preparing' |
 *    'ready'), placeholder?, caps?, w, h, font, fit, listing? }]
 * menus: the group's menus as loadMenuVersions() gives them, which name a
 * menu block's section or picked dishes; a menu, section or dish not in
 * them names nothing.
 */
export function boardBoxes(layout, { menus = [] } = {}) {
  const board = normalizeBoard(layout, layout?.width, layout?.height)
  const ctx = boardContext(board, { menus, width: board.width, height: board.height })
  const out = []
  const seen = { H: 0, T: 0, K: 0, M: 0, O: 0 }
  for (const b of board.blocks) {
    const o = b.opts || {}
    if (b.type === 'heading' || b.type === 'text' || b.type === 'ticker') {
      const kind = b.type
      const n = ++seen[KIND[kind].letter]
      const words = asWords(o.text)
      const font = sizeOf(o.size, BLOCK_DEFAULTS[kind].opts.size)
      out.push({
        ref: KIND[kind].letter + n, kind, block: b.id, key: 'text', n, max: WORD_LIMITS[b.type].text,
        words, old: words, own: !!words.trim(), empty: !words.trim(),
        ...(PLACEHOLDERS[kind] && words === PLACEHOLDERS[kind] ? { placeholder: true } : {}),
        ...(o.upper ? { caps: true } : {}),
        w: b.w, h: b.h, font,
        // A scrolling line: what shows at once (it moves, so it may be longer).
        fit: kind === 'ticker' ? across(b.w, font) : across(b.w, font) * down(b.h, font),
      })
    } else if (b.type === 'menu' && o.show_title !== false) {
      const n = ++seen.M
      const old = asWords(o.title)
      const named = !!ctx.menusById[o.menu_id]
      const items = named ? menuBlockItems(o, ctx) : null
      const section = named && o.source !== 'dishes' ? ctx.sectionsById[o.section_id] : null
      // An empty title shows the section's name (the renderer's own fallback).
      const shown = old.trim() ? old : (section && items ? asWords(section.title) : '')
      let listing = null
      if (items && o.source === 'dishes') listing = { dishes: items.slice(0, LISTED_MAX).map(it => asWords(it.name)) }
      else if (items && section) listing = { section: asWords(section.title) }
      const font = sizeOf(o.title_size, 56)
      out.push({
        ref: 'M' + n, kind: 'menu_title', block: b.id, key: 'title', n, max: WORD_LIMITS.menu.title,
        words: shown, old, own: !!old.trim(), empty: !old.trim(),
        w: b.w, h: b.h, font, fit: across(b.w, font), ...(listing ? { listing } : {}),
      })
    } else if (b.type === 'order_status') {
      const n = ++seen.O
      const show = orderShow(o)
      const side = show === 'both' && o.layout !== 'stacked'
      const font = sizeOf(o.title_size, 56)
      for (const column of ['preparing', 'ready']) {
        if (show !== 'both' && show !== column) continue
        const key = column + '_title'
        // Missing: the screen shows "Preparing" or "Ready"; empty: no title.
        const missing = o[key] == null
        const old = missing ? '' : asWords(o[key])
        const words = missing ? (column === 'preparing' ? 'Preparing' : 'Ready') : old
        const w = side ? Math.round(b.w / 2) : b.w
        out.push({
          ref: 'O' + n + column[0], kind: 'order_title', block: b.id, key, n, column, max: WORD_LIMITS.order_status[key],
          words, old, own: !missing && !!old.trim(), empty: !old.trim(),
          w, h: b.h, font, fit: across(w, font),
        })
      }
    }
  }
  return out
}

/**
 * The boxes of an ask and the refs Pepper may write (2.0.1): scope 'board'
 * covers every box, 'block' the boxes of blockId. An empty box is written
 * only when the block asked for has that one box, or with fillEmpty.
 * -> { boxes, write, budget } | { error: 'scope' | 'block' | 'nothing' | 'empty' | 'too_long' }
 */
export function assistBoxes(layout, { scope, blockId = null, fillEmpty = false, menus = [] } = {}) {
  if (!ASSIST_SCOPES.includes(scope)) return { error: 'scope' }
  const boxes = boardBoxes(layout, { menus })
  let asked = boxes
  if (scope === 'block') {
    asked = boxes.filter(b => b.block === blockId)
    if (!asked.length) return { error: 'block' }
  }
  if (!asked.length) return { error: 'nothing' }
  const oneBox = scope === 'block' && asked.length === 1
  const write = asked.filter(b => emptyAllowed(b, { oneBox, fillEmpty, empty: b.empty })).map(b => b.ref)
  if (!write.length) return { error: 'empty' }
  const budget = tokenBudget(boxes, write)
  if (budget == null) return { error: 'too_long' }
  return { boxes, write, budget }
}

/**
 * What the model is given: the brand, the board's name and size, and every
 * box in block order with its ref, what it is, its words now and whether
 * they are its own, its limit, the block's size and font size, a rough fit
 * in characters, and what a menu block lists (its section's name or up to
 * LISTED_MAX picked dishes' names); the refs to write. Never an id, a price,
 * an order or a venue.
 */
export function assistData(layout, input, { name = '', brand = '' } = {}) {
  const board = normalizeBoard(layout, layout?.width, layout?.height)
  return {
    brand: asWords(brand),
    board: { name: asWords(name), width: board.width, height: board.height },
    boxes: input.boxes.map(b => ({
      ref: b.ref,
      box: KIND[b.kind].what,
      ...(b.column ? { column: b.column === 'preparing' ? 'orders being prepared' : 'orders ready to collect' } : {}),
      words: b.words,
      own_words: b.own,
      ...(b.placeholder ? { placeholder: true } : {}),
      ...(b.caps ? { shown_in_capitals: true } : {}),
      ...(KIND[b.kind].lines ? { line_breaks: true } : {}),
      max: b.max,
      block_px: { w: b.w, h: b.h },
      font_px: b.font,
      fits_about: b.fit,
      ...(b.listing ? { lists: b.listing } : {}),
    })),
    write: input.write,
  }
}

// A box's name in a note.
function boxName(b) {
  const first = b.words.split('\n')[0].trim()
  if (b.kind === 'heading') return first ? 'the heading "' + clip(first) + '"' : 'heading ' + b.n
  if (b.kind === 'text') return first ? 'the text "' + clip(first) + '"' : 'text block ' + b.n
  if (b.kind === 'ticker') return first ? 'the scrolling text "' + clip(first) + '"' : 'scrolling text ' + b.n
  if (b.kind === 'menu_title') return first ? 'the menu title "' + clip(first) + '"' : 'the title of menu block ' + b.n
  return first ? 'the column title "' + clip(first) + '"' : 'the ' + (b.column === 'preparing' ? 'Being prepared' : 'Ready') + ' column\'s title'
}

// Pepper's words as a box takes them: lines kept for a heading or text (each
// line's spaces as one, at most one empty line between), one line for the
// rest; cleaned (plainChars()) and trimmed. Words equal to what the screen
// shows now are no change (an empty order status title written "Preparing").
function readWords(box, words) {
  const clean = plainChars(words)
  const value = KIND[box.kind].lines
    ? clean.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
    : clean.replace(/\s+/g, ' ').trim()
  return { value, same: value === box.words || value === box.old, empty: !value, wasEmpty: box.empty }
}

// A board with the boxes' keys taken out of their blocks: what must come
// back exactly as sent.
function withoutWords(board, boxes) {
  const keys = new Map()
  for (const b of arr(boxes)) {
    if (!keys.has(b.block)) keys.set(b.block, new Set())
    keys.get(b.block).add(b.key)
  }
  return {
    ...board,
    blocks: arr(board?.blocks).map(bl => {
      const drop = keys.get(bl.id)
      if (!drop) return bl
      return { ...bl, opts: Object.fromEntries(Object.entries(bl.opts || {}).filter(([k]) => !drop.has(k))) }
    }),
  }
}

/** Whether two boards differ only in the boxes' words (the block list, its order and every other key the same). */
export function wordsOnly(a, b, boxes) {
  return JSON.stringify(withoutWords(a, boxes)) === JSON.stringify(withoutWords(b, boxes))
}

/**
 * The model's answer into a copy of the board (2.4): the keep rule
 * (applyBoxes()) with the facts of every box's words, what the menu blocks
 * list, the board's name, the brand and the brief; then only the keys of the
 * boxes that changed are set, and the board must differ from the draft in
 * nothing else.
 *   layout  the draft, normalised; input: assistBoxes()'s result
 *   opts    { brief, claims (claimWords()), name (the board's), brand }
 * -> { proposal: { layout }, changed: [{ ref, kind, block, key, name }], notes } | { error: 'problems', notes }
 */
export function applyWords(layout, answer, input, { brief = '', claims = null, name = '', brand = '' } = {}) {
  const boxes = input.boxes
  const listed = boxes.flatMap(b => (b.listing ? [b.listing.section || '', ...arr(b.listing.dishes)] : []))
  const facts = factSet([...boxes.map(b => b.words), ...listed, name, brand, brief])
  const r = applyBoxes(boxes, answer, { write: input.write, read: readWords, facts, claims, brief, where: 'the board', name: boxName })

  const before = normalizeBoard(layout, layout?.width, layout?.height)
  const next = structuredClone(before)
  const changed = []
  for (const b of boxes) {
    if (!r.changed.has(b.ref)) continue
    const block = next.blocks.find(x => x.id === b.block)
    block.opts = { ...block.opts, [b.key]: r.changed.get(b.ref) }
    changed.push({ ref: b.ref, kind: b.kind, block: b.block, key: b.key, name: boxName(b) })
  }
  const notes = orderNotes(r.notes)
  if (!wordsOnly(before, next, boxes.filter(b => r.changed.has(b.ref)))) return { error: 'problems', notes }
  return { proposal: { layout: next }, changed, notes }
}

// 'a', 'a and b', 'a, b and c'.
const andList = parts => (parts.length <= 1 ? (parts[0] || '') : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1])
const count = (n, one, many) => (n === 1 ? 'a ' + one : n + ' ' + many)

/** What Pepper wrote, for the designer's strip. */
export function wroteWords(changed) {
  const list = arr(changed)
  const n = kind => list.filter(c => c.kind === kind).length
  const parts = []
  if (n('heading')) parts.push(count(n('heading'), 'heading', 'headings'))
  if (n('text')) parts.push(count(n('text'), 'text block', 'text blocks'))
  if (n('ticker')) parts.push(n('ticker') === 1 ? 'the scrolling text' : n('ticker') + ' scrolling texts')
  if (n('menu_title')) parts.push(count(n('menu_title'), 'menu title', 'menu titles'))
  if (n('order_title')) parts.push(count(n('order_title'), 'column title', 'column titles'))
  return ASSISTANT_NAME + ' wrote new words for ' + (andList(parts) || 'the board') + '. Not saved: check them on the board, then Save.'
}
