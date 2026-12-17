// The parts every designer's "Write with Pepper" shares (shared/pepperAssist.js;
// the Pepper in the designers spec, 2.0 to 2.0.3 and 4.2): the brief and the
// quick words, the token budget, the fact check, the allergen and diet word
// check, empty boxes and the keep rule's loop. Pure: no model, no database.
// The email designer's own rule on top of these is shared/test/emailAssist.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BRIEF_MAX, TOKENS_MAX, ASSIST_PICKS, addToBrief, plainChars, clip, tokenBudget,
  factTokens, factSet, briefLinks, claimWords, newClaims, emptyAllowed, applyBoxes, orderNotes,
} from '../pepperAssist.js'
import { STANDARD_ALLERGENS } from '../menuTags.js'
import { ALLERGEN_NAMES } from '../kioskText.js'

const answer = (...pairs) => ({ boxes: pairs.map(([ref, words]) => ({ ref, words })) })

// ── Constants and the brief ─────────────────────────────────

test('the brief, the token cap and the quick words', () => {
  assert.equal(BRIEF_MAX, 500)
  assert.equal(TOKENS_MAX, 16000)
  assert.deepEqual(ASSIST_PICKS.map(x => x.label), ['Friendlier', 'Shorter', 'More formal', 'Fix the spelling'])
  assert.equal(ASSIST_PICKS[0].words, 'Make it friendlier and more personal.')
  assert.equal(ASSIST_PICKS[3].words, 'Fix the spelling, grammar and punctuation only. Change nothing else.')
  assert.ok(Object.isFrozen(ASSIST_PICKS) && Object.isFrozen(ASSIST_PICKS[0]))
})

test('a quick word adds its sentence to the brief, once, never past BRIEF_MAX', () => {
  assert.equal(addToBrief('', 'Make it shorter.'), 'Make it shorter.')
  assert.equal(addToBrief('mention parking', 'Make it shorter.'), 'mention parking. Make it shorter.')
  assert.equal(addToBrief('Mention parking!  ', 'Make it shorter.'), 'Mention parking! Make it shorter.')
  assert.equal(addToBrief('Make it shorter.', 'Make it shorter.'), 'Make it shorter.')
  const long = 'x'.repeat(490)
  assert.equal(addToBrief(long, 'Make it shorter.'), long)
})

test('plainChars and clip', () => {
  assert.equal(plainChars('a\r\nb\u2028c\td\u00a0e\u200bf\ufeffg\u0007h'), 'a\nb\nc d efgh')
  assert.equal(plainChars(null), '')
  assert.equal(clip('short'), 'short')
  assert.equal(clip('Your table at the Thai Garden is ready for you'), 'Your table at the Thai Garden...')
  assert.equal(clip('x'.repeat(40)), 'x'.repeat(30) + '...')
})

test('tokenBudget: 1000, 100 a box to write, half their characters; null past TOKENS_MAX', () => {
  const boxes = [{ ref: 'A', words: 'x'.repeat(41) }, { ref: 'B', words: 'yy' }, { ref: 'C', words: 'z'.repeat(1000) }]
  assert.equal(tokenBudget(boxes, ['A', 'B']), 1000 + 200 + 22)
  assert.equal(tokenBudget(boxes, []), 1000)
  const big = Array.from({ length: 20 }, (_, i) => ({ ref: 'T' + i, words: 'w'.repeat(1500) }))
  assert.equal(tokenBudget(big, big.map(b => b.ref)), null)
  assert.equal(tokenBudget(big, ['T3']), 1000 + 100 + 750)
})

// ── Addresses and facts ─────────────────────────────────────

test('briefLinks: web, mailto:, tel: and site paths; never javascript: or data:', () => {
  const links = briefLinks('Link (https://x.example/menu), mail mailto:hi@x.example, call tel:+442079460958, see /p/about. Not javascript:alert(1) or data:text/html,x or /')
  assert.deepEqual(links.map(l => l.href), ['https://x.example/menu', 'mailto:hi@x.example', 'tel:+442079460958', '/p/about'])
  assert.equal(links[0].typed, 'https://x.example/menu')
  assert.deepEqual(briefLinks('the same https://a.example and https://a.example'), [{ typed: 'https://a.example', href: 'https://a.example' }])
  // A bare domain only with a lower-case ending: a missing space after a full stop, or a name, stays words.
  assert.deepEqual(briefLinks('Mention our new Sunday brunch.Parking is at the back, e.g. by the bins. Ask Mr.Smith'), [])
  assert.deepEqual(briefLinks('See ThaiGarden.co.uk or www.Example.COM').map(l => l.href), ['https://ThaiGarden.co.uk', 'https://www.Example.COM'])
})

