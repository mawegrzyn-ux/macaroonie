// src/services/guestBookingSvc.js
//
// Changing and cancelling an existing booking, shared by the guest manage
// page (routes/manageBooking.js), the AI booking tools (src/ai/tools) and
// the staff assistant. One implementation of "move this booking to another
// date / time / party size" so every channel applies the same rules:
// party-size limits, the booking cutoff (guests only), the slot grid
// (get_available_slots: sittings, doors close, caps) and table allocation
// (keep the table if it still fits and is free, else allocateBestFit with
// no displacement).
//
// The staff side (BK2): bookingLimits() names every guest limit a staff
// booking or change goes past (R3 of the BK2 spec; staff pass them all, a
// table in use still refuses), comboForTables() turns a list of tables into
// one of the venue's combinations, and venueZone() checks a time zone.

import { sql, withTenant, systemSql }  from '../config/db.js'
import { httpError }        from '../middleware/error.js'
import { broadcastBooking } from './broadcastSvc.js'
import { notificationQueue } from '../jobs/queues.js'
import { allocateBestFit, combinationIsFree, ensureUnallocatedTable, tableIsFree } from './occupancySvc.js'
import { bookingDeposit, refundDeposit, refundRule } from './depositSvc.js'
import { venueSlots } from '../routes/slots.js'
import { rescheduleReminder } from './holdBooking.js'
import { isTextLink, bookingOfLink } from './textLinks.js'
import { zonedInstant, localDateTime, addDays } from '../../../shared/localInfo.js'
import { CLOSED_STATUSES } from '../../../shared/bookingEmail.js'
import { mergeLocationConfig } from '../../../shared/siteConfig.js'
import { guestPageStyle } from '../../../shared/blockStyle.js'
import { fontStack, googleFontsUrl } from '../../../shared/fonts.js'
import { fontFaceCss } from '../../../shared/brandFonts.js'
import { loadBrandFonts } from './brandFontsSvc.js'

// A fragment per query (postgres.js fragments are built inline). No group
// name here: a page that shows one reads it through loadBusinessNames()
// (services/businessNamesSvc.js, the names rule), as the manage page does.
const bookingSelect = () => sql`
  SELECT b.*,
         t.id        AS t_tenant_id,
         v.id        AS t_venue_id,
         v.name      AS venue_name,
         v.slug      AS venue_slug,
         v.timezone  AS venue_timezone,
         tbl.label   AS table_label,
         ves.allow_guest_modify,
         ves.allow_guest_cancel,
         ves.cancel_cutoff_hours,
         -- Whether a text asked them to confirm, also for the time before staff moved it.
         EXISTS (SELECT 1 FROM text_messages m WHERE m.booking_id = b.id AND m.tenant_id = b.tenant_id
                    AND m.kind = 'booking_day' AND m.status IN ('sent', 'delivered', 'unsure')) AS asked_by_text
    FROM bookings b
    JOIN tenants t ON t.id = b.tenant_id AND t.is_active = true
    JOIN venues  v ON v.id = b.venue_id  AND v.is_active = true
    LEFT JOIN tables tbl ON tbl.id = b.table_id
    LEFT JOIN venue_email_settings ves ON ves.venue_id = v.id AND ves.tenant_id = t.id
`

/** A booking with its venue and guest-permission settings, by manage token. */
export async function loadBookingByToken(token) {
  if (!token || typeof token !== 'string') return null
  // The short link in a text (services/textLinks.js) opens the same booking.
  if (isTextLink(token)) return loadBookingById(await bookingOfLink(token))
  const [row] = await systemSql`${bookingSelect()} WHERE b.manage_token = ${token} LIMIT 1`
  return row ?? null
}

/** Same shape, by booking id (callers have already checked access). */
export async function loadBookingById(id) {
  if (!id) return null
  const [row] = await systemSql`${bookingSelect()} WHERE b.id = ${id} LIMIT 1`
  return row ?? null
}

