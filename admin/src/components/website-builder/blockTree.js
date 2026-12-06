// blockTree.js
//
// Pure helpers for working with the (potentially nested) home_blocks tree.
// A "tree" is the top-level block list. Some block types are containers
// whose slot list (SLOT_FIELD: `data.columns` for Columns, `data.tabs` for
// Tabs) is an array of { id, blocks: [...], ...extra } — each slot (a
// column or a tab) is its own ordered list of children. A parent inside a
// container is { kind: 'column', blockId, columnId } whatever the
// container type ("column" = slot).
//
// The page builder uses these to find / update / remove / move blocks
// anywhere in the tree without caring whether a block is at the top
// level or nested inside a column.

// ── Containers ───────────────────────────────────────────────

/** Container block type → the data field holding its slots (shared/blockAnchors.js). */
import { SLOT_FIELD } from '@shared/blockAnchors.js'
export { SLOT_FIELD }

/** A container block's slots ([{ id, blocks }]), or null for any other block. */
export function slotsOf(b) {
  const f = SLOT_FIELD[b?.type]
  return f && Array.isArray(b.data?.[f]) ? b.data[f] : null
}

function withSlots(b, slots) {
  return { ...b, data: { ...b.data, [SLOT_FIELD[b.type]]: slots } }
}

// ── Walking ──────────────────────────────────────────────────

// Return a flat array of every block in the tree, in render order.
export function flattenBlocks(tree) {
  const out = []
  const walk = (list) => {
    for (const b of list) {
      out.push(b)
      for (const col of slotsOf(b) || []) walk(col.blocks || [])
    }
  }
  walk(tree || [])
  return out
}

// Return { block, parent } where parent describes where the block lives.
//   parent is one of:
//     { kind: 'top' }                                 — top-level list
//     { kind: 'column', blockId, columnId }            — inside a column
// Returns null if not found.
export function findBlock(tree, id) {
  const search = (list, parent) => {
    for (const b of list) {
      if (b.id === id) return { block: b, parent }
      for (const col of slotsOf(b) || []) {
        const found = search(col.blocks || [], { kind: 'column', blockId: b.id, columnId: col.id })
        if (found) return found
      }
    }
    return null
  }
  return search(tree || [], { kind: 'top' })
}

// ── Mutating (immutably) ─────────────────────────────────────

// Apply a function to one block by id, returning a new tree.
export function patchBlock(tree, id, fn) {
  return mapTree(tree, (b) => b.id === id ? fn(b) : b)
}

export function patchBlockData(tree, id, data) {
  return patchBlock(tree, id, (b) => ({ ...b, data }))
}

export function replaceBlock(tree, id, next) {
  return patchBlock(tree, id, () => next)
}

// Walk the tree, calling fn on every block. The returned block replaces
// the original in the new tree. Children are walked AFTER the parent,
// using whatever object the parent returned (so updates propagate).
function mapTree(tree, fn) {
  return (tree || []).map(b => {
    const next = fn(b) || b
    const slots = slotsOf(next)
    if (slots) {
      return withSlots(next, slots.map(col => ({ ...col, blocks: mapTree(col.blocks || [], fn) })))
    }
    return next
  })
}

// Remove a block by id, returning a new tree. Container blocks are
// kept even if they end up empty.
export function removeBlock(tree, id) {
  const out = []
  for (const b of (tree || [])) {
    if (b.id === id) continue
    const slots = slotsOf(b)
    if (slots) {
      out.push(withSlots(b, slots.map(col => ({ ...col, blocks: removeBlock(col.blocks || [], id) }))))
    } else {
      out.push(b)
    }
  }
  return out
}

// Duplicate a block by id, inserting the dup right after it.
// The copy goes straight after the block. `copy` is the copy to insert
// (copyOfBlock()), so the caller knows its id and can select it; without
// one a copy is made here.
export function duplicateBlock(tree, id, copy = null) {
  return (tree || []).flatMap(b => {
    if (b.id === id) return [b, copy || copyOfBlock(b)]
    const slots = slotsOf(b)
    if (slots) return [withSlots(b, slots.map(col => ({ ...col, blocks: duplicateBlock(col.blocks || [], id, copy) })))]
    return [b]
  })
}

// A copy for Duplicate: fresh ids, and no anchor (an anchor names one place
// on the page; two blocks with it would give the page one id twice). A copy
// starts unlocked (step E3: only owners and admins lock), keeping its name.
export function copyOfBlock(block) {
  return cloneWithFreshIds(block, { clearAnchors: true, unlock: true })
}

