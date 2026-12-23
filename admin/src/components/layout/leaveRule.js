// The office's leave guard, the part with no React in it: leaveGuard.jsx has
// the hooks and the question. Tested in api/test/shell-leave-guard.test.mjs.

/** The same words as the website builder's own question (components/website-builder/leaveGuard.jsx). */
export const LEAVE_QUESTION = Object.freeze({
  title: 'Leave without saving?',
  text: 'Your changes on this page aren\'t saved. If you leave now, they\'re lost.',
  stay: 'Keep editing',
  leave: 'Leave without saving',
})

/** What the question says when nothing on the page is at stake, only work kept from before: `names` as "The rota". */
export const keptText = names => names.join(' and ') + (names.length > 1 ? ' have' : ' has') + ' changes that aren\'t saved, from a week you looked at before. If you leave now, they\'re lost.'

/** Taps in the question's first moments are the second half of the double tap that opened it (AskFirst.jsx, the kit's Ask). */
export const ANSWER_AFTER_MS = 400

/** A page's beforeunload listener while it holds work not saved: it cancels, and nothing else (shared/signIn.js, leaveGuarded()). */
export function holdLeave(e) {
  e.preventDefault()
  e.returnValue = ''
}

// Read against a made-up origin: an address that ends up on another one isn't the office's.
const ORIGIN = 'https://office.invalid'

function addressOf(v) {
  if (typeof v === 'string') return v
  if (v && typeof v === 'object') return String(v.pathname ?? '') + String(v.search ?? '') + String(v.hash ?? '')
  return null
}

function parsed(v, base) {
  const address = addressOf(v)
  if (address == null) return null
  try {
    const u = new URL(address, base)
    return u.origin === ORIGIN ? u : null
  } catch {
    return null
  }
}

// /menus/ is the page /menus; the same choices in another order are the same query.
const pathOf = u => u.pathname.replace(/\/+$/, '') || '/'
function queryOf(u) {
  const q = new URLSearchParams(u.search)
  q.sort()
  return q.toString()
}

/**
 * Whether a move to `to` leaves the page at `from` (each an address or a
 * router location). Another path does. So does the same path with another
 * query: pages keep what is open there (the menu editor is /menus?edit=<id>,
 * and the sidebar's /menus closes it), and a question too many costs a tap,
 * one too few the work. The same address, or only another #part, stays.
 * Anything that isn't an address of the office leaves.
 */
export function leavesPage(from, to) {
  const here = parsed(from, ORIGIN + '/')
  if (!here) return true
  const there = parsed(to, here.href)
  if (!there) return true
  return pathOf(there) !== pathOf(here) || queryOf(there) !== queryOf(here)
}

/** A click the router follows in this tab; with a modifier key or another button it opens a new one and leaves nothing. */
export function plainClick(e) {
  return !!e && !e.defaultPrevented && (e.button ?? 0) === 0 && !(e.metaKey || e.altKey || e.ctrlKey || e.shiftKey)
}

/**
 * For a move that takes the whole page away after changing something the page
 * must not go on with: another restaurant, signing out. With work not saved
 * the browser would ask as the page goes, and a Cancel there would leave it
 * open with the change made, so a Save would go to the other restaurant. So
 * the shell asks before, and once the answer is to go nothing may stop it.
 *
 * Give it the window before any page adds its own listener: then its
 * stopImmediatePropagation() keeps theirs from running.
 */
export function goer(target) {
  let going = false
  target.addEventListener('beforeunload', e => { if (going) e.stopImmediatePropagation() })
  return go => { going = true; go() }
}
