// src/components/cashRecon/PeriodReceipts.jsx
//
// Every petty cash expense of a period with its receipt, on one page: the
// office's (pages/CashReceipts.jsx) and the phone's (pages/mobile/
// MobileReceipts.jsx) draw the same parts.
//
//   usePeriod(week)                 the period: a week (Monday to Sunday, as
//                                   the cash-up has it) or two dates
//   <PeriodPicker period />         a week with its arrows, or From and To
//   <PeriodReceipts venueId period onDay />   the list, day by day, and the totals
//   periodSentence(data)            what the page says under its name
//
// The rows and the totals are the API's (GET .../cash-recon/receipts,
// expenseTotals()): cash from the till and card are never one figure.

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, format, parseISO } from 'date-fns'
import { Loader2, Receipt } from 'lucide-react'
import { byReceipt, expenseTotals } from '@shared/cashExpenses.js'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { Btn, Chip, DateButton, EmptyPage, ErrorNote, Section, Segmented } from '@/components/kit'
import { cn } from '@/lib/utils'
import { ItemList } from './ReceiptItems'
import { ReceiptThumb, useReceiptViewer } from './ReceiptViewer'
import WeekNav from './WeekNav'
import { CardBadge, fmt, getMonday, parseNum } from './parts'

const count = (n, one) => n + ' ' + one + (n === 1 ? '' : 's')
const sunday = monday => format(addDays(parseISO(monday), 6), 'yyyy-MM-dd')

export function usePeriod(week) {
  const [kind, setKind] = useState('week')
  const [weekStart, setWeekStart] = useState(week || getMonday(new Date()))
  const [dates, setDates] = useState(null) // { from, to } once dates of their own are picked
  const own = kind === 'dates' && dates
  return {
    kind, weekStart, setWeek: w => { setWeekStart(w); setKind('week') },
    from: own ? dates.from : weekStart, to: own ? dates.to : sunday(weekStart),
    // Dates begin at the week that shows.
    setKind: k => { if (k === 'dates') setDates({ from: weekStart, to: sunday(weekStart) }); setKind(k) },
    // One date past the other takes it along, so the period is never back to front.
    setFrom: from => setDates(d => ({ from, to: d.to < from ? from : d.to })),
    setTo: to => setDates(d => ({ to, from: d.from > to ? to : d.from })),
  }
}

export function PeriodPicker({ period: p }) {
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="receipts-period">
      <Segmented value={p.kind} label="The period" onChange={p.setKind} options={[{ value: 'week', label: 'Week' }, { value: 'dates', label: 'Dates' }]} />
      {p.kind === 'week' ? <WeekNav weekStart={p.weekStart} onChange={p.setWeek} /> : (
        <span className="flex flex-wrap items-center gap-2">
          <DateButton value={p.from} label="From" dateFormat="d MMM yyyy" onChange={p.setFrom} testid="receipts-from" />
          <span className="text-sm">to</span>
          <DateButton value={p.to} label="To" dateFormat="d MMM yyyy" onChange={p.setTo} testid="receipts-to" />
        </span>
      )}
    </div>
  )
}

