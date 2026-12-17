// Kitchen screen designs (shared/pos/kitchenLook.js, migration 355): what a
// design keeps, the presets, the design a screen draws, the warnings, course
// bands, and the words on any colour (inkOn(), the allergy and note bands).
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  KDS_DESIGNS_MAX, LOOK_DEFAULTS, LOOK_SWITCHES, NEVER_HIDDEN, LOOK_PRESETS,
  normaliseKitchenLook, applyPreset, screenLook, lookFor, lookProblems, courseBand,
} from '../kitchenLook.js'
import { KITCHEN_COLOURS, KITCHEN_COLOUR_KEYS, SECTION_COLOURS_MAX, ticketColours, inkOn } from '../kitchenColours.js'
import { contrast } from '../../themeKit.js'

/** Every #rgb colour, written #rrggbb (4096). */
function everyShortColour() {
  const out = []
  const h = '0123456789abcdef'
  for (const r of h) for (const g of h) for (const b of h) out.push('#' + r + r + g + g + b + b)
  return out
}

test('kitchen look: the Standard look and the parts a design can hide', () => {
  assert.equal(KDS_DESIGNS_MAX, 20)
  assert.deepEqual(LOOK_SWITCHES.head.map(s => s.key), ['number', 'covers', 'server', 'promised', 'source'])
  assert.deepEqual(LOOK_SWITCHES.body.map(s => s.key), ['seats', 'elsewhere', 'route_lines'])
  for (const s of [...LOOK_SWITCHES.head, ...LOOK_SWITCHES.body]) assert.ok(s.label, s.key)
  assert.ok(NEVER_HIDDEN.head.length > 0 && NEVER_HIDDEN.body.some(w => /allerg/i.test(w)))
  assert.deepEqual(normaliseKitchenLook(LOOK_DEFAULTS), {
    v: 1,
    colours: { states: {}, sections: [] },
    head: { number: true, covers: true, server: true, promised: true, source: true },
    body: { seats: true, elsewhere: true, route_lines: true },
    course_bands: false,
    type_edge: false,
  })
  assert.ok(Object.isFrozen(LOOK_DEFAULTS.head), 'the Standard look can\'t be changed by accident')
})

test('kitchen look: what is saved is cleaned', () => {
  assert.deepEqual(normaliseKitchenLook(null), normaliseKitchenLook(LOOK_DEFAULTS))
  const n = normaliseKitchenLook({
    v: 7,
    font: 'huge',
    colours: { states: { todo: '#ABCDEF', allergy: 'red', note: '#FEF08A', nope: '#000000' }, sections: [{ name: ' Sides ', colour: '#FFCC00' }] },
    head: { number: false, covers: 'no', timer: false, title: false },
    body: { seats: false, allergies: false, notes: false, options: false },
    course_bands: 'yes',
    type_edge: true,
    allergy_size: 8,
  })
  assert.deepEqual(n, {
    v: 1,
    colours: { states: { todo: '#abcdef', note: '#fef08a' }, sections: [{ name: 'Sides', colour: '#ffcc00' }] },
    head: { number: false, covers: true, server: true, promised: true, source: true },
    body: { seats: false, elsewhere: true, route_lines: true },
    course_bands: false,
    type_edge: true,
  }, 'unknown keys, a colour that isn\'t a code and never-hidden parts named as switches are dropped')
  const many = normaliseKitchenLook({ colours: { sections: Array.from({ length: SECTION_COLOURS_MAX + 1 }, (_, i) => ({ name: 'S' + i, colour: '#111111' })) } })
  assert.equal(many.colours.sections.length, SECTION_COLOURS_MAX, '101 sections cut to 100')
})

test('kitchen look: every preset reads well and leaves sections and switches alone', () => {
  assert.deepEqual(LOOK_PRESETS.map(p => p.key), ['standard', 'high_contrast', 'colour_blind'])
  for (const p of LOOK_PRESETS) {
    const look = applyPreset(LOOK_DEFAULTS, p.key)
    assert.deepEqual(lookProblems(look), [], p.key)
    // Standard sets nothing: the screen's own colours and fixed words (the held row's grey on purpose).
    if (p.key === 'standard') { assert.deepEqual(look.colours.states, {}); continue }
    assert.deepEqual(Object.keys(look.colours.states).sort(), [...KITCHEN_COLOUR_KEYS].sort(), p.key + ' sets all 16')
    const drawn = ticketColours(look.colours)
    for (const k of KITCHEN_COLOUR_KEYS) {
      assert.ok(contrast(drawn[k].ink, drawn[k].bg) >= 4.5, `${p.key} ${k}: ${drawn[k].ink} on ${drawn[k].bg}`)
    }
  }
  const mine = { colours: { states: { todo: '#123456' }, sections: [{ name: 'Sides', colour: '#ffcc00' }] }, head: { covers: false }, course_bands: true }
  const high = applyPreset(mine, 'high_contrast')
  assert.deepEqual(high.colours.sections, [{ name: 'Sides', colour: '#ffcc00' }])
  assert.equal(high.head.covers, false)
  assert.equal(high.course_bands, true)
  assert.equal(high.colours.states.todo, '#064e3b')
  assert.deepEqual(applyPreset(mine, 'standard').colours.states, {}, 'Standard clears the state colours')
  assert.deepEqual(applyPreset(mine, 'nope').colours.states, { todo: '#123456' }, 'an unknown preset changes nothing')
})

