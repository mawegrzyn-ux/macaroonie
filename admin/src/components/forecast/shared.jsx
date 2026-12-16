// src/components/forecast/shared.jsx
//
// The forecast area's parts other areas place (public in areas.json): the
// day's sales by channel for the Local info calendar (docs/FORECAST.md
// section 2). Wave 1 (F1) has no page of its own; Local info (step L1) calls
// useDaySales() beside its items and places <CellSales> in each day cell and
// <DaySales> in the day window. When wave 2 adds forecasts to the route,
// these parts show them and Local info's files don't change again.
//
//   useSeesSales()          may the person see any channel (View on Till
//                           reports, Online orders or Cash Recon)
//   useDaySales({ venueId, from, to })
//                           GET /api/forecast/sales, query key
//                           ['forecast-sales', venueId || 'all', from, to];
//                           runs only for someone who may see a channel
//   salesWords(day, currency)
//                           a day's sales for a cell's spoken label, or ''
//   <CellSales day currency mode>
//                           the cell's line: the total, compact unless the
//                           cell is wide ('titles'); muted with "so far" today
//   <DaySales data date venueNames>
//                           the day window's block: each channel, the total,
//                           what is still waiting and why, each venue
//
// The figures are sales after discounts with VAT in (the Z's Net sales for
// our till); the rules are shared/channelSales.js, the reader
// api/src/services/channelSalesSvc.js.

import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn } from '@/lib/utils'
import { moneyWords, channelLabel } from '@shared/channelSales.js'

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

/** A day's sales in words for the cell's spoken label: "Sales £1,240", "Sales so far £320", "... still waiting". '' with none. */
export function salesWords(day, currency) {
  if (!day || !currency) return ''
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
  const text = moneyWords(day.total_pence, currency, { compact })
  const full = moneyWords(day.total_pence, currency)
  const title = day.so_far ? `Sales so far ${full}` : day.final ? `Sales ${full}` : `Sales ${full}, still waiting for some figures`
  return (
    <span data-testid="li-cell-sales" data-final={day.final ? '1' : '0'} data-so-far={day.so_far ? '1' : '0'} data-pence={day.total_pence}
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
  if (!data?.sees_sales) return null
  const day = data.days?.[date]
  if (!day) return null
  const currency = data.currency
  const money = p => (currency ? moneyWords(p, currency) : null)
  const shown = (data.channels || []).filter(c => day.channels?.[c.key] || day.waiting?.[c.key])
  const venues = Object.entries(day.venues || {})
  return (
    <section data-testid="day-sales" data-final={day.final ? '1' : '0'} className="rounded-lg border bg-background">
      <div className="section-head px-3 py-2 flex items-center justify-between gap-2 rounded-t-lg">
        <h3 className="text-sm font-semibold">Sales{day.so_far ? ' so far' : ''}</h3>
        {currency && <span className="text-sm font-semibold tabular-nums" data-testid="day-sales-total">{money(day.total_pence)}</span>}
      </div>
      <div className="px-3 py-2 space-y-1.5 text-sm">
        {currency && shown.map(c => (
          <div key={c.key} className="flex items-baseline justify-between gap-2" data-testid="day-sales-channel" data-channel={c.key}>
            <span className="min-w-0">
              {labelOf(data, c.key)}
              {day.waiting?.[c.key] && <span className="block text-xs text-muted-foreground">{day.waiting[c.key]}</span>}
            </span>
            <span className="tabular-nums">{money(day.channels?.[c.key] || 0)}</span>
          </div>
        ))}
        {!currency && <p className="text-xs text-muted-foreground">Your venues use more than one currency: each venue's sales are below.</p>}
        {venues.length > 1 && (
          <div className="pt-1.5 border-t space-y-1">
            {venues.map(([id, v]) => (
              <div key={id} className="flex items-baseline justify-between gap-2 text-xs" data-testid="day-sales-venue" data-venue={id}>
                <span className="min-w-0 truncate">{venueNames[id] || 'A venue'}{v.final ? '' : ' (not final yet)'}</span>
                <span className="tabular-nums">{moneyWords(v.total_pence, data.currencies?.[id] || currency || 'GBP')}</span>
              </div>
            ))}
          </div>
        )}
        {(data.hidden_channels?.length > 0 || data.includes_test_sales) && (
          <p className="text-xs text-muted-foreground">
            {data.includes_test_sales ? "Includes the till's test sales. " : ''}
            {data.hidden_channels?.length ? 'Only the channels you may see.' : ''}
          </p>
        )}
        {tillReports.canView && (
          <Link to="/pos/reports" className="inline-flex items-center min-h-[48px] text-sm text-primary underline-offset-2 hover:underline touch-manipulation">
            Till reports
          </Link>
        )}
      </div>
    </section>
  )
}