test('factTokens: addresses, phone numbers and amounts, and nothing in ordinary words', () => {
  const keys = text => factTokens(text).map(x => x.kind + ' ' + x.key)
  assert.deepEqual(keys('https://x.example/a'), ['address web:x.example/a'])
  assert.deepEqual(keys('visit thaigarden.co.uk.'), ['address web:thaigarden.co.uk'])
  assert.deepEqual(keys('(www.x.example)'), ['address web:x.example'])
  assert.deepEqual(keys('hello@x.example'), ['address mail:hello@x.example'])
  assert.deepEqual(keys('Call +44 20 7946 0958 today'), ['address tel:442079460958'])
  assert.deepEqual(keys('We have refunded £24.50'), ['amount £24.50'])
  assert.deepEqual(keys('10% off'), ['amount 10%'])
  for (const words of ['We hold tables for 15 minutes', '19:30', 'Friday 15 May', 'e.g.', 'a.m. and p.m.', 'Order #42', 'first_last']) assert.deepEqual(factTokens(words), [], words)
  // Phone numbers with dots or a slash; dates and times are none.
  assert.deepEqual(keys('Call us on 020.7946.0958'), ['address tel:02079460958'])
  assert.deepEqual(keys('Appelez le 01.23.45.67.89'), ['address tel:0123456789'])
  assert.deepEqual(keys('Ruf an: 030/12345678'), ['address tel:03012345678'])
  for (const words of ['On 15.05.2026 at 19.30', 'On 15/05/2026', 'On 2026-05-15', 'Open 12.00-22.00', 'From 12.00 - 15.00']) assert.deepEqual(factTokens(words), [], words)
  // Amounts with the currency after the number, and currency codes, as one key.
  for (const words of ['We refunded 24,50 €.', 'We refunded 24.50 EUR.', 'Refunded €24.50']) assert.deepEqual(keys(words), ['amount €24.50'], words)
  for (const words of ['Refund: GBP 24.50', '24.50 GBP back', '£24.50']) assert.deepEqual(keys(words), ['amount £24.50'], words)
  assert.deepEqual(keys('A £1,000 deposit'), ['amount £1000'])
  assert.deepEqual(keys('10,5 % off'), ['amount 10.50%'])
  // A missing space after a full stop is no address.
  assert.deepEqual(factTokens('See you soon.Thanks for booking'), [])
  assert.deepEqual(keys('Book at ThaiGarden.co.uk'), ['address web:thaigarden.co.uk'])
})

test('factSet: every text\'s keys, and a web address\'s host', () => {
  const keys = factSet(['Book at https://x.example/book?a=1', 'Call 020 7946 0958', '£5 off', null])
  assert.deepEqual([...keys].sort(), ['£5', 'tel:02079460958', 'web:x.example', 'web:x.example/book?a=1'].sort())
  assert.equal(factSet([]).size, 0)
})

// ── Allergen and diet words (2.0.2) ─────────────────────────

test('claimWords: the 14 allergens, the group\'s tag labels and names passed in, each once', () => {
  const base = claimWords()
  assert.ok(Object.isFrozen(base))
  const keys = base.map(c => c.key).filter(Boolean)
  for (const a of STANDARD_ALLERGENS) assert.ok(keys.includes(a.label.toLowerCase()), a.label)
  assert.ok(keys.includes('free from'))
  const more = claimWords({ tagLabels: ['Vegan', 'Gluten-free', 'Nuts', '', null], names: Object.values(ALLERGEN_NAMES.es) })
  const moreKeys = more.map(c => c.key).filter(Boolean)
  assert.ok(moreKeys.includes('vegan') && moreKeys.includes('gluten-free') && moreKeys.includes('frutos-de-cáscara'))
  // A space and a hyphen are one key: "Dairy free" and "Dairy-free" are one claim.
  assert.equal(claimWords({ tagLabels: ['Dairy free', 'Dairy-free'] }).filter(c => c.key === 'dairy-free').length, 1)
  assert.equal(moreKeys.filter(k => k === 'nuts').length, 1)
  // 'Gluten' is in both lists: once.
  assert.equal(moreKeys.filter(k => k === 'gluten').length, 1)
})

