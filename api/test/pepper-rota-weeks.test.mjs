// Pepper changes a person's role and pay from a week (RR1, migration 342):
// update_staff_member's card says the week the change starts and what the
// weeks before it keep, warns how many weeks already on the rota it changes
// and how many of their filled wages stay as they are, and pins the week so
// the change saved is the one shown (describe() in ai/tools/rota.js, the
// staff PATCH's dry run). A person with nothing on the rota before the week
// changes for every week; a later week is refused (the API's own 422); a name
// alone has no week. A change from a week that already has one says what the
// weeks before it keep, and names each later change it replaces (pay with
// its unit, a week's replaced pay type, paid per and rate as one pay). The
// same rate from an earlier week than a rise already made moves the rise
// back; a value every week from the one picked already has is said plainly
// and never saved or reported as saved. Pay type, paid per and rate move
// together: a rate from a week before a later switch to a weekly wage keeps
// that week's pay type and replaces the switch, and the card says so. A
// person's own shift rates are part of the pay: a pay change brings the
// week picked's own rates with it, and the card names each later own rate
// it replaces with its week's pay (RR1 fix 5). A change that only moves a
// later change back (the week picked already has the value) is worded by
// the weeks it changes, never 'X → X', and a change from an earlier week
// that changes this week too says so. Moved back, each own rate gets a line
// for each later week of replaced pay where it reads otherwise (a pay type
// switched there reads it in another unit), and the week line always names
// what moves, an own rate's kept value too (RR1 fix 6).
// Weeks are written 'w/c 12 Oct 2026', as the Rota page names them.
// The clock: "this week" comes from the API's own answer, and is only checked
// as a Monday after the weeks on the rota here.
import test from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, ok, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { addDays } from './support/rotaWeek.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'

const R = '/api/rota'
// Three weeks on the rota, all before this week: Jo on a Lunch each week.
const [w1, w2, w3] = ['2026-10-05', '2026-10-12', '2026-10-19']
let ids, owner, V, thisWeek, jo, chef, server

const quiet = { info() {}, warn() {}, error() {}, debug() {} }
const tool = () => audienceTools('staff').find(x => x.name === 'update_staff_member')
async function context(sub) {
  return makeContext({
    app: await getApp(), channel: 'staff_chat', tenantId: ids.a, log: quiet,
    auth: { authorization: 'Bearer test:' + sub }, principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
  })
}
// The card shows each change as Now and After (splitArrows()); shown is the
// card read top to bottom with each change as one "Label: from → to" line:
// the person first, then the changes, then the rest.
async function describe(input, sub = A.owner) {
  const t = tool()
  const card = await t.describe(await context(sub), parseInput(t, input))
  const before = card.before || [], after = card.after || []
  assert.equal(before.length, after.length, 'a Now line for each After line')
  const changes = before.map((b, i) => {
    const label = b.slice(0, b.lastIndexOf(': ') + 2)
    assert.ok(after[i].startsWith(label), 'the same label on both sides: ' + b + ' | ' + after[i])
    return b + ' → ' + after[i].slice(label.length)
  })
  return { ...card, shown: [card.lines[0], ...changes, ...card.lines.slice(1)] }
}
// As the chat's Confirm runs it: the card's pin over the input it was shown for.
async function confirm(input, card) {
  const t = tool()
  return t.run(await context(A.owner), parseInput(t, { ...input, ...card.pin }))
}
const payOf = week => ok(owner.get(`${R}/venues/${V}/weeks/${week}/pay`), 'pay ' + week)
const joIn = async week => { const r = (await payOf(week)).rows.find(x => x.name === 'Jo'); return [r.pay, r.role_name] }
const ruleRows = async () => (await sql`SELECT count(*)::int AS n FROM rota_rule_changes WHERE tenant_id = ${ids.a}`)[0].n
const filledWage = async week => (await sql`
  SELECT e.total::float8 AS total FROM cash_wage_entries e
    JOIN cash_wage_reports r ON r.id = e.wage_report_id AND r.tenant_id = e.tenant_id
   WHERE r.tenant_id = ${ids.a} AND r.venue_id = ${V} AND r.week_start = ${week}::date AND e.staff_id = ${jo.id}
`)[0]?.total
const isMonday = d => new Date(d + 'T00:00:00Z').getUTCDay() === 1
const wc = monday => 'w/c ' + new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })
  .format(new Date(monday + 'T12:00:00Z'))
