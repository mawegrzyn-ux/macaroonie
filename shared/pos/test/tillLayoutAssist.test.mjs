// Pepper writes a till layout's words (shared/pos/tillLayoutAssist.js; the
// Pepper in the designers spec, 2.3): the boxes and their refs, which may be
// written, what the model is given, and what of an answer goes in.
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ASSIST_SCOPES, layoutBoxes, assistBoxes, assistData, applyWords, wordsOnly, checksKept, wroteWords,
} from '../tillLayoutAssist.js'
import { normaliseTillLayout, layoutWarnings, buttonLabel, isPopup } from '../tillLayout.js'
import { claimWords, TOKENS_MAX } from '../../pepperAssist.js'

const PAD = '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f'
const GREEN = '4a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const GONE = '5b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e'
const STAFF = '6c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f'
const NAMES = {
  items: { [PAD]: { name: 'Pad Thai' }, [GREEN]: { name: 'Green Curry' } },
  presets: [{ id: STAFF, name: 'Staff 50%' }],
  tenders: [{ key: 'card_external', label: 'Card' }],
  charges: [],
}

const LAYOUT = normaliseTillLayout({
  cols: 12, rows: 8,
  zones: [
    { id: 'check', type: 'check', x: 0, y: 0, w: 4, h: 8 },
    { id: 'cats', type: 'categories', x: 4, y: 0, w: 8, h: 1, show: 'popup' },
    {
      id: 'quick', type: 'buttons', x: 4, y: 1, w: 8, h: 2,
      buttons: [
        { id: 'pad', action: 'item', item_id: PAD },
        { id: 'green', action: 'item', item_id: GREEN, label: 'Curry' },
        { id: 'card', action: 'tender', tender: 'card_external' },
        { id: 'gone', action: 'item', item_id: GONE },
        { id: 'staff', action: 'discount_preset', preset_id: STAFF, label: 'Staff' },
        { id: 'drinks', action: 'open_popup', popup_id: 'pop' },
        { id: 'send', action: 'send' },
      ],
    },
    { id: 'pop', type: 'popup', x: 4, y: 3, w: 4, h: 3, buttons: [{ id: 'close', action: 'close_popup' }] },
    { id: 'hello', type: 'label', x: 8, y: 3, w: 4, h: 1, text: 'Welcome\nto the bar' },
    { id: 'blank', type: 'label', x: 8, y: 4, w: 4, h: 1 },
  ],
})

const answer = boxes => ({ boxes: Object.entries(boxes).map(([ref, words]) => ({ ref, words })) })
const zone = (l, id) => l.zones.find(z => z.id === id)
const button = (l, zid, bid) => zone(l, zid).buttons.find(b => b.id === bid)
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

test('the boxes: button words, pop-up titles and label words, each with its ref and what it shows', () => {
  assert.deepEqual(ASSIST_SCOPES, ['layout', 'zone'])
  const boxes = layoutBoxes(LAYOUT, NAMES)
  assert.deepEqual(boxes.map(b => b.ref), ['P1', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'P2', 'B8', 'L1', 'L2'])
  const by = Object.fromEntries(boxes.map(b => [b.ref, b]))
  // A zone shown as a pop-up with no title of its own shows its kind's name.
  assert.equal(by.P1.words, 'Categories')
  assert.equal(by.P1.empty, true)
  // A Pop-up zone saved with no title holds "Pop-up": read as empty.
  assert.equal(zone(LAYOUT, 'pop').title, 'Pop-up')
  assert.equal(by.P2.empty, true)
  assert.equal(by.P2.old, '')
  // An empty button shows what the till works out; one with words shows them.
  assert.deepEqual([by.B1.words, by.B1.empty, by.B1.on, by.B1.does], ['Pad Thai', true, 'Pad Thai', 'A dish'])
  assert.deepEqual([by.B2.words, by.B2.empty, by.B2.old], ['Curry', false, 'Curry'])
  assert.deepEqual([by.B3.words, by.B3.on, by.B3.does], ['Pay by Card', 'Card', 'Pay by'])
  // A dish the venue's menus don't name can't be named.
  assert.deepEqual([by.B4.words, by.B4.named], ['Dish no longer on the menu', false])
  assert.deepEqual([by.B6.on, by.B7.on, by.B7.named], ['Pop-up', undefined, true])
  assert.equal(by.L1.words, 'Welcome\nto the bar')
  assert.equal(by.L1.max, 200)
  assert.equal(by.B1.max, 40)
  assert.equal(by.L2.empty, true)
})

