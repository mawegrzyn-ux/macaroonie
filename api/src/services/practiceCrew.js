// api/src/services/practiceCrew.js
//
// Staff and customers that run by themselves in a practice group's live
// restaurant (docs/RESTAURANT_SCENE.md 7, step 4). Customers come, order at a
// till or a kiosk and pay; the kitchen makes and hands over what is ordered.
// Everything they do is a till or kitchen event decided by the venue's
// sequencer, as if a person had tapped it, so what the picture shows, the
// screens and the group's reports are one thing.
//
//   - Only in a practice group or at a practice location (services/practice.js): asked at every beat.
//   - A device that is on is its person's. Customers walk up to a till someone
//     has and say what they want: the next order put through there is theirs
//     (shared/scene/asking.js). Nobody goes to a kiosk that is on, and the stations a kitchen screen shows are left
//     to whoever has it on. Switched off in the picture it is given back at once
//     (seenNow()); one just closed counts as on for 5 minutes (deviceOnline()).
//   - A beat is one small step, asked for by the page every few seconds. With
//     nobody looking there are none, so nothing runs on by itself.

import { withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { isPractice } from './practice.js'
import { tillConfig, loadTillStaff } from './posSvc.js'
import { kioskConfig } from './kioskSvc.js'
import { kitchenConfigNow } from './kitchenSvc.js'
import { tillOrder, customerWish, guestKioskOrder, takePaymentEvents } from './liveOrders.js'
import { takeEvents } from '../routes/posApi.js'
import { businessDate } from '../../../shared/pos/reports.js'
import { cleanOrderRange, defaultOrderRange } from '../../../shared/pos/numbers.js'
import { stationTickets, flowTimes, isBumpKind, isOrderLevel } from '../../../shared/pos/kitchen.js'
import { deviceOnline } from '../../../shared/techBoard.js'
import { served } from '../../../shared/scene/asking.js'
import { ulid } from '../../../shared/pos/ids.js'

/** Seconds between customers, about. */
export const PACES = { quiet: 60, steady: 25, busy: 10 }
const GAP_MS = 2000            // between two beats, whoever asks
const HELD_MS = 60_000         // a beat that never ended is given up after this
const LEFT_HOURS = 12          // nobody looked for this long: stopped
const FULL = 12                // orders waiting: nobody else comes in until some are done
const KIOSK_SHARE = 0.5
const KIOSK_SHARE_MINE = 0.25  // while a person is at a till: they get the most
const AT_COUNTER = 0.25        // kiosk guests who pay at the till
const WALK_MS = 15_000         // from the kiosk to the till
const LINE = 3                 // customers waiting at one person's till
const PATIENCE_MS = 4 * 60_000 // then they leave
const TOLD_MS = 30_000         // how long it says whether an order was right
const COLLECT_MS = 12_000      // called, and gone with it

const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }
/** How long a dish or an order takes at a station: the same each time it is asked. */
const workMs = (order, station) => 1000 * (isOrderLevel(station) ? 5 + hash(order.id + station.id) % 6 : 20 + hash(order.id + station.id) % 26)

/** Who does what at the venue now: the devices and stations left to the crew, and those a person has. */
export async function crewRoles(tx, tenantId, venueId) {
  const devices = await tx`
    SELECT id, kind, name, short_code, settings, secret_hash, last_seen_at FROM pos_devices
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND revoked_at IS NULL AND kind IN ('terminal', 'kiosk', 'kds')
     ORDER BY created_at, id`
  const kitchen = await kitchenConfigNow(tx, tenantId, venueId)
  const staff = await loadTillStaff(tx, tenantId, venueId, { signIn: true })
  const stations = kitchen.enabled ? Object.entries(kitchen.stations).filter(([, s]) => isBumpKind(s.kind)).map(([id, s]) => ({ ...s, id })) : []
  const mine = devices.filter(d => deviceOnline(d))
  const free = devices.filter(d => !mine.includes(d))
  // As the kitchen screen picks its stations (pos/src/kitchen/store.js myStations()): none named is all of them.
  const theirs = new Set(mine.filter(d => d.kind === 'kds').flatMap(d => {
    const named = stations.filter(s => (d.settings?.station_ids || []).includes(s.id))
    return (named.length ? named : stations).map(s => s.id)
  }))
  const allTills = free.filter(d => d.kind === 'terminal')
  const counters = allTills.filter(d => d.settings?.mode === 'counter')
  return {
    devices, kitchen, stations, staff,
    tills: staff.length ? (counters.length ? counters : allTills) : [],
    kiosks: free.filter(d => d.kind === 'kiosk'),
    free: stations.filter(s => !theirs.has(s.id)),
    person: mine,
    // The tills a person has that serve a counter.
    served: mine.filter(d => d.kind === 'terminal' && (d.settings?.mode === 'counter' || !devices.some(x => x.kind === 'terminal' && x.settings?.mode === 'counter'))),
  }
}

