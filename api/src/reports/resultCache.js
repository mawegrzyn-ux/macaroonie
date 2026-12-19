// src/reports/resultCache.js
//
// The results runReport() keeps for a minute (run.js), bounded by the rows
// they hold as well as by how many there are. Each API worker keeps its own,
// under the heap cap in ecosystem.config.cjs, so a few big results (a file of
// a quarter of a million rows) must never pile up here: a result with more
// rows than the bound is not kept at all, and older ones make room for a new
// one. Entries past their minute are dropped whenever one is added, not only
// when one is read.
//
// A Map keeps the order entries were set in, and an entry set again is
// deleted first, so the first entry is always the oldest.

/** The rows a result holds, as the bound counts them. */
export const rowsOf = result => (Array.isArray(result?.rows) ? result.rows.length : 0)

/**
 * A cache of results for `ms`, at most `max` of them and `rows` rows in all.
 * get(key) gives { at, result } or null; set(key, result) says whether it was
 * kept; clear() forgets them all.
 */
export function resultCache({ ms, max, rows }) {
  const map = new Map()
  let held = 0

  const drop = key => {
    const e = map.get(key)
    if (!e) return
    held -= e.rows
    map.delete(key)
  }

  return {
    get(key, now = Date.now()) {
      const e = map.get(key)
      if (!e) return null
      if (now - e.at >= ms) { drop(key); return null }
      return e
    },
    set(key, result, now = Date.now()) {
      drop(key)
      for (const [k, e] of map) {
        if (now - e.at < ms) break
        drop(k)
      }
      const n = rowsOf(result)
      if (n > rows) return false
      map.set(key, { at: now, result, rows: n })
      held += n
      while (map.size > max || held > rows) drop(map.keys().next().value)
      return true
    },
    clear() {
      map.clear()
      held = 0
    },
    get size() { return map.size },
    get rows() { return held },
  }
}
