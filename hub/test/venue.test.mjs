// Hub first (docs/POS.md section 11): the hub's copy of its venue
// (src/venue.js) and the venue network it serves (src/lan.js), against a
// stand-in cloud that runs the real sequencer over memory and answers
// /pos-api/hub/context, /hub/sync and /hub/events like the API. Devices are
// plain HTTP calls with their LAN keys. Checked:
//   - only devices with a key the cloud gave; CORS and Private Network Access
//   - a till's events decided at once, other devices see them, they go up in
//     order and the copy follows the cloud
//   - tickets: the hub's own printer at once, a till's own printer collected
//     by that till from the hub
//   - the internet down: the venue keeps trading, everything goes up later
//   - a restart: events a device was told it had survive (venue.log)
//   - hub first switched off: devices are sent to the cloud
//   - order ready boards read their numbers from the hub
//   - moving the computer to another venue (src/link.js unlink): what waits
//     goes up first, the cloud hears, the venue's files go; refused while sales
//     wait and the cloud doesn't answer; another hub's log lines never replayed
//   - the kitchen flow switched on a kitchen screen with the internet down
//     (kitchen.flow_switched): at once on the hub, up when the line is back;
//     a switch in the cloud makes the hub load its set-up again at once; the
//     hub's own switch coming back stays in use while set-up loads fail
//   - gift vouchers (H1): a sale, a payment, an item voucher on dishes and a
//     sale refund each go through the cloud; with the internet down or
//     events waiting to go up they are refused in gift voucher words, never
//     kept as the hub's own refusal, so the same event goes through later
// Run: cd hub && npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { startVenue } from '../src/venue.js'
import { startLan } from '../src/lan.js'
import { cloudClient } from '../src/cloud.js'
import { unlink, linkInfo, writeLink, VENUE_FILES } from '../src/link.js'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createSequencer } from '../../shared/pos/sequencer.js'
import { flowInUse } from '../../shared/pos/kitchen.js'
import { ulid } from '../../shared/pos/ids.js'

const uuid = () => crypto.randomUUID()
const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex')
const VENUE = uuid()
const HUB = uuid()
const T1 = uuid(), T2 = uuid(), KDS = uuid()
const SCREEN = uuid()
const ANNA = uuid()
const P1 = uuid(), P2 = uuid()
const KEYS = { [T1]: 'k'.repeat(43), [T2]: 'm'.repeat(43), [KDS]: 'n'.repeat(43), [SCREEN]: 'p'.repeat(43) }

const context = {
  staffById: { [ANNA]: { id: ANNA, name: 'Anna', permissions: { close_day: true, open_drawer: true } } },
  print: {
    venue: { name: 'Ware' }, settings: {}, tables: {}, staff: { [ANNA]: { name: 'Anna' } }, courses: {}, order_types: {},
    printers: {
      [P1]: { id: P1, name: 'Front printer', kind: 'receipt', connection: 'hub', device_id: null, columns: 42 },
      [P2]: { id: P2, name: 'Bar printer', kind: 'receipt', connection: 'device', device_id: T2, columns: 42 },
    },
    devices: { [T1]: { receipt_printer_id: P1, kiosk: false }, [T2]: { receipt_printer_id: P2, kiosk: false } },
    layouts: {}, timezone: 'Europe/London',
  },
  settings: { day_starts_at: '04:00' }, timezone: 'Europe/London',
  devices: { [T1]: { short_code: 'T1', kind: 'terminal' }, [T2]: { short_code: 'T2', kind: 'terminal' }, [KDS]: { short_code: 'K1', kind: 'kds' } },
}

/** The cloud: a sequencer over memory, served like the API's hub routes. ctx: its sequencer context. */
async function standInCloud({ ctx = context } = {}) {
  const s = {
    events: [], byId: new Map(), rejections: new Map(), checks: new Map(), checkSeq: new Map(), orders: new Map(), orderSeq: new Map(),
    state: { last_seq: 0, numbers: {}, day: null, flow: null }, down: false, hubFirst: true, uploads: [], calls: [],
    removed: false, disconnected: false, ctx, contextFails: 0, uploadsFail: false,
    // Events on these checks are answered with nothing (still waiting at the
    // hub, as when another till's change comes mid-round); and the event whose
    // upload makes the cloud's sync fail for a moment just after (an API
    // restarting between taking it and the hub following it).
    holdUploadsOf: new Set(), syncDownAfter: null, syncDownUntil: 0,
    // Gift voucher reservations (voucherSvc.loadForEvent() in the API): holds
    // and sales by id, and the vouchers a sale refund names by voucher id.
    voucherRows: new Map(), voucherUses: [],
  }
  let queue = Promise.resolve()
  const store = {
    run: (_v, fn) => (queue = queue.then(fn, fn)),
    findEvent: id => s.byId.get(id) || null,
    findRejection: id => s.rejections.get(id) || null,
    context: () => s.ctx,
    venueState: () => ({ ...s.state }),
    openDay: ({ business_date }) => { const d = { id: uuid(), business_date }; s.state.day = d; return d },
    loadChecks: ids => Object.fromEntries(ids.filter(id => s.checks.has(id)).map(id => [id, structuredClone(s.checks.get(id))])),
    openCheckCount: () => [...s.checks.values()].filter(c => c.status === 'open').length,
    saveEvent: e => { s.events.push(e); s.byId.set(e.id, e) },
    saveChecks: (changed, e) => { for (const [id, c] of Object.entries(changed)) { s.checks.set(id, structuredClone(c)); s.checkSeq.set(id, e.seq) } },
    saveJobs: () => {},
    saveRejection: (e, error, code) => { s.rejections.set(e.id, { error, code }) },
    saveVenueState: v => { s.state.last_seq = v.last_seq; if (v.numbers) s.state.numbers = v.numbers; if (v.flow) s.state.flow = v.flow },
    closeDay: () => { s.state.day = null },
    loadKitchenOrders: ids => Object.fromEntries(ids.filter(id => s.orders.has(id)).map(id => [id, structuredClone(s.orders.get(id))])),
    saveKitchenOrders: (changed, e) => { for (const [id, o] of Object.entries(changed)) { s.orders.set(id, structuredClone(o)); s.orderSeq.set(id, e.seq) } },
    saveKitchenLog: () => {},
    loadVoucher: need => need.kind === 'sale_refund'
      ? { vouchers: need.voucher_ids.map(id => s.voucherRows.get(id)).filter(Boolean) }
      : s.voucherRows.get(need.id) || null,
    useVoucher: (need, e) => { s.voucherUses.push([need.kind, e.id]) },
  }
  const seq = createSequencer(store)
  const devices = [[T1, 'terminal', 'Front till'], [T2, 'terminal', 'Bar till'], [KDS, 'kds', 'Kitchen']]
  const ctxBody = () => {
    const body = {
      venue_id: VENUE, hub_id: HUB, hub_first: s.hubFirst, primary: true, context: s.ctx,
      devices: devices.map(([id, kind, name]) => ({ id, kind, name, short_code: s.ctx.devices[id].short_code, key_hash: sha256(KEYS[id]) })),
      screens: [{ id: SCREEN, name: 'Collection board', key_hash: sha256(KEYS[SCREEN]) }],
      board_clear_mins: 120,
    }
    return { ...body, version: sha256(JSON.stringify(body)).slice(0, 16) }
  }
  const server = http.createServer((req, res) => {
    if (s.down) return req.socket.destroy()
    let text = ''
    req.on('data', c => { text += c })
    req.on('end', async () => {
      const send = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)) }
      if (s.removed || req.headers.authorization !== 'Device ' + HUB + '.hubsecret') return send(401, { error: 'Not linked' })
      const url = new URL(req.url, 'http://cloud')
      s.calls.push(req.method + ' ' + url.pathname)
      if (url.pathname === '/pos-api/me') {
        return send(200, { device_id: HUB, name: 'Venue hub', kind: 'hub', venue_id: VENUE, venue_name: 'Ware', tenant_name: 'WingVibes' })
      }
      if (url.pathname === '/pos-api/disconnect' && req.method === 'POST') {
        s.disconnected = true
        return send(200, { ok: true })
      }
      if (url.pathname === '/pos-api/hub/context') {
        // A set-up load that fails (the cloud busy), as many times as asked.
        if (s.contextFails > 0) { s.contextFails--; return send(503, { error: 'Busy' }) }
        const b = ctxBody()
        return send(200, url.searchParams.get('version') === b.version ? { unchanged: true, version: b.version } : b)
      }
      if (url.pathname === '/pos-api/hub/sync') {
        if (Date.now() < s.syncDownUntil) return send(502, { error: 'Bad gateway' })
        const since = Number(url.searchParams.get('since')) || 0
        const reset = !since || since > s.state.last_seq
        return send(200, {
          reset, seq: s.state.last_seq,
          events: reset ? [] : s.events.filter(e => e.seq > since).map(e => ({ id: e.id, seq: e.seq })),
          event_ids: reset ? s.events.map(e => e.id) : undefined,
          checks: [...s.checks.values()].filter(c => reset || s.checkSeq.get(c.id) > since),
          kitchen: [...s.orders.values()].filter(o => reset || s.orderSeq.get(o.id) > since).map(o => ({ state: o, updated_at: new Date().toISOString() })),
          day: s.state.day, numbers: s.state.numbers, turns: {}, presence: [],
          flow: { id: flowInUse(s.ctx.kitchen, s.state.flow)?.id || null, switched_at: s.state.flow?.switched_at || null, switched_by: s.state.flow?.switched_by || null },
        })
      }
      if (url.pathname === '/pos-api/hub/events' && req.method === 'POST') {
        // Uploads failing while the rest answers (the cloud busy on a busy night).
        if (s.uploadsFail) return send(503, { error: 'Busy' })
        const body = JSON.parse(text)
        s.uploads.push(body)
        const results = []
        for (const e of body.events || []) {
          if (s.holdUploadsOf.has(e.check_id)) continue
          const { hub_printed, hub_at, hub_jobs, ...raw } = e
          const r = await seq.submit(raw, { now: new Date(hub_at || Date.now()) })
          results.push({ id: e.id, ok: r.ok, seq: r.seq, duplicate: !!r.duplicate, error: r.error, code: r.code })
          if (e.id === s.syncDownAfter) s.syncDownUntil = Date.now() + 400
        }
        for (const x of body.rejections || []) s.rejections.set(x.event.id, { error: x.error, code: x.code, from: 'hub' })
        return send(200, { results })
      }
      send(404, { error: 'Not found' })
    })
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return {
    s, seq, server, devices, api: 'http://127.0.0.1:' + server.address().port,
    /** A till straight to the cloud (4G). */
    direct: e => seq.submit(structuredClone(e), { now: new Date() }),
  }
}

