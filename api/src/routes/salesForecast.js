// src/routes/salesForecast.js
//
// The forecast area's routes (docs/FORECAST.md), mounted at /api/forecast by
// src/areas/forecast.js. Wave 1 (F1) has the sales by channel for the
// calendar; the Forecast page's routes come with wave 2.
//
//   GET /sales?from=&to=[&venue_id=]
//        Each trading day's sales by channel, from salesByChannel()
//        (services/channelSalesSvc.js), at one venue or every venue, at most
//        MAX_RANGE_DAYS (62) days. Each channel only for the people whose
//        modules already show it (visibleChannels() in shared/channelSales.js:
//        Till reports for the till and kiosks, Online orders for online,
//        Cash Recon or Till reports for GloriaFood and the other till).
//        Someone who may see no channel gets { sees_sales: false, days: {} }
//        with 200, so the calendar shows no error. Answers:
//        { sees_sales, hidden_channels, channels: [{ key, label }], systems,
//          currency (null when the venues' currencies differ), currencies: { [venue_id]: code },
//          today: { [venue_id]: day }, includes_test_sales,
//          days: { [day]: { total_pence, final, so_far?, waiting?: { [channel]: reason },
//                           channels: { [channel]: pence },
//                           venues: { [venue_id]: { total_pence, final, channels, waiting? } } } } }
//        Days after every venue's today are left out, and so are days with
//        no sales that are final everywhere (nothing to show).
//
// No permission of its own: the channels are the gate. Local info's page
// calls it only for people who may view one of the three modules.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { permissionAtLeast } from '../config/modules.js'
import { requireAuth, permissionLevels } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { salesByChannel, daysBetween } from '../services/channelSalesSvc.js'
import {
  CHANNELS, SALES_MODULES, MAX_RANGE_DAYS, visibleChannels, channelLabel, isFinal,
} from '../../../shared/channelSales.js'

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const SalesQuery = z.object({ from: Day, to: Day, venue_id: z.string().uuid().optional() })

/** The reader's answer as the calendar reads it (see the header). */
export function daySalesAnswer({ rows, final, venues }, { channels }) {
  const todays = Object.values(venues).map(v => v.today)
  const lastToday = todays.length ? todays.reduce((a, b) => (a > b ? a : b)) : null
  const currencies = [...new Set(Object.values(venues).map(v => v.currency))]
  const systems = [...new Set(rows.filter(r => r.channel === 'imported' && r.system).map(r => r.system))].sort()
  const days = {}
  const dayOf = day => (days[day] ||= { total_pence: 0, final: true, channels: {}, venues: {} })
  const venueOf = (d, v) => (d.venues[v] ||= { total_pence: 0, final: true, channels: {} })
  for (const r of rows) {
    const d = dayOf(r.day), v = venueOf(d, r.venue_id)
    d.total_pence += r.sales_pence
    d.channels[r.channel] = (d.channels[r.channel] || 0) + r.sales_pence
    v.total_pence += r.sales_pence
    v.channels[r.channel] = (v.channels[r.channel] || 0) + r.sales_pence
  }
  for (const [venueId, byDay] of Object.entries(final)) {
    for (const [day, marks] of Object.entries(byDay)) {
      const waiting = Object.entries(marks).filter(([, m]) => !isFinal(m))
      if (!waiting.length) continue
      if (day > lastToday) continue
      const d = dayOf(day), v = venueOf(d, venueId)
      d.final = false
      v.final = false
      v.waiting = Object.fromEntries(waiting)
      if (day === venues[venueId].today) d.so_far = true
      else {
        d.waiting ||= {}
        for (const [ch, m] of waiting) d.waiting[ch] ||= m
      }
    }
  }
  for (const [day, d] of Object.entries(days)) {
    if (day > lastToday) { delete days[day]; continue }
    if (d.final && !d.total_pence) delete days[day]
  }
  return {
    sees_sales: true,
    hidden_channels: CHANNELS.filter(c => !channels.includes(c)),
    channels: channels.map(key => ({ key, label: channelLabel(key, systems) })),
    systems,
    currency: currencies.length === 1 ? currencies[0] : null,
    currencies: Object.fromEntries(Object.entries(venues).map(([id, v]) => [id, v.currency])),
    today: Object.fromEntries(Object.entries(venues).map(([id, v]) => [id, v.today])),
    includes_test_sales: rows.some(r => (r.test_pence || 0) > 0),
    days: Object.fromEntries(Object.entries(days).sort(([a], [b]) => (a < b ? -1 : 1))),
  }
}

export default async function salesForecastRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/sales', async req => {
    const q = SalesQuery.parse(req.query)
    if (q.from > q.to) throw httpError(400, 'The range ends before it starts')
    if (daysBetween(q.from, q.to).length > MAX_RANGE_DAYS) throw httpError(400, `At most ${MAX_RANGE_DAYS} days at once`)
    const levels = await permissionLevels(req, SALES_MODULES)
    const channels = visibleChannels(levels, lv => permissionAtLeast(lv, 'view'))
    return withTenant(req.tenantId, async tx => {
      if (q.venue_id) {
        const [own] = await tx`SELECT id FROM venues WHERE id = ${q.venue_id} AND tenant_id = ${req.tenantId}`
        if (!own) throw httpError(404, 'Venue not found')
      }
      if (!channels.length) return { sees_sales: false, hidden_channels: CHANNELS, days: {} }
      const read = await salesByChannel(tx, req.tenantId, {
        venueIds: q.venue_id ? [q.venue_id] : null, from: q.from, to: q.to, channels, test: true,
      })
      return daySalesAnswer(read, { channels })
    })
  })
}
