// The office's Kitchen screens and Kitchen flow designer, redrawn (Counter
// step 11): what a screen shows, what a station does and a whole flow in words
// (components/pos/kitchenWords.js). The words follow the kitchen's own rule for
// which link a dish takes (nextStations() in shared/pos/kitchen.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as words from '../../admin/src/components/pos/kitchenWords.js'
import { nextStations, KIND_LABELS } from '../../shared/pos/kitchen.js'

const lk = {
  items: { pad: { name: 'Pad Thai' }, fries: { name: 'Fries' } },
  sections: { noodles: { title: 'Noodles' } },
  streams: { bar: { name: 'Bar' } }, types: { del: { name: 'Delivery' }, eat: { name: 'Eat in' } }, devices: { t1: { name: 'Till 1' } },
}
const link = (from, to, targets = [], more = {}) => ({ key: (from || 'in') + '>' + to, from, to, targets, exclude: false, always: false, ...more })
const boxes = [
  { id: 'grill', name: 'Grill', kind: 'prep' }, { id: 'wok', name: 'Wok', kind: 'prep' }, { id: 'wait', name: 'Delivery wait', kind: 'sleeper', settings: { delay_mins: 10 } },
  { id: 'share', name: 'Wok share', kind: 'balance' }, { id: 'pass', name: 'Pass', kind: 'expo' }, { id: 'run', name: 'Runner', kind: 'runner' },
  { id: 'orb', name: 'ORB 1', kind: 'board' }, { id: 'print', name: 'Grill tickets', kind: 'printer' }, { id: 'cook', name: 'Cooking', kind: 'setter' },
]
const nameOf = id => boxes.find(b => b.id === id)?.name
const kindOf = id => boxes.find(b => b.id === id)?.kind
const goes = (links, box = { kind: 'start' }) => words.goesWords(links, { box, nameOf, kindOf, lk })

test('the page says whether the screens work, and which flow the dishes follow', () => {
  const now = Date.parse('2026-12-23T18:00:00Z')
  const stations = [{ kind: 'prep' }, { kind: 'expo' }, { kind: 'sleeper' }]
  const seen = mins => ({ kind: 'kds', name: 'Grill screen', paired: true, last_seen_at: new Date(now - mins * 60_000).toISOString() })
  const say = (screens, more = {}) => words.kitchenSentence({ screens, stations, flow: 'Main flow', ...more }, now)
  assert.equal(say([seen(1)]), 'Grill screen is working. Dishes follow Main flow.')
  assert.equal(say([seen(1), seen(2)]), 'Both kitchen screens are working. Dishes follow Main flow.')
  assert.match(say([seen(180)]), /Grill screen was last seen 3 hours ago\. Dishes follow Main flow\.$/)
  assert.equal(say([]), '2 stations and no kitchen screen yet. Dishes follow Main flow.')
  assert.equal(say([], { stations: [{ kind: 'sleeper' }] }), 'Nothing set up yet. Start with your stations, then add a screen for each.')
})

test('a screen in a line', () => {
  const st = [{ id: 'a', name: 'Grill' }, { id: 'b', name: 'Pass' }]
  assert.equal(words.screenLine({ settings: { station_ids: ['a', 'b'], kds_design_id: 'd' } }, st, [{ id: 'd', name: 'Big words' }]),
    'Shows Grill and Pass and opens on the tickets. Its design is Big words.')
  assert.equal(words.screenLine({ settings: { view: 'on_order', station_ids: ['gone'], kds_design_id: 'gone' } }, st, []), 'Shows every station and opens on the On order counts.')
})

