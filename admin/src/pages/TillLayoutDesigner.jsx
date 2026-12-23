// src/pages/TillLayoutDesigner.jsx
//
// A till layout (/pos/layouts/:id, migration 228; shared/pos/tillLayout.js):
// the till's order screen as a grid of cells holding zones (the order,
// categories, dishes, your own buttons, a dish's choices, seats). Drag a zone
// to move it and its corner to resize it, or set its place with the steps
// in the panel; each zone has its own grid of buttons, text size and what
// happens when more than fits. The canvas draws each zone's buttons with
// packCells(), as the till does, using the dishes, discounts, tenders and
// charges of the venue picked at the top. Explicit Save; a layout with problems (no
// Order zone, zones overlapping) can't be saved.
//
// Each zone with buttons sets where the words sit on them (across, and up
// and down); the preview places them with buttonTextStyle(), as the till does.
//
// The Menus zone switches the menu the till shows (as More > Menus does):
// all of the till's menus or the ones picked, in their order, with a Menu
// times button and each menu's times on the tills (setup menus' till_times,
// Menus > Menu times; a menu off on the tills never shows there).
//
// Dish choices zones are drawn as outlines over the zones under them (they
// only fill while a dish is being added: Show a dish being added fills them),
// so the zones under them stay in sight and can be tapped. The page keeps
// room for its scrollbar (scrollbar-gutter): the canvas takes its size from
// the width, and a scrollbar coming and going would otherwise resize it in a
// loop (the shake). A tall screen (upright tablet) is fitted to the window's
// height.
//
// A category's dishes zone (up to 8) shows the dishes of the one category
// picked in its panel, always, whatever the Categories zone shows; it and the
// Dishes zone can leave dishes out (hide_item_ids: tapped off in the
// category's list, or picked for the Dishes zone). The preview leaves them out
// too (shownDishIds()).
//
// Pop-ups (dashed purple, their name tab at the bottom left) are drawn as
// outlines too: on the till they show only when a button opens them (Open a
// pop-up), over their own cells with the rest of the screen covered behind
// them. Selected, one fills to show how it looks: its border and shadow, its
// window controls (name and X) and its own buttons (one can be Close).
//
// Phone layouts (12 Nov 2026). Made for: a tablet or bigger screen, or a
// phone (layout.phone; a phone-sized till draws only phone layouts, and the
// preview offers phone screens). Any zone but Buttons and Dish choices can
// show As a pop-up (zone.show): it leaves the screen and is drawn as a dashed
// purple outline like a Pop-up zone, with the same settings (name, border,
// window controls, how it closes, the buttons that open it) plus what it
// covers: its own space or the whole screen. The Order zone as a pop-up needs
// a button that opens it (a problem until it has one); that button says the
// order's items and total on the till. A zone with buttons can be laid out as
// a list (zone.view): one button a row, its words on the left and its second
// line (a price, a menu's times) on the right. Pop-ups that share a corner
// (a phone layout's Order and Categories often cover the same cells) stack
// their name tabs, so each can be tapped. Words typed into the layout (a
// pop-up's name, a button's words) go through WordsInput, which keeps a space
// typed at the end while the box has the focus (the layout is tidied, and so
// trimmed, on every change).
//
// The look (14 Nov 2026). Each zone's panel ends with Look: the zone's
// background (not the Order's), its border (none, thin, bold or dotted, in a
// colour) and the border of its buttons (standard: each button's own). The
// layout's Behind the zones colour fills the gaps and any cells no zone
// takes. A Label zone is words on the screen (WordsArea keeps a new line or a
// space typed at the end while it has the focus), in a size, colour and place.
// A category's dishes zone can colour its dish buttons and show the
// category's name above them. Zones a layout can have several of have
// Duplicate (copyZone(): the copy goes in the first free space of its size).
// The canvas draws all of it through the same zoneBoxStyle(),
// buttonBorderStyle() and categoryButtonStyle() the till uses.
//
// Taps (22 Nov 2026, migration 266; shared/pos/tillTaps.js): the Taps
// button colours the preview's buttons by how often the tills tapped them
// (GET /api/pos/till-layouts/:id/taps: the last 7, 30 or 90 days, all tills
// or one, and one person's for those who can read Till reports), with the
// most tapped buttons listed (the preview shows a zone's first page and a
// Dishes zone's first category only).
//
// Pepper (17 Dec 2026; the Pepper in the designers spec, 2.3;
// shared/pos/tillLayoutAssist.js): Write with Pepper at the top writes the
// layout's words (the buttons' words, the pop-ups' titles, the Label zones'
// words), Write this with Pepper in a zone's panel that zone's. The answer
// (POST /api/ai/till-layouts/:id/words, with the venue picked at the top,
// whose setup names the dishes, tenders and charges) goes into the draft
// unsaved, with Undo (components/ai/PepperAssist.jsx). The canvas, the
// panels, Save and Discard are locked while Pepper writes; a load of the
// layout (loadKey) drops an answer still on its way, and Save and Discard
// close the strip. Only those who can change layouts and use Pepper see it.
// Put the most used first, at the top of the Taps panel (spec 2.3.1;
// shared/pos/tillReorder.js), puts the whole layout's or the picked zone's
// buttons in a new order from every till's taps, the dishes sold on the
// tills (Till reports viewers), or both (POST /api/ai/till-layouts/:id/reorder).
// The server decides the order and Pepper writes a line of reason per zone;
// it goes in through the same hook, so one strip and one Undo at a time.
// Its wait and its notes show in the card while Taps is on.
//
// How the page is laid out (Counter step 11, 23 Dec 2026): one row on top (the
// name, whether it is saved, Undo and Redo, Save), the till's picture, and the
// settings beside it. What shows on the picture is picked in tabs: the order
// screen, a dish being added, each pop-up. The settings are the layout's, the
// zone's when one is picked, or the button's when one is tapped in the
// picture or in its zone's list; what is rarely needed is folded. A zone with
// more buttons than fit has its pages as tabs under the picture. Dishes and
// other buttons are added in a window with a search. Every change is a step
// of shared/editHistory.js, and a fresh copy from the server never replaces
// work not saved.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, Loader2, Plus, Minus, AlertTriangle, Info, X, Search, AlignLeft, AlignCenter, AlignRight,
  AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, LayoutGrid, List, Smartphone,
  Tablet, Copy, Flame, Sparkles, EyeOff, ChevronRight,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import {
  Btn, Check, Chip, ConfirmDelete, ErrorNote, Field, IconBtn, Modal, Note, PageHeader, Pick, Section, Segmented,
  SortableRows, Tabs, inputCls,
} from '@/components/kit'
import { usePosVenue, usePosSetup, ColourPick, Fold, Picks, money } from '@/components/pos/shared'
import { buttonsSays, layoutUsedBy, lookSays, many, placeSays } from '@/components/pos/tillWords'
import { DishPickerModal } from '@/components/menus/DishPicker'
import { useAiStatus } from '@/components/ai/ChatView'
import { AskRow, PepperStrip, usePepperProposal } from '@/components/ai/PepperAssist'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { canRedo, canUndo, change, redo, startHistory, undo } from '@shared/editHistory.js'
import { layoutBoxes, wroteWords } from '@shared/pos/tillLayoutAssist.js'
import { canReorder, isOrder, wroteOrder } from '@shared/pos/tillReorder.js'
import {
  ZONE_TYPES, zoneLabel, GRID_ZONES, OVERFLOWS, CHOICE_KINDS, COVERS, BUTTON_ACTIONS, actionOf, CHECK_BUTTONS,
  normaliseTillLayout, layoutProblems, layoutWarnings, packCells, buttonLabel, choiceZones, overlaps, buttonTextStyle,
  ALIGNS, VALIGNS, SEAT_PARTS, LAYOUT_COLS, LAYOUT_ROWS, ZONE_GRID, FONT, MAX_ZONES, MAX_BUTTONS, LABEL_MAX,
  MENU_TAPS, MAX_MENUS, popupCloseProblem, shownDishIds, MAX_HIDDEN,
  floats, isPopup, isList, popupTitle, popupOpeners, POPUP_ZONES, gridDefaults, SHOWS, VIEWS,
  categoriesZoneOf, dishesZonesOf,
  BUTTON_ZONES, BORDER_STYLES, BUTTON_BORDERS, LABEL_TEXT_MAX, LABEL_FONT, NAME_FONT,
  copyZone, zoneBoxStyle, zoneInk, buttonBorderStyle, categoryButtonStyle,
} from '@shared/pos/tillLayout.js'
import { chargeValueText } from '@shared/pos/charges.js'
import { timesLabel } from '@shared/menuTimes.js'
import { heatShare, heatColour, heatInk, TAPS_KEEP_DAYS } from '@shared/pos/tillTaps.js'
import { DesignerBar, othersSaved } from '@/components/layout/designer'
import { useUnsavedWork } from '@/components/layout/leaveGuard'

// Screens to preview on: the till's top bar takes 64 px, the layout the rest.
// A layout made for a phone previews on the phone screens (upright: a
// phone-sized till is one up to 639 px wide), any other on the rest.
const SCREENS = [
  { key: '1280x800', w: 1280, h: 800, label: 'Tablet, 1280 x 800' },
  { key: '1024x768', w: 1024, h: 768, label: 'Tablet, 1024 x 768' },
  { key: '1920x1080', w: 1920, h: 1080, label: 'Screen, 1920 x 1080' },
  { key: '800x1280', w: 800, h: 1280, label: 'Upright tablet, 800 x 1280' },
  { key: '390x844', w: 390, h: 844, label: 'Phone, 390 x 844', phone: true },
  { key: '360x740', w: 360, h: 740, label: 'Small phone, 360 x 740', phone: true },
  { key: '430x932', w: 430, h: 932, label: 'Big phone, 430 x 932', phone: true },
]
const screensFor = phone => SCREENS.filter(s => !!s.phone === !!phone)
// The screen last previewed on, kept apart for phone layouts.
const screenStore = phone => (phone ? 'maca_layout_screen_phone' : 'maca_layout_screen')
const storedScreen = phone => { try { return localStorage.getItem(screenStore(phone)) } catch { return null } }
const TOP_BAR = 64
const TINTS = { check: '#e0e7ff', categories: '#dcfce7', menus: '#ffedd5', items: '#fef3c7', category: '#ecfccb', buttons: '#fce7f3', modifiers: '#e0f2fe', seats: '#ede9fe', popup: '#fae8ff', label: '#f1f5f9' }
// Backgrounds to pick from (and a colour of your own): light ones, then dark.
const BACKGROUNDS = ['#f1f5f9', '#e2e8f0', '#fef3c7', '#dcfce7', '#e0f2fe', '#fce7f3', '#1f2a44', '#0f172a']
const NEEDS_TARGET = { item: 'item_id', discount_preset: 'preset_id', tender: 'tender', charge: 'charge_id', open_popup: 'popup_id' }
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
// A picture's choices as the kit's: { key, label } to { value, label }.
const asOptions = list => list.map(o => ({ value: o.key, label: o.label }))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function freshId(taken, base) {
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(base + n)) return base + n
}
const ZONE_BASE = { check: 'order', categories: 'cats', menus: 'menus', items: 'dishes', category: 'category', buttons: 'buttons', modifiers: 'choices', seats: 'seats', popup: 'popup', label: 'label' }

/** How a zone is named in lists and notes: Pop-up: Drinks, Dish choices: Must pick, Buttons 2, Order (pop-up). */
function zoneName(z, layout, names = null) {
  if (z.type === 'popup') return 'Pop-up: ' + z.title
  // A zone shown as a pop-up says so (and its own name, when it has one).
  const pop = isPopup(z) ? ' (pop-up' + (z.title ? ': ' + z.title : '') + ')' : ''
  if (z.type === 'category' && z.section_id && names?.sections.get(z.section_id)) return 'Dishes: ' + names.sections.get(z.section_id).title + pop
  if (z.type === 'modifiers') return zoneLabel(z.type) + ': ' + (CHOICE_KINDS.find(k => k.key === z.kind)?.label || '')
  // A Label zone by its words (the first line).
  if (z.type === 'label' && z.text) return 'Label: ' + z.text.split('\n')[0]
  const same = (layout?.zones || []).filter(x => x.type === z.type)
  return zoneLabel(z.type) + (same.length > 1 ? ' ' + (same.indexOf(z) + 1) : '') + pop
}

/** A pop-up as a button's target names it: its name, and the zone it is when it isn't a Pop-up zone. */
const popupOption = z => popupTitle(z) + (z.type === 'popup' ? '' : ' (the ' + zoneLabel(z.type) + ' zone)')

/**
 * What the button that opens a pop-up says under its words on the till, as
 * an example: the order's items and total, the category open.
 */
function openerNote(popup, { setup, names, layout }) {
  if (!popup) return null
  if (popup.type === 'check') return '3 items · £19.50'
  if (popup.type === 'categories') {
    const first = popup.sections?.[0] || (setup?.sections || [])[0]?.id
    return names.sections.get(first)?.title || null
  }
  return null
}

/** Where a new zone goes: a free rectangle as near the wanted size as there is. */
function placeZone(layout, type) {
  const { cols, rows, zones } = layout
  const solid = zones.filter(z => !floats(z))
  // A pop-up opens over the middle of the screen, over whatever is there.
  if (type === 'popup') return { x: Math.floor(cols / 4), y: Math.floor(rows / 4), w: Math.max(1, Math.round(cols / 2)), h: Math.max(1, Math.round(rows / 2)) }
  if (type === 'modifiers') {
    const over = zones.find(z => z.type === 'items') || zones.find(z => z.type === 'categories')
    if (over) return { x: over.x, y: over.y, w: over.w, h: over.h }
  }
  const want = {
    check: { w: Math.round(cols / 3), h: rows },
    categories: { w: Math.round(cols / 2), h: 1 },
    menus: { w: Math.round(cols / 2), h: 1 },
    items: { w: Math.round(cols / 2), h: Math.max(2, rows - 2) },
    category: { w: Math.round(cols / 2), h: 2 },
    buttons: { w: Math.round(cols / 2), h: 2 },
    modifiers: { w: Math.round(cols / 2), h: Math.round(rows / 2) },
    seats: { w: Math.round(cols / 2), h: 1 },
    label: { w: Math.round(cols / 3), h: 1 },
  }[type]
  const free = r => type === 'modifiers' || !solid.some(z => overlaps(z, r))
  for (let h = Math.min(rows, want.h); h >= 1; h--) {
    for (let w = Math.min(cols, want.w); w >= 1; w--) {
      for (let y = 0; y + h <= rows; y++) for (let x = 0; x + w <= cols; x++) if (free({ x, y, w, h })) return { x, y, w, h }
    }
  }
  return { x: 0, y: 0, w: 1, h: 1 }
}

function useWidth(ref) {
  const [w, setW] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [ref])
  return w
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