const rateRows = async () => (await ok(owner.get(`${R}/venues/${V}/staff`))).find(s => s.id === jo.id).changes
  .filter(c => c.rule === 'staff.default_rate').map(c => [c.from_week, c.value])

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Ware', slug: 'ware', timezone: 'Europe/London' }))).id
  const START = { from_week: 'start' }
  thisWeek = (await ok(owner.patch(R + '/settings', { mode: 'day_parts', ...START }), 'rota settings')).this_week
  const lunch = await ok(owner.post(R + '/shifts', { name: 'Lunch', start_time: '11:00', end_time: '15:00', points: 1, ...START }))
  chef = await ok(owner.post(R + '/roles', { name: 'Chef', points_multiplier: 1.5 }))
  server = await ok(owner.post(R + '/roles', { name: 'Server', points_multiplier: 1 }))
  jo = await ok(owner.post(`${R}/venues/${V}/staff`, { name: 'Jo', role_id: chef.id, pay_type: 'hourly', default_rate: 10, pay_method: 'cash' }))
  await ok(owner.post(`${R}/venues/${V}/staff`, { name: 'Sam', pay_type: 'hourly', default_rate: 9, pay_method: 'cash' }))
  for (const w of [w1, w2, w3]) {
    await ok(owner.put(`${R}/venues/${V}/weeks/${w}/entries`, {
      entries: [{ staff_id: jo.id, work_date: addDays(w, 1), shift_id: lunch.id, status: 'on' }],
    }), 'Jo on ' + w)
  }
  await ok(owner.post(`${R}/venues/${V}/weeks/${w2}/fill-wages`, {}), 'fill week 2\'s wages')
  assert.ok(isMonday(thisWeek) && thisWeek > w3, 'this week is after the weeks on the rota')
  assert.equal(await ruleRows(), 0)
})
test.after(closeApp)

test('from an earlier week: the card says the week, what earlier weeks keep, and the weeks and wages it reaches', async () => {
  const input = { venue: 'Ware', person: 'Jo', rate: 13, role: 'Server', from_week: addDays(w2, 2) }
  const card = await describe(input)
  assert.deepEqual(card.pin, { from_week: w2 }, 'a day names its week, and the card pins it')
  assert.deepEqual(card.shown, [
    'Jo, Ware',
    'Role: Chef → Server',
    'Pay: £10.00 an hour → £13.00 an hour',
    'From w/c 12 Oct 2026; earlier weeks keep role Chef, pay £10.00 an hour.',
  ])
  assert.deepEqual([card.before, card.after], [
    ['Role: Chef', 'Pay: £10.00 an hour'], ['Role: Server', 'Pay: £13.00 an hour'],
  ], 'what changes is in Now and After, not in the lines')
  assert.deepEqual(card.lines, ['Jo, Ware', 'From w/c 12 Oct 2026; earlier weeks keep role Chef, pay £10.00 an hour.'])
  assert.equal(card.warningTitle, 'Check')
  assert.deepEqual(card.warnings, [
    'Changes 2 weeks already on the rota; wages already filled for 1 of those weeks stay as they are until filled again from the Rota page.',
  ])
  assert.equal(await ruleRows(), 0, 'the card writes nothing')
  assert.deepEqual(await joIn(w2), [40, 'Chef'])

  const done = await confirm(input, card)
  assert.deepEqual(done, {
    name: 'Jo',
    changes: ['Role: Chef → Server', 'Pay: £10.00 an hour → £13.00 an hour'],
    from_week: 'w/c 12 Oct 2026',
    message: 'Saved.',
  })
  assert.deepEqual(await joIn(w1), [40, 'Chef'], 'the week before keeps role and pay')
  assert.deepEqual(await joIn(w2), [52, 'Server'], 'four hours at £13')
  assert.deepEqual(await joIn(w3), [52, 'Server'])
  assert.equal(await filledWage(w2), 40, 'the wage filled for week 2 stays until filled again')
  const me = (await ok(owner.get(`${R}/venues/${V}/staff`))).find(s => s.id === jo.id)
  assert.deepEqual([me.role_id, me.default_rate], [server.id, 13], 'set up now')
  assert.deepEqual(me.changes.filter(c => c.from_week === w2).map(c => [c.rule, c.value, c.before]).sort(), [
    ['staff.default_rate', 13, 10], ['staff.role_id', server.id, chef.id],
  ])
})

