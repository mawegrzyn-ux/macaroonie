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

import { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react'
import { useSearchParams, useNavigate, Link, Navigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Globe, Palette, LayoutTemplate, Image as ImageIcon, FileText, BookOpen,
  AlertTriangle, Clock, MapPin, Phone, ShoppingBag, Truck, Calendar,
  Search, BarChart3, Eye, EyeOff, Check, X, Trash2, GripVertical,
  Plus, ExternalLink, Loader2, HelpCircle, Copy, Shield, Megaphone,
  PanelTop, PanelBottom, Rocket, CalendarClock, History, Link2,
  Lock, Unlock, Blocks, CalendarCheck, ArrowRight, GitCompare, ListChecks, CheckCircle2, XCircle,
} from 'lucide-react'
import {
  DndContext, closestCenter, PointerSensor, TouchSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, arrayMove, useSortable, rectSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { cn } from '@/lib/utils'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { RichTextEditor } from '@/components/RichTextEditor'
import { PageBuilder } from '@/components/website-builder/PageBuilder'
import { useLeaveGuardRoot, LeaveGuardProvider, useGuard, useUnsavedCheck } from '@/components/website-builder/leaveGuard'
import { PublishCheck, usePublishCheck } from '@/components/website-builder/PublishCheck'
import { publishedBy } from '@/components/website-builder/publishWords'
import { GoToContext } from '@/components/website-builder/goTo'
import { FontPicker } from '@/components/website-builder/FontPicker'
import { BrandLayoutSection } from '@/components/website-builder/BrandLayoutSection'
import { BrandHeaderSection } from '@/components/website-builder/BrandHeaderSection'
import { BrandFooterSection } from '@/components/website-builder/BrandFooterSection'
import { FONT_OPTIONS, googleFontsUrl, themeFonts, fontStack, ACCENT_FONT_DEFAULT } from '@shared/fonts.js'
import { websiteThemeFromKit } from '@shared/themeKit.js'
import { pagePath, isLegalPage, LEGAL_SLUGS } from '@shared/sitePages.js'
import { businessNames, usingLine } from '@shared/businessNames.js'
import { useWebsiteNames, useRefreshNames } from '@/components/website-builder/siteNames'
import { SITE_LANGUAGES, DEFAULT_SITE_LANGUAGE, BANNER_SEVERITIES } from '@shared/siteConfig.js'
import { ThemeMakerButton, useFontLink } from '@/components/themes/ThemeMaker'
import { BrandFontsCard } from '@/components/website-builder/BrandFonts'
import {
  SectionCard, FormRow, TextInput, TextArea, Toggle, refusalText, SaveBar, FileUpload, ImageField,
} from '@/components/website-builder/pages/formParts'
import {
  isBuilderKey, pageItemId, listKey, sectionOf, ownsReadOnly, PagesShellContext,
} from '@/components/website-builder/pages/shell'
import { PagesRail } from '@/components/website-builder/pages/PagesRail'

// What a section reads while its query is still loading: one object for
// every render. A fresh {} as the default made the sections that copy the
// record into state (useMemo on it, then setState in an effect) render again
// on every render until the answer came: React's "Maximum update depth
// exceeded" (found by the S3 part 1 browser check on Emergency banner).
const NOT_LOADED = {}
// The same for a list of pages not read yet.
const NO_PAGES = []

// The Publish window's History tab (website S3 part 2) and Preview links tab
// (part 3), and a page's Show changes (part 3), each loaded only when opened.
const PublishHistory = lazy(() => import('@/components/website-builder/PublishHistory'))
const PreviewLinks = lazy(() => import('@/components/website-builder/PreviewLinks'))
const BlockChanges = lazy(() => import('@/components/website-builder/BlockChanges'))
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

// ── Tenant-level: domain + publish ───────────────────────────

function CopyChip({ value, label, className }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch { /* ignore */ }
  }
  return (
    <button type="button" onClick={copy} disabled={!value}
      className={cn('inline-flex items-center gap-1.5 font-mono text-xs bg-muted border rounded-md px-2 py-1 min-h-[32px] hover:bg-accent disabled:opacity-40 touch-manipulation', className)}>
      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
      <span className="break-all text-left">{label || value || '—'}</span>
    </button>
  )
}

function nextTryLabel(ms) {
  if (!ms || ms <= Date.now()) return 'in a moment'
  const d = new Date(ms)
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString()
    ? `at ${time}`
    : `on ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${time}`
}

// Shown once DNS is verified but this server doesn't serve the domain yet:
// no nginx block for it, or no certificate. `auto`: the domain sync on the
// server switches it on by itself (scripts/custom-domains-sync.sh) and `state`
// is its progress; otherwise platform admins get the command to run.
function DomainServerNotice({ domain, status, auto, state, isPlatformAdmin }) {
  if (auto) {
    const s = state?.status
    const failed = s === 'http' || s === 'error'
    return (
      <div className="mt-2 text-xs bg-amber-50 border border-amber-200 rounded p-2 text-amber-900 space-y-1.5">
        {s === 'waiting_dns' ? (
          <>
            <p className="font-medium">Waiting for {domain}&apos;s DNS</p>
            <p>{state.message}</p>
            <p>We check again every minute and switch it on as soon as the DNS is right.</p>
          </>
        ) : failed ? (
          <>
            <p className="font-medium">
              {status === 'http' ? `${domain} works on http:// only for now` : `${domain} isn't switched on yet`}
            </p>
            <p>
              The HTTPS certificate couldn&apos;t be issued yet. We try again by ourselves {nextTryLabel(state.next_try)};
              pressing Verify DNS tries again sooner.
            </p>
            {state.message && <p className="font-mono break-words text-[11px]">{state.message}</p>}
            <p>
              Usual causes: Cloudflare&apos;s proxy is on (it must be grey cloud, DNS only), or an old IPv6
              (AAAA) record still points elsewhere.
            </p>
          </>
        ) : (
          <p className="font-medium inline-flex items-center gap-1.5">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Switching {domain} on. This usually takes a minute or two; this page updates by itself.
          </p>
        )}
        {isPlatformAdmin && (
          <p className="pt-1">Platform admin: progress is in <code>journalctl -u macaroonie-domains</code> on the server.</p>
        )}
      </div>
    )
  }
  const command = `sudo bash scripts/nginx-custom-domain.sh ${domain}`
  return (
    <div className="mt-2 text-xs bg-amber-50 border border-amber-200 rounded p-2 text-amber-900 space-y-1.5">
      {status === 'http' ? (
        <>
          <p className="font-medium">{domain} works on http:// only</p>
          <p>The HTTPS certificate hasn&apos;t been issued yet, so browsers warn on https://{domain}.</p>
        </>
      ) : (
        <>
          <p className="font-medium">{domain} isn&apos;t switched on yet</p>
          <p>
            DNS is right, but our server doesn&apos;t serve this domain yet, so guests get a 404.
            Macaroonie switches it on on the server (web address and HTTPS certificate); your
            Macaroonie address keeps working meanwhile.
          </p>
        </>
      )}
      {isPlatformAdmin && (
        <div className="space-y-1 pt-1">
          <p>
            Platform admin: the automatic switch-on isn&apos;t running on the server (the deploy installs it
            with scripts/install-domain-sync.sh). Meanwhile run this on the server, in /home/ubuntu/app
            {status === 'http' ? ', once DNS points at the server' : ''}:
          </p>
          <CopyChip value={command} />
          <p>Add the www or bare version after it (space separated) to send that one here too.</p>
        </div>
      )}
    </div>
  )
}

function DnsTable({ rows }) {
  return (
    <div className="border rounded-lg overflow-hidden text-xs">
      <div className="grid grid-cols-[70px_1fr_1fr] bg-muted/60 px-3 py-1.5 font-semibold text-muted-foreground uppercase tracking-wide">
        <span>Type</span><span>Name / Host</span><span>Value / Target</span>
      </div>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[70px_1fr_1fr] px-3 py-2 border-t items-center gap-2">
          <span className="font-semibold">{r.type}</span>
          <CopyChip value={r.name} />
          <CopyChip value={r.value} />
        </div>
      ))}
    </div>
  )
}