export function usePeriodReceipts(venueId, { from, to }) {
  const api = useApi()
  return useQuery({
    queryKey: ['cash-receipts', venueId, from, to],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/receipts?from=${from}&to=${to}`),
    enabled: !!venueId,
    staleTime: 0, // back from the day, with its receipt added
    // The list stays while the next week loads, dimmed; another venue's never does.
    placeholderData: (had, q) => (q?.queryKey[1] === venueId ? had : undefined),
  })
}

export function periodSentence(data) {
  if (!data) return ' '
  const t = data.totals
  if (!t.count) return 'Nothing was spent.'
  const spent = t.card ? fmt(t.cash) + ' from the till and ' + fmt(t.card) + ' by card' : fmt(t.cash) + ' from the till'
  return count(t.count, 'expense') + ': ' + spent + '. ' + (t.without_receipt ? t.without_receipt + (t.without_receipt === 1 ? ' has' : ' have') + ' no receipt.' : 'Every one has its receipt.')
}

export function PeriodReceipts({ venueId, period, onDay, notice = true }) {
  const qc = useQueryClient()
  const { canUse, loaded } = usePermission('cash_recon')
  const [show, setShow] = useState('all')
  const { data, error, isPlaceholderData } = usePeriodReceipts(venueId, period)
  const receipts = useReceiptViewer({
    venueId, expenses: data?.expenses ?? [], canChange: canUse,
    onItems: () => ['cash-receipts', 'cash-recon-week-detail', 'cash-recon-daily'].forEach(k => qc.invalidateQueries({ queryKey: [k, venueId] })),
  })
  // A list that shows stays when reading it again fails, with what may be typed over it.
  if (error && !data) return <ErrorNote error={error} />
  if (!data) return <p className="flex items-center gap-2 text-sm text-muted-foreground py-8" role="status"><Loader2 className="w-4 h-4 animate-spin" /> Finding the receipts…</p>
  const t = data.totals
  if (!t.count) return <EmptyPage icon={Receipt} title="No petty cash in these dates" text="What is paid out of the till, or by card, is added on the day's cash-up, with a photo of its receipt." testid="receipts-none" />

  const missing = show === 'missing' && t.without_receipt > 0
  const days = new Map()
  for (const e of data.expenses) if (!missing || !e.receipt_url) days.set(e.date, [...(days.get(e.date) ?? []), e])
  return (
    <div className={cn('grid gap-4 items-start min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,19rem)]', isPlaceholderData && 'opacity-60')} aria-busy={isPlaceholderData}>
      <aside className="min-w-0 min-[1000px]:order-2 min-[1000px]:sticky min-[1000px]:top-0"><Totals totals={t} /></aside>
      <div className="space-y-4 min-w-0">
        <ErrorNote error={error} />
        {notice && loaded && !canUse && <ReadOnlyNotice what="the receipts" />}
        {t.without_receipt > 0 && (
          <Segmented value={show} label="Which expenses" onChange={setShow} testid="receipts-show"
            options={[{ value: 'all', label: 'All ' + t.count }, { value: 'missing', label: 'No receipt: ' + t.without_receipt }]} />
        )}
        {[...days].map(([date, list]) => {
          const d = expenseTotals(list)
          return (
            <Section key={date} title={format(parseISO(date), 'EEEE d MMMM')} testid={'receipts-day-' + date} bodyClass="space-y-2"
              actions={(
                <span className="flex items-center gap-3">
                  <span className="text-sm text-right tabular-nums"><strong className="font-semibold">{fmt(d.cash)}</strong>{d.card > 0 && <span className="text-muted-foreground"> and {fmt(d.card)} by card</span>}</span>
                  {onDay && <Btn className="h-12" onClick={() => onDay(date)}>Open the day</Btn>}
                </span>
              )}>
              {byReceipt(list).map(r => <ReceiptRow key={r.key} receipt={r} onOpen={() => receipts.open(r.parts[0])} />)}
            </Section>
          )
        })}
      </div>
      {receipts.viewer}
    </div>
  )
}

/** One receipt: its picture, and what it was for with its items; split into parts, each of them under the one total. */
function ReceiptRow({ receipt: r, onOpen }) {
  const split = r.parts.length > 1
  return (
    <div className="rounded-lg border bg-background p-3 flex items-start gap-3" data-testid="receipt-row">
      <ReceiptThumb expense={{ ...r, description: r.parts.map(p => p.description).join(', ') }} onOpen={onOpen} className="h-16 w-16 sm:h-20 sm:w-20" />
      <div className="flex-1 min-w-0 space-y-3">
        {split && <Head text={'One receipt, ' + r.parts.length + ' expenses'} amount={r.amount} />}
        {r.parts.map(p => (
          <div key={p.id} className={cn('space-y-1', split && 'border-l-2 pl-3')} data-expense={p.id}>
            <Head text={p.description} amount={p.amount} quiet={split} />
            <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
              {p.category_name
                ? <span className="rounded-full border px-2.5 py-0.5 text-xs text-foreground" style={p.category_colour ? { backgroundColor: p.category_colour + '22', borderColor: p.category_colour + '99' } : undefined}>{p.category_name}</span>
                : <span>No category</span>}
              {p.paid_by_card ? <CardBadge /> : <Chip>From the till</Chip>}
              {!p.receipt_url && <Chip tone="due">No receipt</Chip>}
              {parseNum(p.vat_amount) > 0 && <span className="tabular-nums">VAT {fmt(p.vat_amount)}</span>}
            </p>
            {p.notes && <p className="text-sm text-muted-foreground break-words">{p.notes}</p>}
            <ItemList items={p.items} amount={p.amount} />
          </div>
        ))}
      </div>
    </div>
  )
}

const Head = ({ text, amount, quiet }) => (
  <p className={cn('flex items-start justify-between gap-3', quiet ? 'text-sm font-medium' : 'text-base font-semibold')}><span className="min-w-0 break-words">{text}</span><span className="tabular-nums shrink-0">{fmt(amount)}</span></p>
)

function Totals({ totals: t }) {
  const line = (label, amount, cls) => <p className={cn('flex justify-between gap-3', cls)}><span className="min-w-0 break-words">{label}</span><span className="tabular-nums shrink-0">{fmt(amount)}</span></p>
  const both = t.cash > 0 && t.card > 0
  return (
    <Section title="Totals" testid="receipts-totals" bodyClass="space-y-3">
      <div className="space-y-1">
        {line('From the till', t.cash, 'text-base font-semibold')}
        {t.card > 0 && line('By card, not from the till', t.card, 'text-sm')}
        {t.vat > 0 && line('VAT in them', t.vat, 'text-sm text-muted-foreground')}
      </div>
      <div className="border-t pt-3 space-y-2 text-sm">
        <p className="font-semibold">By category</p>
        {t.by_category.map(c => (
          <div key={c.category_id ?? c.name ?? 'none'} data-testid="receipts-category">
            {line(c.name ?? 'No category', c.cash || !c.card ? c.cash : c.card)}
            {both && c.card > 0 && <p className="text-right text-[13px] text-muted-foreground tabular-nums">{c.cash ? 'and ' + fmt(c.card) + ' by card' : 'by card'}</p>}
          </div>
        ))}
      </div>
    </Section>
  )
}