test('no week given: this week, pinned; earlier weeks keep how they were paid', async () => {
  const input = { venue: 'Ware', person: 'Jo', pay_method: 'bank' }
  const card = await describe(input)
  assert.ok(isMonday(card.pin.from_week) && card.pin.from_week > w3, 'this week')
  assert.equal(card.shown.at(-1), 'From ' + wc(card.pin.from_week) + ' (this week); earlier weeks keep paid by cash.')
  assert.equal(card.warnings, undefined, 'nothing on the rota from this week')

  await confirm(input, card)
  const me = (await ok(owner.get(`${R}/venues/${V}/staff`))).find(s => s.id === jo.id)
  assert.deepEqual(me.changes.filter(c => c.rule === 'staff.pay_method').map(c => [c.from_week, c.value, c.before]), [
    [card.pin.from_week, 'bank', 'cash'], ['-infinity', 'cash', null],
  ], 'saved from the week the card showed; the weeks before keep cash')
  for (const w of [w1, w2, w3]) assert.equal((await payOf(w)).rows.find(x => x.name === 'Jo').pay_method, 'cash', w)
})

test('nothing on the rota before the week: the change is for every week', async () => {
  const card = await describe({ venue: 'Ware', person: 'Sam', rate: 11, from_week: w2 })
  assert.deepEqual(card.pin, { from_week: w2 })
  assert.equal(card.shown.at(-1), 'For every week: Sam has nothing on the rota before w/c 12 Oct 2026.')
  assert.equal(card.warnings, undefined)
})

test('never a later week; a name alone has no week; Staff manage needed', async () => {
  await assert.rejects(describe({ venue: 'Ware', person: 'Jo', rate: 14, from_week: addDays(thisWeek, 14) }), err => {
    assert.equal(err.status, 422)
    assert.match(err.message, /this week or an earlier one/, 'the API\'s own answer')
    return true
  })
  const named = await describe({ venue: 'Ware', person: 'Jo', name: 'Joanne' })
  assert.deepEqual(named.shown, ['Jo, Ware', 'Name: Jo → Joanne'])
  assert.equal(named.pin, undefined, 'a name is the same in every week')
  await assert.rejects(describe({ venue: 'Ware', person: 'Jo', rate: 14 }, A.operator), err => err.status === 403)
})

test('a change from a week that has one already: earlier weeks keep the value before it, and each change it replaces is named', async () => {
  // Jo: £10 before week 2, £13 from week 2 (the first test), £15 from week 3.
  await ok(owner.patch(`${R}/venues/${V}/staff/${jo.id}`, { default_rate: 15, from_week: w3 }))
  const before = await ruleRows()
  const card = await describe({ venue: 'Ware', person: 'Jo', rate: 14, from_week: w2 })
  // The pay line starts from what the week picked had (£13 in w/c 12 Oct),
  // not this week's £15.
  assert.deepEqual(card.shown.slice(1), [
    'Pay: £13.00 an hour → £14.00 an hour',
    'From w/c 12 Oct 2026; earlier weeks keep pay £10.00 an hour.',
  ])
  assert.deepEqual(card.warnings, [
    'Changes 2 weeks already on the rota; wages already filled for 1 of those weeks stay as they are until filled again from the Rota page.',
    'This replaces the change from w/c 12 Oct 2026 (pay: £13.00 an hour), which is removed.',
    'This replaces the change from w/c 19 Oct 2026 (pay: £15.00 an hour), which is removed.',
  ])
  assert.equal(await ruleRows(), before, 'the card writes nothing')
})

