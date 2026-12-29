// The kit's rules, with no React in them (api/test/shell-kit.test.mjs):
// when a window may close by itself and which of several answers Escape, what
// a Save says, and when a question takes an answer.

import { amountKeys, isAmount, readAmount } from '../../../../shared/amounts.js'

/** Typing here changes something the window would lose: a search box doesn't. */
export function losesWork(target) {
  if (!target || !/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || '')) return false
  if (target.type === 'search') return false
  const words = String(target.getAttribute?.('placeholder') || target.getAttribute?.('aria-label') || '')
  return !/^(search|find|filter)\b/i.test(words)
}

/**
 * A tap in a window's body that changes what it holds: any button there (a
 * period added, a plus or a minus, one of a few choices, a switch), but for one
 * that only moves about (a tab, something folded open).
 */
export function picksSomething(target) {
  const hit = target?.closest?.('button, [aria-pressed], [role="switch"], [role="radio"], [role="checkbox"], [role="option"]')
  return !!hit && !hit.closest('[role="tab"], [aria-expanded]')
}

/** The windows open now, the last one on top: only that one hears Escape. */
export function windowStack() {
  const open = []
  return {
    add(id) { open.push(id) },
    remove(id) { const i = open.lastIndexOf(id); if (i >= 0) open.splice(i, 1) },
    isTop: id => open[open.length - 1] === id,
    size: () => open.length,
  }
}

/**
 * What a tap beside the window or Escape does: 'close', or 'ask' when it holds
 * work. The window's own word (`dirty`) goes first. With none it is a guess:
 * something typed, or a button tapped in a window that has a main button to
 * finish with (`form`); a window that only shows things has nothing to lose.
 */
export function outsideAction({ dirty, typed, picked, form }) {
  return (dirty ?? (typed || (picked && form))) ? 'ask' : 'close'
}

/**
 * The next control for Tab inside the window: the first after the last, the last
 * before the first. `place`: something in the window that isn't a control has the
 * keyboard (a question's box), and how many controls come before it: Tab goes on
 * from there, to the question's own Yes, not back to the window's Close.
 */
export function wrapFocus(items, active, back, place = null) {
  if (!items.length) return null
  const i = items.indexOf(active)
  if (i === -1 && place != null) return items[(back ? place - 1 + items.length : place) % items.length]
  if (back && i <= 0) return items[items.length - 1]
  if (!back && (i === -1 || i === items.length - 1)) return items[0]
  return null
}

/**
 * What a section's Save says: 'saving', 'failed', 'unsaved', 'saved' or
 * 'none'. A change made after a save is unsaved again; between a save and the
 * page's fresh copy `dirty` still holds, and that is saved.
 */
export function saveState({ dirty, isPending, isSuccess, failed, changedSince }) {
  if (isPending) return 'saving'
  if (failed) return 'failed'
  if (dirty && (changedSince || !isSuccess)) return 'unsaved'
  return isSuccess ? 'saved' : 'none'
}

/**
 * What a number box keeps of what was typed, and the number it is: { text, value }
 * (value null when empty, undefined while it isn't a number yet). The point and the
 * comma stay in the text, of a box of whole numbers too: dropped, "12.5" would be
 * read as 125 and "12,50" as 1250 (shared/amounts.js).
 */
export function numberTyped(typed, { decimals = 0, min = 0, max = 1e9 } = {}) {
  const text = amountKeys(typed, { minus: min < 0 })
  if (text === '') return { text, value: null }
  if (!isAmount(text)) return { text, value: undefined }
  const n = readAmount(text)
  const cut = decimals ? Math.round(n * 10 ** decimals) / 10 ** decimals : Math.floor(n)
  return { text, value: Math.min(max, Math.max(min, cut)) }
}

// A check's own words for a value ("Expected string, received null"), not a
// sentence somebody wrote for the person who typed it. The same words as
// issueWords() in components/forms/plainWords.js; api/test/shell-kit.test.mjs
// holds the two together.
const CHECKERS = /^(Invalid|Expected|String must|Number must|Array must|Unrecognized)/

/** A refused save's issues ({ url: ['Use a web address'] } or { url: 'Use a web address' }): the first that is a sentence, else which kind of thing is wrong. */
function issueText(issues) {
  const said = Object.values(issues && typeof issues === 'object' ? issues : {}).flat().filter(s => typeof s === 'string' && s)
  const sentence = said.find(s => s !== 'Required' && !CHECKERS.test(s))
  if (sentence) return sentence
  return said[0] === 'Required' ? 'Something needed is still empty.' : 'Something here isn\'t right. Look at it again.'
}

/** An error in words: the server's own, unless it only says that something failed or wasn't right. */
export function errorText(error) {
  const said = error?.body?.error
  if (said === 'Validation error' || (!said && error?.body?.issues)) return issueText(error.body.issues)
  if (said === 'Internal server error' || (error?.status >= 500 && !said)) return 'Something went wrong on our side. Try again in a moment.'
  if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message)) return 'No answer. Check the connection and try again.'
  return said || error?.message || String(error)
}

// ── A save sent again after a lost answer ──
// A save that makes something new each time would make it twice. The window sends a key with
// it, the same on every try (useSaveKey()), and the route answers with what it made already;
// when what is sent was changed since, it refuses with 409 saved_before and says what is saved.

/** Nobody knows whether the save got there: no answer, or an error on the way back. */
export const noAnswer = error => !!error && !(error.status && error.status < 500)

/** An earlier try of this save got there, and what was sent now isn't the same. */
export const savedBefore = error => error?.status === 409 && error.body?.code === 'saved_before'

/** A save's key: a uuid. */
export const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const n = Math.floor(Math.random() * 16)
    return (c === 'x' ? n : (n & 3) | 8).toString(16)
  }))

/** How long the page has to show the saved copy before `dirty` means unsaved again. */
export const FRESH_COPY_MS = 2000

/** A question answers nothing in its first moments, so a double tap on what asked it doesn't. */
export const ANSWER_AFTER_MS = 400
export const answersNow = (openedAt, now) => now - openedAt >= ANSWER_AFTER_MS

/**
 * The control that asked a question, once the question is gone: itself while
 * it is on the page, else the one drawn again in its place (a question often
 * takes the place of its button): the only one near it with the same test id
 * and the same words. null when there is none, or it can't be told which.
 */
export function askerAgain(asker, near = []) {
  if (!asker) return null
  if (asker.isConnected) return asker
  const words = el => el.getAttribute('aria-label') || (el.textContent || '').trim()
  const same = near.filter(el => el.tagName === asker.tagName && el.getAttribute('data-testid') === asker.getAttribute('data-testid') && words(el) === words(asker))
  return same.length === 1 ? same[0] : null
}
