// src/pages/Purchasing.jsx
//
// Supplier orders (/purchasing, module purchasing; somebody with only Order
// approval or Supplier orders setup gets in too): order from the venue's order lists, send
// the orders, book the deliveries in, send goods back. One venue, the one of the bar at
// the top. Everything is in components/purchasing/ordering.jsx (PurchasingApp), shared
// with /mobile/purchasing. The open tab, or the open order, says the page's name and
// sentence and puts its tools in the header (OrdersHead in components/purchasing/head.jsx).
// Settings (Supplier orders setup, Manage) are the Deliveries tab's, in the office only:
// components/purchasing/noOrder.jsx.

import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useVenues, useVenueChoice } from '@/components/staff/shared'
import { inRole } from '@/components/InRole'
import { usePermission } from '@/hooks/usePermission'
import { PageHeader, ViewOnly } from '@/components/kit'
import { OrdersHeadPlaces } from '@/components/purchasing/head'
import { PurchasingApp } from '@/components/purchasing/ordering'

function SupplierOrders() {
  const perm = usePermission('purchasing')
  const approve = usePermission('purchasing_approve')
  const { data: venues = [] } = useVenues()
  const [params, setParams] = useSearchParams()
  // Another venue picked in the bar: what was open belongs to the one before. The tab stays.
  const [venueId, setVenueId] = useVenueChoice(venues, { onPick: () => { const tab = params.get('tab'); setParams(tab ? { tab } : {}, { replace: true }) } })
  const [title, setTitle] = useState(null)
  const [says, setSays] = useState(null)
  const [tools, setTools] = useState(null)
  const places = useMemo(() => ({ title, says, tools }), [title, says, tools])
  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="supplier-orders-page">
      <PageHeader title={<span ref={setTitle} />} says={<span ref={setSays} className="block min-h-[1.4em]" data-testid="orders-says" />}>
        {!approve.canManage && <ViewOnly perm={perm} level="canUse" />}
        <span ref={setTools} className="flex flex-wrap items-center gap-2 empty:hidden" />
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-5xl">
          <OrdersHeadPlaces.Provider value={places}>
            <PurchasingApp key={venueId} venueId={venueId}
              onVenue={id => { if (id && id !== venueId && venues.some(v => v.id === id)) setVenueId(id) }} />
          </OrdersHeadPlaces.Provider>
        </div>
      </div>
    </div>
  )
}

export default inRole('purchasing', 'Supplier orders', SupplierOrders, { also: ['purchasing_approve', 'purchasing_setup'] })
