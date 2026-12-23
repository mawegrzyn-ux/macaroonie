// src/pages/KioskDesigner.jsx
//
// One self-order kiosk design (Store tech > Kiosk designer > Edit;
// /pos/kiosk-designs/:id, opened from Store tech > Kiosk designer; docs/POS.md section 10). Settings on the left in
// groups, one open at a time, what is rarely set folded inside them; on the right the kiosk app itself in a frame
// (pos.<domain>/?kiosk_preview=<signed link>, from
// POST /pos/kiosk-designs/:id/preview). The frame shows the unsaved design as
// it changes: once it says 'kiosk.ready' the page posts the design to it
// ('kiosk.design') after every change. The preview never sends an order.
// Explicit Save (PUT /pos/kiosk-designs/:id) and Discard, with Undo and Redo
// over the draft (components/layout/designer.jsx). normaliseDesign()
// (shared/kiosk.js) checks every value here, in the frame and in the API.
//
// Text fields edit the raw draft (so a space typed at the end stays while
// typing); everything else reads the normalised design, which is what the
// kiosk gets and what Save stores.
//
// Pepper writes the words (the Pepper in the designers spec, 2.2). One way in:
// "Write the words with Pepper" at the top of the settings. While it is open
// each word box has a button under it (PepperBox) for that one box. The answer from
// POST /ai/kiosk-designs/:id/words (shared/kioskAssist.js decides what may
// change) goes into the draft as unsaved changes with Undo
// (usePepperProposal(), components/ai/PepperAssist.jsx); only Save saves.
// The design's id is the load key, and Save and Discard close the strip.
// While Pepper writes the settings are read only and Save is off.

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, Loader2, RotateCcw, Palette, Home, Languages, LayoutGrid, List, SlidersHorizontal,
  Disc3, CreditCard, Timer, ChevronDown, Image as ImageIcon, Video, Plus, X, UtensilsCrossed,
  ShoppingBag, Bike, Sparkles, Flame, Star, CircleDot, RectangleVertical,
  RectangleHorizontal, Wand2, LayoutDashboard, Hexagon, Circle, Square, Share2, Copy, Check as Tick, ExternalLink,
  RefreshCw, Layers, Crop, Monitor, PartyPopper, Mail,
} from 'lucide-react'
import { qrSvg } from '@shared/qr.js'
import { kioskBrandFromKit } from '@shared/themeKit.js'
import { ThemeMakerButton } from '@/components/themes/ThemeMaker'
import {
  normaliseDesign, designProblems, KIOSK_FONTS, KIOSK_EXTRA_FONTS, SYSTEM_FONT, COLOR_LABELS,
  DESIGN_COLORS, CLEAR_COLORS, CHOICE_ENTRANCES, KIOSK_LANGUAGES, DISPLAY_LABELS, KIOSK_DISPLAYS, uiText, TILE_STYLES, TILE_LABELS,
  groupLook, PART_COLORS, PART_FOLLOWS, partColours, TEXT_SIZE_PARTS, TEXT_SIZE_STEP,
  pictureFit, PICTURE_FOCUS, PICTURE_BGS, PICTURE_SIZE_MIN, BANNER_SHAPES, BANNER_SIDE_MAX, BANNER_RATIO_MAX, bannerRatio,
  KIOSK_SCREENS, SCREEN_MIN, SCREEN_MAX, kioskZoom, kioskBox,
  DONE_MAIN, DONE_LINES, DONE_DEFAULT_LINES, doneLook, doneGaps, designWords,
} from '@shared/kiosk.js'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { AskRow, PepperStrip, usePepperProposal } from '@/components/ai/PepperAssist'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { PicturePick } from '@/components/media/PicturePick'
import { FontPicker } from '@/components/website-builder/FontPicker'
import { ColourPicker, useThemeColours, inkOn } from '@/components/ColourPicker'
import {
  Ask, Btn, Check, DateButton, EmptyPage, ErrorNote, Field, IconBtn, Modal, Note, NumberBox, Pick, Segmented, SortableRows, btnCls, inputCls,
} from '@/components/kit'
import { usePosVenue, usePosSetup, Fold, GoTo, Picks } from '@/components/pos/shared'
import { kioskDesign } from '@/components/pos/KiosksSection'
import { groupSays, ratioNote, showsOn } from '@/components/pos/kioskSetupWords'
import { useBrandFonts } from '@/components/website-builder/useBrandFonts'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { DesignerBar, freshCopy, useUndo } from '@/components/layout/designer'

const FONTS = [SYSTEM_FONT, ...KIOSK_FONTS]
// Screens the preview can try the design on (Try on): each upright, in the
// CSS px a browser reports. The kiosk is drawn as that screen would show it:
// laid out at its size divided by the zoom it gets (kioskZoom()), with bars
// where its shape differs (kioskBox()).
const TRY_ON = [
  { key: 'design', label: 'The screen it is made for' },
  { key: 'fhd', label: 'Full HD kiosk', short: 1080, long: 1920 },
  { key: 'tab16', label: '16:10 tablet', short: 800, long: 1280 },
  { key: 'tab43', label: '4:3 tablet', short: 768, long: 1024 },
  { key: 'phone', label: 'Phone', short: 412, long: 915 },
]
const TRY_KEY = 'maca_kiosk_preview_screen'
const ORIENT_KEY = 'maca_kiosk_preview'
const MENU_KEY = 'maca_kiosk_preview_menu' // 'live' | 'draft': which menu the preview shows
const MENU_VERSIONS = [{ value: 'live', label: 'The published menu' }, { value: 'draft', label: 'The menu with changes not live yet' }]
const menuNames = list => {
  const names = list.map(m => m.name)
  return names.length <= 2 ? names.join(' and ') : names.slice(0, 2).join(', ') + ' and ' + (names.length - 2) + ' more'
}
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

// The kiosk's own display fonts aren't in the website font list the font
// picker loads, so the page loads them itself.
const EXTRA_FONTS_HREF = 'https://fonts.googleapis.com/css2?' + Object.entries(KIOSK_EXTRA_FONTS)
  .map(([n, w]) => 'family=' + encodeURIComponent(n).replace(/%20/g, '+') + ':wght@' + w).join('&') + '&display=swap'

export const PRESETS = [
  { name: 'Fresh', colors: DESIGN_COLORS },
  { name: 'Red and gold', colors: { background: '#fff8ef', surface: '#ffffff', text: '#1f1a17', muted: '#6b625b', primary: '#c8102e', primary_text: '#ffffff', accent: '#ffc72c', accent_text: '#1f1a17' } },
  { name: 'Night', colors: { background: '#121212', surface: '#1f1f1f', text: '#f5f5f5', muted: '#a3a3a3', primary: '#ffc72c', primary_text: '#121212', accent: '#2f9e44', accent_text: '#ffffff' } },
  { name: 'Ocean', colors: { background: '#eef4f8', surface: '#ffffff', text: '#0f2233', muted: '#56687a', primary: '#0a5c8a', primary_text: '#ffffff', accent: '#ff7a59', accent_text: '#1b1b1b' } },
  { name: 'Plain', colors: { background: '#ffffff', surface: '#f4f4f5', text: '#111111', muted: '#5f5f66', primary: '#111111', primary_text: '#ffffff', accent: '#e4e4e7', accent_text: '#111111' } },
]

// Kiosk words are big, so WCAG's large-text level (3:1) is the line.
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16)
  const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => {
    const x = v / 255
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const CONTRAST_PAIRS = [
  ['text', 'background', 'Text on the page'],
  ['text', 'surface', 'Text on cards'],
  ['muted', 'surface', 'Quiet text on cards'],
  ['primary_text', 'primary', 'Button text on buttons'],
  ['accent_text', 'accent', 'Highlight text on highlights'],
]
// The bottom bar and the side menu, checked once either of a pair is set
// (until then they are the pairs above the other way round).
const PART_PAIRS = [
  ['bar_text', 'bar', 'Bottom bar text on the bottom bar'],
  ['rail_text', 'rail', 'Side menu text on the side menu'],
]

const DISPLAY_INFO = {
  grid: { icon: LayoutGrid, text: 'Picture tiles, several to a row. Good for most groups.' },
  list: { icon: List, text: 'One row per choice with a picture, words and price. Good for long names.' },
  slider: { icon: SlidersHorizontal, text: 'Big cards to swipe through, with a scale for choices that have a level (heat, size).' },
  wheel: { icon: Disc3, text: 'Choices round a wheel: turn it, flick it or press Spin. Fun for flavours.' },
}
const LEVEL_ICONS = [
  { value: 'flame', label: 'Flames', icon: Flame },
  { value: 'star', label: 'Stars', icon: Star },
  { value: 'dot', label: 'Dots', icon: CircleDot },
]
const TYPE_ICON_CHOICES = [
  { value: 'none', label: 'By its name', icon: Wand2 },
  { value: 'eat_in', label: 'Eat in', icon: UtensilsCrossed },
  { value: 'take_away', label: 'Take away', icon: ShoppingBag },
  { value: 'delivery', label: 'Delivery', icon: Bike },
]

// ── Small parts ─────────────────────────────────────────────────

function Thumb({ url, video, contain }) {
  return (
    <span className="w-16 h-12 rounded-md border bg-muted overflow-hidden shrink-0 flex items-center justify-center">
      {!url ? <ImageIcon className="w-4 h-4 text-muted-foreground" />
        : video ? <video src={url} muted preload="metadata" className="w-full h-full object-cover" />
          : <img src={url} alt="" draggable={false} className={cn('w-full h-full', contain ? 'object-contain' : 'object-cover')} />}
    </span>
  )
}

// View access: pictures can't be dropped either (a fieldset doesn't stop drops).
const LockedCtx = createContext(false)

// Pepper's "Write this" under each word box, while its panel is open: { paths
// (the boxes Pepper may write, designWords()), open (the box whose ask is
// open), setOpen, pepper, askBox(path, brief) }; null the rest of the time.
const PepperCtx = createContext(null)

/** The settings card a word box is in (the lock while Pepper writes one box). */
const panelOf = path => (/^(headline|question|type:)/.test(path) ? 'start'
  : /^(banner:|featured:|tile:)/.test(path) ? 'menu'
    : /^(counter_note|upsell_title)$/.test(path) ? 'checkout' : 'done')

const andList = xs => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1])

/** What Pepper wrote, for the strip: up to three boxes by name. */
function wroteWords(changed) {
  const names = (changed || []).map(c => c.name).filter(Boolean)
  if (!names.length) return ASSISTANT_NAME + ' wrote new words.'
  const more = names.length - 3
  return ASSISTANT_NAME + ' wrote ' + (more > 0 ? names.slice(0, 3).join(', ') + ' and ' + more + ' more' : andList(names)) + '.'
}

function useMedia(query) {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const change = () => setOn(mq.matches)
    change()
    mq.addEventListener('change', change)
    return () => mq.removeEventListener('change', change)
  }, [query])
  return on
}

/**
 * A word box with "Write this with Pepper" under it, and its ask once tapped.
 * Only for a box Pepper may write (path in PepperCtx's paths); anything else
 * is the box alone. The ask row stays usable while Pepper writes this box (its
 * Stop waiting), when the rest of the group is locked.
 */
function PepperBox({ path, what, children }) {
  const p = useContext(PepperCtx)
  if (!p || !p.paths.has(path)) return children
  const open = p.open === path
  const writing = p.pepper.writing
  return (
    <div className="space-y-2">
      {children}
      {!open ? (
        <Btn kind="quiet" className="-ml-3" onClick={e => { e.preventDefault(); p.setOpen(path) }} disabled={!!writing} aria-expanded={false} data-testid="kd-pepper-box" data-path={path}
          aria-label={'Write ' + what + ' with ' + ASSISTANT_NAME}>
          <Sparkles className="w-4 h-4" /> Write this with {ASSISTANT_NAME}
        </Btn>
      ) : (
        <div className="rounded-lg border bg-background p-3 space-y-2 pointer-events-auto" data-testid="kd-pepper-box-ask">
          <div className="flex items-center gap-2">
            <p className="flex-1 text-sm">{ASSISTANT_NAME} writes only this box. Nothing is kept until you save.</p>
            <IconBtn icon={X} label="Close" disabled={writing?.box === path} onClick={e => { e.preventDefault(); p.setOpen(null) }} data-testid="kd-pepper-box" data-path={path} />
          </div>
          <AskRow testId="kd-pepper-box-row" placeholder="e.g. friendlier, or shorter" writing={writing?.box === path} busy={!!writing}
            onStop={p.pepper.stop} onWrite={brief => p.askBox(path, brief)} />
        </div>
      )}
    </div>
  )
}

