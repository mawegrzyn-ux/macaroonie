// The Menus page in words. Relative imports only: api/test reads this file.

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])

/** Where a menu stands: [{ label, tone }], the first the one that matters most. `when` writes a time. */
export function menuState(menu, when) {
  const p = menu.publish
  if (!p) return []
  const out = [!p.live_at ? { label: 'Not live yet', tone: 'plain' }
    : p.changed ? { label: 'Changes not live', tone: 'due' }
    : { label: 'Live', tone: 'done' }]
  if (p.scheduled_at) out.push({ label: 'Goes live ' + when(p.scheduled_at), tone: 'info' })
  if (!menu.is_published) out.push({ label: 'Hidden from guests', tone: 'plain' })
  return out
}

/** The sentence under the page's name: `one` and `many` are what this group calls a menu. */
export function menusSentence(menus, one = 'menu', many = one + 's') {
  if (!menus.length) return 'No ' + many + ' yet.'
  const head = menus.length + ' ' + (menus.length === 1 ? one : many) + '.'
  const changed = menus.filter(m => m.publish?.live_at && m.publish.changed)
  if (changed.length > 2) return head + ' ' + changed.length + " have changes that aren't live."
  if (changed.length) return head + ' ' + list(changed.map(m => m.name)) + (changed.length === 1 ? ' has' : ' have') + " changes that aren't live."
  const never = menus.filter(m => m.publish && !m.publish.live_at)
  if (never.length === menus.length) return head + ' Nothing is live yet.'
  return head + (never.length ? '' : ' Everything is live.')
}

/** A menu's web address from its name: lower case, digits and hyphens. */
export const addressFrom = name => String(name).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
