// The words of Order flows (/pos/flows and the designer /pos/flows/:id): a
// flow as one sentence, where it runs, and each step of the designer in a
// line. No React and relative imports only: api/test/
// till-order-flows-words.test.mjs reads this file. The rules are
// shared/pos/orderFlows.js.

import { channelKey, dishesText, orList } from '../../../../shared/pos/orderFlows.js'

/** What every id is called, from the catalogue (GET /pos/order-flows/catalog). */
export function namesOf(catalog) {
  const items = {}, sections = {}, prices = {}, images = {}
  for (const m of catalog?.menus || []) {
    for (const s of m.sections) {
      sections[s.id] = s.title
      for (const i of s.items) { items[i.id] = i.name; prices[i.id] = i.price_pence; if (i.image_url) images[i.id] = i.image_url }
    }
  }
  const by = (list, key = 'name') => Object.fromEntries((list || []).map(x => [x.id, x[key]]))
  return {
    items, sections, prices, images,
    types: by(catalog?.order_types), charges: by(catalog?.charges), venues: by(catalog?.venues),
    tills: by(catalog?.tills), kiosks: by(catalog?.kiosks),
  }
}

/**
 * What flowWarnings() needs to know about the company: revenue streams by
 * name, where each till and kiosk is, the dishes with choices to make, the
 * charges.
 */
export function placesOf(catalog) {
  const channels = {}
  for (const c of catalog?.channels || []) channels[channelKey(c.name)] = c.venues.map(v => v.id)
  const at = list => Object.fromEntries((list || []).map(t => [t.id, t.venue_id]))
  const choices = new Set()
  for (const m of catalog?.menus || []) for (const sct of m.sections) for (const i of sct.items) if (i.needs_choices) choices.add(i.id)
  return {
    channels, tills: at(catalog?.tills), kiosks: at(catalog?.kiosks), choices,
    charges: Object.fromEntries((catalog?.charges || []).map(c => [c.id, c])),
  }
}

const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s)
const named = (names, kind, id, gone) => names?.[kind]?.[id] || gone
const a = word => (/^[aeiou]/i.test(word) ? 'an ' : 'a ') + word

const typesOf = (f, names) => f.match.type_ids.map(id => named(names, 'types', id, 'removed type'))
const dishesOf = (f, names) => dishesText(f.match.item_ids, f.match.section_ids, names)
const inStreams = f => (f.match.stream_names.length ? ' in ' + orList(f.match.stream_names) : '')

/** What stops it, after the act: ", unless the order has ...". */
function unless(f, names) {
  const m = f.match
  const out = []
  if (m.not_item_ids.length || m.not_section_ids.length) out.push('has ' + dishesText(m.not_item_ids, m.not_section_ids, names))
  if (f.kind === 'ask' && f.ask?.skip_if_has) out.push('has ' + (f.ask.item_ids.length > 1 ? 'one of those' : 'it') + ' already')
  return out.length ? ', unless the order ' + orList(out) : ''
}

/** When it acts: "When Pad Thai is added to a Delivery order in Bar", "At checkout", "On Delivery orders". */
export function whenWords(f, names = {}) {
  const types = typesOf(f, names), dishes = dishesOf(f, names), at = inStreams(f)
  const order = types.length ? a(orList(types)) + ' order' : at ? 'an order' : ''
  if (f.kind === 'ask' && f.trigger === 'dish_added') {
    return 'When ' + (dishes || 'any dish') + ' is added' + (order ? ' to ' + order + at : '')
  }
  if (f.kind === 'ask') {
    return 'At checkout' + (dishes ? ', when ' + (order || 'the order') + at + ' has ' + dishes : order ? ' on ' + orList(types) + (types.length ? ' orders' : 'orders') + at : '')
  }
  if (dishes) return 'When ' + (order || 'an order') + at + ' has ' + dishes
  return types.length ? 'On ' + orList(types) + ' orders' + at : at ? 'On orders' + at : 'On every order'
}