/**
 * The look a guest booking page is drawn with (the manage page, item 135, and
 * the deposit's pay page): { logo_url, primary, on_primary, heading,
 * fonts_url, css } as the live website shows the booking's location (css: the
 * page's variables, --primary, --on-primary, --heading, --f-heading and
 * --f-body, and the group's own font files), read from the published copy (tenant_site.live_publish_id's
 * website_publishes snapshot, as siteDataSvc.js draws the live site), never
 * the draft. The location's own Brand & theme where it has one, else the
 * group's: mergeLocationConfig() (shared/siteConfig.js), the website's one
 * rule for it, and guestPageStyle() (shared/blockStyle.js), its colours and
 * fonts.
 * A group that has never published has no published look: no logo and the
 * default colour. tx is a withTenant() or system mode transaction; venueId
 * is the booking's venue (the caller's own, checked by its token or id).
 * Any guest booking page calls this.
 */
export async function guestPageLook(tx, tenantId, venueId) {
  const [row] = await tx`
    SELECT wp.snapshot->'tenant_site' AS site,
           wp.snapshot->'venue_configs'->${String(venueId)} AS venue
      FROM tenant_site ts
      JOIN website_publishes wp ON wp.id = ts.live_publish_id AND wp.tenant_id = ts.tenant_id
     WHERE ts.tenant_id = ${tenantId}
     LIMIT 1
  `
  const config = mergeLocationConfig(row?.site || {}, row?.venue || null)
  // Only colour codes and font names come out of guestPageStyle(): they go into the page's CSS as they are.
  const s = guestPageStyle(config)
  const names = [s.font_heading, s.font_body]
  return {
    logo_url: typeof config.logo_url === 'string' && config.logo_url ? config.logo_url : null,
    primary: s.primary, on_primary: s.on_primary, heading: s.heading,
    fonts_url: googleFontsUrl(names),
    css: fontFaceCss(await loadBrandFonts(tx, tenantId), { names })
      + `:root{--primary:${s.primary};--on-primary:${s.on_primary};--heading:${s.heading};--f-heading:${fontStack(s.font_heading)};--f-body:${fontStack(s.font_body)}}`,
  }
}

/** A booking in one of these statuses is closed: no changes, no more emails but its cancellation. */
export const CLOSED = CLOSED_STATUSES

export function canModify(booking) {
  if (booking.allow_guest_modify === false) return false
  if (CLOSED.includes(booking.status)) return false
  return true
}

export function canCancel(booking) {
  if (booking.allow_guest_cancel === false) return false
  if (CLOSED.includes(booking.status)) return false
  const cutoffHours = booking.cancel_cutoff_hours ?? 2
  const cutoff = new Date(booking.starts_at).getTime() - cutoffHours * 3600_000
  if (Date.now() > cutoff) return false
  return true
}

/** Whether the guest is asked to confirm on their page: a text asked them, they haven't, and it is still ahead. */
export const canConfirm = b => !!(b.confirm_asked_at || b.asked_by_text) && !b.guest_confirmed_at && ['unconfirmed', 'confirmed', 'reconfirmed'].includes(b.status) && new Date(b.starts_at).getTime() > Date.now()

/**
 * The guest says they are coming (docs/TEXT_MESSAGES.md 4). `startsAt`: the time
 * their page showed, so nobody confirms one that was changed meanwhile. Not
 * confirmed becomes Confirmed, or Re-confirmed where the venue uses it. The row
 * after it, or null when it had moved, closed or begun. Twice is once.
 */
export async function confirmByGuest(booking, startsAt) {
  const tenantId = booking.t_tenant_id
  const at = new Date(startsAt)
  if (Number.isNaN(at.getTime())) return null
  const row = await withTenant(tenantId, async tx => {
    const [rules] = await tx`SELECT enable_reconfirmed_status FROM booking_rules WHERE venue_id = ${booking.t_venue_id} AND tenant_id = ${tenantId}`
    const [b] = await tx`
      UPDATE bookings SET guest_confirmed_at = COALESCE(guest_confirmed_at, now()), status = CASE WHEN status = 'reconfirmed' OR ${!!rules?.enable_reconfirmed_status} THEN 'reconfirmed' ELSE 'confirmed' END::booking_status, updated_at = now()
       WHERE id = ${booking.id} AND tenant_id = ${tenantId} AND starts_at = ${at} AND starts_at > now() AND status IN ('unconfirmed', 'confirmed', 'reconfirmed')
       RETURNING *`
    return b ?? null
  })
  if (row) broadcastBooking('booking.updated', row)
  return row
}

