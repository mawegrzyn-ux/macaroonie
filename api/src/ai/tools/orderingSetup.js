// src/ai/tools/orderingSetup.js
//
// How a venue takes online orders, for Pepper (1 Jan 2027, no migration): the
// Online ordering setup page read and its everyday parts changed, and tonight's
// hours made longer. The orders themselves are tools/orders.js.
//
//   ordering_setup          whether guests can order and what stops them, the
//                           hours, dates with their own, the times and limits,
//                           where it delivers and for how much; a postcode or a
//                           date checked               web_ordering_setup, view
//   change_ordering_hours   orders taken later today, or the usual hours again;
//                           Undo                             web_orders, manage
//   change_ordering_setup   collection, delivery or both; a weekday's hours; a
//                           date with its own times or closed; how long an order
//                           takes, limits, the smallest order; Undo
//                                                    web_ordering_setup, manage
//   change_delivery         where it delivers and for how much, the time on the
//                           road, the most deliveries for each time, paying the
//                           driver, the message on a delivery; Undo
//                                                    web_ordering_setup, manage
//
// The settings are saved whole (PUT /api/orders/settings/:venueId): a change
// reads them, changes its own keys and sends all of them back, as the page does.
// Undo puts back those keys only, and only while they are as it left them. The
// words and what stops a guest are the page's own (shared/orderingSetupWords.js);
// a day's hours are dayWindows() (services/orderSvc.js), the rule the order page
// goes by. Payment, tips, the collection and email messages and phone orders are
// changed on the page.

import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { dayWindows } from '../../services/orderSvc.js'
import { ToolError, callApi, requireStaffPermission } from '../context.js'
import { RealDate, SeenPin, TimeStr, VenueText, audited, cardStamp, longDate, pence, pickByName, plural, sameAsCard, shortDate, venueFor, venueToday } from './util.js'
import { MAX_AREAS, MAX_POSTCODES, areaFor, areaMinimum, areaName, areasProblem, checkPostcode, fullPostcode, readPostcodes } from '../../../../shared/delivery.js'
import { methodWords, windowsWords } from '../../../../shared/orderWords.js'
import { DAY_NAMES, DAY_ORDER, MOST_DATES, WAYS, deliveryUnpaid, newDay, setupProblem, setupSentence, sortDays, waysOf, whatStops, windowsOf, withDay, withWays } from '../../../../shared/orderingSetupWords.js'

export const order = 60.5
export const sections = {}
export const promptLines = [
  'How a venue takes online orders: ordering_setup (can guests order and what stops them, the hours, a date\'s own times, how long an order takes, ' +
    'where it delivers and the charge; "do we deliver to SG12 9DP?"), change_ordering_hours (take orders later tonight), change_ordering_setup ' +
    '(collection, delivery or both; a weekday\'s hours; New Year\'s Eve closed or 12 to 9; how long an order takes), change_delivery ("deliver to ' +
    'SG13 as well, for 3.50"; the time on the road, paying the driver). Closing a day for table bookings ' +
    'is close_dates: online orders have their own days, so ask about both.',
]

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const settingsOf = async (ctx, venue) => callApi(ctx, 'GET', '/api/orders/settings/' + venue.id)
/** Can the group's Stripe account take payments? null when this person can't see it. */
const stripeReady = async ctx => callApi(ctx, 'GET', '/api/stripe').then(s => !!s?.ready, () => null)
const dayLine = d => shortDate(d.date) + (d.name ? ' (' + d.name + ')' : '') + ': ' + (d.windows?.length ? windowsWords(d.windows) : 'no online orders') + (d.early ? ', can be ordered for already' : '')
const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k] ?? null]))

/** Today's hours as the orders page has them: { usual, windows, extended }. */
async function hoursToday(ctx, venue) {
  const board = await callApi(ctx, 'GET', `/api/orders?venue_id=${venue.id}&date=${venueToday(venue)}`)
  const o = board.ordering || {}
  return { usual: [], windows: [], extended: null, ...o.hours_today, off: o.is_enabled === false, paused: !!o.is_paused }
}
// What the hours card showed, the day with it: left until tomorrow, it is not about today any more.
const hoursStamp = h => cardStamp([h.date, h.windows, h.extended?.until ?? null])
const notTaking = h => (h.off ? ['Online ordering is off here, so no guest can order until it is switched on.'] : h.paused ? ['Online orders are paused, so no guest can order until they are started again.'] : [])

