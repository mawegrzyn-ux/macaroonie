// Kitchen screen colours (shared/pos/kitchenColours.js): what is saved, the
// colours a ticket is drawn with, dish names by menu section, and the order
// type badge.
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import { ticketLook,
  KITCHEN_COLOURS, KITCHEN_COLOUR_KEYS, KITCHEN_COLOUR_GROUPS, SECTION_COLOURS_MAX,
  normaliseKitchenColours, ticketColours, sectionColour, sectionColoursById, sectionKey, inkOn,
  ORDER_TYPE_COLOURS, orderTypeLook,
} from '../kitchenColours.js'

test('kitchen colours: every state has a standard look and a group', () => {
  assert.deepEqual(KITCHEN_COLOUR_KEYS, [
    'todo', 'ticked', 'upcoming', 'held', 'voided', 'head', 'head_new', 'head_rush', 'head_prepared', 'head_checked', 'timer_warn', 'timer_late',
    'note', 'allergy', 'option_removed', 'option_added',
  ])
  assert.equal(KITCHEN_COLOURS.length, 16)
  assert.deepEqual(KITCHEN_COLOUR_GROUPS.map(g => g.key), ['dish', 'head', 'timer', 'band', 'option'])
  assert.deepEqual(KITCHEN_COLOURS.filter(c => c.words).map(c => c.key), ['option_removed', 'option_added'], 'the option keys are word colours')
  const groups = new Set(KITCHEN_COLOUR_GROUPS.map(g => g.key))
  for (const c of KITCHEN_COLOURS) {
    assert.match(c.bg, /^#[0-9a-f]{6}$/, c.key)
    assert.match(c.ink, /^#[0-9a-f]{6}$/, c.key)
    assert.ok(groups.has(c.group), c.key)
    assert.ok(c.label, c.key)
  }
})

test('kitchen colours: what is saved is cleaned', () => {
  assert.deepEqual(normaliseKitchenColours(null), { states: {}, sections: [] })
  const n = normaliseKitchenColours({
    states: { todo: '#ABCDEF', ticked: 'red', nope: '#000000', head_rush: '#123456' },
    sections: [
      { name: '  Sides ', colour: '#FFCC00' },
      { name: 'sides', colour: '#000000' },
      { name: 'Drinks  menu', colour: '#00aaff' },
      { name: '', colour: '#ffffff' },
      { name: 'Burgers', colour: 'yellow' },
    ],
  })
  assert.deepEqual(n.states, { todo: '#abcdef', head_rush: '#123456' })
  assert.deepEqual(n.sections, [{ name: 'Sides', colour: '#ffcc00' }, { name: 'Drinks menu', colour: '#00aaff' }])
  const many = normaliseKitchenColours({ sections: Array.from({ length: SECTION_COLOURS_MAX + 20 }, (_, i) => ({ name: 'S' + i, colour: '#111111' })) })
  assert.equal(many.sections.length, SECTION_COLOURS_MAX)
})

test('kitchen colours: a set colour gets readable words; not set keeps the standard look', () => {
  const std = ticketColours(null)
  assert.deepEqual(std.todo, { bg: '#0e6b33', ink: '#ffffff', dim: 1, set: false })
  assert.deepEqual(std.held, { bg: '#27272a', ink: '#a1a1aa', dim: 1, set: false })
  assert.equal(std.ticked.dim, 0.55)
  const c = ticketColours({ states: { ticked: '#FFFF00', head: '#111111', held: '#ffffff' } })
  assert.deepEqual(c.ticked, { bg: '#ffff00', ink: '#000000', dim: 0.55, set: true })
  assert.deepEqual(c.head, { bg: '#111111', ink: '#ffffff', dim: 1, set: true })
  assert.equal(c.held.ink, '#000000')
  assert.equal(c.held.dim, 0.65, 'a held row with its own colour reads quieter')
  assert.equal(inkOn('#fbbf24'), '#000000')
  assert.equal(inkOn('#2563eb'), '#ffffff')
  assert.equal(inkOn('nope'), '#ffffff')
  // By contrast, not by brightness: a mid green gets black words (white read 2.28 to 1).
  assert.equal(inkOn('#22c55e'), '#000000')
  assert.equal(inkOn('#00ff00'), '#000000')
  // An option colour is the words: the chip stays white.
  const o = ticketColours({ states: { option_added: '#7E22CE', option_removed: '#B91C1C' } })
  assert.deepEqual(o.option_added, { bg: '#ffffff', ink: '#7e22ce', dim: 1, set: true })
  assert.deepEqual(o.option_removed, { bg: '#ffffff', ink: '#b91c1c', dim: 1, set: true })
  assert.deepEqual(std.option_added, { bg: '#ffffff', ink: '#d61fbf', dim: 1, set: false })
})

test('kitchen colours: dish names by section, matched by name in every menu', () => {
  const sections = [
    { id: 'a', title: 'Sides' }, { id: 'b', title: ' sides ' }, { id: 'c', title: 'Drinks' }, { id: 'd', title: 'Mains' },
  ]
  const byId = sectionColoursById({ sections: [{ name: 'SIDES', colour: '#ffcc00' }, { name: 'Drinks', colour: '#00aaff' }] }, sections)
  assert.deepEqual(byId, { a: '#ffcc00', b: '#ffcc00', c: '#00aaff' })
  assert.deepEqual(sectionColoursById({}, sections), {})
  const colours = { states: {}, sections: byId }
  assert.equal(sectionColour(colours, 'b'), '#ffcc00')
  assert.equal(sectionColour(colours, 'd'), null)
  assert.equal(sectionColour(colours, null), null)
  assert.equal(sectionKey('  Hot   Drinks '), 'hot drinks')
})

test('kitchen colours: an order type badge takes its own colour or one by its place, with words that read', () => {
  const types = [{ id: 'a', colour: '#9be7a1' }, { id: 'b', colour: null }, { id: 'c', colour: '#1F2A44' }, { id: 'd' }]
  assert.deepEqual(orderTypeLook(types, 'a'), { bg: '#9be7a1', ink: '#000000' }, 'a light colour of its own: black words, not white')
  assert.deepEqual(orderTypeLook(types, 'c'), { bg: '#1F2A44', ink: '#ffffff' }, 'a dark one: white words')
  assert.deepEqual(orderTypeLook(types, 'b'), { bg: ORDER_TYPE_COLOURS[1], ink: '#000000' }, 'no colour: one by its place')
  assert.deepEqual(orderTypeLook(types, 'd'), { bg: ORDER_TYPE_COLOURS[3], ink: '#000000' })
  assert.deepEqual(orderTypeLook(types, 'gone'), { bg: ORDER_TYPE_COLOURS[2], ink: '#ffffff' }, 'a type not in the list: the third')
  assert.deepEqual(orderTypeLook(null, null), { bg: ORDER_TYPE_COLOURS[2], ink: '#ffffff' })
  const seven = Array.from({ length: 7 }, (_, i) => ({ id: 't' + i }))
  assert.equal(orderTypeLook(seven, 't5').bg, ORDER_TYPE_COLOURS[0], 'the sixth type starts the list again')
  assert.deepEqual(orderTypeLook([{ id: 'x', colour: 'teal' }], 'x'), { bg: 'teal', ink: '#ffffff' }, 'not a colour code: drawn as given, white words')
  // Words by contrast (K2): black on the teal and the rose too (7.16 and 5.51 to 1, white read 2.93 and 3.81).
  assert.deepEqual(ORDER_TYPE_COLOURS.map(inkOn), ['#000000', '#000000', '#ffffff', '#000000', '#000000'])
})

test('a ticket with a dish that skipped a closed station isn\'t prepared: nobody made it', () => {
  const pass = { kind: 'expo' }, top = (...items) => ticketLook({ order: {}, items }, pass).key
  const made = { state: 'active', unmade: false }, skipped = { state: 'active', unmade: true }
  assert.equal(top(made, made), 'head_prepared')
  assert.equal(top(made, skipped), 'head')
  assert.equal(top(made, { ...skipped, state: 'done' }), 'head_prepared', 'finished at the pass')
})
