// src/components/purchasing/ordering.jsx
//
// The restaurant side of purchasing, shared by the Supplier orders page
// (/purchasing) and its phone version (/mobile/purchasing):
//
//   PurchasingApp  the tabs Order, Deliveries and Returns, or the one order
//                  that is open (then the tabs wait behind All orders). Each
//                  says its own sentence and puts its tools in the page's
//                  header (OrdersHead, head.jsx).
//   Order          what waits for somebody, then the venue's order lists
//                  (orderHome.jsx); filling one in (orderForm.jsx, a row an
//                  item: orderRow.jsx; quantities saved as they're typed:
//                  orderSaver.js; the usual amounts, Suggest: suggest.jsx, a
//                  supplier's basket: basket.jsx, out of stock: stock.jsx);
//                  the review, approval and what was ordered
//                  (orderReview.jsx). Ordering makes one order for each
//                  supplier. Without Order approval it is sent for approval;
//                  an approver changes it, orders it, splits it or sends it
//                  back (migration 180). What may be done comes from the
//                  order itself (can_edit, can_place, can_request ...).
//   Deliveries     deliveries.jsx; one order to a supplier: onePo.jsx,
//                  changePo.jsx, sendPo.jsx; booking in: receive.jsx.
//   Returns        returns.jsx (lazy; inventory phase 9b, migration 321).
//   OrderSheet     the Order tab in a form sheet (Pepper's open_form 'order').
//
// The view lives in the URL (?order=, ?po=, ?tab=) so a refresh keeps it.
// Prices show only for people with purchasing_setup view (meta.show_prices).

import { lazy, Suspense, useCallback, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { Loader2, Store } from 'lucide-react'
import { cn } from '@/lib/utils'
import { EmptyPage, Tabs } from '@/components/kit'
import { useVenues } from '@/components/staff/shared'
import { useOpenOrders, usePurchasingMeta } from '@/components/purchasing/shared'
import { useFormFill } from '@/components/forms/fill'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { nowAt } from '@shared/procurement.js'
import { OrdersHead, OrdersHeadPlaces } from './head'
import { useRequests, useDrafts, OrderHome } from './orderHome'
import { OrderForm } from './orderForm'
import { Deliveries } from './deliveries'
import { PoDetail } from './onePo'
import { begun, deliveriesWaiting } from './orderWords'

const ReturnsTab = lazy(() => import('@/components/purchasing/returns').then(m => ({ default: m.ReturnsTab })))
const Spinner = () => <Loader2 className="w-5 h-5 animate-spin my-6 text-muted-foreground" aria-label="Loading" />

/**
 * onVenue(id): the venue of an order opened from a link, for the page to work at it too.
 */
export function PurchasingApp({ venueId, phone = false, onVenue }) {
  const [params, setParams] = useSearchParams()
  const orderId = params.get('order')
  const poId = params.get('po')
  const returnId = params.get('return')
  const tab = ['deliveries', 'returns'].includes(params.get('tab')) ? params.get('tab') : returnId ? 'returns' : 'order'
  const go = useCallback(next => setParams(next, { replace: false }), [setParams])
  // Something typed on this tab and not kept asks before another one opens.
  const leave = useLeaveQuestion()
  const { data: meta, error: metaError } = usePurchasingMeta()
  const venues = useVenues()
  const home = !orderId && !poId
  const requests = useRequests(venueId)
  const drafts = useDrafts(venueId, home)
  const open = useOpenOrders(venueId, { enabled: home })

  if (!venueId) {
    return (
      <div className={cn(phone && 'p-3')}>
        <OrdersHead />
        {venues.isSuccess && !venues.data?.length ? <EmptyPage icon={Store} title="Add a venue first" text="Orders are made for each venue." /> : <Spinner />}
      </div>
    )
  }
  if (orderId) {
    return <OrderForm key={orderId} orderId={orderId} meta={meta} phone={phone} onVenue={onVenue}
      onBack={() => go({})} onPlaced={() => go({ tab: 'deliveries' })} onOpenPo={id => go({ po: id })}
      onOpenOrder={id => go({ order: id })} />
  }
  if (poId) return <PoDetail key={poId} poId={poId} meta={meta} metaError={metaError} phone={phone} onVenue={onVenue} onBack={() => go({ tab: 'deliveries' })} onOpenPo={id => go({ po: id })} />

  const orders = open.data || []
  return (
    <div className={cn('space-y-4', phone && 'p-3')}>
      {/* Booking in a delivery nobody ordered is a job of its own: the tabs wait. */}
      {!params.get('new') && (
        <Tabs value={tab} onChange={t => { if (t !== tab) leave(() => go(t === 'order' ? {} : { tab: t })) }}
          label="Supplier orders" testid="purchasing-tabs" className={cn(phone && 'w-full [&>button]:flex-1')}
          tabs={[
            { key: 'order', label: 'Order', count: (meta?.can_approve ? requests.length : 0) + (meta?.can_draft ? begun(drafts).length : 0) },
            { key: 'deliveries', label: 'Deliveries', count: deliveriesWaiting(orders, nowAt(orders[0]?.venue_timezone).date) },
            { key: 'returns', label: 'Returns' },
          ]} />
      )}
      {tab === 'order' && <OrderHome venueId={venueId} meta={meta} metaError={metaError} onOpen={id => go({ order: id })} onDeliveries={() => go({ tab: 'deliveries' })} />}
      {tab === 'deliveries' && <Deliveries venueId={venueId} meta={meta} metaError={metaError} phone={phone} onOpen={(id, more) => go({ po: id, ...more })} onOrder={() => go({})} />}
      {tab === 'returns' && (
        <Suspense fallback={<Spinner />}>
          <ReturnsTab venueId={venueId} phone={phone} openId={returnId} onOpen={id => go({ tab: 'returns', return: id })} onClose={() => go({ tab: 'returns' })} />
        </Suspense>
      )}
    </div>
  )
}

/**
 * An order in a form sheet (Pepper's open_form 'order', Pepper-first step 3e):
 * the Order tab's lists, then the order form, the same as the Supplier orders
 * page's, with Pepper's quantities marked (OrderForm). Ordering or sending it
 * for approval tells the sheet what was saved.
 */
export function OrderSheet({ venueId }) {
  const [orderId, setOrderId] = useState(null)
  const { data: meta, error: metaError } = usePurchasingMeta()
  const fill = useFormFill()
  const navigate = useNavigate()
  if (!venueId) return null
  return (
    <OrdersHeadPlaces.Provider value="sheet">
      {orderId ? (
        <OrderForm key={orderId} orderId={orderId} meta={meta} phone={false} embedded
          onBack={() => setOrderId(null)} onPlaced={() => { fill?.saved('Ordered', 'order'); setOrderId(null) }}
          onOpenPo={id => navigate('/purchasing?po=' + id)} onOpenOrder={setOrderId} />
      ) : <OrderHome venueId={venueId} meta={meta} metaError={metaError} onOpen={setOrderId} onDeliveries={() => navigate('/purchasing?tab=deliveries')} />}
    </OrdersHeadPlaces.Provider>
  )
}
