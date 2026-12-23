// src/components/purchasing/orderHome.jsx
//
// What the Order tab opens on: orders waiting for approval, drafts, and the venue's
// order lists. Opened by PurchasingApp (ordering.jsx).

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, ClipboardList, ChevronRight, Hourglass } from 'lucide-react'
import { useApi } from '@/lib/api'
import { ErrorNote } from '@/components/staff/shared'
import { money, fmtDate } from '@/components/purchasing/shared'
import { when } from './deliveries'

// ── Order tab ───────────────────────────────────────────────────

/** The venue's orders waiting for approval, oldest first. */
export function useRequests(venueId) {
  const api = useApi()
  const { data = [] } = useQuery({
    queryKey: ['supply-orders', venueId, 'requested'],
    queryFn: () => api.get(`/purchasing/orders?venue_id=${venueId}&status=requested`),
    enabled: !!venueId,
  })
  return data
}

/** The delivery days a request asks for, one per supplier, earliest first. */
const askedDays = options => [...new Set(Object.values(options || {}).map(o => o?.delivery_date).filter(Boolean))].sort()

function RequestCard({ order: r, canApprove, onOpen }) {
  const days = askedDays(r.supplier_options)
  return (
    <button type="button" onClick={onOpen}
      className="w-full text-left rounded-xl border bg-background p-3 hover:shadow-sm touch-manipulation flex items-center gap-3 min-h-[64px]">
      <Hourglass className="w-5 h-5 text-amber-600 shrink-0" />
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2">
          <span className="font-semibold truncate">{r.list_name || 'Other items'}</span>
          {r.split_from && <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted">Split</span>}
        </span>
        <span className="block text-sm text-muted-foreground">
          {r.line_count} line{r.line_count === 1 ? '' : 's'}{days.length ? ` · for ${days.map(fmtDate).join(', ')}` : ''}
        </span>
        <span className="block text-xs text-muted-foreground truncate">Asked by {r.requested_by || 'someone'} · {when(r.requested_at)}</span>
      </span>
      <span className="text-sm font-medium text-primary inline-flex items-center gap-1">{canApprove ? 'Review' : 'View'}<ChevronRight className="w-4 h-4" /></span>
    </button>
  )
}

export function OrderHome({ venueId, meta, onOpen }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: lists = [], isLoading } = useQuery({ queryKey: ['order-lists', venueId], queryFn: () => api.get(`/purchasing/lists?venue_id=${venueId}`) })
  const { data: drafts = [] } = useQuery({ queryKey: ['supply-orders', venueId, 'draft'], queryFn: () => api.get(`/purchasing/orders?venue_id=${venueId}&status=draft`) })
  const requests = useRequests(venueId)
  const start = useMutation({
    mutationFn: listId => api.post('/purchasing/orders', { venue_id: venueId, list_id: listId }),
    onSuccess: o => { qc.invalidateQueries({ queryKey: ['supply-orders', venueId] }); onOpen(o.id) },
  })
  const draftFor = listId => drafts.find(d => (d.list_id || null) === (listId || null))
  // Starting and filling in an order: Purchasing Use or more (can_draft); placing needs approval.
  const canOrder = !!meta?.can_draft
  const canApprove = !!meta?.can_approve

  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin mx-auto my-10 text-muted-foreground" />
  return (
    <div className="space-y-3">
      {requests.length > 0 && (
        <section className="space-y-2 pb-2">
          <div>
            <h3 className="text-sm font-semibold">Waiting for approval <span className="text-muted-foreground font-normal">({requests.length})</span></h3>
            <p className="text-xs text-muted-foreground">
              {canApprove ? 'Check each one, change it if needed, then place it, split it or send it back.' : 'A manager places these, or sends them back to be changed.'}
            </p>
          </div>
          {requests.map(r => <RequestCard key={r.id} order={r} canApprove={canApprove} onOpen={() => onOpen(r.id)} />)}
        </section>
      )}
      {requests.length > 0 && lists.length > 0 && <h3 className="text-sm font-semibold">Start an order</h3>}
      {!lists.length && (
        <div className="rounded-xl border bg-background p-6 text-center text-sm text-muted-foreground space-y-1">
          <ClipboardList className="w-7 h-7 mx-auto" />
          <p className="font-medium text-foreground">No order lists for this venue yet</p>
          <p>{meta?.can_setup ? 'Set them up under Purchasing → Order lists.' : 'Ask a manager to set up an order list for this venue.'}</p>
        </div>
      )}
      <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(260px,100%),1fr))]">
        {lists.map(l => {
          const d = draftFor(l.id)
          return (
            <button key={l.id} type="button" disabled={!canOrder || start.isPending} onClick={() => start.mutate(l.id)}
              className="text-left rounded-xl border bg-background p-4 min-h-[96px] hover:shadow-sm touch-manipulation disabled:opacity-60 flex items-center gap-3">
              <span className="flex-1 min-w-0">
                <span className="block font-semibold">{l.name}</span>
                <span className="block text-sm text-muted-foreground">{l.item_count} item{l.item_count === 1 ? '' : 's'}</span>
                {d && <DraftBadge draft={d} />}
              </span>
              <span className="text-sm font-medium text-primary inline-flex items-center gap-1">{d ? 'Continue' : 'Start'}<ChevronRight className="w-4 h-4" /></span>
            </button>
          )
        })}
        <button type="button" disabled={!canOrder || start.isPending} onClick={() => start.mutate(null)}
          className="text-left rounded-xl border border-dashed bg-background p-4 min-h-[96px] hover:shadow-sm touch-manipulation disabled:opacity-60 flex items-center gap-3">
          <span className="flex-1">
            <span className="block font-semibold">Something else</span>
            <span className="block text-sm text-muted-foreground">Search the inventory for what you need</span>
            {draftFor(null) && <DraftBadge draft={draftFor(null)} />}
          </span>
          <Plus className="w-5 h-5 text-primary" />
        </button>
      </div>
      {!canOrder && <p className="text-xs text-muted-foreground">You can see orders but not fill them in.</p>}
      {canOrder && !canApprove && (
        <p className="text-sm text-muted-foreground">
          {meta?.place_up_to != null
            ? `You can place orders up to ${money(meta.place_up_to)} ex VAT yourself. Bigger ones go to a manager for approval.`
            : 'Your orders go to a manager for approval before they reach suppliers.'}
        </p>
      )}
      <ErrorNote error={start.error} />
    </div>
  )
}

function DraftBadge({ draft: d }) {
  const lines = `${d.line_count} line${d.line_count === 1 ? '' : 's'}`
  return d.return_note
    ? <span className="mt-1 inline-block text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-900">Sent back · {lines}</span>
    : <span className="mt-1 inline-block text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">Draft · {lines}</span>
}
