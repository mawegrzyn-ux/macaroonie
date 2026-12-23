// The brand: its identity (name, logo, pictures) and theme (colours, fonts),
// for the group and for a venue with a look of its own. Brand & theme
// (/brand), the Website page and New venue draw these.
//
//   BrandIdentitySection   venueId, part, title, description, onDirty
//   BrandThemeSection      venueId, onSaved, onDirty; fonts={false} leaves the group's own fonts out
//   both                   beside: the other one's values, for a page that shows the brand beside the
//                          form (/brand); onDraft tells that page this one's values as they change
//
// A form holds only what was changed (useEdits.js), so a fresh copy arriving,
// or the other part's save, never takes back words being typed.

import { useState, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Palette, Plus, RotateCcw, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { Ask, Btn, ErrorNote, Field, Modal, PageLink, Pick, SaveRow, Section, Segmented, inputCls } from '@/components/kit'
import { ColourPicker } from '@/components/ColourPicker'
import { FontPicker } from '@/components/website-builder/FontPicker'
import { BrandLayoutSection } from '@/components/website-builder/BrandLayoutSection'
import { FONT_OPTIONS, themeFonts, ACCENT_FONT_DEFAULT } from '@shared/fonts.js'
import { websiteThemeFromKit } from '@shared/themeKit.js'
import { businessNames, usingLine } from '@shared/businessNames.js'
import { useWebsiteNames, useRefreshNames } from '@/components/website-builder/siteNames'
import { ThemeMakerButton } from '@/components/themes/ThemeMaker'
import { BrandFontsCard } from '@/components/website-builder/BrandFonts'
import { ImageField } from '@/components/website-builder/pages/formParts'
import { BRAND_COLOURS, colourProblems } from './brandWords'
import { BrandPreview } from './BrandPreview'
import { useEdits } from './useEdits'

// What a section reads while its query is still loading: one object for
// every render. A fresh {} as the default made the sections that copy the
// record into state (useMemo on it, then setState in an effect) render again
// on every render until the answer came: React's "Maximum update depth
// exceeded" (found by the S3 part 1 browser check on Emergency banner).
export const NOT_LOADED = {}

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
// Each one is colours and two fonts, filled into the form when it is tapped.

const THEME_PRESETS = [
  {
    key: 'classic-burgundy',
    label: 'Classic burgundy',
    description: 'Warm and traditional.',
    theme: {
      colors:     { primary: '#630812', accent: '#f4a7b9', background: '#ffffff', surface: '#f9f6f1', text: '#1a1a1a', muted: '#666666', border: '#e5e7eb' },
      typography: { heading_font: 'Playfair Display', body_font: 'Inter' },
    },
  },
  {
    key: 'modern-mono',
    label: 'Modern mono',
    description: 'Black on white, with big headings.',
    theme: {
      colors:     { primary: '#0a0a0a', accent: '#2563eb', background: '#ffffff', surface: '#f5f5f5', text: '#0a0a0a', muted: '#525252', border: '#e5e5e5' },
      typography: { heading_font: 'DM Serif Display', body_font: 'Inter' },
    },
  },
  {
    key: 'warm-terracotta',
    label: 'Warm terracotta',
    description: 'Sunny and relaxed.',
    theme: {
      colors:     { primary: '#b85c38', accent: '#e8a87c', background: '#fefaf6', surface: '#f5e6d3', text: '#2d1810', muted: '#7a5a4a', border: '#e8d5b7' },
      typography: { heading_font: 'Cormorant Garamond', body_font: 'Karla' },
    },
  },
  {
    key: 'fresh-greens',
    label: 'Fresh greens',
    description: 'Light and fresh, like a market.',
    theme: {
      colors:     { primary: '#2d5a3d', accent: '#88b366', background: '#ffffff', surface: '#f4f9f4', text: '#1a2e22', muted: '#5e7568', border: '#dde8de' },
      typography: { heading_font: 'Lora', body_font: 'Open Sans' },
    },
  },
  {
    key: 'midnight-bistro',
    label: 'Midnight bistro',
    description: 'Dark and moody, for evenings.',
    theme: {
      colors:     { primary: '#d4af37', accent: '#e8c258', background: '#1a1a1a', surface: '#2a2a2a', text: '#f5f5f5', muted: '#a0a0a0', border: '#3a3a3a' },
      typography: { heading_font: 'Playfair Display', body_font: 'Manrope' },
    },
  },
  {
    key: 'coastal-blue',
    label: 'Coastal blue',
    description: 'Crisp and airy, by the sea.',
    theme: {
      colors:     { primary: '#1e6091', accent: '#7fc1de', background: '#fbfdff', surface: '#eef6fb', text: '#0d2940', muted: '#5a7a92', border: '#d4e3ed' },
      typography: { heading_font: 'Libre Baskerville', body_font: 'Work Sans' },
    },
  },
]

// A theme as one flat list ('colors.primary': '#630812'), for useEdits(), and back.
const flat = theme => Object.fromEntries(Object.entries(theme).flatMap(([part, o]) => Object.entries(o).map(([k, v]) => [part + '.' + k, v])))
function nested(values) {
  const out = {}
  for (const [path, v] of Object.entries(values)) {
    const at = path.indexOf('.'), part = path.slice(0, at)
    out[part] = { ...out[part], [path.slice(at + 1)]: v }
  }
  return out
}
// The standard look: what this form sets, never the layout (Website, Look and
// layout) or how the logo shows, which are the same record.
const STANDARD = {
  ...flat({ colors: DEFAULT_THEME.colors, typography: DEFAULT_THEME.typography, radii: DEFAULT_THEME.radii, buttons: DEFAULT_THEME.buttons }),
  'colors.background_image': null,
}

const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />

// ── One venue's look, or the whole website's ───────────────────
//
// A group with one venue only has the group's brand. With more, a venue can
// have a look of its own (website_config.use_brand_override): it starts as a
// copy of the group's brand and is its own from then on, with nothing blended
// between the two (BRAND_OVERRIDE_FIELDS in shared/siteConfig.js).
export function BrandSection({ venues, allConfigs }) {
  const api = useApi()
  const qc  = useQueryClient()
  const leave = useLeaveQuestion()
  const refreshNames = useRefreshNames()
  const { canManage } = usePermission('website')
  const [target, setTarget] = useState(null) // null: the group's brand, else a venue
  const [adding, setAdding] = useState(null) // the venue picked in the window ('' none yet), or null
  const [stopping, setStopping] = useState(false)

  const { data: tenantSite } = useQuery({
    queryKey: ['brand-defaults'],
    queryFn:  () => api.get('/website/brand-defaults'),
  })

  const own = useMemo(() => new Set((allConfigs || []).filter(c => c.use_brand_override).map(c => c.venue_id)), [allConfigs])
  const withOwn = venues.filter(v => own.has(v.id))
  const without = venues.filter(v => !own.has(v.id))
  const venue = venues.find(v => v.id === target)

  const addOwn = useMutation({
    mutationFn: async (venueId) => {
      await api.post('/website/config', { venue_id: venueId })
      // The venue's own name is not copied: left empty, its pages use the
      // Brand name through the names rule (shared/businessNames.js).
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
      setAdding(null)
    },
  })

  const stopOwn = useMutation({
    mutationFn: (venueId) => api.patch(`/website/config?venue_id=${venueId}`, { use_brand_override: false }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['website-configs'] })
      refreshNames()
      setTarget(null)
      setStopping(false)
    },
  })

  const show = v => leave(() => { stopOwn.reset(); setStopping(false); setTarget(v || null) })

  return (
    <div className="space-y-4">
      {venues.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {withOwn.length > 0 && (
            <Segmented label="Whose look" value={target || ''} onChange={show}
              options={[{ value: '', label: 'The whole website' }, ...withOwn.map(v => ({ value: v.id, label: v.name }))]} />
          )}
          {canManage && without.length > 0 && (
            <Btn onClick={() => leave(() => { addOwn.reset(); setAdding('') })}><Plus className="w-4 h-4" /> Give a venue its own look</Btn>
          )}
        </div>
      )}

      {adding != null && (
        <Modal title="A look of its own" onClose={() => setAdding(null)} dirty={false}
          footer={<>
            <Btn kind="main" busy={addOwn.isPending} disabled={!adding || !tenantSite} onClick={() => addOwn.mutate(adding)}>Give it its own look</Btn>
            <Btn onClick={() => setAdding(null)}>Cancel</Btn>
          </>}>
          <p className="text-sm">It starts as a copy of the group&apos;s brand. What you change after that shows on this venue&apos;s page only.</p>
          <Field label="Venue">
            <Pick className="w-full" value={adding} onChange={setAdding}>
              <option value="">Choose a venue</option>
              {without.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </Pick>
          </Field>
          <ErrorNote error={addOwn.error} />
        </Modal>
      )}

      {target && venue && (stopping ? (
        <Ask title={'Stop ' + venue.name + '\'s own look?'} yes="Yes, use the group's brand" busy={stopOwn.isPending} error={stopOwn.error}
          text="Its page goes back to the group's brand: the name at once, the rest when you publish. What was set here isn't kept for next time."
          onYes={() => stopOwn.mutate(target)} onNo={() => setStopping(false)} />
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-background px-4 py-3">
          <p className="text-sm flex-1 min-w-[14rem]">{venue.name}&apos;s page has a look of its own. A change to the group&apos;s brand doesn&apos;t reach it.</p>
          {canManage && <Btn onClick={() => { stopOwn.reset(); setStopping(true) }}>Stop its own look</Btn>}
        </div>
      ))}

      {!target ? (
        <>
          <PageLink to="/brand" icon={Palette} title="The name, logo, colours and fonts are on Brand & theme" label="Open Brand & theme" testId="website-brand-moved">
            The website shows a new name at once, and a new logo, colours or fonts when you publish it.
          </PageLink>
          <BrandIdentitySection part="site" />
          <BrandLayoutSection venueId={null} />
        </>
      ) : (
        <>
          <BrandIdentitySection key={'name:' + target} venueId={target} part="all" />
          <BrandThemeSection key={'look:' + target} venueId={target} />
          <BrandLayoutSection key={'layout:' + target} venueId={target} />
        </>
      )}
    </div>
  )
}

