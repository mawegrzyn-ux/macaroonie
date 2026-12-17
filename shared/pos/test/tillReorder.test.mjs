// A till layout's zones put in a new order from taps and sales
// (shared/pos/tillReorder.js; the Pepper in the designers spec, 2.3.1):
// what can move zone by zone, same-size swaps only, the figures, the floor,
// Both as shares, the proposal check, what the model is given and how its
// reasons go in.
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  REORDER_DAYS, REORDER_BY, REORDER_SCOPES, REORDER_MIN, REASON_MAX,
  canReorder, reorderZones, reorderLayout, checkReorder, reorderData, applyReasons, plainReason, leftNote, wroteOrder, isOrder, zoneWords,
} from '../tillReorder.js'
import { normaliseTillLayout, packCells, layoutProblems } from '../tillLayout.js'
import { claimWords } from '../../pepperAssist.js'

// Dishes, sections and menus (ids as the layout holds them).
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const PAD = id(1), GREEN = id(2), SOUP = id(3), RICE = id(4), NOODLE = id(5), COLA = id(6), TEA = id(7), BEER = id(8)
const MAINS = id(11), DRINKS = id(12), SIDES = id(13)
const LUNCH = id(21), DINNER = id(22)
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

const LAYOUT = normaliseTillLayout({
  cols: 12, rows: 8,
  zones: [
    { id: 'check', type: 'check', x: 0, y: 0, w: 4, h: 8 },
    { id: 'cats', type: 'categories', x: 4, y: 0, w: 8, h: 1, sections: [MAINS, DRINKS, SIDES] },
    { id: 'dishes', type: 'items', x: 4, y: 1, w: 8, h: 3 },
    {
      // 4 x 2: pad, exact, green, big (2 wide) on the first row; soup, pay, rice (2 wide) on the second.
      id: 'quick', type: 'buttons', x: 4, y: 4, w: 8, h: 2,
      buttons: [
        { id: 'pad', action: 'item', item_id: PAD },
        { id: 'exact', action: 'exact_cash' },
        { id: 'green', action: 'item', item_id: GREEN },
        { id: 'big', action: 'item', item_id: NOODLE, w: 2 },
        { id: 'soup', action: 'item', item_id: SOUP },
        { id: 'pay', action: 'pay' },
        { id: 'rice', action: 'item', item_id: RICE, w: 2 },
      ],
    },
    { id: 'menus', type: 'menus', x: 4, y: 6, w: 8, h: 1, menu_ids: [LUNCH, DINNER] },
    { id: 'allmenus', type: 'label', x: 4, y: 7, w: 4, h: 1, text: 'Hello' },
    {
      id: 'pop', type: 'popup', x: 4, y: 2, w: 4, h: 3, title: 'Drinks',
      buttons: [{ id: 'cola', action: 'item', item_id: COLA }, { id: 'tea', action: 'item', item_id: TEA }, { id: 'close', action: 'close_popup' }],
    },
  ],
})
const zone = (l, zid) => l.zones.find(z => z.id === zid)
const ids = (l, zid) => zone(l, zid).buttons.map(b => b.id)
const TAPS = {
  quick: { pad: 5, green: 30, soup: 2, big: 1, rice: 40, exact: 900, pay: 800 },
  cats: { [MAINS]: 10, [DRINKS]: 25, [SIDES]: 0 },
  menus: { [LUNCH]: 4, [DINNER]: 30, times: 50 },
  pop: { cola: 3, tea: 16 },
}

test('the constants', () => {
  assert.deepEqual(REORDER_DAYS, [7, 30, 90])
  assert.deepEqual(REORDER_BY, ['taps', 'sales', 'both'])
  assert.deepEqual(REORDER_SCOPES, ['layout', 'zone'])
  assert.equal(REORDER_MIN, 20)
  assert.equal(REASON_MAX, 160)
})

