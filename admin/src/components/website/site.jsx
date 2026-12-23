// The parts of the website that are the whole group's: the locations list, how
// search engines show it, legal pages and cookies, analytics and the emergency
// banner.

import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { pagePath, isLegalPage, LEGAL_SLUGS } from '@shared/sitePages.js'
import { usingLine } from '@shared/businessNames.js'
import { useWebsiteNames } from '@/components/website-builder/siteNames'
import { SITE_LANGUAGES, DEFAULT_SITE_LANGUAGE, BANNER_SEVERITIES } from '@shared/siteConfig.js'
import { SectionCard, FormRow, TextInput, TextArea, Toggle, SaveBar, ImageField } from '@/components/website-builder/pages/formParts'
import { NOT_LOADED } from './brand'
import { SOCIAL_PLATFORMS } from './venueInfo'

// ── Tenant-level: locations index settings ───────────────────

export function TenantLocationsSection({ tenantSite }) {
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

export function TenantSeoSection({ tenantSite }) {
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

export function TenantLegalSection({ tenantSite }) {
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
            {legalUsing && <p className="text-muted-foreground">{legalUsing}. Add your company's own name in <Link to="/settings" className="underline">Settings, Your business</Link>.</p>}
            <p className="text-muted-foreground">
              The pages say {'{legal_name}'} and {'{brand}'} where the names go, filled in each time they are shown, so a name change shows without making them again.
            </p>
            {!names.details?.privacy_email && (
              <p className="text-amber-700" data-testid="legal-no-email">
                Your Privacy page has no address to write to. Add a privacy contact email in <Link to="/settings" className="underline">Settings, Your business</Link>, then make fresh copies.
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

export function BrandAnalyticsSection() {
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

export function BrandBannerSection() {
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
