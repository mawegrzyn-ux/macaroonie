// Accuracy (forecast step F4, docs/FORECAST.md section 7): readAccuracy()
// and GET /api/forecast/venues/:venueId/accuracy. The measures themselves
// are shared/test/salesForecast.test.mjs; here they are read from the
// database. A venue of this file's own gets four weeks of till days (one
// check a day of a known amount, online orders in the third week), Pepper's
// runs written as the proposal keeps them, and the manager's figures as
// stored, each with the moment it was made or changed:
//   - only final days are compared: a till day still open waits and says why;
//   - Pepper's record reads the run made before each day started (a run made
//     on the Monday of a week counts from the Wednesday);
//   - the manager's record as stored: totals, channel figures by channel and
//     in total, a weekly figure against its whole week; a day without a
//     figure is not entered, not a miss;
//   - head to head reads Pepper's run as it stood when the manager last
//     changed a figure (before the change, and before the week at Weekly),
//     and none for figures entered before Pepper's first run;
//   - unusual days out: a marked day, and a day the latest run screened as
//     possibly unusual (with its weekly figure's whole week) until it is
//     confirmed ordinary;
//   - a late sale (a sync after the day) changes the record: nothing is stored;
//   - the week opened at a day's start (?pepper_at) shows the run of then;
//   - the bias step reads Pepper's own past figures in a new run;
//   - who may: View, Use and Manage read it, a role that sees online orders
//     only gets its own channel, the default viewer is refused, another
//     group's venue refused;
//   - the Local info calendar's past days (follow-up, outstanding 212)
//     agree with the tab: the manager's figure, Pepper's at the day's start
//     and how far each was off in the tab's words; unusual and possibly
//     unusual days left out; a final day with no sales kept as 0, a closed
//     one not; a day before any run; the weekly week with its actual and
//     per cents (By week's for Pepper); today from the run made before it
//     started; a run that holds delivery read the same by both readers.
// The reader's `now` is pinned to noon on the venue's trading day found at
// the start; the routes are only asked who may.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { withTenant } from '../src/config/db.js'
import { venueTradingDay } from '../src/services/stockSvc.js'
import { tradingDay } from '../src/services/loyverseSvc.js'
import { readAccuracy, dayStart, proposeWeek } from '../src/services/salesForecastSvc.js'
import { addDays, mondayOf } from '../../shared/reports/period.js'
import { accuracy, accuracyWords, holidaysOn } from '../../shared/salesForecast.js'

const TZ = 'Europe/London'
const WEEKS = 4
let ids, owner, operator, viewer, bOwner, W, venue, today, now, W1, W2, W3, W4
const runs = {}
const ago = n => addDays(today, -n)
const at = (day, hhmm) => tradingDay(day, TZ, hhmm).start
const base = venueId => `/api/forecast/venues/${venueId}`
const weekOf = w => Array.from({ length: 7 }, (_, i) => addDays(w, i))
const wd = d => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} is not ${b}`)
const HOUR = 3_600_000

// The actual: the till's check of each day, and 50 pounds online in the third week.
const till = d => 50000 + wd(d) * 10000
const online = d => (mondayOf(d) === W3 ? 5000 : 0)
const actual = d => till(d) + online(d)
const read = () => withTenant(ids.a, tx => readAccuracy(tx, ids.a, W, { weeks: WEEKS, channels: ['till', 'kiosk', 'online', 'gloriafood', 'imported', 'delivery'], now }))
const weekRow = (acc, w) => acc.by_week.find(x => x.week_start === w)

/** A custom role with these levels, and a person in it. */
async function personWith(key, permissions) {
  const role = await ok(owner.post('/api/access/roles', { key, label: 'Fa ' + key, permissions }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
            VALUES (${ids.a}, ${key + '@test.local'}, 'operator', ${'a-' + key}, ${role.id})`
  return as('a-' + key, ids.a)
}

