// src/components/vouchers/VoucherDrawer.jsx
//
// One voucher (gift vouchers step V2; ?voucher=<id> on the Gift vouchers
// page): what is left and until when, where it can be spent, how it was
// sold, the people on it (emails as hints), what can be done to it now, and
// its history (GET /api/vouchers/:id/history), oldest first with the balance
// after each row. The code is never shown here: its last 4 only. What is
// left reads as the list does (leftWords(): "left of £50", or "left (sold
// for £25)" above its face value). Drawn into document.body (createPortal),
// so it covers the window and the shell's menu button.
//
// Actions, each in its own panel with a second tap to confirm (design rule
// 6), and the typed word for cancel and forget:
//   Manage           extend (a later day; an expired voucher gets back what
//                    expired and hasn't been spent since), change the
//                    recipient, a new code (shown once: it stays on screen
//                    until it is put away, and closing the drawer asks first)
//   owner or admin   adjust (a minus past what is left records the rest as
//                    lost; it can settle a till's Other voucher payment),
//                    put on hold / take off hold, cancel, forget the buyer or
//                    the recipient
//   Manage, step V4  Print on A4 or A6 (GET /api/vouchers/:id/print): the
//                    print page in a hidden frame and the browser's print
//                    dialog (which can save a PDF), or a PDF from the server;
//                    the printout shows the code, and each print is kept in
//                    the voucher's history
// Which ones a voucher allows is actionProblem() (shared/vouchers.js), the
// API's own rule; the API's gates are the real check. A printed card shows
// its batch (Printed cards, ?batch=).
//
// Its sale (W1 review fixes): a voucher bought on the website or issued from
// the office opens its sale on the Sales tab (onOpenSale), where its refunds
// and card disputes are, unless that sale is the page under the drawer
// (saleOpen). The drawer's actions refresh that sale's page too.
//
// Emails (step V5): the voucher's emails (GET /api/vouchers/:id/emails), each
// due, sent or failed with the reason, addresses as hints; Send again (Use,
// to the address on file, resendProblem(); 5 in 24 hours); whether its page
// was opened (approximate: a mail app's link scanner opens links too). A new
// code is emailed to the holder on file, and shown once only when there is
// no address or no email can go now (expired, or on hold past its date:
// reissueRole(), the API's rule).
//
// A sale not paid yet (pending: a till's, V6) reads as one: its value "when
// paid", "Being sold" with the till, and no history until it is paid (wave 3
// merge fixes; never "£0 left of £25" or "cancelled before it was sold").
// One cancelled before it was ever sold (neverSold(): a website purchase
// given up, a till's sale taken off, a waiting voucher the office cancelled)
// reads as never sold: "Never sold", where it was being sold and that it was
// never paid, never "£0 left of £50" or "Paid"; a website sale is Paid only
// once it was (PAID_SALES), with its state (website steps' merge fixes).

import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  X, Loader2, CalendarClock, UserRound, KeyRound, Scale, Snowflake, Sun, Ban, Eraser, Copy, History, Store, MapPin, Printer, FileText, Mail, Send, Eye, Receipt,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Field, ErrorNote, DateButton, inputCls } from '@/components/staff/shared'
import { PriceInput } from '@/components/menus/shared'
import {
  STATUS_WORDS, HISTORY_WORDS, KIND_WORDS, SPEND_WORDS, PAID_BY_WORDS, CANCEL_WORD, FORGET_WORD, REASON_MAX,
  actionProblem, adjustProblem, adjustSplit, extendProblem, lapsedValue, addMonths, localDay, dayWords, leftWords,
  resendProblem, holderRole, reissueRole, signedMoney, EMAIL_KIND_WORDS, RESENDS_A_DAY, EMAIL_HELD, SALE_STATUS_WORDS,
  neverSold, PAID_SALES,
} from '@shared/vouchers.js'
import { StatusChip, Note, Segmented, Check, btn, primaryBtn, textareaCls, pounds } from './parts'
import { STATE_TONE, LIVE, valueLine, soldLine } from './VouchersTab'

// An amount with its sign as the guest's page writes it too (+£50, a true minus for −£25).
const signed = signedMoney
const when = at => {
  try {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(at))
  } catch { return String(at) }
}
/**
 * Print a page from a hidden frame (the page itself stays as it is), once
 * its fonts and pictures, all inside it as data, are ready.
 */
function printPage(html) {
  return new Promise(resolve => {
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.setAttribute('data-testid', 'vch-print-frame')
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
    frame.onload = () => {
      const w = frame.contentWindow
      const go = () => { w.focus(); w.print(); resolve(); setTimeout(() => frame.remove(), 60_000) }
      if (w.document.fonts?.ready) w.document.fonts.ready.then(go, go)
      else go()
    }
    frame.srcdoc = html
    document.body.appendChild(frame)
  })
}

const dangerBtn = 'inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation disabled:opacity-40'

function Row({ label, children, testId }) {
  return (
    <div className="flex gap-3 text-sm py-1" data-testid={testId}>
      <span className="w-28 shrink-0 text-muted-foreground">{label}</span>
      <span className="flex-1 min-w-0 break-words">{children}</span>
    </div>
  )
}

function Reason({ value, onChange, testId, label = 'Reason' }) {
  return (
    <Field label={label} hint="Kept in the voucher's history.">
      <textarea value={value} maxLength={REASON_MAX} rows={2} onChange={e => onChange(e.target.value)} className={textareaCls} data-testid={testId} />
    </Field>
  )
}

