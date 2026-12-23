import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scEffectAmount, amountOf, pennies, reconSetup, cashDay, cashWeek, dayHasFigures, weekSubmitPlan } from '../cashRecon.js'

const CONFIG = {
  income_sources: [
    { id: 'pos', is_active: true },
    { id: 'deliveroo', is_active: true },
    { id: 'delivery_paid_out', is_active: true, exclude_from_recon: true },
    { id: 'old', is_active: false },
  ],
  sc_sources: [
    { id: 'tips', is_active: true, takings_effect: 'add', income_effect: 'none' },
    { id: 'sc', is_active: true, takings_effect: 'none', income_effect: 'subtract' },
    { id: 'refunded', is_active: true, takings_effect: 'subtract', income_effect: 'add' },
    { id: 'gone', is_active: false, takings_effect: 'add', income_effect: 'add' },
  ],
  payment_channels: [
    { id: 'cash', is_active: true, counts_as_cash: true },
    { id: 'card', is_active: true, counts_as_cash: false },
    { id: 'float', is_active: true },              // not said: counts as cash
    { id: 'closed', is_active: false, counts_as_cash: true },
  ],
}

const amounts = map => (kind, id) => map[kind + ':' + id]

test('scEffectAmount, amountOf and pennies', () => {
  assert.equal(scEffectAmount('add', 5), 5)
  assert.equal(scEffectAmount('subtract', 5), -5)
  assert.equal(scEffectAmount('none', 5), 0)
  assert.equal(scEffectAmount(undefined, 5), 0)
  assert.equal(amountOf('12.50'), 12.5)
  assert.equal(amountOf(''), 0)
  assert.equal(amountOf(null), 0)
  assert.equal(amountOf('abc'), 0)
  assert.equal(amountOf(Infinity), 0)
  assert.equal(pennies(0.1 + 0.2), 0.3)
  assert.equal(pennies(-0.004), 0)
  assert.ok(!Object.is(pennies(-0.004), -0))
  assert.equal(pennies('7.5'), 7.5)
})

test('reconSetup: active only, excluded income and non-cash channels apart', () => {
  const s = reconSetup(CONFIG)
  assert.deepEqual(s.sources.map(x => x.id), ['pos', 'deliveroo', 'delivery_paid_out'])
  assert.deepEqual(s.counted.map(x => x.id), ['pos', 'deliveroo'])
  assert.deepEqual(s.sc.map(x => x.id), ['tips', 'sc', 'refunded'])
  assert.deepEqual(s.channels.map(x => x.id), ['cash', 'card', 'float'])
  assert.deepEqual(s.cash.map(x => x.id), ['cash', 'float'])
  assert.deepEqual(reconSetup(null), { sources: [], counted: [], sales: [], other: [], sc: [], channels: [], cash: [] })
})

test('cashDay: the variance adds back what was paid out of the till', () => {
  const day = cashDay(reconSetup(CONFIG), {
    amount: amounts({
      'income:pos': '1000.10', 'income:deliveroo': 200.2, 'income:delivery_paid_out': 50, 'income:old': 999,
      'sc:tips': 30, 'sc:sc': 40, 'sc:refunded': 5, 'sc:gone': 1000,
      'takings:cash': '300.05', 'takings:card': 850.15, 'takings:float': 10, 'takings:closed': 77,
    }),
    expenses: 12.5, cardExpenses: 8, wagesPaid: 60,
  })
  // income 1200.30 (the source paid out elsewhere and the switched-off one left out)
  assert.equal(day.income, 1200.3)
  assert.equal(day.other_in, 0)
  assert.equal(day.income_left_out, 50)
  // takings 1160.20, cash 310.05
  assert.equal(day.takings, 1160.2)
  assert.equal(day.cash_takings, 310.05)
  assert.equal(day.service_charges, 75)
  // tips +30 (takings), sc -40 (income), refunded -5 +5 = 0  ->  -10
  assert.equal(day.sc_adjustment, -10)
  assert.equal(day.expenses, 12.5)
  assert.equal(day.card_expenses, 8)
  assert.equal(day.wages_paid, 60)
  assert.equal(day.expected, 1190.3)
  assert.equal(day.counted, 1232.7)
  // 1160.20 + 12.50 + 60 - (1200.30 - 10) = 42.40
  assert.equal(day.variance, 42.4)
})

