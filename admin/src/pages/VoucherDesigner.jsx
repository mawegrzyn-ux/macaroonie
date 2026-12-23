// src/pages/VoucherDesigner.jsx
//
// The gift voucher card designer (/vouchers/designs/:id; gift vouchers step
// V3, no migration; docs/VOUCHERS.md 8), opened from a design on the Gift
// vouchers page (Design the card). It designs voucher_designs.layout: a
// card's front and an optional back on a snap grid (card, A6, DL or A4,
// landscape or portrait, margin, columns, rows and bleed in Page setup), with
// blocks for the logo, pictures, text with placeholders, the value or what it
// buys, the code and QR, the number, expiry, the people and the message,
// where it is valid, the terms, lines and a scratch-off panel.
//
// The UX is the menu print designer's (MenuDesigner.jsx): a tray on the left
// (drag a block onto the card, or tap + to add it), the card in the middle
// (tap to select, then drag to move or drag the blue corner to resize; blocks
// snap to the grid; the corner is drawn beside the block, not inside it, so a
// one-row block's corner is still 32 px), the inspector on the right (a block's place, look and
// words; with nothing selected, the face's background, Use the brand and the
// back). Pointer events rather than @dnd-kit: a free 2D canvas, not a list.
// Touch: the first tap selects a block, so an unselected one never stops the
// canvas scrolling.
//
// One renderer: every block's content and place come from
// shared/voucherLayout.js (renderBlockInner(), blockStyle(), on the print grid
// of shared/printGrid.js), the same code the print files and the guest's page
// draw with, with sample words (sampleContext(): the brand from GET
// /api/vouchers/brand, the design's amount, a sample code; a design with no
// amount yet shows £50, SAMPLE_PENCE, and the sample chips say it stands in). The designer
// clamps blocks inside the card (clampToGrid()); the API refuses a layout that
// isn't (layoutProblems()).
//
// The value (step D1): its text size is first in the inspector and, with
// nothing selected, at the top of the face panel; every block is measured
// whenever its look or box changes, a value at every amount the design can
// show (cardAmounts()), and one that would be cut off is marked with the red
// line and said in words, with Use N pt and Make the block fit, both
// measured in a hidden copy of the block (blockFit(), D1 review fixes; Make
// the block fit gives the smallest block at any width, D1 second fixes, and
// one that covers no other block on the face wherever one holds the words,
// D1 third fixes). A QR
// block takes a background colour or See-through (transparent), and the
// inspector warns when qrContrast() says it may not scan. The selected block
// keeps its place in the drawing order, as the card prints it: its blue
// outline is a box of its own over the card (vd-sel-outline), never the block
// raised over the others.
//
// A picture's transparency (step D2): a picture block, the logo and each
// face's background picture take Transparency in the inspector and the face
// panel (opts.opacity, background.opacity), drawn on the canvas at once by the
// shared renderer; the inspector says when a picture (or the brand's logo,
// logoUrl) is a JPG, which has no see-through parts, only where its own
// background shows as a box (D2 review fixes, pictureBox()).
//
// Nothing is kept until Save, which sends the whole design (rule 13: name,
// kind, status and product as loaded, with the card) to PUT
// /api/vouchers/designs/:designId. Back asks before leaving changes, and Back
// and Discard changes go to the design on the Designs tab
// (/vouchers?tab=designs&design=<id>). The sidebar and the search
// ask too (components/layout/leaveGuard.jsx); the browser's Back leaves
// without asking (an app-wide limit: no router blocker). Without
// Gift vouchers manage the card can be looked at but not changed: every
// change goes through mutate(), which does nothing then, and no block has a
// corner to resize it.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2, Minus, Plus, Maximize2, Save, Settings as SettingsIcon, Eye, LayoutTemplate } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { useCardStyles, useCardFonts, useVoucherBrand } from '@/components/vouchers/CardFace'
import {
  Tray, BlockInspector, FacePanel, PageSetupModal, PreviewModal, SampleAmounts, Choice,
} from '@/components/vouchers/CardDesignerParts'
import {
  PX_PER_MM, colAtMm, rowAtMm, clampToGrid, toReactStyle, blockBox,
} from '@shared/printGrid.js'
import {
  BLOCK_LABELS, normaliseVoucherLayout, standardBack, cardGeometry, newBlockSize, regridLayout,
  sampleContext, faceStyle, contentStyle, blockStyle, blockClass, renderBlockInner, backgroundHtml, esc, showsValue, cardAmounts,
  fitTexts, blockFit,
} from '@shared/voucherLayout.js'
import { useBrandFonts } from '@/components/website-builder/useBrandFonts'

