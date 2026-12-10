// src/components/staff/rotaWidgets.jsx
//
// Rota dashboard widgets (rota grid, who's on, hours and pay, tips), used by
// every dashboard through components/dashboards/widgetTypes.jsx. They read
// the shared navigator's ctx: weekStart, plus the selected day (tap a day
// heading on the rota grid, or a day chip on Who's on). Bodies reuse
// components/staff/rota.jsx unchanged, so the Rota page and the dashboards
// can't disagree.

import { CalendarRange, Wallet, Coins, Users } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { isoWeekDates, fmt } from '@/pages/CashRecon'
import { cn } from '@/lib/utils'
import {
  RotaGrid, RotaDayList, RotaPayTable, RotaTipsTable, useRotaPerms, useRotaPay,
} from '@/components/staff/rota'

export function PayHeader({ venueId, ctx }) {
  const { canSeePay } = useRotaPerms()
  const { data } = useRotaPay(venueId, ctx.weekStart, canSeePay)
  if (!data || data.totals.pay == null) return null
  return <span className="text-sm font-semibold tabular-nums">{fmt(data.totals.pay)}</span>
}

// The figure the widget body adds up to: with staff shares hidden and the
// pots shown, the pots' total after fees (tips_in: the figures at the top of
// every pot card, house pots too, and the "Tips in" figure on the line under
// them, not what came in before fees); otherwise what is shared
// with staff (the shares table's total). No widget (the Rota page's panel) = everything shown.
export function TipsHeader({ widget, venueId, ctx }) {
  const { canSeeTips } = useRotaPerms()
  const { data } = useRotaPay(venueId, ctx.weekStart, canSeeTips)
  const s = widget?.settings ?? {}
  const value = s.hide_shares && !s.hide_pots ? data?.totals?.tips_in : data?.totals?.tips_shared
  if (value == null) return null
  return <span className="text-sm font-semibold tabular-nums">{fmt(value)}</span>
}

export const ROTA_WIDGET_TYPES = [
  { key: 'rota_grid',     label: 'Rota grid',       icon: CalendarRange, defaultTitle: 'Rota' },
  { key: 'rota_today',    label: "Who's on",        icon: Users,         defaultTitle: "Who's on" },
  { key: 'rota_week_pay', label: 'Hours and pay',   icon: Wallet,        defaultTitle: 'Hours and pay', HeaderValue: PayHeader,
    options: [
      { key: 'show_bank', label: 'Show bank transfer and cash', hint: 'Split each total into what goes by bank transfer and what is paid in cash' },
    ] },
  { key: 'rota_tips',     label: 'Tips',            icon: Coins,         defaultTitle: 'Tips', HeaderValue: TipsHeader,
    options: [
      { key: 'hide_pots',   label: 'Hide pots',         hint: 'Leave out the tip pot cards, the tips summary line and what stays in the cash or bank' },
      { key: 'hide_shares', label: 'Hide staff shares', hint: 'Leave out the per-person table, +/- buttons and the Unallocated pot. With the pots shown, the title bar then shows the pots\' total after fees (Tips in), not the total shared with staff' },
      { key: 'hide_moves',  label: 'Hide moves',        hint: 'Leave out tip moves and adjustments' },
    ] },
]

function DayChips({ ctx }) {
  return (
    <div className="flex flex-wrap gap-1 mb-3">
      {isoWeekDates(ctx.weekStart).map(d => (
        <button key={d} type="button" onClick={() => ctx.setSelectedDay(d)}
          className={cn('h-10 min-w-[44px] px-2 rounded-lg border text-xs font-medium touch-manipulation',
            d === ctx.selectedDay ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-muted')}>
          {format(parseISO(d), 'EEE d')}
        </button>
      ))}
    </div>
  )
}

function PayGate({ children }) {
  const { canSeePay } = useRotaPerms()
  if (!canSeePay) return <p className="text-sm text-muted-foreground py-4 text-center">You don't have access to rota pay.</p>
  return children
}

function TipsGate({ children }) {
  const { canSeeTips } = useRotaPerms()
  if (!canSeeTips) return <p className="text-sm text-muted-foreground py-4 text-center">You don't have access to rota tips.</p>
  return children
}

function RotaWidget({ widget, venueId, ctx }) {
  const { canEditRota, canEditPay, canEditTips } = useRotaPerms()
  switch (widget.widget_type) {
    case 'rota_grid':
      return <RotaGrid venueId={venueId} weekStart={ctx.weekStart} canEdit={canEditRota} dense
        selectedDay={ctx.selectedDay} onSelectDay={ctx.setSelectedDay} />
    case 'rota_today':
      return <><DayChips ctx={ctx} /><RotaDayList venueId={venueId} weekStart={ctx.weekStart} day={ctx.selectedDay} /></>
    case 'rota_week_pay':
      return <PayGate><RotaPayTable venueId={venueId} weekStart={ctx.weekStart} canEdit={canEditPay} showSplit={!!widget.settings?.show_bank} /></PayGate>
    case 'rota_tips':
      return (
        <TipsGate>
          <RotaTipsTable venueId={venueId} weekStart={ctx.weekStart} canEdit={canEditTips}
            sections={{ pots: !widget.settings?.hide_pots, shares: !widget.settings?.hide_shares, moves: !widget.settings?.hide_moves }} />
        </TipsGate>
      )
    default:
      return null
  }
}

export function renderRotaWidget(props) {
  return <RotaWidget {...props} />
}
