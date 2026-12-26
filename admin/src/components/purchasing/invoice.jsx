// src/components/purchasing/invoice.jsx
//
// Supplier invoices when a delivery is booked in (migration 197), used by
// ReceiveForm (receive.jsx) and PoDetail (onePo.jsx); ItemPickModal and PackFields
// by a basket too (basket.jsx):
//
//   InvoiceReader    photos or a PDF of the invoice, read by Pepper
//                    (POST /api/ai/invoices/read); the reading is kept with
//                    the order and applied when the delivery is saved.
//   readingToForm()  what the reading means for the form: received
//                    quantities and invoice prices per order line, the
//                    invoice lines that weren't ordered (extras), the order
//                    lines the invoice doesn't mention, charges.
//   InvoiceLineNote  under an order line: what the invoice said for it.
//   ExtrasSection    invoice lines that weren't ordered: add one of the
//                    supplier's products, an inventory item packed as
//                    invoiced (or a new item, with Supplier orders setup), call it
//                    what came instead of an ordered line, or leave it out.
//   PriceListModal   after saving (Supplier orders setup manage): update the
//                    supplier prices from the invoice (company or this
//                    venue), add new products or substitutes as supplier
//                    prices with the supplier's own product name.
//   InvoiceList      the invoices kept with an order.
//
// Prices show only for people with purchasing_setup view (po.show_prices).

import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Sparkles, Camera, Upload, FileText, X, Search, AlertTriangle, Plus, Receipt } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, Chip, ErrorNote, Field, IconBtn, Modal, Pick, Section, Segmented, inputCls } from '@/components/kit'
import { FileDropArea } from '@/components/FileDropArea'
import { useAiStatus } from '@/components/ai/ChatView'
import { prepareFile, sizeText } from '@/components/ai/attachments'
import { NumInput, QtyStepper, StorageBadge, money, fmtDate, fileToBase64, useCategories, IS_TOUCH, CodeTag } from '@/components/purchasing/shared'
import { BASE_UNITS, STORAGE, UNITS, unitsForBase, packBaseQty, fmtNum, formatBase } from '@shared/procurement.js'
import { chargedFor } from '@shared/invoiceMatch.js'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { photoCapture } from '../../lib/officeApp'
import { Choices, FindBox, Spinner } from './deliveryParts'
import { InvoiceFiles } from './invoiceCheck'
import { count, packWords, when } from './deliveryWords'

const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/heic,application/pdf,.pdf'
const MAX_FILES = 6
let nextKey = 1

function useElapsed(on) {
  const [s, setS] = useState(0)
  useEffect(() => {
    if (!on) { setS(0); return undefined }
    const t0 = Date.now()
    const id = setInterval(() => setS(Math.round((Date.now() - t0) / 1000)), 1000)
    return () => clearInterval(id)
  }, [on])
  return s
}

// ── Reading ─────────────────────────────────────────────────────

