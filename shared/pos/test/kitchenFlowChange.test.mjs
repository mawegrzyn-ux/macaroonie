// What a change to a kitchen flow does to the dishes (shared/pos/flowChange.js):
// worked out as the kitchen does it, said by dish, section and kind of order.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dishRoute } from '../kitchen.js'
import { changeLine, dishWords, flowChanges, flowHere, flowReaches, ordersToldApart, tooManyKinds, waysOf, wayWords, withSoldMenu } from '../flowChange.js'

const st = (id, name, kind, sort_order, more = {}) => ({ id, name, kind, sort_order, is_active: true, settings: {}, ...more })
const dish = (id, name, section_id, more = {}) => ({ id, name, section_id, ...more })
const setup = {
  kds_stations: [st('g', 'Grill', 'prep', 0), st('f', 'Fryer', 'prep', 1), st('c', 'Cold', 'prep', 2), st('p', 'Pass', 'expo', 3), st('t', 'Kitchen printer', 'printer', 4)],
  sections: [{ id: 's1', title: 'Mains' }, { id: 's2', title: 'Desserts' }],
  items: [dish('d1', 'Burger', 's1'), dish('d2', 'Steak', 's1'), dish('d3', 'Cheesecake', 's2'), dish('d4', 'Brownie', 's2'), dish('d5', 'Burger deal', 's1', { picks: [{ item_id: 'd1', section_id: 's1' }, { item_id: 'd3', section_id: 's2' }] })],
  order_types: [{ id: 'o1', name: 'Eat in', is_active: true }, { id: 'o2', name: 'Delivery', is_active: true }, { id: 'o3', name: 'Old', is_active: false }],
  revenue_streams: [{ id: 'r1', name: 'Bar' }],
  devices: [{ id: 'k1', kind: 'kiosk', name: 'Kiosk 1' }, { id: 'x', kind: 'kiosk', name: 'Gone', revoked_at: 'x' }, { id: 'h', kind: 'kds', name: 'Screen', settings: {} }],
}
const link = (from, to, targets = [], more = {}) => ({ from, to, targets, exclude: false, always: false, ...more })
const main = { links: [link(null, 'g'), link('g', 'p')], off_station_ids: [] }
const sec = id => [{ kind: 'section', id }], type = id => [{ kind: 'order_type', id }]
const lines = (before, after) => flowChanges(before, after, setup).map(c => changeLine(c, setup))

test('a section sent another way: who, where to and where from, a meal deal by its picks', () => {
  const after = { ...main, links: [...main.links, link(null, 'c', sec('s2')), link('c', 'p')] }
  assert.deepEqual(lines(main, after), [
    'Everything in Desserts (2 dishes): Cold, then Pass. Was: Grill, then Pass.',
    'Burger deal: Grill and Cold, then Pass. Was: Grill, then Pass.',
  ])
  assert.deepEqual(lines(main, main), [])
})

test('an order type named: only those orders are said; an order can have no type; what the same links name is one kind', () => {
  const after = { ...main, links: [...main.links, link(null, 'f', type('o2')), link('f', 'p')] }
  assert.deepEqual(lines(main, after), ['Every dish (Delivery orders): Fryer, then Pass. Was: Grill, then Pass.'])
  assert.deepEqual(ordersToldApart(after.links, setup).map(w => w.words), ['Delivery orders', 'other orders'])
  assert.deepEqual(ordersToldApart([link(null, 'f', [...type('o1'), ...type('o2')])], setup).map(w => w.words), ['Eat in and Delivery orders', 'orders with no type'])
  // Named by different links they can go different ways; one no longer used still counts while it is named.
  assert.deepEqual(ordersToldApart([link(null, 'f', type('o1')), link(null, 'g', type('o3'))], setup).map(w => w.words), ['Eat in orders', 'Old orders', 'other orders'])
  assert.deepEqual(lines(main, { ...main, links: [link(null, 'g', [...type('o1'), ...type('o2')]), link('g', 'p')] }), ['Every dish (orders with no type): no station. Was: Grill, then Pass.'])
  const both = ordersToldApart([link(null, 'f', type('o2')), link(null, 'g', [{ kind: 'device', id: 'k1' }])], setup)
  assert.deepEqual(both.map(w => w.words), ['Delivery orders sent from Kiosk 1', 'Delivery orders sent from anywhere else', 'other orders sent from Kiosk 1', 'other orders sent from anywhere else'])
})

