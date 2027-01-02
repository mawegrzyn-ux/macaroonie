// src/reports/catalogue/bookings.js
//
// Table bookings in the report catalogue. A booking sits on the day it is
// for, at its venue's own time. Guests and bookings count unless the
// booking was cancelled or a no-show (the bookings page's own rule for its
// figures); cancellations and no-shows have their own measures.

import { subject, text, number, money, yesno, choice, moment, duration, sum, avg, count, ratio, one, many } from './define.js'

const DAY = '({t}.starts_at AT TIME ZONE {tz})::date'
const LIVE = "{t}.status NOT IN ('cancelled', 'no_show')"
const PAID = "{t}.status IN ('succeeded', 'refunded', 'partially_refunded')"
const LEAD = '((' + DAY + ') - ({t}.created_at AT TIME ZONE {tz})::date)'

// Seconds at the table, when both taps were made as it happened (migration 454). Under five minutes: both tapped at once.
const SECS = 'EXTRACT(EPOCH FROM ({t}.left_at - {t}.seated_at))'
const REAL = '(CASE WHEN ' + SECS + ' >= 300 THEN ' + SECS + ' END)'
const WAIT = 'EXTRACT(EPOCH FROM ({t}.seated_at - {t}.arrived_at))'
const TIMED = '{t}.status = \'checked_out\' AND ' + REAL + ' IS NOT NULL'

/** Where these subjects come in the catalogue (index.js gathers this folder by it, then by file name). */
export const order = 40

/**
 * This area's tables that no subject reads, and why (decisions.js gathers
 * them): settings (how something is set up) and out ({ reason: [tables] }).
 */
export const decisions = {
  settings: [
    'booking_rules', 'deposit_rules', 'venue_schedule_templates', 'venue_sittings', 'sitting_slot_caps',
    'schedule_date_overrides', 'override_sittings', 'override_slot_caps', 'schedule_exceptions',
    'exception_day_templates', 'exception_sittings', 'exception_sitting_slot_caps', 'disallowed_table_pairs',
    'email_templates', 'email_look',
  ],
  out: {
    'Secrets and keys': ['venue_email_settings', 'text_settings'],
    // Text messages (migration 444): the log and the counts are the Texts page's (outstanding texts 848).
    'Shown on the Texts page': ['text_venue_settings', 'text_messages', 'text_links', 'text_stops'],
    'Working state that changes from minute to minute': ['booking_holds', 'table_occupancy'],
    'Reached only through the row they belong to': ['table_combination_members'],
    // Wave 4 (migration 391): what a booking asked the guest for (a pay link,
    // a card hold); the money itself is the payments subject.
    'What a booking asked for, its money in the payments subject': ['deposit_requests'],
    'No longer written (booking emails are in email_log, reported as bookings.emails)': ['notification_log'],
  },
}

