// src/components/purchasing/onePo.jsx
//
// One supplier's order: send, print, change while it waits, split, cancel, move to
// another supplier, book the delivery in, its history.

import { lazy, Suspense, useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, Loader2, Plus, Printer, FileText, FileSpreadsheet, Mail, AlertTriangle, Truck, X, PackageCheck, Send,
  Repeat, Scissors, Copy, Clock, Phone, Pencil, MoreVertical, History,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Modal, Field, inputCls, ErrorNote, ConfirmDelete } from '@/components/staff/shared'
import { Ask, Btn } from '@/components/kit'
import {
  QtyStepper, DateButton, StorageBadge, PoStatusBadge, btn, money, fmtDate, fmtDateLong, printHtml, IS_TOUCH, CodeTag,
} from '@/components/purchasing/shared'
import {
  fitQty, qtyProblem, orderTotals, lineAmounts, fmtNum, poNumberLabel, RECEIVE_STATUSES, deliveryDayProblem,
  bankHolidayNote, nowAt, slotText, outOfStock,
} from '@shared/procurement.js'
import { PriceListModal, InvoiceList } from '@/components/purchasing/invoice'
import { StockBadge } from '@/components/purchasing/stock'
import { SENT_VIA, QuickOrderModal, CheckoutCopyModal, MarkSentModal } from './sendPo'
import { when } from './deliveries'
import { DayCheck, AgreedWith, agreedBody, dayBlocked } from './orderReview'
import { emailMoving, emailLate, whileEmailing, EmailState } from './orderEmail'
import { AddPoItemsModal, SplitPoModal } from './changePo'
import { ReceiveForm, NoOrderBadge, NotOrderedBadge, NewLineBadge, addedAsLine, notOrderedTotals } from './receive'

// Returns to the supplier and their credit notes (inventory phase 9b): their own file, loaded when shown.
const PoReturns = lazy(() => import('@/components/purchasing/returns').then(m => ({ default: m.PoReturns })))

const MoveSupplierModal = lazy(() => import('@/components/purchasing/moveSupplier').then(m => ({ default: m.MoveSupplierModal })))

// ── Purchase order ──────────────────────────────────────────────