test('what can move, zone by zone', () => {
  assert.equal(canReorder(zone(LAYOUT, 'quick')), null)
  assert.equal(canReorder(zone(LAYOUT, 'cats')), null)
  assert.equal(canReorder(zone(LAYOUT, 'menus')), null)
  assert.equal(canReorder(zone(LAYOUT, 'pop')), null)
  assert.equal(canReorder(zone(LAYOUT, 'dishes')), 'menu_order', 'a Dishes zone follows the menu')
  assert.equal(canReorder({ type: 'category', section_id: MAINS }), 'menu_order')
  assert.equal(canReorder({ ...zone(LAYOUT, 'cats'), sections: null }), 'no_list', 'no list picked: the menu\'s own order')
  assert.equal(canReorder({ ...zone(LAYOUT, 'menus'), menu_ids: null }), 'no_list')
  assert.equal(canReorder({ ...zone(LAYOUT, 'cats'), sections: [MAINS] }), 'one')
  assert.equal(canReorder(zone(LAYOUT, 'check')), 'none')
  assert.equal(canReorder(zone(LAYOUT, 'allmenus')), 'none')
  // Dish buttons of different sizes only: nothing to swap.
  assert.equal(canReorder({ ...zone(LAYOUT, 'quick'), buttons: zone(LAYOUT, 'quick').buttons.filter(b => ['pad', 'big', 'exact'].includes(b.id)) }), 'one')
  assert.deepEqual(reorderZones(LAYOUT).map(r => [r.zone, r.ref, r.why]), [
    ['cats', 'Z2', null], ['dishes', 'Z3', 'menu_order'], ['quick', 'Z4', null], ['menus', 'Z5', null], ['pop', 'Z7', null],
  ])
})

test('Hide the rest: a zone moves only when nothing is left out; Menu times counts in a Menus zone', () => {
  // 4 x 1 with Hide the rest: the 2-wide buttons push soup, pay and rice out.
  const hid = normaliseTillLayout({ ...LAYOUT, zones: LAYOUT.zones.map(z => (z.id === 'quick' ? { ...z, rows: 1, overflow: 'hide' } : z)) })
  assert.equal(canReorder(zone(hid, 'quick')), 'hidden')
  const fits = normaliseTillLayout({ ...LAYOUT, zones: LAYOUT.zones.map(z => (z.id === 'quick' ? { ...z, rows: 3, overflow: 'hide' } : z)) })
  assert.equal(canReorder(zone(fits, 'quick')), null)
  // Two menus and Menu times in 2 cells: one is left out.
  const menus = zone(LAYOUT, 'menus')
  assert.equal(canReorder({ ...menus, cols: 2, overflow: 'hide' }), 'hidden')
  assert.equal(canReorder({ ...menus, cols: 2, overflow: 'hide', times_button: false }), null)
  assert.equal(canReorder({ ...menus, cols: 3, overflow: 'hide' }), null)
  assert.equal(canReorder({ ...zone(LAYOUT, 'cats'), cols: 2, overflow: 'hide' }), 'hidden')

  const r = reorderLayout(hid, { taps: TAPS, by: 'taps', zoneIds: ['quick'] })
  assert.deepEqual(r.moved, [])
  assert.deepEqual(r.left.map(l => l.why), ['hidden'])
  assert.deepEqual(r.layout, hid)
})

test('Buttons: dish buttons swap only with dish buttons of their size; every other button and every slot stays', () => {
  const r = reorderLayout(LAYOUT, { taps: TAPS, by: 'taps', zoneIds: ['quick'] })
  // 1 x 1 dishes (pad 5, green 30, soup 2) in slots 0, 2, 4; 2 x 1 (big 1, rice 40) in slots 3, 6.
  assert.deepEqual(ids(r.layout, 'quick'), ['green', 'exact', 'pad', 'rice', 'soup', 'pay', 'big'])
  const [m] = r.moved
  assert.equal(m.zone, 'quick')
  assert.equal(m.ref, 'Z4')
  assert.equal(m.count, 4, 'four buttons changed place')
  assert.deepEqual(m.uses, { taps: true, sales: false })
  assert.deepEqual(m.totals, { taps: 78, sold: 0 }, 'only the dish buttons are counted')
  // Every slot keeps its size, so every button lands in the same page and cell.
  const before = zone(LAYOUT, 'quick'), after = zone(r.layout, 'quick')
  const cells = z => packCells(z.buttons.map(b => ({ w: b.w, h: b.h })), z)
  assert.deepEqual(cells(after), cells(before))
  for (const fn of ['exact', 'pay']) assert.equal(after.buttons.findIndex(b => b.id === fn), before.buttons.findIndex(b => b.id === fn), fn + ' keeps its place')
  assert.deepEqual(checkReorder(LAYOUT, r.layout), [])
  // Nothing else in the layout changed.
  assert.deepEqual({ ...r.layout, zones: r.layout.zones.filter(z => z.id !== 'quick') }, { ...LAYOUT, zones: LAYOUT.zones.filter(z => z.id !== 'quick') })
})