/** A till day with one check of `net`, as the till stores it. */
async function tillSale(day, net, { dayId = null } = {}) {
  const id = dayId || (await sql`
    INSERT INTO pos_days (tenant_id, venue_id, business_date, opened_at, closed_at)
    VALUES (${ids.a}, ${W}, ${day}, ${at(day, '08:00')}, ${at(day, '23:00')})
    RETURNING id`)[0].id
  const check = 'c-' + randomUUID()
  await sql`
    INSERT INTO pos_checks (id, tenant_id, venue_id, day_id, mode, status, opened_at, closed_at, subtotal, total, state, last_seq)
    VALUES (${check}, ${ids.a}, ${W}, ${id}, 'counter', 'closed', ${at(day, '13:00')}, ${at(day, '13:00')}, ${net}, ${net}, ${sql.json({ lines: [] })}, 1)`
  await sql`
    INSERT INTO pos_check_lines (id, tenant_id, venue_id, check_id, day_id, name, qty, gross, net, vat, status)
    VALUES (${'l-' + randomUUID()}, ${ids.a}, ${W}, ${check}, ${id}, 'Dish', 1, ${net}, ${net}, 0, 'sent')`
  return id
}
async function onlineSale(day, total) {
  const [{ max }] = await sql`SELECT COALESCE(max(order_number), 0)::int AS max FROM orders WHERE venue_id = ${W}`
  const [o] = await sql`
    INSERT INTO orders (tenant_id, venue_id, service_date, order_number, status, promised_at, guest_name, subtotal_pence, total_pence, payment_method)
    VALUES (${ids.a}, ${W}, ${day}, ${max + 1}, 'completed', ${at(day, '12:00')}, 'Guest', ${total}, ${total}, 'demo')
    RETURNING id`
  await sql`
    INSERT INTO order_items (order_id, tenant_id, name, qty, unit_price_pence, line_total_pence, discount_pence, vat_rate)
    VALUES (${o.id}, ${ids.a}, 'Dish', 1, ${total}, ${total}, 0, 0)`
}
/** A run of Pepper's as the proposal keeps it: figureOf(day), the online part onlineOf(day). */
async function pepperRun(weekStart, madeAt, figureOf, onlineOf = () => 0) {
  const days = Object.fromEntries(weekOf(weekStart).map(d => {
    const f = figureOf(d), on = onlineOf(d)
    return [d, { figure: f, before_bias: f, quality: 'full', closed: false, channels: { till: f - on, online: on }, steps: [{ key: 'base', label: 'The usual', words: 'Fa', pence: f }] }]
  }))
  const [r] = await sql`
    INSERT INTO sales_forecast_proposals (tenant_id, venue_id, week_start, made_at, made_by_name, quality, inputs, days)
    VALUES (${ids.a}, ${W}, ${weekStart}, ${madeAt}, 'Fa', 'full', ${sql.json({ screened: [] })}, ${sql.json(days)})
    RETURNING id, made_at`
  return r
}
async function figure(span, day, channel, amount, updatedAt) {
  await sql`
    INSERT INTO sales_forecasts (tenant_id, venue_id, span, day, channel, amount_pence, updated_at, updated_by_name)
    VALUES (${ids.a}, ${W}, ${span}, ${day}, ${channel}, ${amount}, ${updatedAt}, 'Fa manager')`
}

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  W = (await ok(owner.post('/api/venues', { name: 'Fa Wells', slug: 'fa-wells', timezone: TZ, currency: 'GBP' }))).id
  ;[venue] = await sql`SELECT v.id, v.timezone, ps.day_starts_at FROM venues v LEFT JOIN pos_settings ps ON ps.venue_id = v.id WHERE v.id = ${W}`
  today = venueTradingDay(venue)
  now = at(today, '12:00')
  W4 = mondayOf(ago(1))
  W3 = addDays(W4, -7)
  W2 = addDays(W4, -14)
  W1 = addDays(W4, -21)

  for (let d = W1; d < today; d = addDays(d, 1)) {
    await tillSale(d, till(d))
    if (online(d)) await onlineSale(d, online(d))
  }
  const start = d => dayStart(venue, d)
  // Week 1: Pepper 20% high; the manager's totals 10% low, Monday to
  // Saturday, entered before Pepper's first run (no head to head).
  runs.r1 = await pepperRun(W1, new Date(start(W1).getTime() - 24 * HOUR), d => actual(d) + actual(d) / 5)
  for (const d of weekOf(W1).slice(0, 6)) await figure('day', d, 'all', actual(d) - actual(d) / 10, new Date(runs.r1.made_at.getTime() - HOUR))
  // Week 2 at Weekly: a run 10% high, then the manager's week 5% high, then
  // a run 20% high just before the week starts.
  const s2 = weekOf(W2).reduce((a, d) => a + actual(d), 0)
  runs.a2 = await pepperRun(W2, new Date(start(W2).getTime() - 48 * HOUR), d => actual(d) + actual(d) / 10)
  await figure('week', W2, 'all', s2 + s2 / 20, new Date(runs.a2.made_at.getTime() + HOUR))
  runs.b2 = await pepperRun(W2, new Date(start(W2).getTime() - HOUR), d => actual(d) + actual(d) / 5)
  // Week 3: a run 20% high; the manager's channel figures, exact; a run made
  // on the Monday, exact, which counts from the Wednesday.
  runs.a3 = await pepperRun(W3, new Date(start(W3).getTime() - 24 * HOUR), d => actual(d) + actual(d) / 5, d => online(d) + online(d) / 5)
  for (const d of weekOf(W3)) {
    await figure('day', d, 'till', till(d), new Date(runs.a3.made_at.getTime() + HOUR))
    await figure('day', d, 'online', online(d), new Date(runs.a3.made_at.getTime() + HOUR))
  }
  runs.b3 = await pepperRun(W3, new Date(start(addDays(W3, 2)).getTime() - 2 * HOUR), d => actual(d), d => online(d))
  // This week: Pepper 20% high; nothing from the manager.
  runs.r4 = await pepperRun(W4, new Date(start(W4).getTime() - 24 * HOUR), d => actual(d) + actual(d) / 5)

  // Week 1's Tuesday: the till's day still open. Its Wednesday: marked unusual.
  await sql`UPDATE pos_days SET closed_at = NULL WHERE venue_id = ${W} AND business_date = ${addDays(W1, 1)}`
  await ok(owner.put(`${base(W)}/days/${addDays(W1, 2)}/mark`, { kind: 'unusual', reason: 'Fa a private hire' }))
})
after(closeApp)

