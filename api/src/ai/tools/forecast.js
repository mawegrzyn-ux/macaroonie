// src/ai/tools/forecast.js
//
// The sales forecast for Pepper (step F5; docs/FORECAST.md 8.3). Reads and
// the write go through the forecast routes with callApi(), as the person, so
// the routes' checks hold: every figure is the sum of the channels the person
// may see (decision D5), and a write changes only their channels.
//
//   sales_by_channel    a venue's (or every venue's) sales by channel by day
//                       or week, at most 62 days                 own modules: Till reports,
//                                                                Cash Recon or Online orders, View
//   sales_forecast      a venue's week: Pepper's figures with their steps and
//                       judgement, the manager's, last year, actual, the
//                       comparison (compareForecasts()), notes and review   Forecast View
//   forecast_accuracy   how close Pepper and the manager have been   Forecast View
//   set_sales_forecast  the manager's figures for a week (or Pepper's taken
//                       as theirs): confirm, reversible, Undo           Forecast Use
//
// "Propose a forecast" is sales_forecast then set_sales_forecast with take
// 'pepper'. Analysing the manager's forecast is the chat model reading
// sales_forecast (its talk_about days and why), as Local info's analysis
// works: no separate analysis tool. There is no tool to make Pepper's figures
// or notes: the nightly job and the Forecast page do that.

import { z } from 'zod'
import { ToolError, callApi, requireStaffPermission } from '../context.js'
import { audited, venueFor, VenueText, tenantVenueList, mondayOf, addDays, shortDate, pence, plural, pickByName } from './util.js'
import { forecastSum, REST_PART } from '../../../../shared/channelSales.js'
import { compareForecasts } from '../../../../shared/salesForecast.js'
import { AS_PEPPER } from '../../middleware/via.js'
import { withTenant } from '../../config/db.js'
import { venueDay } from '../../services/stockSvc.js'
import { windowWords } from '../../services/salesForecastSvc.js'

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('YYYY-MM-DD')
const WeekText = z.string().trim().max(20).optional()
  .describe("'this' (the default), 'next', or any date in the week (YYYY-MM-DD)")
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const Amount = z.number().min(0).max(10_000_000)
const ACCURACY_WEEKS = [4, 8, 12]

export const order = 105
export const sections = {
  forecast: { label: 'Sales forecast: sales by channel, Pepper\'s figures, the manager\'s, and how accurate each has been', modules: ['forecast'] },
}
export const promptLines = [
  'Sales and the forecast: sales_by_channel (a venue\'s or every venue\'s sales by day or week, by channel: till, kiosks, ' +
    'online, delivery apps), sales_forecast (a venue\'s week: Pepper\'s figures with their steps, the manager\'s, last ' +
    'year, actual, where they differ, Pepper\'s notes), forecast_accuracy (how close Pepper and the manager have been), ' +
    'set_sales_forecast (the manager\'s figures for a week, or Pepper\'s taken as theirs).',
]
export const promptNotes = [
  'Sales forecast: to propose a forecast, read sales_forecast, then set_sales_forecast with take "pepper" (or the figures ' +
    'agreed). To look at a manager\'s forecast, read sales_forecast: talk_about lists the days that differ from Pepper\'s ' +
    'by 10% and £50 or repeat their own habit, with why; say what supports or contradicts each figure (last year, bookings, ' +
    'the weather, local events) and that the manager may know things the data doesn\'t (a private hire, a promotion). ' +
    'Pepper\'s figures and weekly notes are made by the nightly job and the Forecast page (/forecast), never by a tool. ' +
    'Every figure is the sum of the channels the person may see.',
]

/**
 * The Monday of the week asked, at a venue: this week, next week or the week
 * of a date. This week is the trading day's, as on the page: a Monday before
 * the day starts (04:00) is still last week's.
 */
async function weekOf(ctx, venue, text) {
  const today = await withTenant(ctx.tenantId, tx => venueDay(tx, ctx.tenantId, venue.id))
  const t = String(text || 'this').trim().toLowerCase()
  if (t === 'this' || t === 'this week') return mondayOf(today)
  if (t === 'next' || t === 'next week') return addDays(mondayOf(today), 7)
  if (/^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(new Date(t + 'T12:00:00Z').getTime())) return mondayOf(t)
  throw new ToolError('Which week? Say this week, next week, or a date in the week.', 422)
}

const weekWords = monday => shortDate(monday) + ' to ' + shortDate(addDays(monday, 6))
const days7 = monday => Array.from({ length: 7 }, (_, i) => addDays(monday, i))
const pctWords = x => (x == null ? null : (x > 0 ? '+' : '') + Math.round(x * 100) + '%')
const vsWords = (v, cur) => (v ? (v.pence >= 0 ? '+' : '-') + pence(Math.abs(v.pence), cur) + (v.pct != null ? ' (' + pctWords(v.pct) + ')' : '') : null)

