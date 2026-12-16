// One venue's day (docs/SIMULATOR.md 9.3, the run and the read-back), moved
// from run.mjs: its world (addresses in its own block, each actor pinned to
// one base), its bookings, its service, its close and its read-back by its
// own auditors, then reconcile() on its own ledger. chain.mjs runs every
// venue's phase at once; a single-venue scenario is a chain of one.

import { setTimeout as sleep } from 'node:timers/promises'
import { localDateTime } from '../../shared/localInfo.js'
import { posTax } from '../../shared/pos/pricing.js'
import { actor, pinOf, venueOfActor } from './http.mjs'
import { guestPlace, onlinePlace, plannedPeaks, venueAddresses, PER_ADDRESS } from './addresses.mjs'
import { bookingPhaseWarning, makeServiceClock, serviceDate, toMins, tradingDayWarning } from './clock.mjs'
import { addFailure, makeLedger } from './ledger.mjs'
import { makeStarts, noteStart } from './load.mjs'
import { hasKiosk, hasOnline, kioskCount, makeOffice } from './setup.mjs'
import { reconcile } from './reconcile.mjs'
import { bookGuests } from './actors/guest.mjs'
import { checkOccupancy, readBookings, setStatus, walkIn } from './actors/host.mjs'
import { serveTable } from './actors/server.mjs'
import { serveCounter } from './actors/counter.mjs'
import { startKitchen } from './actors/kitchen.mjs'
import { makeOrdersDesk, onlineGuest } from './actors/online.mjs'
import { kioskGuest, makeKioskQueue } from './actors/kiosk.mjs'
import { closeDay } from './actors/manager.mjs'

/** A venue's tag in actor names: 'v07'. */
export const venueTag = n => 'v' + String(n).padStart(2, '0')

/** Up to six auditor addresses read a venue's check states, each at most 150 calls a minute (9.3, read-back). */
export const AUDITORS = 6
export const AUDITOR_GAP_MS = Math.ceil(60000 / PER_ADDRESS)

/**
 * Venue n's world: its scenario (the template with the chain's menu), plan,
 * ledger and actors. Each actor is `v07/<role>` on its place in the venue's
 * block (an address pool where the plan's busiest minute at this speed
 * passes 150 calls), pinned to a base by pinOf(). With venueAddress
 * (--venue-address) every device sends the venue's one address and has no
 * pool. Throws when the block has no spare places left for a pool.
 */
export function makeWorld({ http, n, name, slug, template = null, wave = null, scenario: s, plan, planHash, minutes, bases, log, sameDay, venueAddress = false }) {
  const tag = venueTag(n)
  const devices = { tills: s.devices?.tills || 1, counters: s.devices?.counters || 1, kiosks: kioskCount(s) }
  const pollMs = s.kitchen_poll_ms || 3000
  const peaks = plannedPeaks({ plan, scenario: s, minutes, devices, pollMs })
  // --venue-address (S4 story 9): every device on the venue's one address, no pools for them.
  const addresses = venueAddresses(n, { peaks, devices, venueAddress })
  const pin = (role, guest = 0) => pinOf(role, { venue: n, count: bases, guest })
  const who = (key, role = key) => actor(`${tag}/${key}`, addresses.names[key], pin(role))
  return {
    n, tag, name, slug, template, wave, http, s, plan, planHash, minutes, sameDay, peaks, addresses,
    ledger: makeLedger(), timings: {}, warnings: [],
    // S4: each party's and order's start against its moment (late over 2 s), and the service's real window.
    starts: makeStarts(), service: null,
    log: msg => log(`${tag} ${msg}`),
    pin, who,
    guestWho: g => actor(`${tag}/guest-${g}`, guestPlace(n, g), pin('guest', g)),
    // Online guests (S3a): places 350 to 599, spread over the bases, guest 1 off the kitchen screen's (pinOf).
    onlineWho: g => actor(`${tag}/online-${g}`, onlinePlace(n, g), pin('online', g)),
    v: null, broken: false, date: null, bookedOn: null, earlyHours: false, tillDate: null, dishes: {},
    clock: null, kitchen: null, dayInfo: null, readBack: null, result: null,
  }
}

