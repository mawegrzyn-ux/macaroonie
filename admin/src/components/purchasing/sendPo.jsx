// src/components/purchasing/sendPo.jsx
//
// Ways an order reaches its supplier besides our email: the window to send it another
// way (paper, PDF, Excel, their website with the lines and codes to copy, the phone)
// that ends in Mark as sent; the quick order codes; the delivery details to copy.

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Check, Copy, ExternalLink, FileSpreadsheet, FileText, Phone, Printer } from 'lucide-react'
import { useApi } from '@/lib/api'
import { saveFile } from '@/lib/officeApp'
import { cn } from '@/lib/utils'
import { Btn, DateButton, ErrorNote, Field, IconBtn, Modal, Note, Section, Segmented, btnCls, inputCls } from '@/components/kit'
import { CodeTag } from '@/components/purchasing/shared'
import { fmtNum, checkoutText, supplierQuickOrder } from '@shared/procurement.js'
import { webLink } from '@shared/links.js'
import { RowBtn, Rows } from './deliveryParts'
import { orderNoIn, packWords } from './deliveryWords'

// label: how it went, said afterwards (an order's history); way: the same as a choice.
export const SENT_VIA = [
  { key: 'print', label: 'Printed and handed over', way: 'On paper' },
  { key: 'pdf', label: 'Sent the PDF', way: 'The PDF, sent by you' },
  { key: 'excel', label: 'Uploaded the Excel file', way: 'The Excel file' },
  { key: 'website', label: 'Ordered on their website or app', way: 'On their website or app' },
  { key: 'phone', label: 'Phoned it in', way: 'By phone' },
  { key: 'email', label: 'Emailed it myself', way: 'By an email of your own' },
  { key: 'other', label: 'Other', way: 'Another way' },
]

/** Copy text to the clipboard, falling back to a selected text box. */
async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true }
  } catch { /* the fallback below */ }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  Object.assign(ta.style, { position: 'fixed', top: '0', left: '0', opacity: '0' })
  document.body.appendChild(ta)
  ta.select()
  let ok = false
  try { ok = document.execCommand('copy') } catch { ok = false }
  ta.remove()
  return ok
}

/** Save a file made in the browser (the order form's quick order CSV): a download, or the Office app's share sheet. */
const saveBlob = (blob, name) => saveFile(blob, name)

const QUICK_SEP_KEY = 'maca_quick_order_sep'

/**
 * Codes for quick order: each supplier's codes and quantities (CODE:QTY,
 * supplierQuickOrder() in shared/procurement.js) to paste into the quick order box
 * on their website or app, and the same as a CSV file (code, name, qty).
 * groups = [{ key, name, layout, lines: [{ code, name, pack, qty }] }], quantities in
 * the supplier's packs; layout: the supplier's own (suppliers.quick_order), else null.
 * onCsv(group) downloads the file (default: made here). Lines without a supplier code are listed to add by hand.
 */
