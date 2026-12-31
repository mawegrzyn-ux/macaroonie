// src/routes/salesForecast.js
//
// The forecast area's routes (docs/FORECAST.md), mounted at /api/forecast by
// src/areas/forecast.js: the sales by channel for the calendar (F1) and the
// Forecast page's (F2). The work is in services/salesForecastSvc.js.
//
//   GET /sales?from=&to=[&venue_id=]
//        Each trading day's sales by channel, from salesByChannel()
//        (services/channelSalesSvc.js), at one venue or every venue, at most
//        MAX_RANGE_DAYS (62) days. Each channel only for the people whose
//        modules already show it (visibleChannels() in shared/channelSales.js:
//        Till reports for the till and kiosks, Online orders for online,
//        Cash Recon or Till reports for GloriaFood and the other till).
//        Someone who may see no channel gets { sees_sales: false, days: {} }
//        with 200, so the calendar shows no error. Answers:
//        { sees_sales, hidden_channels, channels: [{ key, label }], systems,
//          currency (null when the venues' currencies differ), currencies: { [venue_id]: code },
//          today: { [venue_id]: day }, includes_test_sales,
//          days: { [day]: { total_pence, final, so_far?, waiting?: { [channel]: reason },
//                           channels: { [channel]: pence },
//                           venues: { [venue_id]: { total_pence, final, channels, waiting? } } } } }
//        Days after every venue's today are left out, and so are days with
//        no sales that are final everywhere (nothing to show), except, for
//        people with Forecast View (calendarForecasts(), each figure as the
//        person sees it: forecastSum(), pepperDayFigure()):
//          - a day to come with a forecast: to_come: true, forecast_pence
//            (the sum of the venues' shown figures: the manager's where
//            entered, else Pepper's latest), forecast_whose ('yours' |
//            'pepper' | 'mixed'), and the venues with no figure to show
//            ("at least"; each left out when empty): forecast_missing
//            ([venue_id] of active venues with no forecast that day),
//            forecast_hidden (the manager's total of every channel, which
//            the person doesn't all see, and no figure of Pepper's; the
//            venue has yours_hidden) and forecast_week (a Weekly week's day
//            with only the week's figure); in venues[id] forecast_pence and
//            forecast_whose; a venue closed on Pepper's run has closed:
//            true. A day to come with only hidden or week figures is kept
//            with no forecast_pence;
//          - a day up to today: venues[id] yours_pence, yours_hidden (a
//            total typed for every channel, which the person doesn't all
//            see), pepper_pence (Pepper's as it stood
//            when the day started, as the Accuracy tab), closed, left_out
//            ('unusual' | 'possibly_unusual') and, once final and not left
//            out, vs: { yours, pepper } ("9% high", offWords()); a final day
//            with no sales is kept (total_pence 0) when either forecast more;
//          - weeks: { [monday]: { [venue_id]: { yours_pence, yours_hidden,
//            pepper_pence, actual_pence (once all seven days are in the
//            range and up to the venue's today), final, vs?, left_out? } } }
//            for weeks at Weekly.
//        No permission of its own: the channels are the gate. Local info's
//        page calls it only for people who may view one of the three modules.
//
// The Forecast page's (F2; docs/FORECAST.md 8.1). Each needs Forecast View
// (Use or Manage to change, as below) and at least one channel the person may
// see: without one, 403 code 'sales'. :venueId is checked as the caller's
// (requireOwnVenue), part ids as the venue's (the service).
//
//   GET  /venues/:venueId/weeks/:weekStart      the week (readWeek())         View
//   PUT  /venues/:venueId/weeks/:weekStart      the week's figures            Use
//        { last_save_id, cells: [{ span, day, part_id, channel, amount_pence }] }
//        -> the week as GET answers it. 409 code 'stale' (saved since it was
//        loaded), 'started' (a figure of a started day changed), 'total' (a
//        total the caller can't see), 'level' (the week's level is another).
//   GET  /venues/:venueId/settings              settings, parts, delivery sources  View
//   PUT  /venues/:venueId/settings              { level?, delivery_from_recon?, pepper_notes? }  Manage
//   GET  /venues/:venueId/parts                 the parts of the day          View
//   PUT  /venues/:venueId/parts                 { parts: [{ id?, name, starts_at, ends_at }] }, the whole list  Manage
//   POST /venues/:venueId/copy-settings         { venue_ids? } (default every other venue): settings and parts  Manage
//
// Pepper's proposal (F3; docs/FORECAST.md 5 and 8.1):
//   POST /venues/:venueId/weeks/:weekStart/propose   Make Pepper's figures   Use
//        a week from this week to PROPOSE_WEEKS_AHEAD (8) ahead, else 400.
//        Keeps a run (proposeWeek()) and answers { made, reason, week } with
//        the week as GET answers it; made false with the reason when Pepper
//        has too little history (nothing kept).
//   PUT  /venues/:venueId/days/:day/mark        { kind: unusual | ordinary, reason? }  Manage
//   DELETE /venues/:venueId/days/:day/mark      the mark taken off               Manage
//        a day before the venue's trading day now; Pepper's next run reads it.
// The week's GET has Pepper's latest run as the person sees it (pepperView():
// their channels; the steps' pounds only for someone who sees every
// channel; cover counts only with Bookings View; the Local info entries
// Pepper read, each day's inputs.events, only with Local info View). With
// ?pepper_at= (an ISO moment, F4) it has the latest run made by then
// instead: the Accuracy tab's misses open a day with Pepper's run at the
// day's start. Its proposal has the window in dates (nightly, offered_from,
// nightly_from, past, weeks_ahead), so the page words a week Pepper doesn't
// make without working out a date itself (outstanding 235).
//
// Accuracy (F4; docs/FORECAST.md 7):
//   GET  /venues/:venueId/accuracy?weeks=4|8|12 (default 8)              View
//        readAccuracy(): Pepper's record, the manager's and head to head
//        over the weeks up to yesterday, by week, weekday and channel, the
//        days missed most in pounds, the days waiting and the possibly
//        unusual days and marks. The person's channels only (1.10).

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { permissionAtLeast } from '../config/modules.js'
import { requireAuth, requirePermission, permissionLevels } from '../middleware/auth.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { httpError } from '../middleware/error.js'
import { viaPepper } from '../middleware/via.js'
import { salesByChannel, daysBetween } from '../services/channelSalesSvc.js'
import { leaveTrainingOut, leftOutWords } from '../services/training.js'
import {
  readWeek, saveWeek, venueSettings, saveSettings, activeParts, saveParts, copySettings, deliverySources,
  calendarForecasts, proposeWeek, markDay, unmarkDay, readAccuracy, offWords, LEVELS, ACCURACY_WEEKS,
} from '../services/salesForecastSvc.js'
import { aiState } from '../services/forecastNotesSvc.js'
import { mondayOf, addDays } from '../../../shared/reports/period.js'
import { accuracy, accuracyWords } from '../../../shared/salesForecast.js'
import {
  CHANNELS, SALES_MODULES, MAX_RANGE_DAYS, visibleChannels, channelLabel, isFinal,
} from '../../../shared/channelSales.js'

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const SalesQuery = z.object({ from: Day, to: Day, venue_id: z.string().uuid().optional() })
const Time = z.string().regex(/^\d{2}:\d{2}(:00)?$/)
const Cell = z.object({
  span: z.enum(['day', 'part', 'week']),
  day: Day,
  part_id: z.string().uuid().nullable().optional(),
  channel: z.string().min(1).max(20),
  amount_pence: z.number().int().min(0).max(1_000_000_000),
})
const WeekBody = z.object({ last_save_id: z.string().uuid().nullable().optional(), cells: z.array(Cell).max(2000) })
const SettingsBody = z.object({
  level: z.enum(LEVELS).optional(),
  delivery_from_recon: z.boolean().optional(),
  pepper_notes: z.boolean().optional(),
}).refine(b => Object.keys(b).length > 0, 'Nothing to change')
const PartsBody = z.object({
  parts: z.array(z.object({
    id: z.string().uuid().optional().nullable(), name: z.string().max(80), starts_at: Time, ends_at: Time,
  })).max(24),
})
const CopyBody = z.object({ venue_ids: z.array(z.string().uuid()).max(500).optional() })
const MarkBody = z.object({ kind: z.enum(['unusual', 'ordinary']), reason: z.string().trim().max(200).optional().nullable() })
const WeekQuery = z.object({ pepper_at: z.string().datetime({ offset: true }).optional() })
const AccuracyQuery = z.object({
  weeks: z.coerce.number().int().refine(n => ACCURACY_WEEKS.includes(n), `weeks is one of ${ACCURACY_WEEKS.join(', ')}`).default(8),
})

