// The kitchen screen (docs/SIMULATOR.md D13, D14, 9.3 the run): pulls
// GET /pos-api/kitchen/sync as the kitchen app does (pos/src/kitchen/store.js):
// when its socket hears a pos.seq for the kitchen from another device, one
// pull at a time, and on a timer besides (every 3 s, or the template's
// kitchen_poll_ms; the app itself waits 20 s while its socket is open and 3 s
// while it is not). It waits each round's cook time on the fast clock, then
// finishes the round one way: every dish done (the last tap is the bump) or
// one kitchen.bumped. Never both. Online orders (S3a, 9.4 story 4) arrive as
// web-<uuid> after the order's commit and are finished the same way, by the
// online guest's plan (found by the order's number).

import { setTimeout as sleep } from 'node:timers/promises'
import { event, send } from '../events.mjs'
import { addFailure } from '../ledger.mjs'

/** The dishes still to make at the station on an order. */
export function pendingAt(order, stationId) {
  if (!order || !['active', 'ready'].includes(order.status)) return []
  return (order.items || []).filter(i => i.route?.[stationId] && !i.done?.[stationId] && !i.voided_at)
}

/** The events that finish a round: one per dish, or one bump. */
export function finishEvents(orderId, stationId, items, path) {
  if (path === 'items') {
    return items.map(i => event('kitchen.item_done', { payload: { order_id: orderId, station_id: stationId, item_id: i.id, done: true } }))
  }
  return [event('kitchen.bumped', { payload: { order_id: orderId, station_id: stationId } })]
}

/** Whether a socket message asks the kitchen screen to pull, as the app reads it (store.js). */
export function wantsPull(m, deviceId) {
  return m?.type === 'pos.seq' && m.from !== deviceId && (!m.kinds || m.kinds.includes('kitchen'))
}

/**
 * One pull at a time: a pull asked for while one runs runs once more after
 * it (however many were asked), and every caller waits for a pull that
 * started after it asked.
 */
export function makePuller(pullOnce) {
  let running = null
  let again = false
  return function pull() {
    if (running) { again = true; return running }
    running = (async () => {
      do { again = false; await pullOnce() } while (again)
    })().finally(() => { running = null })
    return running
  }
}

/** Whether a kitchen order is an online order (shared/pos/kitchen.js onlineOrderId()). */
export const isOnlineOrder = id => String(id || '').startsWith('web-')

/**
 * The ledger's record a kitchen order belongs to: a check by its id, or an
 * online order placed, by the number the kitchen shows (the guest's page has
 * no id); null while the guest has not had the order's answer yet.
 */
export function ownerOf(ledger, order, id = order?.id) {
  if (ledger.checks[id]) return ledger.checks[id]
  if (!isOnlineOrder(id)) return null
  const rows = Object.values(ledger.online || {})
  const row = rows.find(r => r.kitchen_id === id) ||
    rows.find(r => r.kitchen_id == null && r.order_number != null && order && Number(order.number) === Number(r.order_number) && ['placed', 'started'].includes(r.state))
  if (row) row.kitchen_id = id
  return row || null
}

export function startKitchen(world) {
  const device = world.v.devices.kitchen
  const stationId = world.v.stationId
  const pollMs = world.s.kitchen_poll_ms || 3000
  const st = { since: 0, orders: new Map(), scheduled: new Set(), stopped: false, polls: 0, signals: 0 }

  const sync = makePuller(async () => {
    try {
      const { data } = await device.get(`/pos-api/kitchen/sync?since=${st.since}`)
      st.polls++
      if (data?.reset) st.orders.clear()
      for (const o of data?.orders || []) st.orders.set(o.id, o)
      if (Number(data?.seq) > st.since) st.since = Number(data.seq)
      for (const [id, o] of st.orders) {
        if (st.scheduled.has(id) || !pendingAt(o, stationId).length) continue
        // An online order the guest has no answer for yet waits for a later pull.
        if (isOnlineOrder(id) && !ownerOf(world.ledger, o, id)) continue
        schedule(id)
      }
    } catch (err) {
      addFailure(world.ledger, 'kitchen', 'sync', err)
    }
  })

  async function finish(orderId) {
    try {
      await sync()
      const items = pendingAt(st.orders.get(orderId), stationId)
      if (!items.length) return
      const check = ownerOf(world.ledger, st.orders.get(orderId), orderId)
      const round = check ? check.kitchen.length : 0
      const path = check?.plan?.kitchen?.[round] || 'bump'
      const events = finishEvents(orderId, stationId, items, path)
      try {
        await send(world.ledger, device, events)
        check?.kitchen.push({ round, path, dishes: items.length, at: Date.now() })
      } catch (err) {
        addFailure(world.ledger, 'kitchen', 'finish a round of ' + orderId, err)
      }
    } finally {
      st.scheduled.delete(orderId)
    }
    // A round sent while this one cooked is picked up by this pull.
    await sync()
  }

  function schedule(orderId) {
    st.scheduled.add(orderId)
    const check = ownerOf(world.ledger, st.orders.get(orderId), orderId)
    const round = check ? check.kitchen.length : 0
    const cook = check?.plan?.cook?.[round] ?? 8
    setTimeout(() => { finish(orderId) }, world.clock.realMs(cook))
  }

  device.socket.onSeq = m => {
    if (st.stopped || !wantsPull(m, device.id)) return
    st.signals++
    sync()
  }

  const loop = (async () => {
    while (!st.stopped) {
      await sync()
      await sleep(pollMs)
    }
  })()

  return {
    state: st,
    /** Waits until every round sent is finished, or the time runs out. Returns whether it cleared. */
    async idle(timeoutMs = 60000) {
      const until = Date.now() + timeoutMs
      while (Date.now() < until) {
        await sync()
        const sent = Object.values(world.ledger.checks).filter(c => c.rounds.length)
        const waiting = sent.some(c => pendingAt(st.orders.get(c.id), stationId).length || !st.orders.has(c.id))
        // Each online order placed has reached the kitchen and been finished.
        const online = Object.values(world.ledger.online || {}).filter(r => r.state === 'placed')
        const onlineWaiting = online.some(r => !r.kitchen_id || !st.orders.has(r.kitchen_id) || pendingAt(st.orders.get(r.kitchen_id), stationId).length)
        if (!waiting && !onlineWaiting && !st.scheduled.size) return true
        await sleep(500)
      }
      return false
    },
    async stop() {
      st.stopped = true
      device.socket.onSeq = null
      await loop
    },
  }
}
