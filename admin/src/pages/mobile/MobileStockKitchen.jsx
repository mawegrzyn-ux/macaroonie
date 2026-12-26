// src/pages/mobile/MobileStockKitchen.jsx
//
// The central kitchen on a phone (/mobile/stock-kitchen;
// inventory.central-kitchen): the Stock page's Kitchen tab in one column.
// Home's card opens it: ?venue= picks the venue once, ?date= the day. Loaded
// on demand from src/routes/stock.jsx.

import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useStockPermission } from '@/hooks/usePermission'
import { VenuePicker, useVenues, useVenueChoice } from '@/components/staff/shared'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import Kitchen from '@/components/stock/Kitchen'

export default function MobileStockKitchen() {
  const { data: venues = [] } = useVenues()
  const [venueId, setVenueId] = useVenueChoice(venues)
  const { canView, canUse, loaded } = useStockPermission(venueId)
  const [params, setParams] = useSearchParams()
  const [day] = useState(params.get('date'))
  const asked = params.get('venue')
  useEffect(() => {
    if (!asked || !venues.some(v => v.id === asked)) return
    setVenueId(asked)
    setParams(new URLSearchParams(), { replace: true })
  }, [asked, venues.length])
  if (loaded && !canView) return <p className="p-4 text-sm text-muted-foreground">Stock isn&apos;t in your role. Ask an owner or admin if you need it.</p>
  return (
    <div className="min-h-full p-3 space-y-3" data-testid="mobile-stock-kitchen">
      {venues.length > 1 && <VenuePicker venues={venues} venueId={venueId} onChange={setVenueId} />}
      {loaded && !canUse && <ReadOnlyNotice what="the kitchen's list" />}
      {venueId && <Kitchen key={venueId} venueId={venueId} askedDay={day} phone />}
    </div>
  )
}
