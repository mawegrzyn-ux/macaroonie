// api/src/services/liveOrders.js
//
// A counter order now, as a till or a kiosk makes one: what a practice
// group's simulated customers have (services/practiceCrew.js). The dishes are
// picked at random from what the device sells now (tillSalesGen.js
// dishPicker()), priced, taxed and offered as the device does it, and come
// back as the events the device would send, for the venue's sequencer to
// decide like any other.
//
// Pure: no database and no clock.

import { ulid } from '../../../shared/pos/ids.js'
import { applyEvent } from '../../../shared/pos/checks.js'
import { checkTotals } from '../../../shared/pos/pricing.js'
import { checkOffers } from '../../../shared/pos/offers.js'
import { chargesWhere } from '../../../shared/pos/charges.js'
import { nextNumbers } from '../../../shared/pos/numbers.js'
import { kioskOrder } from '../../../shared/kiosk.js'
import { asked, together } from '../../../shared/scene/asking.js'
import { dishPicker, seededRandom, streamOf, streamTypes, pick, FIRST_NAMES } from './tillSalesGen.js'

/** One to three dishes and often a drink. */
function basketFrom(pools, rng, take) {
  const out = []
  const add = pool => { const x = pool.length ? take(pool) : null; if (x) out.push(x) }
  const n = 1 + (rng() < 0.5 ? 1 : 0) + (rng() < 0.2 ? 1 : 0)
  for (let i = 0; i < n; i++) add(i === 0 || !pools.side.length || rng() < 0.6 ? pools.main : pools.side)
  if (rng() < 0.55) add(pools.drink)
  return out
}

/** The note handed over: the amount rounded up to 5, 10, 20 or 50. */
const noteFor = amount => [500, 1000, 2000, 5000].find(n => amount <= n) || Math.ceil(amount / 5000) * 5000
const paymentOf = (amount, cash) => ({ id: ulid(), amount, ...(cash ? { tender: 'cash', tendered: noteFor(amount) } : { tender: 'card_external' }) })

/** What a customer at a till has, picked with `rng`: { stream, row (the order type, how it asks), lines }. */
function chosen({ config, device, now, rng }) {
  const stream = streamOf(config, device.settings?.revenue_stream_id) || config.revenue_streams?.[0] || null
  const types = streamTypes(config, stream?.id)
  const row = types.length > 1 && rng() < 0.4 ? pick(types, rng) : types.find(t => t.type.id === stream?.default_order_type_id) || types[0]
  const dishes = dishPicker(config, rng)
  const lines = basketFrom(dishes.poolsAt(stream?.id || null, now), rng,
    pool => dishes.lineFrom(pool, { revenue_stream_id: stream?.id || null, order_type_id: row?.type.id || null }, { courses: false, at: now }))
  return { stream, types, row, lines }
}

/** What a customer would ask someone at this till for: { name, type (when there is a choice), pays, lines }, or { error }. */
export function customerWish({ config, device, now = Date.now(), seed }) {
  const rng = seededRandom(seed)
  const { types, row, lines } = chosen({ config, device, now, rng })
  if (!lines.length) return { error: 'Nothing on the till\'s menu can be sold now' }
  return { name: pick(FIRST_NAMES, rng), type: types.length > 1 ? row.type.name : null, pays: rng() < 0.3 ? 'cash' : 'card', lines: together(lines.map(asked)) }
}

/**
 * An order taken and paid at a till by one of its staff: { events }, or
 * { error } when nothing on its menu can be sold.
 *   config  tillConfig(); device { id, settings }; staff { id, name, permissions }
 *   numbers the device's last ones today, date its trading day (shared/pos/numbers.js)
 */