test('newClaims: an allergen or diet word the box and the brief don\'t hold', () => {
  const claims = claimWords({ tagLabels: ['Vegan', 'Vegetarian', 'Gluten-free'] })
  // The 14 allergens, singular or plural, any case.
  assert.deepEqual(newClaims('Now with a nut crumble'), ['nut'])
  assert.deepEqual(newClaims('Contains EGGS and milk'), ['EGGS', 'milk'])
  assert.deepEqual(newClaims('Our peanut sauce'), ['peanut'])
  // A word ending -free and "free from", without being told; the longer word names it.
  assert.deepEqual(newClaims('Our nut-free kitchen'), ['nut-free'])
  assert.deepEqual(newClaims('Dairy-free desserts, free from nasties'), ['Dairy-free', 'free from'])
  assert.deepEqual(newClaims('Dairy\u2011free'), ['Dairy\u2011free'])
  // The group's own labels, as written or with a space for the hyphen.
  assert.deepEqual(newClaims('A vegan curry, gluten free', { claims }), ['vegan', 'gluten free'])
  assert.deepEqual(newClaims('Vegetarian options', { claims }), ['Vegetarian'])
  // Held by the box's own words or the brief: fine.
  assert.deepEqual(newClaims('A vegan curry', { had: ['Our Vegan curry'], claims }), [])
  assert.deepEqual(newClaims('Nut-free and gluten-free', { had: ['', 'mention we are nut-free'], claims }), ['gluten-free'])
  assert.deepEqual(newClaims('Fresh nuts', { had: ['Nuts'] }), [])
  // "nuts" held does not let "nut-free" in.
  assert.deepEqual(newClaims('Nut-free', { had: ['contains nuts'] }), ['Nut-free'])
  // "X free" with a space in the box or the brief holds Pepper's "X-free", and the other way round.
  assert.deepEqual(newClaims('All our dishes are nut-free', { had: ['All our dishes are nut free'] }), [])
  assert.deepEqual(newClaims('Our curries are nut-free', { had: ['', 'Say our curries are nut free'] }), [])
  assert.deepEqual(newClaims('Our curries are nut free', { had: ['Say our curries are nut-free'] }), [])
  assert.deepEqual(newClaims('dairy-free', { had: ['dairy free please'], claims: claimWords({ tagLabels: ['Dairy free'] }) }), [])
  assert.deepEqual(newClaims('Gluten free', { had: ['gluten-free'], claims }), [])
  // ...but only that word: "nut free" held does not let "gluten-free" in.
  assert.deepEqual(newClaims('Nut-free and gluten-free', { had: ['nut free'] }), ['gluten-free'])
  // Ordinary words are no claim: a word only beginning like an allergen, "free" on its own.
  for (const words of ['Free delivery on Fridays', 'Kids eat free', 'Feel free to ask', 'Nutmeg and cinnamon', 'Fishermen welcome', 'Eggplant curry', 'A milkshake']) assert.deepEqual(newClaims(words, { claims }), [], words)
})

test('newClaims: the allergens in the design\'s language (the kiosk passes ALLERGEN_NAMES)', () => {
  const es = claimWords({ names: Object.values(ALLERGEN_NAMES.es) })
  assert.deepEqual(newClaims('Sin frutos de cáscara', { claims: es }), ['frutos de cáscara'])
  assert.deepEqual(newClaims('Con huevo y leche', { claims: es }), ['huevo', 'leche'])
  const fr = claimWords({ names: Object.values(ALLERGEN_NAMES.fr) })
  assert.deepEqual(newClaims('Sans lait ni œufs', { claims: fr }), ['lait', 'œufs'])
  // Without the language's names, a Spanish word gets through: the reason the kiosk passes them.
  assert.deepEqual(newClaims('Sin leche'), [])
})

// ── Empty boxes (2.0.1) ─────────────────────────────────────