export function PoDetail({ poId, meta, phone, onBack, onOpenPo }) {
  const api = useApi()
  const qc = useQueryClient()
  // Read again every two seconds while its email is on its way, so it says when it has gone or failed.
  const { data: po, isLoading, error } = useQuery({ queryKey: ['purchase-order', poId], queryFn: () => api.get(`/purchasing/pos/${poId}`), refetchInterval: whileEmailing })
  const [receiving, setReceiving] = useState(false)
  const [markSent, setMarkSent] = useState(false)
  // Changing the order while it waits in To send: quantities per line, and
  // the supplier's products being added ({ item, quote, qty }).
  const [editQty, setEditQty] = useState(null)
  const [added, setAdded] = useState([])
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(null)
  const [fileErr, setFileErr] = useState(null)
  const [splitting, setSplitting] = useState(false)
  const [moving, setMoving] = useState(false)
  // Asked before a supplier who has, or may have, the order gets another copy.
  const [again, setAgain] = useState(false)
  const [splitDone, setSplitDone] = useState(null)
  const [priceList, setPriceList] = useState(false)
  // A new delivery day the supplier can't make waits here for "Agreed with
  // them" (or is dropped): { date, problem }.
  const [dateAsk, setDateAsk] = useState(null)
  const [checkout, setCheckout] = useState(false)
  const [quick, setQuick] = useState(false)
  const [history, setHistory] = useState(false)
  // The supplier's order reference being typed (null = not editing).
  const [refEdit, setRefEdit] = useState(null)
  const done = saved => {
    qc.setQueryData(['purchase-order', poId], saved)
    qc.invalidateQueries({ queryKey: ['purchase-orders'] })
  }
  const send = useMutation({ mutationFn: () => api.post(`/purchasing/pos/${poId}/send`), onSuccess: done, onError: () => qc.invalidateQueries({ queryKey: ['purchase-order', poId] }) })
  const cancel = useMutation({ mutationFn: () => api.post(`/purchasing/pos/${poId}/cancel`), onSuccess: done })
  const patch = useMutation({ mutationFn: body => api.patch(`/purchasing/pos/${poId}`, body), onSuccess: saved => { done(saved); setDateAsk(null) } })
  const saveRef = useMutation({
    mutationFn: ref => api.patch(`/purchasing/pos/${poId}`, { supplier_ref: ref }),
    onSuccess: saved => { done(saved); setRefEdit(null) },
  })
  const changeDate = d => {
    if (!d || d === po.delivery_date) return
    const problem = deliveryDayProblem(po, d, nowAt(po.timezone), po.supplier_name)
    if (problem) setDateAsk({ date: d, problem, with: '' })
    else patch.mutate({ delivery_date: d })
  }
  const saveQty = useMutation({
    mutationFn: () => api.put(`/purchasing/pos/${poId}/lines`, {
      lines: Object.entries(editQty).map(([id, qty]) => ({ id, qty })),
      add: added.filter(x => x.qty > 0).map(x => ({ quote_id: x.quote.id, qty: x.qty })),
    }),
    onSuccess: saved => { done(saved); setEditQty(null); setAdded([]) },
  })
  const startEdit = pick => {
    setEditQty(Object.fromEntries(po.lines.map(l => [l.id, l.qty])))
    setAdded([])
    setPicking(pick)
  }
  const cancelEdit = () => { setEditQty(null); setAdded([]); saveQty.reset() }
  const toggleAdded = (item, quote) => setAdded(a => (a.some(x => x.quote.id === quote.id)
    ? a.filter(x => x.quote.id !== quote.id)
    : [...a, { item, quote, qty: fitQty(1, quote) }]))
  const setAddedQty = (quoteId, qty) => setAdded(a => a.map(x => (x.quote.id === quoteId ? { ...x, qty } : x)))

  const file = async format => {
    setBusy(format); setFileErr(null)
    try {
      if (format === 'html') {
        const blob = await api.blob(`/purchasing/pos/${poId}/file?format=html`)
        printHtml(await blob.text())
      } else {
        await api.download(`/purchasing/pos/${poId}/file?format=${format}`, `${poNumberLabel(po.number)}-${po.supplier_name.replace(/[^\w-]+/g, '-')}.${format}`)
      }
    } catch (e) { setFileErr(e) } finally { setBusy(null) }
  }

  if (isLoading || !po) return <div className="p-6"><ErrorNote error={error} />{!error && <Loader2 className="w-5 h-5 animate-spin mx-auto" />}</div>
  const prices = !!po.show_prices
  // What arrived but wasn't ordered, at the invoice's prices: shown under
  // the order's own totals, which stay as ordered.
  const notOrdered = prices ? notOrderedTotals(po.lines) : null
  // Sending, booking in and moving the day: anyone who orders or approves.
  // Changing what is ordered (quantities, split, cancel): approvers only.
  const canOrder = !!meta?.can_order || !!meta?.can_approve
  const canApprove = !!meta?.can_approve
  const open = ['to_send', 'sent'].includes(po.status)
  // Its last email was cut off: they may have it, so another copy is asked about first.
  const maySent = po.email?.status === 'unsure' && !!po.send_error
  const editing = editQty != null
  // While changing the order, the totals it will come to.
  const editedQty = l => (editQty[l.id] == null || editQty[l.id] === l.qty ? l.qty : fitQty(editQty[l.id], l))
  const draft = editing && prices && po.total != null ? orderTotals([
    ...po.lines.filter(l => !l.added_on_receipt).map(l => ({ price: l.price, vat_rate: l.vat_rate, qty: editedQty(l) })),
    ...added.map(x => ({ price: x.quote.price, vat_rate: x.quote.vat_rate, qty: fitQty(x.qty, x.quote) })),
  ], po.delivery_charge) : null
  const shown = draft || po

  // The top card's menu: the files, the copies for a supplier's website,
  // Correct the delivery once received, and the order's details and history.
  const menuItems = [
    ...(po.no_order ? [] : [
      { key: 'print', label: prices ? 'Print' : 'Print (no prices)', icon: Printer, disabled: !!busy, onClick: () => file('html') },
      { key: 'pdf', label: prices ? 'PDF' : 'PDF (no prices)', icon: FileText, disabled: !!busy, onClick: () => file('pdf') },
      { key: 'excel', label: prices ? 'Excel' : 'Excel (no prices)', icon: FileSpreadsheet, disabled: !!busy, onClick: () => file('xlsx') },
      { key: 'checkout', label: 'Copy for checkout', icon: Copy, onClick: () => setCheckout(true) },
      { key: 'quick-order', label: 'Codes for quick order', icon: Copy, onClick: () => setQuick(true) },
    ]),
    ...(canOrder && po.status === 'received' ? [{ key: 'correct', label: 'Correct the delivery', icon: PackageCheck, onClick: () => setReceiving(true) }] : []),
    { key: 'history', label: 'Details and history', icon: History, onClick: () => setHistory(true) },
  ]

  return (
    <div className={cn('space-y-4', phone ? 'p-3' : 'p-4 max-w-4xl mx-auto')}>
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="w-12 h-12 -ml-2 flex items-center justify-center rounded-lg hover:bg-muted touch-manipulation" aria-label="Back"><ArrowLeft className="w-4 h-4" /></button>
        <div className="flex-1 min-w-0">
          <p className="font-semibold truncate">{po.supplier_name} <span className="font-normal text-muted-foreground">{poNumberLabel(po.number)}</span></p>
          <p className="text-xs text-muted-foreground truncate">{po.venue_name}</p>
        </div>
        {po.no_order && <NoOrderBadge />}
      </div>

      {/* The top card: the day, the supplier's reference and the status. The rest is in its menu. */}
      <div className="rounded-xl border bg-background p-4 space-y-3" data-testid="po-top">
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1 min-h-[48px]">
            <span className="text-sm text-muted-foreground">{po.no_order ? 'Arrived' : 'Delivery'}</span>
            {open && canOrder
              ? <DateButton value={po.delivery_date} min={po.today} onChange={changeDate} label="Delivery date" />
              : <span className="font-medium">{fmtDateLong(po.delivery_date)}</span>}
          </div>
          {busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-label="Making the file" />}
          <PoMenu items={menuItems} />
        </div>
        {dateAsk && (
          <div className={cn('rounded-lg border px-3 py-2 text-sm space-y-2',
            dateAsk.problem.code === 'past' ? 'bg-red-50 border-red-200 text-red-800' : 'bg-amber-50 border-amber-200 text-amber-900')}
            data-testid="po-date-problem" data-problem={dateAsk.problem.code}>
            <p className="flex items-start gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{dateAsk.problem.message}.{dateAsk.problem.code !== 'closed' && bankHolidayNote(po, dateAsk.date, po.supplier_name) ? ` ${bankHolidayNote(po, dateAsk.date, po.supplier_name)}.` : ''}</p>
            {dateAsk.problem.code !== 'past' && (
              <AgreedWith value={dateAsk.with} supplierName={po.supplier_name} onChange={v => setDateAsk(a => ({ ...a, with: v }))} />
            )}
            <div className="flex flex-wrap gap-2">
              {dateAsk.problem.code !== 'past' && (
                <button type="button" className={btn.primary} disabled={patch.isPending} data-testid="po-date-agreed"
                  onClick={() => patch.mutate({ delivery_date: dateAsk.date, ...agreedBody(dateAsk, dateAsk.problem) })}>
                  {patch.isPending && <Loader2 className="w-4 h-4 animate-spin" />}Agreed with {po.supplier_name}: move it to {fmtDate(dateAsk.date)}
                </button>
              )}
              <button type="button" className={btn.outline} onClick={() => setDateAsk(null)}>Keep {fmtDate(po.delivery_date)}</button>
            </div>
          </div>
        )}
        {!dateAsk && po.day_agreed_at && (
          <p className="text-sm text-muted-foreground" data-testid="po-day-agreed">
            {po.day_agreed_for}. {po.day_agreed_by || 'Someone'} said it was agreed{po.day_agreed_with ? ` with ${po.day_agreed_with}` : ''} on {when(po.day_agreed_at)}.
          </p>
        )}
        {!dateAsk && open && bankHolidayNote(po, po.delivery_date, po.supplier_name) && (
          <p className="text-sm text-amber-900" data-testid="po-day-holiday">{bankHolidayNote(po, po.delivery_date, po.supplier_name)}.</p>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <PoStatusBadge status={po.status} big />
          <div className={cn('flex-1', refEdit != null ? 'basis-full' : 'min-w-[10rem]')}>
            <SupplierRefRow po={po} canEdit={canOrder && po.status !== 'cancelled'} editing={refEdit} onEdit={setRefEdit}
              onSave={() => saveRef.mutate(refEdit.trim())} saving={saveRef.isPending} error={saveRef.error} />
          </div>
        </div>
      </div>
      {po.email && po.email.status !== 'sent' && <EmailState po={po} />}
      {po.ref_also_on?.length > 0 && (
        <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid="po-ref-also">
          Their reference {po.supplier_ref} is also on {po.ref_also_on.map(x => `${poNumberLabel(x.number)} (${fmtDate(x.delivery_date)})`).join(', ')}. Check it was typed for the right order.
        </p>
      )}
      {po.amended_at && po.status === 'to_send' && !emailMoving(po) && (
        <p className="text-sm text-orange-900 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2">
          Changed on {when(po.amended_at)}{po.amended_by ? ` by ${po.amended_by}` : ''} after it was sent. Send it again so {po.supplier_name} has the new copy.
        </p>
      )}
      {splitDone && (
        <div className="rounded-lg bg-green-50 border border-green-200 px-3 py-2 text-sm space-y-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="flex-1 min-w-[200px]">Split: part moved to {poNumberLabel(splitDone.new_po.number)}{splitDone.new_po.supplier_id !== po.supplier_id ? ` from ${splitDone.new_po.supplier_name}` : ''} for {fmtDate(splitDone.new_po.delivery_date)}.</span>
            <button type="button" className={btn.outline} onClick={() => onOpenPo(splitDone.new_po.id)}>Open it</button>
          </p>
          {splitDone.results.map(r => (
            <p key={r.id} className={cn('text-sm', r.error ? 'text-red-700' : 'text-muted-foreground')}>
              {r.id === splitDone.new_po.id ? poNumberLabel(splitDone.new_po.number) : poNumberLabel(po.number)}:{' '}
              {r.queued ? 'being emailed to the supplier' : r.error ? `not emailed (${r.error}): send it again` : r.id === splitDone.new_po.id ? 'waiting in To send: open it to send it' : 'waiting in To send: send it again'}
              {r.below_minimum ? `. Below ${r.id === splitDone.new_po.id ? splitDone.new_po.supplier_name : po.supplier_name}'s minimum order.` : ''}
            </p>
          ))}
          {!splitDone.was_sent && !splitDone.results.length && <p className="text-sm text-muted-foreground">Both wait in To send.</p>}
        </div>
      )}

      {canOrder && open && !editing && (
        <div className="flex flex-wrap gap-2">
          {po.status === 'sent' && <button type="button" className={btn.primary} onClick={() => setReceiving(true)}><PackageCheck className="w-4 h-4" />Book in delivery</button>}
          {po.status === 'to_send' && po.supplier_email && !emailMoving(po) && !emailLate(po) && (
            <button type="button" className={maySent ? btn.outline : btn.primary} disabled={send.isPending} onClick={() => (maySent ? setAgain(true) : send.mutate())}>
              {send.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}Email to {po.supplier_email}
            </button>
          )}
          {po.status === 'to_send' && <button type="button" className={po.supplier_email && !maySent && !emailLate(po) ? btn.outline : btn.primary} onClick={() => setMarkSent(true)}><Send className="w-4 h-4" />Mark as sent</button>}
          {po.status === 'to_send' && canApprove && (
            <>
              <button type="button" className={btn.outline} onClick={() => startEdit(false)}>Change quantities</button>
              <button type="button" className={btn.outline} onClick={() => startEdit(true)} data-testid="po-add-items">
                <Plus className="w-4 h-4" />Add items
              </button>
            </>
          )}
          {canApprove && (
            <button type="button" className={btn.outline} onClick={() => setSplitting(true)}><Scissors className="w-4 h-4" />Split for another day</button>
          )}
          {canApprove && (
            <Btn className="min-h-[48px]" onClick={() => setMoving(true)} data-testid="po-move-supplier"><Truck className="w-4 h-4" />Order part elsewhere</Btn>
          )}
          {po.status === 'sent' && po.supplier_email && (
            <button type="button" className={btn.outline} disabled={send.isPending || emailMoving(po) || emailLate(po)} onClick={() => setAgain(true)}><Repeat className="w-4 h-4" />Email again</button>
          )}
        </div>
      )}
      {again && canOrder && open && !emailMoving(po) && (
        <Ask title={`Email ${poNumberLabel(po.number)} to ${po.supplier_name} again?`} testid="po-email-again"
          text={maySent ? 'They may already have it. Ask them first, or they could deliver it twice.' : 'They already have this order. A second copy could be taken for a second order.'}
          yes="Yes, email it again" danger={false} busy={send.isPending} onYes={() => { setAgain(false); send.mutate() }} onNo={() => setAgain(false)} />
      )}
      <ErrorNote error={send.error || cancel.error || patch.error || fileErr || saveQty.error} />

      <section className="rounded-xl border bg-background overflow-hidden">
        <div className="section-head px-4 py-2 flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold flex-1">Lines</h3>
          {editing && (
            <>
              <button type="button" className={btn.outline} onClick={() => setPicking(true)} data-testid="po-add-more"><Plus className="w-4 h-4" />Add items</button>
              <button type="button" className={btn.primary} disabled={saveQty.isPending} onClick={() => saveQty.mutate()} data-testid="po-lines-save">
                {saveQty.isPending && <Loader2 className="w-4 h-4 animate-spin" />}Save
              </button>
              <button type="button" className={btn.ghost} onClick={cancelEdit}>Cancel</button>
            </>
          )}
        </div>
        {editing && (
          <p className="px-4 pt-2 text-xs text-muted-foreground">
            Set a line to 0 to take it off. Add items brings in other products from {po.supplier_name}.
          </p>
        )}
        <div className="divide-y">
          {po.lines.map(l => (
            <div key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5" data-testid="po-line">
              <div className="flex-1 min-w-[160px]">
                <p className="text-sm font-medium">{l.item_name} <StorageBadge storage={l.storage} />{l.added_on_receipt && <NotOrderedBadge />}</p>
                {l.product_name && <p className="text-xs">{l.product_name}</p>}
                <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-1.5"><CodeTag code={l.supplier_code} />{l.pack_label}</p>
                {open && !l.added_on_receipt && outOfStock(l, po.delivery_date) && (
                  <p className="mt-0.5" data-testid="po-line-stock"><StockBadge quote={l} date={po.delivery_date} /></p>
                )}
                {l.invoice_name && (l.invoice_name !== l.product_name || (prices && l.invoice_price != null && Math.abs(l.invoice_price - l.price) >= 0.005)) && (
                  <p className="text-xs text-blue-900">
                    Invoiced as {l.invoice_name}{prices && l.invoice_price != null ? ` at ${money(l.invoice_price)}` : ''}
                  </p>
                )}
                {l.receive_status && l.receive_status !== 'ok' && !l.added_on_receipt && (
                  <p className="text-xs text-amber-800">
                    {RECEIVE_STATUSES.find(s => s.key === l.receive_status)?.label}: received {fmtNum(l.received_qty ?? 0)}{l.receive_note ? ` (${l.receive_note})` : ''}
                  </p>
                )}
                {editing && !((editQty[l.id] ?? l.qty) > 0) && <p className="text-xs text-red-700">Comes off the order when you save</p>}
                {editing && (editQty[l.id] ?? l.qty) !== l.qty && qtyProblem(editQty[l.id], l) && (
                  <p className="text-xs text-amber-700" data-testid="po-line-qty-problem">
                    {qtyProblem(editQty[l.id], l)}: will order {fmtNum(fitQty(editQty[l.id], l))}
                  </p>
                )}
              </div>
              {editing ? (
                <QtyStepper value={editQty[l.id] ?? l.qty} onChange={v => setEditQty(e => ({ ...e, [l.id]: v }))} label={l.item_name}
                  step={l.order_multiple || 1} min={l.min_qty || 0} />
              ) : (
                <span className="text-sm tabular-nums font-medium">× {fmtNum(l.added_on_receipt ? l.received_qty ?? 0 : l.qty)}</span>
              )}
              {prices && l.price != null && (
                <span className={cn('w-24 text-right text-sm tabular-nums', l.added_on_receipt && 'text-blue-900')}>
                  {money(lineAmounts(l.added_on_receipt ? addedAsLine(l) : editing ? { ...l, qty: editedQty(l) } : l).net)}
                </span>
              )}
              {editing && added.length > 0 && <span className="hidden sm:block w-12 shrink-0" aria-hidden="true" />}
            </div>
          ))}
          {editing && added.map(x => {
            const problem = qtyProblem(x.qty, x.quote)
            return (
              <div key={x.quote.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 bg-green-50/70" data-testid="po-new-line">
                <div className="flex-1 min-w-[160px]">
                  <p className="text-sm font-medium">{x.item.name} <StorageBadge storage={x.item.storage} /><NewLineBadge /></p>
                  {x.quote.product_name && <p className="text-xs">{x.quote.product_name}</p>}
                  <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-1.5"><CodeTag code={x.quote.supplier_code} />{x.quote.pack_label}</p>
                  {problem && <p className="text-xs text-amber-700">{problem}: will order {fmtNum(fitQty(x.qty, x.quote))}</p>}
                </div>
                <QtyStepper value={x.qty} step={x.quote.order_multiple || 1} min={x.quote.min_qty || 0} onChange={v => setAddedQty(x.quote.id, v)} label={x.item.name} />
                {prices && x.quote.price != null && (
                  <span className="w-24 text-right text-sm tabular-nums">
                    {money(lineAmounts({ price: x.quote.price, vat_rate: x.quote.vat_rate, qty: fitQty(x.qty, x.quote) }).net)}
                  </span>
                )}
                <button type="button" onClick={() => toggleAdded(x.item, x.quote)} aria-label={`Don't add ${x.item.name}`}
                  className="w-12 h-12 shrink-0 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted touch-manipulation">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )
          })}
        </div>
        {prices && po.total != null && (
          <div className="border-t px-4 py-2 text-sm space-y-0.5 text-right tabular-nums" data-testid="po-totals">
            <p>Subtotal {money(shown.subtotal)}</p>
            <p>VAT {money(shown.vat)}</p>
            {po.delivery_charge > 0 && <p>Delivery {money(po.delivery_charge)}</p>}
            <p className="font-semibold">{notOrdered ? 'Order total' : 'Total'} {money(shown.total)}</p>
            {draft && Math.abs(draft.total - po.total) >= 0.005 && (
              <p className="text-xs text-muted-foreground" data-testid="po-total-before">Before these changes {money(po.total)}</p>
            )}
            {notOrdered && (
              <p className="text-blue-900 pt-1" data-testid="po-not-ordered-total">
                Not ordered, arrived {money(notOrdered.net)} + VAT {money(notOrdered.vat)}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Returns to the supplier once it is booked in (inventory phase 9b): its own lazy file. */}
      {po.status === 'received' && (
        <Suspense fallback={null}>
          <PoReturns po={po} />
        </Suspense>
      )}
      {po.delivery_check && <CheckSummary check={po.delivery_check} />}
      <InvoiceList invoices={po.invoices} prices={prices} />
      {meta?.can_setup && po.status === 'received' && po.price_list?.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center gap-2 text-sm" data-testid="po-price-list">
          <span className="flex-1 min-w-[200px]">
            The invoice differs from the price list on {po.price_list.length} line{po.price_list.length === 1 ? '' : 's'}.
          </span>
          <button type="button" className={btn.outline} onClick={() => setPriceList(true)}>Update the price list</button>
        </div>
      )}

      {canApprove && open && (
        <div className="flex items-center justify-end gap-2 pt-2">
          <span className="text-xs text-muted-foreground">Cancel this order</span>
          <ConfirmDelete big label="Cancel order" confirmLabel="Yes, cancel it" onConfirm={() => cancel.mutate()} />
        </div>
      )}

      {canOrder && markSent && (
        <MarkSentModal po={po} onClose={() => setMarkSent(false)} onSaved={saved => { done(saved); setMarkSent(false) }} />
      )}
      {checkout && <CheckoutCopyModal po={po} onClose={() => setCheckout(false)} />}
      {history && <PoHistoryModal po={po} onOpenPo={id => { setHistory(false); onOpenPo(id) }} onClose={() => setHistory(false)} />}
      {quick && (
        <QuickOrderModal onClose={() => setQuick(false)}
          groups={[{
            key: po.id, name: po.supplier_name,
            lines: po.lines.filter(l => !l.added_on_receipt).map(l => ({ code: l.supplier_code, name: l.product_name || l.item_name, qty: l.qty })),
          }]}
          onCsv={() => api.download(`/purchasing/pos/${poId}/file?format=csv`, `${poNumberLabel(po.number)}-${po.supplier_name.replace(/[^\w-]+/g, '-')}.csv`)} />
      )}
      {/* Kept whoever is on a shared device now: a delivery typed in stays, and Save says who may book it in. */}
      {receiving && <ReceiveForm po={po} meta={meta} onClose={() => setReceiving(false)} onSaved={saved => {
        done(saved); setReceiving(false); qc.invalidateQueries({ queryKey: ['fs-deliveries'] })
        if (meta?.can_setup && saved.price_list?.length) setPriceList(true)
      }} />}
      {meta?.can_setup && priceList && <PriceListModal po={po} onClose={() => setPriceList(false)} onSaved={saved => {
        done(saved); setPriceList(false); qc.invalidateQueries({ queryKey: ['inv-items'] }); qc.invalidateQueries({ queryKey: ['inv-item'] })
      }} />}
      {canApprove && moving && (
        <Suspense fallback={null}>
          <MoveSupplierModal po={po} DayCheck={DayCheck} dayBlocked={dayBlocked} agreedBody={agreedBody} onClose={() => setMoving(false)}
            onMoved={res => { setMoving(false); done(res.po); setSplitDone(res) }} />
        </Suspense>
      )}
      {canApprove && splitting && (
        <SplitPoModal po={po} onClose={() => setSplitting(false)}
          onSplit={res => { setSplitting(false); done(res.po); setSplitDone(res) }} />
      )}
      {picking && editing && (
        <AddPoItemsModal po={po} added={added} onToggle={toggleAdded} onClose={() => setPicking(false)} />
      )}
    </div>
  )
}

/**
 * The three-dot menu at the top right of an order's top card (the office's
 * Purchasing page and the phone's): every row 48 px, closes on a pick, a tap
 * outside or Escape.
 */
function PoMenu({ items }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const onKey = e => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <div className="relative shrink-0 -mr-2">
      <button type="button" onClick={() => setOpen(o => !o)} aria-label="More for this order" aria-haspopup="menu" aria-expanded={open}
        data-testid="po-menu"
        className="w-12 h-12 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted touch-manipulation">
        <MoreVertical className="w-5 h-5" />
      </button>
      {open && (
        <>
          <button type="button" aria-label="Close the menu" className="fixed inset-0 z-30 w-full h-full cursor-default" onClick={() => setOpen(false)} />
          <div role="menu" className="absolute right-0 top-full mt-1 z-40 w-64 max-w-[calc(100vw-2rem)] max-h-[70vh] overflow-y-auto rounded-xl border bg-background shadow-xl py-1"
            data-testid="po-menu-panel">
            {items.map(it => {
              const Icon = it.icon
              return (
                <button key={it.key} type="button" role="menuitem" disabled={it.disabled} data-testid={'po-' + it.key}
                  onClick={() => { setOpen(false); it.onClick() }}
                  className="w-full flex items-center gap-3 min-h-[48px] px-4 text-left text-sm font-medium touch-manipulation hover:bg-muted disabled:opacity-50">
                  <Icon className="w-4 h-4 text-muted-foreground shrink-0" />{it.label}
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

/**
 * Details and history, from the top card's menu: who asked for it, placed,
 * sent and received it and when, and the details the card leaves out (the
 * account number, the supplier's phone, the delivery slot and the driver's
 * phone, the note to the supplier, the orders it was split from or into).
 */
function PoHistoryModal({ po, onOpenPo, onClose }) {
  const at = t => new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
  const via = SENT_VIA.find(v => v.key === po.sent_via)?.label.toLowerCase() || po.sent_via
  const steps = [
    po.requested_by && { key: 'asked', label: 'Asked for', text: 'by ' + po.requested_by },
    { key: 'placed', label: po.no_order ? 'Booked in without an order' : 'Placed', text: at(po.created_at) + (po.created_by ? ' by ' + po.created_by : '') },
    po.sent_at && { key: 'sent', label: 'Sent', text: at(po.sent_at) + (via ? ' (' + via + (po.sent_to ? ' to ' + po.sent_to : '') + ')' : '') },
    po.amended_at && { key: 'changed', label: 'Changed after sending', text: at(po.amended_at) + (po.amended_by ? ' by ' + po.amended_by : '') },
    po.received_at && { key: 'received', label: 'Received', text: at(po.received_at) + (po.received_by ? ' by ' + po.received_by : '') },
    po.status === 'cancelled' && { key: 'cancelled', label: 'Cancelled', text: '' },
  ].filter(Boolean)
  const details = !!(po.account_ref || po.supplier_phone || po.notes || !po.no_order)
  return (
    <Modal title={`${poNumberLabel(po.number)} · ${po.supplier_name}`} onClose={onClose}
      footer={<button type="button" className={btn.outline} onClick={onClose}>Done</button>}>
      <ol className="space-y-3" data-testid="po-history-list">
        {steps.map(x => (
          <li key={x.key} className="flex gap-3" data-testid="po-history-step" data-step={x.key}>
            <span className="mt-1.5 w-2.5 h-2.5 rounded-full bg-primary shrink-0" aria-hidden />
            <span className="text-sm"><span className="font-medium">{x.label}</span>{x.text ? ' ' + x.text : ''}</span>
          </li>
        ))}
      </ol>
      {details && (
        <div className="border-t pt-3 space-y-2 empty:hidden">
          {po.account_ref && <p className="text-sm">Account {po.account_ref}</p>}
          {po.supplier_phone && <p className="text-sm">Phone <a className="underline" href={`tel:${po.supplier_phone}`}>{po.supplier_phone}</a></p>}
          {!po.no_order && <PoDeliveryDetails po={po} />}
          {po.notes && <p className="text-sm rounded-lg bg-muted/50 px-3 py-2">Note to supplier: {po.notes}</p>}
        </div>
      )}
      {(po.split_from_po || po.split_into?.length > 0) && (
        <div className="border-t pt-3 flex flex-wrap items-center gap-2 text-sm">
          {po.split_from_po && (
            <button type="button" className="underline touch-manipulation min-h-[48px]" onClick={() => onOpenPo(po.split_from_po.id)}>
              Split off {poNumberLabel(po.split_from_po.number)} ({fmtDate(po.split_from_po.delivery_date)})
            </button>
          )}
          {po.split_into?.map(x => (
            <button key={x.id} type="button" className="underline touch-manipulation min-h-[48px]" onClick={() => onOpenPo(x.id)}>
              Part moved to {poNumberLabel(x.number)} ({fmtDate(x.delivery_date)})
            </button>
          ))}
        </div>
      )}
    </Modal>
  )
}

function CheckSummary({ check }) {
  const ok = check.packaging_ok && check.damage_ok && check.quality_ok && check.temp_ok
  return (
    <section className={cn('rounded-xl border p-4 space-y-1 text-sm', ok && check.accepted ? 'bg-green-50 border-green-200' : 'bg-amber-50 border-amber-200')}>
      <p className="font-semibold flex items-center gap-2"><Truck className="w-4 h-4" />Delivery check (Food safety)</p>
      <p>{[!check.packaging_ok && 'packaging', !check.damage_ok && 'damage', !check.quality_ok && 'quality', !check.temp_ok && 'temperature'].filter(Boolean).join(', ') ? `Problems: ${[!check.packaging_ok && 'packaging', !check.damage_ok && 'damage', !check.quality_ok && 'quality', !check.temp_ok && 'temperature'].filter(Boolean).join(', ')}` : 'All checks passed'}{check.product_temp_c != null ? ` · ${check.product_temp_c}°C` : ''}</p>
      <p>{check.accepted ? 'Accepted' : 'Not accepted'}{check.corrective_action ? ` · ${check.corrective_action}` : ''}</p>
      <p className="text-xs text-muted-foreground">Recorded {fmtDate(check.delivery_date)}{check.recorded_by ? ` by ${check.recorded_by}` : ''}</p>
    </section>
  )
}

/**
 * The venue's delivery details for this supplier (Suppliers page, per
 * venue, migration 233): the slot, the phone the driver rings, and the
 * driver instructions when the order's own note doesn't already carry them.
 */
function PoDeliveryDetails({ po }) {
  const slot = slotText(po)
  const say = po.driver_instructions && po.driver_instructions !== po.notes ? po.driver_instructions : null
  if (!slot && !po.delivery_phone && !say) return null
  return (
    <div className="text-sm space-y-1" data-testid="po-delivery-details">
      {slot && <p className="flex items-center gap-1.5"><Clock className="w-4 h-4 text-muted-foreground shrink-0" />Delivery slot {slot}</p>}
      {po.delivery_phone && (
        <p className="flex items-center gap-1.5"><Phone className="w-4 h-4 text-muted-foreground shrink-0" />
          Driver rings <a className="underline" href={`tel:${po.delivery_phone}`}>{po.delivery_phone}</a>
        </p>
      )}
      {say && <p className="text-muted-foreground">Driver instructions: {say}</p>}
    </div>
  )
}

/**
 * The supplier's own reference for the order (from their confirmation or
 * website), set when it's marked sent or here later; changed with its own
 * Save, any time but once cancelled. Shown once it exists, or once the
 * order has gone (to add it).
 */
function SupplierRefRow({ po, canEdit, editing, onEdit, onSave, saving, error }) {
  if (editing != null) {
    return (
      <div className="space-y-2" data-testid="po-ref-edit">
        <Field label={`${po.supplier_name}'s order reference`}>
          <input className={inputCls} value={editing} maxLength={100} autoFocus={!IS_TOUCH} data-testid="po-ref-input"
            onChange={e => onEdit(e.target.value)} placeholder="e.g. S043172591" />
        </Field>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn.primary} disabled={saving || editing.trim() === (po.supplier_ref || '')} onClick={onSave} data-testid="po-ref-save">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}Save
          </button>
          <button type="button" className={btn.ghost} onClick={() => onEdit(null)}>Cancel</button>
        </div>
        {po.ref_required && !editing.trim() && po.status !== 'to_send' && (
          <p className="text-xs text-amber-800">{po.supplier_name} orders are kept with their reference: it helps when chasing or checking the invoice.</p>
        )}
        <ErrorNote error={error} />
      </div>
    )
  }
  if (!po.supplier_ref && po.status === 'to_send') return null
  return (
    <div className="flex items-center gap-2 text-sm min-w-0" data-testid="po-ref">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground truncate">Their reference</p>
        {po.supplier_ref
          ? <p className="font-semibold tabular-nums truncate" data-testid="po-ref-value">{po.supplier_ref}</p>
          : <p className="text-muted-foreground">None yet</p>}
      </div>
      {canEdit && (
        <button type="button" className={cn(btn.ghost, 'h-12 shrink-0')} onClick={() => onEdit(po.supplier_ref || '')} data-testid="po-ref-change">
          <Pencil className="w-3.5 h-3.5" />{po.supplier_ref ? 'Change' : 'Add it'}
        </button>
      )}
    </div>
  )
}
