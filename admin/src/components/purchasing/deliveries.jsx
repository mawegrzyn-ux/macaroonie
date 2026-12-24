// src/components/purchasing/deliveries.jsx
//
// The Deliveries tab: what is due today and what is late, to book in; the orders
// still to send; what is on its way; and, behind one tap, the past. A search finds an
// order in any state. A delivery started here and not saved (receiveKeep.js) comes
// first, to carry on. Book in without an order (Settings say who may) starts from the
// supplier; while it is being filled in the tab is that form (?new=<supplier>).

import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ChevronDown, ChevronRight, PackageCheck, PackagePlus, Truck } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useVenues } from '@/components/staff/shared'
import { Btn, Chip, ConfirmDelete, EmptyPage, ErrorNote, Note, Section } from '@/components/kit'
import { LoadFailed, PoStatusBadge, money, useOpenOrders } from '@/components/purchasing/shared'
import { nowAt } from '@shared/procurement.js'
import { ToPrice } from './invoiceCheck'
import { NoOrderSupplierModal, PurchasingSettingsButton, noOrderPo } from './noOrder'
import { EMAIL_MOVING } from './orderEmail'
import { OrdersHead } from './head'
import { ReceiveForm, NoOrderBadge } from './receive'
import { FindBox, Spinner } from './deliveryParts'
import { cardWords, deliveriesSays, deliveryGroups, nearTime, poLateness, when } from './deliveryWords'
import { beforeAgain, dropKept, keptNew, readKept } from './receiveKeep'

export { when }

/**
 * One order in a list: whose, its state, and what needs doing. `action`: a button beside it; `said`: the list's
 * title says its state, so the row doesn't.
 */
