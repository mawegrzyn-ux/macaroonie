// src/components/purchasing/orderReview.jsx
//
// Before an order goes: each supplier's delivery day and note (ReviewModal), part of a
// request for another day, sending a request back, and what was just ordered. DayCheck
// and AgreedWith are the open orders' too (changePo.jsx, onePo.jsx).

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ClipboardList, Clock, PackageCheck, Phone, Scissors, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { answersNow } from '@/components/kit/rules'
import { Btn, ErrorNote, Field, Modal, Note, Segmented, inputCls } from '@/components/kit'
import { QtyStepper, DeliveryDayPicker, Toggle, money, fmtDate, IS_TOUCH, CodeTag } from '@/components/purchasing/shared'
import {
  fmtNum, deliveryDateChoices, addDays, similarOrders, splitProblem, deliveryDayProblem, bankHolidayNote,
  orderDay, deadlineText, nowAt, slotText, outOfStock,
} from '@shared/procurement.js'
import { StockBadge, StockNote } from '@/components/purchasing/stock'
import { PoCard } from './deliveries'
import { ChangedMeanwhile, changedMeanwhile } from './deliveryParts'
import { orderNo, orderNoIn, packWords } from './deliveryWords'
import { OrdersHead } from './head'
import { whileEmailing, EmailState } from './orderEmail'
import { count, orderLabel, placedSays, reviewWaits, sendHint, shortOf } from './orderWords'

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
        <p className="text-sm text-muted-foreground" data-testid="day-deadline">For {fmtDate(date)}, {deadlineText(s, date, now)}.</p>
        {holiday && <p className="flex items-start gap-1.5 text-sm text-amber-900" data-testid="day-holiday"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{holiday}.</p>}
      </div>
    )
  }
  const past = problem.code === 'past'
  return (
    <div className={cn('rounded-lg border px-3 py-2 text-sm space-y-1', past ? 'bg-red-50 border-red-200 text-red-800' : 'bg-amber-50 border-amber-200 text-amber-900')}
      data-testid="day-problem" data-problem={problem.code}>
      <p className="flex items-start gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{problem.message}.</p>
      {problem.code !== 'closed' && bankHolidayNote(s, date, s.name) && <p>{bankHolidayNote(s, date, s.name)}.</p>}
      {!past && (asking
        ? <p>The manager agrees it with {s.name}, or picks another day, before ordering.</p>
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
    <p className="text-sm text-muted-foreground flex flex-wrap gap-x-4 gap-y-0.5" data-testid="review-delivery-details">
      {slot && <span className="inline-flex items-center gap-1"><Clock className="w-4 h-4" />Comes {slot}</span>}
      {s.delivery_phone && <span className="inline-flex items-center gap-1"><Phone className="w-4 h-4" />The driver rings {s.delivery_phone}</span>}
    </p>
  )
}

/**
 * The venue already has an order from this supplier for the day picked:
 * add these items to it while it isn't sent yet, or make a separate
 * order. Once it has gone to the supplier only a separate order is
 * possible (a second delivery or a call to them). In a request it's only a
 * note: the approver decides.
 */
function OpenPoChoice({ po, supplier: s, asking, value, onChange }) {
  const sent = po.status !== 'to_send'
  return (
    <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950 space-y-2"
      data-testid="review-open-po" data-status={po.status}>
      <p className="flex items-start gap-1.5">
        <ClipboardList className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          {sent ? `${s.name} already has ${orderNoIn(po.number)} for ${fmtDate(po.delivery_date)}.` : `${orderNo(po.number)} from ${s.name} for ${fmtDate(po.delivery_date)} isn't sent yet.`}
          {asking ? ' The manager decides whether to add to it.' : sent ? ' Adding to it would need a call to them.' : ' Add these items to it?'}
        </span>
      </p>
      {!asking && (sent ? (
        <Toggle checked={value === 'separate'} onChange={v => onChange(v ? 'separate' : undefined)}
          label={`Make a second order from ${s.name} for that day`} />
      ) : (
        <Segmented value={value || null} onChange={onChange} label={`${orderNo(po.number)} is open for that day`}
          options={[{ value: 'add', label: `Add to ${orderNoIn(po.number)}` }, { value: 'separate', label: 'A separate order' }]} />
      ))}
      {!asking && !(value === 'separate' || (value === 'add' && !sent)) && (
        <p data-testid="review-open-po-ask">
          {sent ? 'Switch this on, or pick another day.' : 'Pick one before you order.'}
        </p>
      )}
    </div>
  )
}

/** One supplier's part of an order, in a window. */
function SupplierPart({ name, right, children }) {
  return (
    <section className="rounded-xl border p-4 space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-base font-bold flex-1">{name}</h3>
        <span className="text-sm tabular-nums">{right}</span>
      </div>
      {children}
    </section>
  )
}

/**
 * Ordering (mode place) or sending it for approval (mode request): a delivery
 * day and a note per supplier. A request's days and notes are where ordering it
 * starts. answers / onAnswers: what was picked and typed here, kept by the order
 * form, so going back to change a quantity loses none of it:
 *   { suppliers: { [id]: { delivery_date, agreed, existing, for, notes } }, note, typed }
 * `for` is the day the quantities were suggested for when a day was picked: once
 * they are suggested for another, that day is where it starts again.
 */
export function ReviewModal({ order, where = '', groups, prices, mode = 'place', answers = {}, onAnswers, onClose, onPlaced, onRequested }) {
  const api = useApi()
  const qc = useQueryClient()
  // What it does follows the order as read now, both ways. On a shared device the order is
  // read again whenever the person changes (a PIN switch, Lock, the device locking itself):
  // opened to order and the PIN person has no Order approval, it becomes Send for
  // approval (switched); opened to ask and whoever is on the device now may order, Order.
  // Refused for its value with an open order counted in: it asks from there (overValue).
  const [overValue, setOverValue] = useState(false)
  const request = order.can_place && !overValue ? false : order.can_request || overValue ? true : mode === 'request'
  const switched = request && (mode === 'place' || order.place_up_to != null)
  const asked = order.supplier_options || {}
  const now = nowAt(order.timezone)
  const suggestedFor = sid => order.suggested_for?.[sid] ?? null
  // A note never written starts as the venue's driver instructions for the
  // supplier; one a request cleared stays empty (noteFor()).
  // Agreed when the request was split for its day: it stands here.
  const optOf = g => {
    const sid = g.supplier.id
    const a = asked[sid]
    const kept = answers.suppliers?.[sid] || {}
    // What was said about a day stands only with that day.
    const mine = kept.delivery_date && kept.for === suggestedFor(sid) ? kept : null
    return {
      delivery_date: mine?.delivery_date || orderDay({ suggested: suggestedFor(sid), asked: a?.delivery_date, next: g.supplier.next_delivery }, order.today) || order.today,
      agreed: mine ? mine.agreed : a?.agreed ? { with: a.agreed.day_agreed_with || '' } : null,
      // An order already open from a supplier for the picked day: add to it, or make a separate
      // one ('add' | 'separate'), asked again when the day changes.
      existing: mine?.existing,
      notes: kept.notes ?? noteFor(a, g.supplier),
    }
  }
  const opts = Object.fromEntries(groups.map(g => [g.supplier.id, optOf(g)]))
  const note = answers.note ?? (order.notes || '')
  const keep = (sid, changes, typed) => onAnswers(x => ({
    ...x, typed: x.typed || !!typed, suppliers: { ...x.suppliers, [sid]: { ...x.suppliers?.[sid], ...changes } },
  }))
  const setNotes = (sid, notes, typed) => keep(sid, { notes }, typed)
  const setDay = (sid, changes, typed) => {
    const { delivery_date, agreed, existing } = opts[sid]
    keep(sid, { delivery_date, agreed, existing, for: suggestedFor(sid), ...changes }, typed)
  }
  const openFor = sid => openPoOn(order.open_pos, sid, opts[sid].delivery_date)
  const suppliers = Object.fromEntries(groups.map(({ supplier: s }) => {
    const o = opts[s.id]
    return [s.id, {
      delivery_date: o.delivery_date, notes: o.notes,
      ...(!request ? agreedBody(o.agreed, deliveryDayProblem(s, o.delivery_date, now)) : {}),
      ...(!request && openFor(s.id) && o.existing ? { existing: o.existing } : {}),
    }]
  }))
  const blocked = groups.filter(g => dayBlocked(g.supplier, opts[g.supplier.id].delivery_date, now, opts[g.supplier.id].agreed, request))
  // Ordering waits until every open order on the same day has an answer.
  const unanswered = request ? [] : groups.filter(g => {
    const open = openFor(g.supplier.id)
    const pick = opts[g.supplier.id].existing
    return open && !(pick === 'separate' || (pick === 'add' && open.status === 'to_send'))
  })
  const waits = reviewWaits({ blocked: blocked.map(g => g.supplier.name), unanswered: unanswered.map(g => g.supplier.name) })
  // What is on the screen goes with it: somebody else's change since is refused, and shown (order_changed).
  const shown = groups.flatMap(g => g.lines.map(l => ({ item_id: l.it.item_id, qty: l.raw, quote_id: l.q.id })))
  const send = useMutation({
    mutationFn: () => (request
      ? api.post(`/purchasing/orders/${order.id}/request`, { suppliers, note, lines: shown })
      : api.post(`/purchasing/orders/${order.id}/submit`, { suppliers, lines: shown })),
    onSuccess: r => (request ? onRequested(r) : onPlaced(r)),
    // Whatever stopped it, the order is read again: someone made or sent an order for the same day (the
    // question shows), changed this one or switched a price off (the line says so), it did go though its
    // answer never came (the page says Ordered), or a PIN switch on a shared device to someone who may
    // only ask: then what the person may do is read too, and this offers Send for approval.
    onError: e => {
      if (e?.body?.code === 'needs_approval' && order.can_request) setOverValue(true)
      if (e?.body?.code === 'order_changed') shownAt.current = Date.now()
      qc.invalidateQueries({ queryKey: ['supply-order', order.id] })
      if (e?.status === 403) qc.invalidateQueries({ queryKey: ['purchasing-meta'] })
    },
  })
  // On a phone it opens under the finger that asked for it, this button where that one was: the second tap of a
  // double tap orders nothing, nor does one as the button turns from Send for approval into Order.
  const shownAt = useRef(Date.now())
  const go = () => { if (answersNow(shownAt.current, Date.now())) send.mutate() }
  // A refusal belongs to what was tried: gone once the form offers the other action.
  const first = useRef(request)
  useEffect(() => { if (request !== first.current) { first.current = request; shownAt.current = Date.now(); send.reset() } }, [request]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal title="Review the order" onClose={onClose} dirty={false} wide testid="order-review-window"
      footer={<>
        {send.error && <div className="w-full" data-testid="review-error"><ErrorNote error={send.error} /></div>}
        {waits && <p className="w-full text-sm text-amber-800" data-testid="review-waits">{waits}</p>}
        <Btn kind="main" busy={send.isPending} disabled={!!waits || !groups.length} onClick={go} data-testid="review-send">
          {request ? 'Send for approval' : orderLabel(groups)}
        </Btn>
        <Btn onClick={onClose} disabled={send.isPending}>Go back</Btn>
      </>}>
      {switched && (
        <Note tone="info" testid="review-switched">
          {overValue ? 'With what is already ordered from them for that day, this is over what you can order yourself: it goes to a manager for approval.'
            : order.place_up_to != null ? `This is over the ${money(order.place_up_to)} before VAT you can order yourself: it goes to a manager for approval.`
              : 'You can\'t order by yourself: this sends it to a manager for approval.'}
        </Note>
      )}
      <p className="text-sm text-muted-foreground">
        {where && <strong className="block text-foreground" data-testid="review-venue">For {where}</strong>}
        {request
          ? 'A manager checks it and orders it, or sends it back. Pick the day you would like each delivery.'
          : groups.length === 1 ? 'Check the day and what is on it.' : 'Each supplier gets an order of its own. Check the days and what is on each.'}
      </p>
      {groups.map(g => {
        const s = g.supplier
        const o = opts[s.id]
        const short = prices ? shortOf(g) : 0
        const wanted = asked[s.id]?.delivery_date
        const fitted = g.lines.some(l => l.qty !== l.raw)
        return (
          <SupplierPart key={s.id} name={s.name} right={<>{count(g.lines.length, 'item')}{prices && <>, <strong>{money(g.totals.total)}</strong> with VAT</>}</>}>
            <ul className="text-sm divide-y" data-testid="review-lines">
              {g.lines.map(l => (
                <li key={l.it.item_id} className="flex items-baseline gap-3 py-1.5">
                  <strong className="w-10 shrink-0 text-right tabular-nums text-base">{fmtNum(l.qty)}</strong>
                  <span className="flex-1 min-w-0"><span className="font-medium">{l.it.name}</span>, <span className="text-muted-foreground">{packWords(l.q.pack_label)}</span> <CodeTag code={l.q.supplier_code} /></span>
                </li>
              ))}
            </ul>
            {fitted && <p className="text-[13px] text-muted-foreground">Amounts below their minimum, or not in their steps, are rounded up.</p>}
            {short > 0 && <p className="text-sm text-amber-800 flex items-start gap-1.5" data-testid="review-short"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{money(short)} under their minimum order of {money(s.min_order)} before VAT. They may not deliver it.</p>}
            <Field label={request ? 'Delivery wanted' : 'Delivery day'} group>
              <DeliveryDayPicker value={o.delivery_date} min={order.today} choices={deliveryDateChoices(s)}
                onChange={d => setDay(s.id, { delivery_date: d, agreed: null, existing: undefined })} label={`Delivery date for ${s.name}`} />
            </Field>
            {!request && order.status === 'requested' && wanted && wanted !== o.delivery_date && (
              <p className="text-sm text-amber-900" data-testid="review-asked">
                {fmtDate(wanted)} was asked for.{suggestedFor(s.id) === o.delivery_date ? ' This is the day you suggested for.' : ''}
              </p>
            )}
            {suggestedFor(s.id) && suggestedFor(s.id) !== o.delivery_date && (
              <p className="text-sm text-amber-900" data-testid="review-suggested-day">
                The amounts were suggested for {fmtDate(suggestedFor(s.id))}. Go back and suggest again for {fmtDate(o.delivery_date)}, or check them.
              </p>
            )}
            <DayCheck supplier={s} date={o.delivery_date} now={now} asking={request}
              agreed={o.agreed} onAgree={v => setDay(s.id, { agreed: v }, v?.with)} />
            <StockNote date={o.delivery_date} supplierName={s.name} testId="review-stock"
              lines={g.lines.map(l => ({ key: l.it.item_id, name: l.it.name, quote: l.q }))} />
            <DeliveryDetails supplier={s} />
            {similarOrders(g.lines.map(l => ({ item_id: l.it.item_id, base: l.qty * l.q.pack_base_qty })), order.coming_pos, { supplier_id: s.id, date: o.delivery_date }).map(p => (
              <p key={p.id} className="flex items-start gap-1.5 text-sm text-amber-900" data-testid="review-similar">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Already ordered? {orderNo(p.number)} from {p.supplier_name} for {fmtDate(p.delivery_date)} has {p.same} of the same {p.of === 1 ? 'item' : `${p.of} items`} in about the same amounts.</span>
              </p>
            ))}
            {openFor(s.id) && (
              <OpenPoChoice po={openFor(s.id)} supplier={s} asking={request} value={o.existing}
                onChange={v => setDay(s.id, { existing: v })} />
            )}
            <Field label="Note for the supplier (optional)">
              <textarea className={cn(inputCls, 'h-auto py-2')} rows={2} value={o.notes} data-testid="review-note"
                onChange={e => setNotes(s.id, e.target.value, true)} placeholder="For example: ring the bell at the back door" />
            </Field>
            {s.driver_instructions && o.notes !== s.driver_instructions && (
              <Btn kind="quiet" className="h-12" data-testid="review-note-reset" onClick={() => setNotes(s.id, s.driver_instructions)}>Use the driver instructions again</Btn>
            )}
            {!request && <p className="text-sm text-muted-foreground" data-testid="review-goes">{sendHint(s)}</p>}
          </SupplierPart>
        )
      })}
      {request && (
        <Field label="Note for the manager (optional)">
          <textarea className={cn(inputCls, 'h-auto py-2')} rows={3} value={note} onChange={e => { const v = e.target.value; onAnswers(x => ({ ...x, note: v, typed: true })) }} placeholder="For example: busy weekend coming" data-testid="review-manager-note" />
        </Field>
      )}
    </Modal>
  )
}

/**
 * Splitting a request waiting for approval: how much of each line moves to
 * a second request, and that request's delivery day per supplier. order, groups:
 * as they were when this opened, kept (as SplitPoModal, changePo.jsx).
 */
export function SplitRequestModal({ order: live, groups: liveGroups, onClose, onSplit, onChanged }) {
  const api = useApi()
  const [{ order, groups }] = useState({ order: live, groups: liveGroups })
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
  const setMoved = (l, qty) => setMove(m => ({ ...m, [l.it.item_id]: qty }))
  const moving = groups.filter(g => g.lines.some(l => moved(l) > 0))
  const everything = groups.every(g => g.lines.every(l => moved(l) >= l.raw))
  const sameDay = moving.filter(g => days[g.supplier.id] === firstDay(g.supplier))
  // Both parts of a line must stay orderable: a minimum of 20 doesn't split 10 + 10.
  const splitIssue = l => splitProblem(l.raw, moved(l), l.q)
  const badSplit = groups.some(g => g.lines.some(splitIssue))
  const badDay = moving.filter(g => dayBlocked(g.supplier, days[g.supplier.id], now, agreed[g.supplier.id]))
  const waits = everything ? 'That moves the whole order. Pick another delivery day when you order it instead.'
    : !moving.length ? 'Say what moves first.'
      : badSplit ? 'An amount can\'t be split like that: see beside it.'
        : sameDay.length ? 'Pick another day than this order\'s.'
          : reviewWaits({ blocked: badDay.map(g => g.supplier.name) })
  const split = useMutation({
    mutationFn: () => api.post(`/purchasing/orders/${order.id}/split`, {
      lines: groups.flatMap(g => g.lines.filter(l => moved(l) > 0).map(l => ({ item_id: l.it.item_id, qty: moved(l), of: l.raw }))),
      suppliers: Object.fromEntries(moving.map(g => [g.supplier.id, {
        delivery_date: days[g.supplier.id],
        ...agreedBody(agreed[g.supplier.id], deliveryDayProblem(g.supplier, days[g.supplier.id], now)),
      }])),
    }),
    onError: onChanged,
    onSuccess: res => onSplit(res, [...new Set(moving.map(g => days[g.supplier.id]))].sort()),
  })
  if (changedMeanwhile(split.error)) return <ChangedMeanwhile title="Split for another day" error={split.error} onClose={onClose} />
  return (
    <Modal title="Split for another day" onClose={onClose} wide dirty={moving.length > 0} testid="order-split-window"
      footer={<>
        {split.error && <div className="w-full"><ErrorNote error={split.error} /></div>}
        {waits && <p className="w-full text-sm text-amber-800" data-testid="split-waits">{waits}</p>}
        <Btn kind="main" busy={split.isPending} disabled={!!waits} onClick={() => split.mutate()} data-testid="split-order-go"><Scissors className="w-4 h-4" />Split into two orders</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <p className="text-sm text-muted-foreground">
        Say what moves to a second order for another day. Both wait for approval, and are ordered one by one.
      </p>
      {groups.map(g => {
        const s = g.supplier
        const first = firstDay(s)
        const isMoving = moving.includes(g)
        return (
          <SupplierPart key={s.id} name={s.name} right={`This order is for ${fmtDate(first)}`}>
            <div className="divide-y">
              {g.lines.map(l => (
                <div key={l.it.item_id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1 min-w-[160px] text-sm">
                    <span className="font-medium">{l.it.name}</span> <span className="text-muted-foreground">{fmtNum(l.raw)} × {packWords(l.q.pack_label)}</span>
                    {splitIssue(l) && <span className="block text-red-700" data-testid="split-qty-problem">{splitIssue(l)}</span>}
                    {outOfStock(l.q, first) && <span className="block mt-0.5"><StockBadge quote={l.q} date={first} /></span>}
                  </span>
                  <span className="text-sm text-muted-foreground">Move</span>
                  <QtyStepper value={moved(l)} step={l.q.order_multiple || 1} max={l.raw} label={l.it.name}
                    onChange={v => setMoved(l, Math.min(v, l.raw))} />
                  <Btn className="h-12 min-w-[4.5rem]" onClick={() => setMoved(l, moved(l) >= l.raw ? 0 : l.raw)}>
                    {moved(l) >= l.raw ? 'None' : 'All'}
                  </Btn>
                </div>
              ))}
            </div>
            {isMoving && (
              <div className="border-t pt-3 space-y-2">
                <Field label={`The second order from ${s.name} is for`} group>
                  <DeliveryDayPicker value={days[s.id]} min={order.today} choices={deliveryDateChoices(s, 8)} exclude={first}
                    onChange={d => { setDays(x => ({ ...x, [s.id]: d })); setAgreed(a => ({ ...a, [s.id]: null })) }} label={`Second delivery date for ${s.name}`} />
                </Field>
                {days[s.id] === first
                  ? <p className="text-sm text-amber-800">Pick another day than this order&apos;s.</p>
                  : <DayCheck supplier={s} date={days[s.id]} now={now} agreed={agreed[s.id]} onAgree={v => setAgreed(a => ({ ...a, [s.id]: v }))} />}
                {days[s.id] !== first && (
                  <StockNote date={days[s.id]} supplierName={s.name} hint={false} testId="split-stock"
                    lines={g.lines.filter(l => moved(l) > 0).map(l => ({ key: l.it.item_id, name: l.it.name, quote: l.q }))} />
                )}
              </div>
            )}
          </SupplierPart>
        )
      })}
    </Modal>
  )
}

export function SendBackModal({ order, onClose, onDone }) {
  const api = useApi()
  const [note, setNote] = useState('')
  const send = useMutation({ mutationFn: () => api.post(`/purchasing/orders/${order.id}/return`, { note }), onSuccess: onDone })
  return (
    <Modal title="Send it back" onClose={onClose} dirty={!!note.trim()} testid="order-send-back-window"
      footer={<>
        {send.error && <div className="w-full"><ErrorNote error={send.error} /></div>}
        <Btn kind="main" busy={send.isPending} disabled={!note.trim()} onClick={() => send.mutate()} data-testid="send-back-go"><Undo2 className="w-4 h-4" />Send it back</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <p className="text-sm text-muted-foreground">
        It goes back to {order.requested_by || 'the person who asked'} to change and send again. Nothing reaches the suppliers.
      </p>
      <Field label="Why it is going back">
        <textarea className={cn(inputCls, 'h-auto py-2')} rows={3} value={note} onChange={e => setNote(e.target.value)}
          placeholder="For example: we still have oil, take it off" autoFocus={!IS_TOUCH} data-testid="send-back-note" />
      </Field>
    </Modal>
  )
}

/** What was just ordered: an order for each supplier, what its email is doing, and what each still needs from the person. */
export function PlacedView({ result, prices, phone, embedded = false, where = '', onDone, onOpenPo }) {
  const api = useApi()
  // Lines added to an order already open for the same day (migration 233)
  // are on that order, not a new one.
  const addedTo = new Set(result.added_to || [])
  const of = id => result.results.find(x => x.id === id) || {}
  const queued = result.purchase_orders.filter(p => of(p.id).queued)
  const reads = useQueries({
    queries: queued.map(p => ({ queryKey: ['purchase-order', p.id], queryFn: () => api.get(`/purchasing/pos/${p.id}`), refetchInterval: whileEmailing, staleTime: 0 })),
  })
  const now = Object.fromEntries(queued.map((p, i) => [p.id, reads[i].data]).filter(([, d]) => d))
  const says = (where ? 'For ' + where + '. ' : '') + placedSays(result, now)
  // Its email didn't go, or may not have: the next step is on its own page.
  const stuck = result.purchase_orders.filter(p => of(p.id).error || (['failed', 'unsure'].includes(now[p.id]?.email?.status) && now[p.id].send_error))
  return (
    <div className={cn('space-y-4 max-w-3xl', phone && 'p-3')} data-testid="order-placed">
      <OrdersHead title="Ordered" says={<span data-testid="placed-summary">{says}</span>} />
      {embedded && <Note tone="done" className="flex items-start gap-2"><PackageCheck className="w-5 h-5 shrink-0" /><span className="font-medium" data-testid="placed-summary">Ordered. {says}</span></Note>}
      {result.purchase_orders.map(p => {
        const r = of(p.id)
        const d = now[p.id]
        return (
          <div key={p.id} className="space-y-1">
            <PoCard po={d ? { ...p, status: d.status, email_status: d.email?.status ?? null, send_error: d.send_error } : p} prices={prices} onOpen={() => onOpenPo(p.id)} />
            {d && <EmailState po={d} />}
            {addedTo.has(p.id) && (
              <p className="text-sm text-sky-900 px-1" data-testid="placed-added">
                Added to {orderNoIn(p.number)}, already open for {fmtDate(p.delivery_date)}.
              </p>
            )}
            {r.error && <p className="text-sm text-red-700 px-1" role="alert">Not emailed: {r.error}.</p>}
            {stuck.includes(p) && <Btn kind={p === stuck[0] ? 'main' : 'next'} onClick={() => onOpenPo(p.id)} data-testid="placed-open">Open it to send it</Btn>}
            {!r.queued && !r.error && p.status === 'to_send' && <p className="text-sm text-amber-800 px-1">Open it to print or download it, then mark it as sent.</p>}
            {r.below_minimum && <p className="text-sm text-amber-800 px-1">It is under the supplier&apos;s minimum order.</p>}
          </div>
        )
      })}
      <Btn kind={stuck.length ? 'plain' : 'main'} onClick={onDone} data-testid="placed-done">{embedded ? 'Done' : 'Go to Deliveries'}</Btn>
    </div>
  )
}