async function call(port, method, url, { key, id = T1, body, headers = {} } = {}) {
  const res = await fetch('http://127.0.0.1:' + port + url, {
    method,
    headers: { ...(key !== null ? { authorization: 'Lan ' + id + '.' + (key ?? KEYS[id]) } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = await res.json() } catch { json = null }
  return { status: res.status, json, headers: res.headers }
}

const ev = (device, type, payload, check_id = null) => ({ id: ulid(), venue_id: VENUE, device_id: device, staff_id: ANNA, check_id, type, payload, client_at: new Date().toISOString() })
const line = (name, price) => ({ id: ulid(), item_id: uuid(), section_id: null, name, qty: 1, unit_price: price, modifiers: [], vat_rate: 20 })
const until = async (fn, ms = 4000) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v || Date.now() > end) return v
    await new Promise(r => setTimeout(r, 40))
  }
}

async function hubOn(cloud, dir, { printed = [], contextMs = 200 } = {}) {
  let venue = null
  venue = startVenue({
    cloud: cloudClient({ api: cloud.api, deviceId: HUB, secret: 'hubsecret' }), hubId: HUB, dir,
    idleMs: 120, busyMs: 60, contextMs, snapshotMs: 150,
    onJobs: jobs => {
      for (const j of jobs) {
        const p = venue.printerOf(j.printer_id)
        if (p?.connection === 'device' && p.device_id !== HUB) venue.queueForDevice(j, p.device_id)
        else printed.push(j)
      }
    },
  })
  await venue.started
  const lan = await startLan({ venue, port: 0, host: '127.0.0.1' })
  return { venue, lan, port: lan.port, printed, async stop() { await venue.stop(); await lan.close() } }
}

