// Delivery by postcode (shared/delivery.js): how postcodes are read, which
// area one is in, what a save is refused for, and what delivery adds to a
// basket (shared/orderPricing.js priceBasket() with delivery).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fullPostcode, areaPostcode, readPostcodes, areaFor, areaName, areaMinimum, checkPostcode, areasProblem, addressLine } from '../delivery.js'
import { priceBasket } from '../orderPricing.js'

const areas = [
  { id: 'near', name: 'Ware', postcodes: ['SG12', 'SG13 7'], fee_pence: 250, min_order_pence: 1500 },
  { id: 'far', name: '', postcodes: ['SG1', 'EN11', 'W1'], fee_pence: 500, min_order_pence: null },
  { id: 'street', name: 'The Maltings', postcodes: ['SG12 8HG'], fee_pence: 0, min_order_pence: 0 },
]
const idOf = p => areaFor(areas, p)?.id ?? null

test('a whole postcode, however it is typed', () => {
  assert.equal(fullPostcode('sg127ab'), 'SG12 7AB')
  assert.equal(fullPostcode(' SG12  7ab '), 'SG12 7AB')
  assert.equal(fullPostcode('sg12-7ab.'), 'SG12 7AB')
  assert.equal(fullPostcode('m11ae'), 'M1 1AE')
  assert.equal(fullPostcode('ec1a1bb'), 'EC1A 1BB')
  for (const bad of ['', 'SG12', 'SG12 7', 'SG12 7A', '12345', 'SG12 7AB1', null, undefined]) assert.equal(fullPostcode(bad), null, String(bad))
})

