// src/services/salesForecastSvc.js
//
// The manager's sales forecast (forecast step F2; docs/FORECAST.md sections
// 3 and 4): each venue's forecast settings and parts of the day, and the
// manager's figures for a week, read and saved. Public in areas.json for the
// later report and Today steps. The routes are src/routes/salesForecast.js;
// the sales come from salesByChannel() (channelSalesSvc.js), the rules from
// shared/channelSales.js.
//
//   venueSettings(tx, tenantId, venueId)        the settings (defaults with no row)
//   saveSettings(tx, tenantId, venueId, patch, byName)
//   activeParts(tx, tenantId, venueId)          the parts of the day, in order
//   saveParts(tx, tenantId, venueId, list, opts)
//                                               the whole list (rule 13): a part
//                                               with figures that is deleted, or
//                                               whose times change, is archived
//   copySettings(tx, tenantId, fromVenueId, toVenueIds, byName)
//   venueChannels(tx, tenantId, venueIds)       each venue's channels
//   readWeek(tx, tenantId, venueId, weekStart, { channels, seesBookings, seesLocalInfo, now, pepperAt })
//   saveWeek(tx, tenantId, venueId, weekStart, body, { channels, byName, now })
//   calendarForecasts(tx, tenantId, venues, from, to, { channels, now })
//                                               the Local info calendar's
//                                               forecasts: each day's manager's
//                                               figure and Pepper's (on a day up
//                                               to today Pepper's at the day's
//                                               start), whose a day to come
//                                               shows, the venues with none, and
//                                               Weekly weeks' figures
//   unusualDays(tx, tenantId, venueIds, from, to)
//                                               days left out of the accuracy:
//                                               marked unusual, or possibly
//                                               unusual (the latest run's screen)
//   offWords(forecast, actual, { span, day, leftOut })
//                                               "9% high" in the Accuracy tab's
//                                               words (accuracy(), accuracyWords())
//
// Pepper's proposal (step F3; docs/FORECAST.md section 5). The numbers are
// the pure rule in shared/salesForecast.js; here they are read and kept:
//
//   proposeWeek(tx, tenantId, { venue, weekStart, now, byName })
//   proposeWeeks(tx, tenantId, { venue, weekStarts, now, byName })
//                                               reads the venue's history once
//                                               (830 days of sales, marks, Local
//                                               info, bookings, open days) and
//                                               keeps one run per week with
//                                               figures (none: not kept)
//   pepperAsOf(tx, tenantId, venueId, days, at) Pepper's figure for each day as
//                                               it stood at a moment: the day in
//                                               the latest run of its week made
//                                               by then
//                                               (one moment, or one a day:
//                                               { [day]: moment })
//   pepperAsOfMany(tx, tenantId, probes)        the same for [{ venue_id, day,
//                                               at }] in one query (one detoast
//                                               a probe)
//   latestRun(tx, tenantId, venueId, weekStart, at)
//                                               the week's latest run (made by
//                                               `at` when given)
//   markDay(tx, tenantId, venueId, day, { kind, reason, byName }), unmarkDay()
//   sweepSalesForecast(log, { at, venueIds })   the nightly job (jobs/sales-forecast.js)
//   nightlyWeeks(today)                         the weeks it makes: this week and next
//   proposeWindow(today)                        the weeks Make Pepper's figures takes
//   windowWords(proposal)                       why a week outside them has no
//                                               figures, for the tools and the
//                                               review's refusal (outstanding 235)
//
// Accuracy (step F4; docs/FORECAST.md section 7). Nothing about it is
// stored: the actuals are read live, Pepper's figures from the kept runs,
// the manager's from sales_forecasts; the measures are accuracy() and
// headToHead() in shared/salesForecast.js:
//
//   dayStart(venue, day)                        when the venue's trading day starts
//   readAccuracy(tx, tenantId, venueId, { weeks, channels, now })
//                                               the Accuracy tab's answer
//
// The bias step (5.4 step 8) is switched on by proposalInput(): pepperPast
// holds Pepper's figure before the bias step (before_bias) of each of the
// last BIAS_WEEKS weeks' days, from the run it had when the day started.
// Who sees what (decision D5): every figure is the sum of the channels the
// person may see (visibleChannels()); a total typed as 'all' only for people
// who see every channel of the venue. A save replaces only the cells of the
// caller's channels: the others' are kept as they are.
//
// When figures stop changing (D6): a figure can change until its day starts
// (venueTradingDay(venue, now) >= day; a week's figure when its Monday does).

