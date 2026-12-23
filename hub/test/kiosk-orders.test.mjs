// A paid kiosk order at a hub-first venue (kiosk item 454): the kiosk's own
// order (shared/kiosk.js kioskOrder()) and its list of paid orders still to
// send (shared/pos/orderOutbox.js) against the real hub (src/venue.js,
// src/lan.js) and a stand-in cloud running the real sequencer. The money has
// moved before the order is sent, so whatever happens on the way the order
// must end up closed and paid in the cloud, once. Checked:
//   - a card order, a voucher order and one paid with both, sent while the
//     internet is down: the dishes go to the kitchen at once, nothing is
//     refused for good, and the order closes when the line is back
//   - the hub busy with the order's own events, and a slow cloud: the hub
//     answers within the kiosk's 2.5 s, and what the cloud took is found
//   - the cloud's answer lost, the hub's follow failing: never made twice
//   - several orders waiting: one that must wait doesn't hold up the others,
//     and one added while another is being sent isn't lost
//   - the kiosk restarted, the hub restarted, the kiosk going straight to
//     the cloud in between
//   - a refusal for good still leaves the list, and managers see it
//   - tills: refused as before
// Run: cd hub && npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ulid } from '../../shared/pos/ids.js'
import { kioskOrder, kioskStaff } from '../../shared/kiosk.js'
import { createOrderOutbox, orderOutcome } from '../../shared/pos/orderOutbox.js'
import { checkTotals } from '../../shared/pos/pricing.js'
import { uuid, VENUE, HUB, T1, ANNA, KEYS, context, standInCloud, call, ev, line, until, hubOn } from './support/standin.mjs'

const KIOSK = { id: uuid(), venue_id: VENUE, name: 'Kiosk 1', short_code: 'KS1' }
KEYS[KIOSK.id] = 'w'.repeat(43)
const ctx = {
  ...context,
  staffById: { ...context.staffById, [KIOSK.id]: kioskStaff(KIOSK) },
  devices: { ...context.devices, [KIOSK.id]: { short_code: 'KS1', kind: 'kiosk' } },
}
// What the kiosk allows the hub for an answer (pos/src/lib/transport.js HUB_TIMEOUT_MS).
const HUB_TIMEOUT_MS = 2500

const R20 = uuid(), SECTION = uuid()
const dish = (name, pence) => ({ id: uuid(), name, section_id: SECTION, price_pence: pence, kind: 'dish', tax: [{}, {}, {}], variant_groups: [] })
const CURRY = dish('Green curry', 1100), RICE = dish('Rice', 300)
const config = {
  venue: { id: VENUE, name: 'Ware', timezone: 'Europe/London' }, stream: { id: uuid(), name: 'Kiosk' },
  tax_rates: [{ id: R20, name: 'Standard', is_default: true, values: { [VENUE]: 20 } }],
  items: Object.fromEntries([CURRY, RICE].map(i => [i.id, i])), groups: {}, section_items: { [SECTION]: [CURRY.id, RICE.id] },
  promotions: [], sold_out: [],
}
const TOTAL = 1400

let numbers = 0
/** A guest's order, as the kiosk builds it. voucher: pence off a gift voucher; card: the rest by card machine (test: a card reader that needs no cloud). */
function guestOrder(cloud, { voucher = 0, card = true, test: reader = false, approved = true } = {}) {
  const checkId = ulid()
  const order_no = 700 + ++numbers
  let hold = null
  if (voucher) {
    hold = { hold_id: uuid(), payment_id: ulid(), amount: voucher, label: 'Gift voucher' }
    cloud.s.voucherRows.set(hold.hold_id, { id: hold.hold_id, venue_id: VENUE, check_id: checkId, status: 'reserved', used_event_id: null, kind: 'money', payment_id: hold.payment_id, amount_pence: voucher })
  }
  let payment = null
  if (card) {
    payment = { ref: 'Visa 1234', label: 'Card' }
    if (!reader) {
      payment.id = ulid()
      payment.card_payment_id = uuid()
      cloud.s.cardRows.set(payment.card_payment_id, { id: payment.card_payment_id, venue_id: VENUE, kind: 'sale', status: approved ? 'approved' : 'declined', check_id: checkId, payment_id: payment.id, amount: TOTAL - voucher, tip: 0, used_event_id: null })
    }
  }
  const r = kioskOrder(config, [{ item_id: CURRY.id, qty: 1, selection: {} }, { item_id: RICE.id, qty: 1, selection: {} }], {
    device: KIOSK, checkId, newId: () => ulid(), number: numbers, order_no, voucher: hold, payment,
  })
  assert.ok(r.ok, r.error)
  return { id: checkId, order_no, events: r.events, types: r.events.map(e => e.type) }
}

