// src/components/stock/countLines.js
//
// The lines of one count typed in this app and not the server's yet, with no
// React in it (api/test/stock-count-lines.test.mjs); lineSaver.js is the hook
// over it. There is one of these for each count, for as long as the app is
// open: a sheet closed and opened again finds the same one, also while a save
// is still on its way, so a line that fails then is not lost.
//
//   countLines(send, { delay }) -> {
//     save(key, body, entries, about)   typed: sent a moment later
//     flush()      sends every line waiting or failed; true once none is left
//     drop(key)    lets go of a line the server refused
//     forget()     the count was cancelled: everything goes
//     tidy()       the sheet opens: what was saved before says nothing any more
//     now()        { typed, state }, the same object until something changes
//     subscribe(fn) }
//   typed    line key -> the entries on screen that aren't the server's yet
//   state    line key -> 'waiting' | 'saving' | 'slow' (no answer for a while)
//            | 'saved' | { error, refused, about }
//            refused: the server said no to the line itself, so trying again
//            as it is won't help
//   unsent(state) -> { busy, slow, failed: [{ key, error, refused, about }] }

import { lineSaves } from '../../../../shared/stock.js'

const SAVE_AFTER_MS = 900
const SLOW_AFTER_MS = 1000

/** Every box on the line holds a number: nothing on it is only on the screen. */
const whole = entries => entries.every(e => e.qty != null)
const without = (o, k) => { const { [k]: gone, ...rest } = o; return rest }

/** The count's own state (it was sent in meanwhile), a sign-in and a busy server pass; anything else in the 400s is about the line. */
export const refusesLine = err => err?.status >= 400 && err.status < 500 && ![401, 403, 408, 409, 429].includes(err.status)

export function countLines(send, { delay = SAVE_AFTER_MS, slowAfter = SLOW_AFTER_MS, say = err => err.message, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let now = { typed: {}, state: {} }
  const listeners = new Set()
  const set = next => { now = next; for (const f of [...listeners]) f() }
  const mark = (k, st) => set({ ...now, state: { ...now.state, [k]: st } })
  const unsaved = new Map()   // line key -> { body, about } typed last, until that very line is the server's
  const saves = lineSaves(async (k, x) => {
    const current = () => unsaved.get(k) === x
    if (!current()) return   // typed over while the save before it was on its way: the newer one goes
    mark(k, 'saving')
    const slow = setTimer(() => { if (unsaved.has(k)) mark(k, 'slow') }, slowAfter)
    try {
      await send(x.body, k)
      if (!current()) return
      unsaved.delete(k)
      const typed = now.typed[k]
      set({ typed: typed && whole(typed) ? without(now.typed, k) : now.typed, state: { ...now.state, [k]: 'saved' } })
    } catch (err) {
      if (current()) mark(k, { error: say(err), refused: refusesLine(err), about: x.about })
      throw err
    } finally { clearTimer(slow) }
  }, { delay, setTimer, clearTimer })
  return {
    save(k, body, entries, about = null) {
      const x = { body, about }
      unsaved.set(k, x)
      set({ typed: { ...now.typed, [k]: entries }, state: { ...now.state, [k]: 'waiting' } })
      saves.save(k, x)
    },
    async flush() { return (await saves.flush()) && !unsaved.size },
    drop(k) {
      saves.forget(k)
      unsaved.delete(k)
      set({ typed: without(now.typed, k), state: without(now.state, k) })
    },
    forget() {
      for (const k of [...unsaved.keys()]) saves.forget(k)
      unsaved.clear()
      set({ typed: {}, state: {} })
    },
    tidy() {
      const keep = o => Object.fromEntries(Object.entries(o).filter(([k]) => unsaved.has(k)))
      now = { typed: keep(now.typed), state: keep(now.state) }
    },
    now: () => now,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
  }
}

/** What isn't the server's yet, from `state`. */
export function unsent(state) {
  const all = Object.entries(state)
  return {
    busy: all.filter(([, v]) => v === 'waiting' || v === 'saving' || v === 'slow').length,
    slow: all.some(([, v]) => v === 'slow'),
    failed: all.filter(([, v]) => v?.error).map(([key, v]) => ({ key, ...v })),
  }
}