test('the records: Pepper at each day\'s start, the manager as stored, head to head when they entered theirs', async () => {
  const acc = await read()
  assert.equal(acc.from, W1)
  assert.equal(acc.to, ago(1))
  assert.equal(acc.weeks, WEEKS)
  assert.deepEqual(acc.by_week.map(w => w.week_start), [W1, W2, W3, W4])
  assert.equal(acc.sees_every, true)

  // Only final days: week 1's Tuesday waits, and says why.
  const tue = addDays(W1, 1)
  assert.deepEqual(acc.waiting.map(w => w.day), [tue])
  assert.equal(acc.waiting[0].reasons[0].channel, 'till')
  assert.equal(acc.waiting[0].reasons[0].why, "The till's day is still open")

  // Week 1: Pepper 20% high on the five days compared (Tuesday waits,
  // Wednesday is unusual); the manager 10% low on four, Sunday not entered.
  const w1 = weekRow(acc, W1)
  assert.equal(w1.pepper.compared, 5)
  assert.equal(w1.pepper.unusual, 1)
  near(w1.pepper.off_by, 0.2, 'week 1 Pepper off by')
  near(w1.pepper.high_low, 0.2, 'week 1 Pepper high')
  assert.equal(w1.pepper.words.high_low, '20% high')
  assert.equal(w1.yours.compared, 4)
  assert.equal(w1.yours.not_entered, 1)
  assert.equal(w1.yours.unusual, 1)
  near(w1.yours.off_by, 0.1, 'week 1 yours off by')
  assert.equal(w1.yours.words.high_low, '10% low')
  assert.deepEqual(w1.yours.close, { within: 4, of: 4 })
  assert.equal(w1.level, 'day')

  // Week 2 at Weekly: Pepper's days from the run just before the week (20%),
  // the manager's week against the whole week (5%).
  const w2 = weekRow(acc, W2)
  assert.equal(w2.level, 'week')
  assert.equal(w2.pepper.compared, 7)
  near(w2.pepper.off_by, 0.2, 'week 2 Pepper')
  assert.equal(w2.yours.compared, 1)
  assert.equal(w2.yours.span, 'week')
  near(w2.yours.off_by, 0.05, 'week 2 yours')
  assert.equal(w2.yours.words.close, 'Close on 1 week in 1')

  // Week 3: Monday and Tuesday from the first run (20% high), Wednesday on
  // from the run made on the Monday (exact): the run made before each day started.
  const w3 = weekRow(acc, W3)
  const sum3 = weekOf(W3).reduce((a, d) => a + actual(d), 0)
  near(w3.pepper.off_by, (actual(W3) + actual(addDays(W3, 1))) / 5 / sum3, 'week 3 Pepper')
  assert.equal(w3.yours.compared, 7)
  assert.equal(w3.yours.off_by, 0)
  assert.equal(w3.yours.words.off_by, 'Off by 0% (about £0 a day)')
  // The manager's figures by channel, judged by channel and in total.
  const byCh = Object.fromEntries(acc.by_channel.map(c => [c.key, c]))
  assert.equal(byCh.online.yours.compared, 7, 'online only in week 3')
  assert.equal(byCh.online.yours.off_by, 0)
  assert.equal(byCh.till.yours.compared, 7, 'the totals of weeks 1 and 2 are not by channel')
  assert.ok(byCh.till.pepper.compared > 7, 'Pepper splits every day')

  // Pepper over the period: 20% high everywhere but week 3's last five days.
  assert.equal(acc.pepper.compared, 5 + 7 + 7 + weekOf(W4).filter(d => d < today).length)
  assert.equal(acc.yours.compared, 4 + 1 + 7)
  assert.equal(acc.yours.span, 'mixed')
  assert.match(acc.yours.words.close, /^Close on \d+ figures? in 12$/)

  // Head to head: week 1 entered before Pepper's first run is out; week 2's
  // figure against the run made before the change (10%, not the later 20%);
  // week 3's against the Monday-before run (20%, not the exact one).
  const h = acc.head_to_head
  assert.equal(h.pepper.compared, 8)
  assert.equal(h.yours.compared, 8)
  assert.equal(h.pepper.span, 'mixed')
  const s2 = weekOf(W2).reduce((a, d) => a + actual(d), 0)
  near(h.pepper.off_by, (s2 / 10 + sum3 / 5) / (s2 + sum3), 'head to head Pepper')
  near(h.yours.off_by, (s2 / 20) / (s2 + sum3), 'head to head yours')
  assert.equal(h.pepper.words.high_low, `${Math.round(((s2 / 10 + sum3 / 5) / (s2 + sum3)) * 100)}% high`)

  // The days missed most, in pounds: never a day waiting or unusual, each
  // opening its day at the day's start.
  assert.ok(acc.misses.length && acc.misses.length <= 10)
  const worst = m => Math.max(Math.abs(m.pepper?.miss || 0), Math.abs(m.yours?.miss || 0))
  for (let i = 1; i < acc.misses.length; i++) assert.ok(worst(acc.misses[i - 1]) >= worst(acc.misses[i]), 'by pounds')
  for (const m of acc.misses) {
    assert.ok(![tue, addDays(W1, 2)].includes(m.day), m.day)
    assert.equal(m.pepper_at, dayStart(venue, m.day).toISOString())
    assert.equal(m.week_start, mondayOf(m.day))
    assert.equal(m.actual, actual(m.day))
  }
  assert.deepEqual(acc.marks.map(m => [m.day, m.kind, m.reason]), [[addDays(W1, 2), 'unusual', 'Fa a private hire']])
  assert.equal(acc.marks[0].final, true)
  assert.deepEqual(acc.possibly_unusual, [])
  assert.equal(acc.includes_test_sales, false)

  // A marked day not in yet says so, so the tab reads Waiting, never a 0.
  const open = addDays(W1, 1)
  await ok(owner.put(`${base(W)}/days/${open}/mark`, { kind: 'unusual', reason: 'Fa till down' }))
  const mark = (await read()).marks.find(m => m.day === open)
  assert.equal(mark.final, false)
  assert.equal(mark.actual, actual(open))
  await ok(owner.delete(`${base(W)}/days/${open}/mark`))
})