test('the owner\'s case: a rise this week, then the same rate from an earlier week, moves the rise back', async () => {
  // Jo: £10 before week 2, £13 from week 2, £15 from week 3; a rise to £16 this week.
  await ok(owner.patch(`${R}/venues/${V}/staff/${jo.id}`, { default_rate: 16 }))
  assert.deepEqual(await rateRows(), [[thisWeek, 16], [w3, 15], [w2, 13], ['-infinity', 10]])
  const input = { venue: 'Ware', person: 'Jo', rate: 16, from_week: w2 }
  const card = await describe(input)
  assert.deepEqual(card.shown, [
    'Jo, Ware',
    'Pay: £13.00 an hour → £16.00 an hour',
    'From w/c 12 Oct 2026; earlier weeks keep pay £10.00 an hour.',
  ])
  assert.deepEqual(card.warnings, [
    'Changes 2 weeks already on the rota; wages already filled for 1 of those weeks stay as they are until filled again from the Rota page.',
    'This replaces the change from w/c 12 Oct 2026 (pay: £13.00 an hour), which is removed.',
    'This replaces the change from w/c 19 Oct 2026 (pay: £15.00 an hour), which is removed.',
    'This replaces the change from ' + wc(thisWeek) + ' (pay: £16.00 an hour), which is removed.',
  ])
  const done = await confirm(input, card)
  assert.deepEqual(done, { name: 'Jo', changes: ['Pay: £13.00 an hour → £16.00 an hour'], from_week: 'w/c 12 Oct 2026', message: 'Saved.' })
  assert.deepEqual(await rateRows(), [[w2, 16], ['-infinity', 10]], 'written from week 2; the later changes replaced')
  assert.deepEqual((await joIn(w1))[0], 40, 'the week before keeps £10')
  assert.deepEqual((await joIn(w2))[0], 64, 'four hours at £16')
  assert.deepEqual((await joIn(w3))[0], 64)
})

test('a value every week from the one picked already has: said plainly, nothing saved, never reported as saved', async () => {
  const rows = await ruleRows()
  // The same rate from the same week again: nothing to do.
  await assert.rejects(describe({ venue: 'Ware', person: 'Jo', rate: 16, from_week: addDays(w2, 3) }), err => {
    assert.equal(err.status, 422)
    assert.equal(err.message, 'Jo is already on £16.00 an hour in every week from w/c 12 Oct 2026, so nothing changes.')
    return true
  })
  // From a later week too: £16 holds there already.
  await assert.rejects(describe({ venue: 'Ware', person: 'Jo', rate: 16, from_week: w3 }),
    err => err.status === 422 && err.message === 'Jo is already on £16.00 an hour in every week from w/c 19 Oct 2026, so nothing changes.')
  // With a change that does happen: the card says which part stays.
  const input = { venue: 'Ware', person: 'Jo', rate: 16, role: 'Chef', from_week: w3 }
  const card = await describe(input)
  assert.deepEqual(card.shown, [
    'Jo, Ware',
    'Role: Server → Chef',
    'From w/c 19 Oct 2026; earlier weeks keep role Server.',
    'Jo is already on £16.00 an hour in every week from w/c 19 Oct 2026, so that stays as it is.',
  ])
  assert.equal(await ruleRows(), rows, 'the cards write nothing')
  const done = await confirm(input, card)
  assert.deepEqual(done, {
    name: 'Jo', changes: ['Role: Server → Chef'], from_week: 'w/c 19 Oct 2026',
    unchanged: ['Jo is already on £16.00 an hour in every week from w/c 19 Oct 2026.'],
    message: 'Saved.',
  })
  assert.deepEqual(await rateRows(), [[w2, 16], ['-infinity', 10]], 'pay as it was')
  assert.deepEqual(await joIn(w3), [64, 'Chef'])
  assert.deepEqual(await joIn(w2), [64, 'Server'])
})