/** Runs one phase of a venue: a fault is the venue's failed step, and stops its later phases. */
export async function phase(world, name, run) {
  if (world.broken) return
  const t0 = Date.now()
  try {
    await run()
  } catch (err) {
    addFailure(world.ledger, 'run', name, err)
    world.broken = true
    world.log('stopped at ' + name + ': ' + (err.message || err))
  } finally {
    world.timings[name + '_ms'] = (world.timings[name + '_ms'] || 0) + (Date.now() - t0)
  }
}

/**
 * After pairing: the service date, the venue's calendar date it was worked
 * out on (K1 checks the bookings against it), whether that was before the
 * trading day turned (sales then land on the day before), the till's trading
 * day and the till's dishes by the scenario's names.
 */
export function ready(world) {
  const { v, s } = world
  const now = new Date()
  // On a stack whose clock is the scenario's day, bookings and sales share it.
  world.date = serviceDate(now, v.timezone, undefined, { sameDay: world.sameDay })
  world.bookedOn = localDateTime(now, v.timezone).date
  world.earlyHours = tradingDayWarning(now, v.timezone) != null
  const till = v.devices.till
  world.tillDate = till.config?.trading_day || world.bookedOn
  world.host = makeOffice(world.http, world.who('host'))
  world.host.tenant = v.tenantId
  if (hasOnline(s)) {
    // The online orders' office side (story 3): an actor of its own.
    world.ordersOffice = makeOffice(world.http, world.who('orders'))
    world.ordersOffice.tenant = v.tenantId
  }
  // One queue per kiosk (S3a, 9.4 story 5): one guest at a time.
  world.kioskQueues = Object.fromEntries((v.kiosks || []).map(k => [k.key, makeKioskQueue()]))
  for (const d of s.menu.sections.flatMap(sec => sec.items)) {
    const item = Object.values(till.config?.items || {}).find(i => i.name === d.name)
    if (item) world.dishes[d.name] = { item, price: d.price_pence }
  }
}

/** The booking phase: every widget guest, then the host's read of the tables. */
export async function venueBookings(world) {
  world.log(`bookings for ${world.date}`)
  await bookGuests(world)
  await checkOccupancy(world, 'after the booking phase')
  if (world.sameDay) {
    const late = bookingPhaseWarning(new Date(), world.v.timezone, world.date, world.s.service.opens)
    if (late) { world.warnings.push(late); world.log('warning: ' + late) }
  }
}

/**
 * The service on the fast clock (from `start`: one moment for the whole
 * chain, or its wave's, S4): parties, walk-ins, counter, online and kiosk
 * orders. world.service holds its real window (rates are taken over it).
 */
export async function venueService(world, start) {
  const { s, plan, ledger } = world
  world.service = { from: start, to: null }
  world.clock = makeServiceClock({ opens: s.service.opens, closes: s.service.closes, realMinutes: world.minutes, start })
  world.kitchen = startKitchen(world)
  const tasks = []
  for (const b of Object.values(ledger.bookings).filter(x => x.source === 'widget')) {
    const g = plan.guests.find(x => x.n === b.plan_n)
    tasks.push(party(world, g, b.id))
  }
  for (const w of plan.walkIns) tasks.push(walkInParty(world, w))
  for (const o of plan.counter) tasks.push(counterOrder(world, o))
  if (plan.online?.length) {
    world.ordersDesk = makeOrdersDesk(world)
    for (const o of plan.online) tasks.push(onlineGuest(world, o))
  }
  for (const o of plan.kiosk || []) tasks.push(kioskGuest(world, o))
  try {
    await Promise.all(tasks)
  } finally {
    world.service.to = Date.now()
  }
}

/** The close: the kitchen cleared, then the day closed from the Till. */
export async function venueClose(world) {
  world.log('closing: waiting for the kitchen')
  if (!await world.kitchen.idle()) addFailure(world.ledger, 'kitchen', 'clear the kitchen', 'Rounds still waiting after 60 seconds')
  await world.kitchen.stop()
  world.dayInfo = await closeDay(world)
  world.log(`day closed (${world.dayInfo.day_id}), declared cash ${world.dayInfo.declared_cash}`)
}

function startMinute(world, b) {
  return toMins(localDateTime(new Date(b.starts_at), world.v.timezone).time)
}