/** Why a guest can't cancel, for messages; null when they can. */
export function cancelBlockReason(booking) {
  if (booking.allow_guest_cancel === false) return 'This restaurant doesn\'t allow cancelling online. Please call them.'
  if (CLOSED.includes(booking.status)) return 'This booking is already ' + booking.status.replace('_', ' ') + '.'
  if (!canCancel(booking)) {
    return 'It\'s too close to the booking time to cancel online (' + (booking.cancel_cutoff_hours ?? 2) + ' hours before). Please call the restaurant.'
  }
  return null
}

export async function venueLocalParts(startsAt, timezone) {
  const tz = timezone || 'UTC'
  const [row] = await sql`
    SELECT
      to_char(${startsAt}::timestamptz AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS local_date,
      to_char(${startsAt}::timestamptz AT TIME ZONE ${tz}, 'HH24:MI')     AS local_time
  `
  return row
}

// A booking time as a client sends it: the date, T or a space, the time
// (seconds and a fraction of one optional), then Z, an offset or nothing.
const BOOKING_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}(?::?\d{2})?)?$/i

/**
 * The instant of a booking time a guest, a device or staff sent (outstanding
 * 226): the one reader for it. With Z or an offset it is that instant, kept
 * as sent. Without one it is the venue's clock (`tz`), read the way the slot
 * grid reads it (get_available_slots(): Postgres's `timestamp AT TIME ZONE`,
 * which also settles the hour a clock change repeats or skips), so a naive
 * 19:00 is the venue's 19:00 slot whatever zone the API process runs in.
 * null when it isn't a real date and time (30 February, 24:00, a date with
 * no time, any other text): the caller refuses it in its own words.
 *
 * The naive time goes to Postgres as numbers (make_timestamp()), never as a
 * string cast `::timestamp`: postgres.js serializes a parameter Postgres
 * types as a timestamp through `new Date(x)`, which reads a naive string in
 * the process's zone. `tx` is the caller's transaction (no table is read).
 */
export async function bookingInstant(tx, text, tz) {
  const m = typeof text === 'string' ? BOOKING_TIME.exec(text.trim()) : null
  if (!m) return null
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(n => Number(n ?? 0))
  const ms = Number(((m[7] ?? '') + '000').slice(0, 3))
  // Date.UTC rolls 30 February into March and 24:00 into the next day: a real
  // date and time comes back as it went in.
  const wall = new Date(Date.UTC(y, mo - 1, d, h, mi, s, ms))
  if (wall.getUTCFullYear() !== y || wall.getUTCMonth() !== mo - 1 || wall.getUTCDate() !== d
      || wall.getUTCHours() !== h || wall.getUTCMinutes() !== mi || wall.getUTCSeconds() !== s) return null
  const zone = m[8]
  if (zone) {
    if (zone.toUpperCase() === 'Z') return wall
    const [, sign, oh, om = '0'] = /^([+-])(\d{2}):?(\d{2})?$/.exec(zone)
    if (Number(oh) > 23 || Number(om) > 59) return null
    return new Date(wall.getTime() - (sign === '-' ? -1 : 1) * (Number(oh) * 60 + Number(om)) * 60_000)
  }
  const [{ ts }] = await tx`
    SELECT (make_timestamp(${y}::int, ${mo}::int, ${d}::int, ${h}::int, ${mi}::int, ${s + ms / 1000}::float8)
              AT TIME ZONE ${tz || 'UTC'}) AS ts
  `
  return ts
}

