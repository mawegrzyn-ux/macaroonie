// shared/editHistory.js
//
// Undo and redo for a designer: the state as it is now (present), the states
// before it (past, oldest first) and the ones undone (future, next first).
// Plain functions on a plain object, so a React hook and a test use the same
// rule. The website's page builder keeps its blocks and its header and footer
// switches in one (admin/src/components/website-builder/PageBuilder.jsx).
// Website builder step E1 (docs/WEBSITE_BUILDER.md), 4 Dec 2026.

// How many steps back a history keeps.
export const HISTORY_LIMIT = 100
// Changes with the same merge key less than this far apart are one step:
// typing a word is one undo, not one per letter.
export const MERGE_MS = 1000

// JSON with every object's keys in order, so two states that differ only in
// the order of their keys (Postgres jsonb sorts them) read as the same. The
// one implementation is the sales import's (rule 12).
import { stableJson } from './externalSales.js'
export { stableJson }

export function sameValue(a, b) {
  return a === b || stableJson(a) === stableJson(b)
}

export function startHistory(present) {
  return { past: [], present, future: [], mergeKey: null, at: 0 }
}

// A change: next is the new present, or a function of the present. A change
// that leaves the present as it was adds nothing. With merge (a key), a change
// with the same key as the step before, within MERGE_MS of it, replaces that
// step instead of adding one. A change clears what was undone.
export function change(h, next, { merge = null, now = Date.now() } = {}) {
  const value = typeof next === 'function' ? next(h.present) : next
  if (sameValue(value, h.present)) return h
  if (merge && h.mergeKey === merge && now - h.at < MERGE_MS) {
    return { ...h, present: value, future: [], at: now }
  }
  const past = [...h.past, h.present].slice(-HISTORY_LIMIT)
  return { past, present: value, future: [], mergeKey: merge, at: now }
}

// The fields a block change touches: its data's keys, one level into a
// plain object (design.bg, design.spacing), and the block's other keys
// marked with @ (its id aside).
function changedFields(before, after) {
  const plain = v => v && typeof v === 'object' && !Array.isArray(v)
  const fieldsOf = b => {
    const out = {}
    if (!plain(b)) return out
    for (const [k, v] of Object.entries(b)) {
      if (k === 'id') continue
      if (k !== 'data') { out['@' + k] = v; continue }
      for (const [dk, dv] of Object.entries(plain(v) ? v : {})) {
        if (plain(dv)) for (const [sk, sv] of Object.entries(dv)) out[dk + '.' + sk] = sv
        else out[dk] = dv
        if (plain(dv) && !Object.keys(dv).length) out[dk] = dv
      }
    }
    return out
  }
  const a = fieldsOf(before), b = fieldsOf(after)
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !sameValue(a[k], b[k])).sort()
}

/**
 * The merge key of a change to one block (before and after are the whole
 * block): its id and the fields the change touches. Typing in one field
 * keeps one key, so it is one step until a pause; separate choices (a size,
 * then a weight, however quick) are a step each.
 */
export function editKey(id, before, after) {
  return 'edit:' + id + ':' + changedFields(before, after).join(',')
}

export function canUndo(h) { return h.past.length > 0 }
export function canRedo(h) { return h.future.length > 0 }

export function undo(h) {
  if (!h.past.length) return h
  return {
    past: h.past.slice(0, -1), present: h.past[h.past.length - 1],
    future: [h.present, ...h.future], mergeKey: null, at: 0,
  }
}

export function redo(h) {
  if (!h.future.length) return h
  return {
    past: [...h.past, h.present], present: h.future[0],
    future: h.future.slice(1), mergeKey: null, at: 0,
  }
}

// Every state in the history through fn, adding no step: what a save makes
// true of every state (the page builder's template style, once saved, is no
// longer waiting to be saved).
export function mapHistory(h, fn) {
  return { ...h, past: h.past.map(fn), present: fn(h.present), future: h.future.map(fn) }
}