test('a station in sentences, by its kind', () => {
  const setup = { order_types: [{ id: 'del', name: 'Delivery' }], kds_stations: [{ id: 'w2', name: 'Wok 2' }] }
  const line = (kind, settings, more) => words.stationLine({ name: 'Cooking', kind, settings }, setup, more)
  assert.equal(line('prep', { target_mins: 8, late_mins: 12, extra_mins: 1, summary_groups: [{ name: 'Wings' }] }), 'Tickets turn amber after 8 minutes and red after 12. 1 minute extra for every dish. Counts Wings.')
  assert.match(line('expo', { target_mins: 1, late_mins: 2 }), /after 1 minute and red after 2\. Ticked dishes wait for READY\.$/)
  assert.match(line('runner', { target_mins: 8, late_mins: 9, bump_when_checked: true }), /Ticking off the last dish finishes the ticket\.$/)
  assert.equal(line('balance', { share_mode: 'pieces', split_above: null }), 'Each ticket goes to the station with the fewest pieces still to cook. A ticket stays on one station.')
  assert.match(line('balance', { share_mode: 'speed', split_above: 10, rush_type_id: 'del', rush_station_id: 'w2', rush_count: 5 }),
    /done soonest.* Tickets over 10 pieces are shared out\. From 5 waiting Delivery orders, those go to Wok 2 and every other order to the other stations\.$/)
  assert.equal(line('sleeper', { delay_mins: 10 }), 'Holds every dish that reaches it for 10 minutes.')
  assert.match(line('sleeper', { delay_mins: 15, hold_mode: 'together' }), /finishes together, 15 minutes at most\.$/)
  assert.equal(line('setter', { status_look: 'light' }), 'Guests see "Cooking" once a dish passes it, shown as a traffic light.')
  assert.equal(line('printer', {}), 'No printer picked, so nothing prints yet.')
  assert.equal(line('printer', {}, { printer: 'Kitchen 1', design: { name: 'Slips', prints: 'a slip for each dish' } }), 'Prints on Kitchen 1. Its own ticket design, Slips: a slip for each dish.')
})

test('every kind of box says what it is for, and what one of it does', () => {
  for (const kind of Object.keys(KIND_LABELS)) {
    assert.ok(words.KIND_DOES[kind] && words.KIND_MORE[kind], kind)
    assert.ok(words.boxWords({ kind, name: 'X', settings: {} }), kind)
  }
  assert.equal(words.boxWords(boxes[2]), 'Holds dishes for 10 minutes')
  assert.equal(words.boxWords({ kind: 'sleeper', settings: { hold_mode: 'together' } }), 'Holds dishes so they finish together')
  assert.equal(words.boxWords(boxes[8]), 'Tells guests: Cooking')
  assert.equal(words.boxWords(boxes[7], { printer: 'Kitchen 1' }), 'Prints on Kitchen 1')
  assert.equal(words.boxWords(boxes[0], { here: false }), 'This venue has no Grill')
  assert.equal(words.boxWords({ ...boxes[0], is_active: false }), 'Switched off: dishes skip it, and nobody is asked to make them')
})

test('where dishes go on to, the closest link first', () => {
  const links = [
    link(null, 'grill'), link(null, 'wait', [{ kind: 'order_type', id: 'del' }]), link(null, 'share', [{ kind: 'item', id: 'pad' }]), link(null, 'print', [], { always: true }),
  ]
  assert.deepEqual(goes(links), ['Pad Thai goes to Wok share.', 'Of the rest, Delivery orders go to Delivery wait.', 'Everything else goes to Grill.', 'Every dish prints at Grill tickets.'])
  // As the kitchen itself sends them.
  const cfg = { flow: links, stations: Object.fromEntries(boxes.map(b => [b.id, b])) }
  assert.deepEqual(nextStations(null, { item_id: 'pad', order_type_id: 'del' }, cfg).sort(), ['print', 'share'])
  assert.deepEqual(nextStations(null, { item_id: 'fries', order_type_id: 'del' }, cfg).sort(), ['print', 'wait'])
  assert.deepEqual(nextStations(null, { item_id: 'fries', order_type_id: 'eat' }, cfg).sort(), ['grill', 'print'])
})

test('links alike are one sentence, and nothing says the rest when nothing came before', () => {
  const pass = { kind: 'expo' }
  assert.deepEqual(goes([link('pass', 'orb'), link('pass', 'run')], pass), ['Every dish goes on to ORB 1 and Runner.'])
  assert.deepEqual(goes([link('pass', 'run', [{ kind: 'order_type', id: 'eat' }]), link('pass', 'orb')], pass), ['Eat in orders go on to Runner.', 'Everything else goes on to ORB 1.'])
  assert.deepEqual(goes([link(null, 'grill', [{ kind: 'item', id: 'pad' }], { exclude: true })]), ['Everything but Pad Thai goes to Grill.'])
  assert.deepEqual(goes([link(null, 'wok', [{ kind: 'item', id: 'pad' }, { kind: 'device', id: 't1' }]), link(null, 'grill')]), ['Pad Thai and dishes sent from Till 1 go to Wok.', 'Everything else goes to Grill.'])
  assert.deepEqual(goes([link(null, 'grill'), link(null, 'wok', [{ kind: 'section', id: 'noodles' }], { always: true })]), ['Every dish goes to Grill.', 'Dishes from Noodles also go to Wok.'])
  assert.deepEqual(goes([link('share', 'grill'), link('share', 'wok')], { kind: 'balance' }), ['Each ticket goes to Grill or Wok.'])
  assert.deepEqual(goes([]), [])
})