export function QuickOrderModal({ groups, onCsv, onClose }) {
  const [sep, setSepState] = useState(() => {
    try { return localStorage.getItem(QUICK_SEP_KEY) === 'line' ? 'line' : 'comma' } catch { return 'comma' }
  })
  const setSep = v => { setSepState(v); try { localStorage.setItem(QUICK_SEP_KEY, v) } catch { /* private */ } }
  const [copied, setCopied] = useState(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const built = groups.map(g => ({ ...g, ...supplierQuickOrder(g.lines, g.layout, { sep: sep === 'line' ? '\n' : ',' }) }))
  const copy = async g => {
    const ok = await copyText(g.text)
    setFailed(!ok)
    if (ok) { setCopied(g.key); setTimeout(() => setCopied(c => (c === g.key ? null : c)), 2000) }
  }
  const csv = async g => {
    setBusy(g.key); setErr(null)
    try {
      if (onCsv) await onCsv(g)
      else await saveBlob(new Blob([g.file.content], { type: g.file.type + ';charset=utf-8' }), `${String(g.name || 'supplier').replace(/[^\w-]+/g, '-')}-quick-order.${g.file.ext}`)
    } catch (e) { setErr(e) } finally { setBusy(null) }
  }
  return (
    <Modal title="Codes for quick order" onClose={onClose} dirty={false}
      footer={<Btn onClick={onClose}>Close</Btn>}>
      <p className="text-sm">
        Paste these into the quick order box on their website or app: their product codes with how many packs. The file has the same, for a website that takes one.
      </p>
      {built.some(g => !g.own) && (
        <Field label="Put the codes" group>
          <Segmented value={sep} onChange={setSep}
            options={[{ value: 'comma', label: 'On one line' }, { value: 'line', label: 'One on each line' }]} />
        </Field>
      )}
      {built.map(g => (
        <Section key={g.key} title={groups.length > 1 ? g.name : null} testid="quick-order-group">
          <div className="space-y-3">
            {g.own && <p className="text-sm" data-testid="quick-order-own">In the layout {g.name}&apos;s website takes, as {g.layout.as === 'file' ? 'a file to upload' : 'text to paste'}.</p>}
            {g.coded.length > 0 ? (
              <textarea readOnly value={g.text} aria-label={`Codes for ${g.name}`} data-testid="quick-order-text"
                rows={sep === 'line' || g.own ? Math.min(Math.max(g.coded.length, 2), 8) : 3}
                onFocus={e => e.target.select()}
                className={cn(inputCls, 'h-auto py-2 font-mono text-sm resize-none')} />
            ) : (
              <p className="text-sm" data-testid="quick-order-none">
                None of these items has {g.name}&apos;s product code yet. Add the codes to their prices on the Items and prices page.
              </p>
            )}
            {g.coded.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <Btn kind={g.own && g.layout.as === 'file' ? 'plain' : groups.length > 1 ? 'next' : 'main'} onClick={() => copy(g)} data-testid="quick-order-copy">
                  {copied === g.key ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied === g.key ? 'Copied' : 'Copy'}
                </Btn>
                <Btn kind={g.own && g.layout.as === 'file' ? (groups.length > 1 ? 'next' : 'main') : 'plain'} busy={busy === g.key} onClick={() => csv(g)} data-testid="quick-order-csv">
                  <FileSpreadsheet className="w-4 h-4" />{g.own ? 'The file' : 'CSV file'}
                </Btn>
              </div>
            )}
            {g.noCode.length > 0 && (
              <Note testid="quick-order-no-code">
                <p className="font-medium">No product code, so add {g.noCode.length === 1 ? 'this' : 'these'} by hand:</p>
                <ul className="mt-1 space-y-0.5">
                  {g.noCode.map((l, i) => <li key={i}>{fmtNum(l.qty)} × {l.name}</li>)}
                </ul>
              </Note>
            )}
          </div>
        </Section>
      ))}
      {failed && <Note>This browser didn&apos;t let us copy. Tap the codes, select them and copy them by hand.</Note>}
      <ErrorNote error={err} />
    </Modal>
  )
}

/**
 * Delivery details to copy: what a supplier's website or app asks for at its
 * checkout (checkoutText(), shared/procurement.js), all at once or a line at a
 * time for checkouts with separate boxes.
 */
