// The venue hub under test: a stand-in cloud that runs the real sequencer
// over memory and answers /pos-api/hub/context, /hub/sync and /hub/events
// like the API, and the real hub (src/venue.js, src/lan.js) against it.
// Devices are plain HTTP calls with their LAN keys (call()).
// Used by venue.test.mjs and kiosk-orders.test.mjs.

import http from 'node:http'
import crypto from 'node:crypto'
import { startVenue } from '../../src/venue.js'
import { startLan } from '../../src/lan.js'
import { cloudClient } from '../../src/cloud.js'
import { createSequencer } from '../../../shared/pos/sequencer.js'
import { flowInUse } from '../../../shared/pos/kitchen.js'
import { ulid } from '../../../shared/pos/ids.js'

export const uuid = () => crypto.randomUUID()
export const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex')
export const VENUE = uuid()
export const HUB = uuid()
export const T1 = uuid(), T2 = uuid(), KDS = uuid()
export const SCREEN = uuid()
export const ANNA = uuid()
export const P1 = uuid(), P2 = uuid()
export const KEYS = { [T1]: 'k'.repeat(43), [T2]: 'm'.repeat(43), [KDS]: 'n'.repeat(43), [SCREEN]: 'p'.repeat(43) }

export const context = {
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
export async function standInCloud({ ctx = context } = {}) {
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
    // Card machine attempts (cardSvc's pos_card_payments rows) by id.
    cardRows: new Map(), cardUses: [],
    // Uploads answered only after this many ms (a slow line).
    slowMs: 0,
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
    useVoucher: (need, e) => {
      s.voucherUses.push([need.kind, e.id])
      const h = need.kind === 'hold' ? s.voucherRows.get(need.id) : null
      if (h) Object.assign(h, { status: 'used', used_event_id: e.id })
    },
    loadCardPayment: id => s.cardRows.get(id) || null,
    useCardPayment: (id, e) => { s.cardUses.push([id, e.id]); const c = s.cardRows.get(id); if (c) c.used_event_id = e.id },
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
        if (s.slowMs) await new Promise(r => setTimeout(r, s.slowMs))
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

export async function call(port, method, url, { key, id = T1, body, headers = {} } = {}) {
  const res = await fetch('http://127.0.0.1:' + port + url, {
    method,
    headers: { ...(key !== null ? { authorization: 'Lan ' + id + '.' + (key ?? KEYS[id]) } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = await res.json() } catch { json = null }
  return { status: res.status, json, headers: res.headers }
}

export const ev = (device, type, payload, check_id = null) => ({ id: ulid(), venue_id: VENUE, device_id: device, staff_id: ANNA, check_id, type, payload, client_at: new Date().toISOString() })
export const line = (name, price) => ({ id: ulid(), item_id: uuid(), section_id: null, name, qty: 1, unit_price: price, modifiers: [], vat_rate: 20 })
export const until = async (fn, ms = 4000) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v || Date.now() > end) return v
    await new Promise(r => setTimeout(r, 40))
  }
}

export async function hubOn(cloud, dir, { printed = [], contextMs = 200, snapshotMs = 150 } = {}) {
  let venue = null
  venue = startVenue({
    cloud: cloudClient({ api: cloud.api, deviceId: HUB, secret: 'hubsecret' }), hubId: HUB, dir,
    idleMs: 120, busyMs: 60, contextMs, snapshotMs,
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
