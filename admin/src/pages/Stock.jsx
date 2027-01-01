// src/pages/Stock.jsx
//
// Stock (/stock, module stock; docs/INVENTORY.md 6, 7, 8 and 10.1), loaded on
// demand from src/routes/stock.jsx. One venue's stock, the venue of the bar at
// the top, in tabs, each loaded on demand too:
//   On hand       what needs doing first (stock on its way here, a count half
//                 done or waiting, what is below par), then every item with
//                 what is on hand; an item opens its history
//   Usage         what sales took off, dishes sold without a full recipe
//   Variance      what was used against what sales explain, by period
//   Counts        starting a count, counting by area, the review, approving
//   Kitchen       what the other venues asked a central kitchen for, to make and
//                 send (only a venue that supplies others has it)
//   Prep          what is ready in the kitchen and until when, batches of prep recipes
//                 kept as stock, and food labels
//   Waste         logging waste, a day's waste, the last seven days
//   Transfers     receiving what is on its way here, sending, the history
//   Adjustments   a figure put right with a reason (Stock manage)
//   Settings      areas, key lists, count days, approval, waste reasons,
//                 limits (Stock manage; read only below it)
// The tab that is open says the sentence under the page's name and puts its
// own tools in the header (StockHead in components/stock/shared.jsx); the
// words are components/stock/stockWords.js. While a count is open the page is
// that count: the tabs wait behind All counts.
//
// The address says where it opens: ?venue= &tab= (on-hand | usage | variance |
// counts | kitchen | prep | waste | transfers | adjustments | settings) &period= (a stock
// period on the Variance tab: Today's variance to review) &count= (a count)
// &item= (an item's history) &transfer= (a transfer to receive) &date= (the
// Waste tab's trading day) &waste= (an entry on it: a Waste report's row).
// API: routes/stock.js, stockCounts.js, stockSetup.js, stockWaste.js,
// stockTransfers.js, stockProduction.js, stockUsage.js, stockVariance.js.

import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Boxes } from 'lucide-react'
import { useStockPermission } from '@/hooks/usePermission'
import { useVenues, useVenueChoice } from '@/components/staff/shared'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { inRole } from '@/components/InRole'
import { EmptyPage, ErrorNote, PageHeader, Tabs, ViewOnly } from '@/components/kit'
import { Spinner, StockHeadPlaces, useStockMeta } from '@/components/stock/shared'

const OnHand = lazy(() => import('@/components/stock/OnHand'))
const Counts = lazy(() => import('@/components/stock/Counts'))
const Adjustments = lazy(() => import('@/components/stock/Adjustments'))
const StockSettings = lazy(() => import('@/components/stock/StockSettings'))
const Kitchen = lazy(() => import('@/components/stock/Kitchen'))
const Prep = lazy(() => import('@/components/stock/Prep'))
const Waste = lazy(() => import('@/components/stock/Waste'))
const Transfers = lazy(() => import('@/components/stock/Transfers'))
const Usage = lazy(() => import('@/components/stock/Usage'))
const Variance = lazy(() => import('@/components/stock/Variance'))

// The tabs, in order. `use`: everyday work, done with Use; the others are changed with Manage.
const TABS = [
  { key: 'on-hand', label: 'On hand', use: true },
  { key: 'usage', label: 'Usage' },
  { key: 'variance', label: 'Variance' },
  { key: 'counts', label: 'Counts', use: true },
  { key: 'kitchen', label: 'Kitchen', use: true },
  { key: 'prep', label: 'Prep', use: true },
  { key: 'waste', label: 'Waste', use: true },
  { key: 'transfers', label: 'Transfers', use: true },
  { key: 'adjustments', label: 'Adjustments' },
  { key: 'settings', label: 'Settings' },
]
// What belongs to one tab, or to the venue before: gone from the address with it.
const NOTHING_OPEN = { part: '', count: '', item: '', transfer: '', date: '', waste: '', period: '' }