// ── The saved brand, and saving some of it ─────────────────────

// Which identity fields each place edits: the group's brand (Brand & theme
// page), the website's sharing picture (Website, Look and layout) or a
// venue's own look (its own name and every field but the group's name). The
// group has no website name of its own: the website is called by the Brand
// name (migration 338 dropped tenant_site.site_name).
const IDENTITY_PARTS = {
  brand: ['brand_name', 'tagline', 'logo_url', 'favicon_url'],
  site:  ['og_image_url'],
  all:   ['site_name', 'tagline', 'logo_url', 'favicon_url', 'og_image_url'],
}

function useBrandRow(venueId, enabled = true) {
  const api = useApi()
  const qc = useQueryClient()
  const queryKey = venueId ? ['website-config', venueId] : ['brand-defaults']
  const { data, error } = useQuery({
    queryKey,
    queryFn: () => venueId ? api.get(`/website/config?venue_id=${venueId}`) : api.get('/website/brand-defaults'),
    enabled,
  })
  const row = data || NOT_LOADED
  return {
    row, ready: !!data, error: data ? null : error,
    send: body => venueId ? api.patch(`/website/config?venue_id=${venueId}`, body)
      : row.id ? api.patch('/website/brand-defaults', body) : api.post('/website/brand-defaults', body),
    // The saved copy at once, so the boxes never show the old words in between; then the server's.
    wrote: body => {
      qc.setQueryData(queryKey, old => (old ? { ...old, ...body } : old))
      qc.invalidateQueries({ queryKey })
      qc.invalidateQueries({ queryKey: venueId ? ['website-configs'] : ['tenant-site'] })
      qc.invalidateQueries({ queryKey: ['publish-status'] })
    },
    // A copy asked for before the save must not land after it.
    before: () => qc.cancelQueries({ queryKey }),
  }
}

