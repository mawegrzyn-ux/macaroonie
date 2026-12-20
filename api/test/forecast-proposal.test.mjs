// Pepper's proposal, the plumbing (forecast step F3, docs/FORECAST.md 4.1,
// 5.2, 5.10 and 8.1). The numbers themselves are shared/test/
// salesForecast.test.mjs; here they are read from the database and kept:
//   - four weeks of the till's generated test sales and five weeks a year
//     back (two generateTillSales() calls of at most 31 days) give a run
//     with figures, made through Make Pepper's figures and shown on the
//     week, the steps adding up to each day's figure;
//   - a day the venue is closed (a closure on its schedule) is 0, and says so;
//   - a run is kept whole, and pepperAsOf() reads each day from the latest
//     run of its week made by a given moment;
//   - the nightly job claims a venue with no settings row, once a day, with
//     two sweeps at once, not before 06:00, and makes this week and next;
//   - who may: View reads Pepper's figures, Use makes them (this week to 8
//     weeks ahead), Manage marks days; a custom role that sees online orders
//     only gets its own channel and the steps without pounds (the base
//     step's words, which name the whole day's takings, left out);
//     another group's venue refused;
//   - day marks: a past day only, read back on the week, taken off.
// Every moment is pinned: the service functions take `now` / `at`, and the
// routes are read for the venue's trading day found at the start.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { withTenant } from '../src/config/db.js'
import { venueTradingDay } from '../src/services/stockSvc.js'
import { tradingDay } from '../src/services/loyverseSvc.js'
import { proposeWeek, pepperAsOf, sweepSalesForecast, nightlyWeeks } from '../src/services/salesForecastSvc.js'
import { addDays, mondayOf } from '../../shared/reports/period.js'
import { holidaysOn } from '../../shared/salesForecast.js'

const TZ = 'Europe/London'
let ids, owner, operator, viewer, bOwner, V, bVenue, today, thisWeek, nextWeek
const ago = n => addDays(today, -n)
const at = (day, hhmm) => tradingDay(day, TZ, hhmm).start
const base = venueId => `/api/forecast/venues/${venueId}`
const quiet = { warn() {}, info() {}, error() {} }