/** A kiosk: sends to the hub as its transport does (2.5 s, then the cloud), and keeps what must be sent again. */
function kioskOn(cloud, port, { disk = { entries: [] }, straight = null } = {}) {
  const k = { disk, taken: [], refused: [], failed: 0, port, sends: [] }
  const send = async events => {
    const at = Date.now()
    if (!straight?.()) {
      const answer = await Promise.race([
        call(k.port, 'POST', '/pos-api/events', { id: KIOSK.id, body: { events } }),
        new Promise(r => setTimeout(() => r(null), HUB_TIMEOUT_MS)),
      ]).catch(() => null)
      k.sends.push({ ms: Date.now() - at, via: answer ? 'hub' : 'none' })
      if (answer?.status === 200) return answer.json.results
    }
    // The cloud itself, as POST /pos-api/events.
    if (cloud.s.down) throw Object.assign(new Error('No connection'), { offline: true })
    const out = []
    for (const e of events) out.push({ id: e.id, ...(await cloud.direct({ ...e, staff_id: KIOSK.id })) })
    return out
  }
  k.send = send
  k.outbox = createOrderOutbox({
    send,
    save: async list => { k.disk.entries = JSON.parse(JSON.stringify(list)) },
    taken: e => k.taken.push(e.order_no), refused: (e, r) => k.refused.push([e.order_no, r.code]), failed: () => { k.failed++ },
  })
  k.outbox.load(JSON.parse(JSON.stringify(disk.entries)))
  /** As placeOrder(): sent once, kept when it isn't in. */
  k.place = async o => {
    let r = { outcome: 'wait', error: null }
    try { r = orderOutcome(o.events, await send(o.events)) } catch { /* no answer */ }
    if (r.outcome !== 'taken') await k.outbox.add({ at: new Date().toISOString(), order_no: o.order_no, events: o.events, error: r.error })
    return r
  }
  /**
   * Passes until nothing waits, a while apart: a kiosk waits 3 s at least,
   * and each send makes the hub start its next round 150 ms later, so sends
   * closer together than that would keep putting the round off.
   */
  k.flushAll = async (ms = 8000) => until(async () => {
    await k.outbox.flush()
    if (k.outbox.entries.length) await new Promise(r => setTimeout(r, 300))
    return !k.outbox.entries.length
  }, ms)
  return k
}

async function rig(opts = {}) {
  const cloud = await standInCloud({ ctx })
  cloud.devices.push([KIOSK.id, 'kiosk', 'Kiosk 1'])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-kiosk-'))
  const hub = await hubOn(cloud, dir, opts)
  await until(() => hub.venue.taking())
  await hub.venue.round()
  return { cloud, dir, hub }
}

/** The order is in the cloud, whole, paid and closed, and only once; nothing about it was refused anywhere. */
async function onceAndClosed(cloud, hub, o, tenders) {
  assert.ok(await until(() => cloud.s.checks.get(o.id)?.status === 'closed'), 'closed in the cloud: ' + JSON.stringify(cloud.s.checks.get(o.id)?.status))
  const c = cloud.s.checks.get(o.id)
  assert.equal(c.lines.length, 2, 'each dish once')
  assert.deepEqual(c.payments.map(p => p.tender).sort(), [...tenders].sort())
  assert.equal(checkTotals(c).total, TOTAL)
  assert.equal(checkTotals(c).balance, 0)
  assert.equal(c.order_no, o.order_no, 'the number the guest was shown')
  for (const e of o.events) assert.equal(cloud.s.events.filter(x => x.id === e.id).length, 1, e.type + ' taken once')
  assert.equal([...cloud.s.checks.values()].filter(x => x.order_no === o.order_no).length, 1)
  for (const e of o.events) assert.ok(!cloud.s.rejections.has(e.id), e.type + ' never in the Refused changes')
  assert.ok(await until(() => hub.venue.status().pending === 0))
  assert.equal(hub.venue.mirror.getCheck(o.id)?.status, 'closed', 'the hub\'s copy agrees')
  assert.equal(hub.venue.status().conflicts.length, 0)
}
const sentToKitchen = (hub, o) => hub.venue.mirror.getCheck(o.id)?.lines.every(l => l.sent_at || l.sent || l.send_id || l.status === 'sent')