test('cashDay: nothing typed is all zeros, and a shortfall is negative', () => {
  const setup = reconSetup(CONFIG)
  const empty = cashDay(setup)
  for (const v of Object.values(empty)) assert.equal(v, 0)
  const short = cashDay(setup, { amount: amounts({ 'income:pos': 100, 'takings:card': 90.01 }) })
  assert.equal(short.variance, -9.99)
})

test('cashWeek: the days add up, and wages not paid on a counted day count once', () => {
  const setup = reconSetup(CONFIG)
  const mon = cashDay(setup, { amount: amounts({ 'income:pos': 100, 'takings:cash': 100 }), wagesPaid: 20 })
  const tue = cashDay(setup, { amount: amounts({ 'income:pos': 50, 'takings:card': 45 }), expenses: 5 })
  assert.equal(mon.variance, 20)
  assert.equal(tue.variance, 0)
  // 70 of cash wages on the week's list: 20 paid on Monday, 50 on no counted day
  const week = cashWeek([mon, tue], 70)
  assert.equal(week.days, 2)
  assert.equal(week.income, 150)
  assert.equal(week.takings, 145)
  assert.equal(week.expenses, 5)
  assert.equal(week.wages_paid, 20)
  assert.equal(week.cash_wages, 70)
  assert.equal(week.wages_off_days, 50)
  assert.equal(week.variance, 70)
  // the week's variance doesn't depend on which day the wages were paid
  const monNone = cashDay(setup, { amount: amounts({ 'income:pos': 100, 'takings:cash': 100 }) })
  assert.equal(cashWeek([monNone, tue], 70).variance, week.variance)
  assert.equal(cashWeek([], 0).variance, 0)
})

// A source that counts in the cash-up but isn't sales (counts_as_sales
// false): a gift voucher sold for cash, a deposit taken. Its money is in the
// till, so the day expects it, but it is no income: the meal the voucher
// pays for is the sale, later.
const NOT_SALES = {
  ...CONFIG,
  income_sources: [
    ...CONFIG.income_sources,
    { id: 'vouchers_sold', is_active: true, counts_as_sales: false },
    // Left out of reconciliation wins: neither sales nor other money.
    { id: 'deposits_banked', is_active: true, counts_as_sales: false, exclude_from_recon: true },
    { id: 'old_vouchers', is_active: false, counts_as_sales: false },
  ],
}

test('reconSetup: counted sources split into sales and other money', () => {
  const s = reconSetup(NOT_SALES)
  assert.deepEqual(s.counted.map(x => x.id), ['pos', 'deliveroo', 'vouchers_sold'])
  assert.deepEqual(s.sales.map(x => x.id), ['pos', 'deliveroo'])
  assert.deepEqual(s.other.map(x => x.id), ['vouchers_sold'])
  // A source that doesn't say is sales.
  assert.deepEqual(reconSetup(CONFIG).sales.map(x => x.id), ['pos', 'deliveroo'])
  assert.deepEqual(reconSetup(CONFIG).other, [])
})

