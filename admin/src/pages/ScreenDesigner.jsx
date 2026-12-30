// src/pages/ScreenDesigner.jsx
//
// The board designer (/screens/boards/:id, module `screens`, migration 166).
// A board is a fixed-size canvas in pixels; blocks sit anywhere on it:
// headings and text, a menu section (or picked dishes) with prices, a
// featured dish, a lone price for a photo design, images, boxes and lines,
// a clock, the allergen key. Drag to move, corner to resize, snapping to
// the board's grid. On the page a block is a part. The panel on the right holds
// the selected part's settings, or the list of parts to add and the board's
// own settings; what is rarely set is folded (Fold). Explicit Save, with Undo
// and Redo over the name and the layout (components/layout/designer.jsx).
//
// What the canvas draws comes from shared/screenLayout.js, the renderer the
// screens' player runs, with the same menu data (the LIVE menus by default,
// or the drafts with "Draft prices"); the designer only adds the selection
// box, the handles, placeholders for empty blocks and a wall's guide lines.
// Videos play, scrolling text and block animations move only on Play
// (startBoardMotion(), the player's own code), so blocks can be placed
// where they end up. The board is shown as at a venue (the As at picker,
// 28 Nov 2026): its sold out dishes and, in Store status blocks, its kit as
// Store tech > Device status reads it (usePreviewTech()); with no venue picked
// those draw example kit, marked as such on the block.
//
// Write with Pepper (17 Dec 2026, shared/screenAssist.js): a button
// over the list of parts asks for the whole board's words, a word part's "Write this with
// Pepper" for that block's. POST /api/ai/screen-designs/:id/words answers
// with a proposal, put in as unsaved changes (usePepperProposal(), Undo in
// the strip under the bar); Save is still the only save and ends the Undo.
// The board is read only while Pepper writes (canEdit); loadKey is the open
// board's id, set where the board is loaded.

import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Loader2, Plus, Minus, Maximize2, Copy, Image as ImageIcon, Type, Heading, ListOrdered, Star, PoundSterling, Square, Clock, Tag, X, Grid3x3, Film,
  ScrollText, Play, Pause, ClipboardCheck, Hexagon, Sparkles, Presentation,
  QrCode, CalendarClock, MapPin, MessageSquareQuote, BadgePercent,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { FileDropArea } from '@/components/FileDropArea'
import { useFileDrop, uploadMedia, mediaSize, isVideoFile, noImageDrag } from '@/lib/fileDrop'
import { FontPicker } from '@/components/website-builder/FontPicker'
import {
  Btn, Check, ConfirmDelete, EmptyPage, Field, IconBtn, Note, Pick, Segmented, SortableRows, Tabs, errorText, inputCls,
} from '@/components/kit'
import { Fold, Picks } from '@/components/pos/shared'
import { DesignerBar, freshCopy, useUndo } from '@/components/layout/designer'
import {
  useScreenCss, useBoardFonts, useScreenData, ColourField, PxBox, useTick, usePreviewTech, hasTechBlock, readVideoSeconds, useSeenAt,
} from '@/components/screens/shared'
import { useLimited } from '@/components/screens/content'
import { CHECKER } from '@/components/ColourPicker'
import {
  BLOCK_TYPES, BLOCK_LABELS, BLOCK_HINTS, BLOCK_DEFAULTS, BOARD_SIZES, SCREEN_FONT_OPTIONS, ANIM_IN, ANIM_LOOP,
  normalizeBoard, boardContext, renderBlockInner, blockStyle, boardStyle, toReactStyle, dishOptionLabels,
  wrapMotion, startBoardMotion, wallRegion, ORDER_CHANGE_ANIMS, TILE_SHAPES, TILE_SHADOWS, TILE_ICON_POSITIONS,
  ORDER_SHOWS, orderShow, TECH_TILE_SIZES, stampTechBlocks, techBlockShows, venuesShowing, WORD_LIMITS,
} from '@shared/screenLayout.js'
import { QR_TARGETS, qrAddress } from '@shared/signage.js'
import { typedLink } from '@shared/links.js'
import { TECH_KINDS } from '@shared/techBoard.js'
import { PicturePick } from '@/components/media/PicturePick'
import { STATUS_LOOKS, STATUS_ANIMS } from '@shared/pos/kitchen.js'
import { ORDER_FIELDS, MAIN_FIELDS, normaliseOrderInfo } from '@shared/orderInfo.js'
import { boardFromKit } from '@shared/themeKit.js'
import { ThemeMakerButton } from '@/components/themes/ThemeMaker'
import { useAiStatus } from '@/components/ai/ChatView'
import { AskRow, PepperStrip, usePepperProposal } from '@/components/ai/PepperAssist'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { wroteWords } from '@shared/screenAssist.js'
import { useBrandFonts } from '@/components/website-builder/useBrandFonts'
import { useUnsavedWork } from '@/components/layout/leaveGuard'

const ICONS = {
  heading: Heading, text: Type, menu: ListOrdered, dish: Star, price: PoundSterling,
  image: ImageIcon, video: Film, ticker: ScrollText, box: Square, clock: Clock, allergen_key: Tag,
  qr: QrCode, opening_times: CalendarClock, venue_details: MapPin, review: MessageSquareQuote, offer: BadgePercent,
  order_status: ClipboardCheck, tech_status: Hexagon,
}

const DESIGNER_CSS = `
.sd-board .sl-block { cursor: move; touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.sd-board img, .sd-board video { -webkit-user-drag: none; }
.sd-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center;
  border: calc(2px / var(--sd-scale, 1)) dashed rgba(255,255,255,0.45); background: rgba(255,255,255,0.06); color: rgba(255,255,255,0.75);
  font-family: system-ui, sans-serif; font-size: calc(13px / var(--sd-scale, 1)); line-height: 1.3; padding: calc(6px / var(--sd-scale, 1)); }
.sd-gl { stroke: rgba(96, 165, 250, 0.35); stroke-width: 1; }
.sd-gl5 { stroke: rgba(96, 165, 250, 0.7); stroke-width: 1; }
`

const uid = () => 'b' + crypto.randomUUID().replace(/-/g, '').slice(0, 10)

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

// Where a new block goes: the first free place, row by row, else cascaded from the top left.
function freeSpot(blocks, w, h, W, H, grid) {
  const step = Math.max(grid, Math.round(Math.min(W, H) / 40))
  const margin = snapTo(Math.round(Math.min(W, H) * 0.03), grid)
  for (let y = margin; y + h <= H - margin; y += step) {
    for (let x = margin; x + w <= W - margin; x += step) {
      const r = { x, y, w, h }
      if (!blocks.some(b => overlaps(r, b))) return { x, y }
    }
  }
  const n = blocks.length % 10
  return { x: margin + n * grid * 3, y: margin + n * grid * 3 }
}
const snapTo = (v, g) => (g > 1 ? Math.round(v / g) * g : Math.round(v))

const GRID_KEY = 'maca_screen_grid'

// Grid lines over the board, drawn in screen pixels so they stay one pixel
// wide at any zoom (inside the scaled board a 1px line shrinks to nothing).
// A line every snap step, or every few steps when they'd be under 10px
// apart; every fifth line darker. Above the blocks, so a full-board picture
// doesn't hide it; it takes no taps.
function GridLines({ W, H, grid, scale }) {
  const step = Math.max(1, grid) * Math.max(1, Math.ceil(10 / (Math.max(1, grid) * scale)))
  const lines = []
  const at = v => Math.round(v * scale) + 0.5
  for (let i = 1, x = step; x < W; i++, x += step) lines.push(<line key={'x' + i} x1={at(x)} x2={at(x)} y1={0} y2={H * scale} className={i % 5 ? 'sd-gl' : 'sd-gl5'} />)
  for (let i = 1, y = step; y < H; i++, y += step) lines.push(<line key={'y' + i} y1={at(y)} y2={at(y)} x1={0} x2={W * scale} className={i % 5 ? 'sd-gl' : 'sd-gl5'} />)
  return (
    <svg className="absolute left-0 top-0 pointer-events-none" width={W * scale} height={H * scale} style={{ zIndex: 3 }}
      shapeRendering="crispEdges" aria-hidden="true" data-testid="board-grid-lines" data-step={step}>
      {lines}
    </svg>
  )
}

