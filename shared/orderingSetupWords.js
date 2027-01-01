import { areasProblem, areaName, readPostcodes } from './delivery.js'

// Online ordering setup in words: whether guests can order at a venue, what
// still stops them, and what a Save would be refused for. For the Online ordering
// setup page (admin/src/pages/OrderingSettings.jsx) and Pepper's tools for it
// (api/src/ai/tools/orderingSetup.js).

const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1))

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]
/** A day takes six windows at most (routes/orders.js). */
export const MOST_WINDOWS = 6
/** The dates with times of their own a venue keeps at most, those gone by with them (routes/orders.js). */
export const MOST_DATES = 60

export const windowsOf = (settings, day) => (settings.hours || []).find(h => h.day === day)?.windows || []
/** The whole week with one day's windows changed: every day goes back with a save. */
export const withDay = (settings, day, windows) => DAY_ORDER.map(d => ({ day: d, windows: d === day ? windows : windowsOf(settings, d) }))
/** The days guests can collect on, in the week's order. */
export const openDays = settings => DAY_ORDER.filter(d => windowsOf(settings, d).length)
/** The dates with times of their own that guests can order for, today and on: one gone by stays saved until the next save. */
export const extraDays = (settings, today = new Date().toISOString().slice(0, 10)) => (settings.special_days || []).filter(d => d.windows?.length && d.date >= today)

// ── Collection, delivery or both ──

/** How guests can get an order. Never neither: Take online orders is the switch for that. */
export const WAYS = [{ value: 'collection', label: 'Collection only' }, { value: 'delivery', label: 'Delivery only' }, { value: 'both', label: 'Both' }]
export const waysOf = s => (s.collection_enabled === false ? 'delivery' : s.delivery_enabled ? 'both' : 'collection')
export const withWays = (s, ways) => ({ ...s, collection_enabled: ways !== 'delivery', delivery_enabled: ways !== 'collection' })
/** What the choice means for guests, under it. */
export const WAYS_HINT = {
  collection: 'Guests come and collect. Delivery isn\'t offered.',
  delivery: 'Every order goes to an address you deliver to. Guests can\'t order to collect.',
  both: 'Guests choose collection or delivery on the ordering page.',
}
export const HOURS_TITLE = { collection: 'When guests can collect', delivery: 'When you deliver', both: 'When guests can collect, or have it delivered' }

/**
 * What stops a guest from ordering, beside the switch itself and a pause:
 * [{ key, text, part | to, go }], `part` a part of this page, `to` another
 * page. menus: the menus online here; site: the group's website, or null
 * when it isn't known; stripeReady: null when it isn't known; gateways: the
 * ways to pay there are, [{ key, online }].
 */
export function whatStops({ settings, menus, site, stripeReady, gateways, today }) {
  const out = []
  if (site && !site.is_published) out.push({ key: 'site', text: 'Your website is switched off, and guests order on it.', to: '/website', go: 'Open Website' })
  if (!menus.length) out.push({ key: 'menus', text: 'No menu is on the website here, so there is nothing to order.', to: '/menus/times', go: 'Open Menu times' })
  if (!openDays(settings).length && !extraDays(settings, today).length) out.push({ key: 'hours', text: 'There are no ordering hours, so there is no time to order for.', part: 'hours', go: 'Set the hours' })
  const pays = settings.payment_methods || []
  if (waysOf(settings) === 'delivery') {
    // Delivery is all there is: what keeps it off the page stops every order.
    if (!(settings.delivery_areas || []).length) out.push({ key: 'areas', text: 'You only deliver here, and there are no postcodes you deliver to.', part: 'delivery', go: 'Add postcodes' })
    const unpaid = deliveryUnpaid({ settings, gateways, stripeReady })
    if (unpaid) out.push({ key: 'delivery-pay', text: unpaid, part: 'delivery', go: 'Open Delivery' })
  } else if (!pays.length) out.push({ key: 'pay', text: 'There is no way to pay.', part: 'payment', go: 'Choose how guests pay' })
  else if (pays.every(k => k === 'stripe') && stripeReady === false) {
    out.push({ key: 'stripe', text: 'Card is the only way to pay, and your Stripe account can\'t take payments yet.', part: 'payment', go: 'Set up Stripe' })
  }
  return out
}

