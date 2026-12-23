// The action log in words. Relative imports only: api/test reads this file.

const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

export const PRIORITIES = {
  low: { label: 'Low', tone: 'plain' },
  medium: { label: 'Medium', tone: 'info' },
  high: { label: 'High', tone: 'due' },
  critical: { label: 'Urgent', tone: 'late' },
}

/** Late once its day has gone; on the day itself it is due today. */
export const isLate = (e, today) => !e.is_completed && !!e.due_date && String(e.due_date).slice(0, 10) < today
export const isToday = (e, today) => !e.is_completed && !!e.due_date && String(e.due_date).slice(0, 10) === today

/** The sentence under the page's name, from the actions still to do. */
export function actionsSentence(open, today) {
  if (!open.length) return 'Nothing needs doing.'
  const late = open.filter(e => isLate(e, today)).length, due = open.filter(e => isToday(e, today)).length
  return [count(open.length, 'job') + ' to do.', late && count(late, 'is late.', 'are late.'), due && count(due, 'is due today.', 'are due today.')].filter(Boolean).join(' ')
}