function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && aEnd > bStart
}

/**
 * Move a booking to a new date / time / party size (each optional; the
 * rest stay as they are). `booking` comes from loadBookingByToken/ById.
 *
 * Guests (`staff` false): the guest grid, the party-size range, the cutoff
 * and the covers limit, each a 422.
 *
 * Staff (`staff: true`, the staff AI): the limits are bookingLimits() for
 * the edit. Without `overrideLimits` any line refuses (409, the lines
 * joined, code 'limits'). With it nothing is refused for a limit: a table
 * that still fits (ignoring its minimum) is kept, else the best free fit,
 * else the booking goes on the Unallocated row to be seated on the timeline
 * when it went past a limit, else 409 (no table free: occupancy is never a
 * limit).
 *
 * `dryRun: true` runs every check and returns { limits, unallocated, table }
 * without changing anything (the staff AI's Confirm card).
 *
 * Returns the updated row; with overrideLimits it also carries `limits`
 * (the limits it went past, as text) and `unallocated`. A changed start
 * clears reminder_sent_at and moves the reminder job (rescheduleReminder).
 * Throws httpError 4xx with a message fit for the guest.
 */
/**
 * The guest slot grid's check of a time (get_available_slots(), three
 * arguments: sittings, doors close, the book-ahead window, started times,
 * covers caps): `startsAt` must be one of the grid's times on its day at the
 * venue (`timezone`) with room for `covers`. Tables aren't the grid's: a time
 * free only if others move passes here and is the moves engine's. An edit
 * passes its `booking` (and the new `endsAt`) so its own covers aren't
 * counted against it. Throws 422: `words` when given (the widget's guest
 * refusal), else words naming the fault. The one check for a guest time:
 * rescheduleBooking() (the manage page, Pepper) and the widget's hold and
 * one-step /book (wave 1, outstanding 381 and 438).
 */
export async function assertGuestSlot(tx, { venueId, timezone, startsAt, endsAt = null, covers, booking = null, words = null }) {
  const [{ day }] = await tx`
    SELECT ((${startsAt.toISOString()}::timestamptz) AT TIME ZONE ${timezone || 'UTC'})::date::text AS day
  `
  const slots = await tx`
    SELECT slot_time, available, available_covers, reason
      FROM get_available_slots(${venueId}::uuid, ${day}::date, ${covers}::int)
  `
  const slot = slots.find(s => new Date(s.slot_time).getTime() === startsAt.getTime())
  if (!slot) throw httpError(422, words ?? 'That time is not a bookable slot')

  // available_covers is NULL when the slot has no covers limit.
  if (slot.available_covers != null) {
    const selfInSlot = !!booking && overlaps(
      new Date(booking.starts_at), new Date(booking.ends_at),
      startsAt, endsAt ?? startsAt,
    )
    const remaining = Number(slot.available_covers) + (selfInSlot ? booking.covers : 0)
    if (remaining < covers) {
      throw httpError(422, words ?? (slot.reason && slot.reason !== 'available'
        ? 'That slot is ' + String(slot.reason).replace('_', ' ')
        : 'That slot is no longer available for this party size'))
    }
  }
}

/**
 * Moves a booking to another day, time or party size, keeping its table when
 * it can (the manage page; Pepper with `staff`, which names every guest limit
 * and passes them with overrideLimits). dryRun answers what it would do and
 * writes nothing; `notify: false` leaves the guest's email out.
 */
