// Shared link selector for the website builder.
// Stores a plain href string:
//   #hours                  this-page anchor
//   /p/events               standalone page
//   /p/menus/lunch          a page inside a page (nested pages: its path)
//   /p/events#hours         page + anchor
//   #modal/allergens        modal page
//   #modal/allergens:hours  modal + inner anchor
//   https://...             somewhere else on the web
//   tel:... mailto:...      a phone number, an email address
//   /menu  /  /locations  /  /order    built-ins
//
// Pages are listed as the builder's menu lists them (pageTree(), per scope:
// the group's, then the location's being edited), indented by depth. A link
// to a page's old address (it moved, findPageAt()) says so, with Use the new
// address: the old one forwards on the site, and the check before publishing
// warns about it.

import { pagePath, locationPagePath } from '@shared/sitePages.js'
import { pageTree, siblingGroup, pathSlugs, findPageAt } from '@shared/pageTree.js'
import { siteLink } from '@shared/links.js'
import { useContext, useMemo, useState, useRef, useEffect, useLayoutEffect, createContext } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Link2, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Field, IconBtn, Note, Segmented, inputCls } from '@/components/kit'
import { collectAnchors, ANCHOR_FALLBACK, BLOCK_BY_KEY } from './blockRegistry'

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
  // currentLabel: null leaves the page's own parts out (a link that isn't on
  // a page: the notice, the booking widget), popups: false the pop-ups.
  popups: true,
})

export function LinkCatalogProvider({ value, children }) {
  return (
    <LinkCatalogContext.Provider value={value}>
      {children}
    </LinkCatalogContext.Provider>
  )
}

const NONE = []

function pageHref(p, venueSlug, anchor) {
  // The built-in pages (Order online, Loyalty) live at their own address.
  if (p.system_key) return pagePath(p, anchor)
  if (p.kind === 'modal') {
    return anchor ? `#modal/${p.slug}:${anchor}` : `#modal/${p.slug}`
  }
  // A page's path, inside the pages it sits in (shared/sitePages.js).
  return p.venue_id && venueSlug ? locationPagePath(venueSlug, p, anchor) : pagePath(p, anchor)
}

// The page a /p/... or /locations/<location>/p/... address goes to among the
// pages the builder has (the group's, and the location's being edited), as
// the site finds it (findPageAt()): { page, moved } (moved: a page's old
// address, which forwards to its own), or null. A built-in page by its own
// address. Other locations' pages aren't judged.
function pageAtPath(path, { tenantPages, venuePages, venueSlug }) {
  const sys = tenantPages.find(p => p.system_key && pagePath(p) === path)
  if (sys) return { page: sys, moved: false }
  const own = venueSlug ? '/locations/' + venueSlug + '/p/' : null
  const [rest, scope] = path.startsWith('/p/') ? [path.slice(3), tenantPages]
    : own && path.startsWith(own) ? [path.slice(own.length), venuePages]
    : [null, null]
  if (rest === null) return null
  return findPageAt(scope.filter(p => !p.system_key), pathSlugs(rest))
}

// A link to a page's old address: the page's title and its address now
// (the anchor kept), else null.
function movedLink(href, where) {
  const v = String(href || '')
  if (!v || v.startsWith('#')) return null
  const [path, hash] = v.split('#')
  const hit = pageAtPath(path, where)
  if (!hit?.moved) return null
  const to = pageHref(hit.page, where.venueSlug, hash || undefined)
  return to === v ? null : { title: hit.page.title || hit.page.slug, href: to }
}

