// src/components/vouchers/CardDesignerParts.jsx
//
// The panels of the gift voucher card designer (pages/VoucherDesigner.jsx,
// gift vouchers step V3): the tray of blocks, the block inspector, the face
// panel (background, Use the brand, the back), Page setup and the preview.
// Every block's content and place come from shared/voucherLayout.js; these
// only edit the layout. Touch first: 48 px targets. From step D1: TextSize
// (the one size control, opts.size_pt), FitNote (what doesn't fit and the
// ways out), the value's size first in the inspector and the face panel, and
// the QR block's background (QrPanel, qrContrast()'s warnings). From the D1
// second fixes every colour choice here is ColourPicker's touch size (48 px
// swatches, custom colour box and code box), and FitNote says whether the
// words run off the side or are only too tall (blockFit()'s across). From the
// D1 third fixes it says the bigger block covers others only when it does
// (blockFit()'s covers). From step D2: Transparency (how solid a picture is
// drawn: a picture block's, the logo's and each face's background picture,
// None to 90% in 48 px steps, stored as opacity, shared/voucherLayout.js
// opacityFor()), the background's thumbnail drawn over the card's colour at
// that strength, and JpgNote (a JPG has no see-through parts). From the D2
// review fixes JpgNote shows only where a JPG's own background shows as a
// box (shared/voucherLayout.js pictureBox(): never for a background that
// fills the card; else the picture's edge, read from its pixels here, against
// what is behind it), and offers no transparency as a way out.

import { useEffect, useState } from 'react'
import {
  GripVertical, Plus, Minus, X, Copy, Trash2, Image as ImageIcon, Palette, Loader2, AlertTriangle, Maximize2, MousePointerClick,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { ColourPicker } from '@/components/ColourPicker'
import { FONT_OPTIONS } from '@shared/fonts.js'
import { useBrandFonts } from '@/components/website-builder/useBrandFonts'
import { PX_PER_MM, blockBox, pageSizeMm } from '@shared/printGrid.js'
import {
  BLOCK_LABELS, PLACEHOLDERS, LINE_STYLES, GRID_COLS, ROW_MM, SIZES, DEFAULT_FONTS, DEFAULT_COLOURS, DEFAULT_PREFIX,
  PANEL_TEXT, MARGIN_MAX, SAMPLE_PENCE, TEXT_SIZES_PT, SIZE_PT_MIN, SIZE_PT_MAX, QR_CLEAR, CARD_AMOUNT_WORDS, TRANSPARENCY_STEPS,
  cardGeometry, normaliseVoucherLayout, renderFaceHtml, sampleContext, showsValue, standardSizePt, blockSizePt, qrContrast,
  pictureOpacity, transparencyOf, opacityFor, pictureBox, pictureEdge, pictureCrop, pictureBehind, edgeReadSize,
} from '@shared/voucherLayout.js'
import { moneyShort } from '@shared/vouchers.js'

// ── Small controls ──────────────────────────────────────────────────────────

export function PanelSection({ title, children, testId }) {
  return (
    <div className="px-4 py-3 border-b space-y-2.5" data-testid={testId}>
      {title && <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</p>}
      {children}
    </div>
  )
}

function Stepper({ label, value, onChange, min, max }) {
  return (
    <div>
      <p className="text-[11px] text-muted-foreground mb-0.5">{label}</p>
      <div className="flex items-center border rounded-md">
        <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={label + ' less'}
          className="w-12 h-12 flex items-center justify-center disabled:opacity-30 touch-manipulation"><Minus className="w-4 h-4" /></button>
        <span className="flex-1 text-center text-sm tabular-nums">{value}</span>
        <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={label + ' more'}
          className="w-12 h-12 flex items-center justify-center disabled:opacity-30 touch-manipulation"><Plus className="w-4 h-4" /></button>
      </div>
    </div>
  )
}

export function Choice({ value, options, onChange, testId, wrap = false }) {
  return (
    <div className={cn('flex border rounded-md overflow-hidden', wrap && 'flex-wrap')} data-testid={testId}>
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" onClick={() => onChange(v)} aria-pressed={value === v} data-value={String(v)}
          className={cn('flex-1 text-xs min-h-[48px] px-2 touch-manipulation', value === v ? 'bg-primary text-primary-foreground' : 'hover:bg-accent')}>
          {l}
        </button>
      ))}
    </div>
  )
}

function Tick({ label, checked, onChange, hint }) {
  return (
    <label className="flex items-start gap-2 text-sm min-h-[48px] py-1 cursor-pointer touch-manipulation">
      <input type="checkbox" checked={!!checked} onChange={e => onChange(e.target.checked)} className="w-5 h-5 mt-0.5 shrink-0" />
      <span>{label}{hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}</span>
    </label>
  )
}

function Select({ value, onChange, children, label, testId, disabled }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)} aria-label={label} data-testid={testId} disabled={disabled}
      className="w-full text-sm border rounded-md px-2 min-h-[48px] bg-background touch-manipulation disabled:opacity-60">
      {children}
    </select>
  )
}

const panelBtn = 'w-full inline-flex items-center justify-center gap-1.5 text-sm border rounded-md min-h-[48px] px-3 hover:bg-accent touch-manipulation disabled:opacity-50'

// ── Tray ────────────────────────────────────────────────────────────────────

const TRAY = [
  ['The voucher', [
    ['value', 'The amount, such as £50'],
    ['item', 'What an item voucher buys'],
    ['code', 'The code it is spent with'],
    ['qr', 'Scanned at the till'],
    ['expiry', 'Valid until ...'],
    ['valid_at', 'The venues it is spent at'],
    ['number', 'For staff, such as V00000018'],
    ['terms', 'Your terms'],
  ]],
  ['The gift', [
    ['recipient', 'Digital vouchers sent as a gift'],
    ['from', 'The buyer, or the name they give'],
    ['message', 'The buyer\'s message'],
  ]],
  ['Your design', [
    ['logo', 'Your logo from Brand & theme'],
    ['image', 'A picture from your Media library'],
    ['text', 'Your own words'],
    ['line', 'A line across or down'],
    ['panel', 'Where a print shop puts a scratch-off panel'],
  ]],
]

