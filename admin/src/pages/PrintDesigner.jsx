// src/pages/PrintDesigner.jsx
//
// A print design (/pos/print-designs/:id, opened from Store tech > Receipt & ticket designer; migration 190): the blocks of a
// kitchen ticket or receipt in order (drag to reorder, add, remove), each
// block's options, and a preview laid out in the printer's columns with a
// made-up order. "All locations" edits the design itself; picking a venue
// edits only what that venue changes (its words and the blocks it leaves
// out). Explicit Save. shared/pos/ticketLayout.js, tickets.js, ticketHtml.js.
// A kitchen design also says how the dishes print (layout.print_as, 28 Nov
// 2026): one ticket per order, or a slip for each dish or each one; the
// preview then shows the example order's first two slips (kitchenSlips()).
// Set for all locations only: a location can't change it.
// A receipt design can have a logo and a QR code (29 Nov 2026): the logo's
// picture comes from the Media library (PicturePick) and the API makes its
// dots (POST /pos/print-designs/logo for the preview; the save makes them
// again), the QR code's words take the receipt's values in braces
// (shared/pos/ticketGraphics.js), with a warning when the code gets dense;
// a venue's own QR code words have the same value buttons. The preview's
// {site} is the company's own website, empty when it has none, as receipts
// print it. Test print sends the saved design to one of the venue's printers
// that something collects tickets for (not one plugged into a kiosk).

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, Loader2, Plus, Printer, Save } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import {
  PageHeader, Section, Field, Btn, Toggle, Segmented, ErrorNote, ConfirmDelete, SortableRows, inputCls,
  usePosVenue, usePosSetup,
} from '@/components/pos/shared'
import {
  BLOCK_TYPES, KITCHEN_FIELDS, RECEIPT_FIELDS, TEXT_KEYS, SAMPLES, TITLE_MAINS, PRINT_AS, SAMPLE_RECEIPT_LINK,
  normaliseVariation, applyVariation, blockSummary, sampleTicket, canRemove, printAsOf,
} from '@shared/pos/ticketLayout.js'
import { kitchenTicket, kitchenSlips, receipt } from '@shared/pos/tickets.js'
import { previewHtml, PREVIEW_CSS } from '@shared/pos/ticketHtml.js'
import { LOGO_WIDTHS, QR_WIDTHS, QR_LEVELS, QR_VALUES, qrValues, fillQrText, qrDensity, qrKeyLike, opBitmap, DOTS_PER_MM } from '@shared/pos/ticketGraphics.js'
import { jobPrinterProblem } from '@shared/pos/printing.js'
import { PicturePick } from '@/components/media/PicturePick'
import { useUnsavedWork } from '@/components/layout/leaveGuard'

const SIZE_OPTIONS = [{ value: 'normal', label: 'Normal' }, { value: 'tall', label: 'Tall' }, { value: 'big', label: 'Big' }]
const ALIGN_OPTIONS = [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]
const PAPERS = [{ value: 32, label: '58 mm' }, { value: 42, label: '80 mm' }, { value: 48, label: '80 mm small type' }]
const TITLE_LABELS = {
  kitchen: { auto: 'Table, or order number and name', number: 'Order number', tent: 'Tent number', table: 'Table', name: 'Customer name' },
  receipt: { auto: 'Order number, or the table', number: 'Order number', tent: 'Tent number', table: 'Table', name: 'Customer name' },
}
const TEXT_LABELS = { text: 'Words', receipt_text: 'On receipts', bill_text: 'On bills (before payment)' }
const textLabel = (type, k) => (type === 'qr' ? 'Words or link' : TEXT_LABELS[k])
const mmOptions = list => list.map(mm => ({ value: mm, label: mm + ' mm' }))
const EMPTY_VARIATION = { texts: {}, hidden: [] }

function newBlockId(blocks) {
  let n = blocks.length + 1
  const ids = new Set(blocks.map(b => b.id))
  while (ids.has('b' + n)) n++
  return 'b' + n
}