/** ask: another paper to read the same way (a credit note): { path, body, what, otherwise }. */
export function InvoiceReader({ po, onRead, disabled, ask = null }) {
  const api = useApi()
  const { data: ai } = useAiStatus()
  const [files, setFiles] = useState([])   // { key, file, preview }
  const [reading, setReading] = useState(false)
  const [error, setError] = useState(null)
  const fileRef = useRef(null)
  const camRef = useRef(null)
  const elapsed = useElapsed(reading)
  // Photos taken and not read yet aren't kept anywhere: leaving asks.
  useUnsavedWork(files.length > 0)
  useEffect(() => () => files.forEach(f => f.preview && URL.revokeObjectURL(f.preview)), []) // eslint-disable-line react-hooks/exhaustive-deps

  if (ai && !ai.can_chat) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="inv-no-ai">
        {ASSISTANT_NAME} can read {ask ? 'it' : 'an invoice'} for you, but
        {ai.configured === false ? ' isn\'t set up here yet' : !ai.enabled ? ' is switched off for your group' : ' isn\'t in your role'}. {ask ? ask.otherwise : 'Fill in what came yourself.'}
      </p>
    )
  }

  async function add(list) {
    setError(null)
    const room = MAX_FILES - files.length
    if (room <= 0) { setError(new Error('Up to ' + MAX_FILES + ' files at a time.')); return }
    const next = []
    for (const f of [...list].slice(0, room)) {
      if (!/^image\//.test(f.type) && f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) { setError(new Error(f.name + ' isn\'t a photo or a PDF.')); continue }
      const ready = await prepareFile(f)
      next.push({ key: 'f' + nextKey++, file: ready, preview: /^image\//.test(ready.type) ? URL.createObjectURL(ready) : null })
    }
    setFiles(fs => [...fs, ...next])
  }

  async function read() {
    setReading(true)
    setError(null)
    try {
      const payload = []
      for (const f of files) payload.push({ name: f.file.name, data: await fileToBase64(f.file) })
      // A delivery without an order has no order yet: say whose it is instead.
      if (ask) {
        onRead(await api.post(ask.path, { ...ask.body, files: payload }))
        setFiles([])
        return
      }
      const res = await api.post('/ai/invoices/read', {
        ...(po.id ? { po_id: po.id } : { venue_id: po.venue_id, supplier_id: po.supplier_id }), files: payload,
      })
      if (!res?.invoice?.lines) throw new Error(ASSISTANT_NAME + '\'s answer didn\'t arrive. Try again.')
      onRead(res)
    } catch (e) {
      setError(e)
    } finally {
      setReading(false)
    }
  }

  const pick = e => { const l = [...(e.target.files || [])]; e.target.value = ''; add(l) }
  return (
    <div className="space-y-3" data-testid="inv-reader">
      <FileDropArea onFiles={add} onRefused={words => setError(new Error(words))} disabled={reading || disabled} kinds={['image', 'pdf']} label="Drop to add">
        <div className="rounded-lg border border-dashed bg-muted/20 p-3">
          {files.length === 0 ? (
            <div className="h-20 flex flex-col items-center justify-center text-center text-sm text-muted-foreground gap-1">
              <Receipt className="w-5 h-5" />
              <span>Photograph the {ask ? ask.what : 'invoice or delivery note'}, or drop a PDF of it here</span>
            </div>
          ) : (
            <ul className="grid grid-cols-2 sm:grid-cols-5 gap-2" data-testid="inv-file-list">
              {files.map((f, i) => (
                <li key={f.key} className="relative rounded-md border bg-background overflow-hidden aspect-[3/4] flex items-center justify-center">
                  {f.preview
                    ? <img src={f.preview} alt={'Page ' + (i + 1)} className="w-full h-full object-cover" draggable={false} />
                    : <span className="text-[13px] text-center px-1 break-all"><FileText className="w-5 h-5 mx-auto mb-1" />{f.file.name}</span>}
                  <span className="absolute left-1 bottom-1 text-[13px] bg-background/90 rounded px-1">Page {i + 1}, {sizeText(f.file.size)}</span>
                  <IconBtn icon={X} label={'Take ' + f.file.name + ' off'} disabled={reading} onClick={() => setFiles(fs => fs.filter(x => x.key !== f.key))}
                    className="absolute top-1 right-1 rounded-full bg-background/90 border text-foreground" />
                </li>
              ))}
            </ul>
          )}
        </div>
      </FileDropArea>
      <input ref={fileRef} type="file" accept={ACCEPT} multiple className="sr-only" data-testid="inv-file-input" onChange={pick} />
      <input ref={camRef} type="file" accept="image/*" capture={photoCapture()} className="sr-only" onChange={pick} />
      <div className="flex flex-wrap items-center gap-2 relative">
        {IS_TOUCH && <Btn onClick={() => camRef.current?.click()} disabled={reading || disabled}><Camera className="w-4 h-4" />{files.length ? 'Another page' : 'Take a photo'}</Btn>}
        <Btn onClick={() => fileRef.current?.click()} disabled={reading || disabled}><Upload className="w-4 h-4" />Choose files</Btn>
        <Btn kind="next" onClick={read} busy={reading} disabled={!files.length || disabled} data-testid="inv-read">
          {!reading && <Sparkles className="w-4 h-4" />}{reading ? 'Reading it' : `Read it with ${ASSISTANT_NAME}`}
        </Btn>
      </div>
      {reading && <p className="text-sm text-muted-foreground" role="status">{ASSISTANT_NAME} is reading it: {elapsed} seconds so far. Carry on below while you wait.</p>}
      {error && <div data-testid="inv-error"><ErrorNote error={error} /></div>}
    </div>
  )
}

/**
 * What a reading means for the receive form:
 *   rows     { lineId: { received_qty, status, note } } to set
 *   lineInv  { lineId: { idx, price, description, code, pack_text, qty, substitute } }
 *   extras   invoice products not on the order (see ExtrasSection)
 *   missing  order line ids the invoice doesn't mention
 *   charges  delivery charges, deposits, discounts
 */
export function readingToForm(po, res) {
  const lines = res.invoice.lines
  const byLine = new Map()
  const extras = []
  const charges = []
  const cat = new Map((res.catalogue || []).map(q => [q.quote_id, q]))
  for (const l of lines) {
    if (l.is_charge) { charges.push(l); continue }
    const m = l.match
    if (m?.kind === 'line' && po.lines.some(x => x.id === m.line_id)) {
      if (!byLine.has(m.line_id)) byLine.set(m.line_id, [])
      byLine.get(m.line_id).push(l)
    } else if (m?.kind === 'quote' && cat.has(m.quote_id)) {
      const q = cat.get(m.quote_id)
      extras.push(extraOf(l, {
        mode: 'add',
        item: { id: q.item_id, name: q.item_name, base_unit: q.base_unit, storage: q.storage },
        quote_id: q.quote_id, quote_label: [q.product_name, packWords(q.pack_label)].filter(Boolean).join(', '),
      }))
    } else {
      extras.push(extraOf(l))
    }
  }
  const rows = {}
  const lineInv = {}
  for (const [lineId, ls] of byLine) {
    const first = ls[0]
    const qty = ls.reduce((n, l) => n + (Number(l.qty_packs) || 0), 0)
    const sub = ls.some(l => l.match.substitute)
    rows[lineId] = { received_qty: qty, ...(sub ? { status: 'substituted', note: 'Came as ' + first.description } : { status: null }) }
    lineInv[lineId] = {
      idx: first.idx, price: chargedFor(ls, po.lines.find(x => x.id === lineId)).price, description: first.description, code: first.code,
      pack_text: first.pack_text, qty, substitute: sub, others: ls.slice(1).map(l => l.idx),
    }
  }
  const missing = po.lines.filter(l => !l.added_on_receipt && !byLine.has(l.id)).map(l => l.id)
  return { rows, lineInv, extras, missing, charges }
}

export function extraOf(l, patch = {}) {
  return {
    key: 'x' + l.idx, idx: l.idx, description: l.description, code: l.code, pack_text: l.pack_text,
    qty: Number(l.qty_packs) > 0 ? Number(l.qty_packs) : 1, price: l.price_pack ?? null, vat_rate: l.vat_rate,
    mode: null, item: null, quote_id: null, quote_label: '', line_id: null,
    pack: l.pack ? { name: 'pack', ...l.pack } : null,
    ...patch,
  }
}

/**
 * A product added by hand to a delivery without an order (migration 238):
 * one of the supplier's prices (quote), or the item as it came packed.
 */
export function manualExtra(key, item, quote) {
  return {
    key, idx: null, manual: true, description: item.name, code: quote?.supplier_code ?? null, pack_text: null,
    qty: 1, price: quote?.price ?? null, quote_price: quote?.price ?? null, vat_rate: quote?.vat_rate ?? null,
    mode: 'add', item: { id: item.id, name: item.name, base_unit: item.base_unit, storage: item.storage },
    quote_id: quote?.id || null, quote_label: quote ? [quote.product_name, packWords(quote.pack_label)].filter(Boolean).join(', ') : '',
    pack: quote ? null : { name: 'pack', count: 1, qty: null, unit: unitsForBase(item.base_unit)[0] },
    line_id: null,
  }
}

/** A hand-added line's price was typed (or changed from the price list's): it is what was paid. */
export function priceTyped(x) {
  if (x.price == null) return false
  return x.quote_price == null || Math.abs(Number(x.price) - Number(x.quote_price)) >= 0.005
}

/** Why an extra can't be saved yet, or null. */
export function extraProblem(x) {
  if (!x.mode) return 'Choose what this is'
  if (x.mode === 'skip') return null
  if (x.mode === 'line') return x.line_id ? null : 'Pick the ordered item it came instead of'
  if (!x.item) return 'Pick the item'
  if (!(x.qty > 0)) return 'Enter how many arrived'
  if (x.quote_id) return null
  if (!x.pack?.unit || !x.pack?.qty) return 'Say how it came packed'
  if (!packBaseQty({ pack_count: x.pack.count || 1, pack_qty: x.pack.qty, pack_unit: x.pack.unit }, x.item.base_unit)) {
    return `A ${UNITS[x.pack.unit]?.label || x.pack.unit} pack doesn't fit ${x.item.name}`
  }
  return null
}

// ── Under an ordered line ───────────────────────────────────────

/** What the invoice says for a line. came: how many were counted, to say when the two differ. */
export function InvoiceLineNote({ inv, line, prices, onPrice, onUnlink, came = inv.qty }) {
  const differs = prices && inv.price != null && line.price != null && Math.abs(inv.price - line.price) >= 0.005
  return (
    <div className="rounded-lg bg-sky-50 border border-sky-200 text-sky-900 px-3 py-2 text-sm space-y-2" data-testid="inv-line-note">
      <div className="flex flex-wrap items-center gap-x-2">
        <p className="flex-1 min-w-[160px]">
          On the invoice: {fmtNum(inv.qty)} × <strong>{inv.description}</strong>{inv.pack_text ? `, ${inv.pack_text}` : ''}{inv.code ? ` (${inv.code})` : ''}{inv.others?.length ? `, over ${inv.others.length + 1} lines` : ''}.
          {came !== inv.qty && <strong className="block text-amber-900">You are charged for {fmtNum(inv.qty)}, and {fmtNum(came)} came.</strong>}
        </p>
        {onUnlink && <Btn kind="quiet" onClick={onUnlink}>Not this line</Btn>}
      </div>
      {prices && (
        <div className="flex flex-wrap items-center gap-2">
          <span>Its price for one</span>
          <NumInput value={inv.price} onChange={onPrice} className="w-24 text-foreground" aria-label={'Invoice price of ' + line.item_name} />
          {differs && (
            <Chip tone={inv.price > line.price ? 'due' : 'done'}>
              Ordered at {money(line.price)}, {inv.price > line.price ? '+' : ''}{Math.round(((inv.price - line.price) / (line.price || 1)) * 100)}%
            </Chip>
          )}
        </div>
      )}
    </div>
  )
}

// ── Invoice lines not on the order ──────────────────────────────

export function PackFields({ value, onChange, baseUnit }) {
  const v = value || { name: 'pack', count: 1, qty: null, unit: unitsForBase(baseUnit)[0] }
  const units = baseUnit ? unitsForBase(baseUnit) : Object.keys(UNITS)
  const set = (k, x) => onChange({ ...v, [k]: x })
  const pbq = baseUnit ? packBaseQty({ pack_count: v.count || 1, pack_qty: v.qty, pack_unit: v.unit }, baseUnit) : null
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2 items-center">
        <input className={cn(inputCls, 'w-28 flex-1 min-w-[6rem] max-w-[14rem]')} value={v.name || ''} onChange={e => set('name', e.target.value)} aria-label="Pack name" placeholder="Case" />
        <span className="flex items-center gap-2">
          <NumInput value={v.count} onChange={x => set('count', x)} className="w-16" aria-label="How many in the pack" />
          <span className="text-sm text-muted-foreground">×</span>
          <NumInput value={v.qty} onChange={x => set('qty', x)} className="w-20" aria-label="Size of each" placeholder="Size" />
          <Pick value={units.includes(v.unit) ? v.unit : ''} onChange={x => set('unit', x)} label="Unit">
            {!units.includes(v.unit) && <option value="">Unit</option>}
            {units.map(u => <option key={u} value={u}>{UNITS[u].label}</option>)}
          </Pick>
        </span>
      </div>
      {baseUnit && <p className="text-[13px] text-muted-foreground">{pbq ? `One ${v.name || 'pack'} = ${formatBase(pbq, baseUnit)}` : 'Type the pack size'}</p>}
    </div>
  )
}

const MODES = [
  { value: 'add', label: 'Add it' },
  { value: 'line', label: 'Came instead' },
  { value: 'skip', label: 'Leave out' },
]

const Problem = ({ children }) => <p className="text-[13px] text-amber-800 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0" />{children}.</p>

export function ExtrasSection({ po, extras, setExtras, prices, canSetup, lineInv, onCameInstead, onAdd = null }) {
  const [picking, setPicking] = useState(null)   // extra key
  const { data: ai } = useAiStatus()
  const set = (key, patch) => setExtras(xs => xs.map(x => (x.key === key ? { ...x, ...patch } : x)))
  const ordered = po.lines.filter(l => !l.added_on_receipt)
  // Without an order (migration 238) these are what arrived: nothing came
  // instead of an ordered line, and products can be added by hand (onAdd).
  const noOrder = !!po.no_order
  const modes = noOrder ? MODES.filter(m => m.value !== 'line') : MODES
  return (
    <Section title={noOrder ? (po.lines.length ? 'Also came' : 'What came') : 'On the invoice, not ordered'} bodyClass="p-0" testid="inv-extras"
      actions={onAdd && <Btn kind={extras.length ? 'plain' : 'next'} onClick={onAdd} data-testid="no-order-add"><Plus className="w-4 h-4" />Add an item</Btn>}>
      {noOrder && !extras.length && (
        <p className="px-4 py-3 text-sm text-muted-foreground" data-testid="no-order-empty">
          {po.lines.length ? 'Anything else that came goes here.' : ai?.can_chat ? 'Add each item that came, or read their invoice above.' : 'Add each item that came.'}
        </p>
      )}
      <div className="divide-y">
        {extras.map(x => {
          const problem = extraProblem(x)
          if (x.manual) return <ManualLine key={x.key} x={x} prices={prices} set={patch => set(x.key, patch)}
            onRemove={() => setExtras(xs => xs.filter(e => e.key !== x.key))} />
          return (
            <div key={x.key} className="px-4 py-3 space-y-3" data-testid="inv-extra">
              <div className="flex flex-wrap items-start gap-2">
                <div className="flex-1 min-w-[180px]">
                  <p className="text-base font-semibold">{x.description}</p>
                  <p className="text-[13px] text-muted-foreground">
                    {[`${fmtNum(x.qty)} on the invoice`, x.pack_text, x.code, prices && x.price != null ? `${money(x.price)} for one` : null].filter(Boolean).join(', ')}
                  </p>
                </div>
                <Segmented value={x.mode || ''} onChange={m => set(x.key, { mode: m })} options={modes} label={'What to do with ' + x.description} />
              </div>

              {x.mode === 'add' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {x.item ? (
                      <span className="flex-1 min-w-[160px] text-sm">
                        <strong>{x.item.name}</strong> <StorageBadge storage={x.item.storage} />
                        <span className="block text-[13px] text-muted-foreground">{x.quote_id ? x.quote_label : 'Packed as on the invoice, not in the price list yet'}</span>
                      </span>
                    ) : <span className="flex-1 min-w-[160px] text-sm">Which of your items is it?</span>}
                    <Btn kind={x.item ? 'plain' : 'next'} onClick={() => setPicking(x.key)}><Search className="w-4 h-4" />{x.item ? 'Change' : 'Pick the item'}</Btn>
                  </div>
                  {x.item && !x.quote_id && <PackFields value={x.pack} baseUnit={x.item.base_unit} onChange={pack => set(x.key, { pack })} />}
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <span className="flex items-center gap-2 text-sm">Came <QtyStepper value={x.qty} onChange={q => set(x.key, { qty: q })} label={x.description} /></span>
                    {prices && (
                      <span className="flex items-center gap-2 text-sm">Price for one
                        <NumInput value={x.price} onChange={p => set(x.key, { price: p })} className="w-24" aria-label={'Invoice price of ' + x.description} />
                      </span>
                    )}
                  </div>
                </div>
              )}

              {x.mode === 'line' && (
                <Field label="It came instead of">
                  <Pick className="w-full" value={x.line_id || ''} onChange={v => { const id = v || null; set(x.key, { line_id: id }); if (id) onCameInstead(id, x) }}>
                    <option value="">Pick the ordered item</option>
                    {ordered.map(l => (
                      <option key={l.id} value={l.id}>{l.item_name} ({packWords(l.pack_label)}){lineInv[l.id] && lineInv[l.id].idx !== x.idx ? ', already on the invoice' : ''}</option>
                    ))}
                  </Pick>
                </Field>
              )}

              {problem && <Problem>{problem}</Problem>}
            </div>
          )
        })}
      </div>
      {picking && (
        <ItemPickModal po={po} canSetup={canSetup} prices={prices} initialName={extras.find(x => x.key === picking)?.description || ''}
          onClose={() => setPicking(null)}
          onPick={(item, quote) => {
            const x = extras.find(e => e.key === picking)
            set(picking, {
              item, quote_id: quote?.id || null,
              quote_label: quote ? [quote.product_name, packWords(quote.pack_label)].filter(Boolean).join(', ') : '',
              pack: quote ? null : (x?.pack && unitsForBase(item.base_unit).includes(x.pack.unit) ? x.pack : { name: 'pack', count: 1, qty: null, unit: unitsForBase(item.base_unit)[0] }),
            })
            setPicking(null)
          }} />
      )}
    </Section>
  )
}

