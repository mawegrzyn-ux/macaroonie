import test from 'node:test'
import assert from 'node:assert/strict'
import { askLines, askState, changeProblem, askEntry, kitchenNeeds, supplyProblem } from '../centralKitchen.js'

const line = (item_id, qty_base) => ({ item_id, qty_base })
const t = (status, ...lines) => ({ status, lines: lines.map(([item_id, qty_base, received_base = null]) => ({ item_id, qty_base, received_base })) })

test('sent and arrived are the transfers\' sums; of a cancelled one only what had arrived', () => {
  const state = (ask, trs) => { const l = askLines([line('a', 5000)], trs); return [askState(ask, l, trs), l[0].sent_base, l[0].arrived_base, l[0].to_send_base] }
  assert.deepEqual(state({}, []), ['asked', 0, 0, 5000])
  assert.deepEqual(state({}, [t('sent', ['a', 3000])]), ['part_sent', 3000, 0, 2000])
  assert.deepEqual(state({}, [t('sent', ['a', 6000])]), ['on_way', 6000, 0, 0], 'more than asked owes nothing')
  assert.deepEqual(state({ closed_at: 'x' }, [t('received', ['a', 4000, 3000])]), ['arrived', 4000, 3000, 1000])
  assert.deepEqual(state({}, [t('cancelled', ['a', 5000, 3000])]), ['part_sent', 3000, 3000, 2000])
  assert.deepEqual(state({}, [t('cancelled', ['a', 5000])]), ['asked', 0, 0, 5000])
  assert.deepEqual(state({ closed_at: 'x' }, []), ['not_coming', 0, 0, 5000])
  assert.equal(state({ cancelled_at: 'x' }, [])[0], 'cancelled')
})

test('the venue changes it until the time to ask by, or until some was sent', () => {
  const s = { delivery_days: [2], lead_days: 1, cutoff_time: '15:00' }
  const l = askLines([line('a', 5)], [])
  assert.equal(changeProblem({ day: '2026-12-29' }, l, s, { date: '2026-12-28', time: '14:59' }), null)
  assert.match(changeProblem({ day: '2026-12-29' }, l, s, { date: '2026-12-28', time: '15:00' }, 'Prep HQ'), /Ring Prep HQ/)
  assert.match(changeProblem({ day: '2026-12-29' }, askLines([line('a', 5)], [t('sent', ['a', 1])]), s, { date: '2026-12-20', time: '09:00' }), /sent some/)
  assert.match(changeProblem({ day: '2026-12-29', transfers: [t('sent', ['b', 1])] }, l, s, { date: '2026-12-20', time: '09:00' }), /sent some/, 'something else in its place')
  assert.equal(changeProblem({ day: '2026-12-30' }, l, s, { date: '2026-12-28', time: '09:00' }), null, 'its days changed since: still theirs to change')
})

test('what to make: what is kept back, what is there, and batches in batches', () => {
  const partsOf = (id, q) => (id === 'marinade' ? [{ item_id: 'sauce', qty_base: q / 2 }] : [])
  const rows = Object.fromEntries(kitchenNeeds({
    need: new Map([['marinade', 10000], ['sauce', 1000], ['rice', 4000]]), keep: new Map([['sauce', 500], ['stock', 2000]]),
    hand: new Map([['marinade', 2000], ['sauce', 1500], ['rice', null], ['stock', 5000]]), partsOf,
  }).map(r => [r.item_id, r]))
  assert.equal(rows.marinade.to_make_base, 8000)
  assert.deepEqual([rows.sauce.for_batches_base, rows.sauce.to_make_base], [4000, 4000])
  assert.deepEqual([rows.rice.count_first, rows.rice.to_make_base], [true, null], 'never counted: no figure')
  assert.equal(rows.stock, undefined, 'enough kept back, nothing asked')
  assert.equal(kitchenNeeds({ need: new Map([['a', 5000]]), hand: new Map([['a', -3000]]) })[0].count_first, true)
  assert.equal(kitchenNeeds({ need: new Map(), keep: new Map([['a', 5]]), hand: new Map([['a', -1]]) })[0].count_first, true, 'kept back and below zero')
  assert.equal(kitchenNeeds({ need: new Map(), keep: new Map([['a', 5]]), hand: new Map([['a', 2]]) })[0].to_make_base, 3)
  assert.deepEqual([askEntry({ to_send_base: 5 }, 3), askEntry({ to_send_base: 5 }, null), askEntry({ to_send_base: 5 }, -1)], [3, 5, 0])
})

test('one kitchen for an item at a venue, and never round in a circle', () => {
  const k = (venue_id, items, venues) => ({ venue_id, name: venue_id, items, venues })
  assert.equal(supplyProblem([k('A', ['x'], ['B', 'C']), k('B', ['y'], ['A', 'C'])]), null)
  assert.match(supplyProblem([k('A', ['x'], ['C']), k('B', ['x'], ['C'])]), /from one kitchen/)
  assert.match(supplyProblem([k('A', ['x'], ['A'])]), /itself/)
  assert.match(supplyProblem([k('A', ['x'], ['B']), k('B', ['x'], ['C']), k('C', ['x'], ['A'])]), /circle/)
  assert.equal(supplyProblem([k('A', ['x'], ['B']), k('B', ['x'], ['C'])]), null, 'a kitchen supplied by another passes it on')
})