export function CheckoutCopyModal({ po, onClose }) {
  const text = checkoutText(po, po.deliver_to)
  const lines = text.split('\n').map(l => {
    const at = l.indexOf(': ')
    return at > 0 ? { label: l.slice(0, at), value: l.slice(at + 2) } : { label: '', value: l }
  })
  const [copied, setCopied] = useState(null)
  const [failed, setFailed] = useState(false)
  const copy = async (what, key) => {
    const ok = await copyText(what)
    setFailed(!ok)
    if (ok) { setCopied(key); setTimeout(() => setCopied(c => (c === key ? null : c)), 2000) }
  }
  return (
    <Modal title="Delivery details to copy" onClose={onClose} dirty={false}
      footer={<>
        <Btn kind="main" onClick={() => copy(text, 'all')} data-testid="checkout-copy-all">
          {copied === 'all' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied === 'all' ? 'Copied' : 'Copy all'}
        </Btn>
        <Btn onClick={onClose}>Close</Btn>
      </>}>
      <p className="text-sm">
        Paste these into the checkout on {po.supplier_name}&apos;s website or app, all together or one box at a time.
      </p>
      <Rows data-testid="checkout-lines">
        {lines.map((l, i) => (
          <div key={i} className="flex items-center gap-2 px-3 py-1.5">
            <div className="flex-1 min-w-0">
              {l.label && <p className="text-[13px] text-muted-foreground">{l.label}</p>}
              <p className="text-sm break-words">{l.value}</p>
            </div>
            <IconBtn icon={copied === i ? Check : Copy} label={copied === i ? 'Copied' : `Copy ${l.label || 'this line'}`} onClick={() => copy(l.value, i)} className={cn(copied === i && 'text-emerald-700')} />
          </div>
        ))}
      </Rows>
      {failed && <Note>This browser didn&apos;t let us copy. Select the words above and copy them by hand.</Note>}
      {!po.deliver_to?.address_line1 && (
        <p className="text-[13px] text-muted-foreground">{po.venue_name} has no address yet. Add it on the Website page, under Find us, to have it here.</p>
      )}
    </Modal>
  )
}

const SENT_AT_DAYS = 14

/**
 * Send it another way: pick how it reaches the supplier, get what that takes (the paper, a file, the lines and
 * codes to copy, their number), then Mark as sent, with their order reference (needed when the supplier is set to
 * need it, migration 233) and when it went: now, or earlier (up to 14 days back, not before it was made).
 * file(format): prints or downloads it, busy: the format being made; onQuick, onCheckout: open the two copy windows.
 */
