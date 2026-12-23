// src/components/purchasing/sendPo.jsx
//
// Ways an order reaches its supplier: the quick order codes, the lines to copy into a
// checkout, and saying it was sent.

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Loader2, FileSpreadsheet, Check, Copy } from 'lucide-react'
import { useApi } from '@/lib/api'
import { saveFile } from '@/lib/officeApp'
import { cn } from '@/lib/utils'
import { Modal, Field, inputCls, ErrorNote, Segmented } from '@/components/staff/shared'
import { btn } from '@/components/purchasing/shared'
import { fmtNum, checkoutText, quickOrder, quickOrderCsv } from '@shared/procurement.js'

export const SENT_VIA = [
  { key: 'print', label: 'Printed and handed over' },
  { key: 'pdf', label: 'Sent the PDF' },
  { key: 'excel', label: 'Uploaded the Excel file' },
  { key: 'website', label: 'Ordered on their website or app' },
  { key: 'phone', label: 'Phoned it in' },
  { key: 'email', label: 'Emailed it myself' },
  { key: 'other', label: 'Other' },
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
 * quickOrder() in shared/procurement.js) to paste into the quick order box
 * on their website or app, and the same as a CSV file (code, name, qty).
 * groups = [{ key, name, lines: [{ code, name, qty }] }], quantities in the
 * supplier's packs. onCsv(group) downloads the CSV (default: made here with
 * quickOrderCsv()). Lines without a supplier code are listed to add by hand.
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
  const built = groups.map(g => ({ ...g, ...quickOrder(g.lines, { sep: sep === 'line' ? '\n' : ',' }) }))
  const copy = async g => {
    const ok = await copyText(g.text)
    setFailed(!ok)
    if (ok) { setCopied(g.key); setTimeout(() => setCopied(c => (c === g.key ? null : c)), 2000) }
  }
  const csv = async g => {
    setBusy(g.key); setErr(null)
    try {
      if (onCsv) await onCsv(g)
      else await saveBlob(new Blob([quickOrderCsv(g.lines)], { type: 'text/csv;charset=utf-8' }), `${String(g.name || 'supplier').replace(/[^\w-]+/g, '-')}-quick-order.csv`)
    } catch (e) { setErr(e) } finally { setBusy(null) }
  }
  return (
    <Modal title="Codes for quick order" onClose={onClose}
      footer={<button type="button" className={btn.outline} onClick={onClose}>Done</button>}>
      <p className="text-sm text-muted-foreground">
        For a supplier's quick order box: their product codes with how many packs, ready to paste. The CSV file has the same lines for websites that take a file.
      </p>
      <Field label="Put the codes" group>
        <Segmented value={sep} onChange={setSep}
          options={[{ value: 'comma', label: 'On one line' }, { value: 'line', label: 'One a line' }]} />
      </Field>
      {built.map(g => (
        <section key={g.key} className="rounded-xl border overflow-hidden" data-testid="quick-order-group">
          {groups.length > 1 && <div className="section-head px-3 py-2 text-sm font-semibold">{g.name}</div>}
          <div className="p-3 space-y-2">
            {g.coded.length > 0 ? (
              <textarea readOnly value={g.text} aria-label={`Codes for ${g.name}`} data-testid="quick-order-text"
                rows={sep === 'line' ? Math.min(Math.max(g.coded.length, 2), 8) : 3}
                onFocus={e => e.target.select()}
                className={cn(inputCls, 'h-auto py-2 font-mono text-sm resize-none')} />
            ) : (
              <p className="text-sm text-muted-foreground" data-testid="quick-order-none">
                None of these lines has {g.name}'s product code yet. Add the codes to their prices on the Inventory page.
              </p>
            )}
            {g.coded.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn.primary} onClick={() => copy(g)} data-testid="quick-order-copy">
                  {copied === g.key ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied === g.key ? 'Copied' : 'Copy'}
                </button>
                <button type="button" className={btn.outline} disabled={busy === g.key} onClick={() => csv(g)} data-testid="quick-order-csv">
                  {busy === g.key ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}CSV file
                </button>
              </div>
            )}
            {g.noCode.length > 0 && (
              <div className="text-sm rounded-lg bg-amber-50 border border-amber-200 px-3 py-2" data-testid="quick-order-no-code">
                <p className="font-medium">No product code, so add {g.noCode.length === 1 ? 'this' : 'these'} by hand:</p>
                <ul className="mt-1 space-y-0.5">
                  {g.noCode.map((l, i) => <li key={i}>{l.name} x {fmtNum(l.qty)}</li>)}
                </ul>
              </div>
            )}
          </div>
        </section>
      ))}
      {failed && <p className="text-sm text-amber-800">This browser didn't let us copy. Tap the codes, select them and copy them by hand.</p>}
      <ErrorNote error={err} />
    </Modal>
  )
}