for (const [name, how, tenders] of [
  ['a card order', {}, ['card_integrated']],
  ['a gift voucher order', { voucher: TOTAL, card: false }, ['gift_voucher']],
  ['an order paid with a gift voucher and a card', { voucher: 500 }, ['gift_voucher', 'card_integrated']],
]) {
  test(name + ' sent with the internet down: the kitchen has it at once, the kiosk keeps it, and it closes once when the line is back', async () => {
    const { cloud, hub } = await rig()
    try {
      const o = guestOrder(cloud, how)
      const kiosk = kioskOn(cloud, hub.port)
      cloud.s.down = true
      const first = await kiosk.place(o)
      assert.equal(first.outcome, 'wait')
      assert.equal(kiosk.outbox.entries.length, 1)
      const open = hub.venue.mirror.getCheck(o.id)
      assert.equal(open.status, 'open')
      assert.equal(open.lines.length, 2)
      assert.ok(sentToKitchen(hub, o), 'the dishes were sent: ' + JSON.stringify(open.lines[0]))
      // Sent again and again while the line is down: still waiting, nothing refused for good.
      for (let i = 0; i < 3; i++) { await kiosk.outbox.flush(); assert.equal(kiosk.outbox.entries.length, 1) }
      assert.equal(hub.venue.mirror.refusalsOut().list.length, 0, 'nothing for the managers\' Refused changes')
      cloud.s.down = false
      assert.ok(await kiosk.flushAll(), 'gone once the line is back')
      assert.deepEqual(kiosk.taken, [o.order_no])
      assert.deepEqual(kiosk.refused, [])
      await onceAndClosed(cloud, hub, o, tenders)
      // Sent again after that (a kiosk that never heard): still once.
      await kiosk.send(o.events)
      await onceAndClosed(cloud, hub, o, tenders)
    } finally {
      await hub.stop()
      cloud.server.close()
    }
  })
}

