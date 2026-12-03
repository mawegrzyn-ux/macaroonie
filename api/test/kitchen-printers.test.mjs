// Kitchen printers and who prints (migration 191): a printer box in the
// kitchen flow prints the dishes that reach it (shared/pos/kitchenPrint.js);
// a network printer's tickets are collected by the venue hub (hub/), a
// printer plugged into a till or kitchen screen by that device; the hub
// reports its printers; a ticket collected and never reported on is
// collected again; a failed one can be printed again; orders for later print
// when their time comes (the minute sweep); refusals; a printer box's own
// ticket design printing slips (28 Nov 2026).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { withTenant } from '../src/config/db.js'
import { sequencer } from '../src/services/posSvc.js'
import { kitchenPrintsDue, loadKitchenConfig } from '../src/services/kitchenSvc.js'
import { ulid } from '../../shared/pos/ids.js'
import { toText } from '../../shared/pos/tickets.js'

let ids, owner, V, dish, dish2, flow, wok, net, plugged, box, plugBox, hub, till, screen, kiosk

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

function orderIn(n, { fireAt = null } = {}) {
  const orderId = crypto.randomUUID()
  return {
    id: ulid(), venue_id: V, device_id: null, staff_id: null, type: 'kitchen.order_in', client_at: new Date().toISOString(),
    payload: { order: {
      id: 'web-' + orderId, order_id: orderId, number: String(n), guest: 'Sam', fire_at: fireAt,
      items: [{ id: 'i' + n, item_id: dish.id, section_id: dish.section_id, name: dish.name, qty: 2 }],
    } },
  }
}
const jobsFor = (orderNo, extra = sql``) => sql`
  SELECT j.* FROM pos_print_jobs j
   WHERE j.tenant_id = ${ids.a} AND j.venue_id = ${V} AND j.kitchen_order_id IN (
     SELECT id FROM kds_orders WHERE tenant_id = ${ids.a} AND venue_id = ${V} AND state->>'number' = ${String(orderNo)}) ${extra}
   ORDER BY j.created_at`

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  const menu = await ok(owner.get('/api/menus/' + filled.ids.menu))
  dish = { ...menu.sections[0].items[1], section_id: menu.sections[0].id }
  dish2 = { ...menu.sections[0].items[0], section_id: menu.sections[0].id }
  hub = await linkDevice(owner, V, { kind: 'hub', name: 'Back office hub' })
  till = await linkDevice(owner, V, { kind: 'terminal', name: 'Bar till' })
  screen = await linkDevice(owner, V, { kind: 'kds', name: 'Grill screen' })
  kiosk = await linkDevice(owner, V, { kind: 'kiosk', name: 'Kiosk 1' })
  net = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Grill printer', host: '10.0.0.20', port: 9100, columns: 42 }))
  plugged = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Bar printer', connection: 'device', device_id: till.id }))
  box = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Grill tickets', kind: 'printer', settings: { printer_id: net.id } }))
  plugBox = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Bar tickets', kind: 'printer', settings: { printer_id: plugged.id } }))
  const setup = await ok(owner.get(`/api/pos/venues/${V}/setup`))
  wok = setup.kds_stations.find(s => s.kind === 'prep')
  flow = setup.kds_flows.find(f => f.id === setup.kds_active_flow_id)
  await ok(owner.put(`/api/pos/kds-flows/${flow.id}`, { links: [
    { from: null, to: wok.id, targets: [] },
    { from: null, to: box.id, targets: [] },
    { from: wok.id, to: plugBox.id, targets: [] },
  ], layout: {} }))
})
after(closeApp)