test('possibly unusual days are left out, a weekly figure\'s whole week with them, until confirmed ordinary', async () => {
  const thu = addDays(W2, 3)
  await sql`UPDATE sales_forecast_proposals SET inputs = ${sql.json({ screened: [thu, addDays(W1, -30)] })} WHERE id = ${runs.r4.id}`
  let acc = await read()
  assert.deepEqual(acc.possibly_unusual, [{ day: thu, actual: actual(thu) }], 'only the days of the period')
  let w2 = weekRow(acc, W2)
  assert.equal(w2.pepper.compared, 6)
  assert.equal(w2.pepper.unusual, 1)
  assert.equal(w2.yours.compared, 0, 'the weekly figure can\'t be split fairly')
  assert.equal(w2.yours.unusual, 1)
  assert.equal(acc.head_to_head.pepper.compared, 7)
  assert.equal(acc.head_to_head.yours.compared, 7)

  await ok(owner.put(`${base(W)}/days/${thu}/mark`, { kind: 'ordinary', reason: 'Fa a normal Thursday' }))
  acc = await read()
  assert.deepEqual(acc.possibly_unusual, [])
  w2 = weekRow(acc, W2)
  assert.equal(w2.pepper.compared, 7)
  assert.equal(w2.yours.compared, 1)
  assert.equal(acc.head_to_head.yours.compared, 8)
  assert.deepEqual(acc.marks.map(m => [m.day, m.kind]), [[addDays(W1, 2), 'unusual'], [thu, 'ordinary']])
  await ok(owner.delete(`${base(W)}/days/${thu}/mark`))
  await sql`UPDATE sales_forecast_proposals SET inputs = ${sql.json({ screened: [] })} WHERE id = ${runs.r4.id}`
})