/** The manager's figure of each day as this person sees them (the week's cells are theirs already). */
function yoursOf(week, d, span = 'day') {
  const cells = week.cells.filter(c => (span === 'week' ? c.span === 'week' : c.span !== 'week') && c.day === d)
  return forecastSum(cells, { visible: week.channels.map(c => c.key), seesEvery: week.sees_every })
}

const weekUrl = (venue, monday) => `/api/forecast/venues/${venue.id}/weeks/${monday}`

/**
 * A day's (or a venue's day's) sales in words, by the page's rule (design
 * 1.6): a past day not in yet with nothing counted is "waiting", never a 0;
 * with something counted, "(not all in)"; today "so far".
 */
function salesText(d, cur, isToday = !!d?.so_far) {
  if (!d.final && !isToday && !d.total_pence) return 'waiting: nothing counted yet'
  return pence(d.total_pence, cur) + (isToday ? ' so far' : d.final ? '' : ' (not all in)')
}

// Whose a day to come's forecast is (the route's forecast_whose).
const FROM = { yours: 'the manager', pepper: 'Pepper', mixed: 'the manager and Pepper' }
// A day to come with no figure to show at a venue that has a forecast
// (the route's forecast_hidden and forecast_week): never "none".
const HIDDEN_DAY = 'the manager\'s is a total of every channel, which this person may not see, and Pepper has none for the day'
const WEEK_DAY = 'none for the day: the manager forecast the whole week (week_forecast)'

/**
 * The venues of a day to come with no figure in it (names: { [id]: name }):
 * no_forecast (none at all), forecast_not_seen (a total they may not see)
 * and forecast_by_week (only the week's figure). Each left out when empty.
 */
function notInDay(d, names) {
  const list = ids => ids.map(id => names[id] || id)
  return {
    ...(d.forecast_missing?.length ? { no_forecast: list(d.forecast_missing) } : {}),
    ...(d.forecast_hidden?.length ? { forecast_not_seen: list(d.forecast_hidden) } : {}),
    ...(d.forecast_week?.length ? { forecast_by_week: list(d.forecast_week) } : {}),
  }
}

/**
 * A venue's past day's forecasts in words (the route's yours_pence,
 * pepper_pence, vs and left_out): null when it has none.
 */
function pastForecast(v, cur) {
  if (!v || (v.yours_pence == null && v.pepper_pence == null && !v.yours_hidden)) return null
  return {
    manager: v.yours_pence != null ? pence(v.yours_pence, cur)
      : v.yours_hidden ? 'a total of every channel, which this person may not see' : 'none',
    pepper: v.pepper_pence != null ? pence(v.pepper_pence, cur) + ' (as it stood when the day started)' : 'none',
    ...(v.vs?.yours ? { manager_off: v.vs.yours } : {}),
    ...(v.vs?.pepper ? { pepper_off: v.vs.pepper } : {}),
    ...(v.left_out ? { left_out: v.left_out === 'unusual' ? 'marked unusual' : 'possibly unusual' } : {}),
  }
}

/** A Weekly week's forecasts in words (the route's weeks[monday][venue]). */
function weekForecastText(w, monday, cur) {
  const figures = [
    w.yours_pence != null ? 'the manager ' + pence(w.yours_pence, cur)
      : w.yours_hidden ? 'the manager\'s is a total of every channel, which this person may not see' : null,
    w.pepper_pence != null ? 'Pepper ' + pence(w.pepper_pence, cur) + ' (its days added up)' : null,
  ].filter(Boolean)
  let t = 'Forecast for the whole week ' + weekWords(monday) + ': ' + (figures.join(', ') || 'none')
  if (w.actual_pence != null) {
    const off = [w.vs?.yours && 'the manager ' + w.vs.yours, w.vs?.pepper && 'Pepper ' + w.vs.pepper].filter(Boolean)
    t += '; actual ' + pence(w.actual_pence, cur) + (w.final ? '' : ' (not all in)') + (off.length ? ' (' + off.join(', ') + ')' : '')
  }
  if (w.left_out) t += '; a day of the week is left out of the accuracy, so the manager\'s week has no per cent'
  return t
}