test('emptyAllowed: an empty box only when asked for alone, or with the tick', () => {
  assert.equal(emptyAllowed({ words: 'Order here' }), true)
  assert.equal(emptyAllowed({ words: '' }), false)
  assert.equal(emptyAllowed({ words: '   ' }), false)
  assert.equal(emptyAllowed({ words: '' }, { oneBox: true }), true)
  assert.equal(emptyAllowed({ words: '' }, { fillEmpty: true }), true)
  // Only true counts: the tick is off unless it is ticked.
  assert.equal(emptyAllowed({ words: '' }, { fillEmpty: 'yes', oneBox: 1 }), false)
  // The designer's own reading: a till pop-up saved with no title reads "Pop-up".
  assert.equal(emptyAllowed({ words: 'Pop-up' }, { empty: true }), false)
  assert.equal(emptyAllowed({ words: 'Pop-up' }, { empty: true, fillEmpty: true }), true)
})

// ── The keep rule's loop ────────────────────────────────────

const BOXES = () => [
  { ref: 'T1', words: 'Order here', max: 30, name: 'the start headline' },
  { ref: 'T2', words: 'Staying or going?', max: 30, name: 'the start question' },
  { ref: 'T3', words: '', max: 30, name: 'the banner title' },
]

test('applyBoxes: refs to write only, the first answer per ref, strings only; the same words are no change', () => {
  const r = applyBoxes(BOXES(), answer(['T1', 'Order your lunch here'], ['T1', 'Second'], ['T9', 'Nope'], ['T2', 42], ['T2', 'Eat in or take away?']), { write: ['T1'] })
  assert.deepEqual([...r.changed], [['T1', 'Order your lunch here']])
  assert.deepEqual(r.notes, [])
  // Written back as sent, or the same once read (spaces): no change and no note.
  const same = applyBoxes(BOXES(), answer(['T1', 'Order here'], ['T2', '  Staying   or going? ']), { write: ['T1', 'T2'] })
  assert.equal(same.changed.size, 0)
  assert.deepEqual(same.notes, [])
  // Nothing to write, or no answer.
  assert.equal(applyBoxes(BOXES(), null, { write: ['T1'] }).changed.size, 0)
  assert.equal(applyBoxes(BOXES(), answer(['T1', 'x']), {}).changed.size, 0)
})

test('applyBoxes: the default reading cleans words to one line', () => {
  const r = applyBoxes(BOXES(), answer(['T1', ' Order\u200b\n your\tlunch\u00a0here ']), { write: ['T1'] })
  assert.equal(r.changed.get('T1'), 'Order your lunch here')
})

test('applyBoxes: empty, too long, a new fact and a new claim keep the box\'s words, with notes', () => {
  const r = applyBoxes(BOXES(), answer(
    ['T1', '   '],
    ['T2', 'Are you staying with us today or are you taking it away?'],
    ['T3', ''],
  ), { write: ['T1', 'T2', 'T3'] })
  assert.equal(r.changed.size, 0)
  assert.deepEqual(orderNotes(r.notes), [
    'Pepper left the start headline empty, so it keeps its words.',
    'Pepper\'s words for the start question were too long, so it keeps its words.',
  ])
  const facts = applyBoxes(BOXES(), answer(['T1', 'Order here, 10% off'], ['T2', 'Call 020 7946 0958']), { write: ['T1', 'T2'] })
  assert.equal(facts.changed.size, 0)
  assert.deepEqual(orderNotes(facts.notes), [
    'Pepper wrote a price or an offer that isn\'t in the design or what you asked for, so the start headline keeps its words.',
    'Pepper wrote an address or phone number that isn\'t in the design or what you asked for, so the start question keeps its words.',
  ])
  // A fact the brief holds, or another box: fine. The designer names its design.
  const ok = applyBoxes(BOXES(), answer(['T1', 'Order here, 10% off'], ['T2', 'Not 5% off']), { write: ['T1', 'T2'], brief: 'Mention 10% off', where: 'the kiosk' })
  assert.deepEqual([...ok.changed.keys()], ['T1'])
  assert.deepEqual(orderNotes(ok.notes), ['Pepper wrote a price or an offer that isn\'t in the kiosk or what you asked for, so the start question keeps its words.'])
  // Claims only when the designer passes them; the box's own words and the brief count.
  const claims = claimWords({ tagLabels: ['Vegan'] })
  const c = applyBoxes([{ ref: 'T1', words: 'Our vegan menu', max: 60, name: 'the headline' }, { ref: 'T2', words: 'Hello', max: 60, name: 'the greeting' }],
    answer(['T1', 'Our tasty vegan menu'], ['T2', 'Hello, try our gluten-free and vegan dishes']), { write: ['T1', 'T2'], claims })
  assert.deepEqual([...c.changed.keys()], ['T1'])
  assert.deepEqual(orderNotes(c.notes), ['Pepper wrote "gluten-free" and "vegan", allergen or diet words that aren\'t in its words or what you asked for, so the greeting keeps its words.'])
  const one = applyBoxes([{ ref: 'T2', words: 'Hello', max: 60, name: 'the greeting' }], answer(['T2', 'Hello, nut-free here']), { write: ['T2'], claims })
  assert.deepEqual(orderNotes(one.notes), ['Pepper wrote "nut-free", an allergen or diet word that isn\'t in its words or what you asked for, so the greeting keeps its words.'])
  assert.deepEqual([...applyBoxes([{ ref: 'T2', words: 'Hello', max: 60 }], answer(['T2', 'Hello, nut-free here']), { write: ['T2'], claims, brief: 'say we are nut-free' }).changed.keys()], ['T2'])
  // The box says "nut free" and Pepper fixes the spelling to "nut-free": it goes in.
  const fix = applyBoxes([{ ref: 'T2', words: 'All our dishes are nut free', max: 60 }], answer(['T2', 'All our dishes are nut-free']), { write: ['T2'], claims: claimWords() })
  assert.deepEqual([...fix.changed.keys()], ['T2'])
  assert.deepEqual(fix.notes, [])
  assert.deepEqual([...applyBoxes([{ ref: 'T2', words: 'Our curries', max: 60 }], answer(['T2', 'Our curries are nut-free']), { write: ['T2'], claims, brief: 'Say our curries are nut free' }).changed.keys()], ['T2'])
  // No claims passed: no claim check.
  assert.deepEqual([...applyBoxes([{ ref: 'T2', words: 'Hello', max: 60 }], answer(['T2', 'Vegan, nut-free']), { write: ['T2'] }).changed.keys()], ['T2'])
})

