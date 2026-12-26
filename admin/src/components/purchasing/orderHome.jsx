// src/components/purchasing/orderHome.jsx
//
// What the Order tab opens on: what waits for somebody first (orders to approve, orders
// not with their supplier yet, orders begun and not finished), then the venue's order
// lists, each with its suppliers' next deliveries and the time to order by. A list with
// an order begun on it is under what waits, once. One filled button, in the header: the
// next step. The words are orderWords.js. Opened by PurchasingApp (ordering.jsx), and by
// a form sheet (OrderSheet).

import { lazy, Suspense } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ChevronRight, ClipboardList, Hourglass, Loader2, PencilLine, Plus, Send } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Chip, EmptyPage, ErrorNote, Section, btnCls } from '@/components/kit'
import { LoadFailed, money, fmtDate, useOpenOrders } from '@/components/purchasing/shared'
import { when } from './deliveries'
import { OrdersHead } from './head'
import { count, homeSays, listDeliveries, nextToOrder, orderName, toFinish, unsentWords } from './orderWords'

const KitchenAsks = lazy(() => import('./kitchenAsk').then(m => ({ default: m.KitchenAsks })))

const useOrders = (venueId, status, enabled) => {
  const api = useApi()
  return useQuery({
    queryKey: ['supply-orders', venueId, status],
    queryFn: () => api.get(`/purchasing/orders?venue_id=${venueId}&status=${status}`),
    enabled: !!venueId && enabled,
  })
}

/** The venue's orders waiting for approval, oldest first. */
export const useRequests = venueId => useOrders(venueId, 'requested', true).data ?? NONE
/** The venue's orders being filled in, the last changed first. */
export const useDrafts = (venueId, enabled = true) => useOrders(venueId, 'draft', enabled).data ?? NONE
const NONE = []

/** The delivery days a request asks for, one per supplier, earliest first. */
const askedDays = options => [...new Set(Object.values(options || {}).map(o => o?.delivery_date).filter(Boolean))].sort()

/** One thing that waits, or a list: the whole row opens it, and says what a tap does. */
export function OpenRow({ icon: Icon, tone, title, chip, children, action, onOpen, disabled, busy, testid, id }) {
  return (
    // kit-ok: a whole row that opens an order or a list
    <button type="button" onClick={onOpen} disabled={disabled} data-testid={testid} data-id={id}
      className="w-full text-left flex items-center gap-3 px-4 py-3 min-h-[72px] hover:bg-muted touch-manipulation disabled:opacity-60">
      {Icon && <Icon className={cn('w-5 h-5 shrink-0', tone === 'due' ? 'text-amber-800' : tone === 'late' ? 'text-red-700' : 'text-muted-foreground')} />}
      <span className="flex-1 min-w-0">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-base font-semibold">{title}</span>{chip}
        </span>
        {children}
      </span>
      <span className="text-sm font-semibold inline-flex items-center gap-1 shrink-0">{action}{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}</span>
    </button>
  )
}

export const Sub = ({ children, className, ...rest }) => <span className={cn('block text-[13px] text-muted-foreground mt-0.5', className)} {...rest}>{children}</span>

/** A list's suppliers with their next delivery and the time to order by, the first to order from at the top. */
function NextDeliveries({ list }) {
  const { rows, more } = listDeliveries(list)
  if (!rows.length) return null
  return (
    <span className="block mt-1 text-[13px]" data-testid="list-deliveries">
      {rows.map(s => (
        <span key={s.id} className="block">
          <span className="font-medium">{s.name}</span> {s.day}, <span className={cn(s.today && 'font-semibold text-amber-800')}>{s.by}</span>
        </span>
      ))}
      {more > 0 && <span className="block text-muted-foreground">and {count(more, 'more supplier')}</span>}
    </span>
  )
}