/** A product added by hand to a delivery without an order: how many came, its pack, the price paid. */
function ManualLine({ x, prices, set, onRemove }) {
  const problem = extraProblem(x)
  return (
    <div className="px-4 py-3 space-y-3" data-testid="no-order-line" data-item={x.item.id}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[160px]">
          <p className="text-base font-semibold">{x.item.name} <StorageBadge storage={x.item.storage} /></p>
          <p className="text-[13px] text-muted-foreground"><CodeTag code={x.code} /> {x.quote_id ? x.quote_label : 'As it came packed, not in the price list yet'}</p>
        </div>
        <QtyStepper value={x.qty} onChange={q => set({ qty: q })} label={x.item.name} />
        <IconBtn icon={X} label={`Take ${x.item.name} off`} onClick={onRemove} data-testid="no-order-remove" />
      </div>
      {!x.quote_id && <PackFields value={x.pack} baseUnit={x.item.base_unit} onChange={pack => set({ pack })} />}
      {prices && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">Price paid for one</span>
          <NumInput value={x.price} onChange={p => set({ price: p })} className="w-24" aria-label={'Price paid for ' + x.item.name} />
          {x.quote_price != null && priceTyped(x) && <span className="text-[13px] text-muted-foreground">{money(x.quote_price)} in the price list</span>}
          {x.price == null && <span className="text-[13px] text-amber-800">With no price the line counts as £0</span>}
        </div>
      )}
      {problem && <Problem>{problem}</Problem>}
    </div>
  )
}

