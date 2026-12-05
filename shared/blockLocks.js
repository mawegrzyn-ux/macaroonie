// shared/blockLocks.js
//
// Locked website blocks (website builder step E3, decision 2): a block with
// locked: true, and everything inside it, can't be changed, moved out of the
// page or deleted except by an owner or an admin, who also are the only ones
// to lock or unlock one. The page builder greys a locked block's controls
// (lockedIds()); the API refuses a save that changes one
// (lockedChanges(), routes/website.js), so the rule holds whatever sent it.

import { SLOT_FIELD } from './blockAnchors.js'

/** The roles that lock and unlock blocks. */
export const LOCK_ROLES = Object.freeze(['owner', 'admin'])
export const canLockBlocks = role => LOCK_ROLES.includes(role)

function eachBlock(blocks, fn, insideLocked = false) {
  for (const b of Array.isArray(blocks) ? blocks : []) {
    if (!b || typeof b !== 'object') continue
    fn(b, insideLocked)
    const f = SLOT_FIELD[b.type]
    const slots = f && Array.isArray(b.data?.[f]) ? b.data[f] : []
    for (const s of slots) eachBlock(s?.blocks, fn, insideLocked || !!b.locked)
  }
}

/** The ids of locked blocks and of every block inside one. */
export function lockedIds(blocks) {
  const out = new Set()
  eachBlock(blocks, (b, inside) => { if (b.locked || inside) out.add(b.id) })
  return out
}

// JSON with object keys sorted and empty values left out, so a block read
// back from jsonb (keys reordered) compares equal to the same block sent.
function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']'
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).filter(k => v[k] != null).sort()
      .map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}'
  }
  return JSON.stringify(v ?? null)
}
const blockValue = b => canonical({ type: b.type, data: b.data || {}, name: b.name || null, hidden: !!b.hidden, locked: !!b.locked })

/**
 * What a save would do to locked blocks: [{ id, type, name, what }], what
 * being 'changed', 'removed' or 'locked' (a block locked by this save).
 * Moving a locked block, or blocks around it, is not a change.
 */
export function lockedChanges(before, after) {
  const was = new Map(), now = new Map()
  eachBlock(before, b => { if (b.locked) was.set(b.id, b) })
  eachBlock(after, b => { now.set(b.id, b) })
  const out = []
  for (const [id, b] of was) {
    const n = now.get(id)
    if (!n) out.push({ id, type: b.type, name: b.name || null, what: 'removed' })
    else if (blockValue(b) !== blockValue(n)) out.push({ id, type: b.type, name: b.name || null, what: n.locked ? 'changed' : 'unlocked' })
  }
  for (const [id, n] of now) {
    if (n.locked && !was.has(id)) out.push({ id, type: n.type, name: n.name || null, what: 'locked' })
  }
  return out
}

/** The words for a refused save. */
export function lockedChangesText(changes) {
  const n = changes.length
  return n === 1
    ? 'This page has a locked block that only an owner or an admin can change, unlock, lock or delete. Undo that change, or ask one of them.'
    : 'This page has ' + n + ' locked blocks that only an owner or an admin can change, unlock, lock or delete. Undo those changes, or ask one of them.'
}