function CustomDomainGuideModal({ open, onClose, domain, slug, onVerify, verifying, verifyResult, verified }) {
  const api = useApi()
  const { data: dns } = useQuery({
    queryKey: ['tenant-dns-setup'],
    queryFn:  () => api.get('/website/tenant-site/dns-setup'),
    enabled:  open,
  })
  if (!open) return null

  const host = (domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  const cnameTarget = dns?.cname_target || (slug ? `${slug}.macaroonie.com` : 'macaroonie.com')
  const aRecords = dns?.a_records || []
  const prefix = host.includes('.') ? host.split('.')[0] : ''
  const looksSub = host.startsWith('www.') || (prefix && prefix !== 'www' && host.split('.').length > 2 && !host.endsWith('.co.uk') && !host.endsWith('.com.au'))
  const cnameHost = host.startsWith('www.') ? 'www' : (looksSub ? prefix : 'www')

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-background sm:rounded-xl shadow-2xl w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 z-10 bg-background px-5 h-14 border-b flex items-center justify-between">
          <h2 className="font-semibold text-sm">Connect a custom domain</h2>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-accent"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-5 text-sm">
          <p className="text-muted-foreground">
            Your site already works at{' '}
            <code className="text-xs bg-muted px-1 py-0.5 rounded">{cnameTarget}</code>.
            A custom domain is extra — guests visit <em>your</em> address instead.
            Nothing here is automatic: you add a DNS record at the company that sold you the domain, then we check it.
          </p>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">1. Save the domain in Macaroonie</h3>
            <ol className="list-decimal ml-5 space-y-1 text-muted-foreground">
              <li>Type the exact hostname guests will use (e.g. <code className="text-xs">www.yourrestaurant.com</code> or <code className="text-xs">yourrestaurant.com</code> — they are different).</li>
              <li>Click <strong>Save</strong> on this page. Status becomes “DNS not verified” until step 4.</li>
              <li>Do not include <code className="text-xs">https://</code> or a trailing slash.</li>
            </ol>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">2. Open DNS at your registrar</h3>
            <p className="text-muted-foreground">
              Log in where you <em>bought</em> the domain (or where nameservers point — often Cloudflare).
              Find <strong>DNS</strong>, <strong>DNS management</strong>, or <strong>Advanced DNS</strong>.
            </p>
            <ul className="list-disc ml-5 space-y-1 text-muted-foreground">
              <li><strong>Cloudflare</strong> — domain → DNS → Records → Add record. Proxy must be <strong>DNS only</strong> (grey cloud), not orange.</li>
              <li><strong>GoDaddy</strong> — My Products → DNS / Manage DNS → Add New Record.</li>
              <li><strong>Namecheap</strong> — Domain List → Manage → Advanced DNS → Add New Record.</li>
              <li><strong>Google Domains / Squarespace</strong> — DNS → Custom records → Add.</li>
              <li><strong>123-reg / Ionos / Cloudflare via the registrar</strong> — same idea: type, host, value, save.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">3. Add one of these records</h3>
            <p className="text-muted-foreground">
              Copy the values. TTL: Auto or 300 seconds. No <code className="text-xs">https://</code>, no trailing dot unless the form insists.
            </p>

            <div className={cn('space-y-2 rounded-lg border p-3', looksSub || !host ? 'border-primary/40 bg-primary/5' : 'border-border')}>
              <p className="text-xs font-semibold">Option A — subdomain (<code>www</code>, <code>book</code>, …)</p>
              <p className="text-xs text-muted-foreground">Use this if the custom domain has a prefix. CNAME is the right record.</p>
              <DnsTable rows={[{ type: 'CNAME', name: cnameHost, value: cnameTarget }]} />
            </div>

            <div className={cn('space-y-2 rounded-lg border p-3', host && !looksSub ? 'border-primary/40 bg-primary/5' : 'border-border')}>
              <p className="text-xs font-semibold">Option B — root / apex (<code>yourrestaurant.com</code>)</p>
              <p className="text-xs text-muted-foreground">
                Most registrars block a CNAME on <code className="text-xs">@</code>. Use A records instead.
                Cloudflare can CNAME <code className="text-xs">@</code> to <CopyChip value={cnameTarget} /> (flattening) — still set proxy to DNS only.
              </p>
              {aRecords.length ? (
                <DnsTable rows={aRecords.map(ip => ({ type: 'A', name: '@', value: ip }))} />
              ) : (
                <p className="text-xs text-muted-foreground">
                  Point an A record named <code className="text-xs">@</code> at the same IP address as{' '}
                  <code className="text-xs">{cnameTarget}</code>.
                </p>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              Want both <code className="text-xs">yourrestaurant.com</code> and <code className="text-xs">www.</code>? Enter <em>one</em> of them here (that is the site&apos;s address).
              Point the other one at us too (the same kind of record): it is switched on with the first and sends visitors to it,
              even if you add it later.
            </p>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">4. Wait, then verify</h3>
            <ol className="list-decimal ml-5 space-y-1 text-muted-foreground">
              <li>Save the DNS record. Changes are often live in a few minutes, sometimes up to 24 hours.</li>
              <li>Your <code className="text-xs">{cnameTarget}</code> site stays up the whole time.</li>
              <li>Come back here and click <strong>Verify DNS</strong> next to the domain field (or the button below). We look for a CNAME ending in {dns?.root_domain || 'macaroonie.com'}, or an A record matching our IPs.</li>
            </ol>
            <button type="button" onClick={onVerify} disabled={verifying || !host}
              className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground text-sm font-medium rounded-md px-3 py-2 min-h-[40px] disabled:opacity-50">
              {verifying && <Loader2 className="w-4 h-4 animate-spin" />}
              {verified ? 'Verified — check again' : verifying ? 'Checking…' : host ? 'Verify DNS now' : 'Enter a domain first'}
            </button>
            {verified && (
              <p className="text-xs text-emerald-700 font-medium inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> DNS verified.
              </p>
            )}
            {verifyResult && !verifyResult.verified && (
              <div className="text-xs bg-amber-50 border border-amber-200 rounded p-2 text-amber-900">
                <p className="font-medium mb-1">Not verified yet</p>
                <p>{verifyResult.hint || verifyResult.error}</p>
                {!!verifyResult.cname_records?.length && (
                  <p className="mt-1 font-mono">CNAME we saw: {verifyResult.cname_records.join(', ')}</p>
                )}
                {!!verifyResult.a_records?.length && (
                  <p className="mt-1 font-mono">A we saw: {verifyResult.a_records.join(', ')}</p>
                )}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">5. We switch it on</h3>
            <p className="text-muted-foreground">
              Once DNS verifies, our server switches the domain on by itself and gets its HTTPS certificate,
              usually within a minute or two. Until then <code className="text-xs">{host || 'your-domain'}</code> shows
              a 404 page; the Domain section shows how it is going. Your <code className="text-xs">{cnameTarget}</code> address
              keeps working throughout.
            </p>
          </section>

          <section className="space-y-1 text-xs text-muted-foreground border-t pt-3">
            <p><strong className="text-foreground">Changing the domain</strong> clears verification — you will need to save and verify again.</p>
            <p><strong className="text-foreground">Cloudflare orange cloud</strong> hides our IPs and verification will fail. Grey cloud only.</p>
          </section>
        </div>
      </div>
    </div>
  )
}

// Local wall-clock "YYYY-MM-DDTHH:mm" for <input type="datetime-local">,
// defaulting to one hour from now.
function defaultScheduleValue() {
  const d = new Date(Date.now() + 3600_000)
  d.setSeconds(0, 0)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// ── Publish (modal) ───────────────────────────────────────────
//
// Opened from the Publish button at the top of the website menu
// (PublishButton; its Staging button beside it opens StagingModal: the
// staging address, Open staging and the password). Five tabs: Publish (a
// summary: how many changes, the check's problems and warnings, Publish now
// and Schedule), Changes (the change list with Show changes per page), Check
// (the check before publishing, Go to, the Publish anyway tick), History (the last 10 publishes: Preview, Share link, Copy to staging and
// Put live now: PublishHistory.jsx, website S3 part 2) and Preview links
// (links to share: PreviewLinks.jsx, part 3). Only Manage on Website sees the
// button, so View sees none of it. The Domain section keeps the address and
// the Site is live switch.

function publishedLabel(at) {
  return new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** "today", "yesterday", "5 days ago", or the date once it's over a month. */
function agoLabel(at) {
  const day = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime() }
  const days = Math.round((day(Date.now()) - day(at)) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days <= 31) return days + ' days ago'
  return 'on ' + new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * Whether the live site matches staging (GET /website/tenant-site/publish-status).
 * Refreshes shortly after any save in the app, every 30 s, and on focus.
 */
export function usePublishStatus() {
  const api = useApi()
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['publish-status'],
    queryFn: () => api.get('/website/tenant-site/publish-status'),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  })
  useEffect(() => {
    let t
    const unsub = qc.getMutationCache().subscribe(e => {
      if (e?.type === 'updated' && e.action?.type === 'success') {
        clearTimeout(t)
        t = setTimeout(() => qc.invalidateQueries({ queryKey: ['publish-status'] }), 600)
      }
    })
    return () => { clearTimeout(t); unsub() }
  }, [qc])
  return q.data
}

/**
 * Whether staging asks for a password, and its address
 * (GET /website/tenant-site/staging-access). Never the password itself.
 */
function useStagingAccess() {
  const api = useApi()
  return useQuery({
    queryKey: ['staging-access'],
    queryFn: () => api.get('/website/tenant-site/staging-access'),
  }).data
}

/**
 * onClick for a Staging link: (e, path). With a password, opens a 10-minute
 * signed link from the API instead (POST /website/tenant-site/staging-link),
 * so staff go straight in, on `path` when given (Show changes' View staging:
 * the key works on any staging address, which drops it once the cookie is
 * set). The tab is opened during the click so it isn't blocked as a pop-up,
 * then sent to the link once it arrives.
 */
function useOpenStaging(access) {
  const api = useApi()
  return async (e, path) => {
    if (!access?.protected) return
    e.preventDefault()
    const w = window.open('', '_blank')
    try {
      const { url } = await api.post('/website/tenant-site/staging-link', {})
      let to = url
      if (path) {
        const u = new URL(url)
        u.pathname = path
        to = u.toString()
      }
      if (w) { w.opener = null; w.location.href = to }
      else window.open(to, '_blank', 'noopener')
    } catch {
      w?.close()
    }
  }
}

/** The staging password: add, change, remove (explicit Save, confirmed remove). */
function StagingPassword({ access }) {
  const api = useApi()
  const qc  = useQueryClient()
  const [mode, setMode] = useState(null)   // null | 'set' | 'remove'
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [done, setDone] = useState(null)

  const save = useMutation({
    mutationFn: password => api.put('/website/tenant-site/staging-access', { password }),
    onSuccess: (data, password) => {
      qc.setQueryData(['staging-access'], data)
      setDone(password === null
        ? 'Password removed. Anyone with the staging link can see it again. Preview links keep working.'
        : 'Password saved. Anyone who was signed in to staging needs the new one. Preview links keep working.')
      setMode(null); setPw(''); setShow(false)
    },
  })
  const err = save.error
  const errText = !err ? null
    : err.status === 403 ? 'Only owners and admins can change the staging password.'
    : err.body?.issues?.password?.[0] || err.body?.error || err.message
  const tooShort = pw.length < 6 || !pw.trim()
  const open = m => { setMode(m); setDone(null); save.reset() }

  if (!access) return null
  return (
    <div className="border-t pt-4 space-y-3">
      <div className="flex items-start gap-2">
        {access.protected
          ? <Lock className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
          : <Unlock className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />}
        <div className="min-w-0">
          <p className="text-sm font-medium">
            {access.protected ? 'Password on' : 'No password'}
          </p>
          <p className="text-xs text-muted-foreground">
            {access.protected
              ? <>Visitors to staging are asked for it. Open staging here, and View staging in the publish window, open it without typing it.
                  {access.updated_at && <> Set {publishedLabel(access.updated_at)}{access.updated_by ? ` by ${access.updated_by}` : ''}.</>}</>
              : 'Optional. Without one, anyone who has the staging link can see your draft.'}
          </p>
        </div>
      </div>

      {done && <p className="text-xs text-emerald-700 inline-flex items-center gap-1.5"><Check className="w-3.5 h-3.5" /> {done}</p>}

      {mode === 'set' && (
        <form className="space-y-2" onSubmit={e => { e.preventDefault(); if (!tooShort) save.mutate(pw) }}>
          <label className="text-xs font-medium block" htmlFor="staging-pw">
            {access.protected ? 'New password' : 'Password'}
          </label>
          <div className="flex items-stretch gap-2">
            <input id="staging-pw" type={show ? 'text' : 'password'} value={pw} autoComplete="new-password"
              onChange={e => setPw(e.target.value)} maxLength={200}
              className="flex-1 min-w-0 min-h-[48px] border rounded-md px-3 text-sm touch-manipulation" />
            <button type="button" onClick={() => setShow(v => !v)}
              aria-label={show ? 'Hide password' : 'Show password'}
              className="shrink-0 w-12 min-h-[48px] inline-flex items-center justify-center border rounded-md hover:bg-accent touch-manipulation">
              {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">At least 6 characters. Share it with whoever needs to see the preview.</p>
          <div className="flex gap-2">
            <button type="submit" disabled={tooShort || save.isPending}
              className="flex-1 min-h-[48px] inline-flex items-center justify-center gap-1.5 bg-primary text-primary-foreground text-sm font-medium rounded-md disabled:opacity-50 touch-manipulation">
              {save.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Save password
            </button>
            <button type="button" onClick={() => { setMode(null); setPw(''); save.reset() }}
              className="flex-1 min-h-[48px] text-sm border rounded-md hover:bg-accent touch-manipulation">
              Cancel
            </button>
          </div>
        </form>
      )}

      {mode === 'remove' && (
        <div className="border border-destructive/40 rounded-lg p-3 space-y-2">
          <p className="text-xs text-destructive">Remove the password? Anyone with the staging link will see your draft again.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => save.mutate(null)} disabled={save.isPending}
              className="flex-1 min-h-[48px] text-sm bg-destructive text-destructive-foreground rounded-lg disabled:opacity-50 touch-manipulation">
              {save.isPending ? 'Removing…' : 'Yes, remove'}
            </button>
            <button type="button" onClick={() => setMode(null)}
              className="flex-1 min-h-[48px] text-sm border rounded-lg hover:bg-accent touch-manipulation">
              Cancel
            </button>
          </div>
        </div>
      )}

      {mode === null && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => open('set')}
            className="min-h-[48px] inline-flex items-center gap-1.5 border text-sm font-medium rounded-md px-3 hover:bg-accent touch-manipulation">
            <Lock className="w-3.5 h-3.5" /> {access.protected ? 'Change password' : 'Add a password'}
          </button>
          {access.protected && (
            <button type="button" onClick={() => open('remove')}
              className="min-h-[48px] inline-flex items-center gap-1.5 border border-destructive/40 text-destructive text-sm rounded-md px-3 hover:bg-destructive/5 touch-manipulation">
              <Unlock className="w-3.5 h-3.5" /> Remove password
            </button>
          )}
        </div>
      )}

      {errText && <p className="text-xs text-destructive">{errText}</p>}

      <p className="text-[11px] text-muted-foreground" data-testid="staging-password-previews">
        Preview links (a tab of the publish window) don&apos;t use this password: adding, changing or removing it leaves them
        working. Stop a preview link on its own in Preview links.
      </p>
    </div>
  )
}

// Manage on Website only: Website doesn't draw it for View. onStaging opens
// the Staging window (the address, Open staging and the password).
export function PublishButton({ tenantSite, onClick, onStaging }) {
  // When it was last published comes from the live History row
  // (publish-status), never from tenant_site (migration 340).
  const ts = tenantSite || {}
  const st = usePublishStatus()
  const access = useStagingAccess()
  const count = st && !st.never_published && !st.in_sync ? st.changes.length : 0
  const when = st?.published_at ? agoLabel(st.published_at) : null
  let line = null, tone
  if (!st) { line = null }
  else if (st.never_published) { line = 'Not published yet'; tone = 'text-amber-600' }
  else if (st.in_sync) { line = <><Check className="w-3 h-3 inline -mt-0.5" /> Live matches staging · published {when}</>; tone = 'text-emerald-700' }
  // Counts the parts of the site that differ from the live site (each page,
  // pop-up, location or setting once), not edits: saving a page already
  // counted again leaves the number as it was.
  else { line = `${count} part${count === 1 ? '' : 's'} of your site not live yet · last published ${when}`; tone = 'text-amber-700' }
  return (
    <div className="px-2 mb-3">
      <div className="flex gap-2">
        <button type="button" onClick={onClick}
          aria-label={count ? `Publish (${count} part${count === 1 ? '' : 's'} of your site not live yet)` : 'Publish'}
          className="relative flex-1 min-w-0 min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold shadow-sm hover:opacity-90 touch-manipulation">
          <Rocket className="w-4 h-4" /> Publish
          {count > 0 && (
            <span className="absolute -top-2 -right-2 min-w-[22px] h-[22px] px-1.5 rounded-full bg-amber-500 text-white text-[11px] font-bold leading-[22px] text-center shadow ring-2 ring-background">
              {count > 99 ? '99+' : count}
            </span>
          )}
        </button>
        <button type="button" onClick={onStaging} data-testid="staging-button"
          title={access?.protected ? 'Staging: its address and password (password on)' : 'Staging: its address and password'}
          aria-label="Staging: its address and password"
          className="relative shrink-0 w-12 min-h-[48px] inline-flex flex-col items-center justify-center gap-0.5 rounded-lg border bg-background text-foreground hover:bg-accent touch-manipulation">
          <Eye className="w-4 h-4" />
          <span className="text-[10px] leading-none font-medium">Staging</span>
          {access?.protected && <Lock className="absolute top-1 right-1 w-2.5 h-2.5 text-muted-foreground" />}
        </button>
      </div>
      {line && (
        <button type="button" onClick={onClick}
          className={cn('mt-1 w-full px-1 text-[11px] leading-tight text-center hover:underline touch-manipulation', tone)}>
          {line}
        </button>
      )}
      {ts.scheduled_publish_at && (
        <p className="px-1 text-[11px] leading-tight text-center text-muted-foreground">
          Scheduled {publishedLabel(ts.scheduled_publish_at)}
        </p>
      )}
    </div>
  )
}

/**
 * What publishing would change, for the Publish window's Changes tab. A
 * changed page (the home page, a page or pop-up, a location page: a change
 * with a ref) has Show changes: its blocks added, removed, changed and
 * moved, with View live and View staging (BlockChanges.jsx, loaded when
 * first opened; website S3 part 3, decision 13). Moved pages ("moved to",
 * "now at") and Page order come in the list from the API (nested pages).
 */
function PendingChanges({ status, liveUrl, stagingUrl, access, openStaging }) {
  const [shown, setShown] = useState(() => new Set())
  const toggle = ref => setShown(prev => {
    const next = new Set(prev)
    if (next.has(ref)) next.delete(ref); else next.add(ref)
    return next
  })
  if (!status) {
    return <p className="text-sm text-muted-foreground inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Comparing staging with the live site…</p>
  }
  if (status.never_published) {
    return (
      <p className="text-sm text-amber-700 inline-flex items-start gap-1.5" data-testid="changes-never">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> Not published yet: the first publish puts everything on staging live.
      </p>
    )
  }
  if (status.in_sync) {
    return (
      <p className="text-sm text-emerald-700 inline-flex items-center gap-1.5" data-testid="changes-none">
        <Check className="w-4 h-4" /> Your live site already matches staging. Nothing to publish.
      </p>
    )
  }
  return (
    <div className="space-y-2" data-testid="pending-changes">
      <p className="text-sm font-semibold">
        {status.changes.length} part{status.changes.length === 1 ? ' of your site differs' : 's of your site differ'} on staging from the live site
      </p>
      <p className="text-xs text-muted-foreground">Each page, pop-up, location or setting counts once, however many edits it has. A new page still marked Draft isn&apos;t counted.</p>
      <ul className="rounded-md border divide-y">
        {status.changes.map((c, i) => (
          <li key={c.ref || i} data-testid="pending-change" className="px-3">
            <div className="flex items-center gap-2 min-h-[48px]">
              <span className={cn('w-2 h-2 rounded-full shrink-0',
                c.kind === 'added' ? 'bg-emerald-600' : c.kind === 'removed' ? 'bg-red-600' : 'bg-amber-600')}
                aria-label={c.kind === 'added' ? 'Added' : c.kind === 'removed' ? 'Removed' : 'Changed'} />
              <span className="flex-1 min-w-0 text-sm">{c.label}</span>
              {c.ref && (
                <button type="button" onClick={() => toggle(c.ref)} aria-expanded={shown.has(c.ref)}
                  data-testid="show-changes"
                  className="shrink-0 min-h-[48px] px-2 text-sm text-primary underline underline-offset-2 touch-manipulation">
                  {shown.has(c.ref) ? 'Hide changes' : 'Show changes'}
                </button>
              )}
            </div>
            {c.ref && shown.has(c.ref) && (
              <div className="ml-4 mb-2 text-xs">
                <Suspense fallback={<p className="text-xs inline-flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…</p>}>
                  <BlockChanges change={c} liveUrl={liveUrl} stagingUrl={stagingUrl}
                    stagingProtected={!!access?.protected} openStaging={openStaging} />
                </Suspense>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The frame both windows share: a scrollable panel (85vh) with a sticky
 * header (title, Close, optional tabs), closed by Escape or a tap outside.
 * bodyRef: the scrolling panel, so a tab change can go back to its top.
 */
function SiteWindow({ title, icon: Icon, onClose, tabs, bodyRef, testId, children }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}
      role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
      <div ref={bodyRef} className="bg-background sm:rounded-xl shadow-2xl w-full sm:max-w-2xl max-h-[85vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 z-10 bg-background border-b">
          <div className="px-5 h-14 flex items-center justify-between">
            <h2 className="font-semibold text-sm inline-flex items-center gap-2">
              <Icon className="w-4 h-4 text-primary" /> {title}
            </h2>
            <button type="button" onClick={onClose} aria-label="Close"
              className="w-12 h-12 -mr-2 inline-flex items-center justify-center rounded-lg hover:bg-accent touch-manipulation">
              <X className="w-4 h-4" />
            </button>
          </div>
          {tabs}
        </div>
        <div className="p-4 space-y-4">{children}</div>
      </div>
    </div>
  )
}

function stagingUrlOf(tenantSite, access) {
  return tenantSite?.subdomain_slug
    ? (access?.url || `https://staging-${tenantSite.subdomain_slug}.macaroonie.com`)
    : null
}

/**
 * The Staging window, from the Staging button beside Publish: the staging
 * address (copy), Open staging (through the signed link when a password is
 * on), what staging is, and the password (StagingPassword). Manage on
 * Website only, as the button.
 */
export function StagingModal({ tenantSite, onClose }) {
  const access = useStagingAccess()
  const openStaging = useOpenStaging(access)
  const stagingUrl = stagingUrlOf(tenantSite, access)
  return (
    <SiteWindow title="Staging" icon={Eye} onClose={onClose} testId="staging-window">
      <p className="text-sm text-muted-foreground">
        Every edit shows on staging straight away: a private preview of your draft. Nothing reaches your live
        site until you publish.
      </p>
      {stagingUrl ? (
        <div className="space-y-4">
          <div className="space-y-2" data-testid="staging-address">
            <p className="text-xs font-medium">Staging address</p>
            <div className="flex flex-wrap items-stretch gap-2">
              <CopyChip value={stagingUrl} className="min-h-[48px] flex-1 min-w-0 px-3" />
              <a href={stagingUrl} target="_blank" rel="noopener" onClick={openStaging} data-testid="staging-open"
                className="shrink-0 min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-md bg-primary text-primary-foreground text-sm font-medium px-4 hover:opacity-90 touch-manipulation">
                Open staging <ExternalLink className="w-4 h-4" />
              </a>
            </div>
            <p className="text-xs text-muted-foreground">
              Always shows your current draft. Marked <code className="text-[10px]">noindex</code> so it never appears in
              search results, and never uses your custom domain.
              {access?.protected && ' People you send this link to need the staging password.'}
            </p>
          </div>
          <StagingPassword access={access} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Set a subdomain in Domain to get a staging preview link.</p>
      )}
    </SiteWindow>
  )
}

function CountBadge({ n, tone }) {
  if (!n) return null
  return (
    <span className={cn('min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold leading-5 text-center text-white',
      tone === 'error' ? 'bg-red-600' : 'bg-amber-500')}>
      {n > 99 ? '99+' : n}
    </span>
  )
}

/** One line of the Publish tab's summary: an icon, words, and a button to its tab. */
function SummaryRow({ icon: Icon, tone, children, action, onAction, testId }) {
  return (
    <div className="flex items-center gap-3 px-3 min-h-[56px]" data-testid={testId}>
      <Icon className={cn('w-5 h-5 shrink-0', tone)} />
      <div className="flex-1 min-w-0 text-sm py-2">{children}</div>
      {action && (
        <button type="button" onClick={onAction}
          className="shrink-0 min-h-[48px] px-3 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-1 hover:bg-accent touch-manipulation">
          {action} <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  )
}

// Manage on Website only, as the button. onRestored: after Copy to staging
// or Put live now (Website starts the open section and its page builder
// afresh, so its undo history can't put the old blocks back).
export function PublishModal({ tenantSite, onClose, onGoTo, onRestored }) {
  const api = useApi()
  const qc  = useQueryClient()
  const bodyRef = useRef(null)
  const [tab, setTab] = useState('publish')
  // History's Share link: the Preview links tab with that version chosen.
  const [shareFrom, setShareFrom] = useState(null)
  // A preview link just made, shown once: held here so moving between tabs
  // doesn't lose it (closing the window does).
  const [madeLink, setMadeLink] = useState(null)
  const showTab = key => {
    setTab(key)
    if (bodyRef.current) bodyRef.current.scrollTop = 0
  }
  const goTab = key => { setShareFrom(null); showTab(key) }
  const [scheduleAt, setScheduleAt] = useState(defaultScheduleValue())
  // The check before publishing (step S2), fetched when the window opens so
  // the summary and the Check tab's count are there at once. Errors need the
  // Publish anyway tick (on the Check tab, held here so it stays across
  // tabs); a refusal from the API (the site changed since) shows its check.
  const check = usePublishCheck()
  const [accepted, setAccepted] = useState(false)
  const errorCount = check.data?.checked ? (check.data.errors?.length || 0) : 0
  const warningCount = check.data?.checked ? (check.data.warnings?.length || 0) : 0
  const blocked = errorCount > 0 && !accepted
  function takeRefusal(err) {
    // Something changed since the window opened: the check again, untick.
    if (err?.body?.code === 'publish_check') {
      qc.invalidateQueries({ queryKey: ['publish-check'] })
      setAccepted(false)
    }
  }

  const status = usePublishStatus()
  const access = useStagingAccess()
  const openStaging = useOpenStaging(access)
  // Changes in the page builder (or a page's details) not saved yet aren't
  // published: say so when the modal opens.
  const unsavedNow = useUnsavedCheck()()
  // -> { publish, identical }: the same content as the live copy adds no
  // History row (identical), and Last published stays as it was.
  const publishNow = useMutation({
    mutationFn: () => api.post('/website/tenant-site/publish', { accept_errors: accepted }),
    onSuccess:  () => {
      qc.invalidateQueries({ queryKey: ['tenant-site'] })
      qc.invalidateQueries({ queryKey: ['publish-status'] })
      qc.invalidateQueries({ queryKey: ['publish-check'] })
      qc.invalidateQueries({ queryKey: ['publishes'] })
      qc.invalidateQueries({ queryKey: ['publish-version'] })
      qc.invalidateQueries({ queryKey: ['publish-changes'] })
      // A publish tidies the copies: a version past History's 10 goes once no link shows it.
      qc.invalidateQueries({ queryKey: ['preview-links'] })
    },
    onError: takeRefusal,
  })

  const schedulePublish = useMutation({
    mutationFn: () => api.post('/website/tenant-site/schedule-publish', {
      at: new Date(scheduleAt).toISOString(),
      accept_errors: accepted,
    }),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['tenant-site'] }),
    onError: takeRefusal,
  })

  const cancelSchedule = useMutation({
    mutationFn: () => api.delete('/website/tenant-site/schedule-publish'),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['tenant-site'] }),
  })

  const liveUrl = tenantSite.custom_domain && tenantSite.custom_domain_verified
    ? `https://${tenantSite.custom_domain}`
    : tenantSite.subdomain_slug ? `https://${tenantSite.subdomain_slug}.macaroonie.com` : null
  const stagingUrl = stagingUrlOf(tenantSite, access)
  const hasPendingSchedule = !!tenantSite.scheduled_publish_at
  const changeCount = status && !status.never_published && !status.in_sync ? status.changes.length : 0
  const tabs = [
    ['publish', 'Publish', Rocket],
    ['changes', 'Changes', GitCompare, <CountBadge key="n" n={changeCount} />],
    ['check', 'Check', ListChecks, <span key="n" className="inline-flex gap-1"><CountBadge n={errorCount} tone="error" /><CountBadge n={warningCount} /></span>],
    ['history', 'History', History],
    ['links', 'Preview links', Link2],
  ]
  const title = 'Publish your website'
  const tabBar = (
    <div className="px-3 flex gap-1 overflow-x-auto" role="tablist" aria-label="Publish window">
      {tabs.map(([key, label, Icon, badge]) => (
        <button key={key} type="button" role="tab" aria-selected={tab === key} data-testid={'publish-tab-' + key}
          onClick={() => goTab(key)}
          className={cn('shrink-0 min-h-[48px] px-3 inline-flex items-center gap-1.5 text-sm font-medium border-b-2 -mb-px whitespace-nowrap touch-manipulation',
            tab === key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
          <Icon className="w-4 h-4" /> {label} {badge}
        </button>
      ))}
    </div>
  )

  // The summary's check line.
  let checkLine
  if (check.isLoading) checkLine = { icon: Loader2, tone: 'text-muted-foreground animate-spin', words: 'Checking your site before publishing…' }
  else if (check.isError) checkLine = { icon: AlertTriangle, tone: 'text-amber-600', words: "The check before publishing didn't run.", action: 'Try again', onAction: () => check.refetch() }
  else if (!check.data?.checked) checkLine = null
  else if (!errorCount && !warningCount) checkLine = { icon: CheckCircle2, tone: 'text-emerald-600', words: 'No problems found: links work, and nothing looks like a test page.', action: 'See check', onAction: () => goTab('check') }
  else {
    const parts = []
    if (errorCount) parts.push(`${errorCount} problem${errorCount === 1 ? '' : 's'} to fix`)
    if (warningCount) parts.push(`${warningCount} warning${warningCount === 1 ? '' : 's'} to look at`)
    checkLine = {
      icon: errorCount ? XCircle : AlertTriangle,
      tone: errorCount ? 'text-red-600' : 'text-amber-600',
      words: <><span className="font-semibold">Check: {parts.join(', ')}</span>
        {errorCount > 0 && accepted && <span className="block text-xs text-muted-foreground">You ticked Publish anyway in Check.</span>}
        {!errorCount && <span className="block text-xs text-muted-foreground">Publishing still works.</span>}</>,
      action: 'See check', onAction: () => goTab('check'),
    }
  }

  return (
    <SiteWindow title={title} icon={Rocket} onClose={onClose} tabs={tabBar} bodyRef={bodyRef} testId="publish-window">
      {tab === 'history' ? (
        <Suspense fallback={
          <p className="text-sm text-muted-foreground inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading History…</p>
        }>
          <PublishHistory onRestored={onRestored}
            onShare={id => { setShareFrom(id); showTab('links') }} />
        </Suspense>
      ) : tab === 'links' ? (
        <Suspense fallback={
          <p className="text-sm text-muted-foreground inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading preview links…</p>
        }>
          <PreviewLinks shareFrom={shareFrom} made={madeLink} onMade={setMadeLink} />
        </Suspense>
      ) : tab === 'changes' ? (
        <PendingChanges status={status} liveUrl={liveUrl} stagingUrl={stagingUrl} access={access} openStaging={openStaging} />
      ) : tab === 'check' ? (
        <PublishCheck query={check} accepted={accepted} onAccept={setAccepted}
          onGoTo={onGoTo ? (issue) => onGoTo(issue) : undefined} />
      ) : (<>
        {unsavedNow && (
          <p data-testid="publish-unsaved" className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">
            Your changes on this page aren&apos;t saved yet, so they won&apos;t be published. Close this, save them,
            then publish.
          </p>
        )}
        {publishNow.isSuccess && (publishNow.data?.identical ? (
          <p className="text-sm bg-muted border rounded-lg px-3 py-2 inline-flex items-center gap-1.5 w-full" data-testid="publish-identical">
            <Check className="w-4 h-4 shrink-0" /> Nothing new: your live site already matched staging, so nothing was published.
          </p>
        ) : (
          <div className="text-sm bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5"><Check className="w-4 h-4" /> Published. Your edits are live.</span>
            {liveUrl && <a href={liveUrl} target="_blank" rel="noopener" className="text-sm underline inline-flex items-center gap-1 min-h-[48px] touch-manipulation">View site <ExternalLink className="w-3 h-3" /></a>}
          </div>
        ))}
        {publishNow.isError && (
          <p className="text-sm text-destructive">{publishNow.error?.body?.error || publishNow.error?.message || 'Could not publish'}</p>
        )}
        {!tenantSite.is_published && (
          <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            The site is switched off (Domain, Site is live), so visitors see a 404 page even after you publish.
          </div>
        )}

        <div className="rounded-lg border divide-y" data-testid="publish-summary">
          {!status ? (
            <SummaryRow icon={Loader2} tone="text-muted-foreground animate-spin">Comparing staging with the live site…</SummaryRow>
          ) : status.never_published ? (
            <SummaryRow icon={AlertTriangle} tone="text-amber-600" testId="summary-changes">
              <span className="font-semibold">Not published yet.</span>
              <span className="block text-xs text-muted-foreground">Your live address shows a 404 page until you publish.</span>
            </SummaryRow>
          ) : status.in_sync ? (
            <SummaryRow icon={Check} tone="text-emerald-600" testId="summary-changes">
              Your live site already matches staging. Nothing to publish.
            </SummaryRow>
          ) : (
            <SummaryRow icon={GitCompare} tone="text-amber-600" testId="summary-changes"
              action="See changes" onAction={() => goTab('changes')}>
              <span className="font-semibold">You have {changeCount} change{changeCount === 1 ? '' : 's'} to publish</span>
              <span className="block text-xs text-muted-foreground">
                {changeCount === 1 ? 'One part of your site differs' : `${changeCount} parts of your site differ`} on staging from the live site.
              </span>
            </SummaryRow>
          )}
          {checkLine && (
            <SummaryRow icon={checkLine.icon} tone={checkLine.tone} testId="summary-check"
              action={checkLine.action} onAction={checkLine.onAction}>
              {checkLine.words}
            </SummaryRow>
          )}
          {status && !status.never_published && (
            <div className="px-3 py-1 text-xs text-muted-foreground" data-testid="publish-last">
              Last published {publishedLabel(status.published_at)} · {publishedBy(status)}.{' '}
              <button type="button" onClick={() => goTab('history')} className="underline min-h-[48px] touch-manipulation">See History</button>
            </div>
          )}
        </div>

        {blocked && (
          <div className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 text-red-950 px-3 py-2" data-testid="publish-blocked-note">
            <XCircle className="w-4 h-4 shrink-0 text-red-600" />
            <p className="flex-1 text-sm">
              Publishing waits until you fix {errorCount === 1 ? 'the problem' : `the ${errorCount} problems`}, or tick Publish anyway in Check.
            </p>
            <button type="button" onClick={() => goTab('check')}
              className="shrink-0 min-h-[48px] px-3 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-1 hover:bg-accent touch-manipulation">
              Go to Check <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {hasPendingSchedule && (
          <div className="flex items-center justify-between gap-3 text-sm bg-primary/5 border border-primary/20 rounded-md px-3" data-testid="publish-scheduled">
            <span className="inline-flex items-center gap-1.5 text-foreground">
              <CalendarClock className="w-4 h-4" />
              Scheduled for {publishedLabel(tenantSite.scheduled_publish_at)}
            </span>
            <button type="button" onClick={() => cancelSchedule.mutate()} disabled={cancelSchedule.isPending}
              className="text-muted-foreground hover:text-foreground underline disabled:opacity-50 min-h-[48px] px-2 touch-manipulation">
              Cancel
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => publishNow.mutate()}
          disabled={publishNow.isPending || blocked || check.isLoading}
          title={blocked ? 'Fix the problems in Check, or tick Publish anyway there' : undefined}
          data-testid="publish-now"
          className="w-full min-h-[48px] inline-flex items-center justify-center gap-1.5 bg-primary text-primary-foreground text-sm font-medium rounded-md px-3 py-2 disabled:opacity-50 touch-manipulation"
        >
          {publishNow.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
          {publishNow.isPending ? 'Publishing…' : 'Publish now'}
        </button>

        <div className="border rounded-lg p-3 space-y-2" data-testid="publish-schedule">
          <label htmlFor="publish-at" className="text-xs font-medium block">Or schedule the publish for later</label>
          <div className="flex items-stretch gap-2">
            <input
              id="publish-at"
              type="datetime-local"
              value={scheduleAt}
              onChange={e => setScheduleAt(e.target.value)}
              className="flex-1 min-w-0 min-h-[48px] border rounded-md px-3 text-sm touch-manipulation"
            />
            <button
              type="button"
              onClick={() => schedulePublish.mutate()}
              disabled={schedulePublish.isPending || !scheduleAt || blocked || check.isLoading}
              title={blocked ? 'Fix the problems in Check, or tick Publish anyway there' : undefined}
              className="shrink-0 min-h-[48px] inline-flex items-center gap-1.5 border text-sm font-medium rounded-md px-4 disabled:opacity-50 touch-manipulation hover:bg-accent"
            >
              {schedulePublish.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarClock className="w-4 h-4" />}
              {hasPendingSchedule ? 'Reschedule' : 'Schedule'}
            </button>
          </div>
          {schedulePublish.isError && (
            <p className="text-sm text-destructive">{schedulePublish.error?.body?.error || schedulePublish.error?.message || 'Could not schedule'}</p>
          )}
        </div>

        <p className="text-xs text-muted-foreground border-t pt-3">
          Each publish is kept in History, where you can put an earlier version back or throw away
          staging&apos;s unpublished changes (Copy to staging on the Live version). To show someone what would go
          live before you publish, make a link in Preview links.
        </p>
      </>)}
    </SiteWindow>
  )
}

// The site's address, custom domain and the Site is live switch. Changing
// an address the site already has stops every preview link (website S3
// part 3): they are on preview-{old address}, no longer the site's. The form
// says so, with how many are running, before the save, and how many stopped
// after it.
function TenantDomainSection({ tenantSite }) {
  const api = useApi()
  const qc  = useQueryClient()
  const [slug,   setSlug]   = useState(tenantSite.subdomain_slug || '')
  const [domain, setDomain] = useState(tenantSite.custom_domain  || '')
  const [pubd,   setPubd]   = useState(!!tenantSite.is_published)
  // Whether a typed address is free: { slug, ok, msg? } from slug-available
  // (msg: the API's reason when it refuses the address, e.g. reserved).
  const [availability, setAvailability] = useState(null)
  const [verifying,  setVerifying]  = useState(false)
  const [verifyResult, setVerifyResult] = useState(null)
  const [guideOpen, setGuideOpen] = useState(false)
  // server_status: whether this server serves the domain yet (an nginx block
  // from scripts/nginx-custom-domain.sh): 'https' | 'http' | 'none' | null.
  // server_auto / server_state: the domain sync switching it on by itself;
  // while it does, this refetches so the notice follows its progress.
  const { data: dnsSetup } = useQuery({
    queryKey: ['tenant-dns-setup'],
    queryFn:  () => api.get('/website/tenant-site/dns-setup'),
    enabled:  !!tenantSite.custom_domain,
    refetchInterval: (query) => {
      const d = query.state.data
      return d?.server_auto && d.custom_domain_verified && d.server_status && d.server_status !== 'https'
        ? 10_000 : false
    },
  })
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const serverStatus = tenantSite.custom_domain ? dnsSetup?.server_status : null

  const dirty = slug !== (tenantSite.subdomain_slug || '') ||
                domain !== (tenantSite.custom_domain || '') ||
                pubd !== !!tenantSite.is_published
  // A new address for a site that has one: its preview links stop on Save.
  const slugMoves = !!tenantSite.subdomain_slug && slug !== tenantSite.subdomain_slug
  const { data: previewData } = useQuery({
    queryKey: ['preview-links'],
    queryFn:  () => api.get('/website/tenant-site/preview-links'),
    enabled:  slugMoves,
    staleTime: 30_000,
  })
  const runningPreviews = (previewData?.links || []).filter(l => l.state === 'live').length
  const [stopped, setStopped] = useState(null)

  // What a new address can't be, worked out as it is typed (the API's
  // SlugSchema refuses the same). Whether it is free asks the API, which also
  // says why it refuses one the field lets through (a reserved name such as
  // auth or office: the list is the API's alone, RESERVED_SUBDOMAINS), in
  // an effect that sets state once its answer comes: setting a fresh object
  // in the effect itself re-ran it on every render (useApi() is a new object
  // each render), and React stopped with "Maximum update depth exceeded".
  const slugNew = !!slug && slug !== tenantSite.subdomain_slug
  const slugRefusal = !slugNew ? null
    : slug.length > 55 ? 'At most 55 characters, so the staging and preview addresses fit'
    : slug.startsWith('preview-') || slug.startsWith('staging-') ? 'An address can\'t start with preview- or staging-'
    : !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) ? 'Invalid format'
    : null
  const apiRef = useRef(api)
  apiRef.current = api
  useEffect(() => {
    if (!slugNew || slugRefusal) return
    let gone = false
    const id = setTimeout(async () => {
      try {
        const r = await apiRef.current.get(`/website/tenant-site/slug-available?slug=${encodeURIComponent(slug)}`)
        if (!gone) setAvailability({ slug, ok: !!r.available })
      } catch (e) {
        // A 400 is the address refused, with its reason; anything else (the
        // network, a server error) says nothing either way.
        if (!gone) setAvailability(e?.status === 400 && e.body?.error ? { slug, ok: false, msg: e.body.error } : null)
      }
    }, 400)
    return () => { gone = true; clearTimeout(id) }
  }, [slug, slugNew, slugRefusal])
  const slugCheck = slugRefusal ? { ok: false, msg: slugRefusal }
    : slugNew && availability?.slug === slug
      ? { ok: availability.ok, msg: availability.msg || (availability.ok ? 'Available' : 'Already taken') }
    : null
  // The address goes in a save only when it changed: an address the site
  // already has may be longer than today's 55 (migration 341), and the API
  // checks any address sent.
  const slugField = slug !== (tenantSite.subdomain_slug || '') ? { subdomain_slug: slug } : {}

  const save = useMutation({
    mutationFn: () => api.patch('/website/tenant-site', {
      ...slugField,
      custom_domain:  domain || null,
      is_published:   pubd,
    }),
    onSuccess: r => {
      setStopped(r?.stopped_previews > 0 ? r.stopped_previews : null)
      qc.invalidateQueries({ queryKey: ['tenant-site'] })
      qc.invalidateQueries({ queryKey: ['tenant-dns-setup'] })
      qc.invalidateQueries({ queryKey: ['preview-links'] })
    },
  })

  const verify = useMutation({
    mutationFn: async () => {
      const next = (domain || '').trim().toLowerCase()
      if (!next) throw Object.assign(new Error('Enter a custom domain first'), { body: { error: 'Enter a custom domain first' } })
      if (next !== (tenantSite.custom_domain || '')) {
        await api.patch('/website/tenant-site', {
          ...slugField,
          custom_domain:  next,
          is_published:   pubd,
        })
      }
      return api.post('/website/tenant-site/verify-domain', {})
    },
    onMutate:   () => setVerifying(true),
    onSettled:  () => setVerifying(false),
    onSuccess:  (r) => {
      setVerifyResult(r)
      qc.invalidateQueries({ queryKey: ['tenant-site'] })
      qc.invalidateQueries({ queryKey: ['tenant-dns-setup'] })
      qc.invalidateQueries({ queryKey: ['preview-links'] })
    },
    onError:    (e) => setVerifyResult({ verified: false, error: refusalText(e) }),
  })

  function onReset() {
    setSlug(tenantSite.subdomain_slug || '')
    setDomain(tenantSite.custom_domain || '')
    setPubd(!!tenantSite.is_published)
  }

  const liveUrl = tenantSite.subdomain_slug
    ? `https://${tenantSite.subdomain_slug}.macaroonie.com`
    : null
  // Only link the domain once guests can open it (null = can't tell, e.g. local dev).
  const customLiveUrl = tenantSite.custom_domain && tenantSite.custom_domain_verified && dnsSetup
    && (serverStatus === 'https' || serverStatus == null)
    ? `https://${tenantSite.custom_domain}` : null

  return (
    <div className="space-y-5">
      <SectionCard
        title="Domain"
        description="One URL for the whole tenant — venues live at /locations/{slug}."
        action={liveUrl && (
          <a href={liveUrl} target="_blank" rel="noopener"
             className="text-xs text-primary hover:underline inline-flex items-center gap-1">
            Visit <ExternalLink className="w-3 h-3" />
          </a>
        )}
      >
        <FormRow label="Subdomain" hint="Site lives at {subdomain}.macaroonie.com">
          <div className="flex items-stretch gap-2">
            <TextInput value={slug}
              onChange={e => setSlug(e.target.value.toLowerCase())} className="flex-1" />
            <span className="inline-flex items-center px-3 text-sm text-muted-foreground bg-muted rounded-md">
              .macaroonie.com
            </span>
          </div>
          {slugCheck && (
            <p className={cn('text-xs mt-1', slugCheck.ok ? 'text-emerald-600' : 'text-destructive')}>
              {slugCheck.msg}
            </p>
          )}
          {slugMoves && (
            <p className="mt-2 text-xs bg-amber-50 border border-amber-200 rounded p-2 text-amber-900" data-testid="slug-stops-previews">
              Saving a new address stops every preview link
              {runningPreviews > 0
                ? ' (' + runningPreviews + ' running now)'
                : ''}: they are on the old address. Make new ones in Publish, Preview links, afterwards.
            </p>
          )}
          {stopped && !slugMoves && (
            <p className="mt-2 text-xs text-muted-foreground" data-testid="slug-stopped-previews">
              {stopped === 1 ? '1 preview link was stopped' : stopped + ' preview links were stopped'} by the new address.
            </p>
          )}
        </FormRow>

        <FormRow label="Custom domain (optional)"
          hint="A domain you own, e.g. www.yourrestaurant.com.">
          <div className="flex items-stretch gap-2">
            <TextInput value={domain}
              onChange={e => setDomain(e.target.value.toLowerCase().trim())}
              placeholder="www.example.com" className="flex-1" />
            <button
              type="button"
              onClick={() => verify.mutate()}
              disabled={verifying || !domain}
              className="shrink-0 inline-flex items-center gap-1.5 bg-primary text-primary-foreground text-sm font-medium rounded-md px-3 py-2 min-h-[44px] disabled:opacity-50"
            >
              {verifying && <Loader2 className="w-4 h-4 animate-spin" />}
              {verifying ? 'Checking…' : 'Verify DNS'}
            </button>
          </div>
          <button type="button" onClick={() => setGuideOpen(true)}
            className="mt-2 inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
            <HelpCircle className="w-3.5 h-3.5" />
            How to connect your domain
          </button>
          <div className="flex items-center justify-between mt-2 text-xs">
            {tenantSite.custom_domain ? (
              <span className={cn(
                'inline-flex items-center gap-1 font-medium',
                tenantSite.custom_domain_verified ? 'text-emerald-600' : 'text-amber-600',
              )}>
                {tenantSite.custom_domain_verified
                  ? <><Check className="w-3.5 h-3.5"/> DNS verified</>
                  : <><AlertTriangle className="w-3.5 h-3.5"/> DNS not verified yet — add the records, then click Verify DNS</>}
              </span>
            ) : (
              <span className="text-muted-foreground">
                Type your domain, add the DNS records (see How to connect), then click Verify DNS.
              </span>
            )}
          </div>
          {tenantSite.custom_domain && tenantSite.custom_domain_verified && (serverStatus === 'none' || serverStatus === 'http') && (
            <DomainServerNotice domain={tenantSite.custom_domain} status={serverStatus}
              auto={!!dnsSetup?.server_auto} state={dnsSetup?.server_state}
              isPlatformAdmin={!!me?.is_platform_admin} />
          )}
          {verifyResult && !verifyResult.verified && (
            <div className="mt-2 text-xs bg-amber-50 border border-amber-200 rounded p-2 text-amber-900">
              <p className="font-medium mb-1">Verification failed</p>
              <p>{verifyResult.hint || verifyResult.error}</p>
            </div>
          )}
          {customLiveUrl && (
            <a href={customLiveUrl} target="_blank" rel="noopener"
               className="text-xs text-primary hover:underline inline-flex items-center gap-1 mt-2">
              {customLiveUrl} <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </FormRow>
      </SectionCard>

      <SectionCard title="Publish"
        description="Hide or expose your site to the public.">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Site is live</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              When off, visitors see a 404 page.
            </p>
          </div>
          <Toggle value={pubd} onChange={setPubd} label="Published" />
        </div>
      </SectionCard>

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={onReset} onSave={() => save.mutate()} />

      <p className="text-xs text-muted-foreground">
        To put your edits live, use <strong>Publish</strong> at the top of the website menu.
      </p>

      <CustomDomainGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        domain={domain || tenantSite.custom_domain || ''}
        slug={slug || tenantSite.subdomain_slug || ''}
        onVerify={() => verify.mutate()}
        verifying={verifying}
        verifyResult={verifyResult}
        verified={!!tenantSite.custom_domain_verified}
      />
    </div>
  )
}

// ── Tenant-level: locations index settings ───────────────────

function TenantLocationsSection({ tenantSite }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })
  const [heading, setHeading] = useState(tenantSite.locations_heading || 'Our locations')
  const [intro,   setIntro]   = useState(tenantSite.locations_intro   || '')
  const [hide,    setHide]    = useState(!!tenantSite.hide_locations_index)
  const [defaultVenueId, setDefaultVenueId] = useState(tenantSite.default_widget_venue_id || '')

  const dirty = heading !== (tenantSite.locations_heading || 'Our locations') ||
                intro   !== (tenantSite.locations_intro   || '') ||
                hide    !== !!tenantSite.hide_locations_index ||
                defaultVenueId !== (tenantSite.default_widget_venue_id || '')

  const save = useMutation({
    mutationFn: () => api.patch('/website/tenant-site', {
      locations_heading:       heading || null,
      locations_intro:         intro || null,
      hide_locations_index:    hide,
      default_widget_venue_id: defaultVenueId || null,
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tenant-site'] }),
  })

  return (
    <div className="space-y-5">
      <SectionCard title="Locations index"
        description="The /locations page lists every venue. Hidden automatically when you only have one location (visitors go straight to that page). Toggle this for multi-location tenants who still want to skip the index.">
        <FormRow label="Heading">
          <TextInput value={heading} onChange={e => setHeading(e.target.value)}
            placeholder="Our locations" />
        </FormRow>
        <FormRow label="Intro paragraph (optional)">
          <TextArea value={intro} onChange={e => setIntro(e.target.value)}
            placeholder="A line or two introducing your locations." />
        </FormRow>
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Hide /locations index</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Multi-venue only. Single-venue sites already skip the picker — Menu and Locations links go to the one restaurant.
            </p>
          </div>
          <Toggle value={hide} onChange={setHide} label="Hide locations index" />
        </div>
      </SectionCard>

      <SectionCard title="Default booking venue"
        description="When a Booking widget block lives on the tenant home page, this venue is pre-selected so guests skip the location picker.">
        <FormRow label="Default venue"
          hint="Leave blank to show the location picker.">
          <select className="w-full border rounded-md px-3 py-2 text-sm bg-background min-h-[44px]"
            value={defaultVenueId}
            onChange={e => setDefaultVenueId(e.target.value)}>
            <option value="">Show location picker</option>
            {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </FormRow>
      </SectionCard>

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => {
          setHeading(tenantSite.locations_heading || 'Our locations')
          setIntro(tenantSite.locations_intro || '')
          setHide(!!tenantSite.hide_locations_index)
          setDefaultVenueId(tenantSite.default_widget_venue_id || '')
        }}
        onSave={() => save.mutate()} />
    </div>
  )
}

// ── Tenant-level: SEO ────────────────────────────────────────

function TenantSeoSection({ tenantSite }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { data: names } = useWebsiteNames()
  const [title,  setTitle]  = useState(tenantSite.meta_title       || '')
  const [desc,   setDesc]   = useState(tenantSite.meta_description || '')
  const [ogUrl,  setOgUrl]  = useState(tenantSite.og_image_url     || '')
  const savedLang = tenantSite.language || DEFAULT_SITE_LANGUAGE
  const [lang,   setLang]   = useState(savedLang)

  const dirty = title !== (tenantSite.meta_title || '') ||
                desc  !== (tenantSite.meta_description || '') ||
                ogUrl !== (tenantSite.og_image_url || '') ||
                lang  !== savedLang

  const save = useMutation({
    mutationFn: () => api.patch('/website/tenant-site', {
      meta_title:       title || null,
      meta_description: desc  || null,
      og_image_url:     ogUrl || null,
      language:         lang,
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tenant-site'] }),
  })

  return (
    <div className="space-y-5">
      <SectionCard title="Search engines"
        description="What Google, Bing and social previews show for your site.">
        <FormRow label="Meta title" hint="Shown in browser tabs and search results.">
          <TextInput value={title} onChange={e => setTitle(e.target.value)} maxLength={200}
            placeholder={names?.website?.name || ''} />
          {!title && names?.website?.name && (
            <p className="text-xs text-muted-foreground mt-1" data-testid="seo-title-using">{'Using: ' + names.website.name}</p>
          )}
        </FormRow>
        <FormRow label="Meta description" hint="One or two sentences.">
          <TextArea value={desc} onChange={e => setDesc(e.target.value)} maxLength={500} />
        </FormRow>
        <FormRow label="Social share image (Open Graph)"
          hint="Shown when the site is shared on Facebook, Twitter, etc.">
          <ImageField url={ogUrl} kind="images" scope="brand:og"
            onChange={setOgUrl} />
        </FormRow>
        <FormRow label="Language of the site"
          hint="The language your pages are written in. Browsers, screen readers, search engines and link previews read it. Pages each have their own title and description under Pages.">
          <select value={lang} onChange={e => setLang(e.target.value)} data-testid="site-language" aria-label="Language of the site"
            className="w-full text-sm border rounded-md px-2 bg-background min-h-[48px] touch-manipulation">
            {SITE_LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.name}</option>)}
          </select>
        </FormRow>
      </SectionCard>

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => {
          setTitle(tenantSite.meta_title || '')
          setDesc(tenantSite.meta_description || '')
          setOgUrl(tenantSite.og_image_url || '')
          setLang(savedLang)
        }}
        onSave={() => save.mutate()} />
    </div>
  )
}

// ── Tenant-level: legal pages + cookie consent banner ───────

function TenantLegalSection({ tenantSite }) {
  const api = useApi()
  const qc  = useQueryClient()

  const { data: pages = [] } = useQuery({
    queryKey: ['website-pages', 'tenant'],
    queryFn:  () => api.get('/website/pages?venue_id=tenant'),
  })

  const initial = useMemo(() => ({
    cookies_banner_enabled:    !!tenantSite.cookies_banner_enabled,
    cookies_banner_text:       tenantSite.cookies_banner_text || 'We use cookies to make this site work and to understand how visitors use it. Read our cookies policy to learn more.',
    cookies_banner_accept_text: tenantSite.cookies_banner_accept_text || 'Accept',
    cookies_banner_decline_text: tenantSite.cookies_banner_decline_text || 'Decline',
  }), [tenantSite])
  const [state, setState] = useState(initial)
  useEffect(() => setState(initial), [initial])
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)

  const save = useMutation({
    mutationFn: () => api.patch('/website/tenant-site', {
      cookies_banner_enabled:     state.cookies_banner_enabled,
      cookies_banner_text:        state.cookies_banner_text || null,
      cookies_banner_accept_text: state.cookies_banner_accept_text || 'Accept',
      cookies_banner_decline_text: state.cookies_banner_decline_text || null,
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tenant-site'] }),
  })

  const seed = useMutation({
    mutationFn: () => api.post('/website/legal-pages', {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['website-pages', 'tenant'] }),
  })
  // "Make fresh copies": the three pages from the template again, their
  // blocks cleared (decision 7 in docs/BUSINESS_NAMES.md). Asked twice.
  const [confirmFresh, setConfirmFresh] = useState(false)
  const fresh = useMutation({
    mutationFn: () => api.post('/website/legal-pages', { fresh: true }),
    onSuccess: () => { setConfirmFresh(false); qc.invalidateQueries({ queryKey: ['website-pages', 'tenant'] }) },
  })

  // The names the legal pages fill in when they are shown (the one rule).
  const { data: names = null } = useWebsiteNames(null)
  const legalUsing = names ? usingLine(names.legal, 'legal') : null

  const legalPages = pages.filter(isLegalPage)
  const missingSlugs = LEGAL_SLUGS.filter(s => !pages.some(p => p.slug === s))
  const generated = pages.filter(p => !p.venue_id && LEGAL_SLUGS.includes(p.slug))

  return (
    <div className="space-y-5">
      <SectionCard
        title="Legal pages"
        description="Terms & Conditions, Privacy Policy, and Cookies Policy. Generate them here, then edit under Pages — they can be standalone or modals."
        action={missingSlugs.length > 0 && (
          <button type="button" onClick={() => seed.mutate()}
            disabled={seed.isPending}
            className="text-xs inline-flex items-center gap-1 bg-primary text-primary-foreground rounded-md px-3 py-1.5 font-medium disabled:opacity-50">
            {seed.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
            Generate {missingSlugs.length === 3 ? 'all' : missingSlugs.join(', ')}
          </button>
        )}>
        {legalPages.length === 0 ? (
          <p className="text-sm text-muted-foreground py-3">
            No legal pages yet. Click <strong>Generate all</strong> to create Terms, Privacy, and Cookies with sensible default content. You can edit each afterwards in <em>Custom pages</em>.
          </p>
        ) : (
          <div className="divide-y">
            {legalPages.map(p => (
              <div key={p.id} className="flex items-center justify-between py-3 first:pt-0 last:pb-0 gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{p.title}</p>
                  <p className="text-xs text-muted-foreground truncate">{pagePath(p)}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {p.is_published
                    ? <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-medium">LIVE</span>
                    : <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">DRAFT</span>}
                </div>
              </div>
            ))}
          </div>
        )}
        {legalPages.length > 0 && (
          <p className="text-xs text-muted-foreground pt-2 border-t">
            Edit each under <em>Pages</em>. Set Opens as → Modal if you want them as overlays.
            The cookie banner links to the cookies page automatically.
          </p>
        )}
        {names && (
          <div className="pt-2 border-t space-y-1 text-xs" data-testid="legal-names">
            <p><span className="text-muted-foreground">Legal name on these pages: </span><strong>{names.legal.name}</strong></p>
            {legalUsing && <p className="text-muted-foreground">{legalUsing}. Add your company's own name in <Link to="/settings?tab=business" className="underline">Settings, Your business</Link>.</p>}
            <p className="text-muted-foreground">
              The pages say {'{legal_name}'} and {'{brand}'} where the names go, filled in each time they are shown, so a name change shows without making them again.
            </p>
            {!names.details?.privacy_email && (
              <p className="text-amber-700" data-testid="legal-no-email">
                Your Privacy page has no address to write to. Add a privacy contact email in <Link to="/settings?tab=business" className="underline">Settings, Your business</Link>, then make fresh copies.
              </p>
            )}
          </div>
        )}
        {generated.length > 0 && (
          <div className="pt-2 border-t space-y-2" data-testid="legal-fresh">
            <p className="text-xs text-muted-foreground">
              Make fresh copies after changing your contact email, company number or registered office, or to start again from our latest wording.
              It replaces Terms, Privacy and Cookies, and clears any blocks they were built with. They go live on your next Publish.
            </p>
            {!confirmFresh ? (
              <button type="button" onClick={() => { fresh.reset(); setConfirmFresh(true) }}
                className="min-h-[48px] px-4 rounded-md border text-sm font-medium hover:bg-accent touch-manipulation"
                data-testid="legal-fresh-start">
                Make fresh copies
              </button>
            ) : (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 space-y-2" role="alert">
                <p className="text-sm">Are you sure? Your edits to these three pages will be lost.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => fresh.mutate()} disabled={fresh.isPending}
                    className="min-h-[48px] px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium disabled:opacity-50 touch-manipulation inline-flex items-center gap-2"
                    data-testid="legal-fresh-confirm">
                    {fresh.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                    Yes, make fresh copies
                  </button>
                  <button type="button" onClick={() => setConfirmFresh(false)}
                    className="min-h-[48px] px-4 rounded-md border text-sm touch-manipulation">
                    Keep my pages
                  </button>
                </div>
              </div>
            )}
            {fresh.isSuccess && <p className="text-xs text-emerald-700">Fresh copies made. Publish to put them live.</p>}
            {fresh.error && <p className="text-xs text-destructive" role="alert">{fresh.error.message}</p>}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Cookie consent banner"
        description="A bottom-of-page banner shown once per visitor until they accept or decline. The choice is stored in a cookie so it doesn't reappear.">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Show cookie banner</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Recommended if you have analytics or marketing pixels enabled.
            </p>
          </div>
          <Toggle value={state.cookies_banner_enabled}
            onChange={v => setState(s => ({ ...s, cookies_banner_enabled: v }))}
            label="Show cookie banner" />
        </div>
        <FormRow label="Banner text">
          <TextArea value={state.cookies_banner_text}
            onChange={e => setState(s => ({ ...s, cookies_banner_text: e.target.value }))}
            className="min-h-[80px]" />
        </FormRow>
        <FormRow label="Accept button text">
          <TextInput value={state.cookies_banner_accept_text}
            onChange={e => setState(s => ({ ...s, cookies_banner_accept_text: e.target.value }))} />
        </FormRow>
        <FormRow label="Decline button text"
          hint="Leave blank to show only an Accept button.">
          <TextInput value={state.cookies_banner_decline_text}
            onChange={e => setState(s => ({ ...s, cookies_banner_decline_text: e.target.value }))} />
        </FormRow>
      </SectionCard>

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => setState(initial)} onSave={() => save.mutate()} />
    </div>
  )
}

// ── Tenant-level: header & footer (nav links, CTA, footer columns) ─

function TenantNavSection({ tenantSite }) {
  const api = useApi()
  const qc  = useQueryClient()
  const initial = useMemo(() => ({
    cta_text: tenantSite.header_cta?.text || '',
    cta_url:  tenantSite.header_cta?.url  || '',
    nav_extra_links: Array.isArray(tenantSite.nav_extra_links) ? tenantSite.nav_extra_links : [],
    footer_columns:  Array.isArray(tenantSite.footer_columns)  ? tenantSite.footer_columns  : [],
    footer_copyright: tenantSite.footer_copyright || '',
  }), [tenantSite])
  const [state, setState] = useState(initial)
  useEffect(() => setState(initial), [initial])
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)

  const save = useMutation({
    mutationFn: () => api.patch('/website/tenant-site', {
      header_cta:       (state.cta_text || state.cta_url)
                          ? { text: state.cta_text || null, url: state.cta_url || null }
                          : null,
      nav_extra_links:  state.nav_extra_links.filter(l => l.label && l.url),
      footer_columns:   state.footer_columns
                          .map(c => ({ ...c, items: (c.items || []).filter(i => i.label && i.url) }))
                          .filter(c => c.title && c.items.length),
      footer_copyright: state.footer_copyright || null,
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tenant-site'] }),
  })

  function setNavItem(i, k, v) {
    setState(s => {
      const next = s.nav_extra_links.slice()
      next[i] = { ...next[i], [k]: v }
      return { ...s, nav_extra_links: next }
    })
  }
  function addNavItem() {
    setState(s => ({ ...s, nav_extra_links: [...s.nav_extra_links, { label: '', url: '' }] }))
  }
  function removeNavItem(i) {
    setState(s => ({ ...s, nav_extra_links: s.nav_extra_links.filter((_, j) => j !== i) }))
  }

  function setColumn(i, patch) {
    setState(s => {
      const next = s.footer_columns.slice()
      next[i] = { ...next[i], ...patch }
      return { ...s, footer_columns: next }
    })
  }
  function setColumnItem(ci, ii, k, v) {
    setState(s => {
      const cols = s.footer_columns.slice()
      const items = (cols[ci].items || []).slice()
      items[ii] = { ...items[ii], [k]: v }
      cols[ci] = { ...cols[ci], items }
      return { ...s, footer_columns: cols }
    })
  }
  function addColumn() {
    setState(s => ({ ...s, footer_columns: [...s.footer_columns, { title: '', items: [{ label: '', url: '' }] }] }))
  }
  function removeColumn(ci) {
    setState(s => ({ ...s, footer_columns: s.footer_columns.filter((_, j) => j !== ci) }))
  }
  function addColumnItem(ci) {
    setState(s => {
      const cols = s.footer_columns.slice()
      cols[ci] = { ...cols[ci], items: [...(cols[ci].items || []), { label: '', url: '' }] }
      return { ...s, footer_columns: cols }
    })
  }
  function removeColumnItem(ci, ii) {
    setState(s => {
      const cols = s.footer_columns.slice()
      cols[ci] = { ...cols[ci], items: (cols[ci].items || []).filter((_, j) => j !== ii) }
      return { ...s, footer_columns: cols }
    })
  }

  return (
    <div className="space-y-5">
      <SectionCard title="Header booking CTA"
        description="The pill button on the right of the header. Defaults to 'Book a Table' linking to /locations.">
        <FormRow label="Button text">
          <TextInput value={state.cta_text}
            onChange={e => setState(s => ({ ...s, cta_text: e.target.value }))}
            placeholder="Book a Table" />
        </FormRow>
        <FormRow label="Button URL"
          hint="Use a path like /locations or an absolute URL.">
          <TextInput value={state.cta_url}
            onChange={e => setState(s => ({ ...s, cta_url: e.target.value }))}
            placeholder="/locations" />
        </FormRow>
      </SectionCard>

      <SectionCard title="Extra nav links"
        description="Custom links shown after the auto-generated entries (Locations, Menu, Custom pages)."
        action={
          <button type="button" onClick={addNavItem}
            className="text-xs inline-flex items-center gap-1 bg-primary/10 text-primary rounded-md px-2.5 py-1.5 font-medium">
            <Plus className="w-3 h-3" /> Add link
          </button>
        }>
        {state.nav_extra_links.length === 0
          ? <p className="text-xs text-muted-foreground text-center py-3">No extra nav links yet.</p>
          : state.nav_extra_links.map((link, i) => (
            <div key={i} className="flex items-start gap-2">
              <TextInput value={link.label}
                onChange={e => setNavItem(i, 'label', e.target.value)}
                placeholder="Label" className="flex-1" />
              <TextInput value={link.url}
                onChange={e => setNavItem(i, 'url', e.target.value)}
                placeholder="URL" className="flex-1" />
              <button type="button" onClick={() => removeNavItem(i)}
                className="text-destructive hover:bg-destructive/10 p-2 rounded">
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
      </SectionCard>

      <SectionCard title="Footer columns"
        description="Each column has a heading and a list of links. Up to 6 columns."
        action={state.footer_columns.length < 6 && (
          <button type="button" onClick={addColumn}
            className="text-xs inline-flex items-center gap-1 bg-primary/10 text-primary rounded-md px-2.5 py-1.5 font-medium">
            <Plus className="w-3 h-3" /> Add column
          </button>
        )}>
        {state.footer_columns.length === 0
          ? <p className="text-xs text-muted-foreground text-center py-3">
              No custom footer columns yet. The footer auto-shows brand info, locations, and social links.
            </p>
          : state.footer_columns.map((col, ci) => (
            <div key={ci} className="border rounded-lg p-3 space-y-2 bg-muted/30">
              <div className="flex items-center gap-2">
                <TextInput value={col.title}
                  onChange={e => setColumn(ci, { title: e.target.value })}
                  placeholder="Column title (e.g. Quick Links)" className="flex-1 font-medium" />
                <button type="button" onClick={() => removeColumn(ci)}
                  className="text-destructive hover:bg-destructive/10 p-2 rounded text-xs">
                  Remove column
                </button>
              </div>
              {(col.items || []).map((item, ii) => (
                <div key={ii} className="flex items-start gap-2 pl-4">
                  <TextInput value={item.label}
                    onChange={e => setColumnItem(ci, ii, 'label', e.target.value)}
                    placeholder="Label" className="flex-1" />
                  <TextInput value={item.url}
                    onChange={e => setColumnItem(ci, ii, 'url', e.target.value)}
                    placeholder="URL" className="flex-1" />
                  <button type="button" onClick={() => removeColumnItem(ci, ii)}
                    className="text-destructive hover:bg-destructive/10 p-2 rounded">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
              <button type="button" onClick={() => addColumnItem(ci)}
                className="text-xs text-primary hover:underline pl-4">
                + Add link to this column
              </button>
            </div>
          ))}
      </SectionCard>

      <SectionCard title="Footer copyright"
        description="Override the auto-generated © {year} {brand}. line.">
        <FormRow label="Copyright text">
          <TextInput value={state.footer_copyright}
            onChange={e => setState(s => ({ ...s, footer_copyright: e.target.value }))}
            placeholder="© 2026 Your Brand. All rights reserved." />
        </FormRow>
      </SectionCard>

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => setState(initial)}
        onSave={() => save.mutate()} />
    </div>
  )
}

// ── Template picker ─────────────────────────────────────────

const TEMPLATES = [
  {
    key: 'classic',
    label: 'Classic',
    description: 'Warm, traditional layout with hero banner, gallery grid and balanced sections. Great for established restaurants.',
    accent: '#630812',
  },
  {
    key: 'modern',
    label: 'Modern',
    description: 'Full-bleed hero, editorial typography, card-based gallery and a transparent floating header. More graphic and bold.',
    accent: '#1a1a1a',
  },
  {
    key: 'onethai',
    label: 'Thai cafe',
    description: 'Burgundy and cream, a classic serif for headings with handwritten accents, herb and spice icons, dotted dividers and a scrolling text band.',
    accent: '#630812',
  },
]

function TemplateSection({
  config,
  saveEndpoint  = '/website/tenant-site',
  invalidateKey = ['tenant-site'],
}) {
  const api = useApi()
  const qc  = useQueryClient()
  const [key, setKey] = useState(config.template_key || 'classic')
  const dirty = key !== (config.template_key || 'classic')

  const save = useMutation({
    mutationFn: () => api.patch(saveEndpoint, { template_key: key }),
    onSuccess:  () => qc.invalidateQueries({ queryKey: invalidateKey }),
  })

  return (
    <div className="space-y-5">
      <SectionCard title="Template"
        description="Pick a layout. Your theme (colours, fonts, spacing) applies to whichever template you choose.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {TEMPLATES.map(t => (
            <button key={t.key} type="button" onClick={() => setKey(t.key)}
              className={cn(
                'text-left border rounded-xl overflow-hidden transition-all',
                'hover:border-primary/60 hover:shadow-sm',
                key === t.key && 'border-primary ring-2 ring-primary/30',
              )}
            >
              <div className="h-28 relative" style={{ background: t.accent }}>
                {t.key === 'classic' ? (
                  <div className="absolute inset-0 p-4 flex flex-col justify-end">
                    <div className="bg-white/90 rounded px-2 py-1 text-[11px] font-semibold" style={{ color: t.accent, width: 'fit-content' }}>
                      Sample Restaurant
                    </div>
                  </div>
                ) : t.key === 'modern' ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-white">
                    <div className="text-lg font-bold tracking-tight">Sample</div>
                    <div className="text-[10px] opacity-70 uppercase tracking-wider">editorial style</div>
                  </div>
                ) : (
                  <div className="absolute inset-0 flex flex-col items-center justify-center" style={{ background: '#faf6ef' }}>
                    <div style={{ fontFamily: 'Caveat, cursive', fontSize: '24px', fontWeight: 600, color: t.accent }}>
                      Sample Cafe
                    </div>
                    <div style={{ fontFamily: 'Inter, sans-serif', fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.3em', color: '#7a1a26', marginTop: '2px' }}>
                      Thai · Est. 2016
                    </div>
                  </div>
                )}
              </div>
              <div className="p-4 bg-background">
                <div className="flex items-center justify-between mb-1">
                  <h3 className="text-sm font-semibold">{t.label}</h3>
                  {key === t.key && (
                    <Check className="w-4 h-4 text-primary" />
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{t.description}</p>
              </div>
            </button>
          ))}
        </div>
      </SectionCard>

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => setKey(config.template_key || 'classic')}
        onSave={() => save.mutate()} />
    </div>
  )
}

// ── Theme manager ───────────────────────────────────────────

const DEFAULT_THEME = {
  colors: {
    primary: '#630812', accent: '#f4a7b9', background: '#ffffff',
    surface: '#f9f6f1', text: '#1a1a1a', muted: '#666666', border: '#e5e7eb',
  },
  typography: {
    heading_font: 'Inter', body_font: 'Inter', script_font: ACCENT_FONT_DEFAULT,
    base_size_px: 16, heading_scale: 1.25, heading_weight: 700,
    body_weight: 400, line_height: 1.5, letter_spacing: 'normal',
  },
  spacing: { container_max_px: 1100, section_y_px: 72, section_y_mobile_px: 48, gap_px: 24 },
  radii:   { sm_px: 4, md_px: 8, lg_px: 16 },
  logo:    { height_px: 36, show_name_beside: true },
  buttons: { radius_px: 4, padding_y_px: 12, padding_x_px: 28, weight: 600 },
  hero:    { overlay_opacity: 0.4, min_height_px: 520 },
}

function mergeTheme(existing) {
  // Deep-merge on the two-level-ish schema so missing keys come from defaults.
  const out = {}
  for (const k of Object.keys(DEFAULT_THEME)) {
    out[k] = { ...DEFAULT_THEME[k], ...(existing?.[k] || {}) }
  }
  return out
}

// ── Theme presets ────────────────────────────────────────────
//
// Each preset is a partial theme that gets deep-merged onto the current one
// when the user clicks "Apply". Easy to extend — add another entry here.

const THEME_PRESETS = [
  {
    key: 'classic-burgundy',
    label: 'Classic burgundy',
    description: 'Warm, traditional, restaurant-y.',
    theme: {
      colors:     { primary: '#630812', accent: '#f4a7b9', background: '#ffffff', surface: '#f9f6f1', text: '#1a1a1a', muted: '#666666', border: '#e5e7eb' },
      typography: { heading_font: 'Playfair Display', body_font: 'Inter' },
    },
  },
  {
    key: 'modern-mono',
    label: 'Modern mono',
    description: 'Editorial, minimal, type-driven.',
    theme: {
      colors:     { primary: '#0a0a0a', accent: '#2563eb', background: '#ffffff', surface: '#f5f5f5', text: '#0a0a0a', muted: '#525252', border: '#e5e5e5' },
      typography: { heading_font: 'DM Serif Display', body_font: 'Inter' },
    },
  },
  {
    key: 'warm-terracotta',
    label: 'Warm terracotta',
    description: 'Sunny, casual, hospitality-friendly.',
    theme: {
      colors:     { primary: '#b85c38', accent: '#e8a87c', background: '#fefaf6', surface: '#f5e6d3', text: '#2d1810', muted: '#7a5a4a', border: '#e8d5b7' },
      typography: { heading_font: 'Cormorant Garamond', body_font: 'Karla' },
    },
  },
  {
    key: 'fresh-greens',
    label: 'Fresh greens',
    description: 'Light, modern, market-style.',
    theme: {
      colors:     { primary: '#2d5a3d', accent: '#88b366', background: '#ffffff', surface: '#f4f9f4', text: '#1a2e22', muted: '#5e7568', border: '#dde8de' },
      typography: { heading_font: 'Lora', body_font: 'Open Sans' },
    },
  },
  {
    key: 'midnight-bistro',
    label: 'Midnight bistro',
    description: 'Dark, moody, fine-dining.',
    theme: {
      colors:     { primary: '#d4af37', accent: '#e8c258', background: '#1a1a1a', surface: '#2a2a2a', text: '#f5f5f5', muted: '#a0a0a0', border: '#3a3a3a' },
      typography: { heading_font: 'Playfair Display', body_font: 'Manrope' },
    },
  },
  {
    key: 'coastal-blue',
    label: 'Coastal blue',
    description: 'Crisp, airy, seaside vibe.',
    theme: {
      colors:     { primary: '#1e6091', accent: '#7fc1de', background: '#fbfdff', surface: '#eef6fb', text: '#0d2940', muted: '#5a7a92', border: '#d4e3ed' },
      typography: { heading_font: 'Libre Baskerville', body_font: 'Work Sans' },
    },
  },
]

// ── Theme preview ────────────────────────────────────────────
// Renders a sample card using the current theme as inline CSS variables —
// no iframe, just a styled <div>. Updates instantly as the user tweaks.

function ThemePreview({ theme, siteName }) {
  const t = mergeTheme(theme)
  const accent = themeFonts(t.typography).accent
  useFontLink(googleFontsUrl([t.typography.heading_font, t.typography.body_font, accent]))
  const style = {
    '--c-primary':    t.colors.primary,
    '--c-accent':     t.colors.accent,
    '--c-bg':         t.colors.background,
    '--c-surface':    t.colors.surface,
    '--c-text':       t.colors.text,
    '--c-muted':      t.colors.muted,
    '--c-border':     t.colors.border,
    // Quoted: a group's own font's name may hold spaces and digits (brand fonts).
    '--f-heading':    '"' + t.typography.heading_font + '"',
    '--f-body':       '"' + t.typography.body_font + '"',
    '--r-md':         `${t.radii.md_px}px`,
    '--r-lg':         `${t.radii.lg_px}px`,
    '--btn-radius':   `${t.buttons.radius_px}px`,
    background:       'var(--c-bg)',
    color:            'var(--c-text)',
    fontFamily:       'var(--f-body), system-ui, sans-serif',
    border:           '1px solid var(--c-border)',
    borderRadius:     'var(--r-lg)',
  }
  return (
    <SectionCard title="Live preview" description="A snapshot of the current theme. Updates as you tweak below.">
      <div style={style} className="overflow-hidden">
        {/* Mini hero */}
        <div style={{
          background: `linear-gradient(135deg, ${t.colors.primary}, ${t.colors.accent})`,
          padding: '40px 32px', color: '#fff',
        }}>
          <p style={{ fontSize: 11, letterSpacing: '0.15em', textTransform: 'uppercase', opacity: 0.85, marginBottom: 8 }}>Preview</p>
          <h1 style={{ fontFamily: 'var(--f-heading)', fontWeight: t.typography.heading_weight, fontSize: 32, lineHeight: 1.1, margin: 0 }}>
            {siteName}
          </h1>
          <p data-testid="theme-preview-accent" style={{ fontFamily: fontStack(accent), fontSize: 24, fontWeight: 600, margin: '4px 0 0' }}>
            made with care
          </p>
          <p style={{ marginTop: 8, opacity: 0.9, maxWidth: 380 }}>
            Seasonal food, served all day in the heart of the neighbourhood.
          </p>
          <button type="button" style={{
            marginTop: 16,
            background: '#fff',
            color: t.colors.primary,
            padding: `${t.buttons.padding_y_px}px ${t.buttons.padding_x_px}px`,
            borderRadius: 'var(--btn-radius)',
            fontWeight: t.buttons.weight,
            border: 'none', cursor: 'default',
          }}>
            Book a table
          </button>
        </div>
        {/* Body band */}
        <div style={{ padding: '24px 32px', background: 'var(--c-surface)' }}>
          <h2 style={{ fontFamily: 'var(--f-heading)', fontWeight: t.typography.heading_weight, fontSize: 22, margin: '0 0 8px 0' }}>
            About us
          </h2>
          <p style={{ color: 'var(--c-muted)', margin: '0 0 8px 0', lineHeight: t.typography.line_height }}>
            A short paragraph showing how the body font and muted colour read on the surface band.
            <a href="#" style={{ color: t.colors.primary, marginLeft: 4 }}>Read more →</a>
          </p>
        </div>
        {/* Footer band */}
        <div style={{ padding: '14px 32px', borderTop: '1px solid var(--c-border)', fontSize: 12, color: 'var(--c-muted)' }}>
          Buttons use weight {t.buttons.weight} · radius {t.buttons.radius_px}px ·
          headings {t.typography.heading_font} · body {t.typography.body_font} · accent {accent}
        </div>
      </div>
    </SectionCard>
  )
}

function ColourField({ label, value, onChange }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium">{label}</p>
      </div>
      <input type="color" value={value}
        onChange={e => onChange(e.target.value)}
        className="w-12 h-10 border rounded cursor-pointer bg-transparent shrink-0" />
      <TextInput value={value}
        onChange={e => onChange(e.target.value)}
        className="w-28 font-mono text-xs uppercase" />
    </div>
  )
}

function SliderField({ label, value, onChange, min, max, step = 1, unit = 'px', hint }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <p className="text-sm font-medium">{label}</p>
        <span className="text-xs text-muted-foreground font-mono">{value}{unit}</span>
      </div>
      <input type="range"
        min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))}
        className="w-full accent-primary" />
      {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
    </div>
  )
}

// ── Generic "edit a batch of config fields" section ─────────
// All the simple text/image sections (branding, hero, about, find us,
// contact, SEO, analytics) follow the same pattern: pull a subset of
// fields from config, let the user edit, PATCH them back.

function useConfigFields(config, fields) {
  const qc = useQueryClient()
  const api = useApi()
  const initial = useMemo(() => {
    const out = {}
    for (const f of fields) out[f] = config[f] ?? ''
    return out
  }, [config, fields.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps

  const [values, setValues] = useState(initial)
  useEffect(() => setValues(initial), [initial])
  const dirty = JSON.stringify(values) !== JSON.stringify(initial)

  const save = useMutation({
    mutationFn: () => {
      const body = {}
      for (const [k, v] of Object.entries(values)) {
        body[k] = v === '' ? null : v
      }
      return api.patch(`/website/config?venue_id=${config.venue_id}`, body)
    },
    onSuccess: (cfg) => qc.setQueryData(['website-config', config.venue_id], cfg),
  })

  const set = (k) => (v) =>
    setValues(s => ({ ...s, [k]: typeof v === 'object' && v?.target ? v.target.value : v }))

  return { values, set, dirty, save, reset: () => setValues(initial) }
}

// ── Branding section ────────────────────────────────────────

// Identity/branding is no longer a per-venue page — see BrandSection
// (tenant-brand). A venue that needs its own site name/tagline/logo/
// favicon/theme adds a site override there instead of a standalone
// per-venue Identity form (removed 2026-09-25).

// Hero + About are now block-only — see PageBuilder. Their flat-field
// admin sections were removed (2026-05-03) along with the legacy template
// fallback. Hero / About content lives entirely on the block instance.

// ── Find us section ─────────────────────────────────────────

// Google's "Share > Embed a map" dialog offers the whole <iframe> tag as
// its primary copy action, not the bare src URL. Pasting that straight in
// wraps an <iframe> inside our own <iframe src="...">, which the browser
// can't parse as a URL — it tries to fetch the literal text as a relative
// path instead (a 404 against our own API). Extract src="..." out of a
// pasted iframe tag so either form works; passes a bare URL through as-is.
function extractMapsSrc(raw) {
  if (!raw) return raw
  const s = String(raw).trim()
  const iframeIdx = s.indexOf('<iframe')
  if (iframeIdx === -1) return raw
  const srcIdx = s.indexOf('src=', iframeIdx)
  if (srcIdx === -1) return raw
  const afterEq = srcIdx + 4
  const quoteChar = s.charAt(afterEq)
  if (quoteChar !== '"' && quoteChar !== '\'') return raw
  const endIdx = s.indexOf(quoteChar, afterEq + 1)
  if (endIdx === -1) return raw
  return s.slice(afterEq + 1, endIdx)
}

function FindUsSection({ config }) {
  const { values, set, dirty, save, reset } = useConfigFields(config, [
    'address_line1', 'address_line2', 'city', 'postcode', 'country',
    'latitude', 'longitude', 'google_maps_embed_url',
    'show_find_us',
  ])

  return (
    <div className="space-y-5">
      <SectionCard title="Show section on site">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Show "Find us"</p>
          </div>
          <Toggle value={!!values.show_find_us} onChange={set('show_find_us')} label="Show Find us" />
        </div>
      </SectionCard>

      <SectionCard title="Address">
        <FormRow label="Address line 1">
          <TextInput value={values.address_line1 || ''} onChange={set('address_line1')} />
        </FormRow>
        <FormRow label="Address line 2">
          <TextInput value={values.address_line2 || ''} onChange={set('address_line2')} />
        </FormRow>
        <div className="grid grid-cols-2 gap-3">
          <FormRow label="City">
            <TextInput value={values.city || ''} onChange={set('city')} />
          </FormRow>
          <FormRow label="Postcode">
            <TextInput value={values.postcode || ''} onChange={set('postcode')} />
          </FormRow>
        </div>
        <FormRow label="Country code" hint="Two-letter ISO code, e.g. GB.">
          <TextInput value={values.country || ''} onChange={set('country')}
            maxLength={2} className="uppercase w-24" />
        </FormRow>
      </SectionCard>

      <SectionCard title="Map">
        <div className="grid grid-cols-2 gap-3">
          <FormRow label="Latitude">
            <TextInput type="number" step="0.0000001"
              value={values.latitude ?? ''}
              onChange={(e) => set('latitude')(e.target.value === '' ? null : Number(e.target.value))} />
          </FormRow>
          <FormRow label="Longitude">
            <TextInput type="number" step="0.0000001"
              value={values.longitude ?? ''}
              onChange={(e) => set('longitude')(e.target.value === '' ? null : Number(e.target.value))} />
          </FormRow>
        </div>
        <FormRow label="Google Maps embed URL"
          hint="Paste either the bare src URL or the whole <iframe> snippet from Google Maps' 'Share > Embed a map' — either works, we'll extract the URL.">
          <TextInput value={values.google_maps_embed_url || ''}
            onChange={set('google_maps_embed_url')}
            onBlur={(e) => set('google_maps_embed_url')(extractMapsSrc(e.target.value))}
            placeholder="https://www.google.com/maps/embed?pb=…" />
        </FormRow>
      </SectionCard>

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={reset} onSave={() => save.mutate()} />
    </div>
  )
}

// ── Contact section ─────────────────────────────────────────

const SOCIAL_PLATFORMS = [
  { key: 'instagram', label: 'Instagram', placeholder: 'https://instagram.com/yourhandle' },
  { key: 'facebook',  label: 'Facebook',  placeholder: 'https://facebook.com/yourpage' },
  { key: 'x',         label: 'X / Twitter', placeholder: 'https://x.com/yourhandle' },
  { key: 'tiktok',    label: 'TikTok',    placeholder: 'https://tiktok.com/@yourhandle' },
  { key: 'youtube',   label: 'YouTube',   placeholder: 'https://youtube.com/@yourchannel' },
]

function ContactSection({ config }) {
  const api = useApi()
  const qc  = useQueryClient()
  const initial = useMemo(() => ({
    phone:   config.phone ?? '',
    email:   config.email ?? '',
    socials: SOCIAL_PLATFORMS.reduce((acc, p) => {
      acc[p.key] = (config.social_links?.[p.key]) ?? ''
      return acc
    }, {}),
    show_contact: !!config.show_contact,
  }), [config])
  const [state, setState] = useState(initial)
  useEffect(() => setState(initial), [initial])
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)

  const save = useMutation({
    mutationFn: () => {
      const social_links = {}
      for (const [k, v] of Object.entries(state.socials)) {
        if (v) social_links[k] = v
      }
      return api.patch('/website/config', {
        venue_id:     config.venue_id,
        phone:        state.phone   || null,
        email:        state.email   || null,
        social_links,
        show_contact: state.show_contact,
      })
    },
    onSuccess: (cfg) => qc.setQueryData(['website-config', cfg.venue_id], cfg),
  })

  return (
    <div className="space-y-5">
      <SectionCard title="Show section on site">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Show "Contact"</p>
          </div>
          <Toggle value={state.show_contact}
            onChange={v => setState(s => ({ ...s, show_contact: v }))}
            label="Show Contact" />
        </div>
      </SectionCard>

      <SectionCard title="Contact details">
        <FormRow label="Phone">
          <TextInput type="tel" inputMode="tel"
            value={state.phone}
            onChange={e => setState(s => ({ ...s, phone: e.target.value }))} />
        </FormRow>
        <FormRow label="Email">
          <TextInput type="email"
            value={state.email}
            onChange={e => setState(s => ({ ...s, email: e.target.value }))} />
        </FormRow>
      </SectionCard>

      <SectionCard title="Social links">
        {SOCIAL_PLATFORMS.map(p => (
          <FormRow key={p.key} label={p.label}>
            <TextInput type="url" placeholder={p.placeholder}
              value={state.socials[p.key] || ''}
              onChange={e => setState(s => ({
                ...s,
                socials: { ...s.socials, [p.key]: e.target.value },
              }))} />
          </FormRow>
        ))}
      </SectionCard>

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => setState(initial)} onSave={() => save.mutate()} />
    </div>
  )
}

// ── SEO section ─────────────────────────────────────────────

function SeoSection({ config }) {
  const { values, set, dirty, save, reset } = useConfigFields(config,
    ['meta_title', 'meta_description', 'og_image_url', 'cuisine', 'price_range'])

  return (
    <div className="space-y-5">
      <SectionCard title="Search engine optimisation"
        description="What search engines and social previews show.">
        <FormRow label="Meta title"
          hint="Shown in browser tabs and search results. Max ~60 chars.">
          <TextInput value={values.meta_title || ''} onChange={set('meta_title')}
            maxLength={200} />
        </FormRow>
        <FormRow label="Meta description"
          hint="Shown beneath your page title in search results. Max ~160 chars.">
          <TextArea value={values.meta_description || ''} onChange={set('meta_description')}
            className="min-h-[80px]" maxLength={500} />
        </FormRow>
        <FormRow label="Social preview image"
          hint="Shown when your URL is shared on Facebook, Twitter, iMessage, etc. 1200×630 works well.">
          <ImageField url={values.og_image_url} onChange={set('og_image_url')} />
        </FormRow>
      </SectionCard>
      <SectionCard title="Restaurant details for search"
        description="Used by Google, ChatGPT, and other AI tools to understand what this location serves.">
        <FormRow label="Cuisine type"
          hint="e.g. Thai, Italian, Indian, Japanese. Shown in Google search results.">
          <TextInput value={values.cuisine || ''} onChange={set('cuisine')}
            placeholder="e.g. Thai" maxLength={200} />
        </FormRow>
        <FormRow label="Price range"
          hint="Shown in Google search results alongside your listing.">
          <select
            value={values.price_range || ''}
            onChange={e => set('price_range')(e.target.value || null)}
            className="w-full border border-border rounded-md px-3 py-2 text-sm bg-background touch-manipulation"
          >
            <option value="">Not set</option>
            <option value="$">$ — Inexpensive</option>
            <option value="$$">$$ — Moderate</option>
            <option value="$$$">$$$ — Expensive</option>
            <option value="$$$$">$$$$ — Very expensive</option>
          </select>
        </FormRow>
      </SectionCard>
      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={reset} onSave={() => save.mutate()} />
    </div>
  )
}

// ── Analytics section ───────────────────────────────────────

function AnalyticsSection({ config }) {
  const { values, set, dirty, save, reset } = useConfigFields(config,
    ['ga4_measurement_id', 'fb_pixel_id'])

  return (
    <div className="space-y-5">
      <SectionCard title="Analytics"
        description="Tracking is injected into every page. Comply with your cookie / consent rules.">
        <FormRow label="Google Analytics 4 measurement ID"
          hint="Found in GA4 Admin → Data Streams. Starts with G-.">
          <TextInput value={values.ga4_measurement_id || ''} onChange={set('ga4_measurement_id')}
            placeholder="G-XXXXXXXXXX" />
        </FormRow>
        <FormRow label="Meta (Facebook) Pixel ID"
          hint="Found in Meta Events Manager. Numeric ID.">
          <TextInput value={values.fb_pixel_id || ''} onChange={set('fb_pixel_id')}
            placeholder="1234567890" />
        </FormRow>
      </SectionCard>
      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={reset} onSave={() => save.mutate()} />
    </div>
  )
}

// ── Booking widget section ──────────────────────────────────

function BookingSection({ config }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })
  const initial = useMemo(() => ({
    widget_venue_id:     config.widget_venue_id ?? '',
    widget_theme:        config.widget_theme || 'light',
    show_booking_widget: !!config.show_booking_widget,
  }), [config])
  const [state, setState] = useState(initial)
  useEffect(() => setState(initial), [initial])
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)

  const save = useMutation({
    mutationFn: () => api.patch('/website/config', {
      venue_id:            config.venue_id,
      widget_venue_id:     state.widget_venue_id || null,
      widget_theme:        state.widget_theme,
      show_booking_widget: state.show_booking_widget,
    }),
    onSuccess: (cfg) => qc.setQueryData(['website-config', cfg.venue_id], cfg),
  })

  return (
    <div className="space-y-5">
      <SectionCard title="Booking widget"
        description="Embeds the Macaroonie booking widget into your site.">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Show booking widget</p>
          </div>
          <Toggle value={state.show_booking_widget}
            onChange={v => setState(s => ({ ...s, show_booking_widget: v }))}
            label="Show booking widget" />
        </div>

        <FormRow label="Venue"
          hint="Which venue's schedule to book against.">
          <select
            value={state.widget_venue_id}
            onChange={e => setState(s => ({ ...s, widget_venue_id: e.target.value }))}
            className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] bg-background">
            <option value="">— Select a venue —</option>
            {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </FormRow>

        <FormRow label="Widget theme">
          <select
            value={state.widget_theme}
            onChange={e => setState(s => ({ ...s, widget_theme: e.target.value }))}
            className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] bg-background">
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </FormRow>
      </SectionCard>

      {state.widget_venue_id && (
        <EmbedSnippet venueId={state.widget_venue_id}
          theme={state.widget_theme}
          accent={(config.primary_colour || '').replace('#', '')} />
      )}

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => setState(initial)} onSave={() => save.mutate()} />
    </div>
  )
}

function EmbedSnippet({ venueId, theme, accent }) {
  const base = window.location.origin   // tenant pastes this into their own site
  const url  = `${base}/widget/${venueId}?theme=${theme}${accent ? `&accent=${accent}` : ''}`
  const iframe = `<iframe src="${url}" style="width:100%; min-height:640px; border:0;" loading="lazy" title="Book a table"></iframe>`
  const [copied, setCopied] = useState(null)

  function copy(text, kind) {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(kind)
      setTimeout(() => setCopied(null), 2000)
    }).catch(() => {})
  }

  return (
    <SectionCard title="Embed snippet"
      description="Copy this into any site (including your own custom domain) to show the booking widget.">
      <div className="space-y-3">
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] uppercase font-semibold text-muted-foreground tracking-wide">Direct URL</span>
            <button type="button" onClick={() => copy(url, 'url')}
              className="text-xs text-primary hover:underline">
              {copied === 'url' ? 'Copied ✓' : 'Copy'}
            </button>
          </div>
          <pre className="bg-muted/40 rounded-md px-3 py-2 text-xs font-mono whitespace-pre-wrap break-all">{url}</pre>
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] uppercase font-semibold text-muted-foreground tracking-wide">iframe HTML</span>
            <button type="button" onClick={() => copy(iframe, 'iframe')}
              className="text-xs text-primary hover:underline">
              {copied === 'iframe' ? 'Copied ✓' : 'Copy'}
            </button>
          </div>
          <pre className="bg-muted/40 rounded-md px-3 py-2 text-xs font-mono whitespace-pre-wrap break-all">{iframe}</pre>
        </div>
        <p className="text-xs text-muted-foreground">
          Test it on its own page first: <a href={url} target="_blank" rel="noopener" className="text-primary hover:underline">open the widget →</a>
        </p>
      </div>
    </SectionCard>
  )
}

// ── Gallery section (with drag-to-reorder) ──────────────────

function SortableGalleryCard({ image, onCaptionChange, onRemove, dirty }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: image.id })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }
  return (
    <div ref={setNodeRef} style={style}
      className="border rounded-lg overflow-hidden bg-background relative group">
      <button type="button" {...attributes} {...listeners}
        className="absolute top-2 left-2 z-10 bg-black/55 text-white p-1.5 rounded-md cursor-grab active:cursor-grabbing touch-manipulation"
        aria-label="Drag to reorder">
        <GripVertical className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={onRemove}
        className="absolute top-2 right-2 z-10 bg-black/55 text-white p-1.5 rounded-md hover:bg-destructive/90 touch-manipulation"
        aria-label="Remove">
        <Trash2 className="w-3.5 h-3.5" />
      </button>
      <img src={image.image_url} alt={image.caption || ''} className="w-full h-40 object-cover" />
      <div className="p-2.5">
        <TextInput placeholder="Caption (optional)"
          value={image.caption || ''}
          onChange={e => onCaptionChange(e.target.value)}
          className="text-xs min-h-[36px]" />
      </div>
      {dirty && (
        <span className="absolute bottom-2 right-2 bg-amber-500 text-white text-[10px] font-medium px-1.5 py-0.5 rounded">
          unsaved
        </span>
      )}
    </div>
  )
}

function GallerySection({ config }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { data: fetched = [], isLoading } = useQuery({
    queryKey: ['website-gallery'],
    queryFn:  () => api.get('/website/gallery'),
  })
  const [items, setItems]           = useState(fetched)
  const [captionEdits, setEdits]    = useState({})   // id → caption
  const [libraryOpen, setLibraryOpen] = useState(false)
  useEffect(() => { setItems(fetched); setEdits({}) }, [fetched])
  const dirtyOrder = items.map(i => i.id).join(',') !== fetched.map(i => i.id).join(',')
  const dirty = dirtyOrder || Object.keys(captionEdits).length > 0

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor,   { activationConstraint: { delay: 200, tolerance: 8 } }),
  )

  const add = useMutation({
    mutationFn: (body) => api.post('/website/gallery', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['website-gallery'] }),
  })
  const del = useMutation({
    mutationFn: (id) => api.delete(`/website/gallery/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['website-gallery'] }),
  })
  const saveOrder = useMutation({
    mutationFn: () => api.patch('/website/gallery/reorder', { ids: items.map(i => i.id) }),
  })
  const saveCaption = useMutation({
    mutationFn: ({ id, caption }) => api.patch(`/website/gallery/${id}`, { caption }),
  })

  async function saveAll() {
    if (dirtyOrder) await saveOrder.mutateAsync()
    for (const [id, caption] of Object.entries(captionEdits)) {
      await saveCaption.mutateAsync({ id, caption: caption || null })
    }
    qc.invalidateQueries({ queryKey: ['website-gallery'] })
    setEdits({})
  }

  const saving = saveOrder.isPending || saveCaption.isPending

  function handleDragEnd(e) {
    const { active, over } = e
    if (!over || active.id === over.id) return
    const oldIdx = items.findIndex(i => i.id === active.id)
    const newIdx = items.findIndex(i => i.id === over.id)
    setItems(arr => arrayMove(arr, oldIdx, newIdx))
  }

  return (
    <div className="space-y-5">
      <SectionCard
        title="Show gallery"
        description="Enable or disable the gallery band on the public site.">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Show "Gallery"</p>
          </div>
          <Toggle
            value={!!config.show_gallery}
            onChange={v => api.patch('/website/config', { venue_id: config.venue_id, show_gallery: v })
              .then(cfg => qc.setQueryData(['website-config', cfg.venue_id], cfg))}
            label="Show gallery"
          />
        </div>
      </SectionCard>

      <SectionCard title="Layout" description="How the gallery displays on the public site.">
        <FormRow label="Style">
          <div className="grid grid-cols-3 gap-2">
            {[
              { v: 'grid',       label: 'Grid',       desc: 'Even square thumbnails' },
              { v: 'pinterest',  label: 'Masonry',    desc: 'Pinterest-style, ragged' },
              { v: 'horizontal', label: 'Horizontal', desc: 'Scrollable strip' },
            ].map(opt => (
              <button key={opt.v} type="button"
                onClick={() => api.patch('/website/config', { venue_id: config.venue_id, gallery_style: opt.v })
                  .then(cfg => qc.setQueryData(['website-config', cfg.venue_id], cfg))}
                className={cn(
                  'border rounded-lg p-3 text-left text-sm hover:border-primary',
                  (config.gallery_style || 'grid') === opt.v ? 'border-primary bg-primary/5' : ''
                )}>
                <p className="font-medium">{opt.label}</p>
                <p className="text-xs text-muted-foreground">{opt.desc}</p>
              </button>
            ))}
          </div>
        </FormRow>
        <FormRow label="Thumbnail size">
          <div className="grid grid-cols-3 gap-2">
            {[
              { v: 'small',  label: 'Small',  px: '160px' },
              { v: 'medium', label: 'Medium', px: '240px' },
              { v: 'large',  label: 'Large',  px: '320px' },
            ].map(opt => (
              <button key={opt.v} type="button"
                onClick={() => api.patch('/website/config', { venue_id: config.venue_id, gallery_size: opt.v })
                  .then(cfg => qc.setQueryData(['website-config', cfg.venue_id], cfg))}
                className={cn(
                  'border rounded-lg px-3 py-2 text-sm',
                  (config.gallery_size || 'medium') === opt.v ? 'border-primary bg-primary/5' : 'hover:border-muted-foreground/50'
                )}>
                <p className="font-medium">{opt.label}</p>
                <p className="text-xs text-muted-foreground">≈{opt.px}</p>
              </button>
            ))}
          </div>
        </FormRow>
      </SectionCard>

      <SectionCard
        title="Images"
        description="Drag to reorder. Upload JPG / PNG / WebP up to 8 MB each, or pick from your media library."
        action={
          <div className="flex items-center gap-2">
            <button type="button"
              onClick={() => setLibraryOpen(true)}
              className="inline-flex items-center gap-1.5 border rounded-md px-3 py-2 text-sm hover:bg-accent min-h-[36px]">
              <ImageIcon className="w-3.5 h-3.5" /> From library
            </button>
            <FileUpload kind="images" scope="website:gallery" accept="image/*"
              onUploaded={r => add.mutate({ image_url: r.url, sort_order: items.length })}
              label="Add image" />
          </div>
        }>
        {isLoading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">
            No images yet. Click "Add image" above to upload.
          </p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={items.map(i => i.id)} strategy={rectSortingStrategy}>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                {items.map(img => (
                  <SortableGalleryCard key={img.id} image={{
                      ...img,
                      caption: captionEdits[img.id] !== undefined ? captionEdits[img.id] : img.caption,
                    }}
                    onCaptionChange={(cap) => setEdits(s => ({ ...s, [img.id]: cap }))}
                    onRemove={() => del.mutate(img.id)}
                    dirty={captionEdits[img.id] !== undefined && captionEdits[img.id] !== img.caption}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </SectionCard>

      {dirty && (
        <div className="flex items-center justify-end gap-2 pt-2 border-t">
          <button type="button"
            onClick={() => { setItems(fetched); setEdits({}) }}
            className="text-xs text-muted-foreground hover:text-foreground px-3 py-1.5">
            Reset
          </button>
          <button type="button" onClick={saveAll} disabled={saving}
            className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-4 py-2 min-h-[40px] inline-flex items-center gap-2 disabled:opacity-50">
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save order & captions
          </button>
        </div>
      )}

      <MediaLibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        mode="picker"
        scope="website:gallery"
        onPick={(url) => {
          add.mutate({ image_url: url, sort_order: items.length })
          setLibraryOpen(false)
        }}
      />
    </div>
  )
}

// ── Menus section (PDF uploads) ─────────────────────────────
//
// Uploaded PDF menus for one location (website_menu_documents). They are
// for menus that aren't built in the app: a menu built on the Menus page
// shows on the site through the Menu (inline) block and has its own
// printable PDF. show_menu switches the PDFs on the site on or off: off,
// the PDF menus block shows nothing and isn't offered in the page
// builder, and /locations/:slug/menu is not found.

function MenuSection({ config }) {
  const api = useApi()
  const qc  = useQueryClient()
  const venueId = config.venue_id
  const { data: menus = [], isLoading } = useQuery({
    queryKey: ['website-menus', venueId],
    queryFn:  () => api.get(`/website/menus?venue_id=${venueId}`),
    enabled:  !!venueId,
  })
  // Menus built in the app that this location can show: its own and the
  // tenant-wide ones.
  const { data: appMenus = [] } = useQuery({
    queryKey: ['menus'],
    queryFn:  () => api.get('/menus'),
  })
  const builtHere = appMenus.filter(m => m.is_published && (!m.venue_id || m.venue_id === venueId))
  const [label, setLabel] = useState('')
  const [confirmId, setConfirmId] = useState(null)
  const on = config.show_menu !== false

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['website-menus', venueId] })
    qc.invalidateQueries({ queryKey: ['menu-pdfs-preview', venueId] })
  }
  const toggle = useMutation({
    mutationFn: (v) => api.patch('/website/config', { venue_id: venueId, show_menu: v }),
    onSuccess:  (cfg) => qc.setQueryData(['website-config', cfg.venue_id], cfg),
  })
  const add = useMutation({
    mutationFn: (body) => api.post(`/website/menus?venue_id=${venueId}`, body),
    onSuccess: () => { refresh(); setLabel('') },
  })
  const del = useMutation({
    mutationFn: (id) => api.delete(`/website/menus/${id}`),
    onSuccess: () => { refresh(); setConfirmId(null) },
  })

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-sky-200 bg-sky-50 text-sky-900 px-4 py-3 text-sm space-y-1.5 dark:bg-sky-950/30 dark:text-sky-100 dark:border-sky-900">
        <p className="font-medium inline-flex items-center gap-1.5">
          <HelpCircle className="w-4 h-4" /> Only for menus you haven&apos;t built in the app
        </p>
        <p className="text-xs">
          Menus built on the <Link to="/menus" className="underline">Menus</Link> page show on your website with
          the <strong>Menu (inline)</strong> block, which also links their printable PDF, so they don&apos;t need
          uploading here. Use PDF menus for anything you only have as a file, for example a wine list or a
          designer&apos;s PDF.
        </p>
        {builtHere.length > 0 && (
          <p className="text-xs">
            Built in the app for this location: {builtHere.map(m => m.name).join(', ')}.
          </p>
        )}
      </div>

      <SectionCard title="PDF menus on the website"
        description="Off hides them everywhere: the PDF menus block shows nothing and isn't offered in the page builder, and the menu page is hidden.">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Show PDF menus</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {on
                ? 'Add the PDF menus block to a page to list them. The page templates include it.'
                : 'Switch on to list these PDFs on your website.'}
            </p>
          </div>
          <Toggle value={on} onChange={v => toggle.mutate(v)} label="Show PDF menus" />
        </div>
        {toggle.error && <p className="text-xs text-destructive">{toggle.error.body?.error || toggle.error.message}</p>}
      </SectionCard>

      <SectionCard title="Add menu" description="PDF only, up to 25 MB.">
        <FormRow label="Label" hint="e.g. Lunch, Dinner, Drinks">
          <TextInput value={label} onChange={e => setLabel(e.target.value)}
            placeholder="Lunch Menu" />
        </FormRow>
        {label.trim() ? (
          <FileUpload kind="menus" accept="application/pdf"
            onUploaded={(r) => add.mutate({ label: label.trim(), file_url: r.url, sort_order: menus.length })}
            label="Upload PDF" />
        ) : (
          <p className="text-xs text-muted-foreground">Type a label, then upload the PDF.</p>
        )}
        {add.error && <p className="text-xs text-destructive">{add.error.body?.error || add.error.message}</p>}
      </SectionCard>

      <SectionCard title="Menus on your site">
        {isLoading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : menus.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">
            No menus uploaded yet.
          </p>
        ) : (
          <div className="divide-y">
            {menus.map(m => (
              <div key={m.id} className="flex items-center justify-between py-3 first:pt-0 last:pb-0 gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <BookOpen className="w-4 h-4 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{m.label}</p>
                    <a href={m.file_url} target="_blank" rel="noopener"
                       className="text-xs text-primary hover:underline truncate block">
                      View PDF
                    </a>
                  </div>
                </div>
                {confirmId === m.id ? (
                  <span className="inline-flex gap-2 shrink-0">
                    <button type="button" onClick={() => del.mutate(m.id)} disabled={del.isPending}
                      className="text-sm font-medium rounded-md px-3 min-h-[44px] bg-destructive text-destructive-foreground touch-manipulation">
                      {del.isPending ? 'Removing…' : 'Yes, remove'}
                    </button>
                    <button type="button" onClick={() => setConfirmId(null)}
                      className="text-sm rounded-md px-3 min-h-[44px] border touch-manipulation">Cancel</button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setConfirmId(m.id)} aria-label={`Remove ${m.label}`}
                    className="text-destructive hover:bg-destructive/10 p-3 rounded touch-manipulation shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  )
}

// ── Allergens section ───────────────────────────────────────

const COMMON_ALLERGENS = [
  'gluten', 'dairy', 'egg', 'soy', 'peanut', 'tree nut', 'fish',
  'shellfish', 'sesame', 'mustard', 'celery', 'sulphites', 'lupin', 'molluscs',
]

function AllergenRow({ row, onChange, onRemove }) {
  return (
    <div className="border rounded-lg p-3 bg-background space-y-2">
      <div className="flex items-start gap-2">
        <TextInput placeholder="Dish name" value={row.dish}
          onChange={e => onChange({ ...row, dish: e.target.value })}
          className="flex-1" />
        <button type="button" onClick={onRemove}
          className="text-destructive hover:bg-destructive/10 p-2 rounded shrink-0">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {COMMON_ALLERGENS.map(a => {
          const picked = (row.allergens || []).includes(a)
          return (
            <button key={a} type="button"
              onClick={() => {
                const next = picked
                  ? (row.allergens || []).filter(x => x !== a)
                  : [...(row.allergens || []), a]
                onChange({ ...row, allergens: next })
              }}
              className={cn(
                'text-xs px-2.5 py-1 rounded-full border transition-colors touch-manipulation',
                picked
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-muted-foreground hover:border-primary/50',
              )}>
              {a}
            </button>
          )
        })}
      </div>
      <TextInput placeholder="Notes (optional)" value={row.notes || ''}
        onChange={e => onChange({ ...row, notes: e.target.value })}
        className="text-xs" />
    </div>
  )
}

function AllergensSection({ config }) {
  const api = useApi()
  const qc  = useQueryClient()
  // The venue's own: without venue_id the save is refused and the read is empty.
  const venueId = config.venue_id
  const { data = NOT_LOADED } = useQuery({
    queryKey: ['website-allergens', venueId],
    queryFn:  () => api.get(`/website/allergens?venue_id=${venueId}`),
    enabled:  !!venueId,
  })
  const initial = useMemo(() => ({
    info_type:       data.info_type || 'document',
    document_url:    data.document_url || null,
    structured_data: Array.isArray(data.structured_data) ? data.structured_data : [],
  }), [data])
  const [state, setState] = useState(initial)
  useEffect(() => setState(initial), [initial])
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)

  const save = useMutation({
    mutationFn: () => api.post(`/website/allergens?venue_id=${venueId}`, state),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['website-allergens', venueId] }),
  })

  return (
    <div className="space-y-5">
      <SectionCard title="Show allergens">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Show "Allergen information"</p>
          </div>
          <Toggle value={!!config.show_allergens}
            onChange={v => api.patch('/website/config', { venue_id: config.venue_id, show_allergens: v })
              .then(cfg => qc.setQueryData(['website-config', cfg.venue_id], cfg))}
            label="Show allergens" />
        </div>
      </SectionCard>

      <SectionCard title="Format"
        description="Upload a single PDF, or list dish-by-dish allergens below.">
        <div className="flex gap-2 text-sm">
          {[
            { k: 'document',   label: 'Upload PDF' },
            { k: 'structured', label: 'Dish-by-dish table' },
          ].map(opt => (
            <button key={opt.k} type="button"
              onClick={() => setState(s => ({ ...s, info_type: opt.k }))}
              className={cn(
                'px-4 py-2 rounded-md border touch-manipulation',
                state.info_type === opt.k
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-foreground hover:border-primary/50',
              )}>
              {opt.label}
            </button>
          ))}
        </div>
      </SectionCard>

      {state.info_type === 'document' ? (
        <SectionCard title="Document">
          {state.document_url ? (
            <div className="flex items-center gap-3 border rounded p-3 bg-background">
              <FileText className="w-4 h-4 text-muted-foreground" />
              <a href={state.document_url} target="_blank" rel="noopener"
                 className="text-sm text-primary hover:underline flex-1 truncate">
                View current document
              </a>
              <button type="button"
                onClick={() => setState(s => ({ ...s, document_url: null }))}
                className="text-destructive text-xs hover:underline">
                Remove
              </button>
            </div>
          ) : (
            <FileUpload kind="docs" accept="application/pdf"
              onUploaded={r => setState(s => ({ ...s, document_url: r.url }))}
              label="Upload allergen PDF" />
          )}
        </SectionCard>
      ) : (
        <SectionCard title="Dishes"
          action={
            <button type="button"
              onClick={() => setState(s => ({
                ...s,
                structured_data: [...s.structured_data, { dish: '', allergens: [], notes: '' }],
              }))}
              className="text-xs inline-flex items-center gap-1 bg-primary/10 text-primary rounded-md px-2.5 py-1.5 font-medium">
              <Plus className="w-3 h-3" /> Add dish
            </button>
          }>
          {state.structured_data.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              No dishes yet. Click "Add dish" above.
            </p>
          ) : (
            <div className="space-y-2.5">
              {state.structured_data.map((row, i) => (
                <AllergenRow key={i} row={row}
                  onChange={(updated) => setState(s => ({
                    ...s,
                    structured_data: s.structured_data.map((r, j) => j === i ? updated : r),
                  }))}
                  onRemove={() => setState(s => ({
                    ...s,
                    structured_data: s.structured_data.filter((_, j) => j !== i),
                  }))} />
              ))}
            </div>
          )}
        </SectionCard>
      )}

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => setState(initial)} onSave={() => save.mutate()} />
    </div>
  )
}

// ── Opening hours ───────────────────────────────────────────

const WEEK = [
  { i: 1, name: 'Monday' }, { i: 2, name: 'Tuesday' }, { i: 3, name: 'Wednesday' },
  { i: 4, name: 'Thursday' }, { i: 5, name: 'Friday' },
  { i: 6, name: 'Saturday' }, { i: 0, name: 'Sunday' },
]

function HoursSection({ config, venueId: venueIdProp }) {
  const api = useApi()
  const qc  = useQueryClient()
  const venueId = config?.venue_id || venueIdProp
  const source = config?.opening_hours_source || 'venue'
  const { data = [], isLoading } = useQuery({
    queryKey: ['website-hours', venueId, source],
    queryFn:  () => api.get(`/website/opening-hours?venue_id=${venueId}`),
    enabled:  !!venueId,
  })

  const setSource = useMutation({
    mutationFn: async (next) => {
      if (!config?.id && venueId) {
        await api.post('/website/config', { venue_id: venueId })
      }
      const cfg = await api.patch(`/website/config?venue_id=${venueId}`, { opening_hours_source: next })
      // Switching to Manual with an empty form: seed from the schedule
      // rows currently on screen so the operator edits real hours, not a
      // blank Closed week.
      if (next === 'manual' && data.length) {
        const existing = await api.get(`/website/opening-hours?venue_id=${venueId}`)
        const hasSaved = existing.some(h => !h.is_closed && h.opens_at)
        if (!hasSaved) {
          await api.post(`/website/opening-hours?venue_id=${venueId}`, data.map((h, i) => ({
            day_of_week: Number(h.day_of_week),
            opens_at:  h.is_closed ? null : (h.opens_at  || '').slice(0, 5) || null,
            closes_at: h.is_closed ? null : (h.closes_at || '').slice(0, 5) || null,
            is_closed: !!h.is_closed,
            label:     h.label || null,
            sort_order: h.sort_order ?? i,
          })))
        }
      }
      return cfg
    },
    onSuccess: (cfg) => {
      qc.setQueryData(['website-config', venueId], cfg)
      qc.invalidateQueries({ queryKey: ['website-hours', venueId] })
      qc.invalidateQueries({ queryKey: ['website-configs'] })
    },
  })

  // Group rows by day_of_week so UI is per-day with N sessions each.
  const initial = useMemo(() => {
    const by = {}
    for (const d of WEEK) by[d.i] = []
    for (const h of data) {
      (by[h.day_of_week] ||= []).push({
        opens_at:  (h.opens_at  || '').slice(0, 5),
        closes_at: (h.closes_at || '').slice(0, 5),
        is_closed: !!h.is_closed,
        label:     h.label || '',
        sort_order: h.sort_order ?? 0,
      })
    }
    for (const k of Object.keys(by)) {
      if (by[k].length === 0) by[k] = [{ opens_at: '', closes_at: '', is_closed: true, label: '', sort_order: 0 }]
    }
    return by
  }, [data])

  const [state, setState] = useState(initial)
  useEffect(() => setState(initial), [initial])
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)

  const save = useMutation({
    mutationFn: () => {
      const rows = []
      for (const d of WEEK) {
        for (let si = 0; si < state[d.i].length; si++) {
          const s = state[d.i][si]
          rows.push({
            day_of_week: d.i,
            opens_at:  s.is_closed || !s.opens_at  ? null : s.opens_at,
            closes_at: s.is_closed || !s.closes_at ? null : s.closes_at,
            is_closed: s.is_closed,
            label:     s.label || null,
            sort_order: si,
          })
        }
      }
      return api.post(`/website/opening-hours?venue_id=${venueId}`, rows)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['website-hours', venueId] }),
  })

  function updateSession(dayI, sessionI, next) {
    setState(s => ({
      ...s,
      [dayI]: s[dayI].map((x, j) => j === sessionI ? { ...x, ...next } : x),
    }))
  }
  function addSession(dayI) {
    setState(s => ({
      ...s,
      [dayI]: [...s[dayI], { opens_at: '12:00', closes_at: '22:00', is_closed: false, label: '', sort_order: s[dayI].length }],
    }))
  }
  function removeSession(dayI, sessionI) {
    setState(s => ({
      ...s,
      [dayI]: s[dayI].length > 1 ? s[dayI].filter((_, j) => j !== sessionI) : s[dayI],
    }))
  }

  if (!venueId) {
    return <p className="text-sm text-muted-foreground">Select a venue first.</p>
  }

  if (isLoading) {
    return <div className="flex items-center justify-center py-8 text-muted-foreground">
      <Loader2 className="w-5 h-5 animate-spin" />
    </div>
  }

  return (
    <div className="space-y-5">
      <SectionCard title="Source"
        description="Where the opening hours on your public site come from.">
        <div className="grid grid-cols-2 gap-3">
          <button type="button"
            onClick={() => setSource.mutate('venue')}
            className={cn(
              'border rounded-lg p-3 text-left text-sm hover:border-primary',
              source === 'venue' ? 'border-primary bg-primary/5' : ''
            )}>
            <p className="font-medium">From venue schedule</p>
            <p className="text-xs text-muted-foreground">Pulled automatically from the venue's weekly sittings template. No editing needed; updates when you change the schedule.</p>
          </button>
          <button type="button"
            onClick={() => setSource.mutate('manual')}
            className={cn(
              'border rounded-lg p-3 text-left text-sm hover:border-primary',
              source === 'manual' ? 'border-primary bg-primary/5' : ''
            )}>
            <p className="font-medium">Manual</p>
            <p className="text-xs text-muted-foreground">Edit hours here. Starts from your schedule; changes stay on the website only.</p>
          </button>
        </div>
      </SectionCard>

      {source === 'venue' && (
        <SectionCard title="Live preview"
          description="From the venue's weekly sittings. Switch to Manual above to advertise different hours.">
          <p className="text-xs text-muted-foreground mb-2">
            To change these hours, edit the venue's <strong>Booking hours</strong> page.
          </p>
          <div className="border rounded-md divide-y bg-background">
            {WEEK.map(d => {
              const sessions = (data || []).filter(h => Number(h.day_of_week) === d.i && !h.is_closed)
              return (
                <div key={d.i} className="flex justify-between items-center px-4 py-2 text-sm">
                  <span className="font-medium">{d.name}</span>
                  <span className="text-muted-foreground text-right">
                    {sessions.length
                      ? sessions.map(s => `${(s.opens_at || '').slice(0, 5)} – ${(s.closes_at || '').slice(0, 5)}${s.label ? ` (${s.label})` : ''}`).join(', ')
                      : 'Closed'}
                  </span>
                </div>
              )
            })}
          </div>
        </SectionCard>
      )}

      {source === 'manual' && <>
      <SectionCard title="Opening hours"
        description="Shown on the public site. Add multiple sessions per day (e.g. Lunch + Dinner).">
        <div className="space-y-4">
          {WEEK.map(d => (
            <div key={d.i} className="grid grid-cols-[110px_1fr] gap-3 items-start">
              <div className="pt-2.5 text-sm font-medium">{d.name}</div>
              <div className="space-y-2">
                {state[d.i].map((s, si) => (
                  <div key={si} className="flex items-center gap-2 flex-wrap">
                    <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                      <input type="checkbox"
                        checked={s.is_closed}
                        onChange={e => updateSession(d.i, si, { is_closed: e.target.checked })} />
                      Closed
                    </label>
                    {!s.is_closed && (<>
                      <input type="time" value={s.opens_at}
                        onChange={e => updateSession(d.i, si, { opens_at: e.target.value })}
                        className="border rounded px-2 py-1.5 text-sm min-h-[36px] touch-manipulation" />
                      <span className="text-muted-foreground">–</span>
                      <input type="time" value={s.closes_at}
                        onChange={e => updateSession(d.i, si, { closes_at: e.target.value })}
                        className="border rounded px-2 py-1.5 text-sm min-h-[36px] touch-manipulation" />
                      <TextInput placeholder="Label (Lunch / Dinner)"
                        value={s.label}
                        onChange={e => updateSession(d.i, si, { label: e.target.value })}
                        className="w-40 text-xs min-h-[36px]" />
                    </>)}
                    {state[d.i].length > 1 && (
                      <button type="button" onClick={() => removeSession(d.i, si)}
                        className="text-destructive hover:bg-destructive/10 p-1.5 rounded">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" onClick={() => addSession(d.i)}
                  className="text-xs inline-flex items-center gap-1 text-primary hover:underline">
                  <Plus className="w-3 h-3" /> Add session
                </button>
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => setState(initial)} onSave={() => save.mutate()} />
      </>}
    </div>
  )
}

// ── Online ordering + Delivery (repeatable list sections) ──

function RepeatableLinkSection({ title, description, configKey, showKey, emptyHint, fields, config }) {
  const api = useApi()
  const qc  = useQueryClient()
  const initial = useMemo(() => ({
    show:  !!config[showKey],
    items: Array.isArray(config[configKey]) ? config[configKey] : [],
  }), [config, configKey, showKey])
  const [state, setState] = useState(initial)
  useEffect(() => setState(initial), [initial])
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)

  const save = useMutation({
    mutationFn: () => api.patch('/website/config', {
      venue_id:    config.venue_id,
      [showKey]:   state.show,
      [configKey]: state.items,
    }),
    onSuccess: (cfg) => qc.setQueryData(['website-config', cfg.venue_id], cfg),
  })

  return (
    <div className="space-y-5">
      <SectionCard title={`Show ${title.toLowerCase()}`}>
        <div className="flex items-start gap-4">
          <div className="flex-1"><p className="text-sm font-medium">Show "{title}"</p></div>
          <Toggle value={state.show}
            onChange={v => setState(s => ({ ...s, show: v }))}
            label={`Show ${title}`} />
        </div>
      </SectionCard>

      <SectionCard title={title} description={description}
        action={
          <button type="button"
            onClick={() => setState(s => ({
              ...s, items: [...s.items, Object.fromEntries(fields.map(f => [f.key, f.defaultValue ?? '']))],
            }))}
            className="text-xs inline-flex items-center gap-1 bg-primary/10 text-primary rounded-md px-2.5 py-1.5 font-medium">
            <Plus className="w-3 h-3" /> Add
          </button>
        }>
        {state.items.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">{emptyHint}</p>
        ) : (
          <div className="space-y-2.5">
            {state.items.map((row, i) => (
              <div key={i} className="grid gap-2 items-start border rounded-lg p-3 bg-background"
                style={{ gridTemplateColumns: `${fields.map(f => f.width || '1fr').join(' ')} auto` }}>
                {fields.map(f => (
                  f.type === 'select' ? (
                    <select key={f.key} value={row[f.key] ?? ''}
                      onChange={e => setState(s => ({
                        ...s,
                        items: s.items.map((r, j) => j === i ? { ...r, [f.key]: e.target.value } : r),
                      }))}
                      className="border rounded px-2 py-2 text-sm min-h-[40px] bg-background">
                      {f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  ) : (
                    <TextInput key={f.key}
                      placeholder={f.placeholder}
                      value={row[f.key] ?? ''}
                      onChange={e => setState(s => ({
                        ...s,
                        items: s.items.map((r, j) => j === i ? { ...r, [f.key]: e.target.value } : r),
                      }))} />
                  )
                ))}
                <button type="button"
                  onClick={() => setState(s => ({
                    ...s, items: s.items.filter((_, j) => j !== i),
                  }))}
                  className="text-destructive hover:bg-destructive/10 p-2 rounded self-center">
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => setState(initial)} onSave={() => save.mutate()} />
    </div>
  )
}

function OrderingSection({ config }) {
  return <RepeatableLinkSection
    title="Online ordering links"
    description="Link to external takeaway / pre-order services (e.g. GloriaFood)."
    configKey="online_ordering_links"
    showKey="show_ordering"
    emptyHint="No ordering services added yet."
    config={config}
    fields={[
      { key: 'name', placeholder: 'Service name',  width: '1fr'   },
      { key: 'url',  placeholder: 'https://...',   width: '1.4fr' },
    ]}
  />
}

function DeliverySection({ config }) {
  return <RepeatableLinkSection
    title="Delivery providers"
    description="Show links to your delivery partners."
    configKey="delivery_links"
    showKey="show_delivery"
    emptyHint="No delivery providers added yet."
    config={config}
    fields={[
      { key: 'provider', type: 'select', width: '130px',
        options: [
          { value: 'deliveroo', label: 'Deliveroo' },
          { value: 'justeat',   label: 'Just Eat'  },
          { value: 'ubereats',  label: 'Uber Eats' },
          { value: 'gogetters', label: 'Gogetters' },
          { value: 'foodhub',   label: 'Foodhub'   },
          { value: 'other',     label: 'Other'     },
        ],
        defaultValue: 'deliveroo' },
      { key: 'url',   placeholder: 'https://…',        width: '1fr' },
      { key: 'label', placeholder: 'Label (optional)', width: '140px' },
    ]}
  />
}

// ── Brand & theme — tenant default + per-venue site overrides ──────────────
//
// Single-venue tenants only ever see the tenant default (no selector — see
// `venues.length <= 1` guard below). Multi-venue tenants get a pill row:
// "Default" plus one pill per venue that has added its own override
// (website_config.use_brand_override = true). "+ Add site override" seeds
// a venue's brand/theme fields from the CURRENT tenant default at the
// moment it's added, then that venue's pills edit independently from then
// on — no ongoing blending between tenant and venue (see
// BRAND_OVERRIDE_FIELDS in shared/siteConfig.js).
function BrandSection({ venues, allConfigs }) {
  const api = useApi()
  const qc  = useQueryClient()
  const refreshNames = useRefreshNames()
  const [target, setTarget] = useState(null) // null = tenant default, else venueId
  const [addingVenueId, setAddingVenueId] = useState('')
  const [removing, setRemoving] = useState(false)

  const { data: tenantSite = {} } = useQuery({
    queryKey: ['brand-defaults'],
    queryFn:  () => api.get('/website/brand-defaults'),
  })

  const overrideVenueIds = useMemo(
    () => new Set((allConfigs || []).filter(c => c.use_brand_override).map(c => c.venue_id)),
    [allConfigs]
  )
  const overrideVenues = venues.filter(v => overrideVenueIds.has(v.id))
  const availableVenues = venues.filter(v => !overrideVenueIds.has(v.id))

  const addOverride = useMutation({
    mutationFn: async (venueId) => {
      await api.post('/website/config', { venue_id: venueId })
      // The location's own name is not copied: left empty, its pages use
      // the Brand name through the names rule (shared/businessNames.js).
      return api.patch(`/website/config?venue_id=${venueId}`, {
        use_brand_override: true,
        tagline:          tenantSite.tagline ?? null,
        logo_url:         tenantSite.logo_url ?? null,
        favicon_url:      tenantSite.favicon_url ?? null,
        primary_colour:   tenantSite.primary_colour || '#630812',
        secondary_colour: tenantSite.secondary_colour ?? null,
        font_family:      tenantSite.font_family || 'Inter',
        template_key:     tenantSite.template_key || 'classic',
        og_image_url:     tenantSite.og_image_url ?? null,
        theme:            tenantSite.theme || {},
      })
    },
    onSuccess: (_data, venueId) => {
      qc.invalidateQueries({ queryKey: ['website-configs'] })
      qc.invalidateQueries({ queryKey: ['website-config', venueId] })
      refreshNames()
      setTarget(venueId)
      setAddingVenueId('')
    },
  })

  const removeOverride = useMutation({
    mutationFn: (venueId) => api.patch(`/website/config?venue_id=${venueId}`, { use_brand_override: false }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['website-configs'] })
      refreshNames()
      setTarget(null)
      setRemoving(false)
    },
  })

  const showSelector = venues.length > 1

  return (
    <div className="space-y-5">
      {showSelector && (
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={() => setTarget(null)}
            className={cn('h-9 px-3 rounded-full text-sm font-medium touch-manipulation border',
              target === null ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-accent')}>
            Whole website
          </button>
          {overrideVenues.map(v => (
            <button key={v.id} type="button" onClick={() => setTarget(v.id)}
              className={cn('h-9 px-3 rounded-full text-sm font-medium touch-manipulation border',
                target === v.id ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-accent')}>
              {v.name}
            </button>
          ))}
          {availableVenues.length > 0 && (
            addingVenueId !== '__open__' ? (
              <button type="button" onClick={() => setAddingVenueId('__open__')}
                className="h-9 px-3 rounded-full text-sm font-medium touch-manipulation border border-dashed text-muted-foreground hover:bg-accent inline-flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> Give a location its own look
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <select autoFocus value="" onChange={e => e.target.value && addOverride.mutate(e.target.value)}
                  className="h-9 rounded-full border bg-background px-3 text-sm touch-manipulation">
                  <option value="">Choose a venue…</option>
                  {availableVenues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
                <button type="button" onClick={() => setAddingVenueId('')}
                  className="h-9 w-9 rounded-full border hover:bg-accent inline-flex items-center justify-center touch-manipulation">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )
          )}
        </div>
      )}

      {showSelector && target != null && (
        <div className="flex items-center justify-between bg-muted/40 border rounded-xl px-4 py-2.5">
          <p className="text-xs text-muted-foreground">
            {venues.find(v => v.id === target)?.name}&apos;s location page has its own look, independent of the group&apos;s brand.
          </p>
          {removing ? (
            <span className="flex items-center gap-2 text-xs">
              Stop this location's own look and use the group's brand again?
              <button type="button" onClick={() => removeOverride.mutate(target)}
                className="text-destructive font-medium hover:underline">Yes, remove</button>
              <button type="button" onClick={() => setRemoving(false)} className="text-muted-foreground hover:underline">Cancel</button>
            </span>
          ) : (
            <button type="button" onClick={() => setRemoving(true)}
              className="text-xs text-destructive hover:underline shrink-0 ml-3">Remove override</button>
          )}
        </div>
      )}

      {target == null ? (
        <>
          <div className="bg-background border rounded-xl px-5 py-4 flex flex-wrap items-center gap-3" data-testid="website-brand-moved">
            <Palette className="w-5 h-5 text-primary shrink-0" />
            <p className="text-sm flex-1 min-w-[220px]">
              The name, logo, colours and fonts are your brand: set them on <strong>Brand &amp; theme</strong>.
              The website shows a new name at once, and a new logo, colours or fonts after you publish it.
            </p>
            <Link to="/brand" className="min-h-[44px] px-4 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-1.5 touch-manipulation hover:bg-muted">
              Open Brand &amp; theme
            </Link>
          </div>
          <BrandIdentitySection part="site" />
          <BrandLayoutSection venueId={null} />
        </>
      ) : (
        <>
          <BrandIdentitySection venueId={target} part="all" />
          <BrandThemeSection venueId={target} />
          <BrandLayoutSection venueId={target} />
        </>
      )}
    </div>
  )
}

// ── Brand defaults sections ─────────────────────────────────

// Which identity fields each place edits: the group's brand (Brand & theme
// page), the website's sharing picture (Website > Look & layout) or a
// location's own website look (its own Site name and every field but the
// group's name). The group has no Site name of its own: the website is
// called by the Brand name (migration 338 dropped tenant_site.site_name).
const IDENTITY_PARTS = {
  brand: ['brand_name', 'tagline', 'logo_url', 'favicon_url'],
  site:  ['og_image_url'],
  all:   ['site_name', 'tagline', 'logo_url', 'favicon_url', 'og_image_url'],
}

export function BrandIdentitySection({ venueId = null, part = 'all', title, description, onDirty }) {
  const api = useApi()
  const qc  = useQueryClient()
  const isVenue  = !!venueId
  const fields = IDENTITY_PARTS[part] || IDENTITY_PARTS.all
  // A location has no Brand name of its own, the group no Site name.
  const has = k => fields.includes(k) && !(isVenue && k === 'brand_name') && !(!isVenue && k === 'site_name')
  const queryKey = isVenue ? ['website-config', venueId] : ['brand-defaults']
  const { data: brand = NOT_LOADED } = useQuery({
    queryKey,
    queryFn: () => isVenue ? api.get(`/website/config?venue_id=${venueId}`) : api.get('/website/brand-defaults'),
  })
  const hasBrand = !!brand?.id
  // The names as the site has them (the one rule), for the "Using" lines
  // under the name boxes, worked out again as the boxes are typed in.
  const { data: names = null } = useWebsiteNames(venueId)
  const refreshNames = useRefreshNames()
  const initial = useMemo(() => Object.fromEntries(fields.map(k => [k, brand[k] ?? ''])), [brand, fields])
  const [state, setState] = useState(initial)
  useEffect(() => setState(initial), [initial])
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)
  useEffect(() => { onDirty?.(dirty) }, [dirty]) // eslint-disable-line react-hooks/exhaustive-deps
  const [saveError, setSaveError]   = useState(null)
  const [savedFlash, setSavedFlash] = useState(false)

  const save = useMutation({
    mutationFn: () => {
      // Only this card's fields; empty = not set.
      const body = {}
      for (const k of fields) if (has(k)) body[k] = state[k] === '' ? null : state[k]
      if (isVenue) return api.patch(`/website/config?venue_id=${venueId}`, body)
      return hasBrand ? api.patch('/website/brand-defaults', body)
                      : api.post('/website/brand-defaults', body)
    },
    onMutate: () => { setSaveError(null); setSavedFlash(false) },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey })
      qc.invalidateQueries({ queryKey: isVenue ? ['website-configs'] : ['tenant-site'] })
      if (has('brand_name') || has('site_name')) refreshNames()
      setSavedFlash(true)
      setTimeout(() => setSavedFlash(false), 2000)
    },
    onError: (e) => {
      // Surface the API error so silent failures stop being invisible.
      const msg = e?.body?.error || e?.message || 'Save failed'
      setSaveError(msg)
      // eslint-disable-next-line no-console
      console.error('Brand identity save failed:', e)
    },
  })

  const field = k => v => setState(s => ({ ...s, [k]: v }))
  // The names as they would be with what is typed (shared/businessNames.js).
  const typedBrand = names && businessNames({ account_name: names.account, brand_name: state.brand_name }).brand
  const brandUsing = has('brand_name') && typedBrand ? usingLine(typedBrand, 'brand') : null
  const savedBrandName = names?.brand?.source === 'brand' ? names.brand.name : null
  const typedSite = names && isVenue && businessNames({
    account_name: names.account, brand_name: savedBrandName,
    location: { site_name: state.site_name, use_brand_override: true },
  }).website
  return (
    <div className="space-y-5">
      <SectionCard title={title || (part === 'site' ? 'Sharing picture' : 'Brand identity')}
        description={description || (isVenue
          ? "This location's own website identity, independent of the group's brand."
          : part === 'site'
            ? 'The picture shown when a page is shared.'
            : 'Your brand everywhere: the website, gift vouchers, loyalty, emails and printed menus.')}>
        {has('brand_name') && (
          <FormRow label="Brand name" hint="Your group's name: on the website, gift vouchers, loyalty, emails, printed menus and reports.">
            <TextInput value={state.brand_name} data-testid="brand-name" onChange={e => field('brand_name')(e.target.value)}
              placeholder={names?.account || ''} />
            {brandUsing && (
              <p className="text-xs text-muted-foreground mt-1" data-testid="brand-name-using">
                {brandUsing}. Macaroonie sets the account name; type a Brand name to use another.
              </p>
            )}
          </FormRow>
        )}
        {has('site_name') && (
          <FormRow label="Site name" hint="This location's name on its own pages: the header, footer, browser tab and search results.">
            <TextInput value={state.site_name} onChange={e => field('site_name')(e.target.value)}
              placeholder={names?.brand?.name || ''} data-testid="location-site-name" />
            {typedSite && usingLine(typedSite, 'location') && (
              <p className="text-xs text-muted-foreground mt-1" data-testid="location-site-name-using">{usingLine(typedSite, 'location')}</p>
            )}
          </FormRow>
        )}
        {has('tagline') && (
          <FormRow label="Tagline" hint="A short line under the brand name, e.g. in the website header.">
            <TextInput value={state.tagline} data-testid="brand-tagline" onChange={e => field('tagline')(e.target.value)} />
          </FormRow>
        )}
        {has('logo_url') && <FormRow label="Logo"><ImageField url={state.logo_url} onChange={v => field('logo_url')(v || '')} /></FormRow>}
        {has('favicon_url') && (
          <FormRow label="Favicon"><ImageField url={state.favicon_url} accept="image/*,.ico"
            hint="The small picture in the browser tab. An .ico, PNG or SVG file, square, at least 48 x 48 pixels."
            onChange={v => field('favicon_url')(v || '')} /></FormRow>
        )}
        {has('og_image_url') && (
          <FormRow label="Social preview image" hint="Shown when a page is shared on social media or in a message.">
            <ImageField url={state.og_image_url} onChange={v => field('og_image_url')(v || '')} />
          </FormRow>
        )}
      </SectionCard>
      {saveError && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded-md px-4 py-3">
          <strong>Save failed:</strong> {saveError}
        </div>
      )}
      {savedFlash && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm rounded-md px-4 py-2">
          ✓ Saved
        </div>
      )}
      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => setState(initial)} onSave={() => save.mutate()} />
    </div>
  )
}

export function BrandThemeSection({ venueId = null, onSaved, onDirty }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { canManage } = usePermission('website')
  const isVenue  = !!venueId
  const queryKey = isVenue ? ['website-config', venueId] : ['brand-defaults']
  const { data: brand = NOT_LOADED } = useQuery({
    queryKey,
    queryFn: () => isVenue ? api.get(`/website/config?venue_id=${venueId}`) : api.get('/website/brand-defaults'),
  })
  const hasBrand = !!brand?.id
  // The preview shows the website name (the one rule): this location's own
  // while it uses its own look, else the Brand name.
  const { data: names = null } = useWebsiteNames(venueId)
  const [theme, setTheme] = useState(() => mergeTheme(brand.theme))
  const baseline = useMemo(() => mergeTheme(brand.theme), [brand.theme])
  useEffect(() => setTheme(mergeTheme(brand.theme)), [brand.theme])
  const dirty = JSON.stringify(theme) !== JSON.stringify(baseline)
  useEffect(() => { onDirty?.(dirty) }, [dirty]) // eslint-disable-line react-hooks/exhaustive-deps
  const [saveError, setSaveError]   = useState(null)
  const [savedFlash, setSavedFlash] = useState(false)

  const save = useMutation({
    mutationFn: () => {
      // The older single colour and font fields follow the theme (emails,
      // the guest booking page and printed menus still read them).
      const body = { theme, primary_colour: theme.colors.primary, font_family: theme.typography.body_font }
      if (isVenue) return api.patch(`/website/config?venue_id=${venueId}`, body)
      return hasBrand ? api.patch('/website/brand-defaults', body)
                      : api.post('/website/brand-defaults', body)
    },
    onMutate: () => { setSaveError(null); setSavedFlash(false) },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey })
      qc.invalidateQueries({ queryKey: isVenue ? ['website-configs'] : ['tenant-site'] })
      if (!isVenue) qc.invalidateQueries({ queryKey: ['me'] })
      setSavedFlash(true)
      setTimeout(() => setSavedFlash(false), 2000)
      onSaved?.()
    },
    onError: (e) => {
      const msg = e?.body?.error || e?.message || 'Save failed'
      setSaveError(msg)
      // eslint-disable-next-line no-console
      console.error('Brand theme save failed:', e)
    },
  })

  function setPath(section, key, value) {
    setTheme(t => ({ ...t, [section]: { ...t[section], [key]: value } }))
  }
  // A preset sets colours and fonts only (the background picture stays).
  function applyPreset(p) {
    setTheme(t => mergeTheme({
      ...t,
      colors:     { ...t.colors, ...p.theme.colors },
      typography: { ...t.typography, ...p.theme.typography },
    }))
  }

  return (
    <div className="space-y-5">
      <SectionCard title="Theme ideas"
        description="Make a theme from your logo or a photo and a few words, or start from a ready-made one. It fills in the colours and fonts below; nothing changes until you save.">
        {canManage && (
          <ThemeMakerButton target="website" current={theme}
            onApply={kit => setTheme(t => mergeTheme(websiteThemeFromKit(kit, t)))} />
        )}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3" data-testid="theme-presets">
          {THEME_PRESETS.map(p => (
            <button key={p.key} type="button" onClick={() => applyPreset(p)}
              className="border rounded-lg p-3 text-left hover:border-primary min-h-[48px] touch-manipulation">
              <div className="flex gap-1 mb-2">
                <div className="w-6 h-6 rounded" style={{ background: p.theme.colors.primary }} />
                <div className="w-6 h-6 rounded" style={{ background: p.theme.colors.accent }} />
                <div className="w-6 h-6 rounded border" style={{ background: p.theme.colors.background }} />
                <div className="w-6 h-6 rounded" style={{ background: p.theme.colors.text }} />
              </div>
              <p className="text-sm font-medium">{p.label}</p>
              <p className="text-xs text-muted-foreground">{p.description}</p>
            </button>
          ))}
        </div>
      </SectionCard>
      <ThemePreview theme={theme} siteName={names?.website?.name || 'Your restaurant'} />
      <SectionCard title="Colours"
        description={isVenue
          ? "This location's own website colours, independent of the group's brand."
          : 'Your brand colours: the website uses them, and every designer (kiosks, menu screens, printed menus) offers them.'}>
        <ColourField label="Primary" value={theme.colors.primary} onChange={v => setPath('colors', 'primary', v)} />
        <ColourField label="Accent" value={theme.colors.accent} onChange={v => setPath('colors', 'accent', v)} />
        <ColourField label="Background" value={theme.colors.background} onChange={v => setPath('colors', 'background', v)} />
        <div>
          <label className="text-sm font-medium block mb-1">Background image</label>
          <p className="text-xs text-muted-foreground mb-2">Optional. Sits behind the background colour on every page — covers the viewport and stays fixed while scrolling.</p>
          <ImageField url={theme.colors.background_image} onChange={v => setPath('colors', 'background_image', v)} />
        </div>
        <ColourField label="Surface" value={theme.colors.surface} onChange={v => setPath('colors', 'surface', v)} />
        <ColourField label="Text" value={theme.colors.text} onChange={v => setPath('colors', 'text', v)} />
        <ColourField label="Muted" value={theme.colors.muted} onChange={v => setPath('colors', 'muted', v)} />
        <ColourField label="Border" value={theme.colors.border} onChange={v => setPath('colors', 'border', v)} />
      </SectionCard>
      <SectionCard title="Fonts">
        <FormRow label="Heading font">
          <FontPicker fonts={FONT_OPTIONS}
            value={theme.typography.heading_font}
            onChange={f => setPath('typography', 'heading_font', f)} />
        </FormRow>
        <FormRow label="Body font">
          <FontPicker fonts={FONT_OPTIONS}
            value={theme.typography.body_font}
            onChange={f => setPath('typography', 'body_font', f)} />
        </FormRow>
        <FormRow label="Accent font"
          hint="The handwritten touches: the hero's accent words, a dish list's column headings, the story stamp, and any block whose font you set to Accent.">
          <FontPicker fonts={FONT_OPTIONS}
            value={themeFonts(theme.typography).accent}
            onChange={f => setPath('typography', 'script_font', f)} />
        </FormRow>
        <SliderField label="Base font size" unit="px" min={12} max={22} value={theme.typography.base_size_px} onChange={v => setPath('typography', 'base_size_px', v)} />
        <SliderField label="Heading scale" unit="x" min={1.0} max={1.8} step={0.05} value={theme.typography.heading_scale} onChange={v => setPath('typography', 'heading_scale', v)} />
      </SectionCard>
      {saveError && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded-md px-4 py-3">
          <strong>Save failed:</strong> {saveError}
        </div>
      )}
      {savedFlash && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm rounded-md px-4 py-2">
          ✓ Saved
        </div>
      )}
      <div className="flex items-center justify-between pt-2 border-t">
        <button type="button" onClick={() => setTheme(structuredClone(DEFAULT_THEME))}
          className="text-xs text-muted-foreground hover:text-foreground px-3 py-1.5">Reset to defaults</button>
        <button type="button" onClick={() => save.mutate()} disabled={!dirty || save.isPending} data-testid="brand-theme-save"
          className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-4 py-2 min-h-[40px] inline-flex items-center gap-2 disabled:opacity-50">
          {save.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {isVenue ? 'Save colours and fonts' : 'Save brand colours and fonts'}
        </button>
      </div>
      {/* The group's own font files (brand fonts): uploaded and removed on
          their own, so the card sits below the theme's Save, not above it. */}
      {!isVenue && <BrandFontsCard />}
    </div>
  )
}

function BrandAnalyticsSection() {
  const api = useApi()
  const qc  = useQueryClient()
  const { data: brand = NOT_LOADED } = useQuery({
    queryKey: ['brand-defaults'],
    queryFn:  () => api.get('/website/brand-defaults'),
  })
  const hasBrand = !!brand?.id
  const initial = useMemo(() => ({
    ga4_measurement_id: brand.ga4_measurement_id ?? '',
    fb_pixel_id:        brand.fb_pixel_id ?? '',
    social_links:       brand.social_links ?? {},
  }), [brand])
  const [state, setState] = useState(initial)
  useEffect(() => setState(initial), [initial])
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)
  const save = useMutation({
    mutationFn: () => {
      const body = { ...state }
      if (!body.ga4_measurement_id) body.ga4_measurement_id = null
      if (!body.fb_pixel_id)        body.fb_pixel_id = null
      return hasBrand ? api.patch('/website/brand-defaults', body)
                      : api.post('/website/brand-defaults', body)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['brand-defaults'] }),
  })
  return (
    <div className="space-y-5">
      <SectionCard title="Brand-wide analytics"
        description="Runs on every page of your live site and custom domain once published. Never on staging, so your own checks there aren't counted as visits.">
        <FormRow label="GA4 measurement ID"><TextInput value={state.ga4_measurement_id} onChange={e => setState(s => ({ ...s, ga4_measurement_id: e.target.value }))} placeholder="G-XXXXXXXXXX" /></FormRow>
        <FormRow label="Meta Pixel ID"><TextInput value={state.fb_pixel_id} onChange={e => setState(s => ({ ...s, fb_pixel_id: e.target.value }))} placeholder="1234567890" /></FormRow>
      </SectionCard>
      <SectionCard title="Brand social links"
        description="Default socials. Venues override with their own if set.">
        {SOCIAL_PLATFORMS.map(p => (
          <FormRow key={p.key} label={p.label}>
            <TextInput type="url" placeholder={p.placeholder}
              value={(state.social_links || {})[p.key] || ''}
              onChange={e => setState(s => ({
                ...s,
                social_links: { ...s.social_links, [p.key]: e.target.value },
              }))} />
          </FormRow>
        ))}
      </SectionCard>
      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => setState(initial)} onSave={() => save.mutate()} />
    </div>
  )
}

function BrandBannerSection() {
  const api = useApi()
  const qc  = useQueryClient()
  const { data: brand = NOT_LOADED } = useQuery({
    queryKey: ['brand-defaults'],
    queryFn:  () => api.get('/website/brand-defaults'),
  })
  const hasBrand = !!brand?.id
  const initial = useMemo(() => ({
    banner_enabled:   !!brand.banner_enabled,
    banner_text:      brand.banner_text ?? '',
    banner_link_url:  brand.banner_link_url ?? '',
    banner_link_text: brand.banner_link_text ?? '',
    banner_severity:  brand.banner_severity ?? 'info',
  }), [brand])
  const [state, setState] = useState(initial)
  useEffect(() => setState(initial), [initial])
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)
  const save = useMutation({
    mutationFn: () => {
      const body = { ...state }
      if (!body.banner_text) body.banner_text = null
      if (!body.banner_link_url) body.banner_link_url = null
      if (!body.banner_link_text) body.banner_link_text = null
      return hasBrand ? api.patch('/website/brand-defaults', body)
                      : api.post('/website/brand-defaults', body)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['brand-defaults'] }),
  })
  const SEV_COLOURS = { info: 'bg-blue-100 text-blue-800', warn: 'bg-amber-100 text-amber-800', alert: 'bg-red-100 text-red-800' }
  return (
    <div className="space-y-5" data-testid="emergency-banner-section">
      <SectionCard title="Emergency banner"
        description="A strip at the top of every page of your website, live and staging, as soon as you save. Publishing doesn't change it.">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Banner enabled</p>
            <p className="text-xs text-muted-foreground">When on, every page of your website shows it at the very top, every location&apos;s too.</p>
          </div>
          <Toggle value={state.banner_enabled}
            onChange={v => setState(s => ({ ...s, banner_enabled: v }))}
            label="Banner" />
        </div>
        {state.banner_enabled && (<>
          <FormRow label="Message"><TextInput value={state.banner_text} onChange={e => setState(s => ({ ...s, banner_text: e.target.value }))} placeholder="e.g. All locations closed Dec 25" /></FormRow>
          <FormRow label="Severity">
            <div className="flex flex-wrap gap-2">
              {BANNER_SEVERITIES.map(s => (
                <button key={s} type="button" aria-pressed={state.banner_severity === s} data-testid={'banner-severity-' + s}
                  onClick={() => setState(st => ({ ...st, banner_severity: s }))}
                  className={cn('min-h-[48px] min-w-[72px] px-4 rounded-md text-sm font-medium capitalize touch-manipulation',
                    state.banner_severity === s ? SEV_COLOURS[s] : 'bg-muted text-muted-foreground')}>
                  {s}
                </button>
              ))}
            </div>
          </FormRow>
          <FormRow label="Link URL (optional)"><TextInput value={state.banner_link_url} onChange={e => setState(s => ({ ...s, banner_link_url: e.target.value }))} placeholder="https://..." /></FormRow>
          <FormRow label="Link text"><TextInput value={state.banner_link_text} onChange={e => setState(s => ({ ...s, banner_link_text: e.target.value }))} placeholder="Learn more" /></FormRow>
        </>)}
      </SectionCard>
      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => setState(initial)} onSave={() => save.mutate()} />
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