/**
 * Which inventory item something is: an item with one of the supplier's
 * prices (onPick(item, quote)), the item for a new pack or price
 * (onPick(item, null)), or a new item with Supplier orders setup. Also used for a
 * basket code not found here (basket.jsx: title, newLabel).
 */
export function ItemPickModal({ po, canSetup, prices, initialName, onPick, onClose, title = 'Which of your items is it?', newLabel = null, only = false }) {
  const api = useApi()
  const qc = useQueryClient()
  // The invoice's first real word ("Lemons unwaxed 5kg" -> "Lemons"): an item's name is usually shorter.
  const [search, setSearch] = useState(() => (initialName.match(/[A-Za-z]{3,}/) || [''])[0])
  const [debounced, setDebounced] = useState(search)
  const [making, setMaking] = useState(false)
  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 250); return () => clearTimeout(t) }, [search])
  const { data = [], isFetching, isLoading, error } = useQuery({
    queryKey: ['purchasing-catalog-all', po.venue_id, only ? po.supplier_id : null, debounced],
    queryFn: () => api.get(`/purchasing/venues/${po.venue_id}/catalog?${only ? 'supplier_id=' + po.supplier_id : 'all=1'}&search=${encodeURIComponent(debounced)}`),
  })
  if (making) {
    return <NewItemModal name={initialName || search} onClose={() => setMaking(false)}
      onMade={item => { qc.invalidateQueries({ queryKey: ['purchasing-catalog-all'] }); onPick(item, null) }} />
  }
  return (
    <Modal title={title} onClose={onClose} dirty={false}
      footer={canSetup ? <Btn onClick={() => setMaking(true)}><Plus className="w-4 h-4" />Make a new item</Btn> : null}>
      <FindBox value={search} onChange={setSearch} placeholder="Find an item by its name or code" autoFocus={!IS_TOUCH} />
      <ErrorNote error={error} />
      {isLoading && <Spinner />}
      <div className="divide-y rounded-xl border bg-background empty:hidden">
        {data.map(i => {
          const mine = (i.quotes || []).filter(q => q.supplier_id === po.supplier_id)
          return (
            <div key={i.id} className="px-4 py-3 space-y-2" data-testid="inv-pick-item">
              <p className="text-base font-semibold">{i.name} <StorageBadge storage={i.storage} /></p>
              <div className="flex flex-wrap gap-2">
                {mine.map(q => (
                  <Btn key={q.id} onClick={() => onPick(i, q)} className="!h-auto min-h-[48px] !shrink py-2 text-left justify-start">
                    <span>{q.supplier_code && <CodeTag code={q.supplier_code} className="mr-1.5" />}
                      {[q.product_name, packWords(q.pack_label), prices && q.price != null ? money(q.price) : null].filter(Boolean).join(', ')}</span>
                  </Btn>
                ))}
                {!only && <Btn kind={mine.length ? 'quiet' : 'plain'} onClick={() => onPick(i, null)}>
                  {(typeof newLabel === 'function' ? newLabel(mine) : newLabel) || (mine.length ? 'Another pack' : 'Packed as on the invoice')}
                </Btn>}
              </div>
            </div>
          )
        })}
      </div>
      {!isFetching && !error && !data.length && <p className="text-sm">Nothing found.{canSetup ? ' Make a new item for it.' : ' Ask a manager to add it to Items and prices.'}</p>}
    </Modal>
  )
}