import { venueTradingDay, DAY_STARTS_AT } from './stockSvc.js'
import { salesByChannel, daysBetween } from './channelSalesSvc.js'
import { tradingDay } from './loyverseSvc.js'
import { bookingRows } from './stockForecastSvc.js'
import { openDatesOrNull } from './openDays.js'
import { systemSql, withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { addDays, mondayOf } from '../../../shared/reports/period.js'
import {
  CHANNELS, STARTING_PARTS, groupSales, partsProblem, partKey, placeKey, cellKey, forecastSum,
  channelLabel, isFinal, REST_PART,
} from '../../../shared/channelSales.js'
import {
  proposeWeeks as proposeNumbers, weekTotals, lastYearMatch, holidaysOn, HISTORY_DAYS, LAST_YEAR_DAYS,
  SHARE_WEEKS, RECENT_WEEKS, WEATHER_BACKTEST_DAYS, BOOKING_WEEKS, PROPOSE_WEEKS_AHEAD, QUALITY_WORDS, BIAS_WEEKS,
  MISSES_SHOWN, accuracy, headToHead, accuracyWords, judgementWords, pepperDayFigure,
} from '../../../shared/salesForecast.js'

export const LEVELS = ['day', 'part', 'week']
export const DEFAULT_SETTINGS = { level: 'day', delivery_from_recon: false, pepper_notes: true }
// Last year's day: the same weekday 52 weeks back, a holiday matched with the
// same holiday last year (lastYearMatch(), docs/FORECAST.md 5.3).
export { LAST_YEAR_DAYS, PROPOSE_WEEKS_AHEAD }
// The nightly run starts after this local time (the weather captures run at 05:30).
export const RUN_AFTER = '06:00'

const hhmm = t => (t == null ? null : String(t).slice(0, 5))
const DAY_WORDS = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** A day in words: "Mon 21 Dec". */
export const dayWords = ymd => DAY_WORDS.format(new Date(ymd + 'T00:00:00Z')).replace(',', '')

// ── Settings ────────────────────────────────────────────────

/** A venue's forecast settings, the defaults where it has no row. */
export async function venueSettings(tx, tenantId, venueId) {
  const [row] = await tx`
    SELECT level, delivery_from_recon, pepper_notes, updated_at, updated_by_name, proposed_on::text AS proposed_on, proposal_error,
           notes_week::text AS notes_week, notes_error
      FROM forecast_venue_settings WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
  return row
    ? { ...row, saved: true }
    : { ...DEFAULT_SETTINGS, updated_at: null, updated_by_name: null, proposed_on: null, proposal_error: null, notes_week: null, notes_error: null, saved: false }
}

/**
 * Change some of a venue's settings (each section of the page saves its own).
 * Picking Per part of the day with no parts gives the venue the starting set
 * (Lunch and Dinner) to edit.
 */
export async function saveSettings(tx, tenantId, venueId, patch, byName) {
  const now = await venueSettings(tx, tenantId, venueId)
  const next = {
    level: patch.level ?? now.level,
    delivery_from_recon: patch.delivery_from_recon ?? now.delivery_from_recon,
    pepper_notes: patch.pepper_notes ?? now.pepper_notes,
  }
  await tx`
    INSERT INTO forecast_venue_settings (venue_id, tenant_id, level, delivery_from_recon, pepper_notes, updated_at, updated_by_name)
    VALUES (${venueId}, ${tenantId}, ${next.level}, ${next.delivery_from_recon}, ${next.pepper_notes}, now(), ${byName})
    ON CONFLICT (venue_id) DO UPDATE
       SET level = EXCLUDED.level, delivery_from_recon = EXCLUDED.delivery_from_recon,
           pepper_notes = EXCLUDED.pepper_notes, updated_at = now(), updated_by_name = EXCLUDED.updated_by_name`
  if (next.level === 'part') {
    const parts = await activeParts(tx, tenantId, venueId)
    if (!parts.length) {
      for (const [i, p] of STARTING_PARTS.entries()) {
        await tx`
          INSERT INTO forecast_day_parts (tenant_id, venue_id, name, starts_at, ends_at, sort_order)
          VALUES (${tenantId}, ${venueId}, ${p.name}, ${p.starts_at}::time, ${p.ends_at}::time, ${i})`
      }
    }
  }
  return venueSettings(tx, tenantId, venueId)
}

/** The venue's delivery income sources in Cash Recon, and whether each counts as the Delivery apps channel. */
export async function deliverySources(tx, tenantId, venueId) {
  const rows = await tx`
    SELECT id, name, is_active, exclude_from_recon, counts_as_sales
      FROM cash_income_sources
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND type = 'delivery'
     ORDER BY sort_order, name`
  return rows.map(s => {
    const why = !s.is_active ? 'Switched off in Cash-up'
      : s.exclude_from_recon ? 'Left out of the reconciliation in Cash-up'
      : s.counts_as_sales === false ? 'Not counted as sales in Cash-up'
      : null
    return { id: s.id, name: s.name, counts: !why, why }
  })
}

// ── Parts of the day ────────────────────────────────────────

const partOut = p => ({
  id: p.id, name: p.name, starts_at: hhmm(p.starts_at), ends_at: hhmm(p.ends_at),
  sort_order: p.sort_order, archived: !!p.archived_at,
})

/** The venue's parts of the day in use, in order. */
export async function activeParts(tx, tenantId, venueId) {
  const rows = await tx`
    SELECT id, name, starts_at, ends_at, sort_order, archived_at FROM forecast_day_parts
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND archived_at IS NULL
     ORDER BY sort_order, created_at`
  return rows.map(partOut)
}

/** Which of these parts have any figures. */
async function partsWithFigures(tx, tenantId, ids) {
  if (!ids.length) return new Set()
  const rows = await tx`
    SELECT DISTINCT part_id FROM sales_forecasts
     WHERE tenant_id = ${tenantId} AND part_id = ANY(${ids}::uuid[])`
  return new Set(rows.map(r => r.part_id))
}

/**
 * Save the venue's whole list of parts ([{ id?, name, starts_at, ends_at }],
 * in order; rule 13). A part left out is deleted, or archived when it has
 * figures; a part whose times change is archived and made again with the new
 * times when it has figures (its past figures keep the hours they were made
 * for), else changed; a rename keeps the part. Answers { parts, archived }:
 * the list now and the names archived.
 */
export async function saveParts(tx, tenantId, venueId, list) {
  const problem = partsProblem(list)
  if (problem) throw httpError(400, problem)
  const current = await activeParts(tx, tenantId, venueId)
  const byId = new Map(current.map(p => [p.id, p]))
  for (const p of list) {
    if (p.id && !byId.has(p.id)) throw httpError(404, 'That part of the day is not one of this venue\'s')
  }
  const sent = new Set(list.filter(p => p.id).map(p => p.id))
  if (sent.size !== list.filter(p => p.id).length) throw httpError(400, 'A part is in the list twice')
  const withFigures = await partsWithFigures(tx, tenantId, current.map(p => p.id))
  const archived = []
  const archive = async p => {
    await tx`UPDATE forecast_day_parts SET archived_at = now() WHERE id = ${p.id} AND tenant_id = ${tenantId}`
    archived.push(p.name)
  }
  // Out of the list: archived with figures, else deleted.
  for (const p of current) {
    if (sent.has(p.id)) continue
    if (withFigures.has(p.id)) await archive(p)
    else await tx`DELETE FROM forecast_day_parts WHERE id = ${p.id} AND tenant_id = ${tenantId}`
  }
  for (const [i, p] of list.entries()) {
    const name = String(p.name).trim()
    const old = p.id ? byId.get(p.id) : null
    const timesChange = old && (hhmm(p.starts_at) !== old.starts_at || hhmm(p.ends_at) !== old.ends_at)
    if (old && !(timesChange && withFigures.has(old.id))) {
      await tx`
        UPDATE forecast_day_parts
           SET name = ${name}, starts_at = ${hhmm(p.starts_at)}::time, ends_at = ${hhmm(p.ends_at)}::time, sort_order = ${i}
         WHERE id = ${old.id} AND tenant_id = ${tenantId}`
      continue
    }
    if (old) await archive(old)
    await tx`
      INSERT INTO forecast_day_parts (tenant_id, venue_id, name, starts_at, ends_at, sort_order)
      VALUES (${tenantId}, ${venueId}, ${name}, ${hhmm(p.starts_at)}::time, ${hhmm(p.ends_at)}::time, ${i})`
  }
  return { parts: await activeParts(tx, tenantId, venueId), archived }
}

/**
 * Copy one venue's settings and parts of the day to other venues ("Use for
 * every venue"). Each venue's parts are saved as saveParts() does: a part
 * there with the same name as a copied one is that part (kept as it is when
 * its times are the same, else changed or archived as a time change is), so
 * copying twice changes nothing; a part with figures left out is archived
 * rather than lost. Answers the venues done.
 */
export async function copySettings(tx, tenantId, fromVenueId, toVenueIds, byName) {
  const settings = await venueSettings(tx, tenantId, fromVenueId)
  const parts = (await activeParts(tx, tenantId, fromVenueId)).map(({ name, starts_at, ends_at }) => ({ name, starts_at, ends_at }))
  const nameKey = n => String(n).trim().toLowerCase()
  const done = []
  for (const venueId of toVenueIds) {
    if (venueId === fromVenueId) continue
    const theirs = await activeParts(tx, tenantId, venueId)
    const taken = new Set()
    const list = parts.map(p => {
      const same = theirs.find(t => !taken.has(t.id) && nameKey(t.name) === nameKey(p.name))
      if (!same) return p
      taken.add(same.id)
      return { ...p, id: same.id }
    })
    await saveParts(tx, tenantId, venueId, list)
    // The settings after the parts: Per part of the day with parts copied
    // gives no starting set; with none copied, it does.
    await saveSettings(tx, tenantId, venueId, {
      level: settings.level, delivery_from_recon: settings.delivery_from_recon, pepper_notes: settings.pepper_notes,
    }, byName)
    done.push(venueId)
  }
  return done
}

// ── Channels ────────────────────────────────────────────────

/**
 * Each venue's channels (docs/FORECAST.md 3.3: someone who sees every one may
 * type a total): the till and online orders always (the reader lists them at
 * every venue), kiosks where the venue has a kiosk, GloriaFood and the other
 * till where linked or sold, Delivery apps where the forecast settings count
 * them or their own orders come in and no till rings them up, and any channel the venue's forecast already has figures for.
 */
export async function venueChannels(tx, tenantId, venueIds) {
  if (!venueIds.length) return {}
  const rows = await tx`
    SELECT v.id,
           EXISTS (SELECT 1 FROM pos_devices d WHERE d.tenant_id = v.tenant_id AND d.venue_id = v.id AND d.kind = 'kiosk') AS kiosk,
           (EXISTS (SELECT 1 FROM gloriafood_venue_links g WHERE g.tenant_id = v.tenant_id AND g.venue_id = v.id)
            OR EXISTS (SELECT 1 FROM gloriafood_orders o WHERE o.tenant_id = v.tenant_id AND o.venue_id = v.id)) AS gloriafood,
           (EXISTS (SELECT 1 FROM pos_connection_venues l WHERE l.tenant_id = v.tenant_id AND l.venue_id = v.id)
            OR EXISTS (SELECT 1 FROM ext_checks e WHERE e.tenant_id = v.tenant_id AND e.venue_id = v.id)) AS imported,
           (COALESCE(fs.delivery_from_recon, false)
            OR (EXISTS (SELECT 1 FROM delivery_app_links a WHERE a.tenant_id = v.tenant_id AND a.venue_id = v.id AND a.rung_up_on_till = false)
                AND EXISTS (SELECT 1 FROM delivery_app_days a WHERE a.tenant_id = v.tenant_id AND a.venue_id = v.id))) AS delivery,
           ARRAY(SELECT DISTINCT f.channel FROM sales_forecasts f
                  WHERE f.tenant_id = v.tenant_id AND f.venue_id = v.id AND f.channel <> 'all') AS stored
      FROM venues v
      LEFT JOIN forecast_venue_settings fs ON fs.venue_id = v.id AND fs.tenant_id = v.tenant_id
     WHERE v.tenant_id = ${tenantId} AND v.id = ANY(${venueIds}::uuid[])`
  const out = {}
  for (const r of rows) {
    const has = new Set(['till', 'online', ...(r.stored || [])])
    for (const ch of ['kiosk', 'gloriafood', 'imported', 'delivery']) if (r[ch]) has.add(ch)
    out[r.id] = CHANNELS.filter(ch => has.has(ch))
  }
  return out
}

/** Whether someone who may see `channels` sees every channel of a venue that has `venueHas`. */
export const seesEvery = (channels, venueHas) => venueHas.every(ch => channels.includes(ch))

// ── The week ────────────────────────────────────────────────

export async function venueRow(tx, tenantId, venueId) {
  const [v] = await tx`
    SELECT v.id, v.name, v.timezone, v.currency, v.is_active, ps.day_starts_at
      FROM venues v
      LEFT JOIN pos_settings ps ON ps.venue_id = v.id AND ps.tenant_id = v.tenant_id
     WHERE v.id = ${venueId} AND v.tenant_id = ${tenantId}`
  if (!v) throw httpError(404, 'Venue not found')
  return v
}

/**
 * When a venue's trading day starts: local midnight of the day plus the
 * till's day start (DAY_STARTS_AT without one), the rule venueTradingDay()
 * reads a moment by (so on a clock-change day too). -> Date
 */
export function dayStart(venue, day) {
  const [h, m] = String(venue.day_starts_at || DAY_STARTS_AT).split(':').map(Number)
  const midnight = new Date(tradingDay(day, venue.timezone || 'Europe/London', '00:00').start)
  return new Date(midnight.getTime() + ((h || 0) * 60 + (m || 0)) * 60000)
}

/** A figure's day has started: a day once the venue's trading day reaches it, a week once its Monday does. */
export const hasStarted = (cell, today) => (cell.span === 'week' ? mondayOf(cell.day) : cell.day) <= today

/** The stored figures of a venue's week. */
async function storedCells(tx, tenantId, venueId, weekStart) {
  return tx`
    SELECT id, span, day::text AS day, part_id, channel, amount_pence, updated_at, updated_by_name
      FROM sales_forecasts
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
       AND day BETWEEN ${weekStart}::date AND ${addDays(weekStart, 6)}::date
     ORDER BY day, span, channel`
}

/** The latest save of a venue's week, or null. */
async function lastSave(tx, tenantId, venueId, weekStart) {
  const [s] = await tx`
    SELECT id, via, by_name, at FROM sales_forecast_saves
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND week_start = ${weekStart}::date
     ORDER BY at DESC, id DESC LIMIT 1`
  return s || null
}

/** The level a week is at: its figures' if it has any (a week keeps the level it was forecast at), else the venue's. */
const weekLevel = (cells, settingLevel) => cells[0]?.span || settingLevel

/** The parts a week shows: those in use, and archived ones that have figures in it. */
async function weekParts(tx, tenantId, venueId, cells) {
  const active = await activeParts(tx, tenantId, venueId)
  const used = [...new Set(cells.map(c => c.part_id).filter(Boolean))].filter(id => !active.some(p => p.id === id))
  const old = used.length
    ? (await tx`
        SELECT id, name, starts_at, ends_at, sort_order, archived_at FROM forecast_day_parts
         WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND id = ANY(${used}::uuid[])
         ORDER BY starts_at`).map(partOut)
    : []
  return [...active, ...old]
}

/**
 * Sales of some days as the page shows them: per day the total of the
 * channels the person may see, each channel, whether it is final and why
 * not, and with parts each part's figure (the parts in use group the day,
 * the Rest of the day takes what is in none; an archived part takes the
 * slots in its own hours).
 */
async function salesOfDays(tx, tenantId, venueId, from, to, { channels, parts, now }) {
  const bySlot = parts != null
  const read = await salesByChannel(tx, tenantId, { venueIds: [venueId], from, to, by: bySlot ? 'slot' : 'day', channels, now, test: true })
  const out = {}
  const marks = read.final[venueId] || {}
  for (const g of groupSales(read.rows)) {
    out[g.day] = { total_pence: g.sales_pence, ex_vat_pence: g.ex_vat_pence, channels: g.channels }
  }
  for (const day of daysBetween(from, to)) {
    const m = marks[day] || {}
    const waiting = Object.fromEntries(Object.entries(m).filter(([, v]) => !isFinal(v)))
    if (Object.values(waiting).includes('not yet')) { delete out[day]; continue }
    const d = (out[day] ||= { total_pence: 0, ex_vat_pence: 0, channels: {} })
    d.final = !Object.keys(waiting).length
    if (Object.values(waiting).includes('so far')) d.so_far = true
    else if (!d.final) d.waiting = waiting
  }
  if (bySlot) {
    const clock = p => ({ key: p.id, label: p.name, from: p.starts_at, to: p.ends_at })
    const active = parts.filter(p => !p.archived)
    for (const g of groupSales(read.rows, { by: 'part', parts: active.map(clock) })) {
      if (!out[g.day]) continue
      ;(out[g.day].parts ||= {})[g.part] = g.sales_pence
    }
    for (const p of parts.filter(x => x.archived)) {
      for (const g of groupSales(read.rows, { by: 'part', parts: [clock(p)] })) {
        if (!out[g.day] || g.part !== p.id) continue
        ;(out[g.day].parts ||= {})[p.id] = g.sales_pence
      }
    }
  }
  return {
    days: out,
    systems: [...new Set(read.rows.filter(r => r.system).map(r => r.system))],
    test: read.rows.some(r => (r.test_pence || 0) > 0),
  }
}

/**
 * A venue's week for the Forecast page (docs/FORECAST.md 8.2). channels: the
 * channels the person may see (never empty: the route refuses that first);
 * seesBookings: whether they may view Bookings (cover counts).
 * Answers { venue, week_start, days, today, level, venue_level, parts,
 * channels: [{ key, label }], venue_channels, sees_every, started,
 * cells (the figures the person may see), totals_kept (cells keys of a total
 * typed by someone who sees every channel, which this person can't see or
 * change), hidden_kept (how many figures of channels they can't see are
 * kept), actual, last_year (each day's match, a holiday with the same
 * holiday last year), last_save, pepper (the week's latest run as this
 * person sees it, pepperView(); null: none yet; with pepperAt the latest run
 * made by then, as the Accuracy tab opens a day at its start), pepper_at
 * (pepperAt as ISO, or null), marks ({ [day]: { kind,
 * reason, by_name, at } } on the week's days), holidays ({ [day]: the
 * day's holiday or special day name | null; not 27 to 31 December, whose
 * name is the date }), closed ({ [day]: closed on
 * the venue's schedule }), proposal (the nightly run:
 * { proposed_on, error, can_propose, and the window in dates for the
 * page's words (it works out none itself): nightly (the nightly run makes
 * this week: this week and next at an active venue), offered_from (the
 * venue day from which Make Pepper's figures takes this week), nightly_from
 * (the Monday whose nightly run first makes it; null at an inactive venue,
 * which has none), past (before this week), weeks_ahead
 * (PROPOSE_WEEKS_AHEAD) }), includes_test_sales (the till's
 * generated test sales are in the actual, last year or the history Pepper
 * read: decision D2 counts them, and the page says so) }.
 * seesLocalInfo: whether they may view Local info; without it each day's
 * inputs.events (the Local info entries Pepper read) are left out. Internal
 * callers (the notes) keep the default.
 */
export async function readWeek(tx, tenantId, venueId, weekStart, { channels, seesBookings = false, seesLocalInfo = true, now = new Date(), pepperAt = null }) {
  const venue = await venueRow(tx, tenantId, venueId)
  const today = venueTradingDay(venue, now)
  const settings = await venueSettings(tx, tenantId, venueId)
  const stored = await storedCells(tx, tenantId, venueId, weekStart)
  const level = weekLevel(stored, settings.level)
  const has = (await venueChannels(tx, tenantId, [venueId]))[venueId] || ['till', 'online']
  const every = seesEvery(channels, has)
  const days = daysBetween(weekStart, addDays(weekStart, 6))
  const parts = level === 'part' ? await weekParts(tx, tenantId, venueId, stored) : []

  const mine = stored.filter(c => (c.channel === 'all' ? every : channels.includes(c.channel)))
  const totalsKept = every ? [] : [...new Set(stored.filter(c => c.channel === 'all').map(placeKey))]
  const hiddenKept = stored.filter(c => c.channel !== 'all' && !channels.includes(c.channel)).length

  // Last year's days: a holiday's match can be weeks from the rest (Easter).
  const matches = Object.fromEntries(days.map(d => [d, lastYearMatch(d)]))
  const lyDays = Object.values(matches).map(m => m.day).sort()
  const [actual, lastYear] = await Promise.all([
    salesOfDays(tx, tenantId, venueId, weekStart, addDays(weekStart, 6), { channels, parts: level === 'part' ? parts : null, now }),
    salesOfDays(tx, tenantId, venueId, lyDays[0], lyDays[lyDays.length - 1], { channels, parts: level === 'part' ? parts : null, now }),
  ])
  const systems = [...new Set([...actual.systems, ...lastYear.systems])]
  const shown = has.filter(ch => channels.includes(ch))
  const save = await lastSave(tx, tenantId, venueId, weekStart)
  const run = await latestRun(tx, tenantId, venueId, weekStart, pepperAt)
  const marks = await dayMarks(tx, tenantId, venueId, weekStart, addDays(weekStart, 6))
  const window = proposeWindow(today)
  const open = await openDatesOrNull(tx, tenantId, venueId, days)
  const [weekNotes, review] = await Promise.all([
    latestNotesOf(tx, tenantId, venueId, [weekStart], 'week'),
    latestNotesOf(tx, tenantId, venueId, [weekStart], 'review'),
  ])

  return {
    venue: { id: venue.id, name: venue.name, timezone: venue.timezone || 'Europe/London', currency: venue.currency || 'GBP' },
    week_start: weekStart,
    days,
    today,
    level,
    venue_level: settings.level,
    parts,
    channels: shown.map(key => ({ key, label: channelLabel(key, systems) })),
    venue_channels: has,
    sees_every: every,
    started: Object.fromEntries(days.map(d => [d, d <= today])),
    // 27 to 31 December are special days whose name is their date: the header has it already.
    holidays: Object.fromEntries(days.map(d => [d, holidaysOn(d).find(h => !h.key.startsWith('dec_'))?.name || null])),
    closed: Object.fromEntries(days.map(d => [d, open ? !open.includes(d) : false])),
    week_started: weekStart <= today,
    cells: mine.map(c => ({
      span: c.span, day: c.day, part_id: c.part_id, channel: c.channel, amount_pence: c.amount_pence,
      updated_at: c.updated_at, updated_by_name: c.updated_by_name,
    })),
    totals_kept: totalsKept,
    hidden_kept: hiddenKept,
    actual: actual.days,
    last_year: Object.fromEntries(days.map(d => {
      const m = matches[d]
      return [d, { day: m.day, holiday: m.holiday, ...(lastYear.days[m.day] || { total_pence: 0, channels: {}, final: true }) }]
    })),
    last_save: save ? { id: save.id, at: save.at, by_name: save.by_name, via: save.via } : null,
    // The venue's channels this person sees (shown), as the calendar and the
    // Accuracy tab read Pepper (pepperDayFigure()): a run that still holds a
    // channel the venue no longer has gives the same figure everywhere.
    pepper: pepperView(run, { channels: shown, every, seesBookings, seesLocalInfo, days, currency: venue.currency || 'GBP' }),
    pepper_at: pepperAt ? new Date(pepperAt).toISOString() : null,
    marks,
    includes_test_sales: actual.test || lastYear.test || !!run?.inputs?.test_sales,
    proposal: {
      proposed_on: settings.proposed_on,
      error: settings.proposal_error,
      can_propose: weekStart >= window.first && weekStart <= window.last,
      nightly: !!venue.is_active && nightlyWeeks(today).includes(weekStart),
      offered_from: addDays(weekStart, -7 * PROPOSE_WEEKS_AHEAD),
      nightly_from: venue.is_active ? addDays(weekStart, -7) : null,
      past: weekStart < window.first,
      weeks_ahead: PROPOSE_WEEKS_AHEAD,
    },
    // Pepper's words (F5): the week's latest notes and review, and why the
    // weekly notes were last not written.
    notes: notesView(weekNotes[weekStart], { every, channels }),
    review: notesView(review[weekStart], { every, channels }),
    notes_state: {
      on: settings.pepper_notes,
      error: settings.notes_error,
      error_week: settings.notes_error ? settings.notes_week : null,
    },
  }
}

/**
 * Notes as the page and the tools show them (decision D5). The model writes
 * from the figures it was given: the weekly notes from every channel (the
 * whole day's takings), a review from the channels of the person who asked
 * (body.seen: 'every' or their channels). Someone who may not see all of
 * those gets when the notes were written and `hidden: true`, never the words.
 */
export function notesView(row, { every = true, channels = [] } = {}) {
  if (!row) return null
  const seen = row.body?.seen ?? 'every'
  const may = seen === 'every' ? every : every || (Array.isArray(seen) && seen.every(ch => channels.includes(ch)))
  const head = { id: row.id, kind: row.kind, week_start: row.week_start, made_at: row.made_at, made_by_name: row.made_by_name }
  if (!may) return { ...head, hidden: true }
  return { ...head, ...row.body, left_out: row.left_out || [], error: row.error || null }
}

/**
 * Save the manager's figures of a venue's week (docs/FORECAST.md 4.2, 4.3,
 * 8.1). body: { last_save_id, cells: [{ span, day, part_id, channel,
 * amount_pence }] }: every figure of the week the caller can see (rule 13 over
 * what they can read). In order:
 *   - a save made since the caller loaded the week (last_save_id is not the
 *     latest) answers 409 'stale': "Changed on another device";
 *   - each cell is checked: the week's level (its figures' span, else the
 *     venue's level), a day of the week (a week figure on its Monday), a part
 *     of the venue's (no new figures on an archived part), a channel the
 *     caller may see, or 'all' only from someone who sees every channel, no
 *     cell twice and no total beside channel figures for the same day or part;
 *   - the cells the caller can see are replaced; figures of channels they
 *     can't see are kept, and a channel figure where such a person can't see
 *     the total typed for it is refused (409);
 *   - a figure that changes, appears or goes on a day that has started is
 *     refused (409, naming the day); one sent unchanged is fine;
 *   - the changes are written and logged in sales_forecast_saves (none: no log).
 * Answers { changes, last_save }.
 */
export async function saveWeek(tx, tenantId, venueId, weekStart, body, { channels, byName, now = new Date(), via = 'page' }) {
  // One save of a venue's week at a time, so the stale check holds.
  await tx`SELECT pg_advisory_xact_lock(hashtext('sales_forecast|' || ${venueId}::text || '|' || ${weekStart}::text))`
  const save = await lastSave(tx, tenantId, venueId, weekStart)
  if ((save?.id ?? null) !== (body.last_save_id ?? null)) {
    throw httpError(409, 'Changed on another device: the week has been loaded again with the latest figures', {
      code: 'stale', last_save: save ? { id: save.id, at: save.at, by_name: save.by_name, via: save.via } : null,
    })
  }
  const venue = await venueRow(tx, tenantId, venueId)
  const today = venueTradingDay(venue, now)
  const settings = await venueSettings(tx, tenantId, venueId)
  const stored = await storedCells(tx, tenantId, venueId, weekStart)
  const level = weekLevel(stored, settings.level)
  const has = (await venueChannels(tx, tenantId, [venueId]))[venueId] || ['till', 'online']
  const every = seesEvery(channels, has)
  const weekDays = new Set(daysBetween(weekStart, addDays(weekStart, 6)))

  // The parts a figure may name: those in use, and archived ones that keep
  // figures in this week (only their existing figures).
  const active = await activeParts(tx, tenantId, venueId)
  const activeIds = new Set(active.map(p => p.id))
  const storedParts = new Set(stored.map(c => c.part_id).filter(Boolean))
  const storedKeys = new Set(stored.map(cellKey))

  const sent = new Map()
  const formOf = new Map()
  for (const raw of body.cells || []) {
    const c = { span: raw.span, day: raw.day, part_id: partKey(raw.part_id), channel: raw.channel, amount_pence: raw.amount_pence }
    if (c.span !== level) {
      const words = { day: 'by day', part: 'by part of the day', week: 'for the whole week' }[level]
      throw httpError(409, `This week is forecast ${words}: load the week again`, { code: 'level' })
    }
    if (c.span === 'week' ? c.day !== weekStart : !weekDays.has(c.day)) throw httpError(400, `${c.day} is not in the week of ${weekStart}`)
    if (c.span !== 'part' && c.part_id) throw httpError(400, 'Only a part of the day has a part')
    if (c.part_id && !activeIds.has(c.part_id) && !(storedParts.has(c.part_id) && storedKeys.has(cellKey(c)))) {
      throw httpError(404, 'That part of the day is not one of this venue\'s')
    }
    if (c.channel === 'all') {
      if (!every) throw httpError(400, 'A total for every channel needs view of every channel\'s sales: enter the channels you can see')
    } else if (!CHANNELS.includes(c.channel)) {
      throw httpError(400, 'No such channel: ' + c.channel)
    } else if (!channels.includes(c.channel)) {
      throw httpError(400, `You can't see ${channelLabel(c.channel)} sales, so you can't forecast them`)
    }
    const key = cellKey(c)
    if (sent.has(key)) throw httpError(400, `${dayWords(c.day)} has the same figure twice`)
    const at = placeKey(c)
    const form = c.channel === 'all' ? 'all' : 'channels'
    if (formOf.has(at) && formOf.get(at) !== form) throw httpError(400, `${dayWords(c.day)} has a total and channel figures: a figure is one or the other`)
    formOf.set(at, form)
    sent.set(key, c)
  }

  // What the caller may replace: their channels, and the totals when they see every channel.
  const mine = c => (c.channel === 'all' ? every : channels.includes(c.channel))
  const keptTotals = new Set(stored.filter(c => !mine(c) && c.channel === 'all').map(placeKey))
  for (const c of sent.values()) {
    if (keptTotals.has(placeKey(c))) {
      throw httpError(409, `${dayWords(c.day)} has a total typed by someone who sees every channel: only they can change it`, { code: 'total' })
    }
  }

  const changes = []
  const storedMine = stored.filter(mine)
  const byKey = new Map(storedMine.map(c => [cellKey(c), c]))
  for (const [key, c] of sent) {
    const old = byKey.get(key)
    if (old && old.amount_pence === c.amount_pence) continue
    changes.push({ kind: old ? 'update' : 'insert', id: old?.id, cell: c, from: old ? old.amount_pence : null, to: c.amount_pence })
  }
  for (const [key, old] of byKey) {
    if (!sent.has(key)) changes.push({ kind: 'delete', id: old.id, cell: old, from: old.amount_pence, to: null })
  }
  const late = changes.filter(ch => hasStarted(ch.cell, today)).map(ch => (ch.cell.span === 'week' ? weekStart : ch.cell.day)).sort()
  if (late.length) {
    throw httpError(409, `${dayWords(late[0])} has started: its forecast can't change any more`, { code: 'started', day: late[0] })
  }
  if (!changes.length) return { changes: 0, last_save: save ? { id: save.id, at: save.at, by_name: save.by_name, via: save.via } : null }

  for (const ch of changes) {
    if (ch.kind === 'delete') await tx`DELETE FROM sales_forecasts WHERE id = ${ch.id} AND tenant_id = ${tenantId}`
    else if (ch.kind === 'update') {
      await tx`UPDATE sales_forecasts SET amount_pence = ${ch.to}, updated_at = now(), updated_by_name = ${byName}
                WHERE id = ${ch.id} AND tenant_id = ${tenantId}`
    } else {
      await tx`
        INSERT INTO sales_forecasts (tenant_id, venue_id, span, day, part_id, channel, amount_pence, updated_by_name)
        VALUES (${tenantId}, ${venueId}, ${ch.cell.span}, ${ch.cell.day}::date, ${ch.cell.part_id}, ${ch.cell.channel}, ${ch.to}, ${byName})`
    }
  }
  const log = changes.map(ch => ({
    day: ch.cell.day, span: ch.cell.span, part_id: ch.cell.part_id ?? null, channel: ch.cell.channel, from: ch.from, to: ch.to,
  }))
  const [row] = await tx`
    INSERT INTO sales_forecast_saves (tenant_id, venue_id, week_start, via, by_name, changes)
    VALUES (${tenantId}, ${venueId}, ${weekStart}::date, ${via}, ${byName}, ${tx.json(log)})
    RETURNING id, via, by_name, at`
  return { changes: changes.length, last_save: { id: row.id, at: row.at, by_name: row.by_name, via: row.via } }
}

