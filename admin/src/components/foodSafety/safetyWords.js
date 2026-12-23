// Food safety in words: how a reading stands, what a day still needs, what was
// wrong with a delivery. Relative imports only: api/test reads this file.

const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

/** A temperature as a person writes it: 4.5°C, not 4.50. */
export const degrees = t => Number(t) + '°C'

/** The same number for a box: '' when there is none. */
export const boxValue = t => (t == null || t === '' ? '' : String(Number(t)))

/** Whether two figures are the same reading: the record keeps one decimal, so 64.25 is kept as 64.3. */
export const sameReading = (a, b) => a != null && a !== '' && b != null && b !== '' && Math.abs(Number(a) - Number(b)) < 0.051

/** '09:00:00' as '09:00'. */
export const timeLabel = t => (t ? t.slice(0, 5) : '')

/** What is safe: "0 to 5°C", "63°C or hotter". '' when no limits are set. */
export function rangeWords(min, max) {
  if (min == null && max == null) return ''
  if (max == null) return degrees(min) + ' or hotter'
  if (min == null) return degrees(max) + ' or colder'
  return Number(min) + ' to ' + degrees(max)
}

/**
 * How one reading stands, for its look and the word under it.
 *   log    the reading kept, or none. value: what its box shows now
 * A box starts at the low end of the safe range before anything is logged, so
 * what it shows never says whether a reading was taken: only this does.
 */
export function readingState({ log, value, saving = false, failed = false }) {
  if (failed) return { key: 'failed', word: 'Not saved' }
  if (saving) return { key: 'saving', word: 'Saving' }
  if (log?.temperature_c == null) return { key: 'none', word: 'Not logged' }
  if (value === '' || value == null) return { key: 'kept', word: 'Still ' + degrees(log.temperature_c) }
  if (!sameReading(value, log.temperature_c)) return { key: 'saving', word: 'Saving' }
  if (log.is_within_range === false) return log.corrective_action ? { key: 'fixed', word: 'Action noted' } : { key: 'out', word: 'Out of range' }
  return { key: 'logged', word: 'Logged' }
}

/**
 * What changed since the last save, or null: only that is sent, so what
 * somebody else wrote meanwhile is never written over.
 */
export function changesSince(kept, now) {
  const changed = Object.entries(now).filter(([key, value]) => value !== kept[key])
  return changed.length ? Object.fromEntries(changed) : null
}

/** The next reading of a review still waiting, after the one just put right; -1 when there is none. waiting: a Set of keys. */
export const nextWaiting = (queue, index, waiting) => queue.findIndex((q, i) => i > index && waiting.has(q.key))

/** A place's reading at a check time (no time: the day's one reading). key: 'equipment_id' or 'station_id'. */
export const readingFor = (logs, key, placeId, timeId) =>
  logs.find(l => l[key] === placeId && (timeId ? l.capture_time_id === timeId : l.capture_time_id == null))

/** Readings taken out of those the day asks for: every place at every check time, or once with no check times. */
export function taken({ places, times, logs, key }) {
  const columns = times.length ? times : [null]
  let done = 0
  for (const p of places) for (const t of columns) if (readingFor(logs, key, p.id, t?.id)) done++
  return { done, total: places.length * columns.length }
}

/** Dishes checked out of those the sessions ask for: extra ones in one session don't make up for another. */
export const dishesChecked = (sessions, checks) => sessions.reduce((sum, s) => ({
  done: sum.done + Math.min(checks.filter(c => c.session_id === s.id).length, s.required_items_count),
  total: sum.total + s.required_items_count,
}), { done: 0, total: 0 })

// ── Deliveries ───────────────────────────────────────────────────────────────

/** What a delivery is checked for: the tick, and what is said when it was wrong. */
export const DELIVERY_CHECKS = [
  { key: 'packaging_ok', ok: 'Packaging is fine', wrong: 'Bad packaging' },
  { key: 'damage_ok', ok: 'Nothing is damaged', wrong: 'Damaged' },
  { key: 'quality_ok', ok: 'Quality is good', wrong: 'Poor quality' },
  { key: 'temp_ok', ok: 'Temperature is right', wrong: 'Wrong temperature' },
]

/** Only what was wrong with it, in words: [] when all was fine. */
export const deliveryFaults = d => [...DELIVERY_CHECKS.filter(c => !d[c.key]).map(c => c.wrong), ...(d.accepted ? [] : ['Rejected'])]

/** Something was wrong and nobody has said what was done (the Overview's rule, computeHsStatus()). */
export const deliveryNeedsAction = d => deliveryFaults(d).length > 0 && !d.corrective_action

// ── The day ──────────────────────────────────────────────────────────────────

/**
 * The sentence under the page's name.
 *   fridges, holding, cooking   { done, total } for the day
 *   out          readings out of range with no action
 *   deliveries   the day's, as the API gives them
 *   logged       how many checks of any kind were written down
 * "All clear" only when something was logged, nothing is left and nothing is out.
 */
export function daySentence({ fridges, holding, cooking, out = 0, deliveries = [], logged = 0, closed = false }) {
  const done = fridges.done + holding.done, total = fridges.total + holding.total
  const dishes = cooking.total - cooking.done
  const bad = deliveries.filter(deliveryNeedsAction).length
  const says = []
  if (closed) says.push('Closed on this day, so no checks are needed.')
  else {
    if (total) {
      says.push(!done ? count(total, 'temperature is still to take.', 'temperatures are still to take.')
        : done < total ? done + ' of ' + total + ' temperatures taken.'
          : total === 1 ? 'The temperature is taken.' : 'All ' + total + ' temperatures taken.')
    }
    if (dishes > 0) says.push(count(dishes, 'dish is still to check.', 'dishes are still to check.'))
    if (!total && !cooking.total) says.push(logged ? count(logged, 'check') + ' logged.' : 'Nothing is set up to check yet.')
  }
  if (out) says.push(count(out, 'reading is out of range and needs an action.', 'readings are out of range and need an action.'))
  if (bad) says.push(count(bad, 'delivery had something wrong and needs an action.', 'deliveries had something wrong and need an action.'))
  if (!closed && logged && !out && !bad && done === total && dishes <= 0) says.push('All clear.')
  return says.join(' ')
}

/** The session a new cooking check goes into: today, the latest whose time has come (else the first by time); otherwise the first. */
export function sessionForNow(sessions, { date, today, now }) {
  if (!sessions.length) return ''
  const timed = sessions.filter(s => s.time_of_day).sort((a, b) => a.time_of_day.localeCompare(b.time_of_day))
  if (!timed.length || date !== today) return sessions[0].id
  const started = timed.filter(s => timeLabel(s.time_of_day) <= now)
  return (started.length ? started[started.length - 1] : timed[0]).id
}