test('printers: plugged into a till or kitchen screen of this venue, printer boxes print on this venue\'s printers', async () => {
  const noDevice = await owner.post(`/api/pos/venues/${V}/printers`, { name: 'X', connection: 'device' })
  assert.equal(noDevice.status, 422)
  assert.match(noDevice.json.error, /plugged into/)
  // A kiosk's printer prints its own receipts, never a printer box's tickets.
  const onKiosk = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Kiosk printer', kind: 'receipt', connection: 'device', device_id: kiosk.id }))
  const kioskBox = await owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Kiosk tickets', kind: 'printer', settings: { printer_id: onKiosk.id } })
  assert.equal(kioskBox.status, 422)
  assert.match(kioskBox.json.error, /kiosk/)
  await ok(owner.delete(`/api/pos/printers/${onKiosk.id}`))
  assert.equal((await owner.post(`/api/pos/venues/${V}/printers`, { name: 'X', connection: 'device', device_id: hub.id })).status, 422, 'not a hub')
  const onScreen = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Pass printer', connection: 'device', device_id: screen.id }))
  assert.equal(onScreen.device_id, screen.id)
  await ok(owner.delete(`/api/pos/printers/${onScreen.id}`))
  // Another venue's printer can't be a printer box's.
  const [other] = await sql`SELECT id FROM venues WHERE tenant_id = ${ids.a} AND id <> ${V} LIMIT 1`
  const otherPrinter = await ok(owner.post(`/api/pos/venues/${other.id}/printers`, { name: 'Elsewhere', host: '10.0.0.9' }))
  const bad = await owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Wrong', kind: 'printer', settings: { printer_id: otherPrinter.id } })
  assert.equal(bad.status, 422)
  // The other tenant can't use these at all.
  const b = as(B.owner, ids.b)
  assert.equal((await b.patch(`/api/pos/printers/${net.id}`, { name: 'Mine' })).status, 404)
  const setup = await ok(owner.get(`/api/pos/venues/${V}/setup`))
  const p = setup.printers.find(x => x.id === plugged.id)
  assert.equal(p.connection, 'device')
  assert.deepEqual(p.jobs, { waiting: 0, failed: 0 })
  assert.equal(setup.routes, undefined, 'printer routing is gone: the kitchen flow decides')
})

test('the venue hub: its own config, printing and reporting only', async () => {
  const cfg = await device(hub, 'GET', '/pos-api/config')
  assert.equal(cfg.status, 200, cfg.body)
  assert.equal(cfg.json.kind, 'hub')
  const names = cfg.json.printers.map(p => p.name)
  assert.ok(names.includes('Grill printer'))
  assert.ok(!names.includes('Bar printer'), 'a printer plugged into a till isn\'t the hub\'s')
  assert.equal(cfg.json.printers.find(p => p.id === net.id).host, '10.0.0.20')
  assert.equal(cfg.json.printers.find(p => p.id === net.id).language, 'escpos', 'ESC/POS unless set')
  // Migration 254: a Star printer in Star Line Mode. Saved, refused when wrong, in the hub's config.
  const star = { name: 'Grill printer', host: '10.0.0.20', port: 9100, columns: 42, language: 'star' }
  assert.equal((await ok(owner.patch(`/api/pos/printers/${net.id}`, star))).language, 'star')
  assert.equal((await owner.patch(`/api/pos/printers/${net.id}`, { ...star, language: 'zpl' })).status, 400)
  const cfg2 = await device(hub, 'GET', '/pos-api/config')
  assert.equal(cfg2.json.printers.find(p => p.id === net.id).language, 'star')
  assert.notEqual(cfg2.json.version, cfg.json.version, 'a new config version, so the hub takes it')
  assert.equal((await ok(owner.patch(`/api/pos/printers/${net.id}`, { ...star, language: 'escpos' }))).language, 'escpos')
  assert.equal((await device(hub, 'GET', '/pos-api/kitchen/sync')).status, 403)
  assert.equal((await device(hub, 'POST', '/pos-api/events', { events: [] })).status, 403)
  const st = await device(hub, 'POST', '/pos-api/hub/status', { app_version: '1.0.0', printers: [
    { id: net.id, online: true, paper_low: true },
    { id: plugged.id, online: false },
  ] })
  assert.equal(st.status, 200, st.body)
  const [grill] = await sql`SELECT status, status_at FROM pos_printers WHERE id = ${net.id}`
  assert.deepEqual(grill.status, { online: true, paper_low: true, paper_out: false, cover_open: false, error: null })
  assert.ok(grill.status_at)
  const [bar] = await sql`SELECT status FROM pos_printers WHERE id = ${plugged.id}`
  assert.equal(bar.status, null, 'the hub reports only its own printers')
  const [d] = await sql`SELECT app_version FROM pos_devices WHERE id = ${hub.id}`
  assert.equal(d.app_version, '1.0.0')
  assert.equal((await device(till, 'POST', '/pos-api/hub/status', { printers: [] })).status, 403)
})

