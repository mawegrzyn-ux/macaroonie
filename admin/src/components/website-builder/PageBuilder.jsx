// src/components/website-builder/PageBuilder.jsx
//
// Block-based page composition for tenant websites — Gutenberg / Editor.js
// style canvas. Top-level blocks AND nested blocks (inside Columns) share
// one selection model, one set of mutators (see ./blockTree.js), and one
// recursive node renderer (./canvas/BlockNode).

import { useEffect, useMemo, useRef, useState } from 'react'
// Undo and redo (website builder step E1): one history for the blocks, the
// header and footer switches and a template's style not yet saved.
import { startHistory, change, undo, redo, canUndo, canRedo, mapHistory, sameValue, editKey } from '@shared/editHistory.js'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  DndContext, closestCorners, PointerSensor, TouchSensor, KeyboardSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import {
  Save, RefreshCw, Layers, Loader2, Sparkles, X, ExternalLink, Monitor, Smartphone,
  Maximize2, Minimize2, Undo2, Redo2, AlertTriangle, ListTree, Lock,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { lockedIds as lockedIdsOf, lockedChanges } from '@shared/blockLocks.js'
import { useGoTo } from './goTo'
import { Outline, tabName } from './Outline'
import { blockLabel } from './blockLabel'
import { cn } from '@/lib/utils'
import { newBlock, PAGE_TEMPLATES, BLOCK_BY_KEY } from './blockRegistry'
import { ThemeFrame }     from './canvas/ThemeFrame'
import { resolveTheme }   from './canvas/themeResolver'
import { BlockInserter, BlockAvailabilityContext } from './canvas/BlockInserter'
import { useVoucherShop } from './canvas/voucherBlocks'
import { BlockInspector } from './canvas/BlockInspector'
import { BlockNode }      from './canvas/BlockNode'
import { LinkCatalogProvider } from './LinkPicker'
import { SiteNamesContext, useWebsiteNames } from './siteNames'
import { useReportUnsaved } from './leaveGuard'
import { uploadSiteImage } from './shared'
import { useFileDrop, noImageDrag } from '@/lib/fileDrop'
import { useAiStatus } from '@/components/ai/ChatView'
import { ASSISTANT_NAME } from '@shared/assistant.js'
// Build with Pepper (docs/WEBSITE_BUILDER.md, Pepper in the page editor): Pepper's
// changes come in as one step of the page's history, unsaved.
import { usePageAssist, PageAssistPanel, pictureInto } from './PageAssist'

// The site's own rule for a page's config (siteDataSvc.js uses it too).
import { BRAND_OVERRIDE_FIELDS, mergeLocationConfig } from '@shared/siteConfig.js'
// A page's address (its path inside the pages it sits in, nested pages).
import { pagePath, locationPagePath } from '@shared/sitePages.js'
import { siteColours, withPicture } from '@shared/blockStyle.js'
import { PreviewModeContext } from './canvas/LiveBlockFrame'
// What a file dropped onto a block of this type changes: its picture (a CTA
// strip also switches to showing a picture). The hero's picture is its Design
// tab's background (shared/blockStyle.js): a focal point and shade it already
// has are kept, else the middle and the hero's usual 40 % black shade.
const PICTURE_PATCH = {
  image:            url => ({ url }),
  hero:             (url, data) => ({ design: withPicture(data?.design, url) }),
  story_with_stamp: url => ({ image_url: url }),
  cta_strip:        url => ({ image_url: url, visual: 'image' }),
}

// A page with no blocks yet: one empty list, so the record reads the same
// on every render.
const EMPTY_BLOCKS = []

// The same page, leaving out a template's look waiting to be saved.
function samePage(a, b) {
  return sameValue({ ...a, style: null }, { ...b, style: null })
}

// Ctrl+Z in a box the person types into is the box's own undo.
const NOT_TYPING = /^(checkbox|radio|range|button|submit|reset|color|file|image)$/i
function typingIn(t) {
  if (!t || !t.tagName) return false
  // A dropdown's own keys (Alt+Down opens it) aren't the builder's.
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true
  return t.tagName === 'INPUT' && !NOT_TYPING.test(t.type || 'text')
}

// Tiny deep-merge for the theme JSONB — only the two-level shape we use
// ({ colors: {...}, typography: {...}, ... }). New keys win, but existing
// ones the operator set survive when missing in the template defaults.
function deepMergeTheme(base, layer) {
  const out = { ...base }
  for (const [k, v] of Object.entries(layer || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = { ...(base?.[k] || {}), ...v }
    } else if (v !== undefined && v !== null) {
      out[k] = v
    }
  }
  return out
}

// A template's look (style: { template_key, theme_defaults }) as tenant_site
// fields, its defaults laid over the theme as it is now, so a Brand & theme
// change made after picking the template is kept.
function templateLook(style, theme) {
  if (!style) return {}
  const out = {}
  if (style.template_key) out.template_key = style.template_key
  if (style.theme_defaults) out.theme = deepMergeTheme(theme || {}, style.theme_defaults)
  return out
}

// Header + footer + showpiece are now real block types in the canvas
// (see canvas/siteBlocks.jsx). No separate preview components needed.
import {
  flattenBlocks, findBlock,
  patchBlockData, replaceBlock as treeReplace,
  removeBlock as treeRemove,
  duplicateBlock as treeDuplicate,
  copyOfBlock,
  reorderWithinParent, insertAt, listForParent,
  moveAcrossParents, parseParentKey, patchBlock,
  stepMove, canStep, moveTargets, moveToTarget,
} from './blockTree'

// PageBuilder targets either:
//   - tenant home_blocks  (config = tenant_site, blocksField = 'home_blocks',
//                          endpoint = '/website/tenant-site')
//   - venue page_blocks   (config = website_config row, blocksField = 'page_blocks',
//                          endpoint = '/website/config?venue_id=X')
export function PageBuilder({
  config,
  blocksField     = 'home_blocks',
  saveEndpoint    = '/website/tenant-site',
  invalidateKey   = ['tenant-site'],
  // Field names for the shared-header/shared-footer show/hide flags on
  // `config`. The tenant home page uses home_show_header/home_show_footer
  // (tenant_site); venue location pages and custom pages both use the
  // plain show_header/show_footer names (website_config / website_pages).
  showHeaderField = 'show_header',
  showFooterField = 'show_footer',
  // Chrome data — passed by the parent so the canvas can render the
  // header / footer / showpiece preview the same way the live site does.
  // In tenant mode `config` IS tenant_site, so it's the same object.
  // In venue mode the parent passes the tenant_site separately.
  tenantSite,
  pages           = [],
  venues          = [],
  onJumpTo,
  showTemplates   = true,
  currentLabel    = 'This page',
  // A new page made with a brief for Pepper (All pages' Create & build,
  // pages/PageLists.jsx; PageEditor passes it on): asked once the builder is
  // open, then onInitialAsk() clears it.
  initialAsk      = null,
  onInitialAsk,
  // An extra page's kind (PageEditor passes it): a modal has no Header or
  // Footer row, since a modal opens over a page and the site ignores both.
  pageKind        = null,
}) {
  const api = useApi()
  const qc  = useQueryClient()
  const effectiveTenantSite = tenantSite || (blocksField === 'home_blocks' ? config : null)

  // Brand & theme the canvas previews with. The live site takes the
  // template and theme from tenant_site for every page, unless the page
  // belongs to a venue with its own brand override (use_brand_override, see
  // mergeLocationConfig() in siteDataSvc.js). `config` is the record being
  // edited — only the tenant home's is tenant_site; a location page's is
  // the venue's website_config and an extra page's is a website_pages row —
  // so reading template_key/theme off it previewed every other page in
  // the Classic template with default colours.
  const brandVenueId = blocksField === 'home_blocks' ? null : (config?.venue_id || null)
  const brandVenueIsConfig = !!brandVenueId && 'use_brand_override' in (config || {})
  const { data: brandVenueFetched } = useQuery({
    queryKey: ['website-config', brandVenueId],
    queryFn:  () => api.get(`/website/config?venue_id=${brandVenueId}`),
    enabled:  !!brandVenueId && !brandVenueIsConfig,
    staleTime: 30_000,
  })
  const brandConfig = useMemo(() => {
    if (blocksField === 'home_blocks' || !effectiveTenantSite) return config
    const venueCfg = brandVenueIsConfig ? config : brandVenueFetched
    const out = { ...effectiveTenantSite }
    if (venueCfg?.use_brand_override) {
      for (const k of BRAND_OVERRIDE_FIELDS) if (venueCfg[k] != null) out[k] = venueCfg[k]
    }
    return out
  }, [blocksField, config, effectiveTenantSite, brandVenueIsConfig, brandVenueFetched])

  // The config the data blocks (hours, find us, contact, PDF menus) preview
  // with is the one the site draws the page with (siteDataSvc.js): the
  // tenant's site with the location's website_config laid over it
  // (mergeLocationConfig, shared/siteConfig.js). A location page's location
  // is its own; an extra page's or pop-up's is its venue's; a tenant page
  // (home, or an extra page with no location) of a group with one location
  // takes that location's, as the site does. Without this an extra page's
  // Find us and Contact previewed as empty ("Not shown on your site") while
  // the site showed them.
  const tenantPage = blocksField === 'home_blocks' || (blocksField === 'blocks' && !config?.venue_id)
  const soleVenue = (tenantPage && venues.length === 1) ? venues[0] : null
  const { data: soleVenueConfig } = useQuery({
    queryKey: ['website-config', soleVenue?.id],
    queryFn:  () => api.get(`/website/config?venue_id=${soleVenue.id}`),
    enabled:  !!soleVenue?.id,
    staleTime: 30_000,
  })
  const canvasConfig = useMemo(() => {
    const ts = effectiveTenantSite
    if (!ts) return config
    if (blocksField === 'page_blocks') {
      // A location page: config is the venue's website_config.
      return { ...mergeLocationConfig(ts, config), id: config?.id, venue_id: config?.venue_id }
    }
    const venueCfg = config?.venue_id && blocksField === 'blocks'
      ? (brandVenueIsConfig ? config : brandVenueFetched)
      : soleVenueConfig
    const venueId = (blocksField === 'blocks' && config?.venue_id) || soleVenue?.id || null
    const base = venueCfg ? mergeLocationConfig(ts, venueCfg) : ts
    if (blocksField === 'home_blocks') return { ...base, home_blocks: config?.home_blocks, venue_id: venueId }
    // An extra page or pop-up: the page's own record on top (title, slug, blocks).
    return { ...base, ...(config || {}), venue_id: venueId }
  }, [blocksField, config, effectiveTenantSite, soleVenue, soleVenueConfig, brandVenueIsConfig, brandVenueFetched])

  // The names the page is drawn with (siteNames.js, the one names rule):
  // the website name of this page's location (its own while it uses its own
  // look), of the only location on a group page, else the Brand name. The
  // header, footer and booking blocks read them through SiteNamesContext.
  const namesVenueId = blocksField === 'page_blocks'
    ? (config?.venue_id || null)
    : ((blocksField === 'blocks' && config?.venue_id) || soleVenue?.id || null)
  const { data: siteNames = null } = useWebsiteNames(namesVenueId)

  // PDF menus (website_config.show_menu): the PDF menus block lists the
  // PDFs of this page's location, or of the only venue on tenant pages. A
  // multi-venue tenant page has none, and with the switch off the block
  // shows nothing, so it isn't offered then. Shares the website-config
  // query keys above, so no extra request.
  const menuVenueId = config?.venue_id || (venues.length === 1 ? venues[0].id : null)
  const menuVenueIsConfig = !!config?.venue_id && 'show_menu' in (config || {})
  const { data: menuVenueFetched } = useQuery({
    queryKey: ['website-config', menuVenueId],
    queryFn:  () => api.get(`/website/config?venue_id=${menuVenueId}`),
    enabled:  !!menuVenueId && !menuVenueIsConfig,
    staleTime: 30_000,
  })
  const pdfMenusOn = !!menuVenueId &&
    (menuVenueIsConfig ? config : menuVenueFetched)?.show_menu !== false
  // Gift vouchers (steps W2, W3): the shop and balance blocks are offered
  // only while Vouchers are on (they show nothing on the website while off).
  const { data: voucherShop } = useVoucherShop()
  const vouchersOn = !!voucherShop?.on
  const availability = useMemo(() => ({
    hidden:   [...(pdfMenusOn ? [] : ['menu_pdfs']), ...(vouchersOn ? [] : ['voucher_shop', 'voucher_balance'])],
    pdfMenus: { venueId: menuVenueId, on: pdfMenusOn },
  }), [pdfMenusOn, menuVenueId, vouchersOn])

  const initial = useMemo(() => Array.isArray(config?.[blocksField]) ? config[blocksField] : EMPTY_BLOCKS, [config, blocksField])
  // Shared header/footer show/hide — see showHeaderField/showFooterField.
  // A block of that type in `blocks` means "custom for this page"; absent
  // + flag true means "use the shared tenant default"; absent + flag
  // false means "off entirely for this page". initialShowHeader/-Footer
  // default to true so a page created before this feature existed (no
  // flag persisted yet) keeps showing chrome.
  const initialShowHeader = useMemo(() => config?.[showHeaderField] !== false, [config, showHeaderField])
  const initialShowFooter = useMemo(() => config?.[showFooterField] !== false, [config, showFooterField])

  // The page as the record has it (style: a template's look waiting to be
  // saved, only ever set in the history), the page as it is now with its
  // history (undo and redo), and the state the unsaved changes are measured
  // from: the last save, or the record as last loaded. The record comes
  // again after every save on it (its own, or Brand & theme on Home) and,
  // for an extra page, with every render: only a record that differs from
  // the baseline does anything, so a save never resets the page, its
  // selection or its open settings.
  const savedState = useMemo(() => ({
    blocks: initial, showHeader: initialShowHeader, showFooter: initialShowFooter, style: null,
  }), [initial, initialShowHeader, initialShowFooter])
  const [hist, setHist] = useState(() => startHistory(savedState))
  const [baseline, setBaseline] = useState(savedState)
  // Counts the times the page is replaced from outside (another record, Load
  // the saved page): Pepper's answer to an ask made before is dropped.
  const [loadSeq, setLoadSeq] = useState(0)
  // The record as changed elsewhere (another tab or person) while this page
  // has unsaved changes: the person picks theirs or the record's.
  const [elsewhere, setElsewhere] = useState(null)
  const { blocks, showHeader, showFooter, style: pendingStyle } = hist.present
  // Locked blocks (step E3, shared/blockLocks.js): a change that would
  // alter, delete or move content out of a locked block is refused here, as
  // the API refuses it, with a note; only the lock switch itself changes one
  // (opts.lock). Going back to a saved state (Back to saved, Load the saved
  // page, undo and redo) isn't a change made here.
  const { isOwnerOrAdmin: canLock } = usePermission('website')
  const [lockNote, setLockNote] = useState(false)
  function refusedByLock(cur, next) {
    if (!next || next === cur) return false
    if (!lockedChanges(cur.blocks, next.blocks).length) return false
    setLockNote(true)
    return true
  }
  // Every change to the page is a step; opts.merge joins quick changes to one
  // block (typing) into one step.
  function setPage(fn, opts) {
    if (!opts?.lock && !opts?.restore) {
      const cur = hist.present
      if (refusedByLock(cur, typeof fn === 'function' ? fn(cur) : fn)) return
    }
    setHist(h => change(h, fn, opts))
  }
  // Undo and redo: going back past a lock that someone else set (Load the
  // saved page brought it) would change the locked block again; refused
  // for those who can't change locked blocks, as the API would refuse it.
  function stepHistory(fn) {
    const next = fn(hist)
    if (!canLock && next.present !== hist.present && lockedChanges(hist.present.blocks, next.present.blocks).length) {
      setLockNote(true)
      return false
    }
    setHist(next)
    return true
  }
  function setBlocks(next, opts) {
    setPage(s => ({ ...s, blocks: typeof next === 'function' ? next(s.blocks) : next }), opts)
  }
  const [selectedId, setSelectedId] = useState(null)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  // The outline (step E3), remembered per browser like full screen.
  const [outlineOpen, setOutlineOpenState] = useState(() => {
    try { return localStorage.getItem('maca_builder_outline') === '1' } catch { return false }
  })
  function setOutlineOpen(on) {
    setOutlineOpenState(on)
    try { localStorage.setItem('maca_builder_outline', on ? '1' : '0') } catch { /* private mode */ }
  }
  const [templatesOpen, setTemplatesOpen] = useState(false)
  // Approximate mobile preview — narrows the canvas box to a phone-ish
  // width. This does NOT change the browser's actual viewport, so CSS
  // @media rules (section padding, etc.) still evaluate against the real
  // window width and won't retrigger here; a block that lays out on its own
  // width (Columns stacking, by a container query, shared/columnsBlock.js)
  // does. It's a quick "does this still read OK narrow" check, not a
  // pixel-accurate device preview — for that you'd need to render the canvas
  // inside an iframe.
  const [previewMode, setPreviewMode] = useState('desktop')
  // Full screen edit mode, remembered per browser (maca_builder_fullscreen).
  const [fullScreen, setFullScreenState] = useState(() => {
    try { return localStorage.getItem('maca_builder_fullscreen') === '1' } catch { return false }
  })
  function setFullScreen(on) {
    setFullScreenState(on)
    try { localStorage.setItem('maca_builder_fullscreen', on ? '1' : '0') } catch { /* private mode */ }
  }

  // The record as last seen: the same record again (an extra page's config
  // is a new object every render; the list not yet read again after a save)
  // does nothing.
  const seen = useRef(savedState)
  // The page being saved: the record coming back with it before the save has
  // finished is this save, not one made somewhere else.
  const saving = useRef(null)
  // A new record. The same as the baseline, or the page being saved: nothing
  // to do. Changed, with nothing unsaved here: load it. Changed while there
  // are unsaved changes: ask (the banner under the toolbar).
  useEffect(() => {
    if (sameValue(savedState, seen.current)) return
    seen.current = savedState
    if (sameValue(savedState, baseline) || (saving.current && samePage(savedState, saving.current))) {
      setElsewhere(null)
      return
    }
    if (sameValue(hist.present, baseline)) {
      setHist(startHistory(savedState))
      setBaseline(savedState)
      setElsewhere(null)
      setLoadSeq(n => n + 1)
    } else {
      setElsewhere(savedState)
    }
  // Only a new record: baseline and the history are read as they are then.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedState])

  const dirty = useMemo(() => !sameValue(hist.present, baseline), [hist.present, baseline])
  // A reload or a closed browser tab asks too.
  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  // Keys, except while typing in a box or in text on the page (the box's own
  // keys work), while a dialog or picker is open over the builder, and while
  // a block is being moved by the keyboard:
  //   Ctrl+Z (Cmd+Z) undo; Ctrl+Shift+Z (Cmd+Shift+Z) and Ctrl+Y redo
  //   with a block selected (step E2): Delete or Backspace deletes it,
  //   Ctrl+D (Cmd+D) duplicates it, Alt+Up and Alt+Down move it a step,
  //   Escape closes its settings, then lets it go.
  const keys = useRef(null)
  keys.current = { selectedId, inspectorOpen, remove, duplicate, move, stepHistory }
  const [dragging, setDragging] = useState(false)
  const draggingRef = useRef(false)
  draggingRef.current = dragging
  useEffect(() => {
    function onKey(e) {
      if (draggingRef.current) return
      if (typingIn(e.target)) return
      // While Pepper works the page is read only: a change would drop its answer.
      if (keys.current.writing && String(e.key).toLowerCase() !== 'escape') return
      if (document.querySelector('[aria-modal="true"], [role="dialog"], [role="alertdialog"]')) return
      const k = String(e.key).toLowerCase()
      const mod = e.ctrlKey || e.metaKey
      if (!e.altKey && ((k === 'z' && mod) || (k === 'y' && e.ctrlKey && !e.metaKey))) {
        e.preventDefault()
        keys.current.stepHistory(k === 'y' || e.shiftKey ? redo : undo)
        return
      }
      const cur = keys.current
      // In the block's settings a key is the setting's (Delete on a focused
      // button there isn't Delete the block), apart from Escape.
      const inPanel = !!e.target?.closest?.('[data-testid="block-inspector"]')
      const id = cur.selectedId
      if (k === 'escape') {
        if (cur.inspectorOpen) { e.preventDefault(); setInspectorOpen(false) }
        else if (id) { e.preventDefault(); setSelectedId(null) }
        return
      }
      if (!id || inPanel) return
      if ((k === 'delete' || k === 'backspace') && !mod && !e.altKey) { e.preventDefault(); cur.remove(id); return }
      if (k === 'd' && mod && !e.altKey && !e.shiftKey) { e.preventDefault(); cur.duplicate(id); return }
      if (e.altKey && !mod && (k === 'arrowup' || k === 'arrowdown')) { e.preventDefault(); cur.move(id, k === 'arrowup' ? -1 : 1) }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  // An undo can take away the selected block: close its settings.
  useEffect(() => {
    if (selectedId && !findBlock(blocks, selectedId)) { setSelectedId(null); setInspectorOpen(false) }
  }, [blocks, selectedId])
  // "Block deleted, Undo": shown while the page is as the delete left it.
  const [deleted, setDeleted] = useState(null)   // { present, label }
  useEffect(() => {
    if (!deleted) return
    const t = setTimeout(() => setDeleted(null), 8000)
    return () => clearTimeout(t)
  }, [deleted])

  const selectedBlock = selectedId ? findBlock(blocks, selectedId)?.block || null : null
  const blockCount    = flattenBlocks(blocks).length

  // Build with Pepper: Website Manage and Pepper's chat for this person (the API's
  // guards: website manage, Pepper view, Pepper on). The page is read only
  // while Pepper works; its answer is one step of the history.
  const { canManage: canManageSite } = usePermission('website')
  const { data: aiStatus } = useAiStatus()
  const canAsk = canManageSite && !!aiStatus?.can_chat
  const [askOpen, setAskOpen] = useState(false)
  const assist = usePageAssist({
    blocks,
    setBlocks,
    loadKey: saveEndpoint + '|' + loadSeq,
    assistUrl: blocksField === 'blocks' && config?.id ? `/ai/website/pages/${config.id}/assist` : '/ai/website/assist',
    venueId: blocksField === 'page_blocks' ? (config?.venue_id || null) : null,
    hidden: availability.hidden,
  })
  const pepperWriting = !!assist.pepper.writing
  keys.current.writing = pepperWriting
  function putPicture(item, url, alt) {
    setBlocks(arr => patchBlock(arr, item.block, b => pictureInto(b, item.field, url, alt)))
  }
  // A new page with a brief: asked once, when the builder opens. Asked from a
  // timer the effect's cleanup clears: a mount whose effects run twice
  // (React's strict mode) would otherwise ask between the two runs of the
  // ask's own reset (usePepperProposal), which drops the answer.
  const askedFirst = useRef(false)
  const hasConfig = !!config
  useEffect(() => {
    if (!initialAsk || askedFirst.current || !canAsk || !hasConfig) return
    const t = setTimeout(() => {
      if (askedFirst.current) return
      askedFirst.current = true
      onInitialAsk?.()
      assist.ask('page', { brief: initialAsk })
    }, 0)
    return () => clearTimeout(t)
  // Once: the brief is asked when the builder and Pepper's status are in.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAsk, canAsk, hasConfig])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor,   { activationConstraint: { delay: 200, tolerance: 8 } }),
    // Keyboard drag (step E2): Space or Enter on a handle picks the block
    // up, the arrows move it, Space or Enter drops it, Escape puts it back.
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  // Locked blocks and the blocks inside them (step E3).
  const locked = useMemo(() => lockedIdsOf(blocks), [blocks])

  // Go to block from the Publish window's check (step S2, goTo.js): select
  // the block, open its settings and bring it into view.
  const goTo = useGoTo()
  const goToBlock = goTo.target && !goTo.target.page ? goTo.target.block : null
  // The scroll's timer lives in a ref: clearing the target (below) runs the
  // effect again, which must not cancel the scroll on its way.
  const goToTimer = useRef(null)
  useEffect(() => () => clearTimeout(goToTimer.current), [])
  useEffect(() => {
    if (!goToBlock || !config) return
    goTo.clear('block')
    if (!findBlock(blocks, goToBlock)) return
    setSelectedId(goToBlock)
    setInspectorOpen(true)
    // The canvas draws after the page's data and theme arrive: look for the
    // block for up to 3 s, then scroll it in again once the settings panel
    // (and fonts) have settled the layout.
    let tries = 0
    const find = () => {
      const el = document.querySelector('.pcf-block[data-block-id="' + CSS.escape(goToBlock) + '"]')
      if (el) {
        el.scrollIntoView({ block: 'center' })
        goToTimer.current = setTimeout(() => el.isConnected && el.scrollIntoView({ block: 'center' }), 400)
      } else if (++tries < 30) goToTimer.current = setTimeout(find, 100)
    }
    clearTimeout(goToTimer.current)
    goToTimer.current = setTimeout(find, 50)
  // Only a new target: the blocks are read as they are then.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goToBlock, config])

  // Saves the page as it is (and a template's look, on Home). What was sent
  // becomes the baseline, so the record coming back changes nothing here.
  const assistClose = useRef(null)
  assistClose.current = assist.close
  const save = useMutation({
    mutationFn: (state) => {
      saving.current = state
      return api.patch(saveEndpoint, {
        [blocksField]:     state.blocks,
        [showHeaderField]: state.showHeader,
        [showFooterField]: state.showFooter,
        ...templateLook(state.style, effectiveTenantSite?.theme),
      })
    },
    onSuccess: (_row, state) => {
      setBaseline({ ...state, style: null })
      // What Pepper wrote is saved now: its strip (and Undo) closes.
      assistClose.current?.()
      setElsewhere(e => (e && samePage(e, state) ? null : e))
      if (state.style) {
        // That look is saved now; another template's look in the history
        // (one picked and undone) still waits for its own Save.
        setHist(h => mapHistory(h, x => (x.style && sameValue(x.style, state.style) ? { ...x, style: null } : x)))
        qc.invalidateQueries({ queryKey: ['tenant-site'] })
      }
      qc.invalidateQueries({ queryKey: invalidateKey })
    },
    onSettled: () => { saving.current = null },
  })
  // While a save is under way, leaving doesn't ask: the save carries on.
  useReportUnsaved(dirty && !save.isPending)

  // ── Drag-end: handles every move (top-level, within-column,
  //              cross-column, top↔column) under one DndContext.

  function isContainerId(id) {
    return id === 'top' || (typeof id === 'string' && (id.startsWith('col:') || id.startsWith('tab:')))
  }
  function sameParent(a, b) {
    if (!a || !b) return false
    if (a.kind !== b.kind) return false
    if (a.kind === 'top') return true
    return a.blockId === b.blockId && a.columnId === b.columnId
  }

  function handleAnyDragEnd(e) {
    const { active, over } = e
    if (!over || active.id === over.id) return

    const sourceInfo = findBlock(blocks, active.id)
    if (!sourceInfo) return
    const sourceParent = sourceInfo.parent

    // Resolve the destination parent + index. The over target is either
    // another sortable block (drop NEXT TO it) or a container droppable
    // (drop AT END of the container).
    let destParent = null
    let destIndex  = null

    if (isContainerId(over.id)) {
      destParent = parseParentKey(over.id)
      if (!destParent) return
      destIndex  = listForParent(blocks, destParent).length
    } else {
      const overInfo = findBlock(blocks, over.id)
      if (!overInfo) return
      destParent = overInfo.parent
      const destList = listForParent(blocks, destParent)
      destIndex = destList.findIndex(b => b.id === over.id)
    }

    // No containers inside containers (Columns or Tabs) — silently bail.
    if (BLOCK_BY_KEY[sourceInfo.block.type]?.isContainer && destParent.kind === 'column') return

    if (sameParent(sourceParent, destParent)) {
      // Within the same parent. If the over target was the container
      // itself there's nothing to reorder against.
      if (isContainerId(over.id)) return
      setBlocks(arr => reorderWithinParent(arr, sourceParent, active.id, over.id))
    } else {
      setBlocks(arr => moveAcrossParents(arr, active.id, sourceParent, destParent, destIndex))
    }
  }

  // ── Top-level inserts ───────────────────────────────────────

  function addTop(key, atIndex) {
    const block = newBlock(key)
    setBlocks(arr => insertAt(arr, { kind: 'top' }, atIndex, block))
    setSelectedId(block.id)
    setInspectorOpen(true)
  }

  // ── Shared header / footer mode ──────────────────────────────
  //
  // 'default' — no header/footer block on this page; renders the shared
  //             tenant-wide header_config/footer_config.
  // 'custom'  — this page has its own header/footer block, overriding
  //             the shared one just here.
  // 'off'     — nothing renders, regardless of the shared default.
  // Only 'custom' keeps a block in `blocks`; switching to 'default' or
  // 'off' both strip it (they differ only in the show flag), so the
  // canvas never shows a header/footer chip that the live site wouldn't
  // actually render.
  const headerMode = blocks.some(b => b.type === 'header') ? 'custom' : (showHeader ? 'default' : 'off')
  const footerMode = blocks.some(b => b.type === 'footer') ? 'custom' : (showFooter ? 'default' : 'off')

  // Each switch is one step (the flag and the block together).
  function setHeaderMode(mode) {
    if (mode === 'custom') {
      if (blocks.some(b => b.type === 'header')) { setPage(s => ({ ...s, showHeader: true })); return }
      const block = newBlock('header')
      setPage(s => ({ ...s, showHeader: true, blocks: [block, ...s.blocks] }))
      setSelectedId(block.id)
      setInspectorOpen(true)
    } else {
      setPage(s => ({ ...s, showHeader: mode !== 'off', blocks: s.blocks.filter(b => b.type !== 'header') }))
    }
  }

  function setFooterMode(mode) {
    if (mode === 'custom') {
      if (blocks.some(b => b.type === 'footer')) { setPage(s => ({ ...s, showFooter: true })); return }
      const block = newBlock('footer')
      setPage(s => ({ ...s, showFooter: true, blocks: [...s.blocks, block] }))
      setSelectedId(block.id)
      setInspectorOpen(true)
    } else {
      setPage(s => ({ ...s, showFooter: mode !== 'off', blocks: s.blocks.filter(b => b.type !== 'footer') }))
    }
  }

  // ── Tree-aware mutators (work on any block, top-level or nested) ─

  // Typing on the canvas or in a block's settings: one step per pause in
  // one field; a change to another field (a size, then a weight) is a step
  // of its own (editKey, shared/editHistory.js).
  function blockKey(id, next) { return editKey(id, findBlock(blocks, id)?.block, next) }
  function patch(id, data) {
    const before = findBlock(blocks, id)?.block
    setBlocks(arr => patchBlockData(arr, id, data), { merge: blockKey(id, before && { ...before, data }) })
  }
  function replace(id, next) { setBlocks(arr => treeReplace(arr, id, next), { merge: blockKey(id, next) }) }
  function remove(id) {
    const info = findBlock(blocks, id)
    if (!info) return
    const next = { ...hist.present, blocks: treeRemove(hist.present.blocks, id) }
    if (refusedByLock(hist.present, next)) return
    setHist(h => change(h, next))
    setDeleted({ present: next, label: BLOCK_BY_KEY[info.block.type]?.label || 'Block' })
    if (selectedId === id) { setSelectedId(null); setInspectorOpen(false) }
  }
  // The copy is selected, so its settings are the ones open next.
  function duplicate(id) {
    const info = findBlock(blocks, id)
    if (!info) return
    const copy = copyOfBlock(info.block)
    const cur = hist.present
    if (refusedByLock(cur, { ...cur, blocks: treeDuplicate(cur.blocks, id, copy) })) return
    setBlocks(arr => treeDuplicate(arr, id, copy))
    setSelectedId(copy.id)
  }
  // Move up and down step into and out of containers (step E2, stepMove()).
  function move(id, dir) {
    setBlocks(arr => stepMove(arr, id, dir))
  }
  // Move to (step E2): the page's start or end, or the end of a column or tab.
  function moveTo(id, key) {
    const target = moveTargets(blocks, id).find(t => t.key === key)
    if (target) setBlocks(arr => moveToTarget(arr, id, target))
  }
  function moveTargetsFor(id) {
    const containers = flattenBlocks(blocks).filter(b => b.type === 'columns' || b.type === 'tabs')
    return moveTargets(blocks, id).map(t => ({
      ...t,
      label: t.parent.kind === 'top'
        ? (t.at === 'start' ? 'Top of the page' : 'End of the page')
        : blockLabel(t.container).name + (containers.filter(c => c.type === t.container.type).length > 1
          ? ' ' + (containers.filter(c => c.type === t.container.type).indexOf(t.container) + 1) : '')
          + ' › ' + (t.container.type === 'tabs' ? tabName(t.slot, t.slotIndex) + ' tab' : 'Column ' + (t.slotIndex + 1))
          + (locked.has(t.container.id) ? ' (locked)' : ''),
    }))
  }
  // Select the Columns or Tabs block around a block (step E2).
  function selectParent(id) {
    const info = findBlock(blocks, id)
    if (info?.parent?.kind === 'column') setSelectedId(info.parent.blockId)
  }
  // The block's own switches (step E3): its name and hidden; locked only by
  // an owner or an admin, through the lock itself.
  function setFlags(id, flags) {
    setBlocks(arr => patchBlock(arr, id, b => {
      const n = { ...b, ...flags }
      for (const k of Object.keys(flags)) if (flags[k] == null || flags[k] === false || flags[k] === '') delete n[k]
      return n
    }))
  }
  function toggleLock(id) {
    if (!canLock) { setLockNote(true); return }
    const b = findBlock(blocks, id)?.block
    // A block inside a locked one is locked with it: only the outer one toggles.
    if (!b) return
    if (!b.locked && locked.has(id)) { setLockNote(true); return }
    setPage(s => ({ ...s, blocks: patchBlock(s.blocks, id, x => {
      const n = { ...x }
      if (x.locked) delete n.locked; else n.locked = true
      return n
    }) }), { lock: true })
  }
  function toggleHidden(id) {
    const b = findBlock(blocks, id)?.block
    if (b) setFlags(id, { hidden: !b.hidden })
  }
  function selectAndShow(id) {
    setSelectedId(id)
    const el = document.querySelector('.pcf-block[data-block-id="' + CSS.escape(id) + '"]')
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  // Add a block inside a column. Called from ColumnsCanvas.
  function addInColumn(parentRef, atIndex, key) {
    if (BLOCK_BY_KEY[key]?.isContainer) return
    const block = newBlock(key)
    const cur = hist.present
    if (refusedByLock(cur, { ...cur, blocks: insertAt(cur.blocks, parentRef, atIndex, block) })) return
    setBlocks(arr => insertAt(arr, parentRef, atIndex, block))
    setSelectedId(block.id)
    setInspectorOpen(true)
  }

  // Insert a new block immediately after (or, with before, before) `afterId`,
  // in whichever parent that block currently lives in: top-level or inside a
  // column or tab. Used by BlockShell's toolbar "Add block after" and "Add
  // block before" buttons (step E2).
  function insertAfter(afterId, key, before = false) {
    const info = findBlock(blocks, afterId)
    if (!info) return
    if (info.parent.kind === 'column' && BLOCK_BY_KEY[key]?.isContainer) return
    const block = newBlock(key)
    const cur = hist.present
    const add = arr => {
      const list = listForParent(arr, info.parent)
      const idx  = list.findIndex(b => b.id === afterId)
      return insertAt(arr, info.parent, idx === -1 ? list.length : idx + (before ? 0 : 1), block)
    }
    if (refusedByLock(cur, { ...cur, blocks: add(cur.blocks) })) return
    setBlocks(add)
    setSelectedId(block.id)
    setInspectorOpen(true)
  }
  function insertBefore(beforeId, key) { insertAfter(beforeId, key, true) }

  // ── Pictures dropped from the computer ─────────────────────
  // Onto an Image, Hero, Story or CTA strip block: that block's picture. Onto any
  // other block: a new Image block after it (at the end of the page when
  // dropped outside every block). Uploaded like an Upload button
  // (/website/upload, so they land in the Media library too).
  const [dropNote, setDropNote] = useState(null)   // { busy } | { error }
  async function dropFiles(files, e) {
    const el = document.elementsFromPoint(e.clientX, e.clientY).find(x => x.dataset?.blockId)
    const info = el ? findBlock(blocks, el.dataset.blockId) : null
    const patch = info && Object.hasOwn(PICTURE_PATCH, info.block.type) ? PICTURE_PATCH[info.block.type] : null
    const list = files.slice(0, 10)
    setDropNote({ busy: list.length > 1 ? `Adding ${list.length} pictures…` : 'Adding the picture…' })
    try {
      let after = info?.block.id || null
      for (let i = 0; i < list.length; i++) {
        if (i === 0 && patch) {
          const res = await uploadSiteImage(api, list[i], `website:${info.block.type === 'image' ? 'content' : info.block.type}`)
          const id = info.block.id
          setBlocks(arr => {
            const cur = findBlock(arr, id)
            return cur ? patchBlockData(arr, id, { ...cur.block.data, ...patch(res.url, cur.block.data) }) : arr
          })
          setSelectedId(id)
          continue
        }
        const res = await uploadSiteImage(api, list[i], 'website:content')
        const block = newBlock('image')
        block.data = { ...block.data, url: res.url }
        const prevId = after
        setBlocks(arr => {
          const where = prevId ? findBlock(arr, prevId) : null
          // No new Columns / Tabs inside a column; an image is fine anywhere.
          if (!where) return insertAt(arr, { kind: 'top' }, arr.length, block)
          const list = listForParent(arr, where.parent)
          const idx = list.findIndex(b => b.id === prevId)
          return insertAt(arr, where.parent, idx === -1 ? list.length : idx + 1, block)
        })
        after = block.id
        setSelectedId(block.id)
      }
      setDropNote(null)
    } catch (err) {
      setDropNote({ error: 'Couldn\'t add that picture: ' + (err?.body?.error || err?.message || 'upload failed') })
    }
  }
  const fileDrop = useFileDrop({
    disabled: !!dropNote?.busy,
    onFiles: dropFiles, onRefused: msg => setDropNote({ error: msg }),
  })

  // ── Templates ───────────────────────────────────────────────

  // A template is one step like any other change: the page shows it at once
  // and Save keeps it (Undo takes it back). Templates assume chrome is on — a
  // page previously set to "off" shouldn't silently stay hidden under the
  // freshly seeded header/footer.
  function applyTemplate(tpl) {
    const newBlocks = tpl.blocks.map(b => ({ id: crypto.randomUUID(), type: b.type, data: structuredClone(b.data) }))
    setPage(() => ({ blocks: newBlocks, showHeader: true, showFooter: true, style: templateStyle(tpl) }))
    setSelectedId(null)
    setInspectorOpen(false)
    setTemplatesOpen(false)
  }
  // The template's look: template_key and theme live on tenant_site, not on
  // per-venue website_config, so only the tenant home takes them. The theme
  // defaults are laid over the theme when shown and when saved
  // (templateLook()), keeping the operator's own settings where the template
  // has none.
  function templateStyle(tpl) {
    if (blocksField !== 'home_blocks') return null
    const out = {}
    const key = tpl.template_key || tpl.style_pack || null
    if (key) out.template_key = key
    if (tpl.theme_defaults) out.theme_defaults = tpl.theme_defaults
    return Object.keys(out).length ? out : null
  }

  // ── Render ──────────────────────────────────────────────────

  const pendingLook = useMemo(() => templateLook(pendingStyle, brandConfig?.theme), [pendingStyle, brandConfig])

  const nodeHandlers = {
    selectedId,
    onSelect:        (id) => setSelectedId(id),
    onPatch:         patch,
    onRemove:        remove,
    onDuplicate:     duplicate,
    onMove:          move,
    onOpenInspector: (id) => { setSelectedId(id); setInspectorOpen(true) },
    onAddInColumn:   addInColumn,
    onInsertAfter:   insertAfter,
    onInsertBefore:  insertBefore,
    onSelectParent:  selectParent,
    moveTargetsFor,
    onMoveTo:        moveTo,
    canStepFor:      (id, dir) => canStep(blocks, id, dir),
    lockedIds:       locked,
    // A template not yet saved: the header and footer preview its look too.
    config: pendingStyle ? { ...canvasConfig, ...pendingLook } : canvasConfig,
  }

  // The current style pack — picked via "Templates" button. Drives the
  // server-rendered header/footer/decorations on the live site.
  // Tenant's actual boxed-inset step values, so the inspector's per-block
  // override picker can show real values (e.g. "20px" / "5%") instead of
  // the generic 1-5 labels. ThemeFrame resolves the same theme for the
  // canvas CSS vars — this is a second, cheap resolve just for the array.
  // A template applied and not saved yet shows its look on the canvas.
  const shownBrand = useMemo(() => (pendingStyle ? { ...brandConfig, ...pendingLook } : brandConfig), [brandConfig, pendingStyle, pendingLook])
  const boxedSteps = useMemo(() => resolveTheme(shownBrand).boxedSteps, [shownBrand])
  // The theme's colours, for the Design tab's schemes and contrast check.
  const inspectorColours = useMemo(() => siteColours(shownBrand), [shownBrand])

  const templateKey = shownBrand?.template_key || 'classic'
  const TEMPLATE_LABELS = { classic: 'Classic', modern: 'Modern', onethai: 'Thai cafe' }
  const templateLabel = TEMPLATE_LABELS[templateKey] || templateKey
  const liveUrl = config?.subdomain_slug
    ? `https://${config.subdomain_slug}.macaroonie.com`
    : null

  const catalogValue = useMemo(() => {
    const venueSlug = config?.venue_id ? (venues.find(v => v.id === config.venue_id)?.slug || null) : null
    // This page's own address, so a link to it is checked against the blocks
    // being edited rather than the last saved ones (LinkPicker). An extra
    // page's is its path (/p/menus/lunch): pagePath() and locationPagePath().
    const currentPath = blocksField === 'home_blocks' ? '/'
      : blocksField === 'page_blocks' ? (venueSlug ? `/locations/${venueSlug}` : null)
      : !config?.slug ? null
      : config.kind === 'modal' ? `#modal/${config.slug}`
      : config.system_key ? null
      : venueSlug ? locationPagePath(venueSlug, config) : pagePath(config)
    return {
      currentBlocks: blocks,
      currentLabel,
      currentPath,
      homeBlocks:    blocksField === 'home_blocks' ? blocks : (effectiveTenantSite?.home_blocks || []),
      venueSlug,
      venueId:       config?.venue_id || null,
    }
  }, [blocks, blocksField, currentLabel, effectiveTenantSite, config, venues])

  return (
    <BlockAvailabilityContext.Provider value={availability}>
    <SiteNamesContext.Provider value={siteNames}>
    <LinkCatalogProvider value={catalogValue}>
    {/* Full screen edit mode covers the app sidebar and the website menu
        (z-[45]: over the AppShell burger at z-40, under modals at z-50):
        toolbar on top, then the page and the block settings side by side,
        each scrolling on its own. */}
    <div className={fullScreen
      ? 'fixed inset-0 z-[45] bg-muted flex flex-col gap-3 p-3'
      : 'space-y-3'}>
      {/* Top toolbar, with the saved elsewhere and save error notes in the
          same card, so they stay in view while the page scrolls. */}
      <div className={`border rounded-lg bg-background overflow-hidden ${fullScreen ? 'shrink-0' : 'sticky top-0 z-10'}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
        <div>
          <p className="text-sm font-semibold inline-flex items-center gap-1.5">
            <Layers className="w-4 h-4" /> Page builder
            <span className="ml-2 text-[11px] font-medium px-2 py-0.5 rounded bg-primary/10 text-primary">
              {templateLabel}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            {blockCount === 0
              ? (dirty ? 'No blocks · unsaved changes' : 'Empty — start from a template or add a block' + (canAsk ? ', or build it with ' + ASSISTANT_NAME + '.' : '.'))
              : `${blockCount} block${blockCount !== 1 ? 's' : ''}` + (dirty ? ' · unsaved changes' : ' · saved')}
            {liveUrl && (
              <> · <a href={liveUrl} target="_blank" rel="noopener"
                className="text-primary hover:underline inline-flex items-center gap-1">
                View live <ExternalLink className="w-3 h-3" />
              </a></>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center border rounded-md overflow-hidden" role="group" aria-label="Undo and redo">
            <button type="button" onClick={() => stepHistory(undo)} disabled={!canUndo(hist) || pepperWriting}
              aria-label="Undo" title="Undo (Ctrl+Z)" data-testid="builder-undo"
              className="inline-flex items-center justify-center w-12 h-12 touch-manipulation text-foreground hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent">
              <Undo2 className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => stepHistory(redo)} disabled={!canRedo(hist) || pepperWriting}
              aria-label="Redo" title="Redo (Ctrl+Shift+Z)" data-testid="builder-redo"
              className="inline-flex items-center justify-center w-12 h-12 border-l touch-manipulation text-foreground hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent">
              <Redo2 className="w-4 h-4" />
            </button>
          </div>
          <div className="inline-flex items-center border rounded-md overflow-hidden">
            <button type="button" onClick={() => setPreviewMode('desktop')}
              title="Desktop preview" aria-label="Desktop preview" aria-pressed={previewMode === 'desktop'}
              className={`inline-flex items-center justify-center w-12 h-12 touch-manipulation ${
                previewMode === 'desktop' ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent'}`}>
              <Monitor className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => setPreviewMode('mobile')}
              title="Mobile preview (approximate — narrows the box, doesn't change the browser viewport)"
              aria-label="Mobile preview" aria-pressed={previewMode === 'mobile'}
              className={`inline-flex items-center justify-center w-12 h-12 border-l touch-manipulation ${
                previewMode === 'mobile' ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent'}`}>
              <Smartphone className="w-4 h-4" />
            </button>
          </div>
          <button type="button" onClick={() => setOutlineOpen(!outlineOpen)} aria-pressed={outlineOpen}
            title="Outline: the page as a list, to select, move, hide and lock blocks" aria-label="Outline" data-testid="builder-outline-toggle"
            className={cn('inline-flex items-center gap-1.5 border rounded-md px-3 py-2 text-sm min-h-[48px] touch-manipulation',
              outlineOpen ? 'bg-primary/10 text-primary border-primary/40' : 'hover:bg-accent')}>
            <ListTree className="w-3.5 h-3.5" /> <span className="hidden 2xl:inline">Outline</span>
          </button>
          {canAsk && (
            <button type="button" onClick={() => setAskOpen(o => !o)} aria-expanded={askOpen} data-testid="page-pepper-open"
              title={ASSISTANT_NAME + ' adds, changes or styles blocks for you'}
              className={cn('inline-flex items-center gap-1.5 border rounded-md px-3 py-2 text-sm min-h-[48px] touch-manipulation',
                askOpen ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-accent')}>
              {pepperWriting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              Build with {ASSISTANT_NAME}
            </button>
          )}
          {showTemplates && (
            <button type="button" onClick={() => setTemplatesOpen(true)} disabled={pepperWriting}
              className="inline-flex items-center gap-1.5 border rounded-md px-3 py-2 text-sm hover:bg-accent min-h-[48px] touch-manipulation disabled:opacity-50">
              <Sparkles className="w-3.5 h-3.5" /> Templates
            </button>
          )}
          {dirty && (
            <button type="button" onClick={() => { setPage(() => baseline, { restore: true }); assist.close() }} disabled={pepperWriting}
              title="Back to the last save (Undo brings your changes back)"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground px-2 py-2 min-h-[48px] touch-manipulation">
              <RefreshCw className="w-3.5 h-3.5" /> Back to saved
            </button>
          )}
          <button type="button" onClick={() => setFullScreen(!fullScreen)}
            title={fullScreen ? 'Exit full screen' : 'Full screen: hide the menus while you edit'}
            className="inline-flex items-center gap-1.5 border rounded-md px-3 py-2 text-sm hover:bg-accent min-h-[48px] touch-manipulation">
            {fullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{fullScreen ? 'Exit full screen' : 'Full screen'}</span>
          </button>
          <button type="button" onClick={() => save.mutate(hist.present)} disabled={!dirty || save.isPending || pepperWriting}
            className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground rounded-md px-3 py-2 text-sm font-medium min-h-[48px] touch-manipulation disabled:opacity-50">
            {save.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save
          </button>
        </div>
      </div>

      {elsewhere && (
        <div role="alert" data-testid="builder-elsewhere"
          className="flex flex-wrap items-center gap-3 border-t border-amber-300 bg-amber-50 text-amber-900 px-4 py-2.5 text-sm">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1 min-w-[14rem]">
            This page was saved somewhere else (another tab, or someone else) while you were editing it.
            Load the saved page, or keep your changes: saving them then replaces the other version.
          </span>
          <button type="button" onClick={() => { setPage(() => elsewhere, { restore: true }); setBaseline(elsewhere); setElsewhere(null); setLoadSeq(n => n + 1) }}
            className="min-h-[48px] px-3 rounded-md border border-amber-400 bg-background font-medium touch-manipulation">
            Load the saved page
          </button>
          <button type="button" onClick={() => { setBaseline(elsewhere); setElsewhere(null) }}
            className="min-h-[48px] px-3 rounded-md border border-amber-400 bg-background font-medium touch-manipulation">
            Keep my changes
          </button>
        </div>
      )}
      {save.isError && (
        <p role="alert" className="border-t border-destructive/40 bg-destructive/5 text-destructive px-4 py-2.5 text-sm">
          Couldn&apos;t save the page: {save.error?.body?.error || save.error?.message || 'try again'}. Your changes are still here.
        </p>
      )}
      </div>

      {canAsk && (
        <div className={fullScreen ? 'shrink-0' : ''}>
          <PageAssistPanel assist={assist} blocks={blocks} open={askOpen} onClose={() => setAskOpen(false)}
            selected={selectedBlock} onPicture={putPicture} emptyPage={blocks.length === 0} />
        </div>
      )}

      {/* Header/footer mode — shared default, custom for this page, or off.
          See setHeaderMode/setFooterMode above. Not for a modal (pageKind). */}
      {pageKind !== 'modal' && (
        <div className={`flex flex-wrap items-center gap-x-6 gap-y-2 border rounded-lg bg-background px-4 py-2.5 ${fullScreen ? 'shrink-0' : ''}`}>
          <ChromeModePicker label="Header" mode={headerMode} onChange={setHeaderMode} disabled={pepperWriting} />
          <ChromeModePicker label="Footer" mode={footerMode} onChange={setFooterMode} disabled={pepperWriting} />
        </div>
      )}

      {/* Canvas + Inspector */}
      <div className={fullScreen ? 'flex gap-3 flex-1 min-h-0' : 'flex gap-3 items-start'}>
        {/* isolate: the blocks' own layers (toolbars, handles, the Hidden and
            Locked marks) stay under the builder's sticky toolbar. */}
        <div className={`relative flex-1 min-w-0 border rounded-lg isolate ${fullScreen ? 'bg-background overflow-y-auto' : 'bg-muted/30'}`}
          aria-busy={pepperWriting || undefined}>
          {pepperWriting && (
            // Read only while Pepper works: a change made now would drop its answer.
            // Above the blocks' own toolbars, handles and inserters (z 20 to 25).
            <div className="absolute inset-0 z-[40] bg-background/40 cursor-wait" data-testid="page-pepper-busy" />
          )}
          <div
            // inert while Pepper works: no tap, key or Tab reaches the blocks.
            inert={pepperWriting ? '' : undefined}
            onClick={() => { setSelectedId(null); setInspectorOpen(false) }}
            onDragStart={noImageDrag} {...fileDrop.dropProps} data-testid="page-canvas"
            className={cn(previewMode === 'mobile' ? 'px-4 py-6 flex justify-center' : 'px-12 py-6',
              fileDrop.over && 'ring-4 ring-inset ring-primary/50 bg-primary/5 rounded-lg')}
          >
            {/* data-preview: blocks that lay out on their own width (Columns
                stacking, shared/columnsBlock.js) do so in the mobile preview. */}
            <div data-preview={previewMode} data-testid="preview-box" className={previewMode === 'mobile'
              ? 'w-[390px] max-w-full bg-background rounded-[24px] border shadow-sm overflow-hidden'
              : 'w-full'}>
            <PreviewModeContext.Provider value={previewMode}>
            <ThemeFrame config={shownBrand}>
              {blocks.length === 0 ? (
                <div className="py-12">
                  <BlockInserter mode="empty" onPick={(k) => addTop(k, 0)} />
                </div>
              ) : (
                <>
                  <DndContext sensors={sensors} collisionDetection={closestCorners}
                    onDragStart={() => setDragging(true)}
                    onDragCancel={() => setDragging(false)}
                    onDragEnd={e => { setDragging(false); handleAnyDragEnd(e) }}>
                    <SortableContext id="top" items={blocks.map(b => b.id)} strategy={verticalListSortingStrategy}>
                      <BlockInserter onPick={(k) => addTop(k, 0)} />
                      {blocks.map((block, i) => (
                        <div key={block.id}>
                          <BlockNode
                            block={block}
                            parent={{ kind: 'top' }}
                            index={i}
                            siblingCount={blocks.length}
                            {...nodeHandlers}
                          />
                          <BlockInserter onPick={(k) => addTop(k, i + 1)} />
                        </div>
                      ))}
                    </SortableContext>
                  </DndContext>
                  {/* Always-visible inserter after the last block.
                      The hover-revealed 24px strips between blocks are easy to
                      miss — especially the trailing one, which sits inside the
                      canvas's bottom padding. This persistent CTA makes "add
                      another block" obvious. */}
                  <div className="pt-2">
                    <BlockInserter mode="empty" label="Add another block"
                      onPick={(k) => addTop(k, blocks.length)} />
                  </div>
                </>
              )}
            </ThemeFrame>
            </PreviewModeContext.Provider>
            </div>
          </div>
        </div>

        {/* The outline and the block's settings share one column on the
            right, the outline on top, so the canvas keeps its width (step E3). */}
        {(outlineOpen || (inspectorOpen && selectedBlock)) && (
        <div data-testid="builder-side" aria-busy={pepperWriting || undefined} inert={pepperWriting ? '' : undefined} className={cn('flex flex-col gap-3 w-[340px] shrink-0 min-h-0',
          fullScreen ? 'h-full relative' : 'max-h-[calc(100vh-180px)] sticky top-0')}>
        {pepperWriting && (
          // Read only while Pepper works, as the canvas is.
          <div className="absolute inset-0 z-30 bg-background/40 cursor-wait rounded-lg" data-testid="page-pepper-busy-side" />
        )}
        {outlineOpen && (
          <Outline blocks={blocks} selectedId={selectedId} lockedIds={locked} canLock={canLock}
            onSelect={selectAndShow} onToggleHidden={toggleHidden} onToggleLock={toggleLock}
            onDragStart={() => setDragging(true)} onDragCancel={() => setDragging(false)}
            onDragEnd={e => { setDragging(false); handleAnyDragEnd(e) }}
            onClose={() => setOutlineOpen(false)} shared={!!(inspectorOpen && selectedBlock)} />
        )}
        {inspectorOpen && selectedBlock && (
          <BlockInspector
            block={selectedBlock}
            nested={findBlock(blocks, selectedBlock.id)?.parent?.kind === 'column'}
            onChange={(next) => replace(selectedBlock.id, next)}
            onFlags={(flags) => setFlags(selectedBlock.id, flags)}
            onToggleLock={() => toggleLock(selectedBlock.id)}
            locked={locked.has(selectedBlock.id)}
            canLock={canLock}
            onClose={() => setInspectorOpen(false)}
            onJumpTo={onJumpTo}
            boxedSteps={boxedSteps}
            colours={inspectorColours}
          />
        )}
        </div>
        )}
      </div>

      {(fileDrop.over || dropNote) && (
        <div role="status" data-testid="drop-note"
          className={`fixed bottom-20 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] rounded-lg shadow-lg px-4 py-2.5 text-sm flex items-center gap-2 ${
            dropNote?.error ? 'bg-destructive text-destructive-foreground' : 'bg-foreground text-background'}`}>
          {dropNote?.busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
          <span>{dropNote?.error || dropNote?.busy || 'Drop onto an Image, Hero or Story block to use it there, onto any other block to add an Image block after it.'}</span>
          {dropNote?.error && (
            <button type="button" onClick={() => setDropNote(null)} aria-label="Close" className="w-8 h-8 -mr-2 flex items-center justify-center rounded touch-manipulation"><X className="w-4 h-4" /></button>
          )}
        </div>
      )}

      {/* Read out when a block is deleted (always in the page, so a screen
          reader hears the change). */}
      <div role="status" className="sr-only">
        {deleted && hist.present === deleted.present ? `${deleted.label} block deleted. Undo is at the bottom of the screen.` : ''}
      </div>
      {deleted && hist.present === deleted.present && (
        <div data-testid="block-deleted"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] rounded-lg shadow-lg bg-foreground text-background pl-4 pr-1 py-1 text-sm flex items-center gap-3">
          <span>{deleted.label} block deleted</span>
          <button type="button" onClick={() => { stepHistory(undo); setDeleted(null) }} disabled={pepperWriting}
            className="min-h-[48px] px-4 rounded-md font-semibold underline underline-offset-2 touch-manipulation disabled:opacity-50">
            Undo
          </button>
          <button type="button" onClick={() => setDeleted(null)} aria-label="Close this note"
            className="w-12 h-12 flex items-center justify-center rounded-md touch-manipulation">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {lockNote && (
        <div role="status" data-testid="lock-note"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] rounded-lg shadow-lg bg-foreground text-background pl-4 pr-1 py-1 text-sm flex items-center gap-3">
          <Lock className="w-4 h-4 shrink-0" />
          <span>{canLock
            ? 'That block is locked. Unlock it first (its Advanced tab, or the outline).'
            : 'That block is locked: only an owner or an admin can change it or unlock it.'}</span>
          <button type="button" onClick={() => setLockNote(false)} aria-label="Close this note"
            className="w-12 h-12 flex items-center justify-center rounded-md touch-manipulation">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {selectedBlock && !inspectorOpen && (
        <div className="fixed bottom-6 right-6 z-40">
          <button type="button" onClick={() => setInspectorOpen(true)}
            className="inline-flex items-center gap-2 bg-foreground text-background rounded-full px-4 min-h-[48px] text-sm shadow-lg hover:opacity-90 touch-manipulation">
            <Layers className="w-4 h-4" /> Open settings
          </button>
        </div>
      )}

      {templatesOpen && (
        <TemplatePickerModal onClose={() => setTemplatesOpen(false)} onApply={applyTemplate} replacing={blocks.length} />
      )}
    </div>
    </LinkCatalogProvider>
    </SiteNamesContext.Provider>
    </BlockAvailabilityContext.Provider>
  )
}

// ─────────────────────────────────────────────────────────────

/** The page's templates. With blocks on the page already, picking one asks
 *  first (on the page, no browser pop-up): it replaces them all. */
function TemplatePickerModal({ onClose, onApply, replacing = 0 }) {
  const [picked, setPicked] = useState(null)
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="template-picker-title"
        className="bg-background rounded-xl shadow-2xl w-full max-w-3xl max-h-[85vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}>
        <div className="px-5 h-14 border-b flex items-center justify-between">
          <h2 id="template-picker-title" className="font-semibold text-sm">Start from a template</h2>
          <button type="button" onClick={onClose} aria-label="Close the templates" title="Close the templates"
            className="w-12 h-12 inline-flex items-center justify-center rounded hover:bg-accent touch-manipulation"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-2 gap-3">
          {PAGE_TEMPLATES.map(t => (
            <button key={t.key} type="button" onClick={() => (replacing > 0 ? setPicked(t) : onApply(t))}
              className={cn('text-left border rounded-lg p-4 hover:border-primary hover:shadow-sm touch-manipulation', picked?.key === t.key && 'border-primary ring-2 ring-primary/30')}>
              <div className="flex items-start justify-between gap-2 mb-1">
                <p className="text-sm font-semibold">{t.label}</p>
                {t.style_pack && (
                  <span className="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded bg-primary/10 text-primary shrink-0">
                    {t.style_pack}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground mb-3">{t.description}</p>
              <div className="flex flex-wrap gap-1">
                {t.blocks.length === 0
                  ? <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">empty</span>
                  : t.blocks.map((b, i) => (
                    <span key={i} className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-mono">
                      {b.type}
                    </span>
                  ))}
              </div>
            </button>
          ))}
        </div>
        {picked && (
          <div className="border-t px-5 py-3 flex flex-wrap items-center gap-2 bg-destructive/5" data-testid="template-replace-confirm">
            <p className="flex-1 min-w-[200px] text-sm">
              Replace all {replacing} block{replacing !== 1 ? 's' : ''} on this page with the &quot;{picked.label}&quot; template?
            </p>
            <button type="button" onClick={() => onApply(picked)}
              className="min-h-[48px] px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation">Replace them</button>
            <button type="button" onClick={() => setPicked(null)}
              className="min-h-[48px] px-4 rounded-md border text-sm touch-manipulation hover:bg-muted">Cancel</button>
          </div>
        )}
      </div>
    </div>
  )
}

// Compact 3-way segmented control for header/footer mode. See
// setHeaderMode/setFooterMode in PageBuilder for what each option does.
const CHROME_MODES = [
  { value: 'default', label: 'Site default' },
  { value: 'custom',  label: 'Custom here' },
  { value: 'off',     label: 'Off' },
]

function ChromeModePicker({ label, mode, onChange, disabled = false }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs font-medium text-muted-foreground w-12 shrink-0">{label}</span>
      <div className="inline-flex items-center border rounded-md overflow-hidden">
        {CHROME_MODES.map((m, i) => (
          <button key={m.value} type="button" onClick={() => onChange(m.value)} disabled={disabled}
            aria-pressed={mode === m.value}
            className={`text-xs px-3 min-h-[48px] touch-manipulation disabled:opacity-50 ${i > 0 ? 'border-l' : ''} ${
              mode === m.value ? 'bg-primary/10 text-primary font-medium' : 'text-muted-foreground hover:bg-accent'}`}>
            {m.label}
          </button>
        ))}
      </div>
    </div>
  )
}