// ── The calendar ────────────────────────────────────────────

/**
 * The forecasts of some venues' days for the Local info calendar
 * (docs/FORECAST.md 2.1 and 2.2), as the person sees them (D5): each day's
 * manager's figure (yours: forecastSum() of the day's figures, else its
 * parts'), Pepper's (pepperDayFigure(): on a day to come its latest run, on
 * a day up to today the run made before the day started, dayStart(), as the
 * Accuracy tab reads it) and, at Weekly, the week's.
 * venues: { [venue_id]: { today, timezone, day_starts_at, active, level } }
 * as salesByChannel() answers them; channels: the person's.
 * -> { [venue_id]: {
 *      days: { [day]: { yours: pence | null, yours_hidden (a total typed
 *              for every channel, which this person doesn't all see; figures
 *              by channel they see none of are not theirs: yours null and
 *              not hidden), pepper: pence | null, closed (Pepper's run:
 *              closed), whose ('yours' | 'pepper' | null: the figure a day to
 *              come shows; null on a day up to today), week_only (a day to
 *              come of a Weekly week with the manager's week figure and no
 *              daily figure to show: the week's block says it), missing (an
 *              active venue with no forecast at all on a day to come: not
 *              closed, not hidden, not week_only), left_out ('unusual' |
 *              'possibly_unusual' | null: a day up to today left out of the
 *              accuracy, unusualDays()) } },
 *      weeks: { [monday]: { yours, yours_hidden, pepper (the sum of the
 *              week's 7 days, null when a day has none), left_out (the
 *              week's days left out of the accuracy, up to today) } }
 *              (weeks at Weekly only) } }
 * A venue's day with no figure of either, not hidden, not week_only and
 * not missing, is left out.
 */