async function party(world, g, id) {
  const { clock, ledger } = world
  try {
    const b = ledger.bookings[id]
    const at = startMinute(world, b)
    if (g.kind === 'no_show') {
      await clock.until(at + 15)
      await setStatus(world, id, 'no_show')
      return
    }
    noteStart(world.starts, await clock.until(at))
    await checkOccupancy(world, 'seating ' + g.name)
    await setStatus(world, id, 'arrived')
    await setStatus(world, id, 'seated')
    await serveTable(world, g, ledger.bookings[id])
    await setStatus(world, id, 'checked_out')
  } catch (err) {
    addFailure(ledger, g.name, 'service', err)
  }
}

async function walkInParty(world, w) {
  const { clock, ledger } = world
  try {
    noteStart(world.starts, await clock.until(w.at))
    const id = await walkIn(world, w)
    if (!id) return
    await checkOccupancy(world, 'walk-in ' + w.name)
    await setStatus(world, id, 'seated')
    await serveTable(world, w, ledger.bookings[id])
    await setStatus(world, id, 'checked_out')
  } catch (err) {
    addFailure(ledger, w.name, 'walk-in', err)
  }
}

async function counterOrder(world, o) {
  try {
    noteStart(world.starts, await world.clock.until(o.at))
    await serveCounter(world, o)
  } catch (err) {
    addFailure(world.ledger, 'counter order ' + o.n, 'counter', err)
  }
}

/** An office whose calls are at least gapMs apart (an auditor kept under the per-address limit). */
export function paced(office, gapMs = AUDITOR_GAP_MS) {
  let next = 0
  return {
    ...office,
    call: async (...a) => {
      const now = Date.now()
      const wait = next - now
      next = Math.max(now, next) + gapMs
      if (wait > 0) await sleep(wait)
      return office.call(...a)
    },
  }
}

/**
 * Everything reconcile() compares, read as far as it can be, through the
 * same doors (S1's read-back, by the venue's own auditors). Each part that
 * fails is left undefined (reconcile reports it once as not read) and its
 * error is a failed step; the day report is read only when the day closed.
 * The check states are read by up to six auditor addresses in turn, each
 * paced to 150 calls a minute.
 */
