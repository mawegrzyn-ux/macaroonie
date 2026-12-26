// src/pages/mobile/MobileStockWaste.jsx
//
// Logging waste on a phone (/mobile/stock-waste; inventory phase 4b,
// docs/INVENTORY.md 6.3), beside the counting page: the waste form in one
// column with a photo (the Office app's camera where it has one), and the
// day's waste at the venue under it, the till's voids marked wasted among it
// (read only), each with Undo for whoever logged it on the day. The Stock
// page's Waste tab has the rest (another day, the week's summary). Loaded on
// demand from src/routes/stock.jsx; ?venue= picks the venue once (Today, Pepper).

import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useStockPermission } from '@/hooks/usePermission'
import { VenuePicker, useVenues, useVenueChoice } from '@/components/staff/shared'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { ErrorNote, Note, Section } from '@/components/kit'
import WasteForm from '@/components/stock/WasteForm'
import { WasteList, useWasteDay } from '@/components/stock/Waste'
import { Spinner } from '@/components/stock/shared'
import { wasteSays } from '@/components/stock/stockWords'

export default function MobileStockWaste() {
  const { data: venues = [] } = useVenues()
  const [venueId, setVenueId] = useVenueChoice(venues)
  const { canView, canUse, loaded } = useStockPermission(venueId)
  const [params, setParams] = useSearchParams()
  const asked = params.get('venue')
  useEffect(() => {
    if (!asked || !venues.some(v => v.id === asked)) return
    setVenueId(asked)
    setParams(new URLSearchParams(), { replace: true })
  }, [asked, venues.length])
  const { data, isLoading, error } = useWasteDay(venueId, null)
  if (loaded && !canView) return <p className="p-4 text-sm text-muted-foreground">Stock isn&apos;t in your role. Ask an owner or admin if you need it.</p>
  return (
    <div className="min-h-full p-3 space-y-3" data-testid="mobile-stock-waste">
      {venues.length > 1 && <VenuePicker venues={venues} venueId={venueId} onChange={setVenueId} />}
      {/* View only says why there is no form (rule 6); a shared device logs only at its own venue. */}
      {loaded && !canUse && <ReadOnlyNotice what="waste" />}
      {canUse && data?.venue_problem && <Note testid="waste-venue-problem">{data.venue_problem}</Note>}
      {canUse && venueId && !data?.venue_problem && (
        <Section title="Log waste"><WasteForm key={venueId} venueId={venueId} phone /></Section>
      )}
      <Section title="Wasted today" hint={wasteSays(data) || undefined} bodyClass="p-0">
        {error && <div className="p-4"><ErrorNote error={error} /></div>}
        {isLoading || !venueId ? <div className="px-4"><Spinner /></div> : data && <WasteList venueId={venueId} data={data} phone />}
      </Section>
    </div>
  )
}