export async function calendarForecasts(tx, tenantId, venues, from, to, { channels, now = new Date() }) {
  const ids = Object.keys(venues)
  if (!ids.length || from > to) return {}
  const has = await venueChannels(tx, tenantId, ids)
  // The weeks the range touches, whole: a week's level is its figures'.
  const first = mondayOf(from), last = addDays(mondayOf(to), 6)
  const cells = await tx`
    SELECT venue_id, span, day::text AS day, channel, amount_pence FROM sales_forecasts
     WHERE tenant_id = ${tenantId} AND venue_id = ANY(${ids}::uuid[]) AND span IN ('day', 'part', 'week')
       AND day BETWEEN ${first}::date AND ${last}::date`
  const cellsOf = new Map() // venue|monday -> cells of the week
  for (const c of cells) {
    const key = c.venue_id + '|' + mondayOf(c.day)
    const list = cellsOf.get(key) || []
    list.push(c)
    cellsOf.set(key, list)
  }
  const range = daysBetween(from, to)
  const mondays = [...new Set(range.map(mondayOf))]

  // dayStart() builds date formats (about 0.3 ms a call): once per zone,
  // day start and day, which venues mostly share.
  const starts = new Map()
  const startOf = (v, day) => {
    const key = (v.timezone || '') + '|' + (v.day_starts_at || '') + '|' + day
    if (!starts.has(key)) starts.set(key, dayStart(v, day))
    return starts.get(key)
  }

  const plan = {} // venue -> { every, shown, level: { [monday]: level }, days: [day] }
  const probes = []
  for (const id of ids) {
    const v = venues[id]
    const venueHas = has[id] || ['till', 'online']
    const every = seesEvery(channels, venueHas)
    const level = Object.fromEntries(mondays.map(m => [m, weekLevel(cellsOf.get(id + '|' + m) || [], v.level || DEFAULT_SETTINGS.level)]))
    // Pepper's days: the range, and a Weekly week's days outside it (its sum).
    const days = [...new Set([...range, ...mondays.filter(m => level[m] === 'week').flatMap(m => daysBetween(m, addDays(m, 6)))])].sort()
    plan[id] = { every, shown: venueHas.filter(ch => channels.includes(ch)), level, days, at: probes.length }
    for (const d of days) probes.push({ venue_id: id, day: d, at: d > v.today ? now : startOf(v, d) })
  }
  const asOf = await pepperAsOfMany(tx, tenantId, probes)
  // Left out of the accuracy: the days up to today.
  const lastToday = ids.map(id => venues[id].today).reduce((a, b) => (a > b ? a : b))
  const odd = from <= lastToday ? await unusualDays(tx, tenantId, ids, from, lastToday < to ? lastToday : to) : {}

  const out = {}
  for (const id of ids) {
    const v = venues[id]
    const { every, shown, level, days } = plan[id]
    const sum = list => forecastSum(list, { visible: channels, seesEvery: every })
    const pepperOf = {}
    days.forEach((d, i) => {
      const x = asOf[plan[id].at + i]
      pepperOf[d] = { pepper: pepperDayFigure(x, shown, { every }), closed: !!x?.closed }
    })
    // Hidden: a total typed for every channel, which this person doesn't see
    // all of. Figures by channel they see none of are not theirs at all.
    const hiddenTotal = (used, yours) => yours == null && !every && used.some(c => c.channel === 'all')
    const weekCellsOf = m => (cellsOf.get(id + '|' + m) || []).filter(c => c.span === 'week')
    // The manager's week figure at Weekly, as this person sees it (or hidden).
    const weekYours = {}
    for (const m of mondays.filter(w => level[w] === 'week')) {
      const weekCells = weekCellsOf(m)
      const yours = weekCells.length ? sum(weekCells) : null
      weekYours[m] = { yours, hidden: hiddenTotal(weekCells, yours) }
    }
    const venueDays = {}
    for (const d of range) {
      const weekly = level[mondayOf(d)] === 'week'
      const mine = weekly ? [] : (cellsOf.get(id + '|' + mondayOf(d)) || []).filter(c => c.day === d)
      const dayCells = mine.filter(c => c.span === 'day')
      const used = dayCells.length ? dayCells : mine.filter(c => c.span === 'part')
      const yours = used.length ? sum(used) : null
      const yoursHidden = hiddenTotal(used, yours)
      const { pepper, closed } = pepperOf[d]
      const toCome = d > v.today
      const whose = !toCome ? null : yours != null ? 'yours' : pepper != null && !closed ? 'pepper' : null
      // A day to come of a Weekly week the manager forecast as a whole, with
      // no daily figure: its forecast is the week's (the window's week block).
      const wy = weekYours[mondayOf(d)]
      const weekOnly = toCome && weekly && whose == null && !closed && (wy?.yours != null || !!wy?.hidden)
      // Missing: no forecast at all, not one this person can't see.
      const missing = toCome && whose == null && v.active && !closed && !yoursHidden && !weekOnly
      if (yours == null && pepper == null && !yoursHidden && !missing && !weekOnly) continue
      venueDays[d] = {
        yours, yours_hidden: yoursHidden, pepper, closed, whose, missing, week_only: weekOnly,
        left_out: (!toCome && odd[id]?.[d]) || null,
      }
    }
    const weeks = {}
    for (const m of mondays.filter(w => level[w] === 'week')) {
      const { yours, hidden: yoursHidden } = weekYours[m]
      const figures = daysBetween(m, addDays(m, 6)).map(d => pepperOf[d]?.pepper)
      const pepper = figures.some(p => p == null) ? null : figures.reduce((a, p) => a + p, 0)
      if (yours == null && pepper == null && !yoursHidden) continue
      weeks[m] = { yours, yours_hidden: yoursHidden, pepper, left_out: daysBetween(m, addDays(m, 6)).filter(d => odd[id]?.[d]) }
    }
    if (Object.keys(venueDays).length || Object.keys(weeks).length) out[id] = { days: venueDays, weeks }
  }
  return out
}

