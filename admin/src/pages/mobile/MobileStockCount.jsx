// src/pages/mobile/MobileStockCount.jsx
//
// Counting stock on a phone (/mobile/stock-count; inventory phase 4a,
// docs/INVENTORY.md 6.2), since counting happens in the walk-in: the venue's
// count being taken, area by area, one column, with the Office app's scanner
// finding the line (CountSheet with `phone`), or starting one (Stock use).
// A count that was sent in shows its review here too, with Approve for whoever
// may (as on the Stock page's Counts tab). Loaded on demand from
// src/routes/stock.jsx. The address says where it opens, as the Stock
// page's does: ?venue= (a venue, once) and ?count= (a count), so Today's
// stock cards on the phone (src/mobile/today.js maps /stock here) open the
// venue and the count they name.

import { lazy, Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { useStockPermission } from '@/hooks/usePermission'
import { VenuePicker, useVenues, useVenueChoice } from '@/components/staff/shared'
import { Btn, ErrorNote, Section } from '@/components/kit'
import { useCounts, CountRow, StartCount } from '@/components/stock/Counts'
import { Spinner, when } from '@/components/stock/shared'
import { countsSays } from '@/components/stock/stockWords'

const CountSheet = lazy(() => import('@/components/stock/CountSheet'))

export default function MobileStockCount() {
  const { data: venues = [] } = useVenues()
  const [venueId, setVenueId] = useVenueChoice(venues)
  const { canView, canUse, loaded } = useStockPermission(venueId)
  const { data, isLoading, error } = useCounts(venueId)
  const [params, setParams] = useSearchParams()
  const [openId, setOpenId] = useState(() => params.get('count') || null)
  // ?venue= (Today's card) picks the venue once, then leaves the address; ?count= is taken at the start.
  const asked = params.get('venue')
  useEffect(() => {
    if (!asked && !params.get('count')) return
    if (asked && !venues.some(v => v.id === asked)) return
    if (asked) setVenueId(asked)
    setParams(new URLSearchParams(), { replace: true })
  }, [asked, venues.length])
  if (loaded && !canView) return <p className="p-4 text-sm text-muted-foreground">Stock isn&apos;t in your role. Ask an owner or admin if you need it.</p>
  const counts = data || []
  const draft = counts.find(c => c.status === 'draft')
  const waiting = counts.filter(c => c.status === 'submitted')
  const shown = openId || draft?.id || null
  return (
    <div className="min-h-full p-3 space-y-3" data-testid="mobile-stock-count">
      {venues.length > 1 && <VenuePicker venues={venues} venueId={venueId} onChange={id => { setVenueId(id); setOpenId(null) }} />}
      <ErrorNote error={error} />
      {isLoading || !venueId ? <Spinner /> : shown ? (
        <>
          {openId && openId !== draft?.id && <div><Btn kind="quiet" className="-ml-3" onClick={() => setOpenId(null)}><ChevronLeft className="w-4 h-4" />Back</Btn></div>}
          <Suspense fallback={<Spinner />}>
            <CountSheet key={shown} countId={shown} venueId={venueId} phone onClose={() => setOpenId(null)} />
          </Suspense>
        </>
      ) : data && (
        <>
          <p className="text-sm">{countsSays(counts, when)}</p>
          {waiting.length > 0 && (
            <Section title="Waiting for approval" bodyClass="p-0">
              <div className="divide-y">{waiting.map(c => <CountRow key={c.id} c={c} onOpen={() => setOpenId(c.id)} />)}</div>
            </Section>
          )}
          {canUse && <StartCount venueId={venueId} onStarted={setOpenId} />}
        </>
      )}
    </div>
  )
}