/** The sentence under the page's name, about what is saved. */
export function setupSentence({ venue, settings, stops, today }) {
  if (!settings.is_enabled) return 'Online ordering is off at ' + venue + '.'
  if (stops.length) return 'Online ordering is on at ' + venue + ', but guests can\'t order yet: ' + count(stops.length, 'thing') + ' to put right.'
  if (settings.is_paused) return 'Online ordering is paused at ' + venue + ': guests see the menu and can\'t order.'
  const days = openDays(settings)
  const when = !days.length ? 'on ' + list(extraDays(settings, today).map(d => d.name || d.date)) : days.length === 7 ? 'every day' : days.length > 3 ? count(days.length, 'day') + ' a week' : 'on ' + list(days.map(d => DAY_NAMES[d]))
  const areas = settings.delivery_enabled ? (settings.delivery_areas || []).length : 0
  if (waysOf(settings) === 'delivery') return 'Guests can order from ' + venue + ' for delivery ' + when + ', to ' + count(areas, 'area') + '.'
  return 'Guests can order from ' + venue + ', to collect ' + when + '.' + (areas ? ' You deliver to ' + count(areas, 'area') + '.' : '')
}

// ── Delivery ──

/** An area's postcodes as the box shows them: as typed, else the saved ones. */
export const postcodesText = area => area.text ?? (area.postcodes || []).join(', ')
/** An area with its postcodes typed again: what can be read is kept, the text stays while the box is typed in. */
export const withPostcodes = (area, text) => ({ ...area, postcodes: readPostcodes(text).postcodes, text })
/** What is wrong with an area's postcodes as typed, or null. */
export const postcodesProblem = area => (area.text == null ? null : readPostcodes(area.text).problems[0] || null)
/** The settings as they are sent: without the text of a box. */
export const toSave = f => ({ ...f, delivery_areas: (f.delivery_areas || []).map(({ text: _text, ...a }) => a) })
/** A new area: nothing to pay, the venue's own smallest order. */
export const newArea = id => ({ id, name: '', postcodes: [], fee_pence: 0, min_order_pence: null })

/** What keeps Delivery off the ordering page although it is switched on, or null. gateways: [{ key, online }]. */
export function deliveryUnpaid({ settings, gateways, stripeReady }) {
  if (!settings.delivery_enabled || settings.delivery_pay_on_arrival) return null
  const online = (gateways || []).filter(g => g.online && settings.payment_methods.includes(g.key)).map(g => g.key)
  if (!online.length) return 'Guests can\'t choose Delivery yet: take card payments (Payment), or let them pay the driver.'
  if (online.every(k => k === 'stripe') && stripeReady === false) return 'Guests can\'t choose Delivery yet: your Stripe account can\'t take payments. Finish it on Payment, or let them pay the driver.'
  return null
}

/** What a guest may change on a phone order before paying (phoneOrderSvc.js GUEST_MAY). */
export const GUEST_MAY = [
  { key: 'dishes', label: 'The dishes', hint: 'Add, take off and change dishes from your online menu.' },
  { key: 'time', label: 'The time' },
  { key: 'address', label: 'The delivery address', hint: 'Only to a postcode you deliver to. The delivery charge can change.' },
  { key: 'notes', label: 'The note for the kitchen', hint: 'They see the note your staff typed.' },
]

/** What keeps phone orders off the tills although they are switched on, each in words. texts: the Texts page's account, undefined when this person can't see it. */
export function phoneStops({ settings, gateways, stripeReady, texts }) {
  const online = (gateways || []).filter(g => g.online && settings.payment_methods.includes(g.key)).map(g => g.key)
  const out = []
  if (!online.length) out.push('Phone orders need card payments: switch them on under Payment.')
  else if (online.every(k => k === 'stripe') && stripeReady === false) out.push('Your Stripe account can\'t take payments yet. Finish it under Payment.')
  if (texts && !(texts.saved && texts.is_on)) out.push('No texts go out yet: connect an account on Texts, under Set up.')
  return out
}