test('a postcode of an area: a district, a sector or a whole one', () => {
  assert.equal(areaPostcode('sg12').postcode, 'SG12')
  assert.equal(areaPostcode('sg1 2').postcode, 'SG1 2', 'the space makes it a sector')
  assert.equal(areaPostcode('sg127').postcode, 'SG12 7', 'only one thing it can be')
  assert.equal(areaPostcode('sg127ab').postcode, 'SG12 7AB')
  assert.equal(areaPostcode('ec1a').postcode, 'EC1A')
  assert.match(areaPostcode('SG').problem, /too wide/)
  assert.match(areaPostcode('SG12 7A').problem, /isn't a postcode/)
  assert.match(areaPostcode('Ware').problem, /isn't a postcode/)
})

test('postcodes pasted in one box', () => {
  assert.deepEqual(readPostcodes('SG12, sg13 7\nEN11;SG12'), { postcodes: ['SG12', 'SG13 7', 'EN11'], problems: [] })
  assert.deepEqual(readPostcodes('SG12 SG13 7 EN11 SG14 1AA').postcodes, ['SG12', 'SG13 7', 'EN11', 'SG14 1AA'])
  const r = readPostcodes('SG12, SG, Ware')
  assert.deepEqual(r.postcodes, ['SG12'])
  assert.equal(r.problems.length, 2)
  assert.deepEqual(readPostcodes(''), { postcodes: [], problems: [] })
  // A range is refused: read as two postcodes it would leave SG13 out.
  assert.deepEqual(readPostcodes('SG12-SG14, EN11'), { postcodes: ['EN11'], problems: ['SG12-SG14: type each one, with commas between them.'] })
  assert.deepEqual(readPostcodes('sg1 - 3').postcodes, [])
})

test('the area a postcode is in: the first part whole, the closest match first', () => {
  assert.equal(idOf('SG12 7AB'), 'near')
  assert.equal(idOf('SG1 2AB'), 'far', 'SG1 and SG12 are not the same')
  assert.equal(idOf('SG13 7QQ'), 'near')
  assert.equal(idOf('SG13 8QQ'), null, 'another sector')
  assert.equal(idOf('SG12 8HG'), 'street', 'one postcode of its own beats its district')
  assert.equal(idOf('W1D 3QU'), 'far', 'W1 takes in W1D')
  assert.equal(idOf('W11 3QU'), null, 'but not W11')
  assert.equal(areaFor([{ id: 'x', postcodes: ['W1'] }, { id: 'y', postcodes: ['W1D'] }], 'W1D 3QU').id, 'y')
  assert.equal(areaFor(areas, 'SG12'), null, 'a whole postcode is asked for')
  assert.equal(areaFor(null, 'SG12 7AB'), null)
})

test('what the guest is told', () => {
  assert.equal(checkPostcode(areas, '').code, 'empty')
  assert.equal(checkPostcode(areas, 'SG12').code, 'postcode')
  assert.equal(checkPostcode(areas, 'cb1 1aa').error, "Sorry, we don't deliver to CB1 1AA")
  const ok = checkPostcode(areas, 'sg127ab')
  assert.deepEqual([ok.ok, ok.postcode, ok.area.id], [true, 'SG12 7AB', 'near'])
})

test('names, minimums and addresses', () => {
  assert.equal(areaName(areas[0]), 'Ware')
  assert.equal(areaName(areas[1]), 'SG1, EN11, W1')
  assert.equal(areaName({ postcodes: ['A1', 'A2', 'A3', 'A4', 'A5'] }), 'A1, A2, A3 and 2 more')
  assert.equal(areaMinimum(areas[0], 1000), 1500)
  assert.equal(areaMinimum(areas[1], 1000), 1000, "none of its own: the venue's")
  assert.equal(areaMinimum(areas[2], 1000), 0, 'none at all, on purpose')
  assert.equal(addressLine({ line1: '1 High Street', line2: '', town: 'Ware', postcode: 'SG12 9DP', instructions: 'Bell' }), '1 High Street, Ware, SG12 9DP')
  assert.equal(addressLine(null), '')
})

test('what a save is refused for', () => {
  assert.equal(areasProblem(areas), null, 'a street inside a district is fine')
  assert.equal(areasProblem([]), null)
  assert.match(areasProblem([{ name: 'Ware', postcodes: [] }]).text, /Ware has no postcodes/)
  const twice = areasProblem([{ postcodes: ['SG12'] }, { postcodes: ['SG13', 'SG12'] }])
  assert.deepEqual([twice.index, twice.text], [1, 'SG12 is in two areas: keep it in one.'])
  assert.match(areasProblem([{ postcodes: ['sg12'] }]).text, /is written SG12/)
})

test('the delivery charge on a basket: in the total, not in the subtotal or the minimum, with the highest VAT of the dishes', () => {
  const items = {
    hot: { id: 'hot', name: 'Curry', price_pence: 1000, vat_rate: 20 },
    cold: { id: 'cold', name: 'Salad', price_pence: 500, vat_rate: 0 },
  }
  const lines = [{ item_id: 'hot', qty: 1 }, { item_id: 'cold', qty: 1 }]
  const plain = priceBasket(items, lines, { tipPercent: 10 })
  const q = priceBasket(items, lines, { tipPercent: 10, delivery: { fee_pence: 300 } })
  assert.equal(plain.delivery_fee_pence, 0)
  assert.equal(q.delivery_fee_pence, 300)
  assert.equal(q.subtotal_pence, 1500)
  assert.equal(q.own_subtotal_pence, 1500)
  assert.equal(q.tip_pence, plain.tip_pence, 'no tip on the charge')
  assert.equal(q.total_pence, plain.total_pence + 300)
  assert.equal(q.charges_pence, 300)
  assert.deepEqual([q.charges[0].kind, q.charges[0].label, q.charges[0].vat_rate, q.charges[0].vat_pence, q.charges[0].removable], ['delivery', 'Delivery', 20, 50, false])
  assert.equal(q.vat_pence, plain.vat_pence + 50)
  assert.equal(priceBasket(items, [{ item_id: 'cold', qty: 1 }], { delivery: { fee_pence: 300 } }).charges[0].vat_pence, 0, 'zero rated food, zero rated delivery')
  assert.deepEqual(priceBasket(items, lines, { delivery: { fee_pence: 0 } }).charges, [], 'free delivery is no line')
  assert.deepEqual(priceBasket(items, [], { delivery: { fee_pence: 300 } }).charges, [], 'an empty basket costs nothing')
})
