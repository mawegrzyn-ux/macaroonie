// Menu times in words: which menus are on now, and where. Relative imports
// only: api/test reads this file. The rules are shared/menuTimes.js.

import { menuOnAt } from '../../../../shared/menuSchedule.js'
import { channelTimes } from '../../../../shared/menuTimes.js'

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
export const PLACES = { web: 'the website', kiosk: 'the kiosks', till: 'the tills' }

/** The menus on at a place at `at` ({ date, dow, minutes }), by name. A menu not published yet, or hidden from guests, isn't there. */
export function onAt(rows, menus, place, at) {
  const byId = Object.fromEntries(menus.map(m => [m.id, m]))
  return rows.filter(r => {
    if (!byId[r.menu_id]?.shown) return false
    const times = channelTimes(r, place)
    return times !== false && menuOnAt(times, at)
  }).map(r => byId[r.menu_id].name)
}

/**
 * The sentence under the page's name. places: the ones this venue has
 * ('web' while online ordering is on, 'kiosk' and 'till' while it has any).
 * With no menu on, a till shows every menu and a kiosk takes no orders.
 */
export function menuTimesSentence({ rows, menus, places, at }) {
  if (!menus.length) return 'When each menu is on, on the website, the kiosks and the tills.'
  if (!places.length) return 'When each menu is on here. The website, kiosks and tills follow it once this venue has them.'
  const groups = new Map(), none = []
  for (const p of places) {
    const on = onAt(rows, menus, p, at)
    if (!on.length) { none.push(p); continue }
    const words = on.length > 3 ? on.length + ' menus' : list(on)
    groups.set(words, [...(groups.get(words) ?? []), PLACES[p]])
  }
  const out = [...groups].map(([names, where]) => names + ' on ' + list(where))
  const said = out.length ? ['On now: ' + out.join('; ') + '.'] : []
  if (none.includes('web')) said.push('No menu is on the website now.')
  if (none.includes('kiosk')) said.push('No menu is on the kiosks now, so they take no orders.')
  if (none.includes('till')) said.push('No menu is due on the tills now, so they show every menu.')
  return said.join(' ')
}
