// src/pages/KioskDesigner.jsx
//
// One self-order kiosk design (Store tech > Kiosk designer > Edit;
// /pos/kiosk-designs/:id, opened from Store tech > Kiosk designer; docs/POS.md section 10). Settings on the left in
// folding cards; on the right the kiosk app itself in a frame
// (pos.<domain>/?kiosk_preview=<signed link>, from
// POST /pos/kiosk-designs/:id/preview). The frame shows the unsaved design as
// it changes: once it says 'kiosk.ready' the page posts the design to it
// ('kiosk.design') after every change. The preview never sends an order.
// Explicit Save (PUT /pos/kiosk-designs/:id) and Discard. normaliseDesign()
// (shared/kiosk.js) checks every value here, in the frame and in the API.
//
// Text fields edit the raw draft (so a space typed at the end stays while
// typing); everything else reads the normalised design, which is what the
// kiosk gets and what Save stores.
//
// Pepper writes the words (the Pepper in the designers spec, 2.2): "Write
// the kiosk's words with Pepper" at the top of the settings, and a button
// beside each word box (PepperBox) for that one box. The answer from
// POST /ai/kiosk-designs/:id/words (shared/kioskAssist.js decides what may
// change) goes into the draft as unsaved changes with Undo
// (usePepperProposal(), components/ai/PepperAssist.jsx); only Save saves.
// The design's id is the load key, and Save and Discard close the strip.
// While Pepper writes the settings are read only and Save is off.

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, Loader2, Save, RotateCcw, Palette, Home, Languages, LayoutGrid, List, SlidersHorizontal,
  Disc3, CreditCard, Timer, ChevronDown, Image as ImageIcon, Video, Plus, X, UtensilsCrossed,
  ShoppingBag, Bike, Sparkles, AlertTriangle, Flame, Star, CircleDot, RectangleVertical,
  RectangleHorizontal, Wand2, BookOpen, LayoutDashboard, Hexagon, Circle, Square, Share2, Copy, Check, ExternalLink,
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
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { PicturePick } from '@/components/media/PicturePick'
import { FontPicker } from '@/components/website-builder/FontPicker'
import { ColourPicker, useThemeColours, inkOn } from '@/components/ColourPicker'
import {
  usePosVenue, usePosSetup, VenueSelect, Field, inputCls, ErrorNote, Segmented, SortableRows, Toggle, NumberBox, Btn,
} from '@/components/pos/shared'
import { kioskDesign } from '@/components/pos/KiosksSection'
import { useBrandFonts } from '@/components/website-builder/useBrandFonts'

const FONTS = [SYSTEM_FONT, ...KIOSK_FONTS]
// Screens the preview can try the design on (Try on): each upright, in the
// CSS px a browser reports. The kiosk is drawn as that screen would show it:
// laid out at its size divided by the zoom it gets (kioskZoom()), with bars
// where its shape differs (kioskBox()).
const TRY_ON = [
  { key: 'design', label: 'The design\'s screen' },
  { key: 'fhd', label: 'Full HD kiosk', short: 1080, long: 1920 },
  { key: 'tab16', label: '16:10 tablet', short: 800, long: 1280 },
  { key: 'tab43', label: '4:3 tablet', short: 768, long: 1024 },
  { key: 'phone', label: 'Phone', short: 412, long: 915 },
]
const TRY_KEY = 'maca_kiosk_preview_screen'
const ORIENT_KEY = 'maca_kiosk_preview'
const MENU_KEY = 'maca_kiosk_preview_menu' // 'live' | 'draft': which menu the preview shows
const MENU_VERSIONS = [['live', 'Published menu'], ['draft', 'Menu with unpublished changes']]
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
  { value: 'none', label: 'From the name', icon: Wand2 },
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

function IconBtn({ onClick, title, children, testId }) {
  return (
    <button type="button" onClick={onClick} title={title} aria-label={title} data-testid={testId}
      className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground touch-manipulation disabled:opacity-50">
      {children}
    </button>
  )
}

// View access: pictures can't be dropped either (a fieldset doesn't stop drops).
const LockedCtx = createContext(false)

// Pepper's "Write this" beside each word box: { paths (the boxes Pepper may
// write, designWords()), open (the box whose ask is open), setOpen, pepper,
// askBox(path, brief) }; null when the person can't ask.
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
 * A word box with "Write this with Pepper" beside it (a 48 px button), and
 * its ask under it once tapped. Only for a box Pepper may write (path in
 * PepperCtx's paths); anything else is the box alone. The ask row stays
 * usable while Pepper writes this box (its Stop waiting), when the rest of
 * the card is locked.
 */
function PepperBox({ path, what, children }) {
  const p = useContext(PepperCtx)
  if (!p || !p.paths.has(path)) return children
  const open = p.open === path
  const writing = p.pepper.writing
  const label = 'Write ' + what + ' with ' + ASSISTANT_NAME
  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">{children}</div>
        <button type="button" onClick={() => p.setOpen(open ? null : path)} disabled={!!writing} aria-expanded={open}
          aria-label={label} title={label} data-testid="kd-pepper-box" data-path={path}
          className={cn('w-12 h-12 shrink-0 inline-flex items-center justify-center rounded-lg border touch-manipulation disabled:opacity-50',
            open ? 'bg-primary/10 border-primary/40 text-primary' : 'bg-background hover:bg-muted')}>
          <Sparkles className="w-4 h-4" />
        </button>
      </div>
      {open && (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-2 space-y-1 pointer-events-auto" data-testid="kd-pepper-box-ask">
          <p className="text-xs font-medium">Write this with {ASSISTANT_NAME}</p>
          <p className="text-[11px] text-muted-foreground">Only this box changes, empty or not. Nothing is saved until you press Save.</p>
          <AskRow testId="kd-pepper-box-row" placeholder="e.g. friendlier, or shorter" writing={writing?.box === path} busy={!!writing}
            onStop={p.pepper.stop} onWrite={brief => p.askBox(path, brief)} />
        </div>
      )}
    </div>
  )
}

/** One picture from the Media library (or dropped from the computer). */
function ImagePick({ value, onChange, label = 'picture', contain, testId }) {
  const locked = useContext(LockedCtx)
  return (
    <div className="flex items-center gap-3 min-w-0" data-testid={testId}>
      <PicturePick url={value || null} onChange={onChange} scope="kiosk" size="wide" contain={contain} label={label} disabled={locked} />
      {!locked && <span className="text-[11px] text-muted-foreground">{value ? 'Tap to change it, or drop another on it.' : 'Tap to pick one from Media, or drop one on it.'}</span>}
    </div>
  )
}

// How a banner, featured tile or start / reach picture fills its space
// (shared/kiosk.js pictureFit(), drawn by the kiosk's FitPicture).
const FIT_MODES = [
  { value: 'auto', label: 'Automatic', hint: 'Fills the space; a picture with a see-through background (a cut-out PNG logo) shows whole.' },
  { value: 'cover', label: 'Fill', hint: 'Fills the space and crops what doesn\'t fit. Pick the part to keep in view.' },
  { value: 'contain', label: 'Whole picture', hint: 'Shows all of it, nothing cropped. Pick where it sits, how big, and the colour round it.' },
]
const FOCUS_LABELS = {
  'top left': 'top left', top: 'top', 'top right': 'top right', left: 'left', center: 'centre',
  right: 'right', 'bottom left': 'bottom left', bottom: 'bottom', 'bottom right': 'bottom right',
}
const FIT_BG_LABELS = { none: 'None', surface: 'Cards', primary: 'Brand', accent: 'Highlights', text: 'Text' }
const BANNER_SHAPE_LABELS = { wide: 'Wide', short: 'Short', tall: 'Tall', picture: 'Picture\'s own shape', own: 'Set your own' }
const BANNER_SHAPE_HINTS = {
  wide: 'A wide strip, 16 by 7.',
  short: 'A thin strip, 3 by 1: more of the menu shows below it.',
  tall: 'A deeper banner, 16 by 9.',
  picture: 'Each banner the shape of its own picture or video, so all of it fits: banners of different shapes change height as they take turns.',
  own: 'Your own width to height: any two whole numbers, like 4 by 1 for a thin strip, or a picture\'s size in pixels (1920 by 600). From square to ' + BANNER_RATIO_MAX + ' by 1.',
}

/** "3 banners (1 video, own shape 4 by 1)" and the like, for the panel's summary. */
function bannersText(menu) {
  const n = menu.banners.length
  const videos = menu.banners.filter(b => b.type === 'video').length
  const parts = []
  if (videos) parts.push(videos + (videos === 1 ? ' video' : ' videos'))
  if (n && menu.banner_shape === 'own') parts.push('own shape ' + menu.banner_ratio.w + ' by ' + menu.banner_ratio.h)
  else if (n && menu.banner_shape !== 'wide') parts.push(BANNER_SHAPE_LABELS[menu.banner_shape].toLowerCase())
  return n + (n === 1 ? ' banner' : ' banners') + (parts.length ? ' (' + parts.join(', ') + ')' : '')
}

/** Set your own: the banner's width and height, with a sketch of the shape it makes. */
function BannerRatioEdit({ menu, onChange }) {
  const r = menu.banner_ratio
  const ratio = bannerRatio(menu)
  const typed = r.w / r.h
  return (
    <div className="mt-2 space-y-2" data-testid="kd-banner-ratio">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs font-medium inline-flex items-center gap-2">Width
          <NumberBox value={r.w} min={1} max={BANNER_SIDE_MAX} onChange={v => onChange({ ...r, w: v ?? r.w })} ariaLabel="Banner width" className="w-24" />
        </label>
        <span className="text-xs text-muted-foreground">by</span>
        <label className="text-xs font-medium inline-flex items-center gap-2">Height
          <NumberBox value={r.h} min={1} max={BANNER_SIDE_MAX} onChange={v => onChange({ ...r, h: v ?? r.h })} ariaLabel="Banner height" className="w-24" />
        </label>
        <span className="rounded-md border-2 border-dashed border-primary/60 bg-primary/5 shrink-0" style={{ width: 120, aspectRatio: String(ratio) }}
          aria-hidden="true" data-testid="kd-banner-ratio-sketch" />
      </div>
      {typed < 1 && <p className="text-[11px] text-amber-800" data-testid="kd-banner-ratio-note">A banner can&apos;t be taller than it is wide: this one shows square.</p>}
      {typed > BANNER_RATIO_MAX && <p className="text-[11px] text-amber-800" data-testid="kd-banner-ratio-note">A banner is at most {BANNER_RATIO_MAX} times as wide as it is high: this one shows {BANNER_RATIO_MAX} by 1.</p>}
    </div>
  )
}

/** "Whole picture, 80%, top" and the like. */
function fitSummary(v) {
  const f = pictureFit(v)
  const where = f.focus === 'center' ? 'centred' : FOCUS_LABELS[f.focus]
  if (f.mode === 'contain') return 'Whole picture' + (f.size < 100 ? ', ' + f.size + '%' : '') + ', ' + where
  if (f.mode === 'cover') return 'Fill the space, ' + where + ' in view'
  return 'Automatic' + (f.focus === 'center' ? '' : ', ' + where)
}