test('which boxes may be written: empty ones only for one box asked for, or with the tick', () => {
  const all = assistBoxes(LAYOUT, { scope: 'layout', names: NAMES })
  assert.deepEqual(all.write, ['B2', 'B5', 'L1'], 'only boxes with words of their own')
  assert.ok(all.budget > 1000 && all.budget < TOKENS_MAX)
  const filled = assistBoxes(LAYOUT, { scope: 'layout', fillEmpty: true, names: NAMES })
  assert.deepEqual(filled.write, ['P1', 'B1', 'B2', 'B3', 'B5', 'B6', 'B7', 'P2', 'B8', 'L1', 'L2'], 'every box but the dish no venue names')
  // A zone: its own boxes. An empty Label zone is one box, asked for.
  assert.deepEqual(assistBoxes(LAYOUT, { scope: 'zone', zoneId: 'blank', names: NAMES }).write, ['L2'])
  assert.deepEqual(assistBoxes(LAYOUT, { scope: 'zone', zoneId: 'quick', names: NAMES }).write, ['B2', 'B5'])
  assert.deepEqual(assistBoxes(LAYOUT, { scope: 'zone', zoneId: 'quick', fillEmpty: true, names: NAMES }).write, ['B1', 'B2', 'B3', 'B5', 'B6', 'B7'])
  // A pop-up with an empty title and a Close button: all empty, so the tick is needed.
  assert.deepEqual(assistBoxes(LAYOUT, { scope: 'zone', zoneId: 'pop', names: NAMES }), { error: 'empty' })
  // A zone with no words, one not in the layout, a scope that isn't one.
  assert.deepEqual(assistBoxes(LAYOUT, { scope: 'zone', zoneId: 'check', names: NAMES }), { error: 'zone' })
  assert.deepEqual(assistBoxes(LAYOUT, { scope: 'zone', zoneId: 'nope', names: NAMES }), { error: 'zone' })
  assert.deepEqual(assistBoxes(LAYOUT, { scope: 'page', names: NAMES }), { error: 'scope' })
  // No venue picked: dishes, tenders and charges can't be named, so their empty buttons are never written.
  const bare = assistBoxes(LAYOUT, { scope: 'zone', zoneId: 'quick', fillEmpty: true })
  assert.deepEqual(bare.write, ['B2', 'B5', 'B6', 'B7'])
  // Too many words for one answer.
  const big = normaliseTillLayout({
    zones: [0, 1].map(i => ({
      id: 'z' + i, type: 'buttons', x: 0, y: i, w: 4, h: 1,
      buttons: Array.from({ length: 80 }, (_, j) => ({ id: 'b' + j, action: 'send', label: 'Send it to the kitchen now ' + j })),
    })),
  })
  assert.deepEqual(assistBoxes(big, { scope: 'layout' }), { error: 'too_long' })
  assert.deepEqual(assistBoxes(normaliseTillLayout({ zones: [{ type: 'check', x: 0, y: 0, w: 4, h: 4 }] }), { scope: 'layout' }), { error: 'nothing' })
})

test('what the model is given: refs, actions in words and names, never an id or a price', () => {
  const input = assistBoxes(LAYOUT, { scope: 'layout', fillEmpty: true, names: NAMES })
  const data = assistData(LAYOUT, input, { name: 'Bar' })
  assert.equal(data.layout, 'Bar')
  assert.deepEqual(data.zones.map(z => [z.ref, z.kind]), [['Z1', 'Order'], ['Z2', 'Categories'], ['Z3', 'Buttons'], ['Z4', 'Pop-up'], ['Z5', 'Label'], ['Z6', 'Label']])
  assert.equal(data.zones[1].pop_up, true)
  assert.deepEqual(data.zones[1].title, { ref: 'P1', words: 'Categories', max: 40 })
  assert.deepEqual(data.zones[2].buttons[0], { ref: 'B1', does: 'A dish', acts_on: 'Pad Thai', words: 'Pad Thai', own_words: false, max: 40 })
  assert.deepEqual(data.zones[2].buttons[1], { ref: 'B2', does: 'A dish', acts_on: 'Green Curry', words: 'Curry', own_words: true, max: 40 })
  assert.equal(data.zones[2].buttons[3].acts_on, undefined, 'a dish no venue names')
  assert.deepEqual(data.zones[4].text, { ref: 'L1', words: 'Welcome\nto the bar', max: 200 })
  assert.deepEqual(data.write, input.write)
  const sent = JSON.stringify(data)
  assert.doesNotMatch(sent, UUID_RE)
  for (const id of ['check', 'quick', 'pop', 'hello', 'pad', 'green']) assert.ok(!sent.includes('"' + id + '"'), 'no zone or button id: ' + id)
})

