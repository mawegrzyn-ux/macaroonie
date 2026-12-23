// src/components/stock/OverviewTile.jsx
//
// The Overview's stock tile (inventory phase 6b, migration 313): each venue of
// the group in a line, what waits first (counts to approve, transfers to
// receive, flagged items to review), when it was last fully counted and, with
// Costing view and Till reports view, this week's food cost by the recipes
// (theoretical) and what was counted in the stock period that covers it (else
// the latest closed one).
// Every word and figure is the API's (shared/foodCost.js). Lazy-loaded by the
// Overview page (pages/Dashboard.jsx, the dashboards area's).
//
//   API GET /api/stock/overview

import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ErrorNote } from '@/components/kit'
import { Spinner } from '@/components/stock/shared'

const pct = n => (n == null ? 'not known' : (Math.round(n * 10) / 10).toFixed(1) + '%')
const day = at => (at ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : null)

export default function StockOverviewTile() {
  const api = useApi()
  const { data, isLoading, error } = useQuery({
    queryKey: ['stock-overview'],
    queryFn: () => api.get('/stock/overview'),
    staleTime: 60_000,
  })
  if (isLoading) return <Spinner />
  if (error) return <ErrorNote error={error} />
  if (!data.venues.length) return <p className="text-sm text-muted-foreground">No venues yet.</p>
  return (
    <div className="divide-y" data-testid="overview-stock">
      {data.venues.map(v => {
        const waiting = v.to_approve || v.incoming || v.unreviewed
        return (
          <Link key={v.venue_id} to={'/stock?venue=' + v.venue_id}
            className="block py-2 px-2 -mx-2 min-h-[56px] touch-manipulation hover:bg-muted rounded-lg" data-testid="overview-stock-venue" data-venue={v.venue}>
            <span className="block text-sm font-semibold">{v.venue}</span>
            <span className={cn('block text-[13px]', waiting ? 'text-amber-800' : 'text-muted-foreground')}>{v.words}{v.last_full_count_at ? ', last full count ' + day(v.last_full_count_at) : ''}</span>
            {data.sees_sales && (
              <span className="block text-[13px] text-muted-foreground tabular-nums">
                {v.theoretical_pct == null ? 'No food cost for this week yet' : 'Food cost ' + pct(v.theoretical_pct) + ' by the recipes this week'}{v.actual?.pct != null ? ', ' + pct(v.actual.pct) + ' counted' : ''}
              </span>
            )}
          </Link>
        )
      })}
    </div>
  )
}
