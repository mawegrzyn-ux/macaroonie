// src/components/vouchers/IssueModal.jsx
//
// Issue vouchers from the office (gift vouchers step V2, D20): vouchers paid
// for outside Macaroonie (a bank transfer, an invoice, a card terminal
// Macaroonie doesn't run, cash at the office). A design on sale and sold
// from the office, an amount it sells for (saleAmountProblem(), the API's
// own rule), 1 to 50 vouchers, how it was paid and a reference, who paid,
// the name it is from and a message (on every voucher issued) and, for one
// voucher, who it is for. Issue asks once more, then POST
// /api/vouchers/issue answers with the codes: shown here once, with Copy and
// Print, and never again (the list and the voucher show the last 4 only), so
// the header's Close asks first. One voucher's codes screen speaks of one
// code. A refusal shows in the footer, beside the button that was pressed.
// Drawn into document.body (createPortal), so the overlay covers the window
// from the top. Owner or admin with Manage; the API's gate is the real check.
//
// Emails (step V5): a voucher with the recipient's email is emailed to them
// (at the settings' send hour on a send date, or at once), and its code isn't
// shown here; with one voucher and the buyer's email, a copy can go to the
// buyer (a receipt with no code when the recipient is emailed, D15).

import { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Copy, Printer, CircleCheck, TriangleAlert } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Modal, Field, ErrorNote, inputCls } from '@/components/staff/shared'
import { PriceInput } from '@/components/menus/shared'
import { saleAmountProblem, sendDateProblem, PAID_BY, PAID_BY_WORDS, MAX_ISSUE, MESSAGE_MAX, dayWords } from '@shared/vouchers.js'
import { DateButton } from '@/components/staff/shared'
import { IntInput, Note, Check, btn, primaryBtn, textareaCls, pounds } from './parts'
import { priceLine } from './DesignsTab'

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
// The modal is drawn into document.body: inside the Vouchers tab's space-y-4
// column its fixed overlay took a 16 px margin-top. The shared Modal is left as it is.
const portal = node => createPortal(node, document.body)