test('a dish left on no kitchen screen is lost; a printer alone is no screen', () => {
  const after = { ...main, links: [link(null, 'g', sec('s1')), link('g', 'p'), link(null, 't')] }
  const changes = flowChanges(main, after, setup)
  const sweet = changes.find(c => c.dishes.some(d => d.id === 'd3'))
  assert.deepEqual([sweet.lost, sweet.now, sweet.was], [true, 'prints at Kitchen printer', 'Grill, then Pass'])
  assert.equal(changes.find(c => c.dishes.some(d => d.id === 'd1')).lost, false)
  assert.match(lines(main, { links: [], off_station_ids: [] })[0], /^Every dish: no station\. Was: Grill, then Pass\.$/)
})

test('a station left out takes nothing; one switched off is skipped, as in the kitchen', () => {
  assert.deepEqual(Object.keys(flowHere({ ...main, off_station_ids: ['f'] }, setup).stations), ['g', 'c', 'p', 't'])
  const shut = { ...setup, kds_stations: setup.kds_stations.map(s => (s.id === 'g' ? { ...s, is_active: false } : s)) }
  assert.deepEqual(waysOf(setup.items[0], main, shut), [{ when: '', way: 'Pass', seen: true }])
  // At a venue on a shared flow too, and one in use counts before one of the same name switched off.
  const shared = { shared: true, boxes: [{ id: 'b1', name: 'Grill', kind: 'prep' }, { id: 'b2', name: 'Pass', kind: 'expo' }], links: [link(null, 'b1'), link('b1', 'b2')] }
  assert.deepEqual(waysOf(setup.items[0], shared, shut)[0].way, 'Pass')
  assert.deepEqual(waysOf(setup.items[0], shared, { ...shut, kds_stations: [...shut.kds_stations, st('g2', 'Grill', 'prep', 9)] })[0].way, 'Grill, then Pass')
})

test('a shared flow goes by this venue\'s station names', () => {
  const shared = { shared: true, boxes: [{ id: 'b1', name: 'GRILL', kind: 'prep' }, { id: 'b2', name: 'Salads', kind: 'prep' }], links: [link(null, 'b1'), link(null, 'b2', sec('s2'))] }
  assert.deepEqual(waysOf(setup.items[0], shared, setup), [{ when: '', way: 'Grill', seen: true }])
  // No Salads here: its link is left out, and the desserts stay at the grill.
  assert.deepEqual(waysOf(setup.items[2], shared, setup), [{ when: '', way: 'Grill', seen: true }])
})

test('many tills and types named: every mix is looked at, as what the same links name is one', () => {
  const tills = Array.from({ length: 13 }, (_, i) => ({ id: 'v' + i, kind: 'terminal', name: 'Till ' + i }))
  const types = Array.from({ length: 5 }, (_, i) => ({ id: 't' + i, name: 'Type ' + i, is_active: true }))
  const at = { ...setup, devices: tills, order_types: types }
  const after = { ...main, links: [link(null, 'g', tills.slice(0, 12).map(t => ({ kind: 'device', id: t.id })), { exclude: true }), link(null, 'c', types.slice(0, 4).map(t => ({ kind: 'order_type', id: t.id })), { exclude: true })] }
  const lost = flowChanges({ ...main, links: [link(null, 'g'), link(null, 'c')] }, after, at).filter(c => c.lost)
  assert.deepEqual(lost.map(c => c.when), ['Type 0, Type 1, Type 2 and Type 3 orders sent from Till 0, Till 1, Till 2 and 9 more'])
  assert.equal(tooManyKinds([main, after], at), false)
  // Each till in a link of its own, and each type: too many mixes, and it is said that it is.
  const each = { ...main, links: [...tills.slice(0, 12).map((t, i) => link(null, i % 2 ? 'g' : 'c', [{ kind: 'device', id: t.id }])), ...types.map(t => link('g', 'p', type(t.id))), ...tills.map(t => link('c', 'p', [{ kind: 'device', id: t.id }])), ...types.map(t => link('c', 'p', type(t.id))), link(null, 'f', [{ kind: 'revenue_stream', id: 'r1' }]), link(null, 't', [{ kind: 'revenue_stream', id: 'r2' }])] }
  assert.equal(tooManyKinds([each], { ...at, revenue_streams: [...setup.revenue_streams, { id: 'r2', name: 'Terrace' }] }), true)
})

