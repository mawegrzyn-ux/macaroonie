// Pepper writes a kiosk design's words (shared/kioskAssist.js; the Pepper in
// the designers spec, 2.2): the 12 kinds of box, their refs and limits, what
// shows in place of an empty box, which boxes may be written, the facts and
// claims, the proposal (only the written paths change) and the translation
// notes. Pure: no model, no database. The route is api/test/kiosk-assist.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ASSIST_SCOPES, kioskBoxes, boxesToWrite, kioskData, kioskFacts, kioskClaims, applyKioskWords,
  translationNotes, languageName,
} from '../kioskAssist.js'
import { normaliseDesign, designWords, translationSources, TK, WORD_MAX, uiText } from '../kiosk.js'
import { TOKENS_MAX } from '../pepperAssist.js'

const EAT = '11111111-1111-4111-8111-111111111111'
const TAKE = '22222222-2222-4222-8222-222222222222'
const OFF = '33333333-3333-4333-8333-333333333333' // the group's, switched off
const OTHER = '44444444-4444-4444-8444-444444444444' // another group's order type
const MAINS = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const DESSERTS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const FOREIGN_SECTION = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const PAD_THAI = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const PIC = '/uploads/x.jpg'

const ctx = {
  orderTypes: [{ id: EAT, name: 'Eat in', is_active: true }, { id: TAKE, name: 'Take out', is_active: true }, { id: OFF, name: 'Delivery', is_active: false }],
  sections: { [MAINS]: 'Mains', [DESSERTS]: 'Desserts' },
  dishes: { [PAD_THAI]: 'Pad Thai' },
}

function full(extra = {}) {
  return normaliseDesign({
    start: { headline: 'Hello there', question: 'Here or away?', type_cards: { [EAT]: { label: 'Sit down', icon: 'none' }, [OTHER]: { label: 'Foreign' } } },
    menu: {
      banners: [{ id: 'b1', image_url: PIC, title: 'Fresh noodles', link: { kind: 'item', id: PAD_THAI } }, { id: 'b2', image_url: PIC, title: '' }],
      featured: [{ id: 'f1', image_url: PIC, title: 'Curry week', subtitle: 'Every curry', link: { kind: 'section', id: MAINS } }],
      section_tiles: [{ section_id: MAINS, title: 'Big plates' }, { section_id: FOREIGN_SECTION, title: 'Not ours' }, { section_id: DESSERTS, title: '' }],
    },
    checkout: { pay_counter: true, counter_note: 'Pay at the till', upsell: true, upsell_title: 'Fancy more?', thanks: 'Ta!' },
    done: { message: 'Wait by the screen', types: [{ order_type_id: EAT, message: 'We bring it over' }, { order_type_id: OTHER, message: 'Foreign done' }] },
    ...extra,
  })
}

const answer = (...pairs) => ({ boxes: pairs.map(([ref, words]) => ({ ref, words })) })
const byRef = boxes => Object.fromEntries(boxes.map(b => [b.ref, b]))

test('the scopes, and WORD_MAX holds the limits normaliseDesign() cuts to', () => {
  assert.deepEqual([...ASSIST_SCOPES], ['box', 'design'])
  assert.deepEqual({ ...WORD_MAX }, {
    headline: 60, question: 60, type: 40, banner: 80, featured: 60, featured_sub: 80, tile: 60,
    counter_note: 200, upsell_title: 60, thanks: 60, done_message: 200, done_type: 200,
  })
  const long = 'x'.repeat(300)
  const d = normaliseDesign({ start: { headline: long }, checkout: { counter_note: long }, done: { message: long } })
  assert.equal(d.start.headline.length, 60)
  assert.equal(d.checkout.counter_note.length, 200)
  assert.equal(d.done.message.length, 200)
})