function useWindowHeight() {
  const [h, setH] = useState(() => window.innerHeight)
  useEffect(() => {
    const on = () => setH(window.innerHeight)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return h
}

/** A layout from the server as the page edits it. */
const freshOf = l => ({ name: l.name, layout: normaliseTillLayout(l.layout) })
const typingIn = el => !!el?.closest?.('input, textarea, select, [contenteditable="true"]')

function TillLayoutDesigner() {
  const { id } = useParams()
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const perm = usePermission('pos_setup')
  const { canManage } = perm
  // Going by sales is for those who can see Till reports (the server checks it too).
  const { canView: canSales } = usePermission('pos_reports')
  const { venues, venueId } = usePosVenue({ keepsWork: true })
  const { data: setup } = usePosSetup(venueId)
  const { data: discounts = [] } = useQuery({ queryKey: ['pos-discounts'], queryFn: () => api.get('/pos/discounts') })
  const { data: saved, error, isLoading } = useQuery({ queryKey: ['till-layout', id], queryFn: () => api.get('/pos/till-layouts/' + id) })
  // The layout as it is here, with every step back and forward (shared/editHistory.js).
  const [hist, setHist] = useState(null)
  const draft = hist?.present || null
  // Changes with one `merge` key close together are one step: typing a word, holding a + down.
  const setDraft = useCallback((next, merge = null) => setHist(h => (h ? change(h, next, { merge }) : h)), [])
  const [selId, setSelId] = useState(null)
  // The button being edited in the selected zone: its page shows in the preview.
  const [selB, setSelB] = useState(null)
  // The page of a zone's buttons the preview shows, when it has several: { zone, at }.
  const [page, setPage] = useState(null)
  // Dish choices zones are outlines until this fills them (a dish being added).
  const [showChoices, setShowChoices] = useState(false)
  const [picking, setPicking] = useState(null)   // 'zone' | 'button': the window that adds one
  // The screen previewed on: one remembered for phone layouts, one for the rest.
  const [screenKeys, setScreenKeys] = useState(() => ({ false: storedScreen(false), true: storedScreen(true) }))

  // The heat map: off until asked for (it reads the tills' counts).
  const [heatOn, setHeatOn] = useState(false)
  const [heatQ, setHeatQ] = useState({ days: 30, device_id: '', staff_id: '' })
  const taps = useQuery({
    queryKey: ['till-layout-taps', id, heatQ],
    queryFn: () => api.get('/pos/till-layouts/' + id + '/taps?' + new URLSearchParams(Object.entries(heatQ).filter(([, v]) => v !== '')).toString()),
    enabled: heatOn,
  })

  // Each load of the layout into the page (the first, or a fresh copy over
  // nothing unsaved) has its own key: an answer from Pepper for an earlier
  // load is never put in.
  const loads = useRef(0)
  const loaded = useRef(null)
  const [loadKey, setLoadKey] = useState(null)
  // What the server has: { id, fresh }. Not saved yet = the draft differs from it.
  const server = useRef(null)
  const [base, setBase] = useState(null)
  const [others, setOthers] = useState(false)   // someone else saved it under changes made here
  const now = useRef(null)
  now.current = draft
  useEffect(() => {
    if (!saved) return
    const fresh = freshOf(saved)
    const was = server.current?.id === id ? server.current.fresh : null
    // Only who uses it changed, or this page's own save came back.
    if (was && same(was, fresh)) return
    const held = was && now.current && !same(now.current, was) && !same(now.current, fresh)
    server.current = { id, fresh }
    setBase(fresh)
    setOthers(!!held)
    if (held) return
    setHist(startHistory(fresh))
    const key = id + '|' + ++loads.current
    loaded.current = key
    setLoadKey(key)
  }, [saved, id])
  useEffect(() => { setSelB(null); setPage(null) }, [selId])
  // Other settings start at their top.
  const side = useRef(null)
  useEffect(() => { side.current?.scrollTo?.({ top: 0 }) }, [selId, selB])

  // Pepper writes the words: the answer goes into the draft, unsaved.
  const wide = useMedia('(min-width: 1015px)')
  const { data: ai } = useAiStatus()
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState(null)   // { kind: 'error' | 'info', text, lines, from }
  // Which ask the hook's note is about ('words' or 'reorder'), and a reorder
  // that found nothing to move (its notes, said as information, not an error).
  const asked = useRef('words')
  const unchanged = useRef(null)
  const pepperNote = n => setNote(n && (n.kind === 'error' && unchanged.current
    ? { kind: 'info', text: n.text, lines: unchanged.current, from: asked.current }
    : { ...n, from: asked.current }))
  const pepper = usePepperProposal({
    draft, setDraft, loadKey, loaded, setNote: pepperNote,
    send: async (d, scope, { brief, zoneId = null, fillEmpty = false, days, by }) => {
      asked.current = scope === 'reorder' ? 'reorder' : 'words'
      unchanged.current = null
      if (scope === 'reorder') {
        try {
          const r = await api.post('/ai/till-layouts/' + id + '/reorder', {
            name: d.name, layout: d.layout, venue_id: venueId || null, scope: zoneId ? 'zone' : 'layout', zone_id: zoneId, days, by,
          })
          return { next: { ...d, layout: normaliseTillLayout(r.proposal.layout) }, changed: r.changed, notes: r.notes }
        } catch (e) {
          if (e?.status === 422 && e.body?.code === 'unchanged') unchanged.current = Array.isArray(e.body.notes) ? e.body.notes : []
          throw e
        }
      }
      const r = await api.post('/ai/till-layouts/' + id + '/words', {
        name: d.name, layout: d.layout, venue_id: venueId || null, scope, zone_id: zoneId, brief, fill_empty: !!fillEmpty,
      })
      return { next: { ...d, layout: normaliseTillLayout(r.proposal.layout) }, changed: r.changed, notes: r.notes }
    },
  })

  const save = useMutation({
    mutationFn: ({ sent }) => api.put('/pos/till-layouts/' + id, { name: sent.name.trim() || base.name, layout: sent.layout }),
    onSuccess: (out, { sent, key }) => {
      qc.invalidateQueries({ queryKey: ['till-layouts'] })
      qc.invalidateQueries({ queryKey: ['pos-setup'] })
      if (loaded.current !== key) return qc.invalidateQueries({ queryKey: ['till-layout', id] })
      // What was saved is what the server has now; what was changed meanwhile, and every step back, stays.
      server.current = { id, fresh: freshOf(out) }
      setBase(server.current.fresh)
      setOthers(false)
      // Tidied by the server (a button of a discount since deleted is gone): that goes on screen, with no step to undo.
      const { fresh } = server.current
      setHist(h => (h && h.present === sent && !same(sent, fresh) ? { ...h, present: fresh } : h))
      qc.setQueryData(['till-layout', id], out)
      pepper.close()
      setNote(null)
    },
  })

  // The venue's sections and dishes by id, for the preview and the pickers.
  const names = useMemo(() => {
    const sections = new Map((setup?.sections || []).map(s => [s.id, s]))
    const items = Object.fromEntries((setup?.items || []).map(i => [i.id, i]))
    return { sections, items }
  }, [setup])

  const dirty = !!draft && !!base && !same({ ...draft, name: draft.name.trim() || base.name }, base)
  useUnsavedWork(canManage && dirty)
  // Nothing changes the draft while Pepper writes: the answer goes in only
  // over the draft it was asked about.
  const editable = canManage && !pepper.writing
  // Undo and Redo by the keyboard, but not while typing: a box has its own.
  useEffect(() => {
    if (!editable) return undefined
    const onKey = e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'z' || typingIn(e.target) || document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      setHist(h => (h ? (e.shiftKey ? redo(h) : undo(h)) : h))
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [editable])

  if (isLoading || !draft || !base) {
    return (
      <div className="flex flex-col h-full">
        <PageHeader title="Till layout"><Btn onClick={() => navigate('/pos/layouts')}><ArrowLeft className="w-4 h-4" /> Till layouts</Btn></PageHeader>
        <div className="px-4 sm:px-6"><ErrorNote error={error} />{!error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}</div>
      </div>
    )
  }

  const layout = draft.layout
  const problems = layoutProblems(layout)
  const warnings = layoutWarnings(layout)
  const sel = layout.zones.find(z => z.id === selId) || null
  const button = (sel?.buttons || []).find(b => b.id === selB) || null
  const setLayout = (fn, merge) => setDraft(d => ({ ...d, layout: normaliseTillLayout(fn(d.layout)) }), merge)
  const patchZone = (zid, patch) => setLayout(l => ({ ...l, zones: l.zones.map(z => (z.id === zid ? { ...z, ...patch } : z)) }), mergeKey(zid, patch))
  const addZone = type => {
    const taken = new Set(layout.zones.map(z => z.id))
    const zid = freshId(taken, ZONE_BASE[type])
    const base = { id: zid, type, ...placeZone(layout, type) }
    if (type === 'modifiers') {
      const kinds = layout.zones.filter(z => z.type === 'modifiers').map(z => z.kind)
      base.kind = kinds.includes('required') ? 'optional' : kinds.includes('optional') ? 'required' : kinds.includes('all') ? 'optional' : 'all'
    }
    // A new Dishes zone follows the first Categories zone no Dishes zone follows yet.
    if (type === 'items') {
      const free = layout.zones.find(z => z.type === 'categories' && !dishesZonesOf(layout, z).length)
      if (free) base.follows = free.id
    }
    if (type === 'popup') {
      const titles = new Set(layout.zones.filter(z => z.type === 'popup').map(z => z.title))
      let n = titles.size + 1
      while (titles.has('Pop-up ' + n)) n++
      base.title = 'Pop-up ' + n
    }
    setLayout(l => ({ ...l, zones: [...l.zones, base] }))
    setSelId(zid)
  }
  // A pop-up taken out takes the buttons that open it with it (normaliseTillLayout drops them).
  const removeZone = zid => { setLayout(l => ({ ...l, zones: l.zones.filter(z => z.id !== zid) })); setSelId(null) }
  // A copy of a zone the layout can have several of, in the first free space of its size.
  const duplicate = zid => {
    const r = copyZone(layout, zid)
    if (!r) return
    setDraft(d => ({ ...d, layout: r.layout }))
    setSelId(r.id)
  }
  const screens = screensFor(layout.phone)
  const screen = screens.find(s => s.key === screenKeys[!!layout.phone]) || screens[0]
  const pickScreen = k => {
    setScreenKeys(v => ({ ...v, [!!layout.phone]: k }))
    try { localStorage.setItem(screenStore(layout.phone), k) } catch { /* private mode */ }
  }
  const venue = setup?.venue?.name || 'the venue'
  const tenders = setup?.settings?.tenders || []
  const charges = setup?.charges || []
  const ctx = { setup, names, discounts, tenders, charges, layout, heat: heatOn ? taps.data || null : null, page }
  const canAsk = canManage && !!ai?.can_chat
  // A zone's ask waits in its own panel while that panel is open; anywhere
  // else, and for the whole layout, the strip shows the wait.
  // The reorder's wait and notes show in its card while Taps is on.
  const waitHere = !!pepper.writing && !(pepper.writing.scope === 'zone' && pepper.writing.zoneId === sel?.id && !button)
    && !(pepper.writing.scope === 'reorder' && heatOn)
  const cardNote = heatOn && note?.from === 'reorder' ? note : null
  const bandNote = cardNote ? null : note
  const order = isOrder(pepper.done?.changed)
  const zonePepper = canAsk ? { pepper, ask: (zoneId, brief, fillEmpty) => pepper.ask('zone', { zoneId, brief, fillEmpty }) } : null
  const reorder = canAsk ? { pepper, sel, canSales, note: cardNote, ask: opts => pepper.ask('reorder', opts) } : null
  // Back to what is saved, as one step like any other: Undo brings the changes back. Not when it shows what
  // someone else saved: a step back from there would put the old draft over theirs.
  const discard = () => {
    if (others) setHist(startHistory(base))
    else setDraft(base)
    setOthers(false)
    save.reset()
    pepper.close()
    setNote(null)
  }

  // What the picture shows: the order screen, a dish being added, or a pop-up open.
  const popups = layout.zones.filter(isPopup)
  const choices = layout.zones.some(z => z.type === 'modifiers')
  const shows = [
    { key: 'screen', label: 'The order screen' },
    ...(choices ? [{ key: 'adding', label: 'A dish being added' }] : []),
    ...popups.map(z => ({ key: 'z:' + z.id, label: popupTitle(z) })),
  ]
  const showing = isPopup(sel) ? 'z:' + sel.id : showChoices || sel?.type === 'modifiers' ? 'adding' : 'screen'
  const show = key => {
    setShowChoices(key === 'adding')
    if (key.startsWith('z:')) setSelId(key.slice(2))
    else if (sel && floats(sel)) setSelId(null)
  }
  const pages = sel && GRID_ZONES.includes(sel.type) ? packCells(previewCells(sel, ctx).map(c => ({ w: c.w || 1, h: c.h || 1 })), sel).pages.length : 0
  const pageAt = pages > 1 ? pageShown(sel, ctx, selB) : 0
  const blocked = problems.length > 0
  const step = fn => setHist(h => fn(h))

  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="tl-designer" data-dirty={dirty ? '1' : '0'}>
      <DesignerBar name={draft.name.trim() || base.name} back="Back to Till layouts" onBack={() => navigate('/pos/layouts')} backTestid="tl-back" perm={perm}
        dirty={dirty} save={save} saveOff={blocked || !!pepper.writing} saveTestid="tl-save" onSave={() => save.mutate({ sent: draft, key: loadKey })}
        onDiscard={discard} discardTestid="tl-discard"
        history={{ undo: () => step(undo), redo: () => step(redo), canUndo: editable && canUndo(hist), canRedo: editable && canRedo(hist) }}>
        {canManage && (blocked && dirty ? <span className="text-sm text-red-700" data-testid="tl-blocked">Put what is in red right to save</span>
          : save.isSuccess && !dirty && <span className="text-sm text-muted-foreground" role="status">The tills change straight away</span>)}
      </DesignerBar>
      {others && dirty && (
        <div className="px-4 sm:px-6 pb-2 shrink-0">
          <Note testid="tl-others">{othersSaved('this layout')}</Note>
        </div>
      )}
      {((asking && canAsk) || bandNote || pepper.done || waitHere) && (
        <div className="px-4 sm:px-6 pb-3 space-y-2 shrink-0 max-h-[45vh] overflow-y-auto" data-testid="tl-pepper-band">
          {asking && canAsk && (
            <div className="space-y-2" data-testid="tl-pepper-ask">
              <p className="text-sm text-muted-foreground">
                {ASSISTANT_NAME} writes the words on the buttons, the pop-ups&apos; names and the Label zones&apos; words, and changes nothing else.
                Dishes and ways to pay are named as {venue} has them. A button with no words of its own shows
                the till&apos;s own; tick Also fill empty boxes for {ASSISTANT_NAME} to write those too.
              </p>
              <AskRow testId="tl-pepper-row" fillTick writing={pepper.writing?.scope === 'layout'} busy={!!pepper.writing}
                placeholder="For example: short words that fit the buttons; call the Send button Send to kitchen"
                onWrite={(brief, { fillEmpty }) => pepper.ask('layout', { brief, fillEmpty }).then(ok => { if (ok) setAsking(false) })} />
            </div>
          )}
          <PepperStrip key={pepper.done?.id ?? 'pepper'} pepper={pepper} wide={wide} testId="tl-pepper"
            waitScope={waitHere ? pepper.writing.scope : 'layout'} summary={c => (isOrder(c) ? wroteOrder(c) : wroteWords(c))}
            saveLine={order ? REORDER_SAVE : SAVE_EVERY_TILL}
            undoLabel={order ? 'Undo the new order' : undefined} />
          {bandNote && <PepperNote note={bandNote} testId="tl-pepper-note" />}
        </div>
      )}
      <div className="flex-1 min-h-0 overflow-y-auto min-[1000px]:overflow-hidden min-[1000px]:flex" data-testid="tl-scroller">
        {/* Room for the scrollbar always: the canvas sizes from the width, so a
            scrollbar coming and going would resize it in a loop (a shake). */}
        <div className="flex-1 min-w-0 min-[1000px]:overflow-y-auto px-4 sm:pl-6 pt-3 pb-6 space-y-3" style={{ scrollbarGutter: 'stable' }}>
          {shows.length > 1 && <Tabs value={showing} tabs={shows} onChange={show} label="What the picture shows" testid="tl-shows" />}
          <Notes problems={problems} max={2} onPick={setSelId} testid="tl-problems" />
          <Canvas layout={layout} screen={screen} selId={selId} onSelect={setSelId} showChoices={showChoices}
            onPickButton={bid => { setPage(null); setSelB(bid) }}
            canEdit={editable} onMove={patchZone} ctx={ctx} focus={selB}
            bad={new Set(problems.flatMap(p => p.zones))} />
          {pages > 1 && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-medium">{zoneName(sel, layout, names)} has {pages} pages</span>
              <Tabs value={String(pageAt)} label={'Pages of ' + zoneName(sel, layout, names)} testid="tl-pages"
                tabs={Array.from({ length: pages }, (_, i) => ({ key: String(i), label: 'Page ' + (i + 1) }))}
                onChange={k => { setSelB(null); setPage({ zone: sel.id, at: Number(k) }) }} />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Pick value={screen.key} onChange={pickScreen} label="Screen to preview on" data-testid="tl-screen" options={screens.map(s => ({ value: s.key, label: s.label }))} />
            <Btn onClick={() => setHeatOn(v => !v)} aria-pressed={heatOn} data-testid="tl-taps"
              className={cn(heatOn && 'bg-foreground text-background border-foreground hover:bg-foreground office:hover:bg-foreground')}>
              <Flame className="w-4 h-4" /> {heatOn ? 'Hide the taps' : 'See what gets tapped'}
            </Btn>
            {canAsk && <Btn onClick={() => setAsking(a => !a)} aria-expanded={asking} data-testid="tl-pepper-open"><Sparkles className="w-4 h-4" /> {'Write with ' + ASSISTANT_NAME}</Btn>}
          </div>
          <p className="text-sm text-muted-foreground">
            {canManage ? 'Tap a zone to change it, drag it to move it, and drag its corner to make it bigger. Tap one of your own buttons twice to change just that one.' : 'Tap a zone to see how it is set.'}
            {choices && ' Dashed blue shows only while a dish is being added.'}{popups.length > 0 && ' Dashed purple shows only when a button opens it.'}
            {' '}Dishes, prices and ways to pay are {venue}&apos;s.
          </p>
        </div>

        <div ref={side} className="shrink-0 min-w-0 min-[1000px]:w-[340px] min-[1200px]:w-[400px] min-[1000px]:overflow-y-auto px-4 min-[1000px]:pl-2 sm:pr-6 pt-3 pb-10 space-y-4" data-testid="tl-panel">
          {heatOn && <TapsPanel q={heatQ} setQ={setHeatQ} taps={taps} layout={layout} names={names} onPick={setSelId} reorder={reorder} />}
          {button ? (
            <ButtonPanel key={sel.id + button.id} zone={sel} b={button} ctx={ctx} canManage={editable} onBack={() => setSelB(null)}
              onChange={buttons => patchZone(sel.id, { buttons })} />
          ) : sel ? (
            <ZonePanel zone={sel} ctx={ctx} canManage={editable} onBack={() => setSelId(null)} onButton={bid => { setPage(null); setSelB(bid) }} onAddButton={() => setPicking('button')}
              onChange={patch => patchZone(sel.id, patch)} onRemove={() => removeZone(sel.id)} onDuplicate={() => duplicate(sel.id)}
              onPatchZone={patchZone} onPick={setSelId} zonePepper={zonePepper} />
          ) : (
            <>
              <Section title="What is on the screen" hint={canManage ? 'Tap a zone to change it.' : 'Tap a zone to see how it is set.'}>
                <div className="space-y-2" data-testid="tl-zones">
                  {layout.zones.map(z => (
                    // kit-ok: the whole row is one tap target
                    <button key={z.id} type="button" onClick={() => setSelId(z.id)} data-testid="tl-zone-row" data-zone-id={z.id}
                      className="w-full min-h-[48px] flex items-center gap-3 px-3 py-1.5 rounded-lg border bg-background hover:bg-accent text-left touch-manipulation">
                      <span className="w-4 h-4 rounded shrink-0 border" style={{ background: z.background || TINTS[z.type] }} />
                      <span className="text-sm font-medium flex-1 min-w-0 break-words">{zoneName(z, layout, names)}</span>
                      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                    </button>
                  ))}
                </div>
                {canManage && (layout.zones.length < MAX_ZONES
                  ? <Btn onClick={() => setPicking('zone')} disabled={!editable} data-testid="tl-add-zone"><Plus className="w-4 h-4" /> Add a zone</Btn>
                  : <p className="text-sm text-muted-foreground">A layout can have {MAX_ZONES} zones at most.</p>)}
              </Section>
              <ReadOnlyFieldset disabled={!editable} className="space-y-4">
                <Section title="This layout">
                  <Field label="Name">
                    <input className={inputCls} value={draft.name} maxLength={60} onChange={e => { const name = e.target.value; setDraft(d => ({ ...d, name }), 'name') }} data-testid="tl-name" />
                  </Field>
                  <Field group label="Made for">
                    <Segmented value={layout.phone ? 'phone' : 'tablet'} label="Made for" testid="tl-made-for" onChange={v => setLayout(l => ({ ...l, phone: v === 'phone' }))}
                      options={[{ value: 'tablet', label: 'A tablet or screen', icon: Tablet }, { value: 'phone', label: 'A phone', icon: Smartphone }]} />
                  </Field>
                  <p className="text-sm text-muted-foreground" data-testid="tl-made-for-hint">
                    {layout.phone
                      ? 'For a phone held upright. Keep few zones on the screen: show the order as a pop-up, and the dishes as a list.'
                      : 'A till on a phone doesn\'t show it. It shows the built-in phone screen, or the phone layout picked for it.'}
                  </p>
                  <Fold id="tl-grid" title="Grid, top bar and background" testid="tl-grid-fold"
                    says={layout.cols + ' by ' + layout.rows + ' squares, ' + (layout.top_bar !== false ? 'with the till\'s top bar' : 'with no top bar')}>
                    <div className="grid grid-cols-2 gap-3">
                      <Stepper label="Squares across" value={layout.cols} min={LAYOUT_COLS.min} max={LAYOUT_COLS.max} testid="tl-cols"
                        onChange={v => setLayout(l => ({ ...l, cols: v }), 'cols')} />
                      <Stepper label="Squares down" value={layout.rows} min={LAYOUT_ROWS.min} max={LAYOUT_ROWS.max} testid="tl-rows"
                        onChange={v => setLayout(l => ({ ...l, rows: v }), 'rows')} />
                    </div>
                    <p className="text-sm text-muted-foreground">The screen is split into these squares, and each zone takes a block of them.</p>
                    <Check label="Show the till's top bar" checked={layout.top_bar !== false} onChange={v => setLayout(l => ({ ...l, top_bar: v }))} testid="tl-top-bar-check" />
                    <p className="text-sm text-muted-foreground" data-testid="tl-top-bar-hint">
                      {layout.top_bar !== false
                        ? 'The bar with Floor, Counter, Closed, Reports, Till and sign out stays across the top.'
                        : 'The layout takes the whole screen. Staff find the till\'s pages and sign out in More, and on a counter till\'s New order panel. The other pages keep the bar.'}
                    </p>
                    <Field group label="Colour behind the zones" hint="Of the lines between them and any empty squares. None: the till's own grey.">
                      <ColourPick custom swatches={BACKGROUNDS} value={layout.background} onChange={v => setLayout(l => ({ ...l, background: v }), 'background')} testid="tl-background" />
                    </Field>
                  </Fold>
                </Section>
              </ReadOnlyFieldset>
              <Notes problems={problems} warnings={warnings} onPick={setSelId} />
              <p className="text-sm text-muted-foreground" data-testid="tl-used-by">{layoutUsedBy(saved?.used_by, venues)}.</p>
            </>
          )}
        </div>
      </div>
      {picking === 'zone' && <AddZone layout={layout} onAdd={t => { setPicking(null); addZone(t) }} onClose={() => setPicking(null)} />}
      {picking === 'button' && (sel?.type === 'buttons' || sel?.type === 'popup') && (
        <AddButtons zone={sel} ctx={ctx} onClose={() => setPicking(null)}
          onAdd={(action, target, open) => {
            const nb = newButton(sel, action, target)
            patchZone(sel.id, { buttons: [...sel.buttons, nb] })
            if (open) { setPicking(null); setPage(null); setSelB(nb.id) }
          }} />
      )}
    </div>
  )
}

export default inRole('pos_setup', 'Till layouts', TillLayoutDesigner)

// The key changes to a zone share to be one step of Undo: the same settings of
// the same zone. A button added, taken out or moved is a step of its own.
const mergeKey = (zid, patch) => zid + ':' + Object.keys(patch).sort().join(',') + (patch.buttons ? ':' + patch.buttons.map(b => b.id).join('|') : '')

/** A new button for a zone: its action, and what it points at. */
function newButton(zone, action, target = null) {
  const nb = { id: freshId(new Set(zone.buttons.map(x => x.id)), 'b' + (zone.buttons.length + 1)), action, w: 1, h: 1 }
  if (NEEDS_TARGET[action]) nb[NEEDS_TARGET[action]] = target
  return nb
}

/** The page of a zone's buttons the picture shows: the one holding the button being changed, else the one picked under it. */
function pageShown(zone, ctx, selB) {
  const cells = previewCells(zone, ctx)
  const { pages } = packCells(cells.map(c => ({ w: c.w || 1, h: c.h || 1 })), zone)
  const i = selB ? cells.findIndex(c => c.key === selB) : -1
  const holds = i < 0 ? -1 : pages.findIndex(pg => pg.some(p => p.i === i))
  return holds >= 0 ? holds : ctx.page?.zone === zone.id ? Math.min(ctx.page.at, pages.length - 1) : 0
}

/** The window that adds a zone: each kind, with what it is for. */
function AddZone({ layout, onAdd, onClose }) {
  return (
    <Modal title="Add a zone" onClose={onClose} dirty={false} testid="tl-add-zone-window">
      <div className="space-y-2">
        {ZONE_TYPES.map(t => {
          const n = layout.zones.filter(z => z.type === t.key).length
          const full = n >= t.max
          return (
            // kit-ok: the whole row is one tap target
            <button key={t.key} type="button" disabled={full} onClick={() => onAdd(t.key)} data-testid="tl-zone-type" data-type={t.key}
              className="w-full min-h-[56px] flex items-start gap-3 px-3 py-2.5 rounded-lg border bg-background hover:bg-accent disabled:hover:bg-background disabled:opacity-60 text-left touch-manipulation">
              <span className="w-4 h-4 mt-1 rounded shrink-0 border" style={{ background: TINTS[t.key] }} />
              <span className="flex-1 min-w-0">
                <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">{t.label}{full && <Chip>{t.max === 1 ? 'It has one' : 'It has ' + t.max + ', the most there can be'}</Chip>}</span>
                <span className="block text-sm text-muted-foreground">{t.hint}</span>
              </span>
            </button>
          )
        })}
      </div>
    </Modal>
  )
}

const TAP_DAYS = [{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: TAPS_KEEP_DAYS, label: TAPS_KEEP_DAYS + ' days' }]

/**
 * The heat map's settings and figures: the days, which till and (Till
 * reports viewers) which person, the taps counted and the most tapped
 * buttons, each opening its zone.
 */
function TapsPanel({ q, setQ, taps, layout, names, onPick, reorder = null }) {
  const d = taps.data
  const zoneOf = zid => layout.zones.find(z => z.id === zid)
  return (
    <>
    {reorder && <ReorderCard {...reorder} days0={q.days} layout={layout} names={names} />}
    <Section title="What gets tapped" hint="How often the tills tapped each button. The hotter its colour, the more.">
      <div className="space-y-3" data-testid="tl-taps-panel">
        <Segmented value={q.days} options={TAP_DAYS} onChange={v => setQ(x => ({ ...x, days: v }))} />
        <div className="grid gap-2 sm:grid-cols-2">
          <Pick value={q.device_id} onChange={v => setQ(x => ({ ...x, device_id: v }))} label="Which till" className="w-full" data-testid="tl-taps-till"
            options={[{ value: '', label: 'Every till' }, ...(d?.tills || []).map(t => ({ value: t.id, label: t.name + ' (' + t.venue + ')' }))]} />
          {d?.people && (
            <Pick value={q.staff_id} onChange={v => setQ(x => ({ ...x, staff_id: v }))} label="Whose taps" className="w-full" data-testid="tl-taps-person"
              options={[{ value: '', label: 'Everyone' }, ...d.people.map(p => ({ value: p.id, label: p.name }))]} />
          )}
        </div>
        {taps.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
        <ErrorNote error={taps.error} />
        {d && (
          <>
            <div className="flex items-center gap-2 text-sm">
              <span className="font-semibold tabular-nums" data-testid="tl-taps-total">{d.total.toLocaleString('en-GB')} taps</span>
              <span className="flex-1 h-2.5 rounded-full" style={{ background: 'linear-gradient(90deg, ' + heatColour(0.08) + ', ' + heatColour(0.5) + ', ' + heatColour(1) + ')' }} aria-hidden="true" />
              <span className="text-sm text-muted-foreground">few to most</span>
            </div>
            {!d.total ? (
              <p className="text-sm text-muted-foreground">No taps in these days. Tills count them once they use this layout.</p>
            ) : (
              <ol className="divide-y rounded-lg border text-sm" data-testid="tl-taps-top">
                {d.top.map((t, i) => {
                  const z = zoneOf(t.zone_id)
                  return (
                    <li key={t.zone_id + ':' + t.cell}>
                      {/* kit-ok: the whole row is one tap target */}
                      <button type="button" onClick={() => z && onPick(z.id)} disabled={!z}
                        className="w-full min-h-[48px] flex items-center gap-2 px-3 py-1.5 text-left hover:bg-muted touch-manipulation disabled:opacity-60">
                        <span className="w-5 text-sm text-muted-foreground tabular-nums">{i + 1}</span>
                        <span className="flex-1 min-w-0">
                          <span className="block font-medium break-words">{t.label || 'A button'}</span>
                          <span className="block text-sm text-muted-foreground break-words">{z ? zoneName(z, layout, names) : 'A zone since removed'}</span>
                        </span>
                        <span className="tabular-nums font-semibold">{t.taps.toLocaleString('en-GB')}</span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            )}
            <p className="text-sm text-muted-foreground">
              Taps, not what was ordered. Kept for {TAPS_KEEP_DAYS} days.
              {d.people ? '' : ' Taps by person are for those who can see Till reports.'}
            </p>
          </>
        )}
      </div>
    </Section>
    </>
  )
}

// What a save of Pepper's words or new order reaches (spec 2.3): the same line on both.
const SAVE_EVERY_TILL = 'Saving changes every till using this layout, in every venue, straight away.'
const REORDER_SAVE = SAVE_EVERY_TILL + ' Staff will find these buttons in new places: tell them before their next shift.'
const REORDER_BY = [{ value: 'taps', label: 'Taps' }, { value: 'sales', label: 'Sales' }, { value: 'both', label: 'Both' }]

/** A note from Pepper: an error, or what it found (a reorder's notes as a list). */
function PepperNote({ note, testId }) {
  return (
    <div className={cn('text-sm', note.kind === 'error' ? 'text-red-700' : 'text-muted-foreground')} role="status" data-testid={testId}>
      {note.lines?.length > 1
        ? <ul className="list-disc ml-5 space-y-1">{note.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        : <p>{note.text}</p>}
    </div>
  )
}

/**
 * Put the most used first (spec 2.3.1): the whole layout, or the zone picked
 * when its buttons can move (canReorder()); the days, from the heat map's;
 * By Taps, or Sales and Both for Till reports viewers. Every till's taps,
 * never the till or person picked below. The server decides the order;
 * the answer goes into the draft, unsaved, with Undo in the strip. Its wait
 * and its notes show here.
 */
function ReorderCard({ pepper, sel, canSales, note, ask, days0, layout, names }) {
  const [which, setWhich] = useState('layout')
  const [days, setDays] = useState(days0)
  const [by, setBy] = useState('taps')
  useEffect(() => setDays(days0), [days0])
  const zoneOk = !!sel && !canReorder(sel)
  const zone = which === 'zone' && zoneOk
  const going = by === 'taps' || !canSales ? 'taps' : by
  const mine = pepper.writing?.scope === 'reorder'
  const busy = !!pepper.writing
  return (
    <Section title="Put the most used first" hint="From every till's taps, not only the till or person picked below.">
      <div className="space-y-3" data-testid="tl-reorder">
        <Field label="Which" group>
          <Segmented value={zone ? 'zone' : 'layout'} onChange={setWhich} disabled={busy} testid="tl-reorder-which"
            options={[{ value: 'layout', label: 'Whole layout' }, ...(zoneOk ? [{ value: 'zone', label: zoneName(sel, layout, names) }] : [])]} />
        </Field>
        <Field label="Days" group>
          <Segmented value={days} options={TAP_DAYS} onChange={setDays} disabled={busy} testid="tl-reorder-days" />
        </Field>
        {canSales && (
          <Field label="By" group hint={going === 'taps' ? undefined : 'Dishes sold on the tills of every venue that uses this layout, up to yesterday. Menus zones go by their taps.'}>
            <Segmented value={going} options={REORDER_BY} onChange={setBy} disabled={busy} testid="tl-reorder-by" />
          </Field>
        )}
        <p className="text-sm text-muted-foreground">
          Dish buttons change places with dish buttons of the same size, and so do the categories and menus picked in a zone.
          Every other button stays where it is. {ASSISTANT_NAME} says why, zone by zone.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Btn kind="next" disabled={busy} data-testid="tl-reorder-go"
            onClick={() => ask({ zoneId: zone ? sel.id : null, days, by: going })}>
            <Sparkles className="w-4 h-4" /> Put in order
          </Btn>
          {mine && (
            <>
              <span className="text-sm inline-flex items-center gap-1.5" role="status" data-testid="tl-reorder-writing">
                <Loader2 className="w-4 h-4 animate-spin" />{ASSISTANT_NAME} is writing...
              </span>
              <Btn onClick={pepper.stop} data-testid="tl-reorder-stop">Stop waiting</Btn>
            </>
          )}
        </div>
        {note && <PepperNote note={note} testId="tl-reorder-note" />}
      </div>
    </Section>
  )
}

/**
 * Write this with Pepper in a zone's panel, for a zone with words (buttons, a
 * pop-up's name, a Label zone's words): the button opens the row, Write it
 * asks for this zone alone. Its wait shows here, with Stop waiting. A zone
 * with more than one box has the Also fill empty boxes tick; one empty box
 * asked for alone is written without it.
 */
function ZonePepper({ zone, layout, pepper, ask }) {
  const [open, setOpen] = useState(false)
  const boxes = layoutBoxes(layout).filter(b => b.zone === zone.id)
  if (!boxes.length) return null
  const mine = pepper.writing?.scope === 'zone' && pepper.writing.zoneId === zone.id
  const again = (pepper.done?.changed || []).some(c => c.zone === zone.id && c.kind !== 'order')
  return (
    <div className="space-y-2" data-testid="tl-zone-pepper-box">
      <Btn onClick={() => setOpen(o => !o)} aria-expanded={open || mine} disabled={!!pepper.writing} data-testid="tl-zone-pepper">
        <Sparkles className="w-4 h-4" />{(again ? 'Write it again with ' : 'Write this with ') + ASSISTANT_NAME}
      </Btn>
      {(open || mine) && (
        <AskRow testId="tl-zone-pepper-row" writing={mine} busy={!!pepper.writing} fillTick={boxes.length > 1}
          placeholder="For example: shorter words that fit the buttons" onStop={pepper.stop}
          onWrite={(brief, { fillEmpty }) => ask(zone.id, brief, fillEmpty).then(ok => { if (ok) setOpen(false) })} />
      )}
    </div>
  )
}

/** What stops a save (red) and what is worth knowing (amber). `max`: the first few, over the picture. */
function Notes({ problems, warnings = [], onPick, max = Infinity, testid = 'tl-notes' }) {
  if (!problems.length && !warnings.length) return null
  const row = 'w-full min-h-[48px] text-left flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm touch-manipulation'
  return (
    <div className="space-y-2" data-testid={testid}>
      {problems.slice(0, max).map((p, i) => (
        // kit-ok: the whole note goes to its zone
        <button key={'p' + i} type="button" onClick={() => p.zones[0] && onPick(p.zones[0])} data-testid="tl-problem" data-code={p.code}
          className={cn(row, 'border-red-200 bg-red-50 text-red-800')}>
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {p.message}
        </button>
      ))}
      {problems.length > max && <p className="text-sm text-red-700">And {many(problems.length - max, 'more thing')} to put right.</p>}
      {warnings.map((w, i) => (
        // kit-ok: the whole note goes to its zone
        <button key={'w' + i} type="button" onClick={() => w.zones[0] && onPick(w.zones[0])} data-testid="tl-warning" data-code={w.code}
          className={cn(row, 'border-amber-200 bg-amber-50 text-amber-900')}>
          <Info className="w-4 h-4 shrink-0 mt-0.5" /> {w.message}
        </button>
      ))}
    </div>
  )
}

/** A number with − and + (48 px), for places, sizes and grids. */
function Stepper({ label, value, min, max, step = 1, onChange, testid }) {
  return (
    <Field group label={label}>
      <div className="flex items-center gap-1" data-testid={testid}>
        <Btn className="w-12 px-0" disabled={value <= min} onClick={() => onChange(clamp(value - step, min, max))} aria-label={label + ': less'}><Minus className="w-4 h-4" /></Btn>
        <span className="w-10 text-center text-base font-semibold tabular-nums" data-value={value}>{value}</span>
        <Btn className="w-12 px-0" disabled={value >= max} onClick={() => onChange(clamp(value + step, min, max))} aria-label={label + ': more'}><Plus className="w-4 h-4" /></Btn>
      </div>
    </Field>
  )
}

/**
 * A text box for words kept in the layout (a pop-up's name, a button's
 * words). The layout is tidied on every change, which trims its words, so the
 * box keeps what was typed while it has the focus: a space at the end of a
 * word would otherwise go as it is typed ("Hot drinks" came out "Hotdrinks").
 * Give it a key per thing it edits, so it starts again for another one.
 */
function WordsInput({ value, onChange, ...rest }) {
  const [typed, setTyped] = useState(null)
  return (
    <input className={inputCls} maxLength={LABEL_MAX} {...rest} value={typed ?? value ?? ''}
      onChange={e => { setTyped(e.target.value); onChange(e.target.value) }} onBlur={() => setTyped(null)} />
  )
}

// ── The canvas ─────────────────────────────────────────────────────

function Canvas({ layout, screen, selId, onSelect, onPickButton, showChoices, canEdit, onMove, ctx, bad, focus = null }) {
  const ref = useRef(null)
  const avail = useWidth(ref)
  // As wide as the column, but a tall screen (upright tablet) fits the window's height.
  const fitH = Math.max(320, useWindowHeight() - 270)
  const scale = avail ? Math.min(avail / screen.w, fitH / screen.h) : 0
  const width = Math.floor(screen.w * scale)
  const topBar = layout.top_bar !== false
  const barH = topBar ? TOP_BAR * scale : 0
  const height = (screen.h - (topBar ? TOP_BAR : 0)) * scale
  const cw = width / layout.cols
  const rh = height / layout.rows
  const drag = useRef(null)
  const [ghost, setGhost] = useState(null)
  const ghostRef = useRef(null)
  const setG = g => { ghostRef.current = g; setGhost(g) }
  // A press on a zone that was selected already: let go in the same place, it is a tap on the button there.
  const tap = useRef(null)

  const start = (e, z, mode) => {
    e.stopPropagation()
    tap.current = mode === 'move' && z.id === selId && z.buttons ? { x: e.clientX, y: e.clientY } : null
    onSelect(z.id)
    if (!canEdit) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { z, mode, sx: e.clientX, sy: e.clientY }
    setG({ id: z.id, x: z.x, y: z.y, w: z.w, h: z.h })
  }
  const move = e => {
    const d = drag.current
    if (!d || !cw || !rh) return
    const dx = Math.round((e.clientX - d.sx) / cw)
    const dy = Math.round((e.clientY - d.sy) / rh)
    if (d.mode === 'move') {
      setG({ id: d.z.id, w: d.z.w, h: d.z.h, x: clamp(d.z.x + dx, 0, layout.cols - d.z.w), y: clamp(d.z.y + dy, 0, layout.rows - d.z.h) })
    } else {
      setG({ id: d.z.id, x: d.z.x, y: d.z.y, w: clamp(d.z.w + dx, 1, layout.cols - d.z.x), h: clamp(d.z.h + dy, 1, layout.rows - d.z.y) })
    }
  }
  const end = e => {
    const d = drag.current
    const g = ghostRef.current
    const t = tap.current
    drag.current = null
    tap.current = null
    setG(null)
    if (t && e.type === 'pointerup' && Math.abs(e.clientX - t.x) < 8 && Math.abs(e.clientY - t.y) < 8) {
      const cells = e.currentTarget.closest('[data-testid="tl-zone"]')?.querySelectorAll('[data-cell]') || []
      const hit = [...cells].find(c => { const r = c.getBoundingClientRect(); return t.x >= r.left && t.x <= r.right && t.y >= r.top && t.y <= r.bottom })
      if (hit) return onPickButton(hit.dataset.cell)
    }
    if (d && g && (g.x !== d.z.x || g.y !== d.z.y || g.w !== d.z.w || g.h !== d.z.h)) onMove(d.z.id, { x: g.x, y: g.y, w: g.w, h: g.h })
  }

  const at = z => (ghost?.id === z.id ? { ...z, ...ghost } : z)
  const solid = layout.zones.filter(z => !floats(z))
  const bar = choiceZones(layout).required
  // Every zone is drawn; the selected one on top, so its handle can always be reached.
  const drawn = [...layout.zones].sort((a, b) => (a.id === selId) - (b.id === selId))
  // A pop-up's tab: its name (the dashed purple outline says it is a pop-up);
  // a zone shown as a pop-up says which zone it is too.
  const whole = z => (z.cover === 'screen' ? ', the whole screen' : '')
  // Zones of a kind the layout has several of are numbered as in the zone list
  // and the warnings (Categories 2, Dishes 1).
  const nth = z => {
    const same = layout.zones.filter(x => x.type === z.type)
    return zoneLabel(z.type) + (same.length > 1 ? ' ' + (same.indexOf(z) + 1) : '')
  }
  const label = z => (z.type === 'popup' ? z.title + whole(z)
    : z.type === 'modifiers' ? zoneLabel(z.type) + ': ' + CHOICE_KINDS.find(k => k.key === z.kind)?.label + whole(z)
      : isPopup(z) ? nth(z) + (z.title ? ': ' + z.title : '') + ' (pop-up)' + whole(z)
        : zoneName(z, layout, ctx.names))
  // Name tabs that would sit on the same corner stack, so each can be tapped:
  // pop-ups from the bottom left up, Dish choices from the top right down (a
  // phone layout's Order and Categories pop-ups often share their space).
  const TAB_STEP = 22
  const tagFont = clamp(Math.round(21 * scale), 9, 12)
  const corner = o => (o.type === 'modifiers' ? (o.x + o.w) + ':' + o.y : o.x + ':' + (o.y + o.h))
  const placed = layout.zones.map(at)
  const tabOffset = z => {
    const same = placed.filter(o => floats(o) && (o.type === 'modifiers') === (z.type === 'modifiers') && corner(o) === corner(z))
    const slot = Math.max(0, same.findIndex(o => o.id === z.id))
    // Never past the zone's own height (its outline clips what is outside it).
    const room = Math.max(0, Math.floor((z.h * rh - 12) / TAB_STEP) - 1)
    return 4 + Math.min(slot, room) * TAB_STEP
  }

  return (
    <div ref={ref} className="w-full" data-testid="tl-canvas-wrap">
      <div className="own-look mx-auto rounded-xl border bg-white overflow-hidden select-none" data-testid="tl-canvas" data-top-bar={topBar ? '1' : '0'}
        style={{ touchAction: 'none', width: width || undefined }} onPointerDown={() => onSelect(null)}>
        {topBar && (
          <div style={{ height: barH }} className="bg-slate-800 text-white/70 flex items-center px-2 overflow-hidden" data-testid="tl-top-bar"
            aria-hidden="true"><span style={{ fontSize: Math.max(8, 14 * scale) }}>The till's top bar</span></div>
        )}
        {/* Behind the zones: the layout's own colour, when it has one. */}
        <div className="relative" style={{ height, ...(layout.background ? { background: layout.background } : {}) }} data-testid="tl-behind"
          data-background={layout.background || ''}>
          {/* The cells. */}
          <div className="absolute inset-0 grid" aria-hidden="true"
            style={{ gridTemplateColumns: `repeat(${layout.cols}, 1fr)`, gridTemplateRows: `repeat(${layout.rows}, 1fr)` }}>
            {Array.from({ length: layout.cols * layout.rows }).map((_, i) => <div key={i} className="border border-dashed border-slate-200" />)}
          </div>
          {width > 0 && drawn.map(z0 => {
            const z = at(z0)
            const isSel = z.id === selId
            const isMod = z.type === 'modifiers'
            // A Pop-up zone, or any zone shown as a pop-up.
            const isPop = isPopup(z)
            const floating = isMod || isPop
            // A Dish choices zone or a pop-up is an outline over the zones under it
            // (they stay in sight and can be tapped); selected (or a Dish choices
            // zone with a dish being added) it fills. An outline sits above even
            // a selected zone, so its name tab can always be tapped (taps
            // anywhere else go through it).
            const outline = floating && !isSel && !(isMod && showChoices)
            const clash = ghost?.id === z.id && !floating && solid.some(o => o.id !== z.id && overlaps(o, z))
            // The zone's own look: its background (else the designer's tint for its
            // kind) and its border, drawn inside the zone's outline.
            const box = zoneBoxStyle(z)
            return (
              <div key={z.id} data-testid="tl-zone" data-zone-id={z.id} data-type={z.type} data-selected={isSel ? '1' : '0'} data-outline={outline ? '1' : undefined}
                data-popup={isPop ? '1' : undefined} data-cover={floating ? z.cover : undefined}
                data-x={z.x} data-y={z.y} data-w={z.w} data-h={z.h}
                onPointerDown={outline ? undefined : e => start(e, z0, 'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
                className={cn('absolute rounded-md overflow-hidden', outline ? 'pointer-events-none' : canEdit ? 'cursor-move' : 'cursor-pointer',
                  isSel ? 'ring-4 ring-primary z-30' : outline ? 'z-40' : floating ? 'z-20' : 'z-10',
                  (bad.has(z.id) || clash) && 'ring-4 ring-red-500')}
                style={{
                  left: z.x * cw + 2, top: z.y * rh + 2, width: z.w * cw - 4, height: z.h * rh - 4,
                  background: outline ? 'transparent' : z.background ? z.background : isMod ? 'rgba(224, 242, 254, 0.94)' : isPop ? 'rgba(250, 232, 255, 0.96)' : TINTS[z.type],
                  border: isMod ? '2px dashed #0284c7' : isPop ? '2px dashed #c026d3' : '1px solid rgba(15, 23, 42, 0.15)',
                  ...(box.color && !outline ? { color: box.color } : {}),
                }} data-background={z.background || undefined}>
                {box.border && !outline && <div className="absolute inset-0 rounded-md pointer-events-none" style={{ border: box.border }} data-testid="tl-zone-border" />}
                {floating ? (
                  // The name tab (Dish choices top right, pop-ups bottom left: clear of the
                  // zone under it and of each other): tap or drag it. A drag that starts on
                  // the tab keeps the tab's pointer (capture) as the zone fills.
                  <span onPointerDown={outline ? e => start(e, z0, 'move') : undefined} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
                    data-testid="tl-zone-tab" data-type={z.type} data-zone-id={z.id}
                    style={{ fontSize: tagFont, ...(isPop ? { bottom: tabOffset(z) } : { top: tabOffset(z) }) }}
                    className={cn('absolute z-10 rounded px-1.5 py-0.5 leading-4 font-semibold border pointer-events-auto cursor-pointer max-w-[90%] truncate',
                      isPop ? 'left-1 border-fuchsia-600 bg-fuchsia-50 text-fuchsia-800' : 'right-1 border-sky-600 bg-sky-50 text-sky-800')}>
                    {label(z)}
                  </span>
                ) : (
                  <span className="absolute left-1 top-1 z-10 rounded bg-white/90 px-1.5 leading-tight font-semibold text-slate-700 pointer-events-none" style={{ fontSize: tagFont }}>{label(z)}</span>
                )}
                {!outline && (
                  <div className="absolute inset-0 p-1 pt-6 pointer-events-none">
                    <ZonePreview zone={z} scale={scale} ctx={ctx} hasBar={bar?.id === z.id} focus={isSel ? focus : null} />
                  </div>
                )}
                {isSel && canEdit && (
                  <span onPointerDown={e => start(e, z0, 'size')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
                    data-testid="tl-resize" aria-label={'Resize ' + zoneLabel(z.type)}
                    className="absolute right-0 bottom-0 w-12 h-12 flex items-end justify-end cursor-nwse-resize touch-none">
                    <span className="w-5 h-5 m-1 rounded-sm bg-primary border-2 border-white shadow" />
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// What a zone shows, drawn small: the same packing as the till. A pop-up (a
// Pop-up zone, or any zone shown as one) is drawn in its window: its border
// and shadow (none when it takes the whole screen), its window controls.
function ZonePreview({ zone, scale, ctx, hasBar, focus = null }) {
  const body = <ZoneBodyPreview zone={zone} scale={scale} ctx={ctx} hasBar={hasBar} focus={focus} />
  if (!isPopup(zone)) return body
  const framed = zone.frame && zone.cover !== 'screen'
  const ink = zoneInk(zone)
  return (
    <div className={cn('h-full flex flex-col min-h-0 bg-white', framed && 'rounded-lg ring-2 ring-primary shadow-lg')}
      style={ink ? { background: zone.background, color: ink.ink } : undefined}
      data-testid="tl-popup-preview" data-frame={framed ? '1' : '0'} data-controls={zone.controls ? '1' : '0'} data-cover={zone.cover}>
      {zone.controls && (
        <div className="shrink-0 flex items-center gap-1 px-1 border-b font-bold" style={{ fontSize: Math.max(7, 15 * scale) }} data-testid="tl-popup-bar">
          <span className="flex-1 min-w-0 truncate">{popupTitle(zone)}</span><X className="shrink-0" style={{ width: Math.max(8, 20 * scale), height: Math.max(8, 20 * scale) }} />
        </div>
      )}
      <div className="flex-1 min-h-0 p-0.5">{body}</div>
    </div>
  )
}

function ZoneBodyPreview({ zone, scale, ctx, hasBar, focus = null }) {
  const font = Math.max(7, (zone.font || FONT.default) * scale)
  if (zone.type === 'check') return <CheckPreview scale={scale} zone={zone} />
  if (zone.type === 'label') return <LabelPreview zone={zone} scale={scale} />
  if (zone.type === 'popup') return <GridPreview zone={zone} cells={previewCells(zone, ctx)} font={font} focus={focus} heat={heatFor(zone, ctx)} page={ctx.page?.zone === zone.id ? ctx.page.at : 0} />
  if (zone.type === 'seats') {
    const seats = zone.parts !== 'courses'
    const courses = zone.parts !== 'seats'
    const chips = (list, on = 0) => list.map((s, i) => (
      <span key={s} className={cn('rounded border px-1.5', i === on ? 'bg-slate-800 text-white' : 'bg-white text-slate-900')} style={buttonBorderStyle(zone)}>{s}</span>
    ))
    // As a pop-up: the seats, then the courses, each under its heading.
    if (isPopup(zone)) {
      return (
        <div className="h-full overflow-hidden space-y-1 p-0.5" style={{ fontSize: font }} data-testid="tl-seats-preview" data-parts={zone.parts || 'both'} data-wrap="1">
          {seats && <div><div className="opacity-60">Seat</div><div className="flex flex-wrap gap-1">{chips(['Shared', '1', '2', '3', '4'])}</div></div>}
          {courses && <div><div className="opacity-60">Course</div><div className="flex flex-wrap gap-1">{chips(['Usual', 'Starters', 'Mains'])}</div></div>}
        </div>
      )
    }
    return (
      <div className="h-full flex items-center gap-1 overflow-hidden" style={{ fontSize: font }} data-testid="tl-seats-preview" data-parts={zone.parts || 'both'}>
        {seats && <>
          <span className="opacity-60">Seat</span>
          {chips(['Shared', '1', '2', '3', '4'])}
        </>}
        {courses && <>
          <span className={cn('opacity-60', seats && 'ml-1')}>Course</span>
          {chips(['Usual', 'Starters', 'Mains'])}
        </>}
      </div>
    )
  }
  const cells = previewCells(zone, ctx)
  return (
    <div className="h-full flex flex-col min-h-0">
      {zone.type === 'category' && zone.show_name && (
        <div className="shrink-0 font-bold truncate leading-tight" style={{ fontSize: Math.max(7, zone.name_font * scale), color: zone.name_colour || undefined }}
          data-testid="tl-category-name">{ctx.names.sections.get(zone.section_id)?.title || 'The category\'s name'}</div>
      )}
      {zone.type === 'items' && zone.search && <div className="shrink-0 rounded border bg-white px-1 mb-0.5 text-slate-400" style={{ fontSize: Math.max(7, 12 * scale) }}>Find a dish</div>}
      {zone.type === 'modifiers' && hasBar && zone.show_name !== false && <div className="shrink-0 font-bold truncate" style={{ fontSize: Math.max(7, 16 * scale) }}>A dish's name</div>}
      <div className="flex-1 min-h-0"><GridPreview zone={zone} cells={cells} font={font} focus={focus} heat={heatFor(zone, ctx)} page={ctx.page?.zone === zone.id ? ctx.page.at : 0} /></div>
      {zone.type === 'modifiers' && hasBar && (
        <div className="shrink-0 flex gap-0.5 mt-0.5" style={{ fontSize: Math.max(7, 12 * scale) }}>
          <span className="rounded border bg-white px-1">− 1 +</span>
          <span className="rounded border bg-white px-1">Cancel</span>
          <span className="flex-1 rounded bg-primary text-primary-foreground text-center">Add</span>
        </div>
      )}
    </div>
  )
}

function CheckPreview({ scale, zone }) {
  const f = Math.max(7, (zone.font || 16) * 0.8 * scale)
  const shown = ['more', 'send', 'bill', 'pay'].filter(k => !zone.hide?.includes(k))
  const words = { more: 'More', send: 'Send', bill: 'Bill', pay: 'Pay' }
  const colour = k => zone.colours?.[k] || (k === 'pay' ? '#16a34a' : k === 'send' ? '#334155' : null)
  return (
    <div className="h-full flex flex-col bg-white text-slate-900 rounded" style={{ fontSize: f }} data-testid="tl-check-preview">
      <div className="border-b px-1 font-bold flex items-center gap-1">
        {!zone.hide?.includes('back') && <span>‹</span>}
        <span className="flex-1">Order #101</span>
        {!zone.hide?.includes('cancel') && <span className="font-semibold" style={{ color: zone.colours?.cancel || '#dc2626' }}>Cancel</span>}
      </div>
      <div className="flex-1 px-1 space-y-0.5 overflow-hidden">
        {['Pad Thai', 'Spring rolls', 'Cola'].map(n => <div key={n} className="flex justify-between"><span>1 {n}</span><span>£6.50</span></div>)}
      </div>
      {shown.length > 0 && (
        <div className="grid gap-0.5 p-0.5" style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}>
          {shown.map(k => {
            const c = colour(k)
            return <span key={k} data-k={k} className="rounded border text-center" style={{ ...(c ? { background: c, color: inkOn(c), borderColor: c } : {}), ...buttonBorderStyle(zone) }}>{words[k]}</span>
          })}
        </div>
      )}
    </div>
  )
}

/** A Label zone's words, drawn small: their size, colour, weight and place, as on the till. */
function LabelPreview({ zone, scale }) {
  const across = { left: 'flex-start', center: 'center', right: 'flex-end' }[zone.align]
  const down = { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[zone.valign]
  return (
    <div className="h-full w-full flex flex-col overflow-hidden" style={{ justifyContent: down, alignItems: across, textAlign: zone.align }}
      data-testid="tl-label-preview" data-align={zone.align} data-valign={zone.valign}>
      <div className={cn('max-w-full whitespace-pre-line break-words leading-tight', zone.bold ? 'font-bold' : 'font-medium', !zone.text && 'opacity-50')}
        style={{ fontSize: Math.max(6, zone.font * scale), color: zone.colour || undefined }} data-testid="tl-label-words">
        {zone.text || 'Your words'}
      </div>
    </div>
  )
}

/** A menu's times on the tills, in words: setup menus' till_times (false = off there). */
function tillTimesText(m) {
  if (m?.till_times === false) return 'Off on the tills'
  return timesLabel(m?.till_times ?? null)
}

/** The cells a zone holds, from the venue's menus and the zone's buttons. */
function previewCells(zone, { setup, names, discounts, tenders, charges, layout }) {
  if (zone.type === 'menus') {
    // The menus the tills have (a menu off on the tills never shows there).
    const menus = (setup?.menus || []).filter(m => m.till_times !== false)
    const picked = zone.menu_ids ? zone.menu_ids.map(id => menus.find(m => m.id === id)).filter(Boolean) : []
    const list = picked.length ? picked : menus
    return [
      ...(zone.times_button ? [{ key: 'times', label: 'Menu times', sub: zone.show_times ? 'Following' : null, colour: '#2f5bd3' }] : []),
      ...list.map(m => ({ key: m.id, label: m.name, sub: zone.show_times ? tillTimesText(m) : null })),
    ]
  }
  if (zone.type === 'categories') {
    const ids = zone.sections || (setup?.sections || []).map(s => s.id)
    return ids.map(sid => names.sections.get(sid)).filter(Boolean).map(s => ({ key: s.id, label: s.title }))
  }
  if (zone.type === 'items' || zone.type === 'category') {
    // A Dishes zone shows the first category of the Categories zone it follows.
    const cats = zone.type === 'items' ? categoriesZoneOf(layout, zone) : null
    const first = cats?.sections?.[0] || (setup?.sections || [])[0]?.id
    const all = setup?.items || []
    const list = zone.type === 'category' ? all.filter(i => i.section_id === zone.section_id)
      : cats ? all.filter(i => i.section_id === first) : all
    const shown = new Set(shownDishIds(zone, list.map(i => i.id)))
    return list.filter(i => shown.has(i.id))
      .map(i => ({ key: i.id, label: i.name, sub: zone.price ? (i.price_pence != null ? money(i.price_pence) : '£') : null }))
  }
  if (zone.type === 'buttons' || zone.type === 'popup') {
    const popups = layout.zones.filter(isPopup)
    return zone.buttons.map(b => ({
      key: b.id, w: b.w, h: b.h, colour: b.colour,
      label: buttonLabel(b, { items: names.items, presets: discounts, tenders, charges, popups }),
      // What the till says on a button that opens a pop-up (the order's items and total, the category open).
      sub: b.action === 'open_popup' ? openerNote(popups.find(z => z.id === b.popup_id), { setup, names, layout }) : null,
    }))
  }
  if (zone.type === 'modifiers') {
    const head = t => ({ key: t, label: t, w: zone.cols, head: true })
    // Every other choice with an extra price, to show where prices go.
    const opts = (p, n) => Array.from({ length: n }).map((_, i) => ({
      key: p + i, label: 'Choice ' + (i + 1), sub: zone.show_prices !== false && i % 2 === 1 ? '+£0.50' : null,
    }))
    if (zone.kind === 'required') return [head('Must pick'), ...opts('r', 4)]
    if (zone.kind === 'optional') return [head('Optional'), ...opts('o', 4)]
    return [head('Must pick'), ...opts('r', 3), head('Optional'), ...opts('o', 3)]
  }
  return []
}

function inkOn(hex) {
  const n = parseInt(String(hex).slice(1), 16)
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.6 ? '#111827' : '#ffffff'
}

/** A button's look on the heat map: warm and readable when tapped, pale when never. */
function heatLook(n, max) {
  const share = heatShare(n, max)
  return share
    ? { background: heatColour(share), color: heatInk(share), borderColor: '#9a3412' }
    : { background: '#f8fafc', color: '#94a3b8', borderColor: '#e2e8f0' }
}

/** A zone's taps for the heat map: { cells: { [cell]: taps }, max } (null: taps off, or a zone not counted). */
function heatFor(zone, ctx) {
  if (!ctx.heat || zone.type === 'modifiers') return null
  return { cells: ctx.heat.zones?.[zone.id] || {}, max: ctx.heat.max || 0 }
}

function GridPreview({ zone, cells, font, focus = null, heat = null, page = 0 }) {
  const packed = packCells(cells.map(c => ({ w: c.w || 1, h: c.h || 1 })), zone)
  // The button being edited: the page that holds it, outlined; behind More, More is.
  const fi = focus ? cells.findIndex(c => c.key === focus) : -1
  const at = fi < 0 ? clamp(page, 0, Math.max(0, packed.pages.length - 1)) : Math.max(0, packed.pages.findIndex(pg => pg.some(p => p.i === fi)))
  const inMore = fi >= 0 && packed.rest.includes(fi)
  const onPage = (packed.pages[at] || []).filter(p => p.x < zone.cols && p.y < zone.rows)
  const scrolls = zone.overflow === 'scroll' && (packed.rows > zone.rows || packed.cols > zone.cols)
  // Where the words sit on the buttons, as on the till (a list: a row each,
  // the words on the left and the second line on the right).
  const place = buttonTextStyle(zone)
  const list = isList(zone)
  // The zone's buttons' border, and a category's dishes zone's own button colours.
  const border = buttonBorderStyle(zone)
  const look = categoryButtonStyle(zone)
  if (!cells.length) return <div className="h-full flex items-center justify-center text-center opacity-60" style={{ fontSize: font }}>Nothing here yet</div>
  return (
    <div className="h-full flex flex-col min-h-0" style={{ fontSize: font, fontWeight: zone.bold === false ? 500 : 700 }} data-testid="tl-grid" data-view={list ? 'list' : 'grid'}
      data-pages={packed.pages.length} data-rest={packed.rest.length} data-hidden={packed.hidden} data-scrolls={scrolls ? '1' : '0'}>
      <div className="flex-1 min-h-0 grid gap-[2px]" style={{ gridTemplateColumns: `repeat(${zone.cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${zone.rows}, minmax(0, 1fr))` }}>
        {onPage.map(p => {
          const c = cells[p.i]
          return (
            <div key={c.key} className={cn('min-w-0 min-h-0 rounded-sm overflow-hidden leading-tight', list ? 'px-1' : 'px-0.5', c.head ? 'opacity-80' : 'border bg-white text-slate-900 flex flex-col')}
              style={{
                gridColumn: `${p.x + 1} / span ${Math.min(p.w, zone.cols - p.x)}`, gridRow: `${p.y + 1} / span ${Math.min(p.h, zone.rows - p.y)}`,
                ...(c.head ? {} : place),
                ...(c.head ? {} : look),
                ...(c.colour ? { background: c.colour, color: inkOn(c.colour), borderColor: c.colour } : {}),
                ...(c.head ? {} : border),
                // Taps: hot buttons warm, buttons never tapped pale.
                ...(heat && !c.head ? heatLook(heat.cells[c.key] || 0, heat.max) : {}),
                ...(p.i === fi ? { outline: '2px solid #0284c7', outlineOffset: '-2px' } : {}),
              }}
              data-testid="tl-cell" data-cell={zone.buttons ? c.key : undefined} data-focus={p.i === fi ? '1' : undefined} data-taps={heat && !c.head ? heat.cells[c.key] || 0 : undefined}>
              {heat && !c.head && (
                <span className="self-end rounded bg-black/70 text-white px-1 tabular-nums leading-none py-px" style={{ fontSize: '0.7em' }} data-testid="tl-cell-taps">
                  {heat.cells[c.key] || 0}
                </span>
              )}
              <span className={cn('line-clamp-2 break-words', list && !c.head && 'flex-1 min-w-0')} data-testid="tl-cell-words">{c.label}</span>
              {c.sub && <span className={cn('opacity-70 font-medium', list && 'shrink-0')} style={{ fontSize: '0.8em' }} data-testid="tl-cell-sub">{c.sub}</span>}
            </div>
          )
        })}
        {packed.rest.length > 0 && (
          <div className="rounded-sm border border-dashed border-primary text-primary flex items-center justify-center text-center" data-focus={inMore ? '1' : undefined}
            style={{ gridColumn: `${zone.cols} / span 1`, gridRow: `${zone.rows} / span 1`, ...(inMore ? { outline: '2px solid #0284c7', outlineOffset: '-2px' } : {}) }}>
            More ({packed.rest.length})
          </div>
        )}
      </div>
      {(packed.pages.length > 1 || scrolls || packed.hidden > 0) && (
        <div className="shrink-0 text-center font-semibold opacity-75 leading-tight" style={{ fontSize: '0.75em' }}>
          {packed.pages.length > 1 ? '‹ ' + (at + 1) + ' / ' + packed.pages.length + ' ›' : scrolls ? (packed.cols > zone.cols ? 'scrolls across' : 'scrolls down') : packed.hidden + ' left out'}
        </div>
      )}
    </div>
  )
}

// ── A zone's settings ──────────────────────────────────────────────

const ALIGN_ICONS = { left: AlignLeft, center: AlignCenter, right: AlignRight }
const VALIGN_ICONS = { top: AlignVerticalJustifyStart, middle: AlignVerticalJustifyCenter, bottom: AlignVerticalJustifyEnd }
// What Top means for the second line of a zone's buttons.
const PLACE_HINTS = {
  menus: 'At the top, a menu\'s times (when they show) stay at the bottom of the button.',
  items: 'At the top, the price stays at the bottom of the button; in the middle or at the bottom it goes under the dish\'s name.',
  modifiers: 'At the top, a price stays at the bottom of the button; in the middle or at the bottom it goes under the choice. The group headings stay on the left.',
  buttons: 'At the top, a dish button\'s Sold out line stays at the bottom of the button.',
  popup: 'At the top, a dish button\'s Sold out line stays at the bottom of the button.',
}
// What a zone shown as a pop-up does on the till.
const SHOW_BACK = ' Back to Always, the buttons that open it are taken out.'
const SHOW_HINTS = {
  check: 'The order leaves the screen and opens from a button, which says its items and total under its words (or how many orders wait). It closes by itself when its order is paid, cancelled or left.' + SHOW_BACK,
  categories: 'The categories open from a button, which says the category that is open under its words.' + SHOW_BACK,
  menus: 'The menus open from a button.' + SHOW_BACK,
  items: 'The dishes open from a button.' + SHOW_BACK,
  category: 'This category\'s dishes open from a button.' + SHOW_BACK,
  seats: 'The seat and course open from a button, which says the ones picked under its words.' + SHOW_BACK,
}
// What a list's rows hold.
const LIST_HINTS = {
  categories: 'One category a row.',
  menus: 'One menu a row, its times (when they show) on the right.',
  items: 'One dish a row: its name on the left, its price on the right.',
  category: 'One dish a row: its name on the left, its price on the right.',
  buttons: 'One button a row: its words on the left, what it says under them in a grid (an order\'s total, Sold out) on the right.',
  modifiers: 'One choice a row: its name on the left, its price on the right. The group headings stay above their choices.',
  popup: 'One button a row: its words on the left, what it says under them in a grid on the right.',
}
// A pop-up that closes after it is used: what "used" is for each zone.
const AFTER_USE = {
  popup: 'After any of its buttons is used',
  categories: 'After a category is picked',
  menus: 'After a menu is picked',
  items: 'After a dish is tapped',
  category: 'After a dish is tapped',
  seats: 'After a seat or course is picked',
}

/** Words on the buttons: across, or up and down. */
function PlaceRow({ label, value, options, icons, onChange, testid }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="w-24 shrink-0">{label}</span>
      <Segmented value={value} label={label} testid={testid} onChange={onChange} options={options.map(o => ({ value: o.key, label: o.label, icon: icons[o.key] }))} />
    </div>
  )
}

/** A row that goes to another zone. Not a <button>: people with View (a disabled fieldset) can still go to it. */
function GoRow({ onGo, children, className, ...rest }) {
  return (
    <div role="button" tabIndex={0} onClick={onGo} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onGo() } }} {...rest}
      className={cn('w-full min-h-[48px] flex flex-wrap items-center gap-x-2 px-3 py-1.5 rounded-lg border bg-background hover:bg-accent text-left text-sm cursor-pointer touch-manipulation', className)}>
      {children}<ChevronRight className="w-4 h-4 text-muted-foreground shrink-0 ml-auto" />
    </div>
  )
}

const Says = ({ children, testid }) => <p className="text-sm text-muted-foreground" data-testid={testid}>{children}</p>

function ZonePanel({ zone, ctx, canManage, onBack, onButton, onAddButton, onChange, onRemove, onDuplicate = () => {}, onPatchZone = () => {}, onPick = () => {}, zonePepper = null }) {
  const t = ZONE_TYPES.find(x => x.key === zone.type)
  const { layout, names } = ctx
  // Zones a layout can have several of can be copied, while it has room for another.
  const several = t.max > 1
  const ofKind = layout.zones.filter(z => z.type === zone.type).length
  const full = several && (ofKind >= t.max || layout.zones.length >= MAX_ZONES)
  // A pop-up's openers go with it when it is taken out (or shown always again).
  const pop = isPopup(zone)
  const openers = pop ? popupOpeners(layout, zone.id) : []
  const list = isList(zone)
  // As a pop-up, a phone layout's order takes the whole screen; everything
  // else starts over its own cells. Back to Always, its openers go.
  const setShow = show => onChange(show === 'popup'
    ? { show, ...(zone.type === 'check' && layout.phone ? { cover: 'screen' } : {}) }
    : { show })
  // A list: a row for each cell of the zone's height to start with. Back to a
  // grid: the zone type's usual buttons across (a list has one).
  const setView = view => onChange(view === 'list'
    ? { view, rows: clamp(zone.h, ZONE_GRID.min, ZONE_GRID.max) }
    : { view, cols: zone.cols > 1 ? zone.cols : gridDefaults(zone.type).cols })
  const popupOptions = <PopupOptions zone={zone} layout={layout} openers={openers} canManage={canManage} onChange={onChange} onPatchZone={onPatchZone} onPick={onPick} />
  return (
    <Section title={zoneName(zone, layout, names)} hint={t.hint} actions={<Btn onClick={onBack} data-testid="tl-zone-back"><ArrowLeft className="w-4 h-4" /> The layout</Btn>}>
      {zonePepper && <ZonePepper key={zone.id} zone={zone} layout={layout} {...zonePepper} />}
      <ReadOnlyFieldset disabled={!canManage}>
        <div className="space-y-5" data-testid="tl-zone-panel" data-zone-id={zone.id} data-type={zone.type}>
          {/* What it holds. */}
          {(zone.type === 'buttons' || zone.type === 'popup') && <ButtonsEditor zone={zone} ctx={ctx} canManage={canManage} onChange={onChange} onButton={onButton} onAdd={onAddButton} />}
          {zone.type === 'categories' && <CategoriesPicker zone={zone} ctx={ctx} canManage={canManage} onChange={onChange} />}
          {zone.type === 'categories' && <FollowedBy zone={zone} ctx={ctx} canManage={canManage} onPick={onPick} onPatchZone={onPatchZone} />}
          {zone.type === 'menus' && <MenusZoneOptions zone={zone} ctx={ctx} canManage={canManage} onChange={onChange} />}
          {zone.type === 'items' && (
            <>
              <FollowsPicker zone={zone} ctx={ctx} onChange={onChange} />
              <div>
                <Check label="Search box on top" checked={zone.search} onChange={v => onChange({ search: v })} />
                <Check label="Prices on the buttons" checked={zone.price} onChange={v => onChange({ price: v })} />
              </div>
              <LeftOutDishes zone={zone} ctx={ctx} onChange={onChange} />
            </>
          )}
          {zone.type === 'category' && <CategoryZoneOptions zone={zone} ctx={ctx} onChange={onChange} />}
          {zone.type === 'check' && <CheckZoneOptions zone={zone} layout={layout} onChange={onChange} />}
          {zone.type === 'label' && <LabelZoneOptions zone={zone} onChange={onChange} />}
          {zone.type === 'modifiers' && (
            <>
              <Field group label="Which choices it shows" hint="Must pick: what a dish needs, like a size or a sauce. Optional: the extras. With a zone for each, the till splits them, and Add goes with the must-pick ones.">
                <Segmented value={zone.kind} options={asOptions(CHOICE_KINDS)} label="Which choices it shows" onChange={v => onChange({ kind: v })} />
              </Field>
              <Field group label="What it covers while a dish is being added">
                <Segmented value={zone.cover} options={asOptions(COVERS)} label="What it covers" onChange={v => onChange({ cover: v })} />
              </Field>
              <ChoiceZoneOptions zone={zone} layout={layout} onChange={onChange} />
            </>
          )}
          {zone.type === 'seats' && (
            <>
              <Field group label="What it shows" hint={zone.parts === 'seats' ? 'Staff pick only the seat. Dishes go to their usual course.'
                : zone.parts === 'courses' ? 'Staff pick only the course. Dishes go to the whole table.'
                  : 'Staff pick the seat and the course the next dish goes to.'}>
                <Segmented value={zone.parts} options={asOptions(SEAT_PARTS)} label="What it shows" onChange={v => onChange({ parts: v })} testid="tl-seat-parts" />
              </Field>
              <Stepper label="Text size" value={zone.font} min={FONT.min} max={FONT.max} onChange={v => onChange({ font: v })} testid="tl-font" />
            </>
          )}

          {zone.type === 'popup' && popupOptions}
          {POPUP_ZONES.includes(zone.type) && (
            <div className="space-y-3">
              <Field group label="When it shows">
                <Segmented value={zone.show} label="When it shows" testid="tl-show" onChange={v => zone.show !== v && setShow(v)}
                  options={SHOWS.map(o => ({ value: o.key, label: o.key === 'popup' ? 'When a button opens it' : o.label }))} />
              </Field>
              <Says testid="tl-show-hint">
                {pop ? SHOW_HINTS[zone.type]
                  : 'Always there, in its own space. Opened by a button instead, it leaves the screen until it is wanted: the way to fit a phone.'}
              </Says>
              {pop && popupOptions}
            </div>
          )}

          {/* How its buttons are drawn: how many fit is what sets their size. */}
          {GRID_ZONES.includes(zone.type) && (
            <Fold id="tl-buttons-look" title="Size of its buttons" says={buttonsSays(zone)} testid="tl-buttons-look">
              <Field group label="Laid out as" hint={list ? LIST_HINTS[zone.type] || LIST_HINTS.buttons : 'Side by side. A list is one button a row, easier on a narrow screen.'}>
                <Segmented value={zone.view || 'grid'} label="Laid out as" testid="tl-view" onChange={v => (zone.view || 'grid') !== v && setView(v)}
                  options={VIEWS.map(o => ({ value: o.key, label: o.label, icon: o.key === 'list' ? List : LayoutGrid }))} />
              </Field>
              {list ? (
                <>
                  <Stepper label="Rows showing" value={zone.rows} min={ZONE_GRID.min} max={ZONE_GRID.max} onChange={v => onChange({ rows: v })} testid="tl-zone-rows" />
                  <Says>Fewer rows makes them taller. A row on the till is never too small to tap, so a list that scrolls may show fewer.</Says>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <Stepper label="Buttons across" value={zone.cols} min={ZONE_GRID.min} max={ZONE_GRID.max} onChange={v => onChange({ cols: v })} testid="tl-zone-cols" />
                    <Stepper label="Buttons down" value={zone.rows} min={ZONE_GRID.min} max={ZONE_GRID.max} onChange={v => onChange({ rows: v })} testid="tl-zone-rows" />
                  </div>
                  <Says>Fewer across and down makes them bigger.</Says>
                </>
              )}
              <div className="grid grid-cols-2 gap-3 items-end">
                <Stepper label="Text size" value={zone.font} min={FONT.min} max={FONT.max} onChange={v => onChange({ font: v })} testid="tl-font" />
                <Check label="Bold" checked={zone.bold} onChange={v => onChange({ bold: v })} />
              </div>
              {!list && (
                <Field group label="Where the words sit" hint={PLACE_HINTS[zone.type]}>
                  <div className="space-y-2">
                    <PlaceRow label="Across" value={zone.align} options={ALIGNS} icons={ALIGN_ICONS} onChange={v => onChange({ align: v })} testid="tl-align" />
                    <PlaceRow label="Up and down" value={zone.valign} options={VALIGNS} icons={VALIGN_ICONS} onChange={v => onChange({ valign: v })} testid="tl-valign" />
                  </div>
                </Field>
              )}
              <Field group label="When more than fits" hint={OVERFLOW_HINTS[zone.overflow]}>
                <Segmented value={zone.overflow} options={asOptions(OVERFLOWS)} label="When more than fits" onChange={v => onChange({ overflow: v })} testid="tl-overflow" />
              </Field>
            </Fold>
          )}
          <Fold id="tl-place" title="Place and size" says={placeSays(zone)} testid="tl-place">
            <div className="grid grid-cols-2 gap-3">
              <Stepper label="From the left" value={zone.x} min={0} max={layout.cols - zone.w} onChange={v => onChange({ x: v })} testid="tl-x" />
              <Stepper label="From the top" value={zone.y} min={0} max={layout.rows - zone.h} onChange={v => onChange({ y: v })} testid="tl-y" />
              <Stepper label="Wide" value={zone.w} min={1} max={layout.cols - zone.x} onChange={v => onChange({ w: v })} testid="tl-w" />
              <Stepper label="High" value={zone.h} min={1} max={layout.rows - zone.y} onChange={v => onChange({ h: v })} testid="tl-h" />
            </div>
            {pop && zone.cover === 'screen'
              ? <Says testid="tl-whole-screen-note">On the till it takes the whole screen while it is open. Its place here is only where its outline sits in this picture.</Says>
              : <Says>In squares of the layout&apos;s grid. Dragging it in the picture does the same.</Says>}
          </Fold>
          <Fold id="tl-look" title="Colours and lines" says={lookSays(zone)} testid="tl-look-fold"><LookOptions zone={zone} onChange={onChange} /></Fold>
        </div>
      </ReadOnlyFieldset>
      {canManage && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {several && <Btn onClick={onDuplicate} disabled={full} data-testid="tl-duplicate"><Copy className="w-4 h-4" /> Copy this zone</Btn>}
          <ConfirmDelete text="Take it out" label={'Take out ' + zoneName(zone, layout, names)} confirmLabel="Yes, take it out" onConfirm={onRemove}
            message={openers.length ? (openers.length === 1 ? 'The button that opens it goes too.' : 'The ' + openers.length + ' buttons that open it go too.') : null} />
          {full && (
            <p className="basis-full text-sm text-muted-foreground" data-testid="tl-duplicate-full">
              {layout.zones.length >= MAX_ZONES
                ? 'It can\'t be copied: the layout has ' + MAX_ZONES + ' zones, the most it can take.'
                : 'It can\'t be copied: the layout has ' + ofKind + ' of these, the most it can take.'}
            </p>
          )}
        </div>
      )}
    </Section>
  )
}

/**
 * A zone's look: its background (not the Order's: it keeps its white
 * panel), its border, and the border of its buttons (zones with buttons).
 */
function LookOptions({ zone, onChange }) {
  const border = zone.border || { style: 'none', colour: null }
  const buttons = BUTTON_ZONES.includes(zone.type)
  const bb = zone.button_border || { style: 'standard', colour: null }
  const lined = s => s !== 'none' && s !== 'standard'
  return (
    <div className="space-y-4" data-testid="tl-look">
      {zone.type !== 'check' && (
        <Field group label="Colour behind it" hint="None: white. Words on a colour turn black or white so they read; buttons keep their own colours.">
          <ColourPick custom swatches={BACKGROUNDS} value={zone.background || null} onChange={v => onChange({ background: v })} testid="tl-zone-background" />
        </Field>
      )}
      <Field group label="A line round it">
        <Segmented value={border.style} options={asOptions(BORDER_STYLES)} label="A line round it" onChange={v => onChange({ border: { ...border, style: v } })} testid="tl-border" />
      </Field>
      {border.style !== 'none' && (
        <Field group label="The line's colour" hint="None: the till's dark ink.">
          <ColourPick custom value={border.colour} onChange={v => onChange({ border: { ...border, colour: v } })} testid="tl-border-colour" />
        </Field>
      )}
      {buttons && (
        <Field group label="A line round its buttons" hint={bb.style === 'standard' ? 'Standard: each button keeps its own.' : bb.style === 'none' ? 'The buttons have no line.' : 'Every button here gets this line.'}>
          <Segmented value={bb.style} options={asOptions(BUTTON_BORDERS)} label="A line round its buttons" onChange={v => onChange({ button_border: { ...bb, style: v } })} testid="tl-button-border" />
        </Field>
      )}
      {buttons && lined(bb.style) && (
        <Field group label="The colour of that line" hint="None: each button keeps its own.">
          <ColourPick custom value={bb.colour} onChange={v => onChange({ button_border: { ...bb, colour: v } })} testid="tl-button-border-colour" />
        </Field>
      )}
    </div>
  )
}

/**
 * A box for a Label zone's words. The layout is tidied (and so trimmed) on
 * every change, so the box keeps what was typed while it has the focus: a
 * new line or a space typed at the end would otherwise go as it is typed.
 */
function WordsArea({ value, onChange, ...rest }) {
  const [typed, setTyped] = useState(null)
  return (
    <textarea className={cn(inputCls, 'h-auto min-h-[96px] py-2 leading-snug')} rows={3} maxLength={LABEL_TEXT_MAX} {...rest} value={typed ?? value ?? ''}
      onChange={e => { setTyped(e.target.value); onChange(e.target.value) }} onBlur={() => setTyped(null)} />
  )
}

/** A Label zone: its words, their size, weight, colour and where they sit. */
function LabelZoneOptions({ zone, onChange }) {
  return (
    <div className="space-y-4" data-testid="tl-label-options">
      <Field label="Words" hint={'A new line starts a new line on the till. ' + zone.text.length + ' of ' + LABEL_TEXT_MAX + ' letters.'}>
        <WordsArea key={zone.id} value={zone.text} onChange={v => onChange({ text: v })} placeholder="A heading, an offer, a note for staff" data-testid="tl-label-text" />
      </Field>
      <div className="grid grid-cols-2 gap-3 items-end">
        <Stepper label="Text size" value={zone.font} min={LABEL_FONT.min} max={LABEL_FONT.max} step={2} onChange={v => onChange({ font: v })} testid="tl-label-font" />
        <Check label="Bold" checked={zone.bold} onChange={v => onChange({ bold: v })} testid="tl-label-bold" />
      </div>
      <Field group label="Colour of the words" hint="None: black, or white on a dark background.">
        <ColourPick custom value={zone.colour} onChange={v => onChange({ colour: v })} testid="tl-label-colour" />
      </Field>
      <Field group label="Where the words sit">
        <div className="space-y-2">
          <PlaceRow label="Across" value={zone.align} options={ALIGNS} icons={ALIGN_ICONS} onChange={v => onChange({ align: v })} testid="tl-label-align" />
          <PlaceRow label="Up and down" value={zone.valign} options={VALIGNS} icons={VALIGN_ICONS} onChange={v => onChange({ valign: v })} testid="tl-label-valign" />
        </div>
      </Field>
    </div>
  )
}

/**
 * What to say under a pop-up's Opened by list when some of its buttons can't
 * be tapped on the till (popupOpeners(): left out of a full zone that hides
 * what doesn't fit, or in a pop-up nothing opens): { text, why, none } or
 * null. none: no button works, so nothing opens it (for the Order zone, the
 * layout can't be saved).
 */
function openersNote(openers, zone) {
  const bad = openers.filter(o => !o.works)
  if (!bad.length) return null
  const what = zone.type === 'check' ? 'the order' : 'it'
  const out = bad.filter(o => o.left_out && !o.shut)
  if (bad.length < openers.length) {
    return {
      none: false, why: 'some',
      text: (out.length === bad.length ? 'A button marked "doesn\'t fit" is left out of its zone on the till' : 'A button marked in red can\'t be tapped on the till')
        + '; another one still opens ' + what + '.',
    }
  }
  const room = 'fewer or smaller buttons, more across or down, or another When more than fits.'
  // A button that doesn't fit is the one to fix first: making room is all it takes.
  if (out.length) {
    return {
      none: true, why: 'left_out',
      text: bad.length === 1
        ? 'That button doesn\'t fit in its zone and is left out (When more than fits: Hide the rest): on the till nothing opens ' + what + '. Tap it to make room there: ' + room
        : 'None of these buttons can be tapped on the till, so nothing opens ' + what + '. Make room for one marked "doesn\'t fit" in its zone: ' + room,
    }
  }
  return {
    none: true, why: 'shut',
    text: (bad.length === 1 ? 'That button is in a pop-up nothing opens' : 'These buttons are in pop-ups nothing opens')
      + ': on the till nothing opens ' + what + '. Add a button that opens ' + (bad.length === 1 ? 'that pop-up' : 'one of those pop-ups') + ', or one for ' + what + ' in a Buttons zone.',
  }
}

/**
 * A pop-up (a Pop-up zone, or any zone shown as one): its name, what it
 * covers (its own space or the whole screen), its look (border and shadow,
 * window controls), how it closes, and the buttons that open it (with a
 * quick way to add one to a Buttons zone). A Pop-up zone's own buttons are
 * edited above (ButtonsEditor).
 */
function PopupOptions({ zone, layout, openers, canManage, onChange, onPatchZone, onPick }) {
  const own = zone.type === 'popup'
  const whole = zone.cover === 'screen'
  const stuck = popupCloseProblem(zone)
  // What it is called when it has no name of its own (Order, Categories ...).
  const usual = popupTitle({ ...zone, title: null })
  const holders = layout.zones.filter(z => z.id !== zone.id && (z.type === 'buttons' || z.type === 'popup'))
  const [to, setTo] = useState('')
  const target = holders.find(z => z.id === to) || holders[0] || null
  const note = openersNote(openers, zone)
  const addOpener = () => {
    if (!target) return
    const taken = new Set(target.buttons.map(b => b.id))
    const bid = freshId(taken, 'open-' + zone.id)
    onPatchZone(target.id, { buttons: [...target.buttons, { id: bid, action: 'open_popup', popup_id: zone.id, w: 1, h: 1 }] })
  }
  return (
    <div className="space-y-5" data-testid="tl-popup-options" data-type={zone.type}>
      <div className="space-y-2" data-testid="tl-popup-openers">
        <p className="text-sm font-medium">The buttons that open it</p>
        {openers.length
          ? openers.map(({ zone: z, button: b, left_out: out, shut, works }) => (
            <GoRow key={z.id + ':' + b.id} onGo={() => onPick(z.id)} className={cn(!works && 'border-red-300')}
              data-testid="tl-popup-opener" data-zone-id={z.id} data-left-out={out ? '1' : '0'} data-shut={shut ? '1' : '0'} data-works={works ? '1' : '0'}>
              <span className="font-medium break-words">{b.label || popupTitle(zone)}</span>
              <span className="text-muted-foreground">in {zoneName(z, layout)}</span>
              {out && <Chip tone="late">doesn&apos;t fit</Chip>}
              {shut && <Chip tone="late">can&apos;t be reached</Chip>}
            </GoRow>
          ))
          : zone.type === 'check'
            // The order has to be reachable: without a button the layout can't be saved.
            ? <Note tone="late" testid="tl-popup-no-opener">No button opens the order yet. Add one, or the layout can&apos;t be saved.</Note>
            : <Says testid="tl-popup-no-opener">No button opens it yet.</Says>}
        {/* A button that can't be tapped on the till opens nothing: say so where it was added. */}
        {note && <div data-why={note.why}><Note tone={note.none ? 'late' : 'due'} testid="tl-popup-opener-out">{note.text}</Note></div>}
        {canManage && holders.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Btn onClick={addOpener} data-testid="tl-popup-add-opener" className="h-auto min-h-[48px] py-1.5 text-left"><Plus className="w-4 h-4 shrink-0" /> {holders.length > 1 ? 'Add one to' : 'Add one to ' + zoneName(target, layout)}</Btn>
            {holders.length > 1 && (
              <Pick value={target?.id || ''} onChange={setTo} label="Where the new button goes" className="flex-1 min-w-[8rem]" data-testid="tl-popup-opener-zone"
                options={holders.map(z => ({ value: z.id, label: zoneName(z, layout) }))} />
            )}
          </div>
        )}
        {canManage && !holders.length && <Says>Add a Buttons zone first: that is where the button that opens it goes.</Says>}
      </div>
      <Field label="Its name" hint={(own ? '' : 'Empty: ' + usual + '. ') + 'On top of it, and on the buttons that open it unless they have words of their own.'}>
        <WordsInput key={zone.id} value={zone.title || ''} placeholder={own ? undefined : usual} onChange={v => onChange({ title: v })} data-testid="tl-popup-title" />
      </Field>
      <div data-testid="tl-popup-cover">
        <Field group label="What it covers while it is open" hint={whole
          ? 'Nothing is outside it to tap, so it closes with its X' + (zone.type === 'check' ? '.' : ', or after it is used.')
          : 'The squares it is placed on. The rest of the screen waits behind it.'}>
          <Segmented value={zone.cover} options={asOptions(COVERS)} label="What it covers" onChange={v => onChange({ cover: v })} />
        </Field>
      </div>
      <Fold id="tl-popup-more" title="How it looks and closes" testid="tl-popup-more"
        says={[zone.controls ? 'With its name and an X' : 'No name and no X', !whole && zone.close_outside && 'closes with a tap outside it', zone.type !== 'check' && zone.close_on_tap && 'closes after it is used'].filter(Boolean).join(', ')}>
        <div>
          {!whole && <div data-testid="tl-popup-frame"><Check label="A line and a shadow round it" checked={zone.frame} onChange={v => onChange({ frame: v })} /></div>}
          <div data-testid="tl-popup-controls"><Check label="Its name and a close X on top" checked={zone.controls} onChange={v => onChange({ controls: v })}
            hint={whole ? undefined : 'With this and the line off, it sits on the screen as if it were part of it.'} /></div>
          {!whole && <div data-testid="tl-popup-outside"><Check label="Closes with a tap outside it" checked={zone.close_outside} onChange={v => onChange({ close_outside: v })} /></div>}
          {zone.type !== 'check' && <div data-testid="tl-popup-after"><Check label={'Closes a' + AFTER_USE[zone.type].slice(1)} checked={zone.close_on_tap} onChange={v => onChange({ close_on_tap: v })} /></div>}
        </div>
        <Says>
          {own ? 'Add a Close the pop-up button to it to close it by hand. A button that opens another pop-up shows that one instead.'
            : zone.type === 'check' ? 'It closes by itself when its order is paid, cancelled or left.' : 'While it is open the rest of the screen waits behind it.'}
        </Says>
      </Fold>
      {stuck && <Note tone="late" testid="tl-popup-stuck">{stuck}</Note>}
    </div>
  )
}

/** A Dish choices zone: what it shows, and adding the dish on its last must-pick tap. */
function ChoiceZoneOptions({ zone, layout, onChange }) {
  // The dish's name, description and Add bar are on the zone with the must-pick choices.
  const hasBar = choiceZones(layout).required?.id === zone.id
  return (
    <div data-testid="tl-choice-options">
      <p className="text-sm font-medium">Also on it</p>
      {hasBar && <Check label="The dish's name" checked={zone.show_name !== false} onChange={v => onChange({ show_name: v })} />}
      {hasBar && <Check label="The dish's description" checked={zone.show_description !== false} onChange={v => onChange({ show_description: v })} />}
      <Check label="Prices on the choices" hint={hasBar ? 'The Add button always shows the total.' : 'The dish\'s name and the Add button are on the Must pick zone.'} checked={zone.show_prices !== false} onChange={v => onChange({ show_prices: v })} />
      {hasBar && (
        <>
          {/* The two can't go together: one adds on the first tap, the other waits for more. */}
          <div data-testid="tl-auto-add-hint">
            <Check label="Add the dish on its last must-pick tap" checked={!!zone.auto_add} onChange={v => onChange({ auto_add: v, ...(v ? { split_picks: false } : {}) })}
              hint="When nothing else is left to pick, the dish goes on the order with no tap on Add. Extras tapped before it go with it." />
          </div>
          <div data-testid="tl-split-picks">
            <Check label="More picks, more dishes" checked={!!zone.split_picks} onChange={v => onChange({ split_picks: v, ...(v ? { auto_add: false } : {}) })}
              hint="Pad Thai, then Chicken and Prawn, adds two Pad Thai, one of each. Tap a choice again for another; the minus takes one off. This turns the one above off." />
          </div>
        </>
      )}
    </div>
  )
}

/** The Order zone: its text size, which of its own buttons show, their colours. */
function CheckZoneOptions({ zone, layout, onChange }) {
  const shown = CHECK_BUTTONS.filter(b => !zone.hide.includes(b.key))
  const colourable = shown.filter(b => b.colour)
  const [colourFor, setColourFor] = useState('pay')
  const target = colourable.find(b => b.key === colourFor) || colourable[0] || null
  const left = layoutWarnings(layout).filter(w => w.code === 'hidden_button')
  const toggle = key => onChange({ hide: zone.hide.includes(key) ? zone.hide.filter(k => k !== key) : [...zone.hide, key] })
  return (
    <div className="space-y-5" data-testid="tl-check-options">
      <Field group label="Its own buttons" hint="Tap one to leave it out. A Buttons zone can have it instead.">
        <div data-testid="tl-check-buttons">
          <Picks value={shown.map(b => b.key)} onToggle={toggle} label="The order's own buttons" options={CHECK_BUTTONS.map(b => ({ value: b.key, label: b.label, data: { 'data-k': b.key } }))} />
        </div>
      </Field>
      {left.map(w => <div key={w.button} data-k={w.button}><Note testid="tl-check-left-out">{w.message}</Note></div>)}
      {target && (
        <div className="space-y-3" data-testid="tl-check-colours">
          <Field group label="Colour of its buttons" hint="None: the button's usual look.">
            <div className="space-y-3">
              <Segmented value={target.key} options={asOptions(colourable)} label="Which button" onChange={setColourFor} />
              <ColourPick value={zone.colours?.[target.key] || null} onChange={v => onChange({ colours: { ...zone.colours, [target.key]: v } })} />
            </div>
          </Field>
        </div>
      )}
      <Stepper label="Text size of the order" value={zone.font} min={FONT.min} max={FONT.max} onChange={v => onChange({ font: v })} testid="tl-check-font" />
    </div>
  )
}

const OVERFLOW_HINTS = {
  scroll: 'The rest carries on: down, or across in a zone one button high.',
  pages: 'The rest goes on more pages, with arrows under the zone.',
  more: 'The last button becomes More: it opens a window with the rest.',
  hide: 'The rest isn\'t shown.',
}
const ALL_OR_PICK = [{ value: 'all', label: 'All the till has' }, { value: 'pick', label: 'Pick them' }]

function CategoriesPicker({ zone, ctx, canManage, onChange }) {
  const { setup, names } = ctx
  const sections = setup?.sections || []
  const menus = setup?.menus || []
  const picked = zone.sections
  const rest = sections.filter(s => !(picked || []).includes(s.id))
  const menuName = mid => menus.find(m => m.id === mid)?.name || ''
  return (
    <div className="space-y-3" data-testid="tl-sections">
      <Field group label="Which categories" hint={picked ? 'In this order on the till: drag to change it. One that isn\'t on a till\'s menus doesn\'t show there.' : 'Every section of the menus the till\'s revenue stream sells, in menu order.'}>
        <Segmented value={picked ? 'pick' : 'all'} options={ALL_OR_PICK} label="Which categories"
          onChange={v => (picked ? 'pick' : 'all') !== v && onChange({ sections: v === 'pick' ? sections.map(s => s.id) : null })} />
      </Field>
      {picked && (
        <>
          <SortableRows items={picked.map(sid => ({ id: sid }))} locked={!canManage} onReorder={ids => onChange({ sections: ids })}
            renderItem={r => (
              <div className="flex items-center gap-2 min-h-[48px]" data-testid="tl-section" data-id={r.id}>
                <span className="flex-1 min-w-0 text-sm break-words">
                  {names.sections.get(r.id)?.title || 'A category on another venue\'s menus'}
                  {names.sections.get(r.id) && menus.length > 1 && <span className="block text-muted-foreground">{menuName(names.sections.get(r.id).menu_id)}</span>}
                </span>
                {canManage && <IconBtn icon={X} label={'Take out ' + (names.sections.get(r.id)?.title || 'the category')} onClick={() => onChange({ sections: picked.filter(x => x !== r.id) })} />}
              </div>
            )} />
          {rest.length > 0 && (
            <Pick value="" label="Add a category" className="w-full" data-testid="tl-add-section" onChange={v => v && onChange({ sections: [...picked, v] })}>
              <option value="">Add a category…</option>
              {menus.map(m => (
                <optgroup key={m.id} label={m.name}>
                  {rest.filter(s => s.menu_id === m.id).map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
                </optgroup>
              ))}
            </Pick>
          )}
        </>
      )}
    </div>
  )
}

/** What a Categories zone lists, in a few words: Every category, or the first ones picked. */
function catsSummary(zone, names) {
  if (!zone.sections) return 'every category'
  const titles = zone.sections.map(id => names.sections.get(id)?.title).filter(Boolean)
  if (!titles.length) return 'no categories picked'
  return titles.slice(0, 2).join(', ') + (titles.length > 2 ? ' and ' + (titles.length - 2) + ' more' : '')
}

/**
 * Which Categories zone a Dishes zone follows: it shows the dishes of the
 * category open there. Offered when the layout has more than one.
 */
function FollowsPicker({ zone, ctx, onChange }) {
  const { layout, names } = ctx
  const cats = layout.zones.filter(z => z.type === 'categories')
  if (!cats.length) return <Says testid="tl-follows-hint">There is no Categories zone on this layout, so it shows every dish, in menu order.</Says>
  if (cats.length === 1) return null
  const on = categoriesZoneOf(layout, zone)
  return (
    <Field label="It shows the dishes of the category open in" hint="Each Categories zone keeps its own category open on the till.">
      <Pick value={on?.id || ''} label="Follows" className="w-full" data-testid="tl-follows" onChange={v => on?.id !== v && onChange({ follows: v })}
        options={cats.map(c => ({ value: c.id, label: zoneName(c, layout, names) + ': ' + catsSummary(c, names) }))} />
    </Field>
  )
}

/**
 * The Dishes zones that follow a Categories zone (tap one to go to it), and
 * a way to make another one follow it.
 */
function FollowedBy({ zone, ctx, canManage, onPick, onPatchZone }) {
  const { layout, names } = ctx
  const dishes = layout.zones.filter(z => z.type === 'items')
  if (!dishes.length) return null
  const mine = dishesZonesOf(layout, zone)
  const others = dishes.filter(z => !mine.includes(z))
  return (
    <div className="space-y-2" data-testid="tl-followed-by">
      <p className="text-sm font-medium">Its dishes show in</p>
      {mine.length
        ? mine.map(z => <GoRow key={z.id} onGo={() => onPick(z.id)} data-testid="tl-follower" data-zone-id={z.id}><span className="break-words">{zoneName(z, layout, names)}</span></GoRow>)
        : <Note testid="tl-no-follower">No Dishes zone follows it, so its categories show no dishes on the till.</Note>}
      {mine.length > 1 && <Says testid="tl-followers-same">They show the dishes of the same category. For two categories at once, add another Categories zone for one of them to follow.</Says>}
      {canManage && others.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {others.map(z => (
            <Btn key={z.id} onClick={() => onPatchZone(z.id, { follows: zone.id })} data-testid="tl-make-follow" data-zone-id={z.id} className="h-auto min-h-[48px] py-1.5 text-left">
              <Plus className="w-4 h-4 shrink-0" /> Make {zoneName(z, layout, names)} follow it
            </Btn>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * A category's dishes zone: the category (a section of the venue's menus,
 * picked from the list, grouped by menu), prices on the buttons, and each of
 * its dishes shown or left out (tap to switch).
 */
function CategoryZoneOptions({ zone, ctx, onChange }) {
  const { setup, names } = ctx
  const menus = setup?.menus || []
  const sections = setup?.sections || []
  const dishes = (setup?.items || []).filter(i => i.section_id === zone.section_id)
  const hidden = new Set(zone.hide_item_ids)
  const shown = dishes.filter(i => !hidden.has(i.id))
  const toggle = id => onChange({ hide_item_ids: hidden.has(id) ? zone.hide_item_ids.filter(x => x !== id) : [...zone.hide_item_ids, id] })
  const known = zone.section_id ? names.sections.get(zone.section_id) : null
  return (
    <div className="space-y-4" data-testid="tl-category-options">
      <Field label="Which category" hint="Its dishes are always here, whatever the Categories zone shows. A till without this category shows the zone empty.">
        <Pick value={zone.section_id || ''} label="Which category" className="w-full" data-testid="tl-category-section" onChange={v => onChange({ section_id: v || null, hide_item_ids: [] })}>
          <option value="">Pick a category…</option>
          {zone.section_id && !known && <option value={zone.section_id}>A category on another venue&apos;s menus</option>}
          {menus.map(m => (
            <optgroup key={m.id} label={m.name}>
              {sections.filter(x => x.menu_id === m.id).map(x => <option key={x.id} value={x.id}>{x.title}</option>)}
            </optgroup>
          ))}
        </Pick>
      </Field>
      {zone.section_id && known && (
        <Field group label={'Its dishes, ' + shown.length + ' of ' + dishes.length + ' shown'} hint={dishes.length ? 'Tap one to leave it out of this zone. It stays on the menu everywhere else.' : undefined}>
          {dishes.length ? (
            <div className="space-y-2" data-testid="tl-category-dishes">
              <Picks value={shown.map(i => i.id)} onToggle={toggle} label="Its dishes" testid="tl-category-dish" options={dishes.map(i => ({ value: i.id, label: i.name, data: { 'data-id': i.id } }))} />
              {hidden.size > 0 && <Btn kind="quiet" onClick={() => onChange({ hide_item_ids: [] })} data-testid="tl-category-show-all">Show them all</Btn>}
            </div>
          ) : <p className="text-sm">This category has no dishes yet.</p>}
        </Field>
      )}
      <div>
        <Check label="Prices on the buttons" checked={zone.price} onChange={v => onChange({ price: v })} />
        <Check label="The category's name above the dishes" checked={zone.show_name} onChange={v => onChange({ show_name: v })} testid="tl-category-show-name" />
      </div>
      {zone.show_name && (
        <div className="space-y-3 pl-3 border-l-2" data-testid="tl-category-name-options">
          <Stepper label="Size of that name" value={zone.name_font} min={NAME_FONT.min} max={NAME_FONT.max} step={2} onChange={v => onChange({ name_font: v })} testid="tl-category-name-font" />
          <Field group label="Its colour" hint="None: black, or white on a dark background.">
            <ColourPick custom value={zone.name_colour} onChange={v => onChange({ name_colour: v })} testid="tl-category-name-colour" />
          </Field>
        </div>
      )}
      <Field group label="Colour of its dish buttons" hint="None: the till's own look.">
        <ColourPick custom value={zone.button_colour} onChange={v => onChange({ button_colour: v })} testid="tl-category-button-colour" />
      </Field>
      <Field group label="Colour of the words on them" hint="Auto: black or white, whichever reads.">
        <ColourPick custom swatches={['#ffffff', '#111827']} noneLabel="Auto" value={zone.button_text} onChange={v => onChange({ button_text: v })} testid="tl-category-button-text" />
      </Field>
    </div>
  )
}

/** The venue's menus as DishPicker's catalog. */
const catalogOf = setup => ({
  menus: (setup?.menus || []).map(m => ({
    id: m.id, name: m.name,
    sections: (setup.sections || []).filter(s => s.menu_id === m.id).map(s => ({ id: s.id, title: s.title, items: (setup.items || []).filter(i => i.section_id === s.id) })),
  })).filter(m => m.sections.length),
})

/**
 * The Dishes zone's dishes left out: never shown in the zone (its search
 * included), picked from the venue's dishes with a search.
 */
function LeftOutDishes({ zone, ctx, onChange }) {
  const { setup, names } = ctx
  const [open, setOpen] = useState(false)
  const catalog = useMemo(() => catalogOf(setup), [setup])
  const hidden = zone.hide_item_ids
  return (
    <Field group label="Dishes left out" hint="They never show in this zone or in its search. They stay on the menu everywhere else.">
      <div className="space-y-2" data-testid="tl-left-out">
        {hidden.map(id => (
          <div key={id} className="flex items-center gap-2 min-h-[48px] pl-3 rounded-lg border bg-background" data-testid="tl-left-out-dish" data-id={id}>
            <EyeOff className="w-4 h-4 text-muted-foreground shrink-0" />
            <span className="flex-1 min-w-0 text-sm break-words">{names.items[id]?.name || 'A dish not on this venue\'s menus'}</span>
            <IconBtn icon={X} label={'Put back ' + (names.items[id]?.name || 'the dish')} onClick={() => onChange({ hide_item_ids: hidden.filter(x => x !== id) })} />
          </div>
        ))}
        <Btn onClick={() => setOpen(true)} data-testid="tl-leave-out"><Plus className="w-4 h-4" /> {hidden.length ? 'Change which are left out' : 'Leave out a dish'}</Btn>
        {open && (
          <DishPickerModal catalog={catalog} title="Dishes left out of this zone" itemIds={hidden} sectionIds={[]} onCancel={() => setOpen(false)}
            onDone={v => { onChange({ hide_item_ids: v.item_ids.slice(0, MAX_HIDDEN) }); setOpen(false) }} />
        )}
      </div>
    </Field>
  )
}

/**
 * The Menus zone: which menus it offers (all of the till's, or picked and
 * sorted), what a tap does, the Menu times button and the times on each.
 */
function MenusZoneOptions({ zone, ctx, canManage, onChange }) {
  const menus = ctx.setup?.menus || []
  const byId = new Map(menus.map(m => [m.id, m]))
  const picked = zone.menu_ids
  const rest = menus.filter(m => !(picked || []).includes(m.id))
  const off = menus.filter(m => m.till_times === false)
  return (
    <div className="space-y-5" data-testid="tl-menus-options">
      <div className="space-y-3" data-testid="tl-menus">
        <Field group label="Which menus" hint={picked ? 'In this order on the till: drag to change it. One the till\'s revenue stream doesn\'t sell doesn\'t show there; with none of these on a till, it shows all of its menus.' : 'Every menu the till\'s revenue stream sells, in menu order.'}>
          <Segmented value={picked ? 'pick' : 'all'} options={ALL_OR_PICK} label="Which menus"
            onChange={v => (picked ? 'pick' : 'all') !== v && onChange({ menu_ids: v === 'pick' ? menus.filter(m => m.till_times !== false).map(m => m.id).slice(0, MAX_MENUS) : null })} />
        </Field>
        {picked && (
          <>
            <SortableRows items={picked.map(id => ({ id }))} locked={!canManage} onReorder={ids => onChange({ menu_ids: ids })}
              renderItem={r => {
                const m = byId.get(r.id)
                return (
                  <div className="flex items-center gap-2 min-h-[48px]" data-testid="tl-menu" data-id={r.id}>
                    <span className="flex-1 min-w-0 text-sm break-words">
                      {m?.name || 'A menu this venue doesn\'t have'}
                      {m && <span className={cn('block', m.till_times === false ? 'text-amber-800' : 'text-muted-foreground')} data-testid="tl-menu-times">{tillTimesText(m)}</span>}
                    </span>
                    {canManage && <IconBtn icon={X} label={'Take out ' + (m?.name || 'the menu')} onClick={() => onChange({ menu_ids: picked.filter(x => x !== r.id) })} />}
                  </div>
                )
              }} />
            {rest.length > 0 && picked.length < MAX_MENUS && (
              <Pick value="" label="Add a menu" className="w-full" data-testid="tl-add-menu" onChange={v => v && onChange({ menu_ids: [...picked, v] })}
                options={[{ value: '', label: 'Add a menu…' }, ...rest.map(m => ({ value: m.id, label: m.name + (m.till_times === false ? ' (off on the tills)' : '') }))]} />
            )}
          </>
        )}
        {off.length > 0 && (
          <Note testid="tl-menus-off">
            {off.map(m => m.name).join(', ')} {off.length === 1 ? 'is' : 'are'} off on the tills (Menu times), so {off.length === 1 ? 'it doesn\'t' : 'they don\'t'} show here.
          </Note>
        )}
      </div>
      <Field group label="Tapping a menu">
        <Segmented value={zone.tap} options={asOptions(MENU_TAPS)} label="Tapping a menu" onChange={v => onChange({ tap: v })} />
      </Field>
      <Says testid="tl-menus-tap-hint">
        {zone.tap === 'several' ? 'Several menus can show at once, their categories one after another. One always stays.' : 'The same as picking it in More, Menus on the till.'}
        {' '}The pick holds until the menus on now change, when lunch ends say. Then the till follows the menu times again.
      </Says>
      <div>
        <Check label="Menu times button first" hint="It goes back to the menus on now, and is lit while the till follows them." checked={zone.times_button} onChange={v => onChange({ times_button: v })} />
        <Check label="Each menu's times under its name" checked={zone.show_times} onChange={v => onChange({ show_times: v })} />
      </div>
    </div>
  )
}

const ACTION_GROUPS = [...new Set(BUTTON_ACTIONS.map(a => a.group))]
// Close the pop-up only in a pop-up (a Buttons zone is behind an open one).
const offeredIn = zone => a => a.key !== 'close_popup' || zone.type === 'popup'

/** A button's words on the till: its own, else what it points at or does. */
const wordsOf = (b, { names, discounts, tenders, charges, layout }) =>
  buttonLabel(b, { items: names.items, presets: discounts, tenders, charges, popups: layout.zones.filter(isPopup) })

/** The venue's dishes with a search, by category: `stateOf(id)` says what is beside one (Added), `onPick(id)` takes it. */
function DishSearch({ ctx, onPick, stateOf = () => null }) {
  const [q, setQ] = useState('')
  const { setup } = ctx
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const groups = (setup?.sections || []).map(s => ({
    ...s, items: (setup.items || []).filter(i => i.section_id === s.id && words.every(w => (i.name + ' ' + s.title).toLowerCase().includes(w))),
  })).filter(s => s.items.length)
  return (
    <div className="space-y-4">
      <label className="relative block">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search the dishes" aria-label="Search the dishes" data-testid="tl-dish-search" className={cn(inputCls, 'pl-9')} />
      </label>
      {!groups.length && <p className="text-sm">{words.length ? 'No dish is called that. Try another word.' : 'This venue\'s menus have no dishes yet.'}</p>}
      {groups.map(s => (
        <section key={s.id}>
          <h3 className="text-sm font-extrabold mb-1.5">{s.title}</h3>
          <div className="rounded-xl border divide-y overflow-hidden">
            {s.items.map(i => {
              const state = stateOf(i.id)
              return (
                // kit-ok: the whole row is one tap target
                <button key={i.id} type="button" disabled={state?.off} onClick={() => onPick(i.id)} data-testid="tl-dish" data-id={i.id}
                  className="w-full min-h-[48px] flex items-center gap-3 px-3 py-1.5 bg-background hover:bg-accent disabled:hover:bg-background text-left text-sm touch-manipulation">
                  <span className="flex-1 min-w-0 break-words font-medium">{i.name}</span>
                  {i.price_pence != null && <span className="text-muted-foreground tabular-nums">{money(i.price_pence)}</span>}
                  {state && <Chip tone={state.tone}>{state.text}</Chip>}
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

/** The dish, discount, tender or charge a button points at. */
function TargetPick({ action, value, ctx, onChange, zoneId = null }) {
  const [open, setOpen] = useState(false)
  const { names, discounts, tenders, charges, layout } = ctx
  if (action === 'item') {
    return (
      <Field group label="Dish">
        <div className="flex flex-wrap items-center gap-3">
          {value && <span className="text-sm break-words">{names.items[value]?.name || 'A dish not on this venue\'s menus'}</span>}
          <Btn onClick={() => setOpen(true)} data-testid="tl-target">{value ? 'Pick another dish' : 'Pick a dish'}</Btn>
        </div>
        {open && (
          <Modal title="Pick a dish" onClose={() => setOpen(false)} dirty={false}>
            <DishSearch ctx={ctx} onPick={id => { setOpen(false); onChange(id) }} stateOf={id => (id === value ? { text: 'Picked' } : null)} />
          </Modal>
        )}
      </Field>
    )
  }
  const list = (label, hint, empty, options, disabled) => (
    <Field label={label} hint={hint}>
      <Pick value={value || ''} label={label} className="w-full" data-testid="tl-target" disabled={disabled} onChange={v => onChange(v || null)}>
        <option value="">{empty}</option>
        {options.map(o => <option key={o.value} value={o.value} disabled={o.off}>{o.label}</option>)}
      </Pick>
    </Field>
  )
  if (action === 'open_popup') {
    // Any of the layout's pop-ups (Pop-up zones, and zones shown as pop-ups) but the one the button is in.
    const pops = layout.zones.filter(z => isPopup(z) && z.id !== zoneId)
    return list('Pop-up', pops.length ? 'From inside a pop-up, it shows in that one\'s place.' : 'There is no other pop-up yet. Add a Pop-up zone, or make a zone show when a button opens it.',
      'Pick a pop-up…', pops.map(z => ({ value: z.id, label: popupOption(z) })), !pops.length)
  }
  if (action === 'discount_preset') {
    return list('Discount', discounts.length ? 'From the list on Discounts. One that needs a manager still asks for one.' : 'There are none yet: add them on Store tech, Discounts.', 'Pick a discount…', discounts.map(d => ({ value: d.id, label: d.name })), !discounts.length)
  }
  if (action === 'tender') {
    return list('Pays by', 'It opens Pay with this one picked.', 'Pick a way to pay…', tenders.map(t => ({ value: t.key, label: t.label + (t.enabled ? '' : ' (switched off)'), off: !t.enabled })))
  }
  if (action === 'charge') {
    return list('Charge', charges.length ? 'From the list on Charges. A tap puts it on the order, or back on if it was taken off.' : 'There are none yet: add them on Store tech, Charges.', 'Pick a charge…', charges.map(x => ({ value: x.id, label: x.name + ' (' + chargeValueText(x) + ')' })), !charges.length)
  }
  return null
}

/** A zone's buttons in their order: drag to change it, tap one for its settings. */
function ButtonsEditor({ zone, ctx, canManage, onChange, onButton, onAdd }) {
  const setButtons = list => onChange({ buttons: list })
  return (
    <div className="space-y-3" data-testid="tl-buttons">
      {zone.buttons.length > 0
        ? <p className="text-sm">{many(zone.buttons.length, 'button')}. Tap one to {canManage ? 'change it, drag to change the order' : 'see it'}.</p>
        : <p className="text-sm">It has no buttons yet.</p>}
      {zone.buttons.length > 0 && (
        <SortableRows items={zone.buttons} locked={!canManage} onReorder={ids => setButtons(ids.map(i => zone.buttons.find(x => x.id === i)))}
          renderItem={x => (
            // Not a <button>: people with View (a disabled fieldset) can still open it.
            <div role="button" tabIndex={0} onClick={() => onButton(x.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onButton(x.id) } }}
              data-testid="tl-button" data-id={x.id} data-action={x.action}
              className="w-full min-h-[48px] flex items-center gap-3 px-1 rounded-lg text-left cursor-pointer touch-manipulation hover:bg-accent">
              <span className="w-4 h-4 rounded shrink-0 border" style={{ background: x.colour || '#fff' }} />
              <span className="flex-1 min-w-0 text-sm">
                <span className="block font-medium break-words">{wordsOf(x, ctx)}</span>
                {wordsOf(x, ctx) !== actionOf(x.action)?.label && <span className="block text-muted-foreground break-words">{actionOf(x.action)?.label}</span>}
              </span>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </div>
          )} />
      )}
      {canManage && (zone.buttons.length < MAX_BUTTONS
        ? <Btn onClick={onAdd} data-testid="tl-add-button"><Plus className="w-4 h-4" /> Add buttons</Btn>
        : <Says>A zone can have {MAX_BUTTONS} buttons at most.</Says>)}
    </div>
  )
}

/**
 * The window that adds buttons to a zone: dishes, as many as are tapped, or
 * anything else a button can do (one, and then its settings open).
 */
function AddButtons({ zone, ctx, onAdd, onClose }) {
  const [tab, setTab] = useState('dishes')
  const [adding, setAdding] = useState(null)   // { action, target }: something to point at first
  const [added, setAdded] = useState([])
  const here = new Set(zone.buttons.filter(b => b.action === 'item').map(b => b.item_id))
  const full = zone.buttons.length >= MAX_BUTTONS
  const pick = key => (NEEDS_TARGET[key] ? setAdding({ action: key, target: null }) : onAdd(key, null, true))
  return (
    <Modal title={'Add buttons to ' + zoneName(zone, ctx.layout, ctx.names)} onClose={onClose} dirty={false} testid="tl-add-buttons"
      footer={adding
        ? <>
            <Btn kind="main" disabled={!adding.target} data-testid="tl-adding-ok" onClick={() => onAdd(adding.action, adding.target, true)}>Add it</Btn>
            <Btn onClick={() => setAdding(null)}>Back</Btn>
          </>
        : <><Btn kind="main" onClick={onClose} data-testid="tl-adding-done">Done</Btn>{added.length > 0 && <span className="self-center text-sm" role="status">{many(added.length, 'dish', 'dishes')} added.</span>}</>}>
      {adding ? (
        <div className="space-y-3" data-testid="tl-adding">
          <p className="text-base font-extrabold">{actionOf(adding.action)?.label}</p>
          <TargetPick action={adding.action} value={adding.target} ctx={ctx} zoneId={zone.id} onChange={v => setAdding(a => ({ ...a, target: v }))} />
        </div>
      ) : (
        <>
          <Tabs value={tab} onChange={setTab} label="What to add" tabs={[{ key: 'dishes', label: 'Dishes' }, { key: 'more', label: 'Something else' }]} testid="tl-add-tabs" />
          {full && <Note>A zone can have {MAX_BUTTONS} buttons at most.</Note>}
          {tab === 'dishes' && (
            <DishSearch ctx={ctx} onPick={id => { if (full) return; onAdd('item', id, false); setAdded(a => [...a, id]) }}
              stateOf={id => (added.includes(id) ? { text: 'Added', tone: 'done', off: true } : here.has(id) ? { text: 'Here already', off: full } : full ? { text: 'No room', off: true } : null)} />
          )}
          {tab === 'more' && ACTION_GROUPS.map(g => {
            const list = BUTTON_ACTIONS.filter(a => a.group === g && a.key !== 'item' && offeredIn(zone)(a))
            return list.length > 0 && (
              <section key={g}>
                <h3 className="text-sm font-extrabold mb-1.5">{g}</h3>
                <div className="grid sm:grid-cols-2 gap-2">
                  {list.map(a => (
                    <Btn key={a.key} disabled={full} onClick={() => pick(a.key)} data-testid="tl-add-action" data-action={a.key} className="justify-start h-auto min-h-[48px] py-1.5 text-left whitespace-normal">
                      {a.label}{NEEDS_TARGET[a.key] ? '…' : ''}
                    </Btn>
                  ))}
                </div>
              </section>
            )
          })}
        </>
      )}
    </Modal>
  )
}

/** One button's settings: what it does, its words, colour and size. */
function ButtonPanel({ zone, b, ctx, canManage, onBack, onChange }) {
  const [to, setTo] = useState(null)   // { action, target }: another action, waiting for what it points at
  const patch = p => onChange(zone.buttons.map(x => (x.id === b.id ? { ...x, ...p } : x)))
  // What it did before goes; its words, colour and size stay.
  const turnInto = (action, target) => onChange(zone.buttons.map(x => (x.id === b.id
    ? { id: b.id, action, label: b.label, colour: b.colour, w: b.w, h: b.h, ...(NEEDS_TARGET[action] ? { [NEEDS_TARGET[action]]: target } : {}) } : x)))
  const need = NEEDS_TARGET[b.action]
  return (
    <Section title={wordsOf(b, ctx)} hint={'A button in ' + zoneName(zone, ctx.layout, ctx.names) + '.'}
      actions={<Btn onClick={onBack} data-testid="tl-button-back"><ArrowLeft className="w-4 h-4" /> All its buttons</Btn>}>
      <ReadOnlyFieldset disabled={!canManage}>
        <div className="space-y-5" data-testid="tl-button-edit" data-id={b.id}>
          <Field label="What it does">
            <Pick value={to ? to.action : b.action} label="What it does" className="w-full" data-testid="tl-button-action"
              onChange={action => {
                if (action === b.action) return setTo(null)
                if (NEEDS_TARGET[action]) return setTo({ action, target: null })
                setTo(null)
                turnInto(action)
              }}>
              {ACTION_GROUPS.map(g => (
                <optgroup key={g} label={g}>
                  {BUTTON_ACTIONS.filter(a => a.group === g && (offeredIn(zone)(a) || a.key === b.action)).map(a => <option key={a.key} value={a.key}>{a.label}</option>)}
                </optgroup>
              ))}
            </Pick>
          </Field>
          {to ? (
            <div className="space-y-3 rounded-xl border bg-background p-3" data-testid="tl-adding">
              <TargetPick action={to.action} value={to.target} ctx={ctx} zoneId={zone.id} onChange={v => setTo(x => ({ ...x, target: v }))} />
              <div className="flex flex-wrap gap-2">
                <Btn kind="next" disabled={!to.target} data-testid="tl-adding-ok" onClick={() => { turnInto(to.action, to.target); setTo(null) }}>Change it</Btn>
                <Btn onClick={() => setTo(null)}>Leave it as it was</Btn>
              </div>
            </div>
          ) : need && <TargetPick action={b.action} value={b[need]} ctx={ctx} zoneId={zone.id} onChange={v => v && patch({ [need]: v })} />}
          <Field label="Words on it" hint="Empty: the dish's or discount's name, or what it does.">
            <WordsInput key={b.id} value={b.label || ''} placeholder={wordsOf({ ...b, label: null }, ctx)} data-testid="tl-button-label" onChange={v => patch({ label: v || null })} />
          </Field>
          <Field group label="Colour"><ColourPick value={b.colour} onChange={v => patch({ colour: v })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Stepper label="Wide" value={b.w} min={1} max={zone.cols} onChange={v => patch({ w: v })} testid="tl-button-w" />
            <Stepper label="High" value={b.h} min={1} max={zone.rows} onChange={v => patch({ h: v })} testid="tl-button-h" />
          </div>
          <Says>In buttons of this zone: 2 wide takes the place of two side by side.</Says>
          {canManage && <ConfirmDelete text="Take this button out" label="Take this button out" confirmLabel="Yes, take it out" onConfirm={() => { onChange(zone.buttons.filter(x => x.id !== b.id)); onBack() }} />}
        </div>
      </ReadOnlyFieldset>
    </Section>
  )
}