export const tools = [
  {
    name: 'sales_by_channel',
    title: 'Sales by channel',
    activity: 'Looked at the sales',
    modules: ['pos_reports', 'cash_recon', 'web_orders'],
    description:
      'A venue\'s (or every venue\'s) sales by trading day or by week, split by channel (the till, kiosks, online orders, ' +
      'GloriaFood, another till, delivery apps from Cash-up): the figure the Forecast page and the Local info calendar ' +
      'show, gross of VAT, refunds taken off. Each channel only when the person may see it (Till reports, Online orders or ' +
      'Cash-up). Days not in yet say so; today says so far. At most 62 days at once. Days to come carry the forecast for ' +
      'people with Forecast view: the manager\'s figure where one was entered, else Pepper\'s (forecast_from says whose); ' +
      'a venue with none is in no_forecast, one whose figure is a total the person may not see in forecast_not_seen, one ' +
      'forecast for the whole week only in forecast_by_week. ' +
      'With one venue, past days carry the manager\'s and Pepper\'s figures (Pepper\'s as it stood when the day started) ' +
      'and how far each was off.',
    input: z.object({
      venue: VenueText.describe('Venue name or id; leave out for every venue of the group'),
      from: DAY,
      to: DAY,
      by: z.enum(['day', 'week']).optional().describe('day (the default) or week (Monday to Sunday)'),
    }),
    readOnly: true,
    async run(ctx, input) {
      if (input.from > input.to) throw new ToolError('The days end before they start.', 422)
      const venue = input.venue ? await venueFor(ctx, input.venue) : null
      const q = ['from=' + input.from, 'to=' + input.to, ...(venue ? ['venue_id=' + venue.id] : [])]
      const s = await callApi(ctx, 'GET', '/api/forecast/sales?' + q.join('&'))
      if (!s.sees_sales) throw new ToolError('You don\'t have permission to see sales: it needs Till reports, Online orders or Cash-up. Ask an owner or admin.', 403)
      const label = Object.fromEntries(s.channels.map(c => [c.key, c.label]))
      const byCh = (chs, cur) => Object.fromEntries(Object.entries(chs || {}).filter(([, p]) => p).map(([k, p]) => [label[k] || k, pence(p, cur)]))
      const waitWords = w => Object.entries(w).map(([k, why]) => (label[k] || k) + ': ' + why)
      const rows = Object.entries(s.days)
      const byWeek = (input.by || 'day') === 'week'
      const shown = []
      if (!s.currency) {
        // The venues sell in different currencies: each venue's own figures,
        // never a day's or a week's total of pounds and euros added up.
        const names = Object.fromEntries((await tenantVenueList(ctx)).map(v => [v.id, v.name]))
        const curOf = id => s.currencies[id] || 'GBP'
        if (byWeek) {
          const weeks = new Map()
          for (const [day, d] of rows) {
            if (d.to_come) continue
            const w = weeks.get(mondayOf(day)) || new Map()
            for (const [id, v] of Object.entries(d.venues || {})) {
              const x = w.get(id) || { total_pence: 0, channels: {}, final: true }
              x.total_pence += v.total_pence
              for (const [k, p] of Object.entries(v.channels)) x.channels[k] = (x.channels[k] || 0) + p
              if (!v.final) x.final = false
              w.set(id, x)
            }
            weeks.set(mondayOf(day), w)
          }
          for (const [monday, w] of [...weeks].sort(([a], [b]) => (a < b ? -1 : 1))) {
            shown.push({
              week: weekWords(monday),
              venues: [...w].map(([id, x]) => ({ venue: names[id] || id, sales: salesText(x, curOf(id), false), by_channel: byCh(x.channels, curOf(id)) })),
            })
          }
        } else {
          for (const [day, d] of rows) {
            const venues = Object.entries(d.venues || {}).map(([id, v]) => {
              const from = v.forecast_whose ? { forecast_from: FROM[v.forecast_whose] } : {}
              if (d.to_come || (v.forecast_pence != null && !v.total_pence && day > (s.today[id] || day))) {
                const forecast = v.forecast_pence != null ? pence(v.forecast_pence, curOf(id)) : v.yours_hidden && !v.closed ? HIDDEN_DAY : 'none'
                return { venue: names[id] || id, forecast, ...from, ...(v.closed ? { closed: true } : {}) }
              }
              return {
                venue: names[id] || id,
                sales: salesText(v, curOf(id), day === s.today[id]),
                by_channel: byCh(v.channels, curOf(id)),
                ...(v.waiting && day !== s.today[id] ? { waiting: waitWords(v.waiting) } : {}),
                ...(v.forecast_pence != null ? { forecast: pence(v.forecast_pence, curOf(id)), ...from } : {}),
              }
            })
            shown.push({ day: shortDate(day), date: day, venues, ...notInDay(d, names) })
          }
        }
      } else if (byWeek) {
        const cur = s.currency
        const weeks = new Map()
        for (const [day, d] of rows) {
          if (d.to_come) continue
          const w = weeks.get(mondayOf(day)) || { total_pence: 0, channels: {}, final: true }
          w.total_pence += d.total_pence
          for (const [k, p] of Object.entries(d.channels)) w.channels[k] = (w.channels[k] || 0) + p
          if (!d.final) w.final = false
          weeks.set(mondayOf(day), w)
        }
        for (const [monday, w] of [...weeks].sort(([a], [b]) => (a < b ? -1 : 1))) {
          shown.push({ week: weekWords(monday), sales: salesText(w, cur, false), by_channel: byCh(w.channels, cur) })
        }
      } else {
        const cur = s.currency
        // Venue names for the venues with no figure in a day (Every venue).
        const names = !venue && rows.some(([, d]) => d.forecast_missing?.length || d.forecast_hidden?.length || d.forecast_week?.length)
          ? Object.fromEntries((await tenantVenueList(ctx)).map(v => [v.id, v.name])) : {}
        // With one venue, a day with no figure says why: a total they may not
        // see, or the week's figure; else none.
        const noFigure = d => (venue && d.forecast_hidden?.includes(venue.id) ? HIDDEN_DAY
          : venue && d.forecast_week?.includes(venue.id) ? WEEK_DAY : 'none')
        const toCome = d => ({
          forecast: d.forecast_pence != null ? pence(d.forecast_pence, cur) : noFigure(d),
          ...(d.forecast_whose ? { forecast_from: FROM[d.forecast_whose] } : {}),
          ...(venue ? {} : notInDay(d, names)),
          ...(venue && d.venues?.[venue.id]?.closed ? { closed: 'closed on the venue\'s opening times' } : {}),
        })
        const weeksSaid = new Set()
        for (const [day, d] of rows) {
          // A Weekly week's figures, once, on its first day shown (one venue).
          const w = venue ? s.weeks?.[mondayOf(day)]?.[venue.id] : null
          const week = w && !weeksSaid.has(mondayOf(day)) ? { week_forecast: weekForecastText(w, mondayOf(day), cur) } : {}
          if (w) weeksSaid.add(mondayOf(day))
          if (d.to_come) { shown.push({ day: shortDate(day), date: day, ...toCome(d), ...week }); continue }
          const past = venue ? pastForecast(d.venues?.[venue.id], cur) : null
          shown.push({
            day: shortDate(day), date: day, sales: salesText(d, cur), by_channel: byCh(d.channels, cur),
            ...(d.waiting ? { waiting: waitWords(d.waiting) } : {}),
            ...(d.forecast_pence != null ? toCome(d) : past ? { forecast: past } : {}),
            ...week,
          })
        }
      }
      const past = rows.filter(([, d]) => !d.to_come)
      const total = past.reduce((a, [, d]) => a + d.total_pence, 0)
      const allIn = past.every(([, d]) => d.final)
      return {
        ...(venue ? { venue: venue.name } : { venues: 'every venue' }),
        ...(s.training_note ? { without: s.training_note } : {}),
        days: input.from + ' to ' + input.to,
        channels: s.channels.map(c => c.label),
        ...(s.hidden_channels.length ? { not_shown: 'channels this person may not see are left out of every figure' } : {}),
        ...(s.currency
          ? { total: pence(total, s.currency) + (allIn ? '' : ' (not all in yet: some days are waiting or so far)') }
          : { note: 'The venues sell in different currencies: each venue\'s figures in its own, and no total.' }),
        ...(s.includes_test_sales ? { test_sales: 'The till\'s test sales are in these figures.' } : {}),
        [byWeek ? 'weeks' : 'by_day']: shown.length ? shown : 'no sales on those days',
      }
    },
  },

  {
    name: 'sales_forecast',
    title: 'A venue\'s sales forecast for a week',
    activity: 'Looked at the sales forecast',
    description:
      'A venue\'s week on the Forecast page (/forecast): Pepper\'s figure for each day with its steps in words (the usual, ' +
      'bookings, weather, Pepper\'s recent error, Pepper\'s judgement), the manager\'s figure, last year\'s matched day, the ' +
      'actual so far, and the comparison: each day\'s difference from Pepper\'s, last year and the usual, the manager\'s own ' +
      'record for the weekday, and talk_about (the days worth a word, with why). With Pepper\'s weekly notes and the latest ' +
      'review of the manager\'s figures. Use it to propose a forecast or to look at the manager\'s.',
    input: z.object({ venue: VenueText, week: WeekText }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'forecast', 'view')
      const venue = await venueFor(ctx, input.venue)
      const monday = await weekOf(ctx, venue, input.week)
      const w = await callApi(ctx, 'GET', weekUrl(venue, monday))
      const acc = await callApi(ctx, 'GET', `/api/forecast/venues/${venue.id}/accuracy?weeks=8`).catch(() => null)
      const cur = w.venue.currency
      const atWeek = w.level === 'week'
      const p = w.pepper?.days || {}
      const ly = d => w.last_year[d]?.total_pence ?? null
      const sum = f => { const xs = w.days.map(f); return xs.some(v => v == null) ? null : xs.reduce((a, b) => a + b, 0) }
      // Only what can still change (6.1): days that have started are left out,
      // as in the page's review; a weekly figure once the week has started.
      const keys = atWeek ? (w.week_started ? [] : [monday]) : w.days.filter(d => !w.started[d])
      const compared = compareForecasts({
        days: keys,
        manager: Object.fromEntries(keys.map(d => [d, yoursOf(w, d, atWeek ? 'week' : 'day')])),
        pepper: atWeek ? { [monday]: sum(d => p[d]?.figure ?? null) } : Object.fromEntries(keys.map(d => [d, p[d]?.figure ?? null])),
        lastYear: atWeek ? { [monday]: sum(ly) } : Object.fromEntries(keys.map(d => [d, ly(d)])),
        usual: atWeek ? {} : Object.fromEntries(keys.map(d => [d, p[d]?.usual ?? null])),
        habits: Object.fromEntries((acc?.by_weekday || []).map(x => [x.weekday, x.yours?.high_low ?? null])),
        currency: cur, span: atWeek ? 'week' : 'day',
      })
      const cmp = Object.fromEntries(compared.days.map(r => [r.day, r]))
      const notes = w.notes
      return {
        venue: w.venue.name,
        week: weekWords(monday),
        forecast_by: { day: 'day', part: 'part of the day', week: 'the whole week' }[w.level],
        channels: w.channels.map(c => c.label),
        ...(w.sees_every ? {} : { note: 'Every figure is the sum of the channels this person may see.' }),
        pepper_made: w.pepper ? (w.pepper.made_by_name ? 'by ' + w.pepper.made_by_name : 'overnight') + ', ' + w.pepper.made_at + ' (' + w.pepper.quality_words + ')'
          : 'Pepper has no figures for this week yet',
        days: w.days.map(d => {
          const x = p[d]
          const r = cmp[d]
          const act = w.actual[d]
          return {
            day: shortDate(d), date: d,
            ...(w.started[d] ? { started: true } : {}),
            ...(w.closed[d] ? { closed: true } : {}),
            ...(w.holidays[d] ? { holiday: w.holidays[d] } : {}),
            pepper: x ? pence(x.figure, cur) : null,
            ...(x?.steps?.length ? { pepper_steps: x.steps.map(s => s.label + (s.pence != null ? ' ' + (s.pence >= 0 ? '+' : '') + pence(s.pence, cur) : '') + (s.words ? ': ' + s.words : '')) } : {}),
            ...(x?.flags?.length ? { pepper_flags: x.flags } : {}),
            ...(atWeek ? {} : { yours: pence(yoursOf(w, d), cur) }),
            last_year: w.last_year[d] ? { day: shortDate(w.last_year[d].day), sales: pence(w.last_year[d].total_pence, cur), ...(w.last_year[d].holiday ? { holiday_match: true } : {}) } : null,
            ...(act ? { actual: salesText(act, cur) } : {}),
            ...(r && !atWeek ? {
              ...(r.vs_pepper ? { yours_vs_pepper: vsWords(r.vs_pepper, cur) } : {}),
              ...(r.vs_last_year ? { yours_vs_last_year: vsWords(r.vs_last_year, cur) } : {}),
              ...(r.habit != null ? { your_record_this_weekday: pctWords(r.habit) + ' over 8 weeks' } : {}),
            } : {}),
          }
        }),
        ...(atWeek ? { week_figure: { yours: pence(yoursOf(w, monday, 'week'), cur), pepper: pence(sum(d => p[d]?.figure ?? null), cur), vs_pepper: vsWords(compared.days[0]?.vs_pepper, cur) } } : {}),
        talk_about: compared.talk.length
          ? compared.days.filter(r => r.talk).map(r => ({ day: atWeek ? weekWords(r.day) : shortDate(r.day), why: r.why }))
          : keys.length ? 'nothing: the manager\'s figures are close to Pepper\'s, or there are none yet'
            : 'nothing: every day of this week has started, so its figures can\'t change',
        notes: !notes ? 'none yet' : notes.hidden ? 'Pepper\'s notes are written from every channel, so this person can\'t read them' : {
          written: notes.made_at + (notes.made_by_name ? ' (asked by ' + notes.made_by_name + ')' : ' (weekly)'),
          summary: notes.summary, days: notes.days, flags: notes.flags,
          judgement: (notes.adjustments || []).map(a => shortDate(a.day) + ': ' + (a.pct > 0 ? '+' : '') + a.pct + '% ' + a.reason),
          ...(notes.learning ? { learning: notes.learning } : {}),
        },
        ...(w.review && !w.review.hidden ? { review: { written: w.review.made_at, overall: w.review.overall, days: w.review.days.map(x => ({ day: shortDate(x.day), verdict: x.verdict, why: x.why })) } } : {}),
        ...(w.notes_state?.error && w.notes_state.error_week === monday ? { notes_not_written: w.notes_state.error } : {}),
      }
    },
  },

  {
    name: 'forecast_accuracy',
    title: 'Forecast accuracy',
    activity: 'Looked at the forecast accuracy',
    description:
      'How close Pepper\'s figures and the manager\'s have been to what was sold at a venue (or every venue) over the last ' +
      '4, 8 or 12 weeks, on final and ordinary days only: off by (per cent and pounds a day), high or low, close on how ' +
      'many days, head to head on the days both had a figure, Pepper\'s without its judgement, by weekday, the days missed ' +
      'most, and what Pepper says it has been getting wrong.',
    input: z.object({
      venue: VenueText.describe('Venue name or id; leave out for every venue of the group'),
      weeks: z.number().int().optional().describe('4, 8 (the default) or 12'),
    }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'forecast', 'view')
      const weeks = input.weeks ?? 8
      if (!ACCURACY_WEEKS.includes(weeks)) throw new ToolError('Weeks is 4, 8 or 12.', 422)
      const venues = input.venue ? [await venueFor(ctx, input.venue)] : await tenantVenueList(ctx)
      const out = []
      for (const v of venues.slice(0, 20)) {
        const a = await callApi(ctx, 'GET', `/api/forecast/venues/${v.id}/accuracy?weeks=${weeks}`)
        const cur = a.venue.currency
        const w = m => (m?.compared ? [m.words.off_by, m.words.high_low, m.words.close].filter(Boolean).join(', ') : 'nothing compared yet')
        out.push({
          venue: a.venue.name, days: a.from + ' to ' + a.to,
          pepper: w(a.pepper), yours: w(a.yours),
          head_to_head: { pepper: w(a.head_to_head.pepper), yours: w(a.head_to_head.yours) },
          ...(a.without_judgement?.judged_days ? { pepper_without_judgement: w(a.without_judgement) + ' (judgement moved ' + plural(a.without_judgement.judged_days, 'day') + ')' } : {}),
          by_weekday: a.by_weekday.filter(x => x.pepper.compared || x.yours.compared)
            .map(x => ({ weekday: x.label, pepper: x.pepper.words.high_low, yours: x.yours.words.high_low })),
          missed_most: a.misses.slice(0, 5).map(m => ({
            day: shortDate(m.day), actual: pence(m.actual, cur),
            ...(m.pepper ? { pepper: pence(m.pepper.forecast, cur) } : {}), ...(m.yours ? { yours: pence(m.yours.forecast, cur) } : {}),
          })),
          ...(a.waiting.length ? { not_in_yet: plural(a.waiting.length, 'day') + ' left out until every channel is in' } : {}),
          ...(a.learning?.text ? { pepper_learning: a.learning.text } : {}),
        })
      }
      return venues.length === 1 ? out[0] : { weeks, venues: out }
    },
  },

  {
    name: 'set_sales_forecast',
    class: 'reversible',
    needs: 'use',
    title: 'Set a sales forecast',
    activity: 'Set a sales forecast',
    description:
      'Sets the manager\'s sales forecast for a venue\'s week, as on the Forecast page: take "pepper" takes Pepper\'s figure ' +
      'for every day not started (in the form the week is in), and amounts named by weekday (in pounds) set those days ' +
      '(over Pepper\'s when both are given). A week forecast by part of the day takes the part by name; one forecast for ' +
      'the whole week takes week_total. Someone who sees every channel sets the day\'s total; anyone else names the ' +
      'channel. Days that have started can\'t change. Undo puts the figures back.',
    input: z.object({
      venue: VenueText,
      week: WeekText,
      take: z.enum(['pepper']).optional().describe('"pepper": Pepper\'s figures for every day not started'),
      ...Object.fromEntries(WEEKDAYS.map(d => [d, Amount.optional().describe(`${d[0].toUpperCase() + d.slice(1)}'s figure in pounds`)])),
      week_total: Amount.optional().describe('A week forecast for the whole week only: its figure in pounds'),
      channel: z.string().trim().max(40).optional().describe('A channel by name (Till, Kiosks, Online orders ...); leave out for the day\'s total'),
      part: z.string().trim().max(80).optional().describe('A part of the day by name, for a week forecast by part of the day'),
      last_save_id: z.string().uuid().nullable().optional().describe('Leave out: the card pins it'),
      pepper_run: z.string().uuid().nullable().optional().describe('Leave out: the card pins it'),
    }),
    confirm: true,
    editable: {
      ...Object.fromEntries(WEEKDAYS.map(d => [d, { label: d[0].toUpperCase() + d.slice(1, 3) + ' (pounds)', kind: 'number' }])),
      week_total: { label: 'Week (pounds)', kind: 'number' },
    },
    async describe(ctx, input) {
      const plan = await setPlan(ctx, input)
      if (!plan.lines.length) throw new ToolError('Nothing would change: those are the figures already there.', 422)
      return {
        title: 'Set ' + plan.venue.name + '\'s forecast for ' + weekWords(plan.monday) + '?',
        lines: [
          ...plan.lines,
          ...(plan.kept ? ['Figures of channels you can\'t see are kept as they are.'] : []),
        ],
        confirmLabel: 'Save the forecast',
        pin: { venue: plan.venue.id, week: plan.monday, last_save_id: plan.week.last_save?.id ?? null, pepper_run: plan.week.pepper?.id ?? null },
      }
    },
    async run(ctx, input) {
      const plan = await setPlan(ctx, input)
      if (input.last_save_id !== undefined && (plan.week.last_save?.id ?? null) !== (input.last_save_id ?? null)) {
        throw new ToolError('Someone has saved this week since the card was made: ask again for the figures as they are now.', 409)
      }
      if (input.take === 'pepper' && input.pepper_run !== undefined && (plan.week.pepper?.id ?? null) !== (input.pepper_run ?? null)) {
        throw new ToolError('Pepper\'s figures have been made again since the card was made: ask again.', 409)
      }
      return audited(ctx, 'set_sales_forecast', { venue: plan.venue.name, week: plan.monday, take: input.take ?? null, days: plan.lines.length }, async () => {
        const saved = await callApi(ctx, 'PUT', weekUrl(plan.venue, plan.monday), {
          body: { last_save_id: plan.week.last_save?.id ?? null, cells: plan.cells }, headers: AS_PEPPER,
        })
        return {
          venue: plan.venue.name, week: weekWords(plan.monday), changed: plan.lines, message: 'Saved on the Forecast page.',
          // Undo: the person's figures as they were, unless someone saves after or a day starts.
          _undo: { venue_id: plan.venue.id, week: plan.monday, save_id: saved.last_save?.id ?? null, cells: plan.before, days: plan.days },
        }
      })
    },
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'forecast', 'use')
      const venue = { id: undo.venue_id }
      const w = await callApi(ctx, 'GET', weekUrl(venue, undo.week))
      if ((w.last_save?.id ?? null) !== undo.save_id) {
        throw new ToolError('Someone has saved this week since: Undo would put back figures over theirs. Change it on the Forecast page.', 409)
      }
      const started = (undo.days || []).filter(d => w.started[d] || (d === undo.week && w.week_started)).sort()
      if (started.length) throw new ToolError(shortDate(started[0]) + ' has started: its forecast can\'t change any more.', 409)
      await callApi(ctx, 'PUT', weekUrl(venue, undo.week), { body: { last_save_id: w.last_save?.id ?? null, cells: undo.cells }, headers: AS_PEPPER })
      return { message: 'Undone: the forecast is back as it was.' }
    },
  },
]

