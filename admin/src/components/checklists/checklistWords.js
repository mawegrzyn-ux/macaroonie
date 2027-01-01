// The Checklists page in words: how the day stands and when a list is done.
// Relative imports only: api/test reads this file. The day a weekly or monthly
// one is to be done by is shared/checklistDue.js.

import { shortDay } from '../../../../shared/checklistDue.js'

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')

/** One checklist's state: done, late, part done, not started, or with no tasks on it. */
export function runState({ template, instance, due }) {
  const total = template.item_count ?? 0
  const done = Math.min(instance?.checked_count ?? 0, total)
  if (!total) return { key: 'empty', label: 'No tasks yet', tone: 'plain', done, total }
  if (instance?.status === 'completed') return { key: 'done', label: 'Done', tone: 'done', done: total, total }
  if (due === 'late') return { key: 'late', label: 'Late', tone: 'late', done, total }
  if (done) return { key: 'part', label: (total - done) + ' left', tone: 'due', done, total }
  return { key: 'none', label: 'Not started', tone: 'plain', done, total }
}

/** A weekly or monthly checklist whose day hasn't come: no part of today's. */
export const isLater = d => d.due === 'soon' || d.due === 'early'

/** The sentence under the page's name. due: GET /checklists/due's rows. */
export function dueSentence(due) {
  if (!due.length) return 'No checklists here yet.'
  const needed = due.filter(d => !d.not_required && (d.template.item_count ?? 0) > 0)
  if (!needed.length) return due.some(d => d.not_required) ? 'Closed on this day: nothing needs doing.' : 'The checklists have no tasks yet.'
  const later = needed.filter(isLater)
  const after = !later.length ? '' : later.length === 1 ? ' ' + later[0].template.name + ' has until ' + shortDay(later[0].do_by) + '.' : ' ' + later.length + ' more have until later.'
  const now = needed.filter(d => !isLater(d))
  if (!now.length) return 'Nothing is due on this day.' + after
  const left = now.filter(d => runState(d).key !== 'done')
  if (!left.length) return (now.length === 1 ? 'Done.' : 'All ' + now.length + ' done.') + after
  const head = now.length - left.length + ' of ' + count(now.length, 'checklist') + ' done.'
  return (left.length > 3 ? head : head + ' ' + list(left.map(d => d.template.name)) + (left.length === 1 ? ' is left.' : ' are left.')) + after
}

/** When a checklist is done: "Every day", "Every week, by Sunday", "Every month, by the 15th". No day of its own is the end of the week or month. */
export function whenWords(t) {
  if (t.frequency === 'weekly') return 'Every week, by ' + WEEKDAYS[t.due_day_of_week ?? 0]
  if (t.frequency === 'monthly') return 'Every month, by the ' + (isLastDay(t.due_day_of_month) ? 'last day' : ordinal(t.due_day_of_month))
  return 'Every day'
}

const isLastDay = n => n == null || n === 31

/**
 * "To be done by" on Set up, as the Pick's choices and its value. '' is the
 * end of the week or month, kept as null.
 */
export const DAY_CHOICES = {
  weekly: [{ value: '', label: 'Sunday, the end of the week' }, ...[1, 2, 3, 4, 5, 6].map(value => ({ value, label: WEEKDAYS[value] }))],
  monthly: [{ value: '', label: 'The last day of the month' }, ...Array.from({ length: 30 }, (_, i) => ({ value: i + 1, label: 'The ' + ordinal(i + 1) }))],
}
export const dayPicked = t => ({ weekly: t.due_day_of_week || '', monthly: isLastDay(t.due_day_of_month) ? '' : t.due_day_of_month })

/** What the day means, under the choice. */
export const dayHint = frequency => (frequency === 'weekly'
  ? 'It can be ticked all week. Before that day it isn\'t counted as missing. After it, it shows as late.'
  : 'It can be ticked all month. Before that day it isn\'t counted as missing. After it, it shows as late.')

/** The ticks on screen: the list as kept, with what was tapped here and isn't kept yet on top. */
export const shownTicks = (items, kept, tapped) => Object.fromEntries(items.map(it => [it.id, tapped[it.id] ?? !!kept[it.id]?.checked]))
