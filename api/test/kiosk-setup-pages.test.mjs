// What the Kiosks page, the Kiosk designer and the Receipt & ticket designer
// say (admin/src/components/pos/kioskSetupWords.js, printDesignWords.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import { normaliseDesign } from '../../shared/kiosk.js'
import { designGoes, designOf, designsSentence, groupSays, kioskLines, kiosksShowing, ratioNote, showsOn } from '../../admin/src/components/pos/kioskSetupWords.js'
import { printDesignGoes, printDesignsSentence, printsWhere } from '../../admin/src/components/pos/printDesignWords.js'

const A = { id: 'a', name: 'Summer' }, B = { id: 'b', name: 'Winter' }
const kiosk = (name, settings = {}) => ({ id: name, name, kind: 'kiosk', settings })

test('a kiosk shows the design picked for it, else the first', () => {
  assert.equal(designOf([A, B], kiosk('Door', { design_id: 'b' })), B)
  assert.equal(designOf([A, B], kiosk('Door', { design_id: 'gone' })), A)
  assert.equal(designOf([], kiosk('Door')), null)
  assert.deepEqual(kiosksShowing([A, B], [kiosk('Door'), kiosk('Bar', { design_id: 'b' })], 'a').map(k => k.name), ['Door'])
})

test('a kiosk\'s row: what guests see, how they pay, where it counts', () => {
  const setup = { kiosk_designs: [A], revenue_streams: [{ id: 's', name: 'Kiosk sales' }], printers: [{ id: 'p', name: 'Front' }] }
  assert.deepEqual(kioskLines(kiosk('Door', { revenue_stream_id: 's', receipt_printer_id: 'p', order_numbers: { from: 100, to: 199 } }), setup, 'Terminal 1'),
    ['Shows Summer. Cards are paid on Terminal 1.', 'Sales count in Kiosk sales. Receipts print on Front. Order numbers 100 to 199.'])
  assert.deepEqual(kioskLines(kiosk('Door'), { kiosk_designs: [] }), ['Shows the standard look. No card machine, so guests pay at the counter.'])
})

test('the designer\'s list says which kiosk shows which', () => {
  assert.equal(designsSentence([], []), 'No designs yet, so kiosks have the standard look.')
  assert.equal(designsSentence([A], []), '1 design. There is no kiosk here to show one yet.')
  assert.equal(designsSentence([A, B], [kiosk('Door')]), '2 designs. Door shows Summer.')
  assert.equal(designsSentence([A, B], [kiosk('Door'), kiosk('Bar')]), '2 designs. Both kiosks here show Summer.')
  assert.equal(designsSentence([A, B], [kiosk('Door'), kiosk('Bar', { design_id: 'b' })]), '2 designs. Door shows Summer and Bar shows Winter.')
  assert.equal(designsSentence([A, B], ['1', '2', '3', '4'].map((n, i) => kiosk(n, i ? {} : { design_id: 'b' }))), '2 designs. The 4 kiosks here show 2 of them.')
  assert.equal(showsOn([kiosk('Door'), kiosk('Bar')]), 'On Door and Bar.')
})

test('deleting the first design moves the kiosks with none picked', () => {
  assert.equal(designGoes(A, [A, B]), 'Kiosks with no design picked show this one. They go to Winter instead.')
  assert.equal(designGoes(A, [A]), 'Kiosks with no design picked show this one. They go to the standard look instead.')
  assert.equal(designGoes(B, [A, B]), '')
})

test('every group of the designer says what it is set to, with a design as it comes', () => {
  const d = normaliseDesign({})
  for (const id of ['brand', 'start', 'menu', 'choices', 'checkout', 'done', 'languages', 'layout', 'screen', 'timing']) {
    assert.match(groupSays(id, d), /^[A-Z0-9]/, id + ' says something')
  }
  assert.equal(groupSays('checkout', normaliseDesign({ checkout: { pay_card: false, pay_counter: false } })), 'No way to pay')
  assert.equal(groupSays('start', d), 'No pictures')
  assert.equal(groupSays('timing', normaliseDesign({ behaviour: { idle_secs: 80, record_journeys: false } })), 'Asks "Still there?" after 80 seconds, visits not recorded')
})

test('a banner\'s own shape says when it isn\'t what was typed', () => {
  assert.equal(ratioNote({ w: 4, h: 1 }), '')
  assert.match(ratioNote({ w: 1, h: 2 }), /shows square/)
  assert.match(ratioNote({ w: 30, h: 1 }), /shows 10 by 1/)
})

test('where a ticket or receipt design prints', () => {
  const at = id => ({ v1: 'Ware', v2: 'Hertford' })[id]
  assert.equal(printsWhere([], at), 'It doesn\'t print anywhere yet.')
  assert.equal(printsWhere([{ use: 'kitchen', venue_id: 'v1' }, { use: 'kitchen', venue_id: 'v2' }, { use: 'station', venue_id: 'v1', station_name: 'Grill' }], at),
    'Kitchen tickets at Ware and Hertford. Grill\'s tickets at Ware.')
  assert.equal(printsWhere([{ use: 'receipt', venue_id: null }, { use: 'receipt', venue_id: 'v1' }], at), 'Till receipts and bills at every venue.')
  assert.equal(printDesignGoes([{ use: 'receipt', venue_id: null }], at), 'Till receipts and bills at every venue go back to the usual layout.')
  assert.equal(printDesignGoes([], at), '')
  const designs = [{ id: 'k', kind: 'kitchen', name: 'Slips' }, { id: 'r', kind: 'receipt', name: 'Plain' }]
  assert.equal(printDesignsSentence(designs, { k: [{ use: 'kitchen' }] }), '1 ticket design and 1 receipt design. Plain doesn\'t print anywhere yet.')
  assert.equal(printDesignsSentence([], {}), 'No designs yet, so tickets and receipts print the usual way.')
})
