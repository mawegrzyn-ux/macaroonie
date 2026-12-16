// The manager's forecast (forecast step F2, docs/FORECAST.md sections 3, 4
// and 8.1): the Forecast page's routes under /api/forecast/venues/:venueId.
// Checked here:
//   - a whole week saved, read back, and saved again unchanged (no new log);
//     the save log with each cell from and to;
//   - a total saved as 'all', replaced by channel figures and back again;
//   - each level's spans: a day level week, a week level week (a figure on
//     its Monday), a part level week with the starting parts and the Rest of
//     the day; a week keeps the level it was forecast at;
//   - a started day refused (409 naming it), sent unchanged fine; the day's
//     start at 04:00 read from the clock, so a fake clock either side of it
//     (fake-clock-run.sh at 03:30 and 04:30 on a Monday) checks both sides;
//   - a stale save after another save refused (409 'stale');
//   - a custom role that sees online orders only: its PUT keeps the other
//     channels' cells, is refused a hidden channel's and a total, and can't
//     change a day whose total it can't see;
//   - the parts list: saved, renamed, a time change and a delete without
//     figures change the part, with figures archive it; overlaps refused;
//   - who may: View reads, Use saves the week, Manage the settings and
//     parts; Forecast with no visible channel refused (403 'sales'); another
//     group's venue refused;
//   - "Use for every venue" copies settings and parts;
//   - the window in the week's answer (outstanding 235): this week and next
//     made overnight (nightly), a later week in the window and the date the
//     nightly run first makes it, a week beyond it and the date Make Pepper's
//     figures takes it from, a past week; an inactive venue has no nightly
//     run; and Pepper's bookings pace says whether the run compared covers
//     (bookings.scaled, the day heads' chip, outstanding 219).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { addDays, mondayOf } from '../../shared/reports/period.js'
import { lastYearMatch } from '../../shared/salesForecast.js'
import { businessDate } from '../../shared/pos/reports.js'
import { DAY_STARTS_AT } from '../src/services/stockSvc.js'
import { proposeWindow, nightlyWeeks, PROPOSE_WEEKS_AHEAD } from '../src/services/salesForecastSvc.js'

const TZ = 'Europe/London'
let ids, owner, admin, operator, viewer, bOwner, V, W, bVenue, today, thisWeek, nextWeek, later

const base = venueId => `/api/forecast/venues/${venueId}`
const weekUrl = (venueId, week) => `${base(venueId)}/weeks/${week}`
const cellsOf = (w, f = () => true) => w.cells.filter(f).map(c => ({ span: c.span, day: c.day, part_id: c.part_id, channel: c.channel, amount_pence: c.amount_pence }))
const sortCells = list => list.slice().sort((a, b) => (a.day + a.channel + (a.part_id || '')).localeCompare(b.day + b.channel + (b.part_id || '')))