/** The customers at people's tills as they are now: who has been served since, and who has had enough of waiting. */
async function guestsNow(tx, tenantId, venueId, asking, roles) {
  if (!asking.length) return []
  const checks = await tx`
    SELECT c.state, e.put_at FROM pos_checks c
      JOIN (SELECT check_id, max(created_at) AS put_at FROM pos_events
             WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND type = 'lines.sent' AND created_at >= ${asking.map(g => g.came_at).sort()[0]}
             GROUP BY check_id) e ON e.check_id = c.id
     WHERE c.tenant_id = ${tenantId} AND c.venue_id = ${venueId}`
  const at = Date.now()
  return served(asking, checks.map(c => ({ ...c.state, put_at: c.put_at }))).filter(g => (g.served
    ? at - new Date(g.told_at || at) < TOLD_MS
    : at - new Date(g.came_at) < PATIENCE_MS && roles.served.some(d => d.id === g.device_id)))
}

/** A device switched on in the picture is its person's from this moment, and switched off nobody's: not only once it is heard from, or no longer is. take: also when someone else has it. */
export async function seenNow(tenantId, venueId, place, who, { on = true, take = false } = {}) {
  await withTenant(tenantId, async tx => {
    const [link] = await tx`
      SELECT l.device_id, l.taken_by, d.last_seen_at > now() - interval '5 minutes' AS on_now FROM scene_links l JOIN pos_devices d ON d.id = l.device_id AND d.tenant_id = l.tenant_id
       WHERE l.tenant_id = ${tenantId} AND l.venue_id = ${venueId} AND l.place = ${place} FOR UPDATE OF l`
    // Someone else has it: theirs stays on.
    if (!link || (!take && link.taken_by && link.taken_by !== who && link.on_now)) return
    await tx`UPDATE scene_links SET taken_by = ${on ? who : null} WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND place = ${place}`
    await tx`
      UPDATE pos_devices SET last_seen_at = CASE WHEN ${on} THEN now() ELSE now() - interval '1 hour' END
       WHERE id = ${link.device_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId} AND revoked_at IS NULL AND secret_hash IS NOT NULL`
  })
}

