// shared/pos/tillReorder.js (till): a till layout's zones put in a new order
// from taps and sales (the Pepper in the designers spec, 2.3.1). Pure: no
// model call and no database. The server decides the order; Pepper only
// writes one line of reason per zone, which goes in the notes. The service
// (api/src/services/tillReorderAi.js) reads the figures and gives them here;
// the designer (admin/src/pages/TillLayoutDesigner.jsx) offers a zone only
// when canReorder() says it can move.
//
// What moves, zone by zone:
//   Buttons, Pop-up  dish buttons (action 'item') only, and only among dish
//                    buttons of the same size: every other button keeps its
//                    place in the list, so packCells() gives every slot the
//                    same page and cell (Pay stays where a hand goes for it)
//   Categories       the picked list (sections); none picked: nothing
//   Menus            the picked list (menu_ids), by taps only (Menu times is
//                    the zone's own switch, always first on the till)
//   Dishes, A category's dishes   never: their order is the menu's
// A zone whose When more than fits is Hide the rest moves only when nothing
// is left out (a new order would change which buttons show at all).
//
// The order: each button's taps (heat map cells, keyed by zone id and cell)
// and dishes sold on the tills (a Categories zone: its dishes' sum); By
// 'both' adds a button's share of the zone's taps to its share of the
// zone's sales, so neither swamps the other. A figure with fewer than
// REORDER_MIN counted in the zone is noise and isn't used; a zone with no
// figure left isn't moved. A stable sort, highest first: ties, and buttons
// with nothing counted, keep their old order after the counted ones.
//
//   REORDER_DAYS, REORDER_BY, REORDER_SCOPES, REORDER_MIN, REASON_MAX
//   canReorder(zone) -> null | why        whether a zone's shape lets it move
//   reorderZones(layout) -> [{ zone, ref, why }]   every zone with buttons to order
//   reorderLayout(layout, { taps, sold, sectionOf, by, zoneIds, savedIds, min })
//       -> { layout, moved: [...], left: [{ zone, ref, why, uses? }] }
//   checkReorder(before, after) -> [{ zone (null: the layout), why }]
//   reorderData(layout, result, { names, by, days, taps })   what the model is given (refs, never ids)
//   applyReasons(layout, result, answer, { by, days, claims, data })
//       -> { changed, notes }   the reasons through applyBoxes(), else plainReason()
//   plainReason(by, days, uses), leftNote(layout, left, { by, days }), leftNotes(), wroteOrder(changed), isOrder(changed)

import {
  packCells, leftOutButtons, layoutProblems, layoutWarnings, normaliseTillLayout, isPopup, popupTitle, zoneLabel,
} from './tillLayout.js'
import { TAPS_KEEP_DAYS } from './tillTaps.js'
import { layoutBoxes } from './tillLayoutAssist.js'
import { applyBoxes, factSet } from '../pepperAssist.js'
import { ASSISTANT_NAME } from '../assistant.js'

export const REORDER_DAYS = Object.freeze([7, 30, TAPS_KEEP_DAYS])
export const REORDER_BY = Object.freeze(['taps', 'sales', 'both'])
export const REORDER_SCOPES = Object.freeze(['layout', 'zone'])
/** A figure with fewer than this counted in a zone over the days is noise. */
export const REORDER_MIN = 20
/** A reason's characters at most. */
export const REASON_MAX = 160
// The buttons each zone shows first, before and after, for the model.
const SHOWN = 5

const arr = v => (Array.isArray(v) ? v : [])
const BUTTON_ZONES = ['buttons', 'popup']
// Zones whose buttons the tills count (TAP_ZONES): the ones a note can be about.
const ORDER_ZONES = ['buttons', 'popup', 'categories', 'menus', 'items', 'category']
// The picked list of a Categories or Menus zone.
const LIST_OF = { categories: 'sections', menus: 'menu_ids' }

