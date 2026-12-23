// The kiosk's paid orders still to send (shared/pos/orderOutbox.js): what the
// answers to an order mean, and the list's own sending: nothing lost, one
// order never holding up another, passes further apart while nothing gets
// through. The same list against the real hub: hub/test/kiosk-orders.test.mjs.
// Run: node --test shared/pos/test

import test from 'node:test'
import assert from 'node:assert/strict'
import { createOrderOutbox, orderOutcome, forNow, OUTBOX_WAITS_MS, OUTBOX_OFFLINE_MS } from '../orderOutbox.js'

const EV = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const ok = id => ({ id, ok: true })
const no = (id, extra = {}) => ({ id, ok: false, error: 'No: ' + id, code: 'x', ...extra })

test('orderOutcome: taken, refused for good, or not decided yet', () => {
  assert.equal(orderOutcome(EV, EV.map(e => ok(e.id))).outcome, 'taken')
  assert.equal(orderOutcome(EV, EV.map(e => ({ ...ok(e.id), duplicate: true }))).outcome, 'taken', 'sent again: it was in already')
  assert.deepEqual(orderOutcome(EV, [ok('a'), no('b'), ok('c')]), { outcome: 'refused', error: 'No: b', code: 'x' })
  assert.equal(orderOutcome(EV, [ok('a'), no('b', { duplicate: true }), ok('c')]).outcome, 'refused', 'a refusal given again is still one')
  assert.deepEqual(orderOutcome(EV, [ok('a'), no('b', { retry: true }), no('c', { retry: true })]), { outcome: 'wait', error: 'No: b', code: 'x' })
  assert.equal(orderOutcome(EV, [no('a'), no('b', { retry: true }), ok('c')]).outcome, 'wait', 'the payment may be the one waiting')
  assert.equal(orderOutcome(EV, [ok('a'), ok('b')]).outcome, 'wait', 'an event nobody answered')
  assert.equal(orderOutcome(EV, null).outcome, 'wait')
  assert.equal(forNow(no('a', { retry: 'yes' })), false)
  assert.equal(forNow({ id: 'a', ok: true, retry: true }), false)
})

/** The list with a clock of its own: tick() runs the next timer and returns its wait. */
function rig(answer, opts = {}) {
  const log = { saved: [], sent: [], taken: [], refused: [], failed: [] }
  let timer = null
  const box = createOrderOutbox({
    send: async events => { log.sent.push(events[0].id); return answer(events, log) },
    save: async list => { log.saved.push(list.map(e => e.order_no)) },
    taken: e => log.taken.push(e.order_no), refused: (e, r) => log.refused.push([e.order_no, r.code]), failed: e => log.failed.push(e.message),
    setTimer: (fn, ms) => (timer = { fn, ms }), clearTimer: t => { if (t && t === timer) timer = null },
    ...opts,
  })
  return { box, log, due: () => timer?.ms ?? null, async tick() { const t = timer; timer = null; t.fn(); await box.flush() } }
}
const order = n => ({ at: '', order_no: n, events: [{ id: 'o' + n }, { id: 'p' + n }], error: null })
const all = events => events.map(e => ok(e.id))
const later = events => events.map(e => no(e.id, { retry: true }))

test('passes get further apart while nothing gets through, and start again quickly once something does', async () => {
  let up = false
  const { box, log, due, tick } = rig(e => (up ? all(e) : later(e)))
  box.start()
  await box.add(order(1))
  const waits = []
  for (let i = 0; i < 7; i++) { waits.push(due()); await tick() }
  assert.deepEqual(waits, [3000, 5000, 10000, 20000, 30000, 30000, 30000])
  assert.equal(OUTBOX_WAITS_MS.at(-1), 30000)
  assert.equal(box.entries[0].error, 'No: o1', 'why it waits, for the staff panel')
  await box.add(order(2))
  assert.equal(due(), 3000, 'another order: soon again')
  box.soon()
  assert.equal(due(), 0, 'the connection is back')
  up = true
  await tick()
  assert.deepEqual(log.taken, [1, 2])
  assert.equal(due(), null, 'nothing left, nothing to wait for')
  assert.deepEqual(log.saved.at(-1), [])
})

test('an order added while the list is being sent is kept, and one that waits never holds up the next', async () => {
  let release
  const gate = new Promise(r => { release = r })
  const { box, log } = rig(async e => { if (e[0].id === 'o1') await gate; return e[0].id === 'o2' ? later(e) : all(e) })
  box.load([order(1), order(2), order(3)])
  const pass = box.flush()
  assert.equal(box.flush(), pass, 'one pass at a time')
  await box.add(order(4))
  release()
  await pass
  assert.deepEqual(log.taken, [1, 3])
  assert.deepEqual(box.entries.map(e => e.order_no), [2, 4])
  assert.deepEqual(log.saved.at(-1), [2, 4], 'on the device too')
})

test('no answer stops the pass; an error answer for one order only passes it by; refused for good leaves the list', async () => {
  const off = Object.assign(new Error('No connection'), { offline: true })
  let mode = 'off'
  const { box, log, due } = rig(e => {
    if (mode === 'off') throw off
    if (e[0].id === 'o1') throw Object.assign(new Error('Bad gateway'), { status: 502 })
    if (e[0].id === 'o2') return e.map(x => no(x.id))
    return all(e)
  }, { online: () => mode !== 'off' })
  box.load([order(1), order(2), order(3)])
  box.start()
  await box.flush()
  assert.deepEqual(log.sent, ['o1'], 'nobody there: the rest not tried')
  assert.equal(box.entries.length, 3)
  assert.equal(due(), OUTBOX_OFFLINE_MS)
  mode = 'on'
  await box.flush()
  assert.deepEqual(log.refused, [[2, 'x']])
  assert.deepEqual(log.taken, [3])
  assert.deepEqual(box.entries.map(e => e.order_no), [1], 'an error is no answer: it stays')
  assert.deepEqual(log.failed, ['No connection', 'Bad gateway'])
})

test('a removed kiosk (401) stops; stopped, nothing is sent by itself; a list read back from the device goes on as it was', async () => {
  const { box, log, due } = rig(() => { throw Object.assign(new Error('Not paired'), { status: 401 }) })
  box.load([order(1), order(2)])
  await box.flush()
  assert.deepEqual(log.sent, ['o1'])
  assert.equal(due(), null, 'never started: no timer')
  box.start()
  assert.equal(due(), 0)
  box.stop()
  assert.equal(due(), null)
  const kept = JSON.parse(JSON.stringify(box.entries))
  const next = rig(all)
  next.box.load([...kept, { events: [] }, null])
  assert.equal(next.box.entries.length, 2, 'only orders')
  await next.box.flush()
  assert.deepEqual(next.log.taken, [1, 2])
  assert.deepEqual(next.log.sent, ['o1', 'o2'], 'the same events')
})