/**
 * Days left out of the forecast's accuracy at some venues between two days:
 * { [venue_id]: { [day]: 'unusual' | 'possibly_unusual' } }. Unusual: marked
 * so. Possibly unusual: screened by the venue's latest run (by made_at, of
 * any week: inputs.screened) and marked neither way. Three queries: the
 * marks; the latest run of each venue by id only (no detoast); its screened
 * days.
 */
export async function unusualDays(tx, tenantId, venueIds, from, to) {
  const out = {}
  if (!venueIds.length || from > to) return out
  const [marks, latest] = await Promise.all([
    tx`SELECT venue_id, day::text AS day, kind FROM forecast_day_marks
        WHERE tenant_id = ${tenantId} AND venue_id = ANY(${venueIds}::uuid[]) AND day BETWEEN ${from}::date AND ${to}::date`,
    tx`SELECT DISTINCT ON (venue_id) venue_id, id FROM sales_forecast_proposals
        WHERE tenant_id = ${tenantId} AND venue_id = ANY(${venueIds}::uuid[])
        ORDER BY venue_id, made_at DESC, id DESC`,
  ])
  const screened = latest.length ? await tx`
    SELECT venue_id, inputs -> 'screened' AS screened FROM sales_forecast_proposals
     WHERE tenant_id = ${tenantId} AND id = ANY(${latest.map(r => r.id)}::uuid[])` : []
  const marked = new Set(marks.map(m => m.venue_id + '|' + m.day))
  for (const m of marks) if (m.kind === 'unusual') (out[m.venue_id] ||= {})[m.day] = 'unusual'
  for (const r of screened) {
    for (const d of Array.isArray(r.screened) ? r.screened : []) {
      if (typeof d !== 'string' || d < from || d > to || marked.has(r.venue_id + '|' + d)) continue
      ;(out[r.venue_id] ||= {})[d] = 'possibly_unusual'
    }
  }
  return out
}

/**
 * How far a figure was off on a final day or week, in the Accuracy tab's
 * words ("9% high", "3% low", "Neither high nor low"), through accuracy()
 * and accuracyWords() (rule 12). null without a figure, for a day or week
 * left out of the accuracy, and when the actual is 0 (highLow()).
 */
export function offWords(forecast, actual, { span = 'day', day, leftOut = false } = {}) {
  if (forecast == null || leftOut) return null
  const acc = accuracy([{ day, span, forecast, actual }], {})
  return accuracyWords(acc).high_low
}

// ── Pepper's proposal (F3) ──────────────────────────────────

/** A venue's day marks between two days: { [day]: { kind, reason, by_name, at } }. */
async function dayMarks(tx, tenantId, venueId, from, to) {
  const rows = await tx`
    SELECT day::text AS day, kind, reason, by_name, at FROM forecast_day_marks
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND day BETWEEN ${from}::date AND ${to}::date`
  return Object.fromEntries(rows.map(r => [r.day, { kind: r.kind, reason: r.reason, by_name: r.by_name, at: r.at }]))
}

/** The week's latest run of Pepper's numbers (made at or before `at` when given), or null. */
export async function latestRun(tx, tenantId, venueId, weekStart, at = null) {
  const [run] = await tx`
    SELECT id, week_start::text AS week_start, made_at, made_by_name, quality, inputs, days, notes_id FROM sales_forecast_proposals
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND week_start = ${weekStart}::date
       ${at ? tx`AND made_at <= ${new Date(at)}` : tx``}
     ORDER BY made_at DESC, id DESC LIMIT 1`
  return run || null
}

/**
 * A run as one person sees it (decision D5): each day's figure is the sum of
 * the channels they may see (the day's own figure for someone who sees every
 * channel), with only those channels and their parts. The steps' pounds and
 * the week's steps only for someone who sees every channel (the steps are
 * the venue's whole day); others get the labels and the words of the steps
 * after the base (the base's words name the whole day's takings, last year's
 * and recent weeks'). The judgement's reasons are the model's words, written
 * from every channel's takings like the weekly notes: for every channel
 * only; others get each adjustment's per cent, channel and cause. Cover
 * counts only with Bookings View: the words never hold them. The Local info
 * entries Pepper read (inputs.events) only with Local info View
 * (seesLocalInfo); the weather stays, as the weather step names it anyway.
 * channels: the venue's channels the person may see (readWeek()'s shown),
 * never the person's alone: the one `visible` every reader of a run passes
 * to pepperDayFigure().
 */
export function pepperView(run, { channels, every, seesBookings, seesLocalInfo = true, days, currency = 'GBP' }) {
  if (!run) return null
  const out = {}
  let weekEvery = every
  for (const d of days) {
    const x = run.days?.[d]
    if (!x) { out[d] = null; continue }
    const ch = Object.fromEntries(Object.entries(x.channels || {}).filter(([c]) => channels.includes(c)))
    // The whole day's figures only when the run split the day into no
    // channel this person can't see (a run made while Delivery apps were on
    // holds delivery): pepperDayFigure()'s rule, for the steps and words too.
    const runEvery = every && Object.keys(x.channels || {}).every(c => channels.includes(c))
    if (!runEvery) weekEvery = false
    const figure = pepperDayFigure(x, channels, { every })
    const bk = x.bookings
    // Pepper's judgement (F5): the figure without it, as this person sees it.
    const judged = x.judgement?.length ? x.judgement : null
    const without = !judged || figure == null ? figure : pepperDayFigure(x, channels, { every, before: true })
    out[d] = {
      figure,
      before_judgement: without,
      judgement: judged ? judged.map(j => ({ channel: j.channel, pct: j.pct, reason: runEvery ? j.reason : null, cause: j.cause, pence: runEvery ? j.pence : null })) : null,
      // The recent usual (step 2) names the whole day's takings: for every channel only (F5's review).
      usual: runEvery ? x.usual ?? null : null,
      quality: x.quality,
      quality_words: QUALITY_WORDS[x.quality] || null,
      closed: !!x.closed,
      holiday: x.holiday || null,
      last_year: x.last_year || null,
      flags: x.flags || [],
      // The base step's words name the whole day's takings: kept for every channel only.
      steps: (x.steps || []).map(s => ({
        key: s.key, label: s.label, pence: runEvery ? s.pence : null,
        // The judgement's words name the bookings step's pounds and the model's
        // reasons: without either for a partial view.
        words: runEvery ? s.words : s.key === 'base' ? null : s.key === 'judgement' ? judgementWords(judged.map(j => ({ ...j, reason: null }))) : s.words,
      })),
      channels: ch,
      parts: x.parts ? Object.fromEntries(Object.entries(x.parts).filter(([c]) => channels.includes(c))) : null,
      bookings: bk ? {
        pct: bk.pct ?? null,
        // Whether the step compared covers (the page's pace chip): a venue
        // that usually has too few booked by now has a pct but no pace.
        scaled: !!bk.scaled,
        words: bk.words,
        ...(seesBookings ? { booked: bk.booked ?? null, usual: bk.usual == null ? null : Math.round(bk.usual) } : {}),
        last_year: bk.last_year ? {
          day: bk.last_year.day,
          ...(seesBookings ? { booked: Math.round(bk.last_year.booked), now: bk.booked ?? null } : {}),
        } : null,
      } : null,
      weather: x.weather || null,
      inputs: inputsView(run.inputs?.days?.[d], seesLocalInfo),
    }
  }
  const visible = Object.values(out).filter(Boolean)
  const totals = weekTotals(run.days || {})
  return {
    id: run.id,
    made_at: run.made_at,
    made_by_name: run.made_by_name,
    notes_id: run.notes_id || null,
    quality: run.quality,
    quality_words: QUALITY_WORDS[run.quality] || null,
    currency,
    days: out,
    week: {
      figure: visible.some(x => x.figure != null) ? visible.reduce((a, x) => a + (x.figure || 0), 0) : null,
      steps: weekEvery ? totals.steps : null,
    },
    screened: (run.inputs?.screened || []).filter(d => days.includes(d)),
  }
}

/** A day's inputs as one person sees them: the Local info entries only with Local info View. */
function inputsView(inputs, seesLocalInfo) {
  if (!inputs) return null
  if (seesLocalInfo) return inputs
  const { events, ...rest } = inputs
  return rest
}

/**
 * Everything Pepper reads for a venue's weeks (docs/FORECAST.md 5.2), once:
 * daily sales from HISTORY_DAYS back to yesterday (every channel the venue
 * has, final or not), slots for the share days when a week is by part of
 * the day, the day marks, Local info entries (events, traffic, incidents;
 * the venue's and the group's) and the venue's weather days, which days of
 * the weeks are open, the bookings the bookings step compares, and
 * Pepper's own past figures the bias step measures (pepperPast).
 */