test('Categories by sales: a section is the sum of its dishes; Menus go by taps, Menu times stays the zone\'s own', () => {
  const sold = { [PAD]: 10, [GREEN]: 5, [COLA]: 30, [TEA]: 4, [SOUP]: 1 }
  const sectionOf = { [PAD]: MAINS, [GREEN]: MAINS, [COLA]: DRINKS, [TEA]: DRINKS, [SOUP]: SIDES }
  const r = reorderLayout(LAYOUT, { taps: TAPS, sold, sectionOf, by: 'sales', zoneIds: ['cats', 'menus'] })
  assert.deepEqual(zone(r.layout, 'cats').sections, [DRINKS, MAINS, SIDES])
  assert.deepEqual(r.moved[0].figures[DRINKS], { taps: 25, sold: 34 })
  assert.deepEqual(r.left, [{ zone: 'menus', ref: 'Z5', why: 'menus_taps' }], 'Sales leaves a Menus zone as it is')
  const t = reorderLayout(LAYOUT, { taps: TAPS, by: 'both', zoneIds: ['menus'] })
  assert.deepEqual(zone(t.layout, 'menus').menu_ids, [DINNER, LUNCH], 'Both: a Menus zone by its taps')
  assert.deepEqual(t.moved[0].uses, { taps: true, sales: false })
  assert.equal(zone(t.layout, 'menus').times_button, true, 'Menu times is untouched (first on the till)')
  assert.deepEqual(t.moved[0].totals.taps, 34, 'Menu times\' own taps aren\'t counted')
})

test('ties and nothing counted keep their order after the counted ones; the sort is stable', () => {
  const taps = { quick: { pad: 10, green: 10, soup: 10, rice: 0, big: 0 } }
  const r = reorderLayout(LAYOUT, { taps, by: 'taps', zoneIds: ['quick'] })
  assert.deepEqual(r.moved, [], 'all tied: already in that order')
  assert.deepEqual(r.left.map(l => l.why), ['same'])
  const s = reorderLayout(LAYOUT, { taps: { quick: { soup: 25 } }, by: 'taps', zoneIds: ['quick'] })
  assert.deepEqual(ids(s.layout, 'quick'), ['soup', 'exact', 'pad', 'big', 'green', 'pay', 'rice'], 'soup first, pad and green in their order after it')
  // The same figures give the same order every time.
  assert.deepEqual(reorderLayout(LAYOUT, { taps: TAPS, by: 'taps' }).layout, reorderLayout(LAYOUT, { taps: TAPS, by: 'taps' }).layout)
})

test('under 20 counted in a zone: not moved, with the note', () => {
  const r = reorderLayout(LAYOUT, { taps: TAPS, by: 'taps', zoneIds: ['pop'] })
  assert.deepEqual(r.moved, [])
  assert.deepEqual(r.left, [{ zone: 'pop', ref: 'Z7', why: 'few', uses: { taps: true, sales: false } }])
  assert.equal(leftNote(LAYOUT, r.left[0], { by: 'taps', days: 7 }), 'The "Drinks" pop-up: too few taps in 7 days to go by.')
  assert.equal(reorderLayout(LAYOUT, { taps: TAPS, by: 'taps', zoneIds: ['pop'], min: 19 }).moved.length, 1, '19 counted against a floor of 19')
  assert.equal(leftNote(LAYOUT, { zone: 'pop', why: 'few', uses: { taps: true, sales: true } }, { by: 'both', days: 30 }),
    'The "Drinks" pop-up: too few taps or dishes sold on the tills in 30 days to go by.')
})

test('Both: a button\'s share of the zone\'s taps plus its share of its sales; a figure under the floor isn\'t used', () => {
  // Taps: pad 30, green 10 (of 40: 0.75, 0.25). Sales: pad 10, green 90 (of 100: 0.1, 0.9). pad 0.85 < green 1.15.
  const taps = { quick: { pad: 30, green: 10 } }
  const sold = { [PAD]: 10, [GREEN]: 90 }
  const both = reorderLayout(LAYOUT, { taps, sold, by: 'both', zoneIds: ['quick'] })
  assert.deepEqual(ids(both.layout, 'quick').filter(b => ['pad', 'green', 'soup'].includes(b)), ['green', 'pad', 'soup'])
  assert.deepEqual(both.moved[0].uses, { taps: true, sales: true })
  // Taps alone would keep pad first: the taps swamp nothing.
  assert.deepEqual(reorderLayout(LAYOUT, { taps, sold, by: 'taps', zoneIds: ['quick'] }).left.map(l => l.why), ['same'])
  // Sales under the floor: Both goes by the taps alone.
  const few = reorderLayout(LAYOUT, { taps: { quick: { soup: 30 } }, sold: { [GREEN]: 5 }, by: 'both', zoneIds: ['quick'] })
  assert.deepEqual(few.moved[0].uses, { taps: true, sales: false })
  assert.equal(ids(few.layout, 'quick')[0], 'soup')
})

