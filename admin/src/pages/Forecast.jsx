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
import { useVenues, useVenueChoice } from '@/components/staff/shared'
import { useSeesSales } from '@/components/forecast/shared'
import { ForecastWeek, hasDraft, dropDraft } from '@/components/forecast/ForecastWeek'
import { ForecastSettings } from '@/components/forecast/ForecastSettings'
import { AccuracyTab } from '@/components/forecast/AccuracyTab'
import { usePermission } from '@/hooks/usePermission'
import { usePepperPage } from '@/lib/pepperPage'
import { useDeepLink } from '@/lib/deepLink'
import { addDays, mondayOf } from '@shared/reports/period.js'
import { Btn, DateButton, EmptyPage, IconBtn, PageHeader, Tabs, ViewOnly } from '@/components/kit'
import { inRole } from '@/components/InRole'

const thisMonday = () => mondayOf(format(new Date(), 'yyyy-MM-dd'))
const SAYS = {
  week: 'What you expect to take each day, beside Pepper\'s figures, last year and what came in.',
  accuracy: 'How close Pepper\'s figures and yours came to what was taken.',
  settings: 'How this venue is forecast, and what Pepper should know.',
}
const TABS = [{ key: 'week', label: 'Week' }, { key: 'accuracy', label: 'Accuracy' }, { key: 'settings', label: 'Settings' }]
/** "21 to 27 Dec 2026", "28 Dec to 3 Jan 2027". */
function weekText(monday) {
  const a = parseISO(monday)
  const b = parseISO(addDays(monday, 6))
  return (a.getMonth() === b.getMonth() ? format(a, 'd') : format(a, 'd MMM')) + ' to ' + format(b, 'd MMM yyyy')
}

function Forecast() {
  const { data: venues = [], isSuccess: venuesLoaded } = useVenues()
  const [venueId, setVenueIdRaw] = useVenueChoice(venues, { keepsWork: true, onPick: id => { go({ venueId: id }); return true } })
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
      <IconBtn icon={ChevronLeft} label="Previous week" onClick={() => go({ week: addDays(week, -7) })} />
      <DateButton value={week} onChange={d => go({ week: mondayOf(d) })} label="Week"
        text={weekText(week)} className="h-12 min-w-0" />
      <IconBtn icon={ChevronRight} label="Next week" onClick={() => go({ week: addDays(week, 7) })} />
      </span>
      {week !== thisMonday() && (
        <Btn onClick={() => go({ week: thisMonday() })}>This week</Btn>
      )}
    </div>
  )

  let body
  if (perm.loaded && !seesSales) {
    body = <Empty title="The forecast shows sales">Your role also needs to see Till reports, Online orders or Cash-up. Ask an owner or admin.</Empty>
  } else if (venuesLoaded && !venues.length) {
    body = <Empty title="Add a venue first">Each venue has its own forecast.</Empty>
  } else if (venueId) {
    body = (
      <div className="px-4 sm:px-6 pt-1 pb-10 space-y-4 max-w-6xl">
        <Tabs value={tab} tabs={TABS} onChange={setTab} testid="fc-tabs" label="Sales forecast" />
        {pending && (
          <div ref={el => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })} className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 space-y-2" role="alert" data-testid="fc-leave">
            <p className="text-sm text-amber-900">This week has figures you haven't saved. Save them before you move on?</p>
            <div className="flex flex-wrap gap-2">
              <Btn kind="main" onClick={saveAndLeave}>Save and go</Btn>
              <Btn onClick={() => leave('discard')}>Go without saving</Btn>
              <Btn kind="quiet" onClick={() => setPending(null)}>Stay here</Btn>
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
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title="Sales forecast" says={SAYS[tab]}>
        <ViewOnly perm={perm} level={tab === 'week' ? 'canUse' : 'canManage'} />
        {tab !== 'accuracy' && weekBar}
      </PageHeader>
      <div className="flex-1 overflow-y-auto" data-testid="fc-page">{body}</div>
    </div>
  )
}

export default inRole('forecast', 'Sales forecast', Forecast)

function Empty({ title, children }) {
  return <div className="px-4 sm:px-6 pt-1 max-w-6xl"><EmptyPage icon={TrendingUp} title={title} text={children} testid="fc-note" /></div>
}
