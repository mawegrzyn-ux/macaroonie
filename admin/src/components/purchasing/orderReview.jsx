// src/components/purchasing/orderReview.jsx
//
// Before an order goes: each supplier's delivery day and note, part to another
// supplier or day, sending a request back, and what was placed.

import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, AlertTriangle, ClipboardList, PackageCheck, Scissors, Undo2, Clock, Phone } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Modal, Field, inputCls, ErrorNote, Segmented } from '@/components/staff/shared'
import { QtyStepper, DeliveryDayPicker, Toggle, btn, money, fmtDate, IS_TOUCH, CodeTag } from '@/components/purchasing/shared'
import {
  fmtNum, poNumberLabel, deliveryDateChoices, addDays, similarOrders, splitProblem, deliveryDayProblem, bankHolidayNote,
  orderDay, deadlineText, nowAt, slotText, outOfStock,
} from '@shared/procurement.js'
import { StockBadge, StockNote } from '@/components/purchasing/stock'
import { PoCard } from './deliveries'
import { whileEmailing, EmailState } from './orderEmail'

/**
 * Under a picked delivery day: when to order by for it, or why the
 * supplier can't make it (deliveryDayProblem(), the API's rule). A day they
 * don't deliver, or past its cutoff, can still be placed when the person
 * says it was agreed with the supplier (a switch, then who agreed it
 * there: `agreed` is null or { with }, kept on the order: agreedBody()); a
 * past day never. A bank holiday nothing is known about is only pointed out. In a request (`asking`) it's only a note: the approver decides.
 */
export function DayCheck({ supplier: s, date, now, agreed, onAgree, asking = false }) {
  const problem = deliveryDayProblem(s, date, now, s.name)
  if (!problem) {
    const holiday = bankHolidayNote(s, date, s.name)
    return (
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground" data-testid="day-deadline">For {fmtDate(date)}: {deadlineText(s, date, now)}</p>
        {holiday && <p className="flex items-start gap-1.5 text-sm text-amber-900" data-testid="day-holiday"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{holiday}.</p>}
      </div>
    )
  }
  const past = problem.code === 'past'
  return (
    <div className={cn('rounded-lg border px-3 py-2 text-sm space-y-1', past ? 'bg-red-50 border-red-200 text-red-800' : 'bg-amber-50 border-amber-200 text-amber-900')}
      data-testid="day-problem" data-problem={problem.code}>
      <p className="flex items-start gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />{problem.message}.</p>
      {problem.code !== 'closed' && bankHolidayNote(s, date, s.name) && <p>{bankHolidayNote(s, date, s.name)}.</p>}
      {!past && (asking
        ? <p>The manager agrees it with {s.name}, or picks another day, when placing it.</p>
        : <>
          <Toggle checked={!!agreed} onChange={v => onAgree(v ? { with: '' } : null)} label={`Agreed with ${s.name}`} />
          {agreed && <AgreedWith value={agreed.with} supplierName={s.name} onChange={v => onAgree({ with: v })} />}
        </>)}
    </div>
  )
}

/** Who at the supplier agreed a day they don't normally make (kept on the order with who said so). */
export function AgreedWith({ value, supplierName, onChange }) {
  return (
    <Field label={`Who agreed it at ${supplierName}? (optional)`}>
      <input className={inputCls} value={value} maxLength={200} onChange={e => onChange(e.target.value)} placeholder="e.g. Sam, by phone" data-testid="day-agreed-with" />
    </Field>
  )
}

/** What the API is sent about an agreed day: agreed as DayCheck keeps it, only when the day needs agreeing. */
export const agreedBody = (agreed, problem) => (agreed && problem ? { agreed: true, agreed_with: agreed.with?.trim() || null } : {})

/** Whether a day stops the action: past, or a problem nobody agreed. */
export function dayBlocked(s, date, now, agreed, asking = false) {
  const p = deliveryDayProblem(s, date, now, s.name)
  if (!p) return false
  return p.code === 'past' || (!asking && !agreed)
}

/**
 * Where an order's note for a supplier starts: what the request wrote
 * (empty when it cleared it), else the venue's driver instructions for that
 * supplier (migration 233), the same rule the API uses on placing.
 */
function noteFor(asked, supplier) {
  if (asked && Object.prototype.hasOwnProperty.call(asked, 'notes')) return asked.notes || ''
  return supplier.driver_instructions || ''
}

/**
 * The venue's open purchase order from a supplier for a day, the one the
 * API would add to: not sent yet first, then the lowest number.
 */
