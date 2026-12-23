// src/pages/FoodSafety.jsx
//
// Food safety (/food-safety): a venue's safety records for one day, the
// venue's own day. Four tabs: fridges and freezers (with how the rest of the
// day stands under them), deliveries, hot and cold holding, and cooking. It
// only records: fridges, stations, check times, sessions and dishes are set up
// in H&S settings (components/hs/HsSetup.jsx). A reading saves by itself
// (components/foodSafety/); what the page says about the day is
// components/foodSafety/safetyWords.js.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Flame, Thermometer } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { usePepperPage } from '@/lib/pepperPage'
import { useDeepLink } from '@/lib/deepLink'
import { inRole } from '@/components/InRole'
import { usePageVenue } from '@/components/layout/venue'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { useVenueDay, NewDayNote } from '@/components/hs/venueDay'
import { HsSettingsButton, ClosedDayNotice, useHsDay } from '@/components/hs/HsSettings'
import {
  TempChecksTable, DeliveryChecksBoard, HoldChecksTable, CookingChecksPanel, EndOfDayReview, useReadings, useUnresolvedReadings,
} from '@/components/foodSafety/shared'
import { daySentence, deliveryNeedsAction, dishesChecked } from '@/components/foodSafety/safetyWords'
import { DateButton, EmptyPage, PageHeader, Tabs, ViewOnly } from '@/components/kit'

// The keys are what a link names (?tab=).
const TABS = [
  { key: 'today', label: 'Fridges and freezers' },
  { key: 'deliveries', label: 'Deliveries' },
  { key: 'holds', label: 'Hot and cold holding' },
  { key: 'cooking', label: 'Cooking' },
]

/** The day in figures: what each kind of check has and still needs. */
function useSafetyDay(venueId, date) {
  const api = useApi()
  const enabled = !!venueId
  const fridges = useReadings('fridge', venueId, date)
  const holding = useReadings('hold', venueId, date)
  const { unresolved } = useUnresolvedReadings(venueId, date)
  const list = (key, path) => ({ queryKey: [key, venueId, date], queryFn: () => api.get(`/food-safety/${path}?venue_id=${venueId}&date=${date}`), enabled })
  const deliveries = useQuery(list('fs-deliveries', 'deliveries'))
  const cooking = useQuery(list('fs-cooking', 'cooking'))
  const sessions = useQuery({
    queryKey: ['fs-cooking-sessions', venueId], queryFn: () => api.get(`/food-safety/cooking-sessions?venue_id=${venueId}`), enabled,
  })
  const { data: hs } = useHsDay(venueId, date)
  const came = deliveries.data ?? [], cooked = cooking.data ?? []
  return {
    ready: enabled && !fridges.isLoading && !holding.isLoading && !fridges.error && !holding.error && !!deliveries.data && !!cooking.data && !!sessions.data,
    fridges: fridges.taken, holding: holding.taken, cooking: dishesChecked(sessions.data ?? [], cooked), cooked: cooked.length,
    deliveries: came, out: unresolved.length, closed: !!hs?.closed,
    logged: fridges.logs.length + holding.logs.length + cooked.length + came.length,
  }
}

/** The rest of the day under the fridges: how each stands, and the way to it. */
function RestOfTheDay({ day, onOpen }) {
  const bad = day.deliveries.filter(deliveryNeedsAction).length
  const rows = [
    ['holds', day.holding.total ? day.holding.done + ' of ' + day.holding.total + ' taken' : 'No stations set up'],
    ['cooking', day.cooking.total ? day.cooking.done + ' of ' + day.cooking.total + ' dishes checked' : day.cooked ? day.cooked + ' checked' : 'None checked'],
    ['deliveries', (day.deliveries.length ? day.deliveries.length + ' logged' : 'None logged') + (bad ? ', ' + bad + (bad === 1 ? ' needs' : ' need') + ' an action' : '')],
  ]
  return (
    <section className="space-y-2 pt-2">
      <h2 className="text-base font-extrabold">The rest of the day</h2>
      <div className="rounded-xl border bg-background divide-y overflow-hidden">
        {rows.map(([key, says]) => (
          // kit-ok: a whole row that opens a tab
          <button key={key} type="button" onClick={() => onOpen(key)} data-testid={'rest-' + key}
            className="w-full flex items-center gap-3 px-4 py-2 min-h-[56px] text-left hover:bg-muted touch-manipulation">
            <span className="flex-1 min-w-0 text-sm font-semibold">{TABS.find(t => t.key === key).label}</span>
            <span className="text-sm text-muted-foreground text-right">{says}</span>
            <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
          </button>
        ))}
      </div>
    </section>
  )
}