export function Tray({ face, onAdd, onDragStart, disabled }) {
  return (
    <aside className="w-60 shrink-0 border-r bg-background overflow-y-auto" data-testid="vd-tray">
      <div className="px-3 py-2 border-b text-xs text-muted-foreground">
        Drag onto the card, or tap + to add to the {face}.
      </div>
      {TRAY.map(([group, rows]) => (
        <div key={group}>
          <p className="px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group}</p>
          <div className="px-2 pb-1">
            {rows.map(([type, hint]) => (
              <div key={type} className={cn('flex items-center gap-1 rounded-md', disabled && 'opacity-50')}>
                <span onPointerDown={e => !disabled && onDragStart(e, type)} style={{ touchAction: 'none' }} aria-hidden="true"
                  className="w-8 h-12 flex items-center justify-center text-muted-foreground cursor-grab rounded-md shrink-0">
                  <GripVertical className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs truncate">{BLOCK_LABELS[type]}</p>
                  <p className="text-[10px] text-muted-foreground truncate">{hint}</p>
                </div>
                <button type="button" onClick={() => onAdd(type)} disabled={disabled} aria-label={'Add ' + BLOCK_LABELS[type]}
                  data-testid={'vd-add-' + type}
                  className="w-12 h-12 flex items-center justify-center rounded-md hover:bg-accent text-primary shrink-0 touch-manipulation disabled:opacity-50">
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ))}
    </aside>
  )
}

// ── Block inspector ─────────────────────────────────────────────────────────

// Blocks whose words take a font, colour, alignment and weight (as shared/voucherLayout.js
// draws them). A scratch-off panel's look is fixed: only its text size is offered.
const TEXTUAL = new Set(['text', 'value', 'item', 'code', 'number', 'expiry', 'recipient', 'from', 'message', 'valid_at', 'terms'])
// The blocks that say what a voucher is worth (the card's headline): their text size comes first.
export const HEADLINE_TYPES = new Set(['value', 'item'])

/**
 * A block's text size: smaller and bigger a step at a time through
 * TEXT_SIZES_PT (to SIZE_PT_MAX), or any size from the list, or the block's
 * standard. One stored value, opts.size_pt (undefined = standard).
 */
export function TextSize({ block, onChange, disabled, testId = 'vd-size' }) {
  const std = standardSizePt(block.type)
  const own = block.opts?.size_pt ?? null
  const now = blockSizePt(block)
  const list = [...new Set([...TEXT_SIZES_PT, ...(own != null ? [own] : [])])].sort((a, b) => a - b)
  const down = [...list].reverse().find(s => s < now)
  const up = list.find(s => s > now)
  const step = 'w-12 h-12 shrink-0 flex items-center justify-center border rounded-md hover:bg-accent disabled:opacity-30 touch-manipulation'
  return (
    <div>
      <p className="text-[11px] text-muted-foreground mb-0.5">Text size</p>
      <div className="flex items-center gap-1.5">
        <button type="button" className={step} onClick={() => onChange(down)} disabled={disabled || down == null || now <= SIZE_PT_MIN}
          aria-label="Smaller text" data-testid={testId + '-down'}><Minus className="w-4 h-4" /></button>
        <div className="flex-1 min-w-0">
          <Select value={own == null ? '' : String(own)} onChange={v => onChange(v === '' ? undefined : Number(v))} label="Text size" testId={testId} disabled={disabled}>
            <option value="">Standard ({std} pt)</option>
            {list.map(s => <option key={s} value={s}>{s} pt</option>)}
          </Select>
        </div>
        <button type="button" className={step} onClick={() => onChange(up)} disabled={disabled || up == null || now >= SIZE_PT_MAX}
          aria-label="Bigger text" data-testid={testId + '-up'}><Plus className="w-4 h-4" /></button>
      </div>
    </div>
  )
}

/**
 * How see-through a picture is drawn (D2): less and more a step at a time
 * (TRANSPARENCY_STEPS, 10%), or any step from the list. In the owner's word,
 * Transparency: None is solid (nothing stored) up to 90%; stored as the
 * picture's opacity (value: opts.opacity or background.opacity; onChange gets
 * the opacity to store, undefined for None). A value not on the list (a card
 * saved through the API at 35) is listed too, as TextSize does.
 */
export function Transparency({ value, onChange, disabled, testId = 'vd-opacity' }) {
  const now = transparencyOf(value)
  const list = [...new Set([...TRANSPARENCY_STEPS, now])].sort((a, b) => a - b)
  const less = [...list].reverse().find(t => t < now)
  const more = list.find(t => t > now)
  const set = t => onChange(opacityFor(t))
  const step = 'w-12 h-12 shrink-0 flex items-center justify-center border rounded-md hover:bg-accent disabled:opacity-30 touch-manipulation'
  return (
    <div>
      <p className="text-[11px] text-muted-foreground mb-0.5">Transparency</p>
      <div className="flex items-center gap-1.5">
        <button type="button" className={step} onClick={() => set(less)} disabled={disabled || less == null}
          aria-label="Less see-through" data-testid={testId + '-down'}><Minus className="w-4 h-4" /></button>
        <div className="flex-1 min-w-0">
          <Select value={String(now)} onChange={v => set(Number(v))} label="Transparency" testId={testId} disabled={disabled}>
            {list.map(t => <option key={t} value={t}>{t === 0 ? 'None (solid)' : t + '%'}</option>)}
          </Select>
        </div>
        <button type="button" className={step} onClick={() => set(more)} disabled={disabled || more == null}
          aria-label="More see-through" data-testid={testId + '-up'}><Plus className="w-4 h-4" /></button>
      </div>
      <p className="text-[11px] text-muted-foreground mt-1">
        The higher it is, the fainter the picture and the more of the card&apos;s colour shows through it. The words and
        blocks over it stay as they are.
      </p>
    </div>
  )
}

// A picture's pixels, read once per address from a small copy (edgeReadSize(): 160 px on its longer
// side, at least 64 on its shorter, D2 follow-ups) for pictureEdge(). A picture on another host is
// read only if that host allows it (as the Media library's editor reads one); null when it can't be
// read, and a failed read is tried again on the next look.
const pictureReads = new Map()
function readPicture(url) {
  if (!pictureReads.has(url)) {
    const read = new Promise(resolve => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        try {
          const { width, height } = edgeReadSize(img.naturalWidth, img.naturalHeight)
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext('2d', { willReadFrequently: true })
          ctx.drawImage(img, 0, 0, width, height)
          resolve({ data: ctx.getImageData(0, 0, width, height).data, width, height })
        } catch { resolve(null) }
      }
      img.onerror = () => resolve(null)
      img.src = url
    }).then(px => { if (!px) pictureReads.delete(url); return px })
    pictureReads.set(url, read)
  }
  return pictureReads.get(url)
}

/** A picture's pixels: undefined while they are read, null when they can't be. */
function usePicturePixels(url) {
  const [read, setRead] = useState({ url: null, px: undefined })
  useEffect(() => {
    if (!url) return undefined
    let live = true
    readPicture(url).then(px => { if (live) setRead({ url, px }) })
    return () => { live = false }
  }, [url])
  return url && read.url === url ? read.px : undefined
}

/**
 * Said under a JPG picture, the logo or a face's background picture only
 * where its own background shows as a box (D2 review fixes, pictureBox()):
 * never for a background set to Fill the card (it covers the card and its
 * bleed); else when the edge the card shows, read from the picture's
 * pixels, is one plain colour that isn't what is behind it (a white-backed
 * logo on a white card shows none, nor a photo that runs to its edges).
 * When the designer can't read the picture, it says a box may show. The ways
 * out are a PNG with a see-through background, or a card of the picture's
 * own colour; fading the picture would leave a fainter box, so it isn't one.
 *   where 'image' | 'logo' | 'background'; fit, align, box (mm) as the card draws it; behind pictureBehind()
 */
function JpgNote({ url, where = 'image', fit, align, box, behind }) {
  const maybe = pictureBox({ url, where, fit, behind })
  const px = usePicturePixels(maybe ? url : null)
  if (!maybe || px === undefined) return null
  const out = px ? pictureBox({ url, where, fit, behind, edge: pictureEdge(px, pictureCrop(px, box, fit, align)) }) : maybe
  if (!out) return null
  const logo = where === 'logo'
  const who = logo ? 'Your logo' : 'This picture'
  const fix = 'save it again as a PNG (or WebP, GIF or SVG) with a see-through background (most design apps call it transparent)' +
    (logo ? ' and upload it in Brand & theme' : ', upload it and pick it')
  return (
    <p className="text-[11px] rounded-md bg-amber-50 text-amber-900 border border-amber-200 p-2" data-testid="vd-picture-jpg"
      data-sure={out.sure ? 'yes' : 'no'}>
      {out.sure ? (
        <>
          {who} is a JPG, which has no see-through parts, so its plain background shows as a box
          {out.behind === 'picture' ? ' over the picture behind it' : ' on the card'}. To show the card round it, {fix}
          {out.behind !== 'picture' && (
            <>
              , or give the card the {logo ? 'logo' : 'picture'}&apos;s background colour{' '}
              <span className="inline-block w-3 h-3 align-middle rounded-sm border border-amber-300" style={{ backgroundColor: out.edge }} />{' '}
              <span className="font-mono">{out.edge}</span>
            </>
          )}.
        </>
      ) : (
        <>
          {who} is a JPG, which has no see-through parts: if it has a plain background that isn&apos;t the colour behind it
          on the card, that shows as a box. To show the card round it, {fix}.
        </>
      )}
    </p>
  )
}

/**
 * The designer's check that a block's words fit it (VoucherDesigner.jsx
 * DesignBlock measures it with blockFit(), for a value every amount the
 * design sells, cardAmounts(), on one line): which words don't fit at this
 * size and how (a value that runs off the side doesn't fit on one line; one
 * cut only at the bottom is too tall for the block: fit.across, D1 second
 * fixes), then the two ways out, both measured: the largest listed size that
 * fits the block where it is (nothing else moves), or Make the block fit
 * when the card has room. Make the block fit covers no other block wherever
 * one that covers nothing holds the words (D1 third fixes); only when it
 * must (fit.covers) does the note say so, and the blocks it covers then show
 * the orange outline. Nothing while they fit.
 */
export function FitNote({ block, fit, onFit, onSize, disabled, testId = 'vd-fit' }) {
  if (!fit || fit.ok) return null
  const pt = blockSizePt(block)
  const what = fit.words
    ? fit.words + ' (' + (CARD_AMOUNT_WORDS[fit.from] || 'an amount it sells') + ')'
    : 'The words'
  return (
    <div className="rounded-md bg-amber-50 text-amber-900 border border-amber-200 p-2.5 space-y-2" data-testid={testId}>
      <p className="text-xs flex gap-1.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-px" />
        <span>
          {fit.one_line && fit.across && <>{what} doesn&apos;t fit on one line in this block at {pt} pt, so the card cuts it off or splits it.{' '}</>}
          {fit.one_line && !fit.across && <>{what} is too tall for this block at {pt} pt, so the card cuts it off.{' '}</>}
          {!fit.one_line && <>{what} {fit.words ? 'doesn\'t' : 'don\'t'} fit this block at {pt} pt, so the card cuts {fit.words ? 'it' : 'them'} off.{' '}</>}
          {fit.can ? 'Make the block bigger or the text smaller.' : 'The card hasn\'t room for a block that big: make the text smaller.'}
        </span>
      </p>
      {fit.fit_pt != null && !disabled && onSize && (
        <button type="button" onClick={() => onSize(fit.fit_pt)} className={cn(panelBtn, 'bg-background')} data-testid={testId + '-smaller'}>
          <Minus className="w-4 h-4" /> Use {fit.fit_pt} pt, the largest that fits
        </button>
      )}
      {fit.can && !disabled && (
        <button type="button" onClick={onFit} className={cn(panelBtn, 'bg-background')} data-testid={testId + '-make'}>
          <Maximize2 className="w-4 h-4" /> Make the block fit
        </button>
      )}
      {fit.can && fit.covers && !disabled && (
        <p className="text-[11px]" data-testid={testId + '-covers'}>The bigger block covers others on the card: they show an orange outline, so move them.</p>
      )}
    </div>
  )
}
const FROM_WORDS = {
  value: 'The voucher\'s value: the amount bought (an item voucher\'s price). The designer shows the sample amount.',
  item: 'What an item voucher buys, from the design. Money vouchers leave it empty.',
  code: 'The voucher\'s own code, in groups of four. Whoever has it can spend the voucher.',
  number: 'The voucher number staff look it up by. It can\'t be spent with.',
  expiry: 'The date it expires. A printed card not sold yet says how long it lasts from purchase.',
  recipient: 'The name a gift is for. Empty on vouchers bought for yourself and on printed cards.',
  from: 'The name the buyer gives, else the buyer\'s name.',
  message: 'The buyer\'s message (up to 300 characters). Empty when there isn\'t one.',
  valid_at: 'Every venue, or the venues the design lists.',
  terms: 'The design\'s terms, else the terms in Settings.',
  logo: 'Your logo from Brand & theme.',
}

export function BlockInspector({ block, layout, face, fit, logoUrl = null, onFit, onUpdate, onOpts, onDuplicate, onRemove, onClose, disabled }) {
  const o = block.opts || {}
  const g = cardGeometry(layout)
  const [mediaOpen, setMediaOpen] = useState(false)
  const [mediaError, setMediaError] = useState(null)
  const box = blockBox(block, g)
  const textual = TEXTUAL.has(block.type)
  const sized = textual || block.type === 'panel'
  // The value and what it buys are the card's headline: their text size is the first thing here.
  const headline = HEADLINE_TYPES.has(block.type)
  const setSize = pt => onOpts({ size_pt: pt })
  return (
    <div onPointerDown={e => e.stopPropagation()} data-testid="vd-inspector">
      <div className="px-4 h-14 border-b flex items-center justify-between gap-2">
        <p className="text-sm font-semibold truncate" data-testid="vd-inspector-title">{BLOCK_LABELS[block.type]}</p>
        <button type="button" onClick={onClose} aria-label="Close" className="w-12 h-12 flex items-center justify-center rounded-md hover:bg-accent touch-manipulation"><X className="w-4 h-4" /></button>
      </div>
      <fieldset disabled={disabled} className="contents">
        {headline && (
          <PanelSection title={block.type === 'value' ? 'The value' : 'What it buys'} testId="vd-headline-size">
            <TextSize block={block} onChange={setSize} disabled={disabled} />
            <FitNote block={block} fit={fit} onFit={onFit} onSize={setSize} disabled={disabled} />
          </PanelSection>
        )}
        <PanelSection title="Position (grid squares)">
          <div className="grid grid-cols-2 gap-2">
            <Stepper label="Across" value={block.x} min={0} max={g.cols - block.w} onChange={v => onUpdate({ x: v })} />
            <Stepper label="Down" value={block.y} min={0} max={g.rows - block.h} onChange={v => onUpdate({ y: v })} />
            <Stepper label="Width" value={block.w} min={1} max={g.cols - block.x} onChange={v => onUpdate({ w: v })} />
            <Stepper label="Height" value={block.h} min={1} max={g.rows - block.y} onChange={v => onUpdate({ h: v })} />
          </div>
          <p className="text-[11px] text-muted-foreground tabular-nums" data-testid="vd-block-mm">
            {Math.round(box.width * 10) / 10} x {Math.round(box.height * 10) / 10} mm
          </p>
        </PanelSection>

        {sized && (
          <PanelSection title="Look">
            {textual && (
              <div>
                <p className="text-[11px] text-muted-foreground mb-0.5">Font</p>
                <Select value={o.font || ''} onChange={v => onOpts({ font: v || undefined })} label="Font" testId="vd-font">
                  <option value="">The card&apos;s fonts (Page setup)</option>
                  <FontOptions />
                </Select>
              </div>
            )}
            {!headline && (
              <>
                <TextSize block={block} onChange={setSize} disabled={disabled} />
                <FitNote block={block} fit={fit} onFit={onFit} onSize={setSize} disabled={disabled} />
              </>
            )}
            {textual && (
              <>
                <ColourPicker size="touch" label="Colour" optional placeholder="The card's colours" value={o.color || null}
                  onChange={v => onOpts({ color: v || undefined })} disabled={disabled} />
                <div>
                  <p className="text-[11px] text-muted-foreground mb-0.5">Align</p>
                  <Choice value={o.align || 'left'} options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} onChange={v => onOpts({ align: v })} testId="vd-align" />
                </div>
                <Choice value={o.weight || (['value', 'item', 'code'].includes(block.type) ? 'bold' : 'normal')}
                  options={[['normal', 'Plain'], ['bold', 'Bold']]} onChange={v => onOpts({ weight: v })} testId="vd-weight" />
              </>
            )}
          </PanelSection>
        )}

        {block.type === 'text' && (
          <PanelSection title="Words">
            <textarea value={o.text || ''} maxLength={500} rows={4} onChange={e => onOpts({ text: e.target.value })} data-testid="vd-text"
              aria-label="Words" className="w-full text-sm border rounded-md px-2 py-1.5 touch-manipulation" />
            <p className="text-[11px] text-muted-foreground">Tap to add the voucher&apos;s own words:</p>
            <div className="flex flex-wrap gap-1.5">
              {PLACEHOLDERS.map(p => (
                <button key={p} type="button" onClick={() => onOpts({ text: ((o.text || '') + ' {' + p + '}').trim() })}
                  className="text-xs border rounded-full px-3 min-h-[48px] hover:bg-accent touch-manipulation font-mono">{'{' + p + '}'}</button>
              ))}
            </div>
          </PanelSection>
        )}

        {block.type in DEFAULT_PREFIX && block.type !== 'code' && (
          <PanelSection title="Words before it">
            <input value={o.prefix ?? DEFAULT_PREFIX[block.type]} maxLength={40} onChange={e => onOpts({ prefix: e.target.value })}
              aria-label="Words before it" data-testid="vd-prefix" className="w-full text-sm border rounded-md px-2 min-h-[48px]" />
            <p className="text-[11px] text-muted-foreground">Leave it empty for none.</p>
          </PanelSection>
        )}

        {(block.type === 'image' || block.type === 'logo') && (
          <PanelSection title={block.type === 'image' ? 'Picture' : 'Logo'}>
            {block.type === 'image' && (
              <button type="button" className={panelBtn} onClick={() => setMediaOpen(true)} data-testid="vd-image-pick">
                <ImageIcon className="w-4 h-4" /> {o.picture ? 'Change the picture' : 'Pick a picture'}
              </button>
            )}
            {mediaError && <p className="text-[11px] text-destructive">{mediaError}</p>}
            <JpgNote url={block.type === 'image' ? o.picture?.url : logoUrl} where={block.type} box={box}
              fit={o.fit || (block.type === 'logo' ? 'contain' : 'cover')} align={o.align || 'center'} behind={pictureBehind(face, block)} />
            <Choice value={o.fit || (block.type === 'logo' ? 'contain' : 'cover')} options={[['cover', 'Fill and crop'], ['contain', 'Fit inside']]} onChange={v => onOpts({ fit: v })} />
            <Choice value={o.align || 'center'} options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} onChange={v => onOpts({ align: v })} />
            <Transparency value={o.opacity} onChange={v => onOpts({ opacity: v })} disabled={disabled} />
          </PanelSection>
        )}

        {block.type === 'qr' && <QrPanel block={block} face={face} box={box} onOpts={onOpts} disabled={disabled} />}

        {block.type === 'line' && (
          <PanelSection title="Line">
            <Select value={o.style || 'thin'} onChange={v => onOpts({ style: v })} label="Line style">
              {LINE_STYLES.map(s => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
            </Select>
            <Choice value={o.direction || 'across'} options={[['across', 'Across'], ['down', 'Down']]} onChange={v => onOpts({ direction: v })} />
            <ColourPicker size="touch" label="Colour" optional placeholder="The accent colour" value={o.color || null} onChange={v => onOpts({ color: v || undefined })} disabled={disabled} />
          </PanelSection>
        )}

        {block.type === 'panel' && (
          <PanelSection title="Scratch-off panel">
            <input value={o.text ?? PANEL_TEXT} maxLength={60} onChange={e => onOpts({ text: e.target.value })} aria-label="Words on the proof"
              className="w-full text-sm border rounded-md px-2 min-h-[48px]" />
            <p className="text-[11px] text-muted-foreground">
              Put it over the code and QR. It shows as a grey dashed box here and on proofs, and is left out of the print
              shop&apos;s files, which tell them where it goes, so its look is fixed. Printed cards are spent at the till only.
            </p>
          </PanelSection>
        )}

        {FROM_WORDS[block.type] && (
          <PanelSection>
            <p className="text-[11px] text-muted-foreground">{FROM_WORDS[block.type]}</p>
          </PanelSection>
        )}

        <PanelSection>
          <button type="button" onClick={onDuplicate} className={panelBtn} data-testid="vd-duplicate"><Copy className="w-4 h-4" /> Duplicate</button>
          <button type="button" onClick={onRemove} data-testid="vd-remove"
            className="w-full inline-flex items-center justify-center gap-1.5 text-sm rounded-md min-h-[48px] text-destructive bg-destructive/10 hover:bg-destructive/20 touch-manipulation">
            <Trash2 className="w-4 h-4" /> Remove from the card
          </button>
        </PanelSection>
      </fieldset>
      <MediaLibraryModal open={mediaOpen} mode="picker" onClose={() => setMediaOpen(false)}
        onPick={(url, row) => {
          if (!row?.id) { setMediaError('Pick the picture from your Media library'); return }
          setMediaError(null)
          onOpts({ picture: { media_id: row.id, url: row.url || url } })
          setMediaOpen(false)
        }} />
    </div>
  )
}

/**
 * The QR block's colours: the code's, and its background (white unless set:
 * a colour, or See-through, stored as 'transparent', the word the app's
 * ColourPicker uses), with qrContrast()'s warnings when it may not scan.
 * Saving is never stopped for them.
 */
function QrPanel({ block, face, box, onOpts, disabled }) {
  const o = block.opts || {}
  const clear = o.background === QR_CLEAR
  const check = qrContrast(block, face)
  const small = Math.min(box.width, box.height) < 15
  return (
    <PanelSection title="QR code">
      <ColourPicker size="touch" label="Colour" value={o.color || '#000000'} onChange={v => onOpts({ color: v || undefined })} disabled={disabled} testId="vd-qr-colour" />
      <div className="space-y-1.5">
        <p className="text-[11px] text-muted-foreground">Background</p>
        <Choice value={clear ? 'clear' : 'colour'} testId="vd-qr-bg"
          options={[['colour', 'Colour'], ['clear', 'See-through']]}
          onChange={v => onOpts({ background: v === 'clear' ? QR_CLEAR : clear ? undefined : o.background })} />
        {clear ? (
          <p className="text-[11px] text-muted-foreground" data-testid="vd-qr-clear-note">
            Transparent: no square behind the code, the card shows through round it.
          </p>
        ) : (
          <ColourPicker size="touch" value={o.background || '#ffffff'} onChange={v => onOpts({ background: !v || v === '#ffffff' ? undefined : v })}
            disabled={disabled} testId="vd-qr-bg-colour" />
        )}
      </div>
      {check.problems.length > 0 ? (
        <div className="rounded-md bg-amber-50 text-amber-900 border border-amber-200 p-2.5 space-y-1.5" data-testid="vd-qr-scan">
          {check.problems.map(p => (
            <p key={p.code} className="text-xs flex gap-1.5" data-code={p.code}><AlertTriangle className="w-4 h-4 shrink-0 mt-px" /><span>{p.words}</span></p>
          ))}
          <p className="text-[11px]">You can still save it: check a printed proof scans with a phone first.</p>
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground" data-testid="vd-qr-scan-ok">
          It carries the voucher&apos;s code: the till opens the voucher when it is scanned. A dark code on a light background scans best.
        </p>
      )}
      {small && (
        <p className="text-[11px] text-amber-800" data-testid="vd-qr-size">Make it at least 15 mm across so phones and tills scan it easily.</p>
      )}
    </PanelSection>
  )
}

// ── The face: background, the brand, the back ──────────────────────────────

export function FacePanel({ layout, face, fits = {}, onHeadlineSize, onFit, onSelect, onBackground, onUseBrand, brand, brandNote, onRemoveBack, disabled }) {
  const f = layout[face]
  const bg = f.background
  const [mediaOpen, setMediaOpen] = useState(false)
  const [confirmBack, setConfirmBack] = useState(false)
  // The card's headline (the value, or what an item voucher buys) first, its size changed here without hunting for it.
  const headlines = f.blocks.filter(b => HEADLINE_TYPES.has(b.type))
  return (
    <div onPointerDown={e => e.stopPropagation()} data-testid="vd-face-panel">
      <div className="px-4 h-14 border-b flex items-center">
        <p className="text-sm font-semibold">{face === 'front' ? 'Front' : 'Back'} of the card</p>
      </div>
      {/* Outside the fieldset: Select it is for View too (it only looks); the size control is off for View itself. */}
      {headlines.map((b, i) => (
        <PanelSection key={b.id} title={(b.type === 'value' ? 'The value' : 'What it buys') + (headlines.length > 1 ? ' (' + (i + 1) + ')' : '')} testId="vd-face-headline">
          <TextSize block={b} onChange={pt => onHeadlineSize(b.id, pt)} disabled={disabled} testId="vd-head-size" />
          <FitNote block={b} fit={fits[b.id]} onFit={() => onFit(b.id)} onSize={pt => onHeadlineSize(b.id, pt)} disabled={disabled} testId="vd-head-fit" />
          <button type="button" className={panelBtn} onClick={() => onSelect(b.id)} data-testid="vd-head-select">
            <MousePointerClick className="w-4 h-4" /> Select it for its font, colour and place
          </button>
        </PanelSection>
      ))}
      <fieldset disabled={disabled} className="contents">
        <PanelSection title="Background">
          <ColourPicker size="touch" label="Colour" value={bg.color} onChange={v => onBackground({ color: v || DEFAULT_COLOURS.background })} disabled={disabled} testId="vd-bg-colour" />
          <div className="space-y-2">
            <p className="text-[11px] text-muted-foreground">Picture</p>
            {bg.picture && (
              // Over the card's colour at its transparency, as the card draws it (D2): see-through parts show the colour.
              <div className="w-full h-20 rounded-md border overflow-hidden" style={{ backgroundColor: bg.color }}>
                <img src={bg.picture.url} alt="" className="w-full h-full object-cover" data-testid="vd-bg-thumb"
                  style={{ opacity: (pictureOpacity(bg.opacity) ?? 100) / 100 }} />
              </div>
            )}
            <button type="button" className={panelBtn} onClick={() => setMediaOpen(true)} data-testid="vd-bg-pick">
              <ImageIcon className="w-4 h-4" /> {bg.picture ? 'Change the picture' : 'Pick a picture'}
            </button>
            {bg.picture && (
              <>
                <JpgNote url={bg.picture.url} where="background" fit={bg.fit} behind={pictureBehind(f)} />
                <Choice value={bg.fit} options={[['cover', 'Fill the card'], ['contain', 'Fit inside']]} onChange={fit => onBackground({ fit })} testId="vd-bg-fit" />
                <Transparency value={bg.opacity} onChange={opacity => onBackground({ opacity })} disabled={disabled} testId="vd-bg-opacity" />
                <button type="button" className={panelBtn} onClick={() => onBackground({ picture: null, opacity: undefined })} data-testid="vd-bg-remove">
                  <X className="w-4 h-4" /> No picture
                </button>
              </>
            )}
            <p className="text-[11px] text-muted-foreground">
              Fill the card takes the picture to the edge and into the bleed (the 3 mm a print shop cuts off), so keep
              what matters in it away from the edges. Fit inside shows all of it inside the card. A picture&apos;s
              see-through parts (a PNG, WebP, GIF or SVG saved with them) show this colour, on screen and in print.
            </p>
          </div>
        </PanelSection>
        <PanelSection title="Your brand">
          <button type="button" className={panelBtn} onClick={onUseBrand} disabled={!brand} data-testid="vd-use-brand">
            {brand ? <Palette className="w-4 h-4" /> : <Loader2 className="w-4 h-4 animate-spin" />} Use the brand
          </button>
          <p className="text-[11px] text-muted-foreground" data-testid="vd-brand-note">
            {brandNote || 'Takes the colours and fonts from Brand & theme. The logo block always shows your logo.'}
          </p>
        </PanelSection>
        {/* Hidden for View, as Add a back is: a disabled red button next to the back read as if it weren't there. */}
        {face === 'back' && !disabled && (
          <PanelSection>
            {confirmBack ? (
              <div className="space-y-2">
                <p className="text-xs">Take the back off? Its {f.blocks.length} block{f.blocks.length === 1 ? '' : 's'} go with it when you save.</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => { setConfirmBack(false); onRemoveBack() }} data-testid="vd-back-remove-yes"
                    className="flex-1 text-sm rounded-md min-h-[48px] bg-destructive text-destructive-foreground touch-manipulation">Yes, take it off</button>
                  <button type="button" onClick={() => setConfirmBack(false)} className="flex-1 text-sm border rounded-md min-h-[48px] touch-manipulation">Keep it</button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => (f.blocks.length ? setConfirmBack(true) : onRemoveBack())} data-testid="vd-back-remove"
                className="w-full inline-flex items-center justify-center gap-1.5 text-sm border rounded-md min-h-[48px] text-destructive hover:bg-destructive/10 touch-manipulation">
                <Trash2 className="w-4 h-4" /> Take the back off
              </button>
            )}
          </PanelSection>
        )}
      </fieldset>
      <PanelSection title="How it works">
        <ul className="text-xs text-muted-foreground space-y-1.5 list-disc pl-4">
          <li>Drag a block from the left onto the card, or tap + to add it.</li>
          <li>Tap a block to select it, then drag it to move, or drag the blue corner to resize. Blocks snap to the grid.</li>
          <li>The dashed line is where the card is cut; the dotted line is the margin. Keep words inside the margin.</li>
          <li>The words shown are a sample. Each voucher shows its own value, code, names and dates.</li>
          <li>A red line along the bottom of a block means its words are cut off, for the value at any amount the design sells: make it bigger (Make the block fit) or the text smaller.</li>
          <li>Nothing is kept until you press Save.</li>
        </ul>
      </PanelSection>
      <MediaLibraryModal open={mediaOpen} mode="picker" onClose={() => setMediaOpen(false)}
        onPick={(url, row) => {
          if (!row?.id) return
          onBackground({ picture: { media_id: row.id, url: row.url || url } })
          setMediaOpen(false)
        }} />
    </div>
  )
}

