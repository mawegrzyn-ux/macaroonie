// src/components/forecast/shared.jsx
//
// The forecast area's parts other areas place (public in areas.json): the
// day's sales by channel for the Local info calendar (docs/FORECAST.md
// section 2). Local info (step L1) calls useDaySales() beside its items and
// places <CellSales> in each day cell and <DaySales> in the day window. From
// F2 the route adds the manager's forecast on the days to come (to_come,
// forecast_pence) for people with Forecast View, and these parts show it:
// Local info's files don't change for it.
//
//   useSeesSales()          may the person see any channel (View on Till
//                           reports, Online orders or Cash Recon)
//   useDaySales({ venueId, from, to })
//                           GET /api/forecast/sales, query key
//                           ['forecast-sales', venueId || 'all', from, to];
//                           runs only for someone who may see a channel
//   salesWords(day, currency)
//                           a day's sales for a cell's spoken label ("Forecast
//                           £1,400" on a day to come), or ''
//   <CellSales day currency mode>
//                           the cell's line: the total, compact unless the
//                           cell is wide ('titles'); muted with "so far" today;
//                           "Waiting" on a past day still waiting with nothing
//                           counted yet (FORECAST.md 1.6: never a 0), a clock
//                           in the narrow width where the word has no room;
//                           on a day to come, the forecast, muted and italic
//   <DaySales data date venueNames>
//                           the day window's block: each channel, the total,
//                           what is still waiting and why, each venue; on a
//                           day to come the forecast, with a link to the
//                           Forecast page for people with Forecast View
//
// The figures are sales after discounts with VAT in (the Z's Net sales for
// our till); the rules are shared/channelSales.js, the reader
// api/src/services/channelSalesSvc.js.

import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Clock } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn } from '@/lib/utils'
import { moneyWords, channelLabel } from '@shared/channelSales.js'
import { mondayOf } from '@shared/reports/period.js'

/** May the person see the sales of any channel (the route answers sees_sales: false otherwise)? */
export function useSeesSales() {
  const till = usePermission('pos_reports')
  const online = usePermission('web_orders')
  const cash = usePermission('cash_recon')
  return till.canView || online.canView || cash.canView
}

/** The sales by channel of each trading day from..to, at one venue (venueId) or every venue (null). */
export function useDaySales({ venueId = null, from, to } = {}) {
  const api = useApi()
  const sees = useSeesSales()
  return useQuery({
    queryKey: ['forecast-sales', venueId || 'all', from, to],
    queryFn: () => {
      const qs = new URLSearchParams({ from, to })
      if (venueId) qs.set('venue_id', venueId)
      return api.get('/forecast/sales?' + qs.toString())
    },
    enabled: sees && !!from && !!to,
    staleTime: 60_000,
  })
}

const labelOf = (data, key) => data?.channels?.find(c => c.key === key)?.label || channelLabel(key, data?.systems)

/**
 * A past day (or a venue's day) that is not final and has nothing counted
 * yet: it shows "Waiting" with the reason, never a 0 (FORECAST.md 1.6).
 * Today's 0 is a figure ("so far"), so it is not one.
 */
const waitingOnly = (d, isToday = !!d?.so_far) => !!d && !d.final && !isToday && !d.total_pence
const reasonsOf = d => [...new Set(Object.values(d?.waiting || {}).filter(r => typeof r === 'string'))].join('; ')

/** A day's sales in words for the cell's spoken label: "Sales £1,240", "Sales so far £320", "... still waiting". '' with none. */
export function salesWords(day, currency) {
  if (!day || !currency) return ''
  if (day.to_come) return day.forecast_pence != null ? 'Forecast ' + moneyWords(day.forecast_pence, currency) : ''
  if (waitingOnly(day)) return 'Sales waiting: ' + (reasonsOf(day) || 'not in yet')
  const total = moneyWords(day.total_pence, currency)
  if (day.so_far) return 'Sales so far ' + total
  return 'Sales ' + total + (day.final ? '' : ', still waiting for some figures')
}

