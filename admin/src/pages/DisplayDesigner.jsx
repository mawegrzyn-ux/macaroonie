// src/pages/DisplayDesigner.jsx
//
// A customer display's design (/pos/display-designs/:id; docs/CUSTOMER_DISPLAY.md 2;
// the rules are shared/customerDisplay.js): its size and shape, and its four pages
// (Welcome, Order, Paying, Thank you), each a grid of cells holding zones. Laid out and
// worked as the till layout designer is: one row on top (undo, redo, save), the picture
// with its pages as tabs, the settings beside it. A zone is dragged to move it and by
// its corner to resize it (components/layout/gridDrag.js, the same as till layouts), or
// placed with the steps in its panel. The picture is what the display draws
// (components/pos/DisplayStage.jsx). Explicit Save; zones on top of each other can't be saved.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, ChevronRight, Hand, Info, Loader2, Minus, Plus, RotateCw, Trash2 } from 'lucide-react'
import {
  ALIGNS, VALIGNS, BORDER_STYLES,
} from '@shared/pos/tillLayout.js'
import {
  AMOUNTS, ANSWERS, DISPLAY_PAGES, DISPLAY_SIZES, DISPLAY_ZONES, EMAIL_FOR, GRID_COLS, GRID_ROWS, MAX_DISPLAY_ZONES, MAX_PICTURES, MAX_QUESTIONS,
  PICTURE_FITS, PROPORTIONS, SIDE, TEXT_SIZE, displayProblems, displayWarnings, displayZone, normaliseDisplay, placeDisplayZone, proportionOf, regrid,
  sampleView, sizeFor, zoneFitsPage,
} from '@shared/customerDisplay.js'
import { SCREEN_FONT_OPTIONS } from '@shared/screenLayout.js'
import { DISPLAY_INK, displayFromKit } from '@shared/themeKit.js'
import { canRedo, canUndo, change, redo, startHistory, undo } from '@shared/editHistory.js'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { Btn, Check, ErrorNote, Field, IconBtn, Modal, Note, NumberBox, PageHeader, Pick, Section, Segmented, Tabs, inputCls } from '@/components/kit'
import { ColourPick, Fold, usePosVenue } from '@/components/pos/shared'
import { DisplayStage, stageScale } from '@/components/pos/DisplayStage'
import { KitSwatches, useBrandKit } from '@/components/themes/ThemeMaker'
import { FontPicker } from '@/components/website-builder/FontPicker'
import { PicturePick } from '@/components/media/PicturePick'
import { DesignerBar, othersSaved } from '@/components/layout/designer'
import { useGridDrag } from '@/components/layout/gridDrag'
import { useUnsavedWork } from '@/components/layout/leaveGuard'

/** The colours offered: the brand's first. */
const SWATCHES = ['#ffffff', '#f1f5f9', '#fef3c7', '#dcfce7', '#e0f2fe', '#1f2a44', '#0f172a', '#7f1d1d']
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const freshOf = d => ({ name: d.name, design: normaliseDisplay(d.design) })
const asOptions = l => l.map(o => ({ value: o.key, label: o.label }))
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const freshId = (taken, base) => { if (!taken.includes(base)) return base; let n = 2; while (taken.includes(base + n)) n++; return base + n }

function useSwatches() {
  const c = useBrandKit()?.colors
  return c ? [...new Set([c.primary, c.accent, c.background, c.surface, c.text, ...SWATCHES])].slice(0, 11) : SWATCHES
}

function useBox(ref) {
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    if (!ref.current) return undefined
    const read = () => setBox({ w: Math.floor(ref.current?.clientWidth || 0), h: Math.max(300, window.innerHeight - 280) })
    const ro = new ResizeObserver(read)
    ro.observe(ref.current)
    window.addEventListener('resize', read)
    return () => { ro.disconnect(); window.removeEventListener('resize', read) }
  }, [ref])
  return box
}