test('a zone added since the save isn\'t moved; zoneIds limits the ask', () => {
  const savedIds = LAYOUT.zones.filter(z => z.id !== 'quick').map(z => z.id)
  const r = reorderLayout(LAYOUT, { taps: TAPS, by: 'taps', savedIds })
  assert.ok(!r.moved.some(m => m.zone === 'quick'))
  assert.deepEqual(r.left.find(l => l.zone === 'quick'), { zone: 'quick', ref: 'Z4', why: 'new' })
  assert.equal(leftNote(LAYOUT, { zone: 'quick', why: 'new' }, { by: 'taps', days: 30 }), 'Buttons: added since the layout was saved, so it has no taps yet.')
  const all = reorderLayout(LAYOUT, { taps: TAPS, by: 'taps' })
  assert.deepEqual(all.moved.map(m => m.zone), ['cats', 'quick', 'menus'])
  assert.deepEqual(all.left.map(l => [l.zone, l.why]), [['dishes', 'menu_order'], ['pop', 'few']])
  assert.deepEqual(zone(all.layout, 'dishes'), zone(LAYOUT, 'dishes'), 'Dishes never move')
  assert.deepEqual(checkReorder(LAYOUT, all.layout), [])
})

test('a null picked list is left alone, with the note', () => {
  const none = normaliseTillLayout({ ...LAYOUT, zones: LAYOUT.zones.map(z => (z.id === 'cats' ? { ...z, sections: null } : z)) })
  const r = reorderLayout(none, { taps: TAPS, by: 'taps', zoneIds: ['cats'] })
  assert.deepEqual(r.moved, [])
  assert.equal(zone(r.layout, 'cats').sections, null)
  assert.equal(leftNote(none, r.left[0], { by: 'taps', days: 30 }), 'Categories: pick the categories first to put them in your own order.')
})

test('the check refuses a missing, added or duplicated button, a function button moved, a size changed and any other change', () => {
  const q = zone(LAYOUT, 'quick')
  const swap = fn => normaliseTillLayout({ ...LAYOUT, zones: LAYOUT.zones.map(z => (z.id === 'quick' ? fn(structuredClone(z)) : z)) })
  const why = l => checkReorder(LAYOUT, l).map(b => [b.zone, b.why])
  assert.deepEqual(why(LAYOUT), [])
  assert.deepEqual(why(swap(z => ({ ...z, buttons: z.buttons.slice(1) }))), [['quick', 'buttons']], 'a button missing')
  assert.deepEqual(why(swap(z => ({ ...z, buttons: [...z.buttons, { id: 'new', action: 'item', item_id: BEER }] }))), [['quick', 'buttons']], 'a button added')
  assert.deepEqual(why(swap(z => ({ ...z, buttons: [z.buttons[0], z.buttons[0], ...z.buttons.slice(2)] }))), [['quick', 'buttons']], 'one twice, one gone')
  assert.deepEqual(why(swap(z => ({ ...z, buttons: [z.buttons[1], z.buttons[0], ...z.buttons.slice(2)] }))), [['quick', 'function']], 'Exact cash moved')
  assert.deepEqual(why(swap(z => ({ ...z, buttons: [z.buttons[3], z.buttons[1], z.buttons[2], z.buttons[0], ...z.buttons.slice(4)] }))), [['quick', 'cells']], 'a 2-wide dish swapped with a 1-wide one')
  assert.deepEqual(why(swap(z => ({ ...z, font: 20 }))), [['quick', 'other']], 'a zone setting')
  assert.deepEqual(why(swap(z => { z.buttons[0].label = 'Pad'; return z })), [['quick', 'buttons']], 'a button\'s words')
  assert.deepEqual(checkReorder(LAYOUT, { ...LAYOUT, cols: 10 }), [{ zone: null, why: 'other' }], 'the layout\'s own settings')
  assert.deepEqual(checkReorder(LAYOUT, { ...LAYOUT, zones: LAYOUT.zones.slice(1) }), [{ zone: null, why: 'other' }], 'a zone gone')
  assert.deepEqual(checkReorder(LAYOUT, { ...LAYOUT, zones: LAYOUT.zones.map(z => (z.id === 'dishes' ? { ...z, hide_item_ids: [PAD] } : z)) }), [{ zone: 'dishes', why: 'other' }])
  const cats = { ...LAYOUT, zones: LAYOUT.zones.map(z => (z.id === 'cats' ? { ...z, sections: [MAINS, DRINKS] } : z)) }
  assert.deepEqual(checkReorder(LAYOUT, cats), [{ zone: 'cats', why: 'buttons' }], 'a category dropped')
  const added = { ...LAYOUT, zones: LAYOUT.zones.map(z => (z.id === 'menus' ? { ...z, menu_ids: [DINNER, LUNCH, id(23)] } : z)) }
  assert.deepEqual(checkReorder(LAYOUT, added), [{ zone: 'menus', why: 'buttons' }], 'a menu added')
  // A new problem (no Order zone) refuses the whole layout.
  assert.deepEqual(checkReorder(LAYOUT, { ...LAYOUT, zones: LAYOUT.zones.map(z => (z.id === 'check' ? { ...z, type: 'seats' } : z)) }).map(b => b.zone), ['check'])
  assert.equal(q.buttons.length, 7)
})

