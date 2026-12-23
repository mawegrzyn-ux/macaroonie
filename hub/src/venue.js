// hub/src/venue.js
//
// Hub first (docs/POS.md section 11): the hub's copy of its venue, kept on
// this computer and up to date with the cloud. Tills, kiosks and kitchen
// screens on the venue network send their events here (lan.js); the copy
// (shared/pos/mirror.js) decides them with the same sequencer as the cloud,
// prints what they make straight away and keeps them to send up. Then:
//
//   upload   the events the cloud hasn't taken yet, in order, each for the
//            device that made it (POST /pos-api/hub/events), and the changes
//            the hub refused itself (for the managers' Refused changes list)
//   follow   the cloud's log since the last look (GET /pos-api/hub/sync):
//            whatever else happened (tills straight to the cloud, online
//            orders, the server's own kitchen events), after which the copy is
//            the cloud's state with the hub's own events still waiting on top
//   context  what the hub decides with and who may use it
//            (GET /pos-api/hub/context, every 30 s; and at once when the
//            cloud's kitchen flow in use moves, before following it, and
//            before refusing a kitchen screen's switch the set-up may lift)
//
// Every 2 s while something waits to go up, else every 5 s. With the
// internet down the venue keeps trading here; when it is back, everything
// goes up in order.
//
// On disk (beside hub.json): venue.json, the copy's snapshot (written every
// 10 s when it changed, atomically), and venue.log, each event taken since,
// one JSON line each with the hub's id, written and flushed before the device
// hears back. On a restart the snapshot is read and the log decided again on
// top, so nothing a device was told it had is lost. Both belong to one link:
// a snapshot or log line of another hub id is never used, and link.js deletes
// them when the computer is linked elsewhere.
//
// Events that need the cloud to decide them (a card machine payment, a
// loyalty reward, a gift voucher sold, paid with, taken off dishes or
// refunded: all reserved in the cloud; mirror.cloudNeed()) pass through: the
// hub sends what waits first, then this one, and answers with the cloud's
// result. With the cloud not answering it refuses in that kind's words
// (NEEDS_INTERNET); with the cloud answering but that order's own changes
// still on their way up, as busy (HUB_BUSY). Both stand only for now and say
// so (retry: true): nothing was decided, and the same event sent again may be
// taken.
//
// A self-order kiosk sends an order whole, payment and close included, and
// keeps a paid one until it is taken (shared/pos/orderOutbox.js). So once one
// of its events is turned away for now, the rest of that order waits with it
// (takeEvents()): decided on its own, the close would be refused for good
// ("still to pay"), and that answer kept, so the order could never close.
// Only sending the dishes of a paid order to the kitchen goes ahead. One to
// pay at the counter waits whole: the guest is told it wasn't sent.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createMirror, sameFlow } from '../../shared/pos/mirror.js'
import { deviceEvent } from '../../shared/pos/deviceRules.js'
import { boardFeed, KITCHEN_FLOW_SWITCH } from '../../shared/pos/kitchen.js'
import { checksTouched } from '../../shared/pos/checks.js'
import { ulid } from '../../shared/pos/ids.js'

const SNAPSHOT_V = 1
// Tickets for printers plugged into a till or kitchen screen wait this long for it.
const DEVICE_JOB_HOURS = 6
// A ticket collected but not reported on is handed out again after this.
const CLAIM_STALE_MS = 2 * 60 * 1000
// How long a kitchen screen's switch waits for the set-up before the hub
// decides it with what it has: the screen gives the hub 2.5 s for a batch
// (pos/src/lib/transport.js HUB_TIMEOUT_MS) before it asks the cloud instead.
const SWITCH_SETUP_MS = 1500
// How long a kiosk's order may wait here for the cloud, all its events
// together: the same 2.5 s, less a moment for the way back. Past it the kiosk
// is told to send it again; the cloud's answer to what went up is found then.
const KIOSK_CLOUD_MS = 2000
// What the hub says when an event only the cloud decides can't reach it
// now, by mirror.cloudNeed()'s kind (the sequencer's own words and codes).
// The cloud refuses with the same codes for good, so `retry` is what says
// that this one stands only for now.
export const NEEDS_INTERNET = {
  card: { error: 'Card machine payments need the internet', code: 'card', retry: true },
  loyalty: { error: 'Loyalty rewards need the internet', code: 'loyalty', retry: true },
  voucher: { error: 'Gift vouchers need the internet', code: 'voucher', retry: true },
}
// What it says when the cloud answers but the order's own changes (or a day
// closed) are still on their way up after two rounds (mirror.toSendBefore()):
// a moment's wait, not the internet down.
export const HUB_BUSY = { error: 'The venue hub is still sending this order: try again in a moment', code: 'hub_busy', retry: true }

