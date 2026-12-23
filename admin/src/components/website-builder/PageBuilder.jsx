// src/components/website-builder/PageBuilder.jsx
//
// Block-based page composition for tenant websites — Gutenberg / Editor.js
// style canvas. Top-level blocks AND nested blocks (inside Columns) share
// one selection model, one set of mutators (see ./blockTree.js), and one
// recursive node renderer (./canvas/BlockNode).

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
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
import { Check as Tick, LayoutTemplate, List, Loader2, Lock, Monitor, Plus, Redo2, Smartphone, Sparkles, Undo2, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { lockedIds as lockedIdsOf, lockedChanges } from '@shared/blockLocks.js'
import { useGoTo } from './goTo'
import { LIST_PX, usePagesShell } from './pages/shell'
import { Outline, tabName } from './Outline'
import { blockLabel } from './blockLabel'
import { cn } from '@/lib/utils'
import { Btn, EmptyPage, IconBtn, Note, Segmented, errorText } from '@/components/kit'
import { answersNow, saveState } from '@/components/kit/rules'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { siteHost } from '@/components/website/websiteWords'
import { newBlock, BLOCK_BY_KEY } from './blockRegistry'
import { deletedSays, lockedSays, pageSays, refusedSays, saveSays } from './builderWords'
import { BlockPicker, PickTile } from './BlockPicker'
import { MorePanel, ReadyMadePages } from './BuilderMore'
import { ThemeFrame }     from './canvas/ThemeFrame'
import { resolveTheme }   from './canvas/themeResolver'
import { BlockInserter, BlockAvailabilityContext, offeredBlocks } from './canvas/BlockInserter'
import { BlockBarContext } from './canvas/BlockShell'
import { useVoucherShop } from './canvas/voucherBlocks'
import { BlockInspector } from './canvas/BlockInspector'
import { BlockNode }      from './canvas/BlockNode'
import { LinkCatalogProvider } from './LinkPicker'
import { SiteNamesContext, useWebsiteNames } from './siteNames'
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
const NO_SHELL = {}

// The builder's width from which the settings stand beside the page; narrower, they lie over its right side.
const BESIDE_PX = 860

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

// A block's box on the page.
const blockBox = id => document.querySelector('.pcf-block[data-block-id="' + CSS.escape(id) + '"]')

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
  const { canManage: canManageSite, loaded: permLoaded, isOwnerOrAdmin: canLock } = usePermission('website')
  // Someone who can look and not change sees the page with nothing to change it with.
  const readOnly = permLoaded && !canManageSite
  // The Add a block window: { nested, onPick } while it is open, or null.
  const [picker, setPicker] = useState(null)
  const availability = useMemo(() => ({
    hidden:   [...(pdfMenusOn ? [] : ['menu_pdfs']), ...(vouchersOn ? [] : ['voucher_shop', 'voucher_balance'])],
    pdfMenus: { venueId: menuVenueId, on: pdfMenusOn },
    readOnly,
    openPicker: setPicker,
  }), [pdfMenusOn, menuVenueId, vouchersOn, readOnly])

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
  const [moreOpen, setMoreOpen] = useState(false)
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
  // Leaving asks first (the menu, another page, a reload, a closed tab).
  useUnsavedWork(dirty)
  // Keys, except while typing in a box or in text on the page (the box's own
  // keys work), while a dialog or picker is open over the builder, and while
  // a block is being moved by the keyboard:
  //   Ctrl+Z (Cmd+Z) undo; Ctrl+Shift+Z (Cmd+Shift+Z) and Ctrl+Y redo
  //   with a block selected (step E2): Delete or Backspace deletes it,
  //   Ctrl+D (Cmd+D) duplicates it, Alt+Up and Alt+Down move it a step,
  //   Escape closes its settings, then lets it go.
  const keys = useRef(null)
  keys.current = { selectedId, inspectorOpen, remove, duplicate, move, stepHistory, readOnly }
  const [dragging, setDragging] = useState(false)
  const draggingRef = useRef(false)
  draggingRef.current = dragging
  useEffect(() => {
    function onKey(e) {
      if (draggingRef.current || keys.current.readOnly) return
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
  const [deleted, setDeleted] = useState(null)   // { present, says }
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
      const el = blockBox(goToBlock)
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
  // What was sent is the baseline the moment it is saved, so `dirty` alone
  // says whether anything typed since (also while it was saving) isn't kept.
  const saved = saveState({ dirty, isPending: save.isPending, isSuccess: false, failed: save.isError && dirty })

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

  // A block just added is selected with its settings open, and in view. A
  // tap that lands on the page right after is the second of a double tap on
  // the window that was over it: it picks nothing.
  // Counted from when the page has been drawn, which a slow tablet takes a while over.
  const settled = useRef(0)
  const stillSettling = () => !answersNow(settled.current, Date.now())
  function settle() {
    settled.current = Infinity
    const drawn = () => { if (settled.current === Infinity) settled.current = Date.now() }
    requestAnimationFrame(() => requestAnimationFrame(drawn))
    setTimeout(drawn, 1500)
  }
  function bringIntoView(id, behavior = 'smooth') {
    setTimeout(() => {
      const el = blockBox(id)
      const r = el?.getBoundingClientRect()
      if (r && (r.top < 200 || r.bottom > window.innerHeight - 80)) {
        el.scrollIntoView({ block: r.height > window.innerHeight * 0.55 ? 'start' : 'center', behavior })
      }
    }, 80)
  }
  function added(block) {
    settle()
    setSelectedId(block.id)
    setInspectorOpen(true)
    bringIntoView(block.id)
  }
  // The other view is taller or shorter: the block being worked on stays on the screen.
  function showOn(mode) {
    setPreviewMode(mode)
    if (selectedId) bringIntoView(selectedId, 'auto')
  }
  function addTop(key, atIndex) {
    const block = newBlock(key)
    setBlocks(arr => insertAt(arr, { kind: 'top' }, atIndex, block))
    added(block)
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
      setMoreOpen(false)
      added(block)
    } else {
      setPage(s => ({ ...s, showHeader: mode !== 'off', blocks: s.blocks.filter(b => b.type !== 'header') }))
    }
  }

  function setFooterMode(mode) {
    if (mode === 'custom') {
      if (blocks.some(b => b.type === 'footer')) { setPage(s => ({ ...s, showFooter: true })); return }
      const block = newBlock('footer')
      setPage(s => ({ ...s, showFooter: true, blocks: [...s.blocks, block] }))
      setMoreOpen(false)
      added(block)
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
    setDeleted({ present: next, says: deletedSays(blockLabel(info.block).name) })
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
    settle()
    setSelectedId(copy.id)
    bringIntoView(copy.id)
  }
  // Move up and down step into and out of containers (step E2, stepMove()).
  // The page scrolls with it, so the block and its tools stay where they were.
  function move(id, dir) {
    keepInPlace(id)
    setBlocks(arr => stepMove(arr, id, dir))
  }
  function keepInPlace(id) {
    const before = blockBox(id)?.getBoundingClientRect().top
    if (before == null) return
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = blockBox(id)
      let box = el?.parentElement
      while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement
      if (box) box.scrollTop += el.getBoundingClientRect().top - before
    }))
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
          + ', ' + (t.container.type === 'tabs' ? 'behind ' + tabName(t.slot, t.slotIndex) : 'column ' + (t.slotIndex + 1))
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
    blockBox(id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  // Add a block inside a column. Called from ColumnsCanvas.
  function addInColumn(parentRef, atIndex, key) {
    if (BLOCK_BY_KEY[key]?.isContainer) return
    const block = newBlock(key)
    const cur = hist.present
    if (refusedByLock(cur, { ...cur, blocks: insertAt(cur.blocks, parentRef, atIndex, block) })) return
    setBlocks(arr => insertAt(arr, parentRef, atIndex, block))
    added(block)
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
    added(block)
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
    setDropNote({ busy: list.length > 1 ? 'Adding ' + list.length + ' pictures' : 'Adding the picture' })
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
      setDropNote({ error: 'That picture wasn\'t added: ' + (err?.body?.error || err?.message || 'try again') })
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
    onSelect:        (id) => { if (!stillSettling()) setSelectedId(id) },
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

  // Tenant's actual boxed-inset step values, so the inspector's per-block
  // override picker can show real values (e.g. "20px" / "5%") instead of
  // the generic 1-5 labels. ThemeFrame resolves the same theme for the
  // canvas CSS vars — this is a second, cheap resolve just for the array.
  // A template applied and not saved yet shows its look on the canvas.
  const shownBrand = useMemo(() => (pendingStyle ? { ...brandConfig, ...pendingLook } : brandConfig), [brandConfig, pendingStyle, pendingLook])
  const boxedSteps = useMemo(() => resolveTheme(shownBrand).boxedSteps, [shownBrand])
  // The theme's colours, for the Design tab's schemes and contrast check.
  const inspectorColours = useMemo(() => siteColours(shownBrand), [shownBrand])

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

  // ── The builder's own measures ─────────────────────────────
  // What the bar covers of the page (the tools and the settings start under
  // it), how wide the builder is (a tablet beside the menus has no room for
  // the settings beside the page: they lie over its right side, so the page
  // keeps its width) and how tall the settings can be.
  const barRef = useRef(null)
  const rowRef = useRef(null)
  const [size, setSize] = useState({ bar: 64, width: 1200, view: 700, pad: 0 })
  // Whether the bar is held at the top, the page scrolled under it.
  const [stuck, setStuck] = useState(false)
  useLayoutEffect(() => {
    const bar = barRef.current, row = rowRef.current
    if (!bar || !row || typeof ResizeObserver === 'undefined') return
    let scroller = row.parentElement
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
    // pad: a sticky box stops at the scroller's padding, so the page would
    // show in a strip above the bar.
    const pad = scroller ? parseFloat(getComputedStyle(scroller).paddingTop) || 0 : 0
    const read = () => {
      const next = { bar: Math.round(bar.offsetHeight), width: Math.round(row.offsetWidth), view: Math.round((scroller || document.documentElement).clientHeight), pad }
      setSize(s => (Object.keys(next).every(k => s[k] === next[k]) ? s : next))
    }
    const onScroll = () => setStuck(!!scroller && bar.getBoundingClientRect().top <= scroller.getBoundingClientRect().top + 1 && scroller.scrollTop > 0)
    read()
    onScroll()
    scroller?.addEventListener('scroll', onScroll, { passive: true })
    const ro = new ResizeObserver(read)
    ro.observe(bar)
    ro.observe(row)
    if (scroller) ro.observe(scroller)
    return () => { ro.disconnect(); scroller?.removeEventListener('scroll', onScroll) }
  }, [fullScreen])
  const narrow = size.width < (canAsk ? 1080 : 940)
  const over = size.width < BESIDE_PX
  const [canvasEl, setCanvasEl] = useState(null)
  const barTop = fullScreen ? 0 : size.bar - size.pad
  const blockBar = useMemo(() => ({ host: canvasEl, top: barTop }), [canvasEl, barTop])

  const pageName = currentLabel !== 'This page' ? currentLabel
    : blocksField === 'home_blocks' ? 'Home'
    : (blocksField === 'page_blocks' && venues.find(v => v.id === config?.venue_id)?.name) || currentLabel
  // An extra page's name is above the bar already (PageEditor), until it scrolls away.
  const showName = fullScreen || stuck || blocksField !== 'blocks'
  const hiddenCount = flattenBlocks(blocks).filter(b => b.hidden).length
  // The home page's builder: the website itself, at the address that always works.
  const host = blocksField === 'home_blocks' ? siteHost(config) : null
  const liveUrl = host ? 'https://' + host : null
  const readyMade = showTemplates && pageKind !== 'modal'
  const askPepper = () => { setPicker(null); setAskOpen(true) }
  // The other ways to start, first in the Add a block window and on an empty page.
  const pepperWay = canAsk && { key: 'pepper', icon: Sparkles, title: 'Ask ' + ASSISTANT_NAME, line: 'Say what you want, and ' + ASSISTANT_NAME + ' adds it for you to check.', go: askPepper }
  const readyWay = readyMade && { key: 'ready', icon: LayoutTemplate, title: 'Start from a ready-made page', line: 'It is laid out already: change the words and the pictures.', go: () => { setPicker(null); setTemplatesOpen(true) } }
  const firstWay = { key: 'block', icon: Plus, title: 'Add a first block', line: 'One at a time: a welcome banner, your menu, your opening hours.', go: () => setPicker({ nested: false, onPick: k => addTop(k, 0) }) }
  const settingsOpen = inspectorOpen && !!selectedBlock && !readOnly
  const sideOpen = outlineOpen || settingsOpen
  // No room for the pages, the page and its settings: the list of pages makes
  // way until they close. Measured as if it were there, so it doesn't come
  // and go by itself.
  const { hideList, listAway } = usePagesShell() || NO_SHELL
  const crowded = sideOpen && !fullScreen && size.width - (listAway ? LIST_PX : 0) < BESIDE_PX
  useEffect(() => {
    hideList?.(crowded)
    return () => hideList?.(false)
  }, [crowded, hideList])

  return (
    <BlockAvailabilityContext.Provider value={availability}>
    <SiteNamesContext.Provider value={siteNames}>
    <LinkCatalogProvider value={catalogValue}>
    {/* Full screen covers the app's menu and the website's own (z-[45]: under
        windows at z-50): the bar on top, then the page and the settings side
        by side, each scrolling on its own. */}
    <div className={fullScreen
      // kit-ok: the builder itself, over the menus
      ? 'fixed inset-0 z-[45] bg-background flex flex-col px-4 pb-3'
      : ''}>
      <div ref={barRef} data-testid="builder-bar" className={cn('bg-background z-30', fullScreen ? 'shrink-0' : 'sticky')} style={fullScreen ? undefined : { top: -size.pad }}>
        <div className="flex flex-wrap items-center gap-2 py-2">
          <div className="order-1 flex-1 min-w-[9rem]">
            {showName && <p className="text-lg font-extrabold leading-tight truncate" data-testid="builder-page">{pageName}</p>}
            <p className="text-sm text-muted-foreground truncate" data-testid="builder-says">
              {pageSays({ count: blockCount, hidden: hiddenCount, writing: pepperWriting ? ASSISTANT_NAME : null })}
            </p>
          </div>
          <div className={cn('flex flex-wrap items-center gap-2', narrow ? 'order-3 basis-full' : 'order-2')}>
            <Segmented label="See the page as on" value={previewMode} onChange={showOn}
              options={[{ value: 'desktop', label: 'Computer', icon: Monitor, testid: 'view-desktop' }, { value: 'mobile', label: 'Phone', icon: Smartphone, testid: 'view-mobile' }]} />
            <Btn onClick={() => setOutlineOpen(!outlineOpen)} aria-pressed={outlineOpen} data-testid="builder-outline-toggle" className={cn(outlineOpen && 'bg-accent')}>
              <List className="w-4 h-4" /> Blocks
            </Btn>
            {canAsk && (
              <Btn onClick={() => setAskOpen(o => !o)} aria-expanded={askOpen} data-testid="page-pepper-open" className={cn(askOpen && 'bg-accent')}>
                {pepperWriting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Ask {ASSISTANT_NAME}
              </Btn>
            )}
            {fullScreen && <Btn onClick={() => setFullScreen(false)}>Leave full screen</Btn>}
            <MorePanel open={moreOpen} setOpen={setMoreOpen} disabled={pepperWriting} readOnly={readOnly}
              header={headerMode} footer={footerMode} onHeader={setHeaderMode} onFooter={setFooterMode} chrome={pageKind !== 'modal'}
              onReadyMade={readyMade ? () => setTemplatesOpen(true) : null}
              onBack={dirty ? () => { setPage(() => baseline, { restore: true }); assist.close() } : null}
              fullScreen={fullScreen} onFullScreen={setFullScreen} liveUrl={liveUrl} />
          </div>
          {!readOnly && (
            <div className={cn('flex items-center gap-3', narrow ? 'order-2' : 'order-3')}>
              <span className="inline-flex" role="group" aria-label="Undo and redo">
                <IconBtn icon={Undo2} label="Undo" onClick={() => stepHistory(undo)} disabled={!canUndo(hist) || pepperWriting} data-testid="builder-undo" className="text-foreground" />
                <IconBtn icon={Redo2} label="Redo" onClick={() => stepHistory(redo)} disabled={!canRedo(hist) || pepperWriting} data-testid="builder-redo" className="text-foreground" />
              </span>
              <span role="status" data-testid="builder-saved" data-state={saved}
                className={cn('text-sm font-medium inline-flex items-center gap-1',
                  saved === 'failed' ? 'text-red-700' : saved === 'unsaved' ? 'text-amber-800' : saved === 'saving' ? 'text-muted-foreground' : 'text-emerald-700')}>
                {(saved === 'saved' || saved === 'none') && <Tick className="w-4 h-4" />}{saveSays(saved)}
              </span>
              <Btn kind="main" busy={save.isPending} disabled={!dirty || pepperWriting} onClick={() => save.mutate(hist.present)} data-testid="builder-save">Save</Btn>
            </div>
          )}
        </div>
        {elsewhere && (
          <Note className="mb-2 flex flex-wrap items-center gap-2" testid="builder-elsewhere">
            <p role="alert" className="flex-1 basis-[24rem]">
              This page was saved somewhere else while you were editing it, in another tab or by someone else.
              Load that page (Undo brings yours back), or keep yours: saving it then takes the other one&apos;s place.
            </p>
            <Btn className="text-foreground" onClick={() => { setPage(() => elsewhere, { restore: true }); setBaseline(elsewhere); setElsewhere(null); setLoadSeq(n => n + 1) }}>Load the saved page</Btn>
            <Btn className="text-foreground" onClick={() => { setBaseline(elsewhere); setElsewhere(null) }}>Keep my changes</Btn>
          </Note>
        )}
        {saved === 'failed' && (
          <Note tone="late" className="mb-2" testid="builder-refused"><span role="alert">{refusedSays(errorText(save.error))}</span></Note>
        )}
      </div>

      {canAsk && (
        <div className={cn('mb-3 empty:hidden', fullScreen && 'shrink-0 max-h-[45vh] overflow-y-auto')}>
          <PageAssistPanel assist={assist} blocks={blocks} open={askOpen} onClose={() => setAskOpen(false)}
            selected={selectedBlock} onPicture={putPicture} emptyPage={blocks.length === 0} />
        </div>
      )}

      {/* The page and, beside it, the list of blocks and the settings. */}
      <div ref={rowRef} className={fullScreen ? 'flex gap-3 flex-1 min-h-0' : 'flex gap-3 items-start'}>
        {/* isolate: the blocks' own layers (tools, handles, the Hidden and
            Locked marks) stay under the builder's bar. */}
        <div className={cn('relative flex-1 min-w-0 rounded-xl border isolate bg-ground', fullScreen && 'overflow-y-auto')}
          aria-busy={pepperWriting || undefined}>
          {pepperWriting && (
            // Read only while Pepper works: a change made now would drop its answer.
            // Above the blocks' own tools, handles and "+" (z 20 to 30).
            <div className="absolute inset-0 z-[40] bg-background/40 cursor-wait" data-testid="page-pepper-busy" />
          )}
          <div
            ref={setCanvasEl}
            // inert while Pepper works, and for View (words on the page would
            // take typing): no tap, key or Tab reaches the blocks.
            inert={pepperWriting || readOnly ? '' : undefined}
            onClick={() => { if (stillSettling()) return; setSelectedId(null); setInspectorOpen(false) }}
            onDragStart={noImageDrag} {...fileDrop.dropProps} data-testid="page-canvas"
            // With the settings over its right side, what adds a block keeps to the left.
            style={over && sideOpen ? { '--plus-at': '22%', '--add-at': 'flex-start' } : undefined}
            // The margins hold the blocks' tools (canvas/BlockShell.jsx) and add
            // up to 96 px: the page is drawn that much narrower than its box.
            className={cn('relative min-h-[340px]', previewMode === 'mobile' ? 'px-4 py-6 flex justify-center items-start' : 'pl-[76px] pr-5 py-6',
              fileDrop.over && 'ring-4 ring-inset ring-foreground/50 rounded-xl')}
          >
            {/* data-preview: blocks that lay out on their own width (Columns
                stacking, shared/columnsBlock.js) do so in the phone view. */}
            <div data-preview={previewMode} data-testid="preview-box" className={previewMode === 'mobile'
              ? 'w-[390px] max-w-full bg-background rounded-[24px] border shadow-sm overflow-hidden'
              : 'w-full'}>
            {blocks.length === 0 ? (
              readOnly ? <EmptyPage icon={LayoutTemplate} title="Nothing on this page yet" /> : (
                <div className="rounded-xl bg-background p-4 sm:p-6 space-y-4" data-testid="builder-start">
                  <div>
                    <h2 className="text-lg font-extrabold">Nothing on this page yet</h2>
                    <p className="text-sm text-muted-foreground">Pick a way to start. You can change everything afterwards, and guests see nothing until you publish.</p>
                  </div>
                  <div className="grid gap-2 max-w-2xl">
                    {[readyWay, pepperWay, firstWay].filter(Boolean).map(x => <PickTile key={x.key} icon={x.icon} title={x.title} line={x.line} onClick={x.go} testid={'start-' + x.key} />)}
                  </div>
                </div>
              )
            ) : (
            <PreviewModeContext.Provider value={previewMode}>
            <BlockBarContext.Provider value={blockBar}>
            <ThemeFrame config={shownBrand}>
              <DndContext sensors={sensors} collisionDetection={closestCorners}
                onDragStart={() => setDragging(true)}
                onDragCancel={() => setDragging(false)}
                onDragEnd={e => { setDragging(false); handleAnyDragEnd(e) }}>
                <SortableContext id="top" items={blocks.map(b => b.id)} strategy={verticalListSortingStrategy}>
                  <BlockInserter onPick={(k) => addTop(k, 0)} near={selectedId === blocks[0].id} />
                  {blocks.map((block, i) => (
                    <div key={block.id}>
                      <BlockNode
                        block={block}
                        parent={{ kind: 'top' }}
                        index={i}
                        siblingCount={blocks.length}
                        {...nodeHandlers}
                      />
                      <BlockInserter onPick={(k) => addTop(k, i + 1)} near={!!selectedId && (selectedId === block.id || selectedId === blocks[i + 1]?.id)} />
                    </div>
                  ))}
                </SortableContext>
              </DndContext>
              {!readOnly && (
                <div className="pt-2">
                  <BlockInserter mode="empty" label="Add another block"
                    onPick={(k) => addTop(k, blocks.length)} />
                </div>
              )}
            </ThemeFrame>
            </BlockBarContext.Provider>
            </PreviewModeContext.Provider>
            )}
            </div>
          </div>
        </div>

        {/* The list of blocks and the block's settings share one column on the
            right, the list on top, so the page keeps its width (step E3).
            Where there is no room beside the page the column lies over its
            right side (`over`), so the page isn't squeezed. */}
        {sideOpen && (
        <div data-testid="builder-side" data-over={over || undefined} aria-busy={pepperWriting || undefined} inert={pepperWriting ? '' : undefined}
          className={cn('flex flex-col gap-3 w-[340px] shrink-0 min-h-0', over && '-ml-[352px] z-20 [&>aside]:shadow-xl',
            fullScreen ? 'h-full relative' : 'sticky')}
          style={fullScreen ? undefined : { top: barTop + 4, height: Math.max(320, size.view - size.bar - 12) }}>
        {pepperWriting && (
          // Read only while Pepper works, as the canvas is.
          <div className="absolute inset-0 z-30 bg-background/40 cursor-wait rounded-xl" data-testid="page-pepper-busy-side" />
        )}
        {outlineOpen && (
          <Outline blocks={blocks} selectedId={selectedId} lockedIds={locked} canLock={canLock}
            onSelect={selectAndShow} onToggleHidden={toggleHidden} onToggleLock={toggleLock}
            onDragStart={() => setDragging(true)} onDragCancel={() => setDragging(false)}
            onDragEnd={e => { setDragging(false); handleAnyDragEnd(e) }}
            onClose={() => setOutlineOpen(false)} shared={settingsOpen} readOnly={readOnly} />
        )}
        {settingsOpen && (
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
        <Toast testid="drop-note" className={dropNote?.error && 'bg-destructive text-destructive-foreground'}
          onClose={dropNote?.error ? () => setDropNote(null) : null}>
          {dropNote?.busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
          <span>{dropNote?.error || dropNote?.busy || 'Drop it on a Picture, Welcome banner or Story block to use it there, or on any other block to add a Picture block after it.'}</span>
        </Toast>
      )}

      {/* Read out when a block is deleted (always in the page, so a screen
          reader hears the change). */}
      <div role="status" className="sr-only">
        {deleted && hist.present === deleted.present ? deleted.says + ' Undo is at the bottom of the screen.' : ''}
      </div>
      {deleted && hist.present === deleted.present && (
        <Toast testid="block-deleted" onClose={() => setDeleted(null)}>
          <span>{deleted.says}</span>
          <Btn className="text-foreground" onClick={() => { stepHistory(undo); setDeleted(null) }} disabled={pepperWriting}>Undo</Btn>
        </Toast>
      )}
      {lockNote && (
        <Toast testid="lock-note" className="bottom-24" onClose={() => setLockNote(false)}>
          <Lock className="w-4 h-4 shrink-0" /><span role="status">{lockedSays(canLock)}</span>
        </Toast>
      )}

      {picker && (
        <BlockPicker blocks={offeredBlocks(availability.hidden, picker.nested)}
          ways={picker.nested ? [] : [blocks.length === 0 && readyWay, pepperWay].filter(Boolean)}
          onClose={() => setPicker(null)}
          onPick={k => { const { onPick } = picker; setPicker(null); onPick(k) }} />
      )}
      {templatesOpen && (
        <ReadyMadePages onClose={() => setTemplatesOpen(false)} onApply={applyTemplate} replacing={blocks.length} withLook={blocksField === 'home_blocks'} />
      )}
    </div>
    </LinkCatalogProvider>
    </SiteNamesContext.Provider>
    </BlockAvailabilityContext.Provider>
  )
}

/** A line at the foot of the screen about what just happened, with its way back. */
function Toast({ children, onClose, className, testid }) {
  return (
    <div data-testid={testid}
      className={cn('fixed bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] rounded-xl shadow-lg bg-foreground text-background pl-4 pr-2 py-2 min-h-[56px] text-sm flex items-center gap-3', className)}>
      {children}
      {onClose && <IconBtn icon={X} label="Close this note" onClick={onClose} className="text-inherit hover:bg-white/15 office:hover:bg-white/15" />}
    </div>
  )
}
