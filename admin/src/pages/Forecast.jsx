// src/pages/Forecast.jsx
//
// The Forecast page (/forecast, `forecast` module; docs/FORECAST.md 8.2,
// steps F2 and F3), loaded on demand (admin/src/routes/forecast.jsx). One
// venue and week at a time (?venue=&week= from a link), three tabs:
//   Week      Pepper's figures and the manager's for the week beside last
//             year and the actual sales, each day's detail with Pepper's
//             working (components/forecast/ForecastWeek.jsx, PepperDay.jsx)
//   Accuracy  how close Pepper's figures and the manager's were over the last
//             4, 8 or 12 weeks, the days missed most, the unusual days and
//             marks (components/forecast/AccuracyTab.jsx, step F4); the week
//             picker is hidden on it (it runs to yesterday)
//   Settings  the venue's level, parts of the day, Delivery apps and Pepper's
//             notes (components/forecast/ForecastSettings.jsx); Manage changes
//             them, everyone else reads them
// Every figure is sales, so the page needs a channel the person may see as
// well as Forecast View (decision D5); the API answers 403 'sales' otherwise.
// Moving to another week or venue with unsaved figures asks first (inline).

import { useRef, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { TrendingUp, ChevronLeft, ChevronRight } from 'lucide-react'
import { useVenues, useVenueChoice, PageHeader, VenuePicker, Segmented, DateButton } from '@/components/staff/shared'
import { useSeesSales } from '@/components/forecast/shared'
import { ForecastWeek, hasDraft, dropDraft } from '@/components/forecast/ForecastWeek'
import { ForecastSettings } from '@/components/forecast/ForecastSettings'
import { AccuracyTab } from '@/components/forecast/AccuracyTab'
import { usePermission } from '@/hooks/usePermission'
import { usePepperPage } from '@/lib/pepperPage'
import { useDeepLink } from '@/lib/deepLink'
import { addDays, mondayOf } from '@shared/reports/period.js'

const thisMonday = () => mondayOf(format(new Date(), 'yyyy-MM-dd'))
const TABS = [{ value: 'week', label: 'Week' }, { value: 'accuracy', label: 'Accuracy' }, { value: 'settings', label: 'Settings' }]
/** "21 to 27 Dec 2026", "28 Dec to 3 Jan 2027". */
function weekText(monday) {
  const a = parseISO(monday)
  const b = parseISO(addDays(monday, 6))
  return (a.getMonth() === b.getMonth() ? format(a, 'd') : format(a, 'd MMM')) + ' to ' + format(b, 'd MMM yyyy')
}

export default function Forecast() {
  const { data: venues = [], isSuccess: venuesLoaded } = useVenues()
  const [venueId, setVenueIdRaw] = useVenueChoice(venues)
  const [week, setWeekRaw] = useState(thisMonday)
  const [tab, setTab] = useState('week')
  // A move asked for while this week has unsaved figures: { venueId, week }.
  const [pending, setPending] = useState(null)
  const saveRef = useRef(null)
  const perm = usePermission('forecast')
  const seesSales = useSeesSales()

  // A move to another venue or week: asked first when this week has figures not saved.
  function go(next) {
    const to = { venueId: next.venueId ?? venueId, week: next.week ?? week }
    if (to.venueId === venueId && to.week === week) return
    if (hasDraft(venueId, week)) { setPending(to); return }
    setVenueIdRaw(to.venueId)
    setWeekRaw(to.week)
  }
  function leave(how) {
    const to = pending
    setPending(null)
    if (!to) return
    if (how === 'discard') dropDraft(venueId, week)
    setVenueIdRaw(to.venueId)
    setWeekRaw(to.week)
  }
  async function saveAndLeave() {
    const ok = await saveRef.current?.()
    if (ok) leave('saved')
  }

  useDeepLink('/forecast', {
    ready: venuesLoaded,
    apply: l => {
      if (l.venue && venues.some(v => v.id === l.venue)) setVenueIdRaw(l.venue)
      if (l.week) setWeekRaw(mondayOf(l.week))
    },
  })
  usePepperPage({ venueId, week })

  const weekBar = (
    <div className="flex flex-wrap items-center gap-1.5 min-w-0" data-testid="fc-week-bar">
      <span className="flex items-center gap-1.5 min-w-0">
      <button type="button" onClick={() => go({ week: addDays(week, -7) })} aria-label="Previous week"
        className="w-12 h-12 shrink-0 flex items-center justify-center rounded-lg border hover:bg-muted touch-manipulation">
        <ChevronLeft className="w-5 h-5" />
      </button>
      <DateButton value={week} onChange={d => go({ week: mondayOf(d) })} label="Week"
        text={weekText(week)} className="h-12 min-w-0" />
      <button type="button" onClick={() => go({ week: addDays(week, 7) })} aria-label="Next week"
        className="w-12 h-12 shrink-0 flex items-center justify-center rounded-lg border hover:bg-muted touch-manipulation">
        <ChevronRight className="w-5 h-5" />
      </button>
      </span>
      {week !== thisMonday() && (
        <button type="button" onClick={() => go({ week: thisMonday() })}
          className="h-12 px-3 rounded-lg border text-sm hover:bg-muted touch-manipulation">This week</button>
      )}
    </div>
  )

  let body
  if (perm.loaded && !perm.canView) {
    body = <Note>Your role has no access to the sales forecast.</Note>
  } else if (perm.loaded && !seesSales) {
    body = <Note>The forecast shows sales: your role needs view of Till reports, Online orders or Cash Recon as well as the forecast.</Note>
  } else if (venuesLoaded && !venues.length) {
    body = <Note>Add a venue first: each venue has its own forecast.</Note>
  } else if (venueId) {
    body = (
      <div className="p-4 space-y-4 max-w-6xl">
        <Segmented value={tab} options={TABS} onChange={setTab} testid="fc-tabs" />
        {pending && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 space-y-2" role="alert" data-testid="fc-leave">
            <p className="text-sm text-amber-900">This week has figures that aren't saved. Save them before you move on?</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={saveAndLeave}
                className="h-12 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation">Save and go</button>
              <button type="button" onClick={() => leave('discard')}
                className="h-12 px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted">Discard them</button>
              <button type="button" onClick={() => setPending(null)}
                className="h-12 px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted">Stay here</button>
            </div>
          </div>
        )}
        {tab === 'week' && <ForecastWeek venueId={venueId} week={week} canUse={perm.canUse} canManage={perm.canManage} saveRef={saveRef} onTab={setTab} />}
        {tab === 'accuracy' && <AccuracyTab venueId={venueId} canManage={perm.canManage} />}
        {tab === 'settings' && <ForecastSettings venueId={venueId} venues={venues} canManage={perm.canManage} />}
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden bg-page">
      <PageHeader icon={TrendingUp} title="Sales forecast">
        <VenuePicker venues={venues} venueId={venueId} onChange={id => go({ venueId: id })} />
        {tab !== 'accuracy' && weekBar}
      </PageHeader>
      <div className="flex-1 overflow-y-auto" data-testid="fc-page">{body}</div>
    </div>
  )
}

function Note({ children }) {
  return (
    <div className="p-4">
      <p className="rounded-xl border bg-background px-4 py-6 text-sm text-muted-foreground" data-testid="fc-note">{children}</p>
    </div>
  )
}