export function tillOrder({ config, device, staff, numbers, date, range = null, now = Date.now(), seed }) {
  const rng = seededRandom(seed)
  const { stream, row, lines } = chosen({ config, device, now, rng })
  const typeId = row?.type.id || null
  const at = new Date(now).toISOString()
  if (!lines.length) return { error: 'Nothing on the till\'s menu can be sold now' }
  const [checkId, events] = [ulid(), []]
  let check = null
  const run = (type, payload) => {
    const e = { id: ulid(), type, check_id: checkId, staff_id: staff.id, client_at: at, payload }
    const r = applyEvent(check ? { [checkId]: check } : {}, { ...e, venue_id: config.venue?.id || null, device_id: device.id, assigned: {} },
      { staffById: { [staff.id]: staff }, settings: config.settings || {} })
    if (!r.ok) throw new Error(type + ': ' + r.error)
    check = r.checks[checkId]
    events.push(e)
  }
  const nums = nextNumbers(numbers, { date, counter: true, range })
  try {
    run('check.opened', {
      mode: 'counter', table_id: null, tab_name: row && row.ask_name !== 'off' ? pick(FIRST_NAMES, rng) : null, covers: null, tent: null,
      revenue_stream_id: stream?.id || null, order_type_id: typeId, number: nums.number, order_no: nums.order_no, server_id: staff.id,
      charges: chargesWhere(config.settings?.charges, { streamId: stream?.id || null, typeId }, config.venue?.id || null, config.tax_rates || []),
    })
    for (const line of lines) run('line.added', { line })
    const offers = checkOffers(check, config, { at: now })
    if (offers?.changed) run('promotions.set', offers.payload)
    run('lines.sent', { send_id: ulid(), line_ids: check.lines.map(l => l.id) })
    const { balance } = checkTotals(check)
    if (balance > 0) run('payment.added', { payment: paymentOf(balance, rng() < 0.3) })
    run('check.closed', {})
  } catch (err) { return { error: err.message } }
  return { events }
}

/**
 * An order a guest makes at a kiosk, paid there by card, or with atCounter
 * left for a till to take: { events } or { error }. config: kioskConfig().
 */
export function guestKioskOrder({ config, device, numbers, date, range = null, atCounter = false, now = Date.now(), seed }) {
  const rng = seededRandom(seed)
  const types = config.order_types || []
  const dishes = dishPicker(config, rng)
  const basket = basketFrom(dishes.poolsAt(config.stream?.id || null, now), rng, dishes.pickFrom)
    .map((x, i) => ({ key: 'k' + i, item_id: x.id, selection: x.selection, qty: 1 }))
  if (!basket.length) return { error: 'Nothing on the kiosk\'s menu can be sold now' }
  const nums = nextNumbers(numbers, { date, counter: true, range })
  const r = kioskOrder(config, basket, {
    device, checkId: ulid(), newId: () => ulid(), at: new Date(now).toISOString(),
    order_type_id: (types.length > 1 && rng() < 0.4 ? pick(types, rng) : types.find(t => t.is_default) || types[0])?.id || null,
    name: pick(FIRST_NAMES, rng), number: nums.number, order_no: nums.order_no,
    payment: atCounter ? null : {}, send: atCounter && !!config.design?.checkout?.send_counter,
  })
  return r.ok ? { events: r.events } : { error: r.error }
}

/** A till takes the money for an order a kiosk left to it: what isn't in the kitchen yet goes there, then paid and closed. */
export function takePaymentEvents(check, staff, { cash = true, now = Date.now() } = {}) {
  const ev = (type, payload) => ({ id: ulid(), type, check_id: check.id, staff_id: staff.id, client_at: new Date(now).toISOString(), payload })
  const fresh = check.lines.filter(l => l.status === 'new').map(l => l.id)
  const { balance } = checkTotals(check)
  return [
    ...(fresh.length ? [ev('lines.sent', { send_id: ulid(), line_ids: fresh })] : []),
    ...(balance > 0 ? [ev('payment.added', { payment: paymentOf(balance, cash) })] : []),
    ev('check.closed', {}),
  ]
}