test('the pay line starts from the week picked: a rise this week, then the same rate from the first week, for every week', async () => {
  // Kai and Lee, £10 an hour, each on a Lunch in three weeks before Jo's.
  const [x1, x2, x3] = ['2026-09-07', '2026-09-14', '2026-09-21']
  const lunch = (await ok(owner.get(R + '/setup'))).shifts.find(s => s.name === 'Lunch').id
  const person = name => ok(owner.post(`${R}/venues/${V}/staff`, { name, pay_type: 'hourly', default_rate: 10, pay_method: 'cash' }), name)
  const kai = await person('Kai'), lee = await person('Lee')
  for (const w of [x1, x2, x3]) {
    await ok(owner.put(`${R}/venues/${V}/weeks/${w}/entries`, {
      entries: [kai, lee].map(p => ({ staff_id: p.id, work_date: addDays(w, 1), shift_id: lunch, status: 'on' })),
    }), 'Kai and Lee on ' + w)
  }
  const payIn = async (who, week) => (await payOf(week)).rows.find(x => x.name === who).pay

  // A rise to £13 this week, then £13 from the first week Kai is on the
  // rota: nothing before it, so every week. The card starts from that
  // week's £10, not this week's £13.
  await ok(owner.patch(`${R}/venues/${V}/staff/${kai.id}`, { default_rate: 13 }))
  const input = { venue: 'Ware', person: 'Kai', rate: 13, from_week: x1 }
  const card = await describe(input)
  assert.deepEqual(card.shown, [
    'Kai, Ware',
    'Pay: £10.00 an hour → £13.00 an hour',
    'For every week: Kai has nothing on the rota before ' + wc(x1) + '.',
  ])
  assert.equal(await payIn('Kai', x1), 40)
  const done = await confirm(input, card)
  assert.deepEqual(done.changes, ['Pay: £10.00 an hour → £13.00 an hour'])
  assert.equal(await payIn('Kai', x1), 52, 'four hours at £13')
  const kaiNow = (await ok(owner.get(`${R}/venues/${V}/staff`))).find(s => s.id === kai.id)
  assert.deepEqual(kaiNow.changes.filter(c => c.rule === 'staff.default_rate'), [], 'every week: no history left')

  // Lee: on the rota this week too, £500 a week from week 3. A rate from
  // week 2 is worded with week 2's pay type (hourly), on both sides, and so
  // is what the weeks before it keep. Pay type, paid per and rate move
  // together: hourly from week 2 replaces the switch to a weekly wage, and
  // the card names that change with its unit.
  await ok(owner.put(`${R}/venues/${V}/weeks/${thisWeek}/entries`, {
    entries: [{ staff_id: lee.id, work_date: addDays(thisWeek, 1), shift_id: lunch, status: 'on' }],
  }), 'Lee this week')
  await ok(owner.patch(`${R}/venues/${V}/staff/${lee.id}`, { pay_type: 'fixed', pay_basis: 'week', default_rate: 500, from_week: x3 }))
  const leePay = () => Promise.all([x1, x2, x3, thisWeek].map(w => payIn('Lee', w)))
  assert.deepEqual(await leePay(), [40, 40, 500, 500])
  const leeInput = { venue: 'Ware', person: 'Lee', rate: 12, from_week: x2 }
  const lee2 = await describe(leeInput)
  assert.deepEqual(lee2.shown, [
    'Lee, Ware',
    'Pay: £10.00 an hour → £12.00 an hour',
    'From ' + wc(x2) + '; earlier weeks keep pay £10.00 an hour.',
  ])
  assert.deepEqual(lee2.warnings, [
    'Changes 2 weeks already on the rota, and this week too.',
    'This replaces the change from ' + wc(x3) + ' (fixed pay, £500.00 a week), which is removed.',
  ])
  assert.equal(wc(x3), 'w/c 21 Sept 2026')
  const leeDone = await confirm(leeInput, lee2)
  assert.deepEqual(leeDone.changes, ['Pay: £10.00 an hour → £12.00 an hour'])
  assert.deepEqual(await leePay(), [40, 48, 48, 48], 'four hours at £12 from week 2, this week too')
  const leeNow = (await ok(owner.get(`${R}/venues/${V}/staff`))).find(s => s.id === lee.id)
  assert.deepEqual(leeNow.changes.filter(c => ['staff.pay_type', 'staff.default_rate'].includes(c.rule) && c.from_week !== '-infinity' && c.from_week > x2), [],
    'no pay type or rate change after week 2')
  assert.deepEqual([leeNow.pay_type, leeNow.default_rate], ['hourly', 12], 'set up now')
})