function FoodSafety() {
  const api = useApi()
  const perm = usePermission('food_safety')
  const { data: venues = [], isSuccess: venuesLoaded } = useQuery({
    queryKey: ['venues'],
    queryFn: () => api.get('/venues'),
  })
  const [venueId, setVenueId] = usePageVenue(venues)
  const [tab, setTab] = useState('today')
  const leave = useLeaveQuestion()
  // A tab holds what is typed in it: a delivery, or a reading that wasn't saved.
  const goTab = t => t !== tab && leave(() => setTab(t))
  const theDay = useVenueDay(venues.find(v => v.id === venueId))
  const { date } = theDay
  usePepperPage({ venueId, date })

  // ?venue=&date=&tab= from a link (Pepper's open_page, lib/deepLink.js): set
  // once, a venue only when it is one of the tenant's.
  useDeepLink('/food-safety', {
    ready: venuesLoaded,
    apply: l => {
      if (l.venue && venues.some(v => v.id === l.venue)) setVenueId(l.venue)
      if (l.date) theDay.pick(l.date)
      if (l.tab) setTab(l.tab)
    },
  })

  const day = useSafetyDay(venueId, date)
  const emptyState = (icon, section, title, text, label) => (
    <EmptyPage icon={icon} title={title} text={perm.canManage ? text : 'Someone with Manage on Food safety can add them in H&S settings.'}>
      {perm.canManage && <HsSettingsButton venueId={venueId} section={section} label={label} kind="main" />}
    </EmptyPage>
  )
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Food safety" says={day.ready ? daySentence(day) : ' '}>
        <ViewOnly perm={perm} level="canUse" />
        <DateButton value={date} onChange={theDay.pick} label="Day" text={date === theDay.today ? 'Today' : undefined} />
        <HsSettingsButton venueId={venueId || null} />
        {/* The delivery form has its own filled Save. */}
        {venueId && <EndOfDayReview venueId={venueId} date={date} kind={tab === 'deliveries' ? 'next' : 'main'} />}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-5xl space-y-4">
          <Tabs value={tab} onChange={goTab} label="Food safety" tabs={TABS} />
          {!venueId ? (venuesLoaded && !venues.length ? <EmptyPage icon={Thermometer} title="Add a venue first" text="Each venue keeps its own records." /> : null) : (
            <>
              <NewDayNote day={theDay} />
              <ClosedDayNotice venueId={venueId} date={date} />
              {tab === 'today' && (
                <>
                  <TempChecksTable venueId={venueId} date={date}
                    emptyState={emptyState(Thermometer, 'equipment', 'No fridges or freezers yet', 'Add each one with its safe range, and it is here to read every day.', 'Add fridges and freezers')} />
                  {day.ready && <RestOfTheDay day={day} onOpen={goTab} />}
                </>
              )}
              {tab === 'deliveries' && <DeliveryChecksBoard key={venueId} venueId={venueId} date={date} />}
              {tab === 'holds' && (
                <HoldChecksTable venueId={venueId} date={date}
                  emptyState={emptyState(Flame, 'hold_stations', 'No holding stations yet', 'Add each place food is kept hot or cold for service, like a bain-marie or a salad bar.', 'Add holding stations')} />
              )}
              {tab === 'cooking' && <CookingChecksPanel key={venueId} venueId={venueId} date={date} />}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default inRole('food_safety', 'Food safety', FoodSafety)