function Stock() {
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  const { data: venues = [], isSuccess, error } = useVenues()
  // From the address as it is now: a tap that waited for the question may find it moved on.
  const set = changes => setParams(now => {
    const next = new URLSearchParams(now)
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k) }
    return next
  }, { replace: true })
  const [venueId, setVenueId] = useVenueChoice(venues, { onPick: () => set(NOTHING_OPEN) })
  const perm = useStockPermission(venueId)
  const { canManage } = perm
  const tab = TABS.find(t => t.key === params.get('tab')) || TABS[0]
  // A venue that supplies no other has no Kitchen tab, but the one opened from a link says so.
  const { data: meta } = useStockMeta(venueId)
  const tabs = TABS.filter(t => t.key !== 'kitchen' || meta?.is_kitchen || tab.key === 'kitchen')
  // ?venue= (Today, a report's row, Pepper) picks the venue once.
  const asked = params.get('venue')
  useEffect(() => {
    if (asked && venues.some(v => v.id === asked)) { setVenueId(asked); set({ venue: '' }) }
  }, [asked, venues.length])
  // A tab, or something on one, opened from the page: what is typed on this one and not kept asks first.
  const go = to => leave(() => set({ ...NOTHING_OPEN, ...to, tab: !to.tab || to.tab === TABS[0].key ? '' : to.tab }))
  const [says, setSays] = useState(null)
  const [tools, setTools] = useState(null)
  const places = useMemo(() => ({ says, tools }), [says, tools])
  const counting = tab.key === 'counts' && !!params.get('count')
  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="stock-page">
      <PageHeader title={counting ? 'Stock count' : 'Stock'} says={<span ref={setSays} className="block min-h-[1.4em]" data-testid="stock-says" />}>
        <ViewOnly perm={perm} level={tab.use ? 'canUse' : 'canManage'} />
        <span ref={setTools} className="flex flex-wrap items-center gap-2 empty:hidden" />
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-5xl space-y-4">
          {!counting && <Tabs value={tab.key} tabs={tabs} onChange={key => { if (key !== tab.key) go({ tab: key }) }} label="Stock" testid="stock-tabs" />}
          <ErrorNote error={error} />
          {!venueId ? (isSuccess && !venues.length ? <EmptyPage icon={Boxes} title="Add a venue first" text="Stock is kept for each venue." /> : !error && <Spinner />) : (
            <StockHeadPlaces.Provider value={places}>
              {/* Another venue is another tab: nothing typed or open at the one before carries over. */}
              <Suspense key={venueId} fallback={<Spinner />}>
                {tab.key === 'on-hand' && <OnHand venueId={venueId} openItem={params.get('item')} onOpenItem={id => set({ item: id })} onGo={go} />}
                {tab.key === 'usage' && <Usage venueId={venueId} canManage={canManage} />}
                {tab.key === 'variance' && <Variance venueId={venueId} askedPeriod={params.get('period')} canManage={canManage} onGo={go} />}
                {tab.key === 'counts' && <Counts venueId={venueId} countId={params.get('count')} onOpenCount={id => set({ count: id })} />}
                {tab.key === 'kitchen' && <Kitchen venueId={venueId} askedDay={params.get('date')} />}
                {tab.key === 'prep' && <Prep venueId={venueId} onGo={go} />}
                {tab.key === 'waste' && <Waste venueId={venueId} askedDay={params.get('date')} picked={params.get('waste')} />}
                {tab.key === 'transfers' && <Transfers venueId={venueId} transferId={params.get('transfer')} onOpenTransfer={id => set({ transfer: id })} />}
                {tab.key === 'adjustments' && <Adjustments venueId={venueId} canManage={canManage} />}
                {tab.key === 'settings' && <StockSettings venueId={venueId} canManage={canManage} />}
              </Suspense>
            </StockHeadPlaces.Provider>
          )}
        </div>
      </div>
    </div>
  )
}

export default inRole('stock', 'Stock', Stock)
