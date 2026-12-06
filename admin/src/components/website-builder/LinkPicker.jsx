// Shared link selector for the website builder.
// Stores a plain href string:
//   #hours                  this-page anchor
//   /p/events               standalone page
//   /p/events#hours         page + anchor
//   #modal/allergens        modal page
//   #modal/allergens:hours  modal + inner anchor
//   https://…               custom / external
//   /menu  /  /locations  /  /order    built-ins

import { pagePath } from '@shared/sitePages.js'
import { siteLink } from '@shared/links.js'
import { useContext, useMemo, useState, useRef, useEffect, useLayoutEffect, createContext } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ChevronDown, Link2, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { collectAnchors, ANCHOR_FALLBACK, BLOCK_BY_KEY } from './blockRegistry'
import { cn } from '@/lib/utils'

export const LinkCatalogContext = createContext({
  currentBlocks: [],
  currentLabel: 'This page',
  // The address of the page being edited ('/', '/p/events', '#modal/menu'),
  // so a link to it is checked against its blocks as they are now, not as
  // last saved. null in the header and footer.
  currentPath: null,
  homeBlocks: [],
  venueSlug: null,
  venueId: null,
})

export function LinkCatalogProvider({ value, children }) {
  return (
    <LinkCatalogContext.Provider value={value}>
      {children}
    </LinkCatalogContext.Provider>
  )
}

function pageHref(p, venueSlug, anchor) {
  // The built-in pages (Order online, Loyalty) live at their own address.
  if (p.system_key) return pagePath(p, anchor)
  if (p.kind === 'modal') {
    return anchor ? `#modal/${p.slug}:${anchor}` : `#modal/${p.slug}`
  }
  const base = p.venue_id && venueSlug
    ? `/locations/${venueSlug}/p/${p.slug}`
    : `/p/${p.slug}`
  return anchor ? `${base}#${anchor}` : base
}

function summarise(href, pages, currentAnchors) {
  const v = String(href || '')
  if (!v) return 'Choose a link…'
  if (v.startsWith('#modal/')) {
    const rest = v.slice('#modal/'.length)
    const [slug, a] = rest.split(':')
    const p = pages.find(x => x.slug === slug && x.kind === 'modal')
    const title = p?.title || slug
    return a ? `${title} · #${a}` : `${title} (modal)`
  }
  if (v.startsWith('#')) {
    const a = v.slice(1)
    const hit = currentAnchors.find(x => x.id === a)
    return hit ? `This page · ${hit.label}` : `This page · #${a}`
  }
  const [path, hash] = v.split('#')
  const p = pages.find(x => {
    const h = pageHref(x, null)
    const hv = x.venue_id ? pageHref(x, 'VENUE') : h
    return path === h || path.endsWith(`/p/${x.slug}`)
  })
  if (p) return hash ? `${p.title} · #${hash}` : p.title
  if (path === '/') return hash ? `Home · #${hash}` : 'Home'
  if (path === '/menu') return hash ? `Menu · #${hash}` : 'Menu'
  if (path === '/locations') return hash ? `Locations · #${hash}` : 'Locations'
  if (path === '/order') return 'Order online'
  return v
}

// The anchor a link names that no block on its page has: { anchor, here }
// (here: the page being edited), or null. On the site a block carries an id
// only when it has one (renderer.eta), so such a link goes nowhere. The page
// being edited is judged by its blocks as they are now. Pages the builder
// can't see are not judged: a #x link in the header and footer (they sit on
// every page), built-in pages, other locations' pages.
function missingAnchor(href, { pages, venueSlug, currentPath, currentBlocks, currentAnchors, homeAnchors }) {
  const v = String(href || '')
  const has = (list, a) => list.some(x => x.id === a)
  const here = a => (has(currentAnchors, a) ? null : { anchor: a, here: true })
  if (v.startsWith('#modal/')) {
    const [slug, a] = v.slice('#modal/'.length).split(':')
    if (!a) return null
    if (currentPath === '#modal/' + slug) return here(a)
    const p = pages.find(x => x.kind === 'modal' && x.slug === slug)
    return p && !has(collectAnchors(p.blocks), a) ? { anchor: a, here: false } : null
  }
  if (!v.includes('#')) return null
  const [path, a] = v.split('#')
  if (!a) return null
  if (!path) return currentBlocks.length ? here(a) : null
  if (currentPath && path === currentPath) return here(a)
  if (path === '/') return !has(homeAnchors, a) ? { anchor: a, here: false } : null
  const p = pages.find(x => x.kind !== 'modal' && !x.system_key && pageHref(x, venueSlug) === path)
  return p && !has(collectAnchors(p.blocks), a) ? { anchor: a, here: false } : null
}