const DESIGNER_CSS = `
.vd-block { outline: 1px dashed rgba(37, 99, 235, 0.35); outline-offset: -1px; cursor: grab; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.vd-block img { -webkit-user-drag: none; }
.vd-block.vd-sel { touch-action: none; }
.vd-sel-box { position: absolute; outline: 2px solid #2563eb; outline-offset: -1px; z-index: 5; touch-action: none; }
.vd-block.vd-overlap:not(.vd-sel) { outline: 2px solid #f59e0b; }
.vd-block.vd-cut { box-shadow: inset 0 -3px 0 #dc2626; }
.vd-block.vd-dragging { opacity: 0.85; z-index: 10; cursor: grabbing; outline: 2px solid #2563eb; }
.vd-ph { font: 500 7pt/1.3 Inter, sans-serif; color: #6b7280; background: rgba(107, 114, 128, 0.1); padding: 1mm 1.5mm; border-radius: 1mm; text-align: left; }
.vd-handle { position: absolute; background: #2563eb; border-radius: 6px 0 0 0; touch-action: none; cursor: nwse-resize; z-index: 6; }
.vd-handle::after { content: ''; position: absolute; right: 25%; bottom: 25%; width: 40%; height: 40%; border-right: 2px solid #fff; border-bottom: 2px solid #fff; }
.vd-drop { position: absolute; border: 2px dashed #2563eb; background: rgba(37, 99, 235, 0.08); border-radius: 2px; pointer-events: none; z-index: 20; }
.vd-trim { position: absolute; pointer-events: none; outline: 1px dashed rgba(220, 38, 38, 0.7); box-shadow: 0 0 0 200mm rgba(255, 255, 255, 0.55); z-index: 7; }
.vd-safe { position: absolute; pointer-events: none; outline: 1px dotted rgba(37, 99, 235, 0.55); z-index: 7; }
`

const uid = () => 'b' + crypto.randomUUID().replace(/-/g, '').slice(0, 10)
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const OPTS_FOR_NEW = { text: { text: 'Your words' } }

// The first free place for a block, top down.
function freeSpot(blocks, w, h, g) {
  for (let y = 0; y + h <= g.rows; y++) {
    for (let x = 0; x + w <= g.cols; x++) {
      const c = { x, y, w, h }
      if (!blocks.some(b => overlaps(b, c))) return { x, y }
    }
  }
  return { x: 0, y: 0 }
}

const PLACEHOLDER = {
  logo: 'Logo: add yours in Brand & theme',
  image: 'Picture: pick one on the right',
  text: 'Text: type it on the right',
  item: 'What it buys: on item vouchers',
}