/** A custom role with these levels, and a person in it. */
async function personWith(key, permissions) {
  const role = await ok(owner.post('/api/access/roles', { key, label: 'Fp ' + key, permissions }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
            VALUES (${ids.a}, ${key + '@test.local'}, 'operator', ${'a-' + key}, ${role.id})`
  return as('a-' + key, ids.a)
}

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  V = filled.ids.venue
  bVenue = (await ok(bOwner.post('/api/venues', { name: 'Fp Theirs', slug: 'fp-theirs', timezone: TZ, currency: 'GBP' }))).id
  // The forecast fixture's runs, marks and settings at the venue are not this file's.
  await sql`DELETE FROM sales_forecast_proposals WHERE venue_id = ${V}`
  await sql`DELETE FROM forecast_day_marks WHERE venue_id = ${V}`
  await sql`DELETE FROM sales_forecasts WHERE venue_id = ${V}`
  await sql`DELETE FROM forecast_venue_settings WHERE venue_id = ${V}`
  const [v] = await sql`SELECT v.timezone, ps.day_starts_at FROM venues v LEFT JOIN pos_settings ps ON ps.venue_id = v.id WHERE v.id = ${V}`
  assert.equal(v.timezone, TZ)
  today = venueTradingDay(v)
  thisWeek = mondayOf(today)
  nextWeek = addDays(thisWeek, 7)

  // Four weeks of sales before today, and five weeks around this week a year back.
  const gen = body => ok(owner.post(`/api/venues/${V}/test-data/till/generate`, { per_day: 8, skip_closed: false, ...body }))
  await gen({ date_from: ago(28), date_to: ago(1), seed: 'fp-now' })
  const ly = addDays(thisWeek, -364)
  await gen({ date_from: addDays(ly, -14), date_to: addDays(ly, 16), seed: 'fp-then' })
  // Open every day on the schedule, closed on next week's Wednesday.
  for (let dow = 0; dow < 7; dow++) await ok(owner.put(`/api/venues/${V}/schedule/template/${dow}`, { is_open: true }))
  await ok(owner.post(`/api/venues/${V}/schedule/exceptions`, { name: 'Fp closed', date_from: addDays(nextWeek, 2), date_to: addDays(nextWeek, 2), is_closed: true }))
})
after(closeApp)

test('the nightly job: claims a venue with no settings row once a day, with two sweeps at once, from 06:00', { timeout: 180_000 }, async () => {
  const [none] = await sql`SELECT count(*)::int AS n FROM forecast_venue_settings WHERE venue_id = ${V}`
  assert.equal(none.n, 0, 'no settings row yet')
  const early = at(today, '05:30')
  assert.equal(await sweepSalesForecast(quiet, { at: early, venueIds: [V] }), 0, 'not before 06:00')

  const morning = at(today, '06:15')
  const ran = await Promise.all([
    sweepSalesForecast(quiet, { at: morning, venueIds: [V] }),
    sweepSalesForecast(quiet, { at: morning, venueIds: [V] }),
  ])
  assert.equal(ran[0] + ran[1], 1, 'two sweeps at once run the venue once')
  const [s] = await sql`SELECT proposed_on::text AS proposed_on, proposal_error, level FROM forecast_venue_settings WHERE venue_id = ${V}`
  assert.equal(s.proposed_on, today)
  assert.equal(s.proposal_error, null)
  assert.equal(s.level, 'day', 'the claim leaves the settings at their defaults')
  const runs = await sql`SELECT week_start::text AS week_start, made_by_name, quality, made_at FROM sales_forecast_proposals WHERE venue_id = ${V} ORDER BY week_start`
  assert.deepEqual(runs.map(r => r.week_start), nightlyWeeks(today), 'the nightly weeks: this week and next')
  assert.deepEqual(nightlyWeeks(today), [thisWeek, nextWeek])
  assert.ok(runs.every(r => r.made_by_name === null && ['full', 'partial', 'rough'].includes(r.quality)))
  assert.equal(new Date(runs[0].made_at).getTime(), morning.getTime())

  // Once a day: again later the same day does nothing; the next day runs.
  assert.equal(await sweepSalesForecast(quiet, { at: at(today, '18:00'), venueIds: [V] }), 0)
  const tomorrow = at(addDays(today, 1), '06:15')
  assert.equal(await sweepSalesForecast(quiet, { at: tomorrow, venueIds: [V] }), 1)
  const [s2] = await sql`SELECT proposed_on::text AS proposed_on FROM forecast_venue_settings WHERE venue_id = ${V}`
  assert.equal(s2.proposed_on, addDays(today, 1))
  // A group with the module off is left out.
  await sql`INSERT INTO tenant_modules (tenant_id, module_key, is_enabled) VALUES (${ids.a}, 'forecast', false)
            ON CONFLICT (tenant_id, module_key) DO UPDATE SET is_enabled = false`
  assert.equal(await sweepSalesForecast(quiet, { at: at(addDays(today, 2), '06:15'), venueIds: [V] }), 0)
  await sql`UPDATE tenant_modules SET is_enabled = true WHERE tenant_id = ${ids.a} AND module_key = 'forecast'`
  await sql`DELETE FROM sales_forecast_proposals WHERE venue_id = ${V}`
})

test('Make Pepper\'s figures: a run with figures on the week, steps adding up, a closed day 0', { timeout: 120_000 }, async () => {
  const empty = await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))
  assert.equal(empty.pepper, null)
  assert.equal(empty.proposal.can_propose, true)

  const made = await ok(owner.post(`${base(V)}/weeks/${nextWeek}/propose`, {}))
  assert.equal(made.made, true)
  assert.equal(made.reason, null)
  const p = made.week.pepper
  assert.ok(p.id && p.made_at)
  assert.ok(p.made_by_name)
  assert.ok(['full', 'partial', 'rough'].includes(p.quality))
  const wed = addDays(nextWeek, 2)
  for (const d of made.week.days) {
    const x = p.days[d]
    assert.ok(x, d)
    assert.equal(x.steps.reduce((a, s) => a + s.pence, 0), x.figure, d + ': the steps add up to the figure')
    assert.equal(Object.values(x.channels).reduce((a, b) => a + b, 0), x.figure, d + ': the channels add up')
    assert.equal(x.figure % 100, 0)
    // Closed: this file's Wednesday, and the fixtures' Christmas closure when the week holds it.
    if (d === wed || x.inputs.open === false) {
      assert.equal(x.closed, true, d)
      assert.equal(x.inputs.open, false, d)
      assert.equal(x.figure, 0)
      assert.deepEqual(x.steps.map(s => s.words), ['The venue is closed this day'])
    } else {
      assert.ok(x.figure > 0, d + ' has a figure')
      assert.equal(x.closed, false)
    }
  }
  assert.equal(p.week.figure, made.week.days.reduce((a, d) => a + p.days[d].figure, 0))
  assert.equal(p.week.steps.reduce((a, s) => a + s.pence, 0), p.week.figure)
  // The stored run is the whole run: figures, steps, channels, inputs.
  const [row] = await sql`SELECT days, inputs, quality FROM sales_forecast_proposals WHERE id = ${p.id}`
  assert.equal(row.days[wed].figure, 0)
  assert.ok(Array.isArray(row.inputs.screened))
  assert.ok(row.inputs.weather_effects && row.inputs.growth)
  assert.equal(Object.keys(row.days).length, 7)

  // Outside this week to 8 weeks ahead: refused.
  const res = await owner.post(`${base(V)}/weeks/${addDays(thisWeek, -7)}/propose`, {})
  assert.equal(res.status, 400)
  assert.equal((await owner.post(`${base(V)}/weeks/${addDays(thisWeek, 7 * 9)}/propose`, {})).status, 400)
  assert.equal((await ok(owner.get(`${base(V)}/weeks/${addDays(thisWeek, 7 * 9)}`))).proposal.can_propose, false)
  // A venue with no sales: nothing kept, and why.
  const W = (await ok(owner.post('/api/venues', { name: 'Fp Wells', slug: 'fp-wells', timezone: TZ, currency: 'GBP' }))).id
  const blank = await ok(owner.post(`${base(W)}/weeks/${nextWeek}/propose`, {}))
  assert.equal(blank.made, false)
  assert.equal(blank.reason, 'Pepper needs a week of sales here to propose figures')
  assert.equal(blank.week.pepper, null)
})

test('a run is kept whole; pepperAsOf() reads the latest run made by a moment', { timeout: 120_000 }, async () => {
  const t1 = at(today, '09:00'), t2 = at(today, '10:00')
  const first = await withTenant(ids.a, tx => proposeWeek(tx, ids.a, { venue: V, weekStart: thisWeek, now: t1, byName: 'Fp one' }))
  // The second run reads a day marked unusual: a recent day of today's
  // weekday that the first run's screen kept, so the mark alone takes it out
  // of today's recent usual (R). Never a holiday or special day: those are
  // never in R, so marking one (Father's Day a week before a Sunday, Good
  // Friday a week before a Friday) changes nothing.
  const marked = [7, 14, 21].map(ago).find(d => !first.run.inputs.screened.includes(d) && !holidaysOn(d).length)
  await ok(owner.put(`${base(V)}/days/${marked}/mark`, { kind: 'unusual', reason: 'Fp private hire' }))
  const second = await withTenant(ids.a, tx => proposeWeek(tx, ids.a, { venue: V, weekStart: thisWeek, now: t2, byName: 'Fp two' }))
  assert.ok(first.run && second.run)
  assert.notEqual(first.run.id, second.run.id)
  const days = Array.from({ length: 7 }, (_, i) => addDays(thisWeek, i))
  const read = moment => withTenant(ids.a, tx => pepperAsOf(tx, ids.a, V, days, moment))

  const before = await read(new Date(t1.getTime() - 60_000))
  assert.ok(Object.values(before).every(x => x === null), 'nothing before the first run')
  const between = await read(new Date(t1.getTime() + 30 * 60_000))
  for (const d of days) {
    assert.equal(between[d].run_id, first.run.id, d)
    assert.equal(between[d].figure, first.run.days[d].figure)
    assert.equal(between[d].before_bias, first.run.days[d].figure, 'no bias step yet: before_bias is the figure')
  }
  const after_ = await read(new Date(t2.getTime() + 60_000))
  for (const d of days) assert.equal(after_[d].run_id, second.run.id, d)
  // The first run is untouched by the second.
  const [kept] = await sql`SELECT days, made_by_name FROM sales_forecast_proposals WHERE id = ${first.run.id}`
  assert.deepEqual(kept.days, first.run.days)
  assert.equal(kept.made_by_name, 'Fp one')
  // The mark reached the second run's history (proposalInput() reads the
  // marks): today's recent usual lost the marked day, so the base step's
  // words (recent Mondays £..., moved for the season...) differ. Not on a
  // day closed or a holiday, whose base is not R (the fixtures close 25
  // and 26 December).
  const baseOf = run => run.days[today].steps.find(s => s.key === 'base')
  if (!first.run.days[today].closed && !first.run.days[today].holiday) {
    assert.ok(baseOf(first.run)?.words, 'today has a base step')
    assert.notEqual(baseOf(second.run).words, baseOf(first.run).words, 'the marked day left R')
  }
  // The till's generated test sales are in the history: the run says so, and the page does.
  assert.equal(second.run.inputs.test_sales, true)
  const week = await ok(owner.get(`${base(V)}/weeks/${thisWeek}`))
  assert.equal(week.pepper.id, second.run.id, 'the page shows the latest run')
  assert.equal(week.includes_test_sales, true)
})

test('who may: View reads, Use makes, Manage marks; a role that sees online orders only; another group refused', { timeout: 120_000 }, async () => {
  // The viewer role has no Forecast by default.
  assert.equal((await viewer.get(`${base(V)}/weeks/${nextWeek}`)).status, 403)
  const view = await personWith('fpview', { forecast: 'view', pos_reports: 'view' })
  const w = await ok(view.get(`${base(V)}/weeks/${nextWeek}`))
  assert.ok(w.pepper && w.pepper.days[nextWeek].figure > 0)
  assert.equal((await view.post(`${base(V)}/weeks/${nextWeek}/propose`, {})).status, 403)
  assert.equal((await ok(operator.post(`${base(V)}/weeks/${nextWeek}/propose`, {}))).made, true)
  assert.equal((await operator.put(`${base(V)}/days/${ago(3)}/mark`, { kind: 'unusual' })).status, 403)

  // Online orders only: the till's figures are not theirs; the steps' words without pounds.
  const online = await personWith('fponline', { forecast: 'use', web_orders: 'view', pos_reports: 'none', cash_recon: 'none' })
  const o = await ok(online.get(`${base(V)}/weeks/${nextWeek}`))
  const day = o.pepper.days[nextWeek]
  assert.equal(o.sees_every, false)
  assert.deepEqual(Object.keys(day.channels).filter(c => c !== 'online'), [])
  assert.equal(day.figure, day.channels.online ?? 0)
  assert.ok(day.steps.length && day.steps.every(s => s.pence === null && s.label))
  assert.ok(day.steps.every(s => (s.key === 'base' ? s.words === null : !!s.words)), 'the base words name the whole day')
  assert.ok(!/£/.test(JSON.stringify(o.pepper.days)), 'no pounds of the whole day anywhere')
  assert.equal(o.pepper.week.steps, null)
  const full = await ok(owner.get(`${base(V)}/weeks/${nextWeek}`))
  assert.ok(full.pepper.days[nextWeek].figure > day.figure)
  assert.ok(full.pepper.days[nextWeek].steps.every(s => Number.isInteger(s.pence)))

  // Another group's venue.
  assert.ok([403, 404].includes((await bOwner.post(`${base(V)}/weeks/${nextWeek}/propose`, {})).status))
  assert.ok([403, 404].includes((await bOwner.put(`${base(V)}/days/${ago(3)}/mark`, { kind: 'unusual' })).status))
  assert.ok([403, 404].includes((await owner.post(`${base(bVenue)}/weeks/${nextWeek}/propose`, {})).status))
})

test('day marks: a past day only, read back on its week, taken off', async () => {
  const day = ago(2)
  const week = mondayOf(day)
  assert.equal((await owner.put(`${base(V)}/days/${today}/mark`, { kind: 'unusual' })).status, 400, 'not a day that has not ended')
  assert.equal((await owner.put(`${base(V)}/days/${day}/mark`, { kind: 'odd' })).status, 400)
  assert.equal((await owner.put(`${base(V)}/days/not-a-day/mark`, { kind: 'unusual' })).status, 400)
  const { mark } = await ok(owner.put(`${base(V)}/days/${day}/mark`, { kind: 'unusual', reason: 'Power cut at lunch' }))
  assert.equal(mark.kind, 'unusual')
  assert.equal(mark.day, day)
  assert.ok(mark.by_name)
  let w = await ok(owner.get(`${base(V)}/weeks/${week}`))
  assert.equal(w.marks[day].kind, 'unusual')
  assert.equal(w.marks[day].reason, 'Power cut at lunch')
  // Confirmed ordinary replaces it.
  await ok(owner.put(`${base(V)}/days/${day}/mark`, { kind: 'ordinary' }))
  w = await ok(owner.get(`${base(V)}/weeks/${week}`))
  assert.equal(w.marks[day].kind, 'ordinary')
  assert.equal(w.marks[day].reason, null)
  assert.deepEqual(await ok(owner.delete(`${base(V)}/days/${day}/mark`)), { removed: true })
  w = await ok(owner.get(`${base(V)}/weeks/${week}`))
  assert.equal(w.marks[day], undefined)
  assert.deepEqual(await ok(owner.delete(`${base(V)}/days/${day}/mark`)), { removed: false })
})