test('a dish prints at the printer boxes it reaches; the hub and the till each collect their own', async () => {
  const r = await sequencer(ids.a, V).submit(orderIn(501))
  assert.ok(r.ok, r.error)
  let jobs = await jobsFor(501)
  assert.deepEqual(jobs.map(j => [j.printer_id, j.station_id, j.kind]), [[net.id, box.id, 'kitchen']], 'the grill printer straight away; the bar printer waits for the wok')
  // The till can't take the hub's ticket; the hub can.
  assert.deepEqual((await device(till, 'POST', '/pos-api/print-jobs/claim', {})).json, [])
  assert.equal((await device(kiosk, 'POST', '/pos-api/print-jobs/claim', {})).status, 403)
  const got = await device(hub, 'POST', '/pos-api/print-jobs/claim', { limit: 10 })
  assert.deepEqual(got.json.map(j => j.id), [jobs[0].id])
  assert.ok(got.json[0].ops.some(o => /2 x/.test(o.text || '')), 'the ticket itself')
  assert.equal((await device(till, 'POST', `/pos-api/print-jobs/${jobs[0].id}/status`, { status: 'printed' })).status, 404, 'only who collected it reports on it')
  assert.equal((await device(hub, 'POST', `/pos-api/print-jobs/${jobs[0].id}/status`, { status: 'printed' })).status, 200)

  // The wok bumps: the dish reaches the bar printer, plugged into the till.
  const [o] = await sql`SELECT id FROM kds_orders WHERE tenant_id = ${ids.a} AND venue_id = ${V} AND state->>'number' = '501'`
  const bump = await device(screen, 'POST', '/pos-api/events', { events: [{ id: ulid(), type: 'kitchen.bumped', payload: { order_id: o.id, station_id: wok.id }, client_at: new Date().toISOString() }] })
  assert.equal(bump.status, 200, bump.body)
  assert.ok(bump.json.results[0].ok, JSON.stringify(bump.json.results[0]))
  jobs = await jobsFor(501, sql`AND j.printer_id = ${plugged.id}`)
  assert.equal(jobs.length, 1)
  assert.deepEqual((await device(hub, 'POST', '/pos-api/print-jobs/claim', {})).json, [], 'not the hub\'s')
  const mine = await device(till, 'POST', '/pos-api/print-jobs/claim', {})
  assert.deepEqual(mine.json.map(j => j.id), [jobs[0].id])
  // Collected but never reported (the till went off): collected again after two minutes.
  assert.deepEqual((await device(till, 'POST', '/pos-api/print-jobs/claim', {})).json, [])
  await sql`UPDATE pos_print_jobs SET claimed_at = now() - interval '3 minutes' WHERE id = ${jobs[0].id}`
  const again = await device(till, 'POST', '/pos-api/print-jobs/claim', {})
  assert.deepEqual(again.json.map(j => j.id), [jobs[0].id])
  const [row] = await sql`SELECT attempts FROM pos_print_jobs WHERE id = ${jobs[0].id}`
  assert.equal(row.attempts, 2)
  assert.equal((await device(till, 'POST', `/pos-api/print-jobs/${jobs[0].id}/status`, { status: 'failed', error: 'Out of paper' })).status, 200)
})

