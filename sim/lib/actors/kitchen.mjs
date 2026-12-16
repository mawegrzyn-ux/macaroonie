// The kitchen screen (docs/SIMULATOR.md D13, D14): polls
// GET /pos-api/kitchen/sync each second, waits each round's cook time on the
// fast clock, then finishes the round one way: every dish done (the last tap
// is the bump) or one kitchen.bumped. Never both.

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

export function startKitchen(world) {
  const device = world.v.devices.kitchen
  const stationId = world.v.stationId
  const st = { since: 0, orders: new Map(), scheduled: new Set(), stopped: false, chain: Promise.resolve(), polls: 0 }

  // One sync at a time, so an older answer never overwrites a newer one.
  const sync = () => (st.chain = st.chain.then(async () => {
    const { data } = await device.get(`/pos-api/kitchen/sync?since=${st.since}`)
    st.polls++
    if (data?.reset) st.orders.clear()
    for (const o of data?.orders || []) st.orders.set(o.id, o)
    if (Number(data?.seq) > st.since) st.since = Number(data.seq)
  }).catch(err => addFailure(world.ledger, 'kitchen', 'sync', err)))

  async function finish(orderId) {
    try {
      await sync()
      const items = pendingAt(st.orders.get(orderId), stationId)
      if (!items.length) return
      const check = world.ledger.checks[orderId]
      const round = check ? check.kitchen.length : 0
      const path = check?.plan?.kitchen?.[round] || 'bump'
      const events = finishEvents(orderId, stationId, items, path)
      try {
        await send(world.ledger, device, events)
        check?.kitchen.push({ round, path, dishes: items.length, at: Date.now() })
      } catch (err) {
        addFailure(world.ledger, 'kitchen', 'finish a round of ' + orderId, err)
      }
      await sync()
    } finally {
      st.scheduled.delete(orderId)
    }
  }

  function schedule(orderId) {
    st.scheduled.add(orderId)
    const check = world.ledger.checks[orderId]
    const round = check ? check.kitchen.length : 0
    const cook = check?.plan?.cook?.[round] ?? 8
    setTimeout(() => { finish(orderId) }, world.clock.realMs(cook))
  }

  const loop = (async () => {
    while (!st.stopped) {
      await sync()
      for (const [id, o] of st.orders) {
        if (!st.scheduled.has(id) && pendingAt(o, stationId).length) schedule(id)
      }
      await sleep(1000)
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
        if (!waiting && !st.scheduled.size) return true
        await sleep(500)
      }
      return false
    },
    async stop() {
      st.stopped = true
      await loop
    },
  }
}
