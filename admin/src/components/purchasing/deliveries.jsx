// src/components/purchasing/deliveries.jsx
//
// The Deliveries tab: orders to send, on their way, late and booked in.

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Search, AlertTriangle, ChevronRight, X, PackagePlus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { inputCls, ErrorNote, Segmented } from '@/components/staff/shared'
import { PoStatusBadge, btn, money, fmtDate } from '@/components/purchasing/shared'
import { poNumberLabel, nowAt, deadlinePassed } from '@shared/procurement.js'
import { NoOrderSupplierModal, noOrderPo } from '@/components/purchasing/noOrder'
import { EMAIL_MOVING } from './orderEmail'
import { ReceiveForm, NoOrderBadge } from './receive'

export const when = t => (t ? new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '')

// ── Deliveries tab ──────────────────────────────────────────────

/**
 * A purchase order running late at the venue's time: one still in To send
 * once the supplier's cutoff for its day has passed ('send'), or one sent
 * whose delivery day has gone without being booked in ('book_in'). Null
 * otherwise. The same rules as Today's purchasing tasks.
 */
function poLateness(po, now = nowAt(po.venue_timezone || po.timezone)) {
  if (po.status === 'to_send' && deadlinePassed(po, po.delivery_date, now)) return 'send'
  if (po.status === 'sent' && po.delivery_date < now.date) return 'book_in'
  return null
}

export function PoCard({ po, prices, onOpen }) {
  const late = poLateness(po)
  return (
    <button type="button" onClick={onOpen} data-testid="po-card" data-late={late || undefined}
      className="w-full text-left rounded-xl border bg-background p-3 hover:shadow-sm touch-manipulation flex items-center gap-3 min-h-[64px]">
      <span className="flex-1 min-w-0">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold truncate">{po.supplier_name}</span>
          <PoStatusBadge status={po.status} />
          {late === 'send' && <span className="text-[13px] px-1.5 py-0.5 rounded bg-red-100 text-red-900">Past their cutoff</span>}
          {late === 'book_in' && <span className="text-[13px] px-1.5 py-0.5 rounded bg-red-100 text-red-900">Not booked in</span>}
          {po.amended_at && po.status === 'to_send' && <span className="text-[13px] px-1.5 py-0.5 rounded bg-orange-100 text-orange-900">Changed</span>}
          {po.split_from && <span className="text-[13px] px-1.5 py-0.5 rounded bg-muted">Split</span>}
          {po.no_order && <NoOrderBadge />}
          {EMAIL_MOVING.includes(po.email_status) && <span className="text-[13px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-900" data-testid="po-card-emailing">Emailing</span>}
          {po.email_status === 'late' && <span className="text-[13px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">Email not gone yet</span>}
          {['failed', 'unsure'].includes(po.email_status) && po.send_error && (
            <span className="text-[13px] px-1.5 py-0.5 rounded bg-red-100 text-red-900 inline-flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" />{po.email_status === 'failed' ? 'Not emailed' : 'Check the email went'}</span>
          )}
        </span>
        <span className="block text-sm text-muted-foreground">
          {poNumberLabel(po.number)} · {fmtDate(po.delivery_date)} · {po.line_count} line{po.line_count === 1 ? '' : 's'}
          {prices && po.total != null && <> · {money(po.total)}</>}
        </span>
        {po.supplier_ref && <span className="block text-xs text-muted-foreground truncate" data-testid="po-card-ref">Their ref {po.supplier_ref}</span>}
      </span>
      <ChevronRight className="w-4 h-4 text-muted-foreground" />
    </button>
  )
}

