// Checklists done every week or month: which week or month a day is in, the
// day each is to be done by, and how near that is. The one rule for the
// Checklists page, the H&S dashboard, the Overview's tiles, Today, Pepper and
// the reports (api/src/services/hsStatus.js, routes/checklists.js,
// services/opsToday.js, admin's checklistWords.js). No imports.
//
// The day is the checklist's own (checklist_templates, migration 083):
//   weekly    due_day_of_week, 0 Sunday to 6 Saturday; null = Sunday, the last
//   monthly   due_day_of_month, 1 to 31; null = the month's last day, and a day
//             the month doesn't have is its last day too
// A daily checklist is for its day, and has none.
//
// It can be ticked all week or month. It counts as due from its day on, never
// before: a monthly audit to be done by the 31st isn't missing on the 1st.

const pad = n => String(n).padStart(2, '0')
const iso = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate())
const addDays = (date, n) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d) }

/** Monday (ISO week start) of the week a YYYY-MM-DD is in. */
export function mondayOf(date) {
  const day = new Date(date + 'T00:00:00Z').getUTCDay()   // 0 Sunday to 6 Saturday
  return addDays(date, day === 0 ? -6 : 1 - day)
}

/** The 1st of the month a YYYY-MM-DD is in. */
export const monthStartOf = date => date.slice(0, 7) + '-01'

/** The period_start a checklist's ticks are kept under for a day: the day, its Monday or its 1st. */
export function periodStartFor(frequency, date) {
  if (frequency === 'weekly') return mondayOf(date)
  if (frequency === 'monthly') return monthStartOf(date)
  return date
}

/** The day a checklist is to be done by, in the week or month `date` is in. Null for a daily one. */
export function doByOf(t, date) {
  if (t.frequency === 'weekly') return addDays(mondayOf(date), ((t.due_day_of_week ?? 0) + 6) % 7)
  if (t.frequency !== 'monthly') return null
  const [y, m] = date.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return date.slice(0, 8) + pad(Math.min(t.due_day_of_month ?? last, last))
}

/** How many days before its day a checklist starts to ask (Today's list). */
export const ASKS_BEFORE = { weekly: 2, monthly: 7 }

/**
 * Where a checklist stands on a day: { do_by, due }.
 *   due   null (daily) | 'done' | 'early' nothing to do about it yet |
 *         'soon' its day is near | 'today' | 'late' its day has gone
 */
export function dueOn(t, date, done = false) {
  const do_by = doByOf(t, date)
  if (!do_by) return { do_by: null, due: null }
  const due = done ? 'done' : date > do_by ? 'late' : date === do_by ? 'today'
    : date >= addDays(do_by, -ASKS_BEFORE[t.frequency]) ? 'soon' : 'early'
  return { do_by, due }
}

/** Whether a checklist is one of a day's checks: a daily one always, the others from the day they are to be done by. */
export const countsOn = (t, date) => { const by = doByOf(t, date); return !by || date >= by }

/** "Sun 31 Jan" */
export const shortDay = date => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(date + 'T00:00:00Z')).replace(',', '')

/** Its day in words, after what it is: "by Sun 31 Jan", "by the end of today", "it was for Fri 15 Jan". '' when there is nothing to say. */
export function doByWords({ do_by, due } = {}) {
  if (!do_by || due === 'done') return ''
  return due === 'late' ? 'it was for ' + shortDay(do_by) : due === 'today' ? 'by the end of today' : 'by ' + shortDay(do_by)
}
