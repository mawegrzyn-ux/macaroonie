// src/components/purchasing/orderDetails.jsx
//
// The details of an order waiting for approval, one part for each supplier: the delivery
// day and the note to them. RequestDetails says them over the order's items;
// OrderDetailsModal changes them for an approver, saved with the request without ordering
// it. The review (orderReview.jsx) then starts from them. Which day and note a part has is
// partDetails() (orderWords.js); whether the supplier can make a day is DayCheck's rule.

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, ErrorNote, Field, Modal, inputCls } from '@/components/kit'
import { DeliveryDayPicker, fmtDate } from '@/components/purchasing/shared'
import { deliveryDateChoices, deliveryDayProblem, nowAt } from '@shared/procurement.js'
import { StockNote } from '@/components/purchasing/stock'
import { DayCheck, SupplierPart, agreedBody, dayBlocked } from './orderReview'
import { count, detailChanges, partDetails, reviewWaits } from './orderWords'

/** Each supplier's delivery day and note, and what was asked for when an approver picked another day. */
export function RequestDetails({ order, groups }) {
  const now = nowAt(order.timezone)
  return (
    <ul className="space-y-2" data-testid="order-details">
      {groups.map(({ supplier: s }) => {
        const d = partDetails(order, s)
        const problem = d.agreed ? null : deliveryDayProblem(s, d.day, now, s.name)
        return (
          <li key={s.id} data-testid="order-details-part" data-day={d.day}>
            <p><span className="font-medium">{s.name}:</span> delivery on {fmtDate(d.day)}</p>
            {d.asked && d.asked !== d.day && <p data-testid="order-details-asked">{fmtDate(d.asked)} was asked for{d.by ? `. Changed by ${d.by}` : ''}.</p>}
            {problem && <p className="flex items-start gap-1.5" data-testid="order-details-problem"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{problem.message}.</p>}
            {d.notes && <p className="whitespace-pre-line break-words" data-testid="order-details-note">Note for them: {d.notes}</p>}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Changing them. order, groups: as they were when this opened, kept, so what was picked
 * isn't moved by somebody else's change. onSaved(order, supplierIds): the order as saved.
 */
export function OrderDetailsModal({ order: live, groups: liveGroups, onClose, onSaved, onChanged }) {
  const api = useApi()
  const [{ order, groups }] = useState({ order: live, groups: liveGroups })
  const [picked, setPicked] = useState({})   // supplier id -> { day, agreed, notes }: only what was changed here
  const now = nowAt(order.timezone)
  const change = (sid, c) => setPicked(p => ({ ...p, [sid]: { ...p[sid], ...c } }))
  const parts = groups.map(g => {
    const was = partDetails(order, g.supplier)
    return { ...g, was, is: { ...was, ...picked[g.supplier.id] } }
  })
  const changes = Object.fromEntries(parts.map(({ supplier: s, was, is }) => {
    const c = detailChanges(was, is)
    return [s.id, c && { ...c, ...(c.delivery_date ? agreedBody(is.agreed, deliveryDayProblem(s, is.day, now)) : {}) }]
  }).filter(([, c]) => c))
  const blocked = parts.filter(p => changes[p.supplier.id]?.delivery_date && dayBlocked(p.supplier, p.is.day, now, p.is.agreed))
  const dirty = Object.keys(changes).length > 0
  const waits = reviewWaits({ blocked: blocked.map(p => p.supplier.name) })
  const save = useMutation({
    mutationFn: () => api.patch(`/purchasing/orders/${order.id}`, { suppliers: changes }),
    onSuccess: fresh => onSaved(fresh, Object.keys(changes)),
    onError: onChanged,
  })
  return (
    <Modal title="Change the day or note" onClose={onClose} dirty={dirty && !save.isPending} wide testid="order-details-window"
      footer={<>
        {save.error && <div className="w-full"><ErrorNote error={save.error} /></div>}
        {waits && <p className="w-full text-sm text-amber-800" data-testid="order-details-waits">{waits}</p>}
        <Btn kind="main" busy={save.isPending} disabled={!dirty || !!waits} onClick={() => save.mutate()} data-testid="order-details-save">Save changes</Btn>
        <Btn onClick={onClose} disabled={save.isPending}>Cancel</Btn>
      </>}>
      <p className="text-sm text-muted-foreground">Nothing reaches {groups.length === 1 ? 'the supplier' : 'the suppliers'} until you order it. To change an amount, or who an item comes from, use the item&apos;s own row.</p>
      {parts.map(({ supplier: s, lines, was, is }) => {
        const suggested = order.suggested_for?.[s.id]
        return (
          <SupplierPart key={s.id} name={s.name} right={count(lines.length, 'item')}>
            <Field label="Delivery day" group>
              <DeliveryDayPicker value={is.day} min={order.today} choices={deliveryDateChoices(s)}
                onChange={d => change(s.id, { day: d, agreed: d === was.day ? was.agreed : null })} label={`Delivery date for ${s.name}`} />
            </Field>
            {was.asked && was.asked !== is.day && <p className="text-sm text-amber-900" data-testid="order-details-was">{fmtDate(was.asked)} was asked for.</p>}
            {suggested && suggested !== is.day && (
              <p className="text-sm text-amber-900">The amounts were suggested for {fmtDate(suggested)}. Suggest again for {fmtDate(is.day)} after this, or check them.</p>
            )}
            <DayCheck supplier={s} date={is.day} now={now} agreed={is.agreed} onAgree={v => change(s.id, { agreed: v })} />
            <StockNote date={is.day} supplierName={s.name} testId="order-details-stock"
              lines={lines.map(l => ({ key: l.it.item_id, name: l.it.name, quote: l.q }))} />
            <Field label="Note for the supplier (optional)">
              <textarea className={cn(inputCls, 'h-auto py-2')} rows={2} maxLength={2000} value={is.notes} data-testid="order-details-notes"
                onChange={e => change(s.id, { notes: e.target.value })} placeholder="For example: ring the bell at the back door" />
            </Field>
            {s.driver_instructions && is.notes !== s.driver_instructions && (
              <Btn kind="quiet" className="h-12" onClick={() => change(s.id, { notes: s.driver_instructions })}>Use the driver instructions again</Btn>
            )}
          </SupplierPart>
        )
      })}
    </Modal>
  )
}
