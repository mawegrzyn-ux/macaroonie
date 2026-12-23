// A location's part of the website: opening hours, find us, contact, booking,
// online ordering and delivery links.

import { useState, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { X, Plus, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { SectionCard, FormRow, TextInput, Toggle, SaveBar } from '@/components/website-builder/pages/formParts'

// ── Generic "edit a batch of config fields" section ─────────
// All the simple text/image sections (branding, hero, about, find us,
// contact, SEO, analytics) follow the same pattern: pull a subset of
// fields from config, let the user edit, PATCH them back.

export function useConfigFields(config, fields) {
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

export function FindUsSection({ config }) {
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

export const SOCIAL_PLATFORMS = [
  { key: 'instagram', label: 'Instagram', placeholder: 'https://instagram.com/yourhandle' },
  { key: 'facebook',  label: 'Facebook',  placeholder: 'https://facebook.com/yourpage' },
  { key: 'x',         label: 'X / Twitter', placeholder: 'https://x.com/yourhandle' },
  { key: 'tiktok',    label: 'TikTok',    placeholder: 'https://tiktok.com/@yourhandle' },
  { key: 'youtube',   label: 'YouTube',   placeholder: 'https://youtube.com/@yourchannel' },
]

export function ContactSection({ config }) {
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

// ── Booking widget section ──────────────────────────────────

export function BookingSection({ config }) {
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

// ── Opening hours ───────────────────────────────────────────

const WEEK = [
  { i: 1, name: 'Monday' }, { i: 2, name: 'Tuesday' }, { i: 3, name: 'Wednesday' },
  { i: 4, name: 'Thursday' }, { i: 5, name: 'Friday' },
  { i: 6, name: 'Saturday' }, { i: 0, name: 'Sunday' },
]

export function HoursSection({ config, venueId: venueIdProp }) {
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

export function OrderingSection({ config }) {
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

export function DeliverySection({ config }) {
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
