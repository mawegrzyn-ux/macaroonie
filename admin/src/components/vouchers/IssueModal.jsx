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
// Owner or admin with Manage; the API's gate is the real check. The things
// that are often left empty (who paid, a reference, a message) are folded.
//
// Emails (step V5): a voucher with the recipient's email is emailed to them
// (at the settings' send hour on a send date, or at once), and its code isn't
// shown here; with one voucher and the buyer's email, a copy can go to the
// buyer (a receipt with no code when the recipient is emailed, D15).

import { useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, Copy, Printer } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, Check, DateButton, ErrorNote, Field, Modal, Note, Pick, inputCls } from '@/components/kit'
import { saleAmountProblem, sendDateProblem, PAID_BY, PAID_BY_WORDS, MAX_ISSUE, MESSAGE_MAX, dayWords } from '@shared/vouchers.js'
import { AmountPick, IntInput } from './parts'
import { lostAnswer, plural, pounds, priceLine } from './voucherWords'

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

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
    body{font:14px/1.4 system-ui,sans-serif;margin:24px;color:#111}h2{font-size:18px;margin:0 0 4px}p{margin:0 0 16px;color:#444}
    table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:8px;text-align:left}
    .code{font:600 16px ui-monospace,monospace;letter-spacing:1px}</style></head><body>
    <h2>${esc(title)}</h2><p>${rows.length === 1 ? 'Keep this code safe: whoever has it can spend the voucher.' : 'Keep these codes safe: whoever has a code can spend the voucher.'}</p>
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
  const [copied, setCopied] = useState(null)   // null | 'yes' | 'no': this browser wouldn't, so they are selected instead
  const [leaving, setLeaving] = useState(false)
  const [more, setMore] = useState(false)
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
    onSuccess: () => onIssued?.(),
    // After an error too: it may have been done and only the answer lost.
    onSettled: () => {
      setAsking(false)
      for (const key of ['list', 'summary', 'designs']) qc.invalidateQueries({ queryKey: ['vouchers', key] })
    },
  })
  const done = issue.data
  const shown = done ? done.vouchers.filter(v => v.code) : []
  const title = !done ? 'Sell a voucher'
    : !shown.length ? 'Voucher sold'
    : done.vouchers.length === 1 ? 'Your voucher\'s code' : 'Your ' + done.vouchers.length + ' vouchers\' codes'

  const copy = async () => {
    const text = shown.map(v => v.voucher_no + '  ' + v.code + '  ' + pounds(v.face_value_pence)).join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopied('yes')
    } catch {
      // No clipboard (an old browser or no permission): select the codes for a long press.
      const r = document.createRange()
      r.selectNodeContents(codesRef.current)
      const sel = window.getSelection()
      sel.removeAllRanges()
      sel.addRange(r)
      setCopied('no')
    }
  }

  if (done && !shown.length) {
    // Emailed to its recipient: no code on show here, so nothing to lose by closing.
    const v = done.vouchers[0]
    return (
      <Modal key="emailed" dirty={false} title={title} onClose={onClose} footer={<Btn kind="main" onClick={onClose} data-testid="vch-issued-done">Done</Btn>}>
        <Note tone="done" testid="vch-issued-emailed">
          {v.voucher_no} sold, {pounds(done.sale.total_pence)} paid by {PAID_BY_WORDS[done.sale.paid_by].toLowerCase()}.
          {' '}It is emailed to {v.emailed.to_hint}{v.emailed.deliver_on ? ' on ' + whenWords(v.emailed.due_at) : ' now'}, with its code:
          {' '}you won&apos;t see the code here.{v.copy ? ' A receipt goes to ' + v.copy.to_hint + ' now.' : ''}
        </Note>
        <p className="text-sm text-muted-foreground">Open the voucher to see its emails, or to send it again.</p>
      </Modal>
    )
  }

  if (done) {
    // Closing asks first: the codes are never shown again. One voucher's
    // screen speaks of one code.
    const one = shown.length === 1
    return (
      // Another window than the form's (key), and its own question goes before the kit's.
      <Modal key="codes" dirty={false} title={title} onClose={() => setLeaving(true)} footer={leaving ? (
        <div className="w-full" data-testid="vch-codes-leave-ask">
          <Ask title={one ? 'Close without keeping it?' : 'Close without keeping them?'} text={one ? 'The code isn\'t shown again.' : 'The codes aren\'t shown again.'}
            yes="Yes, close" no={one ? 'Keep it showing' : 'Keep them showing'} onYes={onClose} onNo={() => setLeaving(false)} testid="vch-codes-leave" />
        </div>
      ) : (
        <>
          <Btn kind="main" onClick={copy} data-testid="vch-codes-copy"><Copy className="w-4 h-4" /> {copied === 'yes' ? 'Copied' : copied === 'no' ? 'Selected: copy it from here' : one ? 'Copy the code' : 'Copy the codes'}</Btn>
          <Btn onClick={() => printCodes(shown, one ? 'Gift voucher' : 'Gift vouchers')} data-testid="vch-codes-print"><Printer className="w-4 h-4" /> Print</Btn>
          <Btn className="ml-auto" onClick={onClose} data-testid="vch-codes-done">{one ? 'I\'ve kept it: close' : 'I\'ve kept them: close'}</Btn>
        </>
      )}>
        <Note testid="vch-codes-once">
          {one
            ? 'This code is shown only this once. Copy or print it now: afterwards the voucher shows its last 4 characters only. Whoever has the code can spend the voucher.'
            : 'These codes are shown only this once. Copy or print them now: afterwards the vouchers show their last 4 characters only. Whoever has a code can spend the voucher.'}
        </Note>
        <p className="text-sm">
          {one ? 'Sold' : done.vouchers.length + ' sold'}, {pounds(done.sale.total_pence)} paid by {PAID_BY_WORDS[done.sale.paid_by].toLowerCase()}.
          {one ? ' It can be spent now.' : ' They can be spent now.'}
        </p>
        <div ref={codesRef} className="rounded-xl border divide-y" data-testid="vch-codes">
          {shown.map(v => (
            <div key={v.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-mono text-base font-semibold tracking-wider select-all" data-testid="vch-code">{v.code}</span>
              <span className="text-sm font-semibold tabular-nums ml-auto">{pounds(v.face_value_pence)}</span>
              <span className="w-full text-sm text-muted-foreground">
                {v.voucher_no}, can be spent until {dayWords(v.expires_on)}{v.copy ? '. The voucher is emailed to ' + v.copy.to_hint + ' too.' : ''}
              </span>
            </div>
          ))}
        </div>
      </Modal>
    )
  }

  const holds = !!(reference || buyer.name || buyer.email || recipient.name || recipient.email || fromName || message || count > 1 || amount !== (design?.product.amounts[0] ?? null))
  const typed = (set, key) => e => set(x => ({ ...x, [key]: e.target.value }))
  return (
    // It stays open while they are being made: a code is shown only once.
    <Modal title={title} onClose={() => { if (!issue.isPending) onClose() }} dirty={holds && !issue.isPending} footer={(
      <>
        {/* A refusal shows here, by the button: the form above can be scrolled away from it. */}
        {issue.error && <div className="w-full" data-testid="vch-issue-error"><ErrorNote error={lostAnswer(issue.error) ? 'No answer came back, so they may have been sold. Close this and look at the newest vouchers before you try again.' : issue.error} /></div>}
        {asking ? (
          <div className="w-full" data-testid="vch-issue-ask">
            <Ask title={'Sell ' + (count === 1 ? 'a voucher' : count + ' vouchers') + ' of ' + pounds(pence) + '?'}
              text={issue.isPending ? 'Making the ' + (count === 1 ? 'voucher' : 'vouchers') + '. Keep this open.' : (count === 1 ? '' : pounds(pence * count) + ' in all. ') + (toRecipient ? 'It is emailed to ' + recipient.email.trim() + '.' : count === 1 ? 'You see its code next, once.' : 'You see their codes next, once.')}
              yes={count === 1 ? 'Yes, sell it' : 'Yes, sell them'} no="Back" danger={false} busy={issue.isPending} onYes={() => issue.mutate()} onNo={() => setAsking(false)} testid="vch-issue" />
          </div>
        ) : (
          <>
            <Btn kind="main" onClick={() => setAsking(true)} disabled={!!amountProblem || !design || !!sendWhy}
              data-testid="vch-issue-go">Sell {plural(count, 'voucher')}{pence && !amountProblem ? ', ' + pounds(pence * count) : ''}</Btn>
            <Btn onClick={onClose}>Cancel</Btn>
          </>
        )}
      </>
    )}>
      {!offered.length ? (
        <Note testid="vch-issue-none">Nothing is on sale from the office. Open a design, put it on sale and tick Office under where it is sold.</Note>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            For vouchers already paid for some other way: a bank transfer, an invoice, a card terminal or cash. They can be
            spent straight away.
          </p>
          <Field label="What they bought">
            <Pick label="What they bought" value={designId} onChange={pickDesign} className="w-full" data-testid="vch-issue-design" options={offered.map(d => ({ value: d.id, label: d.name + ': ' + priceLine(d) }))} />
          </Field>
          {isItem ? (
            <p className="text-sm" data-testid="vch-issue-price">{design.product.item?.label || design.name}, {pounds(design.product.amounts[0])} each</p>
          ) : design && (
            <Field label="Amount" group>
              <AmountPick product={design.product} value={amount} onChange={v => { setAmount(v); setAsking(false) }} testid="vch-issue-amount-" otherTestid="vch-issue-other" otherLabel="Other amount" />
            </Field>
          )}
          {design && amountProblem && <p className="text-sm text-amber-800" data-testid="vch-issue-problem">{amountProblem}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="How many" hint={'From 1 to ' + MAX_ISSUE + '.'}>
              <IntInput value={count} min={1} max={MAX_ISSUE} onChange={v => { setCount(v); setAsking(false) }} aria-label="How many" data-testid="vch-issue-count" />
            </Field>
            <Field label="Paid by">
              <Pick label="Paid by" value={paidBy} onChange={setPaidBy} className="w-full" data-testid="vch-issue-paid-by" options={PAID_BY.map(p => ({ value: p, label: PAID_BY_WORDS[p] }))} />
            </Field>
          </div>
          {count === 1 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Who it is for (optional)">
                <input value={recipient.name} maxLength={120} onChange={typed(setRecipient, 'name')} className={inputCls} data-testid="vch-issue-recipient" />
              </Field>
              <Field label="Their email (optional)" hint="The voucher is emailed to them, with its code.">
                <input type="email" inputMode="email" value={recipient.email} maxLength={200} onChange={typed(setRecipient, 'email')} className={inputCls} data-testid="vch-issue-recipient-email" />
              </Field>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground" data-testid="vch-issue-many">With more than one voucher, you get the codes to hand out. To email one to someone, sell it on its own.</p>
          )}
          {toRecipient && (
            <Field label="Send it on" group hint={'It goes at ' + sendHour + ' on that day (set in Settings), and its expiry runs from then.'}>
              <div className="flex flex-wrap items-center gap-2">
                <DateButton value={deliverOn} onChange={d => { setDeliverOn(d); setAsking(false) }} label="Send date" placeholder="As soon as it is sold" />
                {deliverOn && <Btn onClick={() => setDeliverOn('')} data-testid="vch-issue-send-now">Send it now instead</Btn>}
              </div>
              {sendWhy && <p className="text-sm text-amber-800 mt-1" data-testid="vch-issue-send-problem">{sendWhy}</p>}
            </Field>
          )}
          <Btn onClick={() => setMore(v => !v)} aria-expanded={more} data-testid="vch-issue-more">
            {more ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />} Who paid, a reference and a message
          </Btn>
          {more && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Who paid (optional)" hint="A person or a company.">
                  <input value={buyer.name} maxLength={120} onChange={typed(setBuyer, 'name')} className={inputCls} data-testid="vch-issue-buyer" />
                </Field>
                <Field label="Their email (optional)">
                  <input type="email" inputMode="email" value={buyer.email} maxLength={200} onChange={typed(setBuyer, 'email')} className={inputCls} data-testid="vch-issue-buyer-email" />
                </Field>
              </div>
              {canCopy && (
                <Check checked={copyToBuyer} onChange={setCopyToBuyer} testid="vch-issue-copy" label="Email the buyer a copy"
                  hint={toRecipient ? 'A receipt with the voucher number, value and send date, without the code.' : 'The voucher itself, with its code.'} />
              )}
              <Field label="Reference (optional)" hint="The invoice or transfer reference.">
                <input value={reference} maxLength={120} onChange={e => setReference(e.target.value)} className={inputCls} data-testid="vch-issue-ref" />
              </Field>
              <Field label="From (optional)" hint={count === 1 ? 'The name on the gift.' : 'The name on every one of these vouchers.'}>
                <input value={fromName} maxLength={80} onChange={e => setFromName(e.target.value)} className={inputCls} data-testid="vch-issue-from" />
              </Field>
              <Field label="Message (optional)" hint={(count === 1 ? 'Up to ' : 'On every one of these vouchers, up to ') + MESSAGE_MAX + ' characters.'}>
                <textarea value={message} maxLength={MESSAGE_MAX} rows={2} onChange={e => setMessage(e.target.value)} className={cn(inputCls, 'h-auto py-2')} data-testid="vch-issue-message" />
              </Field>
            </>
          )}
          <Note tone="info" testid="vch-issue-how">
            {toRecipient
              ? 'The voucher is emailed to its recipient' + (deliverOn && !sendWhy ? ' on ' + dayWords(deliverOn) + ' at ' + sendHour : ' as soon as it is sold') + ', with its code: you won\'t see the code here.'
              : count === 1
                ? 'Add the recipient\'s email and the voucher is emailed to them. Without it you see the code, once, to copy or print.'
                : 'You see the codes, once, to copy or print.'}
          </Note>
        </>
      )}
    </Modal>
  )
}