function openPoOn(openPos, supplierId, date) {
  const same = (openPos || []).filter(p => p.supplier_id === supplierId && p.delivery_date === date)
  return same.find(p => p.status === 'to_send') || same[0] || null
}

/** The delivery slot and phone the supplier has for this venue, when set. */
function DeliveryDetails({ supplier: s }) {
  const slot = slotText(s)
  if (!slot && !s.delivery_phone) return null
  return (
    <p className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5" data-testid="review-delivery-details">
      {slot && <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" />Delivery slot {slot}</span>}
      {s.delivery_phone && <span className="inline-flex items-center gap-1"><Phone className="w-3.5 h-3.5" />Driver rings {s.delivery_phone}</span>}
    </p>
  )
}

/**
 * The venue already has an order from this supplier for the day picked:
 * add these lines to it while it waits in To send, or place a separate
 * order. Once it has gone to the supplier only a separate order is
 * possible (a second delivery or a call to them). In a request it's only a
 * note: the approver decides.
 */
function OpenPoChoice({ po, supplier: s, asking, value, onChange }) {
  const sent = po.status !== 'to_send'
  return (
    <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-950 space-y-2"
      data-testid="review-open-po" data-status={po.status}>
      <p className="flex items-start gap-1.5">
        <ClipboardList className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>
          {poNumberLabel(po.number)} from {s.name} is already {sent ? 'with them' : 'waiting to be sent'} for {fmtDate(po.delivery_date)}.
          {asking ? ' The manager decides whether to add to it.' : sent ? ' Adding to it would need a call to them.' : ''}
        </span>
      </p>
      {!asking && (sent ? (
        <Toggle checked={value === 'separate'} onChange={v => onChange(v ? 'separate' : undefined)}
          label={`Place a second order with ${s.name} for that day`} />
      ) : (
        <Segmented value={value || null} onChange={onChange}
          options={[{ value: 'add', label: `Add to ${poNumberLabel(po.number)}` }, { value: 'separate', label: 'Separate order' }]} />
      ))}
      {!asking && !(value === 'separate' || (value === 'add' && !sent)) && (
        <p data-testid="review-open-po-ask">
          {sent ? 'Switch this on, or pick another day, to place the order.' : 'Pick one to place the order.'}
        </p>
      )}
    </div>
  )
}

/**
 * Placing the order (mode place) or sending it for approval (mode
 * request): a delivery day and a note per supplier. A request's days and
 * notes are where placing it starts.
 */
export function ReviewModal({ order, groups, prices, mode = 'place', onClose, onPlaced, onRequested }) {
  const api = useApi()
  const qc = useQueryClient()
  // What it does follows the order as read now, both ways. On a shared device the order is
  // read again whenever the person changes (a PIN switch, Lock, the device locking itself):
  // opened to place and the PIN person has no Purchasing approval, it becomes Send for
  // approval (switched); opened to ask and whoever is on the device now may place, Place order.
  // Refused for its value with an open order counted in: it asks from there (overValue).
  const [overValue, setOverValue] = useState(false)
  const request = order.can_place && !overValue ? false : order.can_request || overValue ? true : mode === 'request'
  const switched = request && (mode === 'place' || order.place_up_to != null)
  const asked = order.supplier_options || {}
  // A note never written starts as the venue's driver instructions for the
  // supplier; one a request cleared stays empty (noteFor()).
  const [opts, setOpts] = useState(() => Object.fromEntries(groups.map(g => [g.supplier.id, {
    delivery_date: orderDay({ suggested: order.suggested_for?.[g.supplier.id], asked: asked[g.supplier.id]?.delivery_date, next: g.supplier.next_delivery }, order.today) || order.today,
    notes: noteFor(asked[g.supplier.id], g.supplier),
  }])))
  const [note, setNote] = useState(order.notes || '')
  // Agreed when the request was split for its day: it stands here.
  const [agreed, setAgreed] = useState(() => Object.fromEntries(Object.entries(asked).filter(([, o]) => o?.agreed).map(([sid, o]) => [sid, { with: o.agreed.day_agreed_with || '' }])))
  // An order already open from a supplier for the picked day: add to it, or
  // place a separate one (supplier id -> 'add' | 'separate'), asked again
  // when the day changes.
  const [existing, setExisting] = useState({})
  const now = nowAt(order.timezone)
  const set = (sid, k, v) => setOpts(o => ({ ...o, [sid]: { ...o[sid], [k]: v } }))
  const sById = Object.fromEntries(groups.map(g => [g.supplier.id, g.supplier]))
  const openFor = sid => openPoOn(order.open_pos, sid, opts[sid].delivery_date)
  const suppliers = Object.fromEntries(Object.entries(opts).map(([sid, o]) => [sid, {
    delivery_date: o.delivery_date, notes: o.notes,
    ...(!request ? agreedBody(agreed[sid], deliveryDayProblem(sById[sid], o.delivery_date, now)) : {}),
    ...(!request && openFor(sid) && existing[sid] ? { existing: existing[sid] } : {}),
  }]))
  const blocked = groups.some(g => dayBlocked(g.supplier, opts[g.supplier.id].delivery_date, now, agreed[g.supplier.id], request))
  // Placing waits until every open order on the same day has an answer.
  const unanswered = !request && groups.some(g => {
    const open = openFor(g.supplier.id)
    const pick = existing[g.supplier.id]
    return open && !(pick === 'separate' || (pick === 'add' && open.status === 'to_send'))
  })
  const send = useMutation({
    mutationFn: () => (request
      ? api.post(`/purchasing/orders/${order.id}/request`, { suppliers, note })
      : api.post(`/purchasing/orders/${order.id}/submit`, { suppliers })),
    onSuccess: r => (request ? onRequested(r) : onPlaced(r)),
    // Someone placed or sent an order for the same day meanwhile: the order's
    // open purchase orders are read again so the question shows. Refused (a
    // PIN switch on a shared device to someone who may only ask): the order
    // and what the person may do are read again, so this offers Send for approval.
    onError: e => {
      if (e?.body?.code === 'needs_approval' && order.can_request) setOverValue(true)
      if (['po_exists', 'po_sent', 'needs_approval'].includes(e?.body?.code) || e?.status === 403) {
        qc.invalidateQueries({ queryKey: ['supply-order', order.id] })
      }
      if (e?.status === 403) qc.invalidateQueries({ queryKey: ['purchasing-meta'] })
    },
  })
  // A refusal belongs to what was tried: gone once the form offers the other action.
  const first = useRef(request)
  useEffect(() => { if (request !== first.current) { first.current = request; send.reset() } }, [request]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal title={request ? 'Send for approval' : 'Place order'} onClose={onClose}
      footer={<>
        <button type="button" className={btn.primary} disabled={send.isPending || blocked || unanswered} onClick={() => send.mutate()} data-testid="review-send">
          {send.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
          {request ? 'Send for approval' : `Place ${groups.length} order${groups.length === 1 ? '' : 's'}`}
        </button>
        <button type="button" className={btn.outline} onClick={onClose}>Back</button>
      </>}>
      {switched && (
        <p className="text-sm rounded-lg bg-blue-50 border border-blue-200 text-blue-900 px-3 py-2" data-testid="review-switched">
          {overValue ? 'With what is already ordered from them for that day, this is over the value you can place yourself: it goes to a manager for approval.'
            : order.place_up_to != null ? `This is over the ${money(order.place_up_to)} before VAT you can place yourself: it goes to a manager for approval.`
              : 'You can\'t place orders yourself: this sends it to a manager for approval.'}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        {request
          ? 'A manager checks it, can change it, then places it (or sends it back). Pick the day you\'d like each delivery.'
          : 'One purchase order per supplier. Quantities below a supplier\'s minimum or step are rounded up.'}
      </p>
      {groups.map(g => {
        const s = g.supplier
        const below = prices && s.min_order && g.totals.subtotal < s.min_order
        const wanted = asked[s.id]?.delivery_date
        return (
          <div key={s.id} className="rounded-xl border p-3 space-y-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold flex-1">{s.name}</span>
              <span className="text-sm text-muted-foreground">{g.lines.length} line{g.lines.length === 1 ? '' : 's'}</span>
              {prices && <span className="text-sm font-semibold tabular-nums">{money(g.totals.total)}</span>}
            </div>
            <ul className="text-xs text-muted-foreground space-y-0.5">
              {g.lines.map(l => (
                <li key={l.it.item_id}>
                  {fmtNum(l.qty)} × {l.it.name} <CodeTag code={l.q.supplier_code} /> <span className="opacity-75">({l.q.pack_label})</span>
                </li>
              ))}
            </ul>
            {below && <p className="text-xs text-amber-800 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" />Below their minimum order of {money(s.min_order)}</p>}
            <div className="flex flex-wrap items-start gap-2">
              <span className="text-sm h-12 inline-flex items-center">{request ? 'Wanted' : 'Delivery'}</span>
              <div className="flex-1 min-w-[200px]">
                <DeliveryDayPicker value={opts[s.id].delivery_date} min={order.today} choices={deliveryDateChoices(s)}
                  onChange={d => {
                    set(s.id, 'delivery_date', d)
                    setAgreed(a => ({ ...a, [s.id]: null }))
                    setExisting(x => ({ ...x, [s.id]: undefined }))
                  }} label={`Delivery date for ${s.name}`} />
              </div>
            </div>
            {!request && order.status === 'requested' && wanted && wanted !== opts[s.id].delivery_date && (
              <p className="text-sm text-amber-900" data-testid="review-asked">
                The restaurant asked for {fmtDate(wanted)}.{order.suggested_for?.[s.id] === opts[s.id].delivery_date ? ' This is the day you suggested for.' : ''}
              </p>
            )}
            {order.suggested_for?.[s.id] && order.suggested_for[s.id] !== opts[s.id].delivery_date && (
              <p className="text-sm text-amber-900" data-testid="review-suggested-day">
                Quantities were suggested for {fmtDate(order.suggested_for[s.id])}. Go back and suggest again for {fmtDate(opts[s.id].delivery_date)}, or check them.
              </p>
            )}
            <DayCheck supplier={s} date={opts[s.id].delivery_date} now={now} asking={request}
              agreed={agreed[s.id]} onAgree={v => setAgreed(a => ({ ...a, [s.id]: v }))} />
            <StockNote date={opts[s.id].delivery_date} supplierName={s.name} testId="review-stock"
              lines={g.lines.map(l => ({ key: l.it.item_id, name: l.it.name, quote: l.q }))} />
            <DeliveryDetails supplier={s} />
            {similarOrders(g.lines.map(l => ({ item_id: l.it.item_id, base: l.qty * l.q.pack_base_qty })), order.coming_pos, { supplier_id: s.id, date: opts[s.id].delivery_date }).map(p => (
              <p key={p.id} className="flex items-start gap-1.5 text-sm text-amber-900" data-testid="review-similar">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Already ordered? {poNumberLabel(p.number)} from {p.supplier_name} for {fmtDate(p.delivery_date)} has {p.same} of the same {p.of === 1 ? 'item' : `${p.of} items`} in about the same amounts.</span>
              </p>
            ))}
            {openFor(s.id) && (
              <OpenPoChoice po={openFor(s.id)} supplier={s} asking={request} value={existing[s.id]}
                onChange={v => setExisting(x => ({ ...x, [s.id]: v }))} />
            )}
            {!request && <p className="text-xs text-muted-foreground">{sendHint(s)}</p>}
            <Field label="Note for the supplier (optional)">
              <textarea className={cn(inputCls, 'min-h-[48px]')} rows={2} value={opts[s.id].notes} data-testid="review-note"
                onChange={e => set(s.id, 'notes', e.target.value)} placeholder="e.g. Ring the bell at the back door" />
            </Field>
            {s.driver_instructions && opts[s.id].notes !== s.driver_instructions && (
              <button type="button" className="text-xs underline text-muted-foreground min-h-[48px] touch-manipulation" data-testid="review-note-reset"
                onClick={() => set(s.id, 'notes', s.driver_instructions)}>
                Use the driver instructions again
              </button>
            )}
          </div>
        )
      })}
      {request && (
        <Field label="Note for the manager (optional)">
          <textarea className={cn(inputCls, 'min-h-[72px]')} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Busy weekend coming" />
        </Field>
      )}
      <ErrorNote error={send.error} />
    </Modal>
  )
}

/**
 * Splitting a request waiting for approval: how much of each line moves to
 * a second request, and that request's delivery day per supplier.
 */
export function SplitRequestModal({ order, groups, onClose, onSplit }) {
  const api = useApi()
  const asked = order.supplier_options || {}
  const firstDay = s => asked[s.id]?.delivery_date || s.next_delivery
  const [move, setMove] = useState({})
  const [days, setDays] = useState(() => Object.fromEntries(groups.map(g => {
    const first = firstDay(g.supplier)
    return [g.supplier.id, deliveryDateChoices(g.supplier, 8).find(d => d > first) || addDays(first, 1)]
  })))
  const [agreed, setAgreed] = useState({})
  const now = nowAt(order.timezone)
  const moved = l => Number(move[l.it.item_id]) || 0
  const moving = groups.filter(g => g.lines.some(l => moved(l) > 0))
  const everything = groups.every(g => g.lines.every(l => moved(l) >= l.raw))
  const sameDay = moving.filter(g => days[g.supplier.id] === firstDay(g.supplier))
  // Both parts of a line must stay orderable: a minimum of 20 doesn't split 10 + 10.
  const splitIssue = l => splitProblem(l.raw, moved(l), l.q)
  const badSplit = groups.some(g => g.lines.some(splitIssue))
  const badDay = moving.some(g => dayBlocked(g.supplier, days[g.supplier.id], now, agreed[g.supplier.id]))
  const split = useMutation({
    mutationFn: () => api.post(`/purchasing/orders/${order.id}/split`, {
      lines: groups.flatMap(g => g.lines.filter(l => moved(l) > 0).map(l => ({ item_id: l.it.item_id, qty: moved(l) }))),
      suppliers: Object.fromEntries(moving.map(g => [g.supplier.id, {
        delivery_date: days[g.supplier.id],
        ...agreedBody(agreed[g.supplier.id], deliveryDayProblem(g.supplier, days[g.supplier.id], now)),
      }])),
    }),
    onSuccess: res => onSplit(res, [...new Set(moving.map(g => days[g.supplier.id]))].sort()),
  })
  return (
    <Modal title="Split for another day" onClose={onClose}
      footer={<>
        <button type="button" className={btn.primary} disabled={split.isPending || !moving.length || everything || sameDay.length > 0 || badSplit || badDay}
          onClick={() => split.mutate()} data-testid="split-order-go">
          {split.isPending && <Loader2 className="w-4 h-4 animate-spin" />}<Scissors className="w-4 h-4" />Split into two orders
        </button>
        <button type="button" className={btn.outline} onClick={onClose}>Back</button>
      </>}>
      <p className="text-sm text-muted-foreground">
        Pick what moves to a second order for another day. Both wait for approval and are placed one by one.
      </p>
      {groups.map(g => {
        const s = g.supplier
        const first = firstDay(s)
        const isMoving = moving.includes(g)
        return (
          <div key={s.id} className="rounded-xl border p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold flex-1">{s.name}</span>
              <span className="text-xs text-muted-foreground">This order: {fmtDate(first)}</span>
            </div>
            {g.lines.map(l => (
              <div key={l.it.item_id} className="flex flex-wrap items-center gap-2">
                <span className="flex-1 min-w-[140px] text-sm">
                  {l.it.name} <CodeTag code={l.q.supplier_code} /> <span className="text-muted-foreground">({fmtNum(l.raw)} {(l.q.pack_name || 'pack').toLowerCase()})</span>
                  {splitIssue(l) && <span className="block text-xs text-red-700" data-testid="split-qty-problem">{splitIssue(l)}</span>}
                  {outOfStock(l.q, first) && <span className="block mt-0.5"><StockBadge quote={l.q} date={first} /></span>}
                </span>
                <span className="text-xs text-muted-foreground">Move</span>
                <QtyStepper value={moved(l)} step={l.q.order_multiple || 1} max={l.raw} label={l.it.name}
                  onChange={v => setMove(m => ({ ...m, [l.it.item_id]: Math.min(v, l.raw) }))} />
                <button type="button" className={btn.ghost} onClick={() => setMove(m => ({ ...m, [l.it.item_id]: moved(l) >= l.raw ? 0 : l.raw }))}>
                  {moved(l) >= l.raw ? 'None' : 'All'}
                </button>
              </div>
            ))}
            {isMoving && (
              <div className="border-t pt-2 space-y-1">
                <p className="text-sm font-medium">Second order from {s.name}</p>
                <DeliveryDayPicker value={days[s.id]} min={order.today} choices={deliveryDateChoices(s, 8)} exclude={first}
                  onChange={d => { setDays(x => ({ ...x, [s.id]: d })); setAgreed(a => ({ ...a, [s.id]: null })) }} label={`Second delivery date for ${s.name}`} />
                {days[s.id] === first
                  ? <p className="text-xs text-amber-800">Pick another day than this order's.</p>
                  : <DayCheck supplier={s} date={days[s.id]} now={now} agreed={agreed[s.id]} onAgree={v => setAgreed(a => ({ ...a, [s.id]: v }))} />}
                {days[s.id] !== first && (
                  <StockNote date={days[s.id]} supplierName={s.name} hint={false} testId="split-stock"
                    lines={g.lines.filter(l => moved(l) > 0).map(l => ({ key: l.it.item_id, name: l.it.name, quote: l.q }))} />
                )}
              </div>
            )}
          </div>
        )
      })}
      {everything && <p className="text-sm text-amber-800">That moves the whole order: change the delivery days when you place it instead.</p>}
      <ErrorNote error={split.error} />
    </Modal>
  )
}

export function SendBackModal({ order, onClose, onDone }) {
  const api = useApi()
  const [note, setNote] = useState('')
  const send = useMutation({ mutationFn: () => api.post(`/purchasing/orders/${order.id}/return`, { note }), onSuccess: onDone })
  return (
    <Modal title="Send back" onClose={onClose}
      footer={<>
        <button type="button" className={btn.primary} disabled={send.isPending || !note.trim()} onClick={() => send.mutate()}>
          {send.isPending && <Loader2 className="w-4 h-4 animate-spin" />}<Undo2 className="w-4 h-4" />Send back
        </button>
        <button type="button" className={btn.outline} onClick={onClose}>Cancel</button>
      </>}>
      <p className="text-sm text-muted-foreground">
        It goes back to {order.requested_by || 'the person who asked'} as a draft to change and send again. Nothing reaches the suppliers.
      </p>
      <Field label="Why it's going back">
        <textarea className={cn(inputCls, 'min-h-[88px]')} value={note} onChange={e => setNote(e.target.value)}
          placeholder="e.g. We still have oil: take it off" autoFocus={!IS_TOUCH} />
      </Field>
      <ErrorNote error={send.error} />
    </Modal>
  )
}

function sendHint(s) {
  if (s.send_method === 'email') return s.email ? `Emailed to ${s.email}` : 'No email address: send it yourself'
  if (s.send_method === 'print') return 'You print it'
  if (s.send_method === 'excel') return 'You send the Excel file'
  return 'You send the PDF'
}

/** An order just placed: its card and how its email is going, kept up to date together. */
function PlacedPo({ po, prices, queued, onOpen }) {
  const api = useApi()
  const { data } = useQuery({ queryKey: ['purchase-order', po.id], queryFn: () => api.get(`/purchasing/pos/${po.id}`), refetchInterval: whileEmailing, enabled: queued, staleTime: 0 })
  return (
    <>
      <PoCard po={data ? { ...po, status: data.status, email_status: data.email?.status ?? null, send_error: data.send_error } : po} prices={prices} onOpen={onOpen} />
      {queued && data && <EmailState po={data} />}
    </>
  )
}

export function PlacedView({ result, prices, phone, onDone, onOpenPo }) {
  // Lines added to an order already open for the same day (migration 233)
  // are on that purchase order, not a new one.
  const addedTo = new Set(result.added_to || [])
  const fresh = result.purchase_orders.filter(p => !addedTo.has(p.id)).length
  const words = [
    fresh && `${fresh} new purchase order${fresh === 1 ? '' : 's'}`,
    addedTo.size && `added to ${addedTo.size} already open`,
  ].filter(Boolean).join(', ')
  return (
    <div className={cn('space-y-4', phone ? 'p-3' : 'p-4 max-w-3xl mx-auto')}>
      <div className="rounded-xl border bg-background p-5 text-center space-y-1">
        <PackageCheck className="w-8 h-8 mx-auto text-green-600" />
        <p className="font-semibold">Order placed</p>
        <p className="text-sm text-muted-foreground" data-testid="placed-summary">{words.charAt(0).toUpperCase() + words.slice(1)}</p>
      </div>
      {result.purchase_orders.map(p => {
        const r = result.results.find(x => x.id === p.id) || {}
        return (
          <div key={p.id} className="space-y-1">
            <PlacedPo po={p} prices={prices} queued={!!r.queued} onOpen={() => onOpenPo(p.id)} />
            {addedTo.has(p.id) && (
              <p className="text-xs text-blue-900 px-1" data-testid="placed-added">
                Added to {poNumberLabel(p.number)}, already open for {fmtDate(p.delivery_date)}.
              </p>
            )}
            {r.error && <p className="text-sm text-red-700 px-1">Not emailed: {r.error}. Open it to try again or send it another way.</p>}
            {!r.queued && !r.error && p.status === 'to_send' && <p className="text-sm text-amber-800 px-1">Open it to print or download it, then mark it as sent.</p>}
            {r.below_minimum && <p className="text-sm text-amber-800 px-1">Below the supplier's minimum order.</p>}
          </div>
        )
      })}
      <button type="button" className={cn(btn.primary, 'w-full')} onClick={onDone}>See deliveries</button>
    </div>
  )
}