/** The second tap: "Are you sure?" with what will happen, then Yes or Back. */
function Confirm({ asking, onAsk, onYes, onBack, ready, busy, label, question, yes, danger, testId }) {
  if (!asking) {
    return (
      <button type="button" className={danger ? dangerBtn : primaryBtn} onClick={onAsk} disabled={!ready || busy} data-testid={testId}>
        {label}
      </button>
    )
  }
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2" data-testid={testId + '-ask'}>
      <p className="text-sm text-amber-900">{question}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={danger ? dangerBtn : primaryBtn} onClick={onYes} disabled={busy} data-testid={testId + '-yes'}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} {yes}
        </button>
        <button type="button" className={btn} onClick={onBack} data-testid={testId + '-back'}>Back</button>
      </div>
    </div>
  )
}

/** One email's line: what it is, to whom (a hint), and where it is up to. */
function EmailRow({ e }) {
  const to = e.to_hint || 'an address since cleared'
  const what = EMAIL_KIND_WORDS[e.kind] || e.kind
  // Held back while the voucher is on hold (the job's EMAIL_HELD): it goes once it is taken off hold.
  const held = e.state === 'due' && e.last_error === EMAIL_HELD
  const state = e.state === 'sent' ? 'Sent ' + when(e.sent_at)
    : e.state === 'failed' ? 'Not sent'
    : held ? 'Not sent yet'
    : e.tries > 0 ? 'Not sent yet: tries again ' + when(e.due_at)
    : new Date(e.due_at) > new Date(Date.now() + 60_000) ? 'Goes ' + when(e.due_at) : 'Going now'
  return (
    <li className="py-2" data-testid={'vch-email-' + e.state}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-sm font-medium">{what}</span>
        <span className="text-sm text-muted-foreground break-all">to {to}</span>
      </div>
      <p className={cn('text-xs', e.state === 'failed' ? 'text-red-700' : 'text-muted-foreground')}>
        {state}{e.created_by ? ' · asked by ' + e.created_by : ''}
      </p>
      {e.last_error && e.state !== 'sent' && (
        <p className={cn('text-xs break-words', held ? 'text-amber-800' : 'text-red-700')} data-testid={held ? 'vch-email-held' : 'vch-email-error'}>{e.last_error}</p>
      )}
    </li>
  )
}

