// Switching the kitchen flow as an event (kitchen.flow_switched, 29 Nov 2026):
// the switch from a kitchen screen (POST /pos-api/events, kept in its outbox
// offline) and from Store tech (PUT /api/pos/venues/:id/kds-flows/active)
// is decided by the sequencer in order with everything else, and the venue
// hub's copy decides it the same way offline. Checked here:
//   - the hub's set-up carries every flow with its links and never the flow
//     in use (its version doesn't move on a switch); hub/sync carries it
//   - a screen's switch: stored for the screen, pos_settings written as its
//     projection, kitchen sync's flow, dishes before and after it, a switch
//     inside one batch, the same flow again, the same event again
//   - who may switch: not a till, not a screen it is off for, not the live
//     view, only the venue's flows
//   - Store tech's switch: the same event, its reply, a kitchen that is off
//   - the hub offline: its switch, the office's meanwhile, the upload (the
//     venue's switch decided later wins), deciding twice, tickets the cloud's
//     own decision makes queued, an online order meanwhile, the hub following
//   - a switch the cloud refuses goes back at the hub
//   - a switch kept on a screen counts from when it arrives, or not at all
//     when it waited too long
//   - reordering flows and making a venue's own flow leave the flow in use
//   - the kitchen report's flow in use; the set-up's version under row moves
//   - review fixes: a hub too old is never asked to update by the cloud
//     (Store tech says what hub first waits for); a screen's flows carry
//     ready by the sequencer's rule; Refused changes lists a screen's switch
//     the cloud refused after the hub took it
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { sequencer } from '../src/services/posSvc.js'
import { submitServerEvent } from '../src/services/kitchenSvc.js'
import { ulid } from '../../shared/pos/ids.js'
import { createMirror } from '../../shared/pos/mirror.js'
import { printJobKey } from '../../shared/pos/printing.js'

let ids, owner, V, staffId, dish, wok, grill, pass, printerBox, spareBox
let wokWay, grillWay, passWay, screen, offScreen, till, hub, hertfordFlow

