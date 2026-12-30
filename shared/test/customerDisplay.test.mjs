import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normaliseDisplay, displayProblems, displayWarnings, DISPLAY_TEMPLATES, templateDisplay, placeDisplayZone, regrid, sizeFor, proportionOf, fitDisplay,
  displayView, pageOf, cleanSignature, signaturePath, PAGE_KEYS, zoneFitsPage, SIGNATURE,
} from '../customerDisplay.js'
import { zoneHtml, bigAmount } from '../customerDisplayHtml.js'

const L = n => '01ARZ3NDEKTSV4RRFFQ69G5F' + String(n).padStart(2, '0')
const line = (n, name, price, qty = 1, more = {}) => ({ id: L(n), name, unit_price: price, qty, status: 'new', modifiers: [], combo: [], vat_rate: 20, ...more })

test('every starting point can be saved and says something on every page', () => {
  for (const t of DISPLAY_TEMPLATES) {
    const d = templateDisplay(t.key)
    assert.deepEqual(displayProblems(d), [], t.key)
    assert.deepEqual(displayWarnings(d), [], t.key)
    assert.deepEqual(normaliseDisplay(d), d, t.key + ' normalises to itself')
  }
})

test('a design is kept in range, and what it does not know is dropped', () => {
  const d = normaliseDisplay({
    width: 99999, height: 'x', cols: 4, rows: 4, background: 'red', junk: 1,
    questions: [{ id: 'a', text: 'Bag?', answers: ['Yes', 'No'] }, { id: 'a', text: 'Again' }],
    pages: { welcome: { zones: [{ type: 'order' }, { type: 'text', x: 9, w: 9, text: 'Hi' }, { type: 'email', for: 'receipt', news: true }, { type: 'nothing' }] },
      order: { zones: [{ id: 'x', type: 'pictures', pictures: ['javascript:alert(1)', '/uploads/a.png', '//evil.example/x', { url: 'https://a.example/b.png' }] }, { id: 'x', type: 'text' }] } },
  })
  assert.equal(d.width, 7680)
  assert.equal(d.height, 800)
  assert.equal(d.background, '#ffffff')
  assert.equal(d.junk, undefined)
  assert.equal(d.questions.length, 1)
  const [words, email, ...rest] = d.pages.welcome.zones
  assert.deepEqual([words.type, words.x, words.w], ['text', 3, 1])
  assert.equal(rest.length, 0, 'no order on the Welcome page')
  assert.equal(email.for, 'newsletter', 'there is no receipt before an order')
  assert.equal(email.news, false)
  assert.deepEqual(d.pages.order.zones[0].pictures, ['/uploads/a.png', 'https://a.example/b.png'])
  assert.notEqual(d.pages.order.zones[0].id, d.pages.order.zones[1].id)
  assert.deepEqual(Object.keys(d.pages), PAGE_KEYS)
  assert.equal(zoneFitsPage('question', 'welcome'), false)
})

test('zones on top of each other and questions with nothing to pick stop a save', () => {
  const d = normaliseDisplay({
    questions: [{ id: 'q', text: '', answers: ['Yes'] }],
    pages: { order: { zones: [{ id: 'a', type: 'text', w: 5, h: 5 }, { id: 'b', type: 'question', x: 4, w: 4, h: 4 }] } },
  })
  const p = displayProblems(d)
  assert.deepEqual(p.map(x => x.page), ['order', 'order', null])
  assert.deepEqual(p[0].zones, ['a', 'b'])
})

test('a new zone goes where there is room, and a new grid keeps every zone in its place', () => {
  const d = templateDisplay('tablet')
  assert.equal(placeDisplayZone(d, 'order', 'text'), null, 'the page is full')
  const at = placeDisplayZone(d, 'welcome', 'pictures')
  assert.deepEqual(at, { x: 0, y: 4, w: 6, h: 4 })
  const g = regrid(d, 24, 16)
  assert.deepEqual(displayProblems(g), [])
  assert.deepEqual([g.pages.order.zones[1].x, g.pages.order.zones[1].w], [14, 10])
  for (const [c, r] of [[7, 5], [5, 9], [3, 3]]) assert.deepEqual(displayProblems(regrid(d, c, r)), [], c + 'x' + r)
})

