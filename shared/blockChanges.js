// shared/blockChanges.js
//
// What changed on one website page, block by block (website S3 part 3,
// decision 13): the Publish window's Show changes for a page, the home page
// or a location page, comparing the live copy's blocks with what Publish
// would put live (api/src/services/publishSvc.js publishChanges()). A plain
// list: which blocks were added, removed, changed, moved up or down, or
// moved into or out of a Columns or Tabs block. Which setting changed inside
// a block, and a side-by-side compare, are not here.
//
// Blocks are matched by id and walked in render order (each container's
// slots after it, as the builder's flattenBlocks() does), slots found
// through SLOT_FIELD (shared/blockAnchors.js). A block is compared with the
// one compare the lock rule and the publish status use (canonical(),
// shared/blockLocks.js), its id and the blocks inside its slots left out,
// so a change inside a Columns block is the child's, not the Columns
// block's. Moves count only among the blocks kept in the same place: a
// block added or removed above another doesn't move it.

import { SLOT_FIELD } from './blockAnchors.js'
import { canonical } from './blockLocks.js'

const slotsOf = b => {
  const f = SLOT_FIELD[b?.type]
  return f && Array.isArray(b.data?.[f]) ? b.data[f] : null
}

/** A block as the change list names it: its id, type and own name. */
const brief = b => ({ id: b.id, type: b.type || null, name: b.name || null })

/** A block's value for the compare: everything but its id and its children. */
function valueOf(b) {
  const { id: _id, ...rest } = b
  const f = SLOT_FIELD[b.type]
  if (f && Array.isArray(b.data?.[f])) {
    rest.data = { ...b.data, [f]: b.data[f].map(s => {
      const { blocks: _blocks, ...slot } = s || {}
      return slot
    }) }
  }
  return canonical(rest)
}

/** Every block of a tree once (the first of an id), in render order, with
 *  where it sits: parent '' (the page) or '<container id>/<slot id or place>'. */
function places(tree) {
  const out = new Map()
  const walk = (list, parent) => {
    const kept = []
    for (const b of Array.isArray(list) ? list : []) {
      if (!b || typeof b !== 'object' || b.id == null || out.has(b.id)) continue
      const at = { block: b, parent, index: kept.length }
      kept.push(b.id)
      out.set(b.id, at)
      ;(slotsOf(b) || []).forEach((s, i) => walk(s?.blocks, b.id + '/' + (s?.id ?? i)))
    }
  }
  walk(tree, '')
  return out
}

/** Positions not in a longest increasing run of `seq` (each a list index). */
function outOfOrder(seq) {
  // Patience sorting: tails[k] holds the index (into seq) ending the best run of length k + 1.
  const tails = [], prev = new Array(seq.length).fill(-1)
  for (let i = 0; i < seq.length; i++) {
    let lo = 0, hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (seq[tails[mid]] < seq[i]) lo = mid + 1
      else hi = mid
    }
    if (lo > 0) prev[i] = tails[lo - 1]
    tails[lo] = i
  }
  const inRun = new Set()
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) inRun.add(i)
  return seq.map((_, i) => i).filter(i => !inRun.has(i))
}

/**
 * The block changes from `before` (the live page's blocks) to `after` (what
 * Publish would put live):
 *   added, removed, changed   [{ id, type, name }]
 *   moved                     [{ id, type, name, dir: 'up' | 'down' }] within the same place
 *   parentChanged             [{ id, type, name, from, to }]: moved into, out of or
 *                             between Columns and Tabs blocks; from / to are the
 *                             container ({ id, type, name }) or null for the page
 *   count                     how many changes in all
 */
export function pageBlockChanges(before, after) {
  const was = places(before), now = places(after)
  const container = (map, parent) => {
    if (!parent) return null
    const c = map.get(parent.slice(0, parent.lastIndexOf('/')))
    return c ? brief(c.block) : null
  }
  const added = [], removed = [], changed = [], moved = [], parentChanged = []
  for (const [id, n] of now) {
    const w = was.get(id)
    if (!w) { added.push(brief(n.block)); continue }
    if (valueOf(w.block) !== valueOf(n.block)) changed.push(brief(n.block))
    if (w.parent !== n.parent) parentChanged.push({ ...brief(n.block), from: container(was, w.parent), to: container(now, n.parent) })
  }
  for (const [id, w] of was) if (!now.has(id)) removed.push(brief(w.block))

  // Moves: in each place, the blocks kept there, in their new order, with
  // their old order among themselves; those outside the longest run that
  // keeps its order moved.
  const groups = new Map()
  for (const [id, n] of now) {
    const w = was.get(id)
    if (!w || w.parent !== n.parent) continue
    if (!groups.has(n.parent)) groups.set(n.parent, [])
    groups.get(n.parent).push({ id, block: n.block, newAt: n.index, oldAt: w.index })
  }
  for (const list of groups.values()) {
    list.sort((a, b) => a.newAt - b.newAt)
    const oldRank = new Map([...list].sort((a, b) => a.oldAt - b.oldAt).map((x, i) => [x.id, i]))
    const seq = list.map(x => oldRank.get(x.id))
    for (const i of outOfOrder(seq)) {
      moved.push({ ...brief(list[i].block), dir: i < seq[i] ? 'up' : 'down' })
    }
  }
  const count = added.length + removed.length + changed.length + moved.length + parentChanged.length
  return { added, removed, changed, moved, parentChanged, count }
}