test('the words on a link', () => {
  const some = link(null, 'wok', [{ kind: 'item', id: 'pad' }])
  assert.equal(words.linkLabel(link(null, 'grill'), lk), 'Every dish')
  assert.equal(words.linkLabel(link(null, 'grill'), lk, { siblings: [some] }), 'Everything else')
  assert.equal(words.linkLabel(some, lk), 'Pad Thai')
  assert.equal(words.linkLabel({ ...some, exclude: true }, lk), 'All but Pad Thai')
  assert.equal(words.linkLabel(link(null, 'print', [], { always: true }), lk, { siblings: [some] }), 'Always every dish')
  assert.equal(words.linkLabel(link(null, 'wok', [{ kind: 'item', id: 'pad' }, { kind: 'item', id: 'fries' }, { kind: 'order_type', id: 'del' }]), lk), 'Pad Thai and 2 more')
  assert.equal(words.linkLabel(some, lk, { shared: true }), 'One of these')
  // A shared flow names its tills and streams.
  assert.equal(words.linkLabel(link(null, 'wok', [{ kind: 'device', name: 'Bar till' }]), lk), 'Bar till')
})

test('the whole flow in a sentence, and step by step', () => {
  const links = [link(null, 'grill'), link(null, 'print', [], { always: true }), link('grill', 'pass'), link('pass', 'run'), link('pass', 'orb')]
  assert.equal(words.flowSentence(boxes, links), 'Dishes are made at Grill, checked at Pass and taken out by Runner. Tickets print at Grill tickets. Guests see their number on ORB 1.')
  assert.equal(words.flowSentence(boxes, []), 'Nothing comes in yet: link Orders in to the stations that make the dishes.')
  // A station not in use makes nothing.
  assert.equal(words.flowSentence([{ ...boxes[0], is_active: false }, boxes[4]], [link(null, 'grill'), link('grill', 'pass')]), 'Dishes are checked at Pass.')
  const steps = words.flowSteps(boxes, links, { lk })
  assert.deepEqual(steps.map(s => s.name), ['Orders in', 'Grill', 'Grill tickets', 'Pass', 'Runner', 'ORB 1'])
  assert.deepEqual(steps[1], { id: 'grill', name: 'Grill', kind: 'prep', does: 'Cooks make dishes here', goes: ['Every dish goes on to Pass.'] })
  // A circle being drawn doesn't hang.
  assert.ok(words.flowDepths(boxes, [link(null, 'grill'), link('grill', 'wok'), link('wok', 'grill')]))
})

test('which flow the kitchen follows, and where a design is used', () => {
  assert.equal(words.flowPageSentence({ flows: [{ id: 1, name: 'Main flow' }, { id: 2, name: 'One cook' }], activeId: 1 }), 'The kitchen follows Main flow.')
  assert.equal(words.flowPageSentence({ flows: [], activeId: null }), 'How dishes travel from the order to the pass.')
  assert.equal(words.usedOnWords({ screens: [1, 2, 3], venues: 2 }), 'Used on 3 kitchen screens at 2 venues.')
  assert.equal(words.usedOnWords({ screens: [], venues: 0 }), 'Not on any kitchen screen yet.')
  assert.equal(words.freeName('Prep station', [{ name: 'prep  station' }]), 'Prep station 2')
})

test('a link\'s panel says what the link does, also when Undo changes it underneath', () => {
  const eat = { kind: 'order_type', id: 'eat' }
  const is = (targets, exclude, tapped) => words.linkMode(link(null, 'wok', targets, { exclude }), tapped)
  assert.equal(is([], false), 'every')
  assert.equal(is([eat], false), 'only')
  assert.equal(is([eat], true), 'except')
  // Nothing picked yet: the one tapped, so that there is something to pick from.
  assert.equal(is([], false, 'only'), 'only')
  assert.equal(is([], true, 'except'), 'except')
  // Tapped All but some, then Undo: once to Only some with its pick, twice to every dish.
  assert.equal(is([eat], false, 'except'), 'only')
  assert.equal(is([], false, 'except'), 'every')
})
