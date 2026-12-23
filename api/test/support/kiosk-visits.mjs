// Made-up kiosk visits, as a kiosk records them (pos/src/kiosk/journey.js):
// every outcome, screen, language and change of mind, the same ones for the
// same seed. Used by the tests that add many visits up.
import { ulid } from '../../../shared/pos/ids.js'

const START = { screen: 'start', section: null, orderType: null, lang: 'en', reach: false, prefs: { avoid: [], diet: [] }, basket: [], builder: null, details: { name: 0, tent: 0 }, value: 0, result: null }

/** A repeatable random number source (mulberry32). */
export function dice(seed) {
  const next = () => {
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    chance: p => next() < p,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    pick: list => list[Math.floor(next() * list.length)],
  }
}

/** One visit: { id, started_at, names, events }. dishes: { id: name }. */
export function madeUpVisit(d, dishes, { started = new Date() } = {}) {
  let t = 0
  const names = {}
  const events = [{ t: 0, k: 'vp', w: 1080, h: 1920 }, { t: 0, k: 'v', p: START }]
  const v = (p, gone) => events.push({ t: t += d.int(100, 6000), k: 'v', p, ...(gone ? { d: gone } : {}) })
  const tap = () => events.push({ t: t += d.int(50, 900), k: 'tap', x: d.int(0, 1080), y: d.int(0, 1920), el: 'Dish', id: 'k-item', hit: d.pick([0, 1, 1, 1, 2]) })
  const end = why => {
    events.push({ t: t += 500, k: 'v', p: { ...START }, d: ['ui:idle', 'ui:card', 'ui:restart.ask'] }, { t, k: 'end', why })
    return { id: ulid(), started_at: started.toISOString(), names, events }
  }
  if (d.chance(0.12)) return end(d.pick(['left', 'interrupted']))
  if (d.chance(0.2)) v({ lang: d.pick(['es', 'fr']) })
  tap()
  v({ screen: 'menu', section: 'home' })
  if (d.chance(0.15)) { v({ screen: 'allergens' }); v({ prefs: { avoid: ['nuts'], diet: [] } }); v({ screen: 'menu' }) }
  if (d.chance(0.1)) v({ reach: true })
  let basket = []
  let value = 0
  const ids = Object.keys(dishes)
  for (let i = 0, n = d.int(0, 5); i < n; i++) {
    const id = d.pick(ids)
    // Now and then a dish the kiosk had no name for.
    if (dishes[id]) names[id] = dishes[id]
    tap()
    v({ builder: { item_id: id, key: null, qty: 1, selection: {} } })
    if (d.chance(0.25)) { v({ builder: null }); continue }
    basket = [...basket, { key: 'k' + i, item_id: id, qty: d.int(1, 3), selection: {} }]
    value += d.int(300, 1600)
    v({ builder: null, basket, value })
    if (d.chance(0.15)) { basket = basket.slice(1); value = basket.length ? value - 100 : 0; v({ basket, value }) }
  }
  if (d.chance(0.15)) { v({ 'ui:idle': 20 }); if (d.chance(0.5)) return end('timeout'); v({}, ['ui:idle']) }
  if (d.chance(0.1)) { v({ 'ui:restart.ask': true }); v({}, ['ui:restart.ask']) }
  if (!basket.length) return end(d.pick(['guest', 'timeout', 'left']))
  v({ screen: 'basket' })
  if (d.chance(0.2)) return end(d.pick(['guest', 'timeout']))
  v({ screen: 'details', detailStep: 'tent' })
  v({ screen: 'pay' })
  if (d.chance(0.1)) v({ screen: 'voucher' })
  v({ screen: 'card', method: 'card' })
  if (d.chance(0.2)) { v({ 'ui:card': d.pick(['declined', 'unavailable']) }); if (d.chance(0.4)) return end('guest') }
  v({ screen: 'placing' })
  if (d.chance(0.05)) { v({ screen: 'failed' }); return end('guest') }
  v({ screen: 'done', result: { order_no: d.int(1, 900), provisional: 'KS-1', pending: false, total: d.chance(0.05) ? null : value, check: 'C' + d.int(1, 1e6) } })
  return end('done')
}