test('cashDay: a not-sales source balances the day and stays out of income', () => {
  const setup = reconSetup(NOT_SALES)
  // Food 100 and a 50 voucher, both paid in cash: 150 in the till.
  const day = cashDay(setup, {
    amount: amounts({
      'income:pos': 100, 'income:vouchers_sold': 50, 'income:deposits_banked': 30, 'income:old_vouchers': 999,
      'takings:cash': 150,
    }),
  })
  assert.equal(day.income, 100, 'the voucher is not income')
  assert.equal(day.other_in, 50)
  assert.equal(day.income_left_out, 30)
  assert.equal(day.expected, 150)
  assert.equal(day.counted, 150)
  assert.equal(day.variance, 0, 'balanced')

  // The service charge adjustment still applies on top of both.
  const sc = cashDay(setup, { amount: amounts({ 'income:pos': 100, 'income:vouchers_sold': 50, 'sc:tips': 10, 'takings:cash': 160 }) })
  assert.deepEqual([sc.income, sc.other_in, sc.sc_adjustment, sc.expected, sc.variance], [100, 50, 10, 160, 0])

  // Without the voucher's cash in the till the day is short by it.
  const short = cashDay(setup, { amount: amounts({ 'income:pos': 100, 'income:vouchers_sold': 50, 'takings:cash': 100 }) })
  assert.equal(short.variance, -50)

  // The same day with the source counted as sales: the variance is the
  // same, only Income changes.
  const asSales = cashDay(reconSetup(CONFIG), { amount: amounts({ 'income:pos': 150, 'takings:cash': 150 }) })
  assert.deepEqual([asSales.income, asSales.other_in, asSales.variance], [150, 0, 0])
})

test('cashWeek: other money in adds up with the days', () => {
  const setup = reconSetup(NOT_SALES)
  const mon = cashDay(setup, { amount: amounts({ 'income:pos': 100, 'income:vouchers_sold': 50, 'takings:cash': 150 }) })
  const tue = cashDay(setup, { amount: amounts({ 'income:vouchers_sold': 25.5, 'takings:card': 25.5 }) })
  const week = cashWeek([mon, tue], 0)
  assert.equal(week.income, 100)
  assert.equal(week.other_in, 75.5)
  assert.equal(week.expected, 175.5)
  assert.equal(week.variance, 0)
})

test('dayHasFigures: any amount entered, on a source left out or by card too; zeros and wages are not', () => {
  const setup = reconSetup(CONFIG)
  const day = (values, extra) => dayHasFigures(cashDay(setup, { amount: amounts(values), ...extra }))
  assert.equal(day({}), false)
  assert.equal(day({ 'income:pos': 0, 'takings:cash': '0.00' }, { wagesPaid: 60 }), false)
  assert.equal(day({ 'income:pos': '-5' }), true)
  assert.equal(day({ 'income:delivery_paid_out': 10 }), true)
  assert.equal(day({ 'sc:tips': 3 }), true)
  assert.equal(day({}, { cardExpenses: 8 }), true)
  assert.equal(dayHasFigures(undefined), false)
})

test('weekSubmitPlan: a day with a report goes, one without only with bulk on and the venue open', () => {
  const days = [
    { date: '2026-11-02', status: 'submitted', has_figures: true },
    { date: '2026-11-03', status: 'draft', has_figures: true },
    { date: '2026-11-04', status: 'draft', has_figures: false },
    { date: '2026-11-05', status: null },
    { date: '2026-11-06', status: null },
    { date: '2026-11-07', status: 'draft', has_figures: true },
    { date: '2026-11-08', status: null },
  ]
  // Closed on Friday the 6th; closed on Saturday the 7th too, which has a report.
  const openDates = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-08']
  const today = '2026-11-08'
  assert.deepEqual(weekSubmitPlan({ days, today, bulk: true, openDates }), {
    submit: ['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-07', '2026-11-08'],
    with_figures: ['2026-11-03', '2026-11-07'],
    empty: ['2026-11-04', '2026-11-05', '2026-11-08'],
    already: ['2026-11-02'],
    skipped: ['2026-11-06'],
  })
  const off = weekSubmitPlan({ days, today, bulk: false, openDates })
  assert.deepEqual(off.submit, ['2026-11-03', '2026-11-04', '2026-11-07'])
  assert.deepEqual(off.skipped, ['2026-11-05', '2026-11-06', '2026-11-08'])
  assert.deepEqual(weekSubmitPlan({ days, today, bulk: true }).skipped, [], 'no schedule: open every day')
  const thursday = weekSubmitPlan({ days, today: '2026-11-05', bulk: true, openDates })
  assert.deepEqual(thursday.submit, ['2026-11-03', '2026-11-04', '2026-11-05'], 'never a day after today, with figures or not')
  assert.deepEqual(thursday.skipped, [])
})
