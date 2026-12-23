// The dashboards in words. Relative imports only: api/test reads this file.

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])

/** "1 card", "4 cards", "no cards". */
export const countCards = n => (n ? n + (n === 1 ? ' card' : ' cards') : 'no cards')

/** Who sees it: "everyone", or everyone but the roles it is hidden from ("everyone but 2 roles" until they have loaded). */
export function seenByWords(hiddenRoleIds, roles) {
  const ids = hiddenRoleIds ?? []
  if (!ids.length) return 'everyone'
  const names = ids.map(id => roles.find(r => r.id === id)?.label).filter(Boolean)
  return 'everyone but ' + (names.length < ids.length ? ids.length + (ids.length === 1 ? ' role' : ' roles') : list(names))
}