test('a failed ticket prints again; moving a printer hands its waiting tickets over', async () => {
  const [failed] = await sql`SELECT id FROM pos_print_jobs WHERE tenant_id = ${ids.a} AND status = 'failed' LIMIT 1`
  assert.equal((await as(A.viewer, ids.a).post(`/api/pos/print-jobs/${failed.id}/again`, {})).status, 403)
  assert.equal((await as(B.owner, ids.b).post(`/api/pos/print-jobs/${failed.id}/again`, {})).status, 404)
  const again = await ok(owner.post(`/api/pos/print-jobs/${failed.id}/again`, {}))
  assert.equal(again.status, 'queued')
  assert.equal((await owner.post(`/api/pos/print-jobs/${failed.id}/again`, {})).status, 422, 'already waiting')
  // Take it, then plug the printer into the kitchen screen instead: it waits for the screen.
  await device(till, 'POST', '/pos-api/print-jobs/claim', {})
  await ok(owner.patch(`/api/pos/printers/${plugged.id}`, { name: 'Bar printer', connection: 'device', device_id: screen.id }))
  const [j] = await sql`SELECT status, claimed_by FROM pos_print_jobs WHERE id = ${failed.id}`
  assert.deepEqual([j.status, j.claimed_by], ['queued', null])
  assert.deepEqual((await device(screen, 'POST', '/pos-api/print-jobs/claim', {})).json.map(x => x.id), [failed.id])
})

test('an order for later prints when its time comes (the minute sweep), once', async () => {
  const later = new Date(Date.now() + 30 * 60000).toISOString()
  const r = await sequencer(ids.a, V).submit(orderIn(502, { fireAt: later }))
  assert.ok(r.ok, r.error)
  assert.equal((await jobsFor(502)).length, 0, 'not yet')
  assert.equal(await kitchenPrintsDue(), 0)
  // Its time comes.
  await sql`
    UPDATE kds_orders SET state = jsonb_set(state, '{items,0,fire_at}', to_jsonb((now() - interval '1 minute')::text))
     WHERE tenant_id = ${ids.a} AND venue_id = ${V} AND state->>'number' = '502'`
  assert.equal(await kitchenPrintsDue(), 1)
  const jobs = await jobsFor(502)
  assert.deepEqual(jobs.map(j => [j.printer_id, j.kind]), [[net.id, 'kitchen']])
  assert.equal(await kitchenPrintsDue(), 0, 'printed once')
})

test('a printer that goes is taken off its printer box and the device using it for receipts', async () => {
  const spare = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Spare', host: '10.0.0.30', kind: 'receipt' }))
  const sbox = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Spare tickets', kind: 'printer', settings: { printer_id: spare.id } }))
  await ok(owner.patch(`/api/pos/devices/${till.id}`, { settings: { mode: 'counter', receipt_printer_id: spare.id } }))
  await ok(owner.delete(`/api/pos/printers/${spare.id}`))
  const [s] = await sql`SELECT settings FROM kds_stations WHERE id = ${sbox.id}`
  assert.equal(s.settings.printer_id, undefined)
  const [d] = await sql`SELECT settings FROM pos_devices WHERE id = ${till.id}`
  assert.equal(d.settings.receipt_printer_id, undefined)
  assert.equal(d.settings.mode, 'counter')
})

