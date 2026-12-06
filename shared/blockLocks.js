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

// Every block, with whether it is inside a locked block and how the blocks
// around it are shown (hidden, or shown on one device only): a locked block
// put inside a hidden Columns block is taken off the site without itself
// changing.
function eachBlock(blocks, fn, insideLocked = false, around = []) {
  for (const b of Array.isArray(blocks) ? blocks : []) {
    if (!b || typeof b !== 'object') continue
    fn(b, insideLocked, around)
    const f = SLOT_FIELD[b.type]
    const slots = f && Array.isArray(b.data?.[f]) ? b.data[f] : []
    const shown = (b.hidden ? 'hidden' : '') + '|' + JSON.stringify(b.data?.design?.visibility ?? null)
    const next = shown === '|null' ? around : [...around, shown]
    for (const s of slots) eachBlock(s?.blocks, fn, insideLocked || !!b.locked, next)
  }
}

/** The ids of locked blocks and of every block inside one. */
export function lockedIds(blocks) {
  const out = new Set()
  eachBlock(blocks, (b, inside) => { if (b.locked || inside) out.add(b.id) })
  return out
}

/** JSON with object keys sorted and empty (null or missing) values left
 *  out, so a value read back from jsonb (keys reordered, fields added since)
 *  compares equal to the same value sent or built fresh. The one compare: the
 *  lock rule here, and the website's publish status, identical publish and
 *  change list (api/src/services/publishSvc.js). */
export function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']'
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).filter(k => v[k] != null).sort()
      .map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}'
  }
  return JSON.stringify(v ?? null)
}
const blockValue = (b, around) => canonical({ type: b.type, data: b.data || {}, name: b.name || null, hidden: !!b.hidden, locked: !!b.locked, around })

/**
 * What a save would do to locked blocks: [{ id, type, name, what }], what
 * being 'changed', 'removed', 'unlocked' (a block this save unlocks, with
 * or without other changes) or 'locked' (a block locked by this save).
 * Moving a locked block, or blocks around it, is not a change, unless it
 * moves into or out of a block that is hidden or shown on one device only
 * (the site would draw it differently), or a second block takes its id.
 */
export function lockedChanges(before, after) {
  const was = new Map(), now = new Map(), seen = new Map()
  eachBlock(before, (b, _in, around) => { if (b.locked) was.set(b.id, { b, around }) })
  eachBlock(after, (b, _in, around) => { now.set(b.id, { b, around }); seen.set(b.id, (seen.get(b.id) || 0) + 1) })
  const out = []
  for (const [id, { b, around }] of was) {
    const n = now.get(id)
    if (!n) out.push({ id, type: b.type, name: b.name || null, what: 'removed' })
    // A second block under its id (a copy put in its place) is a change too.
    else if (seen.get(id) > 1 || blockValue(b, around) !== blockValue(n.b, n.around)) {
      out.push({ id, type: b.type, name: b.name || null, what: n.b.locked ? 'changed' : 'unlocked' })
    }
  }
  for (const [id, { b: n }] of now) {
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
