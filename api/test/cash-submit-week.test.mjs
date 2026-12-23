// Submit week asks before it sends (outstanding 756): what the page
// announces (weekSubmitPlan() over what the week route returns, in
// submitWeekQuestion()'s words) is what the server then submits and skips,
// for a week with figures, zeros, nothing, closed days and days still ahead,
// with "Allow bulk week submission" on and off. And why a refused save
// failed is said. The page itself has no test runner here: its own part is
// in the browser check.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { addDays } from './support/cashWeek.mjs'
import { withTenant } from '../src/config/db.js'
import { submitWeek } from '../src/routes/cashRecon.js'
import { weekSubmitPlan, DAY_SUBMITTED } from '../../shared/cashRecon.js'
import {
  submitWeekQuestion, unsubmitWeekQuestion, submittedWords, unsubmittedWords, saveFailedWords,
} from '../../admin/src/components/cashRecon/submitWords.js'

let ids, owner, C, till, tin, V

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Zqx Ware', slug: 'zqx-ware', timezone: 'Europe/London' }))).id
  C = `/api/venues/${V}/cash-recon`
  till = await ok(owner.post(`${C}/config/income-sources`, { name: 'Till' }))
  tin = await ok(owner.post(`${C}/config/payment-channels`, { name: 'Cash', type: 'cash' }))
  // Open every day of the week, but for the Thursdays and Fridays fillWeek() closes.
  for (let dow = 0; dow < 7; dow++) await ok(owner.put(`/api/venues/${V}/schedule/template/${dow}`, { is_open: true, slot_interval_mins: 15 }))
})
after(closeApp)

const day = (date, amount) => ok(owner.put(`${C}/daily/${date}`, {
  income: [{ source_id: till.id, gross_amount: amount }], takings: [{ channel_id: tin.id, amount }],
}))

// A week with one of each: Mon submitted, Tue saved with nothing but zeros,
// Wed with figures, Thu closed, Fri closed but with figures, Sat and Sun
// not started.
async function fillWeek(monday) {
  const [mon, tue, wed, thu, fri] = [0, 1, 2, 3, 4].map(n => addDays(monday, n))
  await ok(owner.post(`/api/venues/${V}/schedule/exceptions`, { name: 'Closed ' + thu, date_from: thu, date_to: fri, is_closed: true }))
  await day(mon, 100)
  await day(tue, 0)
  await day(wed, 80)
  await day(fri, 40)
  await ok(owner.post(`${C}/daily/${mon}/submit`, {}))
}

// What the page works out from the week route's answer, as WeekSubmitButton does.
const announced = (week, today = week.today) => weekSubmitPlan({
  days: week.days, today, bulk: week.allow_bulk_submit, openDates: week.open_dates,
})
const same = (res, plan) => {
  assert.deepEqual(res.submitted, plan.submit, 'submitted')
  assert.deepEqual(res.already_submitted, plan.already, 'already submitted')
  assert.deepEqual(res.skipped, plan.skipped, 'skipped')
}
const londonDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())

test('a whole past week, bulk on: the days announced are the days submitted', async () => {
  const monday = '2026-11-02'
  await fillWeek(monday)
  await ok(owner.patch(`${C}/settings`, { allow_bulk_submit: true }))
  const from = londonDay()
  const week = await ok(owner.get(`${C}/week/${monday}`))
  assert.ok([from, londonDay()].includes(week.today), 'the venue\'s today: ' + week.today)
  assert.deepEqual(week.days.map(d => d.has_figures ?? null), [true, false, true, null, true, null, null])
  const plan = announced(week)
  const q = submitWeekQuestion(plan, 'Zqx Ware')
  assert.equal(q.ask, 'Submit 5 days for Zqx Ware: Tue 3, Wed 4, Fri 6, Sat 7, Sun 8 November?')
  assert.equal(q.detail, '2 have figures. 3 have nothing entered and will be submitted with no takings: Tue 3, Sat 7, Sun 8.')

  const res = await ok(owner.post(`${C}/week/${monday}/submit`, {}))
  same(res, plan)
  assert.deepEqual(res.skipped, ['2026-11-05'], 'only the closed day with no report')
  assert.equal(submittedWords(res.submitted), 'Submitted 5 days.')
  assert.equal(announced(await ok(owner.get(`${C}/week/${monday}`))).submit.length, 0, 'nothing left to ask about')
})