// ── Special days ──

export const sortDays = days => [...days].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
const usualOn = (settings, date) => windowsOf(settings, new Date(date + 'T00:00:00Z').getUTCDay())
/** A new special day: that weekday's usual times, so a save before they are changed closes nothing. */
export const newDay = (settings, date) => ({ date, name: '', windows: usualOn(settings, date), early: false })
/** A special day on another date: times not changed yet follow the weekday. */
export const moveDay = (settings, day, date) => ({ ...day, date, windows: same(day.windows, usualOn(settings, day.date)) ? usualOn(settings, date) : day.windows })
/** What is wrong with the special days, or null: { date, text }. */
export function daysProblem(days) {
  for (const d of days || []) {
    const name = d.name || d.date
    if ((days || []).filter(x => x.date === d.date).length > 1) return { date: d.date, text: d.date + ' is there twice: keep one.' }
    for (const w of d.windows || []) {
      if (!w.open || !w.close) return { date: d.date, text: name + ' has a time left empty.' }
      if (w.close < w.open) return { date: d.date, text: name + ' closes at ' + w.close + ', before it opens at ' + w.open + '.' }
    }
  }
  return null
}

/** What the API would refuse the settings for, the first thing only: { text, part }, or null. */
export function setupProblem(f) {
  if (!f.payment_methods.length) return { text: 'Choose at least one way to pay.', part: 'payment' }
  for (const d of DAY_ORDER) {
    for (const w of windowsOf(f, d)) {
      if (!w.open || !w.close) return { text: DAY_NAMES[d] + ' has a time left empty.', part: 'hours' }
      if (w.close < w.open) return { text: DAY_NAMES[d] + ' closes at ' + w.close + ', before it opens at ' + w.open + '. For a night that runs past midnight, end it at 23:59 and start the next day at 00:00.', part: 'hours' }
    }
  }
  const day = daysProblem(f.special_days)
  if (day) return { text: day.text, part: 'hours' }
  const areas = f.delivery_areas || []
  for (const a of areas) {
    const wrong = postcodesProblem(a)
    if (wrong) return { text: (a.name || areaName(a) || 'An area') + ': ' + wrong, part: 'delivery' }
  }
  const area = areasProblem(areas)
  if (area) return { text: area.text, part: 'delivery' }
  if (f.delivery_enabled && !areas.length) return { text: 'Add the postcodes you deliver to, or choose Collection only on Taking orders.', part: 'delivery' }
  return null
}

/**
 * The settings as they are now, with what was changed on this page kept on
 * top, a setting at a time. Staff pause and take orders later from the
 * orders board while this page is open: a save must not put that back.
 */
export function keepChanges(before, mine, now) {
  return Object.fromEntries(Object.keys({ ...now, ...mine }).map(k => [k, same(mine[k], before[k]) ? now[k] : mine[k]]))
}

const TIPS_MOST = 5
/** What is wrong with the tips as typed, naming the one that is, or null. */
export function tipsProblem(text) {
  const typed = String(text).split(/[\s,;%]+/).filter(Boolean)
  if (!typed.length) return 'Say at least one tip to offer, or stop asking for tips.'
  const bad = typed.find(t => !(Number.isInteger(Number(t)) && Number(t) >= 1 && Number(t) <= 50))
  if (bad) return bad + ' can\'t be offered as a tip: use whole numbers from 1 to 50.'
  return new Set(typed.map(Number)).size > TIPS_MOST ? 'Offer five tips at most.' : null
}

/** Tips as typed ("10, 12.5, 15"): the whole numbers from 1 to 50, five at most. */
export const tipsOf = text => [...new Set(String(text).split(/[^\d.]+/).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 50))].slice(0, TIPS_MOST)
