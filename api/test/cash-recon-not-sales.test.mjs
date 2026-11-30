// Money in that counts in the cash-up but isn't sales (gift vouchers step C1,
// migration 326, docs/VOUCHERS.md section 7): an income source with
// counts_as_sales false is expected in the till, so the day balances, but it
// stays out of income (every Total income) and shows as other money in.
// Through the settings routes and the week route the week cards, the phone's
// Cash Up and Pepper read; the rule is shared/cashRecon.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'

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