/** One of a few choices, each with what it does: options [{ value, label, text, icon, data }]. */
function ChoiceTiles({ value, options, onChange, testid }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {options.map(({ value: v, label, text, icon: Icon, data }) => {
        const on = value === v
        return (
          // kit-ok: a choice with its picture and what it does
          <button key={v} type="button" aria-pressed={on} onClick={() => onChange(v)} data-testid={testid} {...data}
            className={cn('rounded-xl border bg-background p-3 text-left flex flex-col gap-1 touch-manipulation min-h-[64px] disabled:opacity-60', on ? 'border-foreground ring-2 ring-foreground' : 'hover:bg-accent')}>
            <span className="flex items-center gap-2 text-sm font-semibold">{Icon && <Icon className="w-5 h-5 shrink-0" />}<span className="flex-1 min-w-0">{label}</span>{on && <Tick className="w-4 h-4 shrink-0" />}</span>
            {text && <span className="text-xs text-muted-foreground tabular-nums">{text}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** One picture from the Media library (or dropped from the computer). */
function ImagePick({ value, onChange, label = 'picture', contain, testId }) {
  const locked = useContext(LockedCtx)
  return (
    <div className="flex items-center gap-3 min-w-0" data-testid={testId}>
      <PicturePick url={value || null} onChange={onChange} scope="kiosk" size="wide" contain={contain} label={label} disabled={locked} />
      {!locked && <span className="text-xs text-muted-foreground">{value ? 'Tap to change it, or drop another on it.' : 'Tap to pick one, or drop one on it.'}</span>}
    </div>
  )
}

// How a banner, featured tile or start / reach picture fills its space
// (shared/kiosk.js pictureFit(), drawn by the kiosk's FitPicture).
const FIT_MODES = [
  { value: 'auto', label: 'As it suits', hint: 'Fills the space. A cut-out picture (see-through background) shows whole.' },
  { value: 'cover', label: 'Fill', hint: 'Fills the space and crops what doesn\'t fit. Pick the part to keep in view.' },
  { value: 'contain', label: 'Whole picture', hint: 'Shows all of it, nothing cropped. Pick where it sits, how big, and the colour round it.' },
]
const FOCUS_LABELS = {
  'top left': 'top left', top: 'top', 'top right': 'top right', left: 'left', center: 'centre',
  right: 'right', 'bottom left': 'bottom left', bottom: 'bottom', 'bottom right': 'bottom right',
}
const FIT_BG_LABELS = { none: 'None', surface: 'Cards', primary: 'Brand', accent: 'Highlights', text: 'Text' }
const BANNER_SHAPE_LABELS = { wide: 'Wide', short: 'Short', tall: 'Tall', picture: 'The picture\'s own', own: 'Your own' }
const BANNER_SHAPE_HINTS = {
  wide: 'A wide strip, 16 by 7.',
  short: 'A thin strip, 3 by 1: more of the menu shows below it.',
  tall: 'A deeper banner, 16 by 9.',
  picture: 'Each banner the shape of its own picture or video, so all of it fits: banners of different shapes change height as they take turns.',
  own: 'Your own width to height: any two whole numbers, like 4 by 1 for a thin strip, or a picture\'s size in pixels (1920 by 600). From square to ' + BANNER_RATIO_MAX + ' by 1.',
}

/** Set your own: the banner's width and height, with a sketch of the shape it makes. */
function BannerRatioEdit({ menu, onChange }) {
  const r = menu.banner_ratio
  const ratio = bannerRatio(menu)
  const note = ratioNote(r)
  return (
    <div className="mt-2 space-y-2" data-testid="kd-banner-ratio">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm inline-flex items-center gap-2">Width
          <NumberBox value={r.w} min={1} max={BANNER_SIDE_MAX} onChange={v => onChange({ ...r, w: v ?? r.w })} ariaLabel="Banner width" className="w-24" />
        </label>
        <span className="text-sm text-muted-foreground">by</span>
        <label className="text-sm inline-flex items-center gap-2">Height
          <NumberBox value={r.h} min={1} max={BANNER_SIDE_MAX} onChange={v => onChange({ ...r, h: v ?? r.h })} ariaLabel="Banner height" className="w-24" />
        </label>
        <span className="rounded-md border-2 border-dashed border-foreground/50 bg-background shrink-0" style={{ width: 120, aspectRatio: String(ratio) }}
          aria-hidden="true" data-testid="kd-banner-ratio-sketch" />
      </div>
      {note && <p className="text-xs text-amber-800" data-testid="kd-banner-ratio-note">{note}</p>}
    </div>
  )
}

/** "Whole picture, 80%, top" and the like. */
function fitSummary(v) {
  const f = pictureFit(v)
  const where = f.focus === 'center' ? 'centred' : FOCUS_LABELS[f.focus]
  if (f.mode === 'contain') return 'Whole picture' + (f.size < 100 ? ', ' + f.size + '%' : '') + ', ' + where
  if (f.mode === 'cover') return 'Fill the space, ' + where + ' in view'
  return 'As it suits' + (f.focus === 'center' ? '' : ', ' + where)
}

/** The fit of one picture: a summary that opens Fit, Position and, for a whole picture, Size and Behind it. */
function PictureFit({ value, onChange, colors, testId }) {
  const [open, setOpen] = useState(false)
  const f = pictureFit(value)
  const set = p => onChange({ ...f, ...p })
  const mode = FIT_MODES.find(x => x.value === f.mode)
  return (
    <div data-testid={testId}>
      <Btn onClick={() => setOpen(o => !o)} aria-expanded={open} className="max-w-full" data-testid={testId + '-toggle'}>
        <Crop className="w-4 h-4 shrink-0" />
        <span className="truncate">Fit: <span data-testid={testId + '-summary'}>{fitSummary(f)}</span></span>
        <ChevronDown className={cn('w-4 h-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </Btn>
      {open && (
        <div className="mt-2 rounded-lg border bg-background p-3 space-y-3">
          <Segmented value={f.mode} onChange={v => set({ mode: v })} options={FIT_MODES.map(x => ({ value: x.value, label: x.label }))} />
          <p className="text-xs text-muted-foreground">{mode.hint}</p>
          <div className="flex flex-wrap gap-4 items-start">
            <Field group label={f.mode === 'cover' ? 'Keep in view' : 'Place it'}>
              <div className="grid grid-cols-3 gap-1 w-max">
                {PICTURE_FOCUS.map(p => (
                  // kit-ok: nine places, drawn where they are
                  <button key={p} type="button" aria-pressed={f.focus === p} aria-label={FOCUS_LABELS[p]} title={FOCUS_LABELS[p]}
                    onClick={() => set({ focus: p })} data-testid={testId + '-focus'} data-focus={p}
                    className={cn('w-12 h-12 rounded-md border flex items-center justify-center touch-manipulation',
                      f.focus === p ? 'bg-foreground text-background border-foreground' : 'bg-background hover:bg-muted text-muted-foreground')}>
                    <span className="w-2.5 h-2.5 rounded-full bg-current" />
                  </button>
                ))}
              </div>
            </Field>
            {f.mode !== 'cover' && (
              <div className="flex-1 min-w-[180px] space-y-2">
                {f.mode === 'auto' && <p className="text-xs text-muted-foreground">For a picture that shows whole:</p>}
                <Field label={<>Size: <span data-testid={testId + '-size-value'}>{f.size}%</span></>}>
                  <input type="range" min={PICTURE_SIZE_MIN} max={100} step={5} value={f.size} aria-label="Size"
                    onChange={e => set({ size: Number(e.target.value) })} className="w-full h-12 touch-manipulation" data-testid={testId + '-size'} />
                </Field>
                <Field group label="Behind it">
                  <Segmented value={f.bg} onChange={v => set({ bg: v })} label="Behind it" options={PICTURE_BGS.map(b => ({
                    value: b, label: FIT_BG_LABELS[b], testid: testId + '-bg',
                    icon: b === 'none' ? undefined : () => <span className="w-4 h-4 rounded border border-black/20 shrink-0" style={{ background: colors?.[b] }} />,
                  }))} />
                </Field>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function ColourRow({ name, label, value, onChange }) {
  return <ColourPicker size="touch" label={label} value={value} onChange={onChange} clear={CLEAR_COLORS.includes(name)} testId={'kd-colour-' + name} />
}

// The website theme as a starting set: its colours, with black or white
// text on the buttons and highlights.
function websiteColours(theme) {
  const by = Object.fromEntries(theme.map(s => [s.key, s.hex]))
  if (!by.primary) return null
  const colors = { ...DESIGN_COLORS }
  for (const k of ['background', 'surface', 'text', 'muted', 'primary', 'accent']) if (by[k]) colors[k] = by[k]
  colors.primary_text = inkOn(colors.primary)
  colors.accent_text = inkOn(colors.accent)
  return { name: 'Website colours', colors }
}

/** Opens what: nothing, a section or a dish of this venue's menus. */
function LinkSelect({ value, onChange, setup, venueName }) {
  const sections = setup?.sections || []
  const items = setup?.items || []
  const menuName = id => setup?.menus?.find(m => m.id === id)?.name
  const manyMenus = (setup?.menus?.length || 0) > 1
  const v = value?.kind && value.kind !== 'none' && value.id ? value.kind + ':' + value.id : ''
  const known = !v || (value.kind === 'section' ? sections.some(s => s.id === value.id) : items.some(i => i.id === value.id))
  return (
    <Pick className="w-full" value={v} label="Opens"
      onChange={x => {
        const [kind, id] = x.split(':')
        onChange(kind ? { kind, id } : { kind: 'none', id: null })
      }}>
      <option value="">Opens nothing</option>
      {!known && <option value={v}>{value.kind === 'section' ? 'A section' : 'A dish'} not on {venueName || 'this venue'}'s menus</option>}
      {!!sections.length && (
        <optgroup label="Opens a section">
          {sections.map(s => <option key={s.id} value={'section:' + s.id}>{s.title}{manyMenus ? ' (' + menuName(s.menu_id) + ')' : ''}</option>)}
        </optgroup>
      )}
      {sections.map(s => {
        const list = items.filter(i => i.section_id === s.id)
        return list.length ? (
          <optgroup key={s.id} label={'Opens a dish: ' + s.title}>
            {list.map(i => <option key={i.id} value={'item:' + i.id}>{i.name}</option>)}
          </optgroup>
        ) : null
      })}
    </Pick>
  )
}

/** A select listing this venue's dishes by section, for adding one. */
function DishAdder({ setup, exclude, onAdd, label = 'Add a dish' }) {
  const sections = setup?.sections || []
  const items = (setup?.items || []).filter(i => !exclude.includes(i.id))
  return (
    <Pick className="w-full" value="" label={label} onChange={v => v && onAdd(v)} data-testid="kd-dish-adder">
      <option value="">{label}</option>
      {sections.map(s => {
        const list = items.filter(i => i.section_id === s.id)
        return list.length ? <optgroup key={s.id} label={s.title}>{list.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup> : null
      })}
    </Pick>
  )
}

/**
 * A group of settings; its row stays usable with View access. Opening one
 * closes the one before, and it comes to the top.
 */
// writing: Pepper is writing. 'all' locks the group's boxes; 'box' (the group
// holding the one box asked about) takes taps away from all but that box's ask
// row, so its Stop waiting works. Everything stays in place.
function Panel({ id, icon: Icon, title, says, open, onToggle, canManage, writing = null, children }) {
  const box = useRef(null)
  const was = useRef(open)
  useEffect(() => {
    if (open && !was.current) box.current?.scrollIntoView({ block: 'start' })
    was.current = open
  }, [open])
  return (
    <section ref={box} className="rounded-xl border bg-background overflow-hidden scroll-mt-2">
      {/* kit-ok: the whole row opens the group */}
      <button type="button" onClick={onToggle} aria-expanded={open} data-testid={'kd-panel-' + id}
        className="w-full flex items-center gap-3 px-4 min-h-[56px] py-2 section-head text-left touch-manipulation">
        <Icon className="w-5 h-5 shrink-0" />
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold">{title}</span>
          {says && !open && <span className="block text-xs font-normal text-muted-foreground">{says}</span>}
        </span>
        <ChevronDown className={cn('w-4 h-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <LockedCtx.Provider value={!canManage}>
          <ReadOnlyFieldset disabled={!canManage || writing === 'all'}>
            <div className={cn('p-4 space-y-5', writing === 'box' && 'pointer-events-none')} aria-busy={writing ? true : undefined}>{children}</div>
          </ReadOnlyFieldset>
        </LockedCtx.Provider>
      )}
    </section>
  )
}

const Quiet = ({ children, className, ...rest }) => <p {...rest} className={cn('text-sm text-muted-foreground', className)}>{children}</p>

// ── Panels ──────────────────────────────────────────────────────

// A See-through colour reads as whatever is behind it: the page.
function solidColours(colors) {
  const out = { ...colors }
  for (const k of CLEAR_COLORS) if (out[k] === 'transparent') out[k] = out.background
  return out
}

function BrandPanel({ d, set }) {
  const c = solidColours(d.brand.colors)
  // The bottom bar and side menu as they show (set, or what they follow).
  const parts = partColours(d.brand.colors)
  const partSolid = { ...parts, rail: parts.rail === 'transparent' ? c.background : parts.rail }
  const hasRail = d.menu.rail !== 'none'
  const poor = [
    ...CONTRAST_PAIRS.filter(([a, b]) => contrast(c[a], c[b]) < 3).map(([a, b, what]) => [what, contrast(c[a], c[b])]),
    ...PART_PAIRS.filter(([a, b]) => (d.brand.colors[a] || d.brand.colors[b]) && (a !== 'rail_text' || hasRail) && contrast(partSolid[a], partSolid[b]) < 3)
      .map(([a, b, what]) => [what, contrast(partSolid[a], partSolid[b])]),
  ]
  const theme = useThemeColours()
  const sets = useMemo(() => [websiteColours(theme), ...PRESETS].filter(Boolean), [theme])
  const locked = useContext(LockedCtx)
  return (
    <>
      {!locked && (
        <Field group label="The whole look" hint="Colours, fonts, corners and capitals from your logo or a photo and a few words.">
          <ThemeMakerButton target="kiosk" current={d.brand} onApply={kit => set('brand', b => kioskBrandFromKit(kit, b))} />
        </Field>
      )}
      <Field group label="Logo" hint="On the start screen and at the top of the menu. A PNG or SVG with a see-through background looks best.">
        <ImagePick value={d.brand.logo_url} onChange={v => set('brand', { logo_url: v })} label="logo" contain testId="kd-logo" />
      </Field>
      <Field group label="Colours" hint="Start from a set, then change any colour.">
        <div className="flex flex-wrap gap-2 mb-3">
          {sets.map(p => (
            <Btn key={p.name} onClick={() => set('brand', { colors: { ...p.colors } })} data-testid="kd-preset" className="pl-2">
              <span className="w-8 h-8 rounded-md overflow-hidden grid grid-cols-2 border shrink-0" aria-hidden="true">
                <span style={{ background: p.colors.primary }} /><span style={{ background: p.colors.accent }} />
                <span style={{ background: p.colors.background }} /><span style={{ background: p.colors.surface }} />
              </span>
              {p.name}
            </Btn>
          ))}
        </div>
        <div className="space-y-3">
          {Object.keys(DESIGN_COLORS).map(k => (
            <ColourRow key={k} name={k} label={COLOR_LABELS[k]} value={d.brand.colors[k]}
              onChange={v => set('brand', b => ({ colors: { ...b.colors, [k]: v } }))} />
          ))}
        </div>
      </Field>
      {poor.map(([what, ratio]) => (
        <Note key={what}>{what} is hard to read ({ratio.toFixed(1)} to 1). Make one of them lighter or darker.</Note>
      ))}
      <Field group label="Headings font">
        <FontPicker value={d.brand.font_heading} onChange={v => set('brand', { font_heading: v })} fonts={FONTS} />
      </Field>
      <Field group label="Text font">
        <FontPicker value={d.brand.font_body} onChange={v => set('brand', { font_body: v })} fonts={FONTS} />
      </Field>
      <Check label="Headings in capitals" checked={d.brand.heading_case === 'upper'}
        onChange={v => set('brand', { heading_case: v ? 'upper' : 'normal' })} />
      <Fold id="kd-parts" title="Bottom bar and side menu" says={d.brand.colors.bar || d.brand.colors.rail || d.brand.colors.bar_text || d.brand.colors.rail_text ? 'Their own colours' : 'They follow the colours above'}>
        <Quiet>
          Not set, the bottom bar takes the Text colour and the side menu the Cards colour, with their words in whichever of Page and Text
          reads better. A colour set or a theme starts them over. A dish&apos;s own page keeps its bar in the Cards colour.
        </Quiet>
        <div className="space-y-3" data-testid="kd-part-colours">
          {PART_COLORS.map(k => (
            <ColourPicker key={k} size="touch" label={COLOR_LABELS[k]} value={d.brand.colors[k]} optional
              placeholder={PART_FOLLOWS[k] ? 'Same as ' + COLOR_LABELS[PART_FOLLOWS[k]] : 'As it suits'}
              fallback={partSolid[k]} testId={'kd-colour-' + k}
              onChange={v => set('brand', b => ({ colors: { ...b.colors, [k]: v || null } }))} />
          ))}
          {!hasRail && <Quiet>This design has no side menu, so its colours don&apos;t show. It comes from Menu, under Sections down the side.</Quiet>}
        </div>
      </Fold>
      <Fold id="kd-sizes" title="Corners and text sizes" says={'Corners ' + d.brand.radius + ' px, ' + (TEXT_SIZE_PARTS.some(p => d.brand.text_sizes[p.key] !== 100) ? 'some text bigger or smaller' : 'text at its usual size')}>
        <Field label={'Rounded corners: ' + d.brand.radius + ' px'} hint="0 is square.">
          <input type="range" min={0} max={32} step={1} value={d.brand.radius} className="w-full h-12 touch-manipulation"
            onChange={e => set('brand', { radius: Number(e.target.value) })} />
        </Field>
        <TextSizes sizes={d.brand.text_sizes} onChange={patch => set('brand', { text_sizes: { ...d.brand.text_sizes, ...patch } })} />
      </Fold>
    </>
  )
}

/**
 * Text sizes (shared/kiosk.js TEXT_SIZE_PARTS): a slider per kind of text in
 * steps of 5%, 100% = the design's own size. The preview follows as they
 * move; nothing is kept until Save.
 */
function TextSizes({ sizes, onChange }) {
  const changed = TEXT_SIZE_PARTS.some(p => sizes[p.key] !== 100)
  return (
    <Field group label="Text sizes" hint="100% is the usual size. Body text also sets the dishes, choices and the order. Big buttons can crowd the bottom bar, so check the picture.">
      <div className="space-y-2" data-testid="kd-text-sizes">
        {TEXT_SIZE_PARTS.map(p => (
          <label key={p.key} className="flex items-center gap-3 touch-manipulation">
            <span className="w-24 shrink-0 text-sm">{p.label}</span>
            <input type="range" min={p.min} max={p.max} step={TEXT_SIZE_STEP} value={sizes[p.key]} className="flex-1 h-12 min-w-0 touch-manipulation"
              onChange={e => onChange({ [p.key]: Number(e.target.value) })} aria-label={p.label + ' size'} data-testid={'kd-text-size-' + p.key} />
            <span className="w-12 text-right text-sm tabular-nums" data-testid={'kd-text-size-' + p.key + '-value'}>{sizes[p.key]}%</span>
          </label>
        ))}
        {changed && (
          <Btn onClick={() => onChange(Object.fromEntries(TEXT_SIZE_PARTS.map(p => [p.key, 100])))} data-testid="kd-text-sizes-reset">All back to 100%</Btn>
        )}
      </div>
    </Field>
  )
}

function MediaList({ items, onChange, max, locked, colors }) {
  const [adding, setAdding] = useState(null) // 'image' | 'video'
  const patch = (id, p) => onChange(items.map(x => (x.id === id ? { ...x, ...p } : x)))
  return (
    <div className="space-y-2">
      {items.length > 0 && (
        <SortableRows items={items} locked={locked} onReorder={ids => onChange(ids.map(id => items.find(x => x.id === id)))}
          renderItem={m => (
            <div className="space-y-2 py-1" data-testid="kd-media">
              <div className="flex items-center gap-3">
                <Thumb url={m.url} video={m.type === 'video'} />
                <span className="flex-1 min-w-0 text-sm truncate">{m.type === 'video' ? 'Video' : 'Picture'}</span>
                {!locked && <IconBtn icon={X} label="Remove" onClick={() => onChange(items.filter(x => x.id !== m.id))} />}
              </div>
              <PictureFit value={m.fit} onChange={fit => patch(m.id, { fit })} colors={colors} testId="kd-media-fit" />
            </div>
          )} />
      )}
      {!locked && items.length < max && (
        <div className="flex flex-wrap gap-2">
          <Btn onClick={() => setAdding('image')}><ImageIcon className="w-4 h-4" /> Add a picture</Btn>
          <Btn onClick={() => setAdding('video')}><Video className="w-4 h-4" /> Add a video</Btn>
        </div>
      )}
      {adding && (
        <MediaLibraryModal open mode="picker" kind={adding} scope="kiosk" onClose={() => setAdding(null)}
          onPick={url => { onChange([...items, { id: newId('m'), type: adding, url }]); setAdding(null) }} />
      )}
    </div>
  )
}

function StartPanel({ s, d, set, setup, stream, canManage }) {
  const src = d.languages.source
  const types = (setup?.order_types || []).filter(t => t.is_active)
  const offered = new Set((stream?.order_types || []).filter(x => x.enabled).map(x => x.order_type_id))
  const setCard = (id, patch) => set('start', st => ({ type_cards: { ...st.type_cards, [id]: { ...(st.type_cards?.[id] || {}), ...patch } } }))
  return (
    <>
      <Field group label="Where the pictures go" hint={d.start.layout === 'full'
        ? 'They fill the screen, with the buttons at the bottom.'
        : 'Above the buttons on an upright screen, beside them on a wide one.'}>
        <Segmented value={d.start.layout} onChange={v => set('start', { layout: v })}
          options={[{ value: 'split', label: 'Apart from the buttons' }, { value: 'full', label: 'Behind the buttons' }]} />
      </Field>
      <Field group label="Pictures and videos" hint="They take turns, in this order. Videos play to the end with no sound. Up to 8.">
        <MediaList items={s.start.media || []} onChange={media => set('start', { media })} max={8} locked={!canManage} colors={d.brand.colors} />
      </Field>
      {d.start.media.length > 1 && (
        <Field label="Seconds for each picture">
          <NumberBox value={d.start.media_secs} min={3} max={30} onChange={v => set('start', { media_secs: v })} ariaLabel="Seconds per picture" />
        </Field>
      )}
      <Field label="Headline" hint="Leave it empty for the kiosk's own words, which come in every language. Your own are translated on Menu translations.">
        <PepperBox path="headline" what="the headline">
          <input className={inputCls} maxLength={60} value={s.start.headline || ''} placeholder={uiText(src, 'order_here')}
            onChange={e => set('start', { headline: e.target.value })} data-testid="kd-headline" />
        </PepperBox>
      </Field>
      <Field label="Question" hint="Above the order type buttons, when there is more than one.">
        <PepperBox path="question" what="the question">
          <input className={inputCls} maxLength={60} value={s.start.question || ''} placeholder={uiText(src, 'staying_or_going')}
            onChange={e => set('start', { question: e.target.value })} />
        </PepperBox>
      </Field>
      <Field group label="Order type buttons" hint="Which ones a kiosk offers comes from its revenue stream. Leave the words empty to use the order type's name.">
        {!types.length && <Quiet>No order types yet.</Quiet>}
        <div className="space-y-3">
          {types.map(t => {
            const card = s.start.type_cards?.[t.id] || {}
            const icon = d.start.type_cards[t.id]?.icon || 'none'
            return (
              <div key={t.id} className="rounded-xl border bg-background p-3 space-y-3" data-testid="kd-type-card">
                <p className="text-sm font-semibold">
                  {t.name}
                  {stream && !offered.has(t.id) && <span className="ml-2 text-xs font-normal text-muted-foreground">Not offered by {stream.name}</span>}
                </p>
                <PepperBox path={'type:' + t.id} what={'the ' + t.name + ' button'}>
                  <input className={inputCls} maxLength={40} value={card.label || ''} placeholder={t.name} aria-label={t.name + ' button words'}
                    onChange={e => setCard(t.id, { label: e.target.value })} />
                </PepperBox>
                <Segmented value={icon} onChange={v => setCard(t.id, { icon: v })} label={t.name + ' icon'} options={TYPE_ICON_CHOICES} />
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm">A picture instead of the icon</span>
                  <ImagePick value={d.start.type_cards[t.id]?.image_url || null} onChange={v => setCard(t.id, { image_url: v })} contain />
                </div>
              </div>
            )
          })}
        </div>
      </Field>
      <Check label="Allergens button" hint="Guests say what they avoid and their diets, and the menu marks what to check. The words at its top are the allergen notice, set on Allergen and diet tags."
        checked={d.start.show_allergens} onChange={v => set('start', { show_allergens: v })} />
    </>
  )
}

function LanguagesPanel({ d, set }) {
  const { source, enabled } = d.languages
  return (
    <>
      <Field label="Your menu is written in" hint="The words you type here too. Guests start in it.">
        <Pick className="w-full" value={source} data-testid="kd-source-lang" label="Your menu is written in"
          onChange={v => set('languages', l => ({ source: v, enabled: [...new Set([v, ...(l.enabled || [])])] }))}
          options={KIOSK_LANGUAGES.map(l => ({ value: l.code, label: l.name }))} />
      </Field>
      <Field group label="Languages guests can pick" hint="Shown as flags on the start screen when there is more than one. The kiosk's own words come in every language.">
        <Picks label="Languages guests can pick" testid="kd-lang" value={enabled}
          options={KIOSK_LANGUAGES.map(l => ({ value: l.code, label: l.name, data: { 'data-lang': l.code, disabled: l.code === source, title: l.code === source ? 'The language your menu is written in' : undefined } }))}
          onToggle={c => set('languages', x => ({ enabled: enabled.includes(c) ? (x.enabled || []).filter(y => y !== c) : [...(x.enabled || []), c] }))} />
      </Field>
      <Quiet>
        Your dishes, options and the words you type show as written until they are translated, on{' '}
        <GoTo to="/menus/translations">Menu translations</GoTo>.
      </Quiet>
    </>
  )
}

function BannerList({ items, onChange, setup, venueName, locked, colors }) {
  // The banner whose video is being picked from Media.
  const [picking, setPicking] = useState(null)
  const patch = (id, p) => onChange(items.map(x => (x.id === id ? { ...x, ...p } : x)))
  return (
    <div className="space-y-2">
      {items.length > 0 && (
        <SortableRows items={items} locked={locked} onReorder={ids => onChange(ids.map(id => items.find(x => x.id === id)))}
          renderItem={b => {
            const video = b.type === 'video'
            return (
              <div className="space-y-2 py-1" data-testid="kd-banner" data-type={video ? 'video' : 'image'}>
                <div className="flex items-center gap-2">
                  <div data-testid="kd-banner-type">
                    <Segmented value={video ? 'video' : 'image'} onChange={v => patch(b.id, { type: v })} disabled={locked}
                      options={[{ value: 'image', label: 'Picture' }, { value: 'video', label: 'Video' }]} />
                  </div>
                  <span className="flex-1" />
                  {!locked && <IconBtn icon={X} label="Remove this banner" onClick={() => onChange(items.filter(x => x.id !== b.id))} />}
                </div>
                {video ? (
                  <>
                    <div className="flex items-center gap-3 flex-wrap">
                      <Thumb url={b.video_url} video />
                      {!locked && (
                        <Btn onClick={() => setPicking(b.id)} data-testid="kd-banner-video">
                          <Video className="w-4 h-4" /> {b.video_url ? 'Change the video' : 'Pick a video'}
                        </Btn>
                      )}
                    </div>
                    {!b.video_url && <p className="text-xs text-amber-800">Pick a video, or this banner isn&apos;t kept.</p>}
                    <ImagePick value={b.image_url || null} onChange={v => patch(b.id, { image_url: v })} label="still picture" testId="kd-banner-still" />
                    <p className="text-xs text-muted-foreground">The still picture can be left out. It shows while the video starts, and if it can&apos;t play. Videos have no sound.</p>
                  </>
                ) : (
                  <>
                    <ImagePick value={b.image_url || null} onChange={v => patch(b.id, { image_url: v })} />
                    {!b.image_url && <p className="text-xs text-amber-800">Pick a picture, or this banner isn&apos;t kept.</p>}
                  </>
                )}
                <PepperBox path={'banner:' + b.id} what="this banner's words">
                  <input className={inputCls} maxLength={80} value={b.title || ''} placeholder={video ? 'Words over the video' : 'Words over the picture'} aria-label="Banner words"
                    onChange={e => patch(b.id, { title: e.target.value })} />
                </PepperBox>
                <LinkSelect value={b.link} onChange={link => patch(b.id, { link })} setup={setup} venueName={venueName} />
                <PictureFit value={b.fit} onChange={fit => patch(b.id, { fit })} colors={colors} testId="kd-banner-fit" />
              </div>
            )
          }} />
      )}
      {!locked && items.length < 10 && (
        <Btn onClick={() => onChange([...items, { id: newId('b'), type: 'image', image_url: null, video_url: null, title: '', link: { kind: 'none', id: null } }])}>
          <Plus className="w-4 h-4" /> Add a banner
        </Btn>
      )}
      {picking && (
        <MediaLibraryModal open mode="picker" kind="video" scope="kiosk" onClose={() => setPicking(null)}
          onPick={url => { patch(picking, { video_url: url }); setPicking(null) }} />
      )}
    </div>
  )
}

function FeaturedList({ items, onChange, setup, venueName, locked, colors }) {
  const patch = (id, p) => onChange(items.map(x => (x.id === id ? { ...x, ...p } : x)))
  return (
    <div className="space-y-2">
      {items.length > 0 && (
        <SortableRows items={items} locked={locked} onReorder={ids => onChange(ids.map(id => items.find(x => x.id === id)))}
          renderItem={f => (
            <div className="space-y-2 py-1" data-testid="kd-featured">
              <div className="flex items-center gap-2 flex-wrap">
                <ImagePick value={f.image_url || null} onChange={v => patch(f.id, { image_url: v })} />
                <span className="flex-1" />
                <Segmented value={f.size || 'normal'} onChange={v => patch(f.id, { size: v })}
                  options={[{ value: 'normal', label: 'Half' }, { value: 'wide', label: 'Full width' }]} />
                {!locked && <IconBtn icon={X} label="Remove this tile" onClick={() => onChange(items.filter(x => x.id !== f.id))} />}
              </div>
              <PepperBox path={'featured:' + f.id + ':title'} what="this tile's title">
                <input className={inputCls} maxLength={60} value={f.title || ''} placeholder="Title" aria-label="Tile title"
                  onChange={e => patch(f.id, { title: e.target.value })} />
              </PepperBox>
              <PepperBox path={'featured:' + f.id + ':subtitle'} what="this tile's second line">
                <input className={inputCls} maxLength={80} value={f.subtitle || ''} placeholder="Second line" aria-label="Tile second line"
                  onChange={e => patch(f.id, { subtitle: e.target.value })} />
              </PepperBox>
              <LinkSelect value={f.link} onChange={link => patch(f.id, { link })} setup={setup} venueName={venueName} />
              {f.image_url && <PictureFit value={f.fit} onChange={fit => patch(f.id, { fit })} colors={colors} testId="kd-featured-fit" />}
            </div>
          )} />
      )}
      {!locked && items.length < 12 && (
        <Btn onClick={() => onChange([...items, { id: newId('f'), image_url: null, title: '', subtitle: '', size: 'normal', link: { kind: 'none', id: null } }])}>
          <Plus className="w-4 h-4" /> Add a tile
        </Btn>
      )}
    </div>
  )
}

// Picture styles, set apart for dishes (Menu panel) and choices (Choices panel).
const Oval = ({ className }) => <Circle className={cn(className, 'scale-x-125')} />
const TILE_ICONS = { cards: Square, round: Circle, oval: Oval, hexagon: Hexagon, plain: ImageIcon }
const TILE_TEXT = {
  dishes: {
    cards: 'The photo on top of a card, the words under it.',
    round: 'Photos in circles, the words under them on the page. No cards.',
    oval: 'Photos in ovals, the words under them on the page. No cards.',
    hexagon: 'Hexagons that lock together like a honeycomb. Buttons, chips and cards across the kiosk take the hexagon look too.',
    plain: 'The whole picture as it is, straight on the page: no card, corners or shadow. Best with PNGs on a see-through background.',
  },
  choices: {
    cards: 'The photo on top of a card, the words under it.',
    round: 'Photos in circles, the words under them. No cards.',
    oval: 'Photos in ovals, the words under them. No cards.',
    hexagon: 'A grid of choices locks together like a honeycomb, even with only a few. The list, slider and wheel show hexagon photos.',
    plain: 'The whole picture as it is, no card or frame (the list and wheel thumbs too). A picked one glows round its outline. Best with PNGs on a see-through background.',
  },
  // Choices with Words only.
  words: {
    cards: 'The words on a card.',
    round: 'The words in a circle.',
    oval: 'The words in an oval.',
    hexagon: 'The words in hexagons that lock together like a honeycomb, even with only a few.',
    plain: 'The words alone on the page; a picked one is tinted.',
  },
}

const PictureStyle = ({ value, onChange, kind, testId }) => (
  <ChoiceTiles value={value} onChange={onChange} testid={testId}
    options={TILE_STYLES.map(k => ({ value: k, label: TILE_LABELS[k], icon: TILE_ICONS[k], text: TILE_TEXT[kind][k], data: { 'data-tiles': k } }))} />
)

function LayoutPanel({ d, set }) {
  const y = d.layout
  return (
    <>
      <Check label="Bar along the top" hint="Your logo, or the venue's name, and the language button. Without it the menu has more room and the language button is in the bottom bar."
        checked={y.header} onChange={v => set('layout', { header: v })} />
      <Field group label="Back and Start again" hint="In the bottom bar.">
        <Segmented value={y.icon_buttons ? 'icons' : 'words'} onChange={v => set('layout', { icon_buttons: v === 'icons' })}
          options={[{ value: 'words', label: 'Icon and words' }, { value: 'icons', label: 'Icons only' }]} />
        <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground" aria-hidden="true">
          <span className="h-10 px-3 rounded-lg bg-muted-foreground text-background inline-flex items-center gap-1.5 font-semibold"><ArrowLeft className="w-4 h-4" />{!y.icon_buttons && 'Back'}</span>
          <span className="h-10 px-3 rounded-lg border-2 border-foreground/40 inline-flex items-center gap-1.5 font-semibold text-foreground"><RotateCcw className="w-4 h-4" />{!y.icon_buttons && 'Start again'}</span>
        </div>
      </Field>
      <Field group label="Top of a dish's page" hint="On a wide screen the photo is always above the words.">
        <div data-testid="kd-hero">
          <Segmented value={y.hero} onChange={v => set('layout', { hero: v })}
            options={[{ value: 'beside', label: 'Photo beside the words' }, { value: 'stacked', label: 'Photo on top' }]} />
        </div>
        {y.hero === 'stacked' && (
          <div className="mt-2 space-y-2">
            <div className="flex items-center gap-2 flex-wrap" data-testid="kd-hero-image-align">
              <span className="text-sm w-14">Photo</span>
              <Segmented value={y.hero_image_align} onChange={v => set('layout', { hero_image_align: v })} options={ALIGN_OPTIONS} />
            </div>
            <div className="flex items-center gap-2 flex-wrap" data-testid="kd-hero-text-align">
              <span className="text-sm w-14">Words</span>
              <Segmented value={y.hero_text_align} onChange={v => set('layout', { hero_text_align: v })} options={ALIGN_OPTIONS} />
            </div>
            <HeroSketch image={y.hero_image_align} text={y.hero_text_align} />
          </div>
        )}
      </Field>
      <div data-testid="kd-hero-backdrop">
        <Check label="Shade behind the dish's photo"
          hint="Cut-out pictures all sit on the same quiet background, on the dish's page and in the order."
          checked={y.hero_backdrop} onChange={v => set('layout', { hero_backdrop: v })} />
      </div>
      <div data-testid="kd-combo-build">
        <Check label="Build a meal deal's picture from the picks"
          hint="Each part shows as it is picked, put together like a photo of the meal, the first one big in the middle. Without it the deal keeps its own photo."
          checked={y.combo_build} onChange={v => set('layout', { combo_build: v })} />
      </div>
      <div data-testid="kd-fly-to-order">
        <Check label="The picture flies into the order"
          hint="When a guest adds a dish its picture flies to the order button, which bounces. Without it the button only bounces. A screen set to reduce motion never shows it."
          checked={y.fly_to_order} onChange={v => set('layout', { fly_to_order: v })} />
      </div>
    </>
  )
}

const ALIGN_OPTIONS = [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]
const FLEX_ALIGN = { left: 'items-start text-left', center: 'items-center text-center', right: 'items-end text-right' }
const SELF_ALIGN = { left: 'self-start', center: 'self-center', right: 'self-end' }

// A small drawing of the dish page's top with the photo and the words where they'll go.
function HeroSketch({ image, text }) {
  return (
    <div className="rounded-lg border p-2 flex flex-col gap-1.5 max-w-[220px]" aria-hidden="true">
      <span className={cn('block w-20 h-12 rounded bg-muted-foreground/30', SELF_ALIGN[image])} />
      <span className={cn('flex flex-col gap-1', FLEX_ALIGN[text])}>
        <span className="block h-2.5 w-24 rounded bg-foreground/70" />
        <span className="block h-1.5 w-36 rounded bg-muted-foreground/40" />
        <span className="block h-2 w-10 rounded bg-primary/70" />
      </span>
    </div>
  )
}

/**
 * The section tiles page (no sections down the side): every section the
 * kiosk shows, in the design's order, each with a picture, words and a
 * width. Sections not listed yet follow in menu order.
 */
function SectionTilesList({ s, d, set, setup, locked }) {
  const off = new Set(d.menu.hidden_section_ids)
  const sections = (setup?.sections || []).filter(x => !off.has(x.id))
  const saved = (s.menu.section_tiles || []).filter(t => sections.some(x => x.id === t.section_id))
  const rows = [...saved, ...sections.filter(x => !saved.some(t => t.section_id === x.id)).map(x => ({ section_id: x.id, image_url: null, title: '', size: 'normal' }))]
    .map(t => ({ ...t, id: t.section_id }))
  const title = id => sections.find(x => x.id === id)?.title || 'Section'
  const save = list => set('menu', { section_tiles: list.map(({ id, ...t }) => t) })
  const patch = (id, p) => save(rows.map(x => (x.id === id ? { ...x, ...p } : x)))
  if (!rows.length) return <Quiet>No sections on this venue&apos;s menus yet.</Quiet>
  return (
    <SortableRows items={rows} locked={locked} onReorder={ids => save(ids.map(id => rows.find(x => x.id === id)))}
      renderItem={t => (
        <div className="space-y-2 py-1" data-testid="kd-section-tile" data-section={t.section_id}>
          <div className="flex items-center gap-2 flex-wrap">
            <ImagePick value={t.image_url || null} onChange={v => patch(t.id, { image_url: v })} />
            <span className="flex-1" />
            {d.layout.tiles !== 'hexagon' && d.layout.tiles !== 'round' && (
              <Segmented value={t.size || 'normal'} onChange={v => patch(t.id, { size: v })}
                options={[{ value: 'normal', label: 'Normal' }, { value: 'wide', label: 'Two wide' }]} />
            )}
          </div>
          <PepperBox path={'tile:' + t.section_id} what={'the ' + title(t.section_id) + ' tile'}>
            <input className={inputCls} maxLength={60} value={t.title || ''} placeholder={title(t.section_id)} aria-label={'Words on the ' + title(t.section_id) + ' tile'}
              onChange={e => patch(t.id, { title: e.target.value })} />
          </PepperBox>
          {!t.image_url && <p className="text-xs text-muted-foreground">With no picture it shows the section&apos;s own, or its first dish&apos;s.</p>}
        </div>
      )} />
  )
}

function SectionsShown({ setup, hidden, onChange }) {
  const menus = setup?.menus || []
  const sections = setup?.sections || []
  if (!sections.length) return <Quiet>No sections on this venue&apos;s menus yet.</Quiet>
  const off = new Set(hidden)
  return (
    <div className="space-y-3">
      {menus.map(m => {
        const list = sections.filter(s => s.menu_id === m.id)
        if (!list.length) return null
        return (
          <div key={m.id} className="space-y-1">
            <p className="text-sm font-semibold">{m.name}{!m.is_published && ' (hidden from guests)'}</p>
            {list.map(s => (
              <Check key={s.id} label={s.title} checked={!off.has(s.id)} testid="kd-section-shown"
                onChange={v => onChange(v ? hidden.filter(x => x !== s.id) : [...hidden, s.id])} />
            ))}
          </div>
        )
      })}
    </div>
  )
}

function MenuPanel({ s, d, set, setup, venueName, canManage }) {
  const m = d.menu
  return (
    <>
      <Field group label="Dish pictures" hint="On the menu, the dish's own page and the order. Choices have their own, under Choices.">
        <PictureStyle kind="dishes" value={d.layout.tiles} onChange={k => set('layout', { tiles: k })} testId="kd-tiles" />
      </Field>
      <Check label="Home page" hint="Where the menu opens, with your banners and tiles. It shows once it has at least one."
        checked={m.home} onChange={v => set('menu', { home: v })} />
      {m.home && (
        <>
          <Field group label="Banners" hint="Pictures or videos at the top of the home page, taking turns. Up to 10.">
            <BannerList items={s.menu.banners || []} onChange={banners => set('menu', { banners })} setup={setup} venueName={venueName} locked={!canManage} colors={d.brand.colors} />
          </Field>
          {m.banners.length > 0 && (
            <Field group label="Banner shape" hint={BANNER_SHAPE_HINTS[m.banner_shape] + ' A banner is never more than a third of the screen high: on a wide screen that is usually what decides.'}>
              <Segmented value={m.banner_shape} onChange={k => set('menu', { banner_shape: k })} label="Banner shape" testid="kd-banner-shape"
                options={BANNER_SHAPES.map(k => ({ value: k, label: BANNER_SHAPE_LABELS[k] }))} />
              {m.banner_shape === 'own' && <BannerRatioEdit menu={m} onChange={banner_ratio => set('menu', { banner_ratio })} />}
            </Field>
          )}
          {m.banners.length > 1 && (
            <Field label="Seconds for each picture banner" hint="A video plays to its end.">
              <NumberBox value={m.banner_secs} min={3} max={20} onChange={v => set('menu', { banner_secs: v })} ariaLabel="Seconds per picture banner" />
            </Field>
          )}
          <Field group label="Featured tiles" hint="Pictures with words under the banners, e.g. a deal or a new dish. Up to 12.">
            <FeaturedList items={s.menu.featured || []} onChange={featured => set('menu', { featured })} setup={setup} venueName={venueName} locked={!canManage} colors={d.brand.colors} />
          </Field>
        </>
      )}
      <Field group label="Sections down the side" hint={m.rail === 'none' ? 'The menu opens on a page of section tiles, under the home page\'s banners and tiles.' : null}>
        <Segmented value={m.rail} onChange={v => set('menu', { rail: v })}
          options={[{ value: 'images', label: 'With pictures' }, { value: 'text', label: 'Words only' }, { value: 'none', label: 'None, section tiles' }]} />
      </Field>
      {m.rail === 'none' && (
        <Field group label="Section tiles" hint="Drag them into order. Leave the words empty to show the section's name.">
          <SectionTilesList s={s} d={d} set={set} setup={setup} locked={!canManage} />
        </Field>
      )}
      <Field group label="Dishes per row" hint="As fits is two on an upright screen, three or four on a wide one.">
        <Segmented value={String(m.columns)} onChange={v => set('menu', { columns: v === 'auto' ? 'auto' : Number(v) })}
          options={[{ value: 'auto', label: 'As fits' }, { value: '2', label: '2' }, { value: '3', label: '3' }, { value: '4', label: '4' }]} />
      </Field>
      <Field group label="On each dish">
        <Check label="Descriptions" checked={m.show_descriptions} onChange={v => set('menu', { show_descriptions: v })} />
        <Check label="Calories" checked={m.show_calories} onChange={v => set('menu', { show_calories: v })} />
        <Check label="Dietary badges" hint="Vegan, vegetarian and the like." checked={m.show_tags} onChange={v => set('menu', { show_tags: v })} />
        <Check label="Quick add" hint="A + on dishes with nothing to choose, to add them without opening them."
          checked={m.quick_add} onChange={v => set('menu', { quick_add: v })} />
      </Field>
      <Fold id="kd-sections" title="Sections on the kiosk" says={m.hidden_section_ids.length ? m.hidden_section_ids.length + ' left off' : 'All of them'}>
        <Quiet>Untick a section to leave it off the kiosk. It stays on the tills and online. Which menus a kiosk shows comes from its revenue stream.</Quiet>
        <SectionsShown setup={setup} hidden={m.hidden_section_ids} onChange={ids => set('menu', { hidden_section_ids: ids })} />
      </Fold>
    </>
  )
}

// The parts of a choices' look an option group can have its own of
// (options.group_looks, shared/kiosk.js groupLook()); the group's own are
// its kiosk_<part> (Menus > Variant groups).
const LOOK_PARTS = [
  { key: 'display', label: 'Shown as', values: KIOSK_DISPLAYS.map(k => [k, DISPLAY_LABELS[k]]) },
  { key: 'tiles', label: 'Pictures', values: TILE_STYLES.map(k => [k, TILE_LABELS[k]]) },
  { key: 'pictures', label: 'Or words', values: [[true, 'With pictures'], [false, 'Words only']] },
  { key: 'entrance', label: 'Coming in', values: CHOICE_ENTRANCES.map(x => [x.key, x.label]) },
]
const lookLabel = (part, v) => part.values.find(x => x[0] === v)?.[1] || ''

/**
 * Option groups shown their own way in this design: pick the groups, then
 * for each what it changes. A part left on its default follows the group's
 * own look (Menus > Variant groups), else this design's settings above.
 */
function GroupLooks({ d, set, setup }) {
  const groups = setup?.option_groups || []
  const list = d.options.group_looks
  const byId = new Map(groups.map(g => [g.id, g]))
  const free = groups.filter(g => !list.some(x => x.group_id === g.id))
  // What a group shows without this design's own look for it.
  const plain = { ...d, options: { ...d.options, group_looks: [] } }
  const save = next => set('options', { group_looks: next })
  const change = (id, patch) => save(list.map(x => (x.group_id === id ? { ...x, ...patch } : x)))
  return (
    <Fold id="kd-group-looks" title="Option groups shown another way" says={list.length ? list.map(x => byId.get(x.group_id)?.name || 'one that has been deleted').join(', ') : 'None'}>
      <Quiet>Pick a group and say what changes. The rest stays as the group asks for on Dish options, or as set above.</Quiet>
      <div className="space-y-2" data-testid="kd-group-looks">
        {list.map(x => {
          const g = byId.get(x.group_id) || null
          const base = groupLook(plain, g)
          return (
            <div key={x.group_id} className="rounded-xl border bg-background p-3 space-y-2" data-testid="kd-group-look" data-group={x.group_id}>
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-muted-foreground shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold truncate">{g ? g.name : 'An option group that has been deleted'}</span>
                  {g?.display_name && <span className="block text-xs text-muted-foreground truncate">Guests see {g.display_name}</span>}
                </span>
                <IconBtn icon={X} onClick={() => save(list.filter(y => y.group_id !== x.group_id))} label={'Take ' + (g?.name || 'it') + ' off the list'} data-testid="kd-group-look-remove" />
              </div>
              <div className="space-y-1.5">
                {LOOK_PARTS.map(part => {
                  const own = g?.['kiosk_' + part.key] != null
                  return (
                    <label key={part.key} className="flex items-center gap-2 min-w-0">
                      <span className="w-20 shrink-0 text-sm">{part.label}</span>
                      <Pick className="flex-1 min-w-0" value={x[part.key] == null ? '' : String(x[part.key])} data-testid={'kd-group-look-' + part.key} label={part.label}
                        onChange={v => change(x.group_id, { [part.key]: v === '' ? null : part.values.find(y => String(y[0]) === v)[0] })}
                        options={[{ value: '', label: (own ? 'As the group: ' : 'As this design: ') + lookLabel(part, base[part.key]) }, ...part.values.map(([v, l]) => ({ value: String(v), label: l }))]} />
                    </label>
                  )
                })}
              </div>
            </div>
          )
        })}
        {!groups.length ? <Quiet>No option groups yet. They are made on Dish options.</Quiet> : free.length > 0 && (
          <Pick className="w-full" value="" data-testid="kd-group-look-add" label="Add an option group"
            onChange={v => v && save([...list, { group_id: v, display: null, tiles: null, pictures: null, entrance: null }])}
            options={[{ value: '', label: 'Add an option group' }, ...free.map(g => ({ value: g.id, label: g.name }))]} />
        )}
      </div>
    </Fold>
  )
}

function ChoicesPanel({ d, set, setup }) {
  return (
    <>
      <Field group label="How choices are shown" hint="For option groups and meal deal steps that don't pick their own.">
        <ChoiceTiles value={d.options.display} onChange={k => set('options', { display: k })} testid="kd-display"
          options={KIOSK_DISPLAYS.map(k => ({ value: k, label: DISPLAY_LABELS[k], text: DISPLAY_INFO[k].text, icon: DISPLAY_INFO[k].icon, data: { 'data-display': k } }))} />
      </Field>
      <Field group label="Choice pictures" hint="Dishes have their own, under Menu.">
        <PictureStyle kind={d.layout.option_pictures ? 'choices' : 'words'} value={d.layout.option_tiles} onChange={k => set('layout', { option_tiles: k })} testId="kd-option-tiles" />
        <div className="mt-2" data-testid="kd-option-pictures">
          <Segmented value={d.layout.option_pictures ? 'show' : 'words'} onChange={v => set('layout', { option_pictures: v === 'show' })}
            options={[{ value: 'show', label: 'With pictures' }, { value: 'words', label: 'Words only' }]} />
        </div>
        {!d.layout.option_pictures && (
          <p className="text-xs text-muted-foreground mt-1">The name, level and price show in the shape above. Cards show the description too.</p>
        )}
      </Field>
      <Field group label="Line up the choices" hint="For a grid or a honeycomb.">
        <div data-testid="kd-option-align">
          <Segmented value={d.layout.option_align} onChange={v => set('layout', { option_align: v })}
            options={[{ value: 'left', label: 'From the left' }, { value: 'center', label: 'Centred' }]} />
        </div>
      </Field>
      <Field group label="When the choices appear" hint="Open a dish on the kiosk beside this to see it.">
        <div data-testid="kd-entrance">
          <Segmented value={d.options.entrance} onChange={v => set('options', { entrance: v })}
            options={CHOICE_ENTRANCES.map(x => ({ value: x.key, label: x.label }))} />
        </div>
      </Field>
      <Field group label="Spin wheel">
        <Check label="Spin button" hint="It turns the wheel and stops on a choice at random."
          checked={d.options.wheel_spin} onChange={v => set('options', { wheel_spin: v })} />
        {d.options.wheel_spin && (
          <Check label="The spin picks the choice it stops on" hint="Without this the guest still taps Pick."
            checked={d.options.wheel_spin_picks} onChange={v => set('options', { wheel_spin_picks: v })} />
        )}
      </Field>
      <Field group label="Level marks" hint="On choices with a level, such as 1 to 5 for heat, set on Dish options.">
        <Segmented value={d.options.level_icon} onChange={v => set('options', { level_icon: v })} options={LEVEL_ICONS} label="Level marks" />
      </Field>
      <GroupLooks d={d} set={set} setup={setup} />
      <Quiet data-testid="kd-pick-photos-note">
        Picks shown on the dish&apos;s photo, split or small in the corner, are set on each option group (Dish options) and each meal deal step.
      </Quiet>
    </>
  )
}

function CheckoutPanel({ s, d, set, setup, canManage }) {
  const c = d.checkout
  const src = d.languages.source
  const itemName = id => setup?.items?.find(i => i.id === id)?.name
  const upsell = c.upsell_item_ids.map(id => ({ id }))
  return (
    <>
      <Field group label="How guests can pay">
        <Check label="By card on the kiosk" hint="The kiosk needs a card machine, picked in its settings on Kiosks."
          checked={c.pay_card} onChange={v => set('checkout', { pay_card: v })} />
        <Check label="At the counter" hint="The order goes to the tills' Counter list with its number, and staff take payment there."
          checked={c.pay_counter} onChange={v => set('checkout', { pay_counter: v })} />
        <Check label="With a gift voucher" hint="Guests scan or type a money voucher's code, and a card pays what is left. It shows where a voucher design can be spent on this venue's kiosks. Printed cards are taken at the counter."
          checked={c.pay_voucher} onChange={v => set('checkout', { pay_voucher: v })} />
        {c.pay_counter && (
          <Check label="The kitchen starts before they pay at the counter" hint={c.send_counter ? 'It gets the order as soon as it is placed.' : 'It gets the order when staff take payment.'}
            checked={c.send_counter} onChange={v => set('checkout', { send_counter: v })} />
        )}
      </Field>
      {c.pay_counter && (
        <Field label="What a guest paying at the counter reads" hint="With their order number. Leave it empty for the kiosk's own words.">
          <PepperBox path="counter_note" what="the pay at the counter note">
            <textarea className={cn(inputCls, 'h-auto py-2 min-h-[72px]')} maxLength={200} rows={2} value={s.checkout.counter_note || ''}
              placeholder={uiText(src, c.send_counter ? 'counter_note_sent' : 'counter_note')}
              onChange={e => set('checkout', { counter_note: e.target.value })} />
          </PepperBox>
        </Field>
      )}
      <Check label={'Ask "Anything else?"'} hint="Dishes offered before paying. One already in the order or sold out is left out."
        checked={c.upsell} onChange={v => set('checkout', { upsell: v })} />
      {c.upsell && (
        <>
          <Field label="Heading">
            <PepperBox path="upsell_title" what="the heading">
              <input className={inputCls} maxLength={60} value={s.checkout.upsell_title || ''} placeholder={uiText(src, 'anything_else')}
                onChange={e => set('checkout', { upsell_title: e.target.value })} />
            </PepperBox>
          </Field>
          <Field group label="Dishes to offer" hint="Up to 8. Drag them into order. Drinks, sides and desserts work well.">
            <div className="space-y-2">
              {upsell.length > 0 && (
                <SortableRows items={upsell} locked={!canManage} onReorder={ids => set('checkout', { upsell_item_ids: ids })}
                  renderItem={x => (
                    <div className="flex items-center gap-2" data-testid="kd-upsell">
                      <span className="flex-1 min-w-0 text-sm truncate">{itemName(x.id) || 'A dish not on this venue\'s menus'}</span>
                      {canManage && <IconBtn icon={X} label="Remove" onClick={() => set('checkout', { upsell_item_ids: c.upsell_item_ids.filter(i => i !== x.id) })} />}
                    </div>
                  )} />
              )}
              {canManage && c.upsell_item_ids.length < 8 && (
                <DishAdder setup={setup} exclude={c.upsell_item_ids} onAdd={id => set('checkout', { upsell_item_ids: [...c.upsell_item_ids, id] })} />
              )}
            </div>
          </Field>
        </>
      )}
      <Field group label="Number to type" hint={(c.number_kind === 'table'
        ? 'Guests sit down first and type the number on their table.'
        : 'Guests take a numbered tent from beside the kiosk, type its number and put it on their table.') + ' Only order types whose revenue stream asks for one ask it.'}>
        <Segmented value={c.number_kind} onChange={v => set('checkout', { number_kind: v })}
          options={[{ value: 'tent', label: 'Tent number' }, { value: 'table', label: 'Table number' }]} />
      </Field>
    </>
  )
}

// ── Order done ──────────────────────────────────────────────────
// The screen after paying (design.done; shared doneLook() / doneInfo()): what
// shows big and the lines under it, for every order type or for one type its
// own way, the design's message and the receipts on offer. Each order type
// the preview's revenue stream offers is listed with what that stream asks
// its guests (Store tech > Revenue streams), and what can't show because it
// isn't asked (doneGaps()). Show puts an example order of that type on the
// preview, held there while it's designed.

const ASK_WORDS = { off: 'not asked', ask: 'asked', required: 'must be given' }
const doneFieldLabel = (k, tentKind) => ({ auto: 'As it suits', number: 'Order number', tent: tentKind ? 'Tent number' : 'Table number', name: 'Customer name', type: 'Order type' }[k])

function DoneLookEditor({ look, follow, onChange, tentKind, messageRaw, src, testId, pepperPath, pepperWhat }) {
  const mains = [...(follow ? [null] : []), ...DONE_MAIN]
  const linesOwn = look.lines != null
  const lines = look.lines || []
  const toggleLine = k => {
    const next = lines.includes(k) ? lines.filter(x => x !== k) : [...lines, k]
    onChange({ lines: DONE_LINES.filter(x => next.includes(x)) })
  }
  return (
    <div className="space-y-3" data-testid={testId}>
      <Field group label="Big on the screen" hint={look.main === 'auto' || (!follow && look.main == null)
        ? 'The tent number when the guest typed one, or the order number.'
        : 'An order without one shows its order number instead.'}>
        <Segmented value={look.main ?? 'follow'} onChange={k => onChange({ main: k === 'follow' ? null : k })} testid={testId + '-main'}
          options={mains.map(k => ({ value: k ?? 'follow', label: k == null ? 'As for every type' : doneFieldLabel(k, tentKind) }))} />
      </Field>
      <Field group label="Under it" hint="Small lines, in this order. One the order hasn't got is left out.">
        {follow && <Check label="As for every type" checked={!linesOwn} onChange={v => onChange({ lines: v ? null : [...DONE_DEFAULT_LINES] })} />}
        {(!follow || linesOwn) && (
          <div data-testid={testId + '-lines'}>
            <Picks label="Under it" value={lines} onToggle={toggleLine} options={DONE_LINES.map(k => ({ value: k, label: doneFieldLabel(k, tentKind), data: { 'data-value': k } }))} />
          </div>
        )}
      </Field>
      <Field label="Message" hint={follow ? 'Leave it empty for the message for every type.' : 'Where to wait, or what happens next. It can be left empty.'}>
        <PepperBox path={pepperPath} what={pepperWhat}>
          <textarea className={cn(inputCls, 'h-auto py-2 min-h-[64px]')} maxLength={200} rows={2} value={messageRaw || ''} data-testid={testId + '-message'}
            placeholder={follow ? 'As for every type' : 'e.g. ' + uiText(src, 'paid_note')} onChange={e => onChange({ message: e.target.value })} />
        </PepperBox>
      </Field>
    </div>
  )
}

function gapWords(g, typeName, tentKind) {
  const what = g.key === 'name' ? 'a name' : tentKind ? 'a tent number' : 'a table number'
  return 'Guests ordering ' + typeName + ' aren\'t asked for ' + what + ', so ' + (g.big ? 'the order number shows big instead.' : 'that line is left out.')
}

function DonePanel({ s, d, set, setup, stream, onShow, dirty }) {
  const { canView: canSeeEmails } = usePermission('email_templates')
  const n = d.done
  const raw = s.done || {}
  const tentKind = d.checkout.number_kind !== 'table'
  const src = d.languages.source
  const types = (setup?.order_types || []).filter(t => t.is_active !== false)
  const offered = stream ? types.filter(t => (stream.order_types || []).some(x => x.order_type_id === t.id && x.enabled)) : types
  const askOf = t => {
    const x = (stream?.order_types || []).find(o => o.order_type_id === t.id)
    return { id: t.id, ask_name: x?.ask_name || 'off', ask_tent: x?.ask_tent || 'off' }
  }
  const rawTypes = Array.isArray(raw.types) ? raw.types : n.types
  const ownRow = id => n.types.find(x => x.order_type_id === id) || null
  const setType = (id, patch) => set('done', { types: rawTypes.map(x => (x?.order_type_id === id ? { ...x, ...patch } : x)) })
  const addType = id => set('done', { types: [...rawTypes, { order_type_id: id, main: null, lines: null, message: null }] })
  const dropType = id => set('done', { types: rawTypes.filter(x => x?.order_type_id !== id) })
  const away = n.types.filter(x => !offered.some(t => t.id === x.order_type_id))
  const typeName = id => (setup?.order_types || []).find(t => t.id === id)?.name || 'An order type'
  return (
    <>
      <Field label="Heading">
        <PepperBox path="thanks" what="the heading">
          <input className={inputCls} maxLength={60} value={s.checkout?.thanks || ''} placeholder={uiText(src, 'thank_you')}
            onChange={e => set('checkout', { thanks: e.target.value })} />
        </PepperBox>
      </Field>
      <div className="rounded-xl border bg-background p-3 space-y-3" data-testid="kd-done-all">
        <p className="text-sm font-semibold">Every order type</p>
        <DoneLookEditor look={n} tentKind={tentKind} src={src} messageRaw={raw.message} testId="kd-done-all"
          pepperPath="done_message" pepperWhat="the message" onChange={patch => set('done', patch)} />
      </div>
      <Field group label="Each order type" hint={'What guests are asked comes from the revenue stream' + (stream ? ', here ' + stream.name : '') + '.'}>
        <div className="space-y-2">
          {!offered.length && <Quiet>No order types are on for this revenue stream.</Quiet>}
          {offered.map(t => {
            const ask = askOf(t)
            const own = ownRow(t.id)
            const gaps = doneGaps(d, ask)
            const look = doneLook(d, t.id)
            const rawOwn = rawTypes.find(x => x?.order_type_id === t.id)
            return (
              <div key={t.id} className="rounded-xl border bg-background p-3 space-y-2" data-testid="kd-done-type" data-type={t.name}>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm flex-1 min-w-[120px]">{t.name}</span>
                  <Btn onClick={() => onShow(t.id)} title={'Show ' + t.name + ' on the kiosk beside this'} data-testid="kd-done-show"><Monitor className="w-4 h-4" /> Show</Btn>
                </div>
                <Quiet data-testid="kd-done-asks">
                  A name is {ASK_WORDS[ask.ask_name] || 'not asked'} and a {tentKind ? 'tent' : 'table'} number is {ASK_WORDS[ask.ask_tent] || 'not asked'}. Big: {doneFieldLabel(look.main, tentKind).toLowerCase()}.
                </Quiet>
                {gaps.map(g => <Note key={g.key}><span data-testid="kd-done-gap" data-key={g.key}>{gapWords(g, t.name, tentKind)}</span></Note>)}
                <Check label="Show it another way" checked={!!own}
                  onChange={v => (v ? addType(t.id) : dropType(t.id))} />
                {own && (
                  <DoneLookEditor look={own} follow tentKind={tentKind} src={src} messageRaw={rawOwn?.message} testId="kd-done-own"
                    pepperPath={'done_message:' + t.id} pepperWhat={'the ' + t.name + ' message'} onChange={patch => setType(t.id, patch)} />
                )}
              </div>
            )
          })}
          {away.map(x => (
            <div key={x.order_type_id} className="rounded-xl border border-dashed p-3 flex items-center gap-2 flex-wrap text-sm">
              <span className="flex-1 min-w-[160px]">{typeName(x.order_type_id)} has its own way too, but {stream ? stream.name + ' doesn\'t offer it' : 'isn\'t offered'}.</span>
              <Btn onClick={() => dropType(x.order_type_id)}><X className="w-4 h-4" /> Remove</Btn>
            </div>
          ))}
        </div>
      </Field>
      <Field group label="Receipts">
        <div className="space-y-2">
          <div data-testid="kd-done-print">
            <p className="text-sm mb-1">Printed, on the kiosk&apos;s receipt printer</p>
            <Segmented value={d.checkout.receipt} onChange={v => set('checkout', { receipt: v })}
              options={[{ value: 'off', label: 'None' }, { value: 'ask', label: 'Guest can print one' }, { value: 'always', label: 'Always' }]} />
          </div>
          <Check label="QR code for the receipt" hint="The guest scans it to see the receipt on their phone, for a year. An order paid at the counter shows as a bill until it is paid."
            checked={n.receipt_qr} onChange={v => set('done', { receipt_qr: v })} />
          <Check label="Email the receipt" hint="The guest can type their address on the kiosk, up to 3 times an order. Paid by card, it goes at once. Paid at the counter, it goes when the till takes payment. The address isn't kept afterwards."
            checked={n.receipt_email} onChange={v => set('done', { receipt_email: v })} />
          {canSeeEmails && (
            <Quiet data-testid="kd-done-email-design">
              Its words and look are the Kiosk receipt, on the Emails page.{' '}
              {/* Leaving with changes not saved would lose them: the link waits for Save. */}
              {dirty
                ? <span data-testid="kd-done-email-waiting">Save your changes here first to open it.</span>
                : (
                  <Link to="/email-templates?kind=kiosk.receipt"
                    className="inline-flex items-center gap-1 min-h-[48px] font-medium text-foreground underline underline-offset-2 touch-manipulation">
                    <Mail className="w-4 h-4" /> Open the Kiosk receipt
                  </Link>
                )}
            </Quiet>
          )}
        </div>
      </Field>
      <Field label="Seconds it stays" hint="5 to 120, then the start screen comes back. It waits while a guest types an email address.">
        <NumberBox value={d.behaviour.done_secs} min={5} max={120} onChange={v => set('behaviour', { done_secs: v })} ariaLabel="Seconds the order done screen shows" />
      </Field>
    </>
  )
}

function TimingPanel({ s, d, set, canManage }) {
  const h = d.behaviour
  return (
    <>
      <Field label="Seconds with no tap before it asks &quot;Still there?&quot;" hint="20 to 600. With no answer the order is cleared for the next guest.">
        <NumberBox value={h.idle_secs} min={20} max={600} onChange={v => set('behaviour', { idle_secs: v })} ariaLabel="Seconds before starting again" />
      </Field>
      <Field label="Seconds it waits for an answer" hint="5 to 60.">
        <NumberBox value={h.warn_secs} min={5} max={60} onChange={v => set('behaviour', { warn_secs: v })} ariaLabel="Seconds the question waits" />
      </Field>
      <Check label="Reach button" hint="A guest who can't reach the top of the screen brings everything down to the lower half."
        checked={h.reach} onChange={v => set('behaviour', { reach: v })} />
      {h.reach && (
        <Field group label="Above the kiosk while it's slid down" hint="Pictures or videos that fill the top part, taking turns. With none it shows your brand colour. Up to 4.">
          <div data-testid="kd-reach-media">
            <MediaList items={s.behaviour?.reach_media || []} onChange={reach_media => set('behaviour', { reach_media })} max={4} locked={!canManage} colors={d.brand.colors} />
          </div>
        </Field>
      )}
      <Check label="Record guests' visits" hint="For Kiosk reports, where a visit can be played back: the screens, dishes and buttons a guest touched, and for how long. Nothing they type is kept."
        checked={h.record_journeys} onChange={v => set('behaviour', { record_journeys: v })} />
    </>
  )
}

// ── Screen ──────────────────────────────────────────────────────
// The screen the design is made for (design.screen, shared/kiosk.js
// kioskBox() / kioskZoom()): its size, and what a screen of another shape
// does.

function ScreenPanel({ d, set }) {
  const sc = d.screen
  const preset = KIOSK_SCREENS.find(p => p.short === sc.short && p.long === sc.long)
  const [other, setOther] = useState(!preset)
  const pick = p => { setOther(false); set('screen', { short: p.short, long: p.long }) }
  const ok = v => v >= SCREEN_MIN && v <= SCREEN_MAX
  return (
    <>
      <Field group label="The screen it's made for" hint="Its size when it stands upright. The kiosk beside this is drawn at that size.">
        <div data-testid="kd-screen-size">
          <ChoiceTiles value={other ? 'other' : preset?.key} onChange={k => (k === 'other' ? setOther(true) : pick(KIOSK_SCREENS.find(p => p.key === k)))}
            options={[...KIOSK_SCREENS.map(p => ({ value: p.key, label: p.label, text: p.short + ' x ' + p.long, data: { 'data-testid': 'kd-screen-' + p.key } })),
              { value: 'other', label: 'Another size', text: 'Type it in', data: { 'data-testid': 'kd-screen-other' } }]} />
        </div>
        {other && (
          <div className="flex items-center gap-2 mt-2 flex-wrap" data-testid="kd-screen-custom">
            {/* A number takes effect once it's a size (typing 1080 passes through 1, 10, 108). */}
            <NumberBox value={sc.short} min={0} max={99999} ariaLabel="Width upright" onChange={v => ok(v) && set('screen', { short: v })} />
            <span className="text-sm">x</span>
            <NumberBox value={sc.long} min={0} max={99999} ariaLabel="Height upright" onChange={v => ok(v) && set('screen', { long: v })} />
            <span className="text-sm text-muted-foreground">wide by tall, {SCREEN_MIN} to {SCREEN_MAX}. A tablet counts fewer than its box says, often half.</span>
          </div>
        )}
      </Field>
      <Field group label="On a screen of another shape, such as a square tablet">
        <div data-testid="kd-screen-shape">
          <Segmented value={sc.shape} onChange={v => set('screen', { shape: v })}
            options={[{ value: 'keep', label: 'Keep this shape' }, { value: 'fill', label: 'Fill the screen' }]} />
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          {sc.shape === 'keep'
            ? 'It looks as designed, in the middle, with bars at the sides or above and below.'
            : 'It fills the whole screen, so the layout stretches and isn\'t quite as designed.'}
        </p>
      </Field>
      {sc.shape === 'keep' && (
        <Field group label="The bars">
          <div data-testid="kd-screen-bars">
            <Segmented value={sc.bars} onChange={v => set('screen', { bars: v })}
              options={[{ value: 'black', label: 'Black' }, { value: 'page', label: 'Page colour' }]} />
          </div>
        </Field>
      )}
      <Quiet>On a bigger or smaller screen it looks the same, only bigger or smaller. There is nothing to set on the screen itself. See it on other screens with Preview options, above the kiosk.</Quiet>
    </>
  )
}

// ── Preview ─────────────────────────────────────────────────────

function Preview({ designId, design, venueId, setup, streams, stream, onStream, show }) {
  const api = useApi()
  const [orientation, setOrientation] = useState(() => {
    try { return localStorage.getItem(ORIENT_KEY) === 'landscape' ? 'landscape' : 'portrait' } catch { return 'portrait' }
  })
  function turn(o) {
    setOrientation(o)
    try { localStorage.setItem(ORIENT_KEY, o) } catch { /* private mode */ }
  }
  // The published menu (what the kiosks show) or the menu with the changes
  // saved on the Menus page and not published yet (new photos, prices, dishes).
  const [menu, setMenu] = useState(() => {
    try { return localStorage.getItem(MENU_KEY) === 'draft' ? 'draft' : 'live' } catch { return 'live' }
  })
  function pickMenu(v) {
    setMenu(v)
    try { localStorage.setItem(MENU_KEY, v) } catch { /* private mode */ }
  }
  const link = useQuery({
    queryKey: ['kiosk-preview', designId, venueId, stream?.id || null, menu],
    queryFn: () => api.post(`/pos/kiosk-designs/${designId}/preview`, { venue_id: venueId, revenue_stream_id: stream?.id || null, menu }),
    enabled: !!venueId && !!setup,
    staleTime: 6 * 3600_000,
    refetchOnWindowFocus: false,
  })
  const url = link.data?.url
  const changed = link.data?.menus_changed || []
  const unpriced = link.data?.unpriced || []
  const origin = useMemo(() => { try { return new URL(url).origin } catch { return null } }, [url])

  // Messages go to the frame's own origin, as its 'kiosk.ready' came from it
  // (only our frame's window is listened to).
  const frame = useRef(null)
  const frameOrigin = useRef(null)
  const [ready, setReady] = useState(false)
  const latest = useRef(design)
  latest.current = design
  useEffect(() => {
    function onMessage(e) {
      if (!frame.current || e.source !== frame.current.contentWindow || e.data?.type !== 'kiosk.ready') return
      frameOrigin.current = e.origin
      setReady(true)
      e.source.postMessage({ type: 'kiosk.design', design: latest.current }, e.origin)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])
  // A frame that never says it's ready (the till address doesn't open, or
  // refuses to be framed) gets a note instead of a spinner for ever.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    setReady(false)
    setSlow(false)
    if (!url) return
    const t = setTimeout(() => setSlow(true), 15000)
    return () => clearTimeout(t)
  }, [url])
  const post = msg => { if (ready && frameOrigin.current) frame.current?.contentWindow?.postMessage(msg, frameOrigin.current) }
  useEffect(() => { post({ type: 'kiosk.design', design }) }, [design, ready]) // eslint-disable-line react-hooks/exhaustive-deps
  // Order done's Show: an example order of that type on the done screen.
  const shown = useRef(null)
  useEffect(() => {
    if (!show || !ready || shown.current === show.n) return
    shown.current = show.n
    post({ type: 'kiosk.show', screen: 'done', order_type_id: show.typeId })
  }, [show, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  // Try on: the design's screen, or how another screen would show it.
  const [tryOn, setTryOn] = useState(() => {
    try { const v = localStorage.getItem(TRY_KEY); return TRY_ON.some(t => t.key === v) ? v : 'design' } catch { return 'design' }
  })
  function pickTry(v) {
    setTryOn(v)
    try { localStorage.setItem(TRY_KEY, v) } catch { /* private mode */ }
  }
  const sc = design.screen
  const dev = TRY_ON.find(t => t.key === tryOn && t.short) || null
  const devW = dev ? (orientation === 'portrait' ? dev.short : dev.long) : null
  const devH = dev ? (orientation === 'portrait' ? dev.long : dev.short) : null
  const zoom = dev ? kioskZoom(devW, devH, sc) : 1
  // The frame is the window that screen would lay the page out in.
  const [W, H] = dev ? [Math.round(devW / zoom), Math.round(devH / zoom)] : (orientation === 'portrait' ? [sc.short, sc.long] : [sc.long, sc.short])
  const fit = kioskBox(W, H, sc)
  const tryNote = dev
    ? 'On a ' + dev.label.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase()).replace('full HD', 'Full HD') + ', ' + devW + ' x ' + devH + ', it is '
      + [zoom !== 1 ? 'drawn at ' + Math.round(zoom * 100) + '%' : 'its usual size', fit.bars ? (fit.w < W ? 'with bars at the sides' : 'with bars above and below') : sc.shape === 'fill' ? 'filling the screen' : 'the same shape'].join(', ')
      + '.'
    : 'Drawn as on the screen it is made for, ' + W + ' x ' + H + '.'
  const [options, setOptions] = useState(false)
  const box = useRef(null)
  const [scale, setScale] = useState(0.3)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setScale(Math.max(0.12, Math.min(1, (el.clientWidth - 32) / W, (el.clientHeight - 32) / H)))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [W, H])

  return (
    <div className="flex-1 min-h-0 min-w-0 flex flex-col">
      <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-2">
        <Btn onClick={() => post({ type: 'kiosk.restart' })}>Start screen</Btn>
        <Btn onClick={() => post({ type: 'kiosk.show', screen: 'menu' })}>Menu</Btn>
        <Btn onClick={() => post({ type: 'kiosk.show', screen: 'done', order_type_id: null })} data-testid="kd-show-done">Order done</Btn>
        <span className="flex-1" />
        <Btn kind="quiet" onClick={() => setOptions(o => !o)} aria-expanded={options} data-testid="kd-preview-options">
          <SlidersHorizontal className="w-4 h-4" /> Preview options <ChevronDown className={cn('w-4 h-4 transition-transform', options && 'rotate-180')} />
        </Btn>
      </div>
      {options && (
        <div className="shrink-0 mx-3 mb-2 rounded-xl border bg-background p-3 flex flex-wrap items-end gap-x-4 gap-y-3" data-testid="kd-preview-settings">
          <Field group label="The screen stands">
            <Segmented value={orientation} onChange={turn} label="Screen shape" options={[
              { value: 'portrait', label: 'Upright', icon: RectangleVertical, testid: 'kd-orient-portrait' },
              { value: 'landscape', label: 'Wide', icon: RectangleHorizontal, testid: 'kd-orient-landscape' }]} />
          </Field>
          <Field label="See it on">
            <Pick value={tryOn} onChange={pickTry} label="Try the design on a screen" data-testid="kd-try-on" options={TRY_ON.map(t => ({ value: t.key, label: t.label }))} />
          </Field>
          {streams.length > 1 && (
            <Field label="Ordering in">
              <Pick value={stream?.id || ''} onChange={onStream} label="Revenue stream for the preview" data-testid="kd-stream" options={streams.map(r => ({ value: r.id, label: r.name }))} />
            </Field>
          )}
          <Field label="With">
            <Pick value={menu} onChange={pickMenu} label="Which menu the preview shows" data-testid="kd-menu-version" options={MENU_VERSIONS} />
          </Field>
          <Btn onClick={() => link.refetch()} disabled={link.isFetching} title="Load the menu again, after changing it on the Menus page" data-testid="kd-reload">
            <RefreshCw className={cn('w-4 h-4', link.isFetching && 'animate-spin')} /> Load the menu again
          </Btn>
        </div>
      )}
      {link.data && (menu === 'draft' || changed.length > 0) && (
        <Note tone={menu === 'draft' ? 'due' : 'info'} className="shrink-0 mx-3 mb-2" testid="kd-menu-note">
          <span className="flex flex-wrap items-center gap-2">
            <span className="flex-1 min-w-[200px]">
              {menu === 'draft'
                ? (changed.length
                  ? 'This is ' + menuNames(changed) + ' with changes that aren\'t live. Kiosks show them once the menu is published.'
                  : 'Every menu change is live, so this is the published menu.')
                : menuNames(changed) + (changed.length === 1 ? ' has' : ' have') + ' changes that aren\'t live. This is the menu kiosks show now.'}
            </span>
            {menu === 'draft'
              ? <Btn className="text-foreground" onClick={() => pickMenu('live')} data-testid="kd-menu-live">Show the published menu</Btn>
              : <Btn className="text-foreground" onClick={() => pickMenu('draft')} data-testid="kd-menu-draft">Show the changes</Btn>}
          </span>
        </Note>
      )}
      {unpriced.length > 0 && (
        <Note className="shrink-0 mx-3 mb-2" testid="kd-unpriced">
          Not on the kiosk: {unpriced.slice(0, 6).map(d => d.name).join(', ')}{unpriced.length > 6 ? ' and ' + (unpriced.length - 6) + ' more' : ''}.
          {' '}{unpriced.length === 1 ? 'It has' : 'They have'} no price, and no option with one. Set a price on the Menus page and publish it.
        </Note>
      )}
      <p className="shrink-0 px-4 pb-1 text-xs text-muted-foreground" data-testid="kd-try-note">Use it like the kiosk: orders aren&apos;t sent. {tryNote}</p>
      <div ref={box} className="flex-1 min-h-0 flex items-center justify-center overflow-hidden p-4">
        {link.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
        {link.error && <div className="max-w-sm"><ErrorNote error={link.error} /></div>}
        {url && (
          <div className="relative shrink-0 rounded-xl overflow-hidden bg-black ring-[6px] ring-neutral-800 shadow-xl" style={{ width: W * scale, height: H * scale }}>
            <iframe ref={frame} key={url} src={url} title="Kiosk preview" data-testid="kd-preview"
              className="absolute left-0 top-0 border-0" style={{ width: W, height: H, transform: `scale(${scale})`, transformOrigin: '0 0' }} />
            {!ready && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/70 p-4 text-center">
                {slow
                  ? <p className="text-white text-sm max-w-[260px]">The kiosk hasn&apos;t started here. Check that its address opens in this browser: <span className="break-all">{origin}</span></p>
                  : <Loader2 className="w-6 h-6 animate-spin text-white" />}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Sharing (migration 187) ─────────────────────────────────────
// A lasting link for people outside the group: the design as saved, with one
// location's menu, at kiosk.<domain>/?kiosk_share=<token>. Making, moving and
// stopping it need Manage; anyone who can see the design can copy it.

function ShareDialog({ designId, share, dirty, venues, defaultVenueId, canManage, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [venueId, setVenueId] = useState(share?.venue_id || defaultVenueId || '')
  const [streamId, setStreamId] = useState(share?.revenue_stream_id || '')
  const [menu, setMenu] = useState(share?.menu || 'live')
  const [until, setUntil] = useState(share?.expires_at ? String(share.expires_at).slice(0, 10) : '')
  const [copied, setCopied] = useState(null) // 'yes' | 'no'
  const [confirm, setConfirm] = useState(null) // 'new' | 'stop'
  const { data: setup } = usePosSetup(venueId || null)
  const streams = (setup?.revenue_streams || []).filter(r => r.is_active)
  const done = () => { qc.invalidateQueries({ queryKey: ['kiosk-designs'] }); setConfirm(null) }
  const save = useMutation({
    mutationFn: () => api.put(`/pos/kiosk-designs/${designId}/share`, { venue_id: venueId, revenue_stream_id: streamId || null, menu, expires_on: until || null }),
    onSuccess: done,
  })
  const renew = useMutation({ mutationFn: () => api.post(`/pos/kiosk-designs/${designId}/share/new-link`, {}), onSuccess: done })
  const stop = useMutation({ mutationFn: () => api.delete(`/pos/kiosk-designs/${designId}/share`), onSuccess: done })
  const qr = useMemo(() => { try { return share?.url ? qrSvg(share.url, { margin: 2, title: 'QR code of the preview link' }) : '' } catch { return '' } }, [share?.url])
  const changed = share && (venueId !== share.venue_id || (streamId || null) !== (share.revenue_stream_id || null) || menu !== (share.menu || 'live')
    || (until || null) !== (share.expires_at ? String(share.expires_at).slice(0, 10) : null))
  const copy = async () => {
    try { await navigator.clipboard.writeText(share.url); setCopied('yes'); setTimeout(() => setCopied(null), 2000) } catch { setCopied('no') }
  }
  const today = new Date().toLocaleDateString('en-CA')
  const settings = (
    <div className="space-y-3">
      <Field label="With the menu and prices of">
        <Pick className="w-full" label="With the menu and prices of" value={venueId} onChange={v => { setVenueId(v); setStreamId('') }} disabled={!canManage} data-testid="kd-share-venue"
          options={[...(!venueId ? [{ value: '', label: 'Pick a venue' }] : []), ...venues.map(v => ({ value: v.id, label: v.name }))]} />
      </Field>
      {streams.length > 1 && (
        <Field label="Ordering in" hint="The revenue stream decides which menus and order types it shows.">
          <Pick className="w-full" label="Ordering in" value={streamId} onChange={setStreamId} disabled={!canManage} data-testid="kd-share-stream"
            options={[{ value: '', label: streams[0].name + ' (the first)' }, ...streams.slice(1).map(r => ({ value: r.id, label: r.name }))]} />
        </Field>
      )}
      <Field label="Showing" hint={menu === 'draft'
        ? 'Changes show as soon as they are saved on the Menus page, unfinished ones too.'
        : 'What the kiosks show now. A change shows once the menu is published.'}>
        <Pick className="w-full" label="Showing" value={menu} onChange={setMenu} disabled={!canManage} data-testid="kd-share-menu" options={MENU_VERSIONS} />
      </Field>
      <Field group label="Works until" hint="With no end date it works until you stop sharing.">
        <span className="flex flex-wrap items-center gap-2" data-testid="kd-share-until">
          {canManage ? <DateButton value={until} min={today} onChange={setUntil} label="Works until" placeholder="No end date" /> : <span className="text-sm">{until || 'No end date'}</span>}
          {until && canManage && <Btn kind="quiet" onClick={() => setUntil('')}>No end date</Btn>}
        </span>
      </Field>
    </div>
  )
  return (
    <Modal title="Share a preview" onClose={onClose} dirty={!!changed} testid="kd-share-dialog"
      footer={canManage && (!share || changed) ? (
        <>
          <Btn kind="main" busy={save.isPending} disabled={!venueId} onClick={() => save.mutate()} data-testid={share ? 'kd-share-save' : 'kd-share-make'}>{share ? 'Save changes' : 'Make a link'}</Btn>
          <Btn onClick={onClose}>Cancel</Btn>
          {save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}
        </>
      ) : null}>
      <p className="text-sm">
        A link anyone can open to try this kiosk, with no sign-in: a brand team, a partner or a designer. It shows the design as saved.
        Nothing is ordered or paid.
      </p>
      {share && (
        <>
          {share.expired && <Note>This link has run out. Pick a later end date, or none, and save.</Note>}
          {dirty && <Note>The changes you haven&apos;t saved aren&apos;t in it yet.</Note>}
          <div className="flex gap-3 items-start">
            <div className="flex-1 min-w-0 space-y-2">
              <input readOnly value={share.url} onFocus={e => e.target.select()} className={cn(inputCls, 'font-mono')} aria-label="Preview link" data-testid="kd-share-url" />
              <div className="flex flex-wrap gap-2">
                <Btn onClick={copy} data-testid="kd-share-copy">{copied === 'yes' ? <Tick className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied === 'yes' ? 'Copied' : 'Copy the link'}</Btn>
                <a href={share.url} target="_blank" rel="noopener" className={btnCls('plain')}><ExternalLink className="w-4 h-4" /> Open it</a>
              </div>
              {copied === 'no' && <p className="text-xs text-red-700" role="alert">This browser didn&apos;t copy it. Tap the link and copy it by hand.</p>}
              <p className="text-xs text-muted-foreground" data-testid="kd-share-stats">
                Opened {share.views} {share.views === 1 ? 'time' : 'times'}{share.last_viewed_at ? ', last on ' + new Date(share.last_viewed_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}.
                {share.created_at ? ' Made ' + new Date(share.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + (share.created_by ? ' by ' + share.created_by : '') + '.' : ''}
              </p>
            </div>
            {qr && <div className="w-24 h-24 shrink-0 rounded-lg border bg-white p-1" dangerouslySetInnerHTML={{ __html: qr }} />}
          </div>
        </>
      )}
      {share || canManage ? settings : <p className="text-sm">This design isn&apos;t shared. Someone who can change Store tech can make a link.</p>}
      {share && canManage && (
        confirm === 'new' ? (
          <div data-testid="kd-share-renew-confirm">
            <Ask title="Make a new link?" text="The one now stops working straight away, for everyone you sent it to." yes="Yes, make a new link" no="Keep this one"
              busy={renew.isPending} error={renew.error} onYes={() => renew.mutate()} onNo={() => setConfirm(null)} testid="kd-share-renew" />
          </div>
        ) : confirm === 'stop' ? (
          <div data-testid="kd-share-stop-confirm">
            <Ask title="Stop sharing?" text="The link stops working straight away." yes="Yes, stop sharing" no="Keep sharing"
              busy={stop.isPending} error={stop.error} onYes={() => stop.mutate()} onNo={() => setConfirm(null)} testid="kd-share-stop" />
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => { renew.reset(); setConfirm('new') }} data-testid="kd-share-renew">Make a new link</Btn>
            <Btn onClick={() => { stop.reset(); setConfirm('stop') }} data-testid="kd-share-stop">Stop sharing</Btn>
          </div>
        )
      )}
    </Modal>
  )
}

// ── Save as ─────────────────────────────────────────────────────

/**
 * Save the design the editor shows, changes not saved yet included, as a new
 * design under a new name (POST /pos/kiosk-designs, the same checks as
 * Save). The design open now stays as it was last saved and its kiosks keep
 * it; onSaved opens the new one. A share link belongs to the original, so
 * the new design isn't shared.
 */
function SaveAsDialog({ draft, design, savedName, dirty, onSaved, onClose }) {
  const api = useApi()
  const typed = draft.name.trim()
  // The name typed in the editor when it was changed, else the saved one with (copy).
  const [name, setName] = useState(() => (typed && typed !== savedName ? typed : (savedName || 'Kiosk design').slice(0, 73) + ' (copy)'))
  const create = useMutation({
    mutationFn: () => api.post('/pos/kiosk-designs', { name: name.trim(), settings: design }),
    onSuccess: onSaved,
  })
  const go = () => { if (name.trim() && !create.isPending) create.mutate() }
  return (
    <Modal title="Save as a new design" onClose={onClose} dirty={false} testid="kd-save-as-dialog"
      footer={<>
        <Btn kind="main" busy={create.isPending} disabled={!name.trim()} onClick={go} data-testid="kd-save-as-go">Save as a new design</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {create.error && <div className="basis-full"><ErrorNote error={create.error} /></div>}
      </>}>
      <p className="text-sm" data-testid="kd-save-as-note">
        It is saved as you see it here{dirty ? ', with the changes you haven\'t saved,' : ''} and opened.{' '}
        <strong>{savedName}</strong> stays as it was last saved, and so do its kiosks. Pick the new design for a kiosk in its settings, on Kiosks.
      </p>
      <Field label="Name of the new design">
        <input className={inputCls} maxLength={80} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') go() }} data-testid="kd-save-as-name" />
      </Field>
    </Modal>
  )
}

// ── Page ────────────────────────────────────────────────────────

// The first are what guests meet, in the order they meet it; the rest are set once.
const GROUPS = [
  { title: 'What guests see', panels: [
    { id: 'brand', title: 'Colours, logo and fonts', icon: Palette },
    { id: 'start', title: 'Start screen', icon: Home },
    { id: 'menu', title: 'Menu', icon: LayoutGrid },
    { id: 'choices', title: 'Choices', icon: Sparkles },
    { id: 'checkout', title: 'Paying', icon: CreditCard },
    { id: 'done', title: 'Order done', icon: PartyPopper },
    { id: 'languages', title: 'Languages', icon: Languages },
  ] },
  { title: 'Set once', panels: [
    { id: 'layout', title: 'Layout', icon: LayoutDashboard },
    { id: 'screen', title: 'Screen', icon: Monitor },
    { id: 'timing', title: 'Timing and access', icon: Timer },
  ] },
]
const PANEL_PARTS = {
  brand: BrandPanel, layout: LayoutPanel, screen: ScreenPanel, start: StartPanel, languages: LanguagesPanel,
  menu: MenuPanel, choices: ChoicesPanel, checkout: CheckoutPanel, done: DonePanel, timing: TimingPanel,
}

function KioskDesigner() {
  const { id } = useParams()
  // The group's own fonts (brand fonts): their @font-face rules on the page, for the canvas and the font lists.
  useBrandFonts()
  const navigate = useNavigate()
  const api = useApi()
  const qc = useQueryClient()
  const perm = usePermission('pos_setup')
  const { canManage } = perm
  const { venues, venueId, venue } = usePosVenue({ keepsWork: true })
  const { data: setup } = usePosSetup(venueId)
  const { data: designs, isLoading, error } = useQuery({ queryKey: ['kiosk-designs'], queryFn: () => api.get('/pos/kiosk-designs') })
  // Whether Pepper can write here (the chat's own status query; the kiosk demo says no).
  const { data: ai } = useQuery({ queryKey: ['ai-status'], queryFn: () => api.get('/ai/status'), staleTime: 60_000 })
  const wide = useMedia('(min-width: 1015px)')
  const row = designs?.find(x => x.id === id)

  const [draft, setDraft] = useState(null) // { name, settings } as typed
  const [pepperBusy, setPepperBusy] = useState(false)
  const saved = useRef(null)
  const [savedKey, setSavedKey] = useState('')
  const partsOf = x => ({ name: x.name.trim(), settings: normaliseDesign(x.settings) })
  const keyOf = x => JSON.stringify(partsOf(x))
  const loadedFor = useRef(null)
  const [openId, setOpenId] = useState(null) // the design the draft is of, for Undo
  const [others, setOthers] = useState(false) // someone else saved it under changes made here
  const now = useRef(null)
  now.current = draft
  const history = useUndo(draft, setDraft, { key: openId, off: !canManage || pepperBusy })
  useEffect(() => {
    if (!row) return
    const x = { name: row.name, settings: normaliseDesign(row.settings) }
    const has = () => { saved.current = x; setSavedKey(keyOf(x)) }
    if (loadedFor.current !== row.id) {
      loadedFor.current = row.id
      setOpenId(row.id)
      has()
      setDraft(x)
      setOthers(false)
      setBoxOpen(null)
      setStale(null)
      return
    }
    // A fresh copy waits while Pepper writes: its answer goes in only over the draft it was asked about.
    if (pepperBusy) return
    const how = freshCopy({ base: partsOf(saved.current), draft: partsOf(draft), fresh: partsOf(x) })
    if (how === 'same') return
    has()
    setOthers(how === 'theirs')
    if (how === 'take') { history.takeIn({ draft: partsOf(draft), fresh: partsOf(x) }, () => setDraft(x)); pepper.close() }
  }, [row, pepperBusy]) // eslint-disable-line react-hooks/exhaustive-deps

  const design = useMemo(() => (draft ? normaliseDesign(draft.settings) : null), [draft?.settings]) // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = !!draft && keyOf(draft) !== savedKey
  useUnsavedWork(canManage && dirty)
  // Read only while Pepper writes: its answer replaces the draft (a key typed
  // into a locked box changes nothing).
  const writingNow = useRef(false)
  const set = (part, patch) => {
    if (writingNow.current) return
    setDraft(x => {
      const cur = x.settings[part] || {}
      return { ...x, settings: { ...x.settings, [part]: { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) } } }
    })
  }

  const save = useMutation({
    mutationFn: sent => api.put('/pos/kiosk-designs/' + id, partsOf(sent)),
    onSuccess: (out, sent) => {
      const x = { name: out.name, settings: out.settings }
      saved.current = x
      setSavedKey(keyOf(x))
      setOthers(false)
      // As the server tidied it, unless something was changed while it was saving.
      if (now.current === sent && keyOf(sent) !== keyOf(x)) history.quietly(() => setDraft(x))
      qc.setQueryData(['kiosk-designs'], list => list?.map(d => (d.id === out.id ? { ...d, ...out } : d)))
      qc.invalidateQueries({ queryKey: ['kiosk-designs'] })
      qc.invalidateQueries({ queryKey: ['pos-setup'] })
      // Saved: Pepper's Undo ends. Translations of the words it wrote still hold the old words.
      setStale((pepper.done?.changed || []).some(c => c.translations?.length) || null)
      pepper.close()
      setPepperNote(null)
    },
  })
  function discard() {
    setDraft(JSON.parse(JSON.stringify(saved.current)))
    setOthers(false)
    save.reset()
    pepper.close()
    setPepperNote(null)
    setStale(null)
  }

  // Pepper's words: the design's id is the load key (Save as opens the new
  // design's own address). The ask posts the draft as it is on screen; the
  // proposal comes back as the next draft, never saved.
  const [pepperNote, setPepperNote] = useState(null)
  const [askOpen, setAskOpen] = useState(false)
  const [boxOpen, setBoxOpen] = useState(null) // the word box whose "Write this" ask is open
  const [stale, setStale] = useState(null)     // saved words Pepper wrote have translations to update
  const pepper = usePepperProposal({
    draft, setDraft, loadKey: id, loaded: loadedFor, setNote: setPepperNote,
    send: async (d, scope, { box = null, brief, fillEmpty = false }) => {
      const res = await api.post('/ai/kiosk-designs/' + id + '/words', { name: d.name, settings: d.settings, scope, box, brief, fill_empty: fillEmpty })
      return { next: { name: d.name, settings: res.proposal.settings }, changed: res.changed, notes: res.notes }
    },
  })
  writingNow.current = !!pepper.writing
  useEffect(() => { setPepperBusy(!!pepper.writing) }, [pepper.writing])
  // Undone past Pepper's words: its strip has nothing left to undo.
  useEffect(() => { if (pepper.done && draft === pepper.done.before) pepper.close() }, [draft]) // eslint-disable-line react-hooks/exhaustive-deps
  const canAsk = canManage && !!ai?.can_chat
  const askDesign = (brief, { fillEmpty }) => pepper.ask('design', { brief, fillEmpty }).then(done => {
    if (done) { setAskOpen(false); setStale(null) }
  })
  const askBox = (path, brief) => pepper.ask('box', { box: path, brief }).then(done => {
    if (done) { setBoxOpen(null); setStale(null) }
  })

  const [open, setOpen] = useState(null) // the group open
  const [pane, setPane] = useState('settings') // phones: one pane at a time
  const [streamId, setStreamId] = useState('') // the preview's revenue stream ('' = the first)
  const [sharing, setSharing] = useState(false)
  const [savingAs, setSavingAs] = useState(false)
  const [show, setShow] = useState(null) // { typeId, n }: Order done's Show, for the preview
  // Saved as a new design: list it at once (so the page has it to open), then open it.
  function savedAs(out) {
    qc.setQueryData(['kiosk-designs'], old => (old ? [...old.filter(x => x.id !== out.id), { ...out, share: null }] : old))
    qc.invalidateQueries({ queryKey: ['kiosk-designs'] })
    qc.invalidateQueries({ queryKey: ['pos-setup'] })
    setSavingAs(false)
    save.reset()
    navigate('/pos/kiosk-designs/' + out.id)
  }

  useEffect(() => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = EXTRA_FONTS_HREF
    document.head.appendChild(link)
    return () => link.remove()
  }, [])

  const back = () => navigate('/pos/kiosk-designs')

  if (isLoading) return <div className="p-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>
  if (error && !designs) return <div className="p-6 max-w-lg"><ErrorNote error={error} /></div>
  if (!row) {
    return (
      <div className="p-6 max-w-3xl">
        <EmptyPage icon={Palette} title="This design has gone" text="Someone deleted it since this page was opened."><Btn kind="main" onClick={back}>See the designs</Btn></EmptyPage>
      </div>
    )
  }
  if (!draft || !design) return null

  const problems = designProblems(design)
  const kiosks = (setup?.devices || []).filter(k => k.kind === 'kiosk' && !k.revoked_at && kioskDesign(setup, k)?.id === id)
  const kioskProblems = problems.length ? [] : kiosks.flatMap(k => designProblems(design, k.settings || {}).map(p => k.name + ': ' + p))
  // The preview orders as a kiosk using this design would (its stream decides
  // the menus and order types), else as the first stream.
  const streams = (setup?.revenue_streams || []).filter(r => r.is_active)
  const kioskStream = kiosks.map(k => k.settings?.revenue_stream_id).find(sid => streams.some(r => r.id === sid))
  const stream = streams.find(r => r.id === (streamId || kioskStream)) || streams[0] || null

  const onShow = typeId => { setShow({ typeId, n: Date.now() }); setPane('preview') }
  const panelProps = { s: draft.settings, d: design, set, setup, venueName: venue?.name, canManage, stream, onShow, dirty }
  // The boxes Pepper may write: designWords() with a button for every active order type, as the start card shows them.
  const writing = pepper.writing
  const pepperBoxes = canAsk && (askOpen || writing?.scope === 'box') ? {
    paths: new Set(designWords(design, { typeIds: (setup?.order_types || []).filter(t => t.is_active).map(t => t.id) }).map(w => w.path)),
    open: boxOpen, setOpen: setBoxOpen, pepper, askBox,
  } : null
  const lockOf = panelId => (!writing ? null : writing.scope === 'box' && panelOf(writing.box) === panelId ? 'box' : 'all')

  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="kiosk-designer">
      <DesignerBar name={draft.name.trim() || 'Kiosk design'} back="All kiosk designs" onBack={back} backTestid="kd-back" perm={perm}
        dirty={dirty} history={history} save={save} onSave={() => save.mutate(draft)} saveTestid="kd-save" saveOff={!draft.name.trim() || !!writing} onDiscard={discard} others={others && 'this design'}>
        <Btn className="md:hidden" onClick={() => setPane(p => (p === 'preview' ? 'settings' : 'preview'))} data-testid="kd-pane">{pane === 'preview' ? 'Settings' : 'Preview'}</Btn>
      </DesignerBar>
      {(writing?.scope === 'design' || pepper.done || pepperNote || (stale && !dirty)) && (
        <div className="shrink-0 px-4 office:px-6 pb-2 space-y-2" data-testid="kd-pepper-area">
          {pepperNote && (
            <Note tone={pepperNote.kind === 'error' ? 'late' : 'info'} testid="kd-pepper-note">
              <span className="flex items-center gap-2" role={pepperNote.kind === 'error' ? 'alert' : 'status'}>
                <span className="flex-1">{pepperNote.text}</span>
                <IconBtn icon={X} label="Close" onClick={() => setPepperNote(null)} />
              </span>
            </Note>
          )}
          <PepperStrip key={pepper.done?.id ?? 'pepper'} pepper={pepper} wide={wide} testId="kd-pepper" waitScope="design"
            summary={wroteWords} saveLine="Saving changes every kiosk that shows this design straight away." />
          {stale && !dirty && !pepper.done && (
            <Note tone="info" testid="kd-pepper-translations">
              <span className="flex items-center gap-2" role="status">
                <span className="flex-1">
                  Saved. Some of the words {ASSISTANT_NAME} wrote have translations that still hold the old words. Put them right on{' '}
                  <Link to="/menus/translations" className="inline-flex items-center min-h-[48px] font-medium underline underline-offset-2 touch-manipulation">Menu translations</Link>.
                </span>
                <IconBtn icon={X} label="Close" onClick={() => setStale(null)} />
              </span>
            </Note>
          )}
        </div>
      )}
      {sharing && <ShareDialog designId={id} share={row.share} dirty={dirty} venues={venues} defaultVenueId={venueId} canManage={canManage} onClose={() => setSharing(false)} />}
      {savingAs && canManage && (
        <SaveAsDialog draft={draft} design={design} savedName={saved.current?.name || row.name} dirty={dirty}
          onSaved={savedAs} onClose={() => setSavingAs(false)} />
      )}

      <div className="flex-1 min-h-0 flex">
        <div className={cn('md:w-[360px] lg:w-[420px] xl:w-[460px] shrink-0 overflow-y-auto w-full', pane !== 'settings' && 'max-md:hidden')}>
          <div className="px-4 office:px-6 pt-1 pb-10 space-y-3">
            <div className="space-y-2">
              <ReadOnlyFieldset disabled={!canManage || !!writing}>
                <Field label="Name of the design" hint={showsOn(kiosks)}>
                  <input className={inputCls} maxLength={80} value={draft.name} onChange={e => setDraft(x => ({ ...x, name: e.target.value }))} data-testid="kd-name" />
                </Field>
              </ReadOnlyFieldset>
              <div className="flex flex-wrap gap-2">
                <Btn onClick={() => setSharing(true)} data-testid="kd-share"><Share2 className="w-4 h-4" /> {row.share ? 'Preview shared' : 'Share a preview'}</Btn>
                {canManage && <Btn onClick={() => setSavingAs(true)} disabled={save.isPending || !!writing} data-testid="kd-save-as"><Copy className="w-4 h-4" /> Save as a new design</Btn>}
                {canAsk && !askOpen && <Btn onClick={() => setAskOpen(true)} disabled={!!writing} data-testid="kd-pepper-open"><Sparkles className="w-4 h-4" /> Write the words with {ASSISTANT_NAME}</Btn>}
              </div>
            </div>
            {canAsk && askOpen && (
              <div className="rounded-xl border bg-background p-3 space-y-2" data-testid="kd-pepper-ask">
                <div className="flex items-start gap-2">
                  <p className="flex-1 text-sm font-semibold pt-3">Write the words with {ASSISTANT_NAME}</p>
                  <IconBtn icon={X} label="Close" onClick={() => { setAskOpen(false); setBoxOpen(null) }} disabled={!!writing} />
                </div>
                <Quiet>
                  {ASSISTANT_NAME} writes every box that has words in it. For one box only, open its group below and tap Write this with {ASSISTANT_NAME} under it.
                  Nothing is kept until you save.
                </Quiet>
                <AskRow testId="kd-pepper-row" fillTick writing={writing?.scope === 'design'} busy={!!writing}
                  placeholder="e.g. friendlier, or words for a breakfast kiosk" onWrite={askDesign} />
              </div>
            )}
            {[...problems, ...kioskProblems].map(p => <Note key={p}>{p}</Note>)}
            <PepperCtx.Provider value={pepperBoxes}>
              {GROUPS.map(g => (
                <div key={g.title} className="space-y-2 pt-3">
                  <h2 className="text-base font-extrabold">{g.title}</h2>
                  {g.panels.map(p => {
                    const Part = PANEL_PARTS[p.id]
                    return (
                      <Panel key={p.id} id={p.id} icon={p.icon} title={p.title} says={groupSays(p.id, design)}
                        open={open === p.id} onToggle={() => setOpen(o => (o === p.id ? null : p.id))} canManage={canManage} writing={lockOf(p.id)}>
                        <Part {...panelProps} />
                      </Panel>
                    )
                  })}
                </div>
              ))}
            </PepperCtx.Provider>
          </div>
        </div>
        <div className={cn('flex-1 min-w-0 flex bg-ground md:rounded-tl-2xl', pane !== 'preview' && 'max-md:hidden')}>
          {venueId
            ? <Preview designId={id} design={design} venueId={venueId} setup={setup} streams={streams} stream={stream} onStream={setStreamId} show={show} />
            : <p className="m-auto text-sm text-muted-foreground p-6">Add a venue to see the kiosk here.</p>}
        </div>
      </div>
    </div>
  )
}

export default inRole('pos_setup', 'Kiosk designer', KioskDesigner)