export const subjects = [
  subject({
    key: 'bookings.sections',
    label: 'Table sections',
    one: 'section',
    area: 'bookings',
    module: 'bookings',
    about: 'The sections your tables are grouped in (Main room, Terrace).',
    from: 'venue_sections',
    name: 'name',
    venue: 'venue_id',
    fields: {
      name: text('name'),
      active: yesno('is_active', { label: 'In use' }),
    },
    measures: { sections: count({ label: 'Sections' }) },
    list: ['name', 'venue.name', 'active'],
    sort: [{ by: 'name', dir: 'asc' }],
    skip: ['sort_order', 'created_at'],
  }),

  subject({
    key: 'bookings.tables',
    label: 'Tables',
    one: 'table',
    area: 'bookings',
    module: 'bookings',
    about: 'Your tables, with how many each seats.',
    from: 'tables',
    name: 'name',
    venue: 'venue_id',
    fields: {
      name: text('label'),
      min_covers: number('min_covers', { label: 'Seats at least', decimals: 0 }),
      max_covers: number('max_covers', { label: 'Seats at most', decimals: 0 }),
      active: yesno('is_active', { label: 'In use' }),
      unallocated: yesno('is_unallocated', { label: 'The Unallocated row' }),
    },
    measures: {
      tables: count({ label: 'Tables', where: '{t}.is_active AND NOT {t}.is_unallocated', about: 'Tables in use (the Unallocated row isn\'t a table).' }),
      seats: sum('max_covers', { label: 'Seats', where: '{t}.is_active AND NOT {t}.is_unallocated', about: 'The most guests the tables in use take.' }),
    },
    links: {
      section: one('bookings.sections', 'section_id', { label: 'Section' }),
      floor_area: one('till.floor_areas', 'floor_area_id', { label: 'Floor area on the till' }),
    },
    list: ['name', 'venue.name', 'section.name', 'min_covers', 'max_covers', 'active'],
    sort: [{ by: 'name', dir: 'asc' }],
    // Where a table sits on the till's floor plan isn't something to report on.
    skip: ['sort_order', 'created_at', 'updated_at', 'pos_x', 'pos_y', 'pos_w', 'pos_h', 'shape', 'rotation'],
  }),

  subject({
    key: 'bookings.combinations',
    label: 'Table combinations',
    one: 'table combination',
    area: 'bookings',
    module: 'bookings',
    about: 'Tables set up to be booked together for bigger parties (T8 + T9), with how many guests each combination seats.',
    from: 'table_combinations',
    name: 'name',
    venue: 'venue_id',
    fields: {
      name: text('name'),
      min_covers: number('min_covers', { label: 'Seats at least', decimals: 0 }),
      max_covers: number('max_covers', { label: 'Seats at most', decimals: 0 }),
      active: yesno('is_active', { label: 'In use' }),
    },
    measures: {
      combinations: count({ label: 'Table combinations', where: '{t}.is_active' }),
    },
    links: {
      bookings: many('bookings.bookings', 'combination_id', { label: 'Bookings on it' }),
    },
    list: ['name', 'venue.name', 'min_covers', 'max_covers', 'active'],
    sort: [{ by: 'name', dir: 'asc' }],
    skip: ['created_at', 'updated_at'],
  }),

  subject({
    key: 'bookings.bookings',
    label: 'Bookings',
    one: 'booking',
    area: 'bookings',
    module: 'bookings',
    about: 'Every table booking, on the day it is for. Bookings and guests count unless the booking was cancelled or a no-show.',
    from: 'bookings',
    name: 'reference',
    venue: 'venue_id',
    open: { page: '/bookings?booking=:id', module: 'bookings' },
    date: { sql: DAY, bound: '{t}.starts_at', label: 'Day', about: 'The day the booking is for, at the venue.' },
    fields: {
      reference: text('reference'),
      status: choice({ sql: '{t}.status::text' }, {
        unconfirmed: 'Unconfirmed', confirmed: 'Confirmed', reconfirmed: 'Re-confirmed', arrived: 'Arrived',
        seated: 'Seated', checked_out: 'Left', cancelled: 'Cancelled', no_show: 'No-show', pending_payment: 'Waiting for payment',
      }),
      covers: number('covers', { label: 'Guests', adds: true, decimals: 0, synonyms: ['covers', 'pax', 'heads'] }),
      party_size: choice({ sql: "(CASE WHEN {t}.covers <= 2 THEN '1_2' WHEN {t}.covers <= 4 THEN '3_4' WHEN {t}.covers <= 6 THEN '5_6' WHEN {t}.covers <= 8 THEN '7_8' ELSE '9_up' END)" },
        { '1_2': '1 or 2', '3_4': '3 or 4', '5_6': '5 or 6', '7_8': '7 or 8', '9_up': '9 or more' }, { label: 'Party size' }),
      starts_at: moment('starts_at', { label: 'Starts' }),
      ends_at: moment('ends_at', { label: 'Ends' }),
      length: duration({ sql: 'EXTRACT(EPOCH FROM ({t}.ends_at - {t}.starts_at))' }, { label: 'Length' }),
      arrived_at: moment('arrived_at', { label: 'Arrived at', about: 'When staff marked them Arrived, as it happened. Kept since 2 January 2027.' }),
      seated_at: moment('seated_at', { label: 'Seated at', about: 'When staff marked them Seated, as it happened. Kept since 2 January 2027.' }),
      left_at: moment('left_at', { label: 'Left at', about: 'When staff marked them Left, as it happened. Kept since 2 January 2027.' }),
      real_length: duration({ sql: REAL }, { label: 'Real length', about: 'From Seated to Left. Empty when either wasn\'t marked as it happened, or both were marked within five minutes.',
        synonyms: ['table time', 'dwell time', 'how long guests stayed'] }),
      planned_length: duration({ sql: '({t}.planned_mins * 60)' }, { label: 'Planned length when seated', about: 'How long the table was booked for as the guests sat down, whatever staff changed after.' }),
      wait: duration({ sql: WAIT }, { label: 'Wait for the table', about: 'From Arrived to Seated.' }),
      created_at: moment('created_at', { label: 'Booked at' }),
      lead_days: number({ sql: LEAD }, { label: 'Days booked ahead', decimals: 0 }),
      booked_ahead: choice({ sql: `(CASE WHEN ${LEAD} <= 0 THEN 'same_day' WHEN ${LEAD} = 1 THEN 'day_before' WHEN ${LEAD} <= 6 THEN 'week' WHEN ${LEAD} <= 13 THEN 'two_weeks' ELSE 'longer' END)` },
        { same_day: 'On the day', day_before: 'The day before', week: '2 to 6 days ahead', two_weeks: '1 to 2 weeks ahead', longer: 'More than 2 weeks ahead' }, { label: 'Booked ahead' }),
      source: choice({ sql: "COALESCE({t}.source, 'direct')" },
        { direct: 'The website or staff', walk_in: 'Walked in', staff_chat: 'Pepper, for staff', staff_mcp: 'A staff AI app', guest_chat: 'The website chat', guest_whatsapp: 'WhatsApp', guest_mcp: 'A guest AI app' }, { label: 'Booked through' }),
      guest_kind: choice({ sql: `(CASE WHEN {t}.customer_id IS NULL THEN 'unknown'
              WHEN EXISTS (SELECT 1 FROM bookings b2
                            WHERE b2.customer_id = {t}.customer_id AND b2.tenant_id = {t}.tenant_id
                              AND b2.starts_at < {t}.starts_at AND b2.status NOT IN ('cancelled', 'no_show')) THEN 'returning'
              ELSE 'new' END)` },
        { new: 'New guest', returning: 'Returning guest', unknown: 'No customer record' }, { label: 'New or returning', about: 'Returning: the same customer has an earlier booking that wasn\'t cancelled or a no-show.' }),
      guest_name: text('guest_name', { label: 'Guest name', pii: true }),
      guest_email: text('guest_email', { label: 'Guest email', pii: true }),
      guest_phone: text('guest_phone', { label: 'Guest phone', pii: true }),
      guest_notes: text('guest_notes', { label: 'Guest notes', pii: true }),
      staff_notes: text('operator_notes', { label: 'Staff notes', pii: true }),
      table_locked: yesno('table_locked', { label: 'Table locked' }),
      reminder_sent_at: moment('reminder_sent_at', { label: 'Reminder sent' }),
    },
    measures: {
      bookings: count({ label: 'Bookings', where: LIVE, about: 'Not counting cancelled bookings and no-shows.' }),
      guests: sum('covers', { label: 'Guests', where: LIVE, about: 'Guests booked, not counting cancelled bookings and no-shows.',
        synonyms: ['covers booked', 'booked covers', 'pax booked'],
        instructions: 'Guests booked. For guests who ate (walk-ins too) use Guests of Checks.' }),
      made: count({ label: 'Bookings made', about: 'Every booking, cancelled ones and no-shows included.' }),
      cancelled: count({ label: 'Cancelled', where: "{t}.status = 'cancelled'", about: 'Bookings cancelled.',
        synonyms: ['cancellations'] }),
      no_shows: count({ label: 'No-shows', where: "{t}.status = 'no_show'", about: 'Bookings marked as no-shows.',
        synonyms: ['didnt turn up', 'did not show', 'stood up'],
        examples: ['how many no-shows last month', 'no-shows by day of the week'] }),
      expected: count({ label: 'Bookings not cancelled', where: "{t}.status <> 'cancelled'", about: 'Every booking but the cancelled ones; no-shows included.' }),
      no_show_rate: ratio('no_shows', 'expected', { type: 'percent', label: 'No-show rate', about: 'No-shows out of the bookings that weren\'t cancelled.',
        synonyms: ['no show percentage'], instructions: 'A rate: read it from the rows, never work it out from the counts yourself.' }),
      cancel_rate: ratio('cancelled', 'made', { type: 'percent', label: 'Cancelled rate', about: 'Cancelled bookings out of every booking made.' }),
      average_party: ratio('guests', 'bookings', { label: 'Average party', decimals: 1, about: 'Guests divided by bookings, not counting cancelled bookings and no-shows.' }),
      timed: count({ label: 'Bookings timed', where: TIMED, about: 'Bookings whose guests were marked Seated and Left as it happened. Times are kept since 2 January 2027.' }),
      average_real_length: avg({ sql: REAL }, { type: 'duration', label: 'Average real length', where: TIMED, about: 'From Seated to Left, over the bookings timed.',
        synonyms: ['average table time', 'average dwell time', 'turn time'], instructions: 'Real table time. Say how many bookings were timed: it only counts those.' }),
      average_planned_length: avg({ sql: '({t}.planned_mins * 60)' }, { type: 'duration', label: 'Average planned length', where: TIMED, about: 'How long the same bookings were planned for as their guests sat down.' }),
      average_wait: avg({ sql: WAIT }, { type: 'duration', label: 'Average wait for the table', where: '{t}.arrived_at IS NOT NULL AND {t}.seated_at IS NOT NULL', about: 'From Arrived to Seated, over the bookings marked both.' }),
      average_lead: avg({ sql: LEAD }, { label: 'Average days ahead', decimals: 1, where: LIVE, about: 'How many days before their day bookings were made, on average; cancelled bookings and no-shows left out.' }),
    },
    links: {
      table: one('bookings.tables', 'table_id', { label: 'Table' }),
      customer: one('guests.customers', 'customer_id', { label: 'Customer', needs: 'customers' }),
      deposits: many('bookings.deposits', 'booking_id', { label: 'Deposits' }),
      combination: one('bookings.combinations', 'combination_id', { label: 'Table combination' }),
      emails: many('bookings.emails', 'booking_id', { label: 'Emails sent' }),
    },
    list: ['date', 'starts_at', 'venue.name', 'guest_name', 'covers', 'table.name', 'status', 'reference'],
    sort: [{ by: 'starts_at', dir: 'desc' }],
    // manage_token is the guest's key to their booking: never offered.
    // is_generated marks bookings made on the Test data page (migration 370),
    // which reports read like real bookings on purpose, as the till's do.
    // times_undone: what a mis-tap cleared, for ten minutes' use (migration 454).
    skip: ['updated_at', 'manage_token', 'is_generated', 'times_undone'],
  }),

  subject({
    key: 'bookings.deposits',
    label: 'Booking deposits',
    one: 'deposit',
    area: 'bookings',
    module: 'bookings',
    about: 'Deposits guests paid with their bookings, on the day each was paid, with what was refunded.',
    from: 'payments',
    name: 'reference',
    venue: { sql: '{booking}.venue_id' },
    open: 'booking',
    date: { sql: '({t}.created_at AT TIME ZONE {tz})::date', bound: '{t}.created_at', label: 'Day paid' },
    fields: {
      reference: text({ sql: '{booking}.reference' }, { label: 'Booking' }),
      status: choice({ sql: '{t}.status::text' }, { pending: 'Not paid yet', succeeded: 'Paid', failed: 'Failed', refunded: 'Refunded', partially_refunded: 'Partly refunded' }),
      amount: money('amount', { unit: 'pounds' }),
      refunded: money('refunded_amount', { unit: 'pounds' }),
      kept: money({ sql: '({t}.amount - {t}.refunded_amount)' }, { unit: 'pounds', label: 'Kept' }),
      paid_at: moment('created_at', { label: 'Paid at' }),
      refunded_at: moment('refunded_at', { label: 'Refunded at' }),
      refund_hours: number('refund_hours_before', { label: 'Refunded if cancelled this many hours before', decimals: 0 }),
    },
    measures: {
      deposits: count({ label: 'Deposits', where: PAID, about: 'Deposits paid (refunded ones included).' }),
      taken: sum('amount', { type: 'money', unit: 'pounds', label: 'Deposits taken', where: PAID, about: 'What the deposits paid came to, before refunds.' }),
      refunded_total: sum('refunded_amount', { type: 'money', unit: 'pounds', label: 'Refunded', where: PAID, about: 'What was given back of the deposits.' }),
      kept_total: sum({ sql: '({t}.amount - {t}.refunded_amount)' }, { type: 'money', unit: 'pounds', label: 'Kept', where: PAID, about: 'Deposits taken less what was refunded.' }),
    },
    links: {
      booking: one('bookings.bookings', 'booking_id', { label: 'Booking' }),
    },
    list: ['date', 'reference', 'booking.guest_name', 'status', 'amount', 'refunded', 'kept'],
    sort: [{ by: 'paid_at', dir: 'desc' }],
    // Stripe's own ids and account, and the currency (a venue's currency is the one reports use).
    skip: ['stripe_pi_id', 'stripe_account', 'refund_ids', 'currency', 'updated_at'],
  }),

  subject({
    key: 'bookings.emails',
    label: 'Emails sent',
    one: 'email',
    area: 'bookings',
    module: 'email_templates',
    about: 'Every email sent to guests for bookings and online orders (confirmations, reminders, changes, cancellations, order ready), with whether it went or failed. Test emails sent from the Emails page are listed as Test email.',
    from: 'email_log',
    venue: { sql: 'COALESCE({booking}.venue_id, {order}.venue_id)' },
    date: { sql: '({t}.created_at AT TIME ZONE {tz})::date', bound: '{t}.created_at', label: 'Day' },
    fields: {
      type: choice({ sql: "(CASE WHEN right({t}.template_type, 5) = '_test' THEN 'test' ELSE {t}.template_type END)" }, {
        confirmation: 'Booking confirmation', reminder: 'Booking reminder', modification: 'Booking change', cancellation: 'Booking cancelled',
        ai_access_code: 'Pepper access code', order_confirmation: 'Order confirmation', order_ready: 'Order ready', order_sent: 'Order on its way', order_cancelled: 'Order cancelled',
        test: 'Test email',
      }, { label: 'Email' }),
      to: text('recipient', { label: 'Sent to', pii: true }),
      subject: text('subject'),
      provider: choice('provider', { sendgrid: 'SendGrid', postmark: 'Postmark', mailgun: 'Mailgun', ses: 'Amazon SES', smtp: 'SMTP' }, { label: 'Sent through' }),
      status: choice('status', { queued: 'Waiting', sent: 'Sent', failed: 'Failed', bounced: 'Bounced', skipped: 'Not sent' }),
      error: text('error', { label: 'Problem' }),
      sent_at: moment('sent_at', { label: 'Sent' }),
      made_at: moment('created_at', { label: 'Made' }),
    },
    measures: {
      emails: count({ label: 'Emails' }),
      sent: count({ label: 'Sent', where: "{t}.status = 'sent'" }),
      failed: count({ label: 'Failed or bounced', where: "{t}.status IN ('failed', 'bounced')", about: 'Emails the provider refused, or that bounced.' }),
      failed_rate: ratio('failed', 'emails', { type: 'percent', label: 'Failed (%)' }),
    },
    links: {
      booking: one('bookings.bookings', 'booking_id', { label: 'Booking' }),
      order: one('online.orders', 'order_id', { label: 'Online order', needs: 'web_orders' }),
    },
    list: ['made_at', 'type', 'to', 'status', 'error'],
    sort: [{ by: 'made_at', dir: 'desc' }],
    // The provider's own message id.
    skip: ['provider_id'],
  }),
]
