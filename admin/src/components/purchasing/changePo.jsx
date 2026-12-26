// src/components/purchasing/changePo.jsx
//
// Changing an order that has not arrived yet: the supplier's other products to add
// while it waits to be sent, and part of it on another day.

import { useEffect, useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { Check, Plus, Scissors } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, ErrorNote, Modal, Note } from '@/components/kit'
import { QtyStepper, DeliveryDayPicker, StorageBadge, money, fmtDate, IS_TOUCH, CodeTag } from '@/components/purchasing/shared'
import { fmtNum, addDays, splitProblem, deliveryDayProblem, nowAt, outOfStock } from '@shared/procurement.js'
import { StockBadge, StockNote } from '@/components/purchasing/stock'
import { DayCheck, agreedBody, dayBlocked } from './orderReview'
import { ChangedMeanwhile, FindBox, RowBtn, Rows, Spinner, changedMeanwhile } from './deliveryParts'
import { NearNote, useNearCodes } from './nearCodes'
import { count, orderNoIn, packWords } from './deliveryWords'

/**
 * The supplier's products to add to an order not sent yet: one row for each
 * product (an item can come in more than one pack). Tapping adds it to the
 * order being changed, tapping again takes it out; products already on the
 * order are shown but can't be added again (change their quantity on the
 * order). Nothing is saved here: the order's own Save changes does that.
 */
export function AddPoItemsModal({ po, added, onToggle, onClose }) {
  const api = useApi()
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 250); return () => clearTimeout(t) }, [search])
  const found = useQuery({
    queryKey: ['purchasing-catalog', po.venue_id, po.supplier_id, debounced],
    queryFn: () => api.get(`/purchasing/venues/${po.venue_id}/catalog?supplier_id=${po.supplier_id}&search=${encodeURIComponent(debounced)}`),
  })
  const { data = [], isFetching, isLoading, error } = found
  const near = useNearCodes(po.venue_id, po.supplier_id, debounced, found)
  const prices = !!po.show_prices
  const onOrder = new Set(po.lines.filter(l => !l.added_on_receipt).map(l => l.quote_id))
  const picked = new Set(added.map(x => x.quote.id))
  const rows = (near.length ? near : data).flatMap(i => i.quotes.filter(q => (near.length ? q.id === i.near_quote_id : q.supplier_id === po.supplier_id)).map(q => ({ item: i, quote: q })))
  return (
    <Modal title={`Add from ${po.supplier_name}`} onClose={onClose} dirty={false}
      footer={<Btn kind="main" onClick={onClose} data-testid="po-add-done"><Check className="w-4 h-4" />{added.length ? `Done, ${added.length} to add` : 'Done'}</Btn>}>
      <FindBox value={search} onChange={setSearch} placeholder={`Find one of ${po.supplier_name}'s products`} label="Find a product by its name or code" autoFocus={!IS_TOUCH} />
      <p className="text-sm">Tap what to add, then say how many on the order.</p>
      <ErrorNote error={error} />
      {near.length > 0 && <NearNote typed={debounced} />}
      {isLoading ? <Spinner /> : rows.length > 0 && (
        <Rows>
          {rows.map(({ item, quote }) => {
            const already = onOrder.has(quote.id)
            const on = picked.has(quote.id)
            return (
              <RowBtn key={quote.id} disabled={already} on={already ? undefined : on} onClick={() => onToggle(item, quote)} data-testid="po-product"
                title={<>{item.name} <StorageBadge storage={item.storage} /></>}
                end={already ? <span className="text-[13px] text-muted-foreground shrink-0">On the order</span> : on ? undefined : <Plus className="w-5 h-5 text-muted-foreground shrink-0" />}>
                {quote.product_name && <span className="block text-[13px]">{quote.product_name}</span>}
                <span className="block text-[13px] text-muted-foreground">
                  <CodeTag code={quote.supplier_code} className="mr-1.5" />
                  {[packWords(quote.pack_label), prices && quote.price != null && money(quote.price)].filter(Boolean).join(', ')}
                </span>
                <StockBadge quote={quote} date={po.delivery_date} className="mt-1" />
              </RowBtn>
            )
          })}
        </Rows>
      )}
      {!isFetching && !error && !rows.length && (
        <p className="text-sm">
          {debounced ? 'Nothing found.' : `${po.supplier_name} has no products with a price yet. Add them on the Items and prices page.`}
        </p>
      )}
      {data.length >= 40 && <p className="text-[13px] text-muted-foreground">These are the first 40. Search to find more.</p>}
    </Modal>
  )
}

/**
 * Part of an order on another day: how much of each item moves, and to which day. po: the order as it was when
 * this opened, kept, so `of` is what the person saw (ChangedMeanwhile). onChanged: read the order again.
 */