// The form, and beside it the Save with the brand as it would look under it:
// both stay on screen while the form scrolls. Without `side` the form is alone.
function Beside({ side, children }) {
  if (!side) return <div className="space-y-4">{children}</div>
  return (
    <div className="grid gap-4 items-start min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(300px,380px)] min-[1000px]:gap-6">
      <div className="space-y-4 min-w-0">{children}</div>
      <div className="space-y-4 min-w-0 min-[1000px]:sticky min-[1000px]:top-0">{side}</div>
    </div>
  )
}

function SaveBrand({ form, save, label, testid }) {
  return (
    <SaveRow dirty={form.dirty} mutation={save} onSave={() => save.mutate(form.values)} label={label} testid={testid}>
      {form.dirty && !save.isPending && <Btn kind="quiet" onClick={() => { save.reset(); form.undo() }}><Undo2 className="w-4 h-4" /> Undo changes</Btn>}
    </SaveRow>
  )
}

export function BrandIdentitySection({ venueId = null, part = 'all', title, description, onDirty, onDraft, beside }) {
  const { canManage } = usePermission('website')
  const isVenue  = !!venueId
  const { row, ready, error, send, wrote, before } = useBrandRow(venueId)
  // A venue has no Brand name of its own, the group no website name.
  const fields = useMemo(() => (IDENTITY_PARTS[part] || IDENTITY_PARTS.all)
    .filter(k => !(isVenue && k === 'brand_name') && !(!isVenue && k === 'site_name')), [part, isVenue])
  const has = k => fields.includes(k)
  // The names as the site has them (the one rule), for the "Using" lines
  // under the name boxes, worked out again as the boxes are typed in.
  const { data: names = null } = useWebsiteNames(venueId)
  const refreshNames = useRefreshNames()
  const saved = useMemo(() => Object.fromEntries(fields.map(k => [k, row[k] ?? ''])), [row, fields])
  const form = useEdits(saved)
  const state = form.values
  const { dirty } = form
  useEffect(() => { onDirty?.(dirty) }, [dirty])   // eslint-disable-line react-hooks/exhaustive-deps

  // Only this part's fields; empty = not set.
  const save = useMutation({
    mutationFn: values => send(Object.fromEntries(fields.map(k => [k, values[k] === '' ? null : values[k]]))),
    onMutate: before,
    onSuccess: (_row, values) => {
      wrote(Object.fromEntries(fields.map(k => [k, values[k] === '' ? null : values[k]])))
      if (has('brand_name') || has('site_name')) refreshNames()
      if (form.kept(values)) save.reset()   // typed while it was saving: not saved yet
    },
  })

  const field = k => v => form.put(k, v || '')
  // The names as they would be with what is typed (shared/businessNames.js).
  const typedBrand = names && businessNames({ account_name: names.account, brand_name: state.brand_name }).brand
  const brandUsing = has('brand_name') && typedBrand ? usingLine(typedBrand, 'brand') : null
  const savedBrandName = names?.brand?.source === 'brand' ? names.brand.name : null
  const typedSite = names && isVenue && businessNames({
    account_name: names.account, brand_name: savedBrandName,
    location: { site_name: state.site_name, use_brand_override: true },
  }).website
  const shownName = (isVenue ? typedSite?.name : typedBrand?.name) || names?.website?.name || 'Your restaurant'
  const { tagline = '', logo_url: logo = '' } = state
  useEffect(() => { if (ready) onDraft?.({ name: shownName, tagline, logo }) }, [ready, shownName, tagline, logo])   // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <ErrorNote error={error} />
  if (!ready) return <Spinner />
  const saveRow = canManage && <SaveBrand form={form} save={save} label={part === 'site' ? 'Save the sharing picture' : 'Save'} testid="brand-identity-save" />
  return (
    <Beside side={beside && <>
      {saveRow}
      <BrandPreview theme={mergeTheme(beside.theme || row.theme)} name={shownName} tagline={tagline} logo={logo} />
    </>}>
      <Section title={title || (part === 'site' ? 'Sharing picture' : isVenue ? 'Its name and logo' : 'Name and logo')}
        hint={description || (isVenue ? 'This venue\'s own, apart from the group\'s brand.'
          : part === 'site' ? 'What people see when someone shares a page of the website.'
            : 'On the website, gift vouchers, loyalty, emails, printed menus and reports.')}>
        {has('brand_name') && (
          <div>
            <Field label="Brand name">
              <input className={inputCls} value={state.brand_name} maxLength={200} data-testid="brand-name" onChange={e => field('brand_name')(e.target.value)}
                placeholder={names?.account || ''} />
            </Field>
            {brandUsing && (
              <p className="text-xs text-muted-foreground mt-1" data-testid="brand-name-using">
                {brandUsing}. Macaroonie set that one up; type a Brand name to use another.
              </p>
            )}
          </div>
        )}
        {has('site_name') && (
          <div>
            <Field label="Name on its pages">
              <input className={inputCls} value={state.site_name} maxLength={200} onChange={e => field('site_name')(e.target.value)}
                placeholder={names?.brand?.name || ''} data-testid="location-site-name" />
            </Field>
            {typedSite && usingLine(typedSite, 'location') && (
              <p className="text-xs text-muted-foreground mt-1" data-testid="location-site-name-using">{usingLine(typedSite, 'location')}</p>
            )}
          </div>
        )}
        {has('tagline') && (
          <Field label="Tagline" hint={'A short line under the name, in the website\'s header. ' + (isVenue ? 'Empty: the group\'s.' : 'Leave it empty for none.')}>
            <input className={inputCls} value={state.tagline} maxLength={300} data-testid="brand-tagline" onChange={e => field('tagline')(e.target.value)} />
          </Field>
        )}
        {has('logo_url') && <Field group label="Logo"><ImageField contain url={state.logo_url} onChange={field('logo_url')} hint={isVenue ? 'With none here, the group\'s shows.' : undefined} /></Field>}
        {has('favicon_url') && (
          <Field group label="Browser icon">
            <ImageField contain url={state.favicon_url} accept="image/*,.ico" onChange={field('favicon_url')}
              hint="The small square picture in the browser's tab: a PNG, SVG or ICO file, 48 by 48 pixels or more." />
          </Field>
        )}
        {has('og_image_url') && (
          <Field group label={part === 'site' ? 'Picture' : 'Sharing picture'}>
            <ImageField url={state.og_image_url} onChange={field('og_image_url')}
              hint={part === 'site' ? undefined : 'What people see when someone shares its page.'} />
          </Field>
        )}
      </Section>
      {!beside && saveRow}
    </Beside>
  )
}