/**
 * The day cell's sales line, at the bottom of the cell. mode is the cell's
 * width ('titles' | 'icons' | 'narrow'): the full figure in wide cells, else
 * compact. Nothing for no day, and nothing when the venues' currencies
 * differ (currency null: the page says to pick a venue).
 */
export function CellSales({ day, currency, mode = 'titles' }) {
  if (!day || !currency) return null
  const compact = mode !== 'titles'
  // A day to come: the manager's forecast, in the forecast's muted italic.
  if (day.to_come) {
    if (day.forecast_pence == null) return null
    return (
      <span data-testid="li-cell-sales" data-forecast="1" data-pence={day.forecast_pence} title={salesWords(day, currency)}
        className={cn('mt-auto block min-w-0 truncate text-right tabular-nums leading-4 italic text-muted-foreground',
          mode === 'narrow' ? 'text-[10px]' : 'text-[11px] sm:text-xs')}>
        {moneyWords(day.forecast_pence, currency, { compact })}
      </span>
    )
  }
  const waiting = waitingOnly(day)
  const text = !waiting ? moneyWords(day.total_pence, currency, { compact })
    : mode === 'narrow' ? <Clock className="ml-auto w-3 h-3" aria-hidden="true" data-testid="li-cell-sales-waiting" /> : 'Waiting'
  const title = salesWords(day, currency)
  return (
    <span data-testid="li-cell-sales" data-final={day.final ? '1' : '0'} data-so-far={day.so_far ? '1' : '0'} data-pence={day.total_pence}
      data-waiting={waiting ? '1' : '0'}
      title={title}
      className={cn('mt-auto block min-w-0 truncate text-right tabular-nums leading-4',
        mode === 'narrow' ? 'text-[10px]' : 'text-[11px] sm:text-xs',
        day.so_far ? 'text-muted-foreground' : 'font-medium',
        !day.final && !day.so_far && 'text-muted-foreground')}>
      {text}
    </span>
  )
}

/**
 * The day window's Sales block: each channel the person may see with its
 * figure, the total ("so far" today), what is still waiting and why, each
 * venue's total when it shows every venue (venueNames: { [id]: name }), and
 * a link to Till reports for people who may view them.
 */