test('a late sale changes the record: nothing is stored', async () => {
  const before_ = weekRow(await read(), W1).pepper
  // Ten pounds more on week 1's Monday, synced after the day: Pepper's 20%
  // over 500 pounds was 100 pounds, and is now spot on.
  const [d] = await sql`SELECT id FROM pos_days WHERE venue_id = ${W} AND business_date = ${W1}`
  await tillSale(W1, 10000, { dayId: d.id })
  const after_ = weekRow(await read(), W1).pepper
  assert.equal(after_.actual, before_.actual + 10000)
  assert.equal(after_.forecast, before_.forecast)
  assert.equal(after_.compared, before_.compared)
  near(after_.off_by_pence, before_.off_by_pence - 10000 / 5, 'the miss gone from the average')
  const acc = await read()
  assert.equal(acc.misses.find(m => m.day === W1)?.pepper?.miss ?? 0, 0)
})

test('the week opened at a day\'s start shows Pepper\'s run of then', async () => {
  const tue = addDays(W3, 1)
  const then = await ok(owner.get(`${base(W)}/weeks/${W3}?pepper_at=${encodeURIComponent(dayStart(venue, tue).toISOString())}`))
  assert.equal(then.pepper.id, runs.a3.id)
  assert.equal(then.pepper_at, dayStart(venue, tue).toISOString())
  const latest = await ok(owner.get(`${base(W)}/weeks/${W3}`))
  assert.equal(latest.pepper.id, runs.b3.id)
  assert.equal(latest.pepper_at, null)
  assert.equal((await owner.get(`${base(W)}/weeks/${W3}?pepper_at=yesterday`)).status, 400)
})

test('the bias step reads Pepper\'s own figures at each day\'s start in a new run', { timeout: 120_000 }, async () => {
  const made = await withTenant(ids.a, tx => proposeWeek(tx, ids.a, { venue: W, weekStart: mondayOf(today), now, byName: 'Fa' }))
  assert.ok(made.run, made.reason || 'a run')
  // The run is this venue's newest: removed whatever happens here, or the
  // later tests read it as the latest run (its screened days, its figures).
  try {
    const bias = made.run.inputs.bias
    assert.ok(bias, 'the run keeps what the bias step measured')
    // Every past day from week 1 has a till check and a run of Pepper's
    // made before it started. The ordinary ones count: not week 1's Tuesday
    // (still open), not its Wednesday (marked) and never a holiday or
    // special day (holidaysOn()). When the four weeks hold enough of those
    // (late December to about 21 January, Easter, the weeks around a bank
    // holiday, and some Tuesdays when week 1's Tuesday and Wednesday fall
    // out), n is under 20 and the measured part below is skipped.
    let ordinary = 0
    for (let d = W1; d < today; d = addDays(d, 1)) {
      if (d !== addDays(W1, 1) && d !== addDays(W1, 2) && !holidaysOn(d).length) ordinary++
    }
    assert.equal(bias.n, ordinary, `Pepper's past days read: ${bias.n}`)
    assert.equal(bias.measured, bias.n >= 20)
    if (bias.measured) {
      assert.ok(bias.ratio < 1, 'Pepper has been high here')
      if (made.run.quality !== 'rough') {
        // A day still to come: a past day of the week is cut at itself, so
        // its bias is measured over the days before it.
        const d = Object.keys(made.run.days).find(x => x >= today && made.run.days[x].figure > 0)
        assert.ok(d, JSON.stringify(Object.values(made.run.days).map(x => [x.figure, x.steps.map(st => st.key)])))
        const steps = made.run.days[d].steps
        assert.equal(steps[steps.length - 1].key, 'bias')
        assert.ok(steps[steps.length - 1].pence < 0, 'taken down')
        assert.equal(made.run.days[d].before_bias, made.run.days[d].figure - steps[steps.length - 1].pence)
      }
    }
  } finally {
    await sql`DELETE FROM sales_forecast_proposals WHERE id = ${made.run.id}`
  }
})