export async function rescheduleBooking(booking, { date, time, covers: newCovers } = {}, { staff = false, overrideLimits = false, dryRun = false, notify = true } = {}) {
  if (!date && !time && !newCovers) throw httpError(422, 'Nothing to change')
  if (CLOSED.includes(booking.status)) throw httpError(422, 'This booking is ' + booking.status.replace('_', ' ') + ' and can\'t be changed')
  const override = staff && overrideLimits

  const out = await withTenant(booking.t_tenant_id, async tx => {
    const timezone = booking.venue_timezone || 'UTC'
    const durationMs = new Date(booking.ends_at).getTime() - new Date(booking.starts_at).getTime()
    const current = await venueLocalParts(booking.starts_at, timezone)

    const newDate = date || current.local_date
    const newTime = time || current.local_time
    const covers  = newCovers ?? booking.covers
    const limits  = []

    const startsAt = await bookingInstant(tx, newDate + 'T' + newTime, timezone)
    if (!startsAt) throw httpError(422, 'That date or time doesn\'t exist')
    const endsAt = new Date(startsAt.getTime() + durationMs)

    const [rules] = await tx`
      SELECT * FROM booking_rules WHERE venue_id = ${booking.t_venue_id} AND tenant_id = ${booking.t_tenant_id}
    `
    if (staff) {
      // Every guest limit is named; with override_limits none refuses.
      const venue = { id: booking.t_venue_id, tenant_id: booking.t_tenant_id, timezone }
      const lines = await bookingLimits(tx, { venue, rules, date: newDate, time: newTime, covers, booking })
      if (lines.length && !overrideLimits) {
        throw httpError(409, lines.map(l => l.text).join('. '), { code: 'limits' })
      }
      limits.push(...lines.map(l => l.text))
    } else {
      if (rules && (covers < rules.min_covers || covers > rules.max_covers)) {
        throw httpError(422, `Party size must be between ${rules.min_covers} and ${rules.max_covers}`)
      }
      if (startsAt.getTime() < Date.now()) throw httpError(422, 'That time has already passed')
      const cutoffMs = (rules?.cutoff_before_mins ?? 60) * 60_000
      if (Date.now() > startsAt.getTime() - cutoffMs) {
        throw httpError(422, 'Booking cutoff has passed for this slot')
      }

      // Sitting / doors-close / book-ahead grid for this party size.
      await assertGuestSlot(tx, {
        venueId: booking.t_venue_id, timezone, startsAt, endsAt, covers, booking,
      })
    }

    let tableId       = booking.table_id
    let combinationId = booking.combination_id
    let tableLabel    = null
    let keep          = false

    if (combinationId) {
      const [combo] = await tx`
        SELECT name, min_covers, max_covers, is_active
          FROM table_combinations WHERE id = ${combinationId}
      `
      if (combo?.is_active && (override || covers >= combo.min_covers) && covers <= combo.max_covers) {
        keep = await combinationIsFree(tx, combinationId, startsAt, endsAt, {
          excludeBookingId: booking.id, lock: true,
        })
        tableLabel = combo.name
      }
    } else if (tableId) {
      const [tbl] = await tx`
        SELECT label, min_covers, max_covers, is_unallocated, is_active
          FROM tables WHERE id = ${tableId}
      `
      if (tbl && !tbl.is_unallocated && tbl.is_active
          && (override || covers >= tbl.min_covers) && covers <= tbl.max_covers) {
        keep = await tableIsFree(tx, tableId, startsAt, endsAt, {
          excludeBookingId: booking.id, lock: true,
        })
        tableLabel = tbl.label
      }
    }

    let unallocated = false
    if (!keep) {
      const alloc = await allocateBestFit(tx, {
        venueId: booking.t_venue_id,
        covers,
        startsAt,
        windowEnd: endsAt,
        excludeBookingId: booking.id,
        allowDisplace: false,
        ignoreMinCovers: override,
      })
      if (alloc) {
        tableId       = alloc.tableId
        combinationId = alloc.combinationId
        tableLabel    = alloc.label
      } else if (override && limits.length) {
        // Past the usual limits and nothing free fits: seat it on the timeline.
        tableId       = dryRun ? null : await ensureUnallocatedTable(tx, booking.t_venue_id, booking.t_tenant_id)
        combinationId = null
        tableLabel    = null
        unallocated   = true
      } else {
        throw httpError(409, 'No tables available for the new time — please pick another slot')
      }
    }

    if (dryRun) return { limits, unallocated, table: tableLabel }

    // A new start: its reminder is still to send (R7).
    const moved = startsAt.getTime() !== new Date(booking.starts_at).getTime()
    const [row] = await tx`
      UPDATE bookings
         SET starts_at      = ${startsAt.toISOString()},
             ends_at        = ${endsAt.toISOString()},
             covers         = ${covers},
             table_id       = ${tableId},
             combination_id = ${combinationId},
             reminder_sent_at = ${moved ? null : sql`reminder_sent_at`},
             updated_at     = now()
       WHERE id = ${booking.id} AND tenant_id = ${booking.t_tenant_id}
      RETURNING *
    `
    return override ? { ...row, limits, unallocated } : row
  })
  if (dryRun) return out

  broadcastBooking('booking.updated', out)
  rescheduleReminder(booking.t_tenant_id, booking, out).catch(() => {})
  if (notify) queueBookingEmail(booking, 'modification')
  return out
}