export function SplitPoModal({ po: live, onClose, onSplit, onChanged }) {
  const api = useApi()
  const [po] = useState(live)
  const [move, setMove] = useState({})
  const [day, setDay] = useState(() => po.delivery_choices.find(d => d > po.delivery_date) || addDays(po.delivery_date, 1))
  const [agreed, setAgreed] = useState(null)
  const now = nowAt(po.timezone)
  const moved = l => Number(move[l.id]) || 0
  const setMoved = (l, qty) => setMove(m => ({ ...m, [l.id]: qty }))
  const moving = po.lines.filter(l => moved(l) > 0)
  const any = moving.length > 0
  const everything = po.lines.every(l => moved(l) >= l.qty)
  const sameDay = day === po.delivery_date
  // Both parts of a line must stay orderable (the supplier's minimum and steps).
  const splitIssue = l => splitProblem(l.qty, moved(l), l)
  const badSplit = po.lines.some(splitIssue)
  const settings = { ...po, name: po.supplier_name }
  const badDay = dayBlocked(settings, day, now, agreed)
  const split = useMutation({
    mutationFn: () => api.post(`/purchasing/pos/${po.id}/split`, {
      lines: moving.map(l => ({ id: l.id, qty: moved(l), of: l.qty })),
      delivery_date: day,
      ...agreedBody(agreed, deliveryDayProblem(po, day, now)),
    }),
    onSuccess: onSplit,
    onError: onChanged,
  })
  const sent = po.status === 'sent'
  const how = sent
    ? (po.send_method === 'email' && po.supplier_email
      ? `${po.supplier_name} already has this order. Both parts are emailed to ${po.supplier_email} straight away, this one marked as changed.`
      : `${po.supplier_name} already has this order. Both parts go back under To send: send them again, this one marked as changed.`)
    : 'Both parts wait under To send.'
  const title = `Split ${orderNoIn(po.number)} for another day`
  if (changedMeanwhile(split.error)) return <ChangedMeanwhile title={title} error={split.error} onClose={onClose} />
  return (
    <Modal title={title} onClose={onClose} dirty={any && !split.isPending}
      footer={<>
        <Btn kind="main" busy={split.isPending} disabled={!any || everything || sameDay || badSplit || badDay} onClick={() => split.mutate()} data-testid="split-po-go">
          <Scissors className="w-4 h-4" />Split into two orders
        </Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {split.error && <div className="basis-full"><ErrorNote error={split.error} /></div>}
      </>}>
      <p className="text-sm">
        How much of each item comes later? It goes on a second order from {po.supplier_name}, at the same prices{po.delivery_charge > 0 ? ' and with the same delivery charge' : ''}.
      </p>
      <Rows>
        {po.lines.map(l => (
          <div key={l.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <span className="flex-1 min-w-[150px] text-sm">
              <span className="font-semibold">{l.item_name}</span> <CodeTag code={l.supplier_code} />
              <span className="block text-[13px] text-muted-foreground">{fmtNum(l.qty)} ordered, {packWords(l.pack_label)}</span>
              {splitIssue(l) && <span className="block text-[13px] text-red-700" data-testid="split-qty-problem">{splitIssue(l)}</span>}
              {outOfStock(l, po.delivery_date) && <span className="block mt-0.5"><StockBadge quote={l} date={po.delivery_date} /></span>}
            </span>
            <span className="flex items-center gap-1">
              <QtyStepper value={moved(l)} label={l.item_name + ' that comes later'} step={l.order_multiple || 1} max={l.qty}
                onChange={v => setMoved(l, Math.min(v, l.qty))} />
              <Btn kind="quiet" onClick={() => setMoved(l, moved(l) >= l.qty ? 0 : l.qty)}>{moved(l) >= l.qty ? 'None' : 'All'}</Btn>
            </span>
          </div>
        ))}
      </Rows>
      <div className="space-y-2">
        <p className="text-sm font-semibold">When does the second one come?</p>
        <p className="text-[13px] text-muted-foreground">This one stays on {fmtDate(po.delivery_date)}.</p>
        <DeliveryDayPicker value={day} min={po.today} choices={po.delivery_choices || []} exclude={po.delivery_date}
          onChange={d => { setDay(d); setAgreed(null) }} label="Second delivery date" />
        {sameDay
          ? <p className="text-[13px] text-amber-800">Pick another day than this order&apos;s.</p>
          : <DayCheck supplier={settings} date={day} now={now} agreed={agreed} onAgree={setAgreed} />}
        {!sameDay && (
          <StockNote date={day} supplierName={po.supplier_name} hint={false} testId="split-stock"
            lines={moving.map(l => ({ key: l.id, name: l.item_name, quote: l }))} />
        )}
      </div>
      {everything && <Note>That moves the whole order. Change its delivery day instead.</Note>}
      <p className="text-sm" data-testid="split-how">{any && !everything ? count(moving.length, 'item') + (moving.length === 1 ? ' moves. ' : ' move. ') : ''}{how}</p>
    </Modal>
  )
}