function NewItemModal({ name, onClose, onMade }) {
  const api = useApi()
  const { data: categories = [] } = useCategories(true)
  const [f, setF] = useState({ name: name.slice(0, 200), category_id: '', base_unit: 'each', storage: 'ambient' })
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const make = useMutation({
    mutationFn: () => api.post('/inventory/items', { ...f, category_id: f.category_id || null }),
    onSuccess: item => onMade({ id: item.id, name: item.name, base_unit: item.base_unit, storage: item.storage }),
  })
  return (
    <Modal title="A new item" onClose={onClose}
      footer={<>
        <Btn kind="main" busy={make.isPending} disabled={!f.name.trim()} onClick={() => make.mutate()}>Add it</Btn>
        <Btn onClick={onClose}>Back</Btn>
        {make.error && <div className="basis-full"><ErrorNote error={make.error} /></div>}
      </>}>
      <Field label="Name" hint="What your staff call it. The supplier's own name for it goes on their price.">
        <input className={inputCls} value={f.name} onChange={e => set('name', e.target.value)} />
      </Field>
      <Field label="Category">
        <Pick className="w-full" value={f.category_id} onChange={v => set('category_id', v)}>
          <option value="">None</option>
          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Pick>
      </Field>
      <Field label="Counted in" group hint="How its packs are measured. It can't change once it has a price.">
        <Segmented label="Counted in" value={f.base_unit} onChange={v => set('base_unit', v)} options={BASE_UNITS.map(b => ({ value: b.key, label: b.label }))} />
      </Field>
      <Field label="How it is kept" group hint="Chilled and frozen items ask for a temperature when a delivery is booked in.">
        <Segmented label="How it is kept" value={f.storage} onChange={v => set('storage', v)} options={STORAGE.map(x => ({ value: x.key, label: x.label }))} />
      </Field>
    </Modal>
  )
}