test('a way in words says what the way is: who waits for whom, a Splitter, when a printer prints', () => {
  const at = { ...setup, kds_stations: [...setup.kds_stations, st('s', 'Line splitter', 'balance', 5), st('w', 'Wok', 'prep', 6)] }
  const say = (a, b) => flowChanges({ links: a }, { links: b }, at).map(c => changeLine(c, at))
  const grill = [link(null, 'g'), link('g', 'p')]
  assert.deepEqual(say([...grill, link(null, 't')], [...grill, link('p', 't')]), ['Every dish: Grill, then Pass; prints at Kitchen printer after Pass. Was: Grill, then Pass; prints at Kitchen printer.'])
  assert.deepEqual(say([...grill, link(null, 'c', [], { always: true }), link('c', 'p')], [...grill, link(null, 'c', [], { always: true })]), ['Every dish: Grill, then Pass; also Cold. Was: Grill and Cold, then Pass.'])
  assert.deepEqual(say(grill, [link(null, 's'), link('s', 'g'), link('s', 'w'), link('g', 'p'), link('w', 'p')]), ['Every dish: Line splitter, then Grill or Wok, then Pass. Was: Grill, then Pass.'])
  const stations = flowHere({ links: [] }, at).stations
  assert.equal(wayWords({ s: ['start'], g: ['s'], w: ['s'], p: ['g'] }, stations), 'Line splitter, then Grill, then Pass; or Line splitter, then Wok')
  assert.equal(wayWords({ g: ['start'], f: ['start'], c: ['start'], p: ['g', 'f'] }, stations), 'Grill and Fryer, then Pass; also Cold')
  assert.equal(wayWords({ g: ['start'], p: ['start', 'g'], t: ['start', 'p'] }, stations), 'Grill, then Pass; also straight to Pass; prints at Kitchen printer at once and after Pass')
  // The same words for another way are still a change.
  const two = { ...at, kds_stations: [...at.kds_stations, st('g2', 'Grill', 'prep', 7)] }
  assert.deepEqual(flowChanges({ links: [link(null, 'g')] }, { links: [link(null, 'g2')] }, two).map(c => changeLine(c, two)), ['Every dish: still Grill, but joined up another way.'])
})

test('a dish typed in by hand and what is typed in for a deal are looked at too', () => {
  const at = { ...setup, items: [...setup.items.slice(0, 4), dish('d6', 'Kids deal', 's1', { picks: [{ item_id: 'd1', section_id: 's1' }, { item_id: null, section_id: null }] })] }
  const named = ids => [{ kind: 'section', id: 's2' }, ...ids.map(id => ({ kind: 'item', id }))]
  const [c, ...more] = flowChanges(main, { ...main, links: [link(null, 'g', named(['d1', 'd2'])), link('g', 'p')] }, at)
  assert.deepEqual([changeLine(c, at), c.lost, more.length], ['What is typed in for Kids deal and dishes typed in by hand: no station. Was: Grill, then Pass.', true, 0])
  const menu = flowChanges(main, { ...main, links: [...main.links, link(null, 'c', [...sec('s1'), ...sec('s2')])] }, at)
  assert.deepEqual(menu.map(x => changeLine(x, at)), ['Every dish on the menu: Cold. Was: Grill, then Pass.'])
})

test('seen means a kitchen screen shows it: a station with none is dark, and lost when it is the only one', () => {
  const at = { ...setup, devices: [{ id: 'h', kind: 'kds', name: 'Screen', settings: { station_ids: ['g', 'p'] } }] }
  const to = more => flowChanges(main, { ...main, links: [...main.links, link(null, 'c', sec('s2')), ...more] }, at)[0]
  assert.deepEqual([to([]).lost, to([]).dark], [true, ['Cold']])
  assert.deepEqual([to([link('c', 'p')]).lost, to([link('c', 'p')]).dark], [false, ['Cold']])
  // No kitchen screens at all yet: nothing to say about them.
  const none = flowChanges(main, { ...main, links: [...main.links, link(null, 'c', sec('s2'))] }, { ...setup, devices: [] })[0]
  assert.deepEqual([none.lost, none.dark], [false, []])
})

test('does anything reach the kitchen: past a station switched off, and not where nobody works', () => {
  const shut = id => ({ ...setup, kds_stations: setup.kds_stations.map(s => (s.id === id ? { ...s, is_active: false } : s)) })
  assert.deepEqual([flowReaches(main, setup), flowReaches(main, shut('g')), flowReaches({ links: [] }, setup)], [true, true, false])
  assert.equal(flowReaches({ links: [link(null, 'g')] }, shut('g')), false, 'nothing after it')
  assert.equal(flowReaches({ links: [link(null, 't')] }, setup), true, 'a printer is enough')
  assert.equal(flowReaches({ links: [link(null, 'z')] }, { ...setup, kds_stations: [st('z', 'Sleeper', 'sleeper', 1)] }), false)
})

test('the dishes as the tills send them: the live menu, then what the draft alone has', () => {
  const live = [{ id: 'm', sections: [
    { id: 's1', title: 'Mains', items: [{ id: 'd1', name: 'Burger', item_type: 'food' }, { id: 'd3', name: 'Cheesecake', item_type: 'food' }, { id: 'old', name: 'Pie', item_type: 'food' }, { id: 'mug', name: 'Mug', item_type: 'goods' }] },
  ] }]
  const at = withSoldMenu({ ...setup, items: [...setup.items.slice(0, 4), dish('mug', 'Mug', 's1')] }, live)
  assert.deepEqual(at.items.map(i => [i.name, i.section_id]), [['Burger', 's1'], ['Cheesecake', 's1'], ['Pie', 's1'], ['Steak', 's1'], ['Brownie', 's2']])
  assert.deepEqual(at.moved, [{ name: 'Cheesecake', from: 's1', to: 's2' }])
})

