// src/components/purchasing/moveSupplier.jsx
//
// Part of an order from another supplier instead (inventory.
// split-other-supplier; POST /api/purchasing/pos/:id/move): pick the supplier
// (GET /pos/:id/other-suppliers: who else sells what is on the order), how much
// of each line, and the day. The amounts are shown in the other supplier's packs
// (convertQty(), the server's rule). When this order's supplier already has it,
// the window says what they will be told and asks whether to email them now:
// nothing goes to them unless the person says so. It works on the order as it was when
// the window opened (ChangedMeanwhile, deliveryParts.jsx).

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Btn, Check as Tick, ErrorNote, Modal, Note, Pick, Field } from '@/components/kit'
import { CodeTag, DeliveryDayPicker, QtyStepper, fmtDate, money } from '@/components/purchasing/shared'
import { StockNote } from '@/components/purchasing/stock'
import { convertQty, deliveryDayProblem, fmtNum, nowAt, orderTotals, leftProblem } from '@shared/procurement.js'
import { ChangedMeanwhile, Rows, Spinner, changedMeanwhile } from './deliveryParts'
import { count, orderNo, orderNoIn, packWords } from './deliveryWords'

export function MoveSupplierModal({ po: live, onClose, onMoved, onChanged, DayCheck, dayBlocked, agreedBody }) {
  const api = useApi()
  const qc = useQueryClient()
  const [po] = useState(live)
  const { data, isLoading, error } = useQuery({ queryKey: ['po-other-suppliers', po.id], queryFn: () => api.get(`/purchasing/pos/${po.id}/other-suppliers`) })
  const suppliers = data?.suppliers || []
  const [sid, setSid] = useState(null)
  const s = suppliers.find(x => x.id === sid) || suppliers[0] || null
  const [move, setMove] = useState({})
  const [picked, setPicked] = useState(null)
  const [agreed, setAgreed] = useState(null)
  const [tell, setTell] = useState(false)
  const [separate, setSeparate] = useState(false)
  const now = nowAt(po.timezone)
  // The day this order was for when they can make it, else their next delivery.
  const day = picked || (s && (deliveryDayProblem(s, po.delivery_date, now, s.name) ? s.next_delivery : po.delivery_date))
  const lines = s ? po.lines.filter(l => s.lines[l.id]) : []
  const moved = l => (s?.lines[l.id] ? Number(move[l.id]) || 0 : 0)
  const any = lines.some(l => moved(l) > 0)
  const everything = po.lines.every(l => moved(l) >= l.qty)
  // What stays must be an amount this supplier takes; the part that goes is fitted to the other's.
  const issue = l => (moved(l) > 0 ? leftProblem(l.qty, moved(l), l) : null)
  // The money, for people who see prices: what each supplier is left with, before VAT.
  const priced = !!s && po.subtotal != null && lines.every(l => s.lines[l.id].price != null)
  const theirs = priced ? orderTotals(lines.filter(l => moved(l) > 0).map(l => ({ price: s.lines[l.id].price, vat_rate: s.lines[l.id].vat_rate, qty: convertQty(moved(l), l, s.lines[l.id]) }))).subtotal : null
  const ours = priced ? orderTotals(po.lines.map(l => ({ price: l.price, vat_rate: l.vat_rate, qty: l.qty - moved(l) })).filter(l => l.qty > 0)).subtotal : null
  const emailed = s?.send_method === 'email' && !!s.email
  const sent = po.status === 'sent'
  const canTell = sent && po.send_method === 'email' && !!po.supplier_email
  const go = useMutation({
    mutationFn: () => api.post(`/purchasing/pos/${po.id}/move`, {
      supplier_id: s.id, delivery_date: day, lines: lines.filter(l => moved(l) > 0).map(l => ({ id: l.id, qty: moved(l), of: l.qty })),
      ...agreedBody(agreed, deliveryDayProblem(s, day, now)), ...(separate ? { separate: true } : {}), ...(canTell ? { tell_first: tell } : {}),
    }),
    onSuccess: onMoved,
    onError: () => { onChanged(); qc.invalidateQueries({ queryKey: ['po-other-suppliers', po.id] }) },
  })
  const clash = go.error?.body?.code === 'po_exists' ? go.error.body.conflicts[0] : null
  const title = `Order part of ${orderNoIn(po.number)} from another supplier`
  if (changedMeanwhile(go.error)) return <ChangedMeanwhile title={title} error={go.error} onClose={onClose} />
  return (
    <Modal title={title} onClose={onClose} dirty={any && !go.isPending}
      footer={<>
        {/* Asked where the button is: the rest of the window may be scrolled away from it. */}
        {clash && (
          <div className="basis-full">
            <Tick checked={separate} onChange={setSeparate} label={`Place a second order with ${s.name} for ${fmtDate(day)}`}
              hint={`${orderNo(clash.po_number)} is already open for that day.`} />
          </div>
        )}
        <Btn kind="main" busy={go.isPending} data-testid="move-supplier-go" onClick={() => go.mutate()}
          disabled={!s || !any || everything || lines.some(issue) || dayBlocked(s, day, now, agreed) || (!!clash && !separate)}>
          {s ? `${emailed ? 'Order and email' : 'Order from'} ${s.name}` : 'Order'}
        </Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {go.error && !clash && <div className="basis-full"><ErrorNote error={go.error} /></div>}
      </>}>
      {isLoading && <Spinner />}
      <ErrorNote error={error} />
      {data && !s && <p className="text-sm">No other supplier has a price for anything on this order. Add one on the Items and prices page first.</p>}
      {s && (
        <div className="space-y-4">
          <Field label="Order from">
            <Pick value={s.id} className="w-full" onChange={v => { setSid(v); setMove({}); setPicked(null); setAgreed(null); setSeparate(false); go.reset() }} data-testid="move-supplier-pick">
              {suppliers.map(x => <option key={x.id} value={x.id}>{x.name} ({Object.keys(x.lines).length} of {count(po.lines.length, 'item')})</option>)}
            </Pick>
          </Field>
          <p className="text-sm">{emailed ? `The new order is emailed to ${s.email} straight away.` : 'The new order waits under To send, for you to send it.'}</p>
          <Rows>
            {lines.map(l => {
              const q = s.lines[l.id]
              const n = moved(l) > 0 ? convertQty(moved(l), l, q) : 0
              return (
                <div key={l.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5" data-testid="move-supplier-line">
                  <span className="flex-1 min-w-[160px] text-sm">
                    <span className="font-semibold">{l.item_name}</span> <CodeTag code={q.supplier_code} />
                    <span className="block text-[13px] text-muted-foreground">{fmtNum(l.qty)} ordered, {packWords(l.pack_label)}</span>
                    {n > 0 && <span className="block font-medium">Becomes {fmtNum(n)} × {packWords(q.pack_label)}{q.price != null ? ` at ${money(q.price)}` : ''}</span>}
                  </span>
                  <span className="flex items-center gap-1">
                    <QtyStepper value={moved(l)} label={l.item_name} step={l.order_multiple || 1} max={l.qty}
                      onChange={v => setMove(m => ({ ...m, [l.id]: Math.min(v, l.qty) }))} />
                    <Btn kind="quiet" onClick={() => setMove(m => ({ ...m, [l.id]: moved(l) >= l.qty ? 0 : l.qty }))}>{moved(l) >= l.qty ? 'None' : 'All'}</Btn>
                  </span>
                  {issue(l) && <p className="basis-full text-sm text-red-700">{issue(l)}. Move all of it, none, or another amount.</p>}
                </div>
              )
            })}
          </Rows>
          {!any && <p className="text-sm">Pick how much of each goes to {s.name}.</p>}
          {any && theirs != null && <p className="text-sm" data-testid="move-supplier-total">{s.name}: <span className="font-semibold">{money(theirs)}</span> before VAT and delivery.</p>}
          {any && s.min_order && theirs != null && theirs < s.min_order && <Note tone="due">Below {s.name}&apos;s minimum order of {money(s.min_order)}.</Note>}
          {any && !everything && data.min_order && ours != null && ours < data.min_order && <Note tone="due">What is left is below {po.supplier_name}&apos;s minimum order of {money(data.min_order)}.</Note>}
          <StockNote date={day} supplierName={s.name} lines={lines.filter(l => moved(l) > 0).map(l => ({ key: l.id, name: l.item_name, quote: s.lines[l.id] }))} />
          {everything && <Note tone="due">That moves the whole order. Cancel this one and order from {s.name} instead.</Note>}
          <div className="space-y-1">
            <p className="text-sm font-semibold">Delivery from {s.name}</p>
            <DeliveryDayPicker value={day} min={po.today} choices={s.delivery_choices || []} label="Delivery date" onChange={d => { setPicked(d); setAgreed(null); setSeparate(false); go.reset() }} />
            <DayCheck supplier={s} date={day} now={now} agreed={agreed} onAgree={setAgreed} />
          </div>
          {sent && (
            <div className="space-y-2" data-testid="move-supplier-told">
              <p className="text-sm">
                {po.supplier_name} already has this order. It goes back under To send as changed, and the new copy lists what is different.
              </p>
              {canTell
                ? <Tick checked={tell} onChange={setTell} label={`Email the changed order to ${po.supplier_email} now`} hint={`Off: ${po.supplier_name} isn't told until you send it.`} />
                : <Note>Send {po.supplier_name} the changed copy yourself: they still expect the first one.</Note>}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
