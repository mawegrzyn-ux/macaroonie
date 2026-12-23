// src/pages/PrintDesigner.jsx
//
// A print design (/pos/print-designs/:id, opened from Store tech > Receipt & ticket designer; migration 190): the blocks of a
// kitchen ticket or receipt in order (drag to reorder, add, take out), each
// opening in its place to its options, and beside them the paper, laid out in
// the printer's columns with a made-up order. "Every venue" edits the design
// itself; picking a venue edits only what that venue changes (its words and
// the blocks it leaves out). Explicit Save, with Undo and Redo
// (components/layout/designer.jsx). shared/pos/ticketLayout.js, tickets.js, ticketHtml.js.
// A kitchen design also says how the dishes print (layout.print_as, 28 Nov
// 2026): one ticket per order, or a slip for each dish or each one; the
// preview then shows the example order's first two slips (kitchenSlips()).
// Set for every venue only: a venue can't change it.
// A receipt design can have a logo and a QR code (29 Nov 2026): the logo's
// picture comes from the Media library (PicturePick) and the API makes its
// dots (POST /pos/print-designs/logo for the preview; the save makes them
// again), the QR code's words take the receipt's values in braces
// (shared/pos/ticketGraphics.js), with a warning when the code gets dense;
// a venue's own QR code words have the same value buttons. The preview's
// {site} is the company's own website, empty when it has none, as receipts
// print it. Print a test sends the saved design to one of the venue's printers
// that something collects tickets for (not one plugged into a kiosk).