test('random flows: every dish of every order that goes another way is in a group, and no other', () => {
  let n = 20270101
  const rand = k => { n = (n * 1103515245 + 12345) % 2147483648; return Math.floor(n / 65536) % k }
  const at = { ...setup, devices: [{ id: 'k1', kind: 'kiosk', name: 'Kiosk 1' }, { id: 'k2', kind: 'terminal', name: 'Till 1' }, { id: 'h', kind: 'kds', name: 'Screen', settings: { station_ids: ['g', 'p'] } }] }
  const names = [['item', at.items.map(i => i.id)], ['section', ['s1', 's2']], ['order_type', ['o1', 'o2', 'o3']], ['device', ['k1', 'k2']], ['revenue_stream', ['r1']]]
  const targets = () => Array.from({ length: rand(3) }, () => { const [kind, ids] = names[rand(names.length)]; return { kind, id: ids[rand(ids.length)] } })
  const draw = () => ({ off_station_ids: rand(5) ? [] : ['f'], links: [['', 'g'], ['', 'f'], ['', 'c'], ['', 't'], ['g', 'p'], ['f', 'p'], ['c', 'p'], ['f', 'g'], ['p', 't']].filter(() => rand(3)).map(([a, b]) => link(a || null, b, targets(), { exclude: !rand(4), always: !rand(5) })) })
  const orders = ['o1', 'o2', 'o3', null].flatMap(order_type_id => ['k1', 'k2', null].flatMap(device_id => ['r1', null].map(revenue_stream_id => ({ order_type_id, device_id, revenue_stream_id }))))
  const dishes = [...at.items.map(i => ({ id: i.id, dish: { item_id: i.id, section_id: i.section_id }, picks: i.picks })), { id: 'typed in', dish: { item_id: null, section_id: null } }]
  const key = r => JSON.stringify(Object.keys(r).sort().map(id => [id, [...r[id]].sort()]))
  const onScreen = r => !!(r.g || r.p)
  const works = (r, cfg) => Object.keys(r).some(id => ['prep', 'expo', 'printer'].includes(cfg.stations[id].kind))
  let moved = 0, lost = 0
  const base = at.kds_stations
  for (let i = 0; i < 400; i++) {
    // Now and then a station or two switched off.
    at.kds_stations = base.map(s => ({ ...s, is_active: !!rand(6) }))
    const before = draw(), after = draw(), a = flowHere(before, at), b = flowHere(after, at), groups = flowChanges(before, after, at)
    let any = false
    for (const d of dishes) {
      const ways = orders.map(o => [dishRoute(d.dish, o, a, d.picks), dishRoute(d.dish, o, b, d.picks)]), mine = groups.filter(g => g.dishes.some(x => x.id === d.id))
      const other = ways.filter(([x, y]) => key(x) !== key(y))
      // Each way it takes is said, before and after, and nothing else; "all orders" only when it is all of them.
      const words = new Set(other.map(([x, y]) => wayWords(x, a.stations) + ' > ' + wayWords(y, b.stations)))
      assert.deepEqual(new Set(mine.map(g => g.was + ' > ' + g.now)), words, JSON.stringify([d.id, before, after]))
      assert.ok(mine.every(g => g.when) || other.length === ways.length, 'not every order')
      assert.equal(mine.some(g => g.lost), other.some(([x, y]) => onScreen(x) && !onScreen(y)), 'lost')
      moved += words.size; lost += mine.filter(g => g.lost).length; any ||= other.length > 0
    }
    assert.equal(groups.length > 0, any)
    assert.equal(flowReaches(after, at), dishes.some(d => orders.some(o => works(dishRoute(d.dish, o, b, d.picks), b))))
  }
  assert.ok(moved > 2000 && lost > 200, 'the flows drawn do differ: ' + moved + ', ' + lost)
})

test('many dishes in few words', () => {
  const many = { ...setup, items: [...setup.items, ...'abcdefg'.split('').map(x => dish(x, 'Dish ' + x, 's3'))] }
  assert.equal(dishWords(many.items.slice(5, 11), many), 'Dish a, Dish b, Dish c, Dish d and 2 more dishes')
  assert.equal(dishWords([many.items[2], many.items[3], many.items[0]], many), 'Everything in Desserts (2 dishes) and Burger')
})