test('the 12 kinds of box, their refs, paths and limits, in the designer\'s order', () => {
  const boxes = kioskBoxes(full(), ctx)
  assert.deepEqual(boxes.map(b => [b.ref, b.kind, b.path, b.max]), [
    ['H', 'headline', 'headline', 60],
    ['Q', 'question', 'question', 60],
    ['T1', 'type', 'type:' + EAT, 40],
    ['T2', 'type', 'type:' + TAKE, 40],
    ['B1', 'banner', 'banner:b1', 80],
    ['B2', 'banner', 'banner:b2', 80],
    ['F1', 'featured', 'featured:f1:title', 60],
    ['F1s', 'featured_sub', 'featured:f1:subtitle', 80],
    ['S1', 'tile', 'tile:' + MAINS, 60],
    ['S2', 'tile', 'tile:' + DESSERTS, 60],
    ['C', 'counter_note', 'counter_note', 200],
    ['U', 'upsell_title', 'upsell_title', 60],
    ['K', 'thanks', 'thanks', 60],
    ['D', 'done_message', 'done_message', 200],
    ['D1', 'done_type', 'done_message:' + EAT, 200],
  ])
  const r = byRef(boxes)
  assert.equal(new Set(boxes.map(b => b.kind)).size, 12)
  // A button for every active order type, with words of its own or not; none
  // for a switched-off one or another group's.
  assert.equal(r.T1.words, 'Sit down')
  assert.equal(r.T2.words, '')
  assert.ok(!boxes.some(b => b.id === OFF || b.id === OTHER || b.id === FOREIGN_SECTION))
  assert.equal(r.T1.name, 'the Eat in button')
  assert.equal(r.S1.name, 'the Mains section tile')
  assert.equal(r.F1s.name, 'the second line of featured tile 1')
  assert.equal(r.D1.name, 'the order done message for Eat in')
})

test('each box\'s translation key is the one translationSources() makes', () => {
  const d = full()
  const id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  // Words in every box, so translationSources() lists each one.
  d.start.type_cards[TAKE] = { label: 'Away', icon: 'none', image_url: null }
  d.menu.banners[1].title = 'Two'
  d.menu.section_tiles[2].title = 'Sweet'
  delete d.start.type_cards[OTHER]
  d.menu.section_tiles.splice(1, 1)
  d.done.types.splice(1, 1)
  const keys = translationSources({ designs: [{ id, name: 'Main kiosk', settings: d }] }).map(x => x.key).filter(k => k.startsWith('design:'))
  assert.equal(keys.length, 15)
  assert.deepEqual(kioskBoxes(normaliseDesign(d), ctx).map(b => TK.design(id, b.path)), keys)
  // designWords() is the one list behind both.
  assert.deepEqual(designWords(normaliseDesign(d)).map(w => TK.design(id, w.path)), keys)
})

test('an empty box says what shows in its place: built-in words in the design\'s language, a name, or nothing', () => {
  const empty = kioskBoxes(normaliseDesign({
    languages: { source: 'es', enabled: ['es'] },
    start: {},
    menu: { banners: [{ id: 'b1', image_url: PIC }], featured: [{ id: 'f1', image_url: PIC }], section_tiles: [{ section_id: DESSERTS }] },
    checkout: { send_counter: true },
    done: { types: [{ order_type_id: EAT }] },
  }), ctx)
  const r = byRef(empty)
  assert.equal(r.H.shows, 'the kiosk\'s own words: "' + uiText('es', 'order_here') + '"')
  assert.equal(r.H.shows, 'the kiosk\'s own words: "Pide aquí"')
  assert.equal(r.Q.shows, 'the kiosk\'s own words: "' + uiText('es', 'staying_or_going') + '"')
  assert.equal(r.C.shows, 'the kiosk\'s own words: "' + uiText('es', 'counter_note_sent') + '"')
  assert.equal(r.U.shows, 'the kiosk\'s own words: "' + uiText('es', 'anything_else') + '"')
  assert.equal(r.K.shows, 'the kiosk\'s own words: "' + uiText('es', 'thank_you') + '"')
  assert.equal(r.T1.shows, 'the order type\'s name: "Eat in"')
  assert.equal(r.S1.shows, 'the section\'s name: "Desserts"')
  for (const ref of ['B1', 'F1', 'F1s', 'D', 'D1']) assert.equal(r[ref].shows, 'nothing', ref)
  // The pay at the counter note follows "send to the counter", as the kiosk app does.
  assert.equal(byRef(kioskBoxes(normaliseDesign({}), ctx)).C.shows, 'the kiosk\'s own words: "' + uiText('en', 'counter_note') + '"')
  // The group's own built-in words win, as on the kiosk.
  assert.equal(byRef(kioskBoxes(normaliseDesign({}), { ...ctx, overrides: { 'ui:order_here': 'Order with us' } })).H.shows, 'the kiosk\'s own words: "Order with us"')
  // An order type's empty done message shows the message for every type.
  assert.equal(byRef(kioskBoxes(full(), ctx)).D1.shows, 'the message for every order type: "Wait by the screen"')
})

