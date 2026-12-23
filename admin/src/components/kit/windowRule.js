// When a window may close by itself (Escape, a tap beside it), and which of
// several open windows answers: the part of window.jsx with no React, tested
// in api/test/shell-kit.test.mjs.

/** Typing here changes something the window would lose: a search box doesn't. */
export function losesWork(target) {
  if (!target || !/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || '')) return false
  if (target.type === 'search') return false
  const words = String(target.getAttribute?.('placeholder') || target.getAttribute?.('aria-label') || '')
  return !/^(search|find|filter)\b/i.test(words)
}

/** A tap that chooses: one of a few choices, or a switch. A page's tabs only move about. */
export const picksSomething = target => !!target?.closest?.('[aria-pressed], [role="switch"], [role="radio"]')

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

/** What a tap beside the window or Escape does: 'close', or 'ask' when something was typed. */
export const outsideAction = ({ typed }) => (typed ? 'ask' : 'close')

/** The next control for Tab inside the window: the first after the last, the last before the first. */
export function wrapFocus(items, active, back) {
  if (!items.length) return null
  const i = items.indexOf(active)
  if (back && i <= 0) return items[items.length - 1]
  if (!back && (i === -1 || i === items.length - 1)) return items[0]
  return null
}