// ── Page setup ──────────────────────────────────────────────────────────────

const MARGINS = [0, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20].filter(m => m <= MARGIN_MAX)

export function PageSetupModal({ layout, brand, onClose, onApply }) {
  const [f, setF] = useState({
    size: layout.size, orientation: layout.orientation, margin_mm: layout.margin_mm, cols: layout.cols, row_mm: layout.row_mm,
    bleed_mm: layout.bleed_mm, font_heading: layout.font_heading, font_body: layout.font_body,
    ink_color: layout.ink_color, accent_color: layout.accent_color,
  })
  const set = (k, v) => setF(s => ({ ...s, [k]: v }))
  const next = normaliseVoucherLayout({ ...layout, ...f })
  const g = cardGeometry(next)
  const siteFonts = [brand?.fonts?.heading, brand?.fonts?.body].filter(Boolean)
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-background rounded-xl shadow-2xl w-full max-w-md max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()} data-testid="vd-setup">
        <div className="px-5 h-14 border-b flex items-center justify-between">
          <h2 className="font-semibold text-sm">Page setup</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="w-12 h-12 flex items-center justify-center rounded hover:bg-accent touch-manipulation"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          <div>
            <p className="text-xs font-medium mb-1">Size</p>
            <Choice value={f.size} wrap testId="vd-setup-size" onChange={v => set('size', v)}
              options={SIZES.map(s => { const [w, h] = pageSizeMm(s, 'portrait'); return [s, (s === 'card' ? 'Card' : s) + ' ' + h + ' x ' + w] })} />
            <p className="text-[11px] text-muted-foreground mt-1">Card is a bank card&apos;s size, for printed cards. A6, DL and A4 suit vouchers printed at home or at the venue.</p>
          </div>
          <div>
            <p className="text-xs font-medium mb-1">Orientation</p>
            <Choice value={f.orientation} options={[['landscape', 'Landscape'], ['portrait', 'Portrait']]} onChange={v => set('orientation', v)} testId="vd-setup-orientation" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs font-medium mb-1">Margin</p>
              <Select value={String(f.margin_mm)} onChange={v => set('margin_mm', Number(v))} label="Margin">
                {MARGINS.map(v => <option key={v} value={v}>{v} mm</option>)}
              </Select>
            </div>
            <div>
              <p className="text-xs font-medium mb-1">Bleed</p>
              <Choice value={f.bleed_mm} options={[[0, 'None'], [3, '3 mm']]} onChange={v => set('bleed_mm', v)} testId="vd-setup-bleed" />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground -mt-2">Bleed is extra background round the card that a print shop cuts off, so the colour reaches the edge. Keep 3 mm for printed cards.</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs font-medium mb-1">Grid columns</p>
              <Choice value={f.cols} options={GRID_COLS.map(c => [c, String(c)])} onChange={v => set('cols', v)} />
            </div>
            <div>
              <p className="text-xs font-medium mb-1">Row height</p>
              <Choice value={f.row_mm} options={ROW_MM.map(r => [r, String(r)])} onChange={v => set('row_mm', v)} />
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium">Fonts</p>
            <div>
              <p className="text-[11px] text-muted-foreground mb-0.5">Headings and the value</p>
              <Select value={f.font_heading} onChange={v => set('font_heading', v)} label="Heading font" testId="vd-setup-heading">
                <FontOptions />
              </Select>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground mb-0.5">Text</p>
              <Select value={f.font_body} onChange={v => set('font_body', v)} label="Text font" testId="vd-setup-body">
                <FontOptions />
              </Select>
            </div>
            <div className="flex flex-wrap gap-2">
              {siteFonts.length > 0 && (
                <button type="button" className="text-xs border rounded-md px-3 min-h-[48px] hover:bg-accent touch-manipulation"
                  onClick={() => setF(s => ({ ...s, font_heading: brand.fonts.heading || s.font_heading, font_body: brand.fonts.body || s.font_body }))}>
                  Website fonts ({siteFonts.join(' / ')})
                </button>
              )}
              <button type="button" className="text-xs border rounded-md px-3 min-h-[48px] hover:bg-accent touch-manipulation"
                onClick={() => setF(s => ({ ...s, font_heading: DEFAULT_FONTS.heading, font_body: DEFAULT_FONTS.body }))}>
                Standard fonts
              </button>
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium">Colours</p>
            <ColourPicker size="touch" label="Text" value={f.ink_color} onChange={v => set('ink_color', v || DEFAULT_COLOURS.ink)} />
            <ColourPicker size="touch" label="Value, headings and lines" value={f.accent_color} onChange={v => set('accent_color', v || DEFAULT_COLOURS.accent)} />
          </div>
          <p className="text-[11px] text-muted-foreground" data-testid="vd-setup-grid">
            Grid: {g.cols} columns x {g.rows} rows on {next.size === 'card' ? 'a card' : next.size} {next.orientation}. Changing it keeps blocks where
            they are; a smaller card moves blocks that no longer fit back onto it.
          </p>
        </div>
        <div className="px-5 py-3 border-t flex justify-end gap-2">
          <button type="button" onClick={onClose} className="text-sm border rounded-md px-4 min-h-[48px] touch-manipulation">Cancel</button>
          <button type="button" onClick={() => onApply(f)} data-testid="vd-setup-apply" className="text-sm rounded-md px-4 min-h-[48px] bg-primary text-primary-foreground touch-manipulation">Apply</button>
        </div>
      </div>
    </div>
  )
}