test('a reorder of every zone adds no problem and needs no backstop', () => {
  // A pop-up nothing opens (a warning) is fine as it was; the reorder can't add one.
  const r = reorderLayout(LAYOUT, { taps: TAPS, by: 'taps' })
  assert.deepEqual(layoutProblems(r.layout), [])
  assert.ok(!r.left.some(l => l.why === 'check'))
})

test('what the model is given: refs, the words the till shows, the figures; never an id or a price', () => {
  const names = {
    items: { [PAD]: { name: 'Pad Thai' }, [GREEN]: { name: 'Green Curry' }, [RICE]: { name: 'Egg rice' } },
    presets: [], tenders: [], charges: [],
    sections: { [MAINS]: 'Mains', [DRINKS]: 'Drinks' }, menus: { [DINNER]: 'Dinner' },
  }
  const r = reorderLayout(LAYOUT, { taps: TAPS, by: 'taps' })
  const data = reorderData(LAYOUT, r, { names, by: 'taps', days: 30, taps: TAPS })
  assert.deepEqual(data.write, ['Z2', 'Z4', 'Z5'])
  assert.equal(data.by, 'taps')
  assert.equal(data.days, 30)
  const q = data.zones.find(z => z.ref === 'Z4')
  assert.equal(q.kind, 'Buttons')
  assert.deepEqual(q.counted, { taps: 78 })
  assert.deepEqual(q.before, [
    { words: 'Pad Thai', taps: 5 }, { words: 'Exact cash', taps: 900 }, { words: 'Green Curry', taps: 30 }, { words: 'a dish button', taps: 1 }, { words: 'a dish button', taps: 2 },
  ], 'a dish the venue doesn\'t name is "a dish button"')
  assert.deepEqual(q.after.map(e => e.words), ['Green Curry', 'Exact cash', 'Pad Thai', 'Egg rice', 'a dish button'])
  const cats = data.zones.find(z => z.ref === 'Z2')
  assert.deepEqual(cats.before.map(e => e.words), ['Mains', 'Drinks', 'a category'])
  assert.deepEqual(data.zones.find(z => z.ref === 'Z5').after.map(e => e.words), ['Dinner', 'a menu'])
  assert.doesNotMatch(JSON.stringify(data), UUID_RE)
  for (const zid of ['quick', 'cats', 'menus', 'pad', 'green']) assert.ok(!JSON.stringify(data).includes('"' + zid + '"'), 'no zone or button id: ' + zid)
  // By Sales: sold, not taps.
  const s = reorderLayout(LAYOUT, { sold: { [PAD]: 40, [SOUP]: 1 }, by: 'sales', zoneIds: ['quick'] })
  const sd = reorderData(LAYOUT, s, { names, by: 'sales', days: 7, taps: TAPS })
  assert.deepEqual(sd.zones[0].counted, { sold: 41 })
  assert.deepEqual(sd.zones[0].before[0], { words: 'Pad Thai', sold: 40 })
  assert.deepEqual(sd.zones[0].before[1], { words: 'Exact cash' }, 'a function button has no sales and By Sales gives no taps')
})

