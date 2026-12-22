// src/reports/work/vouchers.js
//
// Gift vouchers worked out in code for a report run (gift vouchers step P1),
// merged into WORKS in work/index.js.
//
//   voucher_balances  the liability: one row per voucher with value left as
//                     at the end of each period the report asks for (and the
//                     one it is compared with; `periods`, never the widened
//                     `ranges`), from voucherSvc.balancesAt(),
//                     the rows of liabilityAt(), the one balance function.
//                     The end of a period is the last second of its last day
//                     in the group's time zone (its home venue's), or now
//                     when that day isn't over; a period that hasn't started
//                     has no rows. Each row's day is that last day (today for
//                     a period not over), so it sits inside the period.
//                     A report's venues narrow it to the vouchers they sold:
//                     the website's and the office's (Head office) show only
//                     with every venue.

import { balancesAt, homeVenue } from '../../services/voucherSvc.js'
import { dayEnd, localDay } from '../../../../shared/vouchers.js'

export const VOUCHER_WORKS = {
  voucher_balances: {
    columns: [
      ['tenant_id', 'uuid'], ['id', 'text'], ['voucher_id', 'uuid'], ['date', 'date'], ['venue_id', 'uuid'],
      ['design_id', 'uuid'], ['kind', 'text'], ['sold_channel', 'text'],
      ['gross', 'int'], ['spv_vat', 'int'], ['net', 'int'],
    ],
    async fill(tx, { tenantId, venueIds, periods, now = new Date() }) {
      const home = await homeVenue(tx, tenantId)
      const tz = home?.timezone || 'Europe/London'
      const today = localDay(now, tz)
      const days = new Set()
      // The periods as the report asks for them, never widened for a weekly subject beside it
      // (ranges are: up to six days past a period's end, gift vouchers P1 review fixes).
      for (const r of periods?.length ? periods : [{ from: null, to: null }]) {
        if (r.from && r.from > today) continue
        days.add(!r.to || r.to >= today ? today : r.to)
      }
      const out = []
      for (const day of days) {
        // A past day: everything before the next day starts (dayEnd() is a second short of it,
        // and a movement carries microseconds), so it adds up with the movements of that day.
        const rows = day === today
          ? await balancesAt(tx, tenantId, now, { venueIds: venueIds || null })
          : await balancesAt(tx, tenantId, new Date(dayEnd(day, tz).getTime() + 1000), { venueIds: venueIds || null, before: true })
        for (const v of rows) {
          out.push({
            tenant_id: tenantId, id: v.id + ':' + day, voucher_id: v.id, date: day, venue_id: v.sold_venue_id,
            design_id: v.design_id, kind: v.kind, sold_channel: v.sold_channel,
            gross: v.gross, spv_vat: v.spv_vat, net: v.net,
          })
        }
      }
      return out
    },
  },
}