// The block that carries an anchor of its own (#reservations: Reservations
// widget), or null.
function blockWithAnchor(anchor) {
  const type = Object.keys(ANCHOR_FALLBACK).find(k => ANCHOR_FALLBACK[k] === anchor)
  return type ? (BLOCK_BY_KEY[type]?.label || type) : null
}

export function LinkPicker({ value, onChange, placeholder = 'Choose a link', className = '' }) {
  const api = useApi()
  const catalog = useContext(LinkCatalogContext)
  const [open, setOpen] = useState(false)
  const [custom, setCustom] = useState('')
  const [customRefused, setCustomRefused] = useState(false)
  const triggerRef = useRef(null)
  const popRef     = useRef(null)
  const refusalRef = useRef(null)
  const [coords, setCoords] = useState({ left: 0, top: 0, bottom: null, width: 0, maxHeight: 448 })

  // The trigger usually lives inside a scrollable panel (BlockInspector's
  // aside). A plain `absolute` dropdown gets clipped by that panel's
  // overflow, which is the "dropdown doesn't show content well" bug —
  // long lists were cut off a few rows in with no way to scroll to them.
  // Portal to document.body + position:fixed from the trigger's own
  // bounding rect escapes that clip entirely (same pattern as FontPicker).
  useLayoutEffect(() => {
    if (!open) return
    function place() {
      const r = triggerRef.current?.getBoundingClientRect()
      if (!r) return
      const width = Math.max(r.width, 320)
      // Keep the panel on-screen if the trigger sits near the right edge
      // (the inspector column is only 340px wide).
      const left = Math.min(r.left, window.innerWidth - width - 8)
      // Below the trigger, or above it when there is more room there: a list
      // running off the bottom of the screen can't be scrolled to.
      const below = window.innerHeight - r.bottom - 12
      const above = r.top - 12
      const up = below < 320 && above > below
      const maxHeight = Math.max(200, Math.min(448, Math.round(window.innerHeight * 0.7), up ? above : below))
      setCoords(up
        ? { left: Math.max(8, left), top: null, bottom: window.innerHeight - r.top + 4, width, maxHeight }
        : { left: Math.max(8, left), top: r.bottom + 4, bottom: null, width, maxHeight })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true) // capture: catch any scrolling ancestor
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    function onDoc(e) {
      if (triggerRef.current?.contains(e.target)) return
      if (popRef.current?.contains(e.target))     return
      setOpen(false)
    }
    function onKey(e) { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // The reason sits under the box at the foot of the list: scroll to it.
  useEffect(() => {
    if (customRefused) refusalRef.current?.scrollIntoView({ block: 'nearest' })
  }, [customRefused])

  const { data: tenantPages = [] } = useQuery({
    queryKey: ['website-pages', 'tenant'],
    queryFn:  () => api.get('/website/pages?venue_id=tenant'),
    staleTime: 15_000,
  })
  const { data: venuePages = [] } = useQuery({
    queryKey: ['website-pages', catalog.venueId],
    queryFn:  () => api.get(`/website/pages?venue_id=${catalog.venueId}`),
    enabled:  !!catalog.venueId,
    staleTime: 15_000,
  })

  const pages = useMemo(() => {
    const seen = new Set()
    const out = []
    for (const p of [...tenantPages, ...venuePages]) {
      if (seen.has(p.id)) continue
      seen.add(p.id)
      out.push(p)
    }
    return out
  }, [tenantPages, venuePages])

  const currentAnchors = useMemo(
    () => collectAnchors(catalog.currentBlocks),
    [catalog.currentBlocks],
  )
  const homeAnchors = useMemo(
    () => collectAnchors(catalog.homeBlocks),
    [catalog.homeBlocks],
  )

  const standalone = pages.filter(p => p.kind !== 'modal')
  const modals     = pages.filter(p => p.kind === 'modal')
  // The built-in Order online page is listed with the pages once it exists.
  const hasOrderPage = standalone.some(p => p.system_key === 'order')
  const missing = missingAnchor(value, {
    pages, venueSlug: catalog.venueSlug, currentPath: catalog.currentPath || null,
    currentBlocks: catalog.currentBlocks || [], currentAnchors, homeAnchors,
  })
  const missingBlock = missing ? blockWithAnchor(missing.anchor) : null

  function pick(href) {
    onChange(href)
    setOpen(false)
  }
  // A typed address is used only when the site will draw it (shared/links.js):
  // never javascript: or data:, a bare example.com gets https://.
  function takeCustom() {
    if (!custom.trim()) return
    const href = siteLink(custom)
    if (!href) { setCustomRefused(true); return }
    setCustomRefused(false)
    setCustom('')
    pick(href)
  }
  // A link saved before the check, or by hand, that the site won't draw.
  const refused = !!value && !siteLink(value)

  const label = summarise(value, pages, currentAnchors)

  return (
    <div className={cn('relative min-w-0', className)}>
      <div className="flex items-stretch gap-1 min-w-0">
        <button ref={triggerRef} type="button" onClick={() => setOpen(o => !o)}
          aria-haspopup="dialog" aria-expanded={open}
          className="flex-1 min-w-0 text-left text-sm border rounded-md px-2 py-1.5 min-h-[48px] bg-background inline-flex items-center gap-2 hover:bg-accent/40 touch-manipulation">
          <Link2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <span className={cn('flex-1 min-w-0 truncate', value ? '' : 'text-muted-foreground')}>{value ? label : placeholder}</span>
          <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
        </button>
        {value && (
          <button type="button" onClick={() => onChange('')} aria-label="Clear the link" title="Clear the link"
            className="w-12 shrink-0 inline-flex items-center justify-center border rounded-md text-muted-foreground hover:bg-accent touch-manipulation">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      {refused && (
        <p className="mt-1 text-xs text-destructive flex items-start gap-1.5" role="alert">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>Your site won't use this link, so the button goes nowhere. Pick another link.</span>
        </p>
      )}
      {!refused && missing && (
        <p className="mt-1 text-xs text-amber-800 flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>
            {missing.here ? 'Nothing on this page' : 'Nothing on that page'} has the anchor #{missing.anchor}, so
            this link goes nowhere.{' '}
            {missingBlock
              ? `Add a ${missingBlock} block to ${missing.here ? 'this' : 'that'} page, or pick another link.`
              : `Type ${missing.anchor} as a block's Anchor ID (its settings, under Link to this block), or pick another link.`}
          </span>
        </p>
      )}
      {open && createPortal(
        <div ref={popRef}
          style={{ position: 'fixed', left: coords.left, width: coords.width, zIndex: 9999, maxHeight: coords.maxHeight,
            ...(coords.top != null ? { top: coords.top } : { bottom: coords.bottom }) }}
          className="overflow-y-auto bg-background border rounded-lg shadow-xl p-2 text-sm">
          <Group title={catalog.currentLabel || 'This page'}>
            <Row label="Top of this page (no section)" hint="#" onClick={() => pick('#')} />
            {currentAnchors.map(a => (
              <Row key={a.id} label={a.label} hint={`#${a.id}`}
                onClick={() => pick(`#${a.id}`)} />
            ))}
            {currentAnchors.length === 0 && (
              <p className="px-2 py-1 text-[11px] text-muted-foreground">No anchors on this page yet. Set Anchor ID on a block.</p>
            )}
          </Group>

          <Group title="Site pages">
            <Row label="Home" hint="/" onClick={() => pick('/')} />
            {homeAnchors.length > 0 && catalog.currentLabel !== 'Home' && homeAnchors.map(a => (
              <Row key={`home-${a.id}`} label={`Home · ${a.label}`} hint={`/#${a.id}`}
                indent onClick={() => pick(`/#${a.id}`)} />
            ))}
            <Row label="Menu" hint="/menu" onClick={() => pick('/menu')} />
            <Row label="Locations" hint="/locations" onClick={() => pick('/locations')} />
            {!hasOrderPage && <Row label="Order online" hint="/order" onClick={() => pick('/order')} />}
            {standalone.map(p => {
              const href = pageHref(p, catalog.venueSlug)
              const anchors = collectAnchors(p.blocks)
              return (
                <div key={p.id}>
                  <Row label={p.title} hint={href} onClick={() => pick(href)} />
                  {anchors.map(a => (
                    <Row key={`${p.id}-${a.id}`} label={a.label} hint={`${href}#${a.id}`}
                      indent onClick={() => pick(`${href}#${a.id}`)} />
                  ))}
                </div>
              )
            })}
          </Group>

          <Group title="Modals">
            {modals.length === 0 ? (
              <p className="px-2 py-1 text-[11px] text-muted-foreground">No modals yet. Create one under Pages.</p>
            ) : modals.map(p => {
              const href = pageHref(p, catalog.venueSlug)
              const anchors = collectAnchors(p.blocks)
              return (
                <div key={p.id}>
                  <Row label={p.title} hint="opens as overlay" onClick={() => pick(href)} />
                  {anchors.map(a => (
                    <Row key={`${p.id}-${a.id}`} label={a.label} hint={`#modal/${p.slug}:${a.id}`}
                      indent onClick={() => pick(`#modal/${p.slug}:${a.id}`)} />
                  ))}
                </div>
              )
            })}
          </Group>

          <Group title="Custom URL">
            <div className="flex gap-1 px-1 pb-1">
              <input
                value={custom}
                onChange={e => { setCustom(e.target.value); setCustomRefused(false) }}
                onKeyDown={e => { if (e.key === 'Enter') takeCustom() }}
                placeholder="https://…  or  /path"
                aria-label="A web address, a page or an anchor"
                aria-invalid={customRefused}
                className={cn('flex-1 text-xs border rounded-md px-2 py-1.5 font-mono min-h-[48px] touch-manipulation',
                  customRefused && 'border-destructive')}
              />
              <button type="button" onClick={takeCustom}
                className="text-xs px-3 min-h-[48px] rounded-md bg-primary text-primary-foreground touch-manipulation">Use</button>
            </div>
            {customRefused && (
              <p ref={refusalRef} className="px-1 pb-1 text-xs text-destructive" role="alert">
                That can&apos;t be a link on your site. Type a web address (example.com/menu), a page (/menu),
                an anchor (#menu), or mailto: or tel: followed by an address or number.
              </p>
            )}
          </Group>
        </div>,
        document.body,
      )}
    </div>
  )
}

function Group({ title, children }) {
  return (
    <div className="mb-2 last:mb-0">
      <p className="px-2 py-1 text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">{title}</p>
      {children}
    </div>
  )
}

function Row({ label, hint, onClick, indent }) {
  return (
    <button type="button" onClick={onClick}
      className={cn(
        'w-full text-left px-2 py-1.5 rounded hover:bg-accent flex items-baseline gap-2 min-h-[32px]',
        indent && 'pl-5',
      )}>
      <span className="flex-1 truncate">{label}</span>
      {hint && <span className="text-[10px] font-mono text-muted-foreground truncate max-w-[45%]">{hint}</span>}
    </button>
  )
}