import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Loader2, Printer, ScrollText } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import {
  Btn, Check, ConfirmDelete, EmptyPage, ErrorNote, Field, Modal, Note, Pick, Section, Segmented, SortableRows, errorText, inputCls,
} from '@/components/kit'
import { GoTo, Picks, usePosVenue, usePosSetup } from '@/components/pos/shared'
import { DesignerBar, freshCopy, useUndo } from '@/components/layout/designer'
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
const variationOf = (design, venueId) => {
  const v = (venueId && design?.variations?.[venueId]) || EMPTY_VARIATION
  return { texts: v.texts || {}, hidden: v.hidden || [] }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function newBlockId(blocks) {
  let n = blocks.length + 1
  const ids = new Set(blocks.map(b => b.id))
  while (ids.has('b' + n)) n++
  return 'b' + n
}

function PrintDesigner() {
  const { id } = useParams()
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const perm = usePermission('pos_setup')
  const { canManage } = perm
  // The design is the group's: the venue only says what the preview is filled with.
  const { venues, venueId: storeVenueId } = usePosVenue({ keepsWork: true })
  const { data: design, error, isLoading } = useQuery({ queryKey: ['print-design', id], queryFn: () => api.get('/pos/print-designs/' + id) })
  const [doc, setDoc] = useState(null) // { draft: { name, layout }, variation: { texts, hidden } }: what is on screen
  const now = useRef(null)
  now.current = doc
  const [base, setBase] = useState(null) // the same as the server has it
  const [others, setOthers] = useState(false) // someone else saved it under changes made here
  const [openKey, setOpenKey] = useState(null) // the design and venue `doc` is of
  const [where, setWhere] = useState('')
  const [selId, setSelId] = useState(null)
  const [sample, setSample] = useState(null)
  const [cols, setCols] = useState(() => { try { return Number(localStorage.getItem('maca_print_cols')) || 42 } catch { return 42 } })
  const [pane, setPane] = useState('parts') // phones: one side at a time
  const [testing, setTesting] = useState(false)
  const { data: venueSetup } = usePosSetup(where || null)

  // Everywhere the design is changed, at one venue its words there: the part a save sends.
  const part = where ? 'variation' : 'draft'
  const dirty = !!doc && !same(doc[part], base[part])
  useUnsavedWork(canManage && dirty)
  const history = useUndo(doc, setDoc, { key: openKey, off: !canManage })
  const show = (d, at) => {
    const next = { draft: { name: d.name, layout: d.layout }, variation: variationOf(d, at) }
    setDoc(next)
    setBase(next)
    setOthers(false)
    setOpenKey(d.id + ':' + at)
  }
  // A design is put on screen as it opens. A fresh copy (after a save, or
  // someone else's change) goes on screen while nothing here is unsaved;
  // else it is what Discard shows, and the page says so when it changed what
  // is being changed here.
  useEffect(() => {
    if (!design) return
    if (openKey === design.id + ':' + where) {
      const next = { draft: { name: design.name, layout: design.layout }, variation: variationOf(design, where) }
      if (same(next, base)) return
      const how = freshCopy({ base: base[part], draft: doc[part], fresh: next[part] })
      if (how === 'take' || !dirty) return history.takeIn({ draft: doc, fresh: next }, () => show(design, where))
      setBase(next)
      history.quietly(() => setDoc({ ...next, [part]: doc[part] }))
      if (how === 'theirs') setOthers(true)
    } else { setWhere(''); setSelId(null); show(design, '') }
  }, [design]) // eslint-disable-line react-hooks/exhaustive-deps
  const pickWhere = v => { setWhere(v); setSelId(null); show(design, v) }
  const kind = design?.kind
  const { draft, variation } = doc || {}
  const setDraft = fn => setDoc(x => ({ ...x, draft: typeof fn === 'function' ? fn(x.draft) : fn }))
  const setVariation = fn => setDoc(x => ({ ...x, variation: fn(x.variation) }))

  const save = useMutation({
    mutationFn: sent => (where
      ? api.put(`/pos/print-designs/${id}/variations/${where}`, { texts: sent.variation.texts, hidden: sent.variation.hidden })
      : api.put('/pos/print-designs/' + id, { name: sent.draft.name.trim() || design.name, layout: sent.draft.layout })),
    onSuccess: (out, sent) => {
      // As the server tidied it. What was changed while it was being saved is still to save.
      const kept = { ...sent, [part]: where ? { texts: out.texts, hidden: out.hidden } : { name: out.name, layout: out.layout } }
      setBase(kept)
      setOthers(false)
      if (now.current === sent && !same(kept, sent)) history.quietly(() => setDoc(kept))
      qc.invalidateQueries({ queryKey: ['print-design', id] })
      qc.invalidateQueries({ queryKey: ['print-designs'] })
    },
  })

  const back = () => navigate('/pos/print-designs')
  // Not here, or deleted while nothing was unsaved. A check in the background that failed leaves the design where it is.
  if (error && (!doc || (error.status === 404 && !dirty))) {
    return (
      <div className="p-6 max-w-3xl space-y-3">
        <EmptyPage icon={ScrollText} title="This design isn't here" text="It may have been deleted, or it couldn't be read just now."><Btn kind="main" onClick={back}>See the designs</Btn></EmptyPage>
        <ErrorNote error={error} />
      </div>
    )
  }
  if (isLoading || !doc) return <div className="p-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>

  const blocks = draft.layout.blocks
  // The layout's other settings (a kitchen design's print_as) stay as they are.
  const setBlocks = next => setDraft(d => ({ ...d, layout: { ...d.layout, blocks: next } }))
  const printAs = printAsOf(draft.layout)
  const setPrintAs = v => setDraft(d => ({ ...d, layout: { ...d.layout, print_as: v } }))
  // From the latest draft: a logo's dots arrive after a wait, and must not undo changes made meanwhile.
  const patchBlock = (bid, opts) => setDraft(d => ({
    ...d, layout: { ...d.layout, blocks: d.layout.blocks.map(b => (b.id === bid ? { ...b, opts: { ...b.opts, ...opts } } : b)) },
  }))
  // A logo's dots, made from the picture picked just before: no step of their own, and only while it still is that picture.
  const putDots = (bid, media_url, bitmap) => history.quietly(() => setDraft(d => ({
    ...d, layout: { ...d.layout, blocks: d.layout.blocks.map(b => (b.id === bid && b.opts.media_url === media_url ? { ...b, opts: { ...b.opts, bitmap } } : b)) },
  })))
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


  return (
    <div className="flex flex-col h-full overflow-hidden">
      <DesignerBar name={draft.name.trim() || design.name} back="All designs" onBack={back} backTestid="pd-back" perm={perm}
        dirty={dirty} history={history} save={save} onSave={() => save.mutate(doc)} saveTestid="pd-save" onDiscard={() => { save.reset(); setDoc(base); setOthers(false) }} discardTestid="pd-discard" others={others && 'this design'}>
        <Btn className="md:hidden" onClick={() => setPane(x => (x === 'paper' ? 'parts' : 'paper'))} data-testid="pd-pane">{pane === 'paper' ? 'Parts' : 'Preview'}</Btn>
      </DesignerBar>
      <div className="flex-1 min-h-0 flex">
        <div className={cn('w-full md:w-[420px] lg:w-[480px] shrink-0 overflow-y-auto px-4 office:px-6 pt-1 pb-10 space-y-4', pane !== 'parts' && 'max-md:hidden')}>
          <Field label="Change it for" hint={dirty ? 'Save or discard your changes to switch.' : where ? 'Only the words here, and which parts print here. The rest is set for every venue.' : null}>
            <Pick className="w-full" value={where} onChange={pickWhere} disabled={dirty} label="Change it for" data-testid="pd-where"
              options={[{ value: '', label: 'Every venue' }, ...venues.map(v => ({ value: v.id, label: 'Only ' + v.name }))]} />
          </Field>
          {where && <Note tone="info" testid="pd-where-note">You are changing it only at {venue?.name}.</Note>}
          {!where && (
            <ReadOnlyFieldset disabled={!canManage}>
              <Field label="Name of the design"><input className={inputCls} value={draft.name} maxLength={80} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} data-testid="pd-name" /></Field>
            </ReadOnlyFieldset>
          )}
          {/* Only the fields are locked for View: the parts stay tappable to see their options. */}
          {kind === 'kitchen' && (
            <Field group label="An order prints as" hint={<span data-testid="pd-print-as-hint">{PRINT_AS.find(p => p.key === printAs)?.hint}</span>}>
              <div data-testid="pd-print-as" data-value={printAs}>
                {where
                  ? <p className="text-sm" data-testid="pd-print-as-text">{PRINT_AS.find(p => p.key === printAs)?.label}. It is set for every venue.</p>
                  : <ReadOnlyFieldset disabled={!canManage}><Segmented value={printAs} label="An order prints as" options={PRINT_AS.map(p => ({ value: p.key, label: p.label }))} onChange={setPrintAs} /></ReadOnlyFieldset>}
              </div>
            </Field>
          )}
          <Section title={kind === 'kitchen' ? 'The ticket, top to bottom' : 'The receipt, top to bottom'}
            hint={!canManage ? 'Tap a part to see what it prints.' : where ? 'Untick a part to leave it out here. Tap one to change its words.' : 'Tap a part to change it. Drag it to move it.'}>
            <div data-testid="pd-blocks">
              <SortableRows items={blocks} locked={!!where || !canManage} onReorder={ids => setBlocks(ids.map(x => blocks.find(b => b.id === x)))}
                renderItem={b => {
                  const t = BLOCK_TYPES[kind][b.type]
                  const open = selId === b.id
                  return (
                    <div data-testid="pd-block" data-type={b.type} data-id={b.id}>
                      <div className={cn('flex items-center gap-2', where && hidden.has(b.id) && 'opacity-50')}>
                        {where && canRemove(kind, b) && (
                          <label className="w-12 h-12 shrink-0 flex items-center justify-center touch-manipulation">
                            <input type="checkbox" className="w-5 h-5 accent-[hsl(var(--primary-ink,var(--primary)))]" checked={!hidden.has(b.id)} onChange={() => toggleHidden(b.id)} disabled={!canManage}
                              aria-label={'Print ' + t.label + ' here'} data-testid="pd-shown" />
                          </label>
                        )}
                        {/* kit-ok: the whole row opens the part */}
                        <button type="button" onClick={() => setSelId(open ? null : b.id)} aria-expanded={open}
                          className="flex-1 min-w-0 flex items-center gap-2 text-left min-h-[52px] px-2 py-1 rounded-lg touch-manipulation hover:bg-accent">
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm font-semibold">{t.label}</span>
                            {!open && <span className="block text-sm text-muted-foreground truncate">{blockSummary(kind, { ...b, opts: { ...b.opts, ...(where ? variation.texts[b.id] || {} : {}) } })}</span>}
                          </span>
                          {open ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
                        </button>
                      </div>
                      {open && (
                        <div className="px-2 pt-1 pb-3 space-y-4">
                          <p className="text-sm text-muted-foreground">{t.hint}</p>
                          <ReadOnlyFieldset disabled={!canManage}>
                            <div data-testid="pd-options" data-type={b.type}>
                              {where
                                ? <VenueOptions kind={kind} block={b} words={variation.texts[b.id] || {}} onText={(k, v) => setVenueText(b.id, k, v)} onReset={() => clearVenueText(b.id)} venueName={venue?.name} />
                                : <BlockOptions kind={kind} block={b} onChange={opts => patchBlock(b.id, opts)} onDots={(url, bitmap) => putDots(b.id, url, bitmap)} ticket={ticket} cols={cols} />}
                              {where && b.type === 'qr' && <QrWarnings text={(variation.texts[b.id] || {}).text ?? b.opts.text} opts={b.opts} ticket={ticket} cols={cols} />}
                            </div>
                          </ReadOnlyFieldset>
                          {!where && canManage && canRemove(kind, b) && <ConfirmDelete text="Take it out" label={'Take out ' + t.label} confirmLabel="Yes, take it out" onConfirm={() => removeBlock(b.id)} />}
                        </div>
                      )}
                    </div>
                  )
                }} />
            </div>
            {!where && canManage && (
              <Pick className="w-full" value="" onChange={v => v && addBlock(v)} label="Add a part" data-testid="pd-add"
                options={[{ value: '', label: 'Add a part' }, ...Object.entries(BLOCK_TYPES[kind]).map(([type, t]) => ({ value: type, label: t.label }))]} />
            )}
          </Section>
        </div>

        <div className={cn('flex-1 min-w-0 flex flex-col bg-ground md:rounded-tl-2xl', pane !== 'paper' && 'max-md:hidden')} data-testid="pd-preview-panel">
          <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-2">
            <Pick value={sampleKey} onChange={setSample} label="Example order" data-testid="pd-sample" className="flex-1 min-w-[8rem] max-w-[16rem]" options={SAMPLES[kind].map(x => ({ value: x.key, label: x.label }))} />
            <Pick value={cols} onChange={v => pickCols(Number(v))} label="Paper" data-testid="pd-paper" className="flex-1 min-w-[8rem] max-w-[16rem]" options={PAPERS.map(x => ({ value: x.value, label: x.label + ' paper' }))} />
            {canManage && <Btn className="ml-auto" onClick={() => setTesting(true)} data-testid="pd-test-open"><Printer className="w-4 h-4" /> Print a test</Btn>}
          </div>
          <div className="flex-1 min-h-0 overflow-auto px-4 pt-2 pb-10 space-y-3">
            <style>{PREVIEW_CSS}</style>
            {htmls.map((h, i) => (
              <div key={i} className="own-look tk shadow-md mx-auto" style={{ width: 'calc(' + cols + 'ch + 20px)' }}
                data-testid={i === 0 ? 'pd-preview' : 'pd-preview-more'} dangerouslySetInnerHTML={{ __html: h }} />
            ))}
            {slips.length > 1 && (
              <p className="text-sm text-muted-foreground max-w-[380px] mx-auto" data-testid="pd-slips-note">
                The example order prints {slips.length} slips{slips.length > shownSlips.length ? '. The first ' + shownSlips.length + ' are shown' : ''}.
              </p>
            )}
            {kind === 'receipt' && (
              <p className="text-sm text-muted-foreground max-w-[380px] mx-auto">
                The name, address and VAT number come from <GoTo to="/pos/receipts">Receipts and payments</GoTo>
                {where ? '' : '. Pick a venue to see its own'}.
              </p>
            )}
          </div>
        </div>
      </div>
      {testing && <TestPrint designId={id} kind={kind} sample={sampleKey} dirty={dirty} venues={venues} where={where || storeVenueId} onClose={() => setTesting(false)} />}
    </div>
  )
}

function FieldPicker({ list, value, onChange }) {
  const on = value || []
  return (
    <div data-testid="pd-fields">
      <Picks label="Shows" value={on} options={list.map(f => ({ value: f.key, label: f.label, data: { 'data-k': f.key } }))}
        onToggle={key => onChange(list.map(x => x.key).filter(k => (k === key ? !on.includes(k) : on.includes(k))))} />
    </div>
  )
}

function BlockOptions({ kind, block, onChange, onDots, ticket, cols }) {
  const o = block.opts || {}
  switch (block.type) {
    case 'logo':
      return <LogoOptions block={block} onChange={onChange} onDots={onDots} cols={cols} />
    case 'qr':
      return <QrOptions block={block} onChange={onChange} ticket={ticket} cols={cols} />
    case 'station':
      return <Field group label="Size"><Segmented value={o.size} options={SIZE_OPTIONS} onChange={v => onChange({ size: v })} /></Field>
    case 'title':
      return (
        <div className="space-y-3">
          <Field label="Shows" hint={o.main === 'auto' ? null : 'An order without one prints the usual title instead.'}>
            <Pick className="w-full" value={o.main} onChange={v => onChange({ main: v })} label="Shows" data-testid="pd-title-main" options={TITLE_MAINS.map(k => ({ value: k, label: TITLE_LABELS[kind][k] }))} />
          </Field>
          <Field group label="Size"><Segmented value={o.size} options={SIZE_OPTIONS} onChange={v => onChange({ size: v })} /></Field>
          <Check label="White on black" checked={o.invert} onChange={v => onChange({ invert: v })} />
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
            <Check label="Seat numbers" checked={o.seats} onChange={v => onChange({ seats: v })} />
          </div>
        )
        : <Check label="Options and meal parts under each dish" hint="With their prices. Without them, one line per dish with its full price." checked={o.extras} onChange={v => onChange({ extras: v })} />
    case 'text':
      return (
        <div className="space-y-3">
          <Field label="Words" hint="New lines print as new lines.">
            <textarea className={cn(inputCls, 'h-auto py-2')} rows={3} maxLength={300} value={o.text} onChange={e => onChange({ text: e.target.value })} data-testid="pd-text" />
          </Field>
          <Field group label="Line up"><Segmented value={o.align} options={ALIGN_OPTIONS} onChange={v => onChange({ align: v })} /></Field>
          <Field group label="Size"><Segmented value={o.size} options={SIZE_OPTIONS} onChange={v => onChange({ size: v })} /></Field>
          <Check label="Bold" checked={o.bold} onChange={v => onChange({ bold: v })} />
        </div>
      )
    case 'rule':
      return <Field group label="Line"><Segmented value={o.char} options={[{ value: '-', label: 'Single' }, { value: '=', label: 'Double' }]} onChange={v => onChange({ char: v })} /></Field>
    case 'space':
      return <Field group label="Blank lines"><Segmented value={o.lines} options={[1, 2, 3, 4, 5].map(n => ({ value: n, label: String(n) }))} onChange={v => onChange({ lines: v })} /></Field>
    case 'venue':
      return (
        <div className="space-y-1">
          <Check label="Name" checked={o.name} onChange={v => onChange({ name: v })} />
          <Check label="Address" checked={o.address} onChange={v => onChange({ address: v })} />
          <Check label="VAT number" checked={o.vat} onChange={v => onChange({ vat: v })} />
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
          <Check label="Subtotal" checked={o.subtotal} onChange={v => onChange({ subtotal: v })} />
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
        It is set for every venue.{canRemove(kind, block) ? ' Untick it to leave it out at ' + venueName + '.' : ''}
      </p>
    )
  }
  const own = keys.some(k => typeof words[k] === 'string')
  const shownText = k => (typeof words[k] === 'string' ? words[k] : block.opts[k] || '')
  const qr = block.type === 'qr'
  return (
    <div className="space-y-3">
      {keys.map(k => (
        <Field key={k} label={textLabel(block.type, k) + ' at ' + venueName} hint={'At every other venue: ' + (block.opts[k] || 'nothing')}>
          <textarea ref={qr ? box : undefined} className={cn(inputCls, 'h-auto py-2', qr && 'font-mono text-xs')} rows={qr ? 3 : 2} maxLength={300} value={shownText(k)}
            onChange={e => onText(k, e.target.value)} data-testid={'pd-venue-' + k} />
        </Field>
      ))}
      {/* The same values to tap in as for every venue: a venue's own words are typed here. */}
      {qr && <QrValueButtons box={box} text={shownText('text')} onText={v => onText('text', v)} />}
      {own && <Btn onClick={onReset} data-testid="pd-venue-reset">Use the words for every venue</Btn>}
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
    <Field group label="Put in something from the receipt" hint="It goes where the cursor is.">
      <div className="flex flex-wrap gap-1.5" data-testid="pd-qr-values">
        {QR_VALUES.map(v => (
          <Btn key={v.key} onMouseDown={e => e.preventDefault()} onClick={() => put(v.key)} data-k={v.key} title={'Puts in {' + v.key + '}'}>{v.label}</Btn>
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
function LogoOptions({ block, onChange, onDots, cols }) {
  const api = useApi()
  const o = block.opts || {}
  const [state, setState] = useState({ busy: false, error: null })
  const mm = dots => Math.round(dots / DOTS_PER_MM * 10) / 10
  const printed = o.bitmap ? opBitmap({ t: 'image', bitmap: o.bitmap, align: o.align, dither: o.dither !== false }, cols) : null
  const smaller = printed && printed.bitmap.w < o.bitmap.w
  const sizeLine = !printed ? null
    : 'It prints ' + mm(printed.bitmap.w) + ' x ' + mm(printed.bitmap.h) + ' mm on this paper'
      + (smaller ? ', made smaller to fit the lines. It prints ' + mm(o.bitmap.w) + ' mm wide on a printer set to ' + Math.ceil(o.bitmap.w / 12) + ' letters a line or more.' : '.')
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
      onDots(opts.media_url, out.bitmap)
      setState({ busy: false, error: null })
    } catch (e) {
      if (n !== asked.current) return
      onDots(opts.media_url, null)
      setState({ busy: false, error: errorText(e) })
    }
  }
  return (
    <div className="space-y-3" data-testid="pd-logo">
      <Field group label="Picture" hint="Pick one, or drop one on the box. It prints in black and white, so a dark logo on a light background is best.">
        <div className="flex items-center gap-3">
          <PicturePick url={o.media_url} onChange={url => make({ media_url: url || null })} scope="print-designs" size="wide" contain label="logo" testId="pd-logo-pick" />
          <span className="text-sm text-muted-foreground" data-testid="pd-logo-state">
            {state.busy
              ? <span className="inline-flex items-center gap-1"><Loader2 className="w-4 h-4 animate-spin" /> Making the logo</span>
              : sizeLine || (o.media_url ? 'Not made yet' : 'No picture yet')}
          </span>
        </div>
      </Field>
      {state.error && <Note tone="late" testid="pd-logo-error"><span role="alert">{state.error}</span></Note>}
      <Field group label="Width"
        hint="It is never wider than the receipt's lines: 63 mm on 80 mm paper as a rule, 48 mm on 58 mm paper. A tall picture is kept under 50 mm high.">
        <Segmented value={o.width_mm} options={mmOptions(LOGO_WIDTHS)} onChange={v => make({ width_mm: v })} className="flex-wrap" testid="pd-logo-width" />
      </Field>
      <Field group label="Line up"><Segmented value={o.align} options={ALIGN_OPTIONS} onChange={v => onChange({ align: v })} /></Field>
      <Check label="Shading as dots" hint="For photos and soft edges. A plain logo is sharper without." checked={o.dither !== false}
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
      <Field label="Words or link" hint="A link starting https://, or any words. What is in { } is filled in from each receipt.">
        <textarea ref={box} className={cn(inputCls, 'h-auto py-2 font-mono text-xs')} rows={3} maxLength={300} value={o.text || ''}
          placeholder="https://yoursite.com/visit?loc={venue_name}&r={check_no}" onChange={e => onChange({ text: e.target.value })} data-testid="pd-qr-text" />
      </Field>
      <QrValueButtons box={box} text={o.text || ''} onText={text => onChange({ text })} />
      <QrWarnings text={o.text} opts={o} ticket={ticket} cols={cols} />
      <Field group label="Size" hint="A bigger code is easier to read.">
        <Segmented value={o.width_mm} options={mmOptions(QR_WIDTHS)} onChange={v => onChange({ width_mm: v })} className="flex-wrap" testid="pd-qr-width" />
      </Field>
      <Field group label="Line up"><Segmented value={o.align} options={ALIGN_OPTIONS} onChange={v => onChange({ align: v })} /></Field>
      <Field group label="How well it copes with a smudge" hint={QR_LEVELS.find(l => l.key === (o.ecc || 'M'))?.hint}>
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
  if (d && !d.fits) notes.push({ key: 'long', warn: true, text: 'Too long for a QR code, so it won\'t print. Shorten the words.' })
  if (d?.fits && d.dense) {
    notes.push({ key: 'dense', warn: true, text: 'A lot to fit in: ' + d.chars + ' letters make a code ' + d.size + ' squares across. Some phones won\'t read it. Shorten the words, or make it bigger.' })
  }
  if (d?.fits && d.small) notes.push({ key: 'small', warn: true, text: 'Each square is only ' + (d.module / 8).toFixed(2) + ' mm at this size, too small for some phones. Make it bigger, or shorten the words.' })
  if (filled.unknown.length) {
    const named = filled.unknown.map(k => '{' + k + '}' + (qrKeyLike(k) ? ' (did you mean {' + qrKeyLike(k) + '}?)' : ''))
    notes.push({ key: 'unknown', warn: true, text: named.join(', ') + (filled.unknown.length > 1 ? ' aren\'t things' : ' isn\'t something') + ' a receipt has, so it prints as typed. Tap a button above to put one in.' })
  }
  // The company has no website address: {site} prints empty on every receipt (and the preview shows it so).
  if (filled.used.includes('site') && !values.site) {
    notes.push({ key: 'site', warn: true, text: 'You have no website address yet, so {site} prints empty on every receipt' + (filled.text.startsWith('/') ? ' and this code isn\'t a link a phone can open' : '') + '. Set one on your website\'s Setup page, or type the address here.' })
  }
  if (filled.used.includes('receipt_link')) notes.push({ key: 'link', warn: false, text: 'Only kiosk orders have a page of their own, so other receipts leave this code off.' })
  if (guessable) notes.push({ key: 'guess', warn: false, text: 'Anyone can guess the next check or order number, so don\'t let the link show a receipt or anything private.' })
  return (
    <div className="space-y-2" data-testid="pd-qr-notes">
      {d?.fits && (
        <p className="text-sm text-muted-foreground" data-testid="pd-qr-size">
          With the example order it is {d.chars} letters, {d.width_mm} mm wide{/^https?:\/\//i.test(filled.text) ? ', and opens a link' : ''}.
        </p>
      )}
      {notes.map(n => (
        <Note key={n.key} tone={n.warn ? 'due' : 'info'} testid={'pd-qr-' + n.key}><span role={n.warn ? 'alert' : undefined}>{n.text}</span></Note>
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
function TestPrint({ designId, kind, sample, dirty, venues, where, onClose }) {
  const api = useApi()
  const [venueId, setVenueId] = useState(where || '')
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
    <Modal title="Print a test" onClose={onClose} dirty={false} testid="pd-test-print"
      footer={<>
        <Btn kind="main" onClick={() => send.mutate()} disabled={!picked || dirty} busy={send.isPending} data-testid="pd-test-send">Print a test</Btn>
        <Btn onClick={onClose}>{send.data ? 'Done' : 'Cancel'}</Btn>
        {send.error && <div className="basis-full"><ErrorNote error={send.error} /></div>}
      </>}>
      <p className="text-sm">It prints the design as saved, with the example order on screen.{kind === 'receipt' ? ' Some printers take a few seconds over a logo or a QR code.' : ''}</p>
      {dirty && <Note>Save your changes first, or the test won&apos;t have them.</Note>}
      {venues.length > 1 && (
        <Field label="At"><Pick className="w-full" value={here} onChange={v => { setVenueId(v); setPrinterId(''); send.reset() }} label="Venue to print at" data-testid="pd-test-venue" options={venues.map(v => ({ value: v.id, label: v.name }))} /></Field>
      )}
      {printers.length ? (
        <Field label="On"><Pick className="w-full" value={picked?.id || ''} onChange={v => { setPrinterId(v); send.reset() }} label="Printer" data-testid="pd-test-printer"
          options={printers.map(x => ({ value: x.id, label: x.name + (x.impact ? ' (no pictures on it)' : '') }))} /></Field>
      ) : setup && <p className="text-sm" data-testid="pd-test-none">{active.length ? 'No printer here can print a test now.' : 'There are no printers here yet. Add one on Printers.'}</p>}
      {leftOut.length > 0 && (
        <ul className="text-sm text-muted-foreground list-disc ml-5 space-y-1" data-testid="pd-test-left-out">
          {leftOut.map(x => <li key={x.id}>{problem(x)}.</li>)}
        </ul>
      )}
      {send.data && (
        <Note tone="done" testid="pd-test-sent"><span role="status">
          Sent to {send.data.printer?.name}. {send.data.printer?.connection === 'hub' ? 'The venue hub prints it' : 'The device it is plugged into prints it'} in a few seconds
          {send.data.printer?.impact ? ', without the logo and QR code' : ''}.
        </span></Note>
      )}
    </Modal>
  )
}

export default inRole('pos_setup', 'Receipt & ticket designer', PrintDesigner)