/** "14 people is over the usual 1 to 8 per booking", for override cards. */
export function partySizeLimit(covers, rules) {
  const people = covers + (covers === 1 ? ' person' : ' people')
  return people + ' is ' + (covers > rules.max_covers ? 'over' : 'under') +
    ' the usual ' + rules.min_covers + ' to ' + rules.max_covers + ' per booking'
}

/** "Over the 19:00 covers limit (4 covers left)", for override cards. */
export function coversLimit(time, left) {
  return 'Over the ' + time + ' covers limit (' + (left > 0 ? left + (left === 1 ? ' cover' : ' covers') + ' left' : 'full') + ')'
}

/** "Thu 25 Dec" for a YYYY-MM-DD day, whatever zone the server is in. */
export function shortDay(date) {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(date + 'T12:00:00Z'))
}

const SAFE_ZONE = tz => { try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return tz } catch { return 'UTC' } }

/**
 * The guest limits a staff booking or change goes past, as [{ code, text }]
 * in a fixed order (R3 of the BK2 spec). Staff pass every one of them; the
 * screens and Pepper show the lines before saving. Physical occupancy is
 * not a limit (a table in use still refuses where the booking is made).
 *
 *   venue    { id, tenant_id, timezone } (the caller has checked it is the
 *            tenant's; every query here filters venue.tenant_id too)
 *   rules    the venue's booking_rules row (loaded when not given)
 *   date     YYYY-MM-DD and time HH:MM, on the venue's clock
 *   covers   the party size
 *   booking  an edit: lines about the time only when the start changes (on
 *            the wall-clock text), party_size only when covers change,
 *            covers when either does; neither changed is []
 *   walkIn   a walk-in: only closed, blocked, party_size and covers
 *   holdId   the staff member's own hold for this booking (the office New
 *            booking's guest step): its covers are left out of the covers
 *            count, as an edit's own booking is
 *   rows     the staff grid for date and covers (venueSlots with staff and
 *            the booking and hold left out), loaded when not given
 */