export async function venueReadBack(world) {
  const { v, ledger } = world
  const auditors = Array.from({ length: AUDITORS }, (_, i) => {
    const o = makeOffice(world.http, world.who('auditor-' + (i + 1), 'auditor'))
    o.tenant = v.tenantId
    return paced(o)
  })
  const auditor = auditors[0]
  const { till, kitchen: screen } = v.devices || {}
  const part = async (what, read) => {
    try { return await read() } catch (err) { addFailure(ledger, 'auditor', 'read back ' + what, err); return undefined }
  }
  const bookings = await part('the bookings', () => readBookings({ ...world, host: auditor }))
  const checks = await part('the checks', () => auditor.call('GET', `/api/pos/venues/${v.venueId}/checks?limit=500`))
  const states = checks && await part('the check states', async () => {
    const out = {}
    const queue = [...checks]
    await Promise.all(auditors.slice(0, Math.max(1, Math.min(AUDITORS, queue.length))).map(async a => {
      while (queue.length) {
        const c = queue.shift()
        try {
          out[c.id] = (await a.call('GET', `/api/pos/checks/${c.id}`)).check
        } catch (err) {
          queue.length = 0
          throw err
        }
      }
    }))
    return out
  })
  const conflicts = await part('the conflicts', async () => {
    const answer = await auditor.call('GET', `/api/pos/venues/${v.venueId}/conflicts`)
    return Array.isArray(answer) ? answer : answer?.conflicts || []
  })
  const kitchenOrders = screen ? await part('the kitchen orders', async () => (await screen.get('/pos-api/kitchen/sync?since=0')).data?.orders || []) : undefined
  const dayInfo = world.dayInfo
  const day = dayInfo && till ? await part('the day report', async () => {
    const { data } = await till.get(`/pos-api/reports/day?day_id=${dayInfo.day_id}`)
    const days = (await till.get('/pos-api/days')).data
    return { ...data, business_date: data?.business_date || (Array.isArray(days) ? days.find(d => d.id === dayInfo.day_id)?.business_date : null) }
  }) : undefined
  // The sync reads from the venue's own highest seq.
  const syncSeq = till ? await part('the till sync', async () => (await till.get(`/pos-api/sync?since=${ledger.maxSeq}`)).data?.seq ?? null) : undefined
  // Online orders (A10): the day's list with unpaid ones, each order the
  // guests reached (with its payments), and the email log.
  let online, emails
  if (hasOnline(world.s)) {
    online = await part('the online orders', () => readOnline(world, auditors))
    emails = await part('the email log', async () => ({
      summary: await auditor.call('GET', `/api/email-monitoring/summary?venue_id=${v.venueId}&days=1`),
      log: await auditor.call('GET', '/api/email-monitoring/log?limit=500'),
    }))
  }
  // Kiosks (A1, A11): each kiosk's config as read at pairing, and every card
  // machine attempt read by id as its kiosk (a kiosk may call only its
  // listed routes, posApi.js:172-178), one call at a time.
  let kiosk
  if (hasKiosk(world.s)) {
    kiosk = {
      setup: (v.kiosks || []).map(k => ({
        key: k.key, id: k.id, reader: k.reader, stream_id: k.config?.stream?.id ?? null,
        card_machine: k.config?.card_machine ? { id: k.config.card_machine.id, test: !!k.config.card_machine.test } : null,
      })),
    }
    kiosk.attempts = await part('the card machine attempts', async () => {
      const out = {}
      for (const row of Object.values(ledger.kiosk || {})) {
        const k = (v.kiosks || []).find(x => x.key === row.kiosk)
        for (const a of row.attempts) {
          if (!a.card_payment_id || !k) continue
          out[a.card_payment_id] = (await k.get(`/pos-api/card/payments/${a.card_payment_id}`)).data
        }
      }
      return out
    })
  }
  const rates = till?.config?.tax_rates || []
  const taxes = []
  for (const item of Object.values(till?.config?.items || {})) {
    for (const [context, order_type_id] of [['eat in', v.eatIn], ['take out', v.takeOut]]) {
      const t = posTax(item, { order_type_id, revenue_stream_id: v.streamId }, till.config)
      taxes.push({ dish: item.name, context, vat_rate: t.vat_rate, rate_name: rates.find(r => r.id === t.tax_rate_id)?.name || null })
    }
  }
  const sockets = Object.fromEntries(Object.values(v.devices || {}).map(d => [d.name, { highest: d.socket.highest, messages: d.socket.messages }]))
  return {
    setup: v.snapshot, config: till?.config, taxes,
    expect: {
      stream_id: v.streamId, menu_id: v.menuId, collection_id: v.collection ?? null,
      staff_ids: [...v.staff.servers, v.staff.manager],
      device_ids: Object.values(v.devices || {}).map(d => d.id),
      table_ids: Object.values(v.tables),
      ...(hasKiosk(world.s) ? { card_readers: v.cardReaders || [] } : {}),
    },
    bookings, combos: v.combos, unallocated: v.unallocated,
    checks, states, conflicts, kitchenOrders, station_id: v.stationId,
    day, syncSeq, sockets,
    ...(hasOnline(world.s) ? { ordering: v.ordering, online, emails } : {}),
    ...(hasKiosk(world.s) ? { kiosk } : {}),
  }
}

/**
 * The online orders as the office sees them: the list of each day an order
 * was tried on (with unpaid ones), then every order the guests reached read
 * whole (its payments), by the auditors in turn.
 */
async function readOnline(world, auditors) {
  const V = world.v.venueId
  const rows = Object.values(world.ledger.online || {}).filter(r => r.token)
  const dates = [...new Set(rows.map(r => r.service_date || r.page_date).filter(Boolean))].sort()
  const orders = []
  for (const d of dates) {
    const answer = await auditors[0].call('GET', `/api/orders?venue_id=${V}&date=${d}&include_unpaid=1`)
    orders.push(...(answer?.orders || []))
  }
  const details = {}
  const queue = orders.filter(o => o.source !== 'gloriafood').map(o => o.id)
  await Promise.all(auditors.slice(0, Math.max(1, Math.min(auditors.length, queue.length))).map(async a => {
    while (queue.length) {
      const id = queue.shift()
      details[id] = await a.call('GET', `/api/orders/${id}`)
    }
  }))
  return { dates, orders, details }
}

/** The venue's checks (A1 to A7, A10, A11) on its ledger, read-back and its own HTTP errors (by the venue tag). */
export function venueReconcile(world, errors) {
  const mine = errors.filter(e => venueOfActor(e.actor) === world.n)
  world.httpErrors = mine
  world.result = reconcile({ scenario: world.s, ledger: world.ledger, read: world.readBack || {}, httpErrors: mine })
  return world.result
}