export default function VoucherDesigner() {
  const { id } = useParams()
  // The group's own fonts (brand fonts): their @font-face rules on the page, for the canvas and the font lists.
  useBrandFonts()
  const navigate = useNavigate()
  const api = useApi()
  const qc = useQueryClient()
  const { canManage, loaded } = usePermission('vouchers')

  const design = useQuery({ queryKey: ['vouchers', 'design', id], queryFn: () => api.get('/vouchers/designs/' + id) })
  const brand = useVoucherBrand()
  const catalog = useQuery({ queryKey: ['vouchers', 'catalog'], queryFn: () => api.get('/vouchers/catalog'), staleTime: 60_000 })

  const [layout, setLayout] = useState(null)
  const [savedJson, setSavedJson] = useState('null')
  const [face, setFace] = useState('front')
  const [sel, setSel] = useState(null)
  const [zoom, setZoom] = useState(null)              // null = fit
  const [fitZoom, setFitZoom] = useState(2)
  const [drag, setDrag] = useState(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [amount, setAmount] = useState(null)
  const [leaving, setLeaving] = useState(false)
  const [brandNote, setBrandNote] = useState(null)
  const [fontsTick, setFontsTick] = useState(0)
  // Whether each block's words fit it at its size (DesignBlock measures; the value at every amount the design sells).
  const [fits, setFits] = useState({})
  const onFit = useCallback((blockId, fit) => setFits(f => (JSON.stringify(f[blockId]) === JSON.stringify(fit) ? f : { ...f, [blockId]: fit })), [])

  const canvasRef = useRef(null)
  const contentRef = useRef(null)
  const dragRef = useRef(null)
  const live = useRef({})

  // The design as loaded, once: a refetch never replaces what is being edited.
  const loadedFor = useRef(null)
  useEffect(() => {
    const d = design.data
    if (!d || loadedFor.current === d.id) return
    loadedFor.current = d.id
    const l = normaliseVoucherLayout(d.layout, d.kind)
    setLayout(l)
    setSavedJson(JSON.stringify(l))
    setAmount(d.product?.amounts?.[0] ?? d.product?.open?.min ?? null)
  }, [design.data])

  useCardStyles(DESIGNER_CSS)
  useCardFonts(layout, () => setFontsTick(t => t + 1))

  const dirty = layout !== null && JSON.stringify(layout) !== savedJson
  // A reload or a closed tab asks too.
  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const geo = useMemo(() => (layout ? cardGeometry(layout) : null), [layout])
  const site = useMemo(() => ({ ...(brand.data || {}), venues: catalog.data?.venues || [] }), [brand.data, catalog.data])
  const ctx = useMemo(() => (design.data ? sampleContext(design.data, site, { amount }) : {}), [design.data, site, amount])
  // Every amount the value can show (the highest, the open amount's most, one with pence): each must fit, not only the sample.
  const valueAmounts = useMemo(() => (design.data ? cardAmounts(design.data) : []), [design.data])
  const scale = zoom ?? fitZoom
  live.current = { layout, geo, scale, face, canManage }

  // Fit the card to the canvas, both ways.
  useEffect(() => {
    const el = canvasRef.current
    if (!el || !geo) return
    const ro = new ResizeObserver(() => {
      const w = (el.clientWidth - 64) / (geo.sheetW * PX_PER_MM)
      const h = (el.clientHeight - 64) / (geo.sheetH * PX_PER_MM)
      setFitZoom(Math.max(0.4, Math.min(4, w, Math.max(h, 0.8))))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [geo?.sheetW, geo?.sheetH, !!layout])

  const save = useMutation({
    mutationFn: () => {
      const d = design.data
      return api.put('/vouchers/designs/' + id, { name: d.name, kind: d.kind, status: d.status, product: d.product, layout })
    },
    onSuccess: row => {
      qc.setQueryData(['vouchers', 'design', id], row)
      qc.invalidateQueries({ queryKey: ['vouchers', 'designs'] })
      const l = normaliseVoucherLayout(row.layout, row.kind)
      setLayout(l)
      setSavedJson(JSON.stringify(l))
      setBrandNote(null)
      setLeaving(false)
    },
  })

  // ── Changes to the layout ───────────────────────────────────────────────
  // Every change goes through here, and none is made without Gift vouchers manage.
  const mutate = useCallback(fn => {
    if (!live.current.canManage) return
    setLayout(l => (l ? fn(l) : l))
  }, [])
  const mutateFace = useCallback(fn => mutate(l => (l[live.current.face] ? { ...l, [live.current.face]: fn(l[live.current.face], l) } : l)), [mutate])
  const updateBlock = useCallback((blockId, patch) => mutateFace((f, l) => {
    const g = cardGeometry(l)
    return { ...f, blocks: f.blocks.map(b => (b.id === blockId ? clampToGrid({ ...b, ...patch }, g) : b)) }
  }), [mutateFace])
  const updateOpts = (blockId, patch) => mutateFace(f => ({
    ...f,
    blocks: f.blocks.map(b => {
      if (b.id !== blockId) return b
      const opts = { ...(b.opts || {}), ...patch }
      for (const k of Object.keys(opts)) if (opts[k] === undefined) delete opts[k]
      return { ...b, opts }
    }),
  }))
  const removeBlock = blockId => { mutateFace(f => ({ ...f, blocks: f.blocks.filter(b => b.id !== blockId) })); setSel(null) }
  // Make the block fit: the smallest block its words fit at its size (measured, any width), never smaller; moved back onto the card if it would run off.
  // It covers none of the face's other blocks wherever such a block holds the words (blockFit()'s need, D1 third fixes).
  const fitBlock = blockId => {
    const need = fits[blockId]?.need
    const b = layout?.[face]?.blocks.find(x => x.id === blockId)
    if (!need || !b) return
    updateBlock(blockId, { w: Math.max(b.w, need.w), h: Math.max(b.h, need.h) })
  }

  function addBlock(type, at = null) {
    if (!layout || !canManage) return
    const f = layout[face]
    if (!f) return
    const size = newBlockSize(type, layout)
    const spot = at || freeSpot(f.blocks, size.w, size.h, geo)
    const b = clampToGrid({ id: uid(), type, ...size, ...spot, opts: { ...(OPTS_FOR_NEW[type] || {}) } }, geo)
    mutateFace(fc => ({ ...fc, blocks: [...fc.blocks, b] }))
    setSel(b.id)
  }
  function duplicateBlock(blockId) {
    const b = layout[face].blocks.find(x => x.id === blockId)
    if (!b) return
    const spot = freeSpot(layout[face].blocks, b.w, b.h, geo)
    const copy = { ...b, id: uid(), ...spot, opts: { ...b.opts } }
    mutateFace(f => ({ ...f, blocks: [...f.blocks, copy] }))
    setSel(copy.id)
  }
  const setBackground = patch => mutateFace(f => ({ ...f, background: { ...f.background, ...patch } }))
  // The standard back on this card's own page and grid, so its blocks are on the card.
  function addBack() {
    mutate(l => {
      const back = standardBack(l, design.data?.kind)
      return { ...l, back: { ...back, blocks: back.blocks.map(b => ({ ...b, id: uid() })) } }
    })
    setSel(null)
  }
  const removeBack = () => { mutate(l => ({ ...l, back: null })); setFace('front'); setSel(null) }
  function takeBrand() {
    const b = brand.data
    if (!b) return
    mutate(l => ({
      ...l,
      accent_color: b.colours?.primary || l.accent_color,
      ink_color: b.colours?.text || l.ink_color,
      font_heading: b.fonts?.heading || l.font_heading,
      font_body: b.fonts?.body || l.font_body,
    }))
    setBrandNote('Your brand\'s colours' + (b.fonts?.heading || b.fonts?.body ? ' and fonts' : '') + ' are on the card. Press Save to keep them.')
  }
  const switchFace = f => { setFace(f); setSel(null) }

  // ── Pointer dragging (move, resize, drop from the tray) ─────────────────
  function gridAt(rect, clientX, clientY) {
    const { geo: g, scale: s } = live.current
    const k = PX_PER_MM * s
    return { cx: colAtMm((clientX - rect.left) / k, g), cy: rowAtMm((clientY - rect.top) / k, g) }
  }
  const onCard = (x, y) => document.elementsFromPoint(x, y).some(el => el.dataset?.cardWrap)

  function startDrag(d, e) {
    dragRef.current = { ...d, startX: e.clientX, startY: e.clientY, moved: false }
    const move = ev => {
      const cur = dragRef.current
      if (!cur) return
      if (!cur.moved && Math.hypot(ev.clientX - cur.startX, ev.clientY - cur.startY) < 4) return
      cur.moved = true
      ev.preventDefault()
      const { geo: g } = live.current
      const rect = contentRef.current?.getBoundingClientRect()
      if (!rect) return
      if (cur.kind === 'resize') {
        const { cx, cy } = gridAt(rect, ev.clientX + cur.offX, ev.clientY + cur.offY)
        const w = Math.max(1, Math.min(g.cols - cur.x, Math.round(cx) - cur.x))
        const h = Math.max(1, Math.min(g.rows - cur.y, Math.round(cy) - cur.y))
        cur.target = { w, h }
        setDrag({ kind: 'resize', id: cur.id, w, h })
        return
      }
      if (cur.kind === 'new' && !onCard(ev.clientX, ev.clientY)) {
        cur.target = null
        setDrag({ kind: 'new', label: cur.label, px: ev.clientX, py: ev.clientY })
        return
      }
      const { cx, cy } = gridAt(rect, ev.clientX, ev.clientY)
      const cell = clampToGrid({ x: Math.round(cx - cur.grabDx), y: Math.round(cy - cur.grabDy), w: cur.w, h: cur.h }, g)
      cur.target = cell
      setDrag({ kind: cur.kind, id: cur.id, label: cur.label, px: ev.clientX, py: ev.clientY, ...cell })
    }
    const end = commit => () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      const cur = dragRef.current
      dragRef.current = null
      setDrag(null)
      if (!commit || !cur || !cur.moved || !cur.target) return
      if (cur.kind === 'resize') updateBlock(cur.id, cur.target)
      else if (cur.kind === 'new') addBlock(cur.type, { x: cur.target.x, y: cur.target.y })
      else if (cur.kind === 'move') updateBlock(cur.id, { x: cur.target.x, y: cur.target.y })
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
    const wasSelected = sel === b.id
    setSel(b.id)
    if (!canManage || (e.pointerType !== 'mouse' && !wasSelected)) return
    const rect = contentRef.current?.getBoundingClientRect()
    if (!rect) return
    const { cx, cy } = gridAt(rect, e.clientX, e.clientY)
    startDrag({ kind: 'move', id: b.id, w: b.w, h: b.h, grabDx: cx - b.x, grabDy: cy - b.y }, e)
  }
  function onResizePointerDown(e, b) {
    e.stopPropagation()
    e.preventDefault()
    if (!canManage) return
    // The corner is beside the block, so the block's own box gives where it ends.
    const el = contentRef.current?.querySelector('[data-block-id="' + CSS.escape(b.id) + '"]')
    if (!el) return
    const r = el.getBoundingClientRect()
    startDrag({ kind: 'resize', id: b.id, x: b.x, y: b.y, offX: r.right - e.clientX, offY: r.bottom - e.clientY }, e)
  }
  function onTrayPointerDown(e, type) {
    if (!layout || !canManage || !layout[face]) return
    e.preventDefault()
    const size = newBlockSize(type, layout)
    startDrag({ kind: 'new', type, label: BLOCK_LABELS[type], ...size, grabDx: size.w / 2, grabDy: size.h / 2 }, e)
  }

  // Keyboard: arrows nudge the selected block, Delete removes it, Escape lets go.
  useEffect(() => {
    const onKey = e => {
      if (!sel || !layout || !canManage) return
      const tag = (e.target.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return
      const b = layout[face]?.blocks.find(x => x.id === sel)
      if (!b) return
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
      if (d) { e.preventDefault(); updateBlock(sel, { x: b.x + d[0], y: b.y + d[1] }) }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeBlock(sel) }
      else if (e.key === 'Escape') setSel(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ── Render ──────────────────────────────────────────────────────────────
  // Back and Discard go to the design on the Designs tab (tab=designs), so
  // closing the design afterwards lands on the Designs list, not Vouchers.
  const toDesign = () => navigate('/vouchers?tab=designs&design=' + id)
  const back = () => (dirty && !leaving ? setLeaving(true) : toDesign())
  if (design.isLoading || !loaded) {
    return <div className="h-full flex items-center justify-center text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /></div>
  }
  if (design.isError || !design.data) {
    return (
      <div className="h-full overflow-y-auto p-6 space-y-3">
        <button type="button" onClick={() => navigate('/vouchers?tab=designs')} data-testid="vd-not-found-back"
          className="inline-flex items-center gap-1.5 text-sm min-h-[48px] px-2 touch-manipulation"><ArrowLeft className="w-4 h-4" /> Gift voucher designs</button>
        <p className="text-sm text-destructive" data-testid="vd-not-found">{design.error?.body?.error || 'Design not found.'}</p>
      </div>
    )
  }
  if (!layout) return null

  const d = design.data
  const faceObj = layout[face]
  const selected = faceObj && sel ? faceObj.blocks.find(b => b.id === sel) : null
  const amounts = [...new Set([...(d.product?.amounts || []), ...(d.product?.open ? [d.product.open.min, d.product.open.max] : [])])]
  const problems = save.error?.body?.problems
  return (
    <div className="h-full flex flex-col bg-ground" data-testid="voucher-designer">
      {/* Top bar */}
      <div className="shrink-0 h-16 border-b bg-background flex items-center gap-2 px-3 max-lg:notouch:pl-14">
        <button type="button" onClick={back} data-testid="vd-back"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground min-h-[48px] px-2 touch-manipulation">
          <ArrowLeft className="w-4 h-4" /> Design
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold truncate" data-testid="vd-title">Card design · {d.name}</p>
          <p className="text-[11px] text-muted-foreground truncate" data-testid="vd-subtitle">
            {layout.size === 'card' ? 'Card' : layout.size} {layout.orientation} · {layout.back ? 'front and back' : 'front only'} · grid {geo.cols} x {geo.rows}{layout.bleed_mm ? ' · ' + layout.bleed_mm + ' mm bleed' : ''}
          </p>
        </div>
        <div className="hidden md:flex items-center border rounded-md" data-testid="vd-zoom">
          <button type="button" onClick={() => setZoom(Math.max(0.4, +(scale - 0.25).toFixed(2)))} className="w-12 h-12 flex items-center justify-center touch-manipulation" aria-label="Zoom out"><Minus className="w-4 h-4" /></button>
          <span className="text-xs w-12 text-center tabular-nums">{Math.round(scale * 100)}%</span>
          <button type="button" onClick={() => setZoom(Math.min(5, +(scale + 0.25).toFixed(2)))} className="w-12 h-12 flex items-center justify-center touch-manipulation" aria-label="Zoom in"><Plus className="w-4 h-4" /></button>
          <button type="button" onClick={() => setZoom(null)} className={cn('w-12 h-12 flex items-center justify-center touch-manipulation', zoom === null && 'text-primary')} aria-label="Fit the card"><Maximize2 className="w-4 h-4" /></button>
        </div>
        <button type="button" onClick={() => setSetupOpen(true)} aria-label="Page setup" data-testid="vd-setup-open" disabled={!canManage}
          className="inline-flex items-center gap-1.5 text-sm border rounded-md px-3 min-h-[48px] min-w-[48px] justify-center touch-manipulation hover:bg-accent disabled:opacity-50">
          <SettingsIcon className="w-4 h-4" /> <span className="hidden lg:inline">Page setup</span>
        </button>
        <button type="button" onClick={() => setPreviewOpen(true)} aria-label="Preview" data-testid="vd-preview-open"
          className="inline-flex items-center gap-1.5 text-sm border rounded-md px-3 min-h-[48px] min-w-[48px] justify-center touch-manipulation hover:bg-accent">
          <Eye className="w-4 h-4" /> <span className="hidden lg:inline">Preview</span>
        </button>
        {canManage ? (
          <button type="button" disabled={!dirty || save.isPending} onClick={() => save.mutate()} data-testid="vd-save"
            className="inline-flex items-center gap-1.5 rounded-md px-4 min-h-[48px] text-sm font-medium bg-primary text-primary-foreground disabled:opacity-50 touch-manipulation">
            {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {dirty ? 'Save' : 'Saved'}
          </button>
        ) : (
          <span className="text-xs text-muted-foreground px-2" data-testid="vd-view-only">View only</span>
        )}
      </div>
      {leaving && dirty && (
        <div className="shrink-0 border-b bg-amber-50 text-amber-900 px-4 py-2 flex flex-wrap items-center gap-2 text-sm" data-testid="vd-leave">
          <span className="flex-1 min-w-0">Leave without saving? Your changes to the card aren&apos;t saved yet.</span>
          <button type="button" onClick={toDesign} className="border rounded-md px-3 min-h-[48px] bg-background touch-manipulation">Discard changes</button>
          <button type="button" onClick={() => setLeaving(false)} className="border rounded-md px-3 min-h-[48px] bg-background touch-manipulation">Keep editing</button>
        </div>
      )}
      {save.isError && (
        <div className="shrink-0 bg-destructive/10 text-destructive text-sm px-4 py-2 border-b" data-testid="vd-save-error">
          Save failed: {save.error?.body?.error || save.error?.message || 'Unknown error'}
          {problems?.length > 1 && <ul className="list-disc pl-5 text-xs mt-1">{problems.slice(1, 6).map(p => <li key={p}>{p}</li>)}</ul>}
        </div>
      )}
      {!canManage && <div className="shrink-0 px-4 pt-3"><ReadOnlyNotice what="the card" /></div>}
      {d.missing_pictures > 0 && (
        <div className="shrink-0 bg-amber-50 text-amber-900 text-sm px-4 py-2 border-b" data-testid="vd-missing-pictures">
          {d.missing_pictures === 1 ? 'A picture on this card was' : d.missing_pictures + ' pictures on this card were'} deleted from your Media
          library, so the card leaves {d.missing_pictures === 1 ? 'it' : 'them'} out. {canManage ? 'Pick another and press Save.' : ''}
        </div>
      )}

      {/* Face switch and the sample */}
      <div className="shrink-0 border-b bg-background px-3 py-2 flex flex-wrap items-center gap-3">
        <div className="w-56">
          <Choice value={face} options={[['front', 'Front'], ['back', 'Back']]} onChange={switchFace} testId="vd-face" />
        </div>
        <SampleAmounts amounts={amounts} value={amount} onChange={setAmount} kind={d.kind} shows={showsValue(layout)} />
      </div>

      <div className="flex-1 min-h-0 flex">
        <Tray face={face === 'front' ? 'front' : 'back'} onAdd={addBlock} onDragStart={onTrayPointerDown} disabled={!canManage || !faceObj} />

        {/* Canvas */}
        <div ref={canvasRef} className="flex-1 min-w-0 overflow-auto p-8" onPointerDown={() => setSel(null)} data-testid="vd-canvas">
          {faceObj ? (
            <CardCanvas layout={layout} face={face} geo={geo} ctx={ctx} amounts={valueAmounts} onFit={onFit} scale={scale} sel={sel} drag={drag} fontsTick={fontsTick}
              canManage={canManage} contentRef={contentRef} onBlockPointerDown={onBlockPointerDown} onResizePointerDown={onResizePointerDown} />
          ) : (
            <div className="h-full flex items-center justify-center">
              <div className="max-w-sm bg-background border rounded-xl p-6 space-y-3 text-center" data-testid="vd-no-back">
                <LayoutTemplate className="w-8 h-8 text-primary mx-auto" />
                <p className="font-semibold">This card has no back</p>
                <p className="text-sm text-muted-foreground">Add one for your terms, where it can be used and its number. It starts with those blocks.</p>
                {canManage && (
                  <button type="button" onClick={addBack} data-testid="vd-add-back"
                    className="inline-flex items-center gap-1.5 rounded-md px-5 min-h-[48px] text-sm font-medium bg-primary text-primary-foreground touch-manipulation">
                    <Plus className="w-4 h-4" /> Add a back
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <aside className="w-72 shrink-0 border-l bg-background overflow-y-auto" data-testid="vd-side">
          {selected ? (
            <BlockInspector key={selected.id} block={selected} layout={layout} face={faceObj} disabled={!canManage}
              fit={fits[selected.id]} onFit={() => fitBlock(selected.id)} logoUrl={brand.data?.logo_url || null}
              onUpdate={patch => updateBlock(selected.id, patch)}
              onOpts={patch => updateOpts(selected.id, patch)}
              onDuplicate={() => duplicateBlock(selected.id)}
              onRemove={() => removeBlock(selected.id)}
              onClose={() => setSel(null)} />
          ) : faceObj ? (
            <FacePanel layout={layout} face={face} fits={fits} onHeadlineSize={(blockId, pt) => updateOpts(blockId, { size_pt: pt })}
              onFit={fitBlock} onSelect={setSel} onBackground={setBackground} onUseBrand={takeBrand} brand={brand.data}
              brandNote={brandNote} onRemoveBack={removeBack} disabled={!canManage} />
          ) : null}
        </aside>
      </div>

      {drag?.kind === 'new' && drag.px != null && (
        <div className="fixed z-[60] pointer-events-none px-3 py-1.5 rounded-md bg-blue-600 text-white text-xs font-medium shadow-lg"
          style={{ left: drag.px + 12, top: drag.py + 12 }}>
          {drag.label}{drag.x == null ? ' · drop on the card' : ''}
        </div>
      )}
      {setupOpen && (
        <PageSetupModal layout={layout} brand={brand.data} onClose={() => setSetupOpen(false)}
          onApply={next => { mutate(l => regridLayout(l, next)); setSetupOpen(false); setSel(null) }} />
      )}
      {previewOpen && (
        <PreviewModal layout={layout} design={d} site={site} amount={amount} amounts={amounts} onAmount={setAmount} onClose={() => setPreviewOpen(false)} />
      )}
    </div>
  )
}

// ── The card being designed ─────────────────────────────────────────────────

function CardCanvas({ layout, face, geo, ctx, amounts, onFit, scale, sel, drag, fontsTick, canManage, contentRef, onBlockPointerDown, onResizePointerDown }) {
  const f = layout[face]
  // Blocks as drawn right now: one being moved or resized at its new place.
  const blocks = useMemo(() => f.blocks.map(b => {
    if (drag?.kind === 'move' && drag.id === b.id && drag.x != null) return { b: { ...b, x: drag.x, y: drag.y }, dragging: true }
    if (drag?.kind === 'resize' && drag.id === b.id) return { b: { ...b, w: drag.w, h: drag.h }, dragging: true }
    return { b, dragging: false }
  }), [f.blocks, drag])
  // A panel is meant to sit over the code and QR: it never counts as an overlap.
  const overlapIds = useMemo(() => {
    const ids = new Set()
    const list = blocks.filter(x => x.b.type !== 'panel')
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (overlaps(list[i].b, list[j].b)) { ids.add(list[i].b.id); ids.add(list[j].b.id) }
      }
    }
    return ids
  }, [blocks])
  const k = PX_PER_MM * scale
  // The corner handle stays 32 px on screen at any zoom (the inspector's steppers are the 48 px way).
  // It is drawn beside the block, at its bottom right corner and over it: inside the block it was
  // cut to the block's height (.vl-block hides what overflows), 10 px on a one-row Line.
  const handle = 32 / scale
  // The selected block stays at its place in the drawing order, as the card prints it (a block drawn after it
  // still covers it); its outline is a box of its own over the card, which also takes the press that moves it.
  const selDrawn = sel ? blocks.find(x => x.b.id === sel) : null
  const selBox = selDrawn ? blockBox(selDrawn.b, geo) : null
  const bleed = geo.bleed
  return (
    <div className="own-look mx-auto relative shadow-md" data-card-wrap="1" style={{ width: geo.sheetW * k, height: geo.sheetH * k }} data-testid="vd-card">
      <div className="vl-face" data-face={face} style={{ ...toReactStyle(faceStyle(layout, face, { bleed: true })), position: 'absolute', left: 0, top: 0, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
        <div dangerouslySetInnerHTML={{ __html: backgroundHtml(f, layout, { bleed: true }) }} />
        <div ref={contentRef} className="vl-content" style={toReactStyle(contentStyle(layout, { bleed: true }))} data-testid="vd-content">
          <div className="absolute inset-0 pointer-events-none" style={{
            backgroundImage: 'linear-gradient(to right, rgba(37,99,235,0.10) 1px, transparent 1px), linear-gradient(to bottom, rgba(37,99,235,0.10) 1px, transparent 1px)',
            backgroundSize: `${geo.colMm}mm ${geo.rowMm}mm`,
          }} />
          {blocks.map(({ b, dragging }) => (
            <DesignBlock key={b.id} block={b} layout={layout} ctx={ctx} amounts={amounts} onFit={dragging ? null : onFit} selected={sel === b.id} dragging={dragging}
              others={f.blocks} overlap={overlapIds.has(b.id)} fontsTick={fontsTick} onPointerDown={onBlockPointerDown} />
          ))}
          {selBox && (
            <div className="vd-sel-box" data-testid="vd-sel-outline"
              style={{ left: selBox.left + 'mm', top: selBox.top + 'mm', width: selBox.width + 'mm', height: selBox.height + 'mm', cursor: canManage ? 'grab' : 'default' }}
              onPointerDown={e => onBlockPointerDown(e, selDrawn.b)} />
          )}
          {selBox && canManage && (
            <div className="vd-handle" data-testid="vd-handle"
              style={{ width: handle, height: handle, left: `calc(${selBox.left + selBox.width}mm - ${handle}px)`, top: `calc(${selBox.top + selBox.height}mm - ${handle}px)` }}
              onPointerDown={e => onResizePointerDown(e, selDrawn.b)} />
          )}
          {drag?.kind === 'new' && drag.x != null && (
            <div className="vd-drop" style={toReactStyle(blockStyle({ type: 'line', x: drag.x, y: drag.y, w: drag.w, h: drag.h, opts: {} }, layout))} />
          )}
        </div>
        {/* Where the card is cut (the bleed outside it shaded) and its margin. */}
        <div className="vd-trim" style={{ left: bleed + 'mm', top: bleed + 'mm', width: geo.pageW + 'mm', height: geo.pageH + 'mm' }} />
        <div className="vd-safe" style={{ left: (bleed + geo.margin) + 'mm', top: (bleed + geo.margin) + 'mm', width: (geo.pageW - 2 * geo.margin) + 'mm', height: (geo.pageH - 2 * geo.margin) + 'mm' }} />
      </div>
    </div>
  )
}

/**
 * One block on the canvas, drawn by the shared renderer, with the fit check
 * (D1; measured since the review fixes). fitTexts() lists what the block can
 * show: its sample, and for a value (or a text block with {value}) every
 * amount the design can show (cardAmounts()). blockFit() decides from this
 * block's hidden copy alone, drawn at any size and any number of grid
 * squares (a value on one line, since a wrapped amount reads wrong): what
 * doesn't fit and whether it runs off the side (across) or is only too tall,
 * the smallest block that holds it (need: every width to the grid's columns,
 * so words that wrap are tried wider too, D1 second fixes; one that covers
 * none of the face's other blocks first, D1 third fixes, so `others` is the
 * face's blocks as saved in the layout, the ones being dragged at their old
 * place until they land) and the largest listed size that fits the block
 * as it is (fit_pt), never a guess from a ratio. It runs again whenever the
 * look changes (size, font, weight: the block's style), the words, the box
 * or another block's place, and tells the designer (onFit); while the block
 * is dragged, only the red line.
 */
function DesignBlock({ block, layout, ctx, amounts = [], others = [], onFit, selected, dragging, overlap, fontsTick, onPointerDown }) {
  const measureRef = useRef(null)
  const [cut, setCut] = useState(false)
  const inner = renderBlockInner(block, ctx, { proof: true })
  const html = inner || '<div class="vd-ph">' + esc(PLACEHOLDER[block.type] || BLOCK_LABELS[block.type]) + '</div>'
  const style = blockStyle(block, layout)
  const styleKey = JSON.stringify(style)
  const texts = fitTexts(block, ctx, amounts)
  const textsKey = texts.map(t => t.html).join('|')
  // The other blocks' places and its own, for Make the block fit to keep clear of them. Its own counts only
  // when it searches (onFit): a block being dragged is measured for the red line alone, wherever it is.
  const near = others.filter(o => o.id !== block.id)
  const othersKey = near.map(o => o.id + ':' + o.x + ',' + o.y + ',' + o.w + ',' + o.h).join(';')
  const placeKey = onFit ? block.x + ',' + block.y : ''
  useLayoutEffect(() => {
    const m = measureRef.current
    if (!m || !texts.length) {
      setCut(false)
      onFit?.(block.id, { ok: true })
      return
    }
    const g = cardGeometry(layout)
    let drawn = null
    // The words at pt in a copy of this block w x h grid squares, measured with the red line's own test.
    const measure = (words, { pt, w, h, one_line }) => {
      const box = blockBox({ ...block, w, h }, g)
      m.style.width = box.width + 'mm'
      m.style.height = box.height + 'mm'
      m.style.fontSize = pt + 'pt'
      m.style.whiteSpace = one_line ? 'nowrap' : ''
      if (drawn !== words) { m.innerHTML = words; drawn = words }
      const r = {
        across: m.scrollWidth > m.clientWidth + 1,
        down: m.scrollHeight > m.clientHeight + 1,
        width: Math.max(m.scrollWidth, m.clientWidth) / PX_PER_MM,
        height: Math.max(m.scrollHeight, m.clientHeight) / PX_PER_MM,
      }
      if (one_line && !r.across) {
        // The card lets words wrap: a line a fraction of a pixel wider than the box passes the test above
        // but splits the amount there. Drawn as the card draws it, it must still be one line high.
        const line = m.firstElementChild?.offsetHeight || 0
        m.style.whiteSpace = ''
        if ((m.firstElementChild?.offsetHeight || 0) > line + 1) r.across = true
      }
      return r
    }
    const fit = blockFit(block, texts, g, measure, { search: !!onFit, others: near })
    m.innerHTML = ''
    setCut(!fit.ok)
    onFit?.(block.id, fit)
  }, [styleKey, textsKey, othersKey, placeKey, block.id, block.type, block.w, block.h, fontsTick, layout.cols, layout.row_mm, layout.size, layout.orientation, layout.margin_mm, onFit]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div data-block-id={block.id} data-type={block.type}
      className={cn(blockClass(block), 'vd-block', selected && 'vd-sel', overlap && 'vd-overlap', cut && 'vd-cut', dragging && 'vd-dragging')}
      style={toReactStyle(style)}
      onPointerDown={e => onPointerDown(e, block)}>
      <div className="vl-inner" dangerouslySetInnerHTML={{ __html: html }} />
      {texts.length > 0 && (
        <div ref={measureRef} className="vl-inner" aria-hidden="true" data-testid="vd-fit-measure"
          style={{ position: 'absolute', left: 0, top: 0, visibility: 'hidden', pointerEvents: 'none' }} />
      )}
    </div>
  )
}
