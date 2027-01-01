// A designer's Undo and Redo, the part with no React in it: designer.jsx has
// the hook and the buttons. Tested in api/test/shell-designer-undo.test.mjs.
//
// A history is { past, future, at }: the drafts before this one and after it,
// and when the last change came. A run of quick changes (typing, a slider
// being dragged) is one step.
//
// And what a designer does with the server's copy when it comes back changed
// while it is open: freshCopy(), historyAfter() and othersSaved().

import { sameValue } from '../../../../shared/editHistory.js'

export const RUN_MS = 600
export const MAX_STEPS = 100

export const emptyHistory = () => ({ past: [], future: [], at: 0 })

/** The history after the draft went from `before` to `after` at `now`. The same content twice is no step. */
export function noted(h, before, after, now) {
  if (before == null || after == null || JSON.stringify(before) === JSON.stringify(after)) return h
  const sameRun = h.past.length > 0 && !h.future.length && now - h.at < RUN_MS
  return { past: sameRun ? h.past : [...h.past, before].slice(-MAX_STEPS), future: [], at: now }
}

/** One step back from `draft`: { history, draft }, or null with nowhere to go. */
export function stepBack(h, draft) {
  if (!h.past.length) return null
  return { history: { past: h.past.slice(0, -1), future: [draft, ...h.future], at: 0 }, draft: h.past[h.past.length - 1] }
}

/** One step forward again. */
export function stepForward(h, draft) {
  if (!h.future.length) return null
  return { history: { past: [...h.past, draft], future: h.future.slice(1), at: 0 }, draft: h.future[0] }
}

/**
 * The server's copy is `fresh` now. The page has `draft` on screen, made over
 * `base`, the copy it had before.
 *   'same'    nothing changed there
 *   'take'    nothing here is unsaved: put theirs on screen
 *   'theirs'  someone else saved it under changes made here. Those stay on
 *             screen, and `fresh` is the base from now on: Discard shows it,
 *             and the page says so (othersSaved()).
 * A page's own save coming back isn't someone else's: what the save answered
 * is its base first.
 */
export function freshCopy({ base, draft, fresh }) {
  if (sameValue(base, fresh)) return 'same'
  return sameValue(draft, base) || sameValue(draft, fresh) ? 'take' : 'theirs'
}

/**
 * The history once `fresh` goes on screen ('take'). Someone else's version starts a new one: the steps
 * before it are whole drafts of the version it replaced, so one step back would put all of an old draft
 * over it, with no word (nothing here was unsaved), and the next Save would send that. The page's own save
 * coming back, which is on screen already, keeps its steps.
 */
export const historyAfter = (h, { draft, fresh }) => (sameValue(draft, fresh) ? h : emptyHistory())

/** What the page says then: othersSaved('this design'). */
export const othersSaved = (what, save = 'Save changes') => 'Someone else saved ' + what + ' while you were changing ' + (/^(the|these) .*s$/.test(what) ? 'them' : 'it') + '. ' + save + ' puts yours in place of theirs. Discard changes shows you theirs.'

/** Undo, Redo or null for a key pressed: never in a box that has an undo of its own. */
export function undoKey(e) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null
  const key = String(e.key || '').toLowerCase()
  if (key !== 'z' && key !== 'y') return null
  const t = e.target
  const tag = String(t?.tagName || '').toUpperCase()
  const typing = t?.isContentEditable || tag === 'TEXTAREA' || (tag === 'INPUT' && !/^(range|checkbox|radio|color)$/.test(t.type || ''))
  if (typing) return null
  return key === 'y' || e.shiftKey ? 'redo' : 'undo'
}