export default function PrintDesigner() {
  const { id } = useParams()
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { canManage } = usePermission('pos_setup')
  // The design is the company's: the venue only says what the preview is filled with.
  const { venues, venueId: storeVenueId } = usePosVenue({ keepsWork: true })
  const { data: design, error, isLoading } = useQuery({ queryKey: ['print-design', id], queryFn: () => api.get('/pos/print-designs/' + id) })
  const [draft, setDraft] = useState(null)
  const [where, setWhere] = useState('')
  const [variation, setVariation] = useState(EMPTY_VARIATION)
  const [selId, setSelId] = useState(null)
  const [sample, setSample] = useState(null)
  const [cols, setCols] = useState(() => { try { return Number(localStorage.getItem('maca_print_cols')) || 42 } catch { return 42 } })
  const [leaving, setLeaving] = useState(false)
  const { data: venueSetup } = usePosSetup(where || null)

  useEffect(() => { if (design) setDraft({ name: design.name, layout: design.layout }) }, [design])
  const savedVariation = useMemo(() => (where && design?.variations?.[where]) || EMPTY_VARIATION, [design, where])
  useEffect(() => setVariation({ texts: savedVariation.texts || {}, hidden: savedVariation.hidden || [] }), [savedVariation])

  const kind = design?.kind
  const companyDirty = !!draft && !!design && JSON.stringify({ name: draft.name, layout: draft.layout }) !== JSON.stringify({ name: design.name, layout: design.layout })
  const venueDirty = !!where && JSON.stringify({ texts: variation.texts, hidden: variation.hidden }) !== JSON.stringify({ texts: savedVariation.texts || {}, hidden: savedVariation.hidden || [] })
  const dirty = companyDirty || venueDirty
  useUnsavedWork(canManage && dirty)

  const save = useMutation({
    mutationFn: () => (where
      ? api.put(`/pos/print-designs/${id}/variations/${where}`, { texts: variation.texts, hidden: variation.hidden })
      : api.put('/pos/print-designs/' + id, { name: draft.name.trim() || design.name, layout: draft.layout })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['print-design', id] })
      qc.invalidateQueries({ queryKey: ['print-designs'] })
    },
  })

  if (isLoading || !draft) {
    return (
      <div className="flex flex-col h-full">
        <PageHeader icon={Printer} title="Print design" />
        <div className="p-6"><ErrorNote error={error} />{!error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}</div>
      </div>
    )
  }

  const blocks = draft.layout.blocks
  const sel = blocks.find(b => b.id === selId) || null
  // The layout's other settings (a kitchen design's print_as) stay as they are.
  const setBlocks = next => setDraft(d => ({ ...d, layout: { ...d.layout, blocks: next } }))
  const printAs = printAsOf(draft.layout)
  const setPrintAs = v => setDraft(d => ({ ...d, layout: { ...d.layout, print_as: v } }))
  // From the latest draft: a logo's dots arrive after a wait, and must not undo changes made meanwhile.
  const patchBlock = (bid, opts) => setDraft(d => ({
    ...d, layout: { ...d.layout, blocks: d.layout.blocks.map(b => (b.id === bid ? { ...b, opts: { ...b.opts, ...opts } } : b)) },
  }))
  const addBlock = type => {
    const b = { id: newBlockId(blocks), type, opts: { ...BLOCK_TYPES[kind][type].opts } }
    setBlocks([...blocks, b])
    setSelId(b.id)
  }
  const removeBlock = bid => { setBlocks(blocks.filter(b => b.id !== bid)); setSelId(null) }
  const hidden = new Set(variation.hidden)
  const toggleHidden = bid => setVariation(v => ({ ...v, hidden: hidden.has(bid) ? v.hidden.filter(x => x !== bid) : [...v.hidden, bid] }))
  const setVenueText = (bid, key, value) => setVariation(v => {
    const texts = { ...v.texts, [bid]: { ...(v.texts[bid] || {}), [key]: value } }
    return { ...v, texts }
  })
  const clearVenueText = bid => setVariation(v => {
    const texts = { ...v.texts }
    delete texts[bid]
    return { ...v, texts }
  })

  // The preview: the design (with this venue's changes when one is picked) and a made-up order.
  const sampleKey = sample && SAMPLES[kind].some(s => s.key === sample) ? sample : SAMPLES[kind][0].key
  const s = venueSetup?.settings
  const venue = where ? venues.find(v => v.id === where) : null
  const venueInfo = where ? { name: s?.receipt_name || venue?.name, address: s?.receipt_address || [], vatNumber: s?.vat_number || null } : {}
  const shown = where ? applyVariation(draft.layout, normaliseVariation(draft.layout, variation)) : draft.layout
  // The company's own website for {site}, empty when it has none: the preview shows the code receipts print.
  const ticket = sampleTicket(kind, sampleKey, venueInfo, new Date(), { site: design.site_url || '' })
  // A kitchen design that prints slips: the example order's first two slips.
  const slips = kind === 'kitchen' ? kitchenSlips(ticket, shown) : [ticket]
  const shownSlips = slips.slice(0, 2)
  const htmls = shownSlips.map(t => previewHtml(kind === 'kitchen' ? kitchenTicket(t, shown) : receipt(t, shown), cols))
  const pickCols = n => { setCols(n); try { localStorage.setItem('maca_print_cols', String(n)) } catch { /* private mode */ } }

  const back = () => (dirty ? setLeaving(true) : navigate('/pos/print-designs'))

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader icon={Printer} title={(kind === 'kitchen' ? 'Kitchen ticket: ' : 'Receipt: ') + design.name}>
        <Btn onClick={back} data-testid="pd-back"><ArrowLeft className="w-4 h-4" /> <span className="hidden sm:inline">Designs</span></Btn>
        <select value={where} onChange={e => { setWhere(e.target.value); setSelId(null) }} disabled={dirty}
          title={dirty ? 'Save or discard first' : 'Where the changes apply'} aria-label="Where the changes apply" data-testid="pd-where"
          className="h-10 rounded-xl border bg-background px-3 text-sm touch-manipulation max-w-[220px]">
          <option value="">All locations (the design)</option>
          {venues.map(v => <option key={v.id} value={v.id}>Only at {v.name}</option>)}
        </select>
        {canManage && (
          <>
            <Btn disabled={!dirty || save.isPending} onClick={() => { setDraft({ name: design.name, layout: design.layout }); setVariation({ texts: savedVariation.texts || {}, hidden: savedVariation.hidden || [] }) }} data-testid="pd-discard">Discard</Btn>
            <Btn variant="primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()} data-testid="pd-save">
              {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {dirty ? 'Save' : 'Saved'}
            </Btn>
          </>
        )}
      </PageHeader>
      {leaving && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b bg-amber-50 text-amber-900 text-sm" role="alert" data-testid="pd-leave">
          <span className="flex-1 min-w-[200px]">Leave without saving your changes?</span>
          <Btn variant="danger" onClick={() => navigate('/pos/print-designs')}>Leave</Btn>
          <Btn onClick={() => setLeaving(false)}>Stay</Btn>
        </div>
      )}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-6xl mx-auto p-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] items-start">
          <div className="space-y-4 min-w-0">
            {!canManage && <ReadOnlyNotice what="print designs" />}
            <ErrorNote error={save.error} />
            {where && (
              <p className="rounded-lg border border-sky-200 bg-sky-50 text-sky-900 px-3 py-2 text-sm" data-testid="pd-where-note">
                Changes here apply only at {venue?.name}: change its words, or leave a part out. The rest of the design is set for all locations.
              </p>
            )}
            {/* Only the fields are locked for View: the parts stay tappable to see their options. */}
            <div className="space-y-4">
                {!where && (
                  <ReadOnlyFieldset disabled={!canManage}>
                    <Section title="Name">
                      <input className={inputCls} value={draft.name} maxLength={80} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} aria-label="Design name" data-testid="pd-name" />
                    </Section>
                  </ReadOnlyFieldset>
                )}
                {kind === 'kitchen' && (
                  <Section title="How the dishes print"
                    hint={where
                      ? 'Set for all locations: pick All locations above to change it.'
                      : 'For every printer printing in this design: the venue\'s kitchen tickets, and any kitchen printer box that picks it.'}>
                    <div className="space-y-2" data-testid="pd-print-as" data-value={printAs}>
                      {where
                        ? <p className="text-sm font-medium" data-testid="pd-print-as-text">{PRINT_AS.find(p => p.key === printAs)?.label}</p>
                        : (
                          <ReadOnlyFieldset disabled={!canManage}>
                            <Segmented value={printAs} className="flex-wrap" options={PRINT_AS.map(p => ({ value: p.key, label: p.label }))} onChange={setPrintAs} />
                          </ReadOnlyFieldset>
                        )}
                      <p className="text-xs text-muted-foreground" data-testid="pd-print-as-hint">{PRINT_AS.find(p => p.key === printAs)?.hint}</p>
                    </div>
                  </Section>
                )}
                <Section title={kind === 'kitchen' ? 'The ticket, top to bottom' : 'The receipt, top to bottom'}
                  hint={where ? 'Untick a part to leave it out at this venue.' : 'Drag to change the order. Tap a part to change it.'}>
                  <div data-testid="pd-blocks">
                    <SortableRows items={blocks} locked={!!where || !canManage} onReorder={ids => setBlocks(ids.map(x => blocks.find(b => b.id === x)))}
                      renderItem={b => (
                        <div className={cn('flex items-center gap-2', hidden.has(b.id) && where && 'opacity-50')} data-testid="pd-block" data-type={b.type} data-id={b.id}>
                          {where && canRemove(kind, b) && (
                            <input type="checkbox" className="w-5 h-5 shrink-0" checked={!hidden.has(b.id)} onChange={() => toggleHidden(b.id)} disabled={!canManage}
                              aria-label={'Print ' + BLOCK_TYPES[kind][b.type].label + ' here'} data-testid="pd-shown" />
                          )}
                          <button type="button" onClick={() => setSelId(b.id)} aria-pressed={selId === b.id}
                            className={cn('flex-1 min-w-0 text-left min-h-[44px] px-2 py-1 rounded-lg touch-manipulation', selId === b.id ? 'bg-primary/10 ring-2 ring-primary/40' : 'hover:bg-muted')}>
                            <span className="block text-sm font-medium">{BLOCK_TYPES[kind][b.type].label}</span>
                            <span className="block text-xs text-muted-foreground truncate">{blockSummary(kind, { ...b, opts: { ...b.opts, ...(where ? variation.texts[b.id] || {} : {}) } })}</span>
                          </button>
                        </div>
                      )} />
                  </div>
                  {!where && canManage && (
                    <label className="flex items-center gap-2">
                      <Plus className="w-4 h-4 text-muted-foreground shrink-0" />
                      <select className={cn(inputCls, 'flex-1')} value="" onChange={e => e.target.value && addBlock(e.target.value)} aria-label="Add a part" data-testid="pd-add">
                        <option value="">Add a part…</option>
                        {Object.entries(BLOCK_TYPES[kind]).map(([type, t]) => <option key={type} value={type}>{t.label}</option>)}
                      </select>
                    </label>
                  )}
                </Section>
                {sel && (
                  <Section title={BLOCK_TYPES[kind][sel.type].label} hint={BLOCK_TYPES[kind][sel.type].hint}
                    actions={!where && canManage && canRemove(kind, sel) && <ConfirmDelete label={'Take out ' + BLOCK_TYPES[kind][sel.type].label} confirmLabel="Yes, take it out" onConfirm={() => removeBlock(sel.id)} />}>
                    <ReadOnlyFieldset disabled={!canManage}>
                      <div data-testid="pd-options" data-type={sel.type}>
                        {where
                          ? <VenueOptions kind={kind} block={sel} words={variation.texts[sel.id] || {}} onText={(k, v) => setVenueText(sel.id, k, v)} onReset={() => clearVenueText(sel.id)} venueName={venue?.name} />
                          : <BlockOptions kind={kind} block={sel} onChange={opts => patchBlock(sel.id, opts)} ticket={ticket} cols={cols} />}
                        {where && sel.type === 'qr' && <QrWarnings text={(variation.texts[sel.id] || {}).text ?? sel.opts.text} opts={sel.opts} ticket={ticket} cols={cols} />}
                      </div>
                    </ReadOnlyFieldset>
                  </Section>
                )}
            </div>
          </div>

          <div className="md:sticky md:top-0 space-y-3 min-w-0" data-testid="pd-preview-panel">
            <div className="flex flex-wrap gap-2">
              <select value={sampleKey} onChange={e => setSample(e.target.value)} aria-label="Example order" data-testid="pd-sample"
                className="h-10 rounded-xl border bg-background px-3 text-sm touch-manipulation">
                {SAMPLES[kind].map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
              </select>
              <select value={cols} onChange={e => pickCols(Number(e.target.value))} aria-label="Paper" data-testid="pd-paper"
                className="h-10 rounded-xl border bg-background px-3 text-sm touch-manipulation">
                {PAPERS.map(p => <option key={p.value} value={p.value}>{p.label} ({p.value} letters)</option>)}
              </select>
            </div>
            <div className="rounded-xl border bg-muted/40 p-3 overflow-x-auto space-y-3">
              <style>{PREVIEW_CSS}</style>
              {htmls.map((h, i) => (
                <div key={i} className="own-look tk shadow-sm mx-auto" style={{ width: 'calc(' + cols + 'ch + 20px)' }}
                  data-testid={i === 0 ? 'pd-preview' : 'pd-preview-more'} dangerouslySetInnerHTML={{ __html: h }} />
              ))}
            </div>
            {slips.length > 1 && (
              <p className="text-xs text-muted-foreground max-w-[380px]" data-testid="pd-slips-note">
                The example order prints {slips.length} slips{slips.length > shownSlips.length ? ': the first ' + shownSlips.length + ' are shown' : ''}.
              </p>
            )}
            <p className="text-xs text-muted-foreground max-w-[380px]">
              Laid out as the receipt printer prints it. Venue name, address and VAT number come from Store tech → Receipts and payments
              {where ? '' : ' (pick a venue above to see its own)'}.
              {kind === 'receipt' && ' Logos and QR codes print in black and white, as shown.'}
            </p>
            {canManage && <TestPrint designId={id} kind={kind} sample={sampleKey} dirty={dirty} venues={venues} where={where || storeVenueId} />}
          </div>
        </div>
      </div>
    </div>
  )
}