async function proposalInput(tx, tenantId, venue, weekStarts, { now }) {
  const today = venueTradingDay(venue, now)
  const first = weekStarts[0], last = addDays(weekStarts[weekStarts.length - 1], 6)
  const from = addDays(today, -HISTORY_DAYS)
  const yesterday = addDays(today, -1)

  const read = await salesByChannel(tx, tenantId, { venueIds: [venue.id], from, to: yesterday, by: 'day', test: true, now })
  const finalOf = read.final[venue.id] || {}
  const sales = {}
  for (const g of groupSales(read.rows)) {
    sales[g.day] = {
      total: g.sales_pence, channels: g.channels, covers: g.covers, seated_pence: g.seated_pence,
      final: Object.values(finalOf[g.day] || {}).every(isFinal),
    }
  }

  // The level of each week: its figures' if it has any, else the venue's.
  const settings = await venueSettings(tx, tenantId, venue.id)
  const levels = {}
  for (const w of weekStarts) levels[w] = weekLevel(await storedCells(tx, tenantId, venue.id, w), settings.level)
  const active = Object.values(levels).includes('part') ? await activeParts(tx, tenantId, venue.id) : []
  let partSales = {}
  if (active.length) {
    const back = addDays(today, -7 * RECENT_WEEKS)
    const slots = await salesByChannel(tx, tenantId, { venueIds: [venue.id], from: back, to: yesterday, by: 'slot', test: true, now })
    const clock = active.map(p => ({ key: p.id, label: p.name, from: p.starts_at, to: p.ends_at }))
    for (const g of groupSales(slots.rows, { by: 'part', parts: clock })) {
      ;((partSales[g.day] ||= {})[g.part] = g.channels)
    }
  }
  const partKeys = active.length ? [...active.map(p => p.id), REST_PART.key] : null

  const [marks, events, weatherRows, open, startedRow] = await Promise.all([
    dayMarks(tx, tenantId, venue.id, from, yesterday),
    tx`SELECT id, kind, severity, title, starts_on::text AS starts_on, ends_on::text AS ends_on
         FROM local_info_items
        WHERE tenant_id = ${tenantId} AND (venue_id = ${venue.id} OR venue_id IS NULL)
          AND kind IN ('events', 'traffic', 'incidents') AND NOT hidden AND merged_into IS NULL
          AND starts_on <= ${last}::date AND COALESCE(ends_on, starts_on) >= ${from}::date
        ORDER BY starts_on, id`,
    tx`SELECT starts_on::text AS day, data FROM local_info_items
        WHERE tenant_id = ${tenantId} AND venue_id = ${venue.id} AND kind = 'weather' AND NOT hidden AND merged_into IS NULL
          AND starts_on BETWEEN ${addDays(today, -WEATHER_BACKTEST_DAYS - 1)}::date AND ${last}::date
        ORDER BY starts_on, updated_at`,
    openDatesOrNull(tx, tenantId, venue.id, daysBetween(first, last)),
    tx`SELECT min(created_at) AS since FROM bookings WHERE tenant_id = ${tenantId} AND venue_id = ${venue.id}`,
  ])
  const weather = {}
  for (const w of weatherRows) if (w.data && typeof w.data === 'object') weather[w.day] = w.data
  const openSet = open ? new Set(open) : null

  // Bookings: the weeks and the 26 weeks before them (the days compared
  // with, and booked shares), and last year's matched days.
  const opts = { timezone: venue.timezone, day_starts_at: venue.day_starts_at }
  const lyDays = daysBetween(first, last).flatMap(d => [lastYearMatch(d).day, addDays(d, -LAST_YEAR_DAYS)]).sort()
  const recentFrom = addDays(first, -7 * Math.max(26, BOOKING_WEEKS, SHARE_WEEKS, RECENT_WEEKS))
  const [recent, lastYear] = await Promise.all([
    bookingRows(tx, tenantId, venue.id, recentFrom, last, opts),
    lyDays[lyDays.length - 1] < recentFrom
      ? bookingRows(tx, tenantId, venue.id, addDays(lyDays[0], -7), addDays(lyDays[lyDays.length - 1], 7), opts)
      : [],
  ])

  // The bias step (5.4 step 8): Pepper's figure before it (before_bias) on
  // each of the last BIAS_WEEKS weeks' days, from the run it had when the day
  // started. A day of the weeks already past is cut at itself, so the days
  // back from the first week's Monday are read too.
  const pastFrom = addDays(first < today ? first : today, -BIAS_WEEKS * 7)
  const pastDays = pastFrom <= yesterday ? daysBetween(pastFrom, yesterday) : []
  const asOf = await pepperAsOf(tx, tenantId, venue.id, pastDays, Object.fromEntries(pastDays.map(d => [d, dayStart(venue, d)])))
  const pepperPast = Object.fromEntries(pastDays.filter(d => asOf[d]).map(d => [d, asOf[d].before_bias]))

  return {
    today, now,
    currency: venue.currency || 'GBP',
    pepperPast,
    test_sales: read.rows.some(r => (r.test_pence || 0) > 0),
    sales, marks: Object.fromEntries(Object.entries(marks).map(([d, m]) => [d, m.kind])),
    events, weather,
    open: openSet ? Object.fromEntries(daysBetween(first, last).map(d => [d, openSet.has(d)])) : null,
    bookings: [...recent, ...lastYear],
    since: startedRow[0]?.since ?? null,
    partSales,
    weeks: weekStarts.map(w => ({ weekStart: w, parts: levels[w] === 'part' && partKeys ? partKeys : null })),
  }
}

/**
 * The latest notes of a kind (F5: 'week' or 'review') for each of some weeks
 * of a venue: { [weekStart]: { id, week_start, kind, made_at, made_by_name,
 * body, left_out, error } } (a week without any: missing).
 */
export async function latestNotesOf(tx, tenantId, venueId, weekStarts, kind) {
  if (!weekStarts.length) return {}
  const rows = await tx`
    SELECT DISTINCT ON (week_start) id, week_start::text AS week_start, kind, made_at, made_by_name, body, left_out, error
      FROM sales_forecast_notes
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = ${kind}
       AND week_start = ANY(${weekStarts}::date[])
     ORDER BY week_start, made_at DESC, id DESC`
  return Object.fromEntries(rows.map(r => [r.week_start, r]))
}

/**
 * Pepper's numbers for some of a venue's weeks, read once and kept: one run
 * a week with figures (docs/FORECAST.md 4.1; a week with none is not kept
 * and answers its reason). venue: { id, name, timezone, currency,
 * day_starts_at }, or an id. -> [{ week_start, run (latestRun() shape) |
 * null, quality, reason }]
 */
export async function proposeWeeks(tx, tenantId, { venue, weekStarts, now = new Date(), byName = null }) {
  const v = typeof venue === 'string' ? await venueRow(tx, tenantId, venue) : venue
  const { input, results, notes } = await workOutWeeks(tx, tenantId, v, weekStarts, now)
  const out = []
  for (const [i, r] of results.entries()) {
    const weekStart = weekStarts[i]
    if (r.quality === 'none') { out.push({ week_start: weekStart, run: null, quality: 'none', reason: r.reason }); continue }
    const [run] = await tx`
      INSERT INTO sales_forecast_proposals (tenant_id, venue_id, week_start, made_at, made_by_name, quality, inputs, days, notes_id)
      VALUES (${tenantId}, ${v.id}, ${weekStart}::date, ${new Date(now)}, ${byName}, ${r.quality}, ${tx.json({ ...r.inputs, test_sales: input.test_sales })}, ${tx.json(r.days)},
              ${notes[weekStart]?.body?.adjustments?.length ? notes[weekStart].id : null})
      RETURNING id, week_start::text AS week_start, made_at, made_by_name, quality, inputs, days, notes_id`
    out.push({ week_start: weekStart, run, quality: r.quality, reason: null })
  }
  return out
}

/** The weeks' figures worked out and not kept: { input, results: proposeWeeks()'s (shared), notes }. */
async function workOutWeeks(tx, tenantId, v, weekStarts, now) {
  const input = await proposalInput(tx, tenantId, v, weekStarts, { now })
  // Pepper's judgement (F5, 5.9): each week takes the adjustments its latest
  // weekly notes kept, until newer notes replace them.
  const notes = await latestNotesOf(tx, tenantId, v.id, weekStarts, 'week')
  input.judgement = weekStarts.flatMap(w => notes[w]?.body?.adjustments || [])
  return { input, results: proposeNumbers(input, input.weeks), notes }
}

// A kept run this fresh is the day's forecast for whoever plans by it (the nightly run is a day old at most).
const OUTLOOK_FRESH_MS = 30 * 3600000

/**
 * Pepper's sales figures for some days ahead and what the venue sold on some
 * days behind, for planning by them (the suggested order,
 * services/stockForecastSvc.js): the latest run of each week when it is
 * fresh, else worked out now and not kept, so reading it never makes a run.
 * Every channel, for sums inside the service only: a caller shows shares,
 * never these pounds.
 * -> { ahead: { [day]: { figure, channels, quality, closed, holiday, steps: [{ key, pence }] } | null },
 *      sold: { [day]: { [channel]: pence } }, traded: [day, ...] (days with sales that weren't all the till's test sales) }
 */
export async function salesOutlookFor(tx, tenantId, { venueId, days, from, to, now = new Date() }) {
  const v = await venueRow(tx, tenantId, venueId)
  const weekStarts = [...new Set(days.map(mondayOf))].sort()
  const found = {}
  for (const w of weekStarts) {
    const run = await latestRun(tx, tenantId, venueId, w, now)
    if (run && new Date(now) - new Date(run.made_at) < OUTLOOK_FRESH_MS) found[w] = run.days
  }
  const missing = weekStarts.filter(w => !found[w])
  if (missing.length) {
    const { results } = await workOutWeeks(tx, tenantId, v, missing, now)
    missing.forEach((w, i) => { found[w] = results[i].days })
  }
  const ahead = Object.fromEntries(days.map(d => {
    const x = found[mondayOf(d)]?.[d]
    return [d, x ? {
      figure: x.figure ?? null, channels: x.channels || {}, quality: x.quality, closed: !!x.closed,
      holiday: x.holiday ? { name: x.holiday.name } : null, steps: (x.steps || []).map(s => ({ key: s.key, pence: s.pence })),
    } : null]
  }))
  const read = await salesByChannel(tx, tenantId, { venueIds: [venueId], from, to, by: 'day', test: true, now })
  const by = groupSales(read.rows)
  return {
    ahead, sold: Object.fromEntries(by.map(g => [g.day, g.channels])),
    traded: by.filter(g => g.sales_pence - (g.test_pence || 0) > 0).map(g => g.day),
  }
}

/**
 * One week (the page's Make Pepper's figures). ahead: only this week to
 * PROPOSE_WEEKS_AHEAD weeks ahead (proposeWindow()), else 400.
 */
export async function proposeWeek(tx, tenantId, { venue, weekStart, now = new Date(), byName = null, ahead = false }) {
  const v = typeof venue === 'string' ? await venueRow(tx, tenantId, venue) : venue
  if (ahead) {
    const w = proposeWindow(venueTradingDay(v, now))
    if (weekStart < w.first || weekStart > w.last) throw httpError(400, `Pepper makes figures for this week and the next ${PROPOSE_WEEKS_AHEAD} weeks`)
  }
  return (await proposeWeeks(tx, tenantId, { venue: v, weekStarts: [weekStart], now, byName }))[0]
}

/**
 * A venue's closed days from the day before a week to the day after it
 * (the judgement's closure cause, 5.9, reaches over the week's edges):
 * { [day]: bool }, none closed for a venue with no weekly schedule.
 */
export async function closedAround(tx, tenantId, venueId, weekStart) {
  const days = daysBetween(addDays(weekStart, -1), addDays(weekStart, 7))
  const open = await openDatesOrNull(tx, tenantId, venueId, days)
  return Object.fromEntries(days.map(d => [d, open ? !open.includes(d) : false]))
}

/** The weeks Make Pepper's figures takes, from the venue's trading day: { first, last } Mondays. */
export function proposeWindow(today) {
  const first = mondayOf(today)
  return { first, last: addDays(first, 7 * PROPOSE_WEEKS_AHEAD) }
}

/** The weeks the nightly run makes, from the venue's trading day: this week's Monday and next. */
export const nightlyWeeks = today => [mondayOf(today), addDays(mondayOf(today), 7)]