test('a printer box\'s own ticket design: only the company\'s kitchen designs; slips from a till\'s send; Print again on one slip; gone, the venue\'s', async () => {
  const b = as(B.owner, ids.b)
  const body = designId => ({ name: 'Grill tickets', kind: 'printer', settings: { printer_id: net.id, design_id: designId } })
  // Refused: a receipt design, another company's kitchen design, an id that is nothing.
  const receiptDesign = await ok(owner.post('/api/pos/print-designs', { kind: 'receipt', name: 'Zqa Till receipt' }))
  const theirs = await ok(b.post('/api/pos/print-designs', { kind: 'kitchen', name: 'Wvb Kitchen' }))
  let r = await owner.patch(`/api/pos/kds-stations/${box.id}`, body(receiptDesign.id))
  assert.equal(r.status, 422)
  assert.match(r.json.error, /kitchen ticket design/)
  r = await owner.patch(`/api/pos/kds-stations/${box.id}`, body(theirs.id))
  assert.equal(r.status, 422, 'another company\'s design')
  assert.match(r.json.error, /not found/)
  assert.equal((await owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Theirs', kind: 'printer', settings: { design_id: theirs.id } })).status, 422)
  assert.equal((await owner.patch(`/api/pos/kds-stations/${box.id}`, body(crypto.randomUUID()))).status, 422)
  assert.equal((await b.patch(`/api/pos/kds-stations/${box.id}`, body(theirs.id))).status, 404, 'nor may they change this box')

  // A kitchen design printing a slip for each one, with this venue's own words.
  const slips = await ok(owner.post('/api/pos/print-designs', { kind: 'kitchen', name: 'Zqa Grill slips', layout: { print_as: 'each', blocks: [
    { id: 'st', type: 'station', opts: {} }, { id: 'tt', type: 'title', opts: {} }, { id: 'tx', type: 'text', opts: { text: 'Every venue' } }, { id: 'it', type: 'items', opts: {} },
  ] } }))
  assert.equal(slips.layout.print_as, 'each')
  await ok(owner.put(`/api/pos/print-designs/${slips.id}/variations/${V}`, { texts: { tx: { text: 'Zqa Ware slip' } } }))
  const saved = await ok(owner.patch(`/api/pos/kds-stations/${box.id}`, body(slips.id)))
  assert.equal(saved.settings.design_id, slips.id)
  // The sequencer's kitchen config (the venue hub decides with the same) carries the box's layout with the venue's words.
  const kcfg = await withTenant(ids.a, tx => loadKitchenConfig(tx, ids.a, V))
  assert.equal(kcfg.stations[box.id].ticket_layout.print_as, 'each')
  assert.equal(kcfg.stations[box.id].ticket_layout.blocks.find(x => x.id === 'tx').opts.text, 'Zqa Ware slip')
  assert.equal(kcfg.stations[plugBox.id].ticket_layout, undefined, 'the bar box prints the venue\'s design')
  const used = await ok(owner.get('/api/pos/print-designs/' + slips.id))
  assert.deepEqual(used.used_at, [{ venue_id: V, use: 'station', station_id: box.id, station_name: 'Grill tickets' }])
  const list = await ok(owner.get('/api/pos/print-designs?venue_id=' + V))
  assert.deepEqual(list.used_at[slips.id], used.used_at)
  assert.ok('kitchen' in list.resolved, 'what the venue prints each use in')

  // A till sends 2 x one dish and 1 x another: three slips at the grill printer.
  const [staff] = await sql`SELECT id FROM cash_staff WHERE tenant_id = ${ids.a} AND venue_id = ${V} AND is_active ORDER BY created_at LIMIT 1`
  const role = await ok(owner.post('/api/pos/roles', { name: 'Zqa Slips server', permissions: {} }))
  await ok(owner.put(`/api/pos/venues/${V}/staff/${staff.id}/pos`, { pos_role_id: role.id, pin: '7391' }))
  const ev = (type, payload, extra = {}) => ({ id: ulid(), type, payload, client_at: new Date().toISOString(), staff_id: staff.id, ...extra })
  const line = (d, qty) => ({ id: ulid(), item_id: d.id, section_id: d.section_id, name: d.name, qty, unit_price: 1000, modifiers: [], vat_rate: 20 })
  const check = ulid()
  const two = line(dish, 2)
  const one = line(dish2, 1)
  const sent = await device(till, 'POST', '/pos-api/events', { events: [
    ev('check.opened', { mode: 'tab', tab_name: 'Zqa Slips', number: 903 }, { check_id: check }),
    ev('line.added', { line: two }, { check_id: check }),
    ev('line.added', { line: one }, { check_id: check }),
    ev('lines.sent', { send_id: ulid(), line_ids: [two.id, one.id], held_course_ids: [] }, { check_id: check }),
  ] })
  assert.equal(sent.status, 200, sent.body)
  assert.ok(sent.json.results.every(x => x.ok), JSON.stringify(sent.json.results))
  const jobs = await sql`
    SELECT id, title, kind, status, ops, station_id FROM pos_print_jobs
     WHERE tenant_id = ${ids.a} AND venue_id = ${V} AND check_id = ${check} AND printer_id = ${net.id} ORDER BY title`
  assert.equal(jobs.length, 3, 'a slip for each one: 2 + 1')
  const where = jobs[0].title.split(' · ')[0]
  assert.deepEqual(jobs.map(j => j.title), [1, 2, 3].map(n => where + ' · slip ' + n + ' of 3'))
  assert.ok(jobs.every(j => j.kind === 'kitchen' && j.station_id === box.id))
  const texts = jobs.map(j => toText(j.ops))
  assert.ok(texts.every(t => /G R I L L {3}T I C K E T S|GRILL TICKETS/.test(t) && /Zqa Ware slip/.test(t)), 'the box\'s design with the venue\'s words on every slip')
  assert.deepEqual(texts.map(t => (t.match(/SLIP \d OF 3/) || [])[0]), ['SLIP 1 OF 3', 'SLIP 2 OF 3', 'SLIP 3 OF 3'])
  assert.equal(texts.filter(t => t.includes('1 x ' + dish.name)).length, 2, 'two slips of 1 x the first dish')
  assert.equal(texts.filter(t => t.includes('1 x ' + dish2.name)).length, 1)
  assert.ok(texts.every(t => !/2 x /.test(t)))

  // Saved in slip order, so a printer collects slip 1 first.
  const inOrder = await sql`SELECT id FROM pos_print_jobs WHERE id = ANY(${jobs.map(j => j.id)}) ORDER BY created_at`
  assert.deepEqual(inOrder.map(j => j.id), jobs.map(j => j.id))
  // The hub collects them, in that order; slip 2 doesn't print; Print again queues that slip only.
  const got = await device(hub, 'POST', '/pos-api/print-jobs/claim', { limit: 20 })
  assert.deepEqual(got.json.map(x => x.id).filter(id => jobs.some(j => j.id === id)), jobs.map(j => j.id))
  for (const [i, j] of jobs.entries()) {
    const status = i === 1 ? { status: 'failed', error: 'Out of paper' } : { status: 'printed' }
    assert.equal((await device(hub, 'POST', `/pos-api/print-jobs/${j.id}/status`, status)).status, 200)
  }
  const tickets = (await ok(owner.get(`/api/pos/venues/${V}/print-jobs`))).filter(j => jobs.some(x => x.id === j.id))
  assert.deepEqual(tickets.map(j => [j.title, j.status]).sort(), [[where + ' · slip 1 of 3', 'printed'], [where + ' · slip 2 of 3', 'failed'], [where + ' · slip 3 of 3', 'printed']])
  assert.equal((await ok(owner.post(`/api/pos/print-jobs/${jobs[1].id}/again`, {}))).status, 'queued')
  assert.equal((await owner.post(`/api/pos/print-jobs/${jobs[0].id}/again`, {})).status, 422, 'a slip that printed isn\'t queued again')
  const statuses = await sql`SELECT id, status FROM pos_print_jobs WHERE id = ANY(${jobs.map(j => j.id)}) ORDER BY title`
  assert.deepEqual(statuses.map(j => j.status), ['printed', 'queued', 'printed'])
  assert.deepEqual((await device(hub, 'POST', '/pos-api/print-jobs/claim', {})).json.map(j => j.id).filter(id => jobs.some(x => x.id === id)), [jobs[1].id])

  // The design deleted: the box goes back to the venue's kitchen design.
  await ok(owner.delete('/api/pos/print-designs/' + slips.id))
  const [st] = await sql`SELECT settings FROM kds_stations WHERE id = ${box.id}`
  assert.equal(st.settings.design_id, undefined)
  assert.equal(st.settings.printer_id, net.id)
  assert.equal((await withTenant(ids.a, tx => loadKitchenConfig(tx, ids.a, V))).stations[box.id].ticket_layout, undefined)
  // An id that isn't one of the company's kitchen designs, left on the row: ignored when loaded.
  for (const other of [theirs.id, receiptDesign.id]) {
    await sql`UPDATE kds_stations SET settings = settings || jsonb_build_object('design_id', ${other}::text) WHERE id = ${box.id}`
    const k = await withTenant(ids.a, tx => loadKitchenConfig(tx, ids.a, V))
    assert.equal(k.stations[box.id].ticket_layout, undefined)
    assert.equal(k.stations[box.id].settings.design_id, null)
  }
  await sql`UPDATE kds_stations SET settings = settings - 'design_id' WHERE id = ${box.id}`
})
