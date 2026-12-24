// src/components/purchasing/returns.jsx
//
// Returns to the supplier and their credit notes (inventory phase 9b,
// migration 321; docs/INVENTORY.md 6.4), on Supplier orders and its phone
// version. Loaded lazily (React.lazy) by ordering.jsx and onePo.jsx:
//
//   PoReturns         a delivery's returns, under its lines once it is booked in:
//                     a damaged (or substituted) line's "Return it" filled in,
//                     and Return items
//   ReturnsTab        the Returns tab: the venue's returns, credits still owed
//                     first (those waiting 14 days or more marked), and one
//                     return opened from ?return= (Home's link)
//   ReturnModal       one return: its lines, what is expected back, and what may
//                     be done now (email it, mark it sent, the credit note,
//                     refused, cancel), the PDF and print
//
// What may be done comes from the API (can_start, can_approve and each
// return's can_* flags: returnActions() in shared/returns.js). Money (prices,
// the credit expected, the amount credited) only with show_prices. Starting
// a return takes the stock out of the venue at once; cancelling puts it back.

import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Ban, CheckCircle2, ChevronRight, Circle, FileText, Mail, Printer, ReceiptText, Send, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, Chip, ConfirmDelete, DateButton, EmptyPage, ErrorNote, Field, Modal, Note, NumberBox, Pick, Section, Segmented, inputCls } from '@/components/kit'
import { money, fmtDate, QtyStepper, CodeTag, printHtml } from '@/components/purchasing/shared'
import { fmtNum, nowAt } from '@shared/procurement.js'
import { RETURN_REASONS, RETURN_SENT_VIA, CREDIT_OVERDUE_DAYS, isClaim, returnTotals, returnLinesProblem } from '@shared/returns.js'
import { OrdersHead } from './head'
import { ChangedMeanwhile, Spinner, changedMeanwhile } from './deliveryParts'
import { InvoiceReader } from './invoice'
import { count, creditsBySupplier, orderNoIn, packWords, returnSays, returnsSays, when } from './deliveryWords'

const TONES = { open: 'due', sent: 'info', credited: 'done', refused: 'late', cancelled: 'plain' }
// Open says nothing on its own: what is missing is telling the supplier.
const STATUS = { open: 'Not sent yet', sent: 'Waiting for the credit note' }

export function ReturnStatusBadge({ ret }) {
  return <span data-testid="return-status" data-status={ret.status}><Chip tone={TONES[ret.status]}>{STATUS[ret.status] || ret.status_label}</Chip></span>
}

const day = t => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')

/** One return in a list: its number, status, lines and what is owed. */
function ReturnRow({ ret, onOpen }) {
  return (
    // kit-ok: the whole row is one tap target
    <button type="button" onClick={onOpen} data-testid="return-row" data-id={ret.id}
      className="w-full text-left flex items-center gap-3 px-4 py-3 min-h-[64px] touch-manipulation hover:bg-muted office:hover:bg-accent">
      <span className="flex-1 min-w-0">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-base font-semibold">{ret.supplier_name}</span>
          <ReturnStatusBadge ret={ret} />
          {isClaim(ret) && <Chip tone="plain" testid="return-claim">Charged too much</Chip>}
          {ret.overdue && <Chip tone="late" testid="return-overdue">Waiting {ret.days_waiting} days</Chip>}
        </span>
        <span className="block text-sm text-muted-foreground">{returnSays(ret, day)}</span>
      </span>
      {ret.show_prices && ret.credit_expected != null && (
        <span className="text-sm font-semibold tabular-nums shrink-0">{money(ret.status === 'credited' && ret.credit_amount != null ? ret.credit_amount : ret.credit_expected)}</span>
      )}
      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
    </button>
  )
}

// ── A delivery's returns ─────────────────────────────────────────

/**
 * A booked-in delivery's returns, under its lines: each return, a damaged
 * or substituted line ready to go back (filled in), and Return items.
 */