/**
 * The reader's answer as the calendar reads it (see the header). forecasts:
 * calendarForecasts()'s answer ({ [venue_id]: { days, weeks } }), for
 * people with Forecast View, else null; from, to: the range asked (a Weekly
 * week's actual only when all its days are in it).
 */
export function daySalesAnswer({ rows, final, venues }, { channels, forecasts = null, from = null, to = null }) {
  const todays = Object.values(venues).map(v => v.today)
  const lastToday = todays.length ? todays.reduce((a, b) => (a > b ? a : b)) : null
  const currencies = [...new Set(Object.values(venues).map(v => v.currency))]
  const systems = [...new Set(rows.filter(r => r.channel === 'imported' && r.system).map(r => r.system))].sort()
  const days = {}
  const dayOf = day => (days[day] ||= { total_pence: 0, final: true, channels: {}, venues: {} })
  const venueOf = (d, v) => (d.venues[v] ||= { total_pence: 0, final: true, channels: {} })
  for (const r of rows) {
    const d = dayOf(r.day), v = venueOf(d, r.venue_id)
    d.total_pence += r.sales_pence
    d.channels[r.channel] = (d.channels[r.channel] || 0) + r.sales_pence
    v.total_pence += r.sales_pence
    v.channels[r.channel] = (v.channels[r.channel] || 0) + r.sales_pence
  }
  for (const [venueId, byDay] of Object.entries(final)) {
    for (const [day, marks] of Object.entries(byDay)) {
      const waiting = Object.entries(marks).filter(([, m]) => !isFinal(m))
      if (!waiting.length) continue
      if (day > lastToday) continue
      const d = dayOf(day), v = venueOf(d, venueId)
      d.final = false
      v.final = false
      v.waiting = Object.fromEntries(waiting)
      if (day === venues[venueId].today) d.so_far = true
      else {
        d.waiting ||= {}
        for (const [ch, m] of waiting) d.waiting[ch] ||= m
      }
    }
  }
  for (const day of Object.keys(days)) if (day > lastToday) delete days[day]

  // The forecasts (Forecast View): first the days up to each venue's today,
  // the manager's figure and Pepper's at the day's start, with how far each
  // was off once the day is final (offWords(), the Accuracy tab's words). A
  // final day with no sales is kept (as 0) when either forecast more.
  const fc = forecasts || {}
  const put = (v, x) => {
    if (x.yours != null) v.yours_pence = x.yours
    if (x.yours_hidden) v.yours_hidden = true
    if (x.pepper != null) v.pepper_pence = x.pepper
    if (x.closed) v.closed = true
  }
  for (const [venueId, f] of Object.entries(fc)) {
    const today = venues[venueId]?.today
    for (const [day, x] of Object.entries(f.days || {})) {
      if (!today || day > today || (x.yours == null && x.pepper == null && !x.yours_hidden)) continue
      // A venue with nothing on the day (no sales, nothing waiting) joins it
      // only when either forecast more than 0.
      if (!days[day]?.venues?.[venueId] && !((x.yours || 0) > 0 || (x.pepper || 0) > 0)) continue
      const v = venueOf(dayOf(day), venueId)
      put(v, x)
      if (x.left_out) v.left_out = x.left_out
      else if (v.final && (x.yours != null || x.pepper != null)) {
        v.vs = { yours: offWords(x.yours, v.total_pence, { day }), pepper: offWords(x.pepper, v.total_pence, { day }) }
      }
    }
  }
  // A final day with nothing sold and nothing forecast shows nothing.
  for (const [day, d] of Object.entries(days)) {
    if (d.final && !d.total_pence && !Object.values(d.venues).some(v => (v.yours_pence || 0) > 0 || (v.pepper_pence || 0) > 0)) delete days[day]
  }

  // Weekly weeks (the manager's figure is the week's): yours, Pepper's days
  // added up, and the actual once every day of the week is up to today.
  const weeks = {}
  for (const [venueId, f] of Object.entries(fc)) {
    const today = venues[venueId]?.today
    for (const [monday, w] of Object.entries(f.weeks || {})) {
      const weekDays = daysBetween(monday, addDays(monday, 6))
      const e = { yours_pence: w.yours, yours_hidden: !!w.yours_hidden, pepper_pence: w.pepper, actual_pence: null, final: false }
      const leftOut = w.left_out || []
      if (leftOut.length) e.left_out = 'unusual'
      if (from && to && today && weekDays[0] >= from && weekDays[6] <= to && weekDays[6] <= today) {
        const act = d => days[d]?.venues?.[venueId]?.total_pence || 0
        e.actual_pence = weekDays.reduce((a, d) => a + act(d), 0)
        e.final = weekDays.every(d => days[d]?.venues?.[venueId]?.final !== false)
        if (e.final) {
          // Yours: the week against the week, left out with a day of it
          // (accuracy() drops such a week); Pepper's: its seven days, as By week.
          const pepperRows = weekDays.map(d => ({ day: d, span: 'day', forecast: f.days?.[d]?.pepper ?? null, actual: act(d) }))
          e.vs = {
            yours: offWords(w.yours, e.actual_pence, { span: 'week', day: monday, leftOut: leftOut.length > 0 }),
            pepper: accuracyWords(accuracy(pepperRows, { unusual: leftOut })).high_low,
          }
        }
      }
      ;(weeks[monday] ||= {})[venueId] = e
    }
  }

  // Then the days to come: the manager's figure where entered, else
  // Pepper's (forecast_whose). A venue with no figure to show makes the
  // day's figure "at least": forecast_missing (an active venue with none),
  // forecast_hidden (the manager's total of every channel, which this
  // person doesn't all see, and no figure of Pepper's) and forecast_week (a
  // Weekly week's day with only the week's figure: the window's week block).
  // Such a day is kept with no forecast_pence when no venue has a figure,
  // so its window says why.
  for (const [venueId, f] of Object.entries(fc)) {
    const today = venues[venueId]?.today
    for (const [day, x] of Object.entries(f.days || {})) {
      if (!today || day <= today) continue
      const pence = x.whose === 'yours' ? x.yours : x.whose === 'pepper' ? x.pepper : null
      if (pence == null && !x.closed && !x.yours_hidden && !x.week_only) continue
      // A day after every venue's today is a day of its own; a day still to
      // come at one venue only (zones) sits beside that day's sales.
      const d = days[day] ||= { total_pence: 0, final: false, to_come: true, channels: {}, venues: {} }
      if (x.week_only) { (d.forecast_week ||= []).push(venueId); continue }
      const v = d.venues[venueId] ||= { total_pence: 0, final: false, channels: {} }
      put(v, x)
      if (pence == null) {
        if (x.yours_hidden && !x.closed) (d.forecast_hidden ||= []).push(venueId)
        continue
      }
      d.forecast_pence = (d.forecast_pence || 0) + pence
      v.forecast_pence = pence
      v.forecast_whose = x.whose
    }
  }
  for (const [day, d] of Object.entries(days)) {
    if (d.forecast_pence == null && !d.to_come) continue
    if (d.forecast_pence != null) {
      const whose = new Set(Object.values(d.venues).map(v => v.forecast_whose).filter(Boolean))
      d.forecast_whose = whose.size === 1 ? [...whose][0] : 'mixed'
    }
    const missing = Object.entries(fc).filter(([, f]) => f.days?.[day]?.missing).map(([id]) => id)
    if (missing.length) d.forecast_missing = missing
  }

  return {
    sees_sales: true,
    hidden_channels: CHANNELS.filter(c => !channels.includes(c)),
    channels: channels.map(key => ({ key, label: channelLabel(key, systems) })),
    systems,
    currency: currencies.length === 1 ? currencies[0] : null,
    currencies: Object.fromEntries(Object.entries(venues).map(([id, v]) => [id, v.currency])),
    today: Object.fromEntries(Object.entries(venues).map(([id, v]) => [id, v.today])),
    includes_test_sales: rows.some(r => (r.test_pence || 0) > 0),
    days: Object.fromEntries(Object.entries(days).sort(([a], [b]) => (a < b ? -1 : 1))),
    ...(Object.keys(weeks).length ? { weeks } : {}),
  }
}

