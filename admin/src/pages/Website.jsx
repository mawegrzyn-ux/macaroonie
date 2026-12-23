// src/pages/Website.jsx
//
// Tenant Website Builder — admin page.
//
// One TanStack Query for the singleton website_config; sibling queries for
// gallery / pages / menus / opening-hours / allergens. Sections each have
// their own save flow so the page never holds a giant pending form.
//
// First-time visit: GET /website/config returns {} → onboarding card asks
// for a subdomain slug then POSTs to create the row.


// The parts are in components/website/: publish.jsx, domain.jsx, site.jsx,
// brand.jsx, venueInfo.jsx and venueContent.jsx.

import { useState, useEffect, useMemo, lazy, Suspense } from 'react'
import { useSearchParams, useNavigate, Link, Navigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Globe, Palette, LayoutTemplate, Image as ImageIcon, FileText, BookOpen, AlertTriangle, Clock, MapPin, Phone,
  ShoppingBag, Truck, Calendar, Search, BarChart3, Eye, EyeOff, ExternalLink, Loader2, Shield, Megaphone, PanelTop,
  PanelBottom, Blocks, CalendarCheck, ArrowRight,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { cn } from '@/lib/utils'
import { PageBuilder } from '@/components/website-builder/PageBuilder'
import { useLeaveGuardRoot, LeaveGuardProvider, useGuard } from '@/components/website-builder/leaveGuard'
import { GoToContext } from '@/components/website-builder/goTo'
import { BrandHeaderSection } from '@/components/website-builder/BrandHeaderSection'
import { BrandFooterSection } from '@/components/website-builder/BrandFooterSection'
import { isBuilderKey, pageItemId, listKey, sectionOf, ownsReadOnly, PagesShellContext } from '@/components/website-builder/pages/shell'
import { PagesRail } from '@/components/website-builder/pages/PagesRail'
import { PublishButton, StagingModal, PublishModal } from '@/components/website/publish'
import { TenantDomainSection } from '@/components/website/domain'
import { TenantLocationsSection, TenantSeoSection, TenantLegalSection, BrandAnalyticsSection, BrandBannerSection } from '@/components/website/site'
import { FindUsSection, ContactSection, BookingSection, HoursSection, OrderingSection, DeliverySection } from '@/components/website/venueInfo'
import { GallerySection, MenuSection, AllergensSection } from '@/components/website/venueContent'
import { BrandSection } from '@/components/website/brand'

// The same for a list of pages not read yet.
const NO_PAGES = []

// A page's or modal's own item in the Page builder, and All pages / All
// modals (nested pages, 22 Dec 2026), each loaded only when opened.
const PageEditor = lazy(() => import('@/components/website-builder/pages/PageEditor'))

const PageList = lazy(() => import('@/components/website-builder/pages/PageLists'))

// ── Section lists ────────────────────────────────────────────
//
// Grouped by operator job, not by table. TENANT_NAV = site chrome.
// VENUE_NAV = /locations/{slug}. One-venue tenants get SINGLE_VENUE_NAV:
// one list, no Tenant vs Location split, locations index hidden.
//
// Since migration 241 this file is two pages, each with its own main menu
// entry: Website (/website: the settings below) and Page builder
// (/website/builder: the pages built from blocks, BUILD_* below). A section
// asked for on the wrong page (?section=) is sent to the right one
// (isBuilderKey(), the one test). The Reservations widget is its own page
// too (/website/reservations-widget).
//
// The Page builder's menu (nested pages, 22 Dec 2026) is PagesRail: Pages
// (New page, All pages, Home, then each page as a tree) and Modals (New
// modal, All modals, then each modal). A page or modal opens as its own
// section, tenant-p:<id> or p:<id> (components/website-builder/pages/shell.js).

const withMode = (items, mode) => items.map(i => ({ ...i, mode }))

// The Page builder's sections with a name of their own (the h1); each page's
// or modal's own section is named by the page.
const BUILD_TENANT = [
  { key: 'tenant-page',   label: 'Home',       icon: LayoutTemplate },
  { key: 'tenant-pages',  label: 'All pages',  icon: FileText },
  { key: 'tenant-modals', label: 'All modals', icon: FileText },
]

const BUILD_VENUE = [
  { key: 'page',     label: 'Location page', icon: LayoutTemplate },
  { key: 'pages',    label: 'All pages',     icon: FileText },
  { key: 'modals',   label: 'All modals',    icon: FileText },
]

const CHROME_ITEMS = [
  { key: 'tenant-header', label: 'Header',         icon: PanelTop },
  { key: 'tenant-footer', label: 'Footer',         icon: PanelBottom },
]

const RESTAURANT_ITEMS = [
  { key: 'hours',     label: 'Opening hours', icon: Clock },
  { key: 'find',      label: 'Find us',       icon: MapPin },
  { key: 'contact',   label: 'Contact',       icon: Phone },
  { key: 'gallery',   label: 'Gallery',       icon: ImageIcon },
  { key: 'menu',      label: 'PDF menus',     icon: BookOpen },
  { key: 'allergens', label: 'Allergens',     icon: AlertTriangle },
]

const GUEST_ITEMS = [
  { key: 'booking',  label: 'Booking',         icon: Calendar },
  { key: 'ordering', label: 'Online ordering', icon: ShoppingBag },
  { key: 'delivery', label: 'Delivery',        icon: Truck },
]

const SITE_ITEMS = [
  { key: 'tenant-brand',     label: 'Look & layout',     icon: Palette },
  { key: 'tenant-domain',    label: 'Domain',            icon: Globe },
  { key: 'tenant-seo',       label: 'SEO',               icon: Search },
  { key: 'tenant-legal',     label: 'Legal & cookies',   icon: Shield },
  { key: 'tenant-analytics', label: 'Analytics',         icon: BarChart3 },
  { key: 'tenant-banner',    label: 'Emergency banner',  icon: Megaphone },
]

const LOCATIONS_ITEMS = [
  { key: 'tenant-locations', label: 'Locations index', icon: MapPin },
]

// Website (the settings).
const TENANT_NAV = [
  { label: 'Header & footer', items: CHROME_ITEMS },
  { label: 'Locations',       items: LOCATIONS_ITEMS },
  { label: 'Site',            items: SITE_ITEMS },
]

const VENUE_NAV = [
  { label: 'Restaurant',   items: RESTAURANT_ITEMS },
  { label: 'Book & order', items: GUEST_ITEMS },
]

const SINGLE_VENUE_NAV = [
  { label: 'Header & footer', items: withMode(CHROME_ITEMS, 'tenant') },
  // No separate "Location page"/"Identity" for single-venue tenants — the
  // Home page (Page builder) already gets this venue's data merged in, the
  // Restaurant-group blocks below can be dropped straight onto it, and
  // Brand & theme (Site group) is the only identity/theme editor needed.
  { label: 'Restaurant',   items: withMode(RESTAURANT_ITEMS, 'venue') },
  { label: 'Book & order', items: withMode(GUEST_ITEMS, 'venue') },
  { label: 'Site',         items: withMode(SITE_ITEMS, 'tenant') },
]

// Page builder: the names of its sections (the h1, jumpTo()); its menu is
// PagesRail.
const BUILD_TENANT_NAV = [{ label: 'Pages', items: BUILD_TENANT }]

const BUILD_VENUE_NAV  = [{ label: 'Pages', items: BUILD_VENUE }]

const BUILD_SINGLE_NAV = [{ label: 'Pages', items: withMode(BUILD_TENANT, 'tenant') }]

function flattenNav(groups) {
  return groups.flatMap(g => g.items)
}

function NavGroups({ groups, active, onSelect }) {
  return (
    <nav className="px-1">
      {groups.map((g, i) => (
        <div key={g.label} className={cn(i > 0 && 'mt-3 pt-3 border-t')}>
          <p className="px-3 mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {g.label}
          </p>
          <div className="space-y-0.5">
            {g.items.map(s => {
              const Icon = s.icon
              return (
                <button key={s.key} type="button" onClick={() => onSelect(s)}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors',
                    active === s.key
                      ? 'bg-primary/10 text-primary font-medium'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}>
                  <Icon className="w-4 h-4 shrink-0" />
                  {s.label}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </nav>
  )
}

// A link in the rail to one of the website's other pages (Page builder,
// Website, Reservations widget). A Link, so it works for View users too.
function RailLink({ to, icon: Icon, children, testId }) {
  // With page builder changes not saved, ask first (leaveGuard.jsx). A tap
  // with Ctrl or Cmd (a new tab) leaves this page as it is.
  const guard = useGuard()
  const navigate = useNavigate()
  function onClick(e) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    guard(() => navigate(to))
  }
  return (
    <Link to={to} data-testid={testId} onClick={onClick}
      className="w-full flex items-center gap-2.5 px-3 min-h-[44px] rounded-md text-sm text-muted-foreground hover:bg-accent hover:text-foreground touch-manipulation">
      <Icon className="w-4 h-4 shrink-0" />
      {/* Wraps onto a second line in the narrow rail rather than cut the page's name short */}
      <span className="flex-1 min-w-0 leading-tight py-1">{children}</span>
      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
    </Link>
  )
}

// ── Shared layout primitives ────────────────────────────────
//
// SectionCard, FormRow, TextInput, TextArea, Toggle, refusalText(), SaveBar,
// FileUpload and ImageField are in components/website-builder/pages/
// formParts.jsx, shared with the page editor and lists there.

// ── Onboarding: create the venue's location-page row ─────────

function OnboardingCard({ venueId, venueName, onCreated }) {
  const api = useApi()
  const qc  = useQueryClient()
  const [error, setError] = useState(null)

  const create = useMutation({
    mutationFn: () => api.post('/website/config', { venue_id: venueId }),
    onSuccess: (cfg) => {
      qc.invalidateQueries({ queryKey: ['website-config', venueId] })
      qc.invalidateQueries({ queryKey: ['website-configs'] })
      onCreated?.(cfg)
    },
    onError: (e) => setError(e?.body?.error || e.message || 'Create failed'),
  })

  return (
    <div className="max-w-xl mx-auto mt-12">
      <div className="border rounded-xl bg-background p-8">
        <h2 className="text-lg font-semibold mb-1">
          Create location page for {venueName || 'this venue'}
        </h2>
        <p className="text-sm text-muted-foreground mb-6">
          The site lives at one tenant URL — this venue gets a page at
          <code className="mx-1 px-1.5 py-0.5 rounded bg-muted text-xs">/locations/{venueName?.toLowerCase().replace(/[^a-z0-9]+/g,'-') || 'this-venue'}</code>.
          You can then customise the hero, gallery, hours, address and more.
        </p>
        {error && <p className="text-xs text-destructive mb-3">{error}</p>}
        <button
          onClick={() => create.mutate()} disabled={create.isPending}
          className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-5 py-2.5 min-h-[44px] inline-flex items-center gap-2 disabled:opacity-50"
        >
          {create.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
          Create location page
        </button>
      </div>
    </div>
  )
}

// ── Page shell + section router ─────────────────────────────

// `builder`: the Page builder page (/website/builder) instead of the Website
// page (/website). admin/src/routes/website.jsx gives the two different keys, so nothing one
// page had open carries over to the other.
export default function Website({ builder = false }) {
  const api = useApi()
  const qc  = useQueryClient()
  const navigate = useNavigate()
  // Asks before anything closes a page builder with changes not saved.
  const leave = useLeaveGuardRoot()
  // Website CMS = View: every section can be opened and read, but its
  // controls are disabled, and there is no Publish button.
  const { canManage } = usePermission('website')
  const [searchParams, setSearchParams] = useSearchParams()
  const sectionParam = searchParams.get('section')
  // A section in the address that lives on another page: the page builder's
  // are on /website/builder, the rest on /website, the widget on its own page.
  const elsewhere = !sectionParam ? null
    : sectionParam === 'tenant-widget' ? '/website/reservations-widget'
    : isBuilderKey(sectionParam) !== builder
      ? `${builder ? '/website' : '/website/builder'}?${searchParams.toString()}`
      : null
  const firstTenant = builder ? 'tenant-page' : 'tenant-header'
  const firstVenue  = builder ? 'page' : 'hours'
  // 'tenant' edits the tenant_site row; 'venue' edits a venue's website_config.
  const [mode, setMode] = useState(() =>
    sectionParam && !String(sectionParam).startsWith('tenant-') ? 'venue' : 'tenant')
  // A page named with All pages or All modals opens that page (sectionOf()).
  const [active, setActive] = useState(() => sectionOf(sectionParam, searchParams.get('page')) || firstTenant)
  const [publishOpen, setPublishOpen] = useState(false)
  const [stagingOpen, setStagingOpen] = useState(false)
  // A roll back from History (Copy to staging, Put live now) rewrote
  // staging: the open section, its page builder and their undo history start
  // afresh from the records read again (a roll back is refused while
  // anything here has changes not saved, so nothing is lost).
  const [freshAfter, setFreshAfter] = useState(0)
  const [venueId, setVenueId] = useState(() => searchParams.get('venue') || null)
  // Go to block from the Publish window's check (step S2): the page to open
  // and the block to select, passed down in GoToContext (goTo.js).
  const [goToTarget, setGoToTarget] = useState(null)
  const goTo = useMemo(() => ({
    target: goToTarget,
    clear: (part) => setGoToTarget(t => {
      if (!t) return t
      const n = { ...t, [part]: null }
      return n.page || n.block ? n : null
    }),
  }), [goToTarget])

  // The Page builder's pages (components/website-builder/pages/): a new
  // page's brief for Pepper, asked once its builder opens (ask); the page
  // just made (made: its details open, and it isn't read as gone before the
  // list has it); the new page or modal form to open, with Inside filled in
  // (creating).
  const [ask, setAsk] = useState(null)
  const [made, setMade] = useState(null)
  const [creating, setCreating] = useState(null)
  // Another location: a new page form asked for the last one isn't opened on
  // this one's list later.
  useEffect(() => { setCreating(null) }, [venueId])

  useEffect(() => {
    if (!sectionParam || elsewhere) return
    const page = searchParams.get('page'), block = searchParams.get('block')
    // A page or modal opens as its own section, straight away; its block is
    // then selected by its page builder.
    const section = sectionOf(sectionParam, page)
    setActive(section)
    setMode(String(section).startsWith('tenant-') ? 'tenant' : 'venue')
    setMade(null)
    const venue = searchParams.get('venue')
    if (venue) setVenueId(venue)
    setGoToTarget(pageItemId(section) ? (block ? { page: null, block } : null) : (page || block ? { page, block } : null))
    const next = new URLSearchParams(searchParams)
    for (const k of ['section', 'venue', 'page', 'block']) next.delete(k)
    setSearchParams(next, { replace: true })
  }, [sectionParam, elsewhere, searchParams, setSearchParams])

  // A problem the check found: its page in the page builder, its block selected.
  function goToIssue(issue) {
    const place = issue.place || {}
    const q = new URLSearchParams({ section: place.section || 'tenant-page' })
    if (place.venue_id) q.set('venue', place.venue_id)
    if (place.page_id) q.set('page', place.page_id)
    if (issue.block_id) q.set('block', issue.block_id)
    leave.guard(() => { setPublishOpen(false); navigate(`/website/builder?${q}`) })
  }

  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })

  const { data: tenantSite } = useQuery({
    queryKey: ['tenant-site'],
    queryFn:  () => api.get('/website/tenant-site'),
  })

  const { data: allConfigs = [] } = useQuery({
    queryKey: ['website-configs'],
    queryFn:  () => api.get('/website/configs'),
  })

  // Tenant-level pages: the Page builder's menu in tenant mode.
  const tenantPagesQuery = useQuery({
    queryKey: ['website-pages', 'tenant'],
    queryFn:  () => api.get('/website/pages?venue_id=tenant'),
  })
  const tenantPagesRead = tenantPagesQuery.data
  const tenantPages = tenantPagesRead || NO_PAGES
  // A location's pages: the Page builder's menu in venue mode (a group with
  // several locations). The location's own, never the last one's while they
  // load: no placeholder data.
  const railVenue = builder && mode === 'venue' && venues.length > 1 ? venueId : null
  const venuePagesQuery = useQuery({
    queryKey: ['website-pages', railVenue],
    queryFn:  () => api.get(`/website/pages?venue_id=${railVenue}`),
    enabled:  !!railVenue,
  })
  // The rail's read: its rows, and why it failed with Try again.
  const railRead = railVenue ? venuePagesQuery : tenantPagesQuery
  const railPages = railRead.data

  // The first venue, also when the address named one that isn't this group's.
  useEffect(() => {
    if (!venues.length) return
    if (!venueId || !venues.some(v => v.id === venueId)) setVenueId(venues[0].id)
  }, [venues, venueId])

  const { data: config, isLoading } = useQuery({
    queryKey: ['website-config', venueId],
    queryFn:  () => api.get(`/website/config?venue_id=${venueId}`),
    enabled:  !!venueId,
  })

  const hasConfig = !!config?.id

  if (elsewhere) return <Navigate to={elsewhere} replace />

  if (!venues.length) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
        No venues found. Create a venue first.
      </div>
    )
  }

  const currentVenue = venues.find(v => v.id === venueId)
  const soleVenue    = venues.length === 1
  const navGroups    = builder
    ? (soleVenue ? BUILD_SINGLE_NAV : (mode === 'tenant' ? BUILD_TENANT_NAV : BUILD_VENUE_NAV))
    : (soleVenue ? SINGLE_VENUE_NAV : (mode === 'tenant' ? TENANT_NAV : VENUE_NAV))
  const navItems     = flattenNav(builder
    ? (soleVenue ? BUILD_SINGLE_NAV : [...BUILD_TENANT_NAV, ...BUILD_VENUE_NAV])
    : (soleVenue ? SINGLE_VENUE_NAV : [...TENANT_NAV, ...VENUE_NAV]))
  const sectionLabel = navItems.find(s => s.key === active)?.label

  // A section's mode: its own, else tenant for a tenant- key, else venue.
  // madeRow: a page just made, opened in its own section.
  function openSection(item, madeRow = null) {
    setMode(item.mode || (String(item.key).startsWith('tenant-') ? 'tenant' : 'venue'))
    setActive(item.key)
    setMade(madeRow ? { id: madeRow.id, row: madeRow, at: Date.now() } : null)
  }
  function selectNav(item) {
    // The section already open: nothing to ask about.
    if (item.key === active) return
    leave.guard(() => openSection(item))
  }

  // To a section by its key: here, or on the page that has it (the header
  // and opening hours from the page builder, the widget's own page).
  function jumpTo(key, venue = null) {
    leave.guard(() => jumpNow(key, venue))
  }
  function jumpNow(key, venue) {
    if (key === 'tenant-widget') { navigate('/website/reservations-widget'); return }
    if (isBuilderKey(key) !== builder) {
      const q = new URLSearchParams({ section: key })
      if (venue) q.set('venue', venue)
      navigate(`${builder ? '/website' : '/website/builder'}?${q}`)
      return
    }
    const item = navItems.find(s => s.key === key)
    if (item) { openSection(item); return }
    if (String(key).startsWith('tenant-')) { setMode('tenant'); setActive(key); return }
    setMode('venue')
    setActive(key)
  }

  const liveHost = tenantSite?.subdomain_slug ? `${tenantSite.subdomain_slug}.macaroonie.com` : null

  // What the Page builder gives its pages parts (pages/shell.js).
  const railTenant = mode === 'tenant' || soleVenue
  // A location with no website yet: its main area is the set up card, so the
  // rail offers no New page, New modal or pages for it.
  const railSetUp = railTenant || hasConfig
  // A page's editor, All pages and All modals keep their own View rules
  // (ownsReadOnly()); the rest of the sections are read only for View here.
  // Never the set up card, which is a location's with no website yet.
  const ownRules = ownsReadOnly(active) && (mode === 'tenant' || hasConfig)
  const pagesShell = {
    open(key, { guard = true, made: madeRow = null } = {}) {
      const go = () => openSection({ key }, madeRow)
      if (!guard) go()
      else if (key !== active) leave.guard(go)
    },
    startNew({ tenant, kind, parentId = null }) {
      leave.guard(() => {
        setCreating({ kind, parent_id: parentId, seq: Date.now() })
        openSection({ key: listKey(tenant, kind) })
      })
    },
    creating,
    doneCreating: () => setCreating(null),
    ask,
    setAsk,
    made,
  }
  // A page's or modal's own section names itself (PageEditor's h1).
  const pageOpen = !!pageItemId(active)

  return (
    <LeaveGuardProvider value={leave.value}>
    <GoToContext.Provider value={goTo}>
    <PagesShellContext.Provider value={pagesShell}>
    <div className="flex h-full overflow-hidden" data-testid={builder ? 'page-builder' : 'website-settings'}>
      <aside className="w-56 shrink-0 border-r overflow-y-auto py-4 px-2">
        {canManage && tenantSite?.id && <PublishButton tenantSite={tenantSite} onClick={() => setPublishOpen(true)} onStaging={() => setStagingOpen(true)} />}
        <div className="px-1 mb-3 pb-3 border-b space-y-0.5" data-testid="website-pages">
          <p className="px-3 mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {builder ? 'Page builder' : 'Website'}
          </p>
          {builder
            ? <RailLink to="/website" icon={Globe} testId="website-settings-link">Website settings</RailLink>
            : <RailLink to="/website/builder" icon={Blocks} testId="page-builder-link">Page builder</RailLink>}
          <RailLink to="/website/reservations-widget" icon={CalendarCheck} testId="reservations-widget-link">Booking widget</RailLink>
        </div>
        {!soleVenue && (
          <div className="px-2 mb-3 space-y-1">
            <button type="button" onClick={() => leave.guard(() => { setMode('tenant'); setActive(firstTenant) })}
              className={cn('w-full text-left px-3 min-h-[48px] rounded-md text-xs font-semibold uppercase tracking-wide touch-manipulation',
                mode === 'tenant' ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent')}>
              Site
            </button>
            <div className="pt-1">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide px-3 mb-1">
                This location
              </p>
              <select
                value={venueId ?? ''}
                onChange={e => { const v = e.target.value; leave.guard(() => { setVenueId(v); setMode('venue'); setActive(firstVenue) }) }}
                className="w-full border rounded-md px-2 py-1.5 text-sm bg-background min-h-[48px] touch-manipulation">
                {venues.map(v => {
                  const hasPage = allConfigs.some(c => c.venue_id === v.id && c.config_id)
                  return <option key={v.id} value={v.id}>{v.name}{hasPage ? '' : ' (not set up)'}</option>
                })}
              </select>
            </div>
          </div>
        )}

        {builder
          ? <PagesRail tenant={railTenant} pages={railPages} active={active} canManage={canManage}
              error={railRead.error} retrying={railRead.isFetching} onRetry={() => railRead.refetch()}
              setUp={railSetUp}
              onSelect={selectNav} onNew={kind => pagesShell.startNew({ tenant: railTenant, kind })} />
          : <NavGroups groups={navGroups} active={active} onSelect={selectNav} />}
      </aside>
      {canManage && publishOpen && tenantSite?.id && (
        <PublishModal tenantSite={tenantSite} onClose={() => setPublishOpen(false)} onGoTo={goToIssue}
          onRestored={() => setFreshAfter(n => n + 1)} />
      )}
      {canManage && stagingOpen && tenantSite?.id && (
        <StagingModal tenantSite={tenantSite} onClose={() => setStagingOpen(false)} />
      )}

      <main key={freshAfter} className="flex-1 overflow-y-auto">
        <div className={cn('p-6', !isBuilderKey(active) && 'max-w-3xl mx-auto')}>
          {!pageOpen && (
          <div className="mb-6">
            {mode === 'tenant' || soleVenue ? (
              <>
                <h1 className="text-xl font-semibold">{sectionLabel}</h1>
                {liveHost && (
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {tenantSite.is_published ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600">
                        <Eye className="w-3.5 h-3.5"/> Live
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <EyeOff className="w-3.5 h-3.5"/> Unpublished
                      </span>
                    )}
                    <span className="mx-2">·</span>
                    <a href={`https://${liveHost}`} target="_blank" rel="noopener"
                       className="text-primary hover:underline inline-flex items-center gap-1">
                      {liveHost} <ExternalLink className="w-3 h-3" />
                    </a>
                  </p>
                )}
              </>
            ) : (
              <>
                <h1 className="text-xl font-semibold">
                  {currentVenue?.name} — {sectionLabel}
                </h1>
                {liveHost && currentVenue && (
                  <p className="text-sm text-muted-foreground mt-0.5">
                    <a href={`https://${liveHost}/locations/${currentVenue.slug}`}
                       target="_blank" rel="noopener"
                       className="text-primary hover:underline inline-flex items-center gap-1">
                      {liveHost}/locations/{currentVenue.slug}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </p>
                )}
              </>
            )}
          </div>
          )}

          {!canManage && <ReadOnlyNotice what="the website" className="mb-4" />}
          <ReadOnlyFieldset disabled={!canManage && !ownRules}>
          {mode === 'tenant' ? (
            tenantSite
              ? <TenantActiveSection active={active} tenantSite={tenantSite}
                  pages={tenantPages} venues={venues} allConfigs={allConfigs}
                  config={config} venueId={venueId}
                  onJumpTo={jumpTo} />
              : <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
                </div>
          ) : !hasConfig ? (
            <OnboardingCard venueId={venueId} venueName={currentVenue?.name}
              onCreated={() => {
                qc.invalidateQueries({ queryKey: ['website-configs'] })
                qc.invalidateQueries({ queryKey: ['website-config', venueId] })
                // Single-venue tenants have no Location page to land on —
                // in the page builder they go to Home instead, where this
                // venue's data already renders.
                setMode(builder && soleVenue ? 'tenant' : 'venue')
                setActive(builder && soleVenue ? 'tenant-page' : firstVenue)
              }} />
          ) : isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <VenueActiveSection active={active} config={config} venueId={venueId}
              tenantSite={tenantSite} pages={tenantPages} venues={venues}
              onJumpTo={jumpTo} />
          )}
          </ReadOnlyFieldset>
        </div>
      </main>
      {leave.question}
    </div>
    </PagesShellContext.Provider>
    </GoToContext.Provider>
    </LeaveGuardProvider>
  )
}

// The Page builder's pages parts load on first use (React.lazy).
function LazyPart({ children }) {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </div>
    }>
      {children}
    </Suspense>
  )
}

// A page's or modal's own section (tenant-p:<id>, p:<id>), keyed per page:
// a builder for another record is a new builder.
function PageSection({ active, venueId, tenantSite, venues }) {
  const pageId = pageItemId(active)
  return (
    <LazyPart>
      <PageEditor key={(venueId || 'tenant') + ':' + pageId} pageId={pageId} venueId={venueId}
        tenantSite={tenantSite} venues={venues} />
    </LazyPart>
  )
}

// All pages or All modals of the group (venueId null) or a location.
function ListSection({ kind, venueId, venues }) {
  return (
    <LazyPart>
      <PageList key={kind + ':' + (venueId || 'tenant')} kind={kind} venueId={venueId} venues={venues} />
    </LazyPart>
  )
}

function TenantActiveSection({ active, tenantSite, pages, venues, allConfigs, onJumpTo, config, venueId }) {
  if (pageItemId(active)) return <PageSection active={active} venueId={null} tenantSite={tenantSite} venues={venues} />
  switch (active) {
    case 'tenant-page':
      return (
        <PageBuilder
          config={tenantSite}
          blocksField="home_blocks"
          saveEndpoint="/website/tenant-site"
          invalidateKey={['tenant-site']}
          showHeaderField="home_show_header"
          showFooterField="home_show_footer"
          tenantSite={tenantSite}
          pages={pages}
          venues={venues}
          onJumpTo={(key) => onJumpTo(key, venueId)}
        />
      )
    case 'hours':
      return <HoursSection config={config?.id ? config : { venue_id: venueId }} venueId={venueId} />
    case 'tenant-domain':    return <TenantDomainSection    tenantSite={tenantSite} />
    case 'tenant-brand':     return <BrandSection venues={venues} allConfigs={allConfigs} />
    case 'tenant-header':    return <BrandHeaderSection />
    case 'tenant-footer':    return <BrandFooterSection />
    case 'tenant-locations': return <TenantLocationsSection tenantSite={tenantSite} />
    case 'tenant-pages':     return <ListSection kind="page" venueId={null} venues={venues} />
    case 'tenant-modals':    return <ListSection kind="modal" venueId={null} venues={venues} />
    case 'tenant-legal':     return <TenantLegalSection     tenantSite={tenantSite} />
    case 'tenant-seo':       return <TenantSeoSection       tenantSite={tenantSite} />
    case 'tenant-analytics': return <BrandAnalyticsSection />
    case 'tenant-banner':    return <BrandBannerSection />
    default: return null
  }
}

function VenueActiveSection({ active, config, venueId, tenantSite, pages, venues, onJumpTo }) {
  const saveEndpoint = `/website/config?venue_id=${venueId}`
  const invalidateKey = ['website-config', venueId]
  if (pageItemId(active)) return <PageSection active={active} venueId={venueId} tenantSite={tenantSite} venues={venues} />
  switch (active) {
    case 'page':
      return (
        <PageBuilder
          key={venueId}
          config={config}
          blocksField="page_blocks"
          saveEndpoint={saveEndpoint}
          invalidateKey={invalidateKey}
          tenantSite={tenantSite}
          pages={pages}
          venues={venues}
          // "Edit header / footer" and "Edit opening hours" are on the Website
          // page: the chrome is shared, the hours this location's.
          onJumpTo={(key) => onJumpTo(key, venueId)}
        />
      )
    case 'gallery':   return <GallerySection   config={config} />
    case 'menu':      return <MenuSection      config={config} />
    case 'allergens': return <AllergensSection config={config} />
    case 'hours':     return <HoursSection     config={config} venueId={venueId} />
    case 'find':      return <FindUsSection    config={config} />
    case 'contact':   return <ContactSection   config={config} />
    case 'booking':   return <BookingSection   config={config} />
    case 'ordering':  return <OrderingSection  config={config} />
    case 'delivery':  return <DeliverySection  config={config} />
    case 'pages':     return <ListSection kind="page" venueId={venueId} venues={venues} />
    case 'modals':    return <ListSection kind="modal" venueId={venueId} venues={venues} />
    default:
      return (
        <div className="text-sm text-muted-foreground border rounded-xl p-8 text-center bg-background">
          This section is being built. Check back shortly.
        </div>
      )
  }
}
