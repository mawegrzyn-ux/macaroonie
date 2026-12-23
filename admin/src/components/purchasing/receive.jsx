// src/components/purchasing/receive.jsx
//
// Booking a delivery in: what arrived, the checks and temperatures (they write the
// venue's food safety delivery check), the invoice read first (invoice.jsx).

import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Loader2, AlertTriangle, X, Thermometer, Snowflake } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Field, inputCls, ErrorNote, Segmented } from '@/components/staff/shared'
import { TempKeypadModal } from '@/components/foodSafety/shared'
import { QtyStepper, NumInput, DateButton, StorageBadge, Toggle, btn, money, fmtDate, IS_TOUCH, CodeTag } from '@/components/purchasing/shared'
import {
  orderTotals, fmtNum, poNumberLabel, receiveStatusFor, deliveryTempOk, RECEIVE_STATUSES, DELIVERY_TEMP_MAX, addDays,
} from '@shared/procurement.js'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import {
  InvoiceReader, readingToForm, extraOf, extraProblem, InvoiceLineNote, ExtrasSection, ItemPickModal, manualExtra,
  priceTyped,
} from '@/components/purchasing/invoice'

// How far back a delivery without an order can be booked in (as the API).
const NO_ORDER_DAYS = 31

// ── Receiving ───────────────────────────────────────────────────

function YesNo({ label, value, onChange }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex-1 text-sm">{label}</span>
      <Segmented value={value ? 'yes' : 'no'} onChange={v => onChange(v === 'yes')}
        options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} />
    </div>
  )
}

function TempField({ label, icon: Icon, value, onChange, max }) {
  const [keypad, setKeypad] = useState(false)
  const bad = value != null && value > max
  return (
    <Field label={<span className="inline-flex items-center gap-1"><Icon className="w-3.5 h-3.5" />{label} (°C, at or below {max})</span>}>
      {IS_TOUCH ? (
        <button type="button" onClick={() => setKeypad(true)}
          className={cn(inputCls, 'text-left tabular-nums', bad && 'border-red-400 bg-red-50')}>{value != null ? `${value}°C` : 'Tap to enter'}</button>
      ) : (
        <NumInput value={value} onChange={onChange} allowNegative className={cn(bad && 'border-red-400 bg-red-50')} />
      )}
      {keypad && <TempKeypadModal label={label} initialValue={value} onClose={() => setKeypad(false)} onConfirm={v => { onChange(v); setKeypad(false) }} />}
    </Field>
  )
}

