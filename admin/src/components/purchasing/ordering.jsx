// src/components/purchasing/ordering.jsx
//
// The restaurant side of purchasing, shared by the Purchasing page
// (/purchasing) and its phone version (/mobile/purchasing):
//
//   PurchasingApp  Order tab (orders waiting for approval, the venue's
//                  order lists, drafts) and Deliveries tab (purchase orders
//                  to send, due, received).
//   OrderForm      fill in a list: quantities (saved as they're typed),
//                  par fill, supplier switch, extra items, a supplier's
//                  basket brought in (basket.jsx), prices out of stock
//                  for the next delivery (stock.jsx), Suggest (suggest.jsx,
//                  inventory phase 9a: one supplier's quantities from the
//                  forecast, marked until OK, kept beside what is ordered);
//                  Place order
//                  splits it into one purchase order per supplier. Without
//                  Purchasing approval it is sent for approval instead; an
//                  approver changes the request, places it, splits it into a
//                  second order for another day or sends it back
//                  (migration 180). What may be done comes from the order
//                  itself (can_edit, can_place, can_request ...).
//   PoDetail       one purchase order: send / print / Excel / PDF / mark
//                  sent / change quantities and add the supplier's other
//                  products while it waits in To send (AddPoItemsModal) /
//                  split for another day / cancel / book the delivery in.
//                  Lines the supplier said are out of stock on its day say so.
//   Returns        the Returns tab and a booked-in delivery's returns to the
//                  supplier with their credit notes (returns.jsx, lazy;
//                  inventory phase 9b, migration 321).
//   ReceiveForm    what arrived, the checks and temperatures; writes the
//                  venue's H&S delivery check. Pepper can read the invoice
//                  first (components/purchasing/invoice.jsx, migration 197):
//                  quantities and invoice prices filled in, what wasn't
//                  ordered added; then the price list can be updated.
//
// The view lives in the URL (?order=, ?po=, ?tab=) so a refresh keeps it.
// Prices show only for people with purchasing_setup view (meta.show_prices).

import { lazy, Suspense, useCallback, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Segmented } from '@/components/staff/shared'
import { usePurchasingMeta } from '@/components/purchasing/shared'
import { useFormFill } from '@/components/forms/fill'
import { useRequests, OrderHome } from './orderHome'
import { OrderForm } from './orderForm'
import { Deliveries } from './deliveries'
import { PoDetail } from './onePo'

const ReturnsTab = lazy(() => import('@/components/purchasing/returns').then(m => ({ default: m.ReturnsTab })))

// ── App shell ───────────────────────────────────────────────────

export function PurchasingApp({ venueId, phone = false }) {
  const [params, setParams] = useSearchParams()
  const orderId = params.get('order')
  const poId = params.get('po')
  const returnId = params.get('return')
  const tab = ['deliveries', 'returns'].includes(params.get('tab')) ? params.get('tab') : returnId ? 'returns' : 'order'
  const go = useCallback(next => setParams(next, { replace: false }), [setParams])
  const { data: meta } = usePurchasingMeta()
  const requests = useRequests(venueId)

  if (!venueId) return <p className="p-6 text-sm text-muted-foreground">Add a venue first.</p>
  if (orderId) {
    return <OrderForm key={orderId} orderId={orderId} meta={meta} phone={phone}
      onBack={() => go({})} onPlaced={() => go({ tab: 'deliveries' })} onOpenPo={id => go({ po: id })}
      onOpenOrder={id => go({ order: id })} />
  }
  if (poId) return <PoDetail key={poId} poId={poId} meta={meta} phone={phone} onBack={() => go({ tab: 'deliveries' })} onOpenPo={id => go({ po: id })} />
  const toApprove = meta?.can_approve ? requests.length : 0

  return (
    <div className={cn('space-y-4', phone ? 'p-3' : 'p-4 max-w-5xl mx-auto')}>
      <Segmented value={tab} onChange={t => go(t === 'order' ? {} : { tab: t })} className="w-full sm:w-auto [&>button]:flex-1" testid="purchasing-tabs"
        options={[
          { value: 'order', label: toApprove ? `Order (${toApprove} to approve)` : 'Order' },
          { value: 'deliveries', label: 'Deliveries' },
          { value: 'returns', label: 'Returns' },
        ]} />
      {tab === 'order' && <OrderHome venueId={venueId} meta={meta} onOpen={id => go({ order: id })} />}
      {tab === 'deliveries' && <Deliveries venueId={venueId} meta={meta} onOpen={id => go({ po: id })} />}
      {tab === 'returns' && (
        <Suspense fallback={<Loader2 className="w-5 h-5 animate-spin mx-auto my-10 text-muted-foreground" />}>
          <ReturnsTab venueId={venueId} openId={returnId} onOpen={id => go({ tab: 'returns', return: id })} onClose={() => go({ tab: 'returns' })} />
        </Suspense>
      )}
    </div>
  )
}

/**
 * An order in a form sheet (Pepper's open_form 'order', Pepper-first step 3e):
 * the Order tab's lists, then the order form, the same as the Purchasing
 * page's, with Pepper's quantities marked (OrderForm). Placing or sending it
 * tells the sheet what was saved.
 */
export function OrderSheet({ venueId }) {
  const [orderId, setOrderId] = useState(null)
  const { data: meta } = usePurchasingMeta()
  const fill = useFormFill()
  const navigate = useNavigate()
  if (!venueId) return null
  if (orderId) {
    return <OrderForm key={orderId} orderId={orderId} meta={meta} phone={false} embedded
      onBack={() => setOrderId(null)} onPlaced={() => { fill?.saved('Order placed', 'order'); setOrderId(null) }}
      onOpenPo={id => navigate('/purchasing?po=' + id)} onOpenOrder={setOrderId} />
  }
  return <OrderHome venueId={venueId} meta={meta} onOpen={setOrderId} />
}