// Deep-clone a block and assign fresh UUIDs to it and any nested blocks.
export function cloneWithFreshIds(block, { clearAnchors = false, unlock = false } = {}) {
  const data = structuredClone(block.data)
  if (clearAnchors && data && 'anchor_id' in data) data.anchor_id = ''
  const f = SLOT_FIELD[block.type]
  if (f && Array.isArray(data?.[f])) {
    const newIds = new Map()
    data[f] = data[f].map(col => {
      const id = crypto.randomUUID()
      if (col.id != null) newIds.set(String(col.id), id)
      return {
        ...col,
        id,
        // A tab's link anchor (tab.anchor) opens that tab: the copy's tabs get none.
        ...(clearAnchors && 'anchor' in col ? { anchor: '' } : {}),
        blocks: (col.blocks || []).map(child => cloneWithFreshIds(child, { clearAnchors, unlock })),
      }
    })
    // Columns' order on phones names columns by id: the copy's, by theirs.
    if (Array.isArray(data.mobile_order)) {
      data.mobile_order = data.mobile_order.map(id => newIds.get(String(id))).filter(Boolean)
    }
  }
  const out = { ...block, id: crypto.randomUUID(), data }
  if (unlock) delete out.locked
  return out
}

// ── Inserting ────────────────────────────────────────────────

// Insert `block` at index `at` in the parent identified by `parent`.
//   parent === null OR { kind: 'top' } → top level
//   parent === { kind: 'column', blockId, columnId }
export function insertAt(tree, parent, at, block) {
  if (!parent || parent.kind === 'top') {
    const next = (tree || []).slice()
    const idx = at == null ? next.length : Math.max(0, Math.min(next.length, at))
    next.splice(idx, 0, block)
    return next
  }
  if (parent.kind === 'column') {
    return mapTree(tree, (b) => {
      if (b.id !== parent.blockId) return b
      const newCols = (slotsOf(b) || []).map(col => {
        if (col.id !== parent.columnId) return col
        const blocks = (col.blocks || []).slice()
        const idx = at == null ? blocks.length : Math.max(0, Math.min(blocks.length, at))
        blocks.splice(idx, 0, block)
        return { ...col, blocks }
      })
      return withSlots(b, newCols)
    })
  }
  return tree
}

// ── Moving ───────────────────────────────────────────────────

// Move a block by ±1 within its current parent. No-op if at boundary.
export function moveWithinParent(tree, id, dir) {
  // Top level
  const topIdx = (tree || []).findIndex(b => b.id === id)
  if (topIdx >= 0) {
    const newIdx = topIdx + dir
    if (newIdx < 0 || newIdx >= tree.length) return tree
    const next = tree.slice()
    const [moved] = next.splice(topIdx, 1)
    next.splice(newIdx, 0, moved)
    return next
  }
  // Inside a column or tab
  return mapTree(tree, (b) => {
    const slots = slotsOf(b)
    if (!slots) return b
    let mutated = false
    const newCols = slots.map(col => {
      const idx = (col.blocks || []).findIndex(c => c.id === id)
      if (idx < 0) return col
      const newIdx = idx + dir
      if (newIdx < 0 || newIdx >= col.blocks.length) return col
      const blocks = col.blocks.slice()
      const [moved] = blocks.splice(idx, 1)
      blocks.splice(newIdx, 0, moved)
      mutated = true
      return { ...col, blocks }
    })
    return mutated ? withSlots(b, newCols) : b
  })
}

// Reorder within a single sortable list (top level OR a specific column).
export function reorderWithinParent(tree, parent, fromId, toId) {
  if (!parent || parent.kind === 'top') {
    const fromIdx = tree.findIndex(b => b.id === fromId)
    const toIdx   = tree.findIndex(b => b.id === toId)
    if (fromIdx < 0 || toIdx < 0) return tree
    const next = tree.slice()
    const [moved] = next.splice(fromIdx, 1)
    next.splice(toIdx, 0, moved)
    return next
  }
  if (parent.kind === 'column') {
    return mapTree(tree, (b) => {
      if (b.id !== parent.blockId) return b
      const newCols = (slotsOf(b) || []).map(col => {
        if (col.id !== parent.columnId) return col
        const blocks = col.blocks || []
        const fromIdx = blocks.findIndex(c => c.id === fromId)
        const toIdx   = blocks.findIndex(c => c.id === toId)
        if (fromIdx < 0 || toIdx < 0) return col
        const next = blocks.slice()
        const [moved] = next.splice(fromIdx, 1)
        next.splice(toIdx, 0, moved)
        return { ...col, blocks: next }
      })
      return withSlots(b, newCols)
    })
  }
  return tree
}

// ── Cross-container move ─────────────────────────────────────

// Move a block from one parent to another. Used by cross-container DnD.
// Returns the new tree.
export function moveAcrossParents(tree, id, fromParent, toParent, toIndex) {
  const found = findBlock(tree, id)
  if (!found) return tree
  const movedBlock = found.block
  const without = removeBlock(tree, id)
  return insertAt(without, toParent, toIndex, movedBlock)
}