export function DaySales({ data, date, venueNames = {} }) {
  const tillReports = usePermission('pos_reports')
  const forecast = usePermission('forecast')
  if (!data?.sees_sales) return null
  const day = data.days?.[date]
  if (!day) return null
  const currency = data.currency
  const venueIds = Object.keys(data.currencies || {})
  const forecastLink = '/forecast?' + new URLSearchParams({ ...(venueIds.length === 1 ? { venue: venueIds[0] } : {}), week: mondayOf(date) }).toString()
  if (day.to_come) return <DayForecast data={data} day={day} venueNames={venueNames} link={forecast.canView ? forecastLink : null} />
  const money = p => (currency ? moneyWords(p, currency) : null)
  const shown = (data.channels || []).filter(c => day.channels?.[c.key] || day.waiting?.[c.key])
  // Each venue's line whenever the answer covers more than one venue (Every
  // venue), even on a day only one of them sold: with two currencies there
  // is no total, so the venues are the only figures (FORECAST.md 2.3).
  const venues = Object.entries(day.venues || {})
  const everyVenue = Object.keys(data.currencies || {}).length > 1
  return (
    <section data-testid="day-sales" data-final={day.final ? '1' : '0'} className="rounded-lg border bg-background">
      <div className="section-head px-3 py-2 flex items-center justify-between gap-2 rounded-t-lg">
        <h3 className="text-sm font-semibold">Sales{day.so_far ? ' so far' : ''}</h3>
        {currency && <span className="text-sm font-semibold tabular-nums" data-testid="day-sales-total">{waitingOnly(day) ? 'Waiting' : money(day.total_pence)}</span>}
      </div>
      <div className="px-3 py-2 space-y-1.5 text-sm">
        {currency && shown.map(c => (
          <div key={c.key} className="flex items-baseline justify-between gap-2" data-testid="day-sales-channel" data-channel={c.key}>
            <span className="min-w-0">
              {labelOf(data, c.key)}
              {day.waiting?.[c.key] && <span className="block text-xs text-muted-foreground">{day.waiting[c.key]}</span>}
            </span>
            <span className="tabular-nums">{!day.channels?.[c.key] && day.waiting?.[c.key] ? 'Waiting' : money(day.channels?.[c.key] || 0)}</span>
          </div>
        ))}
        {!currency && <p className="text-xs text-muted-foreground">Your venues use more than one currency: each venue's sales are below.</p>}
        {everyVenue && venues.length > 0 && (
          <div className="pt-1.5 border-t space-y-1">
            {venues.map(([id, v]) => {
              const waiting = waitingOnly(v, data.today?.[id] === date)
              return (
                <div key={id} className="flex items-baseline justify-between gap-2 text-xs" data-testid="day-sales-venue" data-venue={id}>
                  <span className="min-w-0 truncate">{venueNames[id] || 'A venue'}{v.final || waiting ? '' : ' (not final yet)'}</span>
                  <span className="tabular-nums">{waiting ? 'Waiting' : moneyWords(v.total_pence, data.currencies?.[id] || currency || 'GBP')}</span>
                </div>
              )
            })}
          </div>
        )}
        {(data.hidden_channels?.length > 0 || data.includes_test_sales) && (
          <p className="text-xs text-muted-foreground">
            {data.includes_test_sales ? "Includes the till's test sales. " : ''}
            {data.hidden_channels?.length ? 'Only the channels you may see.' : ''}
          </p>
        )}
        {forecast.canView ? (
          <Link to={forecastLink} className="inline-flex items-center min-h-[48px] text-sm text-primary underline-offset-2 hover:underline touch-manipulation">
            Sales forecast
          </Link>
        ) : tillReports.canView && (
          <Link to="/pos/reports" className="inline-flex items-center min-h-[48px] text-sm text-primary underline-offset-2 hover:underline touch-manipulation">
            Till reports
          </Link>
        )}
      </div>
    </section>
  )
}

/** The day window's block on a day to come: the manager's forecast, each venue's when it shows every venue. */
function DayForecast({ data, day, venueNames, link }) {
  const currency = data.currency
  const venues = Object.entries(day.venues || {}).filter(([, v]) => v.forecast_pence != null)
  const everyVenue = Object.keys(data.currencies || {}).length > 1
  return (
    <section data-testid="day-sales" data-forecast="1" className="rounded-lg border bg-background">
      <div className="section-head px-3 py-2 flex items-center justify-between gap-2 rounded-t-lg">
        <h3 className="text-sm font-semibold">Forecast</h3>
        {currency && <span className="text-sm font-semibold tabular-nums italic" data-testid="day-sales-total">{moneyWords(day.forecast_pence, currency)}</span>}
      </div>
      <div className="px-3 py-2 space-y-1.5 text-sm">
        <p className="text-xs text-muted-foreground">
          The forecast entered on the Forecast page{data.hidden_channels?.length ? ', for the channels you may see' : ''}.
        </p>
        {everyVenue && venues.map(([id, v]) => (
          <div key={id} className="flex items-baseline justify-between gap-2 text-xs" data-testid="day-sales-venue" data-venue={id}>
            <span className="min-w-0 truncate">{venueNames[id] || 'A venue'}</span>
            <span className="tabular-nums italic">{moneyWords(v.forecast_pence, data.currencies?.[id] || currency || 'GBP')}</span>
          </div>
        ))}
        {link && (
          <Link to={link} className="inline-flex items-center min-h-[48px] text-sm text-primary underline-offset-2 hover:underline touch-manipulation">
            Sales forecast
          </Link>
        )}
      </div>
    </section>
  )
}