test('a whole past week, bulk off: only the days with a report', async () => {
  const monday = '2026-11-09'
  await fillWeek(monday)
  await ok(owner.patch(`${C}/settings`, { allow_bulk_submit: false }))
  const plan = announced(await ok(owner.get(`${C}/week/${monday}`)))
  const q = submitWeekQuestion(plan, 'Zqx Ware')
  assert.equal(q.ask, 'Submit 3 days for Zqx Ware: Tue 10, Wed 11, Fri 13 November?')
  assert.equal(q.detail, '2 have figures. 1 has nothing entered and will be submitted with no takings: Tue 10.')
  const res = await ok(owner.post(`${C}/week/${monday}/submit`, {}))
  same(res, plan)
  assert.deepEqual(res.skipped, ['2026-11-12', '2026-11-14', '2026-11-15'])
})

// The route takes today from the clock, so the days still ahead are checked
// on what the route runs, with the day pinned to that week's Saturday.
for (const [monday, bulk] of [['2026-11-16', true], ['2026-11-23', false]]) {
  test('days after today are neither announced nor sent, bulk ' + (bulk ? 'on' : 'off'), async () => {
    await fillWeek(monday)
    await ok(owner.patch(`${C}/settings`, { allow_bulk_submit: bulk }))
    const saturday = addDays(monday, 5), sunday = addDays(monday, 6)
    const plan = announced(await ok(owner.get(`${C}/week/${monday}`)), saturday)
    assert.equal(plan.submit.includes(saturday), bulk, 'today, open with nothing entered')
    const res = await withTenant(ids.a, tx => submitWeek(tx, ids.a, V, monday, { by: 'test', lastDay: saturday }))
    same(res, plan)
    assert.ok(![...res.submitted, ...res.skipped, ...res.already_submitted].includes(sunday))
    assert.equal((await ok(owner.get(`${C}/week/${monday}`))).days[6].status, null, 'Sunday untouched')
  })
}

test('the question: an empty week leads with that, days are named so no span covers one that isn\'t sent', () => {
  const plan = (empty, figures = []) => ({ submit: [...empty, ...figures].sort(), empty, with_figures: figures })
  const week = Array.from({ length: 7 }, (_, i) => addDays('2026-11-02', i))
  const ask = p => submitWeekQuestion(p, 'Zqx Ware').ask
  assert.equal(ask(plan(week)), 'Nothing is entered for any of these 7 days. Submit 7 days for Zqx Ware, 2 to 8 November, with no takings?')
  assert.equal(ask(plan(['2026-11-03'])), 'Nothing is entered for this day. Submit 1 day for Zqx Ware, Tue 3 November, with no takings?')
  const some = submitWeekQuestion(plan(['2026-11-03', '2026-11-05', '2026-11-08'], ['2026-11-02', '2026-11-04', '2026-11-06', '2026-11-07']), 'Zqx Ware')
  assert.equal(some.ask, 'Submit 7 days for Zqx Ware, 2 to 8 November?')
  assert.equal(some.detail, '4 have figures. 3 have nothing entered and will be submitted with no takings: Tue 3, Thu 5, Sun 8.')
  assert.equal(submitWeekQuestion(plan([], week), 'Zqx Ware').detail, 'They all have figures.')
  assert.equal(submitWeekQuestion(plan([], ['2026-11-04']), 'Zqx Ware').detail, 'It has figures.')
  assert.equal(ask(plan([], ['2026-11-30', '2026-12-01'])), 'Submit 2 days for Zqx Ware, 30 November to 1 December?')
  assert.equal(ask(plan([], ['2026-11-30', '2026-12-02'])), 'Submit 2 days for Zqx Ware: Mon 30 November, Wed 2 December?')
  assert.equal(submitWeekQuestion(plan([]), 'Zqx Ware'), null, 'nothing to send, nothing to ask')
  assert.equal(unsubmitWeekQuestion(week, 'Zqx Ware').ask, 'Unsubmit 7 days for Zqx Ware, 2 to 8 November?')
  assert.equal(unsubmitWeekQuestion([], 'Zqx Ware'), null)
  assert.equal(submittedWords(['2026-11-03']), 'Submitted 1 day.')
  assert.equal(unsubmittedWords(week), 'Unsubmitted 7 days.')
})

test('a refused save says why', async () => {
  const res = await owner.put(`${C}/daily/2026-11-02`, { income: [{ source_id: till.id, gross_amount: 999 }] })
  assert.equal(res.status, 422)
  assert.equal(res.json.error, DAY_SUBMITTED)
  assert.equal(saveFailedWords({ status: res.status, body: res.json }), 'Save failed. This day is submitted. Unsubmit it to change it.')
  assert.equal(saveFailedWords({ status: 502, body: null }), 'Save failed. The server gave no reason. Try again.')
  assert.equal(saveFailedWords(new TypeError('Failed to fetch')), 'Save failed. Check the connection and try again.')
})
