// src/components/stock/lineSaver.js
//
// A count sheet's saves (docs/INVENTORY.md 6.2). Counting is the one place
// where Save is not a button (Standard Design Rule 5 gives way): each line is
// saved on its own a moment after it is typed (lineSaves() in
// shared/stock.js), so two people can count two areas of one count at once.
//
//   - Two saves of one line go one after the other (lineSaves()), so what was
//     typed last is what the server ends with.
//   - What is on the sheet is what was typed until that very line is saved;
//     after that it is the server's, so the others' changes show.
//   - A line that didn't get there (no signal in the walk-in, or the count was
//     sent in from another device meanwhile) is kept for as long as the app is
//     open (countLines.js), also when the sheet is closed while its save is
//     still on its way: it is sent again when the connection is back, on Try
//     again, and before the count is sent in, which stops if it still fails.
//
//   useLinesLeftOut(countId)   how many never got there, for the review
//   useLineSaver(countId) -> { typed, state, busy, slow, failed, save, flush, drop, forget }
//     typed, state   as countLines.js has them
//     busy     how many are on their way; `slow` once one has had no answer for a while
//     failed   the lines that didn't save: [{ key, error, refused, about }]

import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { errorText } from '@/components/kit'
import { countLines, unsent } from '@/components/stock/countLines'

export const keyOf = (itemId, areaId) => itemId + '|' + (areaId || '')

// Count id -> its lines, for the life of the app. `with`: the api and the query client the sheet has now
// (useApi() is a new object on every render).
const COUNTS = new Map()
function linesOf(countId) {
  if (COUNTS.has(countId)) return COUNTS.get(countId)
  const cacheKey = ['stock', 'count', countId]
  const has = { api: null, qc: null }
  const lines = countLines(async (body, k) => {
    const out = await has.api.put(`/stock/counts/${countId}/lines`, body)
    // A copy of the count asked for before this line was saved doesn't have it: never put on top.
    await has.qc.cancelQueries({ queryKey: cacheKey })
    has.qc.setQueryData(cacheKey, c => {
      if (!c) return c
      const others = c.lines.filter(l => keyOf(l.item_id, l.area_id) !== k)
      return { ...c, lines: out.line ? [...others, out.line] : others }
    })
  // Kept through the review: it is read again once the count is put back to counting.
  }, { say: err => (err.status === 409 ? 'The count was sent in before this line got there.' : errorText(err)) })
  const it = { ...lines, with: (api, qc) => { has.api = api; has.qc = qc } }
  COUNTS.set(countId, it)
  return it
}

// The phone is put away or the signal is back: what waits goes now, of a sheet closed since too.
const sendAll = () => { for (const lines of COUNTS.values()) lines.flush() }
if (typeof window !== 'undefined') {
  window.addEventListener('online', sendAll)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') sendAll() })
}

const useLines = lines => useSyncExternalStore(lines.subscribe, lines.now)

/** How many lines typed here never got into a count (it was sent in or cancelled from another device meanwhile). */
export const useLinesLeftOut = countId => unsent(useLines(linesOf(countId)).state).failed.length

export function useLineSaver(countId) {
  const api = useApi()
  const qc = useQueryClient()
  const lines = useMemo(() => { const it = linesOf(countId); it.tidy(); return it }, [countId])
  lines.with(api, qc)
  const { typed, state } = useLines(lines)
  useEffect(() => () => { lines.flush() }, [lines])
  return {
    ...unsent(state), typed, state, flush: lines.flush, drop: lines.drop, forget: lines.forget,
    save(item, areaId, entries) {
      const body = { item_id: item.id, area_id: areaId || null, entries: entries.filter(e => e.qty != null).map(e => ({ qty: e.qty, unit: e.unit })) }
      lines.save(keyOf(item.id, areaId), body, entries, { item_id: item.id, name: item.name, area_id: areaId || null })
    },
  }
}