// ── Preview ─────────────────────────────────────────────────────────────────

/** Both faces as they print, with sample words, at a readable size. */
export function PreviewModal({ layout, design, site, amount, amounts, onAmount, onClose }) {
  const [bleed, setBleed] = useState(false)
  const ctx = sampleContext({ ...design, layout }, site, { amount })
  const g = cardGeometry(layout)
  const width = Math.min(460, typeof window !== 'undefined' ? window.innerWidth - 96 : 460)
  const scale = width / ((g.pageW + (bleed ? 2 * g.bleed : 0)) * PX_PER_MM)
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-background rounded-xl shadow-2xl w-full max-w-5xl max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()} data-testid="vd-preview">
        <div className="px-5 h-14 border-b flex items-center justify-between">
          <h2 className="font-semibold text-sm">Preview</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="w-12 h-12 flex items-center justify-center rounded hover:bg-accent touch-manipulation"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <SampleAmounts amounts={amounts} value={amount} onChange={onAmount} kind={design.kind} shows={showsValue(layout)} />
            <Tick label="Show the bleed" checked={bleed} onChange={setBleed} hint="What a print shop's file has round the card" />
          </div>
          <div className="flex flex-wrap gap-6">
            {['front', 'back'].map(face => layout[face] && (
              <figure key={face} className="space-y-1">
                <div className="own-look shadow-md border bg-white" data-testid={'vd-preview-' + face}
                  dangerouslySetInnerHTML={{ __html: renderFaceHtml(layout, ctx, face, { scale, bleed }) }} />
                <figcaption className="text-xs text-muted-foreground">{face === 'front' ? 'Front' : 'Back'}</figcaption>
              </figure>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            A sample: the code, number and names are examples, marked Sample. Each voucher shows its own. A scratch-off panel
            shows as a dashed box on samples and is left out of the print shop&apos;s files.
          </p>
        </div>
      </div>
    </div>
  )
}

/**
 * The design's amounts as chips, for the sample on the card. With none (no
 * amounts, no typed range, no price yet), what the sample shows instead:
 * SAMPLE_PENCE as a stand-in, said as such, but only when the card shows the
 * value (shows, showsValue()): an item card shows what it buys.
 */
export function SampleAmounts({ amounts, value, onChange, kind = 'money', shows = true }) {
  if (!amounts.length) {
    if (!shows) return null
    return (
      <p className="text-xs text-muted-foreground" data-testid="vd-sample-stand-in">
        Sample: {moneyShort(SAMPLE_PENCE)} stands in until the design has {kind === 'item' ? 'a price' : 'an amount'}.
      </p>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Sample amount" data-testid="vd-sample-amounts">
      <span className="text-xs text-muted-foreground mr-1">Sample</span>
      {amounts.map(a => (
        <button key={a} type="button" aria-pressed={value === a} onClick={() => onChange(a)}
          className={cn('min-h-[48px] px-3 rounded-full border text-sm touch-manipulation tabular-nums', value === a ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-accent')}>
          {moneyShort(a)}
        </button>
      ))}
    </div>
  )
}

// The fonts a card may use: the group's own first (brand fonts, Brand &
// theme; put in a print as data, voucherPrint.js), then the list's.
function FontOptions() {
  const { families } = useBrandFonts()
  const list = FONT_OPTIONS.map(x => <option key={x} value={x}>{x}</option>)
  if (!families.length) return list
  return (
    <>
      <optgroup label="Your fonts">{families.map(x => <option key={'own:' + x} value={x}>{x}</option>)}</optgroup>
      <optgroup label="Fonts">{list}</optgroup>
    </>
  )
}
