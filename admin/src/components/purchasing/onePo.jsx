// src/components/purchasing/onePo.jsx
//
// One supplier's order. Its state is the sentence under its name, its next step the
// one filled button (Email it, Send it or Book it in), and everything else is behind
// More: changing it, another day, part from another supplier, copies, its history,
// cancelling. Below: what its email is doing, the delivery day and the supplier's
// reference, the lines, and once it is booked in the returns, the delivery check and
// the invoice. ?book=1 is the booking in (receive.jsx), in the order's place.

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Loader2, Plus, Printer, FileText, FileSpreadsheet, Mail, Truck, X, PackageCheck, Send, Repeat, Scissors, Copy, Pencil,
  MoreHorizontal, History, Ban, Clock, Phone,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { Ask, Btn, Chip, ConfirmDelete, ErrorNote, Field, IconBtn, Modal, Note, SaveRow, Section, inputCls } from '@/components/kit'
import {
  QtyStepper, DateButton, StorageBadge, PoStatusBadge, LoadFailed, money, fmtDate, fmtDateLong, printHtml, IS_TOUCH, CodeTag,
} from '@/components/purchasing/shared'
import {
  fitQty, qtyProblem, orderTotals, lineAmounts, fmtNum, poNumberLabel, deliveryDayProblem, bankHolidayNote, nowAt, slotText, outOfStock,
} from '@shared/procurement.js'
import { PriceListModal, InvoiceList } from '@/components/purchasing/invoice'
import { InvoiceCheck, PricesToAdd } from '@/components/purchasing/invoiceCheck'
import { StockBadge } from '@/components/purchasing/stock'
import { SENT_VIA, QuickOrderModal, CheckoutCopyModal, MarkSentModal } from './sendPo'
import { DayCheck, AgreedWith, agreedBody, dayBlocked } from './orderReview'
import { emailMoving, emailLate, whileEmailing, EmailState } from './orderEmail'
import { AddPoItemsModal, SplitPoModal } from './changePo'
import { ReceiveForm, NoOrderBadge, NotOrderedBadge, NewLineBadge, addedAsLine, notOrderedTotals } from './receive'
import { OrdersHead } from './head'
import { RowBtn, Rows, Spinner } from './deliveryParts'
import { checkSays, count, itsNo, lineCame, nearTime, nextStep, orderNo, orderNoIn, orderSays, packWords, when } from './deliveryWords'
import { dropKept, keptFor, readKept } from './receiveKeep'
import { gotIn } from './receiveAgain'

// Returns to the supplier and their credit notes (inventory phase 9b): their own file, loaded when shown.
const PoReturns = lazy(() => import('@/components/purchasing/returns').then(m => ({ default: m.PoReturns })))

const MoveSupplierModal = lazy(() => import('@/components/purchasing/moveSupplier').then(m => ({ default: m.MoveSupplierModal })))

