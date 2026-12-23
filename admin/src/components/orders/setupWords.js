// Online ordering setup in words: whether guests can order at a venue, what
// still stops them, and what a Save would be refused for. Relative imports
// only: api/test reads this file (ordering-setup-words.test.mjs).

const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1))

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]
/** A day takes six windows at most (routes/orders.js). */
export const MOST_WINDOWS = 6

export const windowsOf = (settings, day) => (settings.hours || []).find(h => h.day === day)?.windows || []
/** The whole week with one day's windows changed: every day goes back with a save. */
export const withDay = (settings, day, windows) => DAY_ORDER.map(d => ({ day: d, windows: d === day ? windows : windowsOf(settings, d) }))
/** The days guests can collect on, in the week's order. */
export const openDays = settings => DAY_ORDER.filter(d => windowsOf(settings, d).length)

/**
 * What stops a guest from ordering, beside the switch itself and a pause:
 * [{ key, text, part | to, go }], `part` a part of this page, `to` another
 * page. menus: the menus online here; site: the group's website, or null
 * when it isn't known; stripeReady: null when it isn't known.
 */
export function whatStops({ settings, menus, site, stripeReady }) {
  const out = []
  if (site && !site.is_published) out.push({ key: 'site', text: 'Your website is switched off, and guests order on it.', to: '/website', go: 'Open Website' })
  if (!menus.length) out.push({ key: 'menus', text: 'No menu is on the website here, so there is nothing to order.', to: '/menus/times', go: 'Open Menu times' })
  if (!openDays(settings).length) out.push({ key: 'hours', text: 'There are no ordering hours, so there is no time to collect.', part: 'hours', go: 'Set the hours' })
  const pays = settings.payment_methods || []
  if (!pays.length) out.push({ key: 'pay', text: 'There is no way to pay.', part: 'payment', go: 'Choose how guests pay' })
  else if (pays.every(k => k === 'stripe') && stripeReady === false) {
    out.push({ key: 'stripe', text: 'Card is the only way to pay, and your Stripe account can\'t take payments yet.', part: 'payment', go: 'Set up Stripe' })
  }
  return out
}

/** The sentence under the page's name, about what is saved. */
export function setupSentence({ venue, settings, stops }) {
  if (!settings.is_enabled) return 'Online ordering is off at ' + venue + '.'
  if (stops.length) return 'Online ordering is on at ' + venue + ', but guests can\'t order yet: ' + count(stops.length, 'thing') + ' to put right.'
  if (settings.is_paused) return 'Online ordering is paused at ' + venue + ': guests see the menu and can\'t order.'
  const days = openDays(settings)
  return 'Guests can order from ' + venue + ', to collect ' + (days.length === 7 ? 'every day' : days.length > 3 ? count(days.length, 'day') + ' a week' : 'on ' + list(days.map(d => DAY_NAMES[d]))) + '.'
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
  return null
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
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