test('which boxes may be written: an empty one only for its own ask or with the tick', () => {
  const boxes = kioskBoxes(full(), ctx)
  const filled = boxes.filter(b => b.words).map(b => b.ref)
  const all = boxesToWrite(boxes, { scope: 'design' })
  assert.deepEqual(all.write, filled)
  assert.ok(!all.write.includes('T2') && !all.write.includes('B2') && !all.write.includes('S2'))
  assert.deepEqual(boxesToWrite(boxes, { scope: 'design', fillEmpty: true }).write, boxes.map(b => b.ref))
  assert.deepEqual(boxesToWrite(boxes, { scope: 'box', box: 'banner:b2' }).write, ['B2'])
  assert.deepEqual(boxesToWrite(boxes, { scope: 'box', box: 'tile:' + FOREIGN_SECTION }), { error: 'box' })
  assert.deepEqual(boxesToWrite(boxes, { scope: 'box', box: 'name' }), { error: 'box' })
  assert.deepEqual(boxesToWrite(kioskBoxes(normaliseDesign({}), { orderTypes: [] }), { scope: 'design' }), { error: 'nothing' })
  // The answer's token budget, and too many words for one go.
  assert.equal(boxesToWrite(boxes, { scope: 'box', box: 'headline' }).budget, 1000 + 100 + Math.ceil('Hello there'.length / 2))
  const many = boxes.map(b => ({ ...b, words: 'x'.repeat(10000) }))
  assert.ok(1000 + 100 * many.length + 5000 * many.length > TOKENS_MAX)
  assert.deepEqual(boxesToWrite(many, { scope: 'design' }), { error: 'too_long' })
})

