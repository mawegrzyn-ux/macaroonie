// src/ai/tools/util.js — small helpers shared by the guest and staff tools.

import crypto from 'node:crypto'
import { z } from 'zod'
import { sql, withTenant } from '../../config/db.js'
import { ToolError, audit, callApi } from '../context.js'
import { loadOwnAttachment } from '../attachments.js'
import { loadDefinitions } from '../../services/customFields.js'
import { checkValues, valueText } from '../../../../shared/customFields.js'
import { bookingInstant } from '../../services/guestBookingSvc.js'
import { stampOf } from '../../services/stamp.js'
import { ASSISTANT_NAME } from '../../../../shared/assistant.js'
import { packLabel } from '../../../../shared/procurement.js'
import { WEEKS } from '../../../../shared/reports/schedule.js'

export const DateStr  = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')
/** A day that exists: 31 February is refused, not rolled into March. */
export const RealDate = DateStr.refine(d => { const t = new Date(d + 'T12:00:00Z'); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d }, 'there is no such day')
export const TimeStr  = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'time must be HH:MM (24-hour, restaurant local time)')
export const PartySize = z.number().int().min(1).max(50)
// Staff can book past the venue's usual party sizes (override_limits), so
// their tools take bigger parties than the guest tools.
export const StaffPartySize = z.number().int().min(1).max(300)