const Window = z.object({ from: TimeStr, to: TimeStr.describe('Up to 23:59: a night past midnight ends there and the next day starts at 00:00') })
const Input = z.object({
  venue: VenueText,
  ways: z.enum(['collection', 'delivery', 'both']).optional().describe('How guests can get an order'),
  weekdays: z.object({
    days: z.array(z.enum(DAYS)).min(1).max(7), times: z.array(Window).max(6).describe('When orders are taken; an empty list: none that day'),
  }).optional().describe('The usual hours of some weekdays'),
  date: z.object({
    date: RealDate, name: z.string().trim().max(60).optional().describe('What the day is called, such as New Year\'s Eve'),
    times: z.array(Window).max(6).optional().describe('Its own times; an empty list: closed for online orders. Left out on a new date: that weekday\'s'),
    order_early: z.boolean().optional().describe('Guests can order for it already'),
    usual_again: z.boolean().optional().describe('True: take the date off, so it has its weekday\'s hours'),
  }).optional().describe('One date with times of its own'),
  takes_minutes: z.number().int().min(0).max(240).optional().describe('How long an order takes to make'),
  orders_per_time: z.number().int().min(1).max(500).nullable().optional().describe('The most orders for each time; null: no limit'),
  days_ahead: z.number().int().min(0).max(14).optional().describe('How many days ahead guests can order; 0: today only'),
  smallest_order: z.number().min(0).max(10000).optional().describe('In pounds; 0: none'),
  seen: SeenPin,
})

// What people ask for "tonight": it is kept until somebody changes it back.
const FOR_TONIGHT = ['collection_enabled', 'lead_time_mins', 'max_orders_per_slot', 'min_order_pence', 'delivery_areas', 'delivery_travel_mins', 'max_deliveries_per_slot']

const Areas = z.array(z.object({
  area: z.string().trim().min(1).max(60).optional().describe('An area there is, by its name or a postcode in it. Left out: a new area'),
  add: z.string().trim().min(2).max(2000).optional().describe('Postcodes it takes in (as well): SG13, SG12 7 or a whole one, with commas between'),
  take_off: z.string().trim().min(2).max(2000).optional().describe('Postcodes of its that it stops taking in'),
  name: z.string().trim().max(60).optional(),
  charge: z.number().min(0).max(1000).optional().describe('What delivery there costs the guest, in pounds; 0: free. A new area needs it'),
  smallest_order: z.number().min(0).max(10000).nullable().optional().describe('In pounds; null: the venue\'s own'),
  remove: z.boolean().optional().describe('True: stop delivering to this area'),
})).min(1).max(10)
const Delivery = z.object({
  venue: VenueText,
  areas: Areas.optional(),
  road_minutes: z.number().int().min(0).max(180).optional().describe('How long an order is on the road'),
  deliveries_per_time: z.number().int().min(1).max(500).nullable().optional().describe('The most deliveries for each time; null: no limit'),
  pay_the_driver: z.boolean().optional().describe('Guests can pay when it arrives'),
  message: z.string().trim().max(500).nullable().optional().describe('What guests read about a delivery; null: nothing'),
  seen: SeenPin,
})

/** What delivery to an area costs, as the setup page has it: "£2.50, from £15.00". */
const areaCharge = (a, minimum, cur) => (a.fee_pence ? pence(a.fee_pence, cur) : 'free') + (areaMinimum(a, minimum) ? ', from ' + pence(areaMinimum(a, minimum), cur) : '')
const SOME = 8
const postcodesOf = list => (list.length > SOME + 1 ? list.slice(0, SOME).join(', ') + ' and ' + (list.length - SOME) + ' more' : list.join(', '))
const areaLine = (a, minimum, cur) => (a.name ? a.name + ' (' + postcodesOf(a.postcodes) + ')' : postcodesOf(a.postcodes)) + ': ' + areaCharge(a, minimum, cur)