/**
 * Copy for checkout: the delivery details a supplier's website or app
 * asks for (checkoutText(), shared/procurement.js), all at once or a line
 * at a time for checkouts with separate boxes.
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
    <Modal title="Copy for checkout" onClose={onClose}
      footer={<>
        <button type="button" className={btn.primary} onClick={() => copy(text, 'all')} data-testid="checkout-copy-all">
          {copied === 'all' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied === 'all' ? 'Copied' : 'Copy all'}
        </button>
        <button type="button" className={btn.outline} onClick={onClose}>Done</button>
      </>}>
      <p className="text-sm text-muted-foreground">
        For ordering on {po.supplier_name}'s website or app: paste these into their checkout, all together or one box at a time.
      </p>
      <div className="rounded-xl border divide-y" data-testid="checkout-lines">
        {lines.map((l, i) => (
          <div key={i} className="flex items-center gap-2 px-3 py-1.5">
            <div className="flex-1 min-w-0">
              {l.label && <p className="text-xs text-muted-foreground">{l.label}</p>}
              <p className="text-sm break-words">{l.value}</p>
            </div>
            <button type="button" onClick={() => copy(l.value, i)} aria-label={`Copy ${l.label || 'this line'}`}
              className="w-12 h-12 shrink-0 flex items-center justify-center rounded-lg hover:bg-muted touch-manipulation">
              {copied === i ? <Check className="w-4 h-4 text-green-700" /> : <Copy className="w-4 h-4 text-muted-foreground" />}
            </button>
          </div>
        ))}
      </div>
      {failed && <p className="text-sm text-amber-800">This browser didn't let us copy. Select the words above and copy them by hand.</p>}
      {!po.deliver_to?.address_line1 && (
        <p className="text-xs text-muted-foreground">No address for {po.venue_name} yet: add it in Website, under the location's Find us, to have it here.</p>
      )}
    </Modal>
  )
}

const SENT_AT_DAYS = 14

/**
 * Mark as sent: how the order reached the supplier, their order reference
 * (needed when the supplier is set to need it, migration 233), and when it
 * went: now, or earlier (up to 14 days back, not before it was made).
 */
export function MarkSentModal({ po, onClose, onSaved }) {
  const api = useApi()
  const [via, setVia] = useState(po.send_method === 'excel' ? 'excel' : po.send_method === 'pdf' ? 'pdf' : 'print')
  const [ref, setRef] = useState(po.supplier_ref || '')
  const [earlier, setEarlier] = useState(false)
  const [at, setAt] = useState('')
  const needRef = !!po.ref_required && !ref.trim()
  const atProblem = earlier ? sentAtProblem(at, po.created_at) : null
  const save = useMutation({
    mutationFn: () => api.post(`/purchasing/pos/${po.id}/mark-sent`, {
      via, supplier_ref: ref.trim() || null, ...(earlier ? { sent_at: new Date(at).toISOString() } : {}),
    }),
    onSuccess: onSaved,
  })
  return (
    <Modal title="Mark as sent" onClose={onClose}
      footer={<>
        <button type="button" className={btn.primary} disabled={save.isPending || needRef || !!atProblem} onClick={() => save.mutate()} data-testid="mark-sent-save">
          {save.isPending && <Loader2 className="w-4 h-4 animate-spin" />}Mark as sent
        </button>
        <button type="button" className={btn.outline} onClick={onClose}>Cancel</button>
      </>}>
      <p className="text-sm text-muted-foreground">How did the order reach {po.supplier_name}?</p>
      <div className="space-y-2">
        {SENT_VIA.map(v => (
          <button key={v.key} type="button" onClick={() => setVia(v.key)} data-testid="mark-sent-via" data-via={v.key}
            className={cn('w-full text-left rounded-xl border px-3 min-h-[48px] text-sm touch-manipulation flex items-center gap-2', via === v.key ? 'border-primary bg-primary/5' : 'hover:bg-muted/40')}>
            <span className="flex-1">{v.label}</span>{via === v.key && <Check className="w-4 h-4 text-primary" />}
          </button>
        ))}
      </div>
      <Field label={po.ref_required ? `${po.supplier_name}'s order reference (needed)` : `${po.supplier_name}'s order reference (optional)`}>
        <input className={inputCls} value={ref} maxLength={100} onChange={e => setRef(e.target.value)} data-testid="mark-sent-ref"
          placeholder="From their confirmation, e.g. S043172591" />
      </Field>
      {needRef && <p className="text-xs text-amber-800" data-testid="mark-sent-ref-needed">{po.supplier_name} is set to need their reference: type it in from their confirmation.</p>}
      <Field group label="When it went">
        <Segmented value={earlier ? 'earlier' : 'now'} onChange={v => setEarlier(v === 'earlier')}
          options={[{ value: 'now', label: 'Just now' }, { value: 'earlier', label: 'Earlier' }]} />
      </Field>
      {earlier && (
        <div className="space-y-1">
          <input type="datetime-local" className={inputCls} value={at} onChange={e => setAt(e.target.value)} data-testid="mark-sent-at"
            aria-label="When it went" max={localInput(new Date())} min={localInput(new Date(po.created_at))} />
          {atProblem && <p className="text-xs text-amber-800" data-testid="mark-sent-at-problem">{atProblem}</p>}
        </div>
      )}
      <ErrorNote error={save.error} />
    </Modal>
  )
}

/** A Date as a datetime-local value, in the browser's time. */
function localInput(d) {
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/** Why an earlier send time can't be used (the API checks the same), or null. */
function sentAtProblem(value, createdAt) {
  if (!value) return 'Pick when it went'
  const t = new Date(value).getTime()
  if (Number.isNaN(t)) return 'Pick when it went'
  if (t > Date.now() + 5 * 60_000) return 'That is in the future'
  if (t < Date.now() - SENT_AT_DAYS * 86_400_000) return `It must be in the last ${SENT_AT_DAYS} days`
  // To the minute, as the API: an order made at 10:00:30 can go at 10:00.
  const made = createdAt ? new Date(createdAt) : null
  if (made) made.setSeconds(0, 0)
  if (made && t < made.getTime()) return 'That is before the order was made'
  return null
}