export default async function salesForecastRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/sales', { preHandler: leaveTrainingOut }, async req => {
    const q = SalesQuery.parse(req.query)
    if (q.from > q.to) throw httpError(400, 'The range ends before it starts')
    if (daysBetween(q.from, q.to).length > MAX_RANGE_DAYS) throw httpError(400, `At most ${MAX_RANGE_DAYS} days at once`)
    const levels = await permissionLevels(req, [...SALES_MODULES, 'forecast'])
    const channels = visibleChannels(levels, lv => permissionAtLeast(lv, 'view'))
    return withTenant(req.tenantId, async tx => {
      if (q.venue_id) {
        const [own] = await tx`SELECT id FROM venues WHERE id = ${q.venue_id} AND tenant_id = ${req.tenantId}`
        if (!own) throw httpError(404, 'Venue not found')
      }
      if (!channels.length) return { sees_sales: false, hidden_channels: CHANNELS, days: {} }
      const read = await salesByChannel(tx, req.tenantId, {
        venueIds: q.venue_id ? [q.venue_id] : null, from: q.from, to: q.to, channels, test: true,
      })
      const forecasts = permissionAtLeast(levels.forecast, 'view')
        ? await calendarForecasts(tx, req.tenantId, read.venues, q.from, q.to, { channels })
        : null
      return { ...daySalesAnswer(read, { channels, forecasts, from: q.from, to: q.to }), training_note: leftOutWords(req.trainingLeftOut) }
    })
  })

  // ── The Forecast page (F2) ──────────────────────────────────
  const own = requireOwnVenue('venueId')
  const page = level => [requirePermission('forecast', level), own, mustSeeSales]

  const weekFor = (req, weekStart, pepperAt = null) => weekAnswer(req, weekStart, pepperAt)

  app.get('/venues/:venueId/weeks/:weekStart', { preHandler: page('view') }, async req => {
    const weekStart = mondayParam(req.params.weekStart)
    const q = WeekQuery.parse(req.query || {})
    return weekFor(req, weekStart, q.pepper_at || null)
  })

  // ── Accuracy (F4) ───────────────────────────────────────────
  app.get('/venues/:venueId/accuracy', { preHandler: page('view') }, async req => {
    const q = AccuracyQuery.parse(req.query || {})
    return withTenant(req.tenantId, tx =>
      readAccuracy(tx, req.tenantId, req.params.venueId, { weeks: q.weeks, channels: req.salesChannels }))
  })

  app.put('/venues/:venueId/weeks/:weekStart', { preHandler: page('use') }, async req => {
    const weekStart = mondayParam(req.params.weekStart)
    const body = WeekBody.parse(req.body)
    const byName = await personName(req)
    // A save Pepper's set_sales_forecast makes is logged as Pepper's (F5).
    await withTenant(req.tenantId, tx => saveWeek(tx, req.tenantId, req.params.venueId, weekStart, body, { channels: req.salesChannels, byName, via: viaPepper(req) || 'page' }))
    return weekFor(req, weekStart)
  })

  // ── Pepper's proposal (F3) ──────────────────────────────────
  app.post('/venues/:venueId/weeks/:weekStart/propose', { preHandler: page('use') }, async req => {
    const weekStart = mondayParam(req.params.weekStart)
    const byName = await personName(req)
    const made = await withTenant(req.tenantId, tx =>
      proposeWeek(tx, req.tenantId, { venue: req.params.venueId, weekStart, byName, ahead: true }))
    return { made: !!made.run, reason: made.reason, week: await weekFor(req, weekStart) }
  })

  app.put('/venues/:venueId/days/:day/mark', { preHandler: page('manage') }, async req => {
    const day = dayParam(req.params.day)
    const body = MarkBody.parse(req.body)
    const byName = await personName(req)
    const mark = await withTenant(req.tenantId, tx =>
      markDay(tx, req.tenantId, req.params.venueId, day, { kind: body.kind, reason: body.reason || null, byName }))
    return { mark }
  })

  app.delete('/venues/:venueId/days/:day/mark', { preHandler: page('manage') }, async req => {
    const day = dayParam(req.params.day)
    const removed = await withTenant(req.tenantId, tx => unmarkDay(tx, req.tenantId, req.params.venueId, day))
    return { removed }
  })

  app.get('/venues/:venueId/settings', { preHandler: page('view') }, async req => {
    const venueId = req.params.venueId
    return withTenant(req.tenantId, async tx => ({
      settings: await venueSettings(tx, req.tenantId, venueId),
      parts: await activeParts(tx, req.tenantId, venueId),
      delivery_sources: await deliverySources(tx, req.tenantId, venueId),
    }))
  })

  app.put('/venues/:venueId/settings', { preHandler: page('manage') }, async req => {
    const body = SettingsBody.parse(req.body)
    const byName = await personName(req)
    const venueId = req.params.venueId
    return withTenant(req.tenantId, async tx => ({
      settings: await saveSettings(tx, req.tenantId, venueId, body, byName),
      parts: await activeParts(tx, req.tenantId, venueId),
    }))
  })

  app.get('/venues/:venueId/parts', { preHandler: page('view') }, async req =>
    ({ parts: await withTenant(req.tenantId, tx => activeParts(tx, req.tenantId, req.params.venueId)) }))

  app.put('/venues/:venueId/parts', { preHandler: page('manage') }, async req => {
    const body = PartsBody.parse(req.body)
    return withTenant(req.tenantId, tx => saveParts(tx, req.tenantId, req.params.venueId, body.parts))
  })

  app.post('/venues/:venueId/copy-settings', { preHandler: page('manage') }, async req => {
    const body = CopyBody.parse(req.body ?? {})
    const byName = await personName(req)
    const done = await withTenant(req.tenantId, async tx => {
      const venues = await tx`SELECT id FROM venues WHERE tenant_id = ${req.tenantId} ORDER BY name`
      const ids = new Set(venues.map(v => v.id))
      const to = body.venue_ids ?? venues.map(v => v.id)
      if (to.some(id => !ids.has(id))) throw httpError(404, 'Venue not found')
      return copySettings(tx, req.tenantId, req.params.venueId, to, byName)
    })
    return { venues: done }
  })
}