/** The area a person names: by its name, else by a postcode as it is written there, else the one a whole postcode falls in. Never a longer one: E1 is not E14. */
function areaNamed(areas, text) {
  const called = areas.filter(a => a.name && a.name.toLowerCase() === text.toLowerCase())
  if (called.length === 1) return called[0]
  if (called.length > 1) throw new ToolError('There are ' + called.length + ' areas called ' + called[0].name + ': say a postcode in the one you mean (' + called.map(a => postcodesOf(a.postcodes)).join('; ') + ').', 409)
  const r = readPostcodes(text), code = !r.problems.length && r.postcodes.length === 1 ? r.postcodes[0] : null
  if (!code) return pickByName(areas, text, areaName, 'delivery area', 'There are no delivery areas yet.')
  const hit = areas.find(a => a.postcodes.includes(code)) ?? (fullPostcode(code) ? areaFor(areas, code) : null)
  if (hit) return hit
  // "SG13" for the area called SG13 Hertford: a whole word of its name.
  const worded = areas.filter(a => (' ' + (a.name || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ') + ' ').includes(' ' + code + ' '))
  if (worded.length === 1) return worded[0]
  const wide = coveredBy(areas, code)
  if (wide) throw new ToolError(code + ' is part of ' + areaName(wide) + ' (' + postcodesOf(wide.postcodes) + '): change that area, or add ' + code + ' as one of its own with its charge.', 422)
  throw new ToolError('No delivery area has ' + code + '. ' + (areas.length ? 'There is: ' + areas.map(areaName).join('; ') + '.' : 'There are none yet.'), 404)
}
/** A postcode of an area and the wider ones it is part of, the closest first: SG12 7, SG12; W1D, W1. */
function widerOf(p) {
  const [out, inn] = p.split(' ')
  return [p, ...(inn?.length > 1 ? [out + ' ' + inn[0]] : []), ...(inn ? [out] : []), ...(/[0-9][A-Z]$/.test(out) ? [out.slice(0, -1)] : [])]
}
/** The area guests at one come under, a wider one included (as areaFor() has it for a whole postcode). */
function coveredBy(areas, p) {
  for (const w of widerOf(p)) {
    const a = areas.find(x => x.postcodes.includes(w))
    if (a) return a
  }
  return null
}

/** The areas with what was asked for changed: { areas, said: [[before, after]] } with a line for each area it touches, or why not. */
function changeAreas(areas, asked, { minimum, currency: cur }) {
  let list = areas.map(a => ({ ...a }))
  const touched = [], pounds = n => Math.round(n * 100)
  const codes = text => { const r = readPostcodes(text); if (r.problems.length) throw new ToolError(r.problems.join(' '), 422); return r.postcodes }
  for (const c of asked) {
    if (!c.area) {
      if (c.remove || c.take_off) throw new ToolError('Which area? ' + (areas.map(areaName).join('; ') || 'There are none yet') + '.', 422)
      if (!c.add) throw new ToolError('Which postcodes does the new area take in?', 422)
      if (c.charge === undefined) throw new ToolError('What does delivery to ' + c.add + ' cost the guest? 0 is free.', 422)
      const made = { id: randomUUID(), name: c.name || '', postcodes: codes(c.add), fee_pence: pounds(c.charge), min_order_pence: c.smallest_order == null ? null : pounds(c.smallest_order) }
      list.push(made); touched.push(made.id)
      continue
    }
    // Found among the areas as they are saved: an earlier change on this card may have put its postcode in another.
    const { id } = areaNamed(areas, c.area), was = list.find(a => a.id === id)
    if (!was) throw new ToolError(c.area + ' is taken off in the same change: say one or the other.', 422)
    if (!touched.includes(id)) touched.push(id)
    if (c.remove) { list = list.filter(a => a.id !== id); continue }
    const off = c.take_off ? codes(c.take_off) : [], strange = off.filter(p => !was.postcodes.includes(p))
    if (strange.length) throw new ToolError(strange.join(', ') + (strange.length === 1 ? ' isn\'t' : ' aren\'t') + ' in ' + areaName(was) + ': it has ' + postcodesOf(was.postcodes) + '.', 422)
    const now = {
      ...was, ...(c.name !== undefined ? { name: c.name } : {}), postcodes: [...new Set([...was.postcodes.filter(p => !off.includes(p)), ...(c.add ? codes(c.add) : [])])],
      ...(c.charge !== undefined ? { fee_pence: pounds(c.charge) } : {}), ...(c.smallest_order !== undefined ? { min_order_pence: c.smallest_order == null ? null : pounds(c.smallest_order) } : {}),
    }
    if (!now.postcodes.length) throw new ToolError('That is every postcode of ' + areaName(was) + ': take the area off instead.', 422)
    list = list.map(a => (a.id === id ? now : a))
  }
  if (list.length > MAX_AREAS) throw new ToolError('That makes ' + list.length + ' areas, and there can be ' + MAX_AREAS + ': add the postcodes to one there is.', 422)
  const full = list.find(a => a.postcodes.length > MAX_POSTCODES)
  if (full) throw new ToolError((full.name || 'One area') + ' would have ' + full.postcodes.length + ' postcodes, and an area takes ' + MAX_POSTCODES + ': put the rest in another one.', 422)
  const wrong = areasProblem(list)
  if (wrong) throw new ToolError(wrong.text, 422)
  // What delivery to some postcodes costs in the areas given: "SG12 7: £2.50, in Near"; or that there is none, but for a part of one that has an area of its own.
  const parts = (ps, where) => {
    const in_ = where.map(a => ({ a, has: a.postcodes.filter(q => widerOf(q).some(w => ps.includes(w))) })).filter(x => x.has.length)
    return in_.length ? ', except ' + in_.map(({ a, has }) => has.join(', ') + ' (' + areaCharge(a, minimum, cur) + ', in ' + areaName(a) + ')').join(' and ') : ''
  }
  const costs = (postcodes, where) => {
    const by = new Map()
    for (const p of postcodes) { const a = coveredBy(where, p); by.set(a, [...(by.get(a) || []), p]) }
    return [...by].map(([a, ps]) => (a ? ps.join(', ') + ': ' + areaCharge(a, minimum, cur) + ', in ' + areaName(a) : 'no delivery to ' + ps.join(', ') + parts(ps, where))).join('; ')
  }
  const said = touched.flatMap(id => {
    const a = areas.find(x => x.id === id), b = list.find(x => x.id === id)
    if (!a && !b) return []
    if (!a) return [[costs(b.postcodes, areas), (b.name ? b.name + ' (' + b.postcodes.join(', ') + ')' : b.postcodes.join(', ')) + ': ' + areaCharge(b, minimum, cur)]]
    if (!b) return [[areaLine(a, minimum, cur), costs(a.postcodes, list)]]
    if (cardStamp(a) === cardStamp(b)) return []
    // A long list is cut on a line, so what went in or out is named; and what goes in may have cost something else.
    const fresh = b.postcodes.filter(p => !a.postcodes.includes(p)), gone = a.postcodes.filter(p => !b.postcodes.includes(p))
    const long = Math.max(a.postcodes.length, b.postcodes.length) > SOME, moved = fresh.filter(p => { const x = coveredBy(areas, p); return x && x.id !== id })
    return [[
      areaLine(a, minimum, cur) + (moved.length ? '; ' + costs(moved, areas) : ''),
      areaLine(b, minimum, cur) + (long && fresh.length ? '; ' + fresh.join(', ') + ' added' : '') + (gone.length ? '; ' + costs(gone, list) : ''),
    ]]
  })
  return { areas: list, said }
}
const STAYS = 'It stays like this until somebody changes it back.'

/** What a change comes to: { venue, next, keys, before, after, warnings, was, now, stays }, or why not. now: when guests see it. */
async function setupPlan(ctx, input) {
  const venue = await venueFor(ctx, input.venue), cur = venue.currency
  const data = await settingsOf(ctx, venue), was = data.settings, ready = await stripeReady(ctx)
  let next = { ...was }
  const before = [], after = [], warnings = [], keys = new Set()
  const say = (ks, b, a) => { ks.forEach(k => keys.add(k)); before.push(b); after.push(a) }
  if (input.ways && input.ways !== waysOf(was)) {
    next = withWays(next, input.ways)
    say(['collection_enabled', 'delivery_enabled'], ...[was, next].map(s => 'Guests can have: ' + WAYS.find(w => w.value === waysOf(s)).label.toLowerCase().replace('both', 'collection or delivery')))
    if (input.ways === 'collection') warnings.push('Delivery orders already in are still to go out.')
    if (next.delivery_enabled && !(next.delivery_areas || []).length) throw new ToolError('Add the postcodes ' + venue.name + ' delivers to first: Online ordering setup, Delivery.', 422)
    // Delivery nobody can pay for isn't offered, and with no collection either every order stops: as the page says.
    const unpaid = deliveryUnpaid({ settings: next, gateways: data.gateways, stripeReady: ready })
    if (unpaid && input.ways === 'delivery') throw new ToolError(unpaid + ' Until then delivery alone would stop every order.', 422)
    if (unpaid) warnings.push(unpaid)
  }
  const today = venueToday(venue)
  const windows = list => list.map(w => { if (w.to < w.from) throw new ToolError(w.from + ' to ' + w.to + ' runs past midnight: end it at 23:59 and start the next day at 00:00.', 422); return { open: w.from, close: w.to } }).sort((a, b) => (a.open < b.open ? -1 : 1))
  for (const name of input.weekdays?.days || []) {
    const d = DAYS.indexOf(name), now = windows(input.weekdays.times), had = windowsOf(next, d)
    if (JSON.stringify(had) === JSON.stringify(now)) continue
    next = { ...next, hours: withDay(next, d, now) }
    say(['hours'], DAY_NAMES[d] + 's: ' + windowsWords(had), DAY_NAMES[d] + 's: ' + windowsWords(now))
  }
  if (input.date) {
    const { date, name, times, order_early: early, usual_again: usual } = input.date
    if (date < today) throw new ToolError(longDate(date) + ' has gone by.', 422)
    const had = (next.special_days || []).find(d => d.date === date) || null
    const line = d => (d ? dayLine(d) : shortDate(date) + ': the usual ' + windowsWords(dayWindows({ ...next, special_days: [], hours_extension: null }, date)))
    if (usual) {
      if (!had) throw new ToolError(longDate(date) + ' has its usual hours already.', 422)
      next = { ...next, special_days: next.special_days.filter(d => d.date !== date) }
      say(['special_days'], line(had), line(null))
    } else {
      const day = { ...(had || newDay(next, date)), ...(name !== undefined ? { name } : {}), ...(times ? { windows: windows(times) } : {}), ...(early !== undefined ? { early } : {}) }
      if (!had && !times && early === undefined) throw new ToolError('Say its times, that it is closed, or that guests can order for it already.', 422)
      if (JSON.stringify(had) !== JSON.stringify(day)) {
        // The days gone by go, as a save drops them: with them the list could be too long to save.
        next = { ...next, special_days: sortDays([...(next.special_days || []).filter(d => d.date !== date && d.date >= today), day]) }
        if (next.special_days.length > MOST_DATES) throw new ToolError(venue.name + ' has ' + MOST_DATES + ' dates with times of their own already, the most it can have: take one off first.', 422)
        say(['special_days'], line(had), line(day))
        if (!day.windows.length) warnings.push('Table bookings that day are apart: closing those is done for the venue\'s closed dates.')
      }
    }
  }
  // Made longer for today (the orders board), today keeps its later end: said when its hours are changed and that would still hold.
  const plain = s => JSON.stringify(dayWindows({ ...s, hours_extension: null }, today))
  if (was.hours_extension?.date === today && plain(was) !== plain(next) && JSON.stringify(dayWindows(next, today)) !== plain(next)) {
    throw new ToolError('Today was made longer, until ' + was.hours_extension.until + ', and that would still hold: go back to today\'s usual hours first.', 422)
  }
  const set = (key, label, value, text) => {
    if (value === undefined || (value ?? null) === (was[key] ?? null)) return
    next = { ...next, [key]: value }; say([key], label + ': ' + text(was[key]), label + ': ' + text(value))
  }
  set('lead_time_mins', 'An order takes', input.takes_minutes, v => plural(Number(v) || 0, 'minute'))
  set('max_orders_per_slot', 'Orders for each time', input.orders_per_time, v => (v == null ? 'no limit' : 'up to ' + v))
  set('max_days_ahead', 'Guests can order', input.days_ahead, v => (v ? 'up to ' + plural(v, 'day') + ' ahead' : 'for today only'))
  set('min_order_pence', 'Smallest order', input.smallest_order === undefined ? undefined : Math.round(input.smallest_order * 100), v => (v ? pence(v, cur) : 'none'))
  if (input.areas) {
    const { areas, said } = changeAreas(next.delivery_areas || [], input.areas, { minimum: next.min_order_pence, currency: cur })
    if (!areas.length && next.delivery_enabled) throw new ToolError('That is the last area, and ' + venue.name + ' delivers: change it to collection only instead.', 422)
    if (said.length) next = { ...next, delivery_areas: areas }
    said.forEach(([b, a]) => say(['delivery_areas'], b, a))
  }
  set('delivery_travel_mins', 'On the road', input.road_minutes, v => plural(Number(v) || 0, 'minute'))
  set('max_deliveries_per_slot', 'Deliveries for each time', input.deliveries_per_time, v => (v == null ? 'no limit' : 'up to ' + v))
  set('delivery_pay_on_arrival', 'Guests can pay the driver', input.pay_the_driver, v => (v ? 'yes' : 'no'))
  set('delivery_instructions', 'Message about a delivery', input.message === undefined ? undefined : input.message || null, v => v || 'none')
  if (!keys.size) throw new ToolError('That is how ' + venue.name + ' takes online orders already, so there is nothing to change.', 422)
  const wrong = setupProblem(next)
  if (wrong) throw new ToolError(wrong.text, 422)
  // What would now stop every order, said before it does, as the page says it.
  const stopsOf = settings => whatStops({ settings, menus: data.online_menus || [], site: null, gateways: data.gateways, stripeReady: ready, today })
  const had = stopsOf(was).map(x => x.key), stops = stopsOf(next).filter(x => !had.includes(x.key)).map(x => 'Guests can\'t order at all with this: ' + x.text)
  const delivery = [...keys].every(k => /deliver/.test(k)) && !stops.length
  const unseen = [
    !next.is_enabled ? 'Online ordering is off at ' + venue.name + ', so no guest sees this until it is switched on.'
      : next.is_paused ? 'Online orders are paused at ' + venue.name + ', so no guest can order until they are started again.'
        : delivery && !next.delivery_enabled ? venue.name + ' offers collection only, so no guest sees this until delivery is switched on.' : null,
    // Delivery nobody can pay for isn't offered, now that paying the driver goes or since before: said with a pause too, or it is a surprise afterwards.
    delivery ? deliveryUnpaid({ settings: next, gateways: data.gateways, stripeReady: ready }) : null,
  ].filter(Boolean)
  return {
    venue, was, next, keys: [...keys], before, after, warnings: [...stops, ...warnings, ...unseen],
    now: [...stops, ...unseen].join(' ') || 'Guests see it now.', stays: [...keys].some(k => FOR_TONIGHT.includes(k)),
  }
}
/** What a change of these settings answers, for both tools. */
const setupCard = (p, title) => ({
  title, lines: [...(p.now === 'Guests see it now.' ? ['Guests see it at once'] : []), ...(p.stays ? [STAYS] : [])], before: p.before, after: p.after,
  ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
  confirmLabel: 'Change it', pin: { venue: p.venue.id, seen: planStamp(p) },
})
async function saveSetup(ctx, input) {
  const p = await setupPlan(ctx, input)
  sameAsCard(input, planStamp(p), 'The online ordering setup')
  await callApi(ctx, 'PUT', '/api/orders/settings/' + p.venue.id, { body: p.next })
  // As it was saved: a date gone by is dropped there.
  const { settings } = await settingsOf(ctx, p.venue)
  return { venue: p.venue.name, now: p.after, ...(p.warnings.length ? { to_look_at: p.warnings } : {}), message: ['Changed.', p.now, ...(p.stays ? [STAYS] : [])].join(' '), _undo: { venue_id: p.venue.id, was: pick(p.was, p.keys), set: pick(settings, p.keys) } }
}
async function undoSetup(ctx, undo) {
  await requireStaffPermission(ctx, 'web_ordering_setup', 'manage')
  const venue = await venueFor(ctx, undo.venue_id), { settings } = await settingsOf(ctx, venue)
  if (cardStamp(pick(settings, Object.keys(undo.set))) !== cardStamp(undo.set)) throw new ToolError('This was changed again since, so it can\'t be undone.', 409)
  await callApi(ctx, 'PUT', '/api/orders/settings/' + venue.id, { body: { ...settings, ...undo.was } })
  return { message: venue.name + ' takes online orders as it did before.' }
}
const planStamp = p => cardStamp([p.venue.id, pick(p.was, p.keys)])

export const tools = [
  {
    name: 'ordering_setup',
    title: 'How a venue takes online orders',
    activity: 'Looked at the online ordering setup',
    section: 'orders',
    modules: ['web_ordering_setup'],
    readOnly: true,
    description:
      'A venue\'s online ordering as it is set up: whether guests can order now and what stops them; collection, delivery or both; the hours each ' +
      'day and the dates with times of their own; how long an order takes, how far ahead and the limits; the smallest order, tips and ways to pay; the ' +
      'areas it delivers to with each charge and smallest order. With postcode: whether it is delivered to and for how much. With date: that day\'s times.',
    input: z.object({ venue: VenueText, postcode: z.string().trim().min(2).max(12).optional(), date: RealDate.optional() }),
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'web_ordering_setup', 'view')
      const venue = await venueFor(ctx, input.venue), cur = venue.currency
      const d = await settingsOf(ctx, venue), s = d.settings
      // The website's own switch is its area's: left unsaid when this person can't see it.
      const site = await callApi(ctx, 'GET', '/api/website/tenant-site').catch(() => null)
      const today = venueToday(venue), stripe = await stripeReady(ctx), areas = s.delivery_areas || []
      const stops = whatStops({ settings: s, menus: d.online_menus || [], site: site?.id ? site : null, gateways: d.gateways, stripeReady: stripe, today })
      const unpaid = deliveryUnpaid({ settings: s, gateways: d.gateways, stripeReady: stripe })
      const charge = a => areaCharge(a, s.min_order_pence, cur)
      const at = input.postcode ? checkPostcode(areas, input.postcode) : null
      const upcoming = (s.special_days || []).filter(x => x.date >= today)
      return {
        venue: venue.name, now: setupSentence({ venue: venue.name, settings: s, stops, today }),
        ...(s.is_paused && s.pause_message ? { paused_message: s.pause_message } : {}),
        ...(stops.length ? { what_stops_guests: stops.map(x => x.text) } : {}),
        // Kept from someone limited to certain venues: then it is said, not taken as fine.
        ...(stripe === null && s.payment_methods.includes('stripe') ? { not_checked: 'whether the group\'s card account can take payments: somebody who has every venue sees that on Online ordering setup, Payment' } : {}),
        ...(at ? { postcode: !s.delivery_enabled ? venue.name + ' doesn\'t deliver: ' + (at.ok ? at.postcode + ' is in an area kept for when it does' : 'collection only') + '.' : at.ok && unpaid ? 'Not yet. ' + at.postcode + ' is in an area ' + venue.name + ' delivers to (' + areaName(at.area) + ': ' + charge(at.area) + '), but ' + unpaid[0].toLowerCase() + unpaid.slice(1) : at.ok ? 'Yes, to ' + at.postcode + ' (' + areaName(at.area) + '): ' + charge(at.area) : at.code === 'outside' ? 'No, ' + venue.name + ' doesn\'t deliver there.' : at.error + '.' } : {}),
        ...(input.date ? { that_day: longDate(input.date) + ': ' + (dayWindows(s, input.date).length ? windowsWords(dayWindows(s, input.date)) : 'no online orders') } : {}),
        guests_can_have: WAYS.find(w => w.value === waysOf(s)).label.toLowerCase().replace('both', 'collection or delivery'),
        today: windowsWords(dayWindows(s, today)) + (s.hours_extension?.date === today ? ', made longer for today' : ''),
        usual_hours: DAY_ORDER.map(x => DAY_NAMES[x] + ': ' + windowsWords(windowsOf(s, x))),
        ...(upcoming.length ? { dates_with_their_own_times: upcoming.map(dayLine) } : {}),
        times: {
          an_order_takes: plural(s.lead_time_mins, 'minute'), a_time_every: plural(s.slot_interval_mins, 'minute'), as_soon_as_possible: !!s.allow_asap,
          orders_for_each_time: s.max_orders_per_slot ? 'up to ' + s.max_orders_per_slot : 'no limit', order_ahead: s.max_days_ahead ? 'up to ' + plural(s.max_days_ahead, 'day') : 'today only',
          accepted: s.auto_accept ? 'by itself' : 'by staff',
        },
        smallest_order: s.min_order_pence ? pence(s.min_order_pence, cur) : 'none', tips: s.tips_enabled ? (s.tip_percents || []).map(x => x + '%').join(', ') : 'not asked for',
        ways_to_pay: (s.payment_methods || []).map(k => methodWords(k)),
        messages: {
          ...(s.collection_instructions ? { on_collecting: s.collection_instructions } : {}), ...(s.delivery_instructions ? { on_delivery: s.delivery_instructions } : {}),
          ...(s.confirmation_note ? { in_the_confirmation_email: s.confirmation_note } : {}),
        },
        ...(areas.length || s.delivery_enabled ? {
          delivery: {
            on: !!s.delivery_enabled, ...(unpaid ? { not_offered_yet: unpaid } : {}), areas: areas.slice(0, 40).map(a => areaName(a) + (a.name ? ' (' + plural(a.postcodes.length, 'postcode') + ')' : '') + ': ' + charge(a)),
            on_the_road: plural(s.delivery_travel_mins, 'minute'), deliveries_for_each_time: s.max_deliveries_per_slot ? 'up to ' + s.max_deliveries_per_slot : 'no limit', pay_the_driver: !!s.delivery_pay_on_arrival,
          },
        } : {}),
        phone_orders_at_the_till: !!s.phone_orders, page: '/orders/settings',
      }
    },
  },

  {
    name: 'change_ordering_hours',
    class: 'reversible',
    title: 'Take online orders later today',
    activity: 'Looked at today\'s ordering hours',
    section: 'orders',
    description: 'Takes online orders later today than usual (until: "23:00"), or goes back to the usual hours (usual_again). Today only; on a day that is closed it opens from now. To stop taking orders now, pause_online_orders; for any other day, change_ordering_setup.',
    input: z.object({ venue: VenueText, until: TimeStr.optional().describe('Up to 23:59'), usual_again: z.boolean().optional(), seen: SeenPin }),
    confirm: true,
    editable: { until: { label: 'Until', kind: 'time' } },
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      const venue = await venueFor(ctx, undo.venue_id), now = await hoursToday(ctx, venue)
      if (now.date !== undo.date || (now.extended?.until ?? null) !== undo.set) throw new ToolError('Today\'s hours were changed again since, so this can\'t be undone.', 409)
      const back = await callApi(ctx, 'POST', '/api/orders/hours/' + venue.id, { body: { until: undo.was } })
      return { message: 'Online orders today: ' + windowsWords(back.windows) + ', as before.' }
    },
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      if (!!input.until === !!input.usual_again) throw new ToolError('Until what time, or the usual hours again?', 422)
      const venue = await venueFor(ctx, input.venue), now = await hoursToday(ctx, venue)
      // The time changed on a card left until tomorrow makes the card again, and is no way round its day.
      sameAsCard(input, hoursStamp(now), 'The day or its hours')
      if (input.usual_again && !now.extended) throw new ToolError(venue.name + ' has its usual hours today already: ' + windowsWords(now.usual) + '.', 422)
      const last = now.usual.at(-1)
      const then = input.usual_again ? now.usual : last ? [...now.usual.slice(0, -1), { open: last.open, close: input.until }] : [{ open: now.now, close: input.until }]
      if (input.until && last && input.until <= last.close) throw new ToolError('Online ordering runs until ' + last.close + ' today already: pick a later time.', 422)
      if (input.until && input.until <= now.now) throw new ToolError('Pick a time later than now (' + now.now + ').', 422)
      return {
        title: input.until ? 'Take online orders until ' + input.until + ' today?' : 'Back to the usual hours today?',
        lines: [venue.name, 'Today only'], before: ['Online orders: ' + windowsWords(now.windows)], after: ['Online orders: ' + windowsWords(then)],
        ...(input.until || notTaking(now).length ? { warningTitle: 'Check', warnings: [...(input.until ? ['The kitchen has to be there to make them.'] : []), ...notTaking(now)] } : {}),
        confirmLabel: input.until ? 'Take them later' : 'Usual hours', pin: { venue: venue.id, seen: hoursStamp(now) },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'web_orders', 'manage')
      if (!!input.until === !!input.usual_again) throw new ToolError('Until what time, or the usual hours again?', 422)
      return audited(ctx, 'change_ordering_hours', input, async () => {
        const venue = await venueFor(ctx, input.venue), was = await hoursToday(ctx, venue)
        sameAsCard(input, hoursStamp(was), 'The day or its hours')
        const out = await callApi(ctx, 'POST', '/api/orders/hours/' + venue.id, { body: { until: input.until ?? null } })
        return { venue: venue.name, today: windowsWords(out.windows), message: ['Online orders today: ' + windowsWords(out.windows) + '.', ...notTaking(was)].join(' '), _undo: { venue_id: venue.id, date: out.date, was: was.extended?.until ?? null, set: input.until ?? null } }
      })
    },
  },

  {
    name: 'change_ordering_setup',
    class: 'reversible',
    title: 'Change how a venue takes online orders',
    activity: 'Looked at the online ordering setup',
    section: 'orders',
    modules: ['web_ordering_setup'],
    description:
      'Changes how one venue takes online orders, for guests at once: collection, delivery or both; the hours of some weekdays; one date with its own ' +
      'times, closed, or open to order for already (a bank holiday); how long an order takes, how many for each time, how many days ahead, the smallest ' +
      'order. Only what is given changes, and nothing here ends by itself: when they say tonight, tell them it stays until somebody changes it back. Taking orders later tonight is ' +
      'change_ordering_hours; a stop for now is pause_online_orders. Where it delivers and the charges are change_delivery; payment and tips are on the page.',
    input: Input,
    confirm: true,
    inverse: undoSetup,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'web_ordering_setup', 'manage')
      const p = await setupPlan(ctx, input)
      return setupCard(p, 'Change online ordering at ' + p.venue.name + '?')
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'web_ordering_setup', 'manage')
      return audited(ctx, 'change_ordering_setup', input, () => saveSetup(ctx, input))
    },
  },

  {
    name: 'change_delivery',
    class: 'reversible',
    title: 'Change where a venue delivers',
    activity: 'Looked at the delivery areas',
    section: 'orders',
    modules: ['web_ordering_setup'],
    description:
      'Changes one venue\'s delivery, for guests at once: an area added (its postcodes and the charge), postcodes put in or taken out of one, its charge or ' +
      'smallest order, an area taken off; how long an order is on the road, the most deliveries for each time, whether guests can pay the driver, and the ' +
      'message about a delivery. A charge is never guessed: ask. Nothing here ends by itself. Whether it delivers at all is change_ordering_setup (ways); a postcode is checked by ordering_setup.',
    input: Delivery,
    confirm: true,
    inverse: undoSetup,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'web_ordering_setup', 'manage')
      const p = await setupPlan(ctx, input)
      return setupCard(p, 'Change delivery at ' + p.venue.name + '?')
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'web_ordering_setup', 'manage')
      return audited(ctx, 'change_delivery', input, () => saveSetup(ctx, input))
    },
  },
]