test('the hub still sending the order (busy): the payment waits, the close waits with it, then both go', async () => {
  const { cloud, hub } = await rig()
  try {
    const o = guestOrder(cloud, { voucher: TOTAL, card: false })
    const kiosk = kioskOn(cloud, hub.port)
    // The cloud answers, but this order's own events aren't taken yet.
    cloud.s.holdUploadsOf.add(o.id)
    const res = await call(hub.port, 'POST', '/pos-api/events', { id: KIOSK.id, body: { events: o.events } })
    const by = Object.fromEntries(res.json.results.map((r, i) => [o.types[i], r]))
    assert.equal(by['payment.added'].code, 'hub_busy')
    assert.equal(by['payment.added'].retry, true)
    assert.deepEqual([by['check.closed'].ok, by['check.closed'].code, by['check.closed'].retry], [false, 'hub_busy', true], 'not "still to pay"')
    assert.equal(by['lines.sent'].ok, true)
    assert.equal((await kiosk.place(o)).outcome, 'wait')
    cloud.s.holdUploadsOf.clear()
    assert.ok(await kiosk.flushAll())
    await onceAndClosed(cloud, hub, o, ['gift_voucher'])
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('a slow line: the hub answers inside the kiosk\'s 2.5 s, and what the cloud took meanwhile is found, not made again', async () => {
  const { cloud, hub } = await rig()
  try {
    const o = guestOrder(cloud, { voucher: 500 })
    const kiosk = kioskOn(cloud, hub.port)
    cloud.s.slowMs = 1500
    assert.equal((await kiosk.place(o)).outcome, 'wait')
    assert.equal(kiosk.sends[0].via, 'hub', 'answered in time: ' + kiosk.sends[0].ms + ' ms')
    cloud.s.slowMs = 0
    assert.ok(await kiosk.flushAll())
    await onceAndClosed(cloud, hub, o, ['gift_voucher', 'card_integrated'])
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('the cloud takes the payment and the hub can\'t follow it: the close waits instead of being refused as unpaid', async () => {
  const { cloud, hub } = await rig()
  try {
    const o = guestOrder(cloud)
    const kiosk = kioskOn(cloud, hub.port)
    const pay = o.events.find(e => e.type === 'payment.added')
    cloud.s.syncDownAfter = pay.id
    const first = await kiosk.place(o)
    assert.ok(cloud.s.byId.get(pay.id), 'the cloud has the payment')
    assert.equal(first.outcome, 'wait')
    assert.ok(await kiosk.flushAll())
    await onceAndClosed(cloud, hub, o, ['card_integrated'])
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('several orders waiting: one that must wait never holds up the others, and one paid while another is being sent isn\'t lost', async () => {
  const { cloud, hub } = await rig()
  try {
    const kiosk = kioskOn(cloud, hub.port)
    const stuck = guestOrder(cloud, { voucher: TOTAL, card: false })
    // Paid on a reader that needs no cloud: the hub decides it all.
    const local = guestOrder(cloud, { test: true })
    cloud.s.down = true
    assert.equal((await kiosk.place(stuck)).outcome, 'wait')
    await kiosk.outbox.add({ at: '', order_no: local.order_no, events: local.events, error: null })
    await kiosk.outbox.flush()
    assert.deepEqual(kiosk.taken, [local.order_no], 'the one behind went')
    assert.deepEqual(kiosk.outbox.entries.map(e => e.order_no), [stuck.order_no])
    // A guest pays while the list is being sent.
    const card = guestOrder(cloud)
    const sending = kiosk.outbox.flush()
    await kiosk.outbox.add({ at: '', order_no: card.order_no, events: card.events, error: null })
    await sending
    assert.deepEqual(kiosk.outbox.entries.map(e => e.order_no), [stuck.order_no, card.order_no])
    assert.deepEqual(kiosk.disk.entries.map(e => e.order_no), [stuck.order_no, card.order_no], 'on the device too')
    cloud.s.down = false
    assert.ok(await kiosk.flushAll())
    await onceAndClosed(cloud, hub, stuck, ['gift_voucher'])
    await onceAndClosed(cloud, hub, local, ['card_external'])
    await onceAndClosed(cloud, hub, card, ['card_integrated'])
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('the kiosk restarted, the hub restarted and the internet down in between: every waiting order still arrives, once', async () => {
  const { cloud, dir, hub: first } = await rig()
  let hub = first
  try {
    const before = kioskOn(cloud, hub.port)
    const a = guestOrder(cloud)
    const b = guestOrder(cloud, { voucher: 500 })
    cloud.s.down = true
    await before.place(a)
    await before.place(b)
    assert.equal(before.disk.entries.length, 2)
    before.outbox.stop()
    // The hub goes off and on with the line still down.
    await hub.stop()
    hub = await hubOn(cloud, dir)
    const after = kioskOn(cloud, hub.port, { disk: before.disk })
    assert.equal(after.outbox.entries.length, 2, 'kept on the device')
    await after.outbox.flush()
    assert.equal(after.outbox.entries.length, 2)
    cloud.s.down = false
    assert.ok(await after.flushAll())
    await onceAndClosed(cloud, hub, a, ['card_integrated'])
    await onceAndClosed(cloud, hub, b, ['gift_voucher', 'card_integrated'])
    assert.equal(after.disk.entries.length, 0)
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('half in at the hub, then the kiosk goes straight to the cloud: one order, and the hub\'s own copies of its events change nothing', async () => {
  const { cloud, hub } = await rig()
  try {
    let straight = false
    const kiosk = kioskOn(cloud, hub.port, { straight: () => straight })
    const o = guestOrder(cloud, { voucher: 500 })
    // Uploads fail, so the hub still has the first events to send.
    cloud.s.uploadsFail = true
    assert.equal((await kiosk.place(o)).outcome, 'wait')
    assert.ok(hub.venue.status().to_send > 0)
    straight = true
    assert.ok(await kiosk.flushAll())
    cloud.s.uploadsFail = false
    await onceAndClosed(cloud, hub, o, ['gift_voucher', 'card_integrated'])
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('refused for good (the card machine never approved it): off the list, and the managers\' Refused changes have it', async () => {
  const { cloud, hub } = await rig()
  try {
    const kiosk = kioskOn(cloud, hub.port)
    const o = guestOrder(cloud, { approved: false })
    const pay = o.events.find(e => e.type === 'payment.added')
    assert.equal((await kiosk.place(o)).outcome, 'refused')
    await kiosk.outbox.flush()
    assert.deepEqual(kiosk.refused, [[o.order_no, 'card']])
    assert.equal(kiosk.outbox.entries.length, 0)
    assert.ok(cloud.s.rejections.has(pay.id))
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('a till is answered as before: its close is refused as still to pay, and what it did after a refused voucher is decided', async () => {
  const { cloud, hub } = await rig()
  try {
    const c = ulid()
    const l = line('Pad Thai', 1200)
    cloud.s.down = true
    await until(() => hub.venue.status().cloud_ok === false)
    const r = (await call(hub.port, 'POST', '/pos-api/events', { body: { events: [
      ev(T1, 'check.opened', { mode: 'counter', number: 1, order_no: 100 }, c), ev(T1, 'line.added', { line: l }, c),
      ev(T1, 'payment.added', { payment: { id: ulid(), tender: 'gift_voucher', amount: 1200, voucher_hold_id: uuid() } }, c),
      ev(T1, 'line.added', { line: line('Rice', 300) }, c), ev(T1, 'check.closed', {}, c),
    ] } })).json.results
    assert.deepEqual(r.map(x => x.ok), [true, true, false, true, false])
    assert.deepEqual([r[2].code, r[2].retry], ['voucher', true])
    assert.deepEqual([r[4].code, r[4].retry], ['balance', undefined])
    assert.ok(ANNA && HUB)
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('two answers from the cloud crossing: the older one never takes the payment back off the hub\'s copy', async () => {
  const { cloud, hub } = await rig()
  try {
    const o = guestOrder(cloud)
    const kiosk = kioskOn(cloud, hub.port)
    // Asked before the payment, answered after it.
    const pay = o.events.findIndex(e => e.type === 'payment.added')
    await kiosk.send(o.events.slice(0, pay))
    await until(() => hub.venue.status().pending === 0)
    const old = (await call(Number(cloud.api.split(':').pop()), 'GET', '/pos-api/hub/sync?since=1', { headers: { authorization: 'Device ' + HUB + '.hubsecret' } })).json
    assert.equal(old.reset, false)
    assert.ok(old.checks.some(c => c.id === o.id && !c.payments.length))
    const [paid] = await kiosk.send([o.events[pay]])
    assert.equal(paid.ok, true)
    await hub.venue.mirror.applyCloud(old)
    assert.equal(hub.venue.mirror.getCheck(o.id).payments.length, 1, 'still paid')
    assert.ok((await kiosk.send(o.events)).every(r => r.ok))
    await onceAndClosed(cloud, hub, o, ['card_integrated'])
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('the hub loses power just after the cloud took the payment: the close it had decided stands', async () => {
  const { cloud, dir, hub: first } = await rig({ snapshotMs: 600_000 })
  let hub = first
  try {
    const o = guestOrder(cloud)
    // The close reaches the hub, not the cloud.
    const close = o.events.at(-1)
    assert.ok((await kioskOn(cloud, hub.port).send(o.events.slice(0, -1))).every(r => r.ok))
    cloud.s.uploadsFail = true
    assert.ok((await kioskOn(cloud, hub.port).send([close])).every(r => r.ok), 'the kiosk was told it is in')
    // Off without its last save, and on again.
    const disk = Object.fromEntries(['venue.json', 'venue.log'].map(f => [f, fs.readFileSync(path.join(dir, f))]))
    await hub.stop()
    for (const [f, body] of Object.entries(disk)) fs.writeFileSync(path.join(dir, f), body)
    cloud.s.uploadsFail = false
    hub = await hubOn(cloud, dir)
    await onceAndClosed(cloud, hub, o, ['card_integrated'])
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})

test('to pay at the counter, with a reward the cloud can\'t decide now: nothing goes to the kitchen until all of it can', async () => {
  const { cloud, hub } = await rig()
  try {
    const checkId = ulid()
    const reward = { redemption_id: uuid(), reward: { kind: 'amount', value: 200, name: '2.00 off' } }
    const r = kioskOrder(config, [{ item_id: CURRY.id, qty: 1, selection: {} }], { device: KIOSK, checkId, newId: () => ulid(), number: 90, order_no: 990, send: true })
    assert.ok(r.ok, r.error)
    const events = [...r.events]
    events.splice(2, 0, { ...r.events[0], id: ulid(), type: 'discount.applied', payload: { discount: { id: ulid(), scope: 'check', type: 'amount', value: 200, name: reward.reward.name, loyalty_redemption_id: reward.redemption_id } } })
    cloud.s.down = true
    const out = await kioskOn(cloud, hub.port).send(events)
    assert.deepEqual(events.map((e, i) => [e.type, out[i].ok, !!out[i].retry]), [
      ['check.opened', true, false], ['line.added', true, false], ['discount.applied', false, true], ['lines.sent', false, true],
    ])
    assert.equal(orderOutcome(events, out).outcome, 'wait')
  } finally {
    await hub.stop()
    cloud.server.close()
  }
})