/** Print the codes from a hidden frame: the page itself stays as it is. */
function printCodes(rows, title) {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(frame)
  const body = rows.map(r => `<tr><td>${esc(r.voucher_no)}</td><td class="code">${esc(r.code)}</td><td>${esc(pounds(r.face_value_pence))}</td><td>${esc(dayWords(r.expires_on))}</td></tr>`).join('')
  const doc = frame.contentDocument
  doc.open()
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font:14px/1.4 system-ui,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0 0 4px}p{margin:0 0 16px;color:#444}
    table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:8px;text-align:left}
    .code{font:600 16px ui-monospace,monospace;letter-spacing:1px}</style></head><body>
    <h1>${esc(title)}</h1><p>${rows.length === 1 ? 'Keep this code safe: whoever has it can spend the voucher.' : 'Keep these codes safe: whoever has a code can spend the voucher.'}</p>
    <table><thead><tr><th>Voucher</th><th>Code</th><th>Value</th><th>Can be spent until</th></tr></thead><tbody>${body}</tbody></table>
    </body></html>`)
  doc.close()
  frame.contentWindow.focus()
  frame.contentWindow.print()
  setTimeout(() => frame.remove(), 60_000)
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const hourWords = h => String(h ?? 9).padStart(2, '0') + ':00'
const whenWords = at => {
  try {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(at))
  } catch { return String(at) }
}

export default function IssueModal({ designs, settings, onClose, onIssued }) {
  const api = useApi()
  const qc = useQueryClient()
  const offered = useMemo(() => designs.filter(d => d.status === 'on_sale' && d.product.sell.office), [designs])
  const [designId, setDesignId] = useState(offered[0]?.id || '')
  const design = offered.find(d => d.id === designId) || null
  const [amount, setAmount] = useState(() => offered[0]?.product.amounts[0] ?? null)
  const [count, setCount] = useState(1)
  const [paidBy, setPaidBy] = useState('bank_transfer')
  const [reference, setReference] = useState('')
  const [buyer, setBuyer] = useState({ name: '', email: '' })
  const [recipient, setRecipient] = useState({ name: '', email: '' })
  const [fromName, setFromName] = useState('')
  const [message, setMessage] = useState('')
  const [deliverOn, setDeliverOn] = useState('')
  const [copyToBuyer, setCopyToBuyer] = useState(false)
  const [asking, setAsking] = useState(false)
  const [copied, setCopied] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const codesRef = useRef(null)

  const pickDesign = id => {
    const d = offered.find(x => x.id === id)
    setDesignId(id)
    setAmount(d?.product.amounts[0] ?? null)
    setAsking(false)
  }
  const isItem = design?.kind === 'item'
  const pence = isItem ? design.product.amounts[0] : amount
  const amountProblem = design ? saleAmountProblem(design.product, design.kind, pence) : 'Pick a design'
  // Who is emailed: the recipient (one voucher, their email), and the buyer's copy if asked.
  const toRecipient = count === 1 && EMAIL_RE.test(recipient.email.trim())
  const canCopy = count === 1 && EMAIL_RE.test(buyer.email.trim())
  const sendWhy = toRecipient && deliverOn ? sendDateProblem(deliverOn) : null
  const sendHour = hourWords(settings?.settings?.send_hour)
  const issue = useMutation({
    mutationFn: () => api.post('/vouchers/issue', {
      design_id: design.id, amount_pence: pence, count, paid_by: paidBy, reference,
      buyer, ...(count === 1 ? { recipient } : {}), from_name: fromName, message,
      ...(toRecipient && deliverOn ? { deliver_on: deliverOn } : {}),
      ...(canCopy && copyToBuyer ? { copy_to_buyer: true } : {}),
    }),
    onSuccess: () => {
      onIssued?.()
      qc.invalidateQueries({ queryKey: ['vouchers', 'list'] })
      qc.invalidateQueries({ queryKey: ['vouchers', 'summary'] })
      qc.invalidateQueries({ queryKey: ['vouchers', 'designs'] })
    },
    onSettled: () => setAsking(false),
  })
  const done = issue.data
  const shown = done ? done.vouchers.filter(v => v.code) : []
  const title = !done ? 'Issue vouchers'
    : !shown.length ? 'Voucher issued'
    : done.vouchers.length === 1 ? 'Your voucher\'s code' : 'Your ' + done.vouchers.length + ' vouchers\' codes'

  const copy = async () => {
    const text = shown.map(v => v.voucher_no + '  ' + v.code + '  ' + pounds(v.face_value_pence)).join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      // No clipboard (an old browser or no permission): select the codes for a long press.
      const r = document.createRange()
      r.selectNodeContents(codesRef.current)
      const sel = window.getSelection()
      sel.removeAllRanges()
      sel.addRange(r)
    }
  }

  if (done && !shown.length) {
    // Emailed to its recipient: no code on show here, so nothing to lose by closing.
    // Portalled like the other two screens (wave 3 merge fixes).
    const v = done.vouchers[0]
    return portal(
      <Modal title={title} onClose={onClose} footer={(
        <button type="button" className={cn(primaryBtn, 'ml-auto')} onClick={onClose} data-testid="vch-issued-done">Done</button>
      )}>
        <p className="text-sm inline-flex items-start gap-2" data-testid="vch-issued-emailed">
          <CircleCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <span>
            {v.voucher_no} issued, {pounds(done.sale.total_pence)} paid by {PAID_BY_WORDS[done.sale.paid_by].toLowerCase()}.
            {' '}It is emailed to {v.emailed.to_hint}{v.emailed.deliver_on ? ' on ' + whenWords(v.emailed.due_at) : ' now'}, with its code:
            {' '}you won&apos;t see the code here.{v.copy ? ' A receipt goes to ' + v.copy.to_hint + ' now.' : ''}
          </span>
        </p>
        <p className="text-xs text-muted-foreground">Open the voucher to see its emails, or to send it again.</p>
      </Modal>
    )
  }

  if (done) {
    // The header's Close asks first: the codes are never shown again. One
    // voucher's screen speaks of one code.
    const one = shown.length === 1
    return portal(
      // Another window than the form's (key), and its own question goes before the kit's.
      <Modal key="codes" dirty={false} title={title} onClose={() => setLeaving(true)} footer={leaving ? (
        <>
          <span className="text-sm flex-1 min-w-0 self-center text-amber-900" data-testid="vch-codes-leave-ask">
            {one ? 'Close without keeping it? The code isn\'t shown again.' : 'Close without keeping them? The codes aren\'t shown again.'}
          </span>
          <button type="button" className={primaryBtn} onClick={() => setLeaving(false)} data-testid="vch-codes-leave-back">{one ? 'Keep it showing' : 'Keep them showing'}</button>
          <button type="button" className={btn} onClick={onClose} data-testid="vch-codes-leave-yes">Yes, close</button>
        </>
      ) : (
        <>
          <button type="button" className={btn} onClick={copy} data-testid="vch-codes-copy"><Copy className="w-4 h-4" /> {copied ? 'Copied' : one ? 'Copy code' : 'Copy codes'}</button>
          <button type="button" className={btn} onClick={() => printCodes(shown, one ? 'Gift voucher' : 'Gift vouchers')} data-testid="vch-codes-print"><Printer className="w-4 h-4" /> Print</button>
          <button type="button" className={cn(primaryBtn, 'ml-auto')} onClick={onClose} data-testid="vch-codes-done">{one ? 'I\'ve kept it: close' : 'I\'ve kept them: close'}</button>
        </>
      )}>
        <Note testId="vch-codes-once">
          <span className="inline-flex items-start gap-2">
            <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {one
                ? 'This code is shown only this once. Copy or print it now: afterwards the voucher shows its last 4 characters only. Whoever has the code can spend the voucher.'
                : 'These codes are shown only this once. Copy or print them now: afterwards the vouchers show their last 4 characters only. Whoever has a code can spend the voucher.'}
            </span>
          </span>
        </Note>
        <p className="text-sm text-muted-foreground inline-flex items-center gap-2">
          <CircleCheck className="w-4 h-4 text-emerald-700" />
          {one ? 'Issued' : done.vouchers.length + ' issued'}, {pounds(done.sale.total_pence)} paid by {PAID_BY_WORDS[done.sale.paid_by].toLowerCase()}.
          {one ? ' It can be spent now.' : ' They can be spent now.'}
        </p>
        <div ref={codesRef} className="rounded-xl border divide-y" data-testid="vch-codes">
          {shown.map(v => (
            <div key={v.id} className="px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-mono text-xs text-muted-foreground">{v.voucher_no}</span>
              <span className="font-mono text-base font-semibold tracking-wider select-all" data-testid="vch-code">{v.code}</span>
              <span className="text-sm tabular-nums ml-auto">{pounds(v.face_value_pence)}</span>
              <span className="w-full text-xs text-muted-foreground">
                Can be spent until {dayWords(v.expires_on)}{v.copy ? '. The voucher is emailed to ' + v.copy.to_hint + ' too.' : ''}
              </span>
            </div>
          ))}
        </div>
      </Modal>
    )
  }

  return portal(
    <Modal title={title} onClose={onClose} footer={(
      <>
        {/* A refusal shows here, by the button: the form above can be scrolled away from it. */}
        {issue.error && <div className="w-full" data-testid="vch-issue-error"><ErrorNote error={issue.error} /></div>}
        {asking ? (
          <>
            <span className="text-sm flex-1 min-w-0 self-center" data-testid="vch-issue-ask">
              Issue {count === 1 ? 'a voucher' : count + ' vouchers'} of {pounds(pence)} ({pounds(pence * count)})?
            </span>
            <button type="button" className={primaryBtn} onClick={() => issue.mutate()} disabled={issue.isPending} data-testid="vch-issue-yes">
              {issue.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Yes, issue
            </button>
            <button type="button" className={btn} onClick={() => setAsking(false)} data-testid="vch-issue-back">Back</button>
          </>
        ) : (
          <button type="button" className={primaryBtn} onClick={() => setAsking(true)} disabled={!!amountProblem || !design || !!sendWhy}
            data-testid="vch-issue-go">Issue</button>
        )}
      </>
    )}>
      {!offered.length ? (
        <Note testId="vch-issue-none">No design is on sale from the office. Open a design, put it on sale and tick Office under where it is sold.</Note>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            For vouchers paid outside Macaroonie: a bank transfer, an invoice, a card terminal or cash at the office. They count
            as sold by Head office and can be spent as soon as they are issued.
          </p>
          <Field label="Design">
            <select value={designId} onChange={e => pickDesign(e.target.value)} className="h-12 w-full rounded-lg border bg-background px-3 text-sm touch-manipulation" data-testid="vch-issue-design">
              {offered.map(d => <option key={d.id} value={d.id}>{d.name}: {priceLine(d)}</option>)}
            </select>
          </Field>
          {isItem ? (
            <p className="text-sm" data-testid="vch-issue-price">{design.product.item?.label || design.name}, {pounds(design.product.amounts[0])} each</p>
          ) : design && (
            <Field label="Amount" group>
              <div className="flex flex-wrap gap-2">
                {design.product.amounts.map(a => (
                  <button key={a} type="button" aria-pressed={amount === a} onClick={() => { setAmount(a); setAsking(false) }} data-testid={'vch-issue-amount-' + a}
                    className={cn('h-12 min-w-[64px] px-4 rounded-lg border text-sm font-medium touch-manipulation', amount === a ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-muted')}>
                    {pounds(a)}
                  </button>
                ))}
                {design.product.open && (
                  <PriceInput pence={design.product.amounts.includes(amount) ? null : amount} onChange={v => { setAmount(v); setAsking(false) }}
                    placeholder={'Other: ' + pounds(design.product.open.min) + ' to ' + pounds(design.product.open.max)}
                    className="h-12 w-48 touch-manipulation" aria-label="Other amount" data-testid="vch-issue-other" />
                )}
              </div>
            </Field>
          )}
          {design && amountProblem && <p className="text-xs text-amber-800" data-testid="vch-issue-problem">{amountProblem}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={'How many (1 to ' + MAX_ISSUE + ')'}>
              <IntInput value={count} min={1} max={MAX_ISSUE} onChange={v => { setCount(v); setAsking(false) }} className="w-28" aria-label="How many" data-testid="vch-issue-count" />
            </Field>
            <Field label="Paid by">
              <select value={paidBy} onChange={e => setPaidBy(e.target.value)} className="h-12 w-full rounded-lg border bg-background px-3 text-sm touch-manipulation" data-testid="vch-issue-paid-by">
                {PAID_BY.map(p => <option key={p} value={p}>{PAID_BY_WORDS[p]}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Reference" hint="Optional: the invoice or transfer reference.">
            <input value={reference} maxLength={120} onChange={e => setReference(e.target.value)} className={cn(inputCls, 'h-12')} data-testid="vch-issue-ref" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Who paid" hint="Optional: a person or a company.">
              <input value={buyer.name} maxLength={120} onChange={e => setBuyer(b => ({ ...b, name: e.target.value }))} className={cn(inputCls, 'h-12')} data-testid="vch-issue-buyer" />
            </Field>
            <Field label="Their email" hint="Optional.">
              <input type="email" inputMode="email" value={buyer.email} maxLength={200} onChange={e => setBuyer(b => ({ ...b, email: e.target.value }))} className={cn(inputCls, 'h-12')} data-testid="vch-issue-buyer-email" />
            </Field>
          </div>
          {count === 1 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Who it is for" hint="Optional.">
                <input value={recipient.name} maxLength={120} onChange={e => setRecipient(r => ({ ...r, name: e.target.value }))} className={cn(inputCls, 'h-12')} data-testid="vch-issue-recipient" />
              </Field>
              <Field label="Their email" hint="Optional: the voucher is emailed to them, with its code.">
                <input type="email" inputMode="email" value={recipient.email} maxLength={200} onChange={e => setRecipient(r => ({ ...r, email: e.target.value }))} className={cn(inputCls, 'h-12')} data-testid="vch-issue-recipient-email" />
              </Field>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground" data-testid="vch-issue-many">With more than one voucher, you get the codes to hand out; a recipient is for one voucher at a time.</p>
          )}
          {toRecipient && (
            <Field label="Send it on" hint={'Optional: it goes at ' + sendHour + ' (your Settings) on that day, in Head office\'s time; empty: as soon as it is issued. Its expiry runs from that day.'}>
              <div className="flex flex-wrap items-center gap-2">
                <DateButton value={deliverOn} onChange={d => { setDeliverOn(d); setAsking(false) }} label="Send date" placeholder="As soon as it is issued" className="h-12" />
                {deliverOn && <button type="button" className={btn} onClick={() => setDeliverOn('')} data-testid="vch-issue-send-now">Send now instead</button>}
              </div>
              {sendWhy && <p className="text-xs text-amber-800 mt-1" data-testid="vch-issue-send-problem">{sendWhy}</p>}
            </Field>
          )}
          {canCopy && (
            <Check checked={copyToBuyer} onChange={setCopyToBuyer} testId="vch-issue-copy"
              hint={toRecipient ? 'A receipt with the voucher number, value and send date, without the code.' : 'The voucher itself, with its code.'}>
              Email the buyer a copy
            </Check>
          )}
          <Field label="From" hint={count === 1 ? 'Optional: the name on the gift.' : 'Optional: the name on every one of these vouchers.'}>
            <input value={fromName} maxLength={80} onChange={e => setFromName(e.target.value)} className={cn(inputCls, 'h-12')} data-testid="vch-issue-from" />
          </Field>
          <Field label="Message" hint={(count === 1 ? 'Optional' : 'Optional, on every one of these vouchers') + ', up to ' + MESSAGE_MAX + ' characters.'}>
            <textarea value={message} maxLength={MESSAGE_MAX} rows={2} onChange={e => setMessage(e.target.value)} className={textareaCls} data-testid="vch-issue-message" />
          </Field>
          <Note tone="blue" testId="vch-issue-how">
            {toRecipient
              ? 'The voucher is emailed to its recipient' + (deliverOn && !sendWhy ? ' on ' + dayWords(deliverOn) + ' at ' + sendHour : ' as soon as it is issued') + ', with its code: you won\'t see the code here.'
              : count === 1
                ? 'Add the recipient\'s email and the voucher is emailed to them. Without it you see the code, once, to copy or print.'
                : 'You see the codes, once, to copy or print. To email a voucher to someone, issue it on its own with their email.'}
          </Note>
        </>
      )}
    </Modal>,
  )
}
