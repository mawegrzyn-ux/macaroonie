// src/pages/CashRecon.jsx
//
// The cash-up. It opens on the week (a grid, or a list of its days); a day,
// the week's wages and the settings open in its place, each with the way back
// to the week. The parts are in components/cashRecon/:
//   WeekGrid, WeekDays   the week        DayView, Expenses   a day
//   WagesTable           the wages       CashSettings        the settings
//   WeekSubmit           Send in the week
//   parts, cashWords     what they share, and the words
//
// What other areas use of them is handed on from here (areas.json, public).

import { useCallback, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, addWeeks, format, parseISO } from 'date-fns'
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, Settings } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { Btn, DateButton, IconBtn, PageHeader, Segmented } from '@/components/kit'
import { usePageVenue } from '@/components/layout/venue'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { usePepperPage } from '@/lib/pepperPage'
import { useDeepLink } from '@/lib/deepLink'
import { WeekWagesEditor } from '@/components/cashRecon/WagesTable'
import { RetrieveButton } from '@/components/cashRecon/Retrieve'
import { SpreadsheetView } from '@/components/cashRecon/WeekGrid'
import { WeekDays } from '@/components/cashRecon/WeekDays'
import { WeekSubmitButton } from '@/components/cashRecon/WeekSubmit'
import { SettingsView } from '@/components/cashRecon/CashSettings'
import { DayView } from '@/components/cashRecon/DayView'
import { weekSentence } from '@/components/cashRecon/cashWords'
import { getMonday, isoWeekDates, todayStr } from '@/components/cashRecon/parts'

export * from '@/components/cashRecon/parts'
export { DayView, SpreadsheetView, WeekSubmitButton }

const LOOK = 'maca_cash_week' // the grid or the days, as this person left it

/** "21 to 27 December", "28 December to 3 January". */
function weekText(monday) {
  const a = parseISO(monday), b = addDays(a, 6)
  return format(a, a.getMonth() === b.getMonth() ? 'd' : 'd MMM') + ' to ' + format(b, 'd MMM')
}