/**
 * What set_sales_forecast would save: the person's cells with the changes,
 * the cells as they were (for Undo), and a line per day from and to (the
 * day's figure as the person sees it).
 */
async function setPlan(ctx, input) {
  await requireStaffPermission(ctx, 'forecast', 'use')
  const venue = await venueFor(ctx, input.venue)
  const monday = await weekOf(ctx, venue, input.week)
  const week = await callApi(ctx, 'GET', weekUrl(venue, monday))
  const cur = week.venue.currency
  const keys = week.channels.map(c => c.key)
  const days = week.days
  const level = week.level
  const given = WEEKDAYS.map((k, i) => [days[i], input[k]]).filter(([, v]) => v != null)
  if (!input.take && !given.length && input.week_total == null) throw new ToolError('Which figures? Give amounts by weekday, or take Pepper\'s.', 422)
  if (level === 'week' && given.length) throw new ToolError('This week is forecast for the whole week: give week_total.', 422)
  if (level !== 'week' && input.week_total != null) throw new ToolError('This week is forecast by ' + (level === 'part' ? 'part of the day' : 'day') + ': give the days\' figures.', 422)

  // The channel a typed figure goes to: the day's total for someone who sees every channel, else a named one.
  let channel = null
  if (input.channel) {
    const t = input.channel.toLowerCase()
    const c = week.channels.find(x => x.key === t || x.label.toLowerCase() === t)
    if (!c) throw new ToolError('Which channel? ' + week.channels.map(x => x.label).join(', ') + '.', 422)
    channel = c.key
  } else if (!week.sees_every) {
    if (keys.length !== 1) throw new ToolError('Name the channel: you can see ' + week.channels.map(x => x.label).join(', ') + ', not the day\'s total.', 422)
    channel = keys[0]
  }
  const part = level === 'part' && (given.length || input.part)
    ? pickByName(week.parts.filter(p => !p.archived), input.part || '', p => p.name, 'part of the day')
    : null

  const cells = new Map(week.cells.map(c => [[c.span, c.day, c.part_id || '', c.channel].join('|'), {
    span: c.span, day: c.day, part_id: c.part_id || null, channel: c.channel, amount_pence: c.amount_pence,
  }]))
  const before = [...cells.values()]
  const put = (span, day, partId, ch, p) => {
    const at = [span, day, partId || ''].join('|')
    // A figure is a total or channel figures, never both: the other form of the same place goes.
    for (const [k, c] of cells) if ([c.span, c.day, c.part_id || ''].join('|') === at && (ch === 'all') !== (c.channel === 'all')) cells.delete(k)
    cells.set([span, day, partId || '', ch].join('|'), { span, day, part_id: partId || null, channel: ch, amount_pence: Math.round(p) })
  }

  if (input.take === 'pepper') {
    // A week Pepper doesn't make (past, or beyond the window) says so, with
    // the day it can be made from (outstanding 235).
    if (!week.pepper) throw new ToolError(windowWords(week.proposal) || 'Pepper has no figures for this week yet: make them on the Forecast page first.', 422)
    const px = week.pepper.days
    if (level === 'week') {
      if (!week.week_started && days.every(d => px[d]?.figure != null)) {
        const all = days.reduce((a, d) => a + px[d].figure, 0)
        if (week.sees_every) put('week', monday, null, 'all', all)
        else for (const ch of keys) put('week', monday, null, ch, days.reduce((a, d) => a + (px[d].channels[ch] || 0), 0))
      }
    } else {
      for (const d of days) {
        const x = px[d]
        if (week.started[d] || !x || x.figure == null) continue
        if (level === 'part') {
          // Every place of the day, the Rest of the day too (part null; Pepper's
          // 'rest'), as the page's Take Pepper's figures: the parts add up to
          // Pepper's figure. A closed day is 0 in each.
          // A venue with no parts gets runs with none: making them again can't help.
          if (!x.closed && !x.parts) {
            throw new ToolError(week.parts.some(q => !q.archived)
              ? 'Pepper\'s figures for this week aren\'t split into parts of the day: make them again on the Forecast page first.'
              : 'This venue has no parts of the day: add them on the Forecast page\'s Settings (Manage), and Pepper\'s next figures are split by them.', 422)
          }
          for (const p of [...week.parts.filter(q => !q.archived), { id: null }]) {
            for (const ch of keys) put('part', d, p.id, ch, x.closed ? 0 : x.parts?.[ch]?.[p.id ?? REST_PART.key] ?? 0)
          }
        } else if (week.sees_every) put('day', d, null, 'all', x.figure)
        else for (const ch of keys) put('day', d, null, ch, x.channels[ch] || 0)
      }
    }
  }
  for (const [d, pounds] of given) {
    if (week.started[d]) throw new ToolError(shortDate(d) + ' has started: its forecast can\'t change any more.', 409)
    put(level === 'part' ? 'part' : 'day', d, part?.id, channel || 'all', pounds * 100)
  }
  if (input.week_total != null) {
    if (week.week_started) throw new ToolError('This week has started: its forecast can\'t change any more.', 409)
    put('week', monday, null, channel || 'all', input.week_total * 100)
  }

  const after = [...cells.values()]
  const seen = { ...week, cells: after }
  const lines = []
  const changedDays = []
  for (const d of level === 'week' ? [monday] : days) {
    const from = yoursOf(week, d, level === 'week' ? 'week' : 'day')
    const to = yoursOf(seen, d, level === 'week' ? 'week' : 'day')
    if (from === to) continue
    changedDays.push(d)
    lines.push((level === 'week' ? 'The week' : shortDate(d)) + ': ' + (from == null ? 'none' : pence(from, cur)) + ' to ' + (to == null ? 'none' : pence(to, cur))
      + (week.closed[d] ? ' (closed that day)' : ''))
  }
  return { venue, monday, week, cells: after, before, lines, days: changedDays, kept: week.hidden_kept > 0 || week.totals_kept.length > 0 }
}