/** What the page is told: { running, pace, tills, kiosks, stations, works, yours, asking, why }. works: the ids of the devices that run by themselves. asking: the customers at people's tills. why: the reason nobody comes or nothing is cooked, or null. */
export async function crewView(tx, tenantId, venueId) {
  const [row] = await tx`
    SELECT running AND beat_at > now() - make_interval(hours => ${LEFT_HOURS}) AS running, pace, asking FROM scene_crews
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
  const r = await crewRoles(tx, tenantId, venueId)
  const sells = r.devices.some(d => d.kind !== 'kds')
  const names = list => list.map(d => d.name)
  return {
    running: !!row?.running, pace: row?.pace || 'steady',
    tills: names(r.tills), kiosks: names(r.kiosks), stations: names(r.free), yours: names(r.person),
    works: row?.running ? [...r.tills, ...r.kiosks, ...(r.free.length ? r.devices.filter(d => d.kind === 'kds' && !r.person.includes(d)) : [])].map(d => d.id) : [],
    asking: row?.running ? (await guestsNow(tx, tenantId, venueId, row.asking, r)).map(({ lines, ...g }) => ({ ...g, lines: lines.map(({ key: _, ...l }) => l) })) : [],
    why: !sells ? 'no_devices' : !r.staff.length && !r.devices.some(d => d.kind === 'kiosk') ? 'no_staff' : !r.stations.length ? 'no_kitchen' : null,
  }
}

export async function setCrew(tenantId, venueId, { running, pace }, by) {
  if (!await isPractice(tenantId)) throw httpError(422, 'Staff and customers run by themselves at a practice location only')
  return withTenant(tenantId, async tx => {
    await tx`
      INSERT INTO scene_crews (venue_id, tenant_id, running, pace, changed_by) VALUES (${venueId}, ${tenantId}, ${running}, ${pace}, ${by})
      ON CONFLICT (venue_id) DO UPDATE SET running = EXCLUDED.running, pace = EXCLUDED.pace, changed_by = EXCLUDED.changed_by, updated_at = now(),
        asking = CASE WHEN EXCLUDED.running THEN scene_crews.asking ELSE '[]' END,
        beat_at = now() - interval '1 minute', next_guest_at = now()
       WHERE scene_crews.tenant_id = ${tenantId}`
    return crewView(tx, tenantId, venueId)
  })
}

/** The kitchen's next taps: at each station left to the crew the ticket that has had its time, and what has been called is collected. */
export function kitchenTaps(orders, stations, cfg, now, { collects = true } = {}) {
  const out = []
  for (const st of stations) {
    for (const t of stationTickets(orders, st, now, cfg)) {
      const here = t.items.filter(i => i.state === 'active')
      // The pass waits for the whole order.
      if (!here.length || (isOrderLevel(st) && t.upcoming)) continue
      const since = Math.max(...here.map(i => new Date(flowTimes(i, cfg, now).arrived(st.id) || i.since || t.since).getTime()))
      if (new Date(now).getTime() - since < workMs(t.order, st)) continue
      out.push({ type: 'kitchen.bumped', payload: { order_id: t.order.id, station_id: st.id } })
      break // one ticket at a time, as one cook would
    }
  }
  if (collects) {
    for (const o of Object.values(orders)) {
      if (o.status === 'ready' && o.source === 'till' && new Date(now).getTime() - new Date(o.ready_at).getTime() > COLLECT_MS) out.push({ type: 'kitchen.collected', payload: { order_id: o.id } })
    }
  }
  return out.map(e => ({ id: ulid(), client_at: new Date(now).toISOString(), ...e }))
}

/**
 * One step: the kitchen's taps, a kiosk order's money taken, and a customer
 * when one is due. Nothing when another beat has just been or is still at it.
 */
export async function beat(tenantId, venueId, log) {
  if (!await isPractice(tenantId)) throw httpError(422, 'Staff and customers run by themselves at a practice location only')
  const [turn] = await withTenant(tenantId, tx => tx`
    UPDATE scene_crews SET beat_at = now(), busy_until = now() + make_interval(secs => ${HELD_MS / 1000})
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND running
       AND beat_at < now() - make_interval(secs => ${GAP_MS / 1000}) AND beat_at > now() - make_interval(hours => ${LEFT_HOURS})
       AND (busy_until IS NULL OR busy_until < now())
    RETURNING pace, asking, next_guest_at <= now() AS due`)
  if (!turn) return { did: 0 }
  let [did, next, asking] = [0, null, turn.asking]
  const send = async (device, events) => {
    const from = { id: device.id, kind: device.kind, name: device.name, tenant_id: tenantId, venue_id: venueId, actor: 'Practice staff' }
    const { results } = await takeEvents({ log }, from, events.map(raw => ({ raw, device: from })))
    const no = results.find(r => !r.ok)
    if (no) log.warn({ venueId, error: no.error, code: no.code }, 'practice crew: an event was refused')
    did += results.filter(r => r.ok).length
  }
  try {
    const now = new Date()
    const { roles, orders, unpaid, state, guests } = await withTenant(tenantId, async tx => {
      const roles = await crewRoles(tx, tenantId, venueId)
      const orders = await tx`
        SELECT state FROM kds_orders WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
           AND status IN ('active', 'ready') AND updated_at > now() - interval '12 hours' ORDER BY created_at LIMIT 200`
      // Left to a till by a kiosk, a person's or not: one at a time.
      const unpaid = roles.tills.length ? await tx`
        SELECT c.state FROM pos_checks c JOIN pos_devices d ON d.id::text = c.state->>'opened_device_id' AND d.tenant_id = c.tenant_id AND d.kind = 'kiosk'
         WHERE c.tenant_id = ${tenantId} AND c.venue_id = ${venueId} AND c.status = 'open' AND NOT c.is_generated
           AND c.updated_at < now() - make_interval(secs => ${WALK_MS / 1000}) ORDER BY c.opened_at LIMIT 1` : []
      const [state] = await tx`
        SELECT s.device_numbers, d.business_date::text AS day, v.timezone, p.day_starts_at::text AS day_starts_at
          FROM venues v LEFT JOIN pos_venue_state s ON s.venue_id = v.id AND s.tenant_id = v.tenant_id
          LEFT JOIN pos_settings p ON p.venue_id = v.id AND p.tenant_id = v.tenant_id
          LEFT JOIN pos_days d ON d.venue_id = v.id AND d.tenant_id = v.tenant_id AND d.closed_at IS NULL
         WHERE v.id = ${venueId} AND v.tenant_id = ${tenantId} LIMIT 1`
      return { roles, orders: Object.fromEntries(orders.map(o => [o.state.id, o.state])), unpaid: unpaid[0]?.state || null, state, guests: await guestsNow(tx, tenantId, venueId, turn.asking, roles) }
    })
    asking = guests.map(g => (g.served && !g.told_at ? { ...g, told_at: now.toISOString() } : g))
    const passes = roles.stations.filter(isOrderLevel)
    const taps = kitchenTaps(orders, roles.free, roles.kitchen, now, { collects: passes.every(s => roles.free.some(f => f.id === s.id)) })
    if (taps.length) await send({ id: 'crew', kind: 'kds', name: 'Practice staff' }, taps)

    const someone = roles.staff[Math.floor(Math.random() * roles.staff.length)]
    if (unpaid) await send(roles.tills[0], takePaymentEvents(unpaid, someone, { cash: Math.random() < 0.6 }))

    if (turn.due) {
      next = PACES[turn.pace] * (0.6 + Math.random() * 0.8)
      const waiting = Object.values(orders).filter(o => o.status === 'active').length
      const room = roles.served.filter(d => asking.filter(g => !g.served && g.device_id === d.id).length < LINE)
      const tills = [...roles.tills, ...room]
      const atKiosk = roles.kiosks.length > 0 && (!tills.length || Math.random() < (room.length ? KIOSK_SHARE_MINE : KIOSK_SHARE))
      const list = atKiosk ? roles.kiosks : room.length && Math.random() < 0.6 ? room : tills
      const device = list[Math.floor(Math.random() * list.length)]
      if (device && waiting < FULL) {
        const selling = roles.devices.filter(d => d.kind !== 'kds')
        const given = {
          device: { ...device, venue_id: venueId }, seed: ulid(), numbers: state.device_numbers?.[device.id] || null,
          range: cleanOrderRange(device.settings?.order_numbers) || defaultOrderRange(selling.findIndex(d => d.id === device.id)),
          date: state.day || businessDate(now, state.timezone, state.day_starts_at?.slice(0, 5)),
        }
        const config = await withTenant(tenantId, tx => (atKiosk ? kioskConfig(tx, tenantId, venueId, device) : tillConfig(tx, tenantId, venueId)))
        // Paying at the till: only while someone is at one, a person or the crew.
        const till = roles.tills.length || roles.person.some(d => d.kind === 'terminal')
        const mine = room.includes(device)
        const order = mine ? customerWish({ ...given, config }) : atKiosk ? guestKioskOrder({ ...given, config, atCounter: !!till && Math.random() < AT_COUNTER }) : tillOrder({ ...given, config, staff: someone })
        if (mine && order.lines) asking = [...asking, { id: ulid(), device_id: device.id, came_at: new Date().toISOString(), ...order }]
        else if (order.events) await send(device, order.events)
        else log.warn({ venueId, error: order.error }, 'practice crew: a customer left without ordering')
      }
    }
  } finally {
    await withTenant(tenantId, tx => tx`
      UPDATE scene_crews SET busy_until = NULL, asking = ${tx.json(asking)}, next_guest_at = CASE WHEN ${next}::float8 IS NULL THEN next_guest_at ELSE now() + make_interval(secs => ${next ?? 0}) END
       WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`)
  }
  return { did }
}
