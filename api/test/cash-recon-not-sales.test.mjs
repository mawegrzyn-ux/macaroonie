// Money in that counts in the cash-up but isn't sales (gift vouchers step C1,
// migration 326, docs/VOUCHERS.md section 7): an income source with
// counts_as_sales false is expected in the till, so the day balances, but it
// stays out of income (every Total income) and shows as other money in.
// Through the settings routes and the week route the week cards, the phone's
// Cash Up and Pepper read, and Pepper's cash_day, cash_week and
// submit_cash_day card; the rule is shared/cashRecon.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'
import { promptNotes } from '../src/ai/tools/cash.js'

const MONDAY = '2026-11-16'
let ids, owner, V, C, food, vouchers, cash

const dayOf = async date => (await ok(owner.get(`${C}/week/${MONDAY}`))).days.find(d => d.date === date)

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Ware', slug: 'not-sales-ware', timezone: 'Europe/London' }))).id
  C = `/api/venues/${V}/cash-recon`
  food = await ok(owner.post(`${C}/config/income-sources`, { name: 'Food', type: 'pos' }))
  vouchers = await ok(owner.post(`${C}/config/income-sources`, { name: 'Vouchers sold', counts_as_sales: false }))
  cash = await ok(owner.post(`${C}/config/payment-channels`, { name: 'Cash', type: 'cash' }))
})
after(closeApp)

test('an income source counts as sales unless it says not, and the setting reads back', async () => {
  assert.equal(food.counts_as_sales, true, 'the default')
  assert.equal(vouchers.counts_as_sales, false)
  const config = await ok(owner.get(`${C}/config`))
  const byName = Object.fromEntries(config.income_sources.map(s => [s.name, s.counts_as_sales]))
  assert.deepEqual(byName, { Food: true, 'Vouchers sold': false })

  // The edit form sends the whole source back: a change keeps it.
  const renamed = await ok(owner.put(`${C}/config/income-sources/${vouchers.id}`, { ...vouchers, name: 'Gift vouchers sold' }))
  assert.equal(renamed.counts_as_sales, false)
  await ok(owner.put(`${C}/config/income-sources/${vouchers.id}`, { name: 'Vouchers sold' }))
})

test('a voucher sold for cash balances the day and is other money in, never income', async () => {
  const date = MONDAY
  // Food 100 and a 50 voucher, both paid in cash: 150 in the till.
  await ok(owner.put(`${C}/daily/${date}`, {
    income: [{ source_id: food.id, gross_amount: 100 }, { source_id: vouchers.id, gross_amount: 50 }],
    takings: [{ channel_id: cash.id, amount: 150 }],
  }))
  const d = await dayOf(date)
  assert.equal(d.total_income, 100, 'the voucher is not income')
  assert.equal(d.total_other_in, 50)
  assert.equal(d.total_takings, 150)
  assert.equal(d.variance, 0, 'balanced')

  // Counted as sales, the same day still balances, and the voucher is
  // income: the meal it pays for would be income again.
  await ok(owner.patch(`${C}/config/income-sources/${vouchers.id}`, { counts_as_sales: true }))
  const asSales = await dayOf(date)
  assert.deepEqual([asSales.total_income, asSales.total_other_in, asSales.variance], [150, 0, 0])

  // Left out of reconciliation, the voucher's cash shows the day over by it.
  await ok(owner.patch(`${C}/config/income-sources/${vouchers.id}`, { counts_as_sales: false, exclude_from_recon: true }))
  const leftOut = await dayOf(date)
  assert.deepEqual([leftOut.total_income, leftOut.total_other_in, leftOut.variance], [100, 0, 50])

  await ok(owner.patch(`${C}/config/income-sources/${vouchers.id}`, { exclude_from_recon: false }))
  const back = await dayOf(date)
  assert.deepEqual([back.total_income, back.total_other_in, back.variance], [100, 50, 0])
})

test('the setting is Manage, and another group can\'t change it', async () => {
  assert.equal((await as(A.viewer, ids.a).patch(`${C}/config/income-sources/${vouchers.id}`, { counts_as_sales: true })).status, 403)
  const theirs = await as(B.owner, ids.b).patch(`${C}/config/income-sources/${vouchers.id}`, { counts_as_sales: true })
  assert.equal(theirs.status, 404)
  const config = await ok(owner.get(`${C}/config`))
  assert.equal(config.income_sources.find(s => s.id === vouchers.id).counts_as_sales, false)
})

const quiet = { info() {}, warn() {}, error() {}, debug() {} }
async function pepper(sub, name, input, { run = true } = {}) {
  const app = await getApp()
  const ctx = makeContext({
    app, channel: 'staff_mcp', tenantId: ids.a, log: quiet,
    auth: { authorization: 'Bearer test:' + sub }, principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
  })
  const tool = audienceTools('staff').find(t => t.name === name)
  assert.ok(tool, name)
  const parsed = parseInput(tool, input)
  const card = tool.describe ? await tool.describe(ctx, parsed) : null
  return { card, out: run ? await tool.run(ctx, parsed) : null }
}

test('Pepper: cash_day, cash_week and the submit card give other money in, so its figures add up', async () => {
  // The day above: Food 100 (sales) and a 50 voucher (not sales), 150 cash.
  const { out: day } = await pepper(A.owner, 'cash_day', { venue: 'Ware', date: MONDAY })
  assert.deepEqual(day.totals, {
    income: '£100.00', other_money_in: '£50.00', takings: '£150.00', cash_expenses: '£0.00', variance: '£0.00 (balances)',
  })
  const line = name => day.income.find(i => i.name === name)
  assert.equal(line('Vouchers sold').not_sales, true, 'the voucher is marked as other money in')
  assert.equal(line('Food').not_sales, undefined)

  const { out: week } = await pepper(A.owner, 'cash_week', { venue: 'Ware', week: MONDAY })
  const monday = week.days.find(d => d.status)
  assert.equal(monday.income, '£100.00')
  assert.equal(monday.other_money_in, '£50.00')
  assert.equal(week.totals.income, '£100.00')
  assert.equal(week.totals.other_money_in, '£50.00')

  const { card } = await pepper(A.owner, 'submit_cash_day', { venue: 'Ware', date: MONDAY }, { run: false })
  assert.ok(card.lines.includes('Income £100.00, other money in £50.00, takings £150.00, cash expenses £0.00'), card.lines.join(' | '))

  // Left out of reconciliation, the source is neither income nor other money in.
  await ok(owner.patch(`${C}/config/income-sources/${vouchers.id}`, { exclude_from_recon: true }))
  try {
    const { out: leftOut } = await pepper(A.owner, 'cash_day', { venue: 'Ware', date: MONDAY })
    assert.equal(leftOut.totals.other_money_in, undefined, 'only when there is some')
    assert.equal(leftOut.totals.variance, '£50.00 (more cash than expected)')
    const v = leftOut.income.find(i => i.name === 'Vouchers sold')
    assert.deepEqual([v.not_sales, v.left_out], [undefined, true])
  } finally {
    await ok(owner.patch(`${C}/config/income-sources/${vouchers.id}`, { exclude_from_recon: false }))
  }

  // What Pepper is told the variance is holds on these figures: takings 150 -
  // expected (income 100 + other money in 50) = 0.
  const note = promptNotes.find(n => n.startsWith('Cash reconciliation:'))
  assert.match(note, /expected \(income \+ other money in, adjusted for service charge\)/)
})