export default function VoucherDrawer({ id, catalog, canManage, canUse, isOwnerOrAdmin, onClose, onOpenSale, saleOpen }) {
  const api = useApi()
  const qc = useQueryClient()
  const one = useQuery({ queryKey: ['vouchers', 'one', id], queryFn: () => api.get('/vouchers/' + id) })
  const history = useQuery({ queryKey: ['vouchers', 'history', id], queryFn: () => api.get('/vouchers/' + id + '/history') })
  const emails = useQuery({ queryKey: ['vouchers', 'emails', id], queryFn: () => api.get('/vouchers/' + id + '/emails') })
  const [panel, setPanel] = useState(null)
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [expiresOn, setExpiresOn] = useState('')
  const [direction, setDirection] = useState('off')
  const [amount, setAmount] = useState(null)
  const [paymentId, setPaymentId] = useState('')
  const [typed, setTyped] = useState('')
  const [forgetRole, setForgetRole] = useState('buyer')
  const [recipient, setRecipient] = useState({ name: '', email: '' })
  const [newCode, setNewCode] = useState(null)
  const [emailedTo, setEmailedTo] = useState(null)
  const [copied, setCopied] = useState(false)
  // While a new code shows, leaving asks first: 'close' (the backdrop, Escape, Close) or 'sale' (Its sale).
  const [leaving, setLeaving] = useState(false)
  const [paper, setPaper] = useState('a4')
  const [printing, setPrinting] = useState(null)
  const [printError, setPrintError] = useState(null)
  const payments = useQuery({
    queryKey: ['vouchers', 'other-payments'], queryFn: () => api.get('/vouchers/other-payments'),
    enabled: panel === 'adjust', staleTime: 0, gcTime: 0,
  })

  const v = one.data
  // A new code is shown only once: closing (the backdrop, Escape, Close) asks first while it shows.
  const tryClose = useCallback(() => { if (newCode) setLeaving('close'); else onClose() }, [newCode, onClose])
  const toSale = () => onOpenSale(v.sale.id)
  const trySale = () => { if (newCode) setLeaving('sale'); else toSale() }
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') tryClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [tryClose])

  const refresh = row => {
    if (row?.id) qc.setQueryData(['vouchers', 'one', id], row)
    qc.invalidateQueries({ queryKey: ['vouchers', 'one', id] })
    qc.invalidateQueries({ queryKey: ['vouchers', 'history', id] })
    qc.invalidateQueries({ queryKey: ['vouchers', 'emails', id] })
    qc.invalidateQueries({ queryKey: ['vouchers', 'list'] })
    qc.invalidateQueries({ queryKey: ['vouchers', 'summary'] })
    qc.invalidateQueries({ queryKey: ['vouchers', 'other-payments'] })
    // A printed card: its batch counts its cards by status, and stays open under the drawer.
    const batchId = row?.batch_id || v?.batch_id
    if (batchId) {
      qc.invalidateQueries({ queryKey: ['vouchers', 'batch', batchId] })
      qc.invalidateQueries({ queryKey: ['vouchers', 'batches'] })
    }
    // A voucher of a sale: the sale's page (open under the drawer on the Sales
    // tab) lists it with its state, and its refund depends on it (W1 review fixes).
    const saleId = row?.sale_id || v?.sale_id
    if (saleId) {
      qc.invalidateQueries({ queryKey: ['vouchers', 'sale', saleId] })
      qc.invalidateQueries({ queryKey: ['vouchers', 'sales'] })
    }
  }
  const act = useMutation({
    mutationFn: ({ method = 'post', path, body }) => api[method]('/vouchers/' + id + '/' + path, body),
    onSuccess: (res, vars) => {
      // A new code goes to the holder by email; only with no address on file is it shown here, once.
      if (vars.path === 'reissue') {
        setNewCode(res.code || null); setCopied(false); setEmailedTo(res.emailed || null); refresh(res.voucher)
      } else if (vars.path === 'resend') {
        setEmailedTo(res.email ? { to_hint: res.email.to_hint, due_at: res.email.due_at } : null); refresh(res.voucher)
      } else refresh(res)
      setPanel(null)
      setAsking(false)
    },
    onError: () => setAsking(false),
  })
  // A panel opens empty, set up for this voucher (never left over from another).
  // A new code on show stays until it is put away.
  const open = name => {
    act.reset()
    setAsking(false)
    setReason('')
    setTyped('')
    setPanel(p => (p === name ? null : name))
    if (name === 'extend' && v) {
      // From today when its expiry has passed (expired, or used and past it), else from its expiry.
      const base = !v.expires_at || new Date(v.expires_at) <= new Date() ? new Date() : new Date(v.expires_at)
      setExpiresOn(localDay(addMonths(base, 3, v.time_zone), v.time_zone))
    }
    if (name === 'adjust') { setDirection('off'); setAmount(null); setPaymentId('') }
    if (name === 'recipient' && v) setRecipient({ name: v.recipient_name || '', email: '', remove: false })
    if (name === 'print') setPrintError(null)
  }
  // The print page or a PDF; either way the API keeps the print in the history.
  const print = async format => {
    setPrinting(format)
    setPrintError(null)
    const path = '/vouchers/' + id + '/print?paper=' + paper + '&format=' + format
    try {
      if (format === 'pdf') await api.download(path, 'gift-voucher-' + (v?.voucher_no || id) + '.pdf')
      else await printPage(await (await api.blob(path)).text())
    } catch (e) {
      setPrintError(e)
    } finally {
      setPrinting(null)
      qc.invalidateQueries({ queryKey: ['vouchers', 'history', id] })
    }
  }

  // Drawn into document.body: inside the page's space-y-4 column the fixed
  // layers took its 16 px margin-top, and the shell's floating menu button
  // (fixed z-40, later in the DOM) stayed tappable above the backdrop.
  const drawer = (body) => createPortal(
    <>
      <div className="fixed inset-0 z-40 bg-black/30" onClick={tryClose} aria-hidden="true" />
      <aside className="fixed inset-y-0 right-0 z-50 w-full sm:max-w-md bg-background shadow-xl border-l flex flex-col" role="dialog" aria-modal="true"
        aria-label={v ? 'Voucher ' + v.voucher_no : 'Voucher'} data-testid="vch-drawer">
        <div className="flex items-center gap-2 px-4 py-3 border-b min-h-[56px]">
          <div className="flex-1 min-w-0">
            {v ? (
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold" data-testid="vch-drawer-no">{v.voucher_no}</span>
                <span className="font-mono text-xs text-muted-foreground">...{v.code_hint}</span>
                <StatusChip tone={STATE_TONE[v.state]} testId="vch-drawer-state">{STATUS_WORDS[v.state]}</StatusChip>
              </span>
            ) : <span className="text-sm">Voucher</span>}
          </div>
          <button type="button" onClick={tryClose} className="h-12 min-w-[48px] px-3 rounded-lg text-sm text-muted-foreground hover:bg-muted touch-manipulation inline-flex items-center gap-1" data-testid="vch-drawer-close">
            <X className="w-4 h-4" /> Close
          </button>
        </div>
        {leaving && (
          <div className="px-4 py-3 border-b bg-amber-50 space-y-2" data-testid="vch-drawer-leave-ask">
            <p className="text-sm text-amber-900">Close without the new code? It isn&apos;t shown again: you would need another new code.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primaryBtn} onClick={() => setLeaving(false)} data-testid="vch-drawer-leave-back">Keep it showing</button>
              <button type="button" className={btn} onClick={leaving === 'sale' ? toSale : onClose} data-testid="vch-drawer-leave-yes">
                {leaving === 'sale' ? 'Yes, open its sale' : 'Yes, close'}
              </button>
            </div>
          </div>
        )}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">{body}</div>
      </aside>
    </>,
    document.body,
  )

  if (one.isLoading) return drawer(<Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-10" />)
  if (one.error) return drawer(<ErrorNote error={one.error} />)

  const tz = v.time_zone
  const rules = v.rules || {}
  const venueNames = Object.fromEntries((catalog?.venues || []).map(x => [x.id, x.name]))
  const where = Array.isArray(rules.venue_ids) ? rules.venue_ids.map(x => venueNames[x] || 'a venue').join(', ') : 'Every venue'
  const spendOn = Object.entries(rules.spend || {}).filter(([, on]) => on).map(([k]) => SPEND_WORDS[k]).join(', ')
  const allowed = a => !actionProblem(v, a)
  // A printed card no till has sold (V4): nothing on it, whatever its face says.
  const unsoldCard = v.form === 'card' && !v.activated_at
  // A sale not paid yet (a till's, V6): nothing on it until the check is paid (wave 3 merge fixes).
  const selling = v.status === 'pending'
  // Cancelled before it was ever sold: never had anything on it (website steps' merge fixes).
  const never = neverSold(v)
  const sellingWords = v.form === 'card' ? 'A printed card a till is selling: nothing is on it until the check is paid'
    : v.sold_channel === 'till' ? 'A till is selling it: nothing is on it until the check is paid'
    : 'Being sold: nothing is on it until it is paid'
  const neverWords = v.sold_channel === 'web' ? 'Its website purchase was never paid: nothing was ever on it'
    : v.sold_channel === 'till' ? 'Its till sale was taken off before it was paid: nothing was ever on it'
    : 'Cancelled before it was paid for: nothing was ever on it'
  const valueWords = unsoldCard
    ? [v.status === 'inactive' ? 'A printed card, worth nothing until a till sells it' : selling ? sellingWords : 'A printed card, cancelled before it was sold']
    : selling ? [v.kind === 'item' ? valueLine(v) : null, sellingWords]
    : never ? [neverWords]
    : [v.kind === 'item' ? valueLine(v) : leftWords(v.balance_pence, v.face_value_pence)]
  // A website sale is Paid once it was (whatever happened since); before that its payment is only asked for.
  const webPaid = v.sale && PAID_SALES.includes(v.sale.status)
  const busy = act.isPending

  // What adjust would do, from the rule the API applies (on an expired
  // voucher, a spend comes out of what expired first: lapsedValue()).
  const payment = (payments.data || []).find(p => p.id === paymentId) || null
  const lapsed = v.status === 'expired' ? lapsedValue(history.data || []) : null
  const adjustAmount = v.kind === 'item' ? -v.face_value_pence
    : payment ? -payment.amount
    : amount == null ? null : (direction === 'off' ? -amount : amount)
  const adjustWhy = adjustAmount == null ? 'Say how much to add or take off' : adjustProblem(v, adjustAmount)
  const split = adjustAmount == null ? null : adjustSplit(v, adjustAmount, { lapsed })
  const extendWhy = extendProblem(v, expiresOn, { tz })
  const needReason = !reason.trim()

  const holder = holderRole(v)
  const holderHint = holder === 'recipient' ? v.recipient_email_hint : holder === 'buyer' ? v.buyer_email_hint : null
  const resendWhy = resendProblem(v)
  const actions = [
    canManage && allowed('print') && { key: 'print', label: 'Print', icon: Printer },
    canUse && !resendWhy && { key: 'resend', label: 'Send again', icon: Send },
    canManage && allowed('extend') && { key: 'extend', label: 'Extend', icon: CalendarClock },
    canManage && allowed('recipient') && { key: 'recipient', label: 'Change recipient', icon: UserRound },
    canManage && allowed('reissue') && { key: 'reissue', label: 'New code', icon: KeyRound },
    canManage && isOwnerOrAdmin && allowed('adjust') && { key: 'adjust', label: 'Adjust', icon: Scale },
    canManage && isOwnerOrAdmin && allowed('freeze') && { key: 'freeze', label: 'Put on hold', icon: Snowflake },
    canManage && isOwnerOrAdmin && allowed('unfreeze') && { key: 'unfreeze', label: 'Take off hold', icon: Sun },
    canManage && isOwnerOrAdmin && allowed('cancel') && { key: 'cancel', label: 'Cancel voucher', icon: Ban },
    canManage && isOwnerOrAdmin && { key: 'forget', label: 'Forget a person', icon: Eraser },
  ].filter(Boolean)

  return drawer(
    <>
      <section className="space-y-1" data-testid="vch-drawer-value">
        <p className="text-2xl font-semibold tabular-nums" data-testid="vch-drawer-big">{v.kind === 'item' && !never ? (rules.item?.label || v.design_name) : unsoldCard || selling || never ? valueLine(v) : pounds(v.balance_pence)}</p>
        <p className="text-sm text-muted-foreground" data-testid="vch-drawer-sub">
          {[...valueWords, KIND_WORDS[v.kind] + ' voucher',
            v.kind === 'item' && rules.item?.label === v.design_name ? null : v.design_name].filter(Boolean).join(' · ')}
        </p>
        {v.expires_on && LIVE.includes(v.state) && (
          <p className={cn('text-sm', v.state === 'expired' ? 'text-amber-800' : '')} data-testid="vch-drawer-expiry">
            {v.state === 'expired' ? 'Expired on ' : 'Can be spent until '}{dayWords(v.expires_on)}
          </p>
        )}
        {v.state === 'used' && v.ended_at && <p className="text-sm" data-testid="vch-drawer-ended">Used up on {dayWords(v.ended_at, tz)}</p>}
        {v.state === 'frozen' && <Note testId="vch-drawer-frozen">On hold: it can&apos;t be spent until it is taken off hold.</Note>}
        {v.cancel_reason && <p className="text-sm text-muted-foreground">Cancelled: {v.cancel_reason}</p>}
      </section>

      <section className="rounded-xl border p-3" data-testid="vch-drawer-facts">
        <Row label="Spent at"><span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {where}</span>{spendOn ? ' · ' + spendOn : ''}</Row>
        <Row label={selling ? 'Being sold' : never ? 'Never sold' : 'Sold'} testId="vch-drawer-sold"><span className="inline-flex items-center gap-1"><Store className="w-3.5 h-3.5" /> {never && !v.sold_channel ? 'Cancelled before a sale' : soldLine(v)}</span>{v.activated_at ? ', ' + dayWords(v.activated_at, tz) : ''}{v.sold_by ? ' by ' + v.sold_by : ''}{selling ? ': not paid yet' : never && v.sold_channel ? ': never paid' : ''}</Row>
        {v.sale && v.sale.channel === 'office' && (
          <Row label="Paid" testId="vch-drawer-paid">{PAID_BY_WORDS[v.sale.paid_by] || 'Outside Macaroonie'}{v.sale.reference ? ', ' + v.sale.reference : ''}</Row>
        )}
        {/* W1: a website sale, paid by card; its refunds and disputes are on the Sales tab. */}
        {v.sale && v.sale.channel === 'web' && (
          <Row label={webPaid ? 'Paid' : 'Payment'} testId="vch-drawer-paid">
            {webPaid ? 'Card, on the website' : 'By card on the website'}{v.sale.status === 'paid' ? '' : ': ' + (SALE_STATUS_WORDS[v.sale.status] || v.sale.status).toLowerCase()}
          </Row>
        )}
        <Row label="Bought by" testId="vch-drawer-buyer">{[v.buyer_name, v.buyer_email_hint].filter(Boolean).join(', ') || <span className="text-muted-foreground">Not recorded</span>}</Row>
        {v.from_name && <Row label="From">{v.from_name}</Row>}
        <Row label="For" testId="vch-drawer-recipient">{[v.recipient_name, v.recipient_email_hint].filter(Boolean).join(', ') || <span className="text-muted-foreground">Not recorded</span>}</Row>
        {v.deliver_on && (
          <Row label="Send date" testId="vch-drawer-deliver">
            {dayWords(v.deliver_on)}{v.delivered_at ? ', delivered ' + when(v.delivered_at) : ''}
          </Row>
        )}
        {v.message && <Row label="Message">{v.message}</Row>}
        {v.vat_kind === 'spv' && <Row label="VAT">{v.vat_rate}%, paid when it was sold</Row>}
        {v.batch && <Row label="Printed card" testId="vch-drawer-batch">Batch {v.batch.name}{v.batch.status === 'cancelled' ? ' (cancelled)' : ''}</Row>}
        {/* W1 review fixes: the way to its sale (its refunds and card disputes), unless that sale is open under the drawer. */}
        {v.sale && onOpenSale && v.sale.id !== saleOpen && (
          <button type="button" className={cn(btn, 'mt-2')} onClick={trySale} data-testid="vch-drawer-sale">
            <Receipt className="w-4 h-4" /> Open its sale
          </button>
        )}
      </section>

      {emailedTo && (
        <section className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 space-y-2" data-testid="vch-emailed-box">
          <p className="text-sm text-emerald-900 inline-flex items-start gap-2">
            <Mail className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {new Date(emailedTo.due_at) > new Date(Date.now() + 60_000)
                ? 'It goes to ' + emailedTo.to_hint + ' on ' + when(emailedTo.due_at) + ', with the code as it is then.'
                : 'Sending to ' + emailedTo.to_hint + ' now: it is listed under Emails below.'}
            </span>
          </p>
          <button type="button" className={btn} onClick={() => setEmailedTo(null)} data-testid="vch-emailed-ok">OK</button>
        </section>
      )}

      {newCode && (
        <section className="rounded-xl border border-amber-300 p-3 space-y-3" data-testid="vch-new-code-box">
          <Note testId="vch-new-code-once">The new code is shown only this once. Give it to the holder now; the old code no longer works.</Note>
          <p className="font-mono text-lg font-semibold tracking-wider select-all" data-testid="vch-new-code">{newCode}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn} data-testid="vch-new-code-copy"
              onClick={() => navigator.clipboard?.writeText(newCode).then(() => setCopied(true), () => {})}>
              <Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy code'}
            </button>
            <button type="button" className={primaryBtn} onClick={() => { setNewCode(null); setLeaving(false) }} data-testid="vch-new-code-done">
              I&apos;ve given it to them: hide it
            </button>
          </div>
        </section>
      )}

      {actions.length > 0 && (
        <section className="space-y-3" data-testid="vch-drawer-actions">
          <div className="flex flex-wrap gap-2">
            {actions.map(a => (
              <button key={a.key} type="button" onClick={() => open(a.key)} aria-pressed={panel === a.key} data-testid={'vch-act-' + a.key}
                className={cn(btn, panel === a.key && 'bg-primary text-primary-foreground hover:bg-primary')}>
                <a.icon className="w-4 h-4" /> {a.label}
              </button>
            ))}
          </div>
          {canManage && !isOwnerOrAdmin && (
            <p className="text-xs text-muted-foreground">Owners and admins can also adjust, hold, cancel and forget a person.</p>
          )}

          {panel === 'print' && (
            <div className="rounded-xl border p-3 space-y-3" data-testid="vch-panel-print">
              <p className="text-sm">
                The printout shows the voucher&apos;s code, so whoever has it can spend the voucher: hand it only to its holder.
                Each print is kept in the voucher&apos;s history.
              </p>
              <Field label="Paper" group>
                <Segmented value={paper} onChange={setPaper} testid="vch-print-paper"
                  options={[{ value: 'a4', label: 'A4' }, { value: 'a6', label: 'A6' }]} />
              </Field>
              <p className="text-xs text-muted-foreground">Each side on its own page, with marks to cut along. Print at actual size.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryBtn} onClick={() => print('html')} disabled={!!printing} data-testid="vch-print-go">
                  {printing === 'html' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />} Print
                </button>
                <button type="button" className={btn} onClick={() => print('pdf')} disabled={!!printing} data-testid="vch-print-pdf">
                  {printing === 'pdf' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />} Download PDF
                </button>
              </div>
              <ErrorNote error={printError} />
            </div>
          )}

          {panel === 'resend' && (
            <div className="rounded-xl border p-3 space-y-3" data-testid="vch-panel-resend">
              <p className="text-sm">
                Sends the voucher, with its code, to {holderHint} again now: the address on file. To send it somewhere
                else, change the recipient first. {RESENDS_A_DAY} times in 24 hours at most.
              </p>
              <Confirm asking={asking} onAsk={() => setAsking(true)} onBack={() => setAsking(false)} busy={busy} ready
                label="Send again" yes="Yes, send it" testId="vch-resend"
                question={'Send the voucher to ' + holderHint + ' again now?'}
                onYes={() => act.mutate({ path: 'resend', body: {} })} />
            </div>
          )}

          {panel === 'extend' && (
            <div className="rounded-xl border p-3 space-y-3" data-testid="vch-panel-extend">
              <Field label="Can be spent until">
                <DateButton value={expiresOn} onChange={setExpiresOn} label="New expiry date" className="h-12" />
              </Field>
              {v.status === 'expired' && (
                <p className="text-sm" data-testid="vch-extend-back">
                  It expired: extending puts back {v.kind === 'item'
                    ? (lapsed?.uses ? 'its use' : 'nothing, as it was used')
                    : pounds(lapsed?.amount || 0)}, what was left on it when it expired less any spend recorded since.
                </p>
              )}
              {v.status === 'used' && <p className="text-sm">It has been used and its expiry has passed: extend it first if you are putting value back on it.</p>}
              {extendWhy && <p className="text-xs text-amber-800" data-testid="vch-extend-problem">{extendWhy}</p>}
              <Reason value={reason} onChange={setReason} testId="vch-extend-reason" />
              <Confirm asking={asking} onAsk={() => setAsking(true)} onBack={() => setAsking(false)} busy={busy}
                ready={!extendWhy && !needReason} label="Extend" yes="Yes, extend" testId="vch-extend"
                question={'Extend it so it can be spent until ' + (expiresOn ? dayWords(expiresOn) : '') + '?'}
                onYes={() => act.mutate({ path: 'extend', body: { expires_on: expiresOn, reason } })} />
            </div>
          )}

          {panel === 'recipient' && (
            <div className="rounded-xl border p-3 space-y-3" data-testid="vch-panel-recipient">
              <Field label="Name">
                <input value={recipient.name} maxLength={120} onChange={e => setRecipient(r => ({ ...r, name: e.target.value }))} className={cn(inputCls, 'h-12')} data-testid="vch-recipient-name" />
              </Field>
              <Field label={v.recipient_email_hint ? 'A new email' : 'Email'} hint={v.recipient_email_hint ? 'Now ' + v.recipient_email_hint + '. Leave it empty to keep it.' : 'Optional: for checking the balance later.'}>
                <input type="email" inputMode="email" value={recipient.email} maxLength={200} disabled={recipient.remove}
                  onChange={e => setRecipient(r => ({ ...r, email: e.target.value }))} className={cn(inputCls, 'h-12')} data-testid="vch-recipient-email" />
              </Field>
              {v.recipient_email_hint && (
                <Check checked={!!recipient.remove} onChange={on => setRecipient(r => ({ ...r, remove: on, email: on ? '' : r.email }))} testId="vch-recipient-remove">
                  Take their email off
                </Check>
              )}
              <Confirm asking={asking} onAsk={() => setAsking(true)} onBack={() => setAsking(false)} busy={busy} ready
                label="Save recipient" yes="Yes, save" testId="vch-recipient-save" danger={!!recipient.remove}
                question={(recipient.name.trim() ? 'Save ' + recipient.name.trim() + ' as the recipient' : 'Save the recipient with no name')
                  + (recipient.remove ? ' and take their email off? It can\'t be put back from here, and a guest account holding it is unlinked.'
                    : recipient.email.trim() ? ' with the new email? A guest account holding the old one is unlinked.' : '?')}
                onYes={() => act.mutate({ method: 'patch', path: 'recipient', body: {
                  name: recipient.name, ...(recipient.remove ? { email: null } : recipient.email.trim() ? { email: recipient.email.trim() } : {}),
                } })} />
            </div>
          )}

          {panel === 'reissue' && (
            <div className="rounded-xl border p-3 space-y-3" data-testid="vch-panel-reissue">
              <p className="text-sm">For a lost or exposed code: the voucher gets a new code and the old one stops working at once{v.form === 'card' ? ', so the printed card no longer works' : ''}. What is left on it stays.</p>
              <p className="text-sm" data-testid="vch-reissue-where">
                {holderHint && reissueRole(v)
                  ? 'The new code is emailed to ' + holderHint + ', with a new link to the voucher\'s page: you won\'t see it here.'
                  : holderHint
                    ? 'It has expired, so nothing is emailed: the new code is shown here, once, to give to them. To have it emailed to ' + holderHint + ' instead, extend the voucher first.'
                  : v.sent_to_recipient
                    ? 'It went to its recipient, whose email isn\'t on file any more (never to the buyer), so the new code is shown here, once, to give to them.'
                    : 'There is no email address on file, so the new code is shown here, once, to give to them.'}
              </p>
              <Confirm asking={asking} onAsk={() => setAsking(true)} onBack={() => setAsking(false)} busy={busy} ready
                label="Make a new code" yes="Yes, new code" testId="vch-reissue"
                question={newCode ? 'Make another new code? The one on show stops working too.' : 'Make a new code? The old one stops working now.'}
                onYes={() => act.mutate({ path: 'reissue', body: {} })} />
            </div>
          )}

          {panel === 'adjust' && (
            <div className="rounded-xl border p-3 space-y-3" data-testid="vch-panel-adjust">
              <p className="text-sm text-muted-foreground">For a spend the till couldn&apos;t record (taken as Other voucher while offline) or a correction.</p>
              <Field label="Settles a till's Other voucher payment" hint="Optional. Its amount is taken off, once.">
                <select value={paymentId} onChange={e => { setPaymentId(e.target.value); setAsking(false) }} data-testid="vch-adjust-payment"
                  className="h-12 w-full rounded-lg border bg-background px-3 text-sm touch-manipulation">
                  <option value="">None</option>
                  {(payments.data || []).map(p => (
                    <option key={p.id} value={p.id}>{p.venue_name}, {when(p.at)}{p.check_number ? ', check ' + p.check_number : ''}: {pounds(p.amount)}</option>
                  ))}
                </select>
              </Field>
              {v.kind === 'item' ? (
                <p className="text-sm">An item voucher is used whole: this marks it used ({pounds(v.face_value_pence)}).</p>
              ) : !payment && (
                <div className="flex flex-wrap items-end gap-3">
                  <Segmented value={direction} onChange={d => { setDirection(d); setAsking(false) }} testid="vch-adjust-direction"
                    options={[{ value: 'off', label: 'Take off' }, { value: 'on', label: 'Add' }]} />
                  <PriceInput pence={amount} onChange={x => { setAmount(x); setAsking(false) }} placeholder="0.00" aria-label="Amount"
                    className="h-12 w-32 touch-manipulation" data-testid="vch-adjust-amount" />
                </div>
              )}
              {split && !adjustWhy && (
                <p className="text-sm" data-testid="vch-adjust-preview">
                  {split.amount ? signed(split.amount) + (split.back ? ', out of what was left on it when it expired' : ', leaving ' + pounds(split.after)) + '.' : 'Nothing is left to take.'}
                  {split.back > 0 && v.kind !== 'item' && ' Extending it later puts back what is left of that, ' + pounds(Math.max(0, (lapsed?.amount || 0) - split.back)) + '.'}
                  {split.lost > 0 && ' ' + pounds(split.lost) + ' more couldn\'t be taken: it is recorded as lost.'}
                </p>
              )}
              {adjustWhy && adjustAmount != null && <p className="text-xs text-amber-800" data-testid="vch-adjust-problem">{adjustWhy}</p>}
              <Reason value={reason} onChange={setReason} testId="vch-adjust-reason" />
              <Confirm asking={asking} onAsk={() => setAsking(true)} onBack={() => setAsking(false)} busy={busy}
                ready={!adjustWhy && !needReason} label="Adjust" yes="Yes, adjust" testId="vch-adjust"
                question={split ? (split.amount ? signed(split.amount) + ' on this voucher' : 'Record ' + pounds(split.lost) + ' as lost') + (split.lost && split.amount ? ', and ' + pounds(split.lost) + ' as lost' : '') + '?' : ''}
                onYes={() => act.mutate({ path: 'adjust', body: { reason, ...(payment ? { payment_id: payment.id } : { amount_pence: adjustAmount }) } })} />
            </div>
          )}

          {(panel === 'freeze' || panel === 'unfreeze') && (
            <div className="rounded-xl border p-3 space-y-3" data-testid={'vch-panel-' + panel}>
              <p className="text-sm">{panel === 'freeze' ? 'On hold, it can\'t be spent anywhere until it is taken off hold.' : 'Taken off hold, it can be spent again.'}</p>
              <Reason value={reason} onChange={setReason} testId={'vch-' + panel + '-reason'} />
              <Confirm asking={asking} onAsk={() => setAsking(true)} onBack={() => setAsking(false)} busy={busy} ready={!needReason}
                label={panel === 'freeze' ? 'Put on hold' : 'Take off hold'} yes={panel === 'freeze' ? 'Yes, put on hold' : 'Yes, take off hold'}
                testId={'vch-' + panel} question={panel === 'freeze' ? 'Put this voucher on hold?' : 'Take this voucher off hold?'}
                onYes={() => act.mutate({ path: panel, body: { reason } })} />
            </div>
          )}

          {panel === 'cancel' && (
            <div className="rounded-xl border border-red-200 p-3 space-y-3" data-testid="vch-panel-cancel">
              {!v.activated_at && v.status === 'pending' ? (
                <p className="text-sm" data-testid="vch-cancel-unpaid">Nobody has paid for it yet, so nothing is on it. Cancelling it also clears the names, emails and message typed for it now, and a website payment that still comes in is refunded. It can&apos;t be undone.</p>
              ) : (
                <p className="text-sm">Cancelling takes what is left off it ({v.kind === 'item' ? valueLine(v) : pounds(v.balance_pence)}) for good. It can&apos;t be undone.</p>
              )}
              <Reason value={reason} onChange={setReason} testId="vch-cancel-reason" />
              <Field label={'Type ' + CANCEL_WORD + ' to confirm'}>
                <input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" className={cn(inputCls, 'h-12 font-mono')} data-testid="vch-cancel-typed" />
              </Field>
              <button type="button" className={dangerBtn} disabled={busy || needReason || typed !== CANCEL_WORD} data-testid="vch-cancel-go"
                onClick={() => act.mutate({ path: 'cancel', body: { reason, confirm: CANCEL_WORD } })}>
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Cancel this voucher
              </button>
            </div>
          )}

          {panel === 'forget' && (
            <div className="rounded-xl border border-red-200 p-3 space-y-3" data-testid="vch-panel-forget">
              <Field label="Whose details" group>
                <Segmented value={forgetRole} onChange={setForgetRole} testid="vch-forget-role"
                  options={[{ value: 'buyer', label: 'The buyer' }, { value: 'recipient', label: 'The recipient' }]} />
              </Field>
              <p className="text-sm" data-testid="vch-forget-words">
                {forgetRole === 'buyer'
                  ? 'Clears the buyer\'s name, email, the from name and the message on this voucher and every other voucher from the same purchase, and wherever else they bought or were given one with that email.'
                  : 'Clears the recipient\'s name, email and the message here, and wherever else they were given or bought one with that email.'}
                {' '}{v.same_person
                  ? 'The ' + (forgetRole === 'buyer' ? 'recipient' : 'buyer') + ' here has the same email, so is the same person: their details are cleared too.'
                  : 'The ' + (forgetRole === 'buyer' ? 'recipient' : 'buyer') + '\'s details stay.'}
                {' '}The voucher keeps working. Reasons written in the history are cleared too. It can&apos;t be undone.
              </p>
              <Field label={'Type ' + FORGET_WORD + ' to confirm'}>
                <input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" className={cn(inputCls, 'h-12 font-mono')} data-testid="vch-forget-typed" />
              </Field>
              <button type="button" className={dangerBtn} disabled={busy || typed !== FORGET_WORD} data-testid="vch-forget-go"
                onClick={() => act.mutate({ path: 'forget', body: { role: forgetRole, confirm: FORGET_WORD } })}>
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Forget {forgetRole === 'buyer' ? 'the buyer' : 'the recipient'}
              </button>
            </div>
          )}
          <ErrorNote error={act.error} />
        </section>
      )}

      <section className="space-y-2" data-testid="vch-emails">
        <h3 className="text-sm font-semibold inline-flex items-center gap-2"><Mail className="w-4 h-4" /> Emails</h3>
        {/* A voucher never sold was never emailed, so it has no page anyone could open (website steps' merge fixes). */}
        {!never && (
          <p className="text-xs text-muted-foreground flex items-center gap-1.5" data-testid="vch-opened">
            <Eye className="w-3.5 h-3.5 shrink-0" />
            {v.first_viewed_at
              ? 'Its page was opened (approximate): first ' + when(v.first_viewed_at) + ', ' + v.views + (v.views === 1 ? ' time' : ' times')
              : 'Its page hasn\'t been opened yet (approximate)'}
          </p>
        )}
        <ErrorNote error={emails.error} />
        {(emails.data || []).length ? (
          <ul className="divide-y rounded-xl border px-3" data-testid="vch-email-list">{emails.data.map(e => <EmailRow key={e.id} e={e} />)}</ul>
        ) : emails.data && (
          <p className="text-sm text-muted-foreground" data-testid="vch-emails-none">
            {never ? 'None: it was never sold.' : holderHint ? 'No emails yet.' : 'No emails: there is no email address on file for it.'}
          </p>
        )}
        {canUse && resendWhy && (holderHint || v.sent_to_recipient) && LIVE.includes(v.state) && (
          <p className="text-xs text-muted-foreground" data-testid="vch-resend-why">{resendWhy}</p>
        )}
      </section>

      <section className="space-y-2" data-testid="vch-history">
        <h3 className="text-sm font-semibold inline-flex items-center gap-2"><History className="w-4 h-4" /> History</h3>
        <ErrorNote error={history.error} />
        {history.data && !history.data.length && (
          <p className="text-sm text-muted-foreground" data-testid="vch-history-none">
            {selling ? 'Nothing yet: its history starts when the sale is paid.' : 'Nothing has happened to it yet.'}
          </p>
        )}
        <ol className="relative border-l pl-4 space-y-3 ml-2">
          {(history.data || []).map(h => (
            <li key={h.id} className="relative" data-testid={'vch-history-' + h.kind}>
              <span className="absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full bg-primary" aria-hidden="true" />
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-sm font-medium">{HISTORY_WORDS[h.kind] || h.kind}</span>
                {h.amount_pence !== 0 && <span className="text-sm tabular-nums">{signed(h.amount_pence)}</span>}
                {h.lost_pence > 0 && <span className="text-sm tabular-nums text-amber-800">{pounds(h.lost_pence)} lost</span>}
                <span className="text-xs text-muted-foreground ml-auto tabular-nums">left {pounds(h.balance_after)}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {[when(h.created_at), h.venue_name, h.channel && h.channel !== 'office' && h.channel !== 'web' ? h.channel : null, h.created_by].filter(Boolean).join(' · ')}
              </p>
              {h.note && <p className="text-xs mt-0.5 break-words">{h.note}</p>}
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}