const LONG_DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
/** A day in words: "Monday 25 January". */
export const longDayWords = ymd => LONG_DAY.format(new Date(ymd + 'T12:00:00Z')).replace(',', '')

/**
 * Why a week has no figures of Pepper's when it is outside the weeks Pepper
 * makes (the week's answer's proposal, readWeek()): a past week, or one
 * beyond PROPOSE_WEEKS_AHEAD with the day it can be made from. Null in the
 * window, where the caller's own words stand (outstanding 235).
 */
export function windowWords(proposal) {
  if (!proposal) return null
  if (proposal.past) return 'Pepper made no figures for this week.'
  if (proposal.can_propose) return null
  // "The current week": on a week ahead, "this week" is the week asked about.
  return `Pepper makes figures for the current week and the next ${proposal.weeks_ahead} weeks only: it can make this week's from ${longDayWords(proposal.offered_from)}.`
}

/**
 * Pepper's figure for each day as it stood at a moment: the day in the
 * latest run of its week made at or before it (runs are never changed).
 * at: one moment for every day, or { [day]: moment } (a day without one:
 * null), e.g. each day's start (dayStart()) or when the manager last
 * changed their figure. A thin wrapper on pepperAsOfMany().
 * -> { [day]: { figure, before_bias, channels, parts, before_judgement,
 *      channels_before_judgement, judged (the run had judgement on the day),
 *      quality, closed, run_id, made_at } | null }
 */
export async function pepperAsOf(tx, tenantId, venueId, days, at) {
  const perDay = at != null && typeof at === 'object' && !(at instanceof Date)
  const asked = days.filter(d => (perDay ? at[d] != null : at != null))
  const found = await pepperAsOfMany(tx, tenantId, asked.map(d => ({ venue_id: venueId, day: d, at: perDay ? at[d] : at })))
  const byDay = new Map(asked.map((d, i) => [d, found[i]]))
  return Object.fromEntries(days.map(d => [d, byDay.get(d) || null]))
}

/**
 * pepperAsOf() for many venues and days in one query: probes [{ venue_id,
 * day, at }] -> [pepperAsOf()'s day answer | null], in the probes' order.
 * The LATERAL picks each probe's run by id only (made_at DESC, id DESC:
 * id is not in the index sales_forecast_proposals_week, so Postgres sorts
 * what it projects) and the run's days are read once, joined back by id:
 * one detoast a probe, not one for every run of the week.
 */
export async function pepperAsOfMany(tx, tenantId, probes) {
  if (!probes.length) return []
  const rows = await tx`
    SELECT q.i::int AS i, p.id, p.made_at, p.days -> q.day::text AS x
      FROM unnest(${probes.map(p => p.venue_id)}::uuid[], ${probes.map(p => p.day)}::date[],
                  ${probes.map(p => new Date(p.at).toISOString())}::timestamptz[]) WITH ORDINALITY AS q(venue_id, day, at, i)
      CROSS JOIN LATERAL (
        SELECT r.id FROM sales_forecast_proposals r
         WHERE r.tenant_id = ${tenantId} AND r.venue_id = q.venue_id
           AND r.week_start = date_trunc('week', q.day)::date AND r.made_at <= q.at
         ORDER BY r.made_at DESC, r.id DESC LIMIT 1) l
      JOIN sales_forecast_proposals p ON p.id = l.id AND p.tenant_id = ${tenantId}`
  const out = probes.map(() => null)
  for (const r of rows) {
    const x = r.x
    if (!x || x.figure == null) continue
    out[r.i - 1] = {
      figure: x.figure, before_bias: x.before_bias ?? x.figure, channels: x.channels || {}, parts: x.parts || null,
      // Pepper's figure without its judgement (F5): the same where it had none.
      before_judgement: x.before_judgement ?? x.figure, channels_before_judgement: x.channels_before_judgement || x.channels || {},
      judged: !!x.judgement?.length,
      quality: x.quality, closed: !!x.closed, run_id: r.id, made_at: r.made_at,
    }
  }
  return out
}

/**
 * Mark a past day (docs/FORECAST.md 5.5): 'unusual' leaves it out of
 * Pepper's history, 'ordinary' puts back a day the screen called possibly
 * unusual (and one a short warning entry left out). Only a day before the
 * venue's trading day now.
 */
export async function markDay(tx, tenantId, venueId, day, { kind, reason = null, byName, now = new Date() }) {
  const venue = await venueRow(tx, tenantId, venueId)
  if (day >= venueTradingDay(venue, now)) throw httpError(400, 'Only a day that has ended can be marked')
  const [row] = await tx`
    INSERT INTO forecast_day_marks (tenant_id, venue_id, day, kind, reason, by_name, at)
    VALUES (${tenantId}, ${venueId}, ${day}::date, ${kind}, ${reason || null}, ${byName}, now())
    ON CONFLICT (venue_id, day) DO UPDATE
       SET kind = EXCLUDED.kind, reason = EXCLUDED.reason, by_name = EXCLUDED.by_name, at = now()
     WHERE forecast_day_marks.tenant_id = EXCLUDED.tenant_id
    RETURNING day::text AS day, kind, reason, by_name, at`
  if (!row) throw httpError(404, 'Venue not found')
  return row
}

/** Take a day's mark off. -> whether there was one. */
export async function unmarkDay(tx, tenantId, venueId, day) {
  const gone = await tx`DELETE FROM forecast_day_marks WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND day = ${day}::date RETURNING day`
  return gone.length > 0
}

// ── Accuracy (F4) ───────────────────────────────────────────

/** The periods the Accuracy tab offers, in weeks. */
export const ACCURACY_WEEKS = [4, 8, 12]
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const weekdayOf = ymd => (new Date(ymd + 'T00:00:00Z').getUTCDay() + 6) % 7

/** accuracy()'s measures with their words, without the lists. */
const measure = (acc, currency) => ({
  span: acc.span, compared: acc.compared, not_entered: acc.not_entered, closed: acc.closed, unusual: acc.unusual,
  forecast: acc.forecast, actual: acc.actual, off_by: acc.off_by, off_by_pence: acc.off_by_pence,
  high_low: acc.high_low, close: acc.close, words: accuracyWords(acc, currency),
})

/**
 * A venue's accuracy over the last `weeks` weeks (docs/FORECAST.md 7): the
 * weeks ending with the one that holds yesterday (that one so far), up to
 * yesterday. Nothing is stored: the actual is salesByChannel()'s, live.
 * channels: the channels the person may see (every figure is their sum, as
 * on the week, decision D5).
 *   - Only days final on every channel the person sees are compared; the
 *     others are listed in waiting with each channel's reason (7.3).
 *   - Days marked unusual, and days the latest run's screen called possibly
 *     unusual that nobody has marked since, are left out, and so is a
 *     weekly figure's week holding one (accuracy()'s unusual).
 *   - Pepper's record: each day against Pepper's figure in the latest run
 *     made before the day started (pepperAsOf() at dayStart()).
 *   - The manager's record: each figure as stored (it can't change once its
 *     day, or its week at Weekly, started): a day's total, or its channel
 *     figures (parts added up) by channel and in total; a weekly figure
 *     against its whole week, once all seven days are final.
 *   - Head to head: each figure of the manager's against Pepper's in the
 *     latest run made by the time they last changed it (the latest
 *     updated_at of its cells); a weekly figure against the sum of that
 *     run's seven days. None when Pepper had no run by then.
 * -> { venue, weeks, from, to, today, channels: [{ key, label }],
 *      sees_every, pepper, yours, head_to_head: { pepper, yours } (each
 *      measure(): accuracy()'s measures and accuracyWords()),
 *      without_judgement (F5: Pepper's at the day's start before its
 *      judgement step, measure() with judged_days, the compared days
 *      judgement moved), learning (F5: the latest weekly notes' "what I have
 *      been getting wrong": { text, made_at, week_start } | { hidden } | null),
 *      by_week: [{ week_start, so_far, level, pepper, yours }],
 *      by_weekday: [{ weekday (0 Monday), label, pepper, yours }],
 *      by_channel: [{ key, label, pepper, yours }] (accuracy()'s channel
 *      measures; yours null without figures by channel),
 *      misses: [{ day, week_start, actual, pepper: { forecast, miss } | null,
 *      yours: ... | null, pepper_at }] the MISSES_SHOWN days missed most in
 *      pounds by either, pepper_at the day's start (to open the day detail
 *      with Pepper's run then), waiting: [{ day, reasons: [{ channel,
 *      label, why }] }], possibly_unusual: [{ day, actual }], marks: [{ day,
 *      kind, reason, by_name, at, actual, final (every channel in: else the
 *      actual is what has come in so far, 0 when nothing has) }],
 *      includes_test_sales }
 */