function Stepper({ label, value, min, max, step = 1, onChange, testid }) {
  return (
    <Field group label={label}>
      <div className="flex items-center gap-1" data-testid={testid}>
        <Btn className="w-12 px-0" disabled={value <= min} onClick={() => onChange(clamp(value - step, min, max))} aria-label={label + ': less'}><Minus className="w-4 h-4" /></Btn>
        <span className="w-11 text-center text-base font-semibold tabular-nums" data-value={value}>{value}</span>
        <Btn className="w-12 px-0" disabled={value >= max} onClick={() => onChange(clamp(value + step, min, max))} aria-label={label + ': more'}><Plus className="w-4 h-4" /></Btn>
      </div>
    </Field>
  )
}

function Canvas({ design, page, selId, onSelect, onMove, canEdit, venue, bad }) {
  const ref = useRef(null)
  const box = useBox(ref)
  const scale = stageScale(design, box.w, box.h)
  const cellW = design.width * scale / design.cols
  const cellH = design.height * scale / design.rows
  const drag = useGridDrag({ cols: design.cols, rows: design.rows, cellW, cellH, canEdit, onSelect, onMove })
  const zones = design.pages[page].zones
  return (
    <div ref={ref} className="w-full flex justify-center" data-testid="dd-canvas-wrap">
      {scale > 0 && (
        <div style={{ touchAction: 'none' }} className="select-none" onPointerDown={() => onSelect(null)} data-testid="dd-canvas" data-page={page}>
          <DisplayStage design={design} page={page} view={sampleView(page)} venue={venue} maxWidth={box.w} maxHeight={box.h} at={drag.at}>
            <div className="absolute inset-0 grid pointer-events-none" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${design.cols}, 1fr)`, gridTemplateRows: `repeat(${design.rows}, 1fr)` }}>
              {Array.from({ length: design.cols * design.rows }).map((_, i) => <div key={i} className="border-r border-b border-dashed border-slate-400/40" />)}
            </div>
            {[...zones].sort((a, b) => (a.id === selId) - (b.id === selId)).map(z0 => {
              const z = drag.at(z0)
              const on = z.id === selId
              return (
                <div key={z.id} onPointerDown={e => drag.start(e, z0, 'move')} onPointerMove={drag.move} onPointerUp={drag.end} onPointerCancel={drag.end}
                  data-testid="dd-zone" data-zone-id={z.id} data-type={z.type} data-selected={on ? '1' : '0'} data-x={z.x} data-y={z.y} data-w={z.w} data-h={z.h}
                  className={cn('absolute rounded', canEdit ? 'cursor-move' : 'cursor-pointer', on ? 'ring-4 ring-primary z-10' : 'ring-1 ring-slate-500/40', bad.has(z.id) && 'ring-4 ring-red-500')}
                  style={{ left: z.x * cellW + 2, top: z.y * cellH + 2, width: z.w * cellW - 4, height: z.h * cellH - 4 }}>
                  <span className="absolute left-1 top-1 rounded bg-white/90 text-slate-700 px-1.5 py-0.5 text-[13px] leading-tight font-semibold flex items-center gap-1 max-w-[95%]">
                    {displayZone(z.type).touch && <Hand className="w-3 h-3 shrink-0" />}<span className="truncate">{displayZone(z.type).label}</span>
                  </span>
                  {on && canEdit && (
                    <span onPointerDown={e => drag.start(e, z0, 'size')} onPointerMove={drag.move} onPointerUp={drag.end} onPointerCancel={drag.end}
                      data-testid="dd-resize" aria-label="Make it bigger or smaller" className="absolute right-0 bottom-0 w-12 h-12 flex items-end justify-end cursor-nwse-resize touch-none">
                      <span className="w-5 h-5 m-1 rounded-sm bg-primary border-2 border-white shadow" />
                    </span>
                  )}
                </div>
              )
            })}
          </DisplayStage>
        </div>
      )}
    </div>
  )
}

function Notes({ problems, warnings = [], onPick }) {
  if (!problems.length && !warnings.length) return null
  const row = 'w-full text-left rounded-lg border px-3 py-2 min-h-[48px] text-sm flex items-start gap-2 touch-manipulation'
  return (
    <div className="space-y-2" data-testid="dd-notes">
      {/* kit-ok: the whole note is one tap target that opens what it is about */}
      {problems.map((p, i) => <button key={'p' + i} type="button" onClick={() => onPick(p)} data-testid="dd-problem" className={cn(row, 'border-red-200 bg-red-50 text-red-800')}><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {p.message}</button>)}
      {/* kit-ok: as above */}
      {warnings.map((p, i) => <button key={'w' + i} type="button" onClick={() => onPick(p)} data-testid="dd-warning" className={cn(row, 'border-amber-200 bg-amber-50 text-amber-900')}><Info className="w-4 h-4 shrink-0 mt-0.5" /> {p.message}</button>)}
    </div>
  )
}

/** One zone's settings. */
function ZonePanel({ zone, page, design, onBack, onChange, onRemove }) {
  const swatches = useSwatches()
  const kind = displayZone(zone.type)
  const pictures = zone.pictures || []
  return (
    <div className="space-y-4" data-testid="dd-zone-panel" data-type={zone.type}>
      <Btn onClick={onBack} data-testid="dd-zone-back"><ArrowLeft className="w-4 h-4" /> All of this page</Btn>
      <Section title={kind.label} hint={kind.hint}>
        {zone.type === 'text' && (
          <Field label="Words" hint="{venue} becomes the venue's name, {order_no} the order's number.">
            <textarea className={cn(inputCls, 'h-28 py-2')} value={zone.text} maxLength={400} onChange={e => onChange({ text: e.target.value }, 'text')} data-testid="dd-text" />
          </Field>
        )}
        {zone.type === 'order' && <Check label="Show prices" checked={zone.prices} onChange={v => onChange({ prices: v })} testid="dd-prices" />}
        {zone.type === 'amount' && (
          <Field label="Which amount" hint="By the page: the total on Order, what is left on Paying, the change on Thank you.">
            <Pick value={zone.amount} onChange={v => onChange({ amount: v })} className="w-full" options={asOptions(AMOUNTS)} />
          </Field>
        )}
        {zone.type === 'pictures' && (
          <>
            <Field group label="Pictures" hint={'From Media, up to ' + MAX_PICTURES + '. Several take turns.'}>
              <div className="flex flex-wrap gap-3">
                {pictures.map((url, i) => <PicturePick key={i} url={url} onChange={v => onChange({ pictures: v ? pictures.map((p, j) => (j === i ? v : p)) : pictures.filter((_, j) => j !== i) })} testId="dd-picture" />)}
                {pictures.length < MAX_PICTURES && <PicturePick key={'add' + pictures.length} url={null} onChange={v => v && onChange({ pictures: [...pictures, v] })} testId="dd-picture-add" />}
              </div>
            </Field>
            <Field group label="In the zone"><Segmented value={zone.fit} options={asOptions(PICTURE_FITS)} onChange={v => onChange({ fit: v })} /></Field>
            {pictures.length > 1 && <Stepper label="Seconds each" value={zone.secs} min={3} max={120} onChange={v => onChange({ secs: v }, 'secs')} />}
          </>
        )}
        {zone.type === 'qr' && (
          <>
            <Field label="Web address" hint="Where the code takes a guest."><input type="url" className={inputCls} value={zone.url} onChange={e => onChange({ url: e.target.value }, 'url')} placeholder="https://" /></Field>
            <Field label="Words under it"><input className={inputCls} value={zone.text} maxLength={80} onChange={e => onChange({ text: e.target.value }, 'text')} /></Field>
          </>
        )}
        {zone.type === 'email' && (
          <>
            {page === 'welcome' ? <p className="text-sm">On the Welcome page it is for the newsletter: there is no order to send a receipt for.</p>
              : <Field group label="What it is for"><Segmented value={zone.for} options={asOptions(EMAIL_FOR)} onChange={v => onChange({ for: v })} testid="dd-email-for" /></Field>}
            <Field label="Words over it"><input className={inputCls} value={zone.title} maxLength={120} placeholder={zone.for === 'receipt' ? 'Your receipt by email?' : 'News and offers by email?'} onChange={e => onChange({ title: e.target.value }, 'title')} /></Field>
            {zone.for === 'receipt' && <Check label="Also offer the newsletter" hint="A box the guest has to tick." checked={zone.news} onChange={v => onChange({ news: v })} testid="dd-email-news" />}
            <p className="text-sm text-muted-foreground">
              {zone.for === 'receipt' ? 'The address is used to send the receipt, then forgotten.' : 'A guest who signs up goes on the Customers list. They have to tick a box with your newsletter words (Business details) first.'}
            </p>
          </>
        )}
        {zone.type === 'question' && (design.questions.length
          ? <Field label="Question"><Pick value={zone.question_id || ''} onChange={v => onChange({ question_id: v || null })} className="w-full" data-testid="dd-question-pick"
              options={[{ value: '', label: 'Pick a question' }, ...design.questions.map(q => ({ value: q.id, label: q.text || 'No words yet' }))]} /></Field>
          : <p className="text-sm">Write a question first: go back, and open Questions and the signature.</p>)}
        {kind.font && <Stepper label="Text size" value={zone.font} min={TEXT_SIZE.min} max={TEXT_SIZE.max} step={zone.font >= 60 ? 6 : 2} onChange={v => onChange({ font: v }, 'font')} testid="dd-font" />}
        {zone.align && (
          <div className="flex flex-wrap gap-4">
            <Field group label="Across"><Segmented value={zone.align} options={asOptions(ALIGNS)} onChange={v => onChange({ align: v })} /></Field>
            <Field group label="Up and down"><Segmented value={zone.valign} options={asOptions(VALIGNS)} onChange={v => onChange({ valign: v })} /></Field>
          </div>
        )}
        {kind.font && <Check label="Bold" checked={zone.bold} onChange={v => onChange({ bold: v })} />}
      </Section>
      <Fold id="dd-look" title="Colours and border">
        <Field group label="Background"><ColourPick custom swatches={swatches} value={zone.background} onChange={v => onChange({ background: v }, 'background')} testid="dd-zone-background" /></Field>
        {kind.font && <Field group label="Words"><ColourPick custom swatches={swatches} value={zone.colour} onChange={v => onChange({ colour: v }, 'colour')} /></Field>}
        <Field group label="Border"><Segmented value={zone.border.style} options={asOptions(BORDER_STYLES)} onChange={v => onChange({ border: { ...zone.border, style: v } })} /></Field>
      </Fold>
      <Fold id="dd-place" title="Place and size" says={zone.w + ' by ' + zone.h + ' squares'}>
        <div className="grid grid-cols-2 gap-3">
          <Stepper label="From the left" value={zone.x} min={0} max={design.cols - zone.w} onChange={v => onChange({ x: v }, 'x')} testid="dd-x" />
          <Stepper label="From the top" value={zone.y} min={0} max={design.rows - zone.h} onChange={v => onChange({ y: v }, 'y')} testid="dd-y" />
          <Stepper label="Wide" value={zone.w} min={1} max={design.cols - zone.x} onChange={v => onChange({ w: v }, 'w')} testid="dd-w" />
          <Stepper label="High" value={zone.h} min={1} max={design.rows - zone.y} onChange={v => onChange({ h: v }, 'h')} testid="dd-h" />
        </div>
      </Fold>
      <Btn onClick={onRemove} data-testid="dd-remove"><Trash2 className="w-4 h-4" /> Take it off this page</Btn>
    </div>
  )
}

function SizeSection({ design, setDesign, venueScreens }) {
  const key = DISPLAY_SIZES.find(s => (s.width === design.width && s.height === design.height) || (s.width === design.height && s.height === design.width))?.key || ''
  const size = patch => setDesign(d => ({ ...d, ...patch }))
  const upright = design.height > design.width
  const pickSize = k => {
    const s = DISPLAY_SIZES.find(x => x.key === k)
    if (s) size(upright ? { width: s.height, height: s.width } : { width: s.width, height: s.height })
  }
  return (
    <Section title="Size and shape">
      <Field label="Screen"><Pick value={key} onChange={pickSize} className="w-full" data-testid="dd-size" options={[{ value: '', label: 'My own size' }, ...DISPLAY_SIZES.map(s => ({ value: s.key, label: s.label }))]} /></Field>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Width, pixels"><NumberBox value={design.width} min={SIDE.min} max={SIDE.max} onChange={v => v && size({ width: v })} ariaLabel="Width in pixels" className="w-24" /></Field>
        <Field label="Height, pixels"><NumberBox value={design.height} min={SIDE.min} max={SIDE.max} onChange={v => v && size({ height: v })} ariaLabel="Height in pixels" className="w-24" /></Field>
        <Btn onClick={() => size({ width: design.height, height: design.width })} data-testid="dd-turn"><RotateCw className="w-4 h-4" /> Turn it</Btn>
      </div>
      <Field group label="Proportion" hint="Keeps the longer side.">
        <Segmented value={proportionOf(design) || ''} options={PROPORTIONS.map(p => ({ value: p.key, label: p.key }))} onChange={k => size(sizeFor(k, design))} testid="dd-proportion" />
      </Field>
      {venueScreens.map(s => (
        <Btn key={s.name + s.width} onClick={() => size({ width: s.width, height: s.height })}>As {s.name}: {s.width} x {s.height}</Btn>
      ))}
      <p className="text-sm text-muted-foreground">On a screen of another size it is made bigger or smaller to fit whole, never stretched.</p>
    </Section>
  )
}

function Questions({ design, setDesign }) {
  const { questions } = design
  const set = (i, patch, merge) => setDesign(d => ({ ...d, questions: d.questions.map((q, j) => (j === i ? { ...q, ...patch } : q)) }), merge)
  return (
    <Fold id="dd-questions" title="Questions and the signature" testid="dd-questions" says={questions.length ? questions.length + (questions.length === 1 ? ' question' : ' questions') : 'What staff can ask from the till'}>
      <p className="text-sm text-muted-foreground">Staff ask these from the till with More, Ask the customer. A question can also stand on a page as a zone.</p>
      {questions.map((q, i) => (
        <div key={q.id} className="rounded-lg border p-3 space-y-3" data-testid="dd-question">
          <Field label={'Question ' + (i + 1)}><input className={inputCls} value={q.text} maxLength={200} placeholder="Would you like a bag?" onChange={e => set(i, { text: e.target.value }, 'q' + i)} /></Field>
          <Field group label="Answers">
            <div className="space-y-2">
              {q.answers.map((a, k) => (
                <div key={k} className="flex gap-2">
                  <input className={inputCls} value={a} maxLength={40} aria-label={'Answer ' + (k + 1)} onChange={e => set(i, { answers: q.answers.map((x, j) => (j === k ? e.target.value : x)) }, 'q' + i + 'a' + k)} />
                  {q.answers.length > ANSWERS.min && <IconBtn icon={Trash2} label={'Take off answer ' + (k + 1)} onClick={() => set(i, { answers: q.answers.filter((_, j) => j !== k) })} />}
                </div>
              ))}
              {q.answers.length < ANSWERS.max && <Btn onClick={() => set(i, { answers: [...q.answers, ''] })}><Plus className="w-4 h-4" /> Another answer</Btn>}
            </div>
          </Field>
          <Btn onClick={() => setDesign(d => ({ ...d, questions: d.questions.filter((_, j) => j !== i) }))}><Trash2 className="w-4 h-4" /> Take off this question</Btn>
        </div>
      ))}
      {questions.length < MAX_QUESTIONS && (
        <Btn onClick={() => setDesign(d => ({ ...d, questions: [...d.questions, { id: freshId(d.questions.map(q => q.id), 'q1'), text: '', answers: ['Yes', 'No'] }] }))} data-testid="dd-question-add"><Plus className="w-4 h-4" /> Add a question</Btn>
      )}
      <Field label="Words over the signature box" hint="For example, what they sign for.">
        <input className={inputCls} value={design.signature_text} maxLength={200} placeholder="Please sign here" onChange={e => { const v = e.target.value; setDesign(d => ({ ...d, signature_text: v }), 'signature') }} />
      </Field>
    </Fold>
  )
}

function DisplayDesigner() {
  const { id } = useParams()
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const perm = usePermission('pos_setup')
  const { canManage } = perm
  const kit = useBrandKit()
  const swatches = useSwatches()
  const { venues, venueId } = usePosVenue({ keepsWork: true })
  const venue = { name: venues.find(v => v.id === venueId)?.name || 'Your venue', timezone: 'Europe/London' }
  const { data: saved, error, isLoading } = useQuery({ queryKey: ['display-design', id], queryFn: () => api.get('/customer-displays/designs/' + id) })
  const { data: setup } = useQuery({ queryKey: ['pos-setup', venueId], queryFn: () => api.get(`/pos/venues/${venueId}/setup`), enabled: !!venueId })
  const [hist, setHist] = useState(null)
  const draft = hist?.present || null
  const [page, setPage] = useState('order')
  const [selId, setSelId] = useState(null)
  const [adding, setAdding] = useState(false)
  const setDesign = useCallback((fn, merge = null) => setHist(h => (h ? change(h, { ...h.present, design: normaliseDisplay(fn(h.present.design)) }, { merge }) : h)), [])

  // What the server has; a fresh copy never replaces work not saved.
  const [base, setBase] = useState(null)
  const [others, setOthers] = useState(false)
  const held = useRef(null)
  held.current = { draft, base }
  useEffect(() => {
    if (!saved) return
    const fresh = freshOf(saved)
    const { draft: d, base: b } = held.current
    if (b && same(b, fresh)) return
    const mine = b && d && !same(d, b) && !same(d, fresh)
    setBase(fresh)
    setOthers(!!mine)
    if (!mine) setHist(startHistory(fresh))
  }, [saved])

  const save = useMutation({
    mutationFn: sent => api.put('/customer-displays/designs/' + id, { name: sent.name.trim() || base.name, design: sent.design }),
    onSuccess: out => {
      setBase(freshOf(out))
      setOthers(false)
      qc.setQueryData(['display-design', id], out)
      qc.invalidateQueries({ queryKey: ['display-designs'] })
    },
  })
  const dirty = !!draft && !!base && !same({ ...draft, name: draft.name.trim() || base.name }, base)
  useUnsavedWork(canManage && dirty)

  if (isLoading || !draft || !base) {
    return (
      <div className="flex flex-col h-full">
        <PageHeader title="Customer display design"><Btn onClick={() => navigate('/pos/display-designs')}><ArrowLeft className="w-4 h-4" /> Customer display designer</Btn></PageHeader>
        <div className="px-4 sm:px-6"><ErrorNote error={error} />{!error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}</div>
      </div>
    )
  }

  const { design } = draft
  const zones = design.pages[page].zones
  const sel = zones.find(z => z.id === selId) || null
  const problems = displayProblems(design)
  const warnings = displayWarnings(design)
  const setZones = (fn, merge) => setDesign(d => ({ ...d, pages: { ...d.pages, [page]: { zones: fn(d.pages[page].zones) } } }), merge)
  const patchZone = (zid, patch, merge) => setZones(list => list.map(z => (z.id === zid ? { ...z, ...patch } : z)), merge && page + zid + merge)
  const add = type => {
    const at = placeDisplayZone(design, page, type)
    const zid = freshId(zones.map(z => z.id), type)
    // A page with no room: over the top left, in red until it is moved.
    setZones(list => [...list, { id: zid, type, ...(at || { x: 0, y: 0, w: Math.ceil(design.cols / 3), h: Math.ceil(design.rows / 4) }), ...(type === 'question' ? { question_id: design.questions[0]?.id } : {}) }])
    setSelId(zid)
    setAdding(false)
  }
  const go = p => { if (p.page) setPage(p.page); setSelId(p.zones[0] || null) }
  const discard = () => { setHist(startHistory(base)); setOthers(false); save.reset() }
  const about = DISPLAY_PAGES.find(p => p.key === page)
  const screens = (setup?.devices || []).filter(d => d.kind === 'display' && !d.revoked_at && d.info?.width && !(d.info.width === design.width && d.info.height === design.height))
    .map(d => ({ name: d.name, width: clamp(d.info.width, SIDE.min, SIDE.max), height: clamp(d.info.height, SIDE.min, SIDE.max) })).slice(0, 3)

  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="display-designer" data-dirty={dirty ? '1' : '0'}>
      <DesignerBar name={draft.name.trim() || base.name} back="Back to the designs" onBack={() => navigate('/pos/display-designs')} perm={perm} dirty={dirty}
        save={save} saveOff={problems.length > 0} saveTestid="dd-save" onSave={() => save.mutate(draft)} onDiscard={discard} discardTestid="dd-discard"
        history={{ undo: () => setHist(undo), redo: () => setHist(redo), canUndo: canManage && canUndo(hist), canRedo: canManage && canRedo(hist) }}>
        {canManage && (problems.length > 0 && dirty ? <span className="text-sm text-red-700">Put what is in red right to save</span>
          : save.isSuccess && !dirty && <span className="text-sm text-muted-foreground" role="status">The displays change straight away</span>)}
      </DesignerBar>
      {others && dirty && <div className="px-4 sm:px-6 pb-2 shrink-0"><Note testid="dd-others">{othersSaved('this design')}</Note></div>}
      <div className="flex-1 min-h-0 overflow-y-auto min-[1000px]:overflow-hidden min-[1000px]:flex">
        <div className="flex-1 min-w-0 min-[1000px]:overflow-y-auto px-4 sm:pl-6 pt-3 pb-6 space-y-3" style={{ scrollbarGutter: 'stable' }}>
          <Tabs value={page} tabs={DISPLAY_PAGES.map(p => ({ key: p.key, label: p.label }))} onChange={k => { setPage(k); setSelId(null) }} label="Pages of the display" testid="dd-pages" />
          <p className="text-sm text-muted-foreground">{about.hint}</p>
          <Canvas design={design} page={page} selId={selId} onSelect={setSelId} canEdit={canManage} venue={venue} onMove={patchZone} bad={new Set(problems.filter(p => p.page === page).flatMap(p => p.zones))} />
          <p className="text-sm text-muted-foreground">
            {canManage ? 'Tap something to change it, drag it to move it, and drag its corner to make it bigger.' : 'Tap something to see how it is set.'} The order is an example.
          </p>
        </div>
        <div className="shrink-0 min-w-0 min-[1000px]:w-[340px] min-[1200px]:w-[400px] min-[1000px]:overflow-y-auto px-4 min-[1000px]:pl-2 sm:pr-6 pt-3 pb-10 space-y-4" data-testid="dd-panel">
          <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
            {sel ? (
              <ZonePanel key={page + sel.id} zone={sel} page={page} design={design} onBack={() => setSelId(null)} onChange={(patch, merge) => patchZone(sel.id, patch, merge)}
                onRemove={() => { setZones(list => list.filter(z => z.id !== sel.id)); setSelId(null) }} />
            ) : (
              <>
                <Notes problems={problems} warnings={warnings} onPick={go} />
                <Section title={'What is on ' + about.label}>
                  <div className="space-y-2" data-testid="dd-zones">
                    {!zones.length && <p className="text-sm text-muted-foreground">Nothing yet.</p>}
                    {zones.map(z => (
                      // kit-ok: the whole row is one tap target
                      <button key={z.id} type="button" onClick={() => setSelId(z.id)} className="w-full min-h-[48px] flex items-center gap-3 px-3 py-1.5 rounded-lg border bg-background hover:bg-accent text-left touch-manipulation">
                        <span className="text-sm font-medium flex-1 min-w-0 truncate">{displayZone(z.type).label}{z.type === 'text' && z.text ? ': ' + z.text.split('\n')[0] : ''}</span>
                        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                      </button>
                    ))}
                  </div>
                  {canManage && zones.length < MAX_DISPLAY_ZONES && <Btn onClick={() => setAdding(true)} data-testid="dd-add"><Plus className="w-4 h-4" /> Add something</Btn>}
                </Section>
                <SizeSection design={design} setDesign={setDesign} venueScreens={screens} />
                <Section title="This design">
                  <Field label="Name"><input className={inputCls} value={draft.name} maxLength={60} data-testid="dd-name" onChange={e => { const name = e.target.value; setHist(h => change(h, { ...h.present, name }, { merge: 'name' })) }} /></Field>
                  {kit && canManage && (
                    <Field group label="Brand" hint="Your colours and fonts from Brand &amp; theme. Check it, then save.">
                      <Btn onClick={() => setDesign(d => displayFromKit(kit, d))} data-testid="dd-brand"><KitSwatches kit={kit} className="shrink-0" /> Use the brand</Btn>
                    </Field>
                  )}
                  <Field group label="Behind everything"><ColourPick custom swatches={swatches} noneLabel="White" value={design.background === '#ffffff' ? null : design.background} onChange={v => setDesign(d => ({ ...d, background: v || '#ffffff' }), 'background')} testid="dd-background" /></Field>
                  <Field group label="Words"><ColourPick custom swatches={swatches} noneLabel="Black" value={design.text === '#111827' ? null : design.text} onChange={v => setDesign(d => ({ ...d, text: v || '#111827' }), 'textcolour')} /></Field>
                  <Field group label="Buttons"><ColourPick custom swatches={swatches} noneLabel="Navy" value={design.accent === DISPLAY_INK ? null : design.accent} onChange={v => setDesign(d => ({ ...d, accent: v || DISPLAY_INK }), 'accent')} /></Field>
                  <Field group label="Font for headings and big amounts"><FontPicker label="Font for headings" fonts={SCREEN_FONT_OPTIONS} value={design.font_heading} onChange={v => setDesign(d => ({ ...d, font_heading: v }))} /></Field>
                  <Field group label="Font for everything else"><FontPicker label="Font for text" fonts={SCREEN_FONT_OPTIONS} value={design.font} onChange={v => setDesign(d => ({ ...d, font: v }))} /></Field>
                  <Stepper label="Thank you stays, seconds" value={design.thanks_secs} min={3} max={120} step={design.thanks_secs >= 30 ? 10 : 1} onChange={v => setDesign(d => ({ ...d, thanks_secs: v }), 'thanks')} testid="dd-thanks" />
                </Section>
                <Questions design={design} setDesign={setDesign} />
                <Fold id="dd-grid" title="Grid" says={design.cols + ' by ' + design.rows + ' squares'}>
                  <div className="grid grid-cols-2 gap-3">
                    <Stepper label="Squares across" value={design.cols} min={GRID_COLS.min} max={GRID_COLS.max} onChange={v => setDesign(d => regrid(d, v, d.rows), 'cols')} testid="dd-cols" />
                    <Stepper label="Squares down" value={design.rows} min={GRID_ROWS.min} max={GRID_ROWS.max} onChange={v => setDesign(d => regrid(d, d.cols, v), 'rows')} testid="dd-rows" />
                  </div>
                  <p className="text-sm text-muted-foreground">More squares place things more finely. Everything keeps its place, as near as the squares allow.</p>
                </Fold>
              </>
            )}
          </ReadOnlyFieldset>
        </div>
      </div>
      {adding && (
        <Modal title={'Add to ' + about.label} onClose={() => setAdding(false)} dirty={false} testid="dd-add-window">
          <div className="grid gap-2">
            {DISPLAY_ZONES.filter(k => zoneFitsPage(k.key, page)).map(k => (
              // kit-ok: a whole card that is picked
              <button key={k.key} type="button" onClick={() => add(k.key)} data-testid={'dd-add-' + k.key} className="w-full min-h-[56px] rounded-lg border bg-background hover:bg-accent px-3 py-2 text-left touch-manipulation">
                <span className="flex items-center gap-2 text-sm font-semibold">{k.label}{k.touch && <span className="flex items-center gap-1 font-normal text-muted-foreground"><Hand className="w-4 h-4" /> guests touch it</span>}</span>
                <span className="block text-sm text-muted-foreground">{k.hint}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}

export default inRole('pos_setup', 'Customer display designer', DisplayDesigner)