export function OrderHome({ venueId, meta, metaError, onOpen, onDeliveries }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: lists, error: listsError } = useQuery({ queryKey: ['order-lists', venueId], queryFn: () => api.get(`/purchasing/lists?venue_id=${venueId}`) })
  const draftsQuery = useOrders(venueId, 'draft', true)
  const requestsQuery = useOrders(venueId, 'requested', true)
  const drafts = draftsQuery.data ?? NONE
  const requests = requestsQuery.data ?? NONE
  const openOrders = useOpenOrders(venueId)
  const start = useMutation({
    mutationFn: listId => api.post('/purchasing/orders', { venue_id: venueId, list_id: listId }),
    onSuccess: o => { qc.invalidateQueries({ queryKey: ['supply-orders', venueId] }); onOpen(o.id) },
  })
  // Starting and filling in an order: Supplier orders Use or more (can_draft); placing needs approval.
  const canOrder = !!meta?.can_draft
  const canApprove = !!meta?.can_approve
  const unsent = (openOrders.data || []).filter(p => p.status === 'to_send')
  const open = toFinish(drafts, lists)
  const openFor = listId => open.find(d => (d.list_id || null) === (listId || null))
  // What the person may do here (meta) is needed like the lists are: without it the page says so, it doesn't guess.
  const error = listsError || (!meta && metaError) || draftsQuery.error || requestsQuery.error || openOrders.error
  const loading = !error && (!lists || !meta || draftsQuery.isLoading || requestsQuery.isLoading || openOrders.isLoading)
  const says = loading || !meta ? '' : homeSays({ lists, requests, drafts, unsent, canApprove, canOrder })
  if (loading || !lists || !meta) {
    return <><OrdersHead says={says} />{error ? <LoadFailed error={error} /> : <Loader2 className="w-5 h-5 animate-spin my-6 text-muted-foreground" aria-label="Loading" />}</>
  }

  // The header's one filled button: what waits longest for this person, else the list to order from first.
  const toStart = lists.filter(l => !openFor(l.id))
  const soonest = nextToOrder(toStart)?.list || (toStart.length === 1 ? toStart[0] : null)
  const mine = canOrder && open[0]
  const main = canApprove && requests.length ? { label: requests.length === 1 ? 'Check the order to approve' : 'Check the first to approve', go: () => onOpen(requests[0].id) }
    : mine ? { label: 'Carry on with ' + orderName(mine), go: () => onOpen(mine.id) }
      : canOrder && soonest ? { label: 'Start ' + soonest.name, go: () => start.mutate(soonest.id) } : null
  const failed = unsent.some(p => ['failed', 'unsure'].includes(p.email_status) && p.send_error)
  const waits = requests.length + unsent.length + open.length > 0

  return (
    <div className="space-y-4" data-testid="order-home">
      <OrdersHead says={says}>
        {main && <Btn kind="main" onClick={main.go} busy={start.isPending} data-testid="order-next"><span className="truncate max-w-[16rem]">{main.label}</span></Btn>}
      </OrdersHead>
      <ErrorNote error={error || start.error} />
      {waits && (
        <Section title="Waiting" bodyClass="p-0" testid="order-waiting"
          hint={requests.length > 0 && !canApprove ? 'A manager checks what waits for approval, and orders it or sends it back.' : undefined}>
          <div className="divide-y bg-background">
            {requests.map(r => {
              const days = askedDays(r.supplier_options)
              return (
                <OpenRow key={r.id} icon={Hourglass} tone="due" title={orderName(r)} testid="order-request" id={r.id} onOpen={() => onOpen(r.id)} action={canApprove ? 'Check it' : 'Look'}
                  chip={<><Chip tone="due">{canApprove ? 'To approve' : 'Waiting for approval'}</Chip>{r.split_from && <Chip>Split</Chip>}</>}>
                  <Sub>{count(r.line_count, 'item')}{days.length ? ' for ' + days.map(fmtDate).join(' and ') : ''}, asked for by {r.requested_by || 'someone'} on {when(r.requested_at)}</Sub>
                </OpenRow>
              )
            })}
            {unsent.length > 0 && (
              <OpenRow icon={failed ? AlertTriangle : Send} tone={failed ? 'late' : 'due'} title={count(unsent.length, 'order') + ' not sent yet'} testid="order-unsent" onOpen={onDeliveries} action={meta.can_order || canApprove ? 'Send' : 'Look'}>
                <Sub>{unsentWords(unsent)}</Sub>
              </OpenRow>
            )}
            {open.map(d => {
              const l = lists.find(x => x.id === d.list_id)
              return (
                <OpenRow key={d.id} icon={PencilLine} title={orderName(d)} testid="order-draft" id={d.id} onOpen={() => onOpen(d.id)} action={canOrder ? 'Carry on' : 'Look'}
                  chip={<Chip tone={d.return_note ? 'late' : 'plain'}>{d.return_note ? 'Sent back' : 'Not finished'}</Chip>}>
                  <Sub>{d.return_note ? <span className="text-foreground">&ldquo;{d.return_note}&rdquo; </span> : null}{count(d.line_count, 'item')} so far</Sub>
                  {l && <NextDeliveries list={l} />}
                </OpenRow>
              )
            })}
          </div>
        </Section>
      )}
      {/* A central kitchen that supplies the venue; nothing here when none does (inventory.central-kitchen). */}
      <Suspense fallback={null}><KitchenAsks venueId={venueId} /></Suspense>
      {!lists.length ? (
        <EmptyPage icon={ClipboardList} title="No order lists for this venue yet" testid="order-no-lists"
          text={meta.can_setup ? 'An order list is what your team orders from: the items, and the usual amount of each.' : 'Ask a manager to make one. You can still order other items.'}>
          {meta.can_setup && <Link to="/purchasing/lists" className={btnCls('main')}>Make an order list</Link>}
          {canOrder && !openFor(null) && <Btn onClick={() => start.mutate(null)} busy={start.isPending} data-testid="order-other">Order other items</Btn>}
        </EmptyPage>
      ) : (toStart.length > 0 || !openFor(null)) && (
        <Section title="Start an order" bodyClass="p-0" testid="order-lists">
          <div className="divide-y bg-background">
            {toStart.map(l => (
              <OpenRow key={l.id} title={l.name} testid="order-list" id={l.id} disabled={!canOrder || start.isPending} busy={start.isPending && start.variables === l.id}
                onOpen={() => start.mutate(l.id)} action={canOrder ? 'Start' : ''}>
                <Sub>{count(l.item_count, 'item')}</Sub>
                <NextDeliveries list={l} />
              </OpenRow>
            ))}
            {!openFor(null) && (
              <OpenRow icon={Plus} title="Order other items" testid="order-other" disabled={!canOrder || start.isPending} busy={start.isPending && start.variables === null}
                onOpen={() => start.mutate(null)} action={canOrder ? 'Start' : ''}>
                <Sub>Anything you buy that isn&apos;t on a list. Find it by its name or code.</Sub>
              </OpenRow>
            )}
          </div>
        </Section>
      )}
      {!canOrder && <p className="text-sm text-muted-foreground">You can look at orders but not fill them in.</p>}
      {canOrder && !canApprove && (
        <p className="text-sm text-muted-foreground" data-testid="order-who-approves">
          {meta.place_up_to != null
            ? `You can order up to ${money(meta.place_up_to)} before VAT yourself. Bigger orders go to a manager for approval.`
            : 'Your orders go to a manager for approval before they reach suppliers.'}
        </p>
      )}
    </div>
  )
}
