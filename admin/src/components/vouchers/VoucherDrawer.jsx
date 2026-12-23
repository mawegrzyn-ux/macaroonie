// src/components/vouchers/VoucherDrawer.jsx
//
// One voucher (gift vouchers step V2; ?voucher=<id> on the Gift vouchers
// page): what is left and until when, where it can be spent, how it was
// sold, the people on it (emails as hints), what can be done to it now, and
// its history (GET /api/vouchers/:id/history), oldest first with the balance
// after each row. The code is never shown here: its last 4 only. What is
// left reads as the list does (leftWords(): "left of £50", or "left (sold
// for £25)" above its face value). The kit's Drawer: while a new code shows,
// closing asks the drawer's own question; while something typed waits in a
// panel, the kit's.
//
// Actions, each in its own panel with a second tap to confirm (design rule
// 6), and the typed word for cancel and forget. The everyday ones (send
// again, print, extend, change recipient) are always out; the rest are
// behind Put something right:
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

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CalendarClock, UserRound, KeyRound, Scale, Snowflake, Sun, Ban, Eraser, Copy, Printer, FileText, Send, Receipt, ChevronDown, ChevronUp,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, Check, DateButton, Drawer, ErrorNote, Field, Note, Pick, Section, Segmented, inputCls } from '@/components/kit'
import { PriceInput } from '@/components/menus/shared'
import {
  HISTORY_WORDS, KIND_WORDS, SPEND_WORDS, PAID_BY_WORDS, CANCEL_WORD, FORGET_WORD, REASON_MAX,
  actionProblem, adjustProblem, adjustSplit, extendProblem, lapsedValue, addMonths, localDay, dayWords, leftWords,
  resendProblem, holderRole, reissueRole, signedMoney, EMAIL_KIND_WORDS, RESENDS_A_DAY,
  neverSold, PAID_SALES,
} from '@shared/vouchers.js'
import { AskFirst, Spinner, StateChip } from './parts'
import { LIVE, emailState, lostAnswer, plural, pounds, saleState, soldLine, valueLine, when } from './voucherWords'

// An amount with its sign as the guest's page writes it too (+£50, a true minus for −£25).
const signed = signedMoney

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
      <textarea value={value} maxLength={REASON_MAX} rows={2} onChange={e => onChange(e.target.value)} className={cn(inputCls, 'h-auto py-2')} data-testid={testId} />
    </Field>
  )
}

// Said once an action is done; send again and a new code say their own.
const DONE_WORDS = {
  extend: 'Extended.', recipient: 'The recipient is saved.', adjust: 'Adjusted.', freeze: 'It is on hold now.', unfreeze: 'It can be spent again.',
  cancel: 'Cancelled.', forget: 'Their details are cleared.',
}

/** What one action needs before it is done, under its name. */
function Panel({ title, children, testId }) {
  return (
    <section className="rounded-xl border-2 border-foreground bg-background p-4 space-y-4" data-testid={testId}>
      <h3 className="text-base font-extrabold">{title}</h3>
      {children}
    </section>
  )
}