// Puts people on a Lunch in each week, keeping who the week has already (the
// whole-week PUT replaces every entry of the venue's week).
async function onLunch(weeks, people) {
  const lunch = (await ok(owner.get(R + '/setup'))).shifts.find(s => s.name === 'Lunch').id
  for (const w of weeks) {
    const cur = await ok(owner.get(`${R}/venues/${V}/weeks/${w}`))
    const entries = (cur.entries || []).map(e => ({ staff_id: e.staff_id, work_date: String(e.work_date).slice(0, 10), shift_id: e.shift_id, status: e.status }))
    await ok(owner.put(`${R}/venues/${V}/weeks/${w}/entries`, {
      entries: [...entries, ...people.map(p => ({ staff_id: p.id, work_date: addDays(w, 1), shift_id: lunch, status: 'on' }))],
    }), 'on ' + w)
  }
  return lunch
}
const [x1, x2, x3] = ['2026-09-07', '2026-09-14', '2026-09-21']
const payIn = async (who, week) => (await payOf(week)).rows.find(x => x.name === who).pay
const staffNow = async id => (await ok(owner.get(`${R}/venues/${V}/staff`))).find(s => s.id === id)
const sameSides = line => { const m = /: ([^:]+) → (.+)$/.exec(line); return !!m && m[1] === m[2] }

test('own shift rates are part of the pay: a rate from an earlier week brings that week\'s own rates and names the later ones it replaces', async () => {
  // Lou: hourly £10 with her own Lunch rate £11 an hour; from w/c 21 Sept
  // fixed £60 a shift with Lunch £70 a shift (the Staff page's body). One
  // four-hour Lunch a week, this week too.
  const lunch = (await ok(owner.get(R + '/setup'))).shifts.find(s => s.name === 'Lunch').id
  const lou = await ok(owner.post(`${R}/venues/${V}/staff`, {
    name: 'Lou', pay_type: 'hourly', default_rate: 10, pay_method: 'cash', shift_rates: [{ shift_id: lunch, rate: 11 }],
  }))
  await onLunch([x1, x2, x3, thisWeek], [lou])
  await ok(owner.patch(`${R}/venues/${V}/staff/${lou.id}`, {
    pay_type: 'fixed', pay_basis: 'shift', default_rate: 60, shift_rates: [{ shift_id: lunch, rate: 70 }], from_week: x3,
  }))
  const louPay = () => Promise.all([x1, x2, x3, thisWeek].map(w => payIn('Lou', w)))
  assert.deepEqual(await louPay(), [44, 44, 70, 70])

  const input = { venue: 'Ware', person: 'Lou', rate: 12, from_week: x2 }
  const card = await describe(input)
  assert.deepEqual(card.shown, [
    'Lou, Ware',
    'Pay: £10.00 an hour → £12.00 an hour',
    'From w/c 14 Sept 2026; earlier weeks keep pay £10.00 an hour.',
  ])
  assert.deepEqual(card.warnings, [
    'Changes 2 weeks already on the rota, and this week too.',
    'This replaces the change from w/c 21 Sept 2026 (fixed pay, £60.00 a shift), which is removed. ' +
      'Own rate for Lunch: £70.00 a shift from w/c 21 Sept 2026 is removed; it is £11.00 an hour from w/c 14 Sept 2026.',
  ])
  const done = await confirm(input, card)
  assert.deepEqual(done.changes, ['Pay: £10.00 an hour → £12.00 an hour'])
  assert.deepEqual(await louPay(), [44, 44, 44, 44], 'the own Lunch rate of £11 an hour from w/c 14 Sept on, this week too')
  const now = await staffNow(lou.id)
  assert.deepEqual([now.pay_type, now.default_rate, now.shift_rates], ['hourly', 12, { [lunch]: 11 }], 'set up now')
  assert.deepEqual(now.changes.filter(c => c.rule === 'staff.shift_rate' && c.from_week !== '-infinity' && c.from_week > x2), [],
    'no own rate change after w/c 14 Sept')

  // A switch to fixed pay by the shift from this week: the own rate keeps
  // its amount and is read as an amount a shift from then, and the card
  // says so.
  const shift = await describe({ venue: 'Ware', person: 'Lou', pay_type: 'fixed', pay_basis: 'shift', rate: 60 })
  assert.deepEqual(shift.shown, [
    'Lou, Ware',
    'Pay: £12.00 an hour → £60.00 a shift',
    'Own rate for Lunch: £11.00 an hour → £11.00 a shift',
    'From ' + wc(thisWeek) + ' (this week); earlier weeks keep pay £12.00 an hour.',
  ])
})

