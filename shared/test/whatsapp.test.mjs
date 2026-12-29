// The WhatsApp guest chat's own rules (shared/whatsapp.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../whatsapp.js'

const ID = '0df3be66-1ce3-4014-bd58-31f946748a2d'
const card = { id: ID, title: 'Book this table?', lines: ['Soho', 'Friday 8 January 2027 at 19:00', '4 people'], confirmLabel: 'Confirm booking' }

test('a card is one message with two buttons Meta takes', () => {
  const [m, ...rest] = w.answerMessages({ said: 'Please check this.', card })
  assert.equal(rest.length, 0)
  assert.match(m.body, /^Please check this\.\n\n\*Book this table\?\*\nSoho/)
  assert.deepEqual(m.buttons.map(b => b.title), ['Confirm booking', 'No thanks'])
  assert.ok(m.buttons.every(b => b.title.length <= w.BUTTON_MAX))
  assert.deepEqual(w.pressed(m.buttons[0].id), { yes: true, id: ID })
  assert.deepEqual(w.pressed(m.buttons[1].id), { yes: false, id: ID })
  assert.equal(w.pressed('yes:nonsense'), null)
})

test('words too long to sit above the buttons go first, on their own', () => {
  const out = w.answerMessages({ said: 'x'.repeat(1000), card })
  assert.equal(out.length, 2)
  assert.equal(out[0].buttons, undefined)
  assert.ok(out[1].body.length <= w.CARD_MAX && out[1].body.startsWith('*Book this table?*'))
  const long = w.answerMessages({ said: '', card: { ...card, lines: ['y'.repeat(2000)] } })
  assert.ok(long[0].body.length <= w.CARD_MAX)
})

test('the allergy line is added by the code, once, when the question or the answer touches allergens', () => {
  for (const [asked, said] of [['any nuts in it?', 'The curry has none listed.'], ['what is good', 'Satay, which contains peanuts.'], ['is it gluten-free', 'Yes'], ['I am coeliac', 'See these'], ['does the satay have cashews', 'No.'], ['are there prawns in it', 'No.']]) {
    const [m] = w.answerMessages({ said, asked })
    assert.equal(m.body.split(w.ALLERGY_LINE).length, 2, asked)
  }
  assert.ok(w.answerMessages({ said: 'Try the curry.', asked: 'what can he eat', avoided: true })[0].body.includes(w.ALLERGY_LINE))
  assert.ok(!w.answerMessages({ said: 'We open at 12:00.', asked: 'when do you open' })[0].body.includes(w.ALLERGY_LINE))
  assert.equal(w.answerMessages({ said: 'No nuts. ' + w.ALLERGY_LINE, asked: 'nuts' })[0].body.split(w.ALLERGY_LINE).length, 2)
})

test('someone ill now is told apart from someone with an allergy', () => {
  for (const t of ['my throat is closing up', 'I can\u2019t breathe', 'she is having an allergic reaction', 'his lips are swollen', 'anaphylaxis', 'we used her epipen',
    'I\'m having difficulty breathing', 'I can\'t breath', 'he is not breathing', 'my son has an allergic reaction', 'I think it\'s an allergic reaction', 'allergic reaction help', 'my throat is itchy and I have hives']) assert.equal(w.reactionNow(t), 'now', t)
  assert.equal(w.reactionNow('my wife had an allergic reaction to your curry'), 'maybe')
  assert.equal(w.reactionNow('he can\'t breathe, he had this once before'), 'maybe', 'a sign is never taken for a story')
  for (const t of ['I have a nut allergy', 'allergic to milk', 'does it contain fish', 'table for 4 tomorrow', 'I carry an epipen, is the curry ok',
    'I had an allergic reaction to peanuts last year, which dishes are safe?', 'my daughter had a bad reaction to prawns once, table for 4 at 7', 'anaphylactic to nuts, what can I eat?']) assert.ok(!w.reactionNow(t), t)
})

test('asking for a person', () => {
  for (const t of ['can I speak to someone', 'human please', 'Person', 'I want to talk to the manager', 'is there a real person there', 'can someone call me', 'pass me to your manager', 'get me a human']) assert.ok(w.wantsPerson(t), t)
  for (const t of ['table for one person', '4 people tomorrow', 'one person please, at 7', 'add another person to my booking',
    'can you get me a table for 1 person tomorrow at 7', 'get me a table for someone\'s birthday at 7', 'can we chat about a table for 6, one person is vegan', 'get me a table for our team on Friday']) assert.ok(!w.wantsPerson(t), t)
})

test('a typed yes is only a yes on its own', () => {
  for (const t of ['yes', 'Yes please!', 'ok', 'confirm']) assert.ok(w.saysYes(t), t)
  for (const t of ['yes but at 8', 'yes, 4 people', 'no']) assert.ok(!w.saysYes(t), t)
})

test('markdown becomes what WhatsApp draws, and a long text is cut between words', () => {
  assert.equal(w.plainText('## Menu\n**Pad thai** and [the site](https://a.example/x)'), '*Menu*\n*Pad thai* and the site: https://a.example/x')
  const parts = w.pieces('word '.repeat(2000))
  assert.ok(parts.length > 1 && parts.every(p => p.length <= w.TEXT_MAX))
  assert.equal(parts.join(' ').replace(/\s+/g, ' ').trim(), 'word '.repeat(2000).trim())
})

test('the first line says it is an AI and how to reach a person', () => {
  const g = w.LINES.greeting({ restaurant: 'One Thai Cafe', phone: '01234 567890', privacy: 'https://x.example/privacy' })
  assert.match(g, /I'm an AI assistant, not a person/)
  assert.match(g, /call us on 01234 567890/)
  assert.match(g, /https:\/\/x\.example\/privacy$/)
})
