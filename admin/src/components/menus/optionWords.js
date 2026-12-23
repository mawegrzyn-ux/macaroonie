// Dish options in words. Relative imports only: api/test reads this file.

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])

/** How many a guest picks: "Pick 1", "Pick up to 3", "Pick 2 to 4". */
export function pickWords(min = 1, max = 1) {
  const a = Math.max(0, Number(min ?? 1)), b = Math.max(1, Number(max ?? 1))
  if (a === b) return 'Pick ' + a
  if (a === 0) return b === 1 ? 'Pick 1 or none' : 'Pick up to ' + b
  return 'Pick ' + a + ' to ' + b
}

/** A group in a line: how many are picked, and what the option's price does. */
export function groupSays(g) {
  const priced = (g.options || []).some(o => o.price_pence)
  return pickWords(g.min_select, g.max_select) + '. ' + (!priced ? 'No change to the price.'
    : g.price_mode === 'extra' ? 'Prices are added to the dish.' : 'The option sets the price.')
}

/** The sentence under the page's name. */
export function optionsSentence(groups) {
  if (!groups.length) return 'No option groups yet.'
  const head = groups.length + (groups.length === 1 ? ' option group.' : ' option groups.')
  const empty = groups.filter(g => !(g.options || []).length)
  if (empty.length > 3) return head + ' ' + empty.length + ' have nothing to pick from yet.'
  return head + (empty.length ? ' ' + list(empty.map(g => g.name)) + (empty.length === 1 ? ' has' : ' have') + ' nothing to pick from yet.' : '')
}

/** An option or a combo's typed choice with something on it and no name: a save leaves it out, so it is asked about first. */
export const noName = o => !(o.label || '').trim() && !!(o.price_pence || o.image_url || o.photo_url || (o.description || '').trim() || (o.kitchen_name || '').trim() || o.level != null || o.child_group_id)

/** A menu's combos with such a choice in them, a sentence each. */
export function unnamedChoices(menu) {
  const out = []
  for (const s of menu?.sections || []) for (const it of s.items || []) {
    if (it.kind !== 'combo') continue
    for (const [i, step] of (it.combo?.steps || []).entries()) {
      if ((step.options || []).some(o => o.type === 'custom' && noName(o))) {
        out.push((it.name || 'A combo') + ', ' + ((step.name || '').trim() || 'step ' + (i + 1)) + ': something to pick has no name. Name it or take it off.')
      }
    }
  }
  return out
}

/** What stops a group from being saved, or null. */
export function groupProblem(d) {
  if (!(d.name || '').trim()) return 'Give the group a name.'
  if (Number(d.min_select ?? 1) > Number(d.max_select ?? 1)) return '"At most" can\'t be less than "at least".'
  if ((d.options || []).some(noName)) return 'An option has no name. Name it or take it off.'
  return null
}

/** What an option has besides its name and price, for its closed row. */
export function optionExtras(o, groups = []) {
  const then = groups.find(g => g.id === o.child_group_id)
  const pics = [o.image_url, o.photo_url].filter(Boolean).length
  return [
    pics ? (pics === 1 ? '1 picture' : '2 pictures') : null,
    (o.description || '').trim() ? 'a line of words' : null,
    o.level != null ? 'level ' + o.level : null,
    then ? 'then asks ' + then.name : null,
  ].filter(Boolean).join(', ')
}

/** The kiosk part of a group, closed: how much of it is its own. */
export function kioskSays(d) {
  const own = [d.kiosk_display, d.kiosk_tiles, d.kiosk_entrance, d.kiosk_pick_photo].filter(Boolean).length + (d.kiosk_pictures != null ? 1 : 0)
    + ((d.scale_low || '').trim() || (d.scale_high || '').trim() ? 1 : 0)
  return own ? own + (own === 1 ? ' thing' : ' things') + ' set for this group' : 'As the kiosk design says'
}
