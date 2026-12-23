// What a plain form says when it can't be saved (PlainForm.jsx). No imports:
// api/test reads this file.

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
// "Rate (£)" is Rate in a sentence.
const nameOf = f => String(f.label || f.key).replace(/\s*\([^)]*\)$/, '')

/** What the route's check said of a value, for a person: its own sentence, never the checker's. */
export function issueWords(said) {
  if (said === 'Required') return 'Needed'
  return !said || /^(Invalid|Expected|String must|Number must|Array must|Unrecognized)/.test(said) ? 'This isn\'t right' : String(said)
}

/**
 * A refused save's issues ({ email: ['Enter a valid email address'] }), by the
 * field they are about: { byField, rest }. `rest`: about something the form
 * doesn't draw, as sentences.
 */
export function issuesByField(issues, fields) {
  const byField = {}, rest = []
  for (const [key, said] of Object.entries(issues && typeof issues === 'object' ? issues : {})) {
    const words = issueWords([].concat(said)[0])
    if (fields.some(f => f.key === key && !f.in)) byField[key] = words
    else rest.push(words)
  }
  return { byField, rest: [...new Set(rest)] }
}

/** Beside Save: which fields stop it. '' when none does. */
export function stopsSaving(fields, problems) {
  const names = want => fields.filter(f => problems[f.key] && (problems[f.key] === 'Needed') === want).map(nameOf)
  const needed = names(true), wrong = names(false)
  return [
    needed.length && list(needed) + (needed.length === 1 ? ' is' : ' are') + ' still needed.',
    wrong.length && 'Look at ' + list(wrong) + ' again.',
  ].filter(Boolean).join(' ')
}
