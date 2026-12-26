// src/pages/mobile/MobileStockTransfers.jsx
//
// Transfers on a phone (/mobile/stock-transfers; inventory wave 6,
// inventory.transfer-notices): what is on its way to the venue, to receive in
// one go or in parts, what it sent that is still on its way (late past a day,
// changed or cancelled there), and the history: the Stock page's Transfers tab
// in one column. Today's transfer cards open it on the phone. Loaded on demand
// from src/routes/stock.jsx; ?venue= picks the venue once and ?transfer= opens
// one (Today, Pepper).

import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useStockPermission } from '@/hooks/usePermission'
import { VenuePicker, useVenues, useVenueChoice } from '@/components/staff/shared'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import Transfers from '@/components/stock/Transfers'

export default function MobileStockTransfers() {
  const { data: venues = [] } = useVenues()
  const [venueId, setVenueId] = useVenueChoice(venues)
  const { canView, canUse, loaded } = useStockPermission(venueId)
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState(params.get('transfer'))
  const asked = params.get('venue')
  useEffect(() => {
    if (!asked || !venues.some(v => v.id === asked)) return
    setVenueId(asked)
    setParams(new URLSearchParams(), { replace: true })
  }, [asked, venues.length])
  if (loaded && !canView) return <p className="p-4 text-sm text-muted-foreground">Stock isn&apos;t in your role. Ask an owner or admin if you need it.</p>
  return (
    <div className="min-h-full p-3 space-y-3" data-testid="mobile-stock-transfers">
      {venues.length > 1 && <VenuePicker venues={venues} venueId={venueId} onChange={id => { setVenueId(id); setOpen(null) }} />}
      {loaded && !canUse && <ReadOnlyNotice what="transfers" />}
      {venueId && <Transfers key={venueId} venueId={venueId} transferId={open} onOpenTransfer={setOpen} phone />}
    </div>
  )
}