export function PoReturns({ po, open = null, onOpened }) {
  const api = useApi()
  const qc = useQueryClient()
  const key = ['po-returns', po.id]
  const { data, isLoading, error } = useQuery({ queryKey: key, queryFn: () => api.get(`/purchasing/pos/${po.id}/returns`) })
  const [starting, setStarting] = useState(null)
  const [openId, setOpenId] = useState(null)
  // A credit request made above: opened here, to send it.
  useEffect(() => { if (open) { setOpenId(open); onOpened?.() } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  if (isLoading) return null
  // Read again and failed: what is there stays, with a return being typed over it.
  if (error && !data) return <ErrorNote error={error} />
  if (!data || (!data.returns.length && !data.can_start)) return null
  const ready = data.can_start ? data.lines.filter(l => l.prefill && l.left > 0) : []
  const left = data.lines.filter(l => l.left > 0)
  const changed = () => {
    qc.invalidateQueries({ queryKey: key })
    qc.invalidateQueries({ queryKey: ['returns'] })
    qc.invalidateQueries({ queryKey: ['stock'] })
  }
  return (
    <Section title={data.returns.some(isClaim) ? 'Sent back, and credits asked for' : 'Sent back to ' + po.supplier_name} bodyClass="p-0" testid="po-returns"
      actions={data.can_start && left.length > 0 && <Btn onClick={() => setStarting({})} data-testid="return-start"><Undo2 className="w-4 h-4" />Return items</Btn>}>
      <div className="divide-y">
        {ready.map(l => (
          <div key={l.id} className="flex flex-wrap items-center gap-2 px-4 py-3 bg-amber-50" data-testid="return-ready">
            <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0" />
            <span className="flex-1 min-w-[180px] text-sm">
              <strong>{l.item_name}</strong> {l.receive_status === 'damaged' ? 'came damaged' : 'came as something else'}{l.receive_note ? ` (${l.receive_note})` : ''}.
            </span>
            <Btn className="text-foreground" onClick={() => setStarting({ [l.id]: l.prefill })} data-testid="return-ready-start">Return it</Btn>
          </div>
        ))}
        {data.returns.map(r => <ReturnRow key={r.id} ret={r} onOpen={() => setOpenId(r.id)} />)}
        {!data.returns.length && !ready.length && (
          <p className="px-4 py-3 text-sm text-muted-foreground">Nothing. What you send back comes off stock at once, and we remind you until their credit note comes.</p>
        )}
      </div>
      {starting && (
        <StartReturnModal po={po} data={data} onChanged={changed} prefill={starting} onClose={() => { setStarting(null); changed() }}
          onSaved={saved => { setStarting(null); changed(); setOpenId(saved.id) }} />
      )}
      {openId && <ReturnModal id={openId} onClose={() => setOpenId(null)} onChanged={changed} />}
    </Section>
  )
}

/**
 * Return items: the delivery's items that can still go back, each ticked
 * with its packs (no more than what is left), why and a note; a note for the
 * supplier; and whether the goods go back now or went back with the
 * delivery. prefill: { po_line_id: { qty, reason, note } } to start ticked.
 * data: the returns as they were when this opened, kept, so `of` (how many
 * could still go back) is what the person saw (ChangedMeanwhile, deliveryParts.jsx).
 */
function StartReturnModal({ po, data: live, prefill = {}, onClose, onSaved, onChanged }) {
  const api = useApi()
  const [data] = useState(live)
  const lines = data.lines.filter(l => l.left > 0)
  const [rows, setRows] = useState(() => Object.fromEntries(Object.entries(prefill).map(([id, p]) => [id, { qty: p.qty, reason: p.reason, note: p.note || '' }])))
  const [note, setNote] = useState('')
  const [whenBack, setWhenBack] = useState('now')
  const picked = lines.filter(l => rows[l.id])
  const body = {
    lines: picked.map(l => ({ po_line_id: l.id, qty: rows[l.id].qty, of: l.left, reason: rows[l.id].reason, note: rows[l.id].note.trim() || null })),
    note: note.trim() || null,
    ...(whenBack === 'delivery' && data.received_at ? { returned_at: new Date(data.received_at).toISOString() } : {}),
  }
  const problem = returnLinesProblem(body.lines, lines)
  const totals = data.show_prices ? returnTotals(picked.map(l => ({ qty: rows[l.id].qty, price: l.price, vat_rate: l.vat_rate }))) : null
  const save = useMutation({ mutationFn: () => api.post(`/purchasing/pos/${po.id}/returns`, body), onSuccess: onSaved, onError: onChanged })
  const toggle = l => setRows(r => {
    const next = { ...r }
    if (next[l.id]) delete next[l.id]
    else next[l.id] = { qty: l.left, reason: l.receive_status === 'substituted' ? 'wrong_item' : 'damaged', note: '' }
    return next
  })
  const set = (id, patch) => setRows(r => ({ ...r, [id]: { ...r[id], ...patch } }))
  const title = 'Return items to ' + po.supplier_name
  if (changedMeanwhile(save.error)) return <ChangedMeanwhile title={title} error={save.error} see="See the returns now" onClose={onClose} />
  return (
    <Modal title={title} onClose={onClose} testid="return-window"
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!!problem} onClick={() => save.mutate()} data-testid="return-save">{picked.length ? 'Return ' + count(picked.length, 'item') : 'Return items'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}
      </>}>
      <p className="text-sm">Tick what goes back. It comes off stock here now. Next you send the return to {po.supplier_name}, and add their credit note when it comes.</p>
      <div className="rounded-xl border bg-background divide-y">
        {lines.map(l => {
          const row = rows[l.id]
          return (
            <div key={l.id} className="px-4 py-2 space-y-3" data-testid="return-line">
              {/* kit-ok: the whole line is one tap target */}
              <button type="button" onClick={() => toggle(l)} aria-pressed={!!row}
                className="w-full flex items-center gap-3 text-left min-h-[56px] touch-manipulation">
                {row ? <CheckCircle2 className="w-7 h-7 shrink-0" aria-hidden="true" /> : <Circle className="w-7 h-7 shrink-0 text-muted-foreground/60" aria-hidden="true" />}
                <span className="flex-1 min-w-0">
                  <span className="block text-base font-semibold">{l.item_name}</span>
                  <span className="block text-[13px] text-muted-foreground">
                    {fmtNum(l.received_qty)} came, {packWords(l.pack_label)}{l.returned_qty ? `, ${fmtNum(l.returned_qty)} already going back` : ''}
                    {l.receive_status && l.receive_status !== 'ok' ? `, ${l.receive_status === 'substituted' ? 'something else came' : l.receive_status}` : ''}{' '}
                    <CodeTag code={l.supplier_code} />
                  </span>
                </span>
                {data.show_prices && l.price != null && <span className="text-[13px] tabular-nums text-muted-foreground shrink-0">{money(l.price)} each</span>}
              </button>
              {row && (
                <div className="sm:pl-10 pb-2 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <QtyStepper value={row.qty} onChange={v => set(l.id, { qty: v })} max={l.left} label={'Packs of ' + l.item_name + ' going back'} />
                    <Pick value={row.reason} onChange={v => set(l.id, { reason: v })} label={'Why ' + l.item_name + ' goes back'} className="flex-1 min-w-[9rem]" data-testid="return-reason"
                      options={Object.entries(RETURN_REASONS).map(([value, label]) => ({ value, label }))} />
                  </div>
                  <input className={inputCls} value={row.note} maxLength={500} onChange={e => set(l.id, { note: e.target.value })}
                    placeholder={row.reason === 'other' ? 'Say why' : 'A note (optional), e.g. Crushed box'} aria-label={'Note on ' + l.item_name} />
                </div>
              )}
            </div>
          )
        })}
      </div>
      <Field label="When did it go back?" group>
        <Segmented value={whenBack} onChange={setWhenBack} testid="return-when"
          options={[{ value: 'now', label: 'Now' }, { value: 'delivery', label: 'With the delivery' }]} />
      </Field>
      <Field label="Note for the supplier (optional)" hint="It is printed on the return.">
        <textarea className={cn(inputCls, 'h-auto min-h-[72px] py-2')} value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="e.g. The driver took them back" />
      </Field>
      {totals && picked.length > 0 && (
        <p className="text-sm font-semibold tabular-nums" data-testid="return-expected">You expect {money(totals.net)} back, plus VAT {money(totals.vat)}.</p>
      )}
      {problem && picked.length > 0 && <p className="text-[13px] text-amber-800">{problem}.</p>}
    </Modal>
  )
}

