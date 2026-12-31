// src/services/bookingTexts.js
//
// The texts about a booking (docs/TEXT_MESSAGES.md 4): one when it is made, and
// one on the day that asks the guest to confirm. What sends them is textSvc.js.
//
//   textNewBooking(tenantId, booking, { ip })  after a booking's commit, best effort
//   askToConfirm()                             the job, every minute: bookings whose
//                                              venue asks at this time of its day
//   stillRight(tx, row)                        a reason not to send it after all, or null
//   afterText(row)                             the booking's Asked to confirm mark follows the text

import { withTenant, systemSql } from '../config/db.js'
import { mayAsk } from './postcodeCheck.js'
import { guestManageOrigin } from './guestEmails.js'
import { newBookingLink } from './textLinks.js'
import { broadcastBooking } from './broadcastSvc.js'
import { queueText, venueTexts, wake } from './textSvc.js'
import { ukMobile } from '../../../shared/phone.js'
import { nameForText } from '../../../shared/texts.js'

/** Bookings one visitor can cause texts for: the widget is open to anyone, with any number. */
const VISITOR = [{ max: 5, seconds: 3600 }, { max: 12, seconds: 86400 }]
const EXPECTED = ['unconfirmed', 'confirmed']
const HOUR = 3600_000

const part = (at, tz, opts) => new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Europe/London', ...opts }).format(new Date(at))

async function write(tx, booking, venue, kind, words) {
  const [site] = await tx`SELECT subdomain_slug, custom_domain, custom_domain_verified FROM tenant_site WHERE tenant_id = ${booking.tenant_id} LIMIT 1`
  return queueText(tx, {
    tenantId: booking.tenant_id, venueId: booking.venue_id, kind, booking, to: booking.guest_phone, words,
    // The day's question is one for a time: a booking moved to another day is asked again there.
    onceKey: kind + ':' + booking.id + (kind === 'booking_day' ? ':' + new Date(booking.starts_at).getTime() / 1000 : ''),
    link: guestManageOrigin(site) + '/manage/' + await newBookingLink(tx, booking),
    values: {
      venue: venue.name, name: nameForText(booking.guest_name), guests: booking.covers,
      date: part(booking.starts_at, venue.timezone, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', ''),
      time: part(booking.starts_at, venue.timezone, { hour: '2-digit', minute: '2-digit', hour12: false }),
    },
  })
}

/** Why a booking just made gets no text, before anything is read; null when it may. */
const noText = b => !ukMobile(b.guest_phone) || b.source === 'walk_in' || b.is_generated || !EXPECTED.includes(b.status) || new Date(b.starts_at).getTime() <= Date.now()

/** `ip`: the guest's own, when a guest made it. */
export async function textNewBooking(tenantId, booking, { ip = null } = {}) {
  if (noText(booking)) return null
  const at = await withTenant(tenantId, async tx => {
    const v = await venueTexts(tx, tenantId, booking.venue_id)
    if (!v.made_on || (v.made_to === 'no_email' && booking.guest_email)) return null
    const [venue] = await tx`SELECT name, timezone FROM venues WHERE id = ${booking.venue_id} AND tenant_id = ${tenantId}`
    return { venue, words: v.made_words }
  })
  if (!at) return null
  if (ip && !(await mayAsk('booking-text', ip, VISITOR))) return null
  const row = await withTenant(tenantId, tx => write(tx, booking, at.venue, 'booking_made', at.words))
  wake(row)
  return row
}

/**
 * From the venue's time until two hours after it, on its own clock: tonight's
 * bookings (to 05:00), got at least a day ago the time they have, that start in
 * over an hour and nobody has confirmed. A job that was down all day asks nobody late.
 */
export async function askToConfirm(log = console) {
  let asked = 0
  const due = await systemSql`
    SELECT b.id, b.tenant_id FROM text_venue_settings s
      JOIN venues v ON v.id = s.venue_id AND v.tenant_id = s.tenant_id AND v.is_active
      JOIN text_settings t ON t.tenant_id = s.tenant_id AND t.is_on
     CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE v.timezone) AS clock, (now() AT TIME ZONE v.timezone)::date AS day) d
      JOIN bookings b ON b.venue_id = s.venue_id AND b.tenant_id = s.tenant_id
       AND b.starts_at > now() + interval '1 hour'
       AND b.starts_at < ((d.day + 1)::timestamp + interval '5 hours') AT TIME ZONE v.timezone
       AND b.time_set_at < d.day::timestamp AT TIME ZONE v.timezone
     WHERE s.day_on AND d.clock - (d.day + s.day_at) >= interval '0' AND d.clock - (d.day + s.day_at) < interval '2 hours'
       AND b.status::text = ANY(${EXPECTED}) AND b.guest_phone IS NOT NULL AND b.confirm_asked_at IS NULL AND b.guest_confirmed_at IS NULL
       AND b.source IS DISTINCT FROM 'walk_in' AND NOT b.is_generated
       AND NOT EXISTS (SELECT 1 FROM text_messages m WHERE m.booking_id = b.id AND m.tenant_id = b.tenant_id AND m.kind = 'booking_day' AND m.for_start = b.starts_at)
     ORDER BY b.starts_at LIMIT 500`
  for (const { id, tenant_id: tenantId } of due) {
    try {
      const row = await withTenant(tenantId, async tx => {
        const [b] = await tx`SELECT * FROM bookings WHERE id = ${id} AND tenant_id = ${tenantId}`
        if (!b || !ukMobile(b.guest_phone)) return null
        const [venue] = await tx`SELECT name, timezone FROM venues WHERE id = ${b.venue_id} AND tenant_id = ${tenantId}`
        return write(tx, b, venue, 'booking_day', (await venueTexts(tx, tenantId, b.venue_id)).day_words)
      })
      if (row) asked++
      wake(row)
    } catch (err) { log.warn({ err: err?.message, booking: id }, 'A booking was not asked to confirm') }
  }
  return asked
}

export async function stillRight(tx, row) {
  const [b] = await tx`SELECT status, starts_at, guest_phone, guest_confirmed_at FROM bookings WHERE id = ${row.booking_id} AND tenant_id = ${row.tenant_id}`
  if (!b || !EXPECTED.includes(b.status)) return 'booking_closed'
  if (new Date(b.starts_at).getTime() !== new Date(row.for_start).getTime()) return 'moved'
  if (new Date(b.starts_at).getTime() <= Date.now() + (row.kind === 'booking_day' ? HOUR / 2 : 0)) return 'started'
  if (ukMobile(b.guest_phone) !== row.to_phone) return 'number_changed'
  return row.kind === 'booking_day' && b.guest_confirmed_at ? 'confirmed' : null
}

/**
 * The mark on the booking follows the text that asked: there once the guest has
 * it or may have, gone again when it didn't arrive, so that staff ring them.
 * The lists open at the venue show it at once.
 */
export async function afterText(row) {
  if (row.kind !== 'booking_day') return
  const has = ['sent', 'delivered', 'unsure'].includes(row.status)
  if (!has && row.status !== 'failed') return
  const [b] = await withTenant(row.tenant_id, tx => tx`
    UPDATE bookings SET confirm_asked_at = ${has ? new Date() : null}
     WHERE id = ${row.booking_id} AND tenant_id = ${row.tenant_id} AND starts_at = ${row.for_start}
       AND guest_confirmed_at IS NULL AND (confirm_asked_at IS NULL) = ${has} RETURNING *`)
  if (b) broadcastBooking('booking.updated', b)
}