test('a change that only moves a later one back: a line for each week it changes, never the same on both sides, and this week named', async () => {
  // Kim: hourly £10, then a weekly wage of £500 from w/c 21 Sept; a Lunch
  // in each week, this week too.
  const kim = await ok(owner.post(`${R}/venues/${V}/staff`, { name: 'Kim', pay_type: 'hourly', default_rate: 10, pay_method: 'cash' }))
  await onLunch([x1, x2, x3, thisWeek], [kim])
  await ok(owner.patch(`${R}/venues/${V}/staff/${kim.id}`, { pay_type: 'fixed', pay_basis: 'week', default_rate: 500, from_week: x3 }))
  const kimPay = () => Promise.all([x1, x2, x3, thisWeek].map(w => payIn('Kim', w)))
  assert.deepEqual(await kimPay(), [40, 40, 500, 500])

  // Hourly from w/c 14 Sept, which is hourly at £10 already.
  const input = { venue: 'Ware', person: 'Kim', pay_type: 'hourly', from_week: x2 }
  const card = await describe(input)
  assert.deepEqual(card.shown, [
    'Kim, Ware',
    'From w/c 21 Sept 2026: Pay: £500.00 a week → £10.00 an hour',
    'From w/c 14 Sept 2026; earlier weeks keep pay £10.00 an hour.',
  ])
  assert.ok(!card.shown.some(sameSides), 'never the same on both sides')
  assert.deepEqual(card.warnings, [
    'Changes 1 week already on the rota, and this week too.',
    'This replaces the change from w/c 21 Sept 2026 (fixed pay, £500.00 a week), which is removed.',
  ])
  const done = await confirm(input, card)
  assert.deepEqual(done.changes, ['From w/c 21 Sept 2026: Pay: £500.00 a week → £10.00 an hour'], 'the save says the same')
  assert.deepEqual(await kimPay(), [40, 40, 40, 40])
  const now = await staffNow(kim.id)
  assert.deepEqual([now.pay_type, now.default_rate], ['hourly', 10])

  // The same for a role: Ann a Chef, a Server from w/c 21 Sept; Chef from
  // w/c 14 Sept moves the Server change back.
  const ann = await ok(owner.post(`${R}/venues/${V}/staff`, { name: 'Ann', role_id: chef.id, pay_type: 'hourly', default_rate: 10, pay_method: 'cash' }))
  await onLunch([x1, x2, x3, thisWeek], [ann])
  await ok(owner.patch(`${R}/venues/${V}/staff/${ann.id}`, { role_id: server.id, from_week: x3 }))
  const roleInput = { venue: 'Ware', person: 'Ann', role: 'Chef', from_week: x2 }
  const role = await describe(roleInput)
  assert.deepEqual(role.shown, [
    'Ann, Ware',
    'From w/c 21 Sept 2026: Role: Server → Chef',
    'From w/c 14 Sept 2026; earlier weeks keep role Chef.',
  ])
  assert.ok(!role.shown.some(sameSides))
  assert.deepEqual(role.warnings.slice(1), ['This replaces the change from w/c 21 Sept 2026 (role: Server), which is removed.'])
  assert.match(role.warnings[0], /, and this week too/, 'this week is named')
  const roleDone = await confirm(roleInput, role)
  assert.deepEqual(roleDone.changes, ['From w/c 21 Sept 2026: Role: Server → Chef'])
  assert.equal((await staffNow(ann.id)).role_id, chef.id)
})