// The kinds of link a person picks from, and the one a kept link is.
const KINDS = [
  { value: 'page', label: 'A page of yours' }, { value: 'web', label: 'A web address' }, { value: 'phone', label: 'Phone' }, { value: 'email', label: 'Email' },
]
const BARE = { phone: /^tel:/i, email: /^mailto:/i }
function kindOf(href) {
  const v = String(href || '').trim()
  if (BARE.phone.test(v)) return 'phone'
  if (BARE.email.test(v)) return 'email'
  return v && !/^[/#]/.test(v) ? 'web' : 'page'
}

// What was typed as a link the site will draw (shared/links.js: never
// javascript: or data:, a bare example.com gets https://), or null. The (0) in
// +44 (0)1920 is for dialling at home: with the + it makes a number that fails.
function typedAs(kind, text) {
  const t = text.trim()
  if (!t) return null
  if (kind === 'phone') return /^\+?[\d\s().-]{5,}$/.test(t) ? siteLink('tel:' + t.replace(/^(\+.*?)\(0\)/, '$1').replace(/[^\d+]/g, '')) : null
  if (kind === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? siteLink('mailto:' + t) : null
  return siteLink(t)
}
const TYPED = {
  web: { label: 'Web address', placeholder: 'example.com/menu', type: 'url', why: 'That isn\'t a web address. Type it as you see it in the browser, such as example.com/menu.' },
  phone: { label: 'Phone number', placeholder: '01920 000000', type: 'tel', why: 'That isn\'t a phone number.' },
  email: { label: 'Email address', placeholder: 'hello@example.com', type: 'email', why: 'That isn\'t an email address.' },
}

function summarise(href, pages, currentAnchors, where) {
  const v = String(href || '')
  if (!v) return ''
  const part = (name, a) => (a ? name + ', ' + a : name)
  if (v.startsWith('#modal/')) {
    const [slug, a] = v.slice('#modal/'.length).split(':')
    const p = pages.find(x => x.slug === slug && x.kind === 'modal')
    return part((p?.title || slug) + ' (pop-up)', a)
  }
  if (v.startsWith('#')) {
    const a = v.slice(1)
    return 'This page, ' + (a ? currentAnchors.find(x => x.id === a)?.label || a : 'the top')
  }
  if (BARE.phone.test(v)) return 'Call ' + v.replace(BARE.phone, '')
  if (BARE.email.test(v)) return 'Email ' + v.replace(BARE.email, '').split('?')[0]
  const [path, hash] = v.split('#')
  const found = pageAtPath(path, where)
  if (found) return part((found.page.title || found.page.slug) + (found.moved ? ' (old address)' : ''), hash)
  const own = { '/': 'Home', '/menu': 'Menu', '/locations': 'Venues page', '/order': 'Order online' }[path]
  return own ? part(own, hash) : v
}

// The anchor a link names that no block on its page has: { anchor, here }
// (here: the page being edited), or null. On the site a block carries an id
// only when it has one (renderer.eta), so such a link goes nowhere. The page
// being edited is judged by its blocks as they are now. Pages the builder
// can't see are not judged: a #x link in the header and footer (they sit on
// every page), built-in pages, other locations' pages.
function missingAnchor(href, { pages, venueSlug, currentPath, currentBlocks, currentAnchors, homeAnchors, where }) {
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
  // The page as the site finds it, also at an old address it forwards from.
  const found = pageAtPath(path, where)
  const p = found && found.page.kind !== 'modal' && !found.page.system_key ? found.page : null
  if (p && currentPath && pageHref(p, venueSlug) === currentPath) return here(a)
  return p && !has(collectAnchors(p.blocks), a) ? { anchor: a, here: false } : null
}

// The block that carries an anchor of its own (#reservations: Reservations
// widget), or null.
function blockWithAnchor(anchor) {
  const type = Object.keys(ANCHOR_FALLBACK).find(k => ANCHOR_FALLBACK[k] === anchor)
  return type ? (BLOCK_BY_KEY[type]?.label || type) : null
}

/** `label` names what the link is for, for a screen reader; `placeholder` is what the box says while there is none. */
export function LinkPicker({ value, onChange, placeholder = 'Choose a link', className = '', label: name = 'Link' }) {
  const api = useApi()
  const catalog = useContext(LinkCatalogContext)
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState('page')
  const [typed, setTyped] = useState('')
  const [typedRefused, setTypedRefused] = useState(false)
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
      const width = Math.min(Math.max(r.width, 460), window.innerWidth - 16)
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
    // Taken first: Escape closes this list, not the window it was opened from.
    function onKey(e) {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  // The reason sits under the box at the foot of the list: scroll to it.
  useEffect(() => {
    if (typedRefused) refusalRef.current?.scrollIntoView({ block: 'nearest' })
  }, [typedRefused])

  const { data: tenantRead } = useQuery({
    queryKey: ['website-pages', 'tenant'],
    queryFn:  () => api.get('/website/pages?venue_id=tenant'),
    staleTime: 15_000,
  })
  const { data: venueRead } = useQuery({
    queryKey: ['website-pages', catalog.venueId],
    queryFn:  () => api.get(`/website/pages?venue_id=${catalog.venueId}`),
    enabled:  !!catalog.venueId,
    staleTime: 15_000,
  })
  // The location's name, for its group of pages.
  const { data: venues = NONE } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
    enabled:  !!catalog.venueId,
  })
  const tenantPages = tenantRead || NONE
  const venuePages = (catalog.venueId && venueRead) || NONE
  const venueName = venues.find(v => v.id === catalog.venueId)?.name || 'the venue'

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

  // Each scope's pages as the builder's menu lists them, then the modals.
  const tenantTree = useMemo(() => pageTree(tenantPages.filter(p => p.kind !== 'modal')), [tenantPages])
  const venueTree = useMemo(() => pageTree(venuePages.filter(p => p.kind !== 'modal')), [venuePages])
  const modals = useMemo(() => [
    ...siblingGroup(tenantPages, { kind: 'modal' }),
    ...siblingGroup(venuePages, { kind: 'modal' }),
  ], [tenantPages, venuePages])
  // The built-in Order online page is listed with the pages once it exists.
  const hasOrderPage = tenantPages.some(p => p.system_key === 'order')
  const where = { tenantPages, venuePages, venueSlug: catalog.venueSlug }
  const missing = missingAnchor(value, {
    pages, venueSlug: catalog.venueSlug, currentPath: catalog.currentPath || null,
    currentBlocks: catalog.currentBlocks || [], currentAnchors, homeAnchors, where,
  })
  const missingBlock = missing ? blockWithAnchor(missing.anchor) : null

  // It opens on the kind of link there is now, with it in the box to change.
  function openList() {
    const now = kindOf(value)
    setKind(now)
    setTyped(now === 'page' ? '' : String(value || '').replace(BARE[now] || '', ''))
    setTypedRefused(false)
    setOpen(o => !o)
  }
  function pickKind(next) {
    setKind(next)
    setTyped(next !== 'page' && next === kindOf(value) ? String(value || '').replace(BARE[next] || '', '') : '')
    setTypedRefused(false)
  }
  function pick(href) {
    onChange(href)
    setOpen(false)
  }
  function takeTyped() {
    if (!typed.trim()) return
    const href = typedAs(kind, typed)
    if (href) pick(href)
    else setTypedRefused(true)
  }
  // A link saved before the check, or by hand, that the site won't draw.
  const refused = !!value && !siteLink(value)

  const label = summarise(value, pages, currentAnchors, where)
  // A link to a page's old address: it forwards, but the new one is better.
  const moved = refused ? null : movedLink(value, where)

  const box = TYPED[kind]
  return (
    <div className={cn('relative min-w-0', className)}>
      <div className="flex items-stretch gap-1 min-w-0">
        {/* kit-ok: a box that opens the list of links, as a Pick does its own */}
        <button ref={triggerRef} type="button" onClick={openList} aria-haspopup="dialog" aria-expanded={open} aria-label={name + ': ' + (value ? label : placeholder)}
          className={cn(inputCls, 'flex-1 min-w-0 inline-flex items-center gap-2 text-left hover:bg-muted office:hover:bg-accent')}>
          <Link2 className="w-4 h-4 text-muted-foreground shrink-0" />
          <span className={cn('flex-1 min-w-0 truncate', !value && 'text-muted-foreground')}>{value ? label : placeholder}</span>
          <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
        </button>
        {value && <IconBtn icon={X} label="Take the link off" onClick={() => onChange('')} />}
      </div>
      {refused && <Note tone="late" className="mt-1">Your website can&apos;t use this link, so tapping it does nothing. Pick another one.</Note>}
      {moved && (
        <Note className="mt-1 space-y-2" testid="link-moved">
          <p>{moved.title} has moved to <span className="break-all">{moved.href}</span>. The old address still takes guests there, but the new one is better.</p>
          <Btn className="text-foreground" onClick={() => onChange(moved.href)}>Use the new address</Btn>
        </Note>
      )}
      {!refused && missing && (
        <Note className="mt-1">
          This link goes to a part of {missing.here ? 'this page' : 'that page'} called {missing.anchor}, and there isn&apos;t one.{' '}
          {missingBlock
            ? `Add the ${missingBlock} block to ${missing.here ? 'this' : 'that'} page, or pick another link.`
            : `Give a block that name in its settings, under Link to this block, or pick another link.`}
        </Note>
      )}
      {open && createPortal(
        <div ref={popRef} role="dialog" aria-label="Where the link goes" data-testid="link-list"
          style={{ position: 'fixed', left: coords.left, width: coords.width, zIndex: 9999, maxHeight: coords.maxHeight,
            ...(coords.top != null ? { top: coords.top } : { bottom: coords.bottom }) }}
          className="overflow-y-auto bg-background border rounded-xl shadow-xl p-3 text-sm space-y-3">
          <Segmented value={kind} options={KINDS} onChange={pickKind} label="What kind of link" />
          {box ? (
            <div className="space-y-2">
              <Field label={box.label}>
                <input value={typed} type="text" inputMode={box.type} autoCapitalize="none" placeholder={box.placeholder} aria-invalid={typedRefused}
                  onChange={e => { setTyped(e.target.value); setTypedRefused(false) }}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); takeTyped() } }} className={inputCls} />
              </Field>
              {typedRefused && <p ref={refusalRef} className="text-sm text-red-700" role="alert">{box.why}</p>}
              <Btn kind="main" disabled={!typed.trim()} onClick={takeTyped}>Use it</Btn>
            </div>
          ) : (
            <>
              <Group title="Your pages">
                <Row label="Home" hint="/" onClick={() => pick('/')} />
                {catalog.currentPath !== '/' && homeAnchors.map(a => (
                  <Row key={'home-' + a.id} label={a.label} hint="part of Home" depth={1} onClick={() => pick('/#' + a.id)} />
                ))}
                <Row label="Menu" hint="/menu" onClick={() => pick('/menu')} />
                <Row label="Venues page" hint="/locations" onClick={() => pick('/locations')} />
                {!hasOrderPage && <Row label="Order online" hint="/order" onClick={() => pick('/order')} />}
                <PageRows tree={tenantTree} venueSlug={catalog.venueSlug} pick={pick} />
              </Group>
              {venueTree.length > 0 && (
                <Group title={'Pages of ' + venueName}>
                  <PageRows tree={venueTree} venueSlug={catalog.venueSlug} pick={pick} />
                </Group>
              )}
              {catalog.currentLabel !== null && <Group title={catalog.currentBlocks?.length ? 'On this page' : catalog.currentLabel || 'This page'}>
                <Row label="The top of the page" onClick={() => pick('#')} />
                {currentAnchors.map(a => <Row key={a.id} label={a.label} hint={'#' + a.id} onClick={() => pick('#' + a.id)} />)}
                {!!catalog.currentBlocks?.length && !currentAnchors.length && (
                  <p className="px-3 text-sm text-muted-foreground">To link to a block here, give it a name in its settings, under Link to this block.</p>
                )}
              </Group>}
              {catalog.popups !== false && modals.length > 0 && (
                <Group title="Pop-ups">
                  {modals.map(p => (
                    <div key={p.id}>
                      <Row label={p.title} hint="opens over the page" onClick={() => pick(pageHref(p, catalog.venueSlug))} />
                      {collectAnchors(p.blocks).map(a => (
                        <Row key={p.id + a.id} label={a.label} hint={'part of ' + p.title} depth={1} onClick={() => pick('#modal/' + p.slug + ':' + a.id)} />
                      ))}
                    </div>
                  ))}
                </Group>
              )}
            </>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}

function Group({ title, children }) {
  return (
    <div>
      <p className="px-3 pb-1 text-sm font-semibold">{title}</p>
      {children}
    </div>
  )
}

// One scope's pages, each indented by its depth, its parts one more.
function PageRows({ tree, venueSlug, pick }) {
  return tree.map(({ page: p, depth }) => {
    const href = pageHref(p, venueSlug)
    return (
      <div key={p.id}>
        <Row label={p.title} hint={href} depth={depth} onClick={() => pick(href)} />
        {collectAnchors(p.blocks).map(a => (
          <Row key={p.id + a.id} label={a.label} hint={'part of ' + p.title} depth={depth + 1} onClick={() => pick(href + '#' + a.id)} />
        ))}
      </div>
    )
  })
}

function Row({ label, hint, onClick, depth = 0 }) {
  return (
    // kit-ok: the whole row is one tap target
    <button type="button" onClick={onClick} style={{ paddingLeft: 12 + depth * 16 }}
      className="w-full text-left pr-3 min-h-[48px] rounded-lg hover:bg-muted office:hover:bg-accent flex items-center gap-3 touch-manipulation">
      <span className="flex-1 min-w-0 truncate">{label}</span>
      {hint && <span className="text-xs text-muted-foreground truncate max-w-[45%]">{hint}</span>}
    </button>
  )
}