test('the reasons: Pepper\'s line when it passes, else the plain line; a number not given, too long, a new claim', () => {
  const names = { items: { [PAD]: { name: 'Pad Thai' }, [GREEN]: { name: 'Green Curry' } }, sections: { [MAINS]: 'Mains', [DRINKS]: 'Drinks' }, menus: {} }
  const r = reorderLayout(LAYOUT, { taps: TAPS, by: 'taps' })
  const data = reorderData(LAYOUT, r, { names, by: 'taps', days: 30, taps: TAPS })
  const claims = claimWords({ tagLabels: ['Halal'] })
  const out = applyReasons(LAYOUT, r, {
    zones: [
      { ref: 'Z2', reason: 'Drinks get 25 taps, the most, so they come first.' },
      { ref: 'Z4', reason: 'Green Curry is tapped 31 times.' },                // 31 isn't a figure given
      { ref: 'Z5', reason: 'Dinner first: it is halal.' },                     // a claim not given
      { ref: 'Z9', reason: 'Not asked for.' },
    ],
  }, { by: 'taps', days: 30, claims, data })
  assert.deepEqual(out.changed, [
    { ref: 'Z2', kind: 'order', zone: 'cats', moved: 2, name: 'Categories' },
    { ref: 'Z4', kind: 'order', zone: 'quick', moved: 4, name: 'Buttons' },
    { ref: 'Z5', kind: 'order', zone: 'menus', moved: 2, name: 'Menus' },
  ])
  assert.deepEqual(out.notes, [
    'Categories: Drinks get 25 taps, the most, so they come first.',
    'Dishes: its dishes keep the menu\'s order.',
    'Buttons: Most tapped first, over the last 30 days.',
    'Menus: Most tapped first, over the last 30 days.',
    'The "Drinks" pop-up: too few taps in 30 days to go by.',
  ])
  const long = applyReasons(LAYOUT, r, { zones: [{ ref: 'Z2', reason: 'x'.repeat(REASON_MAX + 1) }, { ref: 'Z4', reason: 'A 20% deal is on.' }] }, { by: 'taps', days: 30, data })
  assert.equal(long.notes[0], 'Categories: Most tapped first, over the last 30 days.')
  assert.equal(long.notes[2], 'Buttons: Most tapped first, over the last 30 days.', 'an amount Pepper wasn\'t given')
  // A word in a name Pepper was given is no new claim.
  const nut = applyReasons(LAYOUT, r, { zones: [{ ref: 'Z4', reason: 'Peanut noodles are tapped most.' }] },
    { by: 'taps', days: 30, data: { ...data, zones: [{ before: [{ words: 'Peanut noodles' }] }] } })
  assert.equal(nut.notes[2], 'Buttons: Peanut noodles are tapped most.')
  assert.equal(applyReasons(LAYOUT, r, null, { by: 'taps', days: 30, data }).notes[0], 'Categories: Most tapped first, over the last 30 days.', 'no answer at all')
})

test('the words: plain lines, zone names, the strip', () => {
  assert.equal(plainReason('taps', 7), 'Most tapped first, over the last 7 days.')
  assert.equal(plainReason('sales', 30), 'Most sold on the tills first, over the last 30 days.')
  assert.equal(plainReason('both', 90), 'Most tapped and most sold first, over the last 90 days.')
  assert.equal(plainReason('both', 90, { taps: true, sales: false }), 'Most tapped first, over the last 90 days.')
  assert.equal(zoneWords(LAYOUT, zone(LAYOUT, 'pop')), 'The "Drinks" pop-up')
  const two = normaliseTillLayout({ ...LAYOUT, zones: [...LAYOUT.zones, { id: 'more', type: 'buttons', x: 8, y: 7, w: 4, h: 1, buttons: [] }] })
  assert.equal(zoneWords(two, zone(two, 'more')), 'Buttons 2')
  assert.equal(zoneWords(LAYOUT, { type: 'categories', show: 'popup', title: 'Food' }), 'Categories (pop-up "Food")')
  assert.equal(wroteOrder([{ kind: 'order' }, { kind: 'order' }, { kind: 'order' }]), 'Pepper put 3 zones in a new order. Not saved: check it in the preview, then Save.')
  assert.equal(wroteOrder([{ kind: 'order' }]), 'Pepper put a zone in a new order. Not saved: check it in the preview, then Save.')
  assert.equal(isOrder([{ kind: 'order' }]), true)
  assert.equal(isOrder([{ kind: 'button' }]), false)
  assert.equal(isOrder(null), false)
})