test('who may: View, Use and Manage read it; a role that sees online orders only; refused for others', async () => {
  const url = `${base(W)}/accuracy?weeks=${WEEKS}`
  const full = await ok(owner.get(url))
  assert.equal(full.weeks, WEEKS)
  assert.equal(full.by_week.length, WEEKS)
  assert.ok(full.pepper.compared > 0)
  assert.equal((await ok(owner.get(`${base(W)}/accuracy`))).weeks, 8, 'eight weeks unless asked')
  assert.equal((await owner.get(`${base(W)}/accuracy?weeks=5`)).status, 400)
  assert.equal((await ok(operator.get(url))).weeks, WEEKS, 'Use reads it')
  assert.equal((await viewer.get(url)).status, 403, 'the default viewer has no Forecast')
  const view = await personWith('faview', { forecast: 'view', pos_reports: 'view' })
  assert.ok((await ok(view.get(url))).pepper.compared > 0, 'View reads it')
  assert.equal((await view.put(`${base(W)}/days/${addDays(W1, 3)}/mark`, { kind: 'unusual' })).status, 403, 'marks need Manage')
  assert.equal((await operator.put(`${base(W)}/days/${addDays(W1, 3)}/mark`, { kind: 'unusual' })).status, 403)

  // Online orders only: their channel's figures, nothing of the till's.
  const onlineOnly = await personWith('faonline', { forecast: 'use', web_orders: 'view', pos_reports: 'none', cash_recon: 'none' })
  const o = await ok(onlineOnly.get(url))
  assert.equal(o.sees_every, false)
  assert.deepEqual(o.channels.map(c => c.key), ['online'])
  assert.deepEqual(o.by_channel.map(c => c.key), ['online'])
  const w3 = o.by_week.find(x => x.week_start === W3)
  assert.equal(w3.yours.compared, 7)
  assert.equal(w3.yours.actual, weekOf(W3).reduce((a, d) => a + online(d), 0))
  assert.equal(o.by_week.find(x => x.week_start === W1).yours.compared, 0, 'a total typed for every channel is not theirs')
  assert.ok(!JSON.stringify(o).includes('"till"'), 'no till figures')
  // No sales channel at all: refused with code sales.
  const none = await personWith('fanone', { forecast: 'view', pos_reports: 'none', web_orders: 'none', cash_recon: 'none' })
  const res = await none.get(url)
  assert.equal(res.status, 403)

  // Another group's venue, either way round.
  const bVenue = (await ok(bOwner.post('/api/venues', { name: 'Fa Theirs', slug: 'fa-theirs', timezone: TZ, currency: 'GBP' }))).id
  assert.ok([403, 404].includes((await bOwner.get(url)).status))
  assert.ok([403, 404].includes((await owner.get(`${base(bVenue)}/accuracy`)).status))
})

// ── The Local info calendar's past days (outstanding 212) ───

const calendar = (from, to = ago(1), who = owner) => ok(who.get(`/api/forecast/sales?from=${from}&to=${to}&venue_id=${W}`))
/** The Accuracy tab's words for one day's figure: accuracy() over the one row. */
const tabWords = (forecast, actual_) => accuracyWords(accuracy([{ day: 'x', span: 'day', forecast, actual: actual_ }])).high_low