/** A custom role with these levels, and a person in it. */
async function personWith(key, permissions) {
  const role = await ok(owner.post('/api/access/roles', { key, label: 'Fw ' + key, permissions }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
            VALUES (${ids.a}, ${key + '@test.local'}, 'operator', ${'a-' + key}, ${role.id})`
  return as('a-' + key, ids.a)
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  admin = as(A.admin, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  V = (await ok(owner.post('/api/venues', { name: 'Fw Bath', slug: 'fw-bath', timezone: TZ, currency: 'GBP' }))).id
  W = (await ok(owner.post('/api/venues', { name: 'Fw Frome', slug: 'fw-frome', timezone: TZ, currency: 'GBP' }))).id
  bVenue = (await ok(bOwner.post('/api/venues', { name: 'Fw Theirs', slug: 'fw-theirs', timezone: TZ, currency: 'GBP' }))).id
  const probe = await ok(owner.get(weekUrl(V, mondayOf(new Date().toISOString().slice(0, 10)))))
  today = probe.today
  thisWeek = mondayOf(today)
  nextWeek = addDays(thisWeek, 7)
  later = addDays(thisWeek, 14)
})
after(closeApp)

test('a whole week by day: saved, read back, unchanged again; the save log', async () => {
  const empty = await ok(owner.get(weekUrl(V, nextWeek)))
  assert.equal(empty.level, 'day')
  assert.equal(empty.venue_level, 'day')
  assert.equal(empty.week_start, nextWeek)
  assert.equal(empty.days.length, 7)
  assert.equal(empty.sees_every, true)
  assert.deepEqual(empty.venue_channels, ['till', 'online'])
  assert.deepEqual(empty.channels.map(c => c.key), ['till', 'online'])
  assert.equal(empty.last_save, null)
  assert.equal(empty.week_started, false)
  assert.ok(Object.values(empty.started).every(s => s === false))
  assert.ok(Object.keys(empty.last_year).every(d => empty.last_year[d].day === lastYearMatch(d).day))

  const cells = empty.days.map((d, i) => ({ span: 'day', day: d, part_id: null, channel: 'all', amount_pence: 100000 + i * 1000 }))
  const saved = await ok(owner.put(weekUrl(V, nextWeek), { last_save_id: null, cells }))
  assert.equal(saved.cells.length, 7)
  assert.equal(saved.cells[0].updated_by_name != null, true)
  assert.ok(saved.last_save?.id)
  const [log] = await sql`SELECT via, changes FROM sales_forecast_saves WHERE id = ${saved.last_save.id}`
  assert.equal(log.via, 'page')
  assert.equal(log.changes.length, 7)
  assert.deepEqual(log.changes[0], { day: nextWeek, span: 'day', part_id: null, channel: 'all', from: null, to: 100000 })

  // The same week again, unchanged: nothing changes, no new save.
  const again = await ok(owner.put(weekUrl(V, nextWeek), { last_save_id: saved.last_save.id, cells: cellsOf(saved) }))
  assert.equal(again.last_save.id, saved.last_save.id)
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM sales_forecast_saves WHERE venue_id = ${V} AND week_start = ${nextWeek}`
  assert.equal(n, 1)

  // A figure taken out is deleted, and logged with to null.
  const fewer = await ok(owner.put(weekUrl(V, nextWeek), { last_save_id: saved.last_save.id, cells: cellsOf(saved).slice(1) }))
  assert.equal(fewer.cells.length, 6)
  const [gone] = await sql`SELECT changes FROM sales_forecast_saves WHERE id = ${fewer.last_save.id}`
  assert.deepEqual(gone.changes, [{ day: nextWeek, span: 'day', part_id: null, channel: 'all', from: 100000, to: null }])
})

test('a total saved as all, replaced by channel figures, and back', async () => {
  const w = await ok(owner.get(weekUrl(W, nextWeek)))
  const d = addDays(nextWeek, 2)
  const one = await ok(owner.put(weekUrl(W, nextWeek), { last_save_id: w.last_save?.id ?? null, cells: [{ span: 'day', day: d, channel: 'all', amount_pence: 90000 }] }))
  assert.deepEqual(cellsOf(one), [{ span: 'day', day: d, part_id: null, channel: 'all', amount_pence: 90000 }])
  const split = await ok(owner.put(weekUrl(W, nextWeek), {
    last_save_id: one.last_save.id,
    cells: [{ span: 'day', day: d, channel: 'till', amount_pence: 60000 }, { span: 'day', day: d, channel: 'online', amount_pence: 30000 }],
  }))
  assert.deepEqual(sortCells(cellsOf(split)).map(c => [c.channel, c.amount_pence]), [['online', 30000], ['till', 60000]])
  const [log] = await sql`SELECT changes FROM sales_forecast_saves WHERE id = ${split.last_save.id}`
  assert.deepEqual(log.changes.map(c => [c.channel, c.from, c.to]).sort(), [['all', 90000, null], ['online', null, 30000], ['till', null, 60000]])
  const back = await ok(owner.put(weekUrl(W, nextWeek), { last_save_id: split.last_save.id, cells: [{ span: 'day', day: d, channel: 'all', amount_pence: 95000 }] }))
  assert.deepEqual(cellsOf(back).map(c => c.channel), ['all'])
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM sales_forecasts WHERE venue_id = ${W} AND day = ${d}`
  assert.equal(n, 1)
  // Both forms for one day in one save are refused.
  const both = await owner.put(weekUrl(W, nextWeek), {
    last_save_id: back.last_save.id,
    cells: [{ span: 'day', day: d, channel: 'all', amount_pence: 1 }, { span: 'day', day: d, channel: 'till', amount_pence: 1 }],
  })
  assert.equal(both.status, 400)
  // A cell twice, a day outside the week, a channel that isn't one, money below 0.
  for (const cells of [
    [{ span: 'day', day: d, channel: 'till', amount_pence: 1 }, { span: 'day', day: d, channel: 'till', amount_pence: 2 }],
    [{ span: 'day', day: addDays(nextWeek, 7), channel: 'till', amount_pence: 1 }],
    [{ span: 'day', day: d, channel: 'deliveroo', amount_pence: 1 }],
    [{ span: 'day', day: d, channel: 'till', amount_pence: -1 }],
  ]) assert.equal((await owner.put(weekUrl(W, nextWeek), { last_save_id: back.last_save.id, cells })).status, 400, JSON.stringify(cells))
})

test('a stale save after another save refused', async () => {
  const first = await ok(owner.get(weekUrl(W, later)))
  const second = await ok(admin.get(weekUrl(W, later)))
  const d = addDays(later, 4)
  await ok(owner.put(weekUrl(W, later), { last_save_id: first.last_save?.id ?? null, cells: [{ span: 'day', day: d, channel: 'all', amount_pence: 50000 }] }))
  const res = await admin.put(weekUrl(W, later), { last_save_id: second.last_save?.id ?? null, cells: [{ span: 'day', day: d, channel: 'all', amount_pence: 70000 }] })
  assert.equal(res.status, 409)
  assert.equal(res.json.code, 'stale')
  assert.match(res.json.error, /another device/)
  const now = await ok(admin.get(weekUrl(W, later)))
  assert.equal(now.cells[0].amount_pence, 50000)
  await ok(admin.put(weekUrl(W, later), { last_save_id: now.last_save.id, cells: [{ span: 'day', day: d, channel: 'all', amount_pence: 70000 }] }))
})

test('a started day: refused when changed, fine sent unchanged; the day starts at 04:00', async () => {
  const w = await ok(owner.get(weekUrl(W, thisWeek)))
  assert.equal(w.started[today], true)
  assert.equal(w.week_started, true)
  for (const d of w.days) assert.equal(w.started[d], d <= today, d)
  assert.equal(w.includes_test_sales, false, 'no sales here, so no test sales')
  // The day's start is 04:00 at the venue: before it, the calendar date has
  // not started (it is still yesterday's trading day). The expected day is
  // the shared rule's, businessDate(), which goes back 4 elapsed hours: on a
  // clock-change Sunday the day starts at 03:00 GMT (October) or 05:00 BST
  // (March) on the wall clock, never at the wall clock's 04:00.
  const moment = new Date()
  const clock = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(moment).map(p => [p.type, p.value]))
  const calendarDay = `${clock.year}-${clock.month}-${clock.day}`
  const tradingDay = businessDate(moment, TZ, DAY_STARTS_AT)
  const byCalendar = await ok(owner.get(weekUrl(W, mondayOf(calendarDay))))
  assert.equal(byCalendar.started[calendarDay], calendarDay <= tradingDay, 'the calendar day has started only from the day start')
  assert.equal(byCalendar.week_started, mondayOf(calendarDay) <= tradingDay)

  // A figure typed before the day began (written as the page would have).
  await sql`INSERT INTO sales_forecasts (tenant_id, venue_id, span, day, channel, amount_pence, updated_by_name)
            VALUES (${ids.a}, ${W}, 'day', ${today}, 'all', 80000, 'Before')`
  const now = await ok(owner.get(weekUrl(W, thisWeek)))
  const kept = cellsOf(now)
  const changed = await owner.put(weekUrl(W, thisWeek), { last_save_id: now.last_save?.id ?? null, cells: kept.map(c => ({ ...c, amount_pence: 81000 })) })
  assert.equal(changed.status, 409)
  assert.equal(changed.json.code, 'started')
  assert.equal(changed.json.day, today)
  assert.match(changed.json.error, /has started/)
  const removed = await owner.put(weekUrl(W, thisWeek), { last_save_id: now.last_save?.id ?? null, cells: [] })
  assert.equal(removed.status, 409)
  // Unchanged is fine, with a day still to come changed beside it (when the week has one).
  const ahead = now.days.find(d => d > today)
  const cells = [...kept, ...(ahead ? [{ span: 'day', day: ahead, part_id: null, channel: 'all', amount_pence: 77000 }] : [])]
  const fine = await ok(owner.put(weekUrl(W, thisWeek), { last_save_id: now.last_save?.id ?? null, cells }))
  assert.equal(fine.cells.find(c => c.day === today).amount_pence, 80000)
  if (ahead) assert.equal(fine.cells.find(c => c.day === ahead).amount_pence, 77000)
})

test('each level: the week level on its Monday, a week keeps its level, parts with the Rest of the day', async () => {
  // Weekly: one figure on the Monday.
  await ok(admin.put(`${base(W)}/settings`, { level: 'week' }))
  const wk = await ok(owner.get(weekUrl(W, addDays(later, 7))))
  assert.equal(wk.level, 'week')
  const wsaved = await ok(owner.put(weekUrl(W, addDays(later, 7)), { last_save_id: null, cells: [{ span: 'week', day: addDays(later, 7), channel: 'all', amount_pence: 700000 }] }))
  assert.deepEqual(cellsOf(wsaved).map(c => [c.span, c.day]), [['week', addDays(later, 7)]])
  assert.equal((await owner.put(weekUrl(W, addDays(later, 7)), { last_save_id: wsaved.last_save.id, cells: [{ span: 'week', day: addDays(later, 8), channel: 'all', amount_pence: 1 }] })).status, 400)
  const dayInWeek = await owner.put(weekUrl(W, addDays(later, 7)), { last_save_id: wsaved.last_save.id, cells: [{ span: 'day', day: addDays(later, 8), channel: 'all', amount_pence: 1 }] })
  assert.equal(dayInWeek.status, 409)
  assert.equal(dayInWeek.json.code, 'level')
  // The day level week saved earlier keeps its level.
  const old = await ok(owner.get(weekUrl(W, nextWeek)))
  assert.equal(old.level, 'day')
  assert.equal(old.venue_level, 'week')
  // This week has started: its week figure can't be made.
  const started = await ok(owner.get(weekUrl(V, thisWeek)))
  assert.equal(started.week_started, true)

  // Per part of the day: the starting parts, figures by part and for the Rest of the day.
  const set = await ok(admin.put(`${base(W)}/settings`, { level: 'part' }))
  assert.deepEqual(set.parts.map(p => [p.name, p.starts_at, p.ends_at]), [['Lunch', '11:00', '16:00'], ['Dinner', '16:00', '23:00']])
  const pweek = addDays(later, 14)
  const pw = await ok(owner.get(weekUrl(W, pweek)))
  assert.equal(pw.level, 'part')
  assert.deepEqual(pw.parts.map(p => p.name), ['Lunch', 'Dinner'])
  const [lunch, dinner] = pw.parts
  const psaved = await ok(owner.put(weekUrl(W, pweek), {
    last_save_id: null,
    cells: [
      { span: 'part', day: pweek, part_id: lunch.id, channel: 'till', amount_pence: 30000 },
      { span: 'part', day: pweek, part_id: dinner.id, channel: 'all', amount_pence: 50000 },
      { span: 'part', day: pweek, part_id: null, channel: 'all', amount_pence: 4000 },
    ],
  }))
  assert.equal(psaved.cells.length, 3)
  assert.equal(psaved.cells.filter(c => c.part_id === null).length, 1)
  // A part of another venue's is refused; a day figure at part level too.
  const otherPart = (await ok(owner.put(`${base(V)}/parts`, { parts: [{ name: 'Brunch', starts_at: '09:00', ends_at: '12:00' }] }))).parts[0]
  assert.equal((await owner.put(weekUrl(W, pweek), { last_save_id: psaved.last_save.id, cells: [{ span: 'part', day: pweek, part_id: otherPart.id, channel: 'all', amount_pence: 1 }] })).status, 404)
  assert.equal((await owner.put(weekUrl(W, pweek), { last_save_id: psaved.last_save.id, cells: [{ span: 'day', day: pweek, channel: 'all', amount_pence: 1 }] })).status, 409)
  await ok(owner.put(`${base(V)}/parts`, { parts: [] }))
})

test('the parts list: renamed, times changed and deleted; archived where they have figures; overlaps refused', async () => {
  const pweek = addDays(later, 14)
  const before = await ok(owner.get(`${base(W)}/parts`))
  const [lunch, dinner] = before.parts
  // Lunch has figures (the test before): a rename keeps it.
  const renamed = await ok(admin.put(`${base(W)}/parts`, { parts: [{ ...lunch, name: 'Lunch service' }, dinner] }))
  assert.deepEqual(renamed.archived, [])
  assert.equal(renamed.parts[0].id, lunch.id)
  assert.equal(renamed.parts[0].name, 'Lunch service')
  // A part with no figures: its time changes in place, and it is deleted outright.
  const tea = (await ok(admin.put(`${base(W)}/parts`, { parts: [...renamed.parts, { name: 'Late', starts_at: '23:00', ends_at: '02:00' }] }))).parts[2]
  const moved = await ok(admin.put(`${base(W)}/parts`, { parts: [renamed.parts[0], renamed.parts[1], { ...tea, ends_at: '03:00' }] }))
  assert.equal(moved.parts[2].id, tea.id)
  assert.equal(moved.parts[2].ends_at, '03:00')
  const dropped = await ok(admin.put(`${base(W)}/parts`, { parts: [moved.parts[0], moved.parts[1]] }))
  assert.deepEqual(dropped.archived, [])
  assert.equal((await sql`SELECT 1 FROM forecast_day_parts WHERE id = ${tea.id}`).length, 0)
  // Lunch has figures: a time change archives it and makes a new Lunch.
  const changed = await ok(admin.put(`${base(W)}/parts`, { parts: [{ ...dropped.parts[0], ends_at: '15:30' }, dropped.parts[1]] }))
  assert.deepEqual(changed.archived, ['Lunch service'])
  assert.notEqual(changed.parts[0].id, lunch.id)
  assert.equal(changed.parts[0].ends_at, '15:30')
  const [old] = await sql`SELECT archived_at FROM forecast_day_parts WHERE id = ${lunch.id}`
  assert.ok(old.archived_at)
  // The week with figures on it still shows the old Lunch, with its figure.
  const pw = await ok(owner.get(weekUrl(W, pweek)))
  assert.deepEqual(pw.parts.map(p => [p.name, p.archived]), [['Lunch service', false], ['Dinner', false], ['Lunch service', true]])
  assert.equal(pw.cells.find(c => c.part_id === lunch.id).amount_pence, 30000)
  // Its existing figure may still change; a new channel on the archived part may not.
  const kept = await ok(owner.put(weekUrl(W, pweek), {
    last_save_id: pw.last_save.id,
    cells: cellsOf(pw).map(c => (c.part_id === lunch.id ? { ...c, amount_pence: 31000 } : c)),
  }))
  assert.equal(kept.cells.find(c => c.part_id === lunch.id).amount_pence, 31000)
  assert.equal((await owner.put(weekUrl(W, pweek), {
    last_save_id: kept.last_save.id, cells: [...cellsOf(kept), { span: 'part', day: addDays(pweek, 1), part_id: lunch.id, channel: 'till', amount_pence: 1 }],
  })).status, 404)
  // Dinner has figures: deleting it archives it.
  const gone = await ok(admin.put(`${base(W)}/parts`, { parts: [changed.parts[0]] }))
  assert.deepEqual(gone.archived, ['Dinner'])
  assert.deepEqual(gone.parts.map(p => p.name), ['Lunch service'])
  // Overlaps, half hours, a part of another venue's, nobody else's parts.
  for (const parts of [
    [{ name: 'A', starts_at: '11:00', ends_at: '15:00' }, { name: 'B', starts_at: '14:30', ends_at: '18:00' }],
    [{ name: 'A', starts_at: '11:15', ends_at: '15:00' }],
    [{ name: 'A', starts_at: '22:00', ends_at: '02:00' }, { name: 'B', starts_at: '01:00', ends_at: '05:00' }],
  ]) assert.equal((await admin.put(`${base(W)}/parts`, { parts })).status, 400, JSON.stringify(parts))
  assert.equal((await admin.put(`${base(W)}/parts`, { parts: [{ id: randomUUID(), name: 'X', starts_at: '10:00', ends_at: '11:00' }] })).status, 404)
})

test('a custom role that sees online orders only: keeps the other channels, refused a hidden one and a total', async () => {
  await ok(admin.put(`${base(V)}/settings`, { level: 'day', delivery_from_recon: true }))
  const w = await ok(owner.get(weekUrl(V, later)))
  assert.deepEqual(w.venue_channels, ['till', 'online', 'delivery'])
  const d1 = addDays(later, 1), d2 = addDays(later, 2)
  const saved = await ok(owner.put(weekUrl(V, later), {
    last_save_id: w.last_save?.id ?? null,
    cells: [
      { span: 'day', day: d1, channel: 'till', amount_pence: 60000 },
      { span: 'day', day: d1, channel: 'online', amount_pence: 20000 },
      { span: 'day', day: d1, channel: 'delivery', amount_pence: 10000 },
      { span: 'day', day: d2, channel: 'all', amount_pence: 99000 },
    ],
  }))
  const online = await personWith('fwonline', { forecast: 'use', web_orders: 'view', pos_reports: 'none', cash_recon: 'none' })
  const mine = await ok(online.get(weekUrl(V, later)))
  assert.equal(mine.sees_every, false)
  assert.deepEqual(mine.channels.map(c => c.key), ['online'])
  assert.deepEqual(cellsOf(mine).map(c => [c.day, c.channel, c.amount_pence]), [[d1, 'online', 20000]])
  assert.deepEqual(mine.totals_kept, [`day|${d2}|`])
  assert.equal(mine.hidden_kept, 2)
  // Its save changes online; the till and delivery figures and the total stay.
  const after = await ok(online.put(weekUrl(V, later), {
    last_save_id: mine.last_save.id, cells: [{ span: 'day', day: d1, channel: 'online', amount_pence: 25000 }],
  }))
  assert.deepEqual(cellsOf(after).map(c => c.amount_pence), [25000])
  const all = await sql`SELECT day::text AS day, channel, amount_pence FROM sales_forecasts WHERE venue_id = ${V} AND day IN (${d1}, ${d2}) ORDER BY day, channel`
  assert.deepEqual(all.map(r => [r.day, r.channel, r.amount_pence]), [[d1, 'delivery', 10000], [d1, 'online', 25000], [d1, 'till', 60000], [d2, 'all', 99000]])
  // A hidden channel, named; a total; a channel figure where the total can't be seen.
  const hidden = await online.put(weekUrl(V, later), { last_save_id: after.last_save.id, cells: [{ span: 'day', day: d1, channel: 'till', amount_pence: 1 }] })
  assert.equal(hidden.status, 400)
  assert.match(hidden.json.error, /Till/)
  const total = await online.put(weekUrl(V, later), { last_save_id: after.last_save.id, cells: [{ span: 'day', day: d1, channel: 'all', amount_pence: 1 }] })
  assert.equal(total.status, 400)
  const under = await online.put(weekUrl(V, later), {
    last_save_id: after.last_save.id,
    cells: [{ span: 'day', day: d1, channel: 'online', amount_pence: 25000 }, { span: 'day', day: d2, channel: 'online', amount_pence: 5000 }],
  })
  assert.equal(under.status, 409)
  assert.equal(under.json.code, 'total')
  // Its empty save takes out only its own figure.
  await ok(online.put(weekUrl(V, later), { last_save_id: after.last_save.id, cells: [] }))
  const left = await sql`SELECT channel FROM sales_forecasts WHERE venue_id = ${V} AND day IN (${d1}, ${d2}) ORDER BY day, channel`
  assert.deepEqual(left.map(r => r.channel), ['delivery', 'till', 'all'])
  assert.ok(saved.last_save.id)
})

test('who may: View reads, Use saves, Manage sets up; no visible channel refused; another group refused', async () => {
  // The Viewer has no Forecast.
  assert.equal((await viewer.get(weekUrl(V, later))).status, 403)
  // View: reads, saves nothing.
  const view = await personWith('fwview', { forecast: 'view', pos_reports: 'view' })
  const read = await ok(view.get(weekUrl(V, later)))
  assert.equal(read.sees_every, false)
  assert.equal((await view.put(weekUrl(V, later), { last_save_id: read.last_save?.id ?? null, cells: [] })).status, 403)
  await ok(view.get(`${base(V)}/settings`))
  assert.equal((await view.put(`${base(V)}/settings`, { pepper_notes: false })).status, 403)
  // Use (the Operator): saves the week, not the settings or parts.
  const op = await ok(operator.get(weekUrl(V, later)))
  await ok(operator.put(weekUrl(V, later), { last_save_id: op.last_save?.id ?? null, cells: cellsOf(op) }))
  assert.equal((await operator.put(`${base(V)}/settings`, { level: 'week' })).status, 403)
  assert.equal((await operator.put(`${base(V)}/parts`, { parts: [] })).status, 403)
  assert.equal((await operator.post(`${base(V)}/copy-settings`, {})).status, 403)
  // Manage (the Admin): settings saved, with who.
  const s = await ok(admin.put(`${base(V)}/settings`, { pepper_notes: false }))
  assert.equal(s.settings.pepper_notes, false)
  assert.equal(s.settings.delivery_from_recon, true)
  assert.ok(s.settings.updated_by_name)
  const got = await ok(admin.get(`${base(V)}/settings`))
  assert.deepEqual(got.delivery_sources, [])
  // Forecast Manage with no sales channel: refused, each route.
  const blind = await personWith('fwblind', { forecast: 'manage', pos_reports: 'none', web_orders: 'none', cash_recon: 'none' })
  for (const res of [await blind.get(weekUrl(V, later)), await blind.get(`${base(V)}/settings`), await blind.put(`${base(V)}/parts`, { parts: [] })]) {
    assert.equal(res.status, 403)
    assert.equal(res.json.code, 'sales')
    assert.match(res.json.error, /needs view of Till reports, Online orders or Cash Recon/)
  }
  // Another group's venue, either way; a week that isn't a Monday.
  assert.equal((await owner.get(weekUrl(bVenue, later))).status, 404)
  assert.equal((await bOwner.get(weekUrl(V, later))).status, 404)
  assert.equal((await bOwner.put(weekUrl(V, later), { last_save_id: null, cells: [] })).status, 404)
  assert.equal((await owner.get(weekUrl(V, addDays(later, 1)))).status, 400)
  assert.equal((await owner.post(`${base(V)}/copy-settings`, { venue_ids: [bVenue] })).status, 404)
})

test('Use for every venue: settings and parts copied, parts with figures archived there', async () => {
  await ok(admin.put(`${base(V)}/settings`, { level: 'part', delivery_from_recon: false, pepper_notes: true }))
  await ok(admin.put(`${base(V)}/parts`, { parts: [{ name: 'Breakfast', starts_at: '07:00', ends_at: '11:00' }, { name: 'Lunch', starts_at: '11:00', ends_at: '15:00' }] }))
  const out = await ok(admin.post(`${base(V)}/copy-settings`, { venue_ids: [W] }))
  assert.deepEqual(out.venues, [W])
  const w = await ok(admin.get(`${base(W)}/settings`))
  assert.equal(w.settings.level, 'part')
  assert.equal(w.settings.delivery_from_recon, false)
  assert.deepEqual(w.parts.map(p => [p.name, p.starts_at, p.ends_at]), [['Breakfast', '07:00', '11:00'], ['Lunch', '11:00', '15:00']])
  // W's Lunch service had figures: archived, not lost.
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM forecast_day_parts WHERE venue_id = ${W} AND archived_at IS NOT NULL`
  assert.ok(n >= 2)

  // Copied again after another setting changed: W's parts of the same name
  // and times are the same parts, figures and all; nothing archived or added.
  const week = addDays(later, 21)
  const before = await ok(owner.get(weekUrl(W, week)))
  assert.equal(before.level, 'part')
  const [breakfast, lunch] = before.parts
  await ok(owner.put(weekUrl(W, week), { last_save_id: null, cells: [{ span: 'part', day: week, part_id: lunch.id, channel: 'all', amount_pence: 42000 }] }))
  await ok(admin.put(`${base(V)}/settings`, { pepper_notes: false }))
  await ok(admin.post(`${base(V)}/copy-settings`, { venue_ids: [W] }))
  const again = await ok(owner.get(weekUrl(W, week)))
  assert.deepEqual(again.parts.map(p => [p.id, p.name, p.archived]), [[breakfast.id, 'Breakfast', false], [lunch.id, 'Lunch', false]])
  assert.deepEqual(cellsOf(again), [{ span: 'part', day: week, part_id: lunch.id, channel: 'all', amount_pence: 42000 }])
  const [{ m }] = await sql`SELECT count(*)::int AS m FROM forecast_day_parts WHERE venue_id = ${W} AND archived_at IS NOT NULL`
  assert.equal(m, n)
  assert.equal((await ok(admin.get(`${base(W)}/settings`))).settings.pepper_notes, false)
})

test('the window in the week\'s answer: this week and next overnight, a later week from a date, a past week; an inactive venue; the bookings pace', async () => {
  const proposal = async (venueId, week) => (await ok(owner.get(weekUrl(venueId, week)))).proposal
  // This week and next: the nightly run makes them.
  assert.deepEqual(nightlyWeeks(today), [thisWeek, nextWeek])
  for (const w of [thisWeek, nextWeek]) {
    const p = await proposal(V, w)
    assert.equal(p.nightly, true, w)
    assert.equal(p.can_propose, true)
    assert.equal(p.past, false)
    assert.equal(p.weeks_ahead, PROPOSE_WEEKS_AHEAD)
  }
  // In two weeks: Make takes it; the nightly run first makes it the Monday before.
  const two = await proposal(V, later)
  assert.equal(two.nightly, false)
  assert.equal(two.can_propose, true)
  assert.equal(two.nightly_from, addDays(later, -7))
  // The window's last week, and the one after it: Make takes it from 8 weeks before.
  const edge = await proposal(V, addDays(thisWeek, 7 * PROPOSE_WEEKS_AHEAD))
  assert.equal(edge.can_propose, true)
  assert.equal(edge.offered_from, thisWeek)
  const far = addDays(thisWeek, 63)
  const f = await proposal(V, far)
  assert.equal(f.can_propose, false)
  assert.equal(f.nightly, false)
  assert.equal(f.past, false)
  assert.equal(f.offered_from, addDays(far, -56))
  assert.equal(proposeWindow(f.offered_from).last, far, 'from that day the window reaches the week')
  assert.equal(f.nightly_from, addDays(far, -7))
  // Last week: past.
  const gone = await proposal(V, addDays(thisWeek, -7))
  assert.equal(gone.past, true)
  assert.equal(gone.nightly, false)
  assert.equal(gone.can_propose, false)
  // An inactive venue: no nightly run, so no date it makes a week from.
  await sql`UPDATE venues SET is_active = false WHERE id = ${W}`
  try {
    const off = await proposal(W, thisWeek)
    assert.equal(off.nightly, false)
    assert.equal(off.nightly_from, null)
    assert.equal(off.can_propose, true, 'Make still takes it')
  } finally {
    await sql`UPDATE venues SET is_active = true WHERE id = ${W}`
  }

  // The bookings pace: scaled where the run compared covers, false where too
  // few are usually booked; with or without Bookings View, cover counts only with it.
  const week = addDays(thisWeek, 35)
  const days = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(i => {
    const d = addDays(week, i)
    const bookings = i === 0 ? { pct: 18, factor: 1.18, scaled: true, booked: 59, usual: 50, words: 'Bookings: 18% more covers booked than usual by now' }
      : i === 1 ? { pct: null, factor: 1, scaled: false, booked: 1, usual: 2, words: 'Bookings: too few covers are usually booked by this point to compare' }
        : null
    return [d, { figure: 10000, before_bias: 10000, quality: 'full', closed: false, channels: { till: 10000 }, steps: [{ key: 'base', label: 'Usual', words: 'Fw', pence: 10000 }], ...(bookings ? { bookings } : {}) }]
  }))
  await sql`
    INSERT INTO sales_forecast_proposals (tenant_id, venue_id, week_start, made_at, made_by_name, quality, inputs, days)
    VALUES (${ids.a}, ${V}, ${week}, now(), 'Fw', 'full', ${sql.json({ screened: [] })}, ${sql.json(days)})`
  try {
    const w = await ok(owner.get(weekUrl(V, week)))
    assert.equal(w.pepper.days[week].bookings.scaled, true)
    assert.equal(w.pepper.days[week].bookings.pct, 18)
    assert.equal(w.pepper.days[week].bookings.booked, 59)
    assert.equal(w.pepper.days[addDays(week, 1)].bookings.scaled, false)
    assert.equal(w.pepper.days[addDays(week, 2)].bookings, null)
    const noBookings = await personWith('fwpace', { forecast: 'view', pos_reports: 'view', web_orders: 'view', cash_recon: 'view', bookings: 'none' })
    const nb = await ok(noBookings.get(weekUrl(V, week)))
    assert.equal(nb.pepper.days[week].bookings.scaled, true)
    assert.equal(nb.pepper.days[week].bookings.pct, 18)
    assert.equal(nb.pepper.days[week].bookings.booked, undefined, 'no cover counts without Bookings View')
  } finally {
    await sql`DELETE FROM sales_forecast_proposals WHERE venue_id = ${V} AND week_start = ${week}`
  }
})