/** What it does: "ask "Add a drink?" and offer Coke or Sprite", "add Bag charge". */
export function doesWords(f, names = {}) {
  if (f.kind === 'ask') {
    const dishes = f.ask.item_ids.map(id => named(names, 'items', id, 'a dish no longer on the menu'))
    return (f.ask.title.trim() ? 'ask "' + f.ask.title.trim() + '"' : 'ask a question not written yet')
      + ' and offer ' + (dishes.length > 4 ? count(dishes.length, 'dish', 'dishes') : orList(dishes) || 'dishes not picked yet')
  }
  const adds = f.adds.map(x => (x.kind === 'charge'
    ? named(names, 'charges', x.charge_id, 'a charge no longer on the list')
    : (x.qty > 1 ? x.qty + ' x ' : '') + named(names, 'items', x.item_id, 'a dish no longer on the menu')))
  return 'add ' + (orList(adds, 'and') || 'something not picked yet')
}

/** The whole flow as one sentence. */
export const flowSentence = (f, names = {}) => whenWords(f, names) + ', ' + doesWords(f, names) + unless(f, names) + '.'

/** Where it runs: "On every till at every venue.", "On Front till and every kiosk at Ware." */
export function whereWords(f, names = {}) {
  const pick = (ids, kind, every, none, gone) => (ids == null ? every : ids.length ? orList(ids.map(id => named(names, kind, id, gone)), 'and') : none)
  const on = []
  if (f.apps.includes('till')) on.push(pick(f.till_ids, 'tills', 'every till', 'no till yet', 'a till no longer there'))
  if (f.apps.includes('kiosk')) on.push(pick(f.kiosk_ids, 'kiosks', 'every kiosk', 'no kiosk yet', 'a kiosk no longer there'))
  if (f.apps.includes('online')) on.push('online orders')
  if (!on.length) return 'Nowhere yet: pick tills, kiosks or online ordering.'
  const at = f.venue_ids == null ? 'every venue' : f.venue_ids.length ? orList(f.venue_ids.map(id => named(names, 'venues', id, 'a venue no longer there')), 'and') : 'no venue yet'
  return 'On ' + orList(on, 'and') + ' at ' + at + '.'
}

/** The If step's lines: [] = every order. */
export function ifLines(f, names = {}) {
  const m = f.match
  const out = []
  if (m.stream_names.length) out.push('The order is in ' + orList(m.stream_names) + '.')
  if (m.type_ids.length) out.push('It is ' + a(orList(typesOf(f, names))) + ' order.')
  const dishes = dishesOf(f, names)
  if (dishes) out.push(f.kind === 'ask' && f.trigger === 'dish_added' ? 'The dish added is ' + dishes + '.' : 'It has ' + dishes + '.')
  if (m.not_item_ids.length || m.not_section_ids.length) out.push('It doesn\'t have ' + dishesText(m.not_item_ids, m.not_section_ids, names) + '.')
  if (f.kind === 'ask' && f.ask?.skip_if_has) out.push('It has none of the dishes offered yet.')
  return out
}

/** The When step in a line. */
export const whenLine = f => (f.kind === 'add' ? 'As soon as an order matches.' : f.trigger === 'checkout' ? 'At checkout, before anyone pays.' : 'When a dish is added.')

/** The Then step's lines. */
export function thenLines(f, names = {}) {
  if (f.kind === 'ask') return [cap(doesWords(f, names)) + '.']
  const fixed = f.adds.filter(x => !x.removable)
    .map(x => (x.kind === 'charge' ? named(names, 'charges', x.charge_id, 'a charge no longer on the list') : named(names, 'items', x.item_id, 'a dish no longer on the menu')))
  return [cap(doesWords(f, names)) + '.', ...(fixed.length ? ['Only a manager can take off ' + orList(fixed, 'or') + '.'] : [])]
}

/** The list's sentence: how many are on. */
export function flowsSentence(flows = []) {
  if (!flows.length) return 'Suggest a dish, or add a charge, without staff having to remember.'
  const on = flows.filter(f => f.on).length
  const wrong = flows.filter(f => f.problems?.length).length
  return (on === flows.length ? (on === 1 ? '1 order flow, and it is on.' : (on === 2 ? 'Both' : 'All ' + on) + ' order flows are on.') : (on ? on + ' of ' + flows.length + ' order flows ' + (on === 1 ? 'is' : 'are') + ' on.' : flows.length === 1 ? '1 order flow, and it is switched off.' : (flows.length === 2 ? 'Both' : 'All ' + flows.length) + ' order flows are switched off.'))
    + (wrong ? ' ' + (wrong === 1 ? '1 needs' : wrong + ' need') + ' finishing first.' : '')
}