export async function bookingLimits(tx, { venue, rules = null, date, time, covers, booking = null, walkIn = false, holdId = null, rows = null }) {
  const tz = SAFE_ZONE(venue.timezone || 'UTC')
  covers = Number(covers)
  time = String(time).slice(0, 5)
  let timeLines = true
  let coversChanged = true
  if (booking) {
    // BK1's rule: judged on the wall-clock text, never on a made instant.
    const was = localDateTime(new Date(booking.starts_at), tz)
    timeLines = date !== was.date || time !== was.time
    coversChanged = covers !== Number(booking.covers)
    if (!timeLines && !coversChanged) return []
  }
  if (!rules) {
    [rules] = await tx`SELECT * FROM booking_rules WHERE venue_id = ${venue.id} AND tenant_id = ${venue.tenant_id}`
    rules ||= {}
  }
  if (!rows) rows = await venueSlots(tx, venue, date, covers, { staff: true, excludeBookingId: booking?.id ?? null, excludeHoldId: holdId })

  // No query from here on: GET /bookings/slots calls this for every row.
  const nowMs   = Date.now()
  const startMs = zonedInstant(date, time, tz).getTime()
  const today   = localDateTime(new Date(nowMs), tz).date
  const started = startMs <= nowMs

  const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false })
  const grid = rows.map(r => ({ ...r, hm: hhmm.format(new Date(r.slot_time)), closes: String(r.sitting_closes_at ?? '').slice(0, 5) }))
  const atTime = grid.find(r => r.hm === time) ?? null
  let containing = atTime
  if (!containing) {
    const before = grid.filter(r => r.hm < time)
    const last = before[before.length - 1]
    if (last && time <= last.closes) containing = last
  }
  const blocked = containing?.reason === 'unavailable'

  const out = []
  const add = (code, text) => out.push({ code, text })
  const closed = grid.length === 0
  const asTime = timeLines && !walkIn

  if (closed && (timeLines || walkIn)) add('closed', 'Closed on ' + shortDay(date) + ' in the schedule')

  if (asTime) {
    const from = Number(rules.book_from_days ?? 0)
    const until = Number(rules.book_until_days ?? 60)
    if (!started && (date < addDays(today, from) || date > addDays(today, until))) {
      add('book_ahead', shortDay(date) + ' is outside the booking window (guests book ' + from + ' to ' + until + ' days ahead)')
    }
    if (!closed && !atTime) {
      // Sittings as spans of their rows (first row to last), by closing time.
      const spans = []
      for (const r of grid) {
        const sp = spans.find(x => x.closes === r.closes)
        if (sp) sp.last = r.hm
        else spans.push({ closes: r.closes, first: r.hm, last: r.hm })
      }
      if (spans.some(sp => time >= sp.first && time <= sp.last)) add('off_grid', time + " isn't one of the booking times")
      else add('off_grid', time + ' is outside the booking times (' + spans.map(sp => sp.first + ' to ' + sp.last).join(', ') + ')')
    }
  }

  if (blocked && (timeLines || walkIn)) add('blocked', time + ' is blocked in the schedule')

  if (asTime) {
    const doors = containing?.sitting_doors_close ? String(containing.sitting_doors_close).slice(0, 5) : null
    if (!rules.allow_widget_bookings_after_doors_close && doors && time >= doors) {
      add('doors_close', 'After the ' + doors + ' doors close for online bookings')
    }
    const cutoffMins = Number(rules.cutoff_before_mins ?? 60)
    if (started) add('cutoff', time + ' has already passed')
    else if (nowMs > startMs - cutoffMins * 60_000) add('cutoff', 'Inside the ' + cutoffMins + '-minute booking cutoff')
  }

  if (coversChanged && rules.min_covers != null && (covers < rules.min_covers || covers > rules.max_covers)) {
    add('party_size', partySizeLimit(covers, rules))
  }

  if (containing && !blocked && containing.available_covers != null && Number(containing.available_covers) < covers) {
    add('covers', coversLimit(containing.hm, Number(containing.available_covers)))
  }
  return out
}

/**
 * One of the venue's combinations for exactly these tables, made when there
 * is none (R5): every table must be an active table at the venue (else 422).
 * Every query filters the tenant too (the caller has checked the venue).
 * An active combination with exactly these members first, then any; else a
 * new one named the labels joined with ' + ' in floor order, seating the
 * tables' seats added up (one fewer as its minimum). Returns
 * { combinationId, tableId (the first in floor order), added }.
 */