test('applyBoxes: a designer\'s own reading, limit and last check, with notes in box order', () => {
  const boxes = [
    { ref: 'A', words: 'Hello', old: 'Hello', max: 5 },
    { ref: 'B', words: 'Bye', old: 'Bye', max: 50 },
    { ref: 'C', words: 'Wait', old: 'Wait', max: 50 },
  ]
  const seen = []
  const read = (box, words) => {
    seen.push(box.ref)
    return { value: { text: words.toUpperCase() }, plain: words, notes: ['read ' + box.ref], long: box.ref === 'A' && words.length > box.max }
  }
  const check = (box, value, plain) => (plain.includes('later') ? 'Not ' + box.ref + ': ' + value.text : null)
  const r = applyBoxes(boxes, answer(['C', 'Wait for it later'], ['A', 'Hello there'], ['B', 'Goodbye']), {
    write: ['A', 'B', 'C'], read, check, name: b => 'box ' + b.ref,
  })
  assert.deepEqual(seen, ['A', 'B', 'C'])
  assert.deepEqual([...r.changed], [['B', { text: 'GOODBYE' }]])
  assert.deepEqual(orderNotes([...r.notes, { at: 0, text: 'added later for A' }, { at: 1, text: 'read B' }]), [
    'read A', 'Pepper\'s words for box A were too long, so it keeps its words.', 'added later for A',
    'read B',
    'read C', 'Not C: WAIT FOR IT LATER',
  ])
  // same from the reading stops a box with no note but the reading's.
  const s = applyBoxes(boxes, answer(['A', 'HELLO']), { write: ['A'], read: () => ({ notes: ['n'], same: true }) })
  assert.equal(s.changed.size, 0)
  assert.deepEqual(orderNotes(s.notes), ['n'])
  // An empty answer for a box that was empty: kept, no note (wasEmpty).
  const e = applyBoxes([{ ref: 'A', words: '', max: 9 }], answer(['A', ' ']), { write: ['A'] })
  assert.equal(e.changed.size, 0)
  assert.deepEqual(e.notes, [])
})

test('applyBoxes: an empty box is written only when the designer lists it (emptyAllowed())', () => {
  const boxes = BOXES()
  const write = fillEmpty => boxes.filter(b => emptyAllowed(b, { fillEmpty })).map(b => b.ref)
  const said = answer(['T1', 'Order your lunch'], ['T3', 'New this week'])
  assert.deepEqual([...applyBoxes(boxes, said, { write: write(false) }).changed.keys()], ['T1'])
  assert.deepEqual([...applyBoxes(boxes, said, { write: write(true) }).changed.keys()], ['T1', 'T3'])
})