function WeekPage({ venueId, weekStart, setWeekStart, onSelectDay, onSelectWages, onSettings }) {
  const api = useApi()
  const leave = useLeaveQuestion()
  const { canUse } = usePermission('cash_recon')
  const [look, setLook] = useState(() => localStorage.getItem(LOOK) || 'grid')
  // What saves the cells typed in the grid and not saved yet; none while the days show.
  const grid = useRef(null)
  const hold = useCallback(h => { grid.current = h }, [])
  const { data: week } = useQuery({
    queryKey: ['cash-recon-week', venueId, weekStart],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/week/${weekStart}`),
    enabled: !!venueId,
  })
  const days = (week?.days ?? [])
    .filter(d => !week.open_dates || week.open_dates.includes(d.date) || d.status)
    .map(d => ({ name: format(parseISO(d.date), 'EEEE'), date: d.date, status: d.status, variance: d.total_income != null ? d.variance : null }))
  const now = getMonday(new Date())
  const go = monday => leave(() => setWeekStart(monday))
  const pickLook = v => leave(() => { grid.current = null; localStorage.setItem(LOOK, v); setLook(v) })

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Cash-up" says={week ? weekSentence(days, week.today ?? todayStr()) : ' '}>
       {/* One block, so on a narrow screen the tools take a row of their own. */}
       <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 shrink-0" data-testid="week-nav">
          <IconBtn icon={ChevronLeft} label="The week before" onClick={() => go(getMonday(addWeeks(parseISO(weekStart), -1)))} />
          <DateButton value={weekStart} label="Week" text={weekText(weekStart)} className="font-semibold" onChange={d => go(getMonday(parseISO(d)))} />
          <IconBtn icon={ChevronRight} label="The week after" onClick={() => go(getMonday(addWeeks(parseISO(weekStart), 1)))} />
          {weekStart !== now && <Btn onClick={() => go(now)}>This week</Btn>}
        </div>
        <Segmented value={look} label="How the week is shown" onChange={pickLook} options={[{ value: 'grid', label: 'Grid' }, { value: 'days', label: 'Days' }]} />
        <RetrieveButton venueId={venueId} dates={isoWeekDates(weekStart)} onApplied={() => grid.current?.clear()} />
        <IconBtn icon={Settings} label="Cash-up settings" onClick={() => leave(onSettings)} />
        <WeekSubmitButton venueId={venueId} weekStart={weekStart} beforeSubmit={() => grid.current?.flush()} />
       </div>
      </PageHeader>
      {look === 'grid'
        ? <div className="flex-1 min-h-0 px-1 sm:px-3"><SpreadsheetView venueId={venueId} weekStart={weekStart} onSelectDay={onSelectDay} onSelectWages={onSelectWages} hold={hold} /></div>
        : (
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-16 space-y-4">
            {!canUse && <ReadOnlyNotice what="the cash-up" />}
            <WeekDays venueId={venueId} weekStart={weekStart} onSelectDay={onSelectDay} onSelectWages={onSelectWages} />
          </div>
        )}
    </div>
  )
}

// Wages for the week: the shared WeekWagesEditor (Name, Total, Paid, Paid
// on, Notes, explicit Save), the same editor the Cash dashboard's wage widgets
// and /mobile/wages use. Wages aren't sent in; the days are.
function WagesView({ venueId, weekStart, onBack }) {
  const { canUse, canManage } = usePermission('cash_recon')
  const leave = useLeaveQuestion()
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="The week's wages" says={'For the week of ' + weekText(weekStart) + '. Cash wages come out of the till on their Paid on day, and count in that day\'s cash-up. What isn\'t paid in full carries on to next week\'s rota pay.'}>
        <Btn onClick={() => leave(onBack)}><ArrowLeft className="w-4 h-4" /> The week</Btn>
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-2 pb-16">
        <div className="max-w-5xl">
          {!canUse && <ReadOnlyNotice what="the wages" className="mb-3" />}
          <WeekWagesEditor venueId={venueId} weekStart={weekStart} showWeekNotes readOnly={!canUse} canSetDefault={canManage} />
        </div>
      </div>
    </div>
  )
}

export default function CashRecon() {
  const api = useApi()
  const [view, setView] = useState('week') // week, day, wages, settings
  const [weekStart, setWeekStart] = useState(getMonday(new Date()))
  const [dayDate, setDayDate] = useState(null)

  const { data: venues = [], isSuccess: venuesLoaded } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId, setVenueId] = usePageVenue(venues)
  usePepperPage(view === 'day' ? { venueId, date: dayDate } : { venueId, week: weekStart })

  // ?venue=&date=&week=&tab= from a link (Pepper's open_page, lib/deepLink.js):
  // set once, a venue only when it is one of the tenant's. A date opens that
  // day; tab=wages the week's wages, tab=week the week (of the date when there is one).
  useDeepLink('/cash-recon', {
    ready: venuesLoaded,
    apply: l => {
      if (l.venue && venues.some(v => v.id === l.venue)) setVenueId(l.venue)
      const week = l.date ? getMonday(parseISO(l.date)) : l.week
      if (week) setWeekStart(week)
      if (l.tab === 'wages') setView('wages')
      else if (l.date && l.tab !== 'week') { setDayDate(l.date); setView('day') }
      else if (l.tab || l.week) setView('week')
    },
  })

  if (!venueId) return <div className="flex items-center justify-center h-full"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
  const back = () => setView('week')
  // Each view is keyed by the venue: what was typed at one never saves at another.
  if (view === 'day' && dayDate) return <DayView key={venueId + dayDate} venueId={venueId} date={dayDate} onBack={back} />
  if (view === 'wages') return <WagesView key={venueId} venueId={venueId} weekStart={weekStart} onBack={back} />
  if (view === 'settings') return <SettingsView key={venueId} venueId={venueId} onBack={back} />
  return <WeekPage key={venueId} venueId={venueId} weekStart={weekStart} setWeekStart={setWeekStart}
    onSelectDay={d => { setDayDate(d); setView('day') }} onSelectWages={() => setView('wages')} onSettings={() => setView('settings')} />
}