// ── Price list ──────────────────────────────────────────────────

const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : 0)

/** Default choice per row: update where the price changed, add new products, leave substitutes. */
function defaultChoice(r) {
  if (r.kind === 'price') return r.quote?.venue_price != null ? 'venue' : 'company'
  if (r.kind === 'new') return 'add'
  return 'keep'
}

export function PriceListModal({ po, onClose, onSaved }) {
  const api = useApi()
  const rows = po.price_list || []
  const [choice, setChoice] = useState(() => Object.fromEntries(rows.map(r => [r.line_id, defaultChoice(r)])))
  const [details, setDetails] = useState(() => Object.fromEntries(rows.map(r => [r.line_id, {
    product_name: r.invoice_name || '', supplier_code: r.invoice_code || '', usual: null,
    pack: r.pack_spec || (r.quote?.pack ? { ...r.quote.pack } : null),
  }])))
  const setD = (id, patch) => setDetails(d => ({ ...d, [id]: { ...d[id], ...patch } }))
  const changes = rows.filter(r => choice[r.line_id] && choice[r.line_id] !== 'keep').map(r => {
    const c = choice[r.line_id]
    if (c !== 'add') return { line_id: r.line_id, action: c }
    const d = details[r.line_id]
    return {
      line_id: r.line_id, action: 'add', product_name: d.product_name.trim() || null, supplier_code: d.supplier_code.trim() || null,
      pack: d.pack ? { name: d.pack.name || 'pack', count: d.pack.count || 1, qty: d.pack.qty, unit: d.pack.unit } : null, usual: d.usual,
    }
  })
  const bad = changes.some(c => c.action === 'add' && !(c.pack?.qty > 0 && c.pack?.unit))
  const save = useMutation({ mutationFn: () => api.post(`/purchasing/pos/${po.id}/price-list`, { changes }), onSuccess: onSaved })
  return (
    <Modal title="Update the price list from the invoice" onClose={onClose} testid="price-list"
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!changes.length || bad} onClick={() => save.mutate()} data-testid="pl-save">{changes.length ? 'Save ' + count(changes.length, 'change') : 'Save changes'}</Btn>
        <Btn onClick={onClose}>Not now</Btn>
        {save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}
      </>}>
      <p className="text-sm">
        {po.supplier_name}&apos;s invoice differs from your price list. Pick what to change. The order itself keeps its prices.
      </p>
      <div className="space-y-3">
        {rows.map(r => {
          const c = choice[r.line_id]
          const d = details[r.line_id]
          const current = r.quote ? (r.quote.venue_price ?? r.quote.price) : null
          return (
            <div key={r.line_id} className="rounded-xl border bg-background p-4 space-y-3" data-testid="pl-row">
              <div>
                <p className="text-base font-semibold">{r.item_name}</p>
                {r.kind === 'price' && (
                  <p className="text-sm">
                    It is {money(r.quote.price)} in the price list{r.quote.venue_price != null ? `, ${money(r.quote.venue_price)} at ${po.venue_name}` : ''}, and <strong>{money(r.invoice_price)}</strong> on the invoice
                    {current != null ? ` (${r.invoice_price > current ? '+' : ''}${pct(r.invoice_price, current)}%)` : ''}, for {packWords(r.pack_label)}.
                  </p>
                )}
                {r.kind === 'new' && <p className="text-sm">It isn&apos;t in {po.supplier_name}&apos;s price list. The invoice has it{r.invoice_name ? ` as ${r.invoice_name}` : ''} at {money(r.invoice_price)}.</p>}
                {r.kind === 'product' && (
                  <p className="text-sm">
                    {po.supplier_name} sent {r.invoice_name}{r.invoice_code ? ` (${r.invoice_code})` : ''} at {money(r.invoice_price)} instead of {r.quote.product_name || r.item_name}{r.quote.supplier_code ? ` (${r.quote.supplier_code})` : ''}.
                  </p>
                )}
              </div>
              <Choices label={'What to change for ' + r.item_name} value={c} onChange={v => setChoice(x => ({ ...x, [r.line_id]: v }))}
                options={r.kind === 'price'
                  ? [{ value: 'company', label: 'Everywhere' }, { value: 'venue', label: `${po.venue_name} only` }, { value: 'keep', label: 'Keep the old price' }]
                  : [{ value: 'add', label: r.kind === 'new' ? 'Add to price list' : `Add as another ${r.item_name}` }, { value: 'keep', label: r.kind === 'new' ? 'Not now' : 'Just this time' }]} />
              {c === 'add' && (
                <div className="space-y-3">
                  <div className="grid sm:grid-cols-[1fr_9rem] gap-2">
                    <Field label="The supplier's name for it">
                      <input className={inputCls} value={d.product_name} onChange={e => setD(r.line_id, { product_name: e.target.value })} placeholder={r.item_name} />
                    </Field>
                    <Field label="Code">
                      <input className={inputCls} value={d.supplier_code} onChange={e => setD(r.line_id, { supplier_code: e.target.value })} />
                    </Field>
                  </div>
                  <Field label="Pack" group><PackFields value={d.pack} onChange={pack => setD(r.line_id, { pack })} /></Field>
                  <Field label="Always order this one" group>
                    <Choices value={d.usual || 'none'} onChange={v => setD(r.line_id, { usual: v === 'none' ? null : v })}
                      options={[{ value: 'none', label: 'No' }, { value: 'venue', label: `At ${po.venue_name}` }, { value: 'company', label: 'Everywhere' }]} />
                  </Field>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {bad && <Problem>Type the pack size of each one being added</Problem>}
    </Modal>
  )
}

// ── On the order ────────────────────────────────────────────────

export function InvoiceList({ invoices, prices }) {
  if (!invoices?.length) return null
  return (
    <Section title={invoices.length > 1 ? 'Invoices' : 'Invoice'} testid="po-invoices">
      {invoices.map(inv => (
        <div key={inv.id} className="space-y-2 text-sm">
          <p>
            {[inv.invoice_number ? `Number ${inv.invoice_number}` : 'No number on it', inv.invoice_date && fmtDate(inv.invoice_date), prices && inv.total != null && `${money(inv.total)} in all`].filter(Boolean).join(', ')}.
            <span className="block text-[13px] text-muted-foreground">Read {when(inv.read_at)}{inv.read_by ? ` by ${inv.read_by}` : ''}.</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {prices ? <InvoiceFiles id={inv.id} files={inv.files} /> : <p className="text-[13px] text-muted-foreground">It shows prices, so only people who see them can open it.</p>}
          </div>
        </div>
      ))}
    </Section>
  )
}