/**
 * The week as the page reads it (readWeek()), with whether Pepper is on for
 * the group (ai, F5: the notes card says so in a line when it is not).
 */
export async function weekAnswer(req, weekStart, pepperAt = null) {
  const week = await withTenant(req.tenantId, tx =>
    readWeek(tx, req.tenantId, req.params.venueId, weekStart, {
      channels: req.salesChannels, seesBookings: req.seesBookings, seesLocalInfo: req.seesLocalInfo, pepperAt,
    }))
  return { ...week, ai: await aiState(req.tenantId) }
}

/** A day from the URL: 400 unless it is a date. */
function dayParam(value) {
  if (!Day.safeParse(value).success || Number.isNaN(new Date(value + 'T00:00:00Z').getTime())) throw httpError(400, 'Not a date')
  return value
}

/** A week's Monday from the URL: 400 unless it is a date and a Monday. */
export function mondayParam(value) {
  if (!Day.safeParse(value).success || Number.isNaN(new Date(value + 'T00:00:00Z').getTime())) throw httpError(400, 'A week starts on a date')
  if (mondayOf(value) !== value) throw httpError(400, 'A week starts on a Monday')
  return value
}

/**
 * The Forecast page's routes show sales, so they need a channel the person
 * may see as well as Forecast (decision D5): 403 code 'sales' with none. The
 * channels are kept on the request for the route.
 */
export async function mustSeeSales(req) {
  const levels = await permissionLevels(req, [...SALES_MODULES, 'bookings', 'local_info'])
  req.salesChannels = visibleChannels(levels, lv => permissionAtLeast(lv, 'view'))
  // Cover counts in Pepper's bookings step only with Bookings View (D5).
  req.seesBookings = permissionAtLeast(levels.bookings, 'view')
  // The Local info entries Pepper read only with Local info View, as the
  // calendar and the page's day heads (outstanding 219).
  req.seesLocalInfo = permissionAtLeast(levels.local_info, 'view')
  if (!req.salesChannels.length) {
    throw httpError(403, 'The forecast shows sales: it needs view of Till reports, Online orders or Cash-up as well as Forecast', { code: 'sales' })
  }
}

/** Who did it, kept as a name: the person switched in on a shared device, else the signed-in person. */
export async function personName(req) {
  if (req.acting) return req.acting.name
  const [u] = await withTenant(req.tenantId, tx => tx`
    SELECT full_name, email FROM users WHERE tenant_id = ${req.tenantId} AND auth0_user_id = ${req.user.sub} LIMIT 1`)
  return (u?.full_name || '').trim() || u?.email || req.user.email || null
}
