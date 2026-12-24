// src/pages/mobile/MobilePurchasing.jsx
//
// Supplier orders on a phone (/mobile/purchasing): the same PurchasingApp as the
// office's page, one column. The venue is picked above the tabs when there is more
// than one, and not over an open order or a delivery being booked in: those are at
// their own venue, which the page then works at too (onVenue).

import { useSearchParams } from 'react-router-dom'
import { VenuePicker, useVenues, useVenueChoice } from '@/components/staff/shared'
import { PurchasingApp } from '@/components/purchasing/ordering'

export default function MobilePurchasing() {
  const { data: venues = [] } = useVenues()
  const [venueId, setVenueId] = useVenueChoice(venues)
  const [params, setParams] = useSearchParams()
  const inside = ['order', 'po', 'new'].some(k => params.get(k))
  // A return opened by its address belongs to the venue before.
  const pick = id => {
    if (params.get('return')) setParams({ tab: 'returns' }, { replace: true })
    setVenueId(id)
  }
  const follow = id => { if (id !== venueId && venues.some(v => v.id === id)) setVenueId(id) }
  return (
    <div className="min-h-full flex flex-col">
      {venues.length > 1 && !inside && (
        <div className="px-3 pt-3">
          <VenuePicker venues={venues} venueId={venueId} onChange={pick} />
        </div>
      )}
      <div className="flex-1 flex flex-col">
        <PurchasingApp key={venueId} venueId={venueId} phone onVenue={follow} />
      </div>
    </div>
  )
}