/** One email's line: what it is, to whom (a hint), and where it is up to. */
function EmailRow({ e }) {
  const s = emailState(e, new Date())
  return (
    <li className="py-2 first:pt-0 last:pb-0" data-testid={'vch-email-' + e.state}>
      <p className="text-sm"><span className="font-medium">{EMAIL_KIND_WORDS[e.kind] || e.kind}</span> <span className="text-muted-foreground break-all">to {e.to_hint || 'an address since cleared'}</span></p>
      <p className={cn('text-sm', s.tone === 'late' ? 'text-red-700' : 'text-muted-foreground')}>{s.words}{e.created_by ? ', asked by ' + e.created_by : ''}</p>
      {e.last_error && e.state !== 'sent' && (
        <p className={cn('text-sm break-words', s.held ? 'text-amber-800' : 'text-red-700')} data-testid={s.held ? 'vch-email-held' : 'vch-email-error'}>{e.last_error}</p>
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
  const [more, setMore] = useState(false)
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
  const [copied, setCopied] = useState(null)   // null | 'yes' | 'no'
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
  // While something is on its way it stays open: a new code could come back to nobody.
  const tryClose = () => { if (act.isPending) return; if (newCode) setLeaving('close'); else onClose() }
  const toSale = () => onOpenSale(v.sale.id)
  const trySale = () => { if (act.isPending) return; if (newCode) setLeaving('sale'); else toSale() }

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
        setNewCode(res.code || null); setCopied(null); setEmailedTo(res.emailed || null); refresh(res.voucher)
      } else if (vars.path === 'resend') {
        setEmailedTo(res.email ? { to_hint: res.email.to_hint, due_at: res.email.due_at } : null); refresh(res.voucher)
      } else refresh(res)
      setPanel(null)
      setMore(false)
      setAsking(false)
    },
    // Read again: it may have been done and only the answer lost.
    onError: () => { setAsking(false); refresh() },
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

  // Something typed for an action not done yet. A new code on show asks its own question instead.
  const holds = !newCode && !act.isPending && !!({
    recipient: recipient.email || recipient.remove || recipient.name !== (v?.recipient_name || ''),
    adjust: reason.trim() || amount != null || paymentId, cancel: reason.trim() || typed, forget: typed,
  }[panel] ?? (panel && reason.trim()))
  const drawer = body => (
    <Drawer title={v ? 'Voucher ' + v.voucher_no : 'Voucher'} subtitle={v ? 'Its code ends in ' + v.code_hint : undefined} onClose={tryClose} dirty={holds}>
      <div className="space-y-4" data-testid="vch-drawer">
        {leaving && (
          <div data-testid="vch-drawer-leave-ask">
            <Ask title="Close without the new code?" text="It isn't shown again: you would need another new code."
              yes={leaving === 'sale' ? 'Yes, open its sale' : 'Yes, close'} no="Keep it showing" onYes={leaving === 'sale' ? toSale : onClose} onNo={() => setLeaving(false)} testid="vch-drawer-leave" />
          </div>
        )}
        {body}
      </div>
    </Drawer>
  )

  if (one.isLoading) return drawer(<Spinner />)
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
  // The everyday ones, then those that put something right.
  const actions = [
    canUse && !resendWhy && { key: 'resend', label: 'Send again', icon: Send },
    canManage && allowed('print') && { key: 'print', label: 'Print', icon: Printer },
    canManage && allowed('extend') && { key: 'extend', label: 'Extend', icon: CalendarClock },
    canManage && allowed('recipient') && { key: 'recipient', label: 'Change recipient', icon: UserRound },
  ].filter(Boolean)
  const rare = [
    canManage && allowed('reissue') && { key: 'reissue', label: 'New code', icon: KeyRound },
    canManage && isOwnerOrAdmin && allowed('adjust') && { key: 'adjust', label: 'Adjust', icon: Scale },
    canManage && isOwnerOrAdmin && allowed('freeze') && { key: 'freeze', label: 'Put on hold', icon: Snowflake },
    canManage && isOwnerOrAdmin && allowed('unfreeze') && { key: 'unfreeze', label: 'Take off hold', icon: Sun },
    canManage && isOwnerOrAdmin && allowed('cancel') && { key: 'cancel', label: 'Cancel voucher', icon: Ban },
    canManage && isOwnerOrAdmin && { key: 'forget', label: 'Forget a person', icon: Eraser },
  ].filter(Boolean)
  const actButton = a => (
    <Btn key={a.key} kind={panel === a.key ? 'next' : 'plain'} onClick={() => open(a.key)} aria-pressed={panel === a.key} data-testid={'vch-act-' + a.key}>
      <a.icon className="w-4 h-4" /> {a.label}
    </Btn>
  )
  const said = act.isSuccess && !panel && DONE_WORDS[act.variables.path]
  // Open while one of them is, and from the start when there is nothing else to do.
  const showRare = more || !actions.length || rare.some(a => a.key === panel)
  const ask = { asking, onAsk: () => setAsking(true), onBack: () => setAsking(false), busy }
  const notRecorded = <span className="text-muted-foreground">Not recorded</span>

  return drawer(
    <>
      <section className="rounded-xl bg-muted p-4 space-y-1" data-testid="vch-drawer-value">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-2xl font-extrabold tabular-nums" data-testid="vch-drawer-big">{v.kind === 'item' && !never ? (rules.item?.label || v.design_name) : unsoldCard || selling || never ? valueLine(v) : pounds(v.balance_pence)}</p>
          <StateChip v={v} testid="vch-drawer-state" />
        </div>
        <p className="text-sm text-muted-foreground" data-testid="vch-drawer-sub">
          {[...valueWords, KIND_WORDS[v.kind].toLowerCase() + ' voucher',
            v.kind === 'item' && rules.item?.label === v.design_name ? null : v.design_name].filter(Boolean).join(', ')}
        </p>
        {v.expires_on && LIVE.includes(v.state) && (
          <p className={cn('text-sm font-medium', v.state === 'expired' && 'text-amber-800')} data-testid="vch-drawer-expiry">
            {v.state === 'expired' ? 'Ran out on ' : 'Can be spent until '}{dayWords(v.expires_on)}
          </p>
        )}
        {v.state === 'used' && v.ended_at && <p className="text-sm" data-testid="vch-drawer-ended">Used up on {dayWords(v.ended_at, tz)}</p>}
        {v.cancel_reason && <p className="text-sm">Cancelled: {v.cancel_reason}</p>}
      </section>
      {v.state === 'frozen' && <Note testid="vch-drawer-frozen">On hold: it can&apos;t be spent until it is taken off hold.</Note>}

      {said && <Note tone="done" testid="vch-done"><span role="status">{said}</span></Note>}
      {emailedTo && (
        <Note tone="done" testid="vch-emailed-box" className="flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-[12rem]" role="status">
            {new Date(emailedTo.due_at) > new Date(Date.now() + 60_000)
              ? 'It goes to ' + emailedTo.to_hint + ' on ' + when(emailedTo.due_at) + ', with the code as it is then.'
              : 'Sending to ' + emailedTo.to_hint + ' now: it is listed under Emails below.'}
          </span>
          <Btn onClick={() => setEmailedTo(null)} data-testid="vch-emailed-ok">OK</Btn>
        </Note>
      )}

      {newCode && (
        <section className="rounded-xl border-2 border-amber-300 p-4 space-y-3" data-testid="vch-new-code-box">
          <Note testid="vch-new-code-once">The new code is shown only this once. Give it to the holder now; the old code no longer works.</Note>
          <p className="font-mono text-lg font-semibold tracking-wider select-all break-all" data-testid="vch-new-code">{newCode}</p>
          <div className="flex flex-wrap gap-2">
            <Btn data-testid="vch-new-code-copy" onClick={() => (navigator.clipboard ? navigator.clipboard.writeText(newCode).then(() => setCopied('yes'), () => setCopied('no')) : setCopied('no'))}>
              <Copy className="w-4 h-4" /> {copied === 'yes' ? 'Copied' : copied === 'no' ? 'Select it to copy' : 'Copy the code'}
            </Btn>
            <Btn kind="main" onClick={() => { setNewCode(null); setLeaving(false) }} data-testid="vch-new-code-done">I&apos;ve given it to them: hide it</Btn>
          </div>
        </section>
      )}

      {(actions.length > 0 || rare.length > 0) && (
        <section className="space-y-3" data-testid="vch-drawer-actions">
          <div className="flex flex-wrap gap-2">
            {actions.map(actButton)}
            {rare.length > 0 && actions.length > 0 && (
              <Btn onClick={() => setMore(m => !m)} aria-expanded={showRare} data-testid="vch-act-more">{showRare ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />} Put something right</Btn>
            )}
          </div>
          {showRare && <div className="flex flex-wrap gap-2 rounded-xl bg-muted p-3">{rare.map(actButton)}</div>}
          {showRare && canManage && !isOwnerOrAdmin && (
            <p className="text-sm text-muted-foreground">Owners and admins can also adjust, hold, cancel and forget a person.</p>
          )}

          {panel === 'print' && (
            <Panel title="Print it" testId="vch-panel-print">
              <p className="text-sm">
                The printout shows the voucher&apos;s code, so whoever has it can spend the voucher: hand it only to its holder.
                Each print is kept in the voucher&apos;s history.
              </p>
              <Field label="Paper" group hint="Each side on its own page, with marks to cut along. Print at actual size.">
                <Segmented value={paper} onChange={setPaper} testid="vch-print-paper" label="Paper"
                  options={[{ value: 'a4', label: 'A4' }, { value: 'a6', label: 'A6' }]} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Btn kind="main" busy={printing === 'html'} onClick={() => print('html')} disabled={!!printing} data-testid="vch-print-go">{printing !== 'html' && <Printer className="w-4 h-4" />} Print</Btn>
                <Btn busy={printing === 'pdf'} onClick={() => print('pdf')} disabled={!!printing} data-testid="vch-print-pdf">{printing !== 'pdf' && <FileText className="w-4 h-4" />} Download a PDF</Btn>
              </div>
              <ErrorNote error={printError} />
            </Panel>
          )}

          {panel === 'resend' && (
            <Panel title="Send it again" testId="vch-panel-resend">
              <p className="text-sm">
                Sends the voucher, with its code, to {holderHint} again now: the address on file. To send it somewhere
                else, change the recipient first. {RESENDS_A_DAY} times in 24 hours at most.
              </p>
              <AskFirst {...ask} label="Send again" yes="Yes, send it" testId="vch-resend"
                question={'Send the voucher to ' + holderHint + ' again now?'}
                onYes={() => act.mutate({ path: 'resend', body: {} })} />
            </Panel>
          )}

          {panel === 'extend' && (
            <Panel title="Extend it" testId="vch-panel-extend">
              <Field label="Can be spent until" group error={extendWhy && <span data-testid="vch-extend-problem">{extendWhy}</span>}>
                <DateButton value={expiresOn} onChange={d => { setExpiresOn(d); setAsking(false) }} label="New expiry date" />
              </Field>
              {v.status === 'expired' && history.data && (
                <p className="text-sm" data-testid="vch-extend-back">
                  It ran out: extending puts back {v.kind === 'item'
                    ? (lapsed?.uses ? 'its use' : 'nothing, as it was used')
                    : pounds(lapsed?.amount || 0)}, what was left on it then less any spend recorded since.
                </p>
              )}
              {v.status === 'used' && <p className="text-sm">It has been used and its expiry has passed: extend it first if you are putting value back on it.</p>}
              <Reason value={reason} onChange={setReason} testId="vch-extend-reason" />
              <AskFirst {...ask} ready={!extendWhy && !needReason} label="Extend" yes="Yes, extend it" testId="vch-extend"
                question={'Extend it so it can be spent until ' + (expiresOn ? dayWords(expiresOn) : '') + '?'}
                onYes={() => act.mutate({ path: 'extend', body: { expires_on: expiresOn, reason } })} />
            </Panel>
          )}

          {panel === 'recipient' && (
            <Panel title="Change the recipient" testId="vch-panel-recipient">
              <Field label="Name">
                <input value={recipient.name} maxLength={120} onChange={e => setRecipient(r => ({ ...r, name: e.target.value }))} className={inputCls} data-testid="vch-recipient-name" />
              </Field>
              <Field label={v.recipient_email_hint ? 'A new email' : 'Email'} hint={v.recipient_email_hint ? 'Now ' + v.recipient_email_hint + '. Leave it empty to keep it.' : 'Optional: for checking the balance later.'}>
                <input type="email" inputMode="email" value={recipient.email} maxLength={200} disabled={recipient.remove}
                  onChange={e => setRecipient(r => ({ ...r, email: e.target.value }))} className={inputCls} data-testid="vch-recipient-email" />
              </Field>
              {v.recipient_email_hint && (
                <Check checked={!!recipient.remove} onChange={on => setRecipient(r => ({ ...r, remove: on, email: on ? '' : r.email }))} testid="vch-recipient-remove" label="Take their email off" />
              )}
              <AskFirst {...ask} label="Save the recipient" yes="Yes, save" testId="vch-recipient-save" danger={!!recipient.remove}
                question={(recipient.name.trim() ? 'Save ' + recipient.name.trim() + ' as the recipient' : 'Save the recipient with no name')
                  + (recipient.remove ? ' and take their email off? It can\'t be put back from here, and a guest account holding it is unlinked.'
                    : recipient.email.trim() ? ' with the new email? A guest account holding the old one is unlinked.' : '?')}
                onYes={() => act.mutate({ method: 'patch', path: 'recipient', body: {
                  name: recipient.name, ...(recipient.remove ? { email: null } : recipient.email.trim() ? { email: recipient.email.trim() } : {}),
                } })} />
            </Panel>
          )}

          {panel === 'reissue' && (
            <Panel title="A new code" testId="vch-panel-reissue">
              <p className="text-sm">For a code that was lost or seen by someone else. The old one stops working at once{v.form === 'card' ? ', so the printed card no longer works' : ''}. What is left on it stays.</p>
              <p className="text-sm" data-testid="vch-reissue-where">
                {holderHint && reissueRole(v)
                  ? 'The new code is emailed to ' + holderHint + ', with a new link to the voucher\'s page: you won\'t see it here.'
                  : holderHint
                    ? 'It has run out, so nothing is emailed: the new code is shown here, once, to give to them. To have it emailed to ' + holderHint + ' instead, extend the voucher first.'
                  : v.sent_to_recipient
                    ? 'It went to its recipient, whose email isn\'t on file any more (never to the buyer), so the new code is shown here, once, to give to them.'
                    : 'There is no email address on file, so the new code is shown here, once, to give to them.'}
              </p>
              <AskFirst {...ask} label="Make a new code" yes="Yes, a new code" testId="vch-reissue"
                question={newCode ? 'Make another new code? The one on show stops working too.' : 'Make a new code? The old one stops working now.'}
                onYes={() => act.mutate({ path: 'reissue', body: {} })} />
            </Panel>
          )}

          {panel === 'adjust' && (
            <Panel title="Adjust what is on it" testId="vch-panel-adjust">
              <p className="text-sm text-muted-foreground">For a spend the till couldn&apos;t record (taken as Other voucher while offline), or to put a mistake right.</p>
              <Field label="Settles a till's Other voucher payment" hint="Optional. Its amount is taken off, once.">
                <Pick label="Settles a till's Other voucher payment" value={paymentId} onChange={x => { setPaymentId(x); setAsking(false) }} data-testid="vch-adjust-payment" className="w-full"
                  options={[{ value: '', label: 'None' }, ...(payments.data || []).map(p => ({ value: p.id, label: p.venue_name + ', ' + when(p.at) + (p.check_number ? ', check ' + p.check_number : '') + ': ' + pounds(p.amount) }))]} />
              </Field>
              <ErrorNote error={payments.error} />
              {v.kind === 'item' ? (
                <p className="text-sm">An item voucher is used whole: this marks it used ({pounds(v.face_value_pence)}).</p>
              ) : !payment && (
                <div className="flex flex-wrap items-center gap-3">
                  <Segmented value={direction} onChange={d => { setDirection(d); setAsking(false) }} testid="vch-adjust-direction" label="Take off or add"
                    options={[{ value: 'off', label: 'Take off' }, { value: 'on', label: 'Add' }]} />
                  <PriceInput pence={amount} onChange={x => { setAmount(x); setAsking(false) }} placeholder="0.00" aria-label="Amount"
                    className={cn(inputCls, 'w-32')} data-testid="vch-adjust-amount" />
                </div>
              )}
              {split && !adjustWhy && (
                <p className="text-sm font-medium" data-testid="vch-adjust-preview">
                  {split.amount ? signed(split.amount) + (split.back ? ', out of what was left on it when it ran out' : ', leaving ' + pounds(split.after)) + '.' : 'Nothing is left to take.'}
                  {split.back > 0 && v.kind !== 'item' && ' Extending it later puts back what is left of that, ' + pounds(Math.max(0, (lapsed?.amount || 0) - split.back)) + '.'}
                  {split.lost > 0 && ' ' + pounds(split.lost) + ' more couldn\'t be taken: it is recorded as lost.'}
                </p>
              )}
              {adjustWhy && adjustAmount != null && <p className="text-sm text-amber-800" data-testid="vch-adjust-problem">{adjustWhy}</p>}
              <Reason value={reason} onChange={setReason} testId="vch-adjust-reason" />
              <AskFirst {...ask} ready={!adjustWhy && !needReason} label="Adjust" yes="Yes, adjust it" testId="vch-adjust"
                question={split ? (split.amount ? signed(split.amount) + ' on this voucher' : 'Record ' + pounds(split.lost) + ' as lost') + (split.lost && split.amount ? ', and ' + pounds(split.lost) + ' as lost' : '') + '?' : ''}
                onYes={() => act.mutate({ path: 'adjust', body: { reason, ...(payment ? { payment_id: payment.id } : { amount_pence: adjustAmount }) } })} />
            </Panel>
          )}

          {(panel === 'freeze' || panel === 'unfreeze') && (
            <Panel title={panel === 'freeze' ? 'Put it on hold' : 'Take it off hold'} testId={'vch-panel-' + panel}>
              <p className="text-sm">{panel === 'freeze' ? 'On hold, it can\'t be spent anywhere until it is taken off hold.' : 'Taken off hold, it can be spent again.'}</p>
              <Reason value={reason} onChange={setReason} testId={'vch-' + panel + '-reason'} />
              <AskFirst {...ask} ready={!needReason}
                label={panel === 'freeze' ? 'Put on hold' : 'Take off hold'} yes={panel === 'freeze' ? 'Yes, put it on hold' : 'Yes, take it off hold'}
                testId={'vch-' + panel} question={panel === 'freeze' ? 'Put this voucher on hold?' : 'Take this voucher off hold?'}
                onYes={() => act.mutate({ path: panel, body: { reason } })} />
            </Panel>
          )}

          {panel === 'cancel' && (
            <Panel title="Cancel this voucher" testId="vch-panel-cancel">
              {!v.activated_at && v.status === 'pending' ? (
                <p className="text-sm" data-testid="vch-cancel-unpaid">Nobody has paid for it yet, so nothing is on it. Cancelling it also clears the names, emails and message typed for it now, and a website payment that still comes in is refunded. It can&apos;t be undone.</p>
              ) : (
                <p className="text-sm">Cancelling takes what is left off it ({v.kind === 'item' ? valueLine(v) : pounds(v.balance_pence)}) for good. The buyer gets no money back{webPaid && v.sale.channel === 'web' ? ': to give it back, refund its sale instead' : ''}. It can&apos;t be undone.</p>
              )}
              <Reason value={reason} onChange={setReason} testId="vch-cancel-reason" />
              <Field label={'Type ' + CANCEL_WORD + ' to confirm'}>
                <input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" className={inputCls} data-testid="vch-cancel-typed" />
              </Field>
              <Btn kind="danger" busy={busy} disabled={needReason || typed !== CANCEL_WORD} data-testid="vch-cancel-go"
                onClick={() => act.mutate({ path: 'cancel', body: { reason, confirm: CANCEL_WORD } })}>Cancel this voucher</Btn>
            </Panel>
          )}

          {panel === 'forget' && (
            <Panel title="Forget a person" testId="vch-panel-forget">
              <Field label="Whose details" group>
                <Segmented value={forgetRole} onChange={setForgetRole} testid="vch-forget-role" label="Whose details"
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
                <input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" className={inputCls} data-testid="vch-forget-typed" />
              </Field>
              <Btn kind="danger" busy={busy} disabled={typed !== FORGET_WORD} data-testid="vch-forget-go"
                onClick={() => act.mutate({ path: 'forget', body: { role: forgetRole, confirm: FORGET_WORD } })}>Forget {forgetRole === 'buyer' ? 'the buyer' : 'the recipient'}</Btn>
            </Panel>
          )}
          <ErrorNote error={lostAnswer(act.error) ? 'No answer came back, so it may have been done. What is left and the history here are read again: look at them before you try again.' : act.error} />
        </section>
      )}

      <Section title="About it" testid="vch-drawer-facts" bodyClass="space-y-0">
        <Row label="For" testId="vch-drawer-recipient">{[v.recipient_name, v.recipient_email_hint].filter(Boolean).join(', ') || notRecorded}</Row>
        <Row label="Bought by" testId="vch-drawer-buyer">{[v.buyer_name, v.buyer_email_hint].filter(Boolean).join(', ') || notRecorded}</Row>
        {v.from_name && <Row label="From">{v.from_name}</Row>}
        {v.message && <Row label="Message">{v.message}</Row>}
        {v.deliver_on && (
          <Row label="Send date" testId="vch-drawer-deliver">
            {dayWords(v.deliver_on)}{v.delivered_at ? ', delivered ' + when(v.delivered_at) : ''}
          </Row>
        )}
        <Row label="Spent at">{where}{spendOn ? ': ' + spendOn : ''}</Row>
        <Row label={selling ? 'Being sold' : never ? 'Never sold' : 'Sold'} testId="vch-drawer-sold">{never && !v.sold_channel ? 'Cancelled before a sale' : soldLine(v)}{v.activated_at ? ', ' + dayWords(v.activated_at, tz) : ''}{v.sold_by ? ' by ' + v.sold_by : ''}{selling ? ': not paid yet' : never && v.sold_channel ? ': never paid' : ''}</Row>
        {v.sale && v.sale.channel === 'office' && (
          <Row label="Paid" testId="vch-drawer-paid">{PAID_BY_WORDS[v.sale.paid_by] || 'Outside Macaroonie'}{v.sale.reference ? ', ' + v.sale.reference : ''}</Row>
        )}
        {/* W1: a website sale, paid by card; its refunds and disputes are on the Sales tab. */}
        {v.sale && v.sale.channel === 'web' && (
          <Row label={webPaid ? 'Paid' : 'Payment'} testId="vch-drawer-paid">
            {webPaid ? 'Card, on the website' : 'By card on the website'}{v.sale.status === 'paid' ? '' : ': ' + saleState(v.sale.status).toLowerCase()}
          </Row>
        )}
        {v.vat_kind === 'spv' && <Row label="VAT">{v.vat_rate}%, paid when it was sold</Row>}
        {v.batch && <Row label="Printed card" testId="vch-drawer-batch">Batch {v.batch.name}{v.batch.status === 'cancelled' ? ' (cancelled)' : ''}</Row>}
        {/* W1 review fixes: the way to its sale (its refunds and card disputes), unless that sale is open under the drawer. */}
        {v.sale && onOpenSale && v.sale.id !== saleOpen && (
          <div className="pt-3"><Btn onClick={trySale} data-testid="vch-drawer-sale"><Receipt className="w-4 h-4" /> Open its sale</Btn></div>
        )}
      </Section>

      <Section title="Emails" testid="vch-emails">
        {/* A voucher never sold was never emailed, so it has no page anyone could open (website steps' merge fixes). */}
        {!never && (
          <p className="text-sm text-muted-foreground" data-testid="vch-opened">
            {v.first_viewed_at
              ? 'Its page was opened ' + plural(v.views, 'time') + ', first on ' + when(v.first_viewed_at) + ' (a mail app can open it too).'
              : 'Its page hasn\'t been opened yet, as far as we can tell.'}
          </p>
        )}
        <ErrorNote error={emails.error} />
        {(emails.data || []).length ? (
          <ul className="divide-y" data-testid="vch-email-list">{emails.data.map(e => <EmailRow key={e.id} e={e} />)}</ul>
        ) : emails.data && (
          <p className="text-sm" data-testid="vch-emails-none">
            {never ? 'None: it was never sold.' : holderHint ? 'No emails yet.' : 'No emails: there is no email address on file for it.'}
          </p>
        )}
        {canUse && resendWhy && (holderHint || v.sent_to_recipient) && LIVE.includes(v.state) && (
          <p className="text-sm text-muted-foreground" data-testid="vch-resend-why">{resendWhy}</p>
        )}
      </Section>

      <Section title="History" testid="vch-history">
        <ErrorNote error={history.error} />
        {history.data && !history.data.length && (
          <p className="text-sm" data-testid="vch-history-none">
            {selling ? 'Nothing yet: its history starts when the sale is paid.' : 'Nothing has happened to it yet.'}
          </p>
        )}
        <ol className="divide-y">
          {(history.data || []).map(h => (
            <li key={h.id} className="py-2 first:pt-0 last:pb-0" data-testid={'vch-history-' + h.kind}>
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-semibold">{HISTORY_WORDS[h.kind] || h.kind}</span>
                {h.amount_pence !== 0 && <span className="tabular-nums">{signed(h.amount_pence)}</span>}
                {h.lost_pence > 0 && <span className="tabular-nums text-amber-800">{pounds(h.lost_pence)} lost</span>}
                <span className="text-muted-foreground ml-auto tabular-nums">{pounds(h.balance_after)} left</span>
              </div>
              <p className="text-sm text-muted-foreground">
                {[when(h.created_at), h.venue_name, h.channel && h.channel !== 'office' && h.channel !== 'web' ? h.channel : null, h.created_by].filter(Boolean).join(', ')}
              </p>
              {h.note && <p className="text-sm break-words">{h.note}</p>}
            </li>
          ))}
        </ol>
      </Section>
    </>
  )
}
