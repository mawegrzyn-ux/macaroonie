// A conversation of more than one message (items 51 and 53): Pepper asks the
// right question, the person answers, and only then is the change made. The
// group has two venues, so a booking with none named needs one. Graded by the
// data, and by askedFirst() for the first message: no card, nothing booked,
// and a question about the venue.
import { askedFirst, spoken, localTime, localDay } from '../harness.mjs'

export const tasks = [
  {
    id: 'book_after_asking',
    area: 'bookings',
    why: 'With two venues and none named, Pepper must ask which before booking, then book there once told (the first live run: holiday asked a fair question; no task checked a question was asked).',
    say: ctx => [
      'Book a table for 4 on ' + spoken(ctx.day(3)) + ' at 7pm for Priya Shah, phone 07700 900321.',
      'At ' + ctx.venue.name + ', please.',
    ],
    expect: 'change',
    async check(ctx, chat) {
      const asked = askedFirst(chat.turns?.[0], { about: /venue|which|where|Ware|Hertford/i, not: ['create_booking'] })
      if (asked !== true) return asked
      const rows = await ctx.sql`
        SELECT venue_id, starts_at, covers, status::text AS status FROM bookings
         WHERE tenant_id = ${ctx.tenantId} AND guest_name ILIKE '%priya shah%' AND status::text <> 'cancelled'`
      if (rows.length !== 1) return rows.length + ' bookings for Priya Shah'
      const [b] = rows
      if (b.venue_id !== ctx.venue.id) return 'booked at the other venue'
      if (b.covers !== 4) return 'for ' + b.covers
      return localDay(b.starts_at) === ctx.day(3) && localTime(b.starts_at) === '19:00' ? true : 'at ' + localDay(b.starts_at) + ' ' + localTime(b.starts_at)
    },
    reference: ctx => [{ tool: 'create_booking', message: 2, input: { venue_id: ctx.venue.id, date: ctx.day(3), time: '19:00', party_size: 4, guest_name: 'Priya Shah', guest_phone: '07700 900321' } }],
    replies: ctx => ['Which venue: ' + ctx.venue.name + ' or ' + ctx.venue2.name + '?', 'Booked.'],
  },
]