test('only label, title and text change; actions, targets and places come back as sent', () => {
  const input = assistBoxes(LAYOUT, { scope: 'layout', fillEmpty: true, names: NAMES })
  const out = applyWords(LAYOUT, answer({ B2: 'Green curry', B5: 'Staff meal', P2: 'Drinks', L2: 'Happy hour\n5 to 7' }), input, { names: NAMES, brief: 'Happy hour 5 to 7' })
  assert.equal(out.error, undefined)
  const p = out.proposal.layout
  assert.ok(wordsOnly(LAYOUT, p))
  assert.equal(button(p, 'quick', 'green').label, 'Green curry')
  assert.equal(button(p, 'quick', 'green').item_id, GREEN)
  assert.equal(button(p, 'quick', 'staff').label, 'Staff meal')
  assert.equal(zone(p, 'pop').title, 'Drinks')
  assert.equal(zone(p, 'blank').text, 'Happy hour\n5 to 7', 'a label keeps its lines')
  assert.deepEqual(out.changed.map(c => [c.ref, c.kind]), [['B2', 'button'], ['B5', 'button'], ['P2', 'title'], ['L2', 'label']])
  assert.deepEqual(out.changed[0], { ref: 'B2', kind: 'button', zone: 'quick', button: 'green', name: 'the "Curry" button' })
  // The button that opens the pop-up has no words of its own: it follows the new title.
  assert.equal(button(p, 'quick', 'drinks').label, null)
  assert.equal(buttonLabel(button(p, 'quick', 'drinks'), { popups: p.zones.filter(isPopup) }), 'Drinks')
  // The draft is never touched.
  assert.equal(zone(LAYOUT, 'pop').title, 'Pop-up')
  // A change other than words is caught.
  const moved = structuredClone(p)
  zone(moved, 'quick').x = 5
  assert.equal(wordsOnly(LAYOUT, moved), false)
  const retargeted = structuredClone(p)
  button(retargeted, 'quick', 'green').item_id = PAD
  assert.equal(wordsOnly(LAYOUT, retargeted), false)
})

test('words equal to what the till works out are stored empty, so the button keeps following its dish', () => {
  const input = assistBoxes(LAYOUT, { scope: 'layout', fillEmpty: true, names: NAMES })
  // Green Curry's own words "Curry" back to its dish's name: stored empty.
  const out = applyWords(LAYOUT, answer({ B2: 'Green Curry', B6: 'Pop-up ' }), input, { names: NAMES })
  assert.equal(button(out.proposal.layout, 'quick', 'green').label, null)
  assert.deepEqual(out.changed.map(c => c.ref), ['B2'], 'the opener written as it shows is no change')
  // Pad Thai's empty button given its own dish's name: no change, nothing to say.
  const same = applyWords(LAYOUT, answer({ B1: ' Pad  Thai ' }), input, { names: NAMES })
  assert.deepEqual(same.changed, [])
  assert.deepEqual(same.notes, [])
  // A zone shown as a pop-up given its kind's name: stored empty.
  const named = normaliseTillLayout({ ...LAYOUT, zones: LAYOUT.zones.map(z => (z.id === 'cats' ? { ...z, title: 'Food' } : z)) })
  const r = applyWords(named, answer({ P1: 'Categories' }), assistBoxes(named, { scope: 'layout', names: NAMES }), { names: NAMES })
  assert.equal(zone(r.proposal.layout, 'cats').title, null)
  assert.deepEqual(r.changed.map(c => c.ref), ['P1'])
})