test('kitchen look: a screen\'s look has its sections by id, matched by name', () => {
  const sections = [{ id: 'a', title: 'Sides' }, { id: 'b', title: '  SIDES ' }, { id: 'c', title: 'Hot   drinks' }, { id: 'd', title: 'Mains' }]
  const look = screenLook({ colours: { sections: [{ name: 'sides', colour: '#FFCC00' }, { name: 'Hot Drinks', colour: '#00aaff' }] }, type_edge: true }, sections)
  assert.deepEqual(look.colours.sections, { a: '#ffcc00', b: '#ffcc00', c: '#00aaff' })
  assert.equal(look.type_edge, true)
  assert.deepEqual(screenLook(null, sections).colours.sections, {})
})

test('kitchen look: the design a screen draws', () => {
  const grill = { id: 'g', name: 'Grill look', look: screenLook({ type_edge: true }, []) }
  const main = { id: 'm', name: 'Main look', look: screenLook({}, []) }
  const config = { looks: { g: grill, m: main }, look_default: 'm' }
  assert.equal(lookFor(config, { kds_design_id: 'g' }).id, 'g', 'its own pick')
  assert.equal(lookFor(config, { kds_design_id: 'g' }).look.type_edge, true)
  assert.equal(lookFor(config, {}).id, 'm', 'no pick: the default')
  assert.equal(lookFor(config, null).id, 'm')
  assert.equal(lookFor(config, { kds_design_id: 'gone' }).id, 'm', 'a pick that has gone: the default')
  const standard = lookFor({ looks: {}, look_default: null }, { kds_design_id: 'g' })
  assert.deepEqual(standard, { id: null, name: 'Standard', look: screenLook(LOOK_DEFAULTS, []) }, 'no designs: Standard')
  assert.equal(lookFor({}, undefined).name, 'Standard', 'a config with no looks (the walkthrough) draws Standard')
  assert.equal(lookFor({ looks: { m: main }, look_default: 'gone' }, null).name, 'Standard')
})

test('kitchen look: warnings for colours that read badly, never for the bands', () => {
  const look = {
    colours: {
      states: { option_added: '#fde047', option_removed: '#b91c1c', allergy: '#ffff00', note: '#000000' },
      sections: [{ name: 'Sides', colour: '#1e3a8a' }, { name: 'Drinks', colour: '#ffcc00' }],
    },
    head: { number: false },
  }
  const p = lookProblems(look)
  assert.deepEqual(p.map(x => [x.code, x.key]), [['section_name', 'Sides'], ['option', 'option_added'], ['number_hidden', 'number']])
  assert.match(p[0].message, /^Sides: dish names in #1e3a8a read \d\.\d to 1 on the dish row\. Pick a lighter colour\.$/)
  assert.ok(p[0].ratio < 3 && p[0].ratio > 1)
  assert.equal(p[1].message, `Option added: #fde047 reads ${(Math.round(p[1].ratio * 10) / 10).toFixed(1)} to 1 on white. Pick a darker colour.`)
  assert.equal(p[2].ratio, null)
  // On a light dish row the advice is a darker colour.
  const light = lookProblems({ colours: { states: { todo: '#fef9c3' }, sections: [{ name: 'Sides', colour: '#ffff00' }] } })
  assert.match(light[0].message, /Pick a darker colour\.$/)
  assert.deepEqual(lookProblems(LOOK_DEFAULTS), [])
})

test('kitchen look: a course band takes the course colour when it is a colour code', () => {
  assert.deepEqual(courseBand('#FFCC00'), { bg: '#ffcc00', ink: '#000000' })
  assert.deepEqual(courseBand('#1e3a8a'), { bg: '#1e3a8a', ink: '#ffffff' })
  assert.equal(courseBand('red'), null)
  assert.equal(courseBand(''), null)
  assert.equal(courseBand(null), null)
})

test('kitchen look: words on any colour read 4.5 to 1 or better, so the allergy and note bands always do', () => {
  const all = everyShortColour()
  assert.equal(all.length, 4096)
  let worst = 21
  for (const hex of all) {
    const ink = inkOn(hex)
    const r = contrast(ink, hex)
    worst = Math.min(worst, r)
    assert.ok(r >= 4.5, `${ink} on ${hex}: ${r}`)
    const drawn = ticketColours({ states: { allergy: hex, note: hex } })
    for (const k of ['allergy', 'note']) {
      assert.equal(drawn[k].bg, hex)
      assert.equal(drawn[k].dim, 1, k + ' is never dimmed')
      assert.ok(contrast(drawn[k].ink, drawn[k].bg) >= 4.5, `${k} on ${hex}`)
    }
  }
  assert.ok(worst > 4.58 && worst < 4.6, 'the worst colour is where black and white read the same: ' + worst)
  // The standard bands and option words as the screen drew them before K2.
  const std = ticketColours(null)
  assert.deepEqual(std.allergy, { bg: '#dc2626', ink: '#ffffff', dim: 1, set: false })
  assert.deepEqual(std.note, { bg: '#fde047', ink: '#000000', dim: 1, set: false })
  assert.equal(KITCHEN_COLOURS.filter(c => c.words).length, 2)
})