export function MarkSentModal({ po, onClose, onSaved, file, busy, fileError, onQuick, onCheckout }) {
  const api = useApi()
  const [via, setVia] = useState(['excel', 'pdf', 'print'].includes(po.send_method) ? po.send_method : po.supplier_phone ? 'phone' : 'print')
  const [ref, setRef] = useState(po.supplier_ref || '')
  const [earlier, setEarlier] = useState(false)
  const [day, setDay] = useState(() => localInput(new Date()).slice(0, 10))
  const [time, setTime] = useState('')
  const at = time ? day + 'T' + time : ''
  const needRef = !!po.ref_required && !ref.trim()
  const atProblem = earlier ? sentAtProblem(at, po.created_at) : null
  const save = useMutation({
    mutationFn: () => api.post(`/purchasing/pos/${po.id}/mark-sent`, {
      via, supplier_ref: ref.trim() || null, ...(earlier ? { sent_at: new Date(at).toISOString() } : {}),
    }),
    onSuccess: onSaved,
  })
  const site = webLink(po.supplier_website)
  const print = <Btn busy={busy === 'html'} onClick={() => file('html')}><Printer className="w-4 h-4" />Print it</Btn>
  const pdf = <Btn busy={busy === 'pdf'} onClick={() => file('pdf')}><FileText className="w-4 h-4" />Download the PDF</Btn>
  const excel = <Btn busy={busy === 'xlsx'} onClick={() => file('xlsx')}><FileSpreadsheet className="w-4 h-4" />Download the Excel file</Btn>
  const help = {
    print, pdf, excel, email: <>{pdf}{excel}</>,
    website: (
      <>
        {site && <a href={site} target="_blank" rel="noopener noreferrer" className={btnCls('plain')}><ExternalLink className="w-4 h-4" />Open their website</a>}
        <Btn onClick={onQuick} data-testid="send-quick"><Copy className="w-4 h-4" />Codes for quick order</Btn>
        <Btn onClick={onCheckout} data-testid="send-checkout"><Copy className="w-4 h-4" />Delivery details to copy</Btn>
      </>
    ),
    phone: po.supplier_phone && <a href={'tel:' + po.supplier_phone} className={btnCls('plain')}><Phone className="w-4 h-4" />Ring {po.supplier_phone}</a>,
  }[via]
  const lines = ['website', 'phone'].includes(via) ? po.lines.filter(l => !l.added_on_receipt) : []
  return (
    <Modal title={`Send ${orderNoIn(po.number)} to ${po.supplier_name}`} onClose={onClose} testid="mark-sent" dirty={(ref.trim() !== (po.supplier_ref || '') || (earlier && !!time)) && !save.isPending}
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={needRef || !!atProblem} onClick={() => save.mutate()} data-testid="mark-sent-save">Mark as sent</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}
      </>}>
      <p className="text-sm">How does it reach them? Send it that way, then mark it as sent.</p>
      <Rows>
        {SENT_VIA.map(v => (
          <div key={v.key}>
            <RowBtn on={via === v.key} onClick={() => setVia(v.key)} data-testid="mark-sent-via" data-via={v.key} title={v.way} />
            {via === v.key && help && (
              <div className="px-4 pt-3 pb-4 space-y-3">
                <div className="flex flex-wrap gap-2">{help}</div>
                {po.account_ref && ['website', 'phone'].includes(via) && <p className="text-sm">Your account with them is {po.account_ref}.</p>}
                {lines.length > 0 && (
                  <ul className="rounded-xl border divide-y text-sm max-h-64 overflow-y-auto" data-testid="send-lines">
                    {lines.map(l => (
                      <li key={l.id} className="px-3 py-2 flex items-baseline gap-3">
                        <span className="font-semibold tabular-nums min-w-[2rem] text-right">{fmtNum(l.qty)}</span>
                        <span className="flex-1 min-w-0">{l.product_name || l.item_name}, {packWords(l.pack_label)}</span>
                        <CodeTag code={l.supplier_code} />
                      </li>
                    ))}
                  </ul>
                )}
                <ErrorNote error={fileError} />
              </div>
            )}
          </div>
        ))}
      </Rows>
      <Field label={po.ref_required ? `${po.supplier_name}'s order reference` : `${po.supplier_name}'s order reference (optional)`}>
        <input className={inputCls} value={ref} maxLength={100} onChange={e => setRef(e.target.value)} data-testid="mark-sent-ref"
          placeholder="From their confirmation, e.g. S043172591" />
      </Field>
      {needRef && <p className="text-[13px] text-amber-800" data-testid="mark-sent-ref-needed">{po.supplier_name} is set to need their reference. It is on their confirmation.</p>}
      <Field group label="When did it go?">
        <Segmented value={earlier ? 'earlier' : 'now'} onChange={v => setEarlier(v === 'earlier')}
          options={[{ value: 'now', label: 'Just now' }, { value: 'earlier', label: 'Earlier' }]} />
      </Field>
      {earlier && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <DateButton label="The day it went" value={day} onChange={setDay} min={localInput(new Date(po.created_at)).slice(0, 10)} max={localInput(new Date()).slice(0, 10)} />
            <input type="time" className={cn(inputCls, 'w-32')} value={time} onChange={e => setTime(e.target.value)} data-testid="mark-sent-at" aria-label="The time it went" />
          </div>
          {atProblem && <p className="text-[13px] text-amber-800" data-testid="mark-sent-at-problem">{atProblem}.</p>}
        </div>
      )}
    </Modal>
  )
}

/** A Date as YYYY-MM-DDTHH:MM, in the browser's time. */
function localInput(d) {
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/** Why an earlier send time can't be used (the API checks the same), or null. */
function sentAtProblem(value, createdAt) {
  if (!value) return 'Say what time it went'
  const t = new Date(value).getTime()
  if (Number.isNaN(t)) return 'Say what time it went'
  if (t > Date.now() + 5 * 60_000) return 'That is in the future'
  if (t < Date.now() - SENT_AT_DAYS * 86_400_000) return `It must be in the last ${SENT_AT_DAYS} days`
  // To the minute, as the API: an order made at 10:00:30 can go at 10:00.
  const made = createdAt ? new Date(createdAt) : null
  if (made) made.setSeconds(0, 0)
  if (made && t < made.getTime()) return 'That is before the order was made'
  return null
}