// A dropped picture's block: its own shape, at most 40% of the board wide and half of it high.
function fitSize(iw, ih, W, H) {
  if (!(iw > 0) || !(ih > 0)) return null
  const s = Math.min((W * 0.4) / iw, (H * 0.5) / ih)
  return { w: Math.max(40, Math.round(iw * s)), h: Math.max(40, Math.round(ih * s)) }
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

// The blocks whose words Pepper writes (shared/screenAssist.js boardBoxes()).
function pepperWrites(b) {
  if (b.type === 'heading' || b.type === 'text' || b.type === 'ticker' || b.type === 'order_status') return true
  return b.type === 'menu' && b.opts?.show_title !== false
}

function useVenues() {
  const api = useApi()
  return useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') }).data || []
}

function ScreenDesigner() {
  const { id } = useParams()
  // The group's own fonts (brand fonts): their @font-face rules on the page, for the canvas and the font lists.
  useBrandFonts()
  const navigate = useNavigate()
  const api = useApi()
  const qc = useQueryClient()
  const { data: ai } = useAiStatus()
  const wide = useMedia('(min-width: 1015px)')
  useScreenCss()
  useTick(30_000)

  const { data: design, isLoading, error } = useQuery({
    queryKey: ['screen-design', id], queryFn: () => api.get(`/screens/designs/${id}`),
  })
  // Someone with only some venues sees the group's boards and changes their venue's own.
  const limited = useLimited()
  const allowed = usePermission('screens')
  const shared = limited && !!design && !design.venue_id
  const perm = shared ? { ...allowed, level: 'view', canManage: false, canUse: false } : allowed
  const { canManage } = perm
  const canAsk = canManage && !limited && !!ai?.can_chat
  const venues = useVenues()
  const [version, setVersion] = useState('live')
  const [venueId, setVenueIdState] = useState('')
  const { data: menuData } = useScreenData({ version, venueId })
  // As at: the company's only venue, or the one whose screens (and walls) show
  // this board, until someone picks another (or none).
  const venueTouched = useRef(false)
  // On no screen yet: as at the venue the office works at, as on Signage boards.
  const seenAt = useSeenAt(venues)
  const setVenueId = useCallback(v => { venueTouched.current = true; setVenueIdState(v) }, [])
  const { data: screenList } = useQuery({ queryKey: ['screens'], queryFn: () => api.get('/screens/screens') })
  const { data: wallList } = useQuery({ queryKey: ['screen-walls'], queryFn: () => api.get('/screens/walls') })
  const { data: playlistList } = useQuery({ queryKey: ['screen-playlists'], queryFn: () => api.get('/screens/playlists') })
  useEffect(() => {
    if (venueTouched.current) return
    // Only once all three lists are in: a playlist not loaded yet would leave its venues out.
    const all = !!screenList && !!wallList && !!playlistList
    const shownAt = all ? venuesShowing({ designId: id }, { screens: screenList.screens || [], walls: wallList, playlists: playlistList, venues }) : []
    const one = venues.length === 1 ? venues[0] : design?.venue_id ? venues.find(v => v.id === design.venue_id) : shownAt.length === 1 ? shownAt[0] : all && !shownAt.length ? seenAt : null
    if (one) { venueTouched.current = true; setVenueIdState(one.id) }
  }, [id, venues, screenList, wallList, playlistList, design?.venue_id, seenAt])
  // Store status blocks may show the tills and other kit as saving would stamp
  // them (stampTechBlocks(): Store tech view, else as saved before).
  const { canView: canSeeKit } = usePermission('pos_setup')

  const [name, setName] = useState('')
  const [layout, setLayout] = useState(null)
  const [savedJson, setSavedJson] = useState('')
  const [sel, setSel] = useState(null)
  const [zoom, setZoom] = useState(null)
  const [fitZoom, setFitZoom] = useState(0.5)
  const [drag, setDrag] = useState(null)
  const [showGrid, setShowGrid] = useState(() => { try { return localStorage.getItem(GRID_KEY) === '1' } catch { return false } })
  const toggleGrid = () => setShowGrid(g => {
    try { localStorage.setItem(GRID_KEY, g ? '0' : '1') } catch { /* private window */ }
    return !g
  })
  const [playing, setPlaying] = useState(false)
  const [, setFontsTick] = useState(0)
  const [loadKey, setLoadKey] = useState(null)   // the open board's id, once loaded
  const [note, setNote] = useState(null)         // { kind: 'error' | 'info', text }: the ask's last word
  const [askOpen, setAskOpen] = useState(false)
  const [side, setSide] = useState('add')        // the panel with nothing selected: 'add' | 'board'

  const canvasRef = useRef(null)
  const boardRef = useRef(null)
  const dragRef = useRef(null)
  const live = useRef({})

  // Load once per board; a fresh copy of it later is taken in below.
  const loadedFor = useRef(null)
  useEffect(() => {
    if (!design || loadedFor.current === design.id) return
    loadedFor.current = design.id
    const l = normalizeBoard(design.layout, design.width, design.height)
    setName(design.name)
    setLayout(l)
    setSavedJson(JSON.stringify({ name: design.name, l }))
    setLoadKey(design.id)
    setNote(null)
    setAskOpen(false)
  }, [design])

  useEffect(() => {
    const style = document.createElement('style')
    style.textContent = DESIGNER_CSS
    document.head.appendChild(style)
    return () => style.remove()
  }, [])
  useBoardFonts(useMemo(() => (layout ? [layout] : []), [layout?.font_body, layout?.font_heading, layout?.font_script, layout?.blocks]),
    () => setFontsTick(t => t + 1))

  const W = layout?.width || 1920
  const H = layout?.height || 1080
  const scale = zoom ?? fitZoom
  const grid = layout?.grid || 10
  live.current = { scale, grid, W, H }
  const edited = !!layout && JSON.stringify({ name, l: layout }) !== savedJson

  // Fit the whole board in the canvas.
  useEffect(() => {
    const el = canvasRef.current
    if (!el || !layout) return
    const ro = new ResizeObserver(() => {
      const s = Math.min((el.clientWidth - 48) / W, (el.clientHeight - 48) / H)
      setFitZoom(Math.max(0.05, Math.min(2, s)))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [W, H, !!layout])

  // The venue's kit for Store status blocks (the same read as the Tech board), or marked example kit.
  const tech = usePreviewTech(hasTechBlock(layout) ? venueId : '', { example: 'pick a venue in As at to see its own' })
  // Each Store status block's kit as saving will stamp it (kitOf) and as its
  // screens show it now (savedKit, the board as saved; absent for a block not
  // saved yet). The canvas draws the first, as it draws every other edit.
  const kitOf = useMemo(() => {
    if (!hasTechBlock(layout)) return {}
    const stamped = stampTechBlocks(layout, design?.layout || null, canSeeKit)
    return Object.fromEntries(stamped.blocks.filter(b => b.type === 'tech_status').map(b => [b.id, b.opts.kit]))
  }, [layout, design?.layout, canSeeKit])
  const savedKit = useMemo(() => Object.fromEntries((design?.layout?.blocks || [])
    .filter(b => b?.type === 'tech_status').map(b => [b.id, b.opts?.kit === true])), [design?.layout])
  // Saving would change what a block's screens show (someone with Store tech
  // access on a block placed without it): the board has a change to save,
  // though nothing in it was edited.
  const kitUnsaved = Object.keys(kitOf).some(bid => bid in savedKit && savedKit[bid] !== kitOf[bid])
  const dirty = edited || kitUnsaved
  useUnsavedWork(canManage && dirty)
  const drawn = b => (b.type === 'tech_status' ? { ...b, opts: { ...(b.opts || {}), kit: kitOf[b.id] === true } } : b)

  // Videos show a still frame while you edit and play only after Play is pressed.
  const ctx = useMemo(() => {
    if (!layout) return null
    return boardContext(layout, { ...(menuData || {}), width: W, height: H, now: new Date(), still: !playing, tech })
  }, [layout, menuData, W, H, playing, tech])

  // Play: the board moves as on a screen (from the start each time it is pressed).
  const playStart = useRef(0)
  useEffect(() => {
    if (!playing || !boardRef.current) return
    const t = Date.now()
    playStart.current = t
    startBoardMotion(boardRef.current, { startMs: t, nowMs: t })
  }, [playing])

  // Write with Pepper: the answer is put in as unsaved changes; nothing is saved.
  const pepper = usePepperProposal({
    draft: layout, setDraft: setLayout, loadKey, loaded: loadedFor, setNote,
    send: async (l, scope, { blockId = null, brief, fillEmpty = false }) => {
      const res = await api.post(`/ai/screen-designs/${id}/words`, {
        name: name.trim() || 'Board', width: l.width, height: l.height, layout: l, version,
        scope, block_id: scope === 'block' ? blockId : null, brief, fill_empty: fillEmpty,
      })
      return { next: res?.proposal?.layout, changed: res?.changed, notes: res?.notes }
    },
  })
  // Read only while Pepper writes: the answer is put in only over the board it was asked about.
  const canEdit = canManage && !pepper.writing
  // Undo and Redo: the name and the layout together.
  const doc = useMemo(() => (layout ? { name, layout } : null), [name, layout])
  const nowDoc = useRef(doc)
  nowDoc.current = doc
  const history = useUndo(doc, d => { setName(d.name); setLayout(d.layout) }, { key: loadKey, off: !canEdit })

  // A fresh copy of the open board: on screen while nothing here is unsaved,
  // else what Discard shows, and the page says that someone else saved it.
  const [others, setOthers] = useState(false)
  useEffect(() => {
    if (!design || !layout || loadKey !== design.id || pepper.writing) return
    const fresh = { name: design.name, l: normalizeBoard(design.layout, design.width, design.height) }
    const how = freshCopy({ base: JSON.parse(savedJson), draft: { name, l: layout }, fresh })
    if (how === 'same') return
    setSavedJson(JSON.stringify(fresh))
    setOthers(how === 'theirs')
    if (how === 'take') { history.takeIn({ draft: { name, l: layout }, fresh }, () => { setLayout(fresh.l); setName(fresh.name) }); pepper.close() }
  }, [design, !!pepper.writing]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: sent => api.put(`/screens/designs/${id}`, { name: sent.name.trim() || 'Board', width: sent.layout.width, height: sent.layout.height, layout: sent.layout }),
    onSuccess: (row, sent) => {
      pepper.close()
      const l = normalizeBoard(row.layout, row.width, row.height)
      // Changed while it was being saved: what is on screen stays, still to save.
      if (nowDoc.current === sent) history.quietly(() => { setLayout(l); setName(row.name) })
      setSavedJson(JSON.stringify({ name: row.name, l }))
      setOthers(false)
      qc.invalidateQueries({ queryKey: ['screen-designs'] })
      qc.setQueryData(['screen-design', id], row)
    },
  })

  // ── Layout changes ─────────────────────────────────────────────
  const mutate = useCallback(fn => setLayout(l => (l ? fn(l) : l)), [])
  const patchBoard = patch => mutate(l => ({ ...l, ...patch }))
  const updateBlock = useCallback((bid, patch) => mutate(l => ({
    ...l, blocks: l.blocks.map(b => (b.id === bid ? { ...b, ...patch } : b)),
  })), [mutate])
  const updateOpts = (bid, patch) => mutate(l => ({
    ...l, blocks: l.blocks.map(b => (b.id === bid ? { ...b, opts: { ...b.opts, ...patch } } : b)),
  }))
  const removeBlock = bid => { mutate(l => ({ ...l, blocks: l.blocks.filter(b => b.id !== bid) })); setSel(null) }
  // A picked video's length, read after it was picked: only while the part still holds that video.
  const videoLength = (bid, url, duration) => history.quietly(() => mutate(l => ({
    ...l, blocks: l.blocks.map(b => (b.id === bid && b.opts.url === url ? { ...b, opts: { ...b.opts, duration } } : b)),
  })))
  function discard() {
    const saved = JSON.parse(savedJson)
    setName(saved.name)
    setLayout(saved.l)
    setOthers(false)
    save.reset()
    pepper.close()
  }

  function addBlock(type, at = null, opts = {}, size = null) {
    if (!layout) return
    const d = BLOCK_DEFAULTS[type]
    const w = Math.max(grid, snapTo(size?.w ?? Math.round(W * d.w), grid))
    const h = Math.max(grid, snapTo(size?.h ?? Math.round(H * d.h), grid))
    const spot = at ? { x: at.x - w / 2, y: at.y - h / 2 } : freeSpot(layout.blocks, w, h, W, H, grid)
    const { x, y } = spot
    const block = {
      id: uid(), type,
      x: Math.max(0, Math.min(W - w, snapTo(x, grid))), y: Math.max(0, Math.min(H - h, snapTo(y, grid))), w, h,
      opts: { ...structuredClone(d.opts), ...opts },
    }
    mutate(l => ({ ...l, blocks: [...l.blocks, block] }))
    setSel(block.id)
  }

  function duplicate(bid) {
    const b = layout.blocks.find(x => x.id === bid)
    if (!b) return
    const copy = { ...structuredClone(b), id: uid(), x: Math.min(W - b.w, b.x + grid * 2), y: Math.min(H - b.h, b.y + grid * 2) }
    mutate(l => ({ ...l, blocks: [...l.blocks, copy] }))
    setSel(copy.id)
  }

  function restack(bid, to) {
    mutate(l => {
      const i = l.blocks.findIndex(b => b.id === bid)
      if (i < 0) return l
      const list = l.blocks.slice()
      const [b] = list.splice(i, 1)
      const j = to === 'front' ? list.length : to === 'back' ? 0 : to === 'up' ? Math.min(list.length, i + 1) : Math.max(0, i - 1)
      list.splice(j, 0, b)
      return { ...l, blocks: list }
    })
  }

  // ── Pointer: move, resize, drop from the tray ──────────────────
  function boardPoint(clientX, clientY) {
    const r = boardRef.current?.getBoundingClientRect()
    if (!r) return null
    const { scale: s } = live.current
    return { x: (clientX - r.left) / s, y: (clientY - r.top) / s, inside: clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom }
  }

  function startDrag(d, e) {
    dragRef.current = { ...d, startX: e.clientX, startY: e.clientY, moved: false }
    const move = ev => {
      const cur = dragRef.current
      if (!cur) return
      if (!cur.moved && Math.hypot(ev.clientX - cur.startX, ev.clientY - cur.startY) < 4) return
      cur.moved = true
      ev.preventDefault()
      const { scale: s, grid: g } = live.current
      const snap = v => (ev.altKey ? Math.round(v) : snapTo(v, g))
      const dx = (ev.clientX - cur.startX) / s
      const dy = (ev.clientY - cur.startY) / s
      if (cur.kind === 'move') {
        cur.target = { x: snap(cur.x + dx), y: snap(cur.y + dy) }
        setDrag({ id: cur.id, ...cur.target })
      } else if (cur.kind === 'resize') {
        cur.target = { w: Math.max(8, snap(cur.w + dx)), h: Math.max(8, snap(cur.h + dy)) }
        setDrag({ id: cur.id, ...cur.target })
      } else if (cur.kind === 'new') {
        const p = boardPoint(ev.clientX, ev.clientY)
        cur.target = p?.inside ? p : null
        setDrag({ kind: 'new', label: cur.label, px: ev.clientX, py: ev.clientY, over: !!cur.target })
      }
    }
    const end = commit => () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      const cur = dragRef.current
      dragRef.current = null
      setDrag(null)
      if (!commit || !cur || !cur.moved || !cur.target) return
      if (cur.kind === 'new') addBlock(cur.type, cur.target, cur.opts)
      else updateBlock(cur.id, cur.target)
    }
    const up = end(true)
    const cancel = end(false)
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }

  function onBlockPointerDown(e, b) {
    if (e.button != null && e.button !== 0) return
    e.stopPropagation()
    const was = sel === b.id
    setSel(b.id)
    if (!canEdit) return
    if (e.pointerType !== 'mouse' && !was) return
    startDrag({ kind: 'move', id: b.id, x: b.x, y: b.y }, e)
  }
  function onResizePointerDown(e, b) {
    e.stopPropagation()
    e.preventDefault()
    startDrag({ kind: 'resize', id: b.id, w: b.w, h: b.h }, e)
  }
  function onTrayPointerDown(e, type, label, opts) {
    if (!canEdit) return
    e.preventDefault()
    startDrag({ kind: 'new', type, label, opts }, e)
  }

  // Pictures and videos dropped from the computer: into Media, then onto
  // the picture (or video) block they were dropped on, else a new block
  // there, the file's own shape.
  const [dropNote, setDropNote] = useState(null)   // { busy } | { error }
  async function dropFiles(files, e) {
    if (!layout) return
    const p = boardPoint(e.clientX, e.clientY)
    const at = p?.inside ? { x: p.x, y: p.y } : null
    const hit = at ? [...layout.blocks].reverse().find(b => at.x >= b.x && at.x <= b.x + b.w && at.y >= b.y && at.y <= b.y + b.h) : null
    const list = files.slice(0, 10)
    setDropNote({ busy: list.length > 1 ? `Adding ${list.length} files…` : 'Adding…' })
    try {
      for (let i = 0; i < list.length; i++) {
        const file = list[i]
        const type = isVideoFile(file) ? 'video' : 'image'
        const [item, size] = await Promise.all([uploadMedia(api, file, 'screens'), mediaSize(file)])
        const extra = type === 'video' ? { duration: size.duration ?? null } : {}
        if (i === 0 && hit && hit.type === type) {
          updateOpts(hit.id, { url: item.url, ...extra })
          setSel(hit.id)
        } else {
          const spot = at ? { x: at.x + i * grid * 4, y: at.y + i * grid * 4 } : null
          addBlock(type, spot, { url: item.url, ...extra }, fitSize(size.width, size.height, W, H))
        }
      }
      setDropNote(null)
    } catch (err) {
      setDropNote({ error: 'Couldn\'t add that file: ' + errorText(err) })
    }
  }
  const fileDrop = useFileDrop({
    kinds: ['image', 'video'], disabled: !canEdit || !!dropNote?.busy,
    onFiles: dropFiles, onRefused: msg => setDropNote({ error: msg }),
  })

  // Keys: arrows nudge (Shift: one grid step), Delete removes, Escape lets go.
  useEffect(() => {
    const onKey = e => {
      if (!sel || !layout || !canEdit) return
      const tag = (e.target.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return
      const b = layout.blocks.find(x => x.id === sel)
      if (!b) return
      const step = e.shiftKey ? grid : 1
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
      if (d) { e.preventDefault(); updateBlock(sel, { x: b.x + d[0], y: b.y + d[1] }) }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeBlock(sel) }
      else if (e.key === 'Escape') setSel(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ── Render ─────────────────────────────────────────────────────
  if (isLoading) return <div className="p-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>
  // Not here, or deleted while nothing was unsaved. A check in the background that failed leaves the board where it is.
  if (!design || (error?.status === 404 && !dirty)) {
    return (
      <div className="p-6 max-w-3xl">
        <EmptyPage icon={Presentation} title="This board isn't here" text="It may have been deleted, or it couldn't be read just now."><Btn kind="main" onClick={() => navigate('/screens/boards')}>See the boards</Btn></EmptyPage>
      </div>
    )
  }
  if (!layout || !ctx) return null

  const selected = layout.blocks.find(b => b.id === sel) || null
  const shown = b => (drag && drag.id === b.id ? { ...b, ...drag } : b)
  const partWord = layout.blocks.length + (layout.blocks.length === 1 ? ' part' : ' parts')
  // Under Pepper's words: Save puts them on these venues' screens at once.
  const showingAt = screenList && wallList && playlistList
    ? venuesShowing({ designId: id }, { screens: screenList.screens || [], walls: wallList, playlists: playlistList, venues }).length
    : null
  const saveLine = showingAt == null ? null
    : showingAt > 0 ? 'Saving shows this on the screens at ' + showingAt + (showingAt === 1 ? ' venue' : ' venues') + ' straight away.'
      : 'No screen shows this board yet.'
  const boardWriting = pepper.writing?.scope === 'board'
  // A block's ask waits in its own panel; with that panel closed, in the strip.
  const waitScope = pepper.writing?.scope === 'block' && pepper.writing.blockId !== sel ? 'block' : 'board'
  const showStrip = (askOpen && canAsk) || !!note || !!pepper.done || (!!pepper.writing && (boardWriting || waitScope === 'block'))

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <DesignerBar name={name || 'Board'} back="All boards" onBack={() => navigate('/screens/boards')} backTestid="board-back" perm={perm}
        dirty={dirty} history={history} save={save} onSave={() => save.mutate(doc)} saveTestid="board-save" saveOff={!!pepper.writing} onDiscard={discard} others={others && 'this board'}>
        <Btn onClick={() => setPlaying(p => !p)} data-testid="board-play" title={playing ? 'Stop, and show each part where it ends up' : 'See it move, as on a screen'}>
          {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />} {playing ? 'Stop' : 'Play'}
        </Btn>
      </DesignerBar>
      {showStrip && (
        <div className="shrink-0 px-4 office:px-6 pb-2 space-y-2 max-h-[40vh] overflow-y-auto" data-testid="board-pepper-strip">
          {askOpen && canAsk && (
            <>
              <p className="text-sm">
                {ASSISTANT_NAME} writes the headings, the text, the scrolling text and the titles. Nothing is kept until you save.
              </p>
              <AskRow testId="board-pepper-row" fillTick writing={boardWriting} busy={!!pepper.writing}
                placeholder="For example: a ticker line for our lunch deal; shorter headings"
                onWrite={(brief, { fillEmpty }) => pepper.ask('board', { brief, fillEmpty }).then(ok => { if (ok) setAskOpen(false) })} />
            </>
          )}
          <PepperStrip key={pepper.done?.id ?? 'pepper'} pepper={pepper} wide={wide} testId="board-pepper" waitScope={waitScope}
            summary={wroteWords} saveLine={saveLine} />
          {note && (
            <Note tone={note.kind === 'error' ? 'late' : 'info'} testid="board-note"><span role="status">{note.text}</span></Note>
          )}
        </div>
      )}
      {shared && allowed.canManage && <Note tone="info" className="shrink-0 mx-4 office:mx-6 mb-2" testid="board-shared">Every venue shares this board, so you can look but not change it. Copy it on Boards to make your venue&apos;s own.</Note>}
      {canManage && kitUnsaved && (
        <Note className="shrink-0 mx-4 office:mx-6 mb-2" testid="tech-kit-unsaved">
          This board&apos;s screens show only the signage screens in Store status until it is saved. You can see Store tech, so saving puts the tills and other kit on them.
        </Note>
      )}
      {(fileDrop.over || dropNote) && (
        <div role="status" data-testid="drop-note"
          className={cn('fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[90vw] rounded-lg shadow-lg px-4 py-2.5 text-sm flex items-center gap-2',
            dropNote?.error ? 'bg-destructive text-destructive-foreground' : 'bg-foreground text-background')}>
          {dropNote?.busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
          <span>{dropNote?.error || dropNote?.busy || 'Drop it on a picture or video to replace that, or anywhere else to add it.'}</span>
          {dropNote?.error && <IconBtn icon={X} label="Close" onClick={() => setDropNote(null)} className="-mr-2 text-current" />}
        </div>
      )}

      <div className="flex-1 min-h-0 flex max-md:flex-col">
        <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-ground md:rounded-tr-2xl">
        <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-2">
          {venues.length > 0 && (
            <Pick value={venueId} onChange={setVenueId} label="Show the board as at" data-testid="board-as-at" title="With this venue's sold out dishes and its kit" className="max-w-[210px]"
              options={[{ value: '', label: 'As at no venue' }, ...venues.map(v => ({ value: v.id, label: 'As at ' + v.name }))]} />
          )}
          <Pick value={version} onChange={setVersion} label="Prices shown" className="max-w-[260px]" options={[
            { value: 'live', label: 'Prices guests see now' }, { value: 'draft', label: 'Prices not live yet' }]} />
          <span className="flex-1" />
          <span className="inline-flex items-center">
            <IconBtn icon={Minus} label="Smaller" onClick={() => setZoom(Math.max(0.05, +(scale * 0.8).toFixed(3)))} />
            <span className="text-sm w-11 text-center tabular-nums">{Math.round(scale * 100)}%</span>
            <IconBtn icon={Plus} label="Bigger" onClick={() => setZoom(Math.min(2, +(scale * 1.25).toFixed(3)))} />
            <IconBtn icon={Maximize2} label="Fit the whole board" disabled={zoom === null} onClick={() => setZoom(null)} />
            <IconBtn icon={Grid3x3} label={showGrid ? 'Hide the grid' : 'Show the grid'} aria-pressed={showGrid} onClick={toggleGrid} data-testid="board-grid" className={showGrid ? 'bg-foreground text-background hover:bg-foreground office:hover:bg-foreground' : ''} />
          </span>
        </div>
        <div ref={canvasRef} className={cn('flex-1 min-w-0 min-h-0 overflow-auto p-6 flex', fileDrop.over && 'ring-4 ring-inset ring-primary/50 bg-primary/5')}
          onPointerDown={() => setSel(null)} onDragStart={noImageDrag} {...fileDrop.dropProps} data-testid="board-canvas">
          <div className="own-look relative m-auto shrink-0" data-testid="board-frame"
            style={{ width: W * scale, height: H * scale, background: layout.background === 'transparent' ? CHECKER : undefined }}>
            <div ref={boardRef} className={'sl-board sd-board absolute left-0 top-0 shadow-lg' + (playing ? ' sl-play' : '')}
              style={{ ...toReactStyle(boardStyle(layout)), transform: `scale(${scale})`, transformOrigin: '0 0', '--sd-scale': scale }}>
              {layout.blocks.map((b0, i) => {
                const b = shown(b0)
                const inner = renderBlockInner(drawn(b), ctx)
                const empty = inner == null || inner === ''
                return (
                  <div key={b.id} className={'sl-block sl-t-' + b.type} data-block={b.id}
                    style={toReactStyle(blockStyle(b, i))}
                    onPointerDown={e => onBlockPointerDown(e, b)}>
                    {empty
                      ? <div className="sd-empty">{placeholder(b, inner, menuData)}</div>
                      : <div style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: wrapMotion(b, inner) }} />}
                  </div>
                )
              })}
            </div>
            {showGrid && <GridLines W={W} H={H} grid={grid} scale={scale} />}
            {/* Where a wall's screens meet (looks only): each screen's part, the gaps shaded. */}
            {(layout.guide_cols > 1 || layout.guide_rows > 1) && (
              <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 4 }} data-testid="wall-guides">
                {Array.from({ length: layout.guide_rows }).flatMap((_, row) => Array.from({ length: layout.guide_cols }).map((__, col) => {
                  const r = wallRegion(W, H, { cols: layout.guide_cols, rows: layout.guide_rows, col, row, gap: layout.guide_gap })
                  return (
                    <div key={col + ':' + row} className="absolute" style={{
                      left: r.x * scale, top: r.y * scale, width: r.w * scale, height: r.h * scale,
                      outline: '2px dashed rgba(255, 196, 0, 0.85)', outlineOffset: -1,
                      boxShadow: layout.guide_gap ? '0 0 0 ' + Math.max(1, layout.guide_gap * scale / 2) + 'px rgba(0,0,0,0.45)' : undefined,
                    }}>
                      <span className="absolute left-1 top-1 rounded bg-black/70 text-xs text-amber-300 px-1">Screen {row * layout.guide_cols + col + 1}</span>
                    </div>
                  )
                }))}
              </div>
            )}
            {/* Selection box and resize handle, on top of the board (not clipped by it). */}
            {selected && (() => {
              const b = shown(selected)
              return (
                <div className="absolute pointer-events-none" style={{
                  left: b.x * scale, top: b.y * scale, width: b.w * scale, height: b.h * scale,
                  outline: '2px solid #3b82f6', outlineOffset: 1, zIndex: 5,
                }}>
                  {canEdit && (
                    // 40 px to take hold of round a corner 18 px to see, most of it outside the part.
                    <span onPointerDown={e => onResizePointerDown(e, selected)} title="Drag to change its size" data-testid="board-resize"
                      className="absolute pointer-events-auto flex items-center justify-center"
                      style={{ right: -26, bottom: -26, width: 40, height: 40, cursor: 'nwse-resize', touchAction: 'none' }}>
                      <span className="block w-[18px] h-[18px] bg-white border-2 border-blue-500 rounded-sm" />
                    </span>
                  )}
                </div>
              )
            })()}
          </div>
        </div>

        </div>

        <aside className="w-full md:w-[340px] xl:w-[380px] max-md:h-1/2 shrink-0 overflow-y-auto pb-10" onPointerDown={e => e.stopPropagation()} data-testid="board-side">
          {selected ? (
            <BlockPanel key={selected.id} block={selected} board={layout} data={menuData} locked={!canEdit}
              pepper={canAsk ? {
                busy: !!pepper.writing,
                writing: pepper.writing?.scope === 'block' ? pepper.writing.blockId : null,
                wrote: (pepper.done?.changed || []).map(c => c.block),
                ask: (blockId, brief, fillEmpty) => pepper.ask('block', { blockId, brief, fillEmpty }),
                stop: pepper.stop,
              } : null}
              kit={kitOf[selected.id] === true} savedKit={savedKit[selected.id]} tech={tech}
              view={selected.type === 'tech_status' ? techBlockShows(drawn(selected).opts, tech) : null}
              venueName={venues.find(v => v.id === venueId)?.name || ''}
              onUpdate={patch => updateBlock(selected.id, patch)}
              onOpts={patch => updateOpts(selected.id, patch)}
              onVideoLength={(url, d) => videoLength(selected.id, url, d)}
              onDuplicate={() => duplicate(selected.id)} onRemove={() => removeBlock(selected.id)}
              onRestack={to => restack(selected.id, to)} onClose={() => setSel(null)} />
          ) : (
            <>
              {canManage && (
                <div className="px-4 pt-1 pb-3">
                  <Tabs value={side} onChange={setSide} label="The board" tabs={[{ key: 'add', label: 'Add a part' }, { key: 'board', label: 'Board settings' }]} />
                  {layout.blocks.length > 0 && <p className="text-sm text-muted-foreground mt-3">{partWord} on the board. Tap one to change it.</p>}
                  {canAsk && layout.blocks.length > 0 && (
                    <Btn className="mt-3" onClick={() => setAskOpen(o => !o)} aria-expanded={askOpen} data-testid="board-pepper-open"><Sparkles className="w-4 h-4" /> Write the words with {ASSISTANT_NAME}</Btn>
                  )}
                </div>
              )}
              {canManage && side === 'add' ? (
                <fieldset disabled={!!pepper.writing} className="contents">
                  <Tray menus={menuData?.menus || []} onAdd={addBlock} onDragStart={onTrayPointerDown} />
                </fieldset>
              ) : <BoardPanel board={layout} name={name} setName={setName} canManage={canManage} locked={!!pepper.writing} onPatch={patchBoard} />}
            </>
          )}
        </aside>
      </div>

      {drag?.kind === 'new' && drag.px != null && (
        <div className="fixed z-[60] pointer-events-none px-3 py-1.5 rounded-md bg-blue-600 text-white text-xs font-medium shadow-lg"
          style={{ left: drag.px + 12, top: drag.py + 12 }}>
          {drag.label}{drag.over ? '' : ', drop it on the board'}
        </div>
      )}
    </div>
  )
}

// What an empty block shows in the designer only.
function placeholder(b, inner, data) {
  const o = b.opts || {}
  const unpublished = new Set((data?.unpublished || []).map(m => m.id))
  if (b.type === 'menu') {
    if (!o.menu_id) return 'Menu list: pick a menu'
    if (unpublished.has(o.menu_id)) return 'This menu isn\'t published yet'
    if (inner == null) return o.source === 'dishes' ? 'Pick dishes' : 'Pick a section (or it isn\'t in the published menu)'
    return 'No dishes to show'
  }
  if (b.type === 'dish' || b.type === 'price') {
    if (!o.menu_id || !o.item_id) return BLOCK_LABELS[b.type] + ': pick a dish'
    if (unpublished.has(o.menu_id)) return 'This menu isn\'t published yet'
    if (inner == null) return 'This dish isn\'t in the published menu'
    return 'Sold out: hidden on the screen'
  }
  if (b.type === 'image') return 'Pick an image'
  if (b.type === 'video') return 'Pick a video'
  if (b.type === 'ticker') return 'Scrolling text: type some text'
  if (b.type === 'allergen_key') return 'Allergen key: no tags on this board\'s dishes'
  if (b.type === 'heading' || b.type === 'text') return 'Type some text'
  if (b.type === 'qr') return !o.to || o.to === 'address' ? 'QR code: type an address' : 'QR code: this venue has no address for it'
  if (b.type === 'opening_times') return 'Opening times: this venue has none yet'
  if (b.type === 'venue_details') return 'Venue details: nothing to show for this venue'
  if (b.type === 'review') return 'Review: no approved review here with that many stars'
  if (b.type === 'offer') return 'Offer: none is on now, so the screen shows nothing here'
  return BLOCK_LABELS[b.type]
}

// ── Tray ─────────────────────────────────────────────────────────

function Tray({ menus, onAdd, onDragStart }) {
  const [menuId, setMenuId] = useState('')
  const menu = menus.find(m => m.id === menuId) || menus[0]
  return (
    <div className="px-4 space-y-5">
      <div className="rounded-xl border divide-y overflow-hidden bg-background">
        {BLOCK_TYPES.map(t => <TrayRow key={t} label={BLOCK_LABELS[t]} hint={BLOCK_HINTS[t]} icon={ICONS[t]} onAdd={() => onAdd(t)} onDragStart={e => onDragStart(e, t, BLOCK_LABELS[t])} />)}
      </div>
      {menus.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-base font-extrabold">A section of a menu</h2>
          {menus.length > 1 && <Pick className="w-full" value={menu?.id || ''} onChange={setMenuId} label="Menu" options={menus.map(m => ({ value: m.id, label: m.name }))} />}
          <div className="rounded-xl border divide-y overflow-hidden bg-background">
            {(menu?.sections || []).map(s => (
              <TrayRow key={s.id} label={s.title} hint={`${s.items.length} dish${s.items.length === 1 ? '' : 'es'}, with prices`} icon={ListOrdered}
                onAdd={() => onAdd('menu', null, { menu_id: menu.id, section_id: s.id })}
                onDragStart={e => onDragStart(e, 'menu', s.title, { menu_id: menu.id, section_id: s.id })} />
            ))}
          </div>
        </div>
      )}
      <p className="text-sm text-muted-foreground">Tap Add, or drag one onto the board. A picture or a video from your computer can be dropped straight onto it.</p>
    </div>
  )
}

function TrayRow({ label, hint, icon: Icon, onAdd, onDragStart }) {
  return (
    <div className="flex items-center gap-2 pr-2">
      <span onPointerDown={onDragStart} style={{ touchAction: 'none' }} className="flex-1 min-w-0 flex items-center gap-3 pl-3 py-2 min-h-[56px] cursor-grab select-none">
        {Icon && <Icon className="w-5 h-5 text-muted-foreground shrink-0" />}
        <span className="min-w-0"><span className="block text-sm font-semibold">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
      </span>
      <Btn onClick={onAdd} aria-label={'Add ' + label}><Plus className="w-4 h-4" /> Add</Btn>
    </div>
  )
}

// ── Panels ───────────────────────────────────────────────────────

/** Settings that belong together, under a plain heading. */
function Group({ title, children }) {
  return (
    <div className="px-4 py-3 space-y-3">
      {title && <h3 className="text-base font-extrabold">{title}</h3>}
      {children}
    </div>
  )
}
/** The ones rarely needed: their name, folded until tapped. */
const More = ({ id, title, says, children }) => <div className="px-4 py-1.5"><Fold id={'sd-' + id} title={title} says={says}>{children}</Fold></div>
const Hint = ({ children, className, ...rest }) => <p {...rest} className={cn('text-xs text-muted-foreground', className)}>{children}</p>
const Row = ({ label, children }) => <Field group label={label}>{children}</Field>

const Seg = ({ value, options, onChange, label, testid }) => (
  <Segmented value={value} onChange={onChange} label={label} testid={testid} options={options.map(([v, l]) => ({ value: v, label: l }))} />
)

// Order status part: only some order types and revenue streams
// (orderFilter() in shared/screenLayout.js), stored by name. A name picked
// before and gone since stays listed so it can be taken off.
function NameChips({ label, names, picked, onChange, testId }) {
  const key = n => String(n).trim().toLowerCase()
  const on = new Set(picked.map(key))
  const shown = [...names, ...picked.filter(p => !names.some(n => key(n) === key(p)))]
  const toggle = n => onChange(on.has(key(n)) ? picked.filter(p => key(p) !== key(n)) : [...picked, n])
  return (
    <Row label={label}>
      <div data-testid={testId}>
        <Picks label={label} value={shown.filter(n => on.has(key(n)))} onToggle={toggle}
          options={shown.map(n => ({ value: n, label: n, hint: names.some(x => key(x) === key(n)) ? null : '(not there any more)', data: { 'data-name': n } }))} />
      </div>
    </Row>
  )
}

function OrderFilterSection({ o, onOpts, types, streams }) {
  const pickedTypes = Array.isArray(o.filter_types) ? o.filter_types.filter(Boolean) : []
  const pickedStreams = Array.isArray(o.filter_streams) ? o.filter_streams.filter(Boolean) : []
  const list = names => names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
  const summary = !pickedTypes.length && !pickedStreams.length ? 'Every order.'
    : 'Only orders' + (pickedTypes.length ? ' of ' + list(pickedTypes) : '') +
      (pickedStreams.length ? (pickedTypes.length ? ', from ' : ' from ') + list(pickedStreams) : '') + '.'
  return (
    <More id="orders" title="Which orders" says={summary}>
      <p className="text-sm" data-testid="order-filter-summary">{summary}</p>
      {types.length || pickedTypes.length
        ? <NameChips label="Order types" names={types} picked={pickedTypes} testId="filter-types" onChange={v => onOpts({ filter_types: v })} />
        : <Hint>No order types yet. They are made on Order types.</Hint>}
      {streams.length || pickedStreams.length
        ? <NameChips label="Revenue streams" names={streams} picked={pickedStreams} testId="filter-streams" onChange={v => onOpts({ filter_streams: v })} />
        : <Hint>No revenue streams yet. They are made on Revenue streams.</Hint>}
      {(pickedTypes.length > 0 || pickedStreams.length > 0) && (
        <Btn onClick={() => onOpts({ filter_types: [], filter_streams: [] })} data-testid="filter-clear">Show every order</Btn>
      )}
      <Hint>
        With both picked, an order must match both. Streams are matched by name, so one board works at every venue. Online orders take the
        stream set in Online ordering setup. GloriaFood orders have none, so they don&rsquo;t show while a stream is picked.
      </Hint>
    </More>
  )
}

// What each order status tile shows (shared/orderInfo.js): a big value and
// small lines under it, in the fields' own order.
function TileSection({ o, onOpts }) {
  const info = normaliseOrderInfo(o.tile_main, o.tile_lines)
  const toggle = key => {
    const on = info.lines.includes(key)
    const next = ORDER_FIELDS.map(f => f.key).filter(k => k !== info.main && (k === key ? !on : info.lines.includes(k)))
    onOpts({ tile_lines: next })
  }
  const mainLabel = ORDER_FIELDS.find(f => f.key === info.main)?.label.toLowerCase()
  return (
    <More id="tile-words" title="What each order shows" says={ORDER_FIELDS.find(f => f.key === info.main)?.label + ' big' + (info.lines.length ? ', then ' + info.lines.map(k => ORDER_FIELDS.find(f => f.key === k)?.label.toLowerCase()).join(', ') : '')}>
      <Sel label="Big" value={info.main} onChange={v => onOpts({ tile_main: v, tile_lines: info.lines.filter(k => k !== v) })}>
        {MAIN_FIELDS.map(k => <option key={k} value={k}>{ORDER_FIELDS.find(f => f.key === k).label}</option>)}
      </Sel>
      {info.main !== 'number' && (
        <Hint>An order with no {mainLabel} shows its order number instead.</Hint>
      )}
      <Row label="Under it">
        <div data-testid="tile-lines">
          <Picks label="Under it" value={info.lines} onToggle={toggle} options={ORDER_FIELDS.filter(f => f.key !== info.main).map(f => ({ value: f.key, label: f.label, data: { 'data-k': f.key } }))} />
        </div>
      </Row>
      <Hint>
        A line shows only when the order has it. Tent numbers come from tills and kiosks that ask for one. A name is the one typed on the till
        or kiosk, or an online guest&apos;s first name, and everyone in the room can read it.
      </Hint>
    </More>
  )
}

// How each order board tile looks: font, shape, border, shadow, a picture
// behind the ready / preparing tiles, and small pictures (one for every
// tile, or one per order type).
function TileLook({ o, onOpts }) {
  const api = useApi()
  const { data: types = [] } = useQuery({ queryKey: ['order-types'], queryFn: () => api.get('/order-types'), staleTime: 60_000 })
  const shape = o.tile_shape || 'rounded'
  const icons = o.tile_type_icons && typeof o.tile_type_icons === 'object' ? o.tile_type_icons : {}
  const setIcon = (name, url) => {
    const next = { ...icons }
    if (url) next[name] = url
    else delete next[name]
    onOpts({ tile_type_icons: next })
  }
  const hasImage = !!(o.tile_ready_image || o.tile_prep_image)
  return (
    <More id="tile-look" title="How each order looks" says="Letters, shape and pictures">
      <div data-testid="tile-look" className="space-y-3">
        <FontChoice value={o.tile_font || 'heading'} onChange={v => onOpts({ tile_font: v })} />
        <div className="grid grid-cols-2 gap-2">
          <Sel label="Weight" value={String(o.tile_weight ?? 800)} onChange={v => onOpts({ tile_weight: Number(v) })}>
            {[300, 400, 500, 600, 700, 800, 900].map(w => <option key={w} value={w}>{w}</option>)}
          </Sel>
          <PxBox label="Space inside" suffix="%" value={o.tile_padding ?? 8} min={0} max={60} onChange={v => onOpts({ tile_padding: v })} />
        </div>
        <div className="flex gap-4">
          <div>
            <Check label="Italic" checked={o.tile_italic} onChange={v => onOpts({ tile_italic: v })} />
            <Check label="Capitals" checked={o.tile_upper} onChange={v => onOpts({ tile_upper: v })} />
          </div>
        </div>
        <div>
          <p className="text-sm mb-1">The small lines&apos; font</p>
          <FontPicker fonts={SCREEN_FONT_OPTIONS} value={o.tile_line_font || ''} placeholder="Same as the big text"
            onChange={v => onOpts({ tile_line_font: v })} />
        </div>

        <Row label="Shape"><Seg value={shape} options={TILE_SHAPES.map(x => [x.key, x.label])} onChange={v => onOpts({ tile_shape: v })} /></Row>
        {shape === 'rounded' && (
          <PxBox label="Corners" value={o.tile_radius ?? 6} min={0} max={1000} onChange={v => onOpts({ tile_radius: v })} />
        )}
        <div className="grid grid-cols-2 gap-2">
          <PxBox label="Border" value={o.tile_border_width ?? 0} min={0} max={100} onChange={v => onOpts({ tile_border_width: v })} />
          <Sel label="Shadow" value={o.tile_shadow || 'none'} onChange={v => onOpts({ tile_shadow: v })}>
            {TILE_SHADOWS.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
          </Sel>
        </div>
        {Number(o.tile_border_width) > 0 && (
          <ColourField label="Border colour" value={o.tile_border_color || '#ffffff'} onChange={v => onOpts({ tile_border_color: v })} />
        )}

        <p className="text-sm font-semibold pt-1">A picture behind it</p>
        <div className="grid grid-cols-2 gap-2">
          <div data-testid="tile-ready-image">
            <p className="text-sm mb-1">Ready</p>
            <PicturePick url={o.tile_ready_image || ''} onChange={v => onOpts({ tile_ready_image: v || '' })} scope="screens" size="sm" label="ready tile picture" />
          </div>
          <div data-testid="tile-prep-image">
            <p className="text-sm mb-1">Preparing</p>
            <PicturePick url={o.tile_prep_image || ''} onChange={v => onOpts({ tile_prep_image: v || '' })} scope="screens" size="sm" label="preparing tile picture" />
          </div>
        </div>
        {hasImage && (
          <div className="grid grid-cols-2 gap-2">
            <Sel label="Picture" value={o.tile_image_fit || 'cover'} onChange={v => onOpts({ tile_image_fit: v })}>
              <option value="cover">Fill the tile</option>
              <option value="contain">Whole picture</option>
            </Sel>
            <PxBox label="Darken" suffix="%" value={o.tile_image_dim ?? 30} min={0} max={90} onChange={v => onOpts({ tile_image_dim: v })} />
          </div>
        )}
        <Hint>The box colours still show where the picture is see-through or doesn&apos;t reach.</Hint>

        <p className="text-sm font-semibold pt-1">A small picture</p>
        <div data-testid="tile-icon">
          <p className="text-sm mb-1">On every order</p>
          <PicturePick url={o.tile_icon || ''} onChange={v => onOpts({ tile_icon: v || '' })} scope="screens" size="sm" contain label="tile picture" />
        </div>
        {types.length > 0 && (
          <div className="space-y-1.5" data-testid="tile-type-icons">
            <p className="text-sm">Or its own for an order type</p>
            <div className="grid grid-cols-2 gap-2">
              {types.filter(t => t.is_active !== false).map(t => (
                <div key={t.id} data-type={t.name}>
                  <p className="text-xs mb-1 truncate">{t.name}</p>
                  <PicturePick url={icons[t.name] || ''} onChange={v => setIcon(t.name, v)} scope="screens" size="sm" contain label={t.name + ' picture'} />
                </div>
              ))}
            </div>
          </div>
        )}
        {(o.tile_icon || Object.keys(icons).length > 0) && (
          <div className="grid grid-cols-2 gap-2">
            <Sel label="Where" value={o.tile_icon_pos || 'left'} onChange={v => onOpts({ tile_icon_pos: v })}>
              {TILE_ICON_POSITIONS.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
            </Sel>
            <PxBox label="Size" suffix="%" value={o.tile_icon_size ?? 60} min={10} max={200} onChange={v => onOpts({ tile_icon_size: v })} />
          </div>
        )}
        <Hint>Pictures with a see-through background look best. Sizes follow the number&apos;s size.</Hint>
      </div>
    </More>
  )
}

// Statuses from the kitchen flow's Setters on the tiles: on or off, and per
// status a different look than the Setter's (status_looks by name).
function StatusSection({ o, onOpts, statuses }) {
  const looks = o.status_looks && typeof o.status_looks === 'object' ? o.status_looks : {}
  const keyOf = name => Object.keys(looks).find(k => k.trim().toLowerCase() === name.trim().toLowerCase()) || name
  const setFor = (name, patch) => {
    const k = keyOf(name)
    const next = { ...looks, [k]: { ...(looks[k] || {}), ...patch } }
    for (const [f, v] of Object.entries(next[k])) if (v === '' || v == null || v === false) delete next[k][f]
    if (!Object.keys(next[k]).length) delete next[k]
    onOpts({ status_looks: next })
  }
  const on = o.show_status !== false
  return (
    <More id="statuses" title="Order statuses" says={on ? (statuses.length ? statuses.map(x => x.name).join(', ') : 'None from the kitchen flow yet') : 'Not shown'}>
      <div className="space-y-3" data-testid="status-section">
        <Check label="Show order statuses" checked={on} onChange={v => onOpts({ show_status: v })} />
        <Hint>They come from the Setters in the kitchen flow. Each order shows the last one it passed.{on && !statuses.length ? ' There are no Setters yet: add one on the Kitchen flow designer.' : ''}</Hint>
        {on && statuses.map(st => {
          const ov = looks[keyOf(st.name)] || {}
          return (
            <div key={st.name} className="rounded-xl border bg-background p-3 space-y-3" data-status={st.name}>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: ov.colour || st.colour }} />
                <span className="text-sm font-semibold flex-1 truncate">{st.name}</span>
                <Check label="Hide" checked={!!ov.hide} onChange={v => setFor(st.name, { hide: v })} />
              </div>
              {!ov.hide && <>
                <Sel label="Look" value={ov.look || ''} onChange={v => setFor(st.name, { look: v })}>
                  <option value="">As the Setter ({STATUS_LOOKS.find(x => x.key === st.look)?.label})</option>
                  {STATUS_LOOKS.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
                </Sel>
                <Sel label="Movement" value={ov.anim || ''} onChange={v => setFor(st.name, { anim: v })}>
                  <option value="">As the Setter ({STATUS_ANIMS.find(x => x.key === st.anim)?.label})</option>
                  {STATUS_ANIMS.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
                </Sel>
                <ColourField label="Colour" value={ov.colour || null} optional placeholder={'As the Setter (' + st.colour + ')'}
                  onChange={v => setFor(st.name, { colour: v })} />
                {['text', 'flag'].includes(ov.look || st.look) && (
                  <Field label="Words">
                    <input value={ov.text || ''} maxLength={40} placeholder={st.text} onChange={e => setFor(st.name, { text: e.target.value })} className={inputCls} />
                  </Field>
                )}
                {(ov.look || st.look) === 'light' && (
                  <Sel label="Lamp lit" value={String(ov.lamp || '')} onChange={v => setFor(st.name, { lamp: v ? Number(v) : '' })}>
                    <option value="">As the Setter</option>
                    <option value="1">Top</option><option value="2">Middle</option><option value="3">Bottom</option>
                  </Sel>
                )}
              </>}
            </div>
          )
        })}
        <Hint>They move on the screens, and here when you press Play.</Hint>
      </div>
    </More>
  )
}

// Store status block (28 Nov 2026): the venue's kit as the Tech board's
// honeycomb (shared/techHex.js through shared/screenLayout.js); the designer
// shows the kit of the venue picked (As at), else marked example kit; a
// screen shows its own venue's (GET /screen-api/tech). kit: whether the block
// may show the tills and other kit once saved (stampTechBlocks()); savedKit:
// whether its screens show them now (undefined: not saved yet); tech: the
// preview's kit (usePreviewTech()); view: what the canvas draws,
// techBlockShows() of the block as drawn, so the words follow the renderer.
function TechStatusPanel({ o, kit, savedKit, tech, view, venueName, onOpts }) {
  // Store tech view decides whether the block may show the tills and other
  // kit (the API stamps opts.kit as the board is saved); the signage screens always.
  const { canView: canSeeKit } = usePermission('pos_setup')
  const picked = Array.isArray(o.groups) ? o.groups : []
  const toggle = k => onOpts({ groups: picked.includes(k) ? picked.filter(x => x !== k) : [...picked, k] })
  // Its screens show the signage screens only until the board is saved.
  const toSave = kit && canSeeKit && savedKit === false
  const at = venueName || 'the venue picked'
  const shownText = tech?.pending ? 'Reading ' + at + '\'s kit, as Device status does.'
    : view?.example === 'kit' ? 'Your role can\'t see the tills and other kit (Store tech), so the designer draws example kit here, marked Example; the board\'s screens show their own venue\'s real kit.'
      : view?.example === 'none' ? (tech?.failed
        ? 'Couldn\'t read ' + at + '\'s kit just now, so the designer draws example kit, marked Example.'
        : 'No venue picked, so the designer draws example kit, marked Example: pick a venue in As at to see its kit.')
        : 'Shown here as at ' + at + (toSave ? ', as its screens will show it once this board is saved' : ', as its screens show it') +
          (view?.hidden ? ': the signage screens only' : '') + '. Pick another venue in As at.'
  return (
    <>
      <Group>
        <Note testid="tech-block-staff">It names the venue&apos;s kit, so keep it on staff screens, where guests don&apos;t see it.</Note>
        <Hint data-testid="tech-block-shown">{shownText}</Hint>
        {(!kit || !canSeeKit || toSave) && (
          <Note tone={toSave ? 'due' : 'info'} testid="tech-block-kit">
            {!kit
              ? 'It shows the signage screens only. The tills and other kit show once someone who can see Store tech saves this board.'
              : !canSeeKit
                ? 'Someone who can see Store tech placed it, so it shows all the kit, and keeps doing so when you save.'
                : 'Its screens show the signage screens only until this board is saved. You can see Store tech, so saving puts the tills and other kit on them.'}
          </Note>
        )}
        <Field group label="What it shows" hint={picked.length ? 'Only the kit picked.' : 'None picked, so all of it.'}>
          <div data-testid="tech-block-groups">
            <Picks label="What it shows" value={picked} onToggle={toggle} options={TECH_KINDS.map(k => ({ value: k.key, label: k.label, data: { 'data-k': k.key } }))} />
          </div>
        </Field>
        <div>
          <Check label="Names on the hexagons" checked={o.show_names !== false} onChange={v => onOpts({ show_names: v })} />
          <Check label="The venue's health first" checked={o.show_health !== false} onChange={v => onOpts({ show_health: v })} />
          <Check label="What needs attention, under it" checked={o.show_attention !== false} onChange={v => onOpts({ show_attention: v })} />
          <Check label="The key (kinds of kit and states)" checked={o.show_legend !== false} onChange={v => onOpts({ show_legend: v })} />
        </div>
      </Group>
      <More id="tech-look" title="Sizes and colours">
        <Field group label="Hexagons" hint="They always fit the part. Compact keeps them small when there is little kit.">
          <Seg value={TECH_TILE_SIZES.some(t => t.key === o.tiles) ? o.tiles : 'large'} options={TECH_TILE_SIZES.map(t => [t.key, t.label])} onChange={v => onOpts({ tiles: v })} />
        </Field>
        <PxBox label="Words under it" value={o.text_size ?? 26} min={8} max={200} onChange={v => onOpts({ text_size: v })} />
        <ColourField label="Group names" value={o.label_color || null} optional onChange={v => onOpts({ label_color: v })} />
      </More>
    </>
  )
}

const LIVE_PANELS = { qr: 1, opening_times: 1, venue_details: 1, review: 1, offer: 1 }
// The parts that fill themselves in from the venue (shared/signage.js).
function LivePanel({ block, data, venueName, onOpts }) {
  const o = block.opts || {}
  const at = venueName ? 'Shown here as at ' + venueName + '. Each screen shows its own venue\'s.' : 'An example, until you pick a venue in As at. Each screen shows its own venue\'s.'
  const [typed, setTyped] = useState(o.url || '')
  const asLink = t => typedLink(t, { mail: false, paths: false }) || ''
  // Undo, or Discard: the box follows what the part has.
  useEffect(() => { setTyped(t => (asLink(t) === (o.url || '') ? t : o.url || '')) }, [o.url])
  const styled = d => <More id="style" title="Letters and colours"><TextStyle o={o} onOpts={onOpts} dflt={d} /></More>
  if (block.type === 'qr') {
    const own = !o.to || o.to === 'address'
    const bad = own && typed.trim() && !qrAddress({ url: asLink(typed) })
    return (
      <>
        <Group>
          <Sel label="It leads to" value={o.to || 'address'} onChange={v => onOpts({ to: v })}>
            {QR_TARGETS.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
          </Sel>
          {own ? (
            <Field label="The address" error={bad ? 'That isn\'t a web address.' : null}>
              <input className={inputCls} inputMode="url" value={typed} maxLength={1000} placeholder="your-site.com/jobs" data-testid="qr-url"
                onChange={e => { setTyped(e.target.value); onOpts({ url: asLink(e.target.value) }) }} />
            </Field>
          ) : <Hint>{at}</Hint>}
          <Field label="Words under it">
            <input className={inputCls} value={o.label || ''} maxLength={WORD_LIMITS.qr.label} onChange={e => onOpts({ label: e.target.value })} placeholder="e.g. Scan to book a table" />
          </Field>
          <Hint>Try it with your phone from where guests stand. Make the code at least a tenth as wide as that is far.</Hint>
        </Group>
        <More id="qr-look" title="Colours">
          <ColourField label="The code" value={o.dark || '#000000'} onChange={v => onOpts({ dark: v })} />
          <ColourField label="Behind it" value={o.light || '#ffffff'} onChange={v => onOpts({ light: v })} />
          <Hint>Phones read a dark code on a light ground best.</Hint>
          <PxBox label="Size of the words" value={o.size ?? 32} min={6} max={400} onChange={v => onOpts({ size: v })} />
          <ColourField label="The words" value={o.color || null} optional onChange={v => onOpts({ color: v })} />
        </More>
      </>
    )
  }
  if (block.type === 'opening_times') {
    return (
      <>
        <Group>
          <Hint>{at}</Hint>
          <Seg label="What it shows" value={o.show === 'today' ? 'today' : 'week'} options={[['week', 'The week'], ['today', 'Today only']]} onChange={v => onOpts({ show: v })} />
          <Check label="Open until, or opens at" checked={o.now !== false} onChange={v => onOpts({ now: v })} />
          <Hint>From the website&apos;s opening times or the booking hours, with closed days and special hours.</Hint>
        </Group>
        {styled({ font: 'body', size: 36, weight: 500 })}
      </>
    )
  }
  if (block.type === 'venue_details') {
    return (
      <>
        <Group>
          <Hint>{at}</Hint>
          <div>
            {[['name', 'Name'], ['address', 'Address'], ['phone', 'Phone'], ['website', 'Website']].map(([k, l]) => <Check key={k} label={l} checked={o[k] !== false} onChange={v => onOpts({ [k]: v })} />)}
          </div>
        </Group>
        {styled({ font: 'body', size: 36, weight: 400 })}
      </>
    )
  }
  if (block.type === 'review') {
    return (
      <>
        <Group>
          <Hint>{at} Only reviews you approved on Reviews.</Hint>
          <Sel label="At least" value={String(o.min_rating || 4)} onChange={v => onOpts({ min_rating: Number(v) })}>
            {[5, 4, 3].map(n => <option key={n} value={n}>{n} stars</option>)}
          </Sel>
          <PxBox label="Each stays for" suffix="seconds" value={o.secs ?? 20} min={5} max={3600} onChange={v => onOpts({ secs: v })} />
          <div>
            <Check label="Stars" checked={o.stars !== false} onChange={v => onOpts({ stars: v })} />
            <Check label="Who wrote it" checked={o.who !== false} onChange={v => onOpts({ who: v })} />
          </div>
          <Hint>A long review is written smaller, so all of it fits.</Hint>
        </Group>
        {styled({ font: 'heading', size: 48, weight: 500 })}
      </>
    )
  }
  const offers = data?.offers || []
  return (
    <>
      <Group>
        <Hint>{at}</Hint>
        <Sel label="Offer" value={o.offer_id || ''} onChange={v => onOpts({ offer_id: v || null })}>
          <option value="">Whichever is on at the till</option>
          {o.offer_id && !offers.some(p => p.id === o.offer_id) && <option value={o.offer_id}>One that has gone</option>}
          {offers.map(p => <option key={p.id} value={p.id}>{p.name}{p.online_only ? ' (online orders only)' : ''}</option>)}
        </Sel>
        <div>
          <Check label="What it is" checked={o.text !== false} onChange={v => onOpts({ text: v })} />
          <Check label="When, and from how much" checked={o.terms !== false} onChange={v => onOpts({ terms: v })} />
        </div>
        <Hint>From Promotions, for the till or for online orders. It shows only while the offer is on. One with a code is never shown.</Hint>
      </Group>
      {styled({ font: 'heading', size: 88, weight: 700 })}
    </>
  )
}

const Sel = ({ label, value, onChange, children }) => (
  <Field label={label}><Pick className="w-full" label={label} value={value ?? ''} onChange={onChange}>{children}</Pick></Field>
)

const FONT_ROLE_LABEL = [['body', 'Body'], ['heading', 'Heading'], ['script', 'Script']]

function FontChoice({ value, onChange }) {
  const role = ['body', 'heading', 'script'].includes(value) ? value : null
  return (
    <div className="space-y-2">
      <Row label="Font"><Seg value={role} options={FONT_ROLE_LABEL} onChange={onChange} /></Row>
      <FontPicker fonts={SCREEN_FONT_OPTIONS} value={role ? '' : value || ''} placeholder="Or another font" onChange={onChange} />
    </div>
  )
}

function TextStyle({ o, onOpts, dflt }) {
  return (
    <>
      <FontChoice value={o.font || dflt.font} onChange={v => onOpts({ font: v })} />
      <div className="grid grid-cols-2 gap-2">
        <PxBox label="Size" value={o.size ?? dflt.size} min={6} max={1200} onChange={v => onOpts({ size: v })} />
        <Sel label="Weight" value={String(o.weight ?? dflt.weight)} onChange={v => onOpts({ weight: Number(v) })}>
          {[300, 400, 500, 600, 700, 800, 900].map(w => <option key={w} value={w}>{w}</option>)}
        </Sel>
      </div>
      <ColourField label="Colour" value={o.color || null} optional onChange={v => onOpts({ color: v })} />
      <Seg label="Line up" value={o.align || 'left'} options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} onChange={v => onOpts({ align: v })} />
      <Seg label="Up and down" value={o.valign || 'top'} options={[['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']]} onChange={v => onOpts({ valign: v })} />
      <div className="flex flex-wrap gap-x-5">
        <Check label="Italic" checked={o.italic} onChange={v => onOpts({ italic: v })} />
        <Check label="Capitals" checked={o.upper} onChange={v => onOpts({ upper: v })} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <PxBox label="Letter spacing" suffix="%" value={o.spacing ?? 0} min={-20} max={100} onChange={v => onOpts({ spacing: v })} />
        <PxBox label="Line height" suffix="%" value={Math.round((o.line_height ?? 1.2) * 100)} min={60} max={300} onChange={v => onOpts({ line_height: v / 100 })} />
      </div>
    </>
  )
}

function MenuPick({ data, o, onOpts }) {
  const menus = data?.menus || []
  const unpublished = data?.unpublished || []
  return (
    <Sel label="Menu" value={o.menu_id || ''} onChange={v => onOpts({ menu_id: v || null, section_id: null, item_id: null, item_ids: [] })}>
      <option value="">Pick a menu</option>
      {menus.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      {unpublished.map(m => <option key={m.id} value={m.id}>{m.name} (not live yet)</option>)}
    </Sel>
  )
}

function DishPick({ menu, value, onChange, label = 'Dish', exclude }) {
  return (
    <Sel label={label} value={value || ''} onChange={v => onChange(v || null)}>
      <option value="">Pick a dish</option>
      {(menu?.sections || []).map(s => (
        <optgroup key={s.id} label={s.title}>
          {s.items.filter(it => !exclude || !exclude.has(it.id)).map(it => <option key={it.id} value={it.id}>{it.name}</option>)}
        </optgroup>
      ))}
    </Sel>
  )
}

// The picture / video part of a block's panel: a file dropped on it goes
// into Media and onto the block.
function PanelDrop({ kind, disabled, onUploaded, children }) {
  const api = useApi()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function onFiles(files) {
    setBusy(true); setError(null)
    try {
      const [item, size] = await Promise.all([uploadMedia(api, files[0], 'screens'), mediaSize(files[0])])
      onUploaded(item, size)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <FileDropArea kinds={[kind]} disabled={disabled || busy} onFiles={onFiles} onRefused={setError}
      label={kind === 'video' ? 'Drop to use this video' : 'Drop to use this picture'} className="space-y-2.5">
      {children}
      <Hint>{busy ? 'Adding it' : `Or drop ${kind === 'video' ? 'a video' : 'a picture'} from your computer here, or onto the board.`}</Hint>
      {error && <p className="text-xs text-red-700" role="alert">{error}</p>}
    </FileDropArea>
  )
}

// "Write this with Pepper" under a word block's words: the ask for this block
// alone, with Stop waiting in its own row (outside the locked part).
function BlockPepper({ block, pepper }) {
  const [open, setOpen] = useState(false)
  const writing = pepper.writing === block.id
  const again = pepper.wrote.includes(block.id)
  // Two column titles: the tick lets Pepper fill an empty one (one box asked for is filled anyway).
  const two = block.type === 'order_status' && orderShow(block.opts || {}) === 'both'
  return (
    <div className="px-4 py-2 space-y-2" data-testid="board-block-pepper-box">
      {!open && !writing ? (
        <Btn onClick={() => setOpen(true)} disabled={pepper.busy} data-testid="board-block-pepper"><Sparkles className="w-4 h-4" /> {again ? 'Write it again with ' + ASSISTANT_NAME : 'Write this with ' + ASSISTANT_NAME}</Btn>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <p className="flex-1 text-sm">{ASSISTANT_NAME} writes only this part. Nothing is kept until you save.</p>
            {!writing && <IconBtn icon={X} label="Close" onClick={() => setOpen(false)} data-testid="board-block-pepper-close" />}
          </div>
          <AskRow testId="board-block-pepper-row" fillTick={two} writing={writing} busy={pepper.busy} onStop={pepper.stop}
            placeholder="For example: shorter; mention our lunch deal"
            onWrite={(brief, { fillEmpty }) => pepper.ask(block.id, brief, fillEmpty).then(ok => { if (ok) setOpen(false) })} />
        </>
      )}
    </div>
  )
}

function BlockPanel({ block, board, data, locked, pepper = null, kit = false, savedKit, tech = null, view = null, venueName = '', onUpdate, onOpts, onVideoLength, onDuplicate, onRemove, onRestack, onClose }) {
  const o = block.opts || {}
  const [mediaOpen, setMediaOpen] = useState(false)
  const [videoOpen, setVideoOpen] = useState(false)
  const menu = (data?.menus || []).find(m => m.id === o.menu_id)
  const itemsById = Object.fromEntries((menu?.sections || []).flatMap(s => s.items).map(i => [i.id, i]))
  const W = board.width, H = board.height
  const dishRows = useMemo(() => (o.item_ids || []).map(iid => ({ id: iid })), [o.item_ids])

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2 px-4 pt-1">
        <h2 className="flex-1 text-lg font-extrabold">{BLOCK_LABELS[block.type]}</h2>
        <Btn onClick={onClose}>Done</Btn>
      </div>
      <fieldset disabled={locked} className="min-w-0 m-0 p-0 border-0">
        {(block.type === 'heading' || block.type === 'text') && (
          <Group>
            <textarea value={o.text || ''} onChange={e => onOpts({ text: e.target.value })} rows={block.type === 'text' ? 5 : 2}
              maxLength={WORD_LIMITS[block.type].text}
              className={cn(inputCls, 'h-auto py-2')} aria-label="Text" />
            <TextStyle o={o} onOpts={onOpts} dflt={block.type === 'heading' ? { font: 'heading', size: 96, weight: 700 } : { font: 'body', size: 36, weight: 400 }} />
          </Group>
        )}

        {block.type === 'menu' && (
          <Group title="Dishes">
            <Seg value={o.source === 'dishes' ? 'dishes' : 'section'} options={[['section', 'A section'], ['dishes', 'Pick dishes']]}
              onChange={v => onOpts({ source: v })} />
            <MenuPick data={data} o={o} onOpts={onOpts} />
            {menu && o.source !== 'dishes' && (
              <Sel label="Section" value={o.section_id || ''} onChange={v => onOpts({ section_id: v || null })}>
                <option value="">Pick a section</option>
                {menu.sections.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
              </Sel>
            )}
            {menu && o.source === 'dishes' && (
              <div className="space-y-1.5">
                {(o.item_ids || []).length > 0 && (
                  <SortableRows items={dishRows} locked={locked} onReorder={ids => onOpts({ item_ids: ids })}
                    renderItem={({ id: iid }) => (
                      <div className="flex items-center gap-1 text-sm">
                        <span className="flex-1 min-w-0 truncate">{itemsById[iid]?.name || 'Not in this menu'}</span>
                        <IconBtn icon={X} label={'Take ' + (itemsById[iid]?.name || 'it') + ' out'} onClick={() => onOpts({ item_ids: (o.item_ids || []).filter(x => x !== iid) })} />
                      </div>
                    )} />
                )}
                <DishPick menu={menu} value="" label="Add a dish" exclude={new Set(o.item_ids || [])}
                  onChange={v => v && onOpts({ item_ids: [...(o.item_ids || []), v] })} />
              </div>
            )}
            <Check label="Show the title" checked={o.show_title !== false} onChange={v => onOpts({ show_title: v })} />
            {o.show_title !== false && (
              <input value={o.title || ''} onChange={e => onOpts({ title: e.target.value })} placeholder={o.source === 'dishes' ? 'Title' : 'The section\'s name'}
                maxLength={WORD_LIMITS.menu.title}
                className={inputCls} aria-label="Title" />
            )}
          </Group>
        )}

        {block.type === 'ticker' && (
          <Group>
            <textarea value={o.text || ''} onChange={e => onOpts({ text: e.target.value })} rows={2}
              maxLength={WORD_LIMITS.ticker.text}
              className={cn(inputCls, 'h-auto py-2')} aria-label="Text" />
            <div className="grid grid-cols-2 gap-2">
              <PxBox label="Speed" suffix="px/s" value={o.speed ?? 120} min={10} max={2000} onChange={v => onOpts({ speed: v })} />
              <PxBox label="Space between" value={o.gap ?? 160} min={0} max={4000} onChange={v => onOpts({ gap: v })} />
            </div>
            <Seg value={o.direction === 'right' ? 'right' : 'left'} options={[['left', 'Moves left'], ['right', 'Moves right']]} onChange={v => onOpts({ direction: v })} />
            <ColourField label="Background" value={o.bg || null} optional clear placeholder="None" onChange={v => onOpts({ bg: v })} />
            {o.bg && o.bg !== 'transparent' && <PxBox label="How solid it is" suffix="%" value={o.bg_alpha ?? 100} min={0} max={100} onChange={v => onOpts({ bg_alpha: v })} />}
            <Hint>It moves on the screens and when you press Play. Across a wall it runs from one screen onto the next.</Hint>
          </Group>
        )}

        {block.type === 'order_status' && (
          <Group>
            <Hint>Order numbers from the kitchen screens. These are examples: a screen shows its own venue&apos;s orders.</Hint>
            <Sel label="From" value={o.board || ''} onChange={v => onOpts({ board: v })}>
              <option value="">Every counter and online order</option>
              {[...new Set([...(data?.order_boards || []), ...(o.board ? [o.board] : [])])].map(n => (
                <option key={n} value={n}>The order ready board {n}</option>
              ))}
            </Sel>
            <Hint>
              {o.board
                ? <>Orders on their way to the board named {o.board} in the kitchen flow, ready once every dish has reached it. A venue with no board of that name shows none.</>
                : <>Ready once the kitchen has finished the whole order. To show only the orders that come to one place, add an order ready board on the Kitchen flow designer.</>}
            </Hint>
            <Field group label="Show" hint={orderShow(o) === 'both' ? 'Orders being prepared and orders ready to collect, in two columns.'
              : orderShow(o) === 'preparing' ? 'Only orders being prepared. An order leaves the board when it is ready.'
                : 'Only orders ready to collect. An order comes onto the board when it is ready.'}>
              <Segmented value={orderShow(o)} onChange={v => onOpts({ show: v })} label="Show" testid="order-show" options={ORDER_SHOWS.map(x => ({ value: x.key, label: x.label }))} />
            </Field>
            {orderShow(o) !== 'ready' && (
              <Field label="Title over orders being prepared">
                <input value={o.preparing_title ?? 'Preparing'} maxLength={40} onChange={e => onOpts({ preparing_title: e.target.value })} className={inputCls} />
              </Field>
            )}
            {orderShow(o) !== 'preparing' && (
              <Field label="Title over orders that are ready">
                <input value={o.ready_title ?? 'Ready'} maxLength={40} onChange={e => onOpts({ ready_title: e.target.value })} className={inputCls} />
              </Field>
            )}
            {orderShow(o) === 'both' && (
              <>
                <Sel label="Layout" value={o.layout === 'stacked' ? 'stacked' : 'side'} onChange={v => onOpts({ layout: v })}>
                  <option value="side">Side by side</option>
                  <option value="stacked">One above the other</option>
                </Sel>
                <Check label={o.layout === 'stacked' ? 'Ready at the top' : 'Ready on the left'} checked={!!o.ready_first} onChange={v => onOpts({ ready_first: v })} />
              </>
            )}
            <div className="grid grid-cols-2 gap-2">
              <PxBox label="Numbers per row" suffix="" value={o.columns ?? 1} min={1} max={6} onChange={v => onOpts({ columns: v })} />
              <PxBox label="Most shown" suffix="" value={o.max ?? 12} min={1} max={60} onChange={v => onOpts({ max: v })} />
            </div>
            {orderShow(o) !== 'preparing' && (
              <>
                <PxBox label="Ready numbers stay for" suffix="min" value={o.clear_mins ?? 10} min={0} max={120} onChange={v => onOpts({ clear_mins: v })} />
                <Hint>Or until the pass marks the order collected. With 0 they stay until then.</Hint>
              </>
            )}
          </Group>
        )}
      </fieldset>

      {pepper && pepperWrites(block) && <BlockPepper block={block} pepper={pepper} />}

      <fieldset disabled={locked} className="min-w-0 m-0 p-0 border-0">
        {block.type === 'menu' && (
          <>
            <Group title="On each dish">
              <div>
                <Check label="Descriptions" checked={o.show_desc !== false} onChange={v => onOpts({ show_desc: v })} />
                <Check label="Calories" checked={!!o.show_cal} onChange={v => onOpts({ show_cal: v })} />
                <Check label="Allergen and diet tags" checked={o.show_tags !== false} onChange={v => onOpts({ show_tags: v })} />
                <Check label="Options with their prices" checked={o.show_options !== false} onChange={v => onOpts({ show_options: v })} />
                <Check label="Dotted line to the price" checked={!!o.leaders} onChange={v => onOpts({ leaders: v })} />
              </div>
              <Row label="Combos">
                <Seg value={o.combo_view === 'steps' ? 'steps' : 'menu'} options={[['menu', 'Like the menu'], ['steps', 'How to order (steps)']]} onChange={v => onOpts({ combo_view: v })} />
              </Row>
              <Row label="Columns">
                <Seg value={Number(o.columns) || 1} options={[[1, '1'], [2, '2'], [3, '3'], [4, '4']]} onChange={v => onOpts({ columns: v })} />
              </Row>
              <Row label="Sold out dishes">
                <Seg value={o.sold_out === 'hide' ? 'hide' : 'mark'} options={[['mark', 'Cross out'], ['hide', 'Leave out']]} onChange={v => onOpts({ sold_out: v })} />
              </Row>
            </Group>
            <More id="look" title="Sizes and colours">
              <div className="grid grid-cols-2 gap-2">
                <PxBox label="Title" value={o.title_size ?? 56} min={6} max={600} onChange={v => onOpts({ title_size: v })} />
                <PxBox label="Dish name" value={o.name_size ?? 36} min={6} max={400} onChange={v => onOpts({ name_size: v })} />
                <PxBox label="Price" value={o.price_size ?? 36} min={6} max={400} onChange={v => onOpts({ price_size: v })} />
                <PxBox label="Description" value={o.desc_size ?? 22} min={6} max={300} onChange={v => onOpts({ desc_size: v })} />
                <PxBox label="Space between" value={o.gap ?? 18} min={0} max={400} onChange={v => onOpts({ gap: v })} />
              </div>
              <ColourField label="Title" value={o.title_color || null} optional onChange={v => onOpts({ title_color: v })} />
              <ColourField label="Dish names" value={o.name_color || null} optional onChange={v => onOpts({ name_color: v })} />
              <ColourField label="Prices" value={o.price_color || null} optional onChange={v => onOpts({ price_color: v })} />
              <ColourField label="Descriptions" value={o.desc_color || null} optional onChange={v => onOpts({ desc_color: v })} />
            </More>
          </>
        )}

        {block.type === 'dish' && (
          <>
            <Group>
              <MenuPick data={data} o={o} onOpts={onOpts} />
              {menu && <DishPick menu={menu} value={o.item_id} onChange={v => onOpts({ item_id: v })} />}
              <Seg value={o.layout === 'side' ? 'side' : 'stack'} options={[['stack', 'Photo on top'], ['side', 'Photo beside']]} onChange={v => onOpts({ layout: v })} />
              <Check label="Photo (from the dish)" checked={o.show_image !== false} onChange={v => onOpts({ show_image: v })} />
              {o.show_image !== false && (
                <div className="grid grid-cols-2 gap-2">
                  <PxBox label="Photo share" suffix="%" value={o.image_share ?? 60} min={10} max={90} onChange={v => onOpts({ image_share: v })} />
                  <Sel label="Photo fit" value={o.image_fit || 'cover'} onChange={v => onOpts({ image_fit: v })}>
                    <option value="cover">Fill</option><option value="contain">Whole photo</option>
                  </Sel>
                </div>
              )}
              <div>
                <Check label="Description" checked={o.show_desc !== false} onChange={v => onOpts({ show_desc: v })} />
                <Check label="Allergen and diet tags" checked={o.show_tags !== false} onChange={v => onOpts({ show_tags: v })} />
                <Check label="Price" checked={o.show_price !== false} onChange={v => onOpts({ show_price: v })} />
              </div>
              {menu && (menu.sections || []).some(sec => (sec.items || []).some(i => i.id === o.item_id && i.kind === 'combo')) && (
                <Row label="This combo">
                  <Seg value={o.combo_view === 'steps' ? 'steps' : 'menu'} options={[['menu', 'Like the menu'], ['steps', 'How to order (steps)']]} onChange={v => onOpts({ combo_view: v })} />
                </Row>
              )}
              <Row label="When sold out">
                <Seg value={o.sold_out === 'hide' ? 'hide' : 'mark'} options={[['mark', 'Say sold out'], ['hide', 'Hide it']]} onChange={v => onOpts({ sold_out: v })} />
              </Row>
            </Group>
            <More id="look" title="Sizes and colours">
              <div className="grid grid-cols-3 gap-2">
                <PxBox label="Name" value={o.name_size ?? 56} min={6} max={600} onChange={v => onOpts({ name_size: v })} />
                <PxBox label="Price" value={o.price_size ?? 64} min={6} max={600} onChange={v => onOpts({ price_size: v })} />
                <PxBox label="Text" value={o.desc_size ?? 26} min={6} max={300} onChange={v => onOpts({ desc_size: v })} />
              </div>
              <ColourField label="Name" value={o.name_color || null} optional onChange={v => onOpts({ name_color: v })} />
              <ColourField label="Price" value={o.price_color || null} optional onChange={v => onOpts({ price_color: v })} />
              <ColourField label="Description" value={o.desc_color || null} optional onChange={v => onOpts({ desc_color: v })} />
            </More>
          </>
        )}

        {block.type === 'price' && (
          <>
            <Group>
              <MenuPick data={data} o={o} onOpts={onOpts} />
              {menu && <DishPick menu={menu} value={o.item_id} onChange={v => onOpts({ item_id: v, option: '' })} />}
              {menu && itemsById[o.item_id] && dishOptionLabels(itemsById[o.item_id], menu).length > 0 && (
                <Sel label="Option" value={o.option || ''} onChange={v => onOpts({ option: v })}>
                  <option value="">The lowest price</option>
                  {dishOptionLabels(itemsById[o.item_id], menu).map(l => <option key={l} value={l}>{l}</option>)}
                </Sel>
              )}
              {!o.option && (
                <Field label="The word before a lowest price">
                  <input value={o.from_text ?? 'from'} onChange={e => onOpts({ from_text: e.target.value })} maxLength={20} className={inputCls} />
                </Field>
              )}
              <Check label="Show the dish name above" checked={!!o.show_name} onChange={v => onOpts({ show_name: v })} />
              <Row label="When sold out">
                <Seg value={o.sold_out === 'hide' ? 'hide' : 'mark'} options={[['mark', 'Say sold out'], ['hide', 'Hide it']]} onChange={v => onOpts({ sold_out: v })} />
              </Row>
            </Group>
            <More id="style" title="Letters and colours">
              <TextStyle o={o} onOpts={onOpts} dflt={{ font: 'heading', size: 80, weight: 700 }} />
            </More>
          </>
        )}

        {block.type === 'image' && (
          <Group>
            <PanelDrop kind="image" disabled={locked} onUploaded={item => onOpts({ url: item.url })}>
              {o.url && <img src={o.url} alt="" draggable={false} className="w-full max-h-40 object-contain rounded-md border bg-muted" />}
              <Btn onClick={() => setMediaOpen(true)} className="w-full"><ImageIcon className="w-4 h-4" /> {o.url ? 'Change the picture' : 'Pick a picture'}</Btn>
            </PanelDrop>
            <Sel label="Fit" value={o.fit || 'cover'} onChange={v => onOpts({ fit: v })}>
              <option value="cover">Fill it, losing the edges</option>
              <option value="contain">The whole picture</option>
              <option value="fill">Stretch it</option>
            </Sel>
            <PxBox label="Rounded corners" value={o.radius ?? 0} min={0} max={2000} onChange={v => onOpts({ radius: v })} />
          </Group>
        )}

        {block.type === 'video' && (
          <Group>
            <PanelDrop kind="video" disabled={locked} onUploaded={(item, size) => onOpts({ url: item.url, duration: size.duration ?? null })}>
              {o.url && <video src={o.url} muted playsInline controls preload="metadata" className="w-full max-h-40 rounded-md border bg-black" />}
              <Btn onClick={() => setVideoOpen(true)} className="w-full"><Film className="w-4 h-4" /> {o.url ? 'Change the video' : 'Pick a video'}</Btn>
            </PanelDrop>
            {o.duration > 0 && <Hint>{o.duration} seconds long.</Hint>}
            <Sel label="Fit" value={o.fit || 'cover'} onChange={v => onOpts({ fit: v })}>
              <option value="cover">Fill it, losing the edges</option>
              <option value="contain">The whole video</option>
              <option value="fill">Stretch it</option>
            </Sel>
            <PxBox label="Rounded corners" value={o.radius ?? 0} min={0} max={2000} onChange={v => onOpts({ radius: v })} />
            <div>
              <Check label="Play again from the start when it ends" checked={o.loop !== false} onChange={v => onOpts({ loop: v })} />
              <Check label="With sound (where the screen allows it)" checked={!!o.sound} onChange={v => onOpts({ sound: v })} />
            </div>
            <Hint>MP4 (H.264) plays on every screen. Once loaded it plays without the internet. On a wall every screen plays the same moment.</Hint>
          </Group>
        )}

        {block.type === 'ticker' && (
          <>
            <More id="style" title="Letters and colours">
              <TextStyle o={o} onOpts={onOpts} dflt={{ font: 'heading', size: 48, weight: 600 }} />
            </More>
          </>
        )}

        {block.type === 'box' && (
          <Group>
            <ColourField label="Colour" value={o.color || '#000000'} clear onChange={v => onOpts({ color: v })} />
            {o.color !== 'transparent' && <PxBox label="How solid it is" suffix="%" value={o.alpha ?? 100} min={0} max={100} onChange={v => onOpts({ alpha: v })} />}
            <PxBox label="Rounded corners" value={o.radius ?? 0} min={0} max={4000} onChange={v => onOpts({ radius: v })} />
            <div className="grid grid-cols-2 gap-2">
              <PxBox label="Border" value={o.border_width ?? 0} min={0} max={200} onChange={v => onOpts({ border_width: v })} />
            </div>
            {Number(o.border_width) > 0 && <ColourField label="Border colour" value={o.border_color || '#ffffff'} onChange={v => onOpts({ border_color: v })} />}
            <Hint>For a line, make it a few pixels high or wide.</Hint>
          </Group>
        )}

        {block.type === 'clock' && (
          <Group>
            <Seg value={o.format === '12' ? '12' : '24'} options={[['24', '14:30'], ['12', '2:30 pm']]} onChange={v => onOpts({ format: v })} />
            <Check label="Show the date" checked={!!o.show_date} onChange={v => onOpts({ show_date: v })} />
            <TextStyle o={o} onOpts={onOpts} dflt={{ font: 'body', size: 48, weight: 600 }} />
            <Hint>The venue's time, on each screen.</Hint>
          </Group>
        )}

        {LIVE_PANELS[block.type] && <LivePanel block={block} data={data} venueName={venueName} onOpts={onOpts} />}

        {block.type === 'allergen_key' && (
          <Group>
            <Hint>What the tags on this board&apos;s dishes mean, as set on Allergen and diet tags.</Hint>
            <Check label="Show the notice's words too" checked={!!o.show_notice} onChange={v => onOpts({ show_notice: v })} />
            <PxBox label="Size" value={o.size ?? 22} min={6} max={200} onChange={v => onOpts({ size: v })} />
            <ColourField label="Colour" value={o.color || null} optional onChange={v => onOpts({ color: v })} />
          </Group>
        )}

        {block.type === 'tech_status' && <TechStatusPanel o={o} kit={kit} savedKit={savedKit} tech={tech} view={view} venueName={venueName} onOpts={onOpts} />}

        {block.type === 'order_status' && (
          <>
            <OrderFilterSection o={o} onOpts={onOpts} types={data?.order_types || []} streams={data?.order_streams || []} />
            <TileSection o={o} onOpts={onOpts} />
            <TileLook o={o} onOpts={onOpts} />
            <StatusSection o={o} onOpts={onOpts} statuses={data?.order_statuses || []} />
            <More id="style" title="Letters and colours">
              <div className="grid grid-cols-2 gap-2">
                <PxBox label="Title size" value={o.title_size ?? 56} min={6} max={400} onChange={v => onOpts({ title_size: v })} />
                <PxBox label="Number size" value={o.number_size ?? 72} min={6} max={600} onChange={v => onOpts({ number_size: v })} />
              </div>
              <ColourField label="Titles" value={o.title_color || null} optional onChange={v => onOpts({ title_color: v })} />
              <ColourField label="Ready box" value={o.ready_bg || '#2e8b57'} clear onChange={v => onOpts({ ready_bg: v })} />
              <ColourField label="Ready number" value={o.ready_color || '#ffffff'} onChange={v => onOpts({ ready_color: v })} />
              <ColourField label="Preparing number" value={o.preparing_color || null} optional onChange={v => onOpts({ preparing_color: v })} />
              <ColourField label="Preparing box" value={o.preparing_bg || null} optional clear onChange={v => onOpts({ preparing_bg: v })} />
            </More>
            <More id="change" title="When a number changes">
              <Sel label="Animation" value={o.change_anim || 'none'} onChange={v => onOpts({ change_anim: v })}>
                {ORDER_CHANGE_ANIMS.map(a => <option key={a.key} value={a.key}>{a.label}</option>)}
              </Sel>
              {o.change_anim && o.change_anim !== 'none' && (
                <PxBox label="Taking" suffix="ms" value={o.change_ms ?? 900} min={200} max={3000} onChange={v => onOpts({ change_ms: v })} />
              )}
              <Hint>It plays when an order comes in, is ready or is collected. Press Play to see it here.</Hint>
            </More>
          </>
        )}

        <More id="move" title="Movement">
          <Sel label="Comes on" value={o.anim_in || 'none'} onChange={v => onOpts({ anim_in: v })}>
            {ANIM_IN.map(a => <option key={a.key} value={a.key}>{a.label}</option>)}
          </Sel>
          {o.anim_in && o.anim_in !== 'none' && (
            <div className="grid grid-cols-2 gap-2">
              <PxBox label="Taking" suffix="ms" value={o.anim_in_ms ?? 800} min={100} max={10000} onChange={v => onOpts({ anim_in_ms: v })} />
              <PxBox label="After" suffix="ms" value={o.anim_in_delay ?? 0} min={0} max={60000} onChange={v => onOpts({ anim_in_delay: v })} />
            </div>
          )}
          <Sel label="While on" value={o.anim_loop || 'none'} onChange={v => onOpts({ anim_loop: v, anim_loop_ms: undefined })}>
            {ANIM_LOOP.map(a => <option key={a.key} value={a.key}>{a.label}</option>)}
          </Sel>
          {o.anim_loop && o.anim_loop !== 'none' && (
            <PxBox label="Each round takes" suffix="ms" value={o.anim_loop_ms ?? (ANIM_LOOP.find(a => a.key === o.anim_loop)?.ms || 3000)}
              min={300} max={120000} onChange={v => onOpts({ anim_loop_ms: v })} />
          )}
          <Hint>It comes on each time the board does. Give parts a different After to bring them on in turn. Press Play to see it.</Hint>
        </More>

        <More id="place" title="Place and size">
          <div className="grid grid-cols-2 gap-2">
            <PxBox label="Left" value={block.x} min={-W} max={W} onChange={v => onUpdate({ x: v })} />
            <PxBox label="Top" value={block.y} min={-H} max={H} onChange={v => onUpdate({ y: v })} />
            <PxBox label="Width" value={block.w} min={4} max={W} onChange={v => onUpdate({ w: v })} />
            <PxBox label="Height" value={block.h} min={4} max={H} onChange={v => onUpdate({ h: v })} />
            <PxBox label="See-through" suffix="%" value={100 - (o.opacity ?? 100)} min={0} max={100} onChange={v => onOpts({ opacity: 100 - v })} />
            <PxBox label="Turn" suffix="°" value={o.rotate ?? 0} min={-180} max={180} onChange={v => onOpts({ rotate: v })} />
          </div>
          <Row label="Over or under other parts">
            <div className="grid grid-cols-2 gap-2">
              <Btn onClick={() => onRestack('front')}>To the front</Btn>
              <Btn onClick={() => onRestack('back')}>To the back</Btn>
              <Btn onClick={() => onRestack('up')}>One forward</Btn>
              <Btn onClick={() => onRestack('down')}>One back</Btn>
            </div>
          </Row>
        </More>
        <div className="px-4 py-3 flex flex-wrap items-center gap-2">
          <Btn onClick={onDuplicate}><Copy className="w-4 h-4" /> Copy it</Btn>
          <ConfirmDelete text="Take it off the board" label="Take it off the board" confirmLabel="Yes, take it off" onConfirm={onRemove} disabled={locked} />
        </div>
        <MediaLibraryModal open={mediaOpen} mode="picker" onClose={() => setMediaOpen(false)}
          onPick={url => { onOpts({ url }); setMediaOpen(false) }} />
        <MediaLibraryModal open={videoOpen} mode="picker" kind="video" scope="screens" onClose={() => setVideoOpen(false)}
          onPick={url => {
            onOpts({ url, duration: null })
            setVideoOpen(false)
            readVideoSeconds(url).then(d => { if (d) onVideoLength(url, d) })
          }} />
      </fieldset>
    </div>
  )
}

function BoardPanel({ board, name, setName, canManage, locked = false, onPatch }) {
  const [mediaOpen, setMediaOpen] = useState(false)
  const preset = BOARD_SIZES.find(s => s.width === board.width && s.height === board.height)?.key || 'custom'
  return (
    <div>
      <fieldset disabled={!canManage || locked} className="min-w-0 m-0 p-0 border-0">
        <Group title="Board">
          <Field label="Name"><input value={name} onChange={e => setName(e.target.value)} maxLength={120} className={inputCls} data-testid="board-name" /></Field>
          <Sel label="Size" value={preset} onChange={v => { const p = BOARD_SIZES.find(s => s.key === v); if (p) onPatch({ width: p.width, height: p.height }) }}>
            {BOARD_SIZES.map(s => <option key={s.key} value={s.key}>{s.label} ({s.width} x {s.height})</option>)}
            <option value="custom">Another size</option>
          </Sel>
          <div className="grid grid-cols-2 gap-2">
            <PxBox label="Width" value={board.width} min={240} max={8192} onChange={v => onPatch({ width: v })} />
            <PxBox label="Height" value={board.height} min={240} max={8192} onChange={v => onPatch({ height: v })} />
          </div>
          <Hint>Parts keep their place in pixels when the size changes.</Hint>
        </Group>
        <Group title="Background">
          <ColourField label="Colour" value={board.background} clear onChange={v => onPatch({ background: v })} />
          {board.background_image && <img src={board.background_image} alt="" className="w-full max-h-32 object-cover rounded-md border" />}
          <div className="flex gap-2">
            <Btn onClick={() => setMediaOpen(true)}><ImageIcon className="w-4 h-4" /> {board.background_image ? 'Change the picture' : 'Put a picture behind'}</Btn>
            {board.background_image && <Btn kind="quiet" onClick={() => onPatch({ background_image: '' })}>Take it off</Btn>}
          </div>
          {board.background_image && (
            <Seg value={board.background_fit} options={[['cover', 'Fill'], ['contain', 'Whole'], ['fill', 'Stretch']]} onChange={v => onPatch({ background_fit: v })} />
          )}
        </Group>
        {canManage && (
          <Group title="Start from your brand">
            <ThemeMakerButton target="board" current={board} onApply={kit => onPatch(boardFromKit(kit, {}))} />
            <Hint>Background, colours and fonts from your logo or a photo and a few words.</Hint>
          </Group>
        )}
        <Group title="Colours">
          <ColourField label="Text" value={board.text_color} onChange={v => onPatch({ text_color: v })} />
          <ColourField label="Section titles and prices" value={board.accent_color} onChange={v => onPatch({ accent_color: v })} />
          <ColourField label="Descriptions" value={board.muted_color} onChange={v => onPatch({ muted_color: v })} />
        </Group>
        <More id="b-fonts" title="Fonts">
          {[['font_body', 'Body'], ['font_heading', 'Headings and prices'], ['font_script', 'Script']].map(([k, l]) => (
            <div key={k}>
              <p className="text-sm mb-1">{l}</p>
              <FontPicker fonts={SCREEN_FONT_OPTIONS} value={board[k]} onChange={v => onPatch({ [k]: v })} />
            </div>
          ))}
        </More>
        <More id="b-prices" title="Prices and sold out">
          <div>
            <Check label="£ sign before prices" checked={board.price_symbol} onChange={v => onPatch({ price_symbol: v })} />
            <Check label="Whole pounds without .00 (£8)" checked={board.price_whole} onChange={v => onPatch({ price_whole: v })} />
          </div>
          <Field label="Words on a sold out dish"><input value={board.sold_out_text} onChange={e => onPatch({ sold_out_text: e.target.value })} maxLength={40} className={inputCls} /></Field>
        </More>
        <More id="b-move" title="Movement">
          <PxBox label="Move the parts on again every" suffix="seconds" value={board.replay_secs || 0} min={0} max={3600}
            onChange={v => onPatch({ replay_secs: v })} />
          <Hint>With 0 they move once, when the board comes on. On a wall they move together.</Hint>
        </More>
        <More id="b-wall" title="Lines for a wall">
          <div className="grid grid-cols-3 gap-2">
            <Sel label="Screens across" value={String(board.guide_cols || 1)} onChange={v => onPatch({ guide_cols: Number(v) })}>
              {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}
            </Sel>
            <Sel label="Down" value={String(board.guide_rows || 1)} onChange={v => onPatch({ guide_rows: Number(v) })}>
              {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}
            </Sel>
            <PxBox label="Gap" value={board.guide_gap || 0} min={0} max={400} onChange={v => onPatch({ guide_gap: v })} />
          </div>
          <Hint>For a board a wall shows. Dashed lines mark each screen&apos;s part, so nothing important sits where two meet. The gap is hidden behind their frames.</Hint>
        </More>
        <More id="b-snap" title="Snapping">
          <PxBox label="Parts snap to every" value={board.grid} min={1} max={200} onChange={v => onPatch({ grid: v })} />
          <Hint>Hold Alt while dragging to place one freely. The arrow keys move it a little, with Shift a whole step.</Hint>
        </More>
      </fieldset>
      <MediaLibraryModal open={mediaOpen} mode="picker" onClose={() => setMediaOpen(false)}
        onPick={url => { onPatch({ background_image: url }); setMediaOpen(false) }} />
    </div>
  )
}

export default inRole('screens', 'Signage boards', ScreenDesigner)