export function Deliveries({ venueId, meta, onOpen }) {
  const api = useApi()
  const qc = useQueryClient()
  const [showDone, setShowDone] = useState(false)
  // A delivery without an order (migration 238): 'pick' while choosing the
  // supplier, then the purchase order the form works on until it's saved.
  const [noOrder, setNoOrder] = useState(null)
  // Find an order by the supplier's reference or our PO number, whatever
  // its state.
  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])
  const { data: pos = [], isLoading, error } = useQuery({
    queryKey: ['purchase-orders', venueId, showDone],
    queryFn: () => api.get(`/purchasing/pos?venue_id=${venueId}&status=${showDone ? 'received,cancelled' : 'to_send,sent'}&limit=200`),
    enabled: !q,
    refetchInterval: query => ((query.state.data || []).some(p => EMAIL_MOVING.includes(p.email_status)) ? 3000 : (query.state.data || []).some(p => p.email_status === 'late') ? 15000 : false),
  })
  const found = useQuery({
    queryKey: ['purchase-orders', venueId, 'search', q],
    queryFn: () => api.get(`/purchasing/pos?venue_id=${venueId}&q=${encodeURIComponent(q)}&limit=50`),
    enabled: !!q,
  })
  // The venue's own day, not the browser's (a late night order).
  const now = nowAt(pos[0]?.venue_timezone)
  const today = now.date
  const prices = !!meta?.show_prices
  const toSend = pos.filter(p => p.status === 'to_send')
  const sent = pos.filter(p => p.status === 'sent').sort((a, b) => a.delivery_date.localeCompare(b.delivery_date))
  const due = sent.filter(p => p.delivery_date <= today)
  const later = sent.filter(p => p.delivery_date > today)
  return (
    <div className="space-y-4">
      {meta?.can_receive_without_order && (
        <button type="button" className={cn(btn.outline, 'w-full sm:w-auto')} onClick={() => setNoOrder('pick')} data-testid="no-order-start">
          <PackagePlus className="w-4 h-4" />Book in without an order
        </button>
      )}
      {noOrder === 'pick' && (
        <NoOrderSupplierModal venueId={venueId} onClose={() => setNoOrder(null)}
          onPick={sup => setNoOrder(noOrderPo({ venueId, supplier: sup, showPrices: meta?.show_prices, today }))} />
      )}
      {noOrder && noOrder !== 'pick' && (
        <ReceiveForm po={noOrder} meta={meta} onClose={() => setNoOrder(null)} onSaved={saved => {
          qc.setQueryData(['purchase-order', saved.id], saved)
          qc.invalidateQueries({ queryKey: ['purchase-orders'] })
          qc.invalidateQueries({ queryKey: ['fs-deliveries'] })
          setNoOrder(null)
          onOpen(saved.id)
        }} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!q && (
          <Segmented value={showDone ? 'done' : 'open'} onChange={v => setShowDone(v === 'done')}
            options={[{ value: 'open', label: 'Open' }, { value: 'done', label: 'Received & cancelled' }]} />
        )}
        <label className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input className={cn(inputCls, 'pl-9 pr-10')} value={search} onChange={e => setSearch(e.target.value)} data-testid="po-search"
            placeholder="Their reference, PO number or a product code" aria-label="Find an order by their reference, PO number or a product code" />
          {search && (
            <button type="button" onClick={() => setSearch('')} aria-label="Clear the search"
              className="absolute right-0 top-0 w-12 h-12 flex items-center justify-center text-muted-foreground touch-manipulation">
              <X className="w-4 h-4" />
            </button>
          )}
        </label>
      </div>
      <ErrorNote error={q ? found.error : error} />
      {q ? (
        found.isLoading ? <Loader2 className="w-5 h-5 animate-spin mx-auto my-10 text-muted-foreground" />
          : <Section title="Found" pos={found.data || []} prices={prices} onOpen={onOpen} empty={`No order with "${q}" as their reference or our PO number.`} />
      ) : isLoading ? <Loader2 className="w-5 h-5 animate-spin mx-auto my-10 text-muted-foreground" /> : showDone ? (
        <Section title="Received and cancelled" pos={[...pos].sort((a, b) => b.delivery_date.localeCompare(a.delivery_date))} prices={prices} onOpen={onOpen} empty="Nothing yet." />
      ) : (
        <>
          {!pos.length && <p className="text-sm text-muted-foreground text-center py-8">No open orders. Place one from the Order tab.</p>}
          {toSend.length > 0 && <Section title="To send" hint="Placed but not with the supplier yet" pos={toSend} prices={prices} onOpen={onOpen} />}
          {due.length > 0 && <Section title="Due today or overdue" hint="Book them in when they arrive. Not booked in after their day: check whether it came" pos={due} prices={prices} onOpen={onOpen} />}
          {later.length > 0 && <Section title="Coming up" pos={later} prices={prices} onOpen={onOpen} />}
        </>
      )}
    </div>
  )
}

function Section({ title, hint, pos, prices, onOpen, empty }) {
  return (
    <section className="space-y-2">
      <div>
        <h3 className="text-sm font-semibold">{title} <span className="text-muted-foreground font-normal">({pos.length})</span></h3>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {!pos.length && empty && <p className="text-sm text-muted-foreground">{empty}</p>}
      {pos.map(p => <PoCard key={p.id} po={p} prices={prices} onOpen={() => onOpen(p.id)} />)}
    </section>
  )
}