async function device(d, method, url, body) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: {
      authorization: `Device ${d.device_id}.${d.secret}`,
      [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}

const sw = (d, flowId, at = new Date()) => ({
  id: ulid(), venue_id: V, device_id: d?.id ?? null, staff_id: null, type: 'kitchen.flow_switched', payload: { flow_id: flowId }, client_at: at.toISOString(),
})
const send = async (d, events) => {
  const r = await device(d, 'POST', '/pos-api/events', { events })
  assert.equal(r.status, 200, r.body)
  return r.json.results
}

/** An online order reaching the kitchen (as kitchenOnOnlineOrder sends it). */
function orderIn(n) {
  const orderId = crypto.randomUUID()
  return {
    id: ulid(), venue_id: V, device_id: null, staff_id: null, type: 'kitchen.order_in', client_at: new Date().toISOString(),
    payload: { order: { id: 'web-' + orderId, order_id: orderId, number: String(n), items: [{ id: 'i' + n, item_id: dish.id, section_id: dish.section_id, name: dish.name, qty: 1 }] } },
  }
}

/** Where order number n's first dish goes (the newest order of that number). */
async function wayOf(n) {
  const rows = await sql`
    SELECT state FROM kds_orders WHERE tenant_id = ${ids.a} AND venue_id = ${V} AND state->>'number' = ${String(n)}
     ORDER BY created_at DESC, id DESC`
  assert.ok(rows.length, 'order ' + n + ' reached the kitchen')
  return Object.keys(rows[0].state.items[0].route).sort()
}
/** Where a check's first dish goes. */
async function wayOfCheck(checkId) {
  const [row] = await sql`SELECT state FROM kds_orders WHERE tenant_id = ${ids.a} AND id = ${checkId}`
  assert.ok(row, 'check ' + checkId + ' reached the kitchen')
  return Object.keys(row.state.items[0].route).sort()
}
const sorted = list => [...list].sort()
const settingsNow = async () => (await sql`SELECT kds_active_flow_id, kds_flow_switched_at, kds_flow_switched_by FROM pos_settings WHERE venue_id = ${V}`)[0]
const officeSwitch = (flowId, who = owner) => who.put(`/api/pos/venues/${V}/kds-flows/active`, { flow_id: flowId })

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  staffId = filled.ids.staff
  const role = await ok(owner.post('/api/pos/roles', { name: 'Fsw Manager', permissions: { close_day: true, void: true } }))
  await ok(owner.put(`/api/pos/venues/${V}/staff/${staffId}/pos`, { pos_role_id: role.id, pin: '7391' }))
  const menu = await ok(owner.get('/api/menus/' + filled.ids.menu))
  dish = { ...menu.sections[0].items[1], section_id: menu.sections[0].id }
  const setup = await ok(owner.get(`/api/pos/venues/${V}/setup`))
  wok = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Fsw Wok', kind: 'prep' }))
  grill = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Fsw Grill', kind: 'prep' }))
  pass = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Fsw Pass', kind: 'expo' }))
  // Two printer boxes at the fixtures' printer: the hub's tickets and the cloud's are told apart by box.
  const fixtureBox = setup.kds_stations.find(s => s.kind === 'printer' && s.settings?.printer_id)
  assert.ok(fixtureBox, 'the fixtures made a printer box')
  printerBox = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Fsw Wok printer', kind: 'printer', settings: { printer_id: fixtureBox.settings.printer_id } }))
  spareBox = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Fsw Pass printer', kind: 'printer', settings: { printer_id: fixtureBox.settings.printer_id } }))
  wokWay = await ok(owner.post(`/api/pos/venues/${V}/kds-flows`, { name: 'Fsw Wok way' }))
  grillWay = await ok(owner.post(`/api/pos/venues/${V}/kds-flows`, { name: 'Fsw Grill way' }))
  passWay = await ok(owner.post(`/api/pos/venues/${V}/kds-flows`, { name: 'Fsw Pass way' }))
  await ok(owner.put(`/api/pos/kds-flows/${wokWay.id}`, { links: [{ from: null, to: wok.id, targets: [] }, { from: wok.id, to: pass.id, targets: [] }], layout: {} }))
  await ok(owner.put(`/api/pos/kds-flows/${grillWay.id}`, { links: [{ from: null, to: grill.id, targets: [] }, { from: grill.id, to: pass.id, targets: [] }], layout: {} }))
  await ok(owner.put(`/api/pos/kds-flows/${passWay.id}`, { links: [{ from: null, to: pass.id, targets: [] }], layout: {} }))
  await ok(officeSwitch(wokWay.id))
  screen = await linkDevice(owner, V, { kind: 'kds', name: 'Fsw Pass screen' })
  offScreen = await linkDevice(owner, V, { kind: 'kds', name: 'Fsw Off screen', settings: { can_switch_flow: false } })
  till = await linkDevice(owner, V, { kind: 'terminal', name: 'Fsw Till', settings: { mode: 'counter' } })
  hub = await linkDevice(owner, V, { kind: 'hub', name: 'Fsw Hub' })
  await ok(device(hub, 'POST', '/pos-api/hub/status', { app_version: 'test', printers: [], info: { hostname: 'hub', addresses: ['192.168.4.20'], status_port: 9180, lan_port: 9181 } }).then(r => {
    if (r.status !== 200) throw new Error(r.body)
    return r.json
  }))
  ;[hertfordFlow] = await sql`SELECT f.id FROM kds_flows f JOIN venues v ON v.id = f.venue_id WHERE v.slug = 'zqx-hertford' AND f.tenant_id = ${ids.a}`
  assert.ok(hertfordFlow, 'another venue has a flow')
})
after(closeApp)

test('the hub\'s set-up has every flow with its links and never the one in use; hub/sync says which', async () => {
  const res = await device(hub, 'GET', '/pos-api/hub/context')
  assert.equal(res.status, 200, res.body)
  const k = res.json.context.kitchen
  const listed = k.flows.find(f => f.id === grillWay.id)
  assert.ok(listed, 'every flow')
  assert.deepEqual(sorted(listed.links.map(l => l.to)), sorted([grill.id, pass.id]), 'with its links at the venue')
  assert.ok(k.flows.some(f => f.id === wokWay.id) && k.flows.some(f => f.id === passWay.id))
  for (const key of ['flow', 'flow_id', 'active_setting']) assert.equal(key in k, false, key + ' isn\'t in the set-up')
  assert.deepEqual(res.json.context.devices[screen.id], { short_code: screen.device.short_code, kind: 'kds', name: 'Fsw Pass screen', can_switch_flow: true })
  assert.equal(res.json.context.devices[offScreen.id].can_switch_flow, false)
  assert.equal(res.json.context.devices[till.id].name, undefined, 'a till carries its code only')

  const synced = (await device(hub, 'GET', '/pos-api/hub/sync?since=0')).json
  assert.equal(synced.flow.id, wokWay.id)
  await ok(officeSwitch(grillWay.id))
  const again = await device(hub, 'GET', '/pos-api/hub/context?version=' + res.json.version)
  assert.equal(again.json.unchanged, true, 'a switch doesn\'t change the set-up')
  const after = (await device(hub, 'GET', '/pos-api/hub/sync?since=' + synced.seq)).json
  assert.equal(after.flow.id, grillWay.id, 'hub/sync carries the switch')
  assert.ok(after.seq > synced.seq, 'the switch is in the log')
  assert.ok(after.events.length >= 1)
  await ok(officeSwitch(wokWay.id))
})

