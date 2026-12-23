// The Side menu page's rules and words: the menu as a tree, where a page
// lands when it is dragged, and what the page says about it all. Relative
// imports only: api/test/shell-side-menu-words.test.mjs reads this file.
//
// An item is a row of nav_items (GET /api/nav/items): a section, or a page (a
// link). The first level is the rail: each entry there has a key, the ones
// that don't fit are under More. A page inside another shows under it.

import { railSections } from '../layout/railRule.js'

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const n = (c, one, many = one + 's') => c + ' ' + (c === 1 ? one : many)

const childrenOf = (items, parentId) => items.filter(i => (i.parent_id ?? null) === (parentId ?? null)).sort((a, b) => a.sort_order - b.sort_order)

export function treeOf(items, parentId = null) {
  return childrenOf(items, parentId).map(i => ({ ...i, children: treeOf(items, i.id) }))
}

/** Everything inside an entry, in the menu's order, with how deep it is: [{ node, depth }]. */
export function rowsIn(node, depth = 0) {
  return (node.children || []).flatMap(c => [{ node: c, depth }, ...rowsIn(c, depth + 1)])
}

/** The pages in an entry, itself included when it is one. */
export const pagesIn = node => (node.kind === 'section' ? 0 : 1) + rowsIn(node).filter(r => r.node.kind !== 'section').length

/** The first-level entries the rail draws, in order: one with no page in it has no key. */
export const shownIds = tree => new Set(railSections(tree).map(s => s.node.id))

// ── Moving ──────────────────────────────────────────────────

const isUnder = (items, id, rootId) => {
  for (let at = items.find(i => i.id === id); at; at = items.find(i => i.id === at.parent_id)) if (at.id === rootId) return true
  return false
}

/**
 * Where `id` goes when it is dropped on `overId`: that row's place. With
 * `into`, at the end of that section. `rows`: the ids as they are on screen,
 * so a page dragged down past another lands after it.
 *   { parent_id, ids }           another order in the same place (PATCH /nav/items/reorder)
 *   { id, parent_id, index }     another place (PATCH /nav/items/:id/reparent)
 *   null                         nothing changes, or it can't go there
 */
export function moveTo(items, id, overId, { into = false, rows = [] } = {}) {
  const item = items.find(i => i.id === id), over = items.find(i => i.id === overId)
  if (!item || !over || id === overId || isUnder(items, overId, id)) return null
  const from = item.parent_id ?? null
  if (into) return from === over.id ? null : { id, parent_id: over.id, index: childrenOf(items, over.id).length }
  const parent = over.parent_id ?? null
  const ids = childrenOf(items, parent).map(i => i.id)
  if (parent === from) {
    const next = ids.filter(x => x !== id)
    next.splice(ids.indexOf(overId), 0, id)
    return { parent_id: parent, ids: next }
  }
  const down = rows.indexOf(id) >= 0 && rows.indexOf(id) < rows.indexOf(overId)
  return { id, parent_id: parent, index: ids.indexOf(overId) + (down ? 1 : 0) }
}

/** The items after a move, as the server will have them: the page shows it at once. */
export function moved(items, move) {
  if (move.ids) return items.map(i => (move.ids.includes(i.id) ? { ...i, sort_order: move.ids.indexOf(i.id) } : i))
  const ids = childrenOf(items, move.parent_id).map(i => i.id).filter(x => x !== move.id)
  ids.splice(Math.min(move.index, ids.length), 0, move.id)
  return items.map(i => (i.id === move.id ? { ...i, parent_id: move.parent_id, sort_order: ids.indexOf(i.id) } : ids.includes(i.id) ? { ...i, sort_order: ids.indexOf(i.id) } : i))
}

/** The places a page can be put: the sections, then each page in them, and never inside itself. [{ value, label, group }] */
export function placesFor(tree, id = null) {
  const out = []
  const walk = (node, group) => {
    if (node.id === id) return
    out.push({ value: node.id, label: (node.kind === 'section' ? 'In ' : 'Under ') + node.label, group })
    for (const c of node.children) walk(c, group)
  }
  for (const s of tree) walk(s, s.label)
  return out
}

// ── Words ───────────────────────────────────────────────────

/** The sentence under Side menu. keys: how many fit on this screen. */
export function menuSentence(tree, keys) {
  if (!tree.length) return 'The menu is empty.'
  const shown = shownIds(tree).size
  const sections = tree.filter(t => t.kind === 'section')
  const pages = sections.reduce((sum, t) => sum + pagesIn(t), 0), alone = tree.length - sections.length
  return n(pages, 'page') + ' in ' + n(sections.length, 'section') + (alone ? ', and ' + alone + ' on ' + (alone === 1 ? 'its' : 'their') + ' own' : '') + '. '
    + (shown > keys ? 'The first ' + keys + ' have a key on the left, the rest are under More.' : 'Each has a key on the left.')
}

/** Who an entry is hidden from, or ''. */
export function hiddenWords(node, roles) {
  const ids = node.hidden_role_ids || []
  if (!ids.length) return ''
  const on = roles.filter(r => r.is_active !== false)
  if (on.length && on.every(r => ids.includes(r.id))) return 'Hidden from everyone'
  const names = roles.filter(r => ids.includes(r.id)).map(r => r.label)
  return 'Hidden from ' + (names.length && names.length < 3 ? list(names) : n(ids.length, 'role'))
}

/** What is asked before an entry comes off the menu: { title, text, yes }. `here`: this page's own address. */
export function removeWords(node, here = '/nav-designer') {
  const inside = rowsIn(node).filter(r => r.node.kind !== 'section').map(r => r.node)
  const all = [node, ...inside]
  const text = (inside.length ? (inside.length < 4 ? list(inside.map(p => p.label)) : 'The ' + inside.length + ' pages in it') + ' ' + (inside.length === 1 ? 'goes' : 'go') + ' too. ' : '')
    + (all.length > 1 || node.kind !== 'section' ? "Nobody finds " + (inside.length ? 'them' : 'it') + ' on the menu or by searching any more. You can add ' + (inside.length ? 'them' : 'it') + ' back with Add a page.' : 'It has no pages in it.')
    + (all.some(p => p.route === here) ? ' Side menu, this page, is one of them.' : '')
  return { title: 'Take ' + node.label + ' off the menu?', text, yes: 'Yes, take it off' }
}
