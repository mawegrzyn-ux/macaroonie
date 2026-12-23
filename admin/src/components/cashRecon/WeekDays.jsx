// src/components/cashRecon/WeekDays.jsx
//
// The cash-up's week as a list of its days, with the week's wages at the
// foot: where each day has got to, and whether it balances. A tap opens it.

import { useQuery } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { ChevronRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { balanceWords } from './cashWords'
import { StatusBadge, fmt, isoWeekDates, parseNum, todayStr } from './parts'

const ROW = 'w-full min-h-[64px] px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-left touch-manipulation hover:bg-muted'
const TONE = { short: 'text-red-700', over: 'text-amber-800', balanced: 'text-emerald-700' }

export function WeekDays({ venueId, weekStart, onSelectDay, onSelectWages }) {
  const api = useApi()
  const { data: week } = useQuery({
    queryKey: ['cash-recon-week', venueId, weekStart],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/week/${weekStart}`),
    enabled: !!venueId && !!weekStart,
  })
  const today = todayStr()
  const wages = week?.wages
  const inAll = parseNum(wages?.total_wages), inCash = parseNum(wages?.total_cash_wages)

  return (
    <div className="max-w-4xl space-y-4">
      <div className="rounded-xl border divide-y overflow-hidden bg-background">
        {isoWeekDates(weekStart).map(date => {
          const d = week?.days?.find(x => x.date === date)
          const closed = week?.open_dates && !week.open_dates.includes(date) && !d?.status
          const b = d?.total_income != null ? balanceWords(d.variance) : null // the server's variance
          return (
            // kit-ok: a row of the list that opens its day
            <button key={date} type="button" onClick={() => onSelectDay(date)} data-day={date}
              className={cn(ROW, date === today && 'bg-accent/50')}>
              <span className="w-40 shrink-0">
                <span className="block text-base font-semibold">{format(parseISO(date), 'EEEE')}{date === today && ', today'}</span>
                <span className="block text-sm text-muted-foreground">{format(parseISO(date), 'd MMMM')}</span>
              </span>
              <span className="flex-1 min-w-[9rem]">
                {closed ? <span className="text-sm text-muted-foreground">Closed</span> : <StatusBadge status={d?.status ?? 'none'} />}
              </span>
              {b && (
                <span className="text-right tabular-nums">
                  <span className="block text-base font-semibold">{fmt(d.total_income)} income</span>
                  <span className={cn('block text-sm font-medium', TONE[b.state])}>{b.text}</span>
                </span>
              )}
              <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" />
            </button>
          )
        })}
      </div>
      <div className="rounded-xl border overflow-hidden bg-background">
        {/* kit-ok: a row that opens the wages */}
        <button type="button" onClick={onSelectWages} className={ROW} data-testid="cash-week-wages">
          <span className="flex-1 min-w-[9rem]">
            <span className="block text-base font-semibold">The week&apos;s wages</span>
            <span className="block text-sm text-muted-foreground">
              {!inAll && !inCash ? 'Nothing entered yet' : inAll !== inCash ? fmt(inAll) + ' in all, the rest not in cash' : 'All paid in cash'}
            </span>
          </span>
          {(inAll > 0 || inCash > 0) && <span className="text-base font-semibold tabular-nums">{fmt(inCash)} in cash</span>}
          <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" />
        </button>
      </div>
    </div>
  )
}