test('the calendar\'s past days agree with the tab: the manager\'s, Pepper\'s at the day\'s start, how far each was off', async () => {
  const cal = await calendar(W1)
  // Week 3: the manager's channel figures (exact); Pepper's run made before
  // each day started, so Monday and Tuesday 20% high (the run of the
  // Monday before), Wednesday on exact (made on the Tuesday night, after
  // Tuesday had started: never Tuesday's).
  for (const d of weekOf(W3)) {
    const v = cal.days[d].venues[W]
    assert.equal(v.total_pence, actual(d), d)
    assert.equal(v.yours_pence, till(d) + online(d))
    const pepper = d < addDays(W3, 2) ? actual(d) + actual(d) / 5 : actual(d)
    assert.equal(v.pepper_pence, pepper, 'Pepper at the start of ' + d)
    assert.deepEqual(v.vs, { yours: tabWords(v.yours_pence, actual(d)), pepper: tabWords(pepper, actual(d)) })
    assert.equal(v.left_out, undefined)
  }
  assert.equal(cal.days[addDays(W3, 1)].venues[W].vs.pepper, '20% high')
  assert.equal(cal.days[addDays(W3, 2)].venues[W].vs.pepper, 'Neither high nor low')
  // The tab's misses carry the same Pepper figure for a day they list.
  const acc = await read()
  for (const m of acc.misses.filter(x => x.pepper)) assert.equal(cal.days[m.day].venues[W].pepper_pence, m.pepper.forecast, m.day)

  // Week 1: the marked Wednesday is left out (no per cents), the Tuesday
  // still open has figures but no per cents.
  const wed = cal.days[addDays(W1, 2)].venues[W]
  assert.equal(wed.left_out, 'unusual')
  assert.equal(wed.vs, undefined)
  assert.equal(wed.yours_pence, actual(addDays(W1, 2)) - actual(addDays(W1, 2)) / 10)
  const tue = cal.days[addDays(W1, 1)].venues[W]
  assert.equal(tue.final, false)
  assert.ok(tue.pepper_pence > 0)
  assert.equal(tue.vs, undefined)

  // A day the latest run screened as possibly unusual, unmarked. Planted on
  // the venue's newest run by made_at, the one both readers take.
  const thu = addDays(W3, 3)
  const [latest] = await sql`
    SELECT id, inputs FROM sales_forecast_proposals WHERE venue_id = ${W}
    ORDER BY made_at DESC, id DESC LIMIT 1`
  await sql`UPDATE sales_forecast_proposals SET inputs = ${sql.json({ ...latest.inputs, screened: [thu] })} WHERE id = ${latest.id}`
  try {
    const again = await calendar(W3, addDays(W3, 6))
    assert.equal(again.days[thu].venues[W].left_out, 'possibly_unusual')
    assert.equal(again.days[thu].venues[W].vs, undefined)
    assert.equal((await read()).possibly_unusual.map(x => x.day).join(), thu, 'the tab leaves out the same day')
  } finally {
    await sql`UPDATE sales_forecast_proposals SET inputs = ${sql.json(latest.inputs)} WHERE id = ${latest.id}`
  }
})

test('the calendar\'s past days: a day before any run, a final day with no sales kept as 0, a closed day not', async () => {
  const W0 = addDays(W1, -7)
  // A sale on W0's Wednesday, before any run of that week.
  const wed = addDays(W0, 2)
  await tillSale(wed, 42000)
  let cal = await calendar(W0, addDays(W0, 6))
  assert.equal(cal.days[wed].venues[W].total_pence, 42000)
  assert.equal(cal.days[wed].venues[W].pepper_pence, undefined, 'no run before the day')
  assert.equal(cal.days[wed].venues[W].vs, undefined)
  assert.equal(cal.days[addDays(W0, 3)], undefined, 'no sales and no forecast: nothing to show')

  // Pepper's run for W0, made before the week: Thursday forecast, no sales
  // (kept as a final 0); Friday closed (0 and 0: not shown).
  const run = await pepperRun(W0, new Date(dayStart(venue, W0).getTime() - HOUR), d => (d === addDays(W0, 4) ? 0 : 30000))
  await sql`UPDATE sales_forecast_proposals SET days = jsonb_set(days, ${[addDays(W0, 4)]}::text[], ${sql.json({ figure: 0, before_bias: 0, quality: 'full', closed: true, channels: {}, steps: [] })}) WHERE id = ${run.id}`
  try {
    cal = await calendar(W0, addDays(W0, 6))
    const thu = cal.days[addDays(W0, 3)]
    assert.equal(thu.total_pence, 0)
    assert.equal(thu.final, true)
    assert.equal(thu.venues[W].pepper_pence, 30000)
    assert.deepEqual(thu.venues[W].vs, { yours: null, pepper: null }, 'no sales: no per cent')
    assert.equal(cal.days[addDays(W0, 4)], undefined, 'closed, nothing sold: not shown')
    assert.equal(cal.days[wed].venues[W].pepper_pence, 30000)
    assert.equal(cal.days[wed].venues[W].vs.pepper, tabWords(30000, 42000))
  } finally {
    await sql`DELETE FROM sales_forecast_proposals WHERE id = ${run.id}`
  }
})