/** Write a file so that a crash leaves either the old one or the new one. */
function writeDurable(file, text) {
  const tmp = file + '.' + process.pid + '.tmp'
  const fd = fs.openSync(tmp, 'w', 0o600)
  try {
    fs.writeSync(fd, text)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(tmp, file)
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
}

const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex')

function sameKey(a, b) {
  if (!a || !b || a.length !== b.length) return false
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
}

/**
 * Start the venue copy. opts:
 *   cloud      cloudClient() (hubContext, hubSync, hubEvents)
 *   hubId      this hub's device id
 *   dir        where venue.json and venue.log live
 *   onJobs     (jobs) => void: print tickets the copy just made
 *   onChange   () => void: the copy changed (devices polling see it next time)
 *   log        (line) => void
 */
export function startVenue({
  cloud, hubId, dir, onJobs = () => {}, onChange = () => {}, log = () => {},
  idleMs = 5000, busyMs = 2000, contextMs = 30000, snapshotMs = 10000,
}) {
  const snapFile = path.join(dir, 'venue.json')
  const logFile = path.join(dir, 'venue.log')
  const saved = readJson(snapFile)
  const own = saved?.v === SNAPSHOT_V && saved.hub_id === hubId ? saved : null
  let lan = own?.lan || null          // { hub_first, primary, devices, screens, board_clear_mins, version }
  let deviceJobs = own?.device_jobs || []
  const mirror = createMirror({ hubId, snapshot: own?.snapshot || null })
  const state = {
    cloud_ok: null, last_upload_at: null, last_follow_at: null, last_context_at: null, error: null, context_error: null,
    seen: new Map(),   // device id -> { at, name, kind }
  }
  let stopped = false
  let timer = null
  let snapTimer = null
  let ctxTimer = null
  let dirty = !own
  let rev = mirror.rev
  let busy = null
  // The log can't be decided again before the hub has the venue's set-up
  // (restarted with the internet down and no set-up saved): kept until it has.
  let logHeld = false

  const changed = () => {
    dirty = true
    if (mirror.rev !== rev) { rev = mirror.rev; onChange() }
  }

  async function writeSnapshot() {
    if (!dirty) return
    await mirror.exclusive(() => {
      const body = { v: SNAPSHOT_V, hub_id: hubId, at: new Date().toISOString(), lan, device_jobs: deviceJobs, snapshot: mirror.snapshot() }
      writeDurable(snapFile, JSON.stringify(body))
      // Everything in the log is in the snapshot now.
      if (!logHeld) writeDurable(logFile, '')
      dirty = false
    })
  }

  function appendLog(entry) {
    const fd = fs.openSync(logFile, 'a', 0o600)
    try {
      fs.writeSync(fd, JSON.stringify(entry) + '\n')
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
  }

  /** After a restart: the events taken since the last snapshot, decided again on top. */
  async function replayLog() {
    let text = ''
    try { text = fs.readFileSync(logFile, 'utf8') } catch { return 0 }
    if (!mirror.hasContext) {
      logHeld = !!text.trim()
      return 0
    }
    logHeld = false
    let n = 0
    for (const lineText of text.split('\n')) {
      if (!lineText.trim()) continue
      let entry
      try { entry = JSON.parse(lineText) } catch { continue }   // a line cut short by a crash: never answered
      // Only this hub's own events: a computer linked to another venue since
      // (link.js) must never decide that venue's events here.
      if (entry?.hub ? entry.hub !== hubId : !own) continue
      if (!entry?.event?.id || mirror.holds(entry.event.id)) continue
      const r = await mirror.submit(entry.event, { now: new Date(entry.at), printed: entry.printed })
      if (r.ok) n++
    }
    if (n) { dirty = true; log(`Venue copy: ${n} event(s) from before the restart`) }
    return n
  }

  const ready = (async () => {
    await mirror.ready
    await replayLog()
    await writeSnapshot().catch(e => log('Couldn\'t save the venue copy: ' + e.message))
  })()

  // ── The cloud ──

  /**
   * The set-up from the cloud, kept and decided with when it changed.
   * Returns whether it was loaded (unchanged counts): false when the cloud
   * didn't answer, in time (timeoutMs) or at all.
   */
  async function loadContext({ timeoutMs } = {}) {
    try {
      const c = await cloud.hubContext(lan?.version || null, timeoutMs)
      state.last_context_at = new Date().toISOString()
      state.context_error = null
      if (c.unchanged) return true
      const before = JSON.stringify(mirror.context)
      lan = {
        venue_id: c.venue_id, hub_first: c.hub_first !== false, primary: !!c.primary, version: c.version,
        devices: c.devices || [], screens: c.screens || [], board_clear_mins: c.board_clear_mins || 120,
      }
      if (JSON.stringify(c.context) !== before) await mirror.setContext(c.context)
      if (logHeld) await replayLog()
      changed()
      dirty = true
      // Kept at once: after a power cut the hub serves the venue from it.
      await writeSnapshot().catch(e => log('Couldn\'t save the venue copy: ' + e.message))
      log(`Venue copy: set-up ${c.version}${lan.hub_first ? '' : ' (hub first is off)'}${lan.primary ? '' : ' (another hub takes the events)'}`)
      return true
    } catch (e) {
      if (e.status === 401) throw e
      // Kept apart from the round's error, which a good round clears.
      state.context_error = 'Set-up: ' + e.message
      return false
    }
  }

  async function follow() {
    // Whether the set-up was loaded in this follow (null: not needed yet).
    let setup = null
    for (let i = 0; i < 20; i++) {
      const r = await cloud.hubSync(mirror.cloudSeq)
      // The kitchen flow in use moved in the cloud (Store tech, maybe to a
      // flow made or edited moments ago): the set-up first, so the hub never
      // routes by a flow it hasn't got, or by its links from before. Not
      // loaded: the hub keeps the flow it followed and tries again next round,
      // except for its own switch coming back (the mirror takes that at once).
      const moved = 'flow' in r && !sameFlow(r.flow, mirror.flowFollowed)
      if (moved && setup === null) setup = await loadContext()
      const refused = await mirror.applyCloud(r, { setupReady: !moved || setup === true })
      for (const x of refused) log(`Venue copy: a change from ${deviceName(x.event.device_id)} no longer applies (${x.error})`)
      state.last_follow_at = new Date().toISOString()
      if (!r.reset && !(r.events || []).length) break
    }
    changed()
  }

  async function upload() {
    for (let i = 0; i < 50; i++) {
      const events = mirror.toSend(100)
      const out = mirror.refusalsOut()
      if (!events.length && !out.list.length) return
      const r = await cloud.hubEvents({ events, rejections: out.list })
      out.drop()
      await mirror.confirm(r.results || [])
      state.last_upload_at = new Date().toISOString()
      for (const x of (r.results || []).filter(x => !x.ok)) log(`Venue copy: the cloud refused a change (${x.error})`)
      changed()
    }
  }

  /** One round: send what waits, then follow the cloud. Only one at a time. */
  function round() {
    if (busy) return busy
    busy = (async () => {
      try {
        await upload()
        await follow()
        state.cloud_ok = true
        state.error = null
      } catch (e) {
        if (e.status === 401) throw e
        state.cloud_ok = false
        state.error = e.message
      } finally {
        busy = null
      }
    })()
    return busy
  }

  function schedule(ms) {
    if (stopped) return
    clearTimeout(timer)
    timer = setTimeout(async () => {
      await round().catch(() => {})
      schedule(mirror.status().to_send ? busyMs : idleMs)
    }, ms)
  }

  /** Something to send now (a till is waiting for nothing: this only hurries the upload). */
  const kick = () => schedule(150)

  // ── Devices on the venue network ──

  const deviceName = id => lan?.devices?.find(d => d.id === id)?.name || 'a device'

  /**
   * Who is asking: `Lan <id>.<key>` checked against the keys' sha256 the
   * cloud gave. { kind: 'device', device } | { kind: 'screen', screen } | null.
   */
  function who(header) {
    const m = /^Lan ([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,})$/i.exec(header || '')
    if (!m || !lan) return null
    const hash = sha256(m[2])
    const d = lan.devices.find(x => x.id === m[1])
    if (d && sameKey(hash, d.key_hash)) {
      state.seen.set(d.id, { at: Date.now(), name: d.name, kind: d.kind })
      return { kind: 'device', device: d }
    }
    const s = lan.screens.find(x => x.id === m[1])
    if (s && sameKey(hash, s.key_hash)) {
      state.seen.set(s.id, { at: Date.now(), name: s.name, kind: 'screen' })
      return { kind: 'screen', screen: s }
    }
    return null
  }

  /** Whether the hub takes events now (hub first on, the hub devices use, the set-up known). */
  const taking = () => !!(lan?.hub_first && lan?.primary && mirror.hasContext)

  const kioskIds = () => new Set((lan?.devices || []).filter(d => d.kind === 'kiosk').map(d => d.id))

  /**
   * A device's events (as the cloud's POST /pos-api/events): { results, seq,
   * checks, kitchen, source }. A result with `retry: true` wasn't decided:
   * sent again, the same event may be taken.
   */
  async function takeEvents(device, events) {
    await ready
    const results = []
    // A kiosk's orders with an event turned away for now: check id -> why.
    const held = new Map()
    const kiosk = device.kind === 'kiosk'
    const cloudBy = Date.now() + KIOSK_CLOUD_MS
    const paid = new Set(kiosk ? events.filter(e => e?.type === 'payment.added').map(e => e.check_id) : [])
    const checks = {}
    const kitchen = {}
    const kiosks = kioskIds()
    for (const raw of events) {
      const ruled = deviceEvent(raw, device, lan?.venue_id || raw.venue_id, kiosks)
      if (!ruled.event) { results.push({ id: raw.id, ok: false, error: ruled.error, code: ruled.code }); continue }
      const e = ruled.event
      const wait = checksTouched(e).map(id => held.get(id)).find(Boolean)
      if (wait && !(e.type === 'lines.sent' && paid.has(e.check_id))) { results.push({ id: e.id, ok: false, ...wait }); continue }
      // One the copy has already (sent again) is answered from it, internet or not.
      const need = mirror.holds(e.id) ? null : mirror.cloudNeed(e)
      if (need) {
        const r = kiosk ? await throughCloudBy(cloudBy, e, need) : await throughCloud(e, need)
        results.push(r)
        // Turned away for now, or taken by the cloud but not in the copy yet
        // (following it failed): what comes after it in the order waits.
        const why = r.retry ? { error: r.error, code: r.code, retry: true } : r.ok && !mirror.holds(e.id) ? HUB_BUSY : null
        if (kiosk && why) for (const id of checksTouched(e)) held.set(id, why)
        continue
      }
      // A kitchen screen's switch the hub would refuse only for want of a
      // newer set-up (the screens get a flow, its links or Can switch the
      // kitchen flow from the cloud at once, the hub every 30 s): the set-up
      // first, briefly, while the cloud answers. Then decided as it is.
      if (e.type === KITCHEN_FLOW_SWITCH && state.cloud_ok !== false && await mirror.switchNeedsSetup(e, new Date())) {
        await loadContext({ timeoutMs: SWITCH_SETUP_MS })
      }
      const at = new Date()
      const r = await mirror.submit(e, { now: at, printed: true })
      if (r.ok && !r.duplicate) {
        appendLog({ hub: hubId, event: e, at: at.toISOString(), printed: !!r.jobs?.length })
        if (r.jobs?.length) onJobs(r.jobs)
      }
      if (r.ok) {
        for (const [id, c] of Object.entries(r.checks || {})) checks[id] = c
        for (const [id, o] of Object.entries(r.kitchen || {})) kitchen[id] = o
        results.push({ id: e.id, ok: true, seq: r.seq, duplicate: !!r.duplicate, assigned: r.event?.assigned || null })
      } else {
        results.push({ id: e.id, ok: false, error: r.error, code: r.code, duplicate: !!r.duplicate })
      }
    }
    changed()
    kick()
    return { results, seq: mirror.rev, checks: Object.values(checks), kitchen: Object.values(kitchen), source: mirror.source }
  }

  /**
   * An event the cloud must decide (need: mirror.cloudNeed(), 'card',
   * 'loyalty' or 'voucher'): what the cloud needs first goes up (the
   * waiting events of the orders it touches and a day closed:
   * mirror.toSendBefore(); other tills' orders never hold it up), then this
   * one, then the copy follows. Refused in the words of its kind while the
   * cloud doesn't answer, and as HUB_BUSY while it answers but the order's
   * own changes are still on their way; never remembered, so the same event
   * sent again goes to the cloud. Once the cloud has answered, its answer
   * stands: following it afterwards can fail (an API restarting) without
   * turning a payment the cloud took into a refusal at the till.
   */
  async function throughCloud(e, need) {
    const offline = { id: e.id, ok: false, ...(NEEDS_INTERNET[need] || NEEDS_INTERNET.card) }
    let r
    try {
      await round()
      // A round already under way when this came started before the events
      // just taken (the same till's, a moment ago): one more sends them.
      if (mirror.toSendBefore(e)) await round()
      if (mirror.toSendBefore(e)) return state.cloud_ok === false ? offline : { id: e.id, ok: false, ...HUB_BUSY }
      r = await cloud.hubEvents({ events: [{ ...e, hub_at: new Date().toISOString() }] })
    } catch {
      return offline
    }
    try {
      await follow()
    } catch (err) {
      // The next round follows it; the cloud's answer is what the till gets.
      state.error = err.message
      kick()
    }
    changed()
    // Kept on disk before what comes after it is answered: venue.log has only
    // what the hub decided, so a restart would decide a close again without
    // the payment the cloud took, and refuse it.
    if (r.results?.[0]?.ok) await writeSnapshot().catch(err => log('Couldn\'t save the venue copy: ' + err.message))
    return r.results?.[0] || offline
  }

  /**
   * throughCloud() for a kiosk, which sends the order again by itself: at
   * once refused for now while the cloud isn't answering, and never past
   * `until` (ms), or the kiosk gives up on the hub (HUB_TIMEOUT_MS) and its
   * next guests' orders miss it too. What was sent up carries on: sent again,
   * the kiosk finds the cloud's answer.
   */
  async function throughCloudBy(until, e, need) {
    if (state.cloud_ok === false) return { id: e.id, ok: false, ...(NEEDS_INTERNET[need] || NEEDS_INTERNET.card) }
    const busyNow = { id: e.id, ok: false, ...HUB_BUSY }
    const ms = until - Date.now()
    if (ms <= 0) return busyNow
    let t = null
    const late = new Promise(resolve => { t = setTimeout(() => resolve(busyNow), ms) })
    try {
      return await Promise.race([throughCloud(e, need), late])
    } finally {
      clearTimeout(t)
    }
  }

  // Tickets for a printer plugged into a till or kitchen screen: they collect them here.
  function queueForDevice(job, deviceId) {
    deviceJobs.push({ ...job, id: 'hub-' + ulid(), device_id: deviceId, status: 'queued', created_at: new Date().toISOString(), claimed_at: null })
    const cut = Date.now() - DEVICE_JOB_HOURS * 3600 * 1000
    deviceJobs = deviceJobs.filter(j => Date.parse(j.created_at) > cut)
    dirty = true
  }

  function claimJobs(deviceId, limit = 20) {
    const now = Date.now()
    const out = []
    for (const j of deviceJobs) {
      if (out.length >= limit) break
      if (j.device_id !== deviceId) continue
      if (j.status === 'queued' || (j.status === 'printing' && now - Date.parse(j.claimed_at) > CLAIM_STALE_MS)) {
        j.status = 'printing'
        j.claimed_at = new Date(now).toISOString()
        out.push({ id: j.id, printer_id: j.printer_id, kind: j.kind, title: j.title || null, ops: j.ops, check_id: j.check_id || null, created_at: j.created_at })
      }
    }
    if (out.length) dirty = true
    return out
  }

  function jobDone(id, deviceId, status) {
    const j = deviceJobs.find(x => x.id === id && x.device_id === deviceId)
    if (!j) return null
    deviceJobs = deviceJobs.filter(x => x !== j)
    dirty = true
    return { id, status }
  }

  /** A printer of the venue, from the set-up. */
  const printerOf = id => mirror.context?.print?.printers?.[id] || null

  /** Numbers for the order ready boards (as GET /screen-api/orders). */
  function board() {
    const orders = Object.fromEntries(mirror.kitchenOrders().map(o => [o.id, o]))
    return boardFeed(orders, new Date().toISOString(), { clearMins: lan?.board_clear_mins || 120, max: 40, cfg: mirror.context?.kitchen || null })
  }

  function status() {
    const m = mirror.status()
    const cut = Date.now() - 2 * 60 * 1000
    const seen = [...state.seen.entries()].filter(([, v]) => v.at > cut).map(([id, v]) => ({ id, name: v.name, kind: v.kind }))
    return {
      on: taking(), hub_first: lan?.hub_first ?? null, primary: lan?.primary ?? null,
      rev: m.rev, cloud_seq: m.cloud_seq, pending: m.pending, to_send: m.to_send, conflicts: m.conflicts,
      day: m.day ? { id: m.day.id, business_date: m.day.business_date } : null,
      devices: seen, device_jobs: deviceJobs.length,
      cloud_ok: state.cloud_ok, last_upload_at: state.last_upload_at, last_follow_at: state.last_follow_at, error: state.error || state.context_error,
    }
  }

  const start = async () => {
    await ready
    await loadContext()
    ctxTimer = setInterval(() => loadContext().catch(() => {}), contextMs)
    snapTimer = setInterval(() => writeSnapshot().catch(e => log('Couldn\'t save the venue copy: ' + e.message)), snapshotMs)
    schedule(0)
  }
  const started = start()

  return {
    ready, started, mirror, who, taking, takeEvents, queueForDevice, claimJobs, jobDone, printerOf, board, status, round,
    /** Load the set-up again now (the hub's first report told the cloud its venue network port). */
    refresh: () => loadContext().catch(() => {}),
    sync: q => mirror.sync(q),
    kitchenSync: q => mirror.kitchenSync(q),
    dayReport: () => ({ ...mirror.dayReport(), source: mirror.source }),
    listChecks: q => mirror.listChecks(q),
    getCheck: id => mirror.getCheck(id),
    loadContext, writeSnapshot,
    /** Stop the loops without saving (tests: the power going off). */
    halt() {
      stopped = true
      clearTimeout(timer)
      clearInterval(snapTimer)
      clearInterval(ctxTimer)
    },
    async stop() {
      stopped = true
      clearTimeout(timer)
      clearInterval(snapTimer)
      clearInterval(ctxTimer)
      await (busy || Promise.resolve()).catch(() => {})
      await writeSnapshot().catch(() => {})
    },
  }
}