// ── Colours and fonts ──────────────────────────────────────────

function Slider({ label, says, value, onChange, min, max, step = 1 }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">{label}</span><span className="text-muted-foreground tabular-nums">{says}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))}
        className="w-full h-12 touch-manipulation accent-[hsl(var(--primary-ink,var(--primary)))]" />
    </label>
  )
}

export function BrandThemeSection({ venueId = null, onSaved, onDirty, onDraft, beside, fonts = true }) {
  const qc  = useQueryClient()
  const { canManage } = usePermission('website')
  const isVenue  = !!venueId
  const { row, ready, error, send, wrote, before } = useBrandRow(venueId)
  // The preview shows the website name (the one rule): this venue's own
  // while it uses its own look, else the Brand name.
  const { data: names = null } = useWebsiteNames(venueId)
  // A venue's empty tagline or logo is the group's on its pages (mergeLocationConfig()).
  const { row: group } = useBrandRow(null, isVenue)
  const saved = useMemo(() => flat(mergeTheme(row.theme)), [row.theme])
  const form = useEdits(saved)
  const theme = useMemo(() => nested(form.values), [form.values])
  const { dirty } = form
  useEffect(() => { onDirty?.(dirty) }, [dirty])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ready) onDraft?.(theme) }, [ready, theme])   // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    // The older single colour and font fields follow the theme (emails, the
    // guest booking page and printed menus still read them).
    mutationFn: values => {
      const t = nested(values)
      return send({ theme: t, primary_colour: t.colors.primary, font_family: t.typography.body_font })
    },
    onMutate: before,
    onSuccess: (_row, values) => {
      const t = nested(values)
      wrote({ theme: t, primary_colour: t.colors.primary, font_family: t.typography.body_font })
      if (!isVenue) qc.invalidateQueries({ queryKey: ['me'] })
      if (form.kept(values)) save.reset()   // changed while it was saving: not saved yet
      onSaved?.()
    },
  })

  if (error) return <ErrorNote error={error} />
  if (!ready) return <Spinner />
  const { colors, typography } = theme
  const problems = colourProblems(colors)
  const colour = k => v => form.put('colors.' + k, v)
  const type = k => v => form.put('typography.' + k, v)
  // A ready-made look sets colours and fonts only (the background picture stays).
  const pickIdea = p => form.putAll(flat(p.theme))
  const look = <BrandPreview theme={theme} name={beside?.name || names?.website?.name || 'Your restaurant'}
    tagline={beside ? beside.tagline : row.tagline || group.tagline} logo={beside ? beside.logo : row.logo_url || group.logo_url}
    className={beside ? undefined : 'max-w-md'} />
  const saveRow = canManage && <SaveBrand form={form} save={save} label="Save colours and fonts" testid="brand-theme-save" />

  return (
    <Beside side={beside && <>{saveRow}{look}</>}>
      {canManage && (
        <Section title="Start from an idea" hint="It fills in the colours and fonts below. Nothing changes until you save."
          actions={<ThemeMakerButton target="website" current={theme} label="Make it from a picture" filled={dirty}
            onApply={kit => form.putAll(flat(mergeTheme(websiteThemeFromKit(kit, theme))))} />}>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" data-testid="theme-presets">
            {THEME_PRESETS.map(p => (
              // kit-ok: a ready-made look, the whole tile is one tap target
              <button key={p.key} type="button" onClick={() => pickIdea(p)}
                className="border bg-background rounded-lg p-3 text-left flex flex-col items-start hover:border-primary min-h-[48px] touch-manipulation">
                <span className="flex gap-1 mb-2" aria-hidden="true">
                  {['primary', 'accent', 'background', 'text'].map(k => <span key={k} className="w-6 h-6 rounded border" style={{ background: p.theme.colors[k] }} />)}
                </span>
                <span className="block text-sm font-medium">{p.label}</span>
                <span className="block text-xs text-muted-foreground">{p.description}</span>
              </button>
            ))}
          </div>
        </Section>
      )}
      {!beside && look}
      <Section title="Colours" hint={isVenue ? 'This venue\'s own, apart from the group\'s brand.' : 'The website uses them, and kiosks, menu screens and printed menus offer them.'}>
        <div className="grid sm:grid-cols-2 gap-x-6 gap-y-4">
          {BRAND_COLOURS.map(c => (
            <ColourPicker key={c.key} label={c.label} hint={c.hint} warning={problems[c.key]} themeSwatches={false}
              value={colors[c.key]} onChange={v => v && colour(c.key)(v)} testId={'brand-colour-' + c.key} />
          ))}
        </div>
        <Field group label="Picture behind the page" hint="Optional. It fills the screen behind every page and stays still as people scroll.">
          <ImageField url={colors.background_image} onChange={v => colour('background_image')(v || null)} />
        </Field>
      </Section>
      <Section title="Fonts">
        <Field group label="Headings">
          <FontPicker label="Font for headings" fonts={FONT_OPTIONS} value={typography.heading_font} onChange={type('heading_font')} />
        </Field>
        <Field group label="Text">
          <FontPicker label="Font for text" fonts={FONT_OPTIONS} value={typography.body_font} onChange={type('body_font')} />
        </Field>
        <Field group label="Accent" hint="Handwritten touches, such as the words over a big picture and a dish list's headings.">
          <FontPicker label="Accent font" fonts={FONT_OPTIONS} value={themeFonts(typography).accent} onChange={type('script_font')} />
        </Field>
        <Slider label="Size of the text" says={typography.base_size_px + ' px'} min={12} max={22}
          value={typography.base_size_px} onChange={type('base_size_px')} />
        <Slider label="Size of headings" says={typography.heading_scale < 1.15 ? 'Close to the text' : typography.heading_scale < 1.4 ? 'Standard' : 'Large'}
          min={1.0} max={1.8} step={0.05} value={typography.heading_scale} onChange={type('heading_scale')} />
      </Section>
      {canManage && (
        <Btn kind="quiet" onClick={() => form.putAll(STANDARD)}><RotateCcw className="w-4 h-4" /> Start again from the standard look</Btn>
      )}
      {!beside && saveRow}
      {/* The group's own font files: uploaded and removed on their own, so
          they sit below the colours' and fonts' Save, not above it. */}
      {fonts && !isVenue && <BrandFontsCard />}
    </Beside>
  )
}
