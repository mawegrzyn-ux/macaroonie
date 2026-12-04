// src/components/website-builder/PageBuilder.jsx
//
// Block-based page composition for tenant websites — Gutenberg / Editor.js
// style canvas. Top-level blocks AND nested blocks (inside Columns) share
// one selection model, one set of mutators (see ./blockTree.js), and one
// recursive node renderer (./canvas/BlockNode).

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  DndContext, closestCorners, PointerSensor, TouchSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import {
  Save, RefreshCw, Layers, Loader2, Sparkles, X, ExternalLink, Monitor, Smartphone,
  Maximize2, Minimize2,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { newBlock, PAGE_TEMPLATES, BLOCK_BY_KEY } from './blockRegistry'
import { ThemeFrame }     from './canvas/ThemeFrame'
import { resolveTheme }   from './canvas/themeResolver'
import { BlockInserter, BlockAvailabilityContext } from './canvas/BlockInserter'
import { useVoucherShop } from './canvas/voucherBlocks'
import { BlockInspector } from './canvas/BlockInspector'
import { BlockNode }      from './canvas/BlockNode'
import { LinkCatalogProvider } from './LinkPicker'
import { uploadSiteImage } from './shared'
import { useFileDrop, noImageDrag } from '@/lib/fileDrop'

// The site's own rule for a page's config (siteDataSvc.js uses it too).
import { BRAND_OVERRIDE_FIELDS, mergeLocationConfig } from '@shared/siteConfig.js'
// What a file dropped onto a block of this type changes: its picture (a CTA
// strip also switches to showing a picture).
const PICTURE_PATCH = {
  image:            url => ({ url }),
  hero:             url => ({ image_url: url }),
  story_with_stamp: url => ({ image_url: url }),
  cta_strip:        url => ({ image_url: url, visual: 'image' }),
}

// Header + footer + showpiece are now real block types in the canvas
// (see canvas/siteBlocks.jsx). No separate preview components needed.
import {
  flattenBlocks, findBlock,
  patchBlockData, replaceBlock as treeReplace,
  removeBlock as treeRemove,
  duplicateBlock as treeDuplicate,
  copyOfBlock,
  moveWithinParent, reorderWithinParent, insertAt, listForParent,
  moveAcrossParents, parentKey, parseParentKey,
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
  tenantName      = '',
  onJumpTo,
  showTemplates   = true,
  currentLabel    = 'This page',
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

  const initial = useMemo(() => Array.isArray(config?.[blocksField]) ? config[blocksField] : [], [config, blocksField])
  const [blocks, setBlocks] = useState(initial)
  const [selectedId, setSelectedId] = useState(null)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  // Approximate mobile preview — narrows the canvas box to a phone-ish
  // width. This does NOT change the browser's actual viewport, so CSS
  // @media rules (Columns stacking, section padding, etc.) still evaluate
  // against the real window width and won't retrigger here. It's a quick
  // "does this still read OK narrow" check, not a pixel-accurate device
  // preview — for that you'd need to render the canvas inside an iframe.
  const [previewMode, setPreviewMode] = useState('desktop')
  // Full screen edit mode, remembered per browser (maca_builder_fullscreen).
  const [fullScreen, setFullScreenState] = useState(() => {
    try { return localStorage.getItem('maca_builder_fullscreen') === '1' } catch { return false }
  })
  function setFullScreen(on) {
    setFullScreenState(on)
    try { localStorage.setItem('maca_builder_fullscreen', on ? '1' : '0') } catch { /* private mode */ }
  }

  // Shared header/footer show/hide — see showHeaderField/showFooterField.
  // A block of that type in `blocks` means "custom for this page"; absent
  // + flag true means "use the shared tenant default"; absent + flag
  // false means "off entirely for this page". initialShowHeader/-Footer
  // default to true so a page created before this feature existed (no
  // flag persisted yet) keeps showing chrome.
  const initialShowHeader = useMemo(() => config?.[showHeaderField] !== false, [config, showHeaderField])
  const initialShowFooter = useMemo(() => config?.[showFooterField] !== false, [config, showFooterField])
  const [showHeader, setShowHeader] = useState(initialShowHeader)
  const [showFooter, setShowFooter] = useState(initialShowFooter)

  useEffect(() => {
    setBlocks(initial)
    setSelectedId(null)
    setInspectorOpen(false)
  }, [initial])

  useEffect(() => {
    setShowHeader(initialShowHeader)
  }, [initialShowHeader])

  useEffect(() => {
    setShowFooter(initialShowFooter)
  }, [initialShowFooter])

  const dirty = JSON.stringify(blocks) !== JSON.stringify(initial)
    || showHeader !== initialShowHeader
    || showFooter !== initialShowFooter
  const selectedBlock = selectedId ? findBlock(blocks, selectedId)?.block || null : null
  const blockCount    = flattenBlocks(blocks).length

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor,   { activationConstraint: { delay: 200, tolerance: 8 } }),
  )

  const save = useMutation({
    mutationFn: () => api.patch(saveEndpoint, {
      [blocksField]:     blocks,
      [showHeaderField]: showHeader,
      [showFooterField]: showFooter,
    }),
    onSuccess:  () => qc.invalidateQueries({ queryKey: invalidateKey }),
  })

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

  function setHeaderMode(mode) {
    if (mode === 'custom') {
      setShowHeader(true)
      if (!blocks.some(b => b.type === 'header')) {
        const block = newBlock('header')
        setBlocks(arr => [block, ...arr])
        setSelectedId(block.id)
        setInspectorOpen(true)
      }
    } else {
      setShowHeader(mode !== 'off')
      setBlocks(arr => arr.filter(b => b.type !== 'header'))
    }
  }

  function setFooterMode(mode) {
    if (mode === 'custom') {
      setShowFooter(true)
      if (!blocks.some(b => b.type === 'footer')) {
        const block = newBlock('footer')
        setBlocks(arr => [...arr, block])
        setSelectedId(block.id)
        setInspectorOpen(true)
      }
    } else {
      setShowFooter(mode !== 'off')
      setBlocks(arr => arr.filter(b => b.type !== 'footer'))
    }
  }

  // ── Tree-aware mutators (work on any block, top-level or nested) ─

  function patch(id, data) { setBlocks(arr => patchBlockData(arr, id, data)) }
  function replace(id, next) { setBlocks(arr => treeReplace(arr, id, next)) }
  function remove(id) {
    setBlocks(arr => treeRemove(arr, id))
    if (selectedId === id) { setSelectedId(null); setInspectorOpen(false) }
  }
  // The copy is selected, so its settings are the ones open next.
  function duplicate(id) {
    const info = findBlock(blocks, id)
    if (!info) return
    const copy = copyOfBlock(info.block)
    setBlocks(arr => treeDuplicate(arr, id, copy))
    setSelectedId(copy.id)
  }
  function move(id, dir) {
    setBlocks(arr => moveWithinParent(arr, id, dir))
  }

  // Add a block inside a column. Called from ColumnsCanvas.
  function addInColumn(parentRef, atIndex, key) {
    if (BLOCK_BY_KEY[key]?.isContainer) return
    const block = newBlock(key)
    setBlocks(arr => insertAt(arr, parentRef, atIndex, block))
    setSelectedId(block.id)
    setInspectorOpen(true)
  }

  // Insert a new block immediately after `afterId`, in whichever parent
  // that block currently lives in — top-level or inside a Columns child.
  // Used by BlockShell's per-block toolbar "add block after" button.
  function insertAfter(afterId, key) {
    const info = findBlock(blocks, afterId)
    if (!info) return
    if (info.parent.kind === 'column' && BLOCK_BY_KEY[key]?.isContainer) return
    const block = newBlock(key)
    setBlocks(arr => {
      const list = listForParent(arr, info.parent)
      const idx  = list.findIndex(b => b.id === afterId)
      return insertAt(arr, info.parent, idx === -1 ? list.length : idx + 1, block)
    })
    setSelectedId(block.id)
    setInspectorOpen(true)
  }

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
            return cur ? patchBlockData(arr, id, { ...cur.block.data, ...patch(res.url) }) : arr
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
  //
  // Applying a template is a SINGLE action that swaps both:
  //   - blocks (home_blocks / page_blocks)
  //   - style_pack → template_key (CSS shell driving header/footer/fonts)
  //
  // We persist immediately so the operator sees the new look on Save (no
  // half-applied state where blocks update but the style is still the old one).

  const applyTpl = useMutation({
    mutationFn: ({ newBlocks, styleKey, themeDefaults }) => {
      const body = {
        [blocksField]:     newBlocks,
        [showHeaderField]: true,
        [showFooterField]: true,
      }
      // template_key + theme live on tenant_site, not on per-venue website_config,
      // so only patch them when we're saving the tenant home (blocksField === 'home_blocks').
      if (blocksField === 'home_blocks') {
        if (styleKey) body.template_key = styleKey
        if (themeDefaults) {
          // Merge over the existing theme to keep operator overrides where set.
          const current = effectiveTenantSite?.theme || {}
          body.theme = deepMergeTheme(current, themeDefaults)
        }
      }
      return api.patch(saveEndpoint, body)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: invalidateKey })
      if (blocksField === 'home_blocks') qc.invalidateQueries({ queryKey: ['tenant-site'] })
    },
  })

  function applyTemplate(tpl) {
    const newBlocks = tpl.blocks.map(b => ({ id: crypto.randomUUID(), type: b.type, data: structuredClone(b.data) }))
    setBlocks(newBlocks)
    setSelectedId(null)
    setInspectorOpen(false)
    // Templates assume chrome is on — a page previously set to "off"
    // shouldn't silently stay hidden under the freshly seeded header/footer.
    setShowHeader(true)
    setShowFooter(true)
    applyTpl.mutate({
      newBlocks,
      styleKey:      tpl.template_key || tpl.style_pack || null,
      themeDefaults: tpl.theme_defaults || null,
    })
    setTemplatesOpen(false)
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

  // ── Render ──────────────────────────────────────────────────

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
    config: canvasConfig,
  }

  // The current style pack — picked via "Templates" button. Drives the
  // server-rendered header/footer/decorations on the live site.
  // Tenant's actual boxed-inset step values, so the inspector's per-block
  // override picker can show real values (e.g. "20px" / "5%") instead of
  // the generic 1-5 labels. ThemeFrame resolves the same theme for the
  // canvas CSS vars — this is a second, cheap resolve just for the array.
  const boxedSteps = useMemo(() => resolveTheme(brandConfig).boxedSteps, [brandConfig])

  const templateKey = brandConfig?.template_key || 'classic'
  const TEMPLATE_LABELS = { classic: 'Classic', modern: 'Modern', onethai: 'Thai cafe' }
  const templateLabel = TEMPLATE_LABELS[templateKey] || templateKey
  const liveUrl = config?.subdomain_slug
    ? `https://${config.subdomain_slug}.macaroonie.com`
    : null

  const catalogValue = useMemo(() => {
    const venueSlug = config?.venue_id ? (venues.find(v => v.id === config.venue_id)?.slug || null) : null
    // This page's own address, so a link to it is checked against the blocks
    // being edited rather than the last saved ones (LinkPicker).
    const currentPath = blocksField === 'home_blocks' ? '/'
      : blocksField === 'page_blocks' ? (venueSlug ? `/locations/${venueSlug}` : null)
      : !config?.slug ? null
      : config.kind === 'modal' ? `#modal/${config.slug}`
      : config.system_key ? null
      : venueSlug ? `/locations/${venueSlug}/p/${config.slug}` : `/p/${config.slug}`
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
    <LinkCatalogProvider value={catalogValue}>
    {/* Full screen edit mode covers the app sidebar and the website menu
        (z-[45]: over the AppShell burger at z-40, under modals at z-50):
        toolbar on top, then the page and the block settings side by side,
        each scrolling on its own. */}
    <div className={fullScreen
      ? 'fixed inset-0 z-[45] bg-muted flex flex-col gap-3 p-3'
      : 'space-y-3'}>
      {/* Top toolbar */}
      <div className={`flex items-center justify-between border rounded-lg bg-background px-4 py-3 ${fullScreen ? 'shrink-0' : 'sticky top-0 z-10'}`}>
        <div>
          <p className="text-sm font-semibold inline-flex items-center gap-1.5">
            <Layers className="w-4 h-4" /> Page builder
            <span className="ml-2 text-[11px] font-medium px-2 py-0.5 rounded bg-primary/10 text-primary">
              {templateLabel}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            {blockCount === 0
              ? 'Empty — start from a template or add a block.'
              : `${blockCount} block${blockCount !== 1 ? 's' : ''}` + (dirty ? ' · unsaved changes' : ' · saved')}
            {liveUrl && (
              <> · <a href={liveUrl} target="_blank" rel="noopener"
                className="text-primary hover:underline inline-flex items-center gap-1">
                View live <ExternalLink className="w-3 h-3" />
              </a></>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center border rounded-md overflow-hidden">
            <button type="button" onClick={() => setPreviewMode('desktop')}
              title="Desktop preview"
              className={`inline-flex items-center justify-center w-9 h-9 min-h-[36px] touch-manipulation ${
                previewMode === 'desktop' ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent'}`}>
              <Monitor className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => setPreviewMode('mobile')}
              title="Mobile preview (approximate — narrows the box, doesn't change the browser viewport)"
              className={`inline-flex items-center justify-center w-9 h-9 min-h-[36px] border-l touch-manipulation ${
                previewMode === 'mobile' ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent'}`}>
              <Smartphone className="w-4 h-4" />
            </button>
          </div>
          {showTemplates && (
            <button type="button" onClick={() => setTemplatesOpen(true)}
              className="inline-flex items-center gap-1.5 border rounded-md px-3 py-2 text-sm hover:bg-accent min-h-[36px]">
              <Sparkles className="w-3.5 h-3.5" /> Templates
            </button>
          )}
          {dirty && (
            <button type="button" onClick={() => { setBlocks(initial); setShowHeader(initialShowHeader); setShowFooter(initialShowFooter) }}
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground px-2 py-2">
              <RefreshCw className="w-3.5 h-3.5" /> Reset
            </button>
          )}
          <button type="button" onClick={() => setFullScreen(!fullScreen)}
            title={fullScreen ? 'Exit full screen' : 'Full screen: hide the menus while you edit'}
            className="inline-flex items-center gap-1.5 border rounded-md px-3 py-2 text-sm hover:bg-accent min-h-[36px] touch-manipulation">
            {fullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{fullScreen ? 'Exit full screen' : 'Full screen'}</span>
          </button>
          <button type="button" onClick={() => save.mutate()} disabled={!dirty || save.isPending}
            className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground rounded-md px-3 py-2 text-sm font-medium min-h-[36px] disabled:opacity-50">
            {save.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save
          </button>
        </div>
      </div>

      {/* Header/footer mode — shared default, custom for this page, or off.
          See setHeaderMode/setFooterMode above. */}
      <div className={`flex flex-wrap items-center gap-x-6 gap-y-2 border rounded-lg bg-background px-4 py-2.5 ${fullScreen ? 'shrink-0' : ''}`}>
        <ChromeModePicker label="Header" mode={headerMode} onChange={setHeaderMode} />
        <ChromeModePicker label="Footer" mode={footerMode} onChange={setFooterMode} />
      </div>

      {/* Canvas + Inspector */}
      <div className={fullScreen ? 'flex gap-3 flex-1 min-h-0' : 'flex gap-3 items-start'}>
        <div className={`flex-1 min-w-0 border rounded-lg ${fullScreen ? 'bg-background overflow-y-auto' : 'bg-muted/30'}`}>
          <div
            onClick={() => { setSelectedId(null); setInspectorOpen(false) }}
            onDragStart={noImageDrag} {...fileDrop.dropProps} data-testid="page-canvas"
            className={cn(previewMode === 'mobile' ? 'px-4 py-6 flex justify-center' : 'px-12 py-6',
              fileDrop.over && 'ring-4 ring-inset ring-primary/50 bg-primary/5 rounded-lg')}
          >
            <div className={previewMode === 'mobile'
              ? 'w-[390px] max-w-full bg-background rounded-[24px] border shadow-sm overflow-hidden'
              : 'w-full'}>
            <ThemeFrame config={brandConfig}>
              {blocks.length === 0 ? (
                <div className="py-12">
                  <BlockInserter mode="empty" onPick={(k) => addTop(k, 0)} />
                </div>
              ) : (
                <>
                  <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={handleAnyDragEnd}>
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
            </div>
          </div>
        </div>

        {inspectorOpen && selectedBlock && (
          <BlockInspector
            block={selectedBlock}
            onChange={(next) => replace(selectedBlock.id, next)}
            onClose={() => setInspectorOpen(false)}
            onJumpTo={onJumpTo}
            boxedSteps={boxedSteps}
            fullHeight={fullScreen}
          />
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

      {selectedBlock && !inspectorOpen && (
        <div className="fixed bottom-6 right-6 z-40">
          <button type="button" onClick={() => setInspectorOpen(true)}
            className="inline-flex items-center gap-2 bg-foreground text-background rounded-full px-4 py-2 text-sm shadow-lg hover:opacity-90">
            <Layers className="w-4 h-4" /> Open settings
          </button>
        </div>
      )}

      {templatesOpen && (
        <TemplatePickerModal onClose={() => setTemplatesOpen(false)} onApply={applyTemplate} replacing={blocks.length} />
      )}
    </div>
    </LinkCatalogProvider>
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
      <div className="bg-background rounded-xl shadow-2xl w-full max-w-3xl max-h-[85vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}>
        <div className="px-5 h-14 border-b flex items-center justify-between">
          <h2 className="font-semibold text-sm">Start from a template</h2>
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

function ChromeModePicker({ label, mode, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs font-medium text-muted-foreground w-12 shrink-0">{label}</span>
      <div className="inline-flex items-center border rounded-md overflow-hidden">
        {CHROME_MODES.map((m, i) => (
          <button key={m.value} type="button" onClick={() => onChange(m.value)}
            className={`text-xs px-2.5 py-1.5 min-h-[32px] touch-manipulation ${i > 0 ? 'border-l' : ''} ${
              mode === m.value ? 'bg-primary/10 text-primary font-medium' : 'text-muted-foreground hover:bg-accent'}`}>
            {m.label}
          </button>
        ))}
      </div>
    </div>
  )
}
