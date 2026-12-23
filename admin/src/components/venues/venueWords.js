// The Venues page in words. Relative imports only: api/test reads this file.

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])

/** The sentence under the page's name. */
export function venuesSentence(venues) {
  if (!venues.length) return 'No venues yet.'
  const off = venues.filter(v => !v.is_active)
  return venues.length + (venues.length === 1 ? ' venue.' : ' venues.')
    + (off.length ? ' ' + (off.length > 3 ? off.length + ' are' : list(off.map(v => v.name)) + (off.length === 1 ? ' is' : ' are')) + ' hidden from guests.' : '')
}

/** "Europe/London" as "London", "America/New_York" as "New York". */
export const zoneName = tz => (tz || '').split('/').pop().replace(/_/g, ' ')

/** A venue in a line: "14 tables. London time, GBP." */
export function venueLine(v) {
  const n = Number(v.table_count) || 0
  return (n ? n + (n === 1 ? ' table' : ' tables') : 'No tables yet') + '. ' + zoneName(v.timezone) + ' time, ' + v.currency + '.'
}

/** A web address part: lower case, digits and hyphens. */
export const slugOk = s => /^[a-z0-9-]{1,100}$/.test(s || '')

/** What stops the venue from being saved, or null. */
export function venueProblem(v) {
  if (!(v.name || '').trim()) return 'Give the venue a name.'
  if (!slugOk(v.slug)) return 'The web address takes lower case letters, numbers and hyphens only.'
  if (!/^[A-Z]{3}$/.test(v.currency || '')) return 'The currency is three letters, such as GBP.'
  return null
}