// A dish button's size as a key: dish buttons swap only within one size.
const sizeOf = b => b.w + 'x' + b.h

// The cells of a Categories or Menus zone on the till: its picked list,
// and Menu times first in a Menus zone with the switch on (1 x 1 each).
const listCells = z => Array.from({ length: arr(z[LIST_OF[z.type]]).length + (z.type === 'menus' && z.times_button ? 1 : 0) }, () => ({ w: 1, h: 1 }))

/**
 * Whether a zone's shape lets it be put in a new order (the figures aside):
 * null when it can, else why not: 'menu_order' (Dishes and A category's
 * dishes follow the menu), 'no_list' (Categories or Menus with none picked:
 * the till shows the menu's own order), 'one' (fewer than two to order:
 * two dish buttons of one size, or two picked), 'hidden' (Hide the rest
 * leaves some out), 'none' (a zone with no buttons to order).
 */
export function canReorder(zone) {
  const t = zone?.type
  if (t === 'items' || t === 'category') return 'menu_order'
  if (BUTTON_ZONES.includes(t)) {
    const sizes = {}
    for (const b of arr(zone.buttons)) if (b.action === 'item') sizes[sizeOf(b)] = (sizes[sizeOf(b)] || 0) + 1
    if (!Object.values(sizes).some(n => n >= 2)) return 'one'
    return leftOutButtons(zone).length ? 'hidden' : null
  }
  if (LIST_OF[t]) {
    const list = zone[LIST_OF[t]]
    if (!Array.isArray(list)) return 'no_list'
    if (list.length < 2) return 'one'
    if (zone.overflow === 'hide' && packCells(listCells(zone), zone).hidden) return 'hidden'
    return null
  }
  return 'none'
}

/** Every zone with buttons to order, in screen order: [{ zone (id), ref ('Z1' ...), why (null: it can move) }]. */
export function reorderZones(layout) {
  return arr(layout?.zones).map((z, i) => ({ zone: z.id, ref: 'Z' + (i + 1), why: canReorder(z) }))
    .filter(r => r.why !== 'none')
}

// What a zone's order is made of: [{ key (its tap cell), dish? (a dish
// button's dish), at? (its index in the zone's buttons) }], and how to put
// a new order of them back.
function entriesOf(z) {
  if (BUTTON_ZONES.includes(z.type)) {
    return z.buttons.map((b, at) => ({ key: b.id, dish: b.action === 'item' ? b.item_id : null, at, size: sizeOf(b) })).filter(e => e.dish)
  }
  return arr(z[LIST_OF[z.type]]).map(id => ({ key: id }))
}

// A stable sort, highest score first: ties (and nothing counted) keep their order.
const ranked = (list, score) => list.map((e, i) => ({ e, i, s: score(e) })).sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.e)

/**
 * A zone's new order (see the file's header), or why it stays: -> { order:
 * [key] (the zone's order as keys: buttons by id, a list by its ids), uses:
 * { taps, sales }, figures: { [key]: { taps, sold } }, totals } | { why }.
 */
function zoneOrder(z, { taps, sold, sectionSold, by, min }) {
  const useTaps = by !== 'sales'
  const useSales = by !== 'taps' && z.type !== 'menus'
  if (!useTaps && !useSales) return { why: 'menus_taps' }
  const entries = entriesOf(z)
  const cells = taps?.[z.id] || {}
  const figures = {}
  let T = 0, S = 0
  for (const e of entries) {
    const t = Number(cells[e.key]) || 0
    const s = z.type === 'categories' ? (sectionSold[e.key] || 0) : e.dish ? (Number(sold?.[e.dish]) || 0) : 0
    figures[e.key] = { taps: t, sold: s }
    T += t
    S += s
  }
  const uses = { taps: useTaps && T >= min, sales: useSales && S >= min }
  if (!uses.taps && !uses.sales) return { why: 'few', uses: { taps: useTaps, sales: useSales } }
  const score = e => (uses.taps ? figures[e.key].taps / T : 0) + (uses.sales ? figures[e.key].sold / S : 0)
  let order
  if (BUTTON_ZONES.includes(z.type)) {
    // Each size's dish buttons in their own places, in a new order among themselves.
    const ids = z.buttons.map(b => b.id)
    const bySize = {}
    for (const e of entries) (bySize[e.size] ||= []).push(e)
    for (const list of Object.values(bySize)) {
      const next = ranked(list, score)
      list.forEach((slot, i) => { ids[slot.at] = next[i].key })
    }
    order = ids
  } else {
    order = ranked(entries, score).map(e => e.key)
  }
  return { order, uses, figures, totals: { taps: T, sold: S } }
}