// Convenience: read a parent's blocks list from the tree.
export function listForParent(tree, parent) {
  if (!parent || parent.kind === 'top') return tree
  if (parent.kind === 'column') {
    const found = findBlock(tree, parent.blockId)
    if (!found) return []
    const col = (slotsOf(found.block) || []).find(c => c.id === parent.columnId)
    return col?.blocks || []
  }
  return []
}

// Stable string key for a parent — used as @dnd-kit container id.
export function parentKey(parent) {
  if (!parent || parent.kind === 'top') return 'top'
  return `col:${parent.blockId}:${parent.columnId}`
}
// A second droppable for the same slot: a Tabs block's tab button (the
// slot body already uses parentKey, and dnd-kit ids must be unique).
export function tabKey(parent) {
  return `tab:${parent.blockId}:${parent.columnId}`
}
export function parseParentKey(key) {
  if (key === 'top') return { kind: 'top' }
  const m = /^(?:col|tab):([^:]+):(.+)$/.exec(key)
  if (!m) return null
  return { kind: 'column', blockId: m[1], columnId: m[2] }
}

// ── Stepping (website builder step E2) ───────────────────────

// Containers a block steps into with Move up and down: Columns. A Tabs block
// shows one tab at a time, so a block stepping into it could vanish from
// view: it steps past one (Move to puts a block into a tab).
const STEP_INTO = new Set(['columns'])

/**
 * Move up (dir -1) or down (+1) one step, through containers: past a
 * neighbour; into the Columns block next to it (its last column's end going
 * up, its first column's start going down); from one column to the next;
 * and out of the container at either end. A container never goes into
 * another. At the page's own ends: no change.
 */
export function stepMove(tree, id, dir) {
  const found = findBlock(tree, id)
  if (!found) return tree
  const { block, parent } = found
  const list = listForParent(tree, parent)
  const idx = list.findIndex(b => b.id === id)
  const isContainer = !!SLOT_FIELD[block.type]
  const neighbour = list[idx + dir]
  if (neighbour) {
    const slots = slotsOf(neighbour)
    if (slots && slots.length && !isContainer && STEP_INTO.has(neighbour.type)) {
      const slot = dir < 0 ? slots[slots.length - 1] : slots[0]
      const to = { kind: 'column', blockId: neighbour.id, columnId: slot.id }
      return moveAcrossParents(tree, id, parent, to, dir < 0 ? (slot.blocks || []).length : 0)
    }
    return moveWithinParent(tree, id, dir)
  }
  if (parent.kind === 'top') return tree
  const container = findBlock(tree, parent.blockId)
  if (!container) return tree
  const slots = slotsOf(container.block) || []
  const next = STEP_INTO.has(container.block.type) ? slots[slots.findIndex(s => s.id === parent.columnId) + dir] : null
  if (next) {
    return moveAcrossParents(tree, id, parent, { kind: 'column', blockId: parent.blockId, columnId: next.id },
      dir < 0 ? (next.blocks || []).length : 0)
  }
  const outer = container.parent
  const at = listForParent(tree, outer).findIndex(b => b.id === parent.blockId)
  return moveAcrossParents(tree, id, parent, outer, dir < 0 ? at : at + 1)
}

/** Whether stepMove() would move the block: only the page's first block can't go up, its last down. */
export function canStep(tree, id, dir) {
  const found = findBlock(tree, id)
  if (!found) return false
  if (found.parent.kind !== 'top') return true
  const idx = (tree || []).findIndex(b => b.id === id)
  return dir < 0 ? idx > 0 : idx < (tree || []).length - 1
}

/**
 * Where Move to can put a block: the page (its start or its end) and, for a
 * block that isn't a container, every column and tab on the page:
 * [{ key, parent, at, container, slot, slotIndex }] (at: 'start' or 'end').
 * The list the block is in now is marked current.
 */
export function moveTargets(tree, id) {
  const found = findBlock(tree, id)
  if (!found) return []
  const here = parentKey(found.parent)
  const out = [
    { key: 'top:start', parent: { kind: 'top' }, at: 'start', current: false },
    { key: 'top:end', parent: { kind: 'top' }, at: 'end', current: false },
  ]
  if (SLOT_FIELD[found.block.type]) return out
  for (const b of flattenBlocks(tree)) {
    const slots = slotsOf(b)
    if (!slots) continue
    slots.forEach((slot, slotIndex) => {
      const parent = { kind: 'column', blockId: b.id, columnId: slot.id }
      out.push({ key: parentKey(parent), parent, at: 'end', container: b, slot, slotIndex, current: parentKey(parent) === here })
    })
  }
  return out
}

/** Move a block to the start or end of a list (moveTargets()). */
export function moveToTarget(tree, id, target) {
  const found = findBlock(tree, id)
  if (!found || !target) return tree
  const without = removeBlock(tree, id)
  const at = target.at === 'start' ? 0 : listForParent(without, target.parent).length
  return insertAt(without, target.parent, at, found.block)
}