/** { date: 'YYYY-MM-DD', time: 'HH:MM', weekday } of an instant in a time zone. */
export function localParts(instant, tz) {
  const d = instant instanceof Date ? instant : new Date(instant)
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'long',
  }).formatToParts(d).map(p => [p.type, p.value]))
  const hour = parts.hour === '24' ? '00' : parts.hour
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${hour}:${parts.minute}`, weekday: parts.weekday }
}

/** "Friday 12 October 2026" for a YYYY-MM-DD date. */
export function longDate(dateStr) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(dateStr + 'T12:00:00Z'))
}

/** "Friday 12 October 2026 at 19:00" for an instant in a venue's zone. */
export function whenText(instant, tz) {
  const p = localParts(instant, tz)
  return longDate(p.date) + ' at ' + p.time
}

/** UTC instant of a venue-local date + time (HH:MM), read by bookingInstant()
 *  (services/guestBookingSvc.js, the one reader of a time on a venue's clock):
 *  the slot grid's reading, whatever zone the API process runs in. A naive
 *  string cast ::timestamp was read in the process's zone (outstanding 381).
 *  A date or time that doesn't exist (30 February) is refused, never rolled. */
export async function zonedInstant(date, time, tz) {
  const at = await bookingInstant(sql, date + 'T' + time, tz)
  if (!at) throw new ToolError(date + ' ' + time + ': that date or time doesn\'t exist.', 422)
  return at
}

export const reference = id => String(id).slice(0, 8).toUpperCase()
/**
 * A booking goes by three references: the one on its panel, in the Bookings
 * search and in reports (bookings.reference), the first 8 characters of its id
 * (the website's and the guests' chat), and the one in the guest's emails (two
 * letters of the venue's name and 4 characters, CO-A3F2, shared/emails/bookings.js).
 * Staff are shown the first, and any of them finds it.
 */
export const staffReference = b => b.reference || reference(b.id)
/** What a typed reference could be: { eight } | { four, venue } | null. */
export function refParts(text) {
  const t = String(text ?? '').trim().replace(/^#/, '').toUpperCase()
  if (/^[0-9A-F]{8}$/.test(t)) return { eight: t }
  const m = t.match(/^(.{2})-([0-9A-F]{4})$/)
  return m ? { venue: m[1], four: m[2] } : null
}
/** Is this the booking a typed reference names? b: { id, reference, venue_name }. */
export function isReference(b, text) {
  const r = refParts(text)
  if (!r) return false
  const id = String(b.id).toUpperCase()
  return r.eight ? id.startsWith(r.eight) || String(b.reference || '').toUpperCase() === r.eight
    : id.startsWith(r.four) && (b.venue_name == null || b.venue_name.slice(0, 2).toUpperCase() === r.venue)
}

// ── Shared by the section tools (rota, cash, orders, ...) ─────────────

export const VenueText = z.string().trim().max(120).optional()
  .describe('Venue name or venue_id. Can be left out when the restaurant has one venue.')

/** The tenant's active venues, by name. */
export async function tenantVenueList(ctx) {
  return withTenant(ctx.tenantId, tx => tx`
    SELECT id, tenant_id, name, timezone, currency FROM venues
     WHERE tenant_id = ${ctx.tenantId} AND is_active = true ORDER BY name
  `)
}

/** The venue a staff tool works on: the one named, else the only one. */
export async function venueFor(ctx, text) {
  const venues = await tenantVenueList(ctx)
  if (!venues.length) throw new ToolError('There are no venues yet.', 404)
  if (text == null || String(text).trim() === '') {
    if (venues.length === 1) return remember(ctx, venues[0])
    throw new ToolError('Which venue? ' + venues.map(v => v.name).join(', ') + '.', 422)
  }
  return remember(ctx, pickByName(venues, text, v => v.name, 'venue'))
}

// The venue a change worked at, for its audit row (context.js audit(): the
// Done by Pepper log filters by venue). The last one a tool picked.
export function remember(ctx, venue) {
  if (ctx && venue?.id) ctx.venue = { id: venue.id, name: venue.name }
  return venue
}

/** Today's date (YYYY-MM-DD) at a venue. */
export const venueToday = venue => localParts(new Date(), venue.timezone).date

export function addDays(date, n) {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** The Monday of the week a date is in. */
export function mondayOf(date) {
  const d = new Date(date + 'T12:00:00Z')
  const dow = d.getUTCDay()
  return addDays(date, dow === 0 ? -6 : 1 - dow)
}

/** "Fri 12 Oct" for a YYYY-MM-DD date. */
export function shortDate(date) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date(date + 'T12:00:00Z'))
}

/** "£12.50" for an amount in pounds (null when there is none). */
export function money(n, currency = 'GBP') {
  if (n === null || n === undefined || n === '' || !Number.isFinite(Number(n))) return null
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency || 'GBP' }).format(Number(n))
  } catch {
    return Number(n).toFixed(2)
  }
}

/** money() for an amount in pence. */
export const pence = (p, currency) => money(p == null ? null : Number(p) / 100, currency)

export const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

// The most lines a card's Now or After column holds (cardFor() in chat.js keeps 20).
export const MAX_SIDE_LINES = 20

/**
 * A card's lines of the form "Label: from → to" as its Now and After columns
 * ("Label: from", "Label: to"); every other line stays a plain line (rest),
 * and so does every line in `keep` (custom fields' lines, whose values are
 * the group's own words). The label ends at the first ": ", after a leading
 * "From w/c ...: " when there is one, so "From w/c 12 Oct: Pay: £10 → £11"
 * keeps its week on both sides and an old value holding ": " stays whole.
 * Both columns are cut to MAX_SIDE_LINES (capSides()).
 */
export function splitArrows(lines, { keep = [] } = {}) {
  const kept = new Set(keep)
  const before = [], after = [], rest = []
  for (const l of lines) {
    const parts = String(l).split(' → ')
    const from = /^From [^:]*: /.exec(parts[0])?.[0].length ?? 0
    const cut = parts.length === 2 && !kept.has(l) ? parts[0].indexOf(': ', from) : -1
    if (cut < 0) { rest.push(l); continue }
    const label = parts[0].slice(0, cut + 2)
    before.push(parts[0])
    after.push(label + parts[1])
  }
  return { ...capSides(before, after), rest }
}

/** Now and After cut to MAX_SIDE_LINES each, the last line saying how many more there are. */
export function capSides(before, after, max = MAX_SIDE_LINES) {
  const cap = list => (list.length > max ? [...list.slice(0, max - 1), '... and ' + (list.length - max + 1) + ' more'] : list)
  return { before: cap(before), after: cap(after) }
}

/** Does a call carry allergen data: an allergens list (allergens,
 *  add_allergens, remove_allergens), even an empty one, at any depth? A dish
 *  read from a photo with allergens: [] says it has none, which is allergen
 *  data too. The menu tools escalate such a call to destructive (a named
 *  sign-off with a typed word, never by voice: PEPPER_FIRST.md 13, decision 9). */
export function touchesAllergens(v) {
  if (Array.isArray(v)) return v.some(touchesAllergens)
  if (!v || typeof v !== 'object') return false
  return Object.entries(v).some(([k, x]) => (/allergens$/.test(k) && Array.isArray(x)) || touchesAllergens(x))
}

/** A person's surname (the last word of their name), for the word a
 *  destructive card about them asks for; null when the name has none. */
export function surnameOf(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(w => /\p{L}/u.test(w))
  if (words.length < 2) return null
  return words[words.length - 1].replace(/[^\p{L}'-]/gu, '').slice(0, 40) || null
}

/** Run a change and write its ai_actions row, ok or not. */
export async function audited(ctx, tool, input, fn) {
  try {
    const result = await fn()
    await audit(ctx, { tool, input, ok: true, result })
    return result
  } catch (err) {
    await audit(ctx, { tool, input, ok: false, result: { error: err.message } })
    throw err
  }
}

/** Booking rules a tool checks before calling a route. */
export async function venueRules(venue) {
  const [r] = await withTenant(venue.tenant_id, tx => tx`
    SELECT br.min_covers, br.max_covers, br.book_until_days, br.cutoff_before_mins,
           br.slot_duration_mins, br.buffer_after_mins, br.hold_ttl_secs,
           COALESCE(dr.requires_deposit, false) AS requires_deposit
      FROM venues v
      LEFT JOIN booking_rules br ON br.venue_id = v.id
      LEFT JOIN deposit_rules dr ON dr.venue_id = v.id
     WHERE v.id = ${venue.id} AND v.tenant_id = ${venue.tenant_id}
  `)
  return {
    configured:         r?.min_covers != null,
    min_covers:         r?.min_covers ?? 1,
    max_covers:         r?.max_covers ?? 8,
    book_until_days:    r?.book_until_days ?? 30,
    cutoff_before_mins: r?.cutoff_before_mins ?? 60,
    slot_duration_mins: r?.slot_duration_mins ?? 90,
    buffer_after_mins:  r?.buffer_after_mins ?? 0,
    hold_ttl_secs:      r?.hold_ttl_secs ?? 300,
    requires_deposit:   !!r?.requires_deposit,
  }
}

/** Checks a date is today or later and inside the booking window. */
export function checkBookableDate(date, venue, rules) {
  const today = localParts(new Date(), venue.timezone).date
  if (date < today) throw new ToolError('That date has already passed. Today at ' + venue.name + ' is ' + longDate(today) + '.', 422)
  const last = new Date(today + 'T12:00:00Z')
  last.setUTCDate(last.getUTCDate() + rules.book_until_days)
  const lastStr = last.toISOString().slice(0, 10)
  if (date > lastStr) {
    throw new ToolError(venue.name + ' takes bookings up to ' + rules.book_until_days + ' days ahead (until ' + longDate(lastStr) + ').', 422)
  }
  return today
}

/** The nearest few times to `time` from a list of HH:MM strings. */
export function nearestTimes(times, time, n = 4) {
  const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  return [...times].sort((a, b) => Math.abs(mins(a) - mins(time)) - Math.abs(mins(b) - mins(time))).slice(0, n).sort()
}

/**
 * The one row whose name matches `text`: its id, then exact, then starts
 * with, then contains, then every word in it (case-insensitive). Throws
 * listing the choices (at most 20) when nothing or more than one matches.
 * `none` is what to say when there is nothing to choose from.
 */
export function pickByName(rows, text, nameOf, what, none = 'None are set up yet.') {
  const raw = String(text ?? '').trim()
  const byId = rows.find(r => r.id === raw)
  if (byId) return byId
  const t = raw.toLowerCase()
  const words = t.split(/[^a-z0-9]+/).filter(Boolean)
  const tests = [
    n => n === t, n => n.startsWith(t), n => n.includes(t),
    n => words.length > 1 && words.every(w => n.includes(w)),
  ]
  for (const test of tests) {
    const hits = rows.filter(r => test(String(nameOf(r)).toLowerCase()))
    if (hits.length === 1) return hits[0]
    if (hits.length > 1) {
      throw new ToolError('More than one ' + what + ' matches "' + raw + '": ' + someNames(hits, nameOf) + '. Which one?', 409)
    }
  }
  throw new ToolError('No ' + what + ' called "' + raw + '". ' +
    (rows.length ? 'There is: ' + someNames(rows, nameOf) + '.' : none), 404)
}

function someNames(rows, nameOf, max = 20) {
  const names = rows.slice(0, max).map(nameOf).join(', ')
  return rows.length > max ? names + ' and ' + (rows.length - max) + ' more' : names
}

/** Run fn, turning a route/service 4xx (httpError, statusCode) into a ToolError. */
export async function asTool(fn) {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof ToolError) throw err
    const status = err?.statusCode ?? err?.status
    if (status && status < 500) throw new ToolError(err.message, status)
    if (err?.code === '23P01' || err?.code === '55P03' || err?.code === '23505') {
      throw new ToolError('That table was just taken. Check availability again.', 409)
    }
    throw err
  }
}

/**
 * Which check time a fridge or hold reading is for. Named ("Morning",
 * "09:00") when the person says; else, today, the latest check time that has
 * started (the first if none has); on another day it must be named when
 * there are several. null when the venue has no check times (an extra
 * reading). `pick` is the name matcher (pickByName with the caller's words
 * for "none set up"). Used by the H&S logging tools and open_form.
 */
export function pickCheckTime(times, wanted, date, venue, pick = pickByName) {
  if (!times.length) return null
  const hhmm = t => (t ? String(t).slice(0, 5) : null)
  const sorted = [...times].sort((a, b) => String(a.time_of_day).localeCompare(String(b.time_of_day)))
  const label = t => t.label + ' (' + hhmm(t.time_of_day) + ')'
  if (wanted) {
    const w = String(wanted).trim()
    if (/^\d{1,2}:\d{2}$/.test(w)) {
      const hit = sorted.find(t => hhmm(t.time_of_day) === w.padStart(5, '0'))
      if (hit) return hit
      throw new ToolError('No check at ' + w + '. Check times: ' + sorted.map(label).join(', ') + '.', 404)
    }
    return pick(sorted, w, t => t.label, 'check time')
  }
  const now = localParts(new Date(), venue.timezone)
  if (date === now.date) {
    const started = sorted.filter(t => hhmm(t.time_of_day) <= now.time)
    return started.length ? started[started.length - 1] : sorted[0]
  }
  if (sorted.length === 1) return sorted[0]
  throw new ToolError('Which check is it for? Check times: ' + sorted.map(label).join(', ') + '.', 422)
}

// ── The group's own fields (Pepper-first step 8B1, migration 285) ─────────
// A tool that adds or changes a customer, staff member, supplier or inventory
// item takes them by their names (labels), as the person says them; the
// definitions decide what is kept (shared/customFields.js), and the route
// checks again.

export const CustomIn = z.record(
  z.string().trim().min(1).max(60),
  z.union([z.string().max(600), z.number(), z.boolean(), z.null()]),
).optional().describe('The group\'s own fields, by their names as the group named them: { "Payment terms": "30 days", ' +
  '"Halal": true }. null clears one. Only fields the group has set up (what_can_i_do lists them; a wrong name is ' +
  'refused with the list). Only what the person said.')

/**
 * The values of the group's own fields for a tool, from their names: ->
 * { values (by key, for the route's `custom`), lines (for the card) }.
 * Refuses (422) a name the group has no field for, or a value its field
 * doesn't take, naming the fields. `create`: every required field is needed.
 */
export async function customPlan(ctx, objectKey, raw, { create = false, current = {} } = {}) {
  const defs = await withTenant(ctx.tenantId, tx => loadDefinitions(tx, ctx.tenantId, objectKey))
  if (raw == null && !(create && defs.some(d => d.required))) return { values: {}, lines: [] }
  const { values, problems } = checkValues(defs, raw || {}, { byLabel: true, create })
  if (problems.length) {
    throw new ToolError('The group\'s own fields: ' + problems.join('; ') + (defs.length ? '.' : '. This group has set up none here.'), 422)
  }
  const lines = []
  for (const [k, v] of Object.entries(values)) {
    const d = defs.find(x => x.field_key === k)
    const was = current?.[k]
    if (!create && (v === null ? was == null : was === v)) { delete values[k]; continue }
    lines.push(d.label + ': ' + (v === null ? 'cleared' : (was != null && !create ? valueText(d, was) + ' to ' : '') + valueText(d, v)))
  }
  return { values, lines }
}

// ── Pictures by name ───────────────────────────────────────

/** Pictures the person attached in this chat, by name (the chat tells the
 *  model their names): [{ kind: 'attached', id, name }]. */
export async function attachedPictures(ctx, names) {
  if (!names.length) return []
  if (ctx.channel !== 'staff_chat' || !ctx.conversationId) {
    throw new ToolError('Pictures can only be attached in ' + ASSISTANT_NAME + '\'s own chat. Name a Media library picture to work from instead.', 422)
  }
  const files = await withTenant(ctx.tenantId, tx => tx`
    SELECT id, filename FROM ai_attachments
     WHERE tenant_id = ${ctx.tenantId} AND conversation_id = ${ctx.conversationId}
       AND user_sub = ${ctx.principal?.sub ?? ''} AND kind = 'image'
     ORDER BY created_at DESC`)
  return names.map(n => {
    const f = pickByName(files, n, x => x.filename, 'picture attached in this chat', 'No pictures are attached in this chat. Attach one with the paper clip, then ask again.')
    return { kind: 'attached', id: f.id, name: f.filename }
  })
}

/** Pictures of the group's Media library, by name: [{ kind: 'media', id, name, url }]. */
export async function mediaPictures(ctx, names) {
  if (!names.length) return []
  const items = await withTenant(ctx.tenantId, tx => tx`
    SELECT id, filename, url FROM media_items
     WHERE tenant_id = ${ctx.tenantId} AND mimetype LIKE 'image/%'
     ORDER BY created_at DESC LIMIT 2000`)
  return names.map(n => {
    const m = pickByName(items, n, x => x.filename, 'Media library picture', 'There are no pictures in the Media library yet.')
    return { kind: 'media', id: m.id, name: m.filename, url: m.url }
  })
}

/** The address of a picture found by name, to save in a setting. One attached
 *  in the chat goes into the Media library first, uploaded as the person,
 *  unless the same file is there already. `scope` is what it was added for
 *  (media_items.scope). */
export async function pictureUrl(ctx, picture, scope = 'shared') {
  if (picture.kind === 'media') return picture.url
  const file = await loadOwnAttachment(ctx.tenantId, ctx.principal?.sub ?? '', picture.id)
  if (!file) throw new ToolError('"' + picture.name + '" is no longer in this chat. Attach it again.', 404)
  const hash = crypto.createHash('sha256').update(file.data).digest('hex')
  const [have] = await withTenant(ctx.tenantId, tx => tx`
    SELECT url FROM media_items
     WHERE tenant_id = ${ctx.tenantId} AND hash = ${hash} AND scope = ${scope} ORDER BY created_at LIMIT 1`)
  if (have) return have.url
  const item = await callApi(ctx, 'POST', '/api/media/items/upload', { fields: { scope }, file: { name: file.filename, type: file.media_type, data: file.data } })
  return item.url
}

// ── When something repeats ─────────────────────────────────
// How a repeat is said to a tool (a report's schedule, a reminder), and the
// timing of shared/reports/schedule.js it makes.
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const DAY_NUM = Object.fromEntries(WEEKDAYS.map((d, i) => [d, i + 1]))

export const TimingInput = z.object({
  every: z.enum(['day', 'week', 'month']).describe('day: every day; week: on the days given; month: once a month'),
  days: z.array(z.enum([...WEEKDAYS, 'weekdays', 'weekends'])).min(1).max(9).optional()
    .describe('With every week: the days, monday to sunday, or weekdays / weekends'),
  day_of_month: z.union([z.number().int().min(1).max(31), z.literal('last')]).optional()
    .describe('With every month: 1 to 31 (a shorter month takes its last day), or last'),
  week_of_month: z.enum(WEEKS).optional()
    .describe('With every month, instead of day_of_month: first, second, third, fourth or last, with weekday'),
  weekday: z.enum(WEEKDAYS).optional().describe('With week_of_month: which day, like monday'),
  time: TimeStr.optional().describe('HH:MM at the venue, 24-hour (08:00 unless given)'),
})

/** A timing from the tool's words: { every, days | on, time }. */
export function timingOf(t, current = null) {
  const time = t.time || current?.time || '08:00'
  if (t.every === 'day') return { every: 'day', time }
  if (t.every === 'week') {
    if (!t.days?.length) throw new ToolError('With every week, give the days: monday to sunday, or weekdays or weekends.', 422)
    const days = new Set()
    for (const d of t.days) {
      if (d === 'weekdays') [1, 2, 3, 4, 5].forEach(n => days.add(n))
      else if (d === 'weekends') [6, 7].forEach(n => days.add(n))
      else days.add(DAY_NUM[d])
    }
    return { every: 'week', days: [...days].sort((a, b) => a - b), time }
  }
  if (t.week_of_month || t.weekday) {
    if (!t.week_of_month || !t.weekday) throw new ToolError('Give week_of_month and weekday together, like first and monday.', 422)
    return { every: 'month', on: { week: t.week_of_month, weekday: DAY_NUM[t.weekday] }, time }
  }
  if (t.day_of_month == null) {
    throw new ToolError('With every month, give day_of_month (1 to 31, or last), or week_of_month and weekday.', 422)
  }
  return { every: 'month', on: { day: t.day_of_month }, time }
}

// ── What a card showed ─────────────────────────────────────

/** The input field a card pins its stamp in (sameAsCard()). */
export const SeenPin = z.string().max(64).optional().describe('Leave out: the card fills it in')

/** An id a card pins, so Confirm finds the very row it showed, whatever else has come since. */
export const PinnedId = z.string().uuid().optional().describe('Leave out: the card fills it in')

/** A stamp of what a card shows and will do: ids, figures and words, in a fixed order. */
export const cardStamp = stampOf

/**
 * Confirm does what the card showed or nothing: the plan is worked out again
 * and refused (409) when its stamp isn't the card's. An app on the staff
 * connector has no card, so nothing is pinned and the plan is what it is now.
 */
export function sameAsCard(input, stamp, what) {
  if (input.seen && input.seen !== stamp) {
    throw new ToolError(what + ' changed since this card was made, so nothing was done. Ask again to see it as it is now.', 409)
  }
}

// ── The person's own numbers (measured values) ─────────────

/**
 * The numbers in the person's own words this turn ("fridge 2 is 6", "minus
 * 18", "£1,250.50"): open_form's measured values and count_stock's counts are
 * kept only when their number is one of these (ctx.said, set by chat.js
 * turn()). Digits only: "six" or "a dozen" is not a number here. A figure
 * with thousands commas ("1,250", "10,000") is that whole number; another
 * comma is a decimal comma ("1,5" is 1.5).
 */
export function saidNumbers(text) {
  const out = []
  for (const m of String(text || '').matchAll(/(minus\s+|-)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)/gi)) {
    const sign = m[1] ? -1 : 1
    const raw = m[2]
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw)) out.push(sign * Number(raw.replace(/,/g, '')))
    else out.push(sign * Number(raw.replace(',', '.')))
  }
  return out.filter(n => Number.isFinite(n))
}

/** Is n one of the said numbers (saidNumbers())? */
export const isSaid = (n, said) => said.some(s => Math.abs(s - n) < 1e-9)

// ── An item's supplier prices ─────────────────────────────────

export const quoteLabel = q => q.pack_label || packLabel(q)
export const quoteName = q => q.supplier_name + ', ' + (q.product_name ? q.product_name + ', ' : '') + quoteLabel(q) + (q.supplier_code ? ' [' + q.supplier_code + ']' : '')

/**
 * One of an item's prices: by supplier name, then `which` (supplier code or
 * words of the pack, "6 x 2 kg", "box"). Asks when it is still ambiguous.
 */
export function pickQuote(itemName, quotes, supplierText, which) {
  if (!quotes.length) throw new ToolError(itemName + ' has no supplier prices yet. Add one with add_supplier_price.', 404)
  let pool = quotes
  if (supplierText) {
    const sups = [...new Map(quotes.map(q => [q.supplier_id, { id: q.supplier_id, name: q.supplier_name }])).values()]
    const s = pickByName(sups, supplierText, x => x.name, 'supplier of ' + itemName)
    pool = quotes.filter(q => q.supplier_id === s.id)
  }
  if (which) {
    const w = String(which).trim().toLowerCase()
    const words = w.split(/[^a-z0-9.]+/).filter(Boolean)
    const hits = pool.filter(q => q.id === which || (q.supplier_code || '').toLowerCase() === w ||
      words.every(x => ((q.product_name || '') + ' ' + quoteLabel(q)).toLowerCase().replace(/×/g, 'x').includes(x)))
    if (!hits.length) throw new ToolError('No price for ' + itemName + ' matches "' + which + '". Its prices: ' + pool.map(quoteName).join('; ') + '.', 404)
    pool = hits
  }
  if (pool.length === 1) return pool[0]
  throw new ToolError(itemName + ' has several prices' + (supplierText ? ' from ' + pool[0].supplier_name : '') + ': ' +
    pool.map(quoteName).join('; ') + '. Say which one (supplier, supplier code, product name or pack).', 409)
}