// The zone with its list in the given order (keys as zoneOrder() gives them).
function withOrder(z, order) {
  if (BUTTON_ZONES.includes(z.type)) {
    const byId = new Map(z.buttons.map(b => [b.id, b]))
    return { ...z, buttons: order.map(id => byId.get(id)) }
  }
  return { ...z, [LIST_OF[z.type]]: [...order] }
}
const orderNow = z => (BUTTON_ZONES.includes(z.type) ? z.buttons.map(b => b.id) : [...arr(z[LIST_OF[z.type]])])

/**
 * The layout with its zones in a new order from the figures:
 *   taps       { [zone id]: { [cell]: taps } } (heatOf()'s zones, every till)
 *   sold       { [dish id]: quantity sold on the tills }
 *   sectionOf  { [dish id]: section id } (a Categories zone's dishes)
 *   by         'taps' | 'sales' | 'both'; days, for the notes
 *   zoneIds    the zones asked about (null: every zone)
 *   savedIds   the zone ids of the saved layout (a zone added since has no
 *              taps yet and isn't moved); null: every zone was saved
 *   min        REORDER_MIN
 * -> { layout (normalised; as sent where nothing moved), moved: [{ zone,
 *      ref, type, count (buttons that changed place), before, after (keys),
 *      uses, figures, totals }], left: [{ zone, ref, why, uses? }] }
 * whys: canReorder()'s, 'new', 'few', 'same', 'menus_taps' (By Sales on a
 * Menus zone), 'check' (the new order didn't pass checkReorder()).
 */
