// Forecast (step F1, docs/FORECAST.md): the calendar's sales by channel,
// GET /api/forecast/sales. It makes no rows: it reads the till's, online
// ordering's, GloriaFood's and the other till's (made by their areas'
// fixtures). Its venue comes in the query, which the sweep's reads (routes
// with an id in the address) don't reach, so the read is kept with the
// writes: the sweep sends it again as the other tenant, who must be refused.
import { MONDAY } from './parts.mjs'

export const order = 230

export async function fill(ctx) {
  const { V, step, get, writes } = ctx
  const url = `/api/forecast/sales?from=${MONDAY}&to=2026-10-25&venue_id=${V}`
  const got = await step('sales by channel', () => get(url))
  if (got) writes.push({ method: 'GET', url, body: undefined })
}