test('the calendar\'s weekly week: the manager\'s week, Pepper\'s days added up, the actual and By week\'s per cent', async () => {
  const s2 = weekOf(W2).reduce((a, d) => a + actual(d), 0)
  let cal = await calendar(W1)
  let w = cal.weeks[W2][W]
  assert.equal(w.yours_pence, s2 + s2 / 20)
  assert.equal(w.pepper_pence, s2 + s2 / 5, 'the run made just before the week, day by day')
  assert.equal(w.actual_pence, s2)
  assert.equal(w.final, true)
  assert.deepEqual(w.vs, { yours: '5% high', pepper: '20% high' })
  assert.equal(w.left_out, undefined)
  assert.equal(cal.days[W2].venues[W].yours_pence, undefined, 'a weekly figure has no day')
  assert.equal(cal.weeks[W1], undefined, 'a week by day has no week block')

  // A day of the week marked unusual: the manager's week is left out, and
  // Pepper's per cent covers the other days, as the By week card.
  const thu = addDays(W2, 3)
  await ok(owner.put(`${base(W)}/days/${thu}/mark`, { kind: 'unusual', reason: 'Fa a street party' }))
  try {
    cal = await calendar(W1)
    w = cal.weeks[W2][W]
    assert.equal(w.left_out, 'unusual')
    assert.equal(w.vs.yours, null)
    assert.equal(w.vs.pepper, weekRow(await read(), W2).pepper.words.high_low)
    assert.equal(cal.days[thu].venues[W].left_out, 'unusual')
  } finally {
    await ok(owner.delete(`${base(W)}/days/${thu}/mark`))
  }
})

test('the calendar\'s today: Pepper\'s figure from the run made before the day started, no per cent', async () => {
  // On a Monday this week has no run in this file's setup (W4 is last
  // week's): plant one made before today started.
  const planted = mondayOf(today) !== W4
    ? await pepperRun(mondayOf(today), new Date(dayStart(venue, today).getTime() - HOUR), d => actual(d) + actual(d) / 5)
    : null
  try {
    const cal = await calendar(today, today)
    const v = cal.days[today].venues[W]
    assert.equal(v.final, false)
    assert.equal(v.pepper_pence, actual(today) + actual(today) / 5)
    assert.equal(v.vs, undefined)
  } finally {
    if (planted) await sql`DELETE FROM sales_forecast_proposals WHERE id = ${planted.id}`
  }
})

test('a run that still holds delivery: both readers give Pepper\'s figures as the channels the venue has', async () => {
  // W counts no Delivery apps; a run made while it did holds them.
  const [{ days: kept }] = await sql`SELECT days FROM sales_forecast_proposals WHERE id = ${runs.r4.id}`
  const withDelivery = Object.fromEntries(Object.entries(kept).map(([d, x]) => [d, { ...x, figure: x.figure + 7000, channels: { ...x.channels, delivery: 7000 } }]))
  const before_ = weekRow(await read(), W4).pepper
  await sql`UPDATE sales_forecast_proposals SET days = ${sql.json(withDelivery)} WHERE id = ${runs.r4.id}`
  try {
    // The owner and a role that sees the till and online (not delivery).
    const both = await personWith('faboth', { forecast: 'view', pos_reports: 'view', web_orders: 'view', cash_recon: 'none' })
    const tillAndOnline = ['till', 'kiosk', 'online', 'gloriafood', 'imported']
    const theirs = await withTenant(ids.a, tx => readAccuracy(tx, ids.a, W, { weeks: WEEKS, channels: tillAndOnline, now }))
    assert.equal(weekRow(theirs, W4).pepper.forecast, before_.forecast, 'till plus online, never the figure with delivery')
    assert.equal(weekRow(await read(), W4).pepper.forecast, before_.forecast)
    // The calendar for the same role: the same figures.
    const d = W4 < today ? W4 : null
    if (d) {
      const cal = await calendar(d, d, both)
      assert.equal(cal.days[d].venues[W].pepper_pence, kept[d].figure)
    }
  } finally {
    await sql`UPDATE sales_forecast_proposals SET days = ${sql.json(kept)} WHERE id = ${runs.r4.id}`
  }
})