export function reorderLayout(layout, { taps = {}, sold = {}, sectionOf = {}, by = 'taps', zoneIds = null, savedIds = null, min = REORDER_MIN } = {}) {
  const before = normaliseTillLayout(layout)
  const sectionSold = {}
  for (const [dish, s] of Object.entries(sectionOf || {})) sectionSold[s] = (sectionSold[s] || 0) + (Number(sold?.[dish]) || 0)
  const saved = savedIds ? new Set(savedIds) : null
  const moved = []
  const left = []
  const zones = before.zones.map((z, i) => {
    const ref = 'Z' + (i + 1)
    if ((zoneIds && !zoneIds.includes(z.id)) || !ORDER_ZONES.includes(z.type)) return z
    const why = canReorder(z)
    if (why) { left.push({ zone: z.id, ref, why }); return z }
    if (saved && !saved.has(z.id)) { left.push({ zone: z.id, ref, why: 'new' }); return z }
    const r = zoneOrder(z, { taps, sold, sectionSold, by, min })
    if (r.why) { left.push({ zone: z.id, ref, why: r.why, ...(r.uses ? { uses: r.uses } : {}) }); return z }
    const now = orderNow(z)
    const count = r.order.filter((k, j) => k !== now[j]).length
    if (!count) { left.push({ zone: z.id, ref, why: 'same' }); return z }
    moved.push({ zone: z.id, ref, type: z.type, count, before: now, after: r.order, uses: r.uses, figures: r.figures, totals: r.totals })
    return withOrder(z, r.order)
  })
  let next = normaliseTillLayout({ ...before, zones })
  // The backstop (none should fail): a zone that fails the check goes back
  // as sent; anything wrong with the layout as a whole puts every zone back.
  let kept = moved
  const bad = checkReorder(before, next)
  if (bad.length) {
    let back = new Set(bad.some(b => !b.zone) ? moved.map(m => m.zone) : bad.map(b => b.zone))
    next = normaliseTillLayout({ ...next, zones: next.zones.map((z, i) => (back.has(z.id) ? before.zones[i] : z)) })
    if (checkReorder(before, next).length) {
      back = new Set(moved.map(m => m.zone))
      next = before
    }
    for (const m of moved) if (back.has(m.zone)) left.push({ zone: m.zone, ref: m.ref, why: 'check' })
    kept = moved.filter(m => !back.has(m.zone))
  }
  const at = id => before.zones.findIndex(z => z.id === id)
  left.sort((a, b) => at(a.zone) - at(b.zone))
  return { layout: next, moved: kept, left }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const sorted = list => [...list].sort()
const codes = list => new Set(arr(list).map(p => p.code))

/**
 * The proposal check (2.3.1, point 6), before and after normalised: each
 * zone that moved holds exactly the same buttons (or ids) as before;
 * everything else is as sent; in Buttons and Pop-up zones every button but
 * a dish button keeps its index, every slot keeps its size, packCells()
 * gives every slot the same page and cell and leftOutButtons() is the
 * same; layoutProblems() is empty and no new warning code appears.
 * -> [{ zone (null: the layout as a whole), why }], empty when it passes.
 */
export function checkReorder(before, after) {
  const out = []
  const bz = arr(before?.zones), az = arr(after?.zones)
  if (!same({ ...before, zones: null }, { ...after, zones: null }) || !same(bz.map(z => z.id), az.map(z => z.id))) {
    return [{ zone: null, why: 'other' }]
  }
  bz.forEach((b, i) => {
    const a = az[i]
    const key = BUTTON_ZONES.includes(b.type) ? 'buttons' : LIST_OF[b.type]
    if (!key) { if (!same(a, b)) out.push({ zone: b.id, why: 'other' }); return }
    if (!same({ ...b, [key]: null }, { ...a, [key]: null })) { out.push({ zone: b.id, why: 'other' }); return }
    const bl = b[key], al = a[key]
    if (!Array.isArray(bl) || !Array.isArray(al)) {
      if (!same(al, bl)) out.push({ zone: b.id, why: 'buttons' })
      return
    }
    if (bl.length !== al.length || !same(sorted(bl.map(x => JSON.stringify(x))), sorted(al.map(x => JSON.stringify(x))))) {
      out.push({ zone: b.id, why: 'buttons' })
      return
    }
    if (key !== 'buttons') return
    if (bl.some((x, j) => x.action !== 'item' && !same(x, al[j])) || al.some((x, j) => x.action !== 'item' && !same(x, bl[j]))) {
      out.push({ zone: b.id, why: 'function' })
      return
    }
    const cells = z => packCells(z.buttons.map(x => ({ w: x.w, h: x.h })), z)
    if (bl.some((x, j) => sizeOf(x) !== sizeOf(al[j])) || !same(cells(b), cells(a))) {
      out.push({ zone: b.id, why: 'cells' })
      return
    }
    if (!same(sorted(leftOutButtons(b).map(x => x.id)), sorted(leftOutButtons(a).map(x => x.id)))) out.push({ zone: b.id, why: 'left_out' })
  })
  if (out.length) return out
  if (layoutProblems(after).length) return [{ zone: null, why: 'problems' }]
  const had = codes(layoutWarnings(before))
  if ([...codes(layoutWarnings(after))].some(c => !had.has(c))) return [{ zone: null, why: 'warnings' }]
  return []
}

// ── Words: notes, the model's data, the reasons ──────────────────────

/** A zone as notes name it: Buttons, Buttons 2, the "Drinks" pop-up, Categories (pop-up "Food"). */
export function zoneWords(layout, z) {
  if (z.type === 'popup') return 'The "' + popupTitle(z) + '" pop-up'
  const same = arr(layout?.zones).filter(x => x.type === z.type)
  const n = same.length > 1 ? ' ' + (same.indexOf(z) + 1) : ''
  return zoneLabel(z.type) + n + (isPopup(z) && z.title ? ' (pop-up "' + z.title + '")' : '')
}

const daysWords = days => 'over the last ' + days + ' days'

/** The plain line made by code when Pepper's reason is missing or refused. */
export function plainReason(by, days, uses = null) {
  const t = uses ? uses.taps : by !== 'sales'
  const s = uses ? uses.sales : by !== 'taps'
  const what = t && s ? 'Most tapped and most sold first' : s ? 'Most sold on the tills first' : 'Most tapped first'
  return what + ', ' + daysWords(days) + '.'
}

const FIGURE_WORDS = { taps: 'taps', sales: 'dishes sold on the tills', both: 'taps or dishes sold on the tills' }

/** Why a zone was left as it was, as a note. */
export function leftNote(layout, left, { by, days }) {
  const z = arr(layout?.zones).find(x => x.id === left.zone)
  const name = z ? zoneWords(layout, z) : 'A zone'
  const what = z?.type === 'menus' ? 'menus' : z?.type === 'categories' ? 'categories' : 'dish buttons'
  const asked = left.uses ? (left.uses.taps && left.uses.sales ? 'both' : left.uses.sales ? 'sales' : 'taps') : by
  const why = {
    menu_order: 'its dishes keep the menu\'s order.',
    no_list: 'pick the ' + what + ' first to put them in your own order.',
    one: z?.type === 'categories' || z?.type === 'menus' ? 'fewer than two ' + what + ' picked to put in order.' : 'no two dish buttons of the same size to put in order (its other buttons keep their places).',
    hidden: 'some of its buttons don\'t fit and are left out (When more than fits is Hide the rest), so a new order would change which show.',
    new: 'added since the layout was saved, so it has no taps yet.',
    few: 'too few ' + FIGURE_WORDS[asked] + ' in ' + days + ' days to go by.',
    same: 'already in that order.',
    menus_taps: 'menus go by taps only, so Sales leaves them as they are.',
    check: 'left as it was: the new order didn\'t pass the layout\'s checks.',
  }[left.why] || 'left as it was.'
  return name + ': ' + why
}

// A button the names don't cover, by what it does only.
const UNNAMED = { item: 'a dish button', discount_preset: 'a discount button', charge: 'a charge button', tender: 'a payment button', open_popup: 'a pop-up button' }

/**
 * What the model is given: By, the days, and for each zone that moved its
 * ref, kind and pop-up title, what was counted in it, and its first five
 * buttons before and after, each with the words the till shows (with the
 * picked venue's names; a button the names don't cover by what it does
 * only) and its figures. Never an id, a price, money, a till or a person.
 *   names  tillNames()'s: { items, presets, tenders, charges, sections, menus }
 *   taps   reorderLayout()'s taps (the other buttons' taps, for context)
 * -> { by, days, zones, write }
 */
export function reorderData(layout, result, { names = {}, by, days, taps = {} } = {}) {
  const boxes = layoutBoxes(layout, names)
  const wordsOf = (z, key) => {
    if (BUTTON_ZONES.includes(z.type)) {
      const b = boxes.find(x => x.kind === 'button' && x.zone === z.id && x.button === key)
      if (!b) return 'a button'
      return b.empty && !b.named ? UNNAMED[z.buttons.find(x => x.id === key)?.action] || 'a button' : b.words
    }
    if (z.type === 'categories') return names.sections?.[key] || 'a category'
    return names.menus?.[key] || 'a menu'
  }
  const zones = result.moved.map(m => {
    const z = layout.zones.find(x => x.id === m.zone)
    const entry = key => {
      const f = m.figures[key]
      const out = { words: wordsOf(z, key) }
      if (m.uses.taps) out.taps = f ? f.taps : (Number(taps?.[z.id]?.[key]) || 0)
      if (m.uses.sales && f) out.sold = f.sold
      return out
    }
    const out = { ref: m.ref, kind: zoneLabel(z.type) }
    if (isPopup(z)) out.title = popupTitle(z)
    out.counted = { ...(m.uses.taps ? { taps: m.totals.taps } : {}), ...(m.uses.sales ? { sold: m.totals.sold } : {}) }
    out.before = m.before.slice(0, SHOWN).map(entry)
    out.after = m.after.slice(0, SHOWN).map(entry)
    return out
  })
  return { by, days, zones, write: result.moved.map(m => m.ref) }
}

// Numbers in words: 120, 4.5, 1,200.
const NUMBERS = /\d+(?:[.,]\d+)*/g

/**
 * Pepper's reasons into the notes (2.3.1): one line a zone, at most
 * REASON_MAX characters, through applyBoxes() (plainChars(), the fact
 * check, the claim check against the words Pepper was given) and a last
 * check that every number is one of the figures Pepper was given. A
 * missing or refused reason is plainReason(). The order never depends on
 * the answer.
 *   answer  { zones: [{ ref, reason }] }; data  reorderData()'s
 *   claims  claimWords() of the group's tags
 * -> { changed: [{ ref, kind: 'order', zone, moved, name }], notes: [string] } in zone order
 */
export function applyReasons(layout, result, answer, { by, days, claims = null, data } = {}) {
  const given = JSON.stringify(data ?? {})
  const figures = new Set([...given.matchAll(NUMBERS)].map(m => m[0]))
  for (let n = 1; n <= SHOWN; n++) figures.add(String(n))
  const boxes = result.moved.map(m => ({ ref: m.ref, words: '', old: '', max: REASON_MAX }))
  const said = { boxes: arr(answer?.zones).map(z => ({ ref: z?.ref, words: z?.reason })) }
  const r = applyBoxes(boxes, said, {
    write: boxes.map(b => b.ref), facts: factSet([given]), claims, brief: given, where: 'the figures',
    check: (box, value) => ([...value.matchAll(NUMBERS)].some(m => !figures.has(m[0])) ? 'number' : null),
  })
  const zoneOf = id => layout.zones.find(z => z.id === id)
  const lines = []
  for (const m of result.moved) {
    const z = zoneOf(m.zone)
    lines.push({ at: layout.zones.indexOf(z), text: zoneWords(layout, z) + ': ' + (r.changed.get(m.ref) || plainReason(by, days, m.uses)) })
  }
  for (const l of result.left) lines.push({ at: layout.zones.findIndex(z => z.id === l.zone), text: leftNote(layout, l, { by, days }) })
  const changed = result.moved.map(m => ({ ref: m.ref, kind: 'order', zone: m.zone, moved: m.count, name: zoneWords(layout, zoneOf(m.zone)) }))
  return { changed, notes: lines.sort((a, b) => a.at - b.at).map(l => l.text) }
}

/** The notes when nothing moved: every zone left as it was, with why. */
export function leftNotes(layout, result, { by, days }) {
  return result.left.map(l => leftNote(layout, l, { by, days }))
}

/** What Pepper did, for the designer's strip. */
export function wroteOrder(changed) {
  const n = arr(changed).filter(c => c.kind === 'order').length
  return ASSISTANT_NAME + ' put ' + (n === 1 ? 'a zone' : n + ' zones') + ' in a new order. Not saved: check it in the preview, then Save.'
}

/** Whether a proposal's changes are a new order (not words). */
export const isOrder = changed => arr(changed).some(c => c.kind === 'order')