export async function comboForTables(tx, tenantId, venueId, tableIds) {
  const ids = [...new Set(tableIds)]
  const tables = await tx`
    SELECT id, label, max_covers
      FROM tables
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND id = ANY(${ids}::uuid[])
       AND is_active = true AND is_unallocated = false
     ORDER BY sort_order, label
  `
  if (tables.length !== ids.length) throw httpError(422, 'That table is not at this venue')
  const [found] = await tx`
    SELECT c.id
      FROM table_combinations c
     WHERE c.tenant_id = ${tenantId} AND c.venue_id = ${venueId}
       AND (SELECT array_agg(m.table_id ORDER BY m.table_id) FROM table_combination_members m WHERE m.combination_id = c.id)
         = (SELECT array_agg(x ORDER BY x) FROM unnest(${ids}::uuid[]) x)
     ORDER BY c.is_active DESC, c.created_at
     LIMIT 1
  `
  if (found) return { combinationId: found.id, tableId: tables[0].id, added: false }
  const seats = tables.reduce((n, t) => n + Number(t.max_covers || 0), 0)
  const [made] = await tx`
    INSERT INTO table_combinations (tenant_id, venue_id, name, min_covers, max_covers, is_active)
    SELECT v.tenant_id, v.id, ${tables.map(t => t.label).join(' + ')}, ${Math.max(1, seats - 1)}, ${seats}, true
      FROM venues v WHERE v.id = ${venueId} AND v.tenant_id = ${tenantId}
    RETURNING id
  `
  for (const t of tables) {
    await tx`
      INSERT INTO table_combination_members (combination_id, table_id)
      VALUES (${made.id}, ${t.id})
    `
  }
  return { combinationId: made.id, tableId: tables[0].id, added: true }
}

/**
 * A time zone as Postgres names it ('europe/london' is 'Europe/London'), and
 * only when Intl reads it too; else null. '+01:00' is refused (Intl reads
 * UTC+1, Postgres UTC-1).
 */
export async function venueZone(tx, tz) {
  if (typeof tz !== 'string' || !tz.trim()) return null
  const [row] = await tx`
    SELECT name FROM pg_timezone_names
     WHERE lower(name) = lower(btrim(${tz}))
     ORDER BY name LIMIT 1
  `
  if (!row) return null
  try { new Intl.DateTimeFormat('en-GB', { timeZone: row.name }) } catch { return null }
  return row.name
}

/**
 * The guest cancels (callers check canCancel first). A deposit is given
 * back when the guest cancels more than the venue's refund_hours_before
 * ahead (as it was when they paid); otherwise the restaurant keeps it.
 * The row comes back with `deposit`: null (none), { refunded_pence },
 * { kept_pence, until } or { error, pence } (the refund failed: staff
 * refund it from the booking).
 */
export async function cancelBooking(booking) {
  const tenantId = booking.t_tenant_id
  const [row] = await withTenant(tenantId, tx => tx`
    UPDATE bookings
       SET status = 'cancelled', updated_at = now()
     WHERE id = ${booking.id} AND tenant_id = ${tenantId}
    RETURNING *
  `)
  if (row) broadcastBooking('booking.updated', row)
  queueBookingEmail(booking, 'cancellation')
  // Its open deposit links stop, their payments let go (bookings wave 4; best effort).
  if (row) import('./depositRequestSvc.js').then(m => m.closeRequestsFor(tenantId, booking.id)).catch(() => {})
  let deposit = null
  const paid = row ? await bookingDeposit(tenantId, booking.id) : null
  if (paid && ['succeeded', 'partially_refunded'].includes(paid.status)) {
    const pence = Math.round(Number(paid.amount) * 100) - Math.round(Number(paid.refunded_amount || 0) * 100)
    const rule = refundRule(paid, booking.starts_at)
    if (!rule.refundable) deposit = { kept_pence: pence, currency: paid.currency, until: rule.until }
    else {
      try {
        await refundDeposit(tenantId, paid.id)
        deposit = { refunded_pence: pence, currency: paid.currency }
      } catch (err) {
        deposit = { error: err.message, pence, currency: paid.currency }
      }
    }
  }
  return row ? { ...row, deposit } : row
}

/** Best-effort guest email; never blocks or fails the request. */
export function queueBookingEmail(booking, type) {
  notificationQueue.add('booking_email', {
    bookingId:  booking.id,
    tenantId:   booking.t_tenant_id || booking.tenant_id,
    venueId:    booking.t_venue_id || booking.venue_id,
    type,
    guestEmail: booking.guest_email,
  }).catch(() => {})
}
