// The Menus page in words. Relative imports only: api/test reads this file.

import { CHANNELS, channelTimes } from '../../../../shared/menuTimes.js'
import { PLACES } from './menuTimesWords.js'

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

/**
 * Where a menu is on once it is live, for the Publish window. venues: GET
 * /menu-times/menus/:id's; hidden: Show it to guests is off; published: false
 * for one that isn't live yet. Deliveroo isn't in it: its menu changes when
 * someone uploads the file.
 */
export function liveWords(venues, { hidden = false, published = true } = {}) {
  const lead = published ? 'It is live now' : 'Once published it is live'
  if (hidden) {
    return lead + ". Guests don't see it: it is hidden. "
      + (published ? 'Tick Show it to guests in its settings, then publish it.' : 'Tick Show it to guests in its settings first.')
  }
  const on = [], some = [], off = []
  let timed = false
  for (const p of CHANNELS) {
    const has = venues.filter(v => v.places.includes(p))
    const at = has.filter(v => channelTimes(v.row, p) !== false)
    if (at.some(v => channelTimes(v.row, p))) timed = true
    if (!has.length) continue
    if (at.length === has.length) on.push(PLACES[p])
    else if (!at.length) off.push(PLACES[p])
    else some.push('On ' + PLACES[p] + ' at ' + (at.length === 1 ? at[0].name + ' only.' : at.length + ' of ' + has.length + ' venues.'))
  }
  const nowhere = !on.length && !some.length
  if (nowhere && !off.length) return lead + '. Menu times says where and when it is on.'
  return [
    lead + (on.length ? ' on ' + list(on) : '') + '.',
    ...some,
    off.length && 'Menu times has it off for ' + list(off) + (nowhere ? ", so guests don't see it yet." : '.'),
    timed && 'It shows at the times set in Menu times.',
  ].filter(Boolean).join(' ')
}

/** What was typed as a price, in pence; null when there is no number. "8,5" is £8.50 and "1,250" is £1,250. */
export function parsePrice(str) {
  const n = parseFloat(String(str ?? '').replace(/[£\s]/g, '').replace(/^([^.,]*),(\d{1,2})$/, '$1.$2').replace(/,/g, ''))
  return Number.isNaN(n) ? null : Math.round(n * 100)
}

/** A menu's web address from its name: lower case, digits and hyphens. */
export const addressFrom = name => String(name).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)

/** The sentence on Tax rates: how many there are, and the one used where nothing is set. */
export function taxSentence(rates) {
  const on = rates.filter(r => r.is_active)
  if (!on.length) return 'No tax rates yet.'
  const usual = on.find(r => r.is_default)
  return on.length + (on.length === 1 ? ' rate.' : ' rates.')
    + (usual ? ' A dish with no rate of its own is charged ' + usual.name + ', ' + Number(usual.rate) + '%.' : '')
}

/** The sentence on Allergen and diet tags. `missing`: how many of the 14 aren't set up. */
export function tagsSentence(allergens, diets, missing) {
  const n = (c, one, many) => c + ' ' + (c === 1 ? one : many)
  return n(allergens, 'allergen', 'allergens') + ' and ' + n(diets, 'diet tag', 'diet tags') + '.'
    + (missing ? ' ' + missing + ' of the 14 the law names ' + (missing === 1 ? 'is' : 'are') + ' missing.' : '')
}

/** The sentence on Menu translations. */
export function translationSentence(done, total, language) {
  if (!total) return 'Nothing to translate yet. Make a menu first.'
  if (done >= total) return 'Everything is in ' + language + '.'
  const left = total - done
  return done + ' of ' + total + ' are in ' + language + '. ' + left + (left === 1 ? ' shows' : ' show') + ' as written.'
}

/** The sentence on the Menu print designer: how many menus have a design of their own. */
export function printSentence(menus, designs) {
  if (!menus.length) return 'No menus yet.'
  const own = menus.filter(m => m.print_design_id)
  if (!own.length) return (designs ? '' : 'No designs yet. ') + 'Every menu prints in the automatic layout.'
  if (own.length === menus.length) return menus.length === 1 ? own[0].name + ' prints with its own design.' : 'Every menu prints with its own design.'
  return list(own.length > 3 ? [own.length + ' menus'] : own.map(m => m.name)) + (own.length === 1 ? ' prints' : ' print') + ' with a design. The rest use the automatic layout.'
}