// ── One return ─────────────────────────────────────────────────

/**
 * One return: its lines and what may be done now. mode: what is being
 * filled in (null, 'sent', 'credit', 'refuse'); each saves on its own button.
 */
export function ReturnModal({ id, onClose, onChanged }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: ret, isLoading, error } = useQuery({ queryKey: ['return', id], queryFn: () => api.get(`/purchasing/returns/${id}`),
    // While it is being emailed, or waits to be tried again, it changes by itself.
    refetchInterval: q => (q.state.data?.sending ? 5000 : q.state.data?.send_next_at ? 30000 : false) })
  const [mode, setMode] = useState(null)
  const [via, setVia] = useState('driver')
  const [credit, setCredit] = useState({ number: '', date: null, amount: null })
  const [typed, setTyped] = useState(false)
  const [refuseNote, setRefuseNote] = useState('')
  const [reading, setReading] = useState(null)   // what Pepper read off their credit note
  const [fileErr, setFileErr] = useState(null)
  const [today] = useState(() => nowAt().date)
  const done = saved => {
    qc.setQueryData(['return', id], saved)
    setMode(null)
    setTyped(false)
    setReading(null)
    onChanged?.()
    qc.invalidateQueries({ queryKey: ['returns'] })
    qc.invalidateQueries({ queryKey: ['po-returns'] })
  }
  const act = useMutation({ mutationFn: ({ path, body }) => api.post(`/purchasing/returns/${id}/${path}`, body || {}), onSuccess: done,
    // An email that didn't go left its reason, and when it is tried again, on the return.
    onError: () => { for (const k of [['return', id], ['returns'], ['po-returns']]) qc.invalidateQueries({ queryKey: k }) } })
  const doing = path => act.isPending && act.variables?.path === path
  const file = async format => {
    setFileErr(null)
    try {
      if (format === 'html') printHtml(await (await api.blob(`/purchasing/returns/${id}/file?format=html`)).text())
      else await api.download(`/purchasing/returns/${id}/file?format=pdf`, `${ret.label}-${ret.supplier_name.replace(/[^\w-]+/g, '-')}.pdf`)
    } catch (e) { setFileErr(e) }
  }
  if (isLoading || !ret) return <Modal title="Return" onClose={onClose} dirty={false}>{error ? <ErrorNote error={error} /> : <Spinner />}</Modal>

  const prices = !!ret.show_prices
  const claim = isClaim(ret)
  const go = next => { act.reset(); setTyped(false); setReading(null); setMode(next) }
  const startCredit = () => {
    setCredit({ number: ret.credit_note_number || '', date: ret.credit_note_date || today, amount: prices ? (ret.credit_amount ?? ret.credit_expected ?? null) : null })
    go('credit')
  }
  const readIt = r => {
    setReading(r)
    type(() => setCredit(c => ({ number: r.credit_note_number || '', date: r.credit_note_date && r.credit_note_date <= today ? r.credit_note_date : null, amount: r.credit_amount ?? null })))
  }
  const unread = reading ? [!reading.credit_note_number && 'its number', !reading.credit_note_date && 'its date', prices && reading.credit_amount == null && 'its amount before VAT'].filter(Boolean) : []
  const type = fn => { setTyped(true); fn() }
  const owed = ['open', 'sent'].includes(ret.status)
  const off = ret.credit_difference != null && Math.abs(ret.credit_difference) >= 0.005
  // Not while it is going, or about to be tried again by itself: they would get it twice.
  const canEmail = ret.can_email && ret.supplier_email && !ret.sending
  // One filled button: tell the supplier, then the credit note.
  const first = ret.status === 'open' ? (canEmail ? 'send' : ret.can_mark_sent ? 'sent' : null) : ret.status === 'sent' && ret.can_credit ? 'credit' : null
  const kind = what => (first === what && !mode ? 'main' : 'plain')
  const saveRow = (path, body, disabled, testid) => (
    <div className="flex flex-wrap items-center gap-2">
      <Btn kind="main" busy={act.isPending} disabled={disabled} onClick={() => act.mutate({ path, body })} data-testid={testid}>Save</Btn>
      <Btn disabled={act.isPending} onClick={() => go(null)}>Cancel</Btn>
      {act.error && <div className="basis-full"><ErrorNote error={act.error} /></div>}
    </div>
  )
  return (
    <Modal title={(claim ? 'Credit from ' : 'Return to ') + ret.supplier_name} onClose={onClose} dirty={!!mode && typed && !act.isPending} testid="return-one">
      <div className="flex flex-wrap items-center gap-2" data-testid="return-detail" data-status={ret.status}>
        <ReturnStatusBadge ret={ret} />
        {ret.overdue && <Chip tone="late">Waiting {ret.days_waiting} days</Chip>}
        <span className="text-sm">{ret.label}, {claim && ret.invoice_number ? `invoice ${ret.invoice_number}, ` : ''}{claim ? '' : 'from '}{orderNoIn(ret.po_number)} at {ret.venue_name}</span>
      </div>
      <div className="text-sm space-y-1">
        <p>{claim ? 'Asked for' : 'It went back'} {when(ret.returned_at)}{ret.created_by ? ', by ' + ret.created_by : ''}.</p>
        {ret.sent_at && <p>{ret.supplier_name} was told {when(ret.sent_at)} ({ret.sent_via_label.toLowerCase()}{ret.sent_to ? ' to ' + ret.sent_to : ''}).</p>}
        {ret.chased_at && owed && <p>They were asked again {when(ret.chased_at)}{ret.chased_by ? ', by ' + ret.chased_by : ''}.</p>}
        {ret.credit_note_number && <p>Their credit note is <strong data-testid="return-credit-note">{ret.credit_note_number}{ret.credit_note_date ? ', ' + fmtDate(ret.credit_note_date) : ''}</strong>.</p>}
        {ret.refuse_note && <p>They refused it: {ret.refuse_note}</p>}
        {ret.cancelled_at && <p>It was cancelled {when(ret.cancelled_at)}{ret.cancel_note ? ': ' + ret.cancel_note : ''}.</p>}
        {ret.note && <p>Note to them: {ret.note}</p>}
      </div>
      {ret.sending && <Note tone="info">It is being emailed now.</Note>}
      {ret.send_error && !ret.sending && (ret.send_next_at
        ? <Note tone="due" testid="return-retrying">The email hasn&apos;t gone yet: we couldn&apos;t reach your email provider. We try again by ourselves at {new Date(ret.send_next_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.</Note>
        : <Note tone="late" testid="return-send-error">{ret.status === 'sent' && ret.sent_via === 'email' ? 'The new copy didn\'t go. ' : 'Not emailed. '}{ret.send_error}</Note>)}

      <div className="rounded-xl border bg-background divide-y">
        {ret.lines.map(l => (
          <div key={l.id} className="flex items-start gap-3 px-4 py-2.5" data-testid="return-detail-line">
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold">{l.item_name}</span>
              <span className="block text-[13px] text-muted-foreground">{packWords(l.pack_label)} <CodeTag code={l.supplier_code} /></span>
              <span className="block text-[13px]">{l.reason_label}{l.note ? ': ' + l.note : ''}</span>
            </span>
            <span className="text-base font-bold tabular-nums">{fmtNum(l.qty)}</span>
            {prices && <span className="w-20 text-right text-sm tabular-nums pt-0.5">{money(l.credit_expected)}</span>}
          </div>
        ))}
        {prices && (
          <div className="px-4 py-2.5 text-sm text-right tabular-nums space-y-0.5" data-testid="return-totals">
            <p>{owed ? 'You expect' : 'Expected'} {money(ret.credit_expected)} + VAT {money(ret.credit_vat)} = <strong>{money(ret.credit_total)}</strong></p>
            {ret.credit_amount != null && (
              <p className={cn(off && 'text-amber-800')}>
                They credited {money(ret.credit_amount)}{off ? `, ${money(Math.abs(ret.credit_difference))} ${ret.credit_difference > 0 ? 'more' : 'less'} than expected` : ''}
              </p>
            )}
          </div>
        )}
      </div>

      {ret.status === 'open' && !ret.can_mark_sent && <Note tone="info" testid="return-who-sends">Someone with Order approval sends it to {ret.supplier_name}. It is under Returns for them.</Note>}
      {!mode && (
        <div className="flex flex-wrap gap-2">
          {canEmail && (
            <Btn kind={kind('send')} busy={doing('send')} disabled={act.isPending} onClick={() => act.mutate({ path: 'send' })} data-testid="return-email">
              <Mail className="w-4 h-4" />{ret.sent_via === 'email' ? 'Email it again' : 'Email it to ' + ret.supplier_name}
            </Btn>
          )}
          {ret.can_mark_sent && <Btn kind={kind('sent')} disabled={act.isPending} onClick={() => go('sent')} data-testid="return-mark-sent"><Send className="w-4 h-4" />Mark as sent</Btn>}
          {ret.can_credit && <Btn kind={kind('credit')} disabled={act.isPending} onClick={startCredit} data-testid="return-credit"><ReceiptText className="w-4 h-4" />{ret.status === 'credited' ? 'Change the credit note' : 'The credit note came'}</Btn>}
          {ret.can_refuse && <Btn disabled={act.isPending} onClick={() => go('refuse')} data-testid="return-refuse"><Ban className="w-4 h-4" />They refused it</Btn>}
          {(prices || !claim) && <Btn kind="quiet" onClick={() => file('pdf')}><FileText className="w-4 h-4" />PDF</Btn>}
          {(prices || !claim) && <Btn kind="quiet" onClick={() => file('html')}><Printer className="w-4 h-4" />Print</Btn>}
        </div>
      )}

      {mode === 'sent' && (
        <div className="rounded-xl border bg-background p-4 space-y-3" data-testid="return-sent-form">
          <Field label="How did they hear of it?">
            <Pick className="w-full" value={via} onChange={v => type(() => setVia(v))}>
              {Object.entries(RETURN_SENT_VIA).filter(([k]) => k !== 'email').map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              <option value="email">Emailed it myself</option>
            </Pick>
          </Field>
          {saveRow('mark-sent', { via }, false, 'return-sent-save')}
        </div>
      )}
      {mode === 'credit' && (
        <div className="rounded-xl border bg-background p-4 space-y-3" data-testid="return-credit-form">
          {!reading && <InvoiceReader onRead={readIt} disabled={act.isPending} ask={{ path: '/ai/credit-notes/read', body: { return_id: ret.id }, what: 'credit note', otherwise: 'Fill it in below.' }} />}
          {reading && (
            <Note tone={reading.warnings.length || unread.length ? 'due' : 'info'} testid="return-credit-read">
              {[...reading.warnings, ...(unread.length ? ['Pepper couldn\'t find ' + unread.join(' or ') + ': fill it in from the paper.'] : [])].join(' ') || 'Read.'} Check it against the paper before you save.{reading.notes ? ' ' + reading.notes : ''}
            </Note>
          )}
          <Field label="Credit note number">
            <input className={inputCls} value={credit.number} maxLength={100} onChange={e => type(() => setCredit(c => ({ ...c, number: e.target.value })))} data-testid="return-credit-number" />
          </Field>
          <div className="flex flex-wrap gap-4">
            <Field label="Its date" group>
              <DateButton value={credit.date} max={today} onChange={d => type(() => setCredit(c => ({ ...c, date: d })))} label="Credit note date" dateFormat="EEE d MMM" />
            </Field>
            {prices && (
              <Field label="Its amount before VAT">
                <span data-testid="return-credit-amount"><NumberBox value={credit.amount} onChange={v => type(() => setCredit(c => ({ ...c, amount: v })))} decimals={2} className="w-32" ariaLabel="Credit amount before VAT" /></span>
              </Field>
            )}
          </div>
          {!prices && <p className="text-[13px] text-muted-foreground">Someone who sees the prices adds the amount.</p>}
          {saveRow('credit', { credit_note_number: credit.number.trim(), credit_note_date: credit.date || null, ...(prices ? { credit_amount: credit.amount } : {}), ...(reading ? { reading_id: reading.reading_id } : {}) }, !credit.number.trim(), 'return-credit-save')}
        </div>
      )}
      {mode === 'refuse' && (
        <div className="rounded-xl border bg-background p-4 space-y-3" data-testid="return-refuse-form">
          <Field label="Why won't they credit it?" hint={claim ? null : 'The goods stay off stock. If they are still here, cancel the return instead.'}>
            <textarea className={cn(inputCls, 'h-auto min-h-[72px] py-2')} value={refuseNote} maxLength={500} onChange={e => type(() => setRefuseNote(e.target.value))} />
          </Field>
          {saveRow('refuse', { note: refuseNote.trim() }, !refuseNote.trim(), 'return-refuse-save')}
        </div>
      )}
      <ErrorNote error={mode ? fileErr : act.error || fileErr} />
      {ret.can_cancel && !mode && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-4">
          <span className="text-sm flex-1 min-w-[12rem]">{claim ? 'Not owed after all?' : 'Not going back after all? The stock comes back.'}</span>
          <ConfirmDelete text={claim ? 'Cancel the request' : 'Cancel the return'} label={claim ? 'Cancel the request' : 'Cancel the return'} confirmLabel="Yes, cancel it" disabled={act.isPending} onConfirm={() => act.mutate({ path: 'cancel', body: {} })} />
        </div>
      )}
    </Modal>
  )
}

// ── Chasing what is owed ───────────────────────────────────────

/** Each supplier told already that owes credits here, with one email to ask for all of them. */
function Chase({ venueId, returns }) {
  const api = useApi()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(null)
  const [told, setTold] = useState(null)
  const list = creditsBySupplier(returns)
  const send = useMutation({
    mutationFn: s => api.post(`/purchasing/suppliers/${s.id}/chase-credits`, { venue_id: venueId, return_ids: s.returns.map(r => r.id) }),
    onSuccess: (r, s) => { setTold(`Asked ${s.name} for ${count(r.count, 'credit note')}, at ${r.to}.`); setAsking(null) },
    onSettled: () => { qc.invalidateQueries({ queryKey: ['returns'] }); qc.invalidateQueries({ queryKey: ['return'] }) },
  })
  if (!list.length) return null
  const today = s => s.chased_at && Date.now() - new Date(s.chased_at) < 12 * 3600000
  return (
    <Section title="Ask for them again" bodyClass="p-0" testid="returns-chase">
      {told && <div className="px-4 pt-3"><Note tone="done" testid="returns-chased">{told}</Note></div>}
      <div className="divide-y">
        {list.map(s => (
          <div key={s.id} className="px-4 py-3 space-y-3" data-testid="chase-row">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex-1 min-w-[12rem]">
                <span className="flex flex-wrap items-center gap-2"><span className="text-base font-semibold">{s.name}</span>{s.overdue > 0 && <Chip tone="late">{s.overdue} late</Chip>}</span>
                <span className="block text-sm text-muted-foreground">{count(s.returns.length, 'credit note')}{s.total != null ? `, ${money(s.total)} before VAT` : ''}{s.chased_at ? `. Asked again ${when(s.chased_at)}` : ''}</span>
              </span>
              {s.email
                ? asking !== s.id && <Btn disabled={today(s) || send.isPending} onClick={() => { send.reset(); setTold(null); setAsking(s.id) }} data-testid="chase-start"><Mail className="w-4 h-4" />{today(s) ? 'Asked today' : 'Email them'}</Btn>
                : <span className="text-[13px] text-muted-foreground">No email address: phone them.</span>}
            </div>
            {asking === s.id && (
              <Ask danger={false} testid="chase-ask" title={`Email ${s.email} about ${s.returns.length === 1 ? 'it' : 'all ' + s.returns.length}?`} text={'One email, listing ' + s.returns.map(r => r.label).join(', ') + ' with what each comes to.'}
                yes="Yes, email them" no="Not now" busy={send.isPending} error={send.error} onYes={() => send.mutate(s)} onNo={() => setAsking(null)} />
            )}
          </div>
        ))}
      </div>
    </Section>
  )
}

// ── The Returns tab ────────────────────────────────────────────

/**
 * The venue's returns: credits still owed (open and sent) first, those
 * waiting CREDIT_OVERDUE_DAYS or more marked, then the rest. openId: a return
 * to open (?return=, Home's link).
 */
export function ReturnsTab({ venueId, openId, onOpen, onClose }) {
  const api = useApi()
  const [show, setShow] = useState('owed')
  const { data, isLoading, error } = useQuery({
    queryKey: ['returns', venueId, show],
    queryFn: () => api.get(`/purchasing/returns?venue_id=${venueId}${show === 'owed' ? '&owed=1' : ''}&limit=200`),
  })
  const returns = data?.returns || []
  const seen = returns.some(r => r.show_prices)
  const how = 'To send something back, open the delivery it came with under Deliveries, Past orders, then tap Return items. When an invoice charges for more than came, ask for the credit on the order.'
  return (
    <div className="space-y-4" data-testid="returns-tab">
      <OrdersHead says={returnsSays(data?.returns, show === 'all', seen ? money : null)} />
      <Segmented value={show} onChange={setShow} testid="returns-show" label="Which returns"
        options={[{ value: 'owed', label: 'Credit still owed' }, { value: 'all', label: 'All' }]} />
      <ErrorNote error={error} />
      {isLoading ? <Spinner /> : data && (returns.length ? (
        <>
          {show === 'owed' && data.can_approve && <Chase venueId={venueId} returns={returns} />}
          <Section title={show === 'owed' ? 'Credit still owed' : 'Returns and credits'} bodyClass="p-0">
            <div className="divide-y">{returns.map(r => <ReturnRow key={r.id} ret={r} onOpen={() => onOpen(r.id)} />)}</div>
          </Section>
          <p className="text-[13px] text-muted-foreground">{how} A credit note that hasn&apos;t come after {CREDIT_OVERDUE_DAYS} days (or the days set on the supplier) is on Home.</p>
        </>
      ) : <EmptyPage icon={Undo2} title={show === 'owed' ? 'No credit notes owed' : 'Nothing sent back yet'} text={how} />)}
      {openId && <ReturnModal id={openId} onClose={onClose} />}
    </div>
  )
}

export default ReturnsTab