/** The fit of one picture: a summary that opens Fit, Position and, for a whole picture, Size and Behind it. */
function PictureFit({ value, onChange, colors, testId }) {
  const [open, setOpen] = useState(false)
  const f = pictureFit(value)
  const set = p => onChange({ ...f, ...p })
  const mode = FIT_MODES.find(x => x.value === f.mode)
  return (
    <div data-testid={testId}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="h-11 px-3 rounded-lg border bg-background hover:bg-muted text-xs inline-flex items-center gap-2 max-w-full touch-manipulation"
        data-testid={testId + '-toggle'}>
        <Crop className="w-4 h-4 shrink-0" />
        <span className="truncate">Fit: <span className="font-medium" data-testid={testId + '-summary'}>{fitSummary(f)}</span></span>
        <ChevronDown className={cn('w-4 h-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="mt-2 rounded-lg border p-3 space-y-3">
          <Segmented value={f.mode} onChange={v => set({ mode: v })} options={FIT_MODES.map(x => ({ value: x.value, label: x.label }))} />
          <p className="text-[11px] text-muted-foreground">{mode.hint}</p>
          <div className="flex flex-wrap gap-4 items-start">
            <div>
              <p className="text-xs font-medium mb-1">{f.mode === 'cover' ? 'Keep in view' : 'Place it'}</p>
              <div className="grid grid-cols-3 gap-1 w-max" role="group" aria-label="Position">
                {PICTURE_FOCUS.map(p => (
                  <button key={p} type="button" aria-pressed={f.focus === p} aria-label={FOCUS_LABELS[p]} title={FOCUS_LABELS[p]}
                    onClick={() => set({ focus: p })} data-testid={testId + '-focus'} data-focus={p}
                    className={cn('w-12 h-12 rounded-md border flex items-center justify-center touch-manipulation',
                      f.focus === p ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted text-muted-foreground')}>
                    <span className="w-2.5 h-2.5 rounded-full bg-current" />
                  </button>
                ))}
              </div>
            </div>
            {f.mode !== 'cover' && (
              <div className="flex-1 min-w-[180px] space-y-2">
                {f.mode === 'auto' && <p className="text-[11px] text-muted-foreground">For a picture that shows whole:</p>}
                <label className="block text-xs font-medium">
                  Size: <span data-testid={testId + '-size-value'}>{f.size}%</span>
                  <input type="range" min={PICTURE_SIZE_MIN} max={100} step={5} value={f.size} aria-label="Size"
                    onChange={e => set({ size: Number(e.target.value) })} className="w-full h-11 touch-manipulation" data-testid={testId + '-size'} />
                </label>
                <div>
                  <p className="text-xs font-medium mb-1">Behind it</p>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Behind it">
                    {PICTURE_BGS.map(b => (
                      <button key={b} type="button" aria-pressed={f.bg === b} onClick={() => set({ bg: b })} data-testid={testId + '-bg'} data-bg={b}
                        className={cn('h-11 px-3 rounded-lg border text-xs inline-flex items-center gap-1.5 touch-manipulation',
                          f.bg === b ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')}>
                        {b !== 'none' && <span className="w-4 h-4 rounded border border-black/20" style={{ background: colors?.[b] }} />}
                        {FIT_BG_LABELS[b]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function ColourRow({ name, label, value, onChange }) {
  return <ColourPicker label={label} value={value} onChange={onChange} clear={CLEAR_COLORS.includes(name)} testId={'kd-colour-' + name} />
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
    <select className={inputCls} value={v} aria-label="Opens"
      onChange={e => {
        const [kind, id] = e.target.value.split(':')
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
    </select>
  )
}

/** A select listing this venue's dishes by section, for adding one. */
function DishAdder({ setup, exclude, onAdd, label = 'Add a dish' }) {
  const sections = setup?.sections || []
  const items = (setup?.items || []).filter(i => !exclude.includes(i.id))
  return (
    <select className={inputCls} value="" aria-label={label} onChange={e => e.target.value && onAdd(e.target.value)} data-testid="kd-dish-adder">
      <option value="">{label}…</option>
      {sections.map(s => {
        const list = items.filter(i => i.section_id === s.id)
        return list.length ? <optgroup key={s.id} label={s.title}>{list.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup> : null
      })}
    </select>
  )
}

/** A folding card; the header stays usable with View access. */
// writing: Pepper is writing. 'all' locks the card's boxes; 'box' (the card
// holding the one box asked about) takes taps away from all but that box's ask
// row, so its Stop waiting works. Everything stays in place.
function Panel({ id, icon: Icon, title, summary, open, onToggle, canManage, writing = null, children }) {
  return (
    <section className="rounded-xl border bg-background overflow-hidden">
      <button type="button" onClick={onToggle} aria-expanded={open} data-testid={'kd-panel-' + id}
        className="w-full flex items-center gap-3 px-4 min-h-[52px] py-2 section-head text-left touch-manipulation">
        <Icon className="w-4 h-4 shrink-0" />
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold">{title}</span>
          {summary && !open && <span className="block text-[11px] text-muted-foreground truncate">{summary}</span>}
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

function Note({ children, tone = 'muted' }) {
  return (
    <p className={cn('text-xs rounded-lg px-3 py-2 flex gap-2 items-start',
      tone === 'warn' ? 'text-amber-900 bg-amber-50 border border-amber-200' : 'text-muted-foreground bg-muted/50')}>
      {tone === 'warn' && <AlertTriangle className="w-4 h-4 shrink-0" />}
      <span>{children}</span>
    </p>
  )
}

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
        <Field group label="Theme maker" hint="Colours, fonts, corners and capitals from your logo or a photo and a few words.">
          <ThemeMakerButton target="kiosk" current={d.brand} onApply={kit => set('brand', b => kioskBrandFromKit(kit, b))} />
        </Field>
      )}
      <Field group label="Logo" hint="On the start screen and at the top of the menu. A PNG or SVG with a see-through background looks best.">
        <ImagePick value={d.brand.logo_url} onChange={v => set('brand', { logo_url: v })} label="logo" contain testId="kd-logo" />
      </Field>
      <Field group label="Colours" hint="Tap a set to start from, then change any colour: your website's colours, or a custom one.">
        <div className="flex flex-wrap gap-2 mb-3">
          {sets.map(p => (
            <button key={p.name} type="button" onClick={() => set('brand', { colors: { ...p.colors } })} data-testid="kd-preset"
              className="h-11 pl-1.5 pr-3 rounded-lg border bg-background hover:bg-muted text-xs font-medium inline-flex items-center gap-2 touch-manipulation">
              <span className="w-8 h-8 rounded-md overflow-hidden grid grid-cols-2 border shrink-0" aria-hidden="true">
                <span style={{ background: p.colors.primary }} /><span style={{ background: p.colors.accent }} />
                <span style={{ background: p.colors.background }} /><span style={{ background: p.colors.surface }} />
              </span>
              {p.name}
            </button>
          ))}
        </div>
        <div className="space-y-3">
          {Object.keys(DESIGN_COLORS).map(k => (
            <ColourRow key={k} name={k} label={COLOR_LABELS[k]} value={d.brand.colors[k]}
              onChange={v => set('brand', b => ({ colors: { ...b.colors, [k]: v } }))} />
          ))}
        </div>
      </Field>
      <Field group label="Bottom bar and side menu"
        hint="Not set, they follow the colours above: the bottom bar is in the Text colour and the side menu in the Cards colour, with their words in whichever of Page and Text reads better. Picking a colour set or a theme starts them over. A dish's own page keeps its bar in the Cards colour.">
        <div className="space-y-3" data-testid="kd-part-colours">
          {PART_COLORS.map(k => (
            <ColourPicker key={k} label={COLOR_LABELS[k]} value={d.brand.colors[k]} optional
              placeholder={PART_FOLLOWS[k] ? 'Same as ' + COLOR_LABELS[PART_FOLLOWS[k]] : 'Automatic'}
              fallback={partSolid[k]} testId={'kd-colour-' + k}
              onChange={v => set('brand', b => ({ colors: { ...b.colors, [k]: v || null } }))} />
          ))}
          {!hasRail && <Note>This design has no side menu (the Menu card's Sections down the side is set to None), so the side menu colours don't show.</Note>}
        </div>
      </Field>
      {poor.map(([what, ratio]) => (
        <Note key={what} tone="warn">{what}: hard to read ({ratio.toFixed(1)} to 1). Make one of them lighter or darker.</Note>
      ))}
      <Field group label="Headings font">
        <FontPicker value={d.brand.font_heading} onChange={v => set('brand', { font_heading: v })} fonts={FONTS} />
      </Field>
      <Field group label="Text font">
        <FontPicker value={d.brand.font_body} onChange={v => set('brand', { font_body: v })} fonts={FONTS} />
      </Field>
      <Toggle label="Headings in capitals" checked={d.brand.heading_case === 'upper'}
        onChange={v => set('brand', { heading_case: v ? 'upper' : 'normal' })} />
      <Field label={'Rounded corners: ' + d.brand.radius + ' px'} hint="0 is square.">
        <input type="range" min={0} max={32} step={1} value={d.brand.radius} className="w-full h-11 touch-manipulation"
          onChange={e => set('brand', { radius: Number(e.target.value) })} />
      </Field>
      <TextSizes sizes={d.brand.text_sizes} onChange={patch => set('brand', { text_sizes: { ...d.brand.text_sizes, ...patch } })} />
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
    <Field group label="Text sizes" hint="100% is the kiosk's own size. Body text sets the size of everything else on the screen (dishes, choices, the order); headings, buttons and prices each have their own on top. Check the preview at the kiosk's screen size: big buttons can crowd the bottom bar.">
      <div className="space-y-2" data-testid="kd-text-sizes">
        {TEXT_SIZE_PARTS.map(p => (
          <label key={p.key} className="flex items-center gap-3 touch-manipulation">
            <span className="w-24 shrink-0 text-sm">{p.label}</span>
            <input type="range" min={p.min} max={p.max} step={TEXT_SIZE_STEP} value={sizes[p.key]} className="flex-1 h-11 touch-manipulation"
              onChange={e => onChange({ [p.key]: Number(e.target.value) })} aria-label={p.label + ' size'} data-testid={'kd-text-size-' + p.key} />
            <span className="w-12 text-right text-sm tabular-nums" data-testid={'kd-text-size-' + p.key + '-value'}>{sizes[p.key]}%</span>
          </label>
        ))}
        {changed && (
          <button type="button" onClick={() => onChange(Object.fromEntries(TEXT_SIZE_PARTS.map(p => [p.key, 100])))} data-testid="kd-text-sizes-reset"
            className="h-11 px-3 rounded-lg border bg-background hover:bg-muted text-sm font-medium touch-manipulation">
            All back to 100%
          </button>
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
                {!locked && <IconBtn onClick={() => onChange(items.filter(x => x.id !== m.id))} title="Remove"><X className="w-4 h-4" /></IconBtn>}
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
      <Field group label="Layout" hint={d.start.layout === 'full'
        ? 'Pictures fill the screen and the buttons sit at the bottom.'
        : 'Pictures above the buttons on an upright screen, beside them on a wide one.'}>
        <Segmented value={d.start.layout} onChange={v => set('start', { layout: v })}
          options={[{ value: 'split', label: 'Pictures apart' }, { value: 'full', label: 'Pictures behind' }]} />
      </Field>
      <Field group label="Pictures and videos" hint="They take turns, in this order. Videos play to the end with no sound. Up to 8.">
        <MediaList items={s.start.media || []} onChange={media => set('start', { media })} max={8} locked={!canManage} colors={d.brand.colors} />
      </Field>
      <Field label="Each picture shows for (seconds)">
        <NumberBox value={d.start.media_secs} min={3} max={30} onChange={v => set('start', { media_secs: v })} ariaLabel="Seconds per picture" />
      </Field>
      <Field label="Headline" hint="Leave empty for the kiosk's own words, which come in every language. Words you type are translated on Menus > Translations.">
        <PepperBox path="headline" what="the headline">
          <input className={inputCls} maxLength={60} value={s.start.headline || ''} placeholder={uiText(src, 'order_here')}
            onChange={e => set('start', { headline: e.target.value })} data-testid="kd-headline" />
        </PepperBox>
      </Field>
      <Field label="Question" hint="Above the order type buttons, when the kiosk offers more than one order type.">
        <PepperBox path="question" what="the question">
          <input className={inputCls} maxLength={60} value={s.start.question || ''} placeholder={uiText(src, 'staying_or_going')}
            onChange={e => set('start', { question: e.target.value })} />
        </PepperBox>
      </Field>
      <Field group label="Order type buttons" hint="Which order types a kiosk offers comes from its revenue stream (Store tech > Revenue streams). Empty words use the order type's name.">
        {!types.length && <p className="text-xs text-muted-foreground">No order types yet.</p>}
        <div className="space-y-3">
          {types.map(t => {
            const card = s.start.type_cards?.[t.id] || {}
            const icon = d.start.type_cards[t.id]?.icon || 'none'
            return (
              <div key={t.id} className="rounded-xl border p-3 space-y-2" data-testid="kd-type-card">
                <p className="text-sm font-medium">
                  {t.name}
                  {stream && !offered.has(t.id) && <span className="ml-2 text-[11px] font-normal text-muted-foreground">(not offered by {stream.name})</span>}
                </p>
                <PepperBox path={'type:' + t.id} what={'the ' + t.name + ' button'}>
                  <input className={inputCls} maxLength={40} value={card.label || ''} placeholder={t.name} aria-label={t.name + ' button words'}
                    onChange={e => setCard(t.id, { label: e.target.value })} />
                </PepperBox>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.name + ' icon'}>
                  {TYPE_ICON_CHOICES.map(o => (
                    <button key={o.value} type="button" aria-pressed={icon === o.value} onClick={() => setCard(t.id, { icon: o.value })}
                      className={cn('h-11 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 touch-manipulation',
                        icon === o.value ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')}>
                      <o.icon className="w-4 h-4" /> {o.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-muted-foreground">Picture instead of the icon:</span>
                  <ImagePick value={d.start.type_cards[t.id]?.image_url || null} onChange={v => setCard(t.id, { image_url: v })} contain />
                </div>
              </div>
            )
          })}
        </div>
      </Field>
      <Toggle label="Allergens button" hint="Guests pick the allergens they avoid and their diets, see how many dishes suit them, and the menu marks what to check. The message at the top is the allergen notice (Menus > Allergens & dietary)."
        checked={d.start.show_allergens} onChange={v => set('start', { show_allergens: v })} />
    </>
  )
}

function LanguagesPanel({ d, set }) {
  const { source, enabled } = d.languages
  return (
    <>
      <Field label="Your menu is written in" hint="Your dishes and the words you type here are in this language. Guests start in it.">
        <select className={inputCls} value={source} data-testid="kd-source-lang"
          onChange={e => set('languages', l => ({ source: e.target.value, enabled: [...new Set([e.target.value, ...(l.enabled || [])])] }))}>
          {KIOSK_LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.name}</option>)}
        </select>
      </Field>
      <Field group label="Languages guests can pick" hint="Shown as flags on the start screen when there is more than one. The kiosk's own words come in every language.">
        <div className="flex flex-wrap gap-1.5">
          {KIOSK_LANGUAGES.map(l => {
            const on = enabled.includes(l.code)
            return (
              <button key={l.code} type="button" aria-pressed={on} disabled={l.code === source} data-testid="kd-lang" data-lang={l.code}
                onClick={() => set('languages', x => ({ enabled: on ? (x.enabled || []).filter(c => c !== l.code) : [...(x.enabled || []), l.code] }))}
                className={cn('h-11 px-3 rounded-lg border text-sm touch-manipulation disabled:opacity-100',
                  on ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')}>
                {l.name}
              </button>
            )
          })}
        </div>
      </Field>
      <Note>
        Your dishes, options and the words you type show as written until they are translated.{' '}
        <Link to="/menus/translations" className="underline font-medium text-foreground">Menus &gt; Translations</Link> lists them all, with an AI first draft.
      </Note>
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
                  {!locked && <IconBtn onClick={() => onChange(items.filter(x => x.id !== b.id))} title="Remove this banner"><X className="w-4 h-4" /></IconBtn>}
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
                    {!b.video_url && <p className="text-[11px] text-amber-800">Not shown or saved until it has a video.</p>}
                    <ImagePick value={b.image_url || null} onChange={v => patch(b.id, { image_url: v })} label="still picture" testId="kd-banner-still" />
                    <p className="text-[11px] text-muted-foreground">The still picture is optional: it shows while the video starts, and if the video can&apos;t play. Videos play to their end with no sound.</p>
                  </>
                ) : (
                  <>
                    <ImagePick value={b.image_url || null} onChange={v => patch(b.id, { image_url: v })} />
                    {!b.image_url && <p className="text-[11px] text-amber-800">Not shown or saved until it has a picture.</p>}
                  </>
                )}
                <PepperBox path={'banner:' + b.id} what="this banner's words">
                  <input className={inputCls} maxLength={80} value={b.title || ''} placeholder={video ? 'Words over the video (optional)' : 'Words over the picture (optional)'} aria-label="Banner words"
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
                {!locked && <IconBtn onClick={() => onChange(items.filter(x => x.id !== f.id))} title="Remove this tile"><X className="w-4 h-4" /></IconBtn>}
              </div>
              <PepperBox path={'featured:' + f.id + ':title'} what="this tile's title">
                <input className={inputCls} maxLength={60} value={f.title || ''} placeholder="Title" aria-label="Tile title"
                  onChange={e => patch(f.id, { title: e.target.value })} />
              </PepperBox>
              <PepperBox path={'featured:' + f.id + ':subtitle'} what="this tile's second line">
                <input className={inputCls} maxLength={80} value={f.subtitle || ''} placeholder="Second line (optional)" aria-label="Tile second line"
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
const TILE_ICONS = { cards: Square, round: Circle, oval: Circle, hexagon: Hexagon, plain: ImageIcon }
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

function PictureStyle({ value, onChange, kind, testId }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {TILE_STYLES.map(k => {
        const Icon = TILE_ICONS[k]
        const on = value === k
        return (
          <button key={k} type="button" aria-pressed={on} onClick={() => onChange(k)} data-testid={testId} data-tiles={k}
            className={cn('rounded-xl border p-3 text-left flex flex-col gap-1.5 touch-manipulation min-h-[96px]',
              on ? 'border-primary ring-2 ring-primary/40 bg-primary/5' : 'bg-background hover:bg-muted')}>
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Icon className={cn('w-5 h-5', k === 'oval' && 'scale-x-125')} /> {TILE_LABELS[k]}
            </span>
            <span className="text-[11px] text-muted-foreground leading-snug">{TILE_TEXT[kind][k]}</span>
          </button>
        )
      })}
    </div>
  )
}

function LayoutPanel({ d, set }) {
  const y = d.layout
  return (
    <>
      <p className="text-xs text-muted-foreground">How pictures are drawn is set apart for dishes (Menu) and for choices (Choices).</p>
      <Toggle label="Bar along the top" hint="The logo (or the venue's name) and the language button. Off: more room for the menu, and the language button moves to the bottom bar."
        checked={y.header} onChange={v => set('layout', { header: v })} />
      <Field group label="Back and Start again" hint="In each screen's bottom bar. Start again asks first when the order has something in it.">
        <Segmented value={y.icon_buttons ? 'icons' : 'words'} onChange={v => set('layout', { icon_buttons: v === 'icons' })}
          options={[{ value: 'words', label: 'Icon and words' }, { value: 'icons', label: 'Icons only' }]} />
        <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground" aria-hidden="true">
          <span className="h-10 px-3 rounded-lg bg-foreground text-background inline-flex items-center gap-1.5 font-semibold"><ArrowLeft className="w-4 h-4" />{!y.icon_buttons && 'Back'}</span>
          <span className="h-10 px-3 rounded-lg border-2 border-foreground/40 inline-flex items-center gap-1.5 font-semibold text-foreground"><RotateCcw className="w-4 h-4" />{!y.icon_buttons && 'Start again'}</span>
        </div>
      </Field>
      <Field group label="Top of a dish's page" hint="The dish's photo, name, description and price above its choices. On a wide screen the photo is always above the words, in a column of its own; there only the words' line-up applies.">
        <div data-testid="kd-hero">
          <Segmented value={y.hero} onChange={v => set('layout', { hero: v })}
            options={[{ value: 'beside', label: 'Photo beside the words' }, { value: 'stacked', label: 'Photo on top' }]} />
        </div>
        {y.hero === 'stacked' && (
          <div className="mt-2 space-y-2">
            <div className="flex items-center gap-2 flex-wrap" data-testid="kd-hero-image-align">
              <span className="text-xs font-medium w-14">Photo</span>
              <Segmented value={y.hero_image_align} onChange={v => set('layout', { hero_image_align: v })} options={ALIGN_OPTIONS} />
            </div>
            <div className="flex items-center gap-2 flex-wrap" data-testid="kd-hero-text-align">
              <span className="text-xs font-medium w-14">Words</span>
              <Segmented value={y.hero_text_align} onChange={v => set('layout', { hero_text_align: v })} options={ALIGN_OPTIONS} />
            </div>
            <HeroSketch image={y.hero_image_align} text={y.hero_text_align} />
          </div>
        )}
      </Field>
      <div data-testid="kd-hero-backdrop">
        <Toggle label="Shade behind the dish's photo"
          hint="A quiet shade behind the dish's photo on its page and in the order, so cut-out pictures (PNGs on a see-through background) sit on the same background whether one pick shows or several share the photo. Off: the page's own background, even behind a split photo."
          checked={y.hero_backdrop} onChange={v => set('layout', { hero_backdrop: v })} />
      </div>
      <div data-testid="kd-combo-build">
        <Toggle label="Build a meal deal's picture from the picks"
          hint="On a meal deal's pages its picture shows each part as it's picked, put together like a photo of the meal: the first step's pick big in the middle, the others beside it in the order picked (left, right, further left, further right), steps set to Small in the corner in front. Before the first pick, or with this off, the deal's own photo with each step's picks on it as the step says."
          checked={y.combo_build} onChange={v => set('layout', { combo_build: v })} />
      </div>
      <div data-testid="kd-fly-to-order">
        <Toggle label="The picture flies into the order"
          hint="When a guest adds a dish (Add to order, or + on the menu), its picture zooms out into the order button, which bounces as it lands. Off: the button only bounces. Screens set to reduce motion never show it."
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
  if (!rows.length) return <p className="text-xs text-muted-foreground">No sections on this venue's menus yet.</p>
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
          {!t.image_url && <p className="text-[11px] text-muted-foreground">No picture: the section's own, else its first dish's.</p>}
        </div>
      )} />
  )
}

function SectionsShown({ setup, hidden, onChange }) {
  const menus = setup?.menus || []
  const sections = setup?.sections || []
  if (!sections.length) return <p className="text-xs text-muted-foreground">No sections on this venue's menus yet.</p>
  const off = new Set(hidden)
  return (
    <div className="space-y-3">
      {menus.map(m => {
        const list = sections.filter(s => s.menu_id === m.id)
        if (!list.length) return null
        return (
          <div key={m.id} className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{m.name}{!m.is_published && ' (not published)'}</p>
            <div className="rounded-xl border divide-y">
              {list.map(s => (
                <label key={s.id} className="flex items-center gap-3 px-3 min-h-[44px] text-sm cursor-pointer touch-manipulation">
                  <input type="checkbox" className="w-5 h-5 shrink-0" checked={!off.has(s.id)} data-testid="kd-section-shown" data-section={s.id}
                    onChange={e => onChange(e.target.checked ? hidden.filter(x => x !== s.id) : [...hidden, s.id])} />
                  <span className="flex-1 min-w-0 truncate">{s.title}</span>
                </label>
              ))}
            </div>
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
      <Field group label="Dish pictures" hint="The menu's dishes, the section tiles, the dish's own photo and the basket. Choices have their own (Choices).">
        <PictureStyle kind="dishes" value={d.layout.tiles} onChange={k => set('layout', { tiles: k })} testId="kd-tiles" />
      </Field>
      <Toggle label="Home page" hint="First in the list of sections, with the banners and tiles below. Shown when it has at least one."
        checked={m.home} onChange={v => set('menu', { home: v })} />
      {m.home && (
        <>
          <Field group label="Banners" hint="Pictures or videos at the top of the home page, taking turns: a picture for the seconds set below, a video to its end with no sound. Up to 10. Fit, under each, says how it fills the banner.">
            <BannerList items={s.menu.banners || []} onChange={banners => set('menu', { banners })} setup={setup} venueName={venueName} locked={!canManage} colors={d.brand.colors} />
          </Field>
          {m.banners.length > 0 && (
            <Field group label="Banner shape" hint={BANNER_SHAPE_HINTS[m.banner_shape] + ' A banner is never more than a third of the screen high: on a wide screen that is usually what decides.'}>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Banner shape" data-testid="kd-banner-shape">
                {BANNER_SHAPES.map(k => (
                  <button key={k} type="button" aria-pressed={m.banner_shape === k} onClick={() => set('menu', { banner_shape: k })} data-shape={k}
                    className={cn('h-11 px-3 rounded-lg border text-sm font-medium touch-manipulation',
                      m.banner_shape === k ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')}>
                    {BANNER_SHAPE_LABELS[k]}
                  </button>
                ))}
              </div>
              {m.banner_shape === 'own' && <BannerRatioEdit menu={m} onChange={banner_ratio => set('menu', { banner_ratio })} />}
            </Field>
          )}
          <Field label="Each picture banner shows for (seconds)" hint="A video banner plays to its end (on a loop when it is the only banner).">
            <NumberBox value={m.banner_secs} min={3} max={20} onChange={v => set('menu', { banner_secs: v })} ariaLabel="Seconds per picture banner" />
          </Field>
          <Field group label="Featured tiles" hint="Pictures with words under the banners, e.g. a deal or a new dish. Up to 12.">
            <FeaturedList items={s.menu.featured || []} onChange={featured => set('menu', { featured })} setup={setup} venueName={venueName} locked={!canManage} colors={d.brand.colors} />
          </Field>
        </>
      )}
      <Field group label="Sections down the side" hint={m.rail === 'none' ? 'The menu opens on a page of section tiles (with the home page\'s banners and tiles above them); a section has a Back button in the bottom bar.' : null}>
        <Segmented value={m.rail} onChange={v => set('menu', { rail: v })}
          options={[{ value: 'images', label: 'With pictures' }, { value: 'text', label: 'Words only' }, { value: 'none', label: 'None: section tiles' }]} />
      </Field>
      {m.rail === 'none' && (
        <Field group label="Section tiles" hint="Drag into order. Words left empty show the section's name, translated on the Translations page when typed in.">
          <SectionTilesList s={s} d={d} set={set} setup={setup} locked={!canManage} />
        </Field>
      )}
      <Field group label="Dishes per row" hint="Fit the screen: two on an upright screen, three or four on a wide one.">
        <Segmented value={String(m.columns)} onChange={v => set('menu', { columns: v === 'auto' ? 'auto' : Number(v) })}
          options={[{ value: 'auto', label: 'Fit the screen' }, { value: '2', label: '2' }, { value: '3', label: '3' }, { value: '4', label: '4' }]} />
      </Field>
      <div className="space-y-1">
        <Toggle label="Descriptions" checked={m.show_descriptions} onChange={v => set('menu', { show_descriptions: v })} />
        <Toggle label="Calories" checked={m.show_calories} onChange={v => set('menu', { show_calories: v })} />
        <Toggle label="Dietary badges" hint="Vegan, vegetarian and the like." checked={m.show_tags} onChange={v => set('menu', { show_tags: v })} />
        <Toggle label="Quick add" hint="A + on dishes with nothing to choose, to add them without opening them."
          checked={m.quick_add} onChange={v => set('menu', { quick_add: v })} />
      </div>
      <Field group label="Sections on the kiosk" hint="Untick a section to leave it off the kiosk (it stays on the tills and online). Which menus a kiosk shows comes from its revenue stream.">
        <SectionsShown setup={setup} hidden={m.hidden_section_ids} onChange={ids => set('menu', { hidden_section_ids: ids })} />
      </Field>
    </>
  )
}

// The parts of a choices' look an option group can have its own of
// (options.group_looks, shared/kiosk.js groupLook()); the group's own are
// its kiosk_<part> (Menus > Variant groups).
const LOOK_PARTS = [
  { key: 'display', label: 'Shown as', values: KIOSK_DISPLAYS.map(k => [k, DISPLAY_LABELS[k]]) },
  { key: 'tiles', label: 'Pictures', values: TILE_STYLES.map(k => [k, TILE_LABELS[k]]) },
  { key: 'pictures', label: 'Words', values: [[true, 'With pictures'], [false, 'Words only']] },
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
    <Field group label="Option groups with their own look"
      hint="Pick the option groups this design shows another way, and for each what changes. Default keeps what the group asks for (Menus > Variant groups), else the settings above.">
      <div className="space-y-2" data-testid="kd-group-looks">
        {list.map(x => {
          const g = byId.get(x.group_id) || null
          const base = groupLook(plain, g)
          return (
            <div key={x.group_id} className="rounded-xl border p-3 space-y-2" data-testid="kd-group-look" data-group={x.group_id}>
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-violet-600 shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold truncate">{g ? g.name : 'An option group that has been deleted'}</span>
                  {g?.display_name && <span className="block text-[11px] text-muted-foreground truncate">Guests see: {g.display_name}</span>}
                </span>
                <IconBtn onClick={() => save(list.filter(y => y.group_id !== x.group_id))} title={'Take ' + (g?.name || 'it') + ' off the list'} testId="kd-group-look-remove">
                  <X className="w-4 h-4" />
                </IconBtn>
              </div>
              <div className="space-y-1.5">
                {LOOK_PARTS.map(part => {
                  const own = g?.['kiosk_' + part.key] != null
                  return (
                    <label key={part.key} className="flex items-center gap-2 min-w-0">
                      <span className="w-16 shrink-0 text-[11px] text-muted-foreground">{part.label}</span>
                      <select className={cn(inputCls, 'flex-1 min-w-0')} value={x[part.key] == null ? '' : String(x[part.key])} data-testid={'kd-group-look-' + part.key}
                        onChange={e => change(x.group_id, { [part.key]: e.target.value === '' ? null : part.values.find(v => String(v[0]) === e.target.value)[0] })}>
                        <option value="">{(own ? 'Group: ' : 'Design: ') + lookLabel(part, base[part.key])}</option>
                        {part.values.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}
                      </select>
                    </label>
                  )
                })}
              </div>
            </div>
          )
        })}
        {!groups.length ? (
          <p className="text-[11px] text-muted-foreground">No option groups yet (Menus &gt; Variant groups).</p>
        ) : free.length > 0 && (
          <select className={inputCls} value="" data-testid="kd-group-look-add"
            onChange={e => e.target.value && save([...list, { group_id: e.target.value, display: null, tiles: null, pictures: null, entrance: null }])}>
            <option value="">Add an option group</option>
            {free.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        )}
      </div>
    </Field>
  )
}

function ChoicesPanel({ d, set, setup }) {
  return (
    <>
      <Field group label="How choices are shown" hint="For option groups and combo steps that don't pick their own (Menus > Variant groups, and each step of a combo).">
        <div className="grid grid-cols-2 gap-2">
          {KIOSK_DISPLAYS.map(k => {
            const info = DISPLAY_INFO[k]
            const on = d.options.display === k
            return (
              <button key={k} type="button" aria-pressed={on} onClick={() => set('options', { display: k })} data-testid="kd-display" data-display={k}
                className={cn('rounded-xl border p-3 text-left flex flex-col gap-1.5 touch-manipulation min-h-[96px]',
                  on ? 'border-primary ring-2 ring-primary/40 bg-primary/5' : 'bg-background hover:bg-muted')}>
                <span className="flex items-center gap-2 text-sm font-semibold"><info.icon className="w-5 h-5" /> {DISPLAY_LABELS[k]}</span>
                <span className="text-[11px] text-muted-foreground leading-snug">{info.text}</span>
              </button>
            )
          })}
        </div>
      </Field>
      <Field group label="Choice pictures" hint="Option groups and combo steps. Dishes have their own (Menu).">
        <PictureStyle kind={d.layout.option_pictures ? 'choices' : 'words'} value={d.layout.option_tiles} onChange={k => set('layout', { option_tiles: k })} testId="kd-option-tiles" />
        <div className="mt-2" data-testid="kd-option-pictures">
          <Segmented value={d.layout.option_pictures ? 'show' : 'words'} onChange={v => set('layout', { option_pictures: v === 'show' })}
            options={[{ value: 'show', label: 'With pictures' }, { value: 'words', label: 'Words only' }]} />
        </div>
        {!d.layout.option_pictures && (
          <p className="text-[11px] text-muted-foreground mt-1">The name, level and price in the shape above (cards also show the description). The list and the wheel leave the pictures out; a split photo still uses them.</p>
        )}
      </Field>
      <Field group label="Line up the choices" hint="A grid or honeycomb of choices, and its heading. The list fills the width; the slider and the wheel sit in the middle anyway.">
        <div data-testid="kd-option-align">
          <Segmented value={d.layout.option_align} onChange={v => set('layout', { option_align: v })}
            options={[{ value: 'left', label: 'From the left' }, { value: 'center', label: 'Centred' }]} />
        </div>
      </Field>
      <Field group label="When the choices appear" hint="How a dish's choices come onto the screen when its page or a combo step opens: one after another, or all at once. Open a dish in the preview to see it.">
        <div data-testid="kd-entrance">
          <Segmented value={d.options.entrance} onChange={v => set('options', { entrance: v })} className="flex-wrap"
            options={CHOICE_ENTRANCES.map(x => ({ value: x.key, label: x.label }))} />
        </div>
      </Field>
      <GroupLooks d={d} set={set} setup={setup} />
      <p className="text-[11px] text-muted-foreground" data-testid="kd-pick-photos-note">
        Picks on the dish's photo (split it, or small in the corner) are set on each option group (Menus &gt; Variant groups) and each combo step, so one dish can split its photo between flavours and show the dip in the corner.
      </p>
      <Field group label="Spin wheel">
        <div className="space-y-1">
          <Toggle label="Spin button" hint="Turns the wheel two turns or more and stops on a choice at random."
            checked={d.options.wheel_spin} onChange={v => set('options', { wheel_spin: v })} />
          {d.options.wheel_spin && (
            <Toggle label="A spin picks the choice it stops on" hint="Off: the guest still taps Pick. On: the wheel only stops on a choice that can be picked and picks it."
              checked={d.options.wheel_spin_picks} onChange={v => set('options', { wheel_spin_picks: v })} />
          )}
        </div>
      </Field>
      <Field group label="Level marks" hint="On choices with a level (Menus > Variant groups, e.g. 1 to 5 for heat) and on the slider's scale.">
        <div className="flex flex-wrap gap-1.5">
          {LEVEL_ICONS.map(o => (
            <button key={o.value} type="button" aria-pressed={d.options.level_icon === o.value} onClick={() => set('options', { level_icon: o.value })}
              className={cn('h-11 px-3 rounded-lg border text-sm inline-flex items-center gap-1.5 touch-manipulation',
                d.options.level_icon === o.value ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')}>
              <o.icon className="w-4 h-4" /> {o.label}
            </button>
          ))}
        </div>
      </Field>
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
      <div className="space-y-1">
        <Toggle label="Pay by card on the kiosk" hint="Needs a card reader on the kiosk (Store tech > Kiosks > Edit)."
          checked={c.pay_card} onChange={v => set('checkout', { pay_card: v })} />
        <Toggle label="Pay at the counter" hint="The order goes to the tills' Counter list with its number; staff take payment there."
          checked={c.pay_counter} onChange={v => set('checkout', { pay_counter: v })} />
        <Toggle label="Pay with a gift voucher" hint="Guests scan or type a money voucher's code; it pays the order, or a card pays the rest. Shown when Gift vouchers are on and a design lets vouchers be spent on kiosks at this venue. Printed cards are taken at the counter."
          checked={c.pay_voucher} onChange={v => set('checkout', { pay_voucher: v })} />
        {c.pay_counter && (
          <Toggle label="Start pay-at-counter orders straight away" hint="On: the kitchen gets the order as soon as it's placed. Off: when staff take payment."
            checked={c.send_counter} onChange={v => set('checkout', { send_counter: v })} />
        )}
      </div>
      {c.pay_counter && (
        <Field label="Pay at the counter note" hint="On the order number screen. Leave empty for the kiosk's own words.">
          <PepperBox path="counter_note" what="the pay at the counter note">
            <textarea className={cn(inputCls, 'h-auto py-2 min-h-[72px]')} maxLength={200} rows={2} value={s.checkout.counter_note || ''}
              placeholder={uiText(src, c.send_counter ? 'counter_note_sent' : 'counter_note')}
              onChange={e => set('checkout', { counter_note: e.target.value })} />
          </PepperBox>
        </Field>
      )}
      <Toggle label={'Ask "Anything else?"'} hint="Dishes offered on the order page before paying, left out when already in the order or sold out."
        checked={c.upsell} onChange={v => set('checkout', { upsell: v })} />
      {c.upsell && (
        <>
          <Field label="Heading">
            <PepperBox path="upsell_title" what="the heading">
              <input className={inputCls} maxLength={60} value={s.checkout.upsell_title || ''} placeholder={uiText(src, 'anything_else')}
                onChange={e => set('checkout', { upsell_title: e.target.value })} />
            </PepperBox>
          </Field>
          <Field group label="Dishes to offer" hint="Up to 8, in this order. Drinks, sides and desserts work well.">
            <div className="space-y-2">
              {upsell.length > 0 && (
                <SortableRows items={upsell} locked={!canManage} onReorder={ids => set('checkout', { upsell_item_ids: ids })}
                  renderItem={x => (
                    <div className="flex items-center gap-2" data-testid="kd-upsell">
                      <span className="flex-1 min-w-0 text-sm truncate">{itemName(x.id) || 'A dish not on this venue\'s menus'}</span>
                      {canManage && <IconBtn onClick={() => set('checkout', { upsell_item_ids: c.upsell_item_ids.filter(i => i !== x.id) })} title="Remove"><X className="w-4 h-4" /></IconBtn>}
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
      <Field group label="Number to type" hint={c.number_kind === 'table'
        ? 'Guests sit down first and type the number on their table.'
        : 'Guests take a numbered tent from a stand beside the kiosk, type its number and put it on their table; the order number screen reminds them.'}>
        <Segmented value={c.number_kind} onChange={v => set('checkout', { number_kind: v })}
          options={[{ value: 'tent', label: 'Tent number' }, { value: 'table', label: 'Table number' }]} />
        <p className="text-xs text-muted-foreground mt-1">Asked only for order types whose revenue stream asks for a tent (Store tech &gt; Revenue streams).</p>
      </Field>
      <Note>What the screen after paying shows (the order or tent number, receipts) is in Order done.</Note>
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
const chipCls = on => cn('min-h-[44px] px-3 py-1.5 rounded-lg border text-sm touch-manipulation', on ? 'border-primary bg-primary/10 ring-1 ring-primary font-medium' : 'bg-background hover:bg-muted')

const doneFieldLabel = (k, tentKind) => ({ auto: 'Automatic', number: 'Order number', tent: tentKind ? 'Tent number' : 'Table number', name: 'Customer name', type: 'Order type' }[k])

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
        ? 'The tent number when the guest typed one, else the order number.'
        : 'When an order hasn\'t got it (not asked, or skipped), the order number shows instead.'}>
        <div className="flex flex-wrap gap-1.5" data-testid={testId + '-main'}>
          {mains.map(k => (
            <button key={k || 'follow'} type="button" aria-pressed={look.main === k} onClick={() => onChange({ main: k })} className={chipCls(look.main === k)} data-value={k || 'follow'}>
              {k == null ? 'As for every type' : doneFieldLabel(k, tentKind)}
            </button>
          ))}
        </div>
      </Field>
      <Field group label="Under it" hint="Small lines, in this order. The big one isn't repeated, and an order that hasn't got one leaves it out.">
        {follow && <Toggle label="As for every type" checked={!linesOwn} onChange={v => onChange({ lines: v ? null : [...DONE_DEFAULT_LINES] })} />}
        {(!follow || linesOwn) && (
          <div className="flex flex-wrap gap-1.5" data-testid={testId + '-lines'}>
            {DONE_LINES.map(k => (
              <button key={k} type="button" aria-pressed={lines.includes(k)} onClick={() => toggleLine(k)} className={chipCls(lines.includes(k))} data-value={k}>
                {doneFieldLabel(k, tentKind)}
              </button>
            ))}
          </div>
        )}
      </Field>
      <Field label="Message" hint={follow ? 'Leave empty for the message for every type.' : 'Optional, under the rest: where to wait, what happens next.'}>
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
      <div className="rounded-lg border p-3 space-y-3" data-testid="kd-done-all">
        <p className="text-sm font-medium">Every order type</p>
        <DoneLookEditor look={n} tentKind={tentKind} src={src} messageRaw={raw.message} testId="kd-done-all"
          pepperPath="done_message" pepperWhat="the message" onChange={patch => set('done', patch)} />
      </div>
      <Field group label="Each order type" hint={'What guests are asked comes from the revenue stream' + (stream ? ' (as ' + stream.name + ' here: pick another above the preview)' : '') + ', Store tech > Revenue streams.'}>
        <div className="space-y-2">
          {!offered.length && <Note>No order types are on for this revenue stream.</Note>}
          {offered.map(t => {
            const ask = askOf(t)
            const own = ownRow(t.id)
            const gaps = doneGaps(d, ask)
            const look = doneLook(d, t.id)
            const rawOwn = rawTypes.find(x => x?.order_type_id === t.id)
            return (
              <div key={t.id} className="rounded-lg border p-3 space-y-2" data-testid="kd-done-type" data-type={t.name}>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-sm flex-1 min-w-[120px]">{t.name}</span>
                  <Btn onClick={() => onShow(t.id)} title={'Show ' + t.name + ' on the preview'} data-testid="kd-done-show"><Monitor className="w-4 h-4" /> Show</Btn>
                </div>
                <p className="text-xs text-muted-foreground" data-testid="kd-done-asks">
                  Name {ASK_WORDS[ask.ask_name] || 'not asked'} · {tentKind ? 'Tent' : 'Table'} number {ASK_WORDS[ask.ask_tent] || 'not asked'} · Big: {doneFieldLabel(look.main, tentKind).toLowerCase()}
                </p>
                {gaps.map(g => <Note key={g.key} tone="warn"><span data-testid="kd-done-gap" data-key={g.key}>{gapWords(g, t.name, tentKind)}</span></Note>)}
                <Toggle label="Its own way" hint="Off: as for every order type." checked={!!own}
                  onChange={v => (v ? addType(t.id) : dropType(t.id))} />
                {own && (
                  <DoneLookEditor look={own} follow tentKind={tentKind} src={src} messageRaw={rawOwn?.message} testId="kd-done-own"
                    pepperPath={'done_message:' + t.id} pepperWhat={'the ' + t.name + ' message'} onChange={patch => setType(t.id, patch)} />
                )}
              </div>
            )
          })}
          {away.map(x => (
            <div key={x.order_type_id} className="rounded-lg border border-dashed p-3 flex items-center gap-2 flex-wrap text-sm">
              <span className="flex-1 min-w-[160px]">{typeName(x.order_type_id)}: its own way, but not offered{stream ? ' as ' + stream.name : ''}.</span>
              <Btn onClick={() => dropType(x.order_type_id)}><X className="w-4 h-4" /> Remove</Btn>
            </div>
          ))}
        </div>
      </Field>
      <Field group label="Receipts">
        <div className="space-y-2">
          <div data-testid="kd-done-print">
            <p className="text-xs text-muted-foreground mb-1">Printed on the kiosk's receipt printer (Store tech &gt; Kiosks &gt; Edit).</p>
            <Segmented value={d.checkout.receipt} onChange={v => set('checkout', { receipt: v })}
              options={[{ value: 'off', label: 'None' }, { value: 'ask', label: 'Guest can print one' }, { value: 'always', label: 'Always' }]} />
          </div>
          <Toggle label="QR code for the receipt" hint="The guest scans it with their phone to see the receipt, keep it or print it. The page uses the kiosk receipt design (Store tech > Printing) and works for a year; an order paid at the counter shows as a bill until it's paid."
            checked={n.receipt_qr} onChange={v => set('done', { receipt_qr: v })} />
          <Toggle label="Email the receipt" hint="After ordering, the guest can type their email address on the kiosk. It's sent through the location's email settings (Emails > Settings), up to 3 times an order. Paid by card, it goes at once; paid at the counter, it goes once the till takes payment (kept sealed until then, and dropped if the order is cancelled or isn't paid within a day). The address isn't kept after: only its first letter and its domain."
            checked={n.receipt_email} onChange={v => set('done', { receipt_email: v })} />
          {canSeeEmails && (
            <p className="text-xs text-muted-foreground" data-testid="kd-done-email-design">
              The email&apos;s words and layout are designed on the Emails page, for each location or the whole group{dirty ? ' (save your changes here first)' : ''}:{' '}
              {/* Leaving with changes not saved would lose them: the link waits for Save. */}
              {dirty
                ? <span className="inline-flex items-center gap-1 min-h-[48px]" data-testid="kd-done-email-waiting"><Mail className="w-4 h-4" /> Kiosk receipt</span>
                : (
                  <Link to="/email-templates?kind=kiosk.receipt"
                    className="inline-flex items-center gap-1 min-h-[48px] text-primary underline underline-offset-2 touch-manipulation">
                    <Mail className="w-4 h-4" /> Kiosk receipt
                  </Link>
                )}
            </p>
          )}
        </div>
      </Field>
      <Field label="Shows for (seconds)" hint="5 to 120. Then the start screen comes back. It waits while a guest types an email address.">
        <NumberBox value={d.behaviour.done_secs} min={5} max={120} onChange={v => set('behaviour', { done_secs: v })} ariaLabel="Seconds the order done screen shows" />
      </Field>
    </>
  )
}

function TimingPanel({ s, d, set, canManage }) {
  const h = d.behaviour
  return (
    <>
      <Field label="Start again when nobody taps for (seconds)" hint="20 to 600. The kiosk asks if the guest is still there, then clears the order.">
        <NumberBox value={h.idle_secs} min={20} max={600} onChange={v => set('behaviour', { idle_secs: v })} ariaLabel="Seconds before starting again" />
      </Field>
      <Field label={'"Still there?" waits for (seconds)'} hint="5 to 60.">
        <NumberBox value={h.warn_secs} min={5} max={60} onChange={v => set('behaviour', { warn_secs: v })} ariaLabel="Seconds the question waits" />
      </Field>
      <Toggle label="Reach button" hint="Lets a guest who can't reach the top of the screen bring everything down to the lower half."
        checked={h.reach} onChange={v => set('behaviour', { reach: v })} />
      {h.reach && (
        <Field group label="Above the kiosk while it's slid down" hint="Optional. Pictures or videos filling the top part of the screen while the reach button has brought everything down; they take turns like the start screen's (videos play with no sound). None: your brand colour with the reach sign. Up to 4.">
          <div data-testid="kd-reach-media">
            <MediaList items={s.behaviour?.reach_media || []} onChange={reach_media => set('behaviour', { reach_media })} max={4} locked={!canManage} colors={d.brand.colors} />
          </div>
        </Field>
      )}
      <Toggle label="Record guests' visits" hint="Each visit is kept for Store tech > Kiosk analytics: the screens, dishes and buttons a guest touched and how long each took, so a visit can be played back. Nothing a guest types is kept (only how long their name or number was)."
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
  const chip = on => cn('min-h-[44px] px-3 py-1.5 rounded-lg border text-left text-sm touch-manipulation', on ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'bg-background hover:bg-muted')
  return (
    <>
      <Field group label="The screen it's made for" hint="Its size upright, in the pixels its browser works in (a phone or tablet reports fewer than it has: often half). The preview shows the design at this size; turned on its side, it's the same screen.">
        <div className="grid grid-cols-2 gap-2" data-testid="kd-screen-size">
          {KIOSK_SCREENS.map(p => (
            <button key={p.key} type="button" onClick={() => pick(p)} aria-pressed={!other && preset?.key === p.key} data-testid={'kd-screen-' + p.key} className={chip(!other && preset?.key === p.key)}>
              <span className="block font-medium">{p.label}</span>
              <span className="block text-xs text-muted-foreground tabular-nums">{p.short} x {p.long}</span>
            </button>
          ))}
          <button type="button" onClick={() => setOther(true)} aria-pressed={other} data-testid="kd-screen-other" className={chip(other)}>
            <span className="block font-medium">Another size</span>
            <span className="block text-xs text-muted-foreground">Type it in</span>
          </button>
        </div>
        {other && (
          <div className="flex items-center gap-2 mt-2 flex-wrap" data-testid="kd-screen-custom">
            {/* A number takes effect once it's a size (typing 1080 passes through 1, 10, 108). */}
            <NumberBox value={sc.short} min={0} max={99999} ariaLabel="Width upright" onChange={v => ok(v) && set('screen', { short: v })} />
            <span className="text-sm">x</span>
            <NumberBox value={sc.long} min={0} max={99999} ariaLabel="Height upright" onChange={v => ok(v) && set('screen', { long: v })} />
            <span className="text-xs text-muted-foreground">wide x tall, upright ({SCREEN_MIN} to {SCREEN_MAX})</span>
          </div>
        )}
      </Field>
      <Field group label="On a screen of another shape" hint="A 4:3 tablet, or a screen with the browser's bars showing, isn't this shape.">
        <div data-testid="kd-screen-shape">
          <Segmented value={sc.shape} onChange={v => set('screen', { shape: v })}
            options={[{ value: 'keep', label: 'Keep this shape' }, { value: 'fill', label: 'Fill the screen' }]} />
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          {sc.shape === 'keep'
            ? 'The kiosk keeps the design\'s shape, centred, with bars at the sides or above and below. It looks as designed, without filling the screen.'
            : 'The kiosk fills the whole screen, so its layout stretches to the screen\'s shape (more room for the menu, but not quite as designed).'}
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
      <Note>On a screen of another size, a phone's or tablet's browser shows the kiosk zoomed so it's laid out at this size and looks the same, only smaller or bigger (not for a difference under 10%). A computer's browser (Chrome on Windows, say) can't be zoomed by the page: set the screen's display scaling so it reports close to this size. Try on, above the preview, shows other screens.</Note>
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
    ? 'On a ' + dev.label.toLowerCase() + ' (' + devW + ' x ' + devH + '): '
      + [zoom !== 1 ? 'zoomed to ' + Math.round(zoom * 100) + '%' : 'shown as it is', fit.bars ? (fit.w < W ? 'bars at the sides' : 'bars above and below') : sc.shape === 'fill' ? 'filling the screen' : 'the same shape'].join(', ')
      + '. Phones and tablets only: a computer\'s browser isn\'t zoomed.'
    : 'The screen this design is made for: ' + W + ' x ' + H + '.'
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
      <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-2 border-b bg-background">
        <Btn onClick={() => post({ type: 'kiosk.restart' })} title="Show the start screen"><RotateCcw className="w-4 h-4" /> <span className="hidden xl:inline">Start screen</span></Btn>
        <Btn onClick={() => post({ type: 'kiosk.show', screen: 'menu' })} title="Show the menu"><BookOpen className="w-4 h-4" /> <span className="hidden xl:inline">Menu</span></Btn>
        <Btn onClick={() => post({ type: 'kiosk.show', screen: 'done', order_type_id: null })} title="Show the order done screen" data-testid="kd-show-done"><PartyPopper className="w-4 h-4" /> <span className="hidden xl:inline">Order done</span></Btn>
        <div className="inline-flex rounded-lg border overflow-hidden" role="group" aria-label="Screen shape">
          {[['portrait', RectangleVertical, 'Upright'], ['landscape', RectangleHorizontal, 'Wide']].map(([o, Icon, label]) => (
            <button key={o} type="button" onClick={() => turn(o)} aria-pressed={orientation === o} title={label + ' screen'} data-testid={'kd-orient-' + o}
              className={cn('h-11 px-3 text-sm inline-flex items-center gap-1.5 touch-manipulation', orientation === o ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-muted')}>
              <Icon className="w-4 h-4" /> <span className="hidden xl:inline">{label}</span>
            </button>
          ))}
        </div>
        <select value={tryOn} onChange={e => pickTry(e.target.value)} aria-label="Try the design on a screen"
          className="h-11 rounded-lg border bg-background px-2 text-sm touch-manipulation max-w-[200px]" data-testid="kd-try-on">
          {TRY_ON.map(t => <option key={t.key} value={t.key}>{t.short ? 'On a ' + t.label.toLowerCase() : t.label}</option>)}
        </select>
        {streams.length > 1 && (
          <select value={stream?.id || ''} onChange={e => onStream(e.target.value)} aria-label="Revenue stream for the preview"
            className="h-11 rounded-lg border bg-background px-2 text-sm touch-manipulation max-w-[200px]" data-testid="kd-stream">
            {streams.map(r => <option key={r.id} value={r.id}>As {r.name}</option>)}
          </select>
        )}
        <select value={menu} onChange={e => pickMenu(e.target.value)} aria-label="Which menu the preview shows"
          className={cn('h-11 rounded-lg border px-2 text-sm touch-manipulation max-w-full', menu === 'draft' ? 'bg-amber-50 border-amber-300' : 'bg-background')} data-testid="kd-menu-version">
          {MENU_VERSIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
        <Btn onClick={() => link.refetch()} disabled={link.isFetching} title="Load the menu again (after changing it on the Menus page)" data-testid="kd-reload">
          <RefreshCw className={cn('w-4 h-4', link.isFetching && 'animate-spin')} /> <span className="hidden xl:inline">Reload</span>
        </Btn>
        <span className="text-[11px] text-muted-foreground flex-1 min-w-[140px]">Use it like the kiosk. Orders aren't sent.</span>
      </div>
      {link.data && (menu === 'draft' || changed.length > 0) && (
        <div className={cn('shrink-0 flex flex-wrap items-center gap-2 px-3 py-2 border-b text-xs', menu === 'draft' ? 'bg-amber-50 text-amber-900' : 'bg-background text-muted-foreground')} data-testid="kd-menu-note">
          <span className="flex-1 min-w-[200px]">
            {menu === 'draft'
              ? (changed.length
                ? 'Showing the changes to ' + menuNames(changed) + ' not published yet. The kiosks show them once the menu is published.'
                : 'Showing the menu with unpublished changes: there aren\'t any just now, so this is the published menu.')
              : menuNames(changed) + (changed.length === 1 ? ' has' : ' have') + ' changes not published yet (new photos, prices or dishes). The kiosks and this preview show the published menu.'}
          </span>
          {menu === 'draft'
            ? <Btn onClick={() => pickMenu('live')} data-testid="kd-menu-live">Show the published menu</Btn>
            : <Btn onClick={() => pickMenu('draft')} data-testid="kd-menu-draft">Show the changes</Btn>}
        </div>
      )}
      {unpriced.length > 0 && (
        <div className="shrink-0 px-3 py-2 border-b text-xs bg-amber-50 text-amber-900" data-testid="kd-unpriced">
          Not on the kiosk: {unpriced.slice(0, 6).map(d => d.name).join(', ')}{unpriced.length > 6 ? ' and ' + (unpriced.length - 6) + ' more' : ''}.
          {' '}{unpriced.length === 1 ? 'It has' : 'They have'} no price, and no option with a price to choose. Set a price on the Menus page (and publish) to put {unpriced.length === 1 ? 'it' : 'them'} on the kiosk.
        </div>
      )}
      <div className="shrink-0 px-3 py-1.5 border-b text-xs bg-background text-muted-foreground" data-testid="kd-try-note">{tryNote}</div>
      <div ref={box} className="flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-muted/40 p-4">
        {link.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
        {link.error && <div className="max-w-sm"><ErrorNote error={link.error} /></div>}
        {url && (
          <div className="relative shrink-0 rounded-xl overflow-hidden bg-black ring-[6px] ring-neutral-800 shadow-xl" style={{ width: W * scale, height: H * scale }}>
            <iframe ref={frame} key={url} src={url} title="Kiosk preview" data-testid="kd-preview"
              className="absolute left-0 top-0 border-0" style={{ width: W, height: H, transform: `scale(${scale})`, transformOrigin: '0 0' }} />
            {!ready && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/70 p-4 text-center">
                {slow
                  ? <p className="text-white text-sm max-w-[260px]">The preview hasn't started. Check that the till address opens: <span className="break-all">{origin}</span></p>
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
  const [copied, setCopied] = useState(false)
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
    try { await navigator.clipboard.writeText(share.url); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* the field can be copied by hand */ }
  }
  const today = new Date().toISOString().slice(0, 10)
  const err = save.error || renew.error || stop.error
  const settings = (
    <div className="space-y-3">
      <Field label="Menu and prices from">
        <select className={inputCls} value={venueId} onChange={e => { setVenueId(e.target.value); setStreamId('') }} disabled={!canManage} data-testid="kd-share-venue">
          {!venueId && <option value="">Pick a location</option>}
          {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </Field>
      {streams.length > 1 && (
        <Field label="Order as" hint="The revenue stream decides which menus and order types it shows.">
          <select className={inputCls} value={streamId} onChange={e => setStreamId(e.target.value)} disabled={!canManage} data-testid="kd-share-stream">
            <option value="">{streams[0].name} (the first)</option>
            {streams.slice(1).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
      )}
      <Field label="Menu" hint={menu === 'draft'
        ? 'Shows changes saved on the Menus page before they are published, as soon as they are saved, unfinished ones too.'
        : 'What the kiosks show now. Changes on the Menus page appear once the menu is published.'}>
        <select className={inputCls} value={menu} onChange={e => setMenu(e.target.value)} disabled={!canManage} data-testid="kd-share-menu">
          {MENU_VERSIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </Field>
      <Field label="Works until" hint="Leave empty for a link that works until you stop sharing it.">
        <span className="flex items-center gap-2">
          <span className="relative inline-flex items-center h-11 px-3 rounded-lg border bg-background text-sm min-w-[160px] touch-manipulation">
            {until || 'No end date'}
            <input type="date" min={today} value={until} onChange={e => setUntil(e.target.value)} disabled={!canManage} aria-label="Works until"
              onClick={e => { try { e.currentTarget.showPicker?.() } catch { /* already open */ } }} className="absolute inset-0 opacity-0 cursor-pointer" data-testid="kd-share-until" />
          </span>
          {until && canManage && <Btn onClick={() => setUntil('')}>No end date</Btn>}
        </span>
      </Field>
    </div>
  )
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-xl bg-background shadow-xl" role="dialog" aria-label="Share a preview" data-testid="kd-share-dialog">
        <div className="section-head px-4 py-3 flex items-center gap-2">
          <Share2 className="w-4 h-4" /><h2 className="font-semibold text-sm flex-1">Share a preview</h2>
          <button type="button" onClick={onClose} className="p-2 -m-2 rounded-lg touch-manipulation" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-4 space-y-4">
          <p className="text-sm text-muted-foreground">
            A link anyone can open to try this kiosk, no sign-in needed: send it to a brand team, a partner or a designer. It shows the
            design as saved, with the menu and prices of the location you pick. Nothing is ordered or paid.
          </p>
          {share ? (
            <>
              {share.expired && <Note tone="warn">This link has run out: pick a later end date, or none, and save.</Note>}
              {dirty && <Note tone="warn">Changes you haven't saved aren't in the shared preview yet.</Note>}
              <div className="flex gap-3 items-start">
                <div className="flex-1 min-w-0 space-y-2">
                  <input readOnly value={share.url} onFocus={e => e.target.select()} className={cn(inputCls, 'font-mono text-xs')} aria-label="Preview link" data-testid="kd-share-url" />
                  <div className="flex flex-wrap gap-2">
                    <Btn variant="primary" onClick={copy} data-testid="kd-share-copy">{copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied ? 'Copied' : 'Copy link'}</Btn>
                    <a href={share.url} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 h-11 px-3 rounded-lg border text-sm touch-manipulation hover:bg-muted"><ExternalLink className="w-4 h-4" />Open</a>
                  </div>
                  <p className="text-xs text-muted-foreground" data-testid="kd-share-stats">
                    Opened {share.views} {share.views === 1 ? 'time' : 'times'}{share.last_viewed_at ? ', last on ' + new Date(share.last_viewed_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}.
                    {share.created_at ? ' Made ' + new Date(share.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + (share.created_by ? ' by ' + share.created_by : '') + '.' : ''}
                  </p>
                </div>
                {qr && <div className="w-24 h-24 shrink-0 rounded-lg border bg-white p-1" dangerouslySetInnerHTML={{ __html: qr }} />}
              </div>
              {settings}
              {canManage && (
                <div className="space-y-2 border-t pt-3">
                  {changed && <Btn variant="primary" disabled={!venueId || save.isPending} onClick={() => save.mutate()} data-testid="kd-share-save">{save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}Save</Btn>}
                  {confirm === 'new' ? (
                    <div className="rounded-lg border p-3 space-y-2 text-sm" data-testid="kd-share-renew-confirm">
                      <p>Make a new link? The current one stops working straight away, for everyone you sent it to.</p>
                      <div className="flex gap-2"><Btn variant="primary" onClick={() => renew.mutate()} data-testid="kd-share-renew-yes">New link</Btn><Btn onClick={() => setConfirm(null)}>Keep this one</Btn></div>
                    </div>
                  ) : confirm === 'stop' ? (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2 text-sm" data-testid="kd-share-stop-confirm">
                      <p>Stop sharing? The link stops working straight away.</p>
                      <div className="flex gap-2"><button type="button" className="h-11 px-3 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation" onClick={() => stop.mutate()} data-testid="kd-share-stop-yes">Stop sharing</button><Btn onClick={() => setConfirm(null)}>Keep sharing</Btn></div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Btn onClick={() => setConfirm('new')} data-testid="kd-share-renew"><RotateCcw className="w-4 h-4" />New link</Btn>
                      <Btn onClick={() => setConfirm('stop')} data-testid="kd-share-stop"><X className="w-4 h-4" />Stop sharing</Btn>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : canManage ? (
            <>
              {settings}
              <Btn variant="primary" disabled={!venueId || save.isPending} onClick={() => save.mutate()} data-testid="kd-share-make">
                {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}Make a link
              </Btn>
            </>
          ) : (
            <p className="text-sm">This design isn't shared. Someone who can change Store tech can make a link.</p>
          )}
          {err && <ErrorNote error={err} />}
        </div>
      </div>
    </div>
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
  const go = e => { e.preventDefault(); if (name.trim() && !create.isPending) create.mutate() }
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <form onSubmit={go} className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-xl bg-background shadow-xl" role="dialog" aria-label="Save as a new design" data-testid="kd-save-as-dialog">
        <div className="section-head px-4 py-3 flex items-center gap-2">
          <Copy className="w-4 h-4" /><h2 className="font-semibold text-sm flex-1">Save as a new design</h2>
          <button type="button" onClick={onClose} className="p-2 -m-2 rounded-lg touch-manipulation" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-4 space-y-4">
          <p className="text-sm text-muted-foreground" data-testid="kd-save-as-note">
            Saves the design as you see it here{dirty ? ', with the changes you haven\'t saved,' : ''} as a new design and opens it.{' '}
            <strong className="text-foreground">{savedName}</strong> stays as it was last saved{dirty ? ' (your changes go only to the new design)' : ''},
            and kiosks using it keep it. No kiosk uses the new design until you pick it for one in Store tech → Kiosks.
          </p>
          <Field label="Name of the new design">
            <input className={inputCls} maxLength={80} value={name} onChange={e => setName(e.target.value)} data-testid="kd-save-as-name" />
          </Field>
          {create.error && <ErrorNote error={create.error} />}
          <div className="flex flex-wrap gap-2">
            <Btn type="submit" variant="primary" disabled={!name.trim() || create.isPending} data-testid="kd-save-as-go">
              {create.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Copy className="w-4 h-4" />}Save as new design
            </Btn>
            <Btn onClick={onClose}>Cancel</Btn>
          </div>
        </div>
      </form>
    </div>
  )
}

// ── Page ────────────────────────────────────────────────────────

const PANELS = [
  { id: 'brand', title: 'Brand', icon: Palette },
  { id: 'layout', title: 'Layout', icon: LayoutDashboard },
  { id: 'screen', title: 'Screen', icon: Monitor },
  { id: 'start', title: 'Start screen', icon: Home },
  { id: 'languages', title: 'Languages', icon: Languages },
  { id: 'menu', title: 'Menu', icon: LayoutGrid },
  { id: 'choices', title: 'Choices', icon: Sparkles },
  { id: 'checkout', title: 'Paying', icon: CreditCard },
  { id: 'done', title: 'Order done', icon: PartyPopper },
  { id: 'timing', title: 'Timing and access', icon: Timer },
]

function summaryOf(id, d) {
  if (id === 'brand') return d.brand.font_heading + ' / ' + d.brand.font_body
    + (d.brand.colors.bar || d.brand.colors.bar_text ? ', own bottom bar' : '') + (d.brand.colors.rail || d.brand.colors.rail_text ? ', own side menu' : '')
  if (id === 'layout') return [d.layout.header ? 'Top bar' : 'No top bar', d.layout.icon_buttons ? 'icon buttons' : null, d.layout.hero === 'stacked' ? 'dish photo on top' : null,
    d.layout.hero_backdrop ? null : 'no shade behind photos', d.layout.combo_build ? null : 'meal deals keep their photo',
    d.layout.fly_to_order ? null : 'no flight into the order'].filter(Boolean).join(', ')
  if (id === 'screen') return d.screen.short + ' x ' + d.screen.long + (d.screen.shape === 'keep' ? ', keeps its shape' + (d.screen.bars === 'page' ? ' (page colour bars)' : '') : ', fills any screen')
  if (id === 'start') return (d.start.media.length ? d.start.media.length + ' picture' + (d.start.media.length === 1 ? '' : 's') : 'No pictures') + ', ' + (d.start.layout === 'full' ? 'pictures behind' : 'pictures apart')
  if (id === 'languages') return d.languages.enabled.map(c => KIOSK_LANGUAGES.find(l => l.code === c)?.name).join(', ')
  if (id === 'menu') return TILE_LABELS[d.layout.tiles] + ', ' + (d.menu.rail === 'none' ? 'section tiles, ' : '') + (d.menu.home ? bannersText(d.menu) + ', ' + d.menu.featured.length + ' tiles' : 'No home page') + (d.menu.hidden_section_ids.length ? ', ' + d.menu.hidden_section_ids.length + ' sections left off' : '')
  if (id === 'choices') return DISPLAY_LABELS[d.options.display] + ', ' + TILE_LABELS[d.layout.option_tiles].toLowerCase() + (d.layout.option_pictures ? '' : ', words only') + (d.layout.option_align === 'center' ? ', centred' : '') + (d.options.wheel_spin_picks ? ', a spin picks' : '') + (d.options.entrance !== 'none' ? ', ' + CHOICE_ENTRANCES.find(x => x.key === d.options.entrance).label.toLowerCase() : '')
    + (d.options.group_looks.length ? ', ' + d.options.group_looks.length + ' option group' + (d.options.group_looks.length === 1 ? '' : 's') + ' their own way' : '')
  if (id === 'checkout') return [d.checkout.pay_card && 'Card', d.checkout.pay_voucher && (d.checkout.pay_card || d.checkout.pay_counter) && 'Gift voucher', d.checkout.pay_counter && 'At the counter'].filter(Boolean).join(', ') || 'No way to pay'
  if (id === 'done') {
    const big = { auto: 'Tent number if typed', number: 'Order number', tent: d.checkout.number_kind === 'table' ? 'Table number' : 'Tent number', name: 'Customer name' }[d.done.main]
    return [big + ' big', d.done.types.length ? d.done.types.length + ' order type' + (d.done.types.length === 1 ? '' : 's') + ' their own way' : null,
      d.done.receipt_qr ? 'QR receipt' : null, d.done.receipt_email ? 'email receipt' : null].filter(Boolean).join(', ')
  }
  if (id === 'timing') return 'Starts again after ' + d.behaviour.idle_secs + ' s' + (d.behaviour.reach && d.behaviour.reach_media.length ? ', reach pictures' : '') + (d.behaviour.record_journeys ? '' : ', visits not recorded')
  return ''
}

export default function KioskDesigner() {
  const { id } = useParams()
  // The group's own fonts (brand fonts): their @font-face rules on the page, for the canvas and the font lists.
  useBrandFonts()
  const navigate = useNavigate()
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('pos_setup')
  const { venues, venueId, setVenueId, venue } = usePosVenue()
  const { data: setup } = usePosSetup(venueId)
  const { data: designs, isLoading, error } = useQuery({ queryKey: ['kiosk-designs'], queryFn: () => api.get('/pos/kiosk-designs') })
  // Whether Pepper can write here (the chat's own status query; the kiosk demo says no).
  const { data: ai } = useQuery({ queryKey: ['ai-status'], queryFn: () => api.get('/ai/status'), staleTime: 60_000 })
  const wide = useMedia('(min-width: 1015px)')
  const row = designs?.find(x => x.id === id)

  const [draft, setDraft] = useState(null) // { name, settings } as typed
  const saved = useRef(null)
  const [savedKey, setSavedKey] = useState('')
  const keyOf = x => JSON.stringify({ name: x.name.trim(), settings: normaliseDesign(x.settings) })
  const loadedFor = useRef(null)
  useEffect(() => {
    if (!row || loadedFor.current === row.id) return
    loadedFor.current = row.id
    const x = { name: row.name, settings: normaliseDesign(row.settings) }
    saved.current = x
    setDraft(x)
    setSavedKey(keyOf(x))
    setBoxOpen(null)
    setStale(null)
  }, [row])

  const design = useMemo(() => (draft ? normaliseDesign(draft.settings) : null), [draft?.settings]) // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = !!draft && keyOf(draft) !== savedKey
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
    mutationFn: () => api.put('/pos/kiosk-designs/' + id, { name: draft.name.trim(), settings: design }),
    onSuccess: out => {
      const x = { name: out.name, settings: out.settings }
      saved.current = x
      setSavedKey(keyOf(x))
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
  const canAsk = canManage && !!ai?.can_chat
  const askDesign = (brief, { fillEmpty }) => pepper.ask('design', { brief, fillEmpty }).then(done => {
    if (done) { setAskOpen(false); setStale(null) }
  })
  const askBox = (path, brief) => pepper.ask('box', { box: path, brief }).then(done => {
    if (done) { setBoxOpen(null); setStale(null) }
  })

  const [open, setOpen] = useState(() => new Set(['brand']))
  const toggle = p => setOpen(o => { const n = new Set(o); if (n.has(p)) n.delete(p); else n.add(p); return n })
  const [pane, setPane] = useState('settings') // phones: one pane at a time
  const [leaving, setLeaving] = useState(false)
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
    setLeaving(false)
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

  if (isLoading) return <div className="h-full flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
  if (error) return <div className="p-6 max-w-lg"><ErrorNote error={error} /></div>
  if (!row) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-sm">This kiosk design doesn't exist any more.</p>
        <Btn onClick={back}><ArrowLeft className="w-4 h-4" /> Designs</Btn>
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
  const pepperBoxes = canAsk ? {
    paths: new Set(designWords(design, { typeIds: (setup?.order_types || []).filter(t => t.is_active).map(t => t.id) }).map(w => w.path)),
    open: boxOpen, setOpen: setBoxOpen, pepper, askBox,
  } : null
  const lockOf = panelId => (!writing ? null : writing.scope === 'box' && panelOf(writing.box) === panelId ? 'box' : 'all')

  return (
    <div className="h-full flex flex-col overflow-hidden bg-ground" data-testid="kiosk-designer">
      <div className="shrink-0 min-h-[56px] border-b bg-background flex flex-wrap items-center gap-2 px-4 py-2 max-lg:notouch:pl-14">
        {leaving ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="text-xs">Leave without saving?</span>
            <button type="button" onClick={back} className="h-11 px-3 rounded-lg bg-destructive text-destructive-foreground text-xs font-medium touch-manipulation">Leave</button>
            <button type="button" onClick={() => setLeaving(false)} className="h-11 px-3 rounded-lg border text-xs touch-manipulation hover:bg-muted">Stay</button>
          </span>
        ) : (
          <button type="button" onClick={() => (dirty ? setLeaving(true) : back())} data-testid="kd-back"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground min-h-[44px] px-2 touch-manipulation">
            <ArrowLeft className="w-4 h-4" /> Designs
          </button>
        )}
        <div className="min-w-[150px] flex-1">
          <p className="text-sm font-semibold truncate">{draft.name.trim() || 'Kiosk design'}</p>
          <p className="text-[11px] text-muted-foreground truncate">
            Kiosk design · {kiosks.length ? 'used by ' + kiosks.map(k => k.name).join(', ') : 'no kiosk at ' + (venue?.name || 'this venue') + ' uses it'}
          </p>
        </div>
        <VenueSelect venues={venues} venueId={venueId} onChange={setVenueId} />
        <Btn onClick={() => setSharing(true)} data-testid="kd-share">
          <Share2 className="w-4 h-4" /> <span className="hidden sm:inline">{row.share ? 'Shared' : 'Share'}</span>
        </Btn>
        {canManage ? (
          <>
            {dirty && <Btn onClick={discard} disabled={!!writing}>Discard</Btn>}
            <Btn onClick={() => setSavingAs(true)} disabled={save.isPending || !!writing} title="Save as a new design" data-testid="kd-save-as">
              <Copy className="w-4 h-4" /> <span className="hidden sm:inline">Save as</span>
            </Btn>
            <Btn variant="primary" disabled={!dirty || !draft.name.trim() || save.isPending || !!writing} onClick={() => save.mutate()}
              title={writing ? ASSISTANT_NAME + ' is writing' : undefined}>
              {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} <span data-testid="kd-save">{dirty ? 'Save' : 'Saved'}</span>
            </Btn>
          </>
        ) : <span className="text-xs text-muted-foreground px-2">View only</span>}
      </div>
      {save.isError && <div className="shrink-0 bg-destructive/10 text-destructive text-sm px-4 py-2 border-b">Save failed: {save.error?.message || String(save.error)}</div>}
      {(writing?.scope === 'design' || pepper.done || pepperNote || (stale && !dirty)) && (
        <div className="shrink-0 bg-background border-b px-4 py-2 space-y-2" data-testid="kd-pepper-area">
          {pepperNote && (
            <div role={pepperNote.kind === 'error' ? 'alert' : 'status'} data-testid="kd-pepper-note"
              className={cn('flex items-start gap-2 rounded-md pl-3 text-sm', pepperNote.kind === 'error' ? 'bg-destructive/10 text-destructive' : 'bg-muted/50 text-muted-foreground')}>
              <p className="flex-1 py-3">{pepperNote.text}</p>
              <button type="button" onClick={() => setPepperNote(null)} aria-label="Close"
                className="w-12 h-12 shrink-0 inline-flex items-center justify-center rounded-md hover:bg-accent touch-manipulation"><X className="w-4 h-4" /></button>
            </div>
          )}
          <PepperStrip key={pepper.done?.id ?? 'pepper'} pepper={pepper} wide={wide} testId="kd-pepper" waitScope="design"
            summary={wroteWords} saveLine="Saving changes every kiosk using this design straight away." />
          {stale && !dirty && !pepper.done && (
            <div className="flex items-start gap-2 text-sm" role="status" data-testid="kd-pepper-translations">
              <Languages className="w-4 h-4 mt-3.5 shrink-0" />
              <p className="flex-1 py-2">
                Saved. Some of the words {ASSISTANT_NAME} wrote have translations that still hold the old words:{' '}
                <Link to="/menus/translations" className="inline-flex items-center min-h-[48px] text-primary underline underline-offset-2 touch-manipulation">
                  update them on Menus &gt; Translations
                </Link>.
              </p>
              <button type="button" onClick={() => setStale(null)} aria-label="Close"
                className="w-12 h-12 shrink-0 inline-flex items-center justify-center rounded-md hover:bg-accent touch-manipulation"><X className="w-4 h-4" /></button>
            </div>
          )}
        </div>
      )}
      {sharing && <ShareDialog designId={id} share={row.share} dirty={dirty} venues={venues} defaultVenueId={venueId} canManage={canManage} onClose={() => setSharing(false)} />}
      {savingAs && canManage && (
        <SaveAsDialog draft={draft} design={design} savedName={saved.current?.name || row.name} dirty={dirty}
          onSaved={savedAs} onClose={() => setSavingAs(false)} />
      )}

      <div className="md:hidden shrink-0 px-4 py-2 border-b bg-background">
        <Segmented value={pane} onChange={setPane} className="w-full [&>button]:flex-1"
          options={[{ value: 'settings', label: 'Settings' }, { value: 'preview', label: 'Preview' }]} />
      </div>

      <div className="flex-1 min-h-0 flex">
        <div className={cn('md:w-[360px] lg:w-[420px] xl:w-[460px] shrink-0 md:border-r overflow-y-auto w-full', pane !== 'settings' && 'max-md:hidden')}>
          <div className="p-4 space-y-3">
            {!canManage && <ReadOnlyNotice what="kiosk designs" />}
            {canAsk && (
              <div className="rounded-xl border bg-background p-3 space-y-2" data-testid="kd-pepper-ask">
                {!askOpen ? (
                  <button type="button" onClick={() => setAskOpen(true)} disabled={!!writing} data-testid="kd-pepper-open"
                    className="w-full min-h-[48px] px-3 rounded-lg border text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-muted touch-manipulation disabled:opacity-50">
                    <Sparkles className="w-4 h-4 text-primary" /> Write the kiosk&apos;s words with {ASSISTANT_NAME}
                  </button>
                ) : (
                  <>
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium">Write the kiosk&apos;s words with {ASSISTANT_NAME}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {ASSISTANT_NAME} rewrites every box with words in it: the start screen, banners, tiles, checkout and order done.
                          An empty box shows the kiosk&apos;s own words (in every language), the order type&apos;s or section&apos;s name, or
                          nothing: tick &quot;Also fill empty boxes&quot; to have those written too. Pictures, colours, dishes and prices stay
                          as they are, and nothing is saved until you press Save.
                        </p>
                      </div>
                      <button type="button" onClick={() => setAskOpen(false)} disabled={writing?.scope === 'design'} aria-label="Close"
                        className="w-12 h-12 shrink-0 -mt-2 -mr-2 inline-flex items-center justify-center rounded-md hover:bg-accent touch-manipulation disabled:opacity-50">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <AskRow testId="kd-pepper-row" fillTick writing={writing?.scope === 'design'} busy={!!writing}
                      placeholder="e.g. friendlier, or words for a breakfast kiosk" onWrite={askDesign} />
                  </>
                )}
              </div>
            )}
            <ReadOnlyFieldset disabled={!canManage || !!writing}>
              <Field label="Design name" hint="Shown in Store tech when picking a kiosk's design.">
                <input className={inputCls} maxLength={80} value={draft.name} onChange={e => setDraft(x => ({ ...x, name: e.target.value }))} data-testid="kd-name" />
              </Field>
            </ReadOnlyFieldset>
            {[...problems, ...kioskProblems].map(p => <Note key={p} tone="warn">{p}</Note>)}
            <PepperCtx.Provider value={pepperBoxes}>
            {PANELS.map(p => (
              <Panel key={p.id} id={p.id} icon={p.icon} title={p.title} summary={summaryOf(p.id, design)}
                open={open.has(p.id)} onToggle={() => toggle(p.id)} canManage={canManage} writing={lockOf(p.id)}>
                {p.id === 'brand' && <BrandPanel {...panelProps} />}
                {p.id === 'layout' && <LayoutPanel {...panelProps} />}
                {p.id === 'screen' && <ScreenPanel {...panelProps} />}
                {p.id === 'start' && <StartPanel {...panelProps} />}
                {p.id === 'languages' && <LanguagesPanel {...panelProps} />}
                {p.id === 'menu' && <MenuPanel {...panelProps} />}
                {p.id === 'choices' && <ChoicesPanel {...panelProps} />}
                {p.id === 'checkout' && <CheckoutPanel {...panelProps} />}
                {p.id === 'done' && <DonePanel {...panelProps} />}
                {p.id === 'timing' && <TimingPanel {...panelProps} />}
              </Panel>
            ))}
            </PepperCtx.Provider>
          </div>
        </div>
        <div className={cn('flex-1 min-w-0 flex', pane !== 'preview' && 'max-md:hidden')}>
          {venueId
            ? <Preview designId={id} design={design} venueId={venueId} setup={setup} streams={streams} stream={stream} onStream={setStreamId} show={show} />
            : <p className="m-auto text-sm text-muted-foreground p-6">Add a venue to see the preview.</p>}
        </div>
      </div>
    </div>
  )
}