export function PoCard({ po, prices, onOpen, action, said = false }) {
  const now = nowAt(po.venue_timezone || po.timezone)
  const late = poLateness(po, now)
  return (
    <div className={cn('flex items-center hover:bg-muted office:hover:bg-accent', !said && 'rounded-xl border bg-background')} data-testid="po-card" data-late={late || undefined}>
      {/* kit-ok: the whole row is one tap target */}
      <button type="button" onClick={onOpen} data-testid="po-card-open" className="flex-1 min-w-0 text-left pl-4 pr-3 py-3 min-h-[64px] flex items-center gap-3 touch-manipulation">
        <span className="flex-1 min-w-0">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-base font-semibold break-words">{po.supplier_name}</span>
            {!said && <PoStatusBadge status={po.status} />}
            {late === 'send' && <Chip tone="late">Past their cut-off</Chip>}
            {late === 'book_in' && !said && <Chip tone="late">Not booked in</Chip>}
            {po.amended_at && po.status === 'to_send' && <Chip tone="due">Changed</Chip>}
            {po.split_from && <Chip>Split</Chip>}
            {po.no_order && <NoOrderBadge />}
            {EMAIL_MOVING.includes(po.email_status) && <Chip tone="info" testid="po-card-emailing">Emailing</Chip>}
            {po.email_status === 'late' && <Chip tone="due">Email not gone yet</Chip>}
            {['failed', 'unsure'].includes(po.email_status) && po.send_error && (
              <Chip tone="late"><AlertTriangle className="w-3.5 h-3.5 mr-1" />{po.email_status === 'failed' ? 'Not emailed' : 'Check the email went'}</Chip>
            )}
          </span>
          <span className="block text-sm text-muted-foreground">{cardWords(po, now, prices ? money : null)}</span>
          {po.supplier_ref && <span className="block text-[13px] text-muted-foreground break-words" data-testid="po-card-ref">Their reference {po.supplier_ref}</span>}
        </span>
        {!action && <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
      </button>
      {action && <div className="pr-3 sm:pr-4 shrink-0">{action}</div>}
    </div>
  )
}

/** Orders of one kind. mixed: their states differ, so each row says its own. */
function Orders({ title, hint, pos, total = pos.length, prices, onOpen, action, mixed = false, testid }) {
  if (!pos.length) return null
  return (
    <Section title={title + ' (' + total + ')'} hint={hint} bodyClass={mixed ? 'p-3 space-y-2' : 'p-0'} testid={testid}>
      <div className={mixed ? 'space-y-2' : 'divide-y'}>
        {pos.map(p => <PoCard key={p.id} po={p} prices={prices} said={!mixed} onOpen={() => onOpen(p.id)} action={action?.(p)} />)}
      </div>
    </Section>
  )
}

const PAST_AT_ONCE = 20

export function Deliveries({ venueId, meta, metaError, onOpen, onOrder, phone = false }) {
  const api = useApi()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const newFor = params.get('new')
  const { data: venues = [] } = useVenues()
  const zone = venues.find(v => v.id === venueId)?.timezone
  const [past, setPast] = useState(false)
  const [shown, setShown] = useState(PAST_AT_ONCE)
  const [picking, setPicking] = useState(false)
  const [supplier, setSupplier] = useState(null)
  const [kept, setKept] = useState(() => keptNew(venueId))
  // One of them was sent and no answer came: whether it is booked in after all is looked up, not left to be typed again.
  const [arrived, setArrived] = useState(null)   // { id, name, later: something was changed after it was sent }
  useEffect(() => {
    if (newFor) return undefined
    let here = true
    for (const k of keptNew(venueId).filter(x => x.sent)) {
      beforeAgain(api, { venue_id: venueId, supplier_id: k.supplier.id }, k.sent).then(made => {
        if (!made) return
        dropKept(k.key)
        qc.invalidateQueries({ queryKey: ['purchase-orders'] })
        if (here) { setKept(keptNew(venueId)); setArrived({ id: made.id, name: k.supplier.name, later: k.later }) }
      }, () => { /* no connection: it stays, and Carry on looks again */ })
    }
    return () => { here = false }
  }, [venueId, newFor]) // eslint-disable-line react-hooks/exhaustive-deps
  // Find an order by the supplier's reference, our number or a product code, whatever its state.
  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])
  const { data: pos, isLoading, error } = useOpenOrders(venueId)
  const gone = useQuery({
    queryKey: ['purchase-orders', venueId, true],
    queryFn: () => api.get(`/purchasing/pos?venue_id=${venueId}&status=received,cancelled&limit=200`), enabled: past && !q,
  })
  const found = useQuery({
    queryKey: ['purchase-orders', venueId, 'search', q],
    queryFn: () => api.get(`/purchasing/pos?venue_id=${venueId}&q=${encodeURIComponent(q)}&limit=50`), enabled: !!q,
  })
  // A delivery with no order, opened by its address (the page loaded again): whose it is.
  const known = supplier?.id === newFor ? supplier : kept.find(k => k.supplier.id === newFor)?.supplier
  const suppliers = useQuery({
    queryKey: ['purchasing-venue-suppliers', venueId, 'all'],
    queryFn: () => api.get(`/purchasing/venues/${venueId}/suppliers?all=1`), enabled: !!newFor && !known,
  })
  const from = known || suppliers.data?.find(s => s.id === newFor)
  // The venue's own day, not the browser's; for the form the day it was when it was opened, past midnight too.
  const now = nowAt(zone)
  const showPrices = !!meta?.show_prices
  const newPo = useMemo(() => (from && venues.length ? noOrderPo({ venueId, supplier: { id: from.id, name: from.name }, showPrices, today: nowAt(zone).date, zone }) : null),
    [from?.id, from?.name, venueId, showPrices, zone, venues.length > 0])
  const start = s => { setSupplier({ id: s.id, name: s.name }); setPicking(false); setParams({ tab: 'deliveries', new: s.id }) }
  const stop = () => { setKept(keptNew(venueId)); setParams({ tab: 'deliveries' }, { replace: true }) }

  if (newFor) {
    if (!newPo) {
      return (
        <>
          <OrdersHead title="Book in a delivery"><Btn onClick={stop}>All orders</Btn></OrdersHead>
          {suppliers.error || suppliers.isSuccess ? <ErrorNote error={suppliers.error || new Error('That supplier isn\'t in use any more. Go back and pick another.')} /> : <Spinner />}
        </>
      )
    }
    return (
      <ReceiveForm key={newPo.supplier_id} po={newPo} meta={meta} phone={phone} onClose={stop} onSaved={saved => {
        qc.setQueryData(['purchase-order', saved.id], saved)
        qc.invalidateQueries({ queryKey: ['purchase-orders'] })
        qc.invalidateQueries({ queryKey: ['fs-deliveries'] })
        setParams({ po: saved.id }, { replace: true })
      }} />
    )
  }

  const may = !!meta?.can_order || !!meta?.can_approve
  const groups = pos ? deliveryGroups(pos, now) : null
  const waiting = groups ? groups.today.length + groups.late.length : 0
  const book = po => may && (
    <Btn kind={waiting === 1 ? 'main' : 'next'} className="px-3 sm:px-4" onClick={() => onOpen(po.id, { book: '1' })} data-testid="po-card-book">
      <PackageCheck className="w-4 h-4" />{readKept(po.id) ? 'Carry on' : 'Book it in'}
    </Btn>
  )
  const noOrder = meta?.can_receive_without_order && (
    <Btn onClick={() => setPicking(true)} data-testid="no-order-start" className={cn(phone && 'w-full')}><PackagePlus className="w-4 h-4" />Book in without an order</Btn>
  )
  const lists = { prices: showPrices, onOpen }
  return (
    <div className="space-y-4" data-testid="deliveries-tab">
      <OrdersHead says={deliveriesSays(groups, now)}>
        {!phone && <><PurchasingSettingsButton meta={meta} />{noOrder}</>}
      </OrdersHead>
      {!meta && metaError && <LoadFailed error={metaError} />}
      {picking && <NoOrderSupplierModal venueId={venueId} onClose={() => setPicking(false)} onPick={start} />}
      {arrived && (
        <Note tone={arrived.later ? 'due' : 'done'} className="flex flex-wrap items-center gap-2" testid="no-order-arrived">
          <span className="flex-1 min-w-[14rem]">The delivery from {arrived.name} got there after all: it is booked in.{arrived.later && ' What you changed after you sent it isn\'t saved: open it and correct it.'}</span>
          <Btn className="text-foreground" onClick={() => onOpen(arrived.id)}>Open it</Btn>
        </Note>
      )}
      {kept.length > 0 && meta?.can_receive_without_order && (
        <Section title="Not saved yet" hint="Started on this device, and still here." bodyClass="p-0" testid="no-order-kept">
          <div className="divide-y">
            {kept.map(k => (
              <div key={k.key} className="px-4 py-3 flex flex-wrap items-center gap-2">
                <span className="flex-1 min-w-[12rem]">
                  <span className="block text-base font-semibold">{k.supplier.name}</span>
                  <span className="block text-sm text-muted-foreground">A delivery with no order, last typed in {nearTime(k.at, now, zone)}</span>
                  {k.sent && <span className="block text-sm text-amber-800">It was sent, and no answer came. Carry on: it is never booked in twice.</span>}
                </span>
                <Btn kind="next" onClick={() => start(k.supplier)} data-testid="no-order-carry-on">Carry on</Btn>
                <ConfirmDelete text="Throw away" label="Throw away" confirmLabel="Yes, throw it away" message={k.sent ? 'It may be booked in already: look under Past orders first.' : undefined} onConfirm={() => { dropKept(k.key); setKept(keptNew(venueId)) }} />
              </div>
            ))}
          </div>
        </Section>
      )}
      <div className="max-w-md">
        <FindBox value={search} onChange={setSearch} testid="po-search" placeholder="Find an order" label="Find an order by its number, their reference or a product code" />
        {search.trim() !== '' && <p className="text-[13px] text-muted-foreground mt-1">By its number, the supplier&apos;s reference or a whole product code.</p>}
      </div>
      <ErrorNote error={q ? found.error : error} />
      {q ? (
        found.isLoading ? <Spinner /> : found.data && (found.data.length
          ? <Orders title="Found" pos={found.data} mixed {...lists} />
          : <p className="text-sm">No order has the number, reference or product code &quot;{q}&quot;.</p>)
      ) : (
        <>
          {isLoading && <Spinner />}
          {pos && !pos.length && (
            <EmptyPage icon={Truck} title="Nothing to book in" text="Orders you send show here, ready to book in when they arrive.">
              {onOrder && <Btn kind="main" onClick={onOrder}>Start an order</Btn>}
            </EmptyPage>
          )}
          {groups && (
            <>
              <Orders title="Due today" pos={groups.today} action={book} testid="pos-today" {...lists} />
              <Orders title="Late" hint="Their day has gone and nobody booked them in. Did they come?" pos={groups.late} action={book} testid="pos-late" {...lists} />
            </>
          )}
          {phone && noOrder}
          {groups && (
            <>
              <Orders title="To send" hint="The supplier doesn't have these yet." pos={groups.toSend} testid="pos-to-send" {...lists} />
              <Orders title="On their way" pos={groups.coming} testid="pos-coming" {...lists} />
              {may && showPrices && <ToPrice venueId={venueId} onOpen={onOpen} />}
              <div className="space-y-3">
                <Btn kind="quiet" className="-ml-3" aria-expanded={past} onClick={() => setPast(!past)} data-testid="pos-past">
                  Past orders<ChevronDown className={cn('w-4 h-4 transition-transform', past && 'rotate-180')} />
                </Btn>
                {past && (gone.isLoading ? <Spinner /> : (
                  <>
                    <ErrorNote error={gone.error} />
                    {gone.data && !gone.data.length && <p className="text-sm text-muted-foreground">Nothing has been booked in or cancelled yet.</p>}
                    <Orders title="Booked in and cancelled" pos={(gone.data || []).slice(0, shown)} total={gone.data?.length} mixed {...lists} />
                    {gone.data?.length > shown && <Btn onClick={() => setShown(n => n + PAST_AT_ONCE)}>Show {Math.min(PAST_AT_ONCE, gone.data.length - shown)} more</Btn>}
                  </>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