test('a kitchen screen\'s switch: an event of the screen\'s, pos_settings as its projection, dishes before and after', async () => {
  assert.ok((await sequencer(ids.a, V).submit(orderIn(701))).ok)
  assert.deepEqual(await wayOf(701), sorted([wok.id, pass.id]))
  const from = Date.now()
  const e = sw(screen, grillWay.id)
  const [r] = await send(screen, [e])
  const to = Date.now()
  assert.equal(r.ok, true, r.error)
  const [row] = await sql`SELECT device_id, staff_id, seq, payload FROM pos_events WHERE id = ${e.id}`
  assert.equal(row.device_id, screen.id, 'stored as the screen\'s')
  assert.equal(row.staff_id, null)
  assert.deepEqual(row.payload, { flow_id: grillWay.id })
  const s = await settingsNow()
  assert.equal(s.kds_active_flow_id, grillWay.id)
  assert.equal(s.kds_flow_switched_by, 'Fsw Pass screen')
  const at = new Date(s.kds_flow_switched_at).getTime()
  assert.ok(at >= from - 1000 && at <= to + 1000, 'switched when it was decided')
  const ks = await device(screen, 'GET', '/pos-api/kitchen/sync?since=0')
  assert.equal(ks.json.flow.id, grillWay.id, 'kitchen sync carries the flow in use')
  assert.equal(ks.json.flow.switched_by, 'Fsw Pass screen')
  assert.equal(new Date(ks.json.flow.switched_at).getTime(), at)
  assert.ok((await sequencer(ids.a, V).submit(orderIn(702))).ok)
  assert.deepEqual(await wayOf(702), sorted([grill.id, pass.id]), 'sent after: the grill way')
  assert.deepEqual(await wayOf(701), sorted([wok.id, pass.id]), 'sent before: keeps its way')
  const config = await device(screen, 'GET', '/pos-api/config')
  assert.equal(config.json.active_flow_id, grillWay.id, 'the config\'s starting value follows')

  // Store tech's switch inside one sequencer batch counts from the next event.
  const seqr = sequencer(ids.a, V)
  assert.ok((await seqr.submit(orderIn(703))).ok)
  await ok(officeSwitch(wokWay.id))
  assert.ok((await seqr.submit(orderIn(704))).ok)
  assert.deepEqual(await wayOf(703), sorted([grill.id, pass.id]))
  assert.deepEqual(await wayOf(704), sorted([wok.id, pass.id]), 'the batch read the switch')

  // The same flow again: accepted, nothing changes; the same event again: its first answer.
  const before = await settingsNow()
  const [same] = await send(screen, [sw(screen, wokWay.id)])
  assert.equal(same.ok, true)
  assert.equal(same.duplicate, false)
  const kept = await settingsNow()
  assert.equal(kept.kds_flow_switched_by, before.kds_flow_switched_by, 'not switched again')
  assert.equal(new Date(kept.kds_flow_switched_at).getTime(), new Date(before.kds_flow_switched_at).getTime())
  const [dup] = await send(screen, [e])
  assert.equal(dup.duplicate, true)
  assert.equal((await settingsNow()).kds_active_flow_id, wokWay.id, 'an old event sent again changes nothing')
})

test('a flow made and put in use during another device\'s batch: its next event takes it', async () => {
  const seqr = sequencer(ids.a, V)
  assert.ok((await seqr.submit(orderIn(705))).ok)
  const fresh = await ok(owner.post(`/api/pos/venues/${V}/kds-flows`, { name: 'Fsw Fresh way' }))
  await ok(owner.put(`/api/pos/kds-flows/${fresh.id}`, { links: [{ from: null, to: grill.id, targets: [] }], layout: {} }))
  await ok(officeSwitch(fresh.id))
  assert.ok((await seqr.submit(orderIn(706))).ok)
  assert.deepEqual(await wayOf(705), sorted([wok.id, pass.id]))
  assert.deepEqual(await wayOf(706), [grill.id], 'the batch loaded the new flow, not "the first"')
  // A screen switching back in the same batch: the flow it asks for is known too.
  const back = await seqr.submit({ ...sw(screen, wokWay.id) })
  assert.ok(back.ok, back.error)
  await ok(officeSwitch(wokWay.id))
  await ok(owner.delete(`/api/pos/kds-flows/${fresh.id}`))
})