test('a proportion keeps the longer side and the way up', () => {
  assert.deepEqual(sizeFor('4:3', { width: 800, height: 1280 }), { width: 960, height: 1280 })
  assert.deepEqual(sizeFor('1:1', { width: 1280, height: 800 }), { width: 1280, height: 1280 })
  assert.equal(proportionOf({ width: 1920, height: 1080 }), '16:9')
  assert.equal(proportionOf({ width: 800, height: 480 }), null)
  assert.deepEqual(fitDisplay({ width: 1280, height: 800 }, 1920, 1080), { scale: 1.35, left: 96, top: 0 })
})

test('a guest sees dishes and money, never a note, a name or who served', () => {
  const check = {
    id: L(1), order_no: 12, tab_name: 'Sam Secret', note: 'rude', server_id: 's',
    lines: [line(1, 'Pad Thai', 1250, 2, { note: 'allergic', modifiers: [{ label: 'Prawns', price: 150 }] }), line(2, 'Gone', 900, 1, { status: 'voided' })],
    discounts: [{ id: 'd', name: 'Staff friend', type: 'amount', value: 300, scope: 'check' }], charges: [],
    payments: [{ id: 'p', tender: 'cash', amount: 1000, change: 0 }, { id: 'x', amount: 500, voided: true, change: 50 }],
  }
  const v = displayView(check, 'pay')
  assert.deepEqual([v.lines.length, v.lines[0].total, v.lines[0].parts, v.total, v.paid, v.left, v.change], [1, 2500, [{ text: 'Prawns', price: 300 }], 2500, 1000, 1500, 0])
  assert.doesNotMatch(JSON.stringify(v), /Sam|rude|allergic|Gone/)
  assert.equal(pageOf(v), 'pay')
  assert.equal(pageOf({ ...v, stage: 'order' }), 'order')
  assert.equal(pageOf(displayView({ id: L(3), lines: [], payments: [] })), 'welcome', 'an order with nothing on it yet')
  assert.deepEqual(displayView(null), { stage: 'idle' })
  assert.equal(pageOf(null), 'welcome')
})

test('words are escaped, and the big amount follows the page', () => {
  const d = normaliseDisplay({ pages: { order: { zones: [{ type: 'order' }, { type: 'text', y: 1, text: '{venue} <b>' }, { type: 'amount', y: 2 }] } } })
  const ctx = { design: d, page: 'order', venue: { name: 'A & B' }, view: { lines: [{ id: '1', qty: 1, name: '<img src=x>', total: 100, parts: [] }], total: 5, left: 3, paid: 2, change: 0 } }
  const [order, text, amount] = d.pages.order.zones
  assert.match(zoneHtml(order, ctx), /&lt;img src=x&gt;/)
  assert.match(zoneHtml(text, ctx), /A &amp; B &lt;b&gt;/)
  assert.deepEqual([bigAmount(amount, 'order', ctx.view), bigAmount(amount, 'pay', ctx.view), bigAmount(amount, 'thanks', { paid: 5 }), bigAmount(amount, 'thanks', { change: 7 }), bigAmount(amount, 'thanks', { left: 5 })].map(x => x.label), ['Total', 'To pay', 'Paid', 'Change', 'To pay'], 'paid at the counter: still to pay')
})

test('a signature is strokes of whole numbers on the paper, and a dot is not one', () => {
  const s = cleanSignature({ strokes: [[10, 10, 200.4, 90, 5000, -3], [300, 300, 320, 310]], extra: 1 })
  assert.deepEqual(s, { strokes: [[10, 10, 200, 90, 1000, 0], [300, 300, 320, 310]] })
  assert.equal(signaturePath(s), 'M10 10L200 90L1000 0M300 300L320 310')
  for (const bad of [null, {}, { strokes: [[1, 1]] }, { strokes: [[1, 2, 3]] }, { strokes: [['a', 'b']] }, { strokes: [[5, 5, 6, 6, 5, 5, 6, 6, 5, 5]] },
    { strokes: [Array(SIGNATURE.points * 2 + 2).fill(1)] }, { strokes: Array(SIGNATURE.strokes + 1).fill([1, 1]) }]) assert.equal(cleanSignature(bad), null)
})

test('a gift voucher sold is shown without who it is for', () => {
  const v = displayView({ id: 'c', status: 'open', lines: [], vouchers: [{ id: 'v', form: 'email', for: 'Ann Secret', amount: 2000, at: '2026-12-12T12:00:00Z' }] })
  assert.match(v.adds[0].label, /^Gift voucher, emailed/)
  assert.doesNotMatch(JSON.stringify(v), /Ann/)
})
