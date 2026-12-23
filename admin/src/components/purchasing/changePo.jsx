// src/components/purchasing/changePo.jsx
//
// Changing an order that has not gone yet: the supplier's other products, and part of
// it on another day.

import { useEffect, useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { Loader2, Plus, Search, Check, Scissors } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Modal, inputCls, ErrorNote } from '@/components/staff/shared'
import { QtyStepper, DeliveryDayPicker, StorageBadge, btn, money, fmtDate, IS_TOUCH, CodeTag } from '@/components/purchasing/shared'
import { fmtNum, poNumberLabel, addDays, splitProblem, deliveryDayProblem, nowAt, outOfStock } from '@shared/procurement.js'
import { StockBadge, StockNote } from '@/components/purchasing/stock'
import { DayCheck, agreedBody, dayBlocked } from './orderReview'

/**
 * The supplier's products to add to a purchase order waiting in To send:
 * one row per product (an item can come in more than one pack). Tapping
 * adds it to the order being changed, tapping again takes it out; products
 * already on the order are shown but can't be added again (change their
 * quantity on the order).
 */
export function AddPoItemsModal({ po, added, onToggle, onClose }) {
  const api = useApi()
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 250); return () => clearTimeout(t) }, [search])
  const { data = [], isFetching, error } = useQuery({
    queryKey: ['purchasing-catalog', po.venue_id, po.supplier_id, debounced],
    queryFn: () => api.get(`/purchasing/venues/${po.venue_id}/catalog?supplier_id=${po.supplier_id}&search=${encodeURIComponent(debounced)}`),
  })
  const prices = !!po.show_prices
  const onOrder = new Set(po.lines.filter(l => !l.added_on_receipt).map(l => l.quote_id))
  const picked = new Set(added.map(x => x.quote.id))
  const rows = data.flatMap(i => i.quotes.filter(q => q.supplier_id === po.supplier_id).map(q => ({ item: i, quote: q })))
  return (
    <Modal title={`Add from ${po.supplier_name}`} onClose={onClose}
      footer={<button type="button" className={btn.primary} onClick={onClose} data-testid="po-add-done">
        <Check className="w-4 h-4" />Done{added.length ? ` (${added.length} to add)` : ''}
      </button>}>
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input className={cn(inputCls, 'pl-9')} value={search} onChange={e => setSearch(e.target.value)}
          placeholder={`Search ${po.supplier_name}'s products`} aria-label="Search products" autoFocus={!IS_TOUCH} />
      </div>
      <p className="text-xs text-muted-foreground">Tap a product to add it, then set how many on the order.</p>
      <ErrorNote error={error} />
      {isFetching && <Loader2 className="w-4 h-4 animate-spin" />}
      <div className="rounded-xl border divide-y">
        {rows.map(({ item, quote }) => {
          const already = onOrder.has(quote.id)
          const on = picked.has(quote.id)
          return (
            <button key={quote.id} type="button" disabled={already} aria-pressed={on} onClick={() => onToggle(item, quote)}
              data-testid="po-product"
              className={cn('w-full text-left px-3 py-2 min-h-[56px] flex items-center gap-3 touch-manipulation disabled:opacity-60',
                on ? 'bg-primary/5' : !already && 'hover:bg-muted/40')}>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium">{item.name} <StorageBadge storage={item.storage} /></span>
                {quote.product_name && <span className="block text-xs">{quote.product_name}</span>}
                <span className="block text-xs text-muted-foreground">
                  <CodeTag code={quote.supplier_code} className="mr-1.5" />
                  {[quote.pack_label, prices && quote.price != null && money(quote.price)].filter(Boolean).join(' · ')}
                </span>
                <StockBadge quote={quote} date={po.delivery_date} className="mt-1" />
              </span>
              {already
                ? <span className="text-xs text-muted-foreground shrink-0">On the order</span>
                : on
                  ? <span className="text-xs font-medium text-primary shrink-0 inline-flex items-center gap-1"><Check className="w-4 h-4" />Added</span>
                  : <Plus className="w-4 h-4 text-muted-foreground shrink-0" />}
            </button>
          )
        })}
        {!isFetching && !rows.length && (
          <p className="p-3 text-sm text-muted-foreground">
            {debounced ? 'Nothing found.' : `${po.supplier_name} has no products with a price yet. Add them on the Inventory page.`}
          </p>
        )}
      </div>
      {data.length >= 40 && <p className="text-xs text-muted-foreground">Showing the first 40. Search to find more.</p>}
    </Modal>
  )
}

