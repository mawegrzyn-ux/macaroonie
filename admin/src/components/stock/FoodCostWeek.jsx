// src/components/stock/FoodCostWeek.jsx
//
// A week's food cost (inventory phase 6b, docs/INVENTORY.md 8.1), the body of
// the food cost dashboard widget: the theoretical food cost % of the week's
// sales, an estimate of the actual from the counts around the week with what it
// rests on (inventory.weekly-actual-cost), and the counted actual of the stock
// period that covers the week (else the latest closed one, named with its
// dates). An estimate is always called one, in its name and its dashed tile,
// and never stands where a counted figure does. Drinks have the same three
// under them (inventory.drink-cost). The API's words on what each rests on are
// behind How this is worked out. Read only; every figure and word is the API's
// (shared/foodCost.js).
//
//   FoodCostWeek({ venueId, weekStart, compact })
//   useFoodCostWeek(venueId, weekStart, enabled)
//   API GET /api/stock/venues/:venueId/food-cost/week?start=

import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { btnCls, ErrorNote } from '@/components/kit'
import { HowItWorks, Spinner } from '@/components/stock/shared'

const pct = n => (n == null ? 'Not known' : (Math.round(n * 10) / 10).toFixed(1) + '%')
const pts = n => (n == null ? null : (n > 0 ? '+' : '') + (Math.round(n * 10) / 10).toFixed(1) + ' points')

export function useFoodCostWeek(venueId, weekStart, enabled = true) {
  const api = useApi()
  return useQuery({
    queryKey: ['stock-food-cost-week', venueId, weekStart],
    queryFn: () => api.get(`/stock/venues/${venueId}/food-cost/week?start=${weekStart}`),
    enabled: !!venueId && !!weekStart && enabled,
    staleTime: 60_000,
  })
}

/** Whether this person may see food cost % (a share of sales): Costing view and Till reports view. */
export function useSeesFoodCost() {
  const costing = usePermission('costing')
  const sales = usePermission('pos_reports')
  return costing.canView && sales.canView
}

function Tile({ label, value, sub, testid, estimate = false }) {
  return (
    <div className={cn('rounded-xl border bg-background px-3 py-2.5 min-w-[9rem] flex-1', estimate && 'border-dashed border-2')} data-testid={testid}>
      <span className="block text-[13px] text-muted-foreground">{label}</span>
      <span className={cn('block font-extrabold tabular-nums', /^Not/.test(value) ? 'text-base text-muted-foreground' : 'text-xl')}>{value}</span>
      {sub && <span className="block text-[13px] text-muted-foreground">{sub}</span>}
    </div>
  )
}

// What an estimate rests on, short enough for its tile; the words under the tiles say it in full.
const RESTS_ON = { period: 'from a stock period\'s counts', key_counts: 'from the counts around the week', running: 'carried on from earlier counts' }

// What the counted figure is for, or why there is none.
function countedWords(a, kind, hasPeriod) {
  if (!a) return kind === 'drink' && hasPeriod ? 'not worked out for drinks in this period' : 'needs a full count at the start and the end'
  const when = a.period?.words || 'same period'
  if (!a.complete) return when + ', ' + (a.uncounted_used ? a.uncounted_used + (a.uncounted_used === 1 ? ' item' : ' items') + ' not counted at the start and the end' : 'not known yet')
  return when + (pts(a.gap_pts) ? ', gap ' + pts(a.gap_pts) : '')
}

/** The week's theoretical, estimated and counted cost, for food or for drinks. */
function Tiles({ c, kind, hasPeriod }) {
  const a = c.actual
  const e = c.estimate
  const t = c.theoretical
  const id = kind === 'drink' ? 'food-cost-week-drink-' : 'food-cost-week-'
  const name = kind === 'drink' ? 'Drink cost' : 'Food cost'
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold">{name}</p>
      <div className="flex flex-wrap gap-2">
        <Tile label="By the recipes, this week" value={pct(t.theoretical_pct)} testid={id + 'theoretical'}
          sub={t.uncosted_units > 0 || t.left_out_units > 0 ? 'reads low: some sales have no recipe' : 'what sales should have cost'} />
        {e && (
          <Tile estimate label="Estimate, this week" value={'about ' + pct(e.pct)} testid={id + 'estimate'}
            sub={RESTS_ON[e.basis] + (e.basis === 'running' ? '' : ', ' + pct(e.counted_pct) + ' of usage counted') + (pts(e.gap_pts) ? ', gap ' + pts(e.gap_pts) : '')} />
        )}
        <Tile label={a?.own ? 'Counted, this week' : a?.covers ? 'Counted, the period covering it' : 'Counted, latest closed period'} value={pct(a?.pct)} testid={id + 'actual'}
          sub={countedWords(a, kind, hasPeriod)} />
      </div>
    </div>
  )
}

/** The week's food cost: its tiles and the words. Nothing at all for someone who can't see it. */
export function FoodCostWeek({ venueId, weekStart, compact = false }) {
  const sees = useSeesFoodCost()
  const { data, isLoading, error } = useFoodCostWeek(venueId, weekStart, sees)
  if (!sees) return null
  const body = isLoading
    ? <Spinner />
    : error
      ? <ErrorNote error={error} />
      : (
        <div className="space-y-2">
          <Tiles c={data} kind="food" />
          {data.drink && <Tiles c={data.drink} kind="drink" hasPeriod={!!data.actual} />}
          {data.lines.length > 0 && (
            <HowItWorks testid="food-cost-week-words">{data.lines.map((l, i) => <p key={i}>{l}</p>)}</HowItWorks>
          )}
        </div>
      )
  if (compact) return body
  return (
    <div className="w-full rounded-2xl border bg-card shadow-sm p-4 space-y-2" data-testid="food-cost-week">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">Food cost</span>
        <Link to={'/stock?tab=variance&venue=' + venueId}
          className={btnCls('quiet')}>
          See the variance <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
      {body}
    </div>
  )
}

export default FoodCostWeek