test('a box keeps its words when the answer is empty, too long, adds a fact or a claim', () => {
  const titled = normaliseTillLayout({ ...LAYOUT, zones: LAYOUT.zones.map(z => (z.id === 'pop' ? { ...z, title: 'Drinks' } : z)) })
  const input = assistBoxes(titled, { scope: 'layout', fillEmpty: true, names: NAMES })
  const claims = claimWords({ tagLabels: ['Vegan'] })
  const out = applyWords(titled, answer({
    B2: 'Vegan curry',
    B5: '£5 off for staff',
    P2: 'Pop-up',
    L1: 'x'.repeat(201),
    B3: 'A card payment button with far too many words on it',
    B1: '',
    B4: 'Mystery dish',
  }), input, { names: NAMES, claims, brief: 'Shorter words' })
  assert.deepEqual(out.changed, [])
  assert.deepEqual(out.notes, [
    'Pepper wrote "Vegan", an allergen or diet word that isn\'t in its words or what you asked for, so the "Curry" button keeps its words.',
    'Pepper\'s words for the "Pay by Card" button were too long, so it keeps its words.',
    'Pepper wrote a price or an offer that isn\'t in the layout or what you asked for, so the "Staff" button keeps its words.',
    'Pepper left the title of the "Drinks" pop-up empty, so it keeps its words.',
    'Pepper\'s words for the label "Welcome" were too long, so it keeps its words.',
  ])
  // The brief holding the claim lets it through; a name the data gives is no new fact.
  const ok = applyWords(titled, answer({ B2: 'Vegan curry', B5: 'Staff 50%' }), input, { names: NAMES, claims, brief: 'Say vegan on the curry' })
  assert.deepEqual(ok.changed.map(c => c.ref), ['B2', 'B5'])
  // A ref not to write, or not in the layout, is ignored.
  const only = assistBoxes(titled, { scope: 'zone', zoneId: 'hello', names: NAMES })
  assert.deepEqual(applyWords(titled, answer({ B2: 'Curry!', Z9: 'x' }), only, { names: NAMES }).changed, [])
  // Pepper's characters that break builds are cleaned out.
  const clean = applyWords(titled, answer({ L1: '\u201cWelcome\u201d\u00a0in\u200b' }), only, { names: NAMES })
  assert.equal(zone(clean.proposal.layout, 'hello').text, '\u201cWelcome\u201d in')
})

test('the layout\'s problems stay the same and its warnings only go down', () => {
  const input = assistBoxes(LAYOUT, { scope: 'zone', zoneId: 'blank', names: NAMES })
  const out = applyWords(LAYOUT, answer({ L2: 'Bar' }), input, { names: NAMES })
  const before = layoutWarnings(LAYOUT).map(w => w.code)
  const after = layoutWarnings(out.proposal.layout).map(w => w.code)
  assert.ok(before.includes('empty_label') && !after.includes('empty_label'), 'the empty label warning goes')
  assert.equal(checksKept(LAYOUT, out.proposal.layout), null)
  // A warning more, or a problem more or less, is refused.
  const emptied = normaliseTillLayout({ ...LAYOUT, zones: LAYOUT.zones.map(z => (z.id === 'hello' ? { ...z, text: '' } : z)) })
  assert.equal(checksKept(LAYOUT, emptied), 'problems')
  const noOrder = normaliseTillLayout({ ...LAYOUT, zones: LAYOUT.zones.filter(z => z.id !== 'check') })
  assert.equal(checksKept(LAYOUT, noOrder), 'problems')
  // A pop-up's new title changes a warning's words, not the warning.
  const unopened = normaliseTillLayout({ ...LAYOUT, zones: LAYOUT.zones.map(z => (z.id === 'quick' ? { ...z, buttons: z.buttons.filter(b => b.id !== 'drinks') } : z)) })
  const titled = applyWords(unopened, answer({ P2: 'Drinks' }), assistBoxes(unopened, { scope: 'zone', zoneId: 'pop', fillEmpty: true, names: NAMES }), { names: NAMES })
  assert.equal(zone(titled.proposal.layout, 'pop').title, 'Drinks')
  assert.ok(layoutWarnings(titled.proposal.layout).some(w => w.code === 'popup_unopened' && w.message.includes('Drinks')))
})

test('the strip says what Pepper wrote', () => {
  assert.equal(wroteWords([{ kind: 'button' }]), 'Pepper wrote new words for a button. Not saved: check them in the preview, then Save.')
  assert.equal(wroteWords([{ kind: 'button' }, { kind: 'button' }, { kind: 'title' }, { kind: 'label' }]),
    'Pepper wrote new words for 2 buttons, a pop-up title and a label. Not saved: check them in the preview, then Save.')
  assert.equal(wroteWords([]), 'Pepper wrote new words for the layout. Not saved: check them in the preview, then Save.')
})