test('own rates moved back: a later switch of pay type reads the own rate in another unit, and the week line always says what moves', async () => {
  const lunch = (await ok(owner.get(R + '/setup'))).shifts.find(s => s.name === 'Lunch').id
  const make = (name, rate) => ok(owner.post(`${R}/venues/${V}/staff`, {
    name, pay_type: 'hourly', default_rate: 10, pay_method: 'cash', shift_rates: [{ shift_id: lunch, rate }],
  }))
  const wholePay = (rate, from) => ({ pay_type: 'hourly', pay_basis: 'week', default_rate: 10, shift_rates: [{ shift_id: lunch, rate }], from_week: from })
  const pays = who => Promise.all([x1, x2, x3, thisWeek].map(w => payIn(who, w)))

  // (a) Lex: hourly £10 with his own Lunch rate £11 an hour; fixed £60 a
  // shift from w/c 21 Sept with Lunch left at 11, so that week has no own
  // rate row of its own and Lunch pays £11 a shift. Hourly from w/c 14
  // Sept moves the switch back: the card says the own rate reads as an
  // hourly rate again from w/c 21 Sept, not only the pay.
  const lex = await make('Lex', 11)
  await onLunch([x1, x2, x3, thisWeek], [lex])
  const sw = await ok(owner.patch(`${R}/venues/${V}/staff/${lex.id}`, {
    pay_type: 'fixed', pay_basis: 'shift', default_rate: 60, shift_rates: [{ shift_id: lunch, rate: 11 }], from_week: x3,
  }))
  assert.ok(!sw.changes.some(c => c.rule === 'staff.shift_rate'), 'no own rate row from w/c 21 Sept')
  assert.deepEqual(await pays('Lex'), [44, 44, 11, 11])
  const lexInput = { venue: 'Ware', person: 'Lex', pay_type: 'hourly', from_week: x2 }
  const lexCard = await describe(lexInput)
  assert.deepEqual(lexCard.shown, [
    'Lex, Ware',
    'From w/c 21 Sept 2026: Pay: £60.00 a shift → £10.00 an hour',
    'From w/c 21 Sept 2026: Own rate for Lunch: £11.00 a shift → £11.00 an hour',
    'From w/c 14 Sept 2026; earlier weeks keep pay £10.00 an hour.',
  ])
  const lexDone = await confirm(lexInput, lexCard)
  assert.deepEqual(lexDone.changes, lexCard.shown.slice(1, 3), 'the save says the same')
  assert.deepEqual(await pays('Lex'), [44, 44, 44, 44])

  // (b) Pia: Lunch £11 an hour, £13 from w/c 21 Sept. The same rate from
  // w/c 14 Sept moves only her own rate back: the week line names it,
  // never a bare 'From w/c 14 Sept 2026.'.
  const pia = await make('Pia', 11)
  await onLunch([x1, x2, x3, thisWeek], [pia])
  await ok(owner.patch(`${R}/venues/${V}/staff/${pia.id}`, wholePay(13, x3)))
  assert.deepEqual(await pays('Pia'), [44, 44, 52, 52])
  const piaInput = { venue: 'Ware', person: 'Pia', rate: 10, from_week: x2 }
  const piaCard = await describe(piaInput)
  assert.deepEqual(piaCard.shown, [
    'Pia, Ware',
    'From w/c 21 Sept 2026: Own rate for Lunch: £13.00 an hour → £11.00 an hour',
    'From w/c 14 Sept 2026; earlier weeks keep own rate for Lunch £11.00 an hour.',
  ])
  await confirm(piaInput, piaCard)
  assert.deepEqual(await pays('Pia'), [44, 44, 44, 44])

  // (c) Gus: Lunch £9 an hour, £11 from w/c 14 Sept and £13 from w/c 21
  // Sept. The same from w/c 14 Sept: earlier weeks keep £9, and the week
  // line says so.
  const gus = await make('Gus', 9)
  await onLunch([x1, x2, x3, thisWeek], [gus])
  await ok(owner.patch(`${R}/venues/${V}/staff/${gus.id}`, wholePay(11, x2)))
  await ok(owner.patch(`${R}/venues/${V}/staff/${gus.id}`, wholePay(13, x3)))
  const gusCard = await describe({ venue: 'Ware', person: 'Gus', rate: 10, from_week: x2 })
  assert.deepEqual(gusCard.shown, [
    'Gus, Ware',
    'From w/c 21 Sept 2026: Own rate for Lunch: £13.00 an hour → £11.00 an hour',
    'From w/c 14 Sept 2026; earlier weeks keep own rate for Lunch £9.00 an hour.',
  ])
})
