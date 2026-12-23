// src/components/stock/widgets.jsx
//
// The bodies of the stock and costing dashboard widgets (inventory phase 6b;
// their names are components/stock/widgetTypes.js). Lazy-loaded by the widget
// catalog (components/dashboards/widgetTypes.jsx) only on a dashboard that
// has one. Every figure is the API's (shared/foodCost.js, shared/variance.js,
// shared/stock.js, shared/costing.js); nothing is worked out here. A widget
// whose figures need a narrower permission than its module says so in place
// (design rule: never a 403 inside a widget).
//
//   StockWidget({ widget, venueId, ctx })   one of the four, by widget.widget_type
//   API GET /api/stock/venues/:id/food-cost/week?start=  (food cost)
//       GET /api/stock/venues/:id/waste/summary?from=&to=&by=reason  (waste)
//       GET /api/stock/venues/:id/variance?period=latest  (top variance items)
//       GET /api/stock/venues/:id/margins-by-menu?start=  (margin by menu)

import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { format, addDays, parseISO } from 'date-fns'
import { ArrowRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { btnCls, Chip, ErrorNote } from '@/components/kit'
import { FoodCostWeek, useFoodCostWeek, useSeesFoodCost } from '@/components/stock/FoodCostWeek'
import { Spinner, pounds, qty } from '@/components/stock/shared'
import { count } from '@/components/stock/stockWords'

const NOT_KNOWN = 'not known'
const pct = n => (n == null ? NOT_KNOWN : (Math.round(n * 10) / 10).toFixed(1) + '%')
const penceMoney = p => (p == null ? NOT_KNOWN : pounds(Number(p) / 100))

/**
 * The week a stock widget shows (inventory.dashboard-trading-week): the
 * dashboard's, and while the dashboard is on today the venue's own trading
 * week, which is still last week between midnight and its day start on a
 * Monday. null while that is being asked.
 */
function useStockWeek(venueId, ctx) {
  const api = useApi()
  const onToday = ctx.date === format(new Date(), 'yyyy-MM-dd')
  const { data, error } = useQuery({
    queryKey: ['stock-trading-week', venueId, ctx.date],
    queryFn: () => api.get(`/stock/venues/${venueId}/week`),
    enabled: !!venueId && onToday,
    staleTime: 60_000,
  })
  if (!onToday || error) return ctx.weekStart
  return data?.week_start || null
}
const weekWords = start => format(parseISO(start), 'd MMM') + ' to ' + format(addDays(parseISO(start), 6), 'd MMM')

function Quiet({ children, testid }) {
  return <p className="text-sm text-muted-foreground py-2" data-testid={testid}>{children}</p>
}
function Failed({ error }) {
  if (error?.status === 404) return <Quiet>{error.message}.</Quiet>
  return <ErrorNote error={error} />
}
function More({ to, children }) {
  return <Link to={to} className={btnCls('quiet', '-ml-3')}>{children} <ArrowRight className="w-4 h-4" /></Link>
}
/** One line of a widget's list: what, a small word, and its figure. */
function Row({ what, small, figure, ...rest }) {
  return (
    <div className="px-3 py-2 min-h-[44px] text-sm flex items-center gap-3" {...rest}>
      <span className="flex-1 min-w-0">{what}</span>
      {small && <span className="text-[13px] text-muted-foreground tabular-nums text-right">{small}</span>}
      {figure !== undefined && <span className="w-20 text-right tabular-nums font-semibold">{figure}</span>}
    </div>
  )
}
const listCls = 'divide-y rounded-xl border bg-background'

// ── Food cost % actual and theoretical ──────────────────────────────────────

function FoodCostWidget({ venueId, ctx }) {
  const sees = useSeesFoodCost()
  const week = useStockWeek(venueId, ctx)
  const { data } = useFoodCostWeek(venueId, week, sees)
  if (!sees) return <Quiet testid="widget-food-cost-hidden">Food cost is a share of sales, so it needs View on Till reports as well as Costing.</Quiet>
  if (!week) return <Spinner />
  return (
    <div className="space-y-3" data-testid="widget-food-cost">
      <p className="text-[13px] text-muted-foreground">The week of {weekWords(week)}</p>
      <FoodCostWeek venueId={venueId} weekStart={week} compact />
      {data?.recent?.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm font-semibold">Closed periods, food</p>
          <div className={listCls}>
            {data.recent.map(p => (
              <Row key={p.id} data-testid="widget-food-cost-period" what={format(new Date(p.from_at), 'd MMM') + ' to ' + format(new Date(p.to_at), 'd MMM')}
                small={'recipes say ' + pct(p.theoretical_pct)} figure={p.complete ? pct(p.actual_pct) : NOT_KNOWN} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Waste this week by reason ───────────────────────────────────────────────

function WasteWidget({ venueId, ctx }) {
  const api = useApi()
  const week = useStockWeek(venueId, ctx)
  const to = week && format(addDays(parseISO(week), 6), 'yyyy-MM-dd')
  const { data, isLoading, error } = useQuery({
    queryKey: ['stock-waste-summary', venueId, week, 'reason'],
    queryFn: () => api.get(`/stock/venues/${venueId}/waste/summary?from=${week}&to=${to}&by=reason`),
    enabled: !!venueId && !!week,
  })
  if (isLoading || !week) return <Spinner />
  if (error) return <Failed error={error} />
  return (
    <div className="space-y-2" data-testid="widget-waste">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[13px] text-muted-foreground">The week of {weekWords(week)}, {count(data.entries, 'entry', 'entries')}{data.till_voids ? ', ' + data.till_voids + ' voided on the till' : ''}</p>
        {data.sees_values && (data.value > 0 || data.rows.some(r => r.value != null)) && <span className="text-lg font-extrabold tabular-nums" data-testid="widget-waste-total">{pounds(data.value)}</span>}
      </div>
      {!data.rows.length ? <Quiet>No waste logged this week.</Quiet> : (
        <div className={listCls}>
          {data.rows.map(r => (
            <Row key={r.key} data-testid="widget-waste-reason" data-reason={r.label} what={r.label} small={r.entries === 1 ? 'once' : r.entries + ' times'}
              figure={data.sees_values ? (r.value == null ? '' : pounds(r.value)) : undefined} />
          ))}
        </div>
      )}
      {!data.sees_values && <p className="text-[13px] text-muted-foreground">What it was worth needs View on Costing.</p>}
      <More to={'/stock?tab=waste&venue=' + venueId}>See the waste</More>
    </div>
  )
}

// ── Top variance items ──────────────────────────────────────────────────────

const TOP = 6

function VarianceWidget({ venueId }) {
  const api = useApi()
  const { data, isLoading, error } = useQuery({
    queryKey: ['stock-variance', venueId, 'latest'],
    queryFn: () => api.get(`/stock/venues/${venueId}/variance?period=latest`),
    enabled: !!venueId,
  })
  if (isLoading) return <Spinner />
  if (error) return <Failed error={error} />
  const values = data.sees_values
  // Ranked by the API (pounds of unexplained loss first); the flagged ones and the biggest losses.
  const rows = data.rows.filter(r => (r.flagged || (values ? r.unexplained_value > 0 : r.unexplained > 0))).slice(0, TOP)
  return (
    <div className="space-y-2" data-testid="widget-variance">
      <p className="text-[13px] text-muted-foreground">
        {data.period.words}, {data.period.status}. {data.flagged ? count(data.flagged, 'item') + ' flagged' + (data.unreviewed ? ', ' + data.unreviewed + ' to look at' : ', all reviewed') + '.' : 'Nothing is flagged.'}
      </p>
      {!rows.length ? <Quiet>Nothing is missing that can&apos;t be explained.</Quiet> : (
        <div className={listCls}>
          {rows.map(r => (
            <Row key={r.item_id} data-testid="widget-variance-item" data-item={r.name}
              what={<span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-semibold">{r.name}</span>{r.flagged && <Chip tone="late">{r.flag_why === 'gain' ? 'Too much over' : 'Too much missing'}</Chip>}</span>}
              small={r.unexplained == null ? 'not counted' : qty(Math.abs(r.unexplained), r.base_unit) + (r.unexplained < 0 ? ' over' : ' missing')}
              figure={values ? (r.unexplained_value == null ? '' : pounds(Math.abs(r.unexplained_value))) : undefined} />
          ))}
        </div>
      )}
      {!values && <p className="text-[13px] text-muted-foreground">What it was worth needs View on Costing.</p>}
      <More to={'/stock?tab=variance&venue=' + venueId + (data.period.id ? '&period=' + data.period.id : '')}>See the variance</More>
    </div>
  )
}

// ── Margin by menu ──────────────────────────────────────────────────────────

function MarginsWidget({ venueId, ctx }) {
  const api = useApi()
  const week = useStockWeek(venueId, ctx)
  const { data, isLoading, error } = useQuery({
    queryKey: ['stock-margins-by-menu', venueId, week],
    queryFn: () => api.get(`/stock/venues/${venueId}/margins-by-menu?start=${week}`),
    enabled: !!venueId && !!week,
  })
  if (isLoading || !week) return <Spinner />
  if (error) return <Failed error={error} />
  const sales = data.sees_sales
  return (
    <div className="space-y-2" data-testid="widget-margins">
      <p className="text-[13px] text-muted-foreground">Sold in the week of {weekWords(data.week_start)}, at what guests paid for the items</p>
      {!data.menus.length ? <Quiet>Nothing sold this week has been worked out yet.</Quiet> : (
        <div className={listCls}>
          {data.menus.map(m => (
            <div key={m.menu_id || 'none'} className="px-3 py-2 text-sm" data-testid="widget-margins-menu" data-menu={m.menu || 'none'}>
              <p className="font-semibold">{m.menu || 'Not on a menu now'}</p>
              <p className="flex flex-wrap gap-x-4 tabular-nums">
                {(sales ? [['Net sales', penceMoney(m.net_pence)], ['Gross profit', penceMoney(m.gp_pence)], ['Cost', pct(m.cost_pct)]] : [['Sold', Math.round(m.qty)], ['Cost', penceMoney(m.cost_pence)]]).map(([label, value]) => (
                  <span key={label} className="whitespace-nowrap"><span className="text-muted-foreground">{label}</span> {value}</span>
                ))}
              </p>
              {m.uncosted_qty > 0 && <p className="text-[13px] text-muted-foreground">{Math.round(m.uncosted_qty)} sold without a full recipe{sales ? ', left out of gross profit and cost' : ''}</p>}
            </div>
          ))}
        </div>
      )}
      {!sales && <p className="text-[13px] text-muted-foreground">Sales, gross profit and cost % need View on Till reports.</p>}
      <More to={'/menu-margins?tab=sold&venue=' + venueId}>See menu margins</More>
    </div>
  )
}

export function StockWidget({ widget, venueId, ctx }) {
  // The Stock and Costing views are checked by the catalog (NoAccess); each body checks the narrower ones.
  if (!venueId) return <Quiet>Pick a venue.</Quiet>
  switch (widget.widget_type) {
    case 'stock_food_cost':      return <FoodCostWidget venueId={venueId} ctx={ctx} />
    case 'stock_waste_week':     return <WasteWidget venueId={venueId} ctx={ctx} />
    case 'stock_variance_items': return <VarianceWidget venueId={venueId} />
    case 'stock_menu_margins':   return <MarginsWidget venueId={venueId} ctx={ctx} />
    default:                     return null
  }
}

export default StockWidget
