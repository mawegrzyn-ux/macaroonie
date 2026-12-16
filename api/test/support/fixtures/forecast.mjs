// Forecast (docs/FORECAST.md): the calendar's sales by channel (step F1),
// GET /api/forecast/sales, which reads the till's, online ordering's,
// GloriaFood's and the other till's rows (made by their areas' fixtures).
// Its venue comes in the query, which the sweep's reads (routes with an id
// in the address) don't reach, so the read is kept with the writes: the sweep
// sends it again as the other tenant, who must be refused.
//
// The Forecast page (step F2, migration 351): the venue's settings (Per part
// of the day, which gives it the starting parts, and Delivery apps on), its
// parts saved as a list (renamed, one added), copied to the second venue, and
// a manager's week three weeks ahead (never started, whatever the clock):
// figures by part for the till, online and as totals, saved twice so the
// second save carries the first's id (forecast_venue_settings,
// forecast_day_parts, sales_forecasts, sales_forecast_saves). Part ids travel
// in bodies, never in an address, so the area has no id kinds.
//
// Pepper's proposal (step F3, migration 353): a week of till test sales
// before today (made on the Test data page's route, then cleared as the till
// fixture does, so no other test counts them), Make Pepper's figures for this
// week (a rough run: sales_forecast_proposals), and a past day marked
// unusual and another confirmed ordinary (forecast_day_marks). :day in the
// mark's address is a date, which the sweep fills as one.
//
// Accuracy (step F4, no table of its own): the venue's record over four
// weeks and the week opened at a day's start (?pepper_at), read while the
// run and the marks are there. :venueId is in the address, so the sweep
// asks it again as the other tenant.
//
// Pepper's words (step F5, migration 354): Pepper's notes on the week three
// weeks ahead and a review of the manager's figures (sales_forecast_notes).
// Both come only from the model, which the fixtures never call, so they are
// written straight to the table, as the pepper fixture writes its chats, and
// the week is read again with them on it. Pepper's notes and review routes
// sit under /api/ai/forecast with :venueId in the address, so the sweep sends
// them as the other tenant, who must be refused before any model call.
import { sql } from '../app.mjs'
import { MONDAY } from './parts.mjs'
import { mondayOf, addDays } from '../../../../shared/reports/period.js'

export const order = 230

export async function fill(ctx) {
  const { V, ids, step, get, put, post, writes, tenantId } = ctx
  const url = `/api/forecast/sales?from=${MONDAY}&to=2026-10-25&venue_id=${V}`
  const got = await step('sales by channel', () => get(url))
  if (got) writes.push({ method: 'GET', url, body: undefined })

  const base = `/api/forecast/venues/${V}`
  const set = await step('forecast settings', () => put(`${base}/settings`, { level: 'part', delivery_from_recon: true }))
  if (!set) return
  const [lunch, dinner] = set.parts || []
  const parts = await step('forecast parts', () => put(`${base}/parts`, {
    parts: [
      { id: lunch?.id, name: 'Lunch service', starts_at: '11:00', ends_at: '16:00' },
      { id: dinner?.id, name: 'Dinner', starts_at: '16:00', ends_at: '23:00' },
      { name: 'Late', starts_at: '23:00', ends_at: '02:00' },
    ],
  }))
  if (ids.venue2) await step('forecast copy settings', () => post(`${base}/copy-settings`, { venue_ids: [ids.venue2] }))

  // A week three weeks ahead: no day of it has started.
  const today = new Date().toISOString().slice(0, 10)
  const week = mondayOf(addDays(today, 21))
  const first = await step('forecast week', () => put(`${base}/weeks/${week}`, {
    last_save_id: null,
    cells: (parts?.parts || []).flatMap((p, i) => [
      { span: 'part', day: week, part_id: p.id, channel: 'till', amount_pence: 40000 + i * 10000 },
      { span: 'part', day: addDays(week, 1), part_id: p.id, channel: 'all', amount_pence: 60000 },
    ]).concat([{ span: 'part', day: week, part_id: null, channel: 'online', amount_pence: 5000 }]),
  }))
  if (first) {
    await step('forecast week again', () => put(`${base}/weeks/${week}`, {
      last_save_id: first.last_save?.id ?? null,
      cells: first.cells.map(c => ({ span: c.span, day: c.day, part_id: c.part_id, channel: c.channel, amount_pence: c.amount_pence + 100 })),
    }))
    await step('forecast pepper notes', () => sql`
      INSERT INTO sales_forecast_notes (tenant_id, venue_id, week_start, kind, made_by_name, body, left_out)
      VALUES (${tenantId}, ${V}, ${week}, 'week', null,
              ${sql.json({ summary: 'Fixture: a steady week.', days: [{ day: week, note: 'Fixture: as usual.' }], flags: [], adjustments: [], learning: null, seen: 'every' })},
              ${sql.json([{ day: week, channel: 'all', pct: 30, reason: 'Fixture: too big', because: 'data', why: 'more than 20% either way' }])}),
             (${tenantId}, ${V}, ${week}, 'review', 'Fixture person',
              ${sql.json({ overall: 'Fixture: fair.', span: 'day', days: [], figures: {}, seen: 'every' })}, '[]')`)
    await step('forecast week read', () => get(`${base}/weeks/${week}`))
  }

  // Pepper's proposal (F3): seven days of sales give a rough run.
  const pastDay = n => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
  const range = { date_from: pastDay(9), date_to: pastDay(3) }
  const made = await step('forecast till sales', () => post(`/api/venues/${V}/test-data/till/generate`, { ...range, per_day: 4, skip_closed: false, seed: 'fc' }))
  await step('forecast propose', () => post(`${base}/weeks/${mondayOf(today)}/propose`, {}))
  await step('forecast mark unusual', () => put(`${base}/days/${pastDay(5)}/mark`, { kind: 'unusual', reason: 'Fixture: a private hire' }))
  await step('forecast mark ordinary', () => put(`${base}/days/${pastDay(6)}/mark`, { kind: 'ordinary' }))
  await step('forecast accuracy', () => get(`${base}/accuracy?weeks=4`))
  await step('forecast week at a day start', () => get(`${base}/weeks/${mondayOf(today)}?pepper_at=${encodeURIComponent(new Date().toISOString())}`))
  if (made) await step('forecast till sales cleared', () => post(`/api/venues/${V}/test-data/till/clear`, { ...range, confirm: true }))
}