/** onVenue(id): the order's own venue, for the page to work at it too (an order opened from a link may be another's). */
export function PoDetail({ poId, meta, metaError, phone, onBack, onOpenPo, onVenue }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  // Read again every two seconds while its email is on its way, so it says when it has gone or failed.
  const { data: po, isLoading, error } = useQuery({ queryKey: ['purchase-order', poId], queryFn: () => api.get(`/purchasing/pos/${poId}`), refetchInterval: whileEmailing })
  useEffect(() => { if (po?.venue_id) onVenue?.(po.venue_id) }, [po?.venue_id])
  // Changing the order while it waits to be sent: the quantities changed, and the supplier's products
  // being added ({ item, quote, qty }).
  const [editQty, setEditQty] = useState(null)
  const [added, setAdded] = useState([])
  const [linesSaved, setLinesSaved] = useState(false)
  // The window over the page: more, sent, add, split, move, checkout, quick, history, prices.
  const [win, setWin] = useState(null)
  const [askedFor, setAskedFor] = useState(null)   // the credit request just made: opened to send it
  // The question on the page: again (another copy to a supplier who has, or may have, the order), cancel.
  const [ask, setAsk] = useState(null)
  const [busy, setBusy] = useState(null)
  const [fileErr, setFileErr] = useState(null)
  const [splitDone, setSplitDone] = useState(null)
  // A new delivery day the supplier can't make waits here for "Agreed with
  // them" (or is dropped): { date, problem }.
  const [dateAsk, setDateAsk] = useState(null)
  // The supplier's order reference being typed (null = not editing).
  const [refEdit, setRefEdit] = useState(null)
  const top = useRef(null)
  // A window or a question opened from More closes over a row that is gone: the keyboard goes back to More.
  const moreBtn = useRef(null)
  const over = !!win || !!ask
  const wasOver = useRef(false)
  useEffect(() => {
    if (wasOver.current && !over && document.activeElement === document.body) moreBtn.current?.focus({ preventScroll: true })
    wasOver.current = over
  }, [over])
  // Sending, booking in and moving the day: anyone who orders or approves.
  // Changing what is ordered (quantities, split, cancel): approvers only.
  const canOrder = !!meta?.can_order || !!meta?.can_approve
  const canApprove = !!meta?.can_approve
  // Booking in, in the address, so a page loaded again is still there. Once open it stays, whoever is on a
  // shared device now: a delivery typed in stays, and saving says who may book it in.
  const asked = params.get('book') === '1'
  const mayBook = canOrder && ['sent', 'received'].includes(po?.status)
  const wasBooking = useRef(false)
  if (!asked) wasBooking.current = false
  else if (mayBook) wasBooking.current = true
  const receiving = asked && wasBooking.current && !!po
  const openedHere = useRef(false)
  const book = () => { openedHere.current = true; setParams(p => { const n = new URLSearchParams(p); n.set('book', '1'); return n }) }
  const stopBooking = () => {
    if (openedHere.current) { openedHere.current = false; navigate(-1) }
    else setParams(p => { const n = new URLSearchParams(p); n.delete('book'); return n }, { replace: true })
  }
  const was = useRef(receiving)
  useEffect(() => {
    if (was.current && !receiving) top.current?.scrollIntoView({ block: 'start' })
    was.current = receiving
  }, [receiving])
  // What was typed for it on this device and never saved.
  const [thrown, setThrown] = useState(0)
  const kept = useMemo(() => (po && !receiving && ['sent', 'received'].includes(po.status) ? keptFor(po) : null), [po, receiving, thrown])
  // Booked in, or corrected, since: theirs stays, what was typed here goes, and that is said once. A save of our own
  // that got there after all, though its answer never came, leaves only what was changed after it to say (`later`).
  const [passed, setPassed] = useState(null)
  useEffect(() => {
    const k = po && !receiving ? readKept(poId) : null
    if (!k || keptFor(po)) return
    dropKept(poId)
    const own = gotIn(po, k.sent?.body)
    if (po.status === 'received' && (!own || k.later)) setPassed({ at: k.at, own, corrected: String(k.stamp).startsWith('received') })
  }, [po, poId, receiving])

  const done = saved => {
    qc.setQueryData(['purchase-order', poId], saved)
    qc.invalidateQueries({ queryKey: ['purchase-orders'] })
  }
  // Not waited for: what went wrong is said at once, also with no connection.
  const readAgain = () => { qc.invalidateQueries({ queryKey: ['purchase-order', poId] }) }
  const send = useMutation({ mutationFn: () => api.post(`/purchasing/pos/${poId}/send`), onSuccess: done, onError: readAgain })
  const cancel = useMutation({ mutationFn: () => api.post(`/purchasing/pos/${poId}/cancel`), onSuccess: saved => { done(saved); setAsk(null) } })
  const patch = useMutation({ mutationFn: body => api.patch(`/purchasing/pos/${poId}`, body), onSuccess: saved => { done(saved); setDateAsk(null) } })
  const saveRef = useMutation({
    mutationFn: ref => api.patch(`/purchasing/pos/${poId}`, { supplier_ref: ref }),
    onSuccess: saved => { done(saved); setRefEdit(null) },
  })
  useUnsavedWork(!!dateAsk?.with)
  const changeDate = d => {
    if (!d || d === po.delivery_date) return
    patch.reset()
    const problem = deliveryDayProblem(po, d, nowAt(po.timezone), po.supplier_name)
    if (problem) setDateAsk({ date: d, problem, with: '' })
    else { setDateAsk(null); patch.mutate({ delivery_date: d }) }
  }
  const saveQty = useMutation({
    mutationFn: () => api.put(`/purchasing/pos/${poId}/lines`, {
      lines: Object.entries(editQty).filter(([id, qty]) => po.lines.some(l => l.id === id && l.qty !== qty)).map(([id, qty]) => ({ id, qty })),
      add: added.filter(x => x.qty > 0).map(x => ({ quote_id: x.quote.id, qty: x.qty })),
    }),
    onSuccess: saved => { done(saved); setEditQty(null); setAdded([]); setLinesSaved(true) },
  })
  const startEdit = pick => {
    saveQty.reset()
    setLinesSaved(false)
    setEditQty({})
    setAdded([])
    setWin(pick ? 'add' : null)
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

  // The phone's pages have no question of their own when something typed would go (leaveGuard.jsx).
  const changed = editQty != null && !!po && (added.some(x => x.qty > 0) || po.lines.some(l => editQty[l.id] != null && editQty[l.id] !== l.qty))
  const back = <Btn onClick={() => (phone && changed ? setAsk('leave') : leave(onBack))} data-testid="po-back">All orders</Btn>
  if (!po || (asked && !receiving && !meta)) return <div className={cn(phone && 'p-3')}><OrdersHead title="Order">{back}</OrdersHead>{isLoading || (po && !metaError) ? <Spinner /> : <LoadFailed error={error || metaError} />}</div>

  const onReceived = saved => {
    done(saved)
    stopBooking()
    qc.invalidateQueries({ queryKey: ['fs-deliveries'] })
    qc.invalidateQueries({ queryKey: ['po-returns', saved.id] })   // how many can go back follows how many came
    if (meta?.can_setup && saved.price_list?.length) setWin('prices')
  }
  if (receiving) return <div className={cn(phone && 'p-3')}><ReceiveForm po={po} meta={meta} phone={phone} onClose={stopBooking} onSaved={onReceived} /></div>

  const now = nowAt(po.timezone)
  const prices = !!po.show_prices
  // What arrived but wasn't ordered, at the invoice's prices: shown under
  // the order's own totals, which stay as ordered.
  const notOrdered = prices ? notOrderedTotals(po.lines) : null
  const open = ['to_send', 'sent'].includes(po.status)
  const editing = editQty != null
  // While changing the order, the totals it will come to.
  const editedQty = l => (editQty[l.id] == null || editQty[l.id] === l.qty ? l.qty : fitQty(editQty[l.id], l))
  const draft = editing && prices && po.total != null ? orderTotals([
    ...po.lines.filter(l => !l.added_on_receipt).map(l => ({ price: l.price, vat_rate: l.vat_rate, qty: editedQty(l) })),
    ...added.map(x => ({ price: x.quote.price, vat_rate: x.quote.vat_rate, qty: fitQty(x.qty, x.quote) })),
  ], po.delivery_charge) : null
  const shown = draft || po
  // An item that came without being ordered is shown as it came, at what the invoice charges.
  const shownAs = l => (l.added_on_receipt || (po.no_order && l.invoice_price != null) ? addedAsLine(l) : l)
  const noPrice = po.lines.some(l => l.price_missing)
  const packName = l => packWords(l.pack_label).split(',')[0].toLowerCase()

  // The next step, and the other way when there are two (deliveryWords.js).
  const step = canOrder && !editing ? nextStep(po) : {}
  const stepBtn = (what, main) => {
    if (!what) return null
    const at = { kind: main ? 'main' : 'plain', className: cn(phone && 'w-full') }
    if (what === 'book') return <Btn {...at} onClick={book} data-testid="po-book"><PackageCheck className="w-4 h-4" />{kept ? 'Carry on booking in' : 'Book it in'}</Btn>
    if (what === 'email') {
      return (
        <Btn {...at} busy={send.isPending} onClick={() => (step.ask ? setAsk('again') : send.mutate())} data-testid="po-email-it">
          <Mail className="w-4 h-4" />{po.email?.status === 'failed' || step.ask ? 'Email it again' : 'Email it to ' + po.supplier_name}
        </Btn>
      )
    }
    return <Btn {...at} onClick={() => setWin('sent')} data-testid="po-send"><Send className="w-4 h-4" />{!main ? 'Send it another way' : step.ask ? 'Mark as sent' : emailLate(po) ? 'Send it another way' : 'Send it'}</Btn>
  }

  const pick = (key, icon, title, onClick, x = {}) => ({ key, icon, title, onClick, ...x })
  const copies = prices ? '' : 'Without prices.'
  const more = [
    { title: 'Change it', rows: canApprove && open ? [
      ...(po.status === 'to_send' ? [
        pick('change', Pencil, 'Change quantities', () => startEdit(false)),
        pick('add-items', Plus, 'Add items', () => startEdit(true)),
      ] : []),
      pick('split', Scissors, 'Split for another day', () => setWin('split'), { hint: 'Part of it on a second order from ' + po.supplier_name + '.' }),
      pick('move-supplier', Truck, 'Order part from another supplier', () => setWin('move')),
    ] : [] },
    { title: 'Send or copy it', rows: [
      ...(canOrder && po.status === 'sent' && po.supplier_email ? [pick('again', Repeat, 'Email it again', () => setAsk('again'), { hint: 'To ' + po.supplier_email + '.', disabled: send.isPending || emailMoving(po) || emailLate(po) })] : []),
      ...(po.no_order ? [] : [
        pick('print', Printer, 'Print', () => file('html'), { hint: copies, disabled: !!busy }),
        pick('pdf', FileText, 'PDF', () => file('pdf'), { hint: copies, disabled: !!busy }),
        pick('excel', FileSpreadsheet, 'Excel', () => file('xlsx'), { hint: copies, disabled: !!busy }),
        pick('quick-order', Copy, 'Codes for quick order', () => setWin('quick'), { hint: 'To paste into their website or app.' }),
        pick('checkout', Copy, 'Delivery details to copy', () => setWin('checkout'), { hint: 'For their website\'s checkout.' }),
      ]),
    ] },
    { title: 'About it', rows: [
      ...(canOrder && po.status === 'received' ? [pick('correct', PackageCheck, 'Correct the delivery', book, { hint: 'What came, the temperatures and the checks.' })] : []),
      pick('history', History, 'Details and history', () => setWin('history')),
      ...(canApprove && open ? [pick('cancel', Ban, 'Cancel the order', () => { cancel.reset(); setAsk('cancel') }, { danger: true })] : []),
    ] },
  ].filter(g => g.rows.length)

  const holiday = !dateAsk && open && bankHolidayNote(po, po.delivery_date, po.supplier_name)
  return (
    <div className={cn('space-y-4 scroll-mt-4', phone && 'p-3')} data-testid="po-page" ref={top}>
      <OrdersHead title={po.supplier_name + ', ' + itsNo(po)} says={orderSays(po, now)}>
        {back}
        {!editing && <Btn ref={moreBtn} onClick={() => setWin('more')} data-testid="po-menu"><MoreHorizontal className="w-4 h-4" />More</Btn>}
        {stepBtn(step.other, false)}
        {stepBtn(step.main, true)}
      </OrdersHead>

      {ask === 'cancel' && canApprove && open && (
        <Ask title={`Cancel ${orderNoIn(po.number)} to ${po.supplier_name}?`} testid="po-cancel"
          text={po.status === 'sent' || po.sent_at ? `${po.supplier_name} already has it, and we don't tell them. Ring them too${po.supplier_phone ? ' on ' + po.supplier_phone : ''}.` : 'It hasn\'t gone to them, and won\'t.'}
          yes="Yes, cancel the order" no="Keep it" busy={cancel.isPending} error={cancel.error} onYes={() => cancel.mutate()} onNo={() => setAsk(null)} />
      )}
      {ask === 'leave' && changed && (
        <Ask title="Leave without saving?" testid="po-leave" text="The quantities you changed are lost." yes="Yes, leave" no="Keep editing" onYes={onBack} onNo={() => setAsk(null)} />
      )}
      {ask === 'again' && canOrder && open && !emailMoving(po) && (
        <Ask title={`Email ${orderNoIn(po.number)} to ${po.supplier_name} again?`} testid="po-email-again"
          text={step.ask ? 'They may already have it. Ask them first, or they could deliver it twice.' : 'They already have this order. A second copy could be taken for a second order.'}
          yes="Yes, email it again" danger={false} busy={send.isPending} onYes={() => { setAsk(null); send.mutate() }} onNo={() => setAsk(null)} />
      )}
      {!meta && metaError && <LoadFailed error={metaError} />}
      <ErrorNote error={send.error || fileErr} />
      {busy && <p className="text-sm text-muted-foreground flex items-center gap-2" role="status"><Loader2 className="w-4 h-4 animate-spin" />{busy === 'html' ? 'Getting it ready to print' : 'Making the file'}</p>}
      {(po.email?.status !== 'sent' || (po.status === 'sent' && po.sent_via === 'email')) && <EmailState po={po} />}
      {passed && (
        <Note tone="late" testid="po-passed">
          {passed.own
            ? <>Your last try got there: {passed.corrected ? 'the correction is saved' : 'it is booked in'}. What you changed after it isn&apos;t saved: correct the delivery, behind More, if it should be.</>
            : <>{passed.corrected ? 'It was corrected' : 'It was booked in'} after it was typed here, {nearTime(passed.at, now, po.timezone)}. What was typed here isn&apos;t saved: this is what {po.received_by || 'somebody else'} booked in.</>}
        </Note>
      )}
      {kept && canOrder && (
        <Note tone="info" testid="po-kept">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex-1 min-w-[14rem]">
              {`${po.status === 'received' ? 'A correction' : 'Booking it in'} was started on this device ${nearTime(kept.at, now, po.timezone)}, and is still here.`}
            </span>
            {po.status === 'received' && <Btn className="text-foreground" onClick={book}>Carry on</Btn>}
            <ConfirmDelete text="Throw away" label="Throw away" confirmLabel="Yes, throw it away" onConfirm={() => { dropKept(poId); setThrown(n => n + 1) }} />
          </div>
        </Note>
      )}
      {po.ref_also_on?.length > 0 && (
        <Note testid="po-ref-also">
          Their reference {po.supplier_ref} is also on {po.ref_also_on.map(x => `${orderNoIn(x.number)} (${fmtDate(x.delivery_date)})`).join(', ')}. Check it was typed for the right order.
        </Note>
      )}
      {po.amended_at && po.status === 'to_send' && !emailMoving(po) && (
        <Note testid="po-amended">It was changed after it was sent, {nearTime(po.amended_at, now, po.timezone)}{po.amended_by ? ` by ${po.amended_by}` : ''}. {po.supplier_name} still has the old copy: send them this one.</Note>
      )}
      {splitDone && <SplitResult res={splitDone} po={po} onOpenPo={onOpenPo} />}

      {/* The day, the supplier's own reference and the status. The rest is behind More. */}
      <div className="rounded-xl border bg-background p-4 space-y-3" data-testid="po-top">
        <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
          <div className="space-y-1">
            <p className="text-[13px] text-muted-foreground">{po.no_order ? 'Arrived' : 'Delivery day'}</p>
            {open && canOrder
              ? <DateButton value={po.delivery_date} min={po.today} onChange={changeDate} label="Delivery day" disabled={patch.isPending} />
              : <p className="font-semibold min-h-[48px] flex items-center">{fmtDateLong(po.delivery_date)}</p>}
          </div>
          <SupplierRefRow po={po} canEdit={canOrder && po.status !== 'cancelled'} editing={refEdit} onEdit={v => { saveRef.reset(); setRefEdit(v) }} mutation={saveRef} />
          <div className="space-y-1">
            <p className="text-[13px] text-muted-foreground">Status</p>
            <p className="min-h-[48px] flex items-center gap-2"><PoStatusBadge status={po.status} big />{po.no_order && <NoOrderBadge />}</p>
          </div>
        </div>
        {!dateAsk && <ErrorNote error={patch.error} />}
        {dateAsk && (
          <Note tone={dateAsk.problem.code === 'past' ? 'late' : 'due'}>
            <div className="space-y-3" data-testid="po-date-problem" data-problem={dateAsk.problem.code}>
              <p>{dateAsk.problem.message}.{dateAsk.problem.code !== 'closed' && bankHolidayNote(po, dateAsk.date, po.supplier_name) ? ` ${bankHolidayNote(po, dateAsk.date, po.supplier_name)}.` : ''}</p>
              {dateAsk.problem.code !== 'past' && (
                <AgreedWith value={dateAsk.with} supplierName={po.supplier_name} onChange={v => setDateAsk(a => ({ ...a, with: v }))} />
              )}
              <ErrorNote error={patch.error} />
              <div className="flex flex-wrap gap-2">
                {dateAsk.problem.code !== 'past' && (
                  <Btn kind="next" className="text-foreground !h-auto min-h-[48px] !shrink py-2 text-left" busy={patch.isPending} data-testid="po-date-agreed"
                    onClick={() => patch.mutate({ delivery_date: dateAsk.date, ...agreedBody(dateAsk, dateAsk.problem) })}>
                    Agreed with {po.supplier_name}: move it to {fmtDate(dateAsk.date)}
                  </Btn>
                )}
                <Btn className="text-foreground" disabled={patch.isPending} onClick={() => { patch.reset(); setDateAsk(null) }}>Keep {fmtDate(po.delivery_date)}</Btn>
              </div>
            </div>
          </Note>
        )}
        {!dateAsk && po.day_agreed_at && (
          <p className="text-sm text-muted-foreground" data-testid="po-day-agreed">
            {po.day_agreed_for}. {po.day_agreed_by || 'Someone'} said it was agreed{po.day_agreed_with ? ` with ${po.day_agreed_with}` : ''} on {when(po.day_agreed_at)}.
          </p>
        )}
        {holiday && <p className="text-sm text-amber-800" data-testid="po-day-holiday">{holiday}.</p>}
      </div>

      <Section title={po.no_order ? 'What came' : 'What was ordered'} bodyClass="p-0 space-y-0"
        hint={editing ? `Set an item to 0 to take it off. Add items brings in other products from ${po.supplier_name}.` : null}
        actions={editing ? <Btn disabled={saveQty.isPending} onClick={() => setWin('add')} data-testid="po-add-more"><Plus className="w-4 h-4" />Add items</Btn>
          : linesSaved && <span role="status"><Chip tone="done">Saved</Chip></span>}>
        <div className="divide-y">
          {po.lines.map(l => (
            <div key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3" data-testid="po-line">
              <div className="flex-1 min-w-[150px]">
                <p className="text-sm font-semibold">{l.item_name} <StorageBadge storage={l.storage} />{l.added_on_receipt && <NotOrderedBadge />}</p>
                {l.product_name && l.product_name !== l.item_name && <p className="text-[13px]">{l.product_name}</p>}
                <p className="text-[13px] text-muted-foreground">{packWords(l.pack_label)} <CodeTag code={l.supplier_code} /></p>
                {!editing && <p className="text-sm tabular-nums" data-testid="po-line-qty"><strong className="text-base">{fmtNum(shownAs(l).qty)}</strong> × {prices && l.price != null && !l.price_missing ? money(shownAs(l).price) : packName(l)}</p>}
                {open && !l.added_on_receipt && outOfStock(l, po.delivery_date) && (
                  <p className="mt-0.5" data-testid="po-line-stock"><StockBadge quote={l} date={po.delivery_date} /></p>
                )}
                {l.invoice_name && (l.invoice_name !== l.product_name || (prices && l.invoice_price != null && Math.abs(l.invoice_price - l.price) >= 0.005)) && (
                  <p className="text-[13px]">On the invoice as {l.invoice_name}{prices && l.invoice_price != null ? ` at ${money(l.invoice_price)}` : ''}</p>
                )}
                {l.receive_status && l.receive_status !== 'ok' && !l.added_on_receipt && <p className="text-[13px] text-amber-800">{lineCame(l)}</p>}
                {editing && !((editQty[l.id] ?? l.qty) > 0) && <p className="text-[13px] text-red-700">Comes off the order when you save</p>}
                {editing && (editQty[l.id] ?? l.qty) !== l.qty && qtyProblem(editQty[l.id], l) && (
                  <p className="text-[13px] text-amber-800" data-testid="po-line-qty-problem">
                    {qtyProblem(editQty[l.id], l)}: will order {fmtNum(fitQty(editQty[l.id], l))}
                  </p>
                )}
              </div>
              {editing && (
                <QtyStepper value={editQty[l.id] ?? l.qty} onChange={v => setEditQty(e => ({ ...e, [l.id]: v }))} label={l.item_name} disabled={saveQty.isPending}
                  step={l.order_multiple || 1} min={l.min_qty || 0} />
              )}
              {prices && l.price_missing && !editing && <span className="text-sm text-muted-foreground" data-testid="po-line-no-price">No price yet</span>}
              {prices && l.price != null && !l.price_missing && (
                <span className="w-24 text-right text-sm font-semibold tabular-nums">
                  {money(lineAmounts(editing && !l.added_on_receipt ? { ...l, qty: editedQty(l) } : shownAs(l)).net)}
                </span>
              )}
              {editing && added.length > 0 && <span className="hidden sm:block w-12 shrink-0" aria-hidden="true" />}
            </div>
          ))}
          {editing && added.map(x => {
            const problem = qtyProblem(x.qty, x.quote)
            return (
              <div key={x.quote.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 bg-emerald-50" data-testid="po-new-line">
                <div className="flex-1 min-w-[150px]">
                  <p className="text-sm font-semibold">{x.item.name} <StorageBadge storage={x.item.storage} /><NewLineBadge /></p>
                  {x.quote.product_name && <p className="text-[13px]">{x.quote.product_name}</p>}
                  <p className="text-[13px] text-muted-foreground">{packWords(x.quote.pack_label)} <CodeTag code={x.quote.supplier_code} /></p>
                  {problem && <p className="text-[13px] text-amber-800">{problem}: will order {fmtNum(fitQty(x.qty, x.quote))}</p>}
                </div>
                <QtyStepper value={x.qty} step={x.quote.order_multiple || 1} min={x.quote.min_qty || 0} onChange={v => setAddedQty(x.quote.id, v)} label={x.item.name} disabled={saveQty.isPending} />
                {prices && x.quote.price != null && (
                  <span className="w-24 text-right text-sm tabular-nums">
                    {money(lineAmounts({ price: x.quote.price, vat_rate: x.quote.vat_rate, qty: fitQty(x.qty, x.quote) }).net)}
                  </span>
                )}
                <IconBtn icon={X} label={`Don't add ${x.item.name}`} disabled={saveQty.isPending} onClick={() => toggleAdded(x.item, x.quote)} />
              </div>
            )
          })}
        </div>
        {prices && po.total != null && (
          <div className="border-t px-4 py-3 text-sm space-y-0.5 text-right tabular-nums" data-testid="po-totals">
            <p>Before VAT {money(shown.subtotal)}</p>
            <p>VAT {money(shown.vat)}</p>
            {po.delivery_charge > 0 && <p>Delivery {money(po.delivery_charge)}</p>}
            <p className="font-bold text-base">{notOrdered ? 'Order total' : noPrice ? 'Total so far' : 'Total'} {money(shown.total)}</p>
            {draft && Math.abs(draft.total - po.total) >= 0.005 && (
              <p className="text-[13px] text-muted-foreground" data-testid="po-total-before">Before these changes {money(po.total)}</p>
            )}
            {notOrdered && (
              <p className="pt-1" data-testid="po-not-ordered-total">
                Not ordered, but came {money(notOrdered.net)} + VAT {money(notOrdered.vat)}
              </p>
            )}
          </div>
        )}
        {editing && (
          <div className="border-t px-4 py-3">
            <SaveRow dirty={changed} mutation={saveQty} onSave={() => saveQty.mutate()} label="Save changes" testid="po-lines-save">
              <Btn disabled={saveQty.isPending} onClick={cancelEdit}>Cancel</Btn>
            </SaveRow>
          </div>
        )}
      </Section>

      {po.status === 'received' && !editing && <PricesToAdd po={po} mayAdd={canOrder} onSaved={() => { qc.invalidateQueries({ queryKey: ['purchase-order', po.id] }); qc.invalidateQueries({ queryKey: ['purchase-orders'] }) }} />}
      {po.status === 'received' && <InvoiceCheck po={po} mayAsk={canOrder} maySend={!!meta?.can_approve} onAsked={made => {
        setAskedFor(made.id)
        qc.invalidateQueries({ queryKey: ['purchase-order', po.id] })
        for (const k of ['po-returns', 'returns']) qc.invalidateQueries({ queryKey: [k] })
      }} />}
      {/* Returns to the supplier once it is booked in (inventory phase 9b): its own lazy file. */}
      {po.status === 'received' && (
        <Suspense fallback={null}>
          <PoReturns po={po} open={askedFor} onOpened={() => setAskedFor(null)} />
        </Suspense>
      )}
      {po.delivery_check && <CheckSummary check={po.delivery_check} />}
      <InvoiceList invoices={po.invoices} prices={prices} />
      {meta?.can_setup && po.status === 'received' && po.price_list?.length > 0 && (
        <Note testid="po-price-list">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex-1 min-w-[200px]">The invoice differs from the price list on {count(po.price_list.length, 'item')}.</span>
            <Btn className="text-foreground" onClick={() => setWin('prices')}>Update the price list</Btn>
          </div>
        </Note>
      )}

      {win === 'more' && (
        <Modal title={po.supplier_name + ', ' + itsNo(po)} onClose={() => setWin(null)} dirty={false}>
          <div className="space-y-5" data-testid="po-menu-panel">
            {more.map(g => (
              <div key={g.title} className="space-y-2">
                <h3 className="text-sm font-semibold">{g.title}</h3>
                <Rows>
                  {g.rows.map(r => (
                    <RowBtn key={r.key} icon={r.icon} title={r.title} hint={r.hint} danger={r.danger} disabled={r.disabled} data-testid={'po-' + r.key}
                      onClick={() => { setWin(null); r.onClick() }} />
                  ))}
                </Rows>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {canOrder && po.status === 'to_send' && ['sent', 'sent-quick', 'sent-checkout'].includes(win) && (
        <MarkSentModal po={po} file={file} busy={busy} fileError={fileErr} onQuick={() => setWin('sent-quick')} onCheckout={() => setWin('sent-checkout')}
          onClose={() => setWin(null)} onSaved={saved => { done(saved); setWin(null) }} />
      )}
      {['checkout', 'sent-checkout'].includes(win) && <CheckoutCopyModal po={po} onClose={() => setWin(win === 'checkout' ? null : 'sent')} />}
      {['quick', 'sent-quick'].includes(win) && (
        <QuickOrderModal onClose={() => setWin(win === 'quick' ? null : 'sent')}
          groups={[{
            key: po.id, name: po.supplier_name, layout: po.quick_order,
            lines: po.lines.filter(l => !l.added_on_receipt).map(l => ({ code: l.supplier_code, name: l.product_name || l.item_name, pack: l.pack_label, qty: l.qty })),
          }]}
          onCsv={g => api.download(`/purchasing/pos/${poId}/file?format=csv`, `${poNumberLabel(po.number)}-${po.supplier_name.replace(/[^\w-]+/g, '-')}.${g.file.ext}`)} />
      )}
      {win === 'history' && <PoHistoryModal po={po} onOpenPo={id => { setWin(null); onOpenPo(id) }} onClose={() => setWin(null)} />}
      {meta?.can_setup && win === 'prices' && po.price_list?.length > 0 && <PriceListModal po={po} onClose={() => setWin(null)} onSaved={saved => {
        done(saved); setWin(null); qc.invalidateQueries({ queryKey: ['inv-items'] }); qc.invalidateQueries({ queryKey: ['inv-item'] })
      }} />}
      {canApprove && win === 'move' && (
        <Suspense fallback={null}>
          <MoveSupplierModal po={po} DayCheck={DayCheck} dayBlocked={dayBlocked} agreedBody={agreedBody} onChanged={readAgain} onClose={() => { setWin(null); readAgain() }}
            onMoved={res => { setWin(null); done(res.po); setSplitDone(res) }} />
        </Suspense>
      )}
      {canApprove && win === 'split' && (
        <SplitPoModal po={po} onChanged={readAgain} onClose={() => { setWin(null); readAgain() }}
          onSplit={res => { setWin(null); done(res.po); setSplitDone(res) }} />
      )}
      {win === 'add' && editing && (
        <AddPoItemsModal po={po} added={added} onToggle={toggleAdded} onClose={() => setWin(null)} />
      )}
    </div>
  )
}

/** What came of moving part of an order: the second order, and where each of the two is now. */
function SplitResult({ res, po, onOpenPo }) {
  const other = res.new_po
  return (
    <Note tone="done" testid="po-split-done">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex-1 min-w-[200px]">Part of it is now {orderNoIn(other.number)}{other.supplier_id !== po.supplier_id ? ` from ${other.supplier_name}` : ''}, for {fmtDate(other.delivery_date)}.</span>
          <Btn className="text-foreground" onClick={() => onOpenPo(other.id)}>Open {orderNoIn(other.number)}</Btn>
        </div>
        {res.results.map(r => {
          const second = r.id === other.id
          return (
            <p key={r.id} className={cn(r.error && 'text-red-700')}>
              {orderNo(second ? other.number : po.number)}{' '}
              {r.queued ? 'is being emailed to the supplier' : r.error ? `wasn't emailed (${r.error}). Send it again` : second ? 'waits under To send. Open it to send it' : 'waits under To send. Send it again'}.
              {r.below_minimum ? ` It is below ${second ? other.supplier_name : po.supplier_name}'s minimum order.` : ''}
            </p>
          )
        })}
        {!res.was_sent && !res.results.length && <p>Both wait under To send.</p>}
      </div>
    </Note>
  )
}

/**
 * Details and history, behind More: who asked for it, ordered, sent and booked
 * it in and when, and the details the page leaves out (the account number, the
 * supplier's phone, the delivery slot and the driver's phone, the note to the
 * supplier, the orders it was split from or into).
 */
function PoHistoryModal({ po, onOpenPo, onClose }) {
  const via = SENT_VIA.find(v => v.key === po.sent_via)?.label.toLowerCase() || po.sent_via
  const steps = [
    po.requested_by && { key: 'asked', label: 'Asked for', text: 'by ' + po.requested_by },
    { key: 'placed', label: po.no_order ? 'Booked in without an order' : 'Ordered', text: when(po.created_at) + (po.created_by ? ' by ' + po.created_by : '') },
    po.sent_at && { key: 'sent', label: 'Sent', text: when(po.sent_at) + (via ? ' (' + via + (po.sent_to ? ' to ' + po.sent_to : '') + ')' : '') },
    po.amended_at && { key: 'changed', label: 'Changed after sending', text: when(po.amended_at) + (po.amended_by ? ' by ' + po.amended_by : '') },
    po.received_at && { key: 'received', label: 'Booked in', text: when(po.received_at) + (po.received_by ? ' by ' + po.received_by : '') },
    po.status === 'cancelled' && { key: 'cancelled', label: 'Cancelled', text: po.cancelled_at ? when(po.cancelled_at) + (po.cancelled_by ? ' by ' + po.cancelled_by : '') : '' },
  ].filter(Boolean)
  const details = !!(po.account_ref || po.supplier_phone || po.notes || !po.no_order)
  return (
    <Modal title={`${po.supplier_name}, ${itsNo(po)}`} onClose={onClose} dirty={false} footer={<Btn onClick={onClose}>Close</Btn>}>
      <ol className="space-y-3" data-testid="po-history-list">
        {steps.map(x => (
          <li key={x.key} className="text-sm" data-testid="po-history-step" data-step={x.key}>
            <span className="font-semibold">{x.label}</span>{x.text ? ' ' + x.text : ''}
          </li>
        ))}
      </ol>
      <p className="text-sm text-muted-foreground">For {po.venue_name}.{po.no_order ? '' : ` On paper it is ${poNumberLabel(po.number)}.`}</p>
      {details && (
        <div className="border-t pt-3 space-y-2">
          {po.account_ref && <p className="text-sm">Your account with them is {po.account_ref}.</p>}
          {po.supplier_phone && <p className="text-sm">Their phone is <a className="underline" href={`tel:${po.supplier_phone}`}>{po.supplier_phone}</a>.</p>}
          {!po.no_order && <PoDeliveryDetails po={po} />}
          {po.notes && <p className="text-sm">Note to them: {po.notes}</p>}
        </div>
      )}
      {(po.split_from_po || po.split_into?.length > 0) && (
        <div className="border-t pt-3 flex flex-wrap items-center gap-2">
          {po.split_from_po && <Btn onClick={() => onOpenPo(po.split_from_po.id)}>Split off {orderNoIn(po.split_from_po.number)} ({fmtDate(po.split_from_po.delivery_date)})</Btn>}
          {po.split_into?.map(x => <Btn key={x.id} onClick={() => onOpenPo(x.id)}>Part moved to {orderNoIn(x.number)} ({fmtDate(x.delivery_date)})</Btn>)}
        </div>
      )}
    </Modal>
  )
}

function CheckSummary({ check }) {
  const says = checkSays(check)
  return (
    <Section title="Delivery check" hint={`Kept in Food safety for ${fmtDate(check.delivery_date)}${check.recorded_by ? ', recorded by ' + check.recorded_by : ''}.`} testid="po-check"
      actions={<Chip tone={says.ok ? 'done' : 'late'}>{says.ok ? 'All fine' : 'A problem'}</Chip>}>
      <p className="text-sm">{says.text}</p>
    </Section>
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
      {slot && <p className="flex items-center gap-1.5"><Clock className="w-4 h-4 text-muted-foreground shrink-0" />They deliver {slot}</p>}
      {po.delivery_phone && (
        <p className="flex items-center gap-1.5"><Phone className="w-4 h-4 text-muted-foreground shrink-0" />
          The driver rings <a className="underline" href={`tel:${po.delivery_phone}`}>{po.delivery_phone}</a>
        </p>
      )}
      {say && <p>For the driver: {say}</p>}
    </div>
  )
}

/**
 * The supplier's own reference for the order (from their confirmation or
 * website), set when it's marked sent or here later; changed with its own
 * Save, any time but once cancelled. Shown once it exists, or once the
 * order has gone (to add it).
 */
function SupplierRefRow({ po, canEdit, editing, onEdit, mutation }) {
  if (editing != null) {
    return (
      <div className="space-y-2 w-full max-w-md" data-testid="po-ref-edit">
        <Field label={`${po.supplier_name}'s order reference`}>
          <input className={inputCls} value={editing} maxLength={100} autoFocus={!IS_TOUCH} disabled={mutation.isPending} data-testid="po-ref-input"
            onChange={e => onEdit(e.target.value)} placeholder="e.g. S043172591" />
        </Field>
        {po.ref_required && !editing.trim() && po.status !== 'to_send' && (
          <p className="text-[13px] text-amber-800">{po.supplier_name} orders are kept with their reference. It helps when chasing one or checking the invoice.</p>
        )}
        <SaveRow dirty={editing.trim() !== (po.supplier_ref || '')} mutation={mutation} onSave={() => mutation.mutate(editing.trim())} testid="po-ref-save">
          <Btn disabled={mutation.isPending} onClick={() => onEdit(null)}>Cancel</Btn>
        </SaveRow>
      </div>
    )
  }
  if (!po.supplier_ref && po.status === 'to_send') return null
  return (
    <div className="space-y-1 min-w-0" data-testid="po-ref">
      <p className="text-[13px] text-muted-foreground">Their reference</p>
      <div className="flex items-center gap-1 min-h-[48px]">
        {po.supplier_ref
          ? <p className="font-semibold tabular-nums break-words min-w-0" data-testid="po-ref-value">{po.supplier_ref}</p>
          : <p className="text-sm text-muted-foreground">None yet</p>}
        {canEdit && <Btn kind="quiet" onClick={() => onEdit(po.supplier_ref || '')} data-testid="po-ref-change">{po.supplier_ref ? 'Change' : 'Add it'}</Btn>}
      </div>
    </div>
  )
}