test('who may switch: not a till, not a screen it is off for, not the live view, only the venue\'s own and shared flows', async () => {
  const count = async () => (await sql`SELECT count(*)::int AS n FROM pos_events WHERE tenant_id = ${ids.a} AND venue_id = ${V} AND type = 'kitchen.flow_switched'`)[0].n
  const n = await count()
  const [fromTill] = await send(till, [{ ...sw(till, grillWay.id), staff_id: staffId }])
  assert.equal(fromTill.ok, false)
  assert.equal(fromTill.code, 'permission')
  const [off] = await send(offScreen, [sw(offScreen, grillWay.id)])
  assert.equal(off.code, 'permission')
  assert.match(off.error, /Store tech/)
  const [otherVenue] = await send(screen, [sw(screen, hertfordFlow.id)])
  assert.equal(otherVenue.code, 'flow')
  const bFlow = (await as(B.owner, ids.b).get(`/api/pos/venues/${(await sql`SELECT id FROM venues WHERE tenant_id = ${ids.b} LIMIT 1`)[0]?.id}/setup`))
  if (bFlow.status === 200 && bFlow.json.kds_flows?.length) {
    const [otherTenant] = await send(screen, [sw(screen, bFlow.json.kds_flows[0].id)])
    assert.equal(otherTenant.code, 'flow', 'another company\'s flow')
  }
  const [byName] = await send(screen, [{ ...sw(screen, grillWay.id), payload: { flow_id: grillWay.id, by: 'Not me' } }])
  assert.equal(byName.code, 'invalid', 'a screen never says who switched')
  // The live view, even with a link that can bump.
  const link = await ok(owner.post(`/api/pos/venues/${V}/kitchen-live`, {}))
  assert.equal(link.can_bump, true)
  const app = await getApp()
  const live = await app.inject({
    method: 'POST', url: '/pos-api/kitchen-live/events?token=' + encodeURIComponent(link.token),
    headers: { 'content-type': 'application/json', [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET },
    payload: JSON.stringify({ screen_id: screen.id, events: [sw({ id: 'live:' + screen.id }, grillWay.id)] }),
  })
  assert.equal(live.statusCode, 200, live.body)
  assert.equal(live.json().results[0].code, 'view_only')
  // The PUT a screen may still call: the same rule.
  assert.equal((await device(till, 'PUT', '/pos-api/kitchen/flow', { flow_id: grillWay.id })).status, 403)
  assert.equal((await device(offScreen, 'PUT', '/pos-api/kitchen/flow', { flow_id: grillWay.id })).status, 403)
  assert.equal((await device(screen, 'PUT', '/pos-api/kitchen/flow', { flow_id: hertfordFlow.id })).status, 404)
  assert.equal(await count(), n, 'none of them stored')
  assert.equal((await settingsNow()).kds_active_flow_id, wokWay.id, 'nothing changed')
  const put = await device(screen, 'PUT', '/pos-api/kitchen/flow', { flow_id: grillWay.id })
  assert.equal(put.status, 200, put.body)
  assert.deepEqual(Object.keys(put.json).sort(), ['changed', 'flow_id', 'name', 'switched_at', 'switched_by'])
  assert.equal(put.json.switched_by, 'Fsw Pass screen')
  await ok(officeSwitch(wokWay.id))
})

test('Store tech\'s switch is the same event: its reply, who, a viewer refused, a venue with no kitchen', async () => {
  const out = await ok(officeSwitch(passWay.id))
  assert.deepEqual(Object.keys(out).sort(), ['changed', 'flow_id', 'name', 'switched_at', 'switched_by'])
  assert.equal(out.changed, true)
  assert.equal(out.name, 'Fsw Pass way')
  const [row] = await sql`
    SELECT device_id, payload FROM pos_events WHERE tenant_id = ${ids.a} AND venue_id = ${V} AND type = 'kitchen.flow_switched'
     ORDER BY seq DESC LIMIT 1`
  assert.equal(row.device_id, null, 'made by the server')
  assert.equal(row.payload.flow_id, passWay.id)
  assert.equal(row.payload.by, out.switched_by, 'who: the person')
  assert.equal((await officeSwitch(passWay.id)).json.changed, false)
  assert.equal((await officeSwitch(wokWay.id, as(A.viewer, ids.a))).status, 403)
  assert.equal((await officeSwitch(crypto.randomUUID())).status, 404)
  assert.equal((await officeSwitch(hertfordFlow.id)).status, 404, 'another venue\'s flow')
  await ok(officeSwitch(wokWay.id))

  // A venue with no kitchen stations still switches (its tills route nothing yet).
  const quiet = await ok(owner.post('/api/venues', { name: 'Fsw Quiet', slug: 'fsw-quiet', timezone: 'Europe/London' }))
  const qs = await ok(owner.get(`/api/pos/venues/${quiet.id}/setup`))
  assert.equal(qs.kds_stations.length, 0, 'no kitchen there')
  const second = await ok(owner.post(`/api/pos/venues/${quiet.id}/kds-flows`, { name: 'Fsw Quiet two' }))
  const q = await ok(owner.put(`/api/pos/venues/${quiet.id}/kds-flows/active`, { flow_id: second.id }))
  assert.equal(q.changed, true)
  assert.equal((await ok(owner.get(`/api/pos/venues/${quiet.id}/setup`))).kds_active_flow_id, second.id)
})

test('the hub offline: its switch at once; the office\'s meanwhile; the upload: the venue\'s counts last, dishes decided again, the cloud\'s own tickets queued', async () => {
  // The wok way prints at the wok's printer box, the pass way at the pass's.
  await ok(owner.put(`/api/pos/kds-flows/${wokWay.id}`, { links: [{ from: null, to: wok.id, targets: [] }, { from: wok.id, to: pass.id, targets: [] }, { from: null, to: printerBox.id, targets: [] }], layout: {} }))
  await ok(owner.put(`/api/pos/kds-flows/${passWay.id}`, { links: [{ from: null, to: pass.id, targets: [] }, { from: null, to: spareBox.id, targets: [] }], layout: {} }))
  const ctx = (await device(hub, 'GET', '/pos-api/hub/context')).json
  assert.equal(ctx.hub_first, true)
  const mirror = createMirror({ hubId: hub.id, context: ctx.context })
  await mirror.ready
  const follow = async () => {
    for (let i = 0; i < 5; i++) {
      const r = await device(hub, 'GET', '/pos-api/hub/sync?since=' + mirror.cloudSeq)
      assert.equal(r.status, 200, r.body)
      await mirror.applyCloud(r.json)
      if (!r.json.events?.length && !r.json.reset) break
    }
  }
  await follow()
  assert.equal(mirror.kitchenSync({}).flow.id, wokWay.id)

  // The internet goes. A till order, the screen's switch, another till order.
  const tillEvent = (type, payload, checkId) => ({ id: ulid(), venue_id: V, device_id: till.id, staff_id: staffId, check_id: checkId, type, payload, client_at: new Date().toISOString() })
  const order = async (no) => {
    const c = ulid()
    const l = { id: ulid(), item_id: dish.id, section_id: dish.section_id, name: dish.name, qty: 1, unit_price: 900, modifiers: [], vat_rate: 20 }
    const evs = [
      tillEvent('check.opened', { mode: 'counter', number: no, order_no: till.device.settings.order_numbers.from + no }, c),
      tillEvent('line.added', { line: l }, c),
      tillEvent('lines.sent', { send_id: ulid(), line_ids: [l.id] }, c),
    ]
    let printed = []
    for (const e of evs) {
      const r = await mirror.submit(e, { now: new Date() })
      assert.ok(r.ok, e.type + ': ' + r.error)
      printed = printed.concat(r.jobs || [])
    }
    return { check: c, printed }
  }
  const beforeDish = await order(1)
  assert.ok(beforeDish.printed.some(j => j.station_id === printerBox.id), 'the hub printed it at the wok\'s printer')
  const hubSwitch = sw(screen, grillWay.id)
  const hs = await mirror.submit(hubSwitch, { now: new Date() })
  assert.ok(hs.ok, hs.error)
  assert.equal(mirror.kitchenSync({}).flow.id, grillWay.id, 'the screens on the venue network see it at once')
  const afterDish = await order(2)
  assert.deepEqual(Object.keys(mirror.kitchenOrders().find(o => o.id === afterDish.check).items[0].route).sort(), sorted([grill.id, pass.id]), 'the hub routes by its switch')

  // Meanwhile Store tech puts the pass way in use, and an online order comes in.
  const office = await ok(officeSwitch(passWay.id))
  const officeSeq = Number((await sql`SELECT seq FROM pos_events WHERE tenant_id = ${ids.a} AND venue_id = ${V} AND type = 'kitchen.flow_switched' ORDER BY seq DESC LIMIT 1`)[0].seq)
  assert.ok((await submitServerEvent(ids.a, V, 'kitchen.order_in', orderIn(711).payload)).ok)
  assert.deepEqual(await wayOf(711), sorted([pass.id, spareBox.id]), 'an online order meanwhile goes the office\'s way: the venue\'s switch is still on the hub')

  // The line is back: the hub's events go up in its order.
  const events = mirror.toSend()
  const up = events.find(e => e.id === hubSwitch.id)
  assert.ok(up, 'the switch goes up with the rest')
  const sentFirst = events.find(e => e.type === 'lines.sent' && e.check_id === beforeDish.check)
  assert.deepEqual(sentFirst.hub_jobs, beforeDish.printed.map(printJobKey), 'with the keys of the tickets the hub printed')
  const res = await device(hub, 'POST', '/pos-api/hub/events', { events, rejections: [] })
  assert.equal(res.status, 200, res.body)
  assert.ok(res.json.results.every(r => r.ok), JSON.stringify(res.json.results.filter(r => !r.ok)))
  await mirror.confirm(res.json.results)
  await follow()
  const hubSeq = Number((await sql`SELECT seq FROM pos_events WHERE id = ${hubSwitch.id}`)[0].seq)
  assert.ok(hubSeq > officeSeq, 'decided after the office\'s')
  const s = await settingsNow()
  assert.equal(s.kds_active_flow_id, grillWay.id, 'the venue\'s switch counts last')
  assert.equal(new Date(s.kds_flow_switched_at).toISOString(), up.hub_at, 'at the time the hub decided it')
  assert.equal(s.kds_flow_switched_by, 'Fsw Pass screen')
  assert.ok(office.changed)

  // Deciding twice: the dish the hub sent before its switch came after the office's in the cloud.
  assert.deepEqual(await wayOfCheck(beforeDish.check), sorted([pass.id, spareBox.id]), 'the before-dish goes the office\'s way in the cloud')
  assert.deepEqual(await wayOfCheck(afterDish.check), sorted([grill.id, pass.id]), 'the after-dish the venue\'s')
  const jobs = await sql`SELECT station_id, status FROM pos_print_jobs WHERE tenant_id = ${ids.a} AND kitchen_order_id = ${beforeDish.check} ORDER BY created_at, id`
  assert.deepEqual(jobs.map(j => [j.station_id, j.status]), [[spareBox.id, 'queued']], 'the ticket the cloud\'s own decision makes is queued for the hub to print')
  assert.equal(mirror.status().pending, 0)
  assert.equal(mirror.kitchenSync({}).flow.id, grillWay.id, 'the hub follows: the same flow')
  assert.deepEqual(Object.keys(mirror.kitchenOrders().find(o => o.id === beforeDish.check).items[0].route).sort(), sorted([pass.id, spareBox.id]), 'and the same ways')

  // Store tech puts the wok way back, without its printer.
  await ok(owner.put(`/api/pos/kds-flows/${wokWay.id}`, { links: [{ from: null, to: wok.id, targets: [] }, { from: wok.id, to: pass.id, targets: [] }], layout: {} }))
  await ok(owner.put(`/api/pos/kds-flows/${passWay.id}`, { links: [{ from: null, to: pass.id, targets: [] }], layout: {} }))
  await ok(officeSwitch(wokWay.id))
})

test('a switch the cloud refuses (the screen turned off meanwhile) goes back at the hub', async () => {
  const ctx = (await device(hub, 'GET', '/pos-api/hub/context')).json
  const mirror = createMirror({ hubId: hub.id, context: ctx.context })
  await mirror.ready
  await mirror.applyCloud((await device(hub, 'GET', '/pos-api/hub/sync?since=0')).json)
  const e = sw(screen, grillWay.id)
  assert.ok((await mirror.submit(e, { now: new Date() })).ok)
  assert.equal(mirror.kitchenSync({}).flow.id, grillWay.id)
  await ok(owner.patch(`/api/pos/devices/${screen.id}`, { name: 'Fsw Pass screen', settings: { can_switch_flow: false } }))
  const res = await device(hub, 'POST', '/pos-api/hub/events', { events: mirror.toSend(), rejections: [] })
  assert.equal(res.json.results[0].ok, false)
  assert.equal(res.json.results[0].code, 'permission')
  await mirror.confirm(res.json.results)
  assert.equal(mirror.kitchenSync({}).flow.id, wokWay.id, 'the view goes back')
  assert.ok(mirror.status().conflicts.some(c => c.id === e.id))
  assert.equal((await settingsNow()).kds_active_flow_id, wokWay.id)
  await ok(owner.patch(`/api/pos/devices/${screen.id}`, { name: 'Fsw Pass screen', settings: {} }))
})

test('no hub: a switch kept on the screen counts from when it arrives, and not at all once it waited too long', async () => {
  const late = sw(screen, grillWay.id, new Date(Date.now() - 5 * 60_000))
  const from = Date.now()
  const [r] = await send(screen, [late])
  assert.equal(r.ok, true, r.error)
  const s = await settingsNow()
  const at = new Date(s.kds_flow_switched_at).getTime()
  assert.ok(at >= from - 1000, 'switched when it arrived')
  assert.ok(at - Date.parse(late.client_at) > 4 * 60_000, 'not when it was tapped')
  const tooLate = sw(screen, wokWay.id, new Date(Date.now() - 20 * 60_000))
  const [stale] = await send(screen, [tooLate])
  assert.equal(stale.ok, false)
  assert.equal(stale.code, 'stale')
  assert.match(stale.error, /waited too long/)
  assert.equal((await settingsNow()).kds_active_flow_id, grillWay.id)
  await ok(officeSwitch(wokWay.id))
})

test('reordering flows and making a venue\'s own flow leave the flow in use alone', async () => {
  await ok(officeSwitch(grillWay.id))
  const setup = await ok(owner.get(`/api/pos/venues/${V}/setup`))
  const own = setup.kds_flows.filter(f => !f.shared).map(f => f.id)
  await ok(owner.put(`/api/pos/venues/${V}/kds-flows/order`, { ids: [...own].reverse() }))
  assert.equal((await ok(owner.get(`/api/pos/venues/${V}/setup`))).kds_active_flow_id, grillWay.id, 'after a reorder')
  await ok(officeSwitch(wokWay.id))

  // A location using a shared flow as "the first": its own new flow doesn't take over.
  const shared = setup.kds_flows.find(f => f.shared)
  assert.ok(shared, 'the fixtures made a shared flow')
  const venue = await ok(owner.post('/api/venues', { name: 'Fsw Shared only', slug: 'fsw-shared-only', timezone: 'Europe/London' }))
  const before = await ok(owner.get(`/api/pos/venues/${venue.id}/setup`))
  assert.ok(before.kds_flows.every(f => f.shared), 'only shared flows there')
  const first = before.kds_active_flow_id
  assert.ok(first)
  await ok(owner.post(`/api/pos/venues/${venue.id}/kds-flows`, { name: 'Fsw Its own' }))
  const after = await ok(owner.get(`/api/pos/venues/${venue.id}/setup`))
  assert.equal(after.kds_flows[0].name, 'Fsw Its own', 'its own flow lists first')
  assert.equal(after.kds_active_flow_id, first, 'the shared flow stays in use')
})

test('the kitchen report says which flow is in use after a switch; the hub\'s set-up keeps its version when rows move', async () => {
  await ok(owner.put(`/api/pos/kds-flows/${grillWay.id}`, {
    links: [{ from: null, to: grill.id, targets: [] }, { from: grill.id, to: pass.id, targets: [] }], layout: {},
    timers: [{ id: 'fsw', name: 'Fsw ticket', from: 'start', to: pass.id, per: 'ticket', target_mins: 8 }],
  }))
  await send(screen, [sw(screen, grillWay.id)])
  const today = new Date().toISOString().slice(0, 10)
  const report = await ok(owner.get(`/api/pos/venues/${V}/kitchen-report?from=${today}&to=${today}`))
  assert.equal(report.timers.find(t => t.id === 'fsw').flow_in_use, true)
  await ok(officeSwitch(wokWay.id))
  assert.equal((await ok(owner.get(`/api/pos/venues/${V}/kitchen-report?from=${today}&to=${today}`))).timers.find(t => t.id === 'fsw').flow_in_use, false)

  const ctx = (await device(hub, 'GET', '/pos-api/hub/context')).json
  const scan = async () => (await sql`SELECT id FROM pos_devices WHERE venue_id = ${V}`).map(r => r.id)
  const was = await scan()
  const asc = [...was].sort().join() !== was.join()
  await sql.unsafe(`CREATE INDEX flow_switch_order ON pos_devices (id ${asc ? 'ASC' : 'DESC'})`)
  await sql`CLUSTER pos_devices USING flow_switch_order`
  await sql`DROP INDEX flow_switch_order`
  await sql`ANALYZE pos_devices`
  assert.notDeepEqual(await scan(), was, 'the scan order moved (else this test shows nothing)')
  assert.equal((await device(hub, 'GET', '/pos-api/hub/context?version=' + ctx.version)).json.unchanged, true, 'the set-up is unchanged')
})

test('a hub too old to keep the flow in use is told hub first is off; only a person asks it to update', async () => {
  // Automatic updates off on it (after an earlier bad update, say).
  const old = await linkDevice(owner, V, { kind: 'hub', name: 'Fsw Old hub', settings: { auto_update: false } })
  const r = await device(old, 'POST', '/pos-api/hub/status', { app_version: '1.2.0+abcdef12', printers: [] })
  assert.equal(r.status, 200, r.body)
  for (let i = 0; i < 2; i++) {
    const ctx = (await device(old, 'GET', '/pos-api/hub/context')).json
    assert.equal(ctx.hub_first, false)
    assert.equal(ctx.update_needed, true)
  }
  const requested = async () => (await sql`SELECT update_requested_at FROM pos_devices WHERE id = ${old.id}`)[0].update_requested_at
  assert.equal(await requested(), null, 'the cloud never presses Update now itself: it would install past automatic updates off and a held back version')
  const hubFirstFrom = async id => (await ok(owner.get(`/api/pos/venues/${V}/setup`))).devices.find(d => d.id === id).hub_first_from
  // The fixtures switch gift vouchers on, and a hub older than 1.4.0 waits
  // for that (H1, hub-first.test.mjs); with them off, for the flows' 1.3.0.
  const voucherSettings = await ok(owner.get('/api/vouchers/settings'))
  const vouchers = enabled => ok(owner.put('/api/vouchers/settings', { enabled, settings: voucherSettings.settings }))
  await vouchers(false)
  try {
    assert.equal(await hubFirstFrom(old.id), '1.3.0', 'Store tech says what hub first waits for')
    assert.equal(await hubFirstFrom(hub.id), null)
    assert.equal((await device(old, 'GET', '/pos-api/hub/context')).json.hub_first, false, 'too old for the flows, vouchers or not')
  } finally {
    await vouchers(voucherSettings.enabled)
  }
  if (voucherSettings.enabled) assert.equal(await hubFirstFrom(old.id), '1.4.0', 'with gift vouchers on, the newest it needs')
  // A person's Update now still asks it.
  await ok(owner.post(`/api/pos/devices/${old.id}/update`, {}))
  assert.ok(await requested())
  assert.equal((await device(hub, 'GET', '/pos-api/hub/context')).json.hub_first, true, 'a hub that knows: on')
  await ok(owner.delete('/api/pos/devices/' + old.id))
})

test('a kitchen screen\'s flows say whether it may switch to each, by the sequencer\'s own rule', async () => {
  // Half drawn: Grill to Pass, no arrow from Orders in yet.
  const late = await ok(owner.post(`/api/pos/venues/${V}/kds-flows`, { name: 'Fsw Late' }))
  await ok(owner.put(`/api/pos/kds-flows/${late.id}`, { links: [{ from: grill.id, to: pass.id, targets: [] }], layout: {} }))
  try {
    const cfg = await device(screen, 'GET', '/pos-api/config')
    assert.equal(cfg.status, 200, cfg.body)
    const shown = Object.fromEntries(cfg.json.flows.map(f => [f.id, f]))
    assert.equal(shown[late.id].ready, false, 'Not ready on the screen')
    assert.deepEqual(shown[late.id].station_ids, [pass.id], 'though it has a station in it')
    assert.equal(shown[wokWay.id].ready, true)
    assert.equal(shown[grillWay.id].ready, true)
    const [r] = await send(screen, [sw(screen, late.id)])
    assert.equal(r.ok, false)
    assert.equal(r.code, 'flow_empty', 'the switch the screen doesn\'t offer is the one the sequencer refuses')
    assert.equal((await settingsNow()).kds_active_flow_id, wokWay.id)
    // Drawn from Orders in: ready, and the switch is taken.
    await ok(owner.put(`/api/pos/kds-flows/${late.id}`, { links: [{ from: null, to: grill.id, targets: [] }, { from: grill.id, to: pass.id, targets: [] }], layout: {} }))
    assert.equal((await device(screen, 'GET', '/pos-api/config')).json.flows.find(f => f.id === late.id).ready, true)
    const [taken] = await send(screen, [sw(screen, late.id)])
    assert.equal(taken.ok, true, taken.error)
  } finally {
    await ok(officeSwitch(wokWay.id))
    await ok(owner.delete(`/api/pos/kds-flows/${late.id}`))
  }
})

test('Refused changes lists a kitchen screen\'s switch the cloud refused after the hub took it, with the screen and the flow', async () => {
  const ctx = (await device(hub, 'GET', '/pos-api/hub/context')).json
  const mirror = createMirror({ hubId: hub.id, context: ctx.context })
  await mirror.ready
  await mirror.applyCloud((await device(hub, 'GET', '/pos-api/hub/sync?since=0')).json)
  const e = sw(screen, passWay.id)
  assert.ok((await mirror.submit(e, { now: new Date() })).ok)
  // A kitchen tap the cloud refuses is no change to sort out.
  const bump = { id: ulid(), venue_id: V, device_id: screen.id, staff_id: null, type: 'kitchen.bumped', payload: { order_id: 'web-' + crypto.randomUUID(), station_id: pass.id }, client_at: new Date().toISOString() }
  await ok(owner.patch(`/api/pos/devices/${screen.id}`, { name: 'Fsw Pass screen', settings: { can_switch_flow: false } }))
  try {
    const res = await device(hub, 'POST', '/pos-api/hub/events', { events: [...mirror.toSend(), { ...bump, hub_at: new Date().toISOString(), hub_printed: false }], rejections: [] })
    assert.equal(res.status, 200, res.body)
    assert.deepEqual(res.json.results.map(x => x.ok), [false, false])
    const list = await ok(owner.get(`/api/pos/venues/${V}/conflicts`))
    const row = list.find(c => c.id === e.id)
    assert.ok(row, 'listed for a manager')
    assert.equal(row.type, 'kitchen.flow_switched')
    assert.equal(row.code, 'permission')
    assert.equal(row.device_name, 'Fsw Pass screen')
    assert.equal(row.flow_name, 'Fsw Pass way')
    assert.equal(row.through_hub, true)
    assert.equal(list.some(c => c.id === bump.id), false, 'a kitchen tap isn\'t listed')
    // Marked dealt with like any other.
    await ok(owner.patch(`/api/pos/conflicts/${e.id}`, { resolution: 'Switched in the office instead' }))
    assert.equal((await ok(owner.get(`/api/pos/venues/${V}/conflicts`))).some(c => c.id === e.id), false)
    assert.ok((await ok(owner.get(`/api/pos/venues/${V}/conflicts?all=1`))).some(c => c.id === e.id))
  } finally {
    await ok(owner.patch(`/api/pos/devices/${screen.id}`, { name: 'Fsw Pass screen', settings: {} }))
  }
})
