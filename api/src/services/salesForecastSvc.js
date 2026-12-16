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
//   readWeek(tx, tenantId, venueId, weekStart, { channels, now })
//   saveWeek(tx, tenantId, venueId, weekStart, body, { channels, byName, now })
//   calendarForecasts(tx, tenantId, venues, from, to, { channels })
//                                               the manager's figure of each day
//                                               to come, for the calendar
//
// Who sees what (decision D5): every figure is the sum of the channels the
// person may see (visibleChannels()); a total typed as 'all' only for people
// who see every channel of the venue. A save replaces only the cells of the
// caller's channels: the others' are kept as they are.
//
// When figures stop changing (D6): a figure can change until its day starts
// (venueTradingDay(venue, now) >= day; a week's figure when its Monday does).

import { venueTradingDay } from './stockSvc.js'
import { salesByChannel, daysBetween } from './channelSalesSvc.js'
import { httpError } from '../middleware/error.js'
import { addDays, mondayOf } from '../../../shared/reports/period.js'
import {
  CHANNELS, STARTING_PARTS, groupSales, partsProblem, partKey, placeKey, cellKey, forecastSum,
  channelLabel, isFinal,
} from '../../../shared/channelSales.js'

export const LEVELS = ['day', 'part', 'week']
export const DEFAULT_SETTINGS = { level: 'day', delivery_from_recon: false, pepper_notes: true }
// Last year's day: the same weekday 52 weeks back. Holidays matched by name
// come with Pepper's proposal (F3, docs/FORECAST.md 5.3).
export const LAST_YEAR_DAYS = 364

const hhmm = t => (t == null ? null : String(t).slice(0, 5))
const DAY_WORDS = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** A day in words: "Mon 21 Dec". */
export const dayWords = ymd => DAY_WORDS.format(new Date(ymd + 'T00:00:00Z')).replace(',', '')

// ── Settings ────────────────────────────────────────────────

/** A venue's forecast settings, the defaults where it has no row. */
export async function venueSettings(tx, tenantId, venueId) {
  const [row] = await tx`
    SELECT level, delivery_from_recon, pepper_notes, updated_at, updated_by_name
      FROM forecast_venue_settings WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
  return row ? { ...row, saved: true } : { ...DEFAULT_SETTINGS, updated_at: null, updated_by_name: null, saved: false }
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
    const why = !s.is_active ? 'Switched off in Cash Recon'
      : s.exclude_from_recon ? 'Left out of the reconciliation in Cash Recon'
      : s.counts_as_sales === false ? 'Not counted as sales in Cash Recon'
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
 * every venue"). Each venue's parts are saved as saveParts() does, so a part
 * there with figures is archived rather than lost. Answers the venues done.
 */
export async function copySettings(tx, tenantId, fromVenueId, toVenueIds, byName) {
  const settings = await venueSettings(tx, tenantId, fromVenueId)
  const parts = (await activeParts(tx, tenantId, fromVenueId)).map(({ name, starts_at, ends_at }) => ({ name, starts_at, ends_at }))
  const done = []
  for (const venueId of toVenueIds) {
    if (venueId === fromVenueId) continue
    await saveParts(tx, tenantId, venueId, parts)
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
 * them, and any channel the venue's forecast already has figures for.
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
           COALESCE(fs.delivery_from_recon, false) AS delivery,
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

async function venueRow(tx, tenantId, venueId) {
  const [v] = await tx`
    SELECT v.id, v.name, v.timezone, v.currency, ps.day_starts_at
      FROM venues v
      LEFT JOIN pos_settings ps ON ps.venue_id = v.id AND ps.tenant_id = v.tenant_id
     WHERE v.id = ${venueId} AND v.tenant_id = ${tenantId}`
  if (!v) throw httpError(404, 'Venue not found')
  return v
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
  return { days: out, systems: [...new Set(read.rows.filter(r => r.system).map(r => r.system))] }
}

/**
 * A venue's week for the Forecast page (docs/FORECAST.md 8.2). channels: the
 * channels the person may see (never empty: the route refuses that first).
 * Answers { venue, week_start, days, today, level, venue_level, parts,
 * channels: [{ key, label }], venue_channels, sees_every, started,
 * cells (the figures the person may see), totals_kept (cells keys of a total
 * typed by someone who sees every channel, which this person can't see or
 * change), hidden_kept (how many figures of channels they can't see are
 * kept), actual, last_year, last_save }.
 */
export async function readWeek(tx, tenantId, venueId, weekStart, { channels, now = new Date() }) {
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

  const ly = addDays(weekStart, -LAST_YEAR_DAYS)
  const [actual, lastYear] = await Promise.all([
    salesOfDays(tx, tenantId, venueId, weekStart, addDays(weekStart, 6), { channels, parts: level === 'part' ? parts : null, now }),
    salesOfDays(tx, tenantId, venueId, ly, addDays(ly, 6), { channels, parts: level === 'part' ? parts : null, now }),
  ])
  const systems = [...new Set([...actual.systems, ...lastYear.systems])]
  const shown = has.filter(ch => channels.includes(ch))
  const save = await lastSave(tx, tenantId, venueId, weekStart)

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
    week_started: weekStart <= today,
    cells: mine.map(c => ({
      span: c.span, day: c.day, part_id: c.part_id, channel: c.channel, amount_pence: c.amount_pence,
      updated_at: c.updated_at, updated_by_name: c.updated_by_name,
    })),
    totals_kept: totalsKept,
    hidden_kept: hiddenKept,
    actual: actual.days,
    last_year: Object.fromEntries(days.map((d, i) => [d, { day: addDays(ly, i), ...(lastYear.days[addDays(ly, i)] || { total_pence: 0, channels: {}, final: true }) }])),
    last_save: save ? { id: save.id, at: save.at, by_name: save.by_name, via: save.via } : null,
  }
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
 * The manager's figure of each day to come (after the venue's trading day
 * now) at some venues, as the person sees it (forecastSum()): a day's own
 * figure, else its parts added up. Weekly figures have no day, so they show
 * nothing here (Pepper's daily figures fill such days from F3).
 * venues: { [venue_id]: { today } } as the reader answers. Answers
 * { [venue_id]: { [day]: pence } }.
 */
export async function calendarForecasts(tx, tenantId, venues, from, to, { channels }) {
  const ids = Object.keys(venues)
  if (!ids.length) return {}
  const rows = await tx`
    SELECT venue_id, span, day::text AS day, channel, amount_pence FROM sales_forecasts
     WHERE tenant_id = ${tenantId} AND venue_id = ANY(${ids}::uuid[]) AND span IN ('day', 'part')
       AND day BETWEEN ${from}::date AND ${to}::date`
  if (!rows.length) return {}
  const has = await venueChannels(tx, tenantId, ids)
  const by = new Map()
  for (const r of rows) {
    if (r.day <= venues[r.venue_id].today) continue
    const key = r.venue_id + '|' + r.day
    const g = by.get(key) || { venue_id: r.venue_id, day: r.day, day_cells: [], part_cells: [] }
    ;(r.span === 'day' ? g.day_cells : g.part_cells).push(r)
    by.set(key, g)
  }
  const out = {}
  for (const g of by.values()) {
    const every = seesEvery(channels, has[g.venue_id] || ['till', 'online'])
    const pence = forecastSum(g.day_cells.length ? g.day_cells : g.part_cells, { visible: channels, seesEvery: every })
    if (pence == null) continue
    ;(out[g.venue_id] ||= {})[g.day] = pence
  }
  return out
}
