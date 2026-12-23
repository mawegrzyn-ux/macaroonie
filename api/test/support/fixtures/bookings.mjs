// Bookings: tables, the schedule, rules, customers, bookings and a hold.
// The booking emails' template and settings are the emails area's (emails.mjs).
import { ok } from '../app.mjs'
import { MONDAY } from './parts.mjs'

export const order = 20

export const kinds = {
  holdId: ['booking_holds'], paymentId: ['payments'], requestId: ['deposit_requests'],
  sid: ['venue_sittings', 'override_sittings', 'exception_sittings'], eid: ['schedule_exceptions'], oid: ['schedule_date_overrides'],
}

// The days (MM-DD) the schedule below can't be booked on: Christmas Day and
// Boxing Day (the closed exception). The New Year exception is open: 1
// January 2027, its Friday, has the exception's own 'All day' sitting and
// caps, and 2 January, its Saturday, has no day template of its own and
// keeps the weekly one.
export const CLOSED = ['12-25', '12-26']

/**
 * The day n days from now (YYYY-MM-DD, UTC), moved on past CLOSED. A test
 * that books a day ahead at a fixture venue (widget or staff slots, holds,
 * /book) takes its day from here, so it never lands on a day with no slots.
 */
export function openDay(n) {
  const d = new Date(Date.now() + n * 86400000)
  while (CLOSED.includes(d.toISOString().slice(5, 10))) d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/**
 * Deletes the closed exceptions at a fixture venue (the Christmas closure
 * below), through the API as `who` (an `as()` client), for a test whose
 * answer needs today and the days around it open: a closed day has no
 * cash-up and no test till sales, so around Christmas today, tomorrow or a
 * day of the last week would have none.
 */
export async function reopenClosedDays(who, venueId) {
  const S = `/api/venues/${venueId}/schedule/exceptions`
  for (const x of (await ok(who.get(S))).filter(e => e.is_closed)) await ok(who.delete(`${S}/${x.id}`))
}

// A hold must be for a time still ahead (the booking cutoff refuses one in
// the past): 19:00 UTC on an open day three days from now.
const holdTime = () => openDay(3) + 'T19:00:00.000Z'

export async function fill(ctx) {
  const { V, mark, slug, c, step, post, put, get } = ctx
  // ── Venues, tables, schedule, rules ──
  const sec = await step('section', () => post(`/api/venues/${V}/sections`, { name: mark + ' Main room' }))
  const t1 = await step('table 1', () => post(`/api/venues/${V}/tables`, { label: 'T1', min_covers: 1, max_covers: 2, section_id: sec?.id }))
  const t2 = await step('table 2', () => post(`/api/venues/${V}/tables`, { label: 'T2', min_covers: 2, max_covers: 4, section_id: sec?.id }))
  const t3 = await step('table 3', () => post(`/api/venues/${V}/tables`, { label: 'T3', min_covers: 2, max_covers: 4, section_id: sec?.id }))
  await step('combination', () => post(`/api/venues/${V}/combinations`, { name: 'T1+T2', table_ids: [t1.id, t2.id], min_covers: 3, max_covers: 6 }))
  await step('disallowed pair', () => post(`/api/venues/${V}/disallowed-pairs`, { table_id_a: t2.id, table_id_b: t3.id }))
  const S = `/api/venues/${V}/schedule`
  const sitting = { opens_at: '12:00', closes_at: '21:30', name: 'All day', default_max_covers: 40 }
  const caps = [{ slot_time: '12:00', max_covers: 10 }, { slot_time: '12:15', max_covers: 0 }]
  for (let dow = 0; dow < 7; dow++) {
    await step('template ' + dow, () => put(`${S}/template/${dow}`, { is_open: true, slot_interval_mins: 15 }))
    const st = await step('sitting ' + dow, () => post(`${S}/template/${dow}/sittings`, sitting))
    if (dow === 1 && st) await step('slot caps', () => put(`${S}/sittings/${st.id}/caps`, caps))
  }
  const ov = await step('override', () => post(`${S}/overrides`, { override_date: '2026-12-24', is_open: true, slot_interval_mins: 15 }))
  if (ov) {
    const os = await step('override sitting', () => post(`${S}/overrides/${ov.id}/sittings`, sitting))
    if (os) await step('override caps', () => put(`${S}/overrides/sittings/${os.id}/caps`, caps))
  }
  await step('exception', () => post(`${S}/exceptions`, { name: mark + ' Christmas', date_from: '2026-12-25', date_to: '2026-12-26', is_closed: true }))
  const ex = await step('open exception', () => post(`${S}/exceptions`, { name: mark + ' New year', date_from: '2027-01-01', date_to: '2027-01-02', is_closed: false }))
  if (ex) {
    await step('exception day', () => put(`${S}/exceptions/${ex.id}/template/5`, { is_open: true, slot_interval_mins: 15 }))
    const es = await step('exception sitting', () => post(`${S}/exceptions/${ex.id}/template/5/sittings`, sitting))
    if (es) await step('exception caps', () => put(`${S}/exceptions/${ex.id}/sittings/${es.id}/caps`, caps))
  }
  await step('deposit rules', () => post(`/api/venues/${V}/deposit-rules`, { requires_deposit: false, currency: 'GBP' }))
  await step('rules', async () => {
    const r = await c.patch(`/api/venues/${V}/rules`, { hold_ttl_secs: 300 })
    if (r.status === 404) {
      return post(`/api/venues/${V}/rules`, {
        slot_duration_mins: 90, buffer_after_mins: 0, min_covers: 1, max_covers: 8, book_from_days: 0, book_until_days: 60,
        cutoff_before_mins: 0, hold_ttl_secs: 300, allow_cross_section_combo: false, allow_non_adjacent_combo: false,
        allow_widget_bookings_after_doors_close: false, enable_unconfirmed_flow: false, enable_reconfirmed_status: false, enable_arrived_status: true,
      })
    }
    if (r.status >= 400) throw new Error('rules ' + r.status + ' ' + r.json?.error)
  })

  // ── Bookings and customers ──
  await step('customer', () => post('/api/customers', { name: mark + ' Alice', email: 'alice@' + slug + '.test', phone: '07700900111', notes: mark + ' likes the window' }))
  await step('booking', () => post('/api/bookings/admin-override', { venue_id: V, date: MONDAY, time: '19:00', covers: 2, table_ids: [t1.id], guest_name: mark + ' Bob', guest_email: 'bob@' + slug + '.test', guest_phone: '07700900222', guest_notes: mark + ' nut allergy' }))
  await step('test bookings', () => post(`/api/venues/${V}/test-data/seed`, { date_from: MONDAY, date_to: '2026-10-21', occupancy_pct: 30 }))
  await step('hold', () => post('/api/bookings/holds', { venue_id: V, table_id: t3.id, starts_at: holdTime(), covers: 2, guest_name: mark + ' Dee', guest_email: 'dee@' + slug + '.test' }))
  // Staff free times (the phone's New booking) and a booking with no email (BK1).
  await step('staff free times', () => get(`/api/bookings/slots?venue_id=${V}&date=${holdTime().slice(0, 10)}&covers=2`))
  await step('booking with no email', () => post('/api/bookings/admin-override', { venue_id: V, date: MONDAY, time: '20:30', covers: 2, table_ids: [t2.id], guest_name: mark + ' Cal', guest_email: null }))
  // A deposit asked for after booking (wave 4, migration 391): a booking ahead, its request, no email sent.
  const ahead = await step('booking ahead', () => post('/api/bookings/admin-override', { venue_id: V, date: openDay(5), time: '13:00', covers: 2, table_ids: [t3.id], guest_name: mark + ' Eve', guest_email: null }))
  if (ahead) await step('deposit request', () => post('/api/deposit-requests', { booking_id: ahead.id, amount_pence: 1000, send_email: false }))
}