export async function readAccuracy(tx, tenantId, venueId, { weeks = 8, channels, now = new Date() }) {
  const venue = await venueRow(tx, tenantId, venueId)
  const currency = venue.currency || 'GBP'
  const today = venueTradingDay(venue, now)
  const to = addDays(today, -1)
  const lastWeek = mondayOf(to)
  const from = addDays(lastWeek, -7 * (weeks - 1))
  const days = daysBetween(from, to)
  const weekStarts = Array.from({ length: weeks }, (_, i) => addDays(from, 7 * i))
  const has = (await venueChannels(tx, tenantId, [venueId]))[venueId] || ['till', 'online']
  const every = seesEvery(channels, has)
  const shown = has.filter(ch => channels.includes(ch))
  const settings = await venueSettings(tx, tenantId, venueId)

  // The actual, live: a late sync or a reopened check corrects the record.
  const read = await salesByChannel(tx, tenantId, { venueIds: [venueId], from, to, by: 'day', channels, now, test: true })
  const systems = [...new Set(read.rows.filter(r => r.system).map(r => r.system))]
  const actual = {}
  for (const g of groupSales(read.rows)) actual[g.day] = { total: g.sales_pence, channels: g.channels }
  const act = d => actual[d]?.total ?? 0
  const actCh = (d, ch) => actual[d]?.channels?.[ch] ?? 0
  const finalMarks = read.final[venueId] || {}
  const final = {}
  const waiting = []
  for (const d of days) {
    const wait = Object.entries(finalMarks[d] || {}).filter(([ch, v]) => channels.includes(ch) && !isFinal(v))
    final[d] = !wait.length
    if (wait.length) waiting.push({ day: d, reasons: wait.map(([ch, why]) => ({ channel: ch, label: channelLabel(ch, systems), why })) })
  }

  // Unusual days: marked so, or screened possibly unusual by the latest run
  // and marked neither way since (unusualDays(), as the calendar reads them).
  const marks = await dayMarks(tx, tenantId, venueId, from, to)
  const odd = (await unusualDays(tx, tenantId, [venueId], from, to))[venueId] || {}
  const screened = Object.keys(odd).filter(d => odd[d] === 'possibly_unusual').sort()
  const unusual = new Set(Object.keys(odd))

  // Pepper's figures as this person sees them (pepperDayFigure(), D5).
  const pepperFigure = x => pepperDayFigure(x, shown, { every })
  const starts = Object.fromEntries(days.map(d => [d, dayStart(venue, d)]))
  const atStart = await pepperAsOf(tx, tenantId, venueId, days, starts)
  const finalDays = days.filter(d => final[d])
  const pepperRows = finalDays.map(d => {
    const x = atStart[d]
    return {
      day: d, span: 'day', forecast: pepperFigure(x), actual: act(d),
      ...(x ? { channels: Object.fromEntries(shown.map(ch => [ch, { forecast: x.channels?.[ch] ?? 0, actual: actCh(d, ch) }])) } : {}),
    }
  })
  // Pepper without its judgement (F5, 7.4): the same days at the figure
  // before the judgement step, so judgement's worth shows.
  const plainFigure = x => pepperDayFigure(x, shown, { every, before: true })
  const plainRows = finalDays.map(d => ({ day: d, span: 'day', forecast: plainFigure(atStart[d]), actual: act(d) }))
  const judgedDays = finalDays.filter(d => atStart[d]?.judged && !unusual.has(d))

  // The manager's figures, as stored, the person's channels only.
  const stored = await tx`
    SELECT span, day::text AS day, part_id, channel, amount_pence, updated_at FROM sales_forecasts
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
       AND day BETWEEN ${from}::date AND ${addDays(lastWeek, 6)}::date
     ORDER BY day, span, channel`
  const mine = stored.filter(c => (c.channel === 'all' ? every : channels.includes(c.channel)))
  const latestOf = cells => cells.reduce((m, c) => (m == null || new Date(c.updated_at) > m ? new Date(c.updated_at) : m), null)
  const byChannel = cells => {
    if (cells.some(c => c.channel === 'all')) return null
    const out = {}
    for (const c of cells) out[c.channel] = (out[c.channel] || 0) + (Number(c.amount_pence) || 0)
    return Object.keys(out).length ? out : null
  }
  const channelRows = (ch, actualOf) =>
    (ch ? { channels: Object.fromEntries(Object.entries(ch).map(([k, f]) => [k, { forecast: f, actual: actualOf(k) }])) } : {})
  const yourRows = []
  const levels = {}
  const enteredAt = {} // { [row day]: when the figure was last changed }
  for (const w of weekStarts) {
    const level = weekLevel(stored.filter(c => mondayOf(c.day) === w), settings.level)
    levels[w] = level
    const cells = mine.filter(c => mondayOf(c.day) === w)
    if (level === 'week') {
      const weekDays = daysBetween(w, addDays(w, 6))
      if (weekDays.some(d => d > to || !final[d])) continue
      yourRows.push({
        day: w, span: 'week',
        forecast: forecastSum(cells, { visible: channels, seesEvery: every }),
        actual: weekDays.reduce((a, d) => a + act(d), 0),
        ...channelRows(byChannel(cells), k => weekDays.reduce((a, d) => a + actCh(d, k), 0)),
      })
      if (cells.length) enteredAt[w] = latestOf(cells)
      continue
    }
    for (const d of finalDays.filter(x => mondayOf(x) === w)) {
      const dc = cells.filter(c => c.day === d)
      yourRows.push({
        day: d, span: 'day', forecast: forecastSum(dc, { visible: channels, seesEvery: every }), actual: act(d),
        ...channelRows(byChannel(dc), k => actCh(d, k)),
      })
      if (dc.length) enteredAt[d] = latestOf(dc)
    }
  }

  // Head to head: Pepper as it stood when the manager last changed the figure.
  const rowDays = r => (r.span === 'week' ? daysBetween(r.day, addDays(r.day, 6)) : [r.day])
  const h2hAt = {}
  for (const r of yourRows) {
    if (r.forecast == null || !enteredAt[r.day]) continue
    for (const d of rowDays(r)) h2hAt[d] = enteredAt[r.day]
  }
  const atEntry = await pepperAsOf(tx, tenantId, venueId, Object.keys(h2hAt).sort(), h2hAt)
  const h2hRows = yourRows.filter(r => r.forecast != null && enteredAt[r.day]).map(r => {
    const xs = rowDays(r).map(d => atEntry[d])
    const pepper = xs.some(x => x == null) ? null : xs.reduce((a, x) => a + pepperFigure(x), 0)
    return {
      day: r.day, span: r.span, actual: r.actual, yours: r.forecast, pepper,
      ...(r.channels && pepper != null ? {
        channels: Object.fromEntries(Object.entries(r.channels).map(([ch, c]) => [ch, {
          actual: c.actual, yours: c.forecast, pepper: xs.reduce((a, x) => a + (x.channels?.[ch] || 0), 0),
        }])),
      } : {}),
    }
  })

  const opts = { unusual }
  const pepperAcc = accuracy(pepperRows, { ...opts, top: Infinity })
  const plainAcc = accuracy(plainRows, opts)
  // What Pepper has been getting wrong: the latest weekly notes' learning.
  const [lastNotes] = await tx`
    SELECT id, week_start::text AS week_start, kind, made_at, made_by_name, body FROM sales_forecast_notes
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = 'week' AND COALESCE(body ->> 'learning', '') <> ''
     ORDER BY made_at DESC, id DESC LIMIT 1`
  const learnt = notesView(lastNotes, { every, channels })
  const yoursAcc = accuracy(yourRows, { ...opts, top: Infinity })
  const h2h = headToHead(h2hRows, opts)

  // The days missed most in pounds, by either (a weekly figure has no day).
  const missed = new Map()
  for (const [who, list] of [['pepper', pepperAcc.misses], ['yours', yoursAcc.misses.filter(m => m.span === 'day')]]) {
    for (const m of list) {
      const e = missed.get(m.day) || {
        day: m.day, week_start: mondayOf(m.day), actual: m.actual, pepper: null, yours: null, pepper_at: starts[m.day].toISOString(),
      }
      e[who] = { forecast: m.forecast, miss: m.miss }
      missed.set(m.day, e)
    }
  }
  const worst = e => Math.max(Math.abs(e.pepper?.miss || 0), Math.abs(e.yours?.miss || 0))
  const misses = [...missed.values()].sort((a, b) => worst(b) - worst(a) || (a.day < b.day ? -1 : 1)).slice(0, MISSES_SHOWN)

  return {
    venue: { id: venue.id, name: venue.name, timezone: venue.timezone || 'Europe/London', currency },
    weeks, from, to, today,
    channels: shown.map(key => ({ key, label: channelLabel(key, systems) })),
    sees_every: every,
    pepper: measure(pepperAcc, currency),
    // Pepper's figure at the day's start without its judgement (F5), and on how many compared days judgement moved it.
    without_judgement: { ...measure(plainAcc, currency), judged_days: judgedDays.length },
    learning: learnt ? (learnt.hidden
      ? { hidden: true, made_at: learnt.made_at, week_start: learnt.week_start }
      : { text: learnt.learning, made_at: learnt.made_at, week_start: learnt.week_start, made_by_name: learnt.made_by_name }) : null,
    yours: measure(yoursAcc, currency),
    head_to_head: { pepper: measure(h2h.pepper, currency), yours: measure(h2h.yours, currency) },
    by_week: weekStarts.map(w => ({
      week_start: w,
      so_far: addDays(w, 6) > to,
      level: levels[w],
      pepper: measure(accuracy(pepperRows.filter(r => mondayOf(r.day) === w), opts), currency),
      yours: measure(accuracy(yourRows.filter(r => mondayOf(r.day) === w), opts), currency),
    })),
    by_weekday: WEEKDAYS.map((label, i) => ({
      weekday: i,
      label,
      pepper: measure(accuracy(pepperRows.filter(r => weekdayOf(r.day) === i), opts), currency),
      yours: measure(accuracy(yourRows.filter(r => r.span === 'day' && weekdayOf(r.day) === i), opts), currency),
    })),
    by_channel: shown.map(key => ({
      key,
      label: channelLabel(key, systems),
      pepper: pepperAcc.channels[key] || null,
      yours: yoursAcc.channels[key] || null,
    })),
    misses,
    waiting,
    possibly_unusual: screened.map(d => ({ day: d, actual: act(d) })),
    marks: Object.keys(marks).sort().map(d => ({ day: d, ...marks[d], actual: act(d), final: final[d] })),
    includes_test_sales: read.rows.some(r => (r.test_pence || 0) > 0),
  }
}

// ── The nightly job ─────────────────────────────────────────

export const localNow = (tz, at = new Date()) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: tz || 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(at)).map(p => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

/**
 * The nightly run (docs/FORECAST.md 5.10; jobs/sales-forecast.js, every 15
 * minutes in every API process). System mode lists the venues of active
 * groups with the forecast module on; each venue whose local time is past
 * RUN_AFTER claims its local date with one statement, which also works for
 * a venue whose settings were never saved (no row yet), so two sweeps at
 * once run a venue once. It then makes a run for this week and next, in the
 * venue's group. A failure goes into proposal_error (a good run clears it);
 * it never touches the manager's figures. venueIds narrows the sweep (tests).
 * -> how many venues ran.
 */
export async function sweepSalesForecast(log, { at = new Date(), venueIds = null } = {}) {
  const venues = await systemSql`
    SELECT v.id, v.tenant_id, v.name, v.timezone, v.currency, ps.day_starts_at
      FROM venues v
      JOIN tenants t ON t.id = v.tenant_id AND t.is_active
      LEFT JOIN pos_settings ps ON ps.venue_id = v.id AND ps.tenant_id = v.tenant_id
     WHERE v.is_active
       AND COALESCE((SELECT m.is_enabled FROM tenant_modules m WHERE m.tenant_id = v.tenant_id AND m.module_key = 'forecast'), true)
       ${venueIds ? systemSql`AND v.id = ANY(${venueIds}::uuid[])` : systemSql``}
     ORDER BY v.tenant_id, v.id`
  let ran = 0
  for (const v of venues) {
    const local = localNow(v.timezone, at)
    if (local.time < RUN_AFTER) continue
    const [claimed] = await withTenant(v.tenant_id, tx => tx`
      INSERT INTO forecast_venue_settings (tenant_id, venue_id, proposed_on) VALUES (${v.tenant_id}, ${v.id}, ${local.date}::date)
      ON CONFLICT (venue_id) DO UPDATE SET proposed_on = EXCLUDED.proposed_on
       WHERE forecast_venue_settings.proposed_on IS DISTINCT FROM EXCLUDED.proposed_on
      RETURNING venue_id`)
    if (!claimed) continue
    ran++
    let error = null
    try {
      await withTenant(v.tenant_id, tx => proposeWeeks(tx, v.tenant_id, { venue: v, weekStarts: nightlyWeeks(venueTradingDay(v, at)), now: at }))
    } catch (e) {
      error = String(e?.message || e).slice(0, 500) || 'The run failed'
    }
    await withTenant(v.tenant_id, tx => tx`
      UPDATE forecast_venue_settings SET proposal_error = ${error}
       WHERE venue_id = ${v.id} AND tenant_id = ${v.tenant_id}`).catch(e => log?.warn?.({ err: e?.message }, 'Sales forecast run result not kept'))
    if (error) log?.warn?.({ venueId: v.id, error }, 'Sales forecast run failed')
  }
  return ran
}