/** Splitting a purchase order: how much of each line moves, and to which day. */
export function SplitPoModal({ po, onClose, onSplit }) {
  const api = useApi()
  const [move, setMove] = useState({})
  const [day, setDay] = useState(() => po.delivery_choices.find(d => d > po.delivery_date) || addDays(po.delivery_date, 1))
  const [agreed, setAgreed] = useState(null)
  const now = nowAt(po.timezone)
  const moved = l => Number(move[l.id]) || 0
  const any = po.lines.some(l => moved(l) > 0)
  const everything = po.lines.every(l => moved(l) >= l.qty)
  const sameDay = day === po.delivery_date
  // Both parts of a line must stay orderable (the supplier's minimum and steps).
  const splitIssue = l => splitProblem(l.qty, moved(l), l)
  const badSplit = po.lines.some(splitIssue)
  const settings = { ...po, name: po.supplier_name }
  const badDay = dayBlocked(settings, day, now, agreed)
  const split = useMutation({
    mutationFn: () => api.post(`/purchasing/pos/${po.id}/split`, {
      lines: po.lines.filter(l => moved(l) > 0).map(l => ({ id: l.id, qty: moved(l) })),
      delivery_date: day,
      ...agreedBody(agreed, deliveryDayProblem(po, day, now)),
    }),
    onSuccess: onSplit,
  })
  const sent = po.status === 'sent'
  const how = sent
    ? (po.send_method === 'email' && po.supplier_email
      ? `${po.supplier_name} already has this order. Both are emailed to ${po.supplier_email} straight away, this one marked as amended.`
      : `${po.supplier_name} already has this order. Both go back to To send: send them again, this one as amended.`)
    : 'Both wait in To send.'
  return (
    <Modal title={`Split ${poNumberLabel(po.number)}`} onClose={onClose}
      footer={<>
        <button type="button" className={btn.primary} disabled={split.isPending || !any || everything || sameDay || badSplit || badDay}
          onClick={() => split.mutate()} data-testid="split-po-go">
          {split.isPending && <Loader2 className="w-4 h-4 animate-spin" />}<Scissors className="w-4 h-4" />Split into two orders
        </button>
        <button type="button" className={btn.outline} onClick={onClose}>Back</button>
      </>}>
      <p className="text-sm text-muted-foreground">
        Pick what moves to a second order from {po.supplier_name} for another day. It keeps this order's prices{po.delivery_charge > 0 ? ' and delivery charge' : ''}.
      </p>
      <div className="rounded-xl border divide-y">
        {po.lines.map(l => (
          <div key={l.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="flex-1 min-w-[140px] text-sm">
              {l.item_name} <CodeTag code={l.supplier_code} /> <span className="text-muted-foreground">({fmtNum(l.qty)} × {l.pack_label})</span>
              {splitIssue(l) && <span className="block text-xs text-red-700" data-testid="split-qty-problem">{splitIssue(l)}</span>}
              {outOfStock(l, po.delivery_date) && <span className="block mt-0.5"><StockBadge quote={l} date={po.delivery_date} /></span>}
            </span>
            <span className="text-xs text-muted-foreground">Move</span>
            <QtyStepper value={moved(l)} label={l.item_name} step={l.order_multiple || 1} max={l.qty}
              onChange={v => setMove(m => ({ ...m, [l.id]: Math.min(v, l.qty) }))} />
            <button type="button" className={btn.ghost} onClick={() => setMove(m => ({ ...m, [l.id]: moved(l) >= l.qty ? 0 : l.qty }))}>
              {moved(l) >= l.qty ? 'None' : 'All'}
            </button>
          </div>
        ))}
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium">Second order's delivery <span className="font-normal text-muted-foreground">(this one: {fmtDate(po.delivery_date)})</span></p>
        <DeliveryDayPicker value={day} min={po.today} choices={po.delivery_choices || []} exclude={po.delivery_date}
          onChange={d => { setDay(d); setAgreed(null) }} label="Second delivery date" />
        {sameDay
          ? <p className="text-xs text-amber-800">Pick another day than this order's.</p>
          : <DayCheck supplier={settings} date={day} now={now} agreed={agreed} onAgree={setAgreed} />}
        {!sameDay && (
          <StockNote date={day} supplierName={po.supplier_name} hint={false} testId="split-stock"
            lines={po.lines.filter(l => moved(l) > 0).map(l => ({ key: l.id, name: l.item_name, quote: l }))} />
        )}
      </div>
      {everything && <p className="text-sm text-amber-800">That moves the whole order: change its delivery day instead.</p>}
      <p className="text-sm text-muted-foreground">{how}</p>
      <ErrorNote error={split.error} />
    </Modal>
  )
}