function FieldPicker({ list, value, onChange }) {
  const on = new Set(value || [])
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="pd-fields">
      {list.map(f => (
        <button key={f.key} type="button" aria-pressed={on.has(f.key)} data-k={f.key}
          onClick={() => onChange(list.map(x => x.key).filter(k => (k === f.key ? !on.has(k) : on.has(k))))}
          className={cn('min-h-[44px] px-3 rounded-lg border text-sm touch-manipulation', on.has(f.key) ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')}>
          {f.label}
        </button>
      ))}
    </div>
  )
}

function BlockOptions({ kind, block, onChange, ticket, cols }) {
  const o = block.opts || {}
  switch (block.type) {
    case 'logo':
      return <LogoOptions block={block} onChange={onChange} cols={cols} />
    case 'qr':
      return <QrOptions block={block} onChange={onChange} ticket={ticket} cols={cols} />
    case 'station':
      return <Field group label="Size"><Segmented value={o.size} options={SIZE_OPTIONS} onChange={v => onChange({ size: v })} /></Field>
    case 'title':
      return (
        <div className="space-y-3">
          <Field label="Shows" hint={o.main === 'auto' ? null : 'An order without one prints the usual title instead.'}>
            <select className={inputCls} value={o.main} onChange={e => onChange({ main: e.target.value })} data-testid="pd-title-main">
              {TITLE_MAINS.map(k => <option key={k} value={k}>{TITLE_LABELS[kind][k]}</option>)}
            </select>
          </Field>
          <Field group label="Size"><Segmented value={o.size} options={SIZE_OPTIONS} onChange={v => onChange({ size: v })} /></Field>
          <Toggle label="White on black" checked={o.invert} onChange={v => onChange({ invert: v })} />
        </div>
      )
    case 'details':
      return (
        <div className="space-y-3">
          <Field group label="Shows" hint="Only what the order has prints.">
            <FieldPicker list={kind === 'kitchen' ? KITCHEN_FIELDS : RECEIPT_FIELDS} value={o.fields} onChange={fields => onChange({ fields })} />
          </Field>
          {kind === 'kitchen' && (
            <>
              <Field group label="Style">
                <Segmented value={o.style} options={[{ value: 'plain', label: 'Plain' }, { value: 'band', label: 'White on black, capitals' }]} onChange={v => onChange({ style: v })} />
              </Field>
              <Field group label="Size"><Segmented value={o.size} options={SIZE_OPTIONS} onChange={v => onChange({ size: v })} /></Field>
            </>
          )}
        </div>
      )
    case 'items':
      return kind === 'kitchen'
        ? (
          <div className="space-y-3">
            <Field group label="Dish size">
              <Segmented value={o.size} options={[{ value: 'normal', label: 'Normal' }, { value: 'tall', label: 'Tall' }]} onChange={v => onChange({ size: v })} />
            </Field>
            <Toggle label="Seat numbers" checked={o.seats} onChange={v => onChange({ seats: v })} />
          </div>
        )
        : <Toggle label="Options and meal parts under each dish" hint="With their prices. Off: one line per dish with its full price." checked={o.extras} onChange={v => onChange({ extras: v })} />
    case 'text':
      return (
        <div className="space-y-3">
          <Field label="Words" hint="New lines print as new lines.">
            <textarea className={cn(inputCls, 'h-auto py-2')} rows={3} maxLength={300} value={o.text} onChange={e => onChange({ text: e.target.value })} data-testid="pd-text" />
          </Field>
          <Field group label="Line up"><Segmented value={o.align} options={ALIGN_OPTIONS} onChange={v => onChange({ align: v })} /></Field>
          <Field group label="Size"><Segmented value={o.size} options={SIZE_OPTIONS} onChange={v => onChange({ size: v })} /></Field>
          <Toggle label="Bold" checked={o.bold} onChange={v => onChange({ bold: v })} />
        </div>
      )
    case 'rule':
      return <Field group label="Line"><Segmented value={o.char} options={[{ value: '-', label: 'Single' }, { value: '=', label: 'Double' }]} onChange={v => onChange({ char: v })} /></Field>
    case 'space':
      return <Field group label="Blank lines"><Segmented value={o.lines} options={[1, 2, 3, 4, 5].map(n => ({ value: n, label: String(n) }))} onChange={v => onChange({ lines: v })} /></Field>
    case 'venue':
      return (
        <div className="space-y-1">
          <Toggle label="Name" checked={o.name} onChange={v => onChange({ name: v })} />
          <Toggle label="Address" checked={o.address} onChange={v => onChange({ address: v })} />
          <Toggle label="VAT number" checked={o.vat} onChange={v => onChange({ vat: v })} />
          <Field group label="Name size"><Segmented value={o.size} options={SIZE_OPTIONS} onChange={v => onChange({ size: v })} /></Field>
        </div>
      )
    case 'heading':
    case 'footer':
      return (
        <div className="space-y-3">
          {TEXT_KEYS[block.type].map(k => (
            <Field key={k} label={TEXT_LABELS[k]} hint={k === 'bill_text' ? 'A bill is printed before payment.' : null}>
              <textarea className={cn(inputCls, 'h-auto py-2')} rows={2} maxLength={300} value={o[k] || ''} onChange={e => onChange({ [k]: e.target.value })} data-testid={'pd-' + k} />
            </Field>
          ))}
          {block.type === 'heading' && <Field group label="Size"><Segmented value={o.size} options={SIZE_OPTIONS} onChange={v => onChange({ size: v })} /></Field>}
        </div>
      )
    case 'totals':
      return (
        <div className="space-y-3">
          <Toggle label="Subtotal" checked={o.subtotal} onChange={v => onChange({ subtotal: v })} />
          <Field group label="Total size">
            <Segmented value={o.size} options={[{ value: 'normal', label: 'Normal' }, { value: 'tall', label: 'Tall' }]} onChange={v => onChange({ size: v })} />
          </Field>
        </div>
      )
    default:
      return <p className="text-sm text-muted-foreground">Nothing to set.</p>
  }
}

function VenueOptions({ kind, block, words, onText, onReset, venueName }) {
  const box = useRef(null)
  const keys = TEXT_KEYS[block.type]
  if (!keys) {
    return (
      <p className="text-sm text-muted-foreground">
        Set for all locations: pick All locations above to change it.{canRemove(kind, block) ? ' Untick it in the list to leave it out at ' + venueName + '.' : ''}
      </p>
    )
  }
  const own = keys.some(k => typeof words[k] === 'string')
  const shownText = k => (typeof words[k] === 'string' ? words[k] : block.opts[k] || '')
  const qr = block.type === 'qr'
  return (
    <div className="space-y-3">
      {keys.map(k => (
        <Field key={k} label={textLabel(block.type, k) + ' at ' + venueName} hint={'Everywhere else: ' + (block.opts[k] || 'nothing')}>
          <textarea ref={qr ? box : undefined} className={cn(inputCls, 'h-auto py-2', qr && 'font-mono text-xs')} rows={qr ? 3 : 2} maxLength={300} value={shownText(k)}
            onChange={e => onText(k, e.target.value)} data-testid={'pd-venue-' + k} />
        </Field>
      ))}
      {/* The same values to tap in as for all locations: a venue's own words are typed here. */}
      {qr && <QrValueButtons box={box} text={shownText('text')} onText={v => onText('text', v)} />}
      {own && <Btn onClick={onReset} data-testid="pd-venue-reset">Use the words for all locations</Btn>}
    </div>
  )
}

/** The receipt's values as buttons that put {key} into a QR code's words where the cursor is. */
function QrValueButtons({ box, text, onText }) {
  const put = key => {
    const el = box.current
    const at = el && document.activeElement === el ? el.selectionStart : text.length
    onText((text.slice(0, at) + '{' + key + '}' + text.slice(at)).slice(0, 300))
    requestAnimationFrame(() => { if (el) { el.focus(); el.selectionStart = el.selectionEnd = at + key.length + 2 } })
  }
  return (
    <Field group label="Put in a value" hint="Tap one to add it where the cursor is.">
      <div className="flex flex-wrap gap-1.5" data-testid="pd-qr-values">
        {QR_VALUES.map(v => (
          <button key={v.key} type="button" onMouseDown={e => e.preventDefault()} onClick={() => put(v.key)} data-k={v.key}
            className="min-h-[48px] px-3 rounded-lg border text-xs bg-background hover:bg-muted touch-manipulation text-left">
            <span className="block font-medium">{v.label}</span>
            <span className="block font-mono text-muted-foreground">{'{' + v.key + '}'}</span>
          </button>
        ))}
      </div>
    </Field>
  )
}

/**
 * A logo: the picture (Media library, or dropped on the box), its width and
 * place, and whether shading prints as dots. Each change asks the API for the
 * dots (the same ones a save makes), so the preview shows the real logo. The
 * size it says is the size it prints on the preview's paper: never wider than
 * the receipt's lines (opBitmap(): 12 dots a character).
 */
function LogoOptions({ block, onChange, cols }) {
  const api = useApi()
  const o = block.opts || {}
  const [state, setState] = useState({ busy: false, error: null })
  const mm = dots => Math.round(dots / DOTS_PER_MM * 10) / 10
  const printed = o.bitmap ? opBitmap({ t: 'image', bitmap: o.bitmap, align: o.align, dither: o.dither !== false }, cols) : null
  const smaller = printed && printed.bitmap.w < o.bitmap.w
  const sizeLine = !printed ? null
    : 'Prints ' + mm(printed.bitmap.w) + ' x ' + mm(printed.bitmap.h) + ' mm on this paper (' + cols + ' letters a line)'
      + (smaller ? ': made smaller to fit the lines. It prints ' + mm(o.bitmap.w) + ' mm wide on a printer set to ' + Math.ceil(o.bitmap.w / 12) + ' letters or more.' : '.')
  const asked = useRef(0)
  async function make(next) {
    const opts = { ...o, ...next }
    onChange({ ...next, ...(opts.media_url ? {} : { bitmap: null }) })
    if (!opts.media_url) { asked.current++; setState({ busy: false, error: null }); return }
    const n = ++asked.current
    setState({ busy: true, error: null })
    try {
      const out = await api.post('/pos/print-designs/logo', { media_url: opts.media_url, width_mm: opts.width_mm, dither: opts.dither !== false })
      if (n !== asked.current) return
      onChange({ bitmap: out.bitmap })
      setState({ busy: false, error: null })
    } catch (e) {
      if (n !== asked.current) return
      onChange({ bitmap: null })
      setState({ busy: false, error: e?.body?.error || e.message || 'The logo couldn\'t be made' })
    }
  }
  return (
    <div className="space-y-3" data-testid="pd-logo">
      <Field group label="Picture" hint="Pick one from the Media library, or drop one on the box. It prints in black and white: a dark logo on a light background prints best.">
        <div className="flex items-center gap-3">
          <PicturePick url={o.media_url} onChange={url => make({ media_url: url || null })} scope="print-designs" size="wide" contain label="logo" testId="pd-logo-pick" />
          <span className="text-xs text-muted-foreground" data-testid="pd-logo-state">
            {state.busy
              ? <span className="inline-flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Making the logo</span>
              : sizeLine || (o.media_url ? 'Not made yet' : 'No picture yet')}
          </span>
        </div>
      </Field>
      {state.error && <p className="text-sm text-destructive" role="alert" data-testid="pd-logo-error">{state.error}</p>}
      <Field group label="Width"
        hint="A logo is never wider than the receipt's lines, set by the printer's letters a line (Store tech → Printers): up to 72 mm at 48, 63 mm at 42 (the usual for 80 mm paper), 48 mm at 32 (58 mm paper). A tall picture is made smaller to stay under 50 mm high.">
        <Segmented value={o.width_mm} options={mmOptions(LOGO_WIDTHS)} onChange={v => make({ width_mm: v })} className="flex-wrap" testid="pd-logo-width" />
      </Field>
      <Field group label="Line up"><Segmented value={o.align} options={ALIGN_OPTIONS} onChange={v => onChange({ align: v })} /></Field>
      <Toggle label="Shading as dots" hint="For photos and soft edges. Off: each part prints black or white, sharper for a plain logo." checked={o.dither !== false}
        onChange={v => make({ dither: v })} testid="pd-logo-dither" />
    </div>
  )
}

/** A QR code: its words with the receipt's values, size, place and error correction. */
function QrOptions({ block, onChange, ticket, cols }) {
  const o = block.opts || {}
  const box = useRef(null)
  return (
    <div className="space-y-3" data-testid="pd-qr">
      <Field label="Words or link" hint="A link (starting https://) or any words. Values in braces are filled in from each receipt; in a link they are made safe for it.">
        <textarea ref={box} className={cn(inputCls, 'h-auto py-2 font-mono text-xs')} rows={3} maxLength={300} value={o.text || ''}
          placeholder="https://yoursite.com/visit?loc={venue_name}&r={check_no}" onChange={e => onChange({ text: e.target.value })} data-testid="pd-qr-text" />
      </Field>
      <QrValueButtons box={box} text={o.text || ''} onText={text => onChange({ text })} />
      <QrWarnings text={o.text} opts={o} ticket={ticket} cols={cols} />
      <Field group label="Size" hint="The code's width with its white edge. Bigger reads more easily.">
        <Segmented value={o.width_mm} options={mmOptions(QR_WIDTHS)} onChange={v => onChange({ width_mm: v })} className="flex-wrap" testid="pd-qr-width" />
      </Field>
      <Field group label="Line up"><Segmented value={o.align} options={ALIGN_OPTIONS} onChange={v => onChange({ align: v })} /></Field>
      <Field group label="Error correction" hint={QR_LEVELS.find(l => l.key === (o.ecc || 'M'))?.hint}>
        <Segmented value={o.ecc || 'M'} options={QR_LEVELS.map(l => ({ value: l.key, label: l.label }))} onChange={v => onChange({ ecc: v })} className="flex-wrap" testid="pd-qr-ecc" />
      </Field>
    </div>
  )
}

/**
 * What the QR code will be like with the example order's values: how dense
 * (shared/pos/ticketGraphics.js qrDensity()), words in braces that aren't
 * values (with the value they look like, qrKeyLike()), {site} when the
 * company has no website address, and a note that a plain number can be guessed.
 */
function QrWarnings({ text, opts, ticket, cols }) {
  const values = qrValues({ ...ticket, receiptLink: ticket?.receiptLink || SAMPLE_RECEIPT_LINK })
  const filled = fillQrText(text, values)
  const d = filled.text ? qrDensity(filled.text, { ecc: opts.ecc || 'M', width_mm: opts.width_mm || 30, cols }) : null
  const guessable = filled.used.some(k => QR_VALUES.find(v => v.key === k)?.guessable) && !filled.used.includes('receipt_link')
  const notes = []
  if (!filled.text) notes.push({ key: 'empty', warn: false, text: 'No words yet: the code prints once it has some.' })
  if (d && !d.fits) notes.push({ key: 'long', warn: true, text: 'Too long for a QR code at this error correction: it won\'t print. Shorten the words.' })
  if (d?.fits && d.dense) {
    notes.push({ key: 'dense', warn: true, text: 'Dense code: ' + d.chars + ' letters make a version ' + d.version + ' code, ' + d.size + ' squares across. Phones take longer to read it and some won\'t: shorten the words, or make it bigger.' })
  }
  if (d?.fits && d.small) notes.push({ key: 'small', warn: true, text: 'Each square is only ' + (d.module / 8).toFixed(2) + ' mm at this size: cheap phone cameras may not read it. Make it bigger or shorten the words.' })
  if (filled.unknown.length) {
    const named = filled.unknown.map(k => '{' + k + '}' + (qrKeyLike(k) ? ' (did you mean {' + qrKeyLike(k) + '}?)' : ''))
    notes.push({ key: 'unknown', warn: true, text: named.join(', ') + (filled.unknown.length > 1 ? ' aren\'t things' : ' isn\'t something') + ' a receipt has: it prints as typed. A value is written in small letters with _ between words, as on the buttons.' })
  }
  // The company has no website address: {site} prints empty on every receipt (and the preview shows it so).
  if (filled.used.includes('site') && !values.site) {
    notes.push({ key: 'site', warn: true, text: 'Your company has no website address yet (Website → Setup & domain), so {site} prints empty on every receipt' + (filled.text.startsWith('/') ? ' and this code isn\'t a link a phone can open' : '') + '. Set one, or type the address yourself.' })
  }
  if (filled.used.includes('receipt_link')) notes.push({ key: 'link', warn: false, text: 'The receipt\'s own page is there on kiosk orders only: on other receipts this code is left off.' })
  if (guessable) notes.push({ key: 'guess', warn: false, text: 'A check or order number can be guessed: anyone can type the next one. Don\'t let the link show a receipt or anything private.' })
  return (
    <div className="space-y-2" data-testid="pd-qr-notes">
      {d?.fits && (
        <p className="text-xs text-muted-foreground" data-testid="pd-qr-size">
          With the example order: {d.chars} letters, version {d.version}, {d.width_mm} mm wide{/^https?:\/\//i.test(filled.text) ? ', a link' : ''}.
        </p>
      )}
      {notes.map(n => (
        <p key={n.key} data-testid={'pd-qr-' + n.key} role={n.warn ? 'alert' : undefined}
          className={cn('flex items-start gap-2 rounded-lg border px-3 py-2 text-xs', n.warn ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-sky-200 bg-sky-50 text-sky-900')}>
          {n.warn && <AlertTriangle className="w-4 h-4 shrink-0" />}<span>{n.text}</span>
        </p>
      ))}
    </div>
  )
}

/**
 * Test print: the saved design, with the example order, on one of a venue's
 * printers. Only printers something collects tickets for are offered (the
 * venue hub, or the till, kitchen screen or hub a printer is plugged into:
 * jobPrinterProblem(), the API's own check); the others are named with why
 * (for one plugged into a kiosk, by the design's kind).
 */
function TestPrint({ designId, kind, sample, dirty, venues, where }) {
  const api = useApi()
  const [venueId, setVenueId] = useState(where || '')
  useEffect(() => { if (where) setVenueId(where) }, [where])
  const here = venues.some(v => v.id === venueId) ? venueId : (venues[0]?.id || '')
  const { data: setup } = usePosSetup(here || null)
  const linked = (setup?.devices || []).filter(d => !d.revoked_at && d.paired)
  const active = (setup?.printers || []).filter(p => p.is_active)
  const problem = p => jobPrinterProblem(p, linked, { kind })
  const printers = active.filter(p => !problem(p))
  const leftOut = active.filter(p => problem(p))
  const [printerId, setPrinterId] = useState('')
  const picked = printers.find(p => p.id === printerId) || printers.find(p => p.kind === (kind === 'kitchen' ? 'station' : 'receipt')) || printers[0] || null
  const send = useMutation({ mutationFn: () => api.post(`/pos/print-designs/${designId}/test-print`, { printer_id: picked.id, sample }) })
  return (
    <div className="rounded-xl border bg-background p-3 space-y-2 max-w-[380px]" data-testid="pd-test-print">
      <p className="text-sm font-medium">Test print</p>
      <p className="text-xs text-muted-foreground">Prints the saved design with this example order.{kind === 'receipt' ? ' A cheap printer can take a few seconds over a logo or QR code: try it before you use it.' : ''}</p>
      {venues.length > 1 && (
        <select value={here} onChange={e => { setVenueId(e.target.value); setPrinterId(''); send.reset() }} aria-label="Venue to print at"
          className="h-12 w-full rounded-xl border bg-background px-3 text-sm touch-manipulation" data-testid="pd-test-venue">
          {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      )}
      {printers.length ? (
        <select value={picked?.id || ''} onChange={e => { setPrinterId(e.target.value); send.reset() }} aria-label="Printer"
          className="h-12 w-full rounded-xl border bg-background px-3 text-sm touch-manipulation" data-testid="pd-test-printer">
          {printers.map(p => <option key={p.id} value={p.id}>{p.name}{p.impact ? ' (impact: no pictures)' : ''}</option>)}
        </select>
      ) : <p className="text-xs text-muted-foreground" data-testid="pd-test-none">{active.length ? 'No printer here can take a test print:' : 'No printers here yet (Store tech → Printers).'}</p>}
      {leftOut.length > 0 && (
        <ul className="text-xs text-muted-foreground list-disc ml-4 space-y-1" data-testid="pd-test-left-out">
          {leftOut.map(p => <li key={p.id}>{problem(p)}.</li>)}
        </ul>
      )}
      <Btn onClick={() => send.mutate()} disabled={!picked || dirty || send.isPending} className="w-full h-12" data-testid="pd-test-send">
        {send.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />} {dirty ? 'Save first to test print' : 'Print a test'}
      </Btn>
      {send.data && (
        <p className="text-xs text-green-800" role="status" data-testid="pd-test-sent">
          Sent to {send.data.printer?.name}. {send.data.printer?.connection === 'hub' ? 'The venue hub prints it' : 'The device it is plugged into prints it'} in a few seconds
          {send.data.printer?.impact ? ', without the logo and QR code (an impact printer)' : ''}.
        </p>
      )}
      <ErrorNote error={send.error} />
    </div>
  )
}