test('only devices with a key the cloud gave; browsers on the device addresses may call it', async () => {
  const cloud = await standInCloud()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  const hub = await hubOn(cloud, dir)
  try {
    assert.equal((await call(hub.port, 'GET', '/lan/ping', { key: null })).status, 401)
    assert.equal((await call(hub.port, 'GET', '/lan/ping', { key: 'x'.repeat(43) })).status, 401)
    assert.equal((await call(hub.port, 'GET', '/lan/ping', { id: T2, key: KEYS[T1] })).status, 401, 'another device\'s key')
    const ping = await call(hub.port, 'GET', '/lan/ping')
    assert.equal(ping.status, 200)
    assert.equal(ping.json.on, true)
    assert.equal(ping.json.hub_id, HUB)
    assert.equal(ping.headers.get('access-control-allow-origin'), '*')
    const pre = await fetch('http://127.0.0.1:' + hub.port + '/pos-api/events', {
      method: 'OPTIONS',
      headers: { origin: 'https://pos.example.test', 'access-control-request-method': 'POST', 'access-control-request-private-network': 'true', 'access-control-request-headers': 'authorization, content-type' },
    })
    assert.equal(pre.status, 204)
    assert.equal(pre.headers.get('access-control-allow-private-network'), 'true')
    assert.match(pre.headers.get('access-control-allow-headers'), /authorization/)
    // A menu screen's key opens its numbers only.
    assert.equal((await call(hub.port, 'GET', '/pos-api/sync', { id: SCREEN })).status, 404)
    assert.equal((await call(hub.port, 'GET', '/screen-api/orders', { id: SCREEN })).status, 200)
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('a device linked after the hub loaded the set-up: its first call loads the set-up again, then it is known', async () => {
  const cloud = await standInCloud()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  const hub = await hubOn(cloud, dir, { contextMs: 600_000 })
  try {
    const T3 = uuid()
    KEYS[T3] = 'q'.repeat(43)
    context.devices[T3] = { short_code: 'T3', kind: 'terminal' }
    cloud.devices.push([T3, 'terminal', 'New till'])
    assert.equal((await call(hub.port, 'GET', '/lan/ping', { id: T3 })).status, 401, 'not known yet')
    const known = await until(async () => (await call(hub.port, 'GET', '/lan/ping', { id: T3 })).status === 200, 3000)
    assert.ok(known, 'known a moment later, without waiting for the half-minute reload')
    // A wrong key doesn't make it load the set-up again and again.
    const before = cloud.s.calls.filter(c => c.endsWith('/hub/context')).length
    for (let i = 0; i < 5; i++) await call(hub.port, 'GET', '/lan/ping', { key: 'z'.repeat(43) })
    await new Promise(r => setTimeout(r, 200))
    assert.ok(cloud.s.calls.filter(c => c.endsWith('/hub/context')).length <= before + 1, 'at most once every 10 s')
  } finally {
    await hub.stop()
    cloud.server.close()
    delete context.devices[Object.keys(context.devices).find(k => context.devices[k].short_code === 'T3')]
  }
})

test('a till\'s events: decided at once, seen by the others, sent up in order; tickets printed here or collected by their till', async () => {
  const cloud = await standInCloud()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  const hub = await hubOn(cloud, dir)
  try {
    const c1 = ulid()
    const l1 = line('Pad Thai', 1250)
    const r = await call(hub.port, 'POST', '/pos-api/events', { body: { events: [
      ev(T1, 'check.opened', { mode: 'counter', number: 1, order_no: 100 }, c1),
      ev(T1, 'line.added', { line: l1 }, c1),
      ev(T1, 'payment.added', { payment: { id: ulid(), tender: 'cash', amount: 1250, tendered: 2000 } }, c1),
      ev(T1, 'bill.printed', { printer_id: P2 }, c1),
    ] } })
    assert.equal(r.status, 200)
    assert.ok(r.json.results.every(x => x.ok), JSON.stringify(r.json.results))
    assert.equal(r.json.source, 'hub:' + HUB)
    assert.equal(r.json.results[0].assigned.number_code, 'T1')
    // The bar till sees it straight away.
    const t2 = await call(hub.port, 'GET', '/pos-api/sync?since=0', { id: T2 })
    assert.equal(t2.json.source, 'hub:' + HUB)
    assert.equal(t2.json.checks.find(c => c.id === c1).lines.length, 1)
    // The cash drawer on the hub's printer, at once; the bill for the bar till's own printer waits for it.
    assert.deepEqual(hub.printed.map(j => j.kind), ['drawer'])
    assert.equal((await call(hub.port, 'POST', '/pos-api/print-jobs/claim', { body: {} })).json.length, 0, 'not the front till\'s')
    const jobs = (await call(hub.port, 'POST', '/pos-api/print-jobs/claim', { id: T2, body: {} })).json
    assert.equal(jobs.length, 1)
    assert.equal(jobs[0].printer_id, P2)
    assert.match(jobs[0].id, /^hub-/)
    assert.equal((await call(hub.port, 'POST', `/pos-api/print-jobs/${jobs[0].id}/status`, { id: T2, body: { status: 'printed' } })).json.status, 'printed')
    assert.equal((await call(hub.port, 'POST', '/pos-api/print-jobs/claim', { id: T2, body: {} })).json.length, 0)

    // Up to the cloud in the till's order, marked printed by the hub.
    await until(() => cloud.s.events.length === 4)
    assert.deepEqual(cloud.s.events.map(e => e.type), ['check.opened', 'line.added', 'payment.added', 'bill.printed'])
    const sent = cloud.s.uploads.flatMap(u => u.events)
    assert.ok(sent.every(e => e.device_id === T1 && e.hub_at))
    assert.equal(sent.find(e => e.type === 'payment.added').hub_printed, true)
    await until(() => hub.venue.status().pending === 0)
    assert.equal(hub.venue.status().pending, 0, 'the copy follows the cloud back')

    // A till straight to the cloud: the copy has it within a round.
    const c2 = ulid()
    assert.ok((await cloud.direct(ev(T2, 'check.opened', { mode: 'counter', number: 1, order_no: 500 }, c2))).ok)
    const seen = await until(async () => (await call(hub.port, 'GET', '/pos-api/sync?since=0')).json.checks.some(c => c.id === c2))
    assert.ok(seen)
    // Its cursor: changes since, from the hub's own counter.
    const before = (await call(hub.port, 'GET', '/pos-api/sync?since=0&source=' + encodeURIComponent('hub:' + HUB))).json
    const l2 = line('Spring rolls', 450)
    await call(hub.port, 'POST', '/pos-api/events', { body: { events: [ev(T1, 'line.added', { line: l2 }, c2)] } })
    const after = (await call(hub.port, 'GET', `/pos-api/sync?since=${before.seq}&source=${encodeURIComponent('hub:' + HUB)}`)).json
    assert.equal(after.reset, false)
    assert.deepEqual(after.checks.map(c => c.id), [c2])
    // A cursor from the cloud starts again.
    assert.equal((await call(hub.port, 'GET', `/pos-api/sync?since=${before.seq}&source=cloud`)).json.reset, true)
    // The day's figures and the closed checks, from the hub.
    const x = (await call(hub.port, 'GET', '/pos-api/reports/day')).json
    assert.ok(x.day)
    const closed = (await call(hub.port, 'GET', '/pos-api/checks?status=open')).json
    assert.ok(closed.some(c => c.id === c2 && c.total === 450))
    assert.equal((await call(hub.port, 'GET', '/pos-api/checks/' + c1)).json.id, c1)
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('the internet down: the venue keeps trading on the hub; when it is back everything goes up; a restart loses nothing', async () => {
  const cloud = await standInCloud()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  let hub = await hubOn(cloud, dir)
  cloud.s.down = true
  const c1 = ulid()
  try {
    const r = await call(hub.port, 'POST', '/pos-api/events', { body: { events: [
      ev(T1, 'check.opened', { mode: 'counter', number: 1, order_no: 100 }, c1),
      ev(T1, 'line.added', { line: line('Green curry', 1100) }, c1),
    ] } })
    assert.ok(r.json.results.every(x => x.ok), 'answered with the internet down')
    await until(() => hub.venue.status().cloud_ok === false)
    assert.equal(hub.venue.status().cloud_ok, false)
    assert.equal(hub.venue.status().to_send, 2)
    // A card machine payment needs the internet: refused, said why.
    const card = await call(hub.port, 'POST', '/pos-api/events', { body: { events: [
      ev(T1, 'payment.added', { payment: { id: ulid(), tender: 'card_integrated', amount: 1100, card_payment_id: uuid() } }, c1),
    ] } })
    assert.equal(card.json.results[0].ok, false)
    assert.equal(card.json.results[0].code, 'card')
    // The hub stops (power cut) right after a till was told yes.
    const c2 = ulid()
    assert.ok((await call(hub.port, 'POST', '/pos-api/events', { body: { events: [ev(T2, 'check.opened', { mode: 'counter', number: 1, order_no: 500 }, c2)] } })).json.results[0].ok)
    hub.venue.halt()   // the power goes: no snapshot after that event
    await hub.lan.close()
    hub = await hubOn(cloud, dir)
    const back = (await call(hub.port, 'GET', '/pos-api/sync?since=0', { id: T2 })).json
    assert.ok(back.checks.some(c => c.id === c2), 'the restart kept what the till was told')
    assert.equal(hub.venue.status().to_send, 3)
    // The line comes back: everything goes up in order.
    cloud.s.down = false
    await until(() => cloud.s.events.length === 3)
    assert.deepEqual(cloud.s.events.map(e => e.check_id), [c1, c1, c2])
    await until(() => hub.venue.status().pending === 0)
    assert.equal(hub.venue.status().cloud_ok, true)
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('hub first off: devices are sent to the cloud; boards read their numbers from the hub', async () => {
  const cloud = await standInCloud()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  const hub = await hubOn(cloud, dir)
  try {
    const board = await call(hub.port, 'GET', '/screen-api/orders', { id: SCREEN })
    assert.deepEqual(Object.keys(board.json.orders), ['preparing', 'ready', 'boards'])
    cloud.s.hubFirst = false
    await until(() => !hub.venue.taking())
    const off = await call(hub.port, 'POST', '/pos-api/events', { body: { events: [ev(T1, 'check.opened', { mode: 'counter', number: 1 }, ulid())] } })
    assert.equal(off.status, 409)
    assert.equal(off.json.code, 'hub_off')
    const ping = await call(hub.port, 'GET', '/lan/ping')
    assert.equal(ping.status, 200)
    assert.equal(ping.json.on, false)
    assert.equal(cloud.s.events.length, 0)
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('restarted with the internet down and no set-up saved: the log waits for the set-up, nothing is lost', async () => {
  const cloud = await standInCloud()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  let hub = await hubOn(cloud, dir)
  try {
    cloud.s.down = true
    const c1 = ulid()
    assert.ok((await call(hub.port, 'POST', '/pos-api/events', { body: { events: [ev(T1, 'check.opened', { mode: 'counter', number: 7, order_no: 107 }, c1)] } })).json.results[0].ok)
    hub.venue.halt()
    await hub.lan.close()
    fs.rmSync(path.join(dir, 'venue.json'))   // the set-up gone
    hub = await hubOn(cloud, dir)
    assert.equal(hub.venue.taking(), false, 'nothing to decide with yet')
    assert.ok(fs.readFileSync(path.join(dir, 'venue.log'), 'utf8').includes(c1), 'the log is kept')
    await hub.venue.writeSnapshot()
    assert.ok(fs.readFileSync(path.join(dir, 'venue.log'), 'utf8').includes(c1), 'still kept after a snapshot')
    cloud.s.down = false
    await until(() => cloud.s.events.some(e => e.check_id === c1))
    assert.ok(cloud.s.events.some(e => e.check_id === c1), 'decided again with the set-up and sent up')
    assert.equal(hub.venue.taking(), true)
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

// ── Moving the computer to another venue or restaurant group (src/link.js) ──

const HUB_JS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'hub.js')

/** A hub's folder as the installer leaves it: hub.json beside the venue's files. */
function linkedDir(cloud) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-link-'))
  writeLink(path.join(dir, 'hub.json'), { api: cloud.api, device_id: HUB, secret: 'hubsecret', name: 'Venue hub', venue_name: 'Ware (old name)', tenant_name: null })
  fs.writeFileSync(path.join(dir, 'printers.json'), '{"printers":[]}')
  fs.writeFileSync(path.join(dir, 'state.json'), '{"phase":"running"}')
  return dir
}
const left = dir => VENUE_FILES.concat('hub.json').filter(f => fs.existsSync(path.join(dir, f)))

test('moving to another venue: refused while sales wait and the cloud doesn\'t answer; then they go up first, the cloud hears, the files go', async () => {
  const cloud = await standInCloud()
  const dir = linkedDir(cloud)
  const configPath = path.join(dir, 'hub.json')
  const hub = await hubOn(cloud, dir)
  const c1 = ulid()
  try {
    cloud.s.down = true
    const r = await call(hub.port, 'POST', '/pos-api/events', { body: { events: [
      ev(T1, 'check.opened', { mode: 'counter', number: 1, order_no: 100 }, c1),
      ev(T1, 'line.added', { line: line('Wings', 900) }, c1),
    ] } })
    assert.ok(r.json.results.every(x => x.ok))
    hub.venue.halt()   // the installer stops the hub (no goodbye)
    await hub.lan.close()

    const offline = await linkInfo({ configPath, api: cloud.api })
    assert.equal(offline.status, 'offline')
    assert.equal(offline.venue_name, 'Ware (old name)', 'the names saved when it was linked')
    const refused = await unlink({ configPath })
    assert.equal(refused.ok, false)
    assert.equal(refused.unsent, 2, 'two events the cloud never had')
    assert.ok(refused.error, 'says why')
    assert.deepEqual(left(dir).filter(f => f !== 'venue.log').sort(), ['hub.json', 'printers.json', 'state.json', 'venue.json'].sort(), 'nothing deleted')
    assert.equal(cloud.s.disconnected, false)

    cloud.s.down = false
    const info = await linkInfo({ configPath, api: cloud.api })
    assert.deepEqual([info.linked, info.same_api, info.status, info.tenant_name, info.venue_name], [true, true, 'linked', 'WingVibes', 'Ware'])
    assert.equal((await linkInfo({ configPath, api: 'https://elsewhere.test' })).status, 'other_api')

    const done = await unlink({ configPath })
    assert.equal(done.ok, true)
    assert.equal(done.unsent, 0)
    assert.equal(done.disconnected, true)
    assert.deepEqual(cloud.s.events.map(e => e.check_id), [c1, c1], 'the sales went up before it left')
    assert.ok(cloud.s.calls.indexOf('POST /pos-api/disconnect') > cloud.s.calls.lastIndexOf('POST /pos-api/hub/events'), 'it left after sending them')
    assert.deepEqual(left(dir), [], 'every file of that venue is gone')
    assert.deepEqual(await linkInfo({ configPath, api: cloud.api }), { linked: false })
  } finally {
    cloud.server.close()
  }
})

test('moving anyway: --force loses what waits; a hub removed in Store tech just forgets; the command line', async () => {
  const cloud = await standInCloud()
  try {
    // Forced with the cloud down: done, the count lost said, the cloud not told.
    const dir = linkedDir(cloud)
    const hub = await hubOn(cloud, dir)
    cloud.s.down = true
    assert.ok((await call(hub.port, 'POST', '/pos-api/events', { body: { events: [ev(T1, 'check.opened', { mode: 'counter', number: 2, order_no: 101 }, ulid())] } })).json.results[0].ok)
    hub.venue.halt()
    await hub.lan.close()
    const forced = await unlink({ configPath: path.join(dir, 'hub.json'), force: true })
    assert.deepEqual([forced.ok, forced.unsent, forced.disconnected], [true, 1, false])
    assert.deepEqual(left(dir), [])

    // Removed in Store tech: the cloud refuses it, so it just forgets.
    cloud.s.down = false
    const dir2 = linkedDir(cloud)
    cloud.s.removed = true
    assert.equal((await linkInfo({ configPath: path.join(dir2, 'hub.json'), api: cloud.api })).status, 'removed')
    const gone = await unlink({ configPath: path.join(dir2, 'hub.json') })
    assert.deepEqual([gone.ok, gone.removed, gone.disconnected], [true, true, false])
    assert.deepEqual(left(dir2), [])
    cloud.s.removed = false

    // The commands the installers run (in another process: this one serves the cloud).
    const dir3 = linkedDir(cloud)
    const run = (...a) => new Promise(resolve => execFile(process.execPath, [HUB_JS, ...a, '--config', path.join(dir3, 'hub.json')], { encoding: 'utf8', timeout: 30000 },
      (err, stdout, stderr) => resolve({ status: err ? (err.code ?? 1) : 0, stdout, stderr })))
    const info = await run('link-info', '--api', cloud.api + '/')
    assert.equal(info.status, 0, info.stderr)
    const parsed = JSON.parse(info.stdout.trim().split('\n').pop())
    assert.deepEqual([parsed.linked, parsed.same_api, parsed.status, parsed.tenant_name], [true, true, 'linked', 'WingVibes'])
    const out = await run('unlink')
    assert.equal(out.status, 0, out.stderr)
    assert.equal(out.stdout.trim().split('\n').length, 1, 'one line of JSON, nothing else')
    assert.equal(JSON.parse(out.stdout).disconnected, true)
    assert.deepEqual(left(dir3), [])
    const none = await run('unlink')
    assert.equal(JSON.parse(none.stdout).linked, false, 'nothing to leave: fine')
  } finally {
    cloud.server.close()
  }
})

test('a venue log left by another hub on this computer is never decided here', async () => {
  const cloud = await standInCloud()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  const theirs = ulid(), oldFormat = ulid()
  fs.writeFileSync(path.join(dir, 'venue.log'), [
    { hub: uuid(), event: ev(T1, 'check.opened', { mode: 'counter', number: 9, order_no: 109 }, theirs), at: new Date().toISOString(), printed: false },
    { event: ev(T1, 'check.opened', { mode: 'counter', number: 8, order_no: 108 }, oldFormat), at: new Date().toISOString(), printed: false },
  ].map(x => JSON.stringify(x)).join('\n') + '\n')
  const hub = await hubOn(cloud, dir)
  try {
    await until(() => hub.venue.taking())
    await hub.venue.round()
    const sync = (await call(hub.port, 'GET', '/pos-api/sync?since=0')).json
    assert.equal(sync.checks.some(c => c.id === theirs || c.id === oldFormat), false, 'neither replayed')
    assert.equal(hub.venue.status().to_send, 0)
    assert.equal(cloud.s.events.length, 0, 'nothing of theirs sent to this hub\'s cloud')
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

// A kitchen of two flows: the grill way and the wok way.
const GRILL = uuid(), WOK = uuid(), FLOW_GRILL = uuid(), FLOW_WOK = uuid()
const kitchenContext = {
  ...context,
  kitchen: {
    enabled: true, courses: {}, tables: {}, staff: {}, order_types: {}, revenue_streams: {}, prep_times: {},
    stations: { [GRILL]: { id: GRILL, name: 'Grill', kind: 'prep', settings: {} }, [WOK]: { id: WOK, name: 'Wok', kind: 'prep', settings: {} } },
    flows: [
      { id: FLOW_GRILL, name: 'Grill way', links: [{ id: uuid(), from: null, to: GRILL, targets: [] }] },
      { id: FLOW_WOK, name: 'Wok way', links: [{ id: uuid(), from: null, to: WOK, targets: [] }] },
    ],
  },
  devices: { ...context.devices, [KDS]: { short_code: 'K1', kind: 'kds', name: 'Kitchen', can_switch_flow: true } },
}
const flowSwitch = (flowId, device = KDS) => ({ id: ulid(), venue_id: VENUE, device_id: device, staff_id: null, type: 'kitchen.flow_switched', payload: { flow_id: flowId }, client_at: new Date().toISOString() })

test('the kitchen flow switched on a kitchen screen with the internet down: at once on the hub, up to the cloud when it is back', async () => {
  const cloud = await standInCloud({ ctx: kitchenContext })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  const hub = await hubOn(cloud, dir)
  try {
    await until(() => hub.venue.taking())
    await hub.venue.round()
    const first = (await call(hub.port, 'GET', '/pos-api/kitchen/sync?since=0', { id: KDS })).json
    assert.equal(first.flow.id, FLOW_GRILL, 'the first, named')
    cloud.s.down = true
    const r = await call(hub.port, 'POST', '/pos-api/events', { id: KDS, body: { events: [flowSwitch(FLOW_WOK)] } })
    assert.equal(r.status, 200)
    assert.ok(r.json.results[0].ok, r.json.results[0].error)
    const ks = (await call(hub.port, 'GET', '/pos-api/kitchen/sync?since=' + first.seq + '&source=' + encodeURIComponent(first.source), { id: KDS })).json
    assert.equal(ks.flow.id, FLOW_WOK, 'every screen on the venue network sees it')
    assert.equal(ks.flow.switched_by, 'Kitchen')
    assert.ok(ks.seq > first.seq, 'the hub\'s counter moved')
    // A till can't switch it.
    const till = await call(hub.port, 'POST', '/pos-api/events', { body: { events: [flowSwitch(FLOW_GRILL, T1)] } })
    assert.equal(till.json.results[0].code, 'permission')
    cloud.s.down = false
    await until(() => cloud.s.state.flow?.id === FLOW_WOK)
    assert.equal(cloud.s.state.flow.id, FLOW_WOK, 'the cloud decided it again')
    assert.equal(cloud.s.state.flow.switched_at, ks.flow.switched_at, 'at the hub\'s time')
    await until(() => hub.venue.status().pending === 0)
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('a switch in the cloud (Store tech): the hub follows it and loads its set-up again at once', async () => {
  const cloud = await standInCloud({ ctx: kitchenContext })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  const hub = await hubOn(cloud, dir, { contextMs: 60000 })
  try {
    await until(() => hub.venue.taking())
    await hub.venue.round()
    const loads = () => cloud.s.calls.filter(c => c.endsWith('/hub/context')).length
    const before = loads()
    // A flow made and put in use in the office before the hub's next set-up.
    const FLOW_NEW = uuid()
    cloud.s.ctx = { ...kitchenContext, kitchen: { ...kitchenContext.kitchen, flows: [...kitchenContext.kitchen.flows, { id: FLOW_NEW, name: 'New way', links: [{ id: uuid(), from: null, to: WOK, targets: [] }] }] } }
    const r = await cloud.direct({ ...flowSwitch(FLOW_NEW, null), payload: { flow_id: FLOW_NEW, by: 'sam@example.com' } })
    assert.ok(r.ok, r.error)
    await hub.venue.round()
    assert.ok(loads() > before, 'the set-up loaded again')
    const ks = (await call(hub.port, 'GET', '/pos-api/kitchen/sync?since=0', { id: KDS })).json
    assert.equal(ks.flow.id, FLOW_NEW)
    assert.equal(ks.flow.switched_by, 'sam@example.com')
    assert.ok(hub.venue.mirror.context.kitchen.flows.some(f => f.id === FLOW_NEW), 'the hub has the new flow\'s links')
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

// Review fixes (29 Nov 2026): the hub's set-up behind the cloud's.
const FRYER = uuid()
/** The kitchen with a flow (and a fryer) the office just made; links: its links. */
const withFlow = (id, name, links = [{ id: uuid(), from: null, to: FRYER, targets: [] }], ctx = kitchenContext) => ({
  ...ctx,
  kitchen: {
    ...ctx.kitchen,
    stations: { ...ctx.kitchen.stations, [FRYER]: { id: FRYER, name: 'Fryer', kind: 'prep', settings: {} } },
    flows: [...ctx.kitchen.flows, { id, name, links }],
  },
})
const sentDish = async (port, orderNo) => {
  const c = ulid()
  const l = line('Pad Thai', 1250)
  const r = await call(port, 'POST', '/pos-api/events', { body: { events: [
    ev(T1, 'check.opened', { mode: 'counter', number: 1, order_no: orderNo }, c),
    ev(T1, 'line.added', { line: l }, c),
    ev(T1, 'lines.sent', { send_id: ulid(), line_ids: [l.id] }, c),
  ] } })
  assert.ok(r.json.results.every(x => x.ok), JSON.stringify(r.json.results))
  // The hub's own decision, as the till heard it.
  return r.json.kitchen.find(o => o.id === c)
}

test('an office switch to a flow made moments ago while the hub can\'t load its set-up: it keeps the flow it followed, never the first, then follows', async () => {
  const cloud = await standInCloud({ ctx: kitchenContext })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  const hub = await hubOn(cloud, dir, { contextMs: 60000 })
  const kitchenFlow = async () => (await call(hub.port, 'GET', '/pos-api/kitchen/sync?since=0', { id: KDS })).json.flow
  try {
    await until(() => hub.venue.taking())
    // Store tech puts the Wok way (not the first) in use; the hub follows.
    assert.ok((await cloud.direct({ ...flowSwitch(FLOW_WOK, null), payload: { flow_id: FLOW_WOK, by: 'anna@example.com' } })).ok)
    assert.ok(await until(async () => (await kitchenFlow()).id === FLOW_WOK))
    // Then makes the Fryer way and puts it in use, while the hub's set-up loads fail.
    const FLOW_NEW = uuid()
    cloud.s.ctx = withFlow(FLOW_NEW, 'Fryer way')
    cloud.s.contextFails = 1000
    assert.ok((await cloud.direct({ ...flowSwitch(FLOW_NEW, null), payload: { flow_id: FLOW_NEW, by: 'sam@example.com' } })).ok)
    const tried = cloud.s.calls.length
    assert.ok(await until(() => cloud.s.calls.slice(tried).filter(c => c.endsWith('/hub/context')).length >= 2), 'it tries the set-up again each round')
    const held = await kitchenFlow()
    assert.equal(held.id, FLOW_WOK, 'the flow it followed, not the Grill way (the first)')
    assert.equal(held.switched_by, 'anna@example.com')
    assert.equal(hub.venue.mirror.flowWaiting?.id, FLOW_NEW)
    assert.match(hub.venue.status().error || '', /^Set-up/, 'the failed set-up load shows in the hub\'s status')
    // A dish a till sends through the hub meanwhile goes the Wok way.
    const o = await sentDish(hub.port, 301)
    assert.deepEqual(Object.keys(o.items[0].route), [WOK])
    // The set-up loads again: the hub follows the Fryer way, and the dish is decided again as the cloud decided it.
    cloud.s.contextFails = 0
    assert.ok(await until(async () => (await kitchenFlow()).id === FLOW_NEW, 3000))
    assert.equal((await kitchenFlow()).switched_by, 'sam@example.com')
    assert.ok(hub.venue.mirror.context.kitchen.flows.some(f => f.id === FLOW_NEW))
    assert.equal(hub.venue.mirror.flowWaiting, null)
    await until(() => hub.venue.status().pending === 0)
    assert.deepEqual(Object.keys(hub.venue.mirror.kitchenOrders().find(x => x.id === o.id).items[0].route), [FRYER])
    assert.equal(hub.venue.status().error, null)
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('a kitchen screen\'s switch to a flow made, or given links, or allowed moments ago: the hub loads its set-up first and takes it', async () => {
  const cloud = await standInCloud({ ctx: kitchenContext })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  const hub = await hubOn(cloud, dir, { contextMs: 60000 })
  const switchTo = async flowId => (await call(hub.port, 'POST', '/pos-api/events', { id: KDS, body: { events: [flowSwitch(flowId)] } })).json.results[0]
  const kitchenFlow = async () => (await call(hub.port, 'GET', '/pos-api/kitchen/sync?since=0', { id: KDS })).json.flow
  try {
    await until(() => hub.venue.taking())
    await hub.venue.round()
    // Made in the office: the screens have it at once (pos.config), the hub at its next set-up.
    const FLOW_NEW = uuid()
    cloud.s.ctx = withFlow(FLOW_NEW, 'Fryer way')
    const made = await switchTo(FLOW_NEW)
    assert.equal(made.ok, true, made.error)
    assert.equal((await kitchenFlow()).id, FLOW_NEW)
    assert.equal((await kitchenFlow()).switched_by, 'Kitchen')
    // A flow the hub has with no links yet; the office draws them.
    const FLOW_LATE = uuid()
    cloud.s.ctx = withFlow(FLOW_LATE, 'Late way', [], cloud.s.ctx)
    assert.equal(await hub.venue.loadContext(), true)
    cloud.s.ctx = { ...cloud.s.ctx, kitchen: { ...cloud.s.ctx.kitchen, flows: cloud.s.ctx.kitchen.flows.map(f => (f.id === FLOW_LATE ? { ...f, links: [{ id: uuid(), from: null, to: GRILL, targets: [] }] } : f)) } }
    const drawn = await switchTo(FLOW_LATE)
    assert.equal(drawn.ok, true, drawn.error)
    // The screen allowed to switch in the office after the hub's set-up said it wasn't.
    cloud.s.ctx = { ...cloud.s.ctx, devices: { ...cloud.s.ctx.devices, [KDS]: { ...cloud.s.ctx.devices[KDS], can_switch_flow: false } } }
    await hub.venue.loadContext()
    cloud.s.ctx = { ...cloud.s.ctx, devices: { ...cloud.s.ctx.devices, [KDS]: { ...cloud.s.ctx.devices[KDS], can_switch_flow: true } } }
    const allowed = await switchTo(FLOW_GRILL)
    assert.equal(allowed.ok, true, allowed.error)
    // A flow the cloud hasn't got either: refused after asking.
    assert.equal((await switchTo(uuid())).code, 'flow')
    // The cloud out of reach: decided at once with the set-up the hub has.
    cloud.s.down = true
    await hub.venue.round()
    assert.equal(hub.venue.status().cloud_ok, false)
    const at = Date.now()
    assert.equal((await switchTo(uuid())).code, 'flow')
    assert.ok(Date.now() - at < 1000, 'no wait for a cloud the hub can\'t reach')
    assert.equal((await kitchenFlow()).id, FLOW_GRILL)
    cloud.s.down = false
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

// Second review fixes (29 Nov 2026): the hub's own switch coming back while its set-up won't load.
test('the hub\'s own switch, taken by the cloud while the hub\'s set-up won\'t load: the hub keeps it, and dishes go the same way at the hub and in the cloud', async () => {
  const cloud = await standInCloud({ ctx: kitchenContext })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  const hub = await hubOn(cloud, dir, { contextMs: 60000 })
  const kitchenFlow = async () => (await call(hub.port, 'GET', '/pos-api/kitchen/sync?since=0', { id: KDS })).json.flow
  try {
    await until(() => hub.venue.taking())
    await hub.venue.round()
    assert.equal((await kitchenFlow()).id, FLOW_GRILL)
    // The internet goes; the kitchen screen switches to the Wok way at the hub.
    cloud.s.down = true
    const r = await call(hub.port, 'POST', '/pos-api/events', { id: KDS, body: { events: [flowSwitch(FLOW_WOK)] } })
    assert.ok(r.json.results[0].ok, r.json.results[0].error)
    const mine = await kitchenFlow()
    assert.equal(mine.id, FLOW_WOK)
    // The line comes back, but the set-up loads fail (a busy cloud, a set-up timing out).
    const tried = cloud.s.calls.length
    cloud.s.contextFails = 1000
    cloud.s.down = false
    assert.ok(await until(() => cloud.s.state.flow?.id === FLOW_WOK && hub.venue.status().pending === 0), 'the switch went up and came back')
    assert.ok(cloud.s.calls.slice(tried).some(c => c.endsWith('/hub/context')), 'the hub asked for its set-up')
    assert.match(hub.venue.status().error || '', /^Set-up/, 'and it didn\'t load')
    // The hub's own switch stands: its set-up has the flow and it has routed by it.
    assert.deepEqual(await kitchenFlow(), mine, 'still the Wok way, stamped as the screen\'s switch')
    assert.equal(hub.venue.mirror.flowWaiting, null)
    assert.equal(hub.venue.mirror.flowFollowed?.id, FLOW_WOK)
    // A dish a till sends through the hub goes the Wok way, at the hub and in the cloud.
    const o = await sentDish(hub.port, 302)
    assert.deepEqual(Object.keys(o.items[0].route), [WOK], 'at the hub')
    assert.ok(await until(() => hub.venue.status().pending === 0 && cloud.s.orders.has(o.id)))
    assert.deepEqual(Object.keys(cloud.s.orders.get(o.id).items[0].route), [WOK], 'in the cloud')
    await hub.venue.round()
    assert.equal((await kitchenFlow()).id, FLOW_WOK, 'a round later too')
  } finally {
    cloud.s.contextFails = 0
    await hub.stop()
    cloud.server.close()
  }
})

test('a gift voucher through the hub waits only for its own order: another till\'s waiting order never holds it up, its own says busy; the cloud\'s answer stands when following fails', async () => {
  const cloud = await standInCloud()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  const hub = await hubOn(cloud, dir)
  const send = async events => (await call(hub.port, 'POST', '/pos-api/events', { body: { events } })).json.results
  const decidedBy = id => cloud.s.byId.get(id)
  const itemVoucher = (checkId, dishLine) => {
    const hold = uuid()
    cloud.s.voucherRows.set(hold, { id: hold, venue_id: VENUE, check_id: checkId, status: 'reserved', used_event_id: null, kind: 'item', line_ids: [dishLine.id], amount_pence: dishLine.unit_price })
    return ev(T1, 'discount.applied', { discount: { id: ulid(), scope: 'line', type: 'amount', value: dishLine.unit_price, line_ids: [dishLine.id], name: 'Gift voucher', voucher_hold_id: hold } }, checkId)
  }
  try {
    // Two orders: the front till's and the bar's.
    const c1 = ulid()
    const c2 = ulid()
    const dish = line('Pad Thai', 1200)
    const rolls = line('Spring rolls', 1000)
    const curry = line('Green curry', 1100)
    assert.ok((await send([
      ev(T1, 'check.opened', { mode: 'counter', number: 1, order_no: 100 }, c1), ev(T1, 'line.added', { line: dish }, c1), ev(T1, 'line.added', { line: rolls }, c1),
    ])).every(r => r.ok))
    assert.ok((await send([ev(T2, 'check.opened', { mode: 'counter', number: 2, order_no: 101 }, c2), ev(T2, 'line.added', { line: curry }, c2)])).every(r => r.ok))
    await until(() => hub.venue.status().to_send === 0)

    // The bar's next dish is still on its way up (the cloud answers, but not for it yet).
    cloud.s.holdUploadsOf.add(c2)
    assert.ok((await send([ev(T2, 'line.added', { line: line('Rice', 300) }, c2)]))[0].ok)
    await until(() => hub.venue.status().cloud_ok === true && hub.venue.status().to_send === 1)

    // A dish voucher on the front till's order goes through: the bar's order doesn't hold it up.
    const onDish = itemVoucher(c1, dish)
    const [r1] = await send([onDish])
    assert.equal(r1.ok, true, JSON.stringify(r1))
    assert.ok(decidedBy(onDish.id), 'the cloud decided it')
    assert.equal(hub.venue.status().to_send, 1, 'the bar\'s rice still waits')

    // One on the bar's order waits for that order's own change: busy, not the internet.
    const onCurry = itemVoucher(c2, curry)
    const [busy] = await send([onCurry])
    assert.equal(busy.ok, false)
    assert.equal(busy.code, 'hub_busy')
    assert.equal(busy.error, 'The venue hub is still sending this order: try again in a moment')
    assert.equal(decidedBy(onCurry.id), undefined, 'never sent before the order\'s own change')
    cloud.s.holdUploadsOf.clear()
    await until(() => hub.venue.status().to_send === 0)
    const [again] = await send([onCurry])
    assert.equal(again.ok, true, JSON.stringify(again))

    // A gift voucher paying for the spring rolls: the cloud takes it, then
    // its sync fails for a moment (an API restarting). The till gets the
    // cloud's answer, never a refusal of a payment the cloud has.
    const payHold = uuid()
    const payId = ulid()
    cloud.s.voucherRows.set(payHold, { id: payHold, venue_id: VENUE, check_id: c1, status: 'reserved', used_event_id: null, kind: 'money', payment_id: payId, amount_pence: 1000 })
    const pay = ev(T1, 'payment.added', { payment: { id: payId, tender: 'gift_voucher', amount: 1000, voucher_hold_id: payHold } }, c1)
    cloud.s.syncDownAfter = pay.id
    const [r3] = await send([pay])
    assert.equal(r3.ok, true, JSON.stringify(r3))
    assert.ok(decidedBy(pay.id))
    assert.ok(cloud.s.syncDownUntil > 0, 'the sync was down just after')
    // The hub follows once the cloud is back, and agrees with it.
    await until(async () => (await call(hub.port, 'GET', '/pos-api/checks/' + c1, { id: T2 })).json?.payments?.some(p => p.id === payId), 6000)
    assert.ok((await call(hub.port, 'GET', '/pos-api/checks/' + c1, { id: T2 })).json.payments.some(p => p.id === payId), 'the payment is on the hub\'s copy')
    assert.equal(hub.venue.status().conflicts.length, 0)
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('gift vouchers at a hub-first venue: each voucher event goes through the cloud; refused in their own words while it can\'t', async () => {
  const MAX = uuid()
  const ctx = { ...context, staffById: { ...context.staffById, [MAX]: { id: MAX, name: 'Max', permissions: { refund: true, manager: true } } } }
  const cloud = await standInCloud({ ctx })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-venue-'))
  const hub = await hubOn(cloud, dir)
  const send = async events => (await call(hub.port, 'POST', '/pos-api/events', { body: { events } })).json.results
  const decidedBy = id => cloud.s.byId.get(id)
  try {
    // A check with two dishes, opened at the hub.
    const c1 = ulid()
    const dish = line('Pad Thai', 1200)
    const rolls = line('Spring rolls', 1000)
    assert.ok((await send([
      ev(T1, 'check.opened', { mode: 'counter', number: 1, order_no: 100 }, c1), ev(T1, 'line.added', { line: dish }, c1), ev(T1, 'line.added', { line: rolls }, c1),
    ])).every(r => r.ok))

    // A voucher sold on it: the sale the cloud reserved, decided there.
    const sold = { id: uuid(), voucher_id: uuid(), kind: 'money', form: 'digital', amount: 2500, name: 'Gift voucher', hint: 'K7Q2' }
    cloud.s.voucherRows.set(sold.id, { id: sold.id, venue_id: VENUE, check_id: c1, status: 'reserved', event_id: null, voucher_id: sold.voucher_id, kind: 'money', form: 'digital', amount_pence: 2500, vat_rate: null })
    const sale = ev(T1, 'voucher.added', { voucher: sold }, c1)
    const [r1] = await send([sale])
    assert.equal(r1.ok, true, JSON.stringify(r1))
    assert.ok(decidedBy(sale.id), 'the cloud decided the sale')
    assert.ok(cloud.s.uploads.some(u => u.events.length === 1 && u.events[0].id === sale.id), 'sent on its own, once what waited had gone')
    assert.deepEqual(cloud.s.voucherUses.at(-1), ['issue', sale.id])
    // The hub's copy follows: the voucher is on the check for the other tills.
    const seen = await call(hub.port, 'GET', '/pos-api/checks/' + c1, { id: T2 })
    assert.equal(seen.json.vouchers.length, 1)

    // An item voucher on the dish: the hold the cloud reserved.
    const itemHold = uuid()
    cloud.s.voucherRows.set(itemHold, { id: itemHold, venue_id: VENUE, check_id: c1, status: 'reserved', used_event_id: null, kind: 'item', line_ids: [dish.id], amount_pence: 1200 })
    const onDish = ev(T1, 'discount.applied', { discount: { id: ulid(), scope: 'line', type: 'amount', value: 1200, line_ids: [dish.id], name: 'Gift voucher', voucher_hold_id: itemHold } }, c1)
    const [r2] = await send([onDish])
    assert.equal(r2.ok, true, JSON.stringify(r2))
    assert.ok(decidedBy(onDish.id))
    assert.deepEqual(cloud.s.voucherUses.at(-1), ['hold', onDish.id])

    // A money voucher paying for the spring rolls (the voucher sold is paid in money, D6): the hold for this payment.
    const payHold = uuid()
    const payId = ulid()
    cloud.s.voucherRows.set(payHold, { id: payHold, venue_id: VENUE, check_id: c1, status: 'reserved', used_event_id: null, kind: 'money', payment_id: payId, amount_pence: 1000 })
    const pay = ev(T1, 'payment.added', { payment: { id: payId, tender: 'gift_voucher', amount: 1000, voucher_hold_id: payHold } }, c1)
    const [r3] = await send([pay])
    assert.equal(r3.ok, true, JSON.stringify(r3))
    assert.ok(decidedBy(pay.id))

    // The rest in money, closed at the hub (no service needed), then the voucher sold is refunded.
    const rest = [
      ev(T1, 'payment.added', { payment: { id: ulid(), tender: 'card_external', amount: 2500 } }, c1),
      ev(T1, 'check.closed', {}, c1),
    ]
    assert.ok((await send(rest)).every(r => r.ok))
    assert.equal(decidedBy(rest[1].id), undefined, 'decided at the hub, not sent through')
    cloud.s.voucherRows.set(sold.voucher_id, { id: sold.voucher_id, status: 'active', kind: 'money', face_value_pence: 2500, balance_pence: 2500, uses_left: null, sold_check_id: c1, code_hint: 'K7Q2', live_holds: 0, refund_event_id: null })
    const back = { ...ev(T1, 'refund.added', { refund: { id: ulid(), amount: 2500, reason: 'Not wanted', tender: 'card_external', voucher_ids: [sold.voucher_id] } }, c1), staff_id: MAX }
    const [r4] = await send([back])
    assert.equal(r4.ok, true, JSON.stringify(r4))
    assert.ok(decidedBy(back.id))
    assert.deepEqual(cloud.s.voucherUses.at(-1), ['sale_refund', back.id])
    await until(() => hub.venue.status().pending === 0)
    assert.equal(hub.venue.status().conflicts.length, 0, 'the copy and the cloud agree')

    // The internet down: a voucher can't be checked, and says so (an item
    // voucher on dishes too, not as a loyalty reward).
    const c2 = ulid()
    const dish2 = line('Green curry', 1100)
    assert.ok((await send([ev(T1, 'check.opened', { mode: 'counter', number: 2, order_no: 101 }, c2), ev(T1, 'line.added', { line: dish2 }, c2)])).every(r => r.ok))
    await until(() => hub.venue.status().pending === 0)
    cloud.s.down = true
    const hold2 = uuid()
    cloud.s.voucherRows.set(hold2, { id: hold2, venue_id: VENUE, check_id: c2, status: 'reserved', used_event_id: null, kind: 'item', line_ids: [dish2.id], amount_pence: 1100 })
    const late = ev(T1, 'discount.applied', { discount: { id: ulid(), scope: 'line', type: 'amount', value: 1100, line_ids: [dish2.id], name: 'Gift voucher', voucher_hold_id: hold2 } }, c2)
    const [down] = await send([late])
    assert.equal(down.ok, false)
    assert.equal(down.code, 'voucher')
    assert.equal(down.error, 'Gift vouchers need the internet')
    // Events still waiting to go up (the cloud answers, but uploads fail for
    // a moment): refused the same way, never decided here.
    cloud.s.down = false
    cloud.s.uploadsFail = true
    await until(() => hub.venue.status().cloud_ok !== false)
    assert.ok((await send([ev(T1, 'line.added', { line: line('Rice', 300) }, c2)]))[0].ok, 'the rice is the hub\'s to decide')
    const [busy] = await send([late])
    assert.equal(busy.ok, false)
    assert.equal(busy.code, 'voucher')
    assert.equal(busy.error, 'Gift vouchers need the internet')
    assert.ok(hub.venue.status().to_send > 0)
    assert.equal(decidedBy(late.id), undefined)
    // Never kept as the hub's own refusal: sent again once the line is clear, the cloud takes it.
    cloud.s.uploadsFail = false
    await until(() => hub.venue.status().to_send === 0 && hub.venue.status().pending === 0)
    const [later] = await send([late])
    assert.equal(later.ok, true, JSON.stringify(later))
    assert.ok(decidedBy(late.id))
    assert.ok(!cloud.s.rejections.has(late.id), 'no refusal of it sent up as the hub\'s')
    assert.equal(hub.venue.status().conflicts.length, 0)
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})