export function ReceiveForm({ po, meta, onClose, onSaved }) {
  const api = useApi()
  const prev = po.delivery_check
  const prices = !!po.show_prices
  const canSetup = !!meta?.can_setup
  // A delivery without an order (migration 238): new (no id yet) or being
  // corrected. Its lines are what arrived; the day it came can be set.
  const noOrder = !!po.no_order
  const isNew = noOrder && !po.id
  const [day, setDay] = useState(po.delivery_date)
  const [ref, setRef] = useState(po.supplier_ref || '')
  const [adding, setAdding] = useState(false)
  const manualKey = useRef(0)
  const [rows, setRows] = useState(() => Object.fromEntries(po.lines.map(l => [l.id, {
    received_qty: l.received_qty ?? (l.added_on_receipt ? 0 : l.qty), status: l.receive_status || null, note: l.receive_note || '',
  }])))
  const [chk, setChk] = useState(() => ({
    packaging_ok: prev?.packaging_ok ?? true, damage_ok: prev?.damage_ok ?? true, quality_ok: prev?.quality_ok ?? true,
    accepted: prev?.accepted ?? true, corrective_action: prev?.corrective_action || '',
    chilled_temp_c: prev?.items?.find(i => i.temp_c != null && po.lines.find(l => l.item_name === i.name)?.storage === 'chilled')?.temp_c ?? null,
    frozen_temp_c: prev?.items?.find(i => i.temp_c != null && po.lines.find(l => l.item_name === i.name)?.storage === 'frozen')?.temp_c ?? null,
  }))
  const [notes, setNotes] = useState(po.receive_notes || '')
  // The invoice Pepper read (migration 197): what it says per order line,
  // the lines that weren't ordered, the order lines it doesn't mention.
  const [reading, setReading] = useState(null)
  const [lineInv, setLineInv] = useState({})
  const [extras, setExtras] = useState([])
  const [missing, setMissing] = useState([])
  // A line the form hasn't seen (the order reloaded with lines added on
  // receipt while the form closes) reads as what was saved for it.
  const rowOf = l => rows[l.id] || { received_qty: l.received_qty ?? 0, status: l.receive_status || null, note: l.receive_note || '' }
  const setRow = (id, k, v) => setRows(r => ({ ...r, [id]: { ...r[id], [k]: v } }))
  const setC = (k, v) => setChk(c => ({ ...c, [k]: v }))

  function applyReading(res) {
    const f = readingToForm(po, res)
    setReading(res)
    setRows(r => {
      const next = { ...r }
      for (const [id, v] of Object.entries(f.rows)) next[id] = { ...next[id], ...v, note: v.note ?? next[id].note }
      return next
    })
    setLineInv(f.lineInv)
    // Products added by hand stay; the invoice's lines come in beside them.
    setExtras(xs => [...xs.filter(x => x.manual), ...f.extras])
    setMissing(f.missing)
    if (isNew && res.invoice.invoice_number) setRef(r => r || String(res.invoice.invoice_number).slice(0, 100))
  }
  // A product added by hand to a delivery without an order.
  function addManual(item, quote) {
    setExtras(xs => [...xs, manualExtra('m' + (++manualKey.current), item, quote)])
    setAdding(false)
  }
  function unlink(lineId) {
    const inv = lineInv[lineId]
    if (!inv) return
    const lines = reading.invoice.lines
    setLineInv(m => { const n = { ...m }; delete n[lineId]; return n })
    setExtras(xs => [...xs, ...[inv.idx, ...(inv.others || [])].map(i => extraOf(lines[i]))])
    setRows(r => ({ ...r, [lineId]: { ...r[lineId], status: null, note: '' } }))
    setMissing(m => [...m, lineId])
  }
  // An invoice line said to have come instead of an ordered line.
  function cameInstead(lineId, x) {
    setLineInv(m => ({ ...m, [lineId]: { idx: x.idx, price: x.price, description: x.description, code: x.code, pack_text: x.pack_text, qty: x.qty, substitute: true, others: [] } }))
    setRows(r => ({ ...r, [lineId]: { ...r[lineId], received_qty: x.qty, status: 'substituted', note: 'Came as ' + x.description } }))
    setMissing(m => m.filter(id => id !== lineId))
  }

  const added = extras.filter(x => x.mode === 'add' && x.item)
  const arrived = [
    ...po.lines.filter(l => Number(rowOf(l).received_qty) > 0),
    ...added.filter(x => x.qty > 0).map(x => ({ storage: x.item.storage })),
  ]
  const hasChilled = arrived.some(l => l.storage === 'chilled')
  const hasFrozen = arrived.some(l => l.storage === 'frozen')
  const tempBad = (hasChilled && !deliveryTempOk('chilled', chk.chilled_temp_c)) || (hasFrozen && !deliveryTempOk('frozen', chk.frozen_temp_c))
  const problem = !chk.packaging_ok || !chk.damage_ok || !chk.quality_ok || tempBad || !chk.accepted
  const missingTemp = (hasChilled && chk.chilled_temp_c == null) || (hasFrozen && chk.frozen_temp_c == null)
  // A hand-added line at 0 is simply left out.
  const undecided = extras.filter(x => !(x.manual && !(x.qty > 0)) && extraProblem(x)).length
  // Without an order, something has to have arrived.
  const nothing = noOrder && !po.lines.some(l => Number(rowOf(l).received_qty) > 0) && !added.some(x => x.qty > 0)
  const addLine = x => ({
    item_id: x.item.id, quote_id: x.quote_id || null,
    pack: x.quote_id ? null : { name: x.pack.name || 'pack', count: x.pack.count || 1, qty: x.pack.qty, unit: x.pack.unit },
    received_qty: x.qty, ...(x.idx != null ? { invoice_idx: x.idx } : {}),
    // A price typed by hand (or changed from the price list's) is what was paid.
    ...(prices && (!x.manual || priceTyped(x)) ? { invoice_price: x.price ?? null } : {}),
    note: noOrder
      ? (x.manual || !x.description || x.description === x.item.name ? null : `Invoiced as ${x.description}`.slice(0, 500))
      : `Not ordered: invoiced as ${x.description}`.slice(0, 500),
  })
  const check = () => ({
    packaging_ok: chk.packaging_ok, damage_ok: chk.damage_ok, quality_ok: chk.quality_ok, accepted: chk.accepted,
    chilled_temp_c: hasChilled ? chk.chilled_temp_c : null, frozen_temp_c: hasFrozen ? chk.frozen_temp_c : null,
    corrective_action: chk.corrective_action,
  })
  const save = useMutation({
    mutationFn: () => (isNew
      ? api.post(`/purchasing/venues/${po.venue_id}/deliveries`, {
        supplier_id: po.supplier_id, received_date: day, supplier_ref: ref.trim() || null, notes,
        ...(reading ? { invoice_id: reading.invoice.id } : {}),
        lines: added.filter(x => x.qty > 0).map(addLine),
        check: check(),
      })
      : api.post(`/purchasing/pos/${po.id}/receive`, {
        notes,
        ...(reading ? { invoice_id: reading.invoice.id } : {}),
        ...(noOrder && day !== po.delivery_date ? { received_date: day } : {}),
        lines: po.lines.map(l => {
          const inv = lineInv[l.id]
          const r = rowOf(l)
          return {
            id: l.id, received_qty: Number(r.received_qty) || 0,
            status: r.status || (noOrder ? 'ok' : receiveStatusFor(l.qty, r.received_qty)),
            note: r.note,
            ...(inv ? { invoice_idx: inv.idx, ...(prices ? { invoice_price: inv.price } : {}) } : {}),
          }
        }),
        add: added.filter(x => x.qty > 0).map(addLine),
        check: check(),
      })),
    onSuccess: onSaved,
  })
  const inv = reading?.invoice
  const charges = reading ? reading.invoice.lines.filter(l => l.is_charge) : []
  return (
    <div className="fixed inset-0 z-50 bg-page flex flex-col" role="dialog" aria-modal="true" aria-label="Book in delivery">
      <div className="flex items-center gap-2 px-4 h-14 border-b bg-background shrink-0">
        <button type="button" onClick={onClose} className="w-12 h-12 -ml-2 flex items-center justify-center rounded-lg hover:bg-muted touch-manipulation" aria-label="Close"><X className="w-4 h-4" /></button>
        <div className="flex-1 min-w-0">
          <p className="font-semibold truncate">{isNew ? 'Without an order' : 'Book in'}: {po.supplier_name}</p>
          <p className="text-xs text-muted-foreground">
            {isNew ? 'No purchase order' : noOrder ? `${poNumberLabel(po.number)} · booked in without an order` : `${poNumberLabel(po.number)} · due ${fmtDate(po.delivery_date)}`}
          </p>
        </div>
        <button type="button" className={btn.primary} disabled={save.isPending || missingTemp || undecided > 0 || nothing || (problem && !chk.corrective_action.trim())} onClick={() => save.mutate()} data-testid="receive-save">
          {save.isPending && <Loader2 className="w-4 h-4 animate-spin" />}Save
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto p-4 space-y-4">
          {noOrder && (
            <section className="rounded-xl border bg-background overflow-hidden" data-testid="no-order-delivery">
              <div className="section-head px-4 py-2"><h3 className="text-sm font-semibold">Delivery</h3></div>
              <div className="p-4 grid sm:grid-cols-2 gap-3">
                <Field label="Arrived on" group>
                  <DateButton value={day} onChange={setDay} min={addDays(po.today, -NO_ORDER_DAYS)} max={po.today} label="The day it arrived" className="w-full" />
                </Field>
                {isNew && (
                  <Field label="Their delivery note or invoice number" hint="Optional: to find it again, or check the invoice">
                    <input className={inputCls} value={ref} maxLength={100} onChange={e => setRef(e.target.value)} data-testid="no-order-ref" placeholder="e.g. DN-4471" />
                  </Field>
                )}
              </div>
            </section>
          )}
          <section className="rounded-xl border bg-background overflow-hidden">
            <div className="section-head px-4 py-2"><h3 className="text-sm font-semibold">Invoice or delivery note</h3></div>
            <div className="p-4 space-y-3">
              {!inv ? (
                <InvoiceReader po={po} onRead={applyReading} />
              ) : (
                <div className="space-y-2" data-testid="inv-summary">
                  <p className="text-sm">
                    {ASSISTANT_NAME} read {inv.supplier_name ? <strong>{inv.supplier_name}</strong> : 'the invoice'}
                    {inv.invoice_number ? ` no. ${inv.invoice_number}` : ''}{inv.invoice_date ? `, ${fmtDate(inv.invoice_date)}` : ''}
                    {prices && inv.total != null ? `, total ${money(inv.total)}` : ''}: {inv.lines.filter(l => !l.is_charge).length} lines.
                    {' '}Check each line below before saving.
                  </p>
                  {inv.notes && <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{inv.notes}</p>}
                  {prices && charges.length > 0 && (
                    <p className="text-xs text-muted-foreground">Charges on the invoice: {charges.map(c => `${c.description}${c.line_total != null ? ' ' + money(c.line_total) : ''}`).join(', ')}</p>
                  )}
                  <button type="button" className={btn.ghost} onClick={() => { setReading(null); setLineInv({}); setExtras(xs => xs.filter(x => x.manual)); setMissing([]) }}>Read another file</button>
                </div>
              )}
            </div>
          </section>

          {po.lines.length > 0 && <section className="rounded-xl border bg-background overflow-hidden">
            <div className="section-head px-4 py-2"><h3 className="text-sm font-semibold">What arrived</h3></div>
            <div className="divide-y">
              {po.lines.map(l => {
                const r = rowOf(l)
                const auto = noOrder ? 'ok' : receiveStatusFor(l.qty, r.received_qty)
                const status = r.status || auto
                return (
                  <div key={l.id} className="px-4 py-3 space-y-2" data-testid="receive-line">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex-1 min-w-[160px]">
                        <p className="text-sm font-medium">{l.item_name} <StorageBadge storage={l.storage} />{l.added_on_receipt && <NotOrderedBadge />}</p>
                        {l.product_name && <p className="text-xs">{l.product_name}</p>}
                        <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-1.5"><CodeTag code={l.supplier_code} />{l.pack_label}{!noOrder && <> · ordered {fmtNum(l.qty)}</>}</p>
                        {noOrder && !(Number(r.received_qty) > 0) && <p className="text-xs text-red-700">Comes off the delivery when you save</p>}
                      </div>
                      <QtyStepper value={r.received_qty} onChange={v => setRow(l.id, 'received_qty', v)} label={l.item_name} />
                    </div>
                    {lineInv[l.id] && (
                      <InvoiceLineNote inv={lineInv[l.id]} line={l} prices={prices}
                        onPrice={v => setLineInv(m => ({ ...m, [l.id]: { ...m[l.id], price: v } }))}
                        onUnlink={() => unlink(l.id)} />
                    )}
                    {reading && missing.includes(l.id) && (
                      <p className="text-xs text-amber-800 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" />Not on the invoice: check it arrived</p>
                    )}
                    {!noOrder && <div className="flex flex-wrap gap-1.5">
                      {RECEIVE_STATUSES.map(s => (
                        <button key={s.key} type="button" onClick={() => setRow(l.id, 'status', s.key === auto ? null : s.key)}
                          className={cn('h-12 px-3 rounded-full border text-sm touch-manipulation', status === s.key ? (s.key === 'ok' ? 'bg-green-600 text-white border-green-600' : 'bg-amber-500 text-white border-amber-500') : 'hover:bg-muted')}>
                          {s.label}
                        </button>
                      ))}
                    </div>}
                    {status !== 'ok' && !noOrder && (
                      <input className={inputCls} value={r.note} onChange={e => setRow(l.id, 'note', e.target.value)}
                        placeholder={status === 'substituted' ? 'What came instead?' : 'Note (e.g. credit requested)'} />
                    )}
                  </div>
                )
              })}
            </div>
          </section>}

          {(extras.length > 0 || noOrder) && (
            <ExtrasSection po={po} extras={extras} setExtras={setExtras} prices={prices} canSetup={canSetup}
              lineInv={lineInv} onCameInstead={cameInstead} onAdd={noOrder ? () => setAdding(true) : null} />
          )}
          {adding && (
            <ItemPickModal po={po} canSetup={canSetup} prices={prices} initialName="" title={`What came from ${po.supplier_name}?`}
              newLabel={mine => (mine.length ? 'Another pack' : 'As it came packed')}
              onClose={() => setAdding(false)} onPick={addManual} />
          )}

          <section className="rounded-xl border bg-background overflow-hidden">
            <div className="section-head px-4 py-2"><h3 className="text-sm font-semibold">Checks</h3></div>
            <div className="p-4 space-y-3">
              <YesNo label="Packaging intact and clean" value={chk.packaging_ok} onChange={v => setC('packaging_ok', v)} />
              <YesNo label="No damage" value={chk.damage_ok} onChange={v => setC('damage_ok', v)} />
              <YesNo label="Quality and dates OK" value={chk.quality_ok} onChange={v => setC('quality_ok', v)} />
              {(hasChilled || hasFrozen) && (
                <div className="grid sm:grid-cols-2 gap-3">
                  {hasChilled && <TempField label="Chilled goods" icon={Thermometer} value={chk.chilled_temp_c} max={DELIVERY_TEMP_MAX.chilled} onChange={v => setC('chilled_temp_c', v)} />}
                  {hasFrozen && <TempField label="Frozen goods" icon={Snowflake} value={chk.frozen_temp_c} max={DELIVERY_TEMP_MAX.frozen} onChange={v => setC('frozen_temp_c', v)} />}
                </div>
              )}
              <Toggle checked={chk.accepted} onChange={v => setC('accepted', v)} label="Delivery accepted" />
              {problem && (
                <Field label="What was done about it" hint="Needed when a check fails or the delivery isn't accepted">
                  <input className={cn(inputCls, !chk.corrective_action.trim() && 'border-amber-400')} value={chk.corrective_action}
                    onChange={e => setC('corrective_action', e.target.value)} placeholder="e.g. Rejected, credit requested" />
                </Field>
              )}
              <Field label="Notes"><input className={inputCls} value={notes} onChange={e => setNotes(e.target.value)} /></Field>
              <p className="text-xs text-muted-foreground">Saving records the delivery check under Food safety → Deliveries for {fmtDate(noOrder ? day : new Date().toISOString())}.</p>
              {nothing && <p className="text-sm text-amber-800" data-testid="receive-nothing">Add what arrived{isNew ? ', or read the delivery note' : ''}.</p>}
              {undecided > 0 && (
                <p className="text-sm text-amber-800" data-testid="receive-undecided">
                  {noOrder
                    ? `${undecided} line${undecided === 1 ? '' : 's'} above ${undecided === 1 ? 'isn\'t' : 'aren\'t'} finished.`
                    : `${undecided} line${undecided === 1 ? '' : 's'} on the invoice need${undecided === 1 ? 's' : ''} a decision above.`}
                </p>
              )}
              <ErrorNote error={save.error} />
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

/** A delivery booked in without a purchase order (migration 238). */
export function NoOrderBadge() {
  return <span className="text-[11px] px-1.5 py-0.5 rounded bg-violet-100 text-violet-900 whitespace-nowrap" data-testid="no-order-badge">No order</span>
}

export function NotOrderedBadge() {
  return <span className="ml-1 text-[11px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-900 font-normal align-middle">Not ordered</span>
}

export function NewLineBadge() {
  return <span className="ml-1 text-[11px] px-1.5 py-0.5 rounded bg-green-100 text-green-900 font-normal align-middle">New</span>
}

/** A line added on receipt as an ordinary line: what arrived, at the invoice's price and VAT where read. */
export function addedAsLine(l) {
  return {
    qty: l.received_qty ?? 0,
    price: l.invoice_price ?? l.price,
    vat_rate: l.invoice_vat_rate ?? l.vat_rate,
  }
}

/** Net and VAT of the lines that arrived without being ordered, or null when there are none. */
export function notOrderedTotals(lines) {
  const added = (lines || []).filter(l => l.added_on_receipt && l.price != null)
  if (!added.length) return null
  const t = orderTotals(added.map(addedAsLine))
  return { net: t.subtotal, vat: t.vat }
}