test('the model is sent refs, names and words, never an id, a price or a picture', () => {
  const d = full()
  const boxes = kioskBoxes(d, ctx)
  const write = boxesToWrite(boxes, { scope: 'design' }).write
  const data = kioskData(d, boxes, write, { brand: 'Noodle Bar', designName: 'Main kiosk' })
  assert.deepEqual(data.kiosk, { design: 'Main kiosk', brand: 'Noodle Bar', language: 'English' })
  assert.deepEqual(data.write, write)
  const sent = JSON.stringify(data)
  assert.doesNotMatch(sent, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
  assert.doesNotMatch(sent, /uploads|b1|f1/)
  const r = Object.fromEntries(data.boxes.map(b => [b.ref, b]))
  assert.deepEqual(r.H, { ref: 'H', box: 'Start screen headline', where: 'the big heading on the start screen', max: 60, words: 'Hello there' })
  assert.equal(r.T2.when_empty, 'the order type\'s name: "Take out"')
  assert.equal(r.T2.about, 'the order type Take out')
  assert.equal(r.B1.about, 'links to the dish Pad Thai')
  assert.equal(r.F1.about, 'links to the Mains section')
  assert.equal(r.B2.when_empty, 'nothing')
  assert.ok(!('about' in r.B2))
  assert.equal(languageName('es'), 'Spanish')
  assert.equal(languageName('ca'), 'Catalan')
  assert.equal(kioskData(normaliseDesign({ languages: { source: 'fr' } }), [], []).kiosk.language, 'French')
})

test('only the written paths change, and normaliseDesign() of the proposal is the proposal', () => {
  const d = full()
  const before = structuredClone(d)
  const boxes = kioskBoxes(d, ctx)
  const write = boxes.map(b => b.ref)
  const words = {
    H: 'Welcome in', Q: 'Eating here?', T1: 'Stay', T2: 'Take it away', B1: 'Hot noodles', B2: 'Just in',
    F1: 'A week of curry', F1s: 'Each one different', S1: 'Mains', S2: 'Puddings', C: 'Please pay at the till.',
    U: 'Anything more?', K: 'Thanks!', D: 'Wait by the screen, please', D1: 'We bring it to you',
  }
  const out = applyKioskWords(d, boxes, answer(...Object.entries(words)), { write, brief: 'friendlier', facts: kioskFacts(boxes, ctx, 'friendlier'), claims: kioskClaims(d) })
  assert.deepEqual(d, before, 'the draft itself is never changed')
  assert.deepEqual(out.notes, [])
  assert.deepEqual(out.changed.map(c => c.ref), write)
  const p = out.proposal
  assert.equal(p.start.headline, 'Welcome in')
  assert.equal(p.start.question, 'Eating here?')
  assert.deepEqual(p.start.type_cards[EAT], { label: 'Stay', icon: 'none', image_url: null })
  assert.deepEqual(p.start.type_cards[TAKE], { label: 'Take it away', icon: 'none', image_url: null })
  assert.equal(p.start.type_cards[OTHER].label, 'Foreign', 'another group\'s button goes back as sent')
  assert.deepEqual(p.menu.banners.map(b => b.title), ['Hot noodles', 'Just in'])
  assert.equal(p.menu.featured[0].title, 'A week of curry')
  assert.equal(p.menu.featured[0].subtitle, 'Each one different')
  assert.deepEqual(p.menu.section_tiles.map(t => t.title), ['Mains', 'Not ours', 'Puddings'])
  assert.equal(p.checkout.counter_note, 'Please pay at the till.')
  assert.equal(p.checkout.upsell_title, 'Anything more?')
  assert.equal(p.checkout.thanks, 'Thanks!')
  assert.equal(p.done.message, 'Wait by the screen, please')
  assert.deepEqual(p.done.types.map(x => x.message), ['We bring it to you', 'Foreign done'])
  assert.deepEqual(normaliseDesign(p), p)
  // Set the written words back: nothing else differs from the draft.
  const back = structuredClone(p)
  back.start.headline = d.start.headline; back.start.question = d.start.question
  back.start.type_cards[EAT].label = 'Sit down'; delete back.start.type_cards[TAKE]
  back.menu.banners[0].title = 'Fresh noodles'; back.menu.banners[1].title = null
  back.menu.featured[0].title = 'Curry week'; back.menu.featured[0].subtitle = 'Every curry'
  back.menu.section_tiles[0].title = 'Big plates'; back.menu.section_tiles[2].title = null
  back.checkout.counter_note = 'Pay at the till'; back.checkout.upsell_title = 'Fancy more?'; back.checkout.thanks = 'Ta!'
  back.done.message = 'Wait by the screen'; back.done.types[0].message = 'We bring it over'
  assert.deepEqual(back, d)
})

test('words past a box\'s limit, empty, or the same keep the box\'s words', () => {
  const d = full()
  const boxes = kioskBoxes(d, ctx)
  const write = boxes.map(b => b.ref)
  const out = applyKioskWords(d, boxes, answer(['H', 'x'.repeat(61)], ['T1', 'y'.repeat(41)], ['C', 'z'.repeat(200)], ['Q', '  '], ['K', 'Ta!'], ['U', 'Fancy   more?']), { write })
  assert.deepEqual(out.changed.map(c => c.ref), ['C'])
  assert.equal(out.proposal.checkout.counter_note.length, 200)
  assert.equal(out.proposal.start.headline, 'Hello there')
  assert.equal(out.proposal.start.type_cards[EAT].label, 'Sit down')
  assert.deepEqual(out.notes, [
    'Pepper\'s words for the start screen headline were too long, so it keeps its words.',
    'Pepper left the start screen question empty, so it keeps its words.',
    'Pepper\'s words for the Eat in button were too long, so it keeps its words.',
  ])
  // A ref it may not write, or that isn't a box, is ignored.
  const one = applyKioskWords(d, boxes, answer(['H', 'Hi'], ['Q', 'Here?'], ['Z9', 'x']), { write: ['H'] })
  assert.deepEqual(one.changed.map(c => c.ref), ['H'])
  assert.equal(one.proposal.start.question, 'Here or away?')
  // Words are cleaned (rule 25): no invisible characters, one line.
  const clean = applyKioskWords(d, boxes, answer(['H', 'Hi\u200b there\u00a0\nfriend']), { write: ['H'] })
  assert.equal(clean.proposal.start.headline, 'Hi there friend')
})

test('an empty box stays empty unless it may be written', () => {
  const d = full()
  const boxes = kioskBoxes(d, ctx)
  const { write } = boxesToWrite(boxes, { scope: 'design' })
  const out = applyKioskWords(d, boxes, answer(['T2', 'Away'], ['B2', 'New'], ['H', 'Hi']), { write })
  assert.deepEqual(out.changed.map(c => c.ref), ['H'])
  assert.equal(out.proposal.start.type_cards[TAKE], undefined)
  assert.equal(out.proposal.menu.banners[1].title, null)
})

test('a new fact or an allergen or diet word keeps the box\'s words', () => {
  const d = full()
  const boxes = kioskBoxes(d, ctx)
  const write = boxes.map(b => b.ref)
  const facts = kioskFacts(boxes, ctx, '')
  const claims = kioskClaims(d, ['Vegan'])
  const out = applyKioskWords(d, boxes, answer(
    ['H', 'Mains from £5'], ['Q', 'Call 020 7946 0000'], ['B1', 'Vegan noodles'], ['F1', 'Gluten-free curry'], ['K', 'Thanks, Pad Thai fans'],
  ), { write, facts, claims })
  assert.deepEqual(out.changed.map(c => c.ref), ['K'], 'a dish name the design names is no new fact')
  assert.equal(out.notes.length, 4)
  assert.match(out.notes[0], /price or an offer/)
  assert.match(out.notes[1], /address or phone number/)
  assert.match(out.notes[2], /"Vegan"/)
  assert.match(out.notes[3], /"Gluten-free"/)
  // In the brief, a fact or a claim may go in.
  const brief = 'say they are vegan, from £5'
  const ok = applyKioskWords(d, boxes, answer(['H', 'Mains from £5'], ['B1', 'Vegan noodles']), { write, brief, facts: kioskFacts(boxes, ctx, brief), claims })
  assert.deepEqual(ok.changed.map(c => c.ref), ['H', 'B1'])
})

test('an allergen word in the design\'s own language is held', () => {
  const d = full({ languages: { source: 'es', enabled: ['es'] } })
  const boxes = kioskBoxes(d, ctx)
  const write = boxes.map(b => b.ref)
  const out = applyKioskWords(d, boxes, answer(['H', 'Sin leche ni huevos'], ['Q', '¿Aquí o para llevar?']), { write, claims: kioskClaims(d) })
  assert.deepEqual(out.changed.map(c => c.ref), ['Q'])
  assert.match(out.notes[0], /"leche"|"huevos"/i)
  // The same words on an English design aren't Spanish allergen names there.
  const en = full()
  const enOut = applyKioskWords(en, kioskBoxes(en, ctx), answer(['H', 'Sin leche ni huevos']), { write: ['H'], claims: kioskClaims(en) })
  assert.deepEqual(enOut.changed.map(c => c.ref), ['H'])
})

test('a note for each changed box with saved translations in other languages', () => {
  const changed = [
    { ref: 'H', name: 'the start screen headline', key: 'design:x:headline' },
    { ref: 'T1', name: 'the Eat in button', key: 'design:x:type:' + EAT },
    { ref: 'K', name: 'the order placed heading', key: 'design:x:thanks' },
  ]
  const saved = new Map([['design:x:headline', ['fr', 'es']], ['design:x:type:' + EAT, ['de']]])
  assert.deepEqual(translationNotes(changed, saved), [
    'The start screen headline: the Spanish and French translations still hold the old words. Update them on Menus > Menu translations.',
    'The Eat in button: the German translation still holds the old words. Update it on Menus > Menu translations.',
  ])
  assert.deepEqual(translationNotes(changed, new Map()), [])
})
