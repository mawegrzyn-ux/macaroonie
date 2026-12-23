// The Checklists page in words: how the day stands and when a list is done.
// Relative imports only: api/test reads this file.

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')

/** One checklist's state: done, part done, not started, or with no tasks on it. */
export function runState({ template, instance }) {
  const total = template.item_count ?? 0
  const done = Math.min(instance?.checked_count ?? 0, total)
  if (!total) return { key: 'empty', label: 'No tasks yet', tone: 'plain', done, total }
  if (instance?.status === 'completed') return { key: 'done', label: 'Done', tone: 'done', done: total, total }
  if (done) return { key: 'part', label: (total - done) + ' left', tone: 'due', done, total }
  return { key: 'none', label: 'Not started', tone: 'plain', done, total }
}

/** The sentence under the page's name. due: GET /checklists/due's rows. */
export function dueSentence(due) {
  if (!due.length) return 'No checklists here yet.'
  const needed = due.filter(d => !d.not_required && (d.template.item_count ?? 0) > 0)
  if (!needed.length) return due.some(d => d.not_required) ? 'Closed on this day: nothing needs doing.' : 'The checklists have no tasks yet.'
  const left = needed.filter(d => runState(d).key !== 'done')
  if (!left.length) return needed.length === 1 ? 'Done.' : 'All ' + needed.length + ' done.'
  const head = needed.length - left.length + ' of ' + count(needed.length, 'checklist') + ' done.'
  return left.length > 3 ? head : head + ' ' + list(left.map(d => d.template.name)) + (left.length === 1 ? ' is left.' : ' are left.')
}

/** When a checklist is done: "Every day", "Every week, by Monday", "Every month, by the 3rd". */
export function whenWords(t) {
  if (t.frequency === 'weekly') return 'Every week' + (t.due_day_of_week == null ? '' : ', by ' + WEEKDAYS[t.due_day_of_week])
  if (t.frequency === 'monthly') return 'Every month' + (t.due_day_of_month == null ? '' : ', by the ' + ordinal(t.due_day_of_month))
  return 'Every day'
}

/** The ticks on screen: the list as kept, with what was tapped here and isn't kept yet on top. */
export const shownTicks = (items, kept, tapped) => Object.fromEntries(items.map(it => [it.id, tapped[it.id] ?? !!kept[it.id]?.checked]))
