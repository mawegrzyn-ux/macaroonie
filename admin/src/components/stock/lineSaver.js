// src/components/stock/lineSaver.js
//
// A count sheet's saves (docs/INVENTORY.md 6.2). Counting is the one place
// where Save is not a button (Standard Design Rule 5 gives way): each line is
// saved on its own a moment after it is typed (lineSaves() in
// shared/stock.js), so two people can count two areas of one count at once.
//
//   - Two saves of one line go one after the other, so what was typed last is
//     what the server ends with.
//   - What is on the sheet is what was typed until that very line is saved;
//     after that it is the server's, so the others' changes show.
//   - A line that didn't get there (no signal in the walk-in) is kept, also
//     when the sheet is closed and opened again in this app: it is sent again
//     when the connection is back, on Try again, and before the count is sent
//     in, which stops if it still fails.
//
//   linesLeftOut(countId)   how many never got there, for the review
//   useLineSaver(countId) -> { typed, state, busy, failed, save, flush, forget }
//     typed    line key -> the entries on screen that aren't the server's yet
//     state    line key -> 'waiting' | 'saving' | 'saved' | { error }
//     flush()  sends every line waiting or failed; true once all are saved

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { errorText } from '@/components/kit'
import { lineSaves } from '@shared/stock.js'

const SAVE_AFTER_MS = 900
export const keyOf = (itemId, areaId) => itemId + '|' + (areaId || '')

// Count id -> line key -> { body, error, again }: the lines that didn't save. `again` when
// trying again may work (no answer, a server fault), not when the server said no to the line.
const UNSAVED = new Map()

/** How many lines typed here never got into a count (it was sent in or cancelled from another device meanwhile). */
export const linesLeftOut = countId => UNSAVED.get(countId)?.size || 0

/** Every box on the line holds a number: nothing on it is only on the screen. */
const whole = entries => entries.every(e => e.qty != null)

export function useLineSaver(countId) {
  // useApi() is a new object on every render: kept in a ref, so the saves stay the same object and
  // the wait before saving isn't cut short.
  const api = useApi()
  const apiRef = useRef(api)
  apiRef.current = api
  const qc = useQueryClient()
  const unsaved = useMemo(() => {
    const kept = new Map([...(UNSAVED.get(countId) || [])].filter(([, x]) => x.again))
    UNSAVED.set(countId, kept)
    return kept
  }, [countId])
  const [state, setState] = useState(() => Object.fromEntries([...unsaved].map(([k, x]) => [k, { error: x.error }])))
  const [typed, setTyped] = useState(() => Object.fromEntries([...unsaved].map(([k, x]) => [k, x.body.entries])))
  const saver = useMemo(() => {
    const cacheKey = ['stock', 'count', countId]
    const newest = new Map([...unsaved].map(([k, x]) => [k, x.body]))   // line key -> the body typed last
    const before = new Map()                                             // line key -> its save before this one
    async function put(k, body) {
      const current = () => newest.get(k) === body
      if (!current()) return   // typed over while the save before it was on its way: the newer one goes
      setState(s => ({ ...s, [k]: 'saving' }))
      try {
        const out = await apiRef.current.put(`/stock/counts/${countId}/lines`, body)
        // A copy of the count asked for before this line was saved doesn't have it: never put on top.
        await qc.cancelQueries({ queryKey: cacheKey })
        qc.setQueryData(cacheKey, c => {
          if (!c) return c
          const lines = c.lines.filter(l => keyOf(l.item_id, l.area_id) !== k)
          return { ...c, lines: out.line ? [...lines, out.line] : lines }
        })
        if (!current()) return
        unsaved.delete(k)
        setState(s => ({ ...s, [k]: 'saved' }))
        setTyped(t => {
          if (!t[k] || !whole(t[k])) return t
          const { [k]: gone, ...rest } = t
          return rest
        })
      } catch (err) {
        if (current()) {
          unsaved.set(k, { body, error: errorText(err), again: !err.status || err.status >= 500 })
          setState(s => ({ ...s, [k]: { error: errorText(err) } }))
        }
        throw err
      }
    }
    const saves = lineSaves((k, body) => {
      const go = () => put(k, body)
      const p = (before.get(k) || Promise.resolve()).then(go, go)
      before.set(k, p)
      return p
    }, { delay: SAVE_AFTER_MS })
    return {
      save(itemId, areaId, entries) {
        const k = keyOf(itemId, areaId)
        const body = { item_id: itemId, area_id: areaId || null, entries: entries.filter(e => e.qty != null).map(e => ({ qty: e.qty, unit: e.unit })) }
        newest.set(k, body)
        unsaved.delete(k)
        setTyped(t => ({ ...t, [k]: entries }))
        setState(s => ({ ...s, [k]: 'waiting' }))
        saves.save(k, body)
      },
      async flush() {
        for (const [k, x] of unsaved) saves.save(k, x.body)
        return (await saves.flush()) && !unsaved.size
      },
      forget() { unsaved.clear(); setState({}); setTyped({}) },
    }
  }, [qc, countId, unsaved])
  useEffect(() => {
    // The phone is put away or the signal is back: what waits goes now.
    const hidden = () => { if (document.visibilityState === 'hidden') saver.flush() }
    const online = () => { saver.flush() }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('online', online)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('online', online)
      saver.flush()
    }
  }, [saver])
  const all = Object.values(state)
  return {
    ...saver, typed, state,
    busy: all.filter(v => v === 'waiting' || v === 'saving').length,
    failed: all.filter(v => v?.error).length,
  }
}
