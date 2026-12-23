// The brand: its identity (name, logo, pictures) and theme (colours, fonts),
// for the group and for a location with a look of its own. Brand & theme
// (/brand), the Website page and New venue draw these.

import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Palette, X, Plus, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn } from '@/lib/utils'
import { FontPicker } from '@/components/website-builder/FontPicker'
import { BrandLayoutSection } from '@/components/website-builder/BrandLayoutSection'
import { FONT_OPTIONS, googleFontsUrl, themeFonts, fontStack, ACCENT_FONT_DEFAULT } from '@shared/fonts.js'
import { websiteThemeFromKit } from '@shared/themeKit.js'
import { businessNames, usingLine } from '@shared/businessNames.js'
import { useWebsiteNames, useRefreshNames } from '@/components/website-builder/siteNames'
import { ThemeMakerButton, useFontLink } from '@/components/themes/ThemeMaker'
import { BrandFontsCard } from '@/components/website-builder/BrandFonts'
import { SectionCard, FormRow, TextInput, SaveBar, ImageField } from '@/components/website-builder/pages/formParts'

// What a section reads while its query is still loading: one object for
// every render. A fresh {} as the default made the sections that copy the
// record into state (useMemo on it, then setState in an effect) render again
// on every render until the answer came: React's "Maximum update depth
// exceeded" (found by the S3 part 1 browser check on Emergency banner).
export const NOT_LOADED = {}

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
export function BrandSection({ venues, allConfigs }) {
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

export function BrandIdentitySection({ venueId = null, part = 'all', title, description }) {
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

export function BrandThemeSection({ venueId = null, onSaved }) {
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
