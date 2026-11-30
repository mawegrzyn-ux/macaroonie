// canvas/dataBlocks.jsx
//
// Faithful previews for the "data" / dynamic block types — gallery,
// opening_hours, find_us, contact, menu_pdfs, allergens, menu_inline,
// booking_widget. Each fetches its real data via TanStack Query (or
// reads from the config prop the parent already passed in) and renders
// the same shape the SSR Eta partial does. When data is missing or
// loading we show an inline placeholder pointing the operator at the
// admin section that owns that data.
//
// The previous shared DataPlaceholderCanvas has been replaced. Each
// block now has its own canvas component registered in canvasRegistry.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { qrSvg } from '@shared/qr.js'
import { useApi } from '@/lib/api'
import { ImageIcon, Clock, MapPin, Phone, BookOpen, AlertTriangle, Loader2, Calendar, ShoppingBag, BadgePercent, Star } from 'lucide-react'
import { promoSummary, promoTerms, promoLink, promoRunning } from '@shared/promotions.js'
import { isRemovable, menuTags, allergenKey } from '@shared/menuTags.js'
import { comboMenuPrice } from '@shared/orderPricing.js'
import { useBlockAvailability } from './BlockInserter'
import { InlineText } from './InlineText'
import { innerContainerStyle } from '../boxedLayout'
import { inkOn } from '@/components/ColourPicker'
import { useLoyaltyTeaser, teaserText } from '../editors/LoyaltyCtaEditor'
import { moneyShort, leftWords, expiryWords, STATUS_WORDS } from '@shared/vouchers.js'

// ── Shared helpers ────────────────────────────────────────

// Generic dashed-border placeholder shown when a block has no data yet.
function EmptyPanel({ Icon, title, hint, where }) {
  return (
    <div style={{
      padding: '36px 24px', textAlign: 'center',
      background: 'repeating-linear-gradient(45deg, rgba(99,8,18,0.025) 0 12px, transparent 12px 24px)',
      border: '1px dashed rgba(99,8,18,0.25)',
      borderRadius: 'var(--r-md, 8px)', margin: '0 24px',
    }}>
      {Icon && <Icon size={20} style={{ color: 'var(--c-primary)', margin: '0 auto 8px' }} />}
      <p style={{ fontFamily: 'var(--f-heading)', color: 'var(--c-primary)', margin: '0 0 4px', fontWeight: 500 }}>
        {title}
      </p>
      <p style={{ color: 'var(--c-muted)', fontSize: 13, margin: 0 }}>
        {hint}
        {where && <em> · {where}</em>}
      </p>
    </div>
  )
}

function formatPrice(pence) {
  if (pence == null) return ''
  return '£' + (Number(pence) / 100).toFixed(2)
}

// Heading helper — block.data.heading + InlineText edit.
function BlockHeading({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  return (
    <InlineText as="h2"
      value={data.heading}
      onChange={set('heading')}
      placeholder="Heading"
      style={{ fontFamily: 'var(--f-heading)', textAlign: 'center', margin: '0 0 28px', color: 'var(--c-primary)', fontSize: 'clamp(1.6rem, 3vw, 2.4rem)' }} />
  )
}

// ── Find us ───────────────────────────────────────────────

// Mirrors find_us.eta's extractMapsSrc — pulls the src="..." out of a
// pasted <iframe> "Embed a map" snippet so the admin preview matches
// what the live site will actually do with the same stored value.
function extractMapsSrc(raw) {
  if (!raw) return null
  const s = String(raw).trim()
  const iframeIdx = s.indexOf('<iframe')
  if (iframeIdx === -1) return s
  const srcIdx = s.indexOf('src=', iframeIdx)
  if (srcIdx === -1) return null
  const afterEq = srcIdx + 4
  const quoteChar = s.charAt(afterEq)
  if (quoteChar !== '"' && quoteChar !== '\'') return null
  const endIdx = s.indexOf(quoteChar, afterEq + 1)
  if (endIdx === -1) return null
  return s.slice(afterEq + 1, endIdx)
}

function buildDirectionsUrl(c) {
  if (c.latitude != null && c.longitude != null) {
    return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(`${c.latitude},${c.longitude}`)
  }
  const addr = [c.address_line1, c.address_line2, c.city, c.postcode, c.country].filter(Boolean).join(', ')
  return addr ? ('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(addr)) : null
}

export function FindUsCanvas({ data, onChange, config }) {
  const c = config || {}
  const addressLines = [
    c.address_line1, c.address_line2,
    [c.city, c.postcode].filter(Boolean).join(' '),
  ].filter(Boolean)
  const mapsSrc = extractMapsSrc(c.google_maps_embed_url)
  const showAddress = data.hide_address !== true
  const showPhone   = data.hide_phone   !== true
  const showEmail   = data.hide_email   !== true
  const directionsUrl = data.show_directions_button ? buildDirectionsUrl(c) : null
  const has = addressLines.length > 0 || mapsSrc
  return (
    <section className="block" style={{ padding: '48px 0', background: 'var(--c-surface)' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <BlockHeading data={data} onChange={onChange} />
        {has ? (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 32 }}>
            <div>
              {showAddress && addressLines.map((line, i) => (
                <p key={i} style={{ margin: 0, fontSize: 17, lineHeight: 1.6 }}>{line}</p>
              ))}
              {showPhone && c.phone && <p style={{ marginTop: 12 }}><strong>Phone:</strong> <span style={{ color: 'var(--c-primary)' }}>{c.phone}</span></p>}
              {showEmail && c.email && <p><strong>Email:</strong> <span style={{ color: 'var(--c-primary)' }}>{c.email}</span></p>}
              {data.directions_html && (
                <div style={{ marginTop: 12, fontSize: 15, lineHeight: 1.6, color: 'var(--c-muted)' }}
                  dangerouslySetInnerHTML={{ __html: data.directions_html }} />
              )}
              {directionsUrl && (
                <span style={{
                  display: 'inline-block', marginTop: 16, background: 'var(--c-primary)', color: '#fff',
                  padding: '12px 24px', borderRadius: 'var(--r-md, 4px)', fontWeight: 600,
                }}>{data.directions_button_text || 'Get directions'}</span>
              )}
            </div>
            <div style={{
              borderRadius: 'var(--r-md, 8px)', overflow: 'hidden', minHeight: 240,
              background: mapsSrc ? 'transparent' : 'rgba(0,0,0,0.04)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: 'var(--c-muted)', fontSize: 13,
            }}>
              {mapsSrc
                ? <iframe src={mapsSrc} style={{ width: '100%', height: '100%', minHeight: 240, border: 0 }} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                : <span style={{ fontStyle: 'italic' }}>Map will appear here when Google Maps embed URL is set in Find us section.</span>}
            </div>
          </div>
        ) : (
          <EmptyPanel Icon={MapPin} title="Find us"
            hint="No address yet."
            where="Set in Find us on this venue" />
        )}
      </div>
    </section>
  )
}

// ── Contact ──────────────────────────────────────────────

export function ContactCanvas({ data, onChange, config }) {
  const c = config || {}
  const social = c.social_links || {}
  const SOCIAL_LABELS = { instagram: 'Instagram', facebook: 'Facebook', x: 'X / Twitter', tiktok: 'TikTok', youtube: 'YouTube' }
  const has = c.phone || c.email || Object.values(social).some(v => v)
  return (
    <section className="block" style={{ padding: '48px 0' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <div style={{ maxWidth: 640, margin: '0 auto', textAlign: 'center' }}>
          <BlockHeading data={data} onChange={onChange} />
          {has ? (
            <>
              {c.phone && <p style={{ fontSize: 17, margin: '0 0 6px' }}><span style={{ color: 'var(--c-primary)' }}>{c.phone}</span></p>}
              {c.email && <p style={{ fontSize: 17, margin: '0 0 12px' }}><span style={{ color: 'var(--c-primary)' }}>{c.email}</span></p>}
              <div style={{ display: 'flex', gap: 18, justifyContent: 'center', marginTop: 18, flexWrap: 'wrap' }}>
                {Object.entries(SOCIAL_LABELS).map(([k, label]) => social[k] && (
                  <span key={k} style={{ color: 'var(--c-primary)', textDecoration: 'underline', fontWeight: 600 }}>
                    {label}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <EmptyPanel Icon={Phone} title="Contact"
              hint="No phone, email, or social links yet."
              where="Set in Contact section / Brand identity" />
          )}
        </div>
      </div>
    </section>
  )
}

// ── Gallery ──────────────────────────────────────────────

export function GalleryCanvas({ data, onChange }) {
  // Resolves the same way the SSR partial does — the user's selection
  // (category or hand-picked items) is fetched from the Media library so
  // the canvas preview matches the live render exactly.
  const api = useApi()
  const source     = data.source || 'category'
  const categoryId = data.category_id || null
  const itemIds    = Array.isArray(data.item_ids) ? data.item_ids : []
  const layout     = data.layout || 'grid'
  const cols       = Math.max(2, Math.min(4, data.columns || 3))
  const gapMap     = { tight: 8, normal: 16, wide: 24 }
  const gap        = gapMap[data.gap || 'normal'] || 16
  const aspect     = data.aspect || 'square'

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['media-items', { categoryId: source === 'category' ? categoryId : null }],
    queryFn:  () => {
      const qs = source === 'category' && categoryId
        ? '?category_id=' + encodeURIComponent(categoryId) : ''
      return api.get('/media/items' + qs)
    },
    staleTime: 30_000,
  })

  // Filter to images & honour the source mode + max_items cap.
  let resolved = items.filter(i => /^image\//.test(i.mimetype || ''))
  if (source === 'items') {
    const byId = Object.fromEntries(resolved.map(i => [i.id, i]))
    resolved = itemIds.map(id => byId[id]).filter(Boolean)
  }
  if (data.max_items && resolved.length > data.max_items) {
    resolved = resolved.slice(0, data.max_items)
  }

  const aspectStyle = aspect === '4:3'  ? { aspectRatio: '4 / 3' }
                    : aspect === '16:9' ? { aspectRatio: '16 / 9' }
                    : aspect === 'natural' ? {}
                    : { aspectRatio: '1 / 1' }

  const gridStyle = layout === 'masonry'
    ? { columnCount: cols, columnGap: gap }
    : layout === 'horizontal'
      ? { display: 'flex', gap, overflowX: 'auto', paddingBottom: 8 }
      : { display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap }

  return (
    <section className="block" style={{ padding: '48px 0', background: 'var(--c-surface)' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <BlockHeading data={data} onChange={onChange} />
        {isLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 24, color: 'var(--c-muted)' }}>
            <Loader2 className="animate-spin" size={20} />
          </div>
        ) : resolved.length === 0 ? (
          <EmptyPanel Icon={ImageIcon} title="Gallery"
            hint={source === 'items'
              ? 'No images selected.'
              : (categoryId ? 'No images in this category.' : 'No images in your Media library.')}
            where="Set up the gallery in the block settings or upload images on the Media page" />
        ) : (
          <div style={gridStyle}>
            {resolved.map(img => {
              const wrap = layout === 'masonry'
                ? { breakInside: 'avoid', marginBottom: gap, display: 'block' }
                : layout === 'horizontal'
                  ? { flex: '0 0 220px' }
                  : {}
              return (
                <div key={img.id} style={{
                  position: 'relative', overflow: 'hidden',
                  borderRadius: 'var(--r-md, 8px)',
                  background: 'var(--c-bg)',
                  ...wrap,
                }}>
                  <img src={img.url} alt={img.filename || ''} loading="lazy"
                    style={{
                      display: 'block', width: '100%',
                      objectFit: 'cover',
                      ...(layout === 'masonry' && aspect === 'natural'
                        ? { height: 'auto' }
                        : aspectStyle),
                    }} />
                  {data.show_captions && img.filename && (
                    <span style={{
                      position: 'absolute', bottom: 0, left: 0, right: 0,
                      padding: '8px 10px',
                      background: 'linear-gradient(transparent, rgba(0,0,0,0.7))',
                      color: '#fff', fontSize: 13,
                    }}>{img.filename}</span>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}

// ── Opening hours ────────────────────────────────────────

const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']

export function OpeningHoursCanvas({ data, onChange, config }) {
  const api = useApi()
  const venueId = config?.venue_id
  const { data: hours = [], isLoading } = useQuery({
    queryKey: ['hours-preview', venueId],
    queryFn:  () => api.get(venueId ? `/website/opening-hours?venue_id=${venueId}` : '/website/opening-hours'),
    enabled:  !!venueId,
    staleTime: 30_000,
  })
  return (
    <section className="block" style={{ padding: '48px 0', background: 'var(--c-surface)' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <div style={{ maxWidth: 480, margin: '0 auto' }}>
          <BlockHeading data={data} onChange={onChange} />
          {!venueId ? (
            <EmptyPanel Icon={Clock} title="Opening hours"
              hint="Hours live per-location."
              where="Add a venue, or set hours on the location page" />
          ) : isLoading ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: 24, color: 'var(--c-muted)' }}>
              <Loader2 className="animate-spin" size={20} />
            </div>
          ) : hours.length === 0 ? (
            <EmptyPanel Icon={Clock} title="Opening hours"
              hint="No hours set yet."
              where="Set on the Schedule page, or pick Manual in Opening hours" />
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 15 }}>
              <tbody>
                {[1, 2, 3, 4, 5, 6, 0].map(d => {
                  const rows = hours.filter(h => h.day_of_week === d)
                  const closed = rows.length === 0 || rows.every(r => r.is_closed)
                  return (
                    <tr key={d} style={{ borderBottom: '1px solid var(--c-border)' }}>
                      <td style={{ padding: '8px 0', color: 'var(--c-muted)' }}>{DAYS[d]}</td>
                      <td style={{ padding: '8px 0', textAlign: 'right', opacity: closed ? 0.5 : 1 }}>
                        {closed
                          ? 'Closed'
                          : rows.filter(r => !r.is_closed).map(r => `${(r.opens_at || '').slice(0,5)}–${(r.closes_at || '').slice(0,5)}`).join(', ')}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  )
}

// ── Menu PDFs ────────────────────────────────────────────

export function MenuPdfsCanvas({ data, onChange, config }) {
  const api = useApi()
  // The page builder works out which location's PDFs the block lists and
  // whether they're switched on (website_config.show_menu); off, the live
  // site renders nothing for this block.
  const { pdfMenus } = useBlockAvailability()
  const venueId = pdfMenus ? pdfMenus.venueId : config?.venue_id
  const on = pdfMenus ? pdfMenus.on : true
  const { data: menus = [], isLoading } = useQuery({
    queryKey: ['menu-pdfs-preview', venueId],
    queryFn:  () => api.get(`/website/menus?venue_id=${venueId}`),
    enabled:  !!venueId && on,
    staleTime: 30_000,
  })
  return (
    <section className="block" style={{ padding: '48px 0' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <BlockHeading data={data} onChange={onChange} />
        {!venueId ? (
          <EmptyPanel Icon={BookOpen} title="Menus (PDFs)"
            hint="PDF menus live per-location, so this block shows nothing on a page shared by several locations."
            where="Put it on a location page" />
        ) : !on ? (
          <EmptyPanel Icon={BookOpen} title="Hidden on the website"
            hint="PDF menus are switched off for this location, so this block shows nothing."
            where="Switch them on in Website > PDF menus" />
        ) : isLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 24, color: 'var(--c-muted)' }}>
            <Loader2 className="animate-spin" size={20} />
          </div>
        ) : menus.length === 0 ? (
          <EmptyPanel Icon={BookOpen} title="Menus (PDFs)"
            hint="No PDF menus uploaded yet, so this block shows nothing."
            where="Upload them in Website > PDF menus" />
        ) : (
          <div style={{
            display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap',
          }}>
            {menus.map(m => (
              <span key={m.id} style={{
                display: 'inline-flex', alignItems: 'center', gap: 8,
                padding: '12px 22px', borderRadius: 999,
                background: 'var(--c-primary)', color: '#fff',
                fontWeight: 500, fontSize: 14,
              }}>
                <BookOpen size={14} /> {m.label}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

// ── Allergens ────────────────────────────────────────────

export function AllergensCanvas({ data, onChange, config }) {
  const api = useApi()
  const venueId = config?.venue_id
  const { data: allergens = {}, isLoading } = useQuery({
    queryKey: ['allergens-preview', venueId],
    queryFn:  () => api.get(venueId ? `/website/allergens?venue_id=${venueId}` : '/website/allergens'),
    enabled:  !!venueId,
    staleTime: 30_000,
  })
  const items = allergens?.structured_data || []
  return (
    <section className="block" style={{ padding: '48px 0' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <BlockHeading data={data} onChange={onChange} />
        {!venueId ? (
          <EmptyPanel Icon={AlertTriangle} title="Allergens"
            hint="Allergen info lives per-location."
            where="Set in Allergens section" />
        ) : isLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 24, color: 'var(--c-muted)' }}>
            <Loader2 className="animate-spin" size={20} />
          </div>
        ) : allergens.info_type === 'document' && allergens.document_url ? (
          <div style={{ textAlign: 'center' }}>
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 8,
              padding: '12px 22px', borderRadius: 999,
              background: 'var(--c-primary)', color: '#fff', fontWeight: 500,
            }}>
              <BookOpen size={14} /> Download allergen info
            </span>
          </div>
        ) : items.length > 0 ? (
          <table style={{ width: '100%', maxWidth: 800, margin: '0 auto', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ borderBottom: '2px solid var(--c-border)' }}>
                <th style={{ textAlign: 'left', padding: '8px 12px' }}>Dish</th>
                <th style={{ textAlign: 'left', padding: '8px 12px' }}>Allergens</th>
                <th style={{ textAlign: 'left', padding: '8px 12px' }}>Notes</th>
              </tr>
            </thead>
            <tbody>
              {items.slice(0, 6).map((row, i) => (
                <tr key={i} style={{ borderBottom: '1px solid var(--c-border)' }}>
                  <td style={{ padding: '8px 12px' }}>{row.dish}</td>
                  <td style={{ padding: '8px 12px' }}>{(row.allergens || []).join(', ')}</td>
                  <td style={{ padding: '8px 12px', color: 'var(--c-muted)' }}>{row.notes || ''}</td>
                </tr>
              ))}
              {items.length > 6 && (
                <tr><td colSpan={3} style={{ padding: 12, textAlign: 'center', color: 'var(--c-muted)', fontSize: 13 }}>+{items.length - 6} more rows</td></tr>
              )}
            </tbody>
          </table>
        ) : (
          <EmptyPanel Icon={AlertTriangle} title="Allergens"
            hint="No allergen info yet."
            where="Set in Allergens section" />
        )}
      </div>
    </section>
  )
}

// ── Booking widget ───────────────────────────────────────

export function ReservationsWidgetCanvas({ data, onChange, config }) {
  const api = useApi()
  // Embeds the SAME /reservations/{id} iframe that ships on the live site.
  // Single source of truth — what you see here is what visitors see.
  // Resolution order matches the SSR partial (booking_widget.eta):
  //   1. block-level override (data.venue_id)
  //   2. on a location page: the venue this config row belongs to
  //   3. tenant default_widget_venue_id
  //   4. tenant mode with location picker
  //
  // We need the tenant_site row regardless of which page-builder context
  // we're in (tenant home OR per-venue page) — both for the
  // default_widget_venue_id fallback AND for the subdomain_slug we use
  // to build the iframe's absolute URL (see widgetOrigin below).
  const { data: tenantSite } = useQuery({
    queryKey: ['tenant-site'],
    queryFn:  () => api.get('/website/tenant-site'),
    staleTime: 60_000,
  })
  const ts          = tenantSite || (config && config.template_key !== undefined ? config : null)
  const tenantId    = (ts && ts.tenant_id) || (config && config.tenant_id) || null
  const venueId     = data.venue_id
                   || (config && config.venue_id)
                   || (ts && ts.default_widget_venue_id)
                   || null

  // Where to point the iframe at. The page-builder admin runs on the
  // apex domain (macaroonie.com) which doesn't proxy /reservations/* by
  // default — relative URLs hit the SPA's catch-all and render blank.
  // The tenant subdomain (e.g. onethai.macaroonie.com) DOES proxy
  // everything through the wildcard server block, so use that as the
  // iframe origin in production. Localhost relies on Vite's /widget proxy.
  const widgetOrigin = (() => {
    if (typeof window === 'undefined') return ''
    const host = window.location.hostname
    if (host === 'localhost' || host === '127.0.0.1') return ''  // Vite proxy handles it
    if (!ts?.subdomain_slug) return ''                            // Caller hasn't set one yet
    // Strip leading subdomain to get the apex (admin may run on
    // either macaroonie.com or app.macaroonie.com — both reduce to
    // macaroonie.com via the last-two-parts heuristic).
    const parts = host.split('.')
    const apex  = parts.length >= 2 ? parts.slice(-2).join('.') : host
    return `${window.location.protocol}//${ts.subdomain_slug}.${apex}`
  })()

  // Surface + text colours from the theme so the widget melts into the
  // canvas card visually — same params the SSR block partial sends.
  const theme       = (config && config.theme) || {}
  const surfaceHex  = (theme.colors?.surface || '').replace(/^#/, '')
  const textHex     = (theme.colors?.text    || '').replace(/^#/, '')
  const accentHex   = (theme.colors?.primary || config?.primary_colour || '').replace(/^#/, '')

  let widgetSrc = null
  const qp = new URLSearchParams()
  qp.set('theme', config?.widget_theme || 'light')
  if (accentHex)  qp.set('accent', accentHex)
  if (surfaceHex) qp.set('bg',     surfaceHex)
  if (textHex)    qp.set('text',   textHex)

  // Per-block widget chrome overrides — match what the SSR partial sends.
  // Colour fields are theme role names; resolve to hex (the widget URL
  // params only accept hex, the widget itself paints CSS custom props).
  const stripHash = (s) => (typeof s === 'string' ? s.replace(/^#/, '') : '')
  const ROLE_HEX = {
    primary: '#630812', accent: '#f4a7b9', background: '#ffffff',
    surface: '#f9f6f1', text: '#1a1a1a', muted: '#666666', border: '#e5e7eb',
  }
  const colours = (theme && theme.colors) || {}
  const roleToHex = (val) => {
    if (!val || typeof val !== 'string') return null
    if (/^#?[0-9a-fA-F]{6}$/.test(val)) return stripHash(val)
    const hex = colours[val] || ROLE_HEX[val]
    return hex ? stripHash(hex) : null
  }

  if (data.header_show === false) qp.set('headerShow', '0')
  if (data.header_show === true)  qp.set('headerShow', '1')
  if (data.header_text)    qp.set('header', data.header_text)
  if (data.subheader_text) qp.set('sub',    data.subheader_text)
  const bgHex  = roleToHex(data.button_bg)
  const fgHex  = roleToHex(data.button_fg)
  const brdHex = roleToHex(data.border_colour)
  if (bgHex)  qp.set('btnBg', bgHex)
  if (fgHex)  qp.set('btnFg', fgHex)
  if (brdHex) qp.set('brd',   brdHex)
  if (typeof data.button_radius_px === 'number') qp.set('btnR',  String(data.button_radius_px))
  if (typeof data.card_radius_px   === 'number') qp.set('cardR', String(data.card_radius_px))
  if (data.font_family)    qp.set('font', data.font_family)
  if (typeof data.font_size_px === 'number')           qp.set('fontS',   String(data.font_size_px))
  if (data.font_calendar_family) qp.set('calFont',  data.font_calendar_family)
  if (typeof data.font_calendar_size_px === 'number') qp.set('calSz',   String(data.font_calendar_size_px))
  if (data.font_slots_family)    qp.set('slotFont', data.font_slots_family)
  if (typeof data.font_slots_size_px    === 'number') qp.set('slotSz',  String(data.font_slots_size_px))
  // Calendar day colours (role names → hex for the URL)
  const coBg = roleToHex(data.cal_open_bg);     if (coBg) qp.set('coBg', coBg)
  const coFg = roleToHex(data.cal_open_fg);     if (coFg) qp.set('coFg', coFg)
  const coBd = roleToHex(data.cal_open_border); if (coBd) qp.set('coBd', coBd)
  const ccBg = roleToHex(data.cal_closed_bg);     if (ccBg) qp.set('ccBg', ccBg)
  const ccFg = roleToHex(data.cal_closed_fg);     if (ccFg) qp.set('ccFg', ccFg)
  const ccBd = roleToHex(data.cal_closed_border); if (ccBd) qp.set('ccBd', ccBd)
  if (data.large_party_text) qp.set('lp', data.large_party_text)
  if (data.debug_enabled === true)  qp.set('debug', '1')
  if (data.debug_enabled === false) qp.set('debug', '0')

  if (venueId) {
    widgetSrc = `${widgetOrigin}/reservations/${venueId}?${qp.toString()}`
  } else if (tenantId) {
    widgetSrc = `${widgetOrigin}/reservations/tenant/${tenantId}?${qp.toString()}`
  }

  return (
    <section className="block" style={{ padding: '64px 0', background: 'var(--c-surface)' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <BlockHeading data={data} onChange={onChange} />
        {widgetSrc ? (
          <iframe
            src={widgetSrc}
            title="Booking widget preview"
            loading="lazy"
            style={{
              display: 'block',
              width: '100%', maxWidth: 640, margin: '0 auto',
              minHeight: 640, border: 0,
              borderRadius: 'var(--r-md, 8px)',
              background: surfaceHex ? `#${surfaceHex}` : 'transparent',
            }}
          />
        ) : (
          <EmptyPanel Icon={Calendar} title="Booking widget"
            hint="No venue resolved."
            where="Pick a venue on the block, set a default on the tenant site, or attach a venue to this page" />
        )}
      </div>
    </section>
  )
}

// ── Guestplan booking widget (third-party embed) ──────────
//
// Guestplan's loader script self-mounts into the page (no iframe URL,
// no container it renders into) and its colours are governed by their
// own dashboard, not anything we can pass through the embed snippet —
// so unlike our own reservations_widget, there is nothing faithful to
// preview here. We deliberately do NOT load the real third-party script
// inside the admin editor canvas (it would inject into the whole admin
// app, not just this block, and pulls in code we don't control). This
// is a static placeholder; the real widget only ever runs on the
// published site.

export function GuestplanWidgetCanvas({ data, onChange }) {
  const hasKey = !!String(data.access_key || '').trim()
  return (
    <section className="block" style={{ padding: '48px 0' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <BlockHeading data={data} onChange={onChange} />
        {hasKey ? (
          <EmptyPanel Icon={Calendar} title="Guestplan booking widget"
            hint="Not previewable here. On the live page Guestplan shows its own floating booking button and form (on a desktop it may open the form by itself)."
            where="Renders on the published site" />
        ) : (
          <EmptyPanel Icon={Calendar} title="Guestplan booking widget"
            hint="No access key set."
            where="Add your Guestplan access key on this block" />
        )}
      </div>
    </section>
  )
}

// ── Online ordering (migration 126) ─────────────────────
// The live block is the full ordering app (views/site/shared/ordering.eta),
// which needs the public ordering API, so the canvas shows a placeholder.
// One line listing the non-default options, so the placeholder shows what
// the live block will do.
function orderingOptionsSummary(d) {
  const on = []
  if (d.basket_mode === 'modal') on.push('basket as pop-up')
  else if (d.basket_sticky === false) on.push('basket not sticky')
  if (d.sticky_nav === false) on.push('category bar not sticky')
  if (d.show_search) on.push(d.search_style === 'icon' ? 'search icon' : d.search_style === 'icon_phone' ? 'search (icon on phones)' : 'search')
  if (d.highlight_favourites) on.push('house favourites highlighted')
  if (d.item_notes === false) on.push('no dish notes')
  if (d.show_vat === false) on.push('VAT hidden')
  if (d.show_promo_box === false) on.push('no promo box')
  if (d.basket_bg) on.push('basket colour')
  return on.length ? ' · ' + on.join(', ') : ''
}

export function OnlineOrderingCanvas({ data, onChange }) {
  const api = useApi()
  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn: () => api.get('/venues'),
    staleTime: 60_000,
    enabled: !!data.venue_id,
  })
  const venue = data.venue_id ? venues.find(v => v.id === data.venue_id) : null
  return (
    <section className="block" style={{ padding: '32px 0' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto', padding: '0 16px' }}>
        {(data.heading || '').trim() && <BlockHeading data={data} onChange={onChange} />}
        <EmptyPanel Icon={ShoppingBag} title="Online ordering"
          hint={'Menu, basket and checkout' + (venue ? ' for ' + venue.name : ', venue chosen automatically') + orderingOptionsSummary(data)}
          where="Try it on the live site at /order" />
      </div>
    </section>
  )
}

// ── Promo (migration 131) ────────────────────────────────
// Mirrors blocks/promo_cta.eta. The live site hides the block while the
// promotion isn't running; here it stays visible with a note.

const PROMO_ROLE = { primary: '--c-primary', accent: '--c-accent', background: '--c-bg', surface: '--c-surface', text: '--c-text', muted: '--c-muted', border: '--c-border' }
const promoColour = (v, dflt) => (v && /^#[0-9a-fA-F]{6}$/.test(v) ? v : PROMO_ROLE[v] ? `var(${PROMO_ROLE[v]})` : dflt)

function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function PromoCtaCanvas({ data, onChange }) {
  const api = useApi()
  const { data: promos, isLoading } = useQuery({ queryKey: ['promotions'], queryFn: () => api.get('/promotions'), staleTime: 30_000, retry: false })
  const p = (promos || []).find(x => x.id === data.promo_id)
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  if (!p) {
    return (
      <section className="block" style={{ padding: '32px 0' }}>
        <EmptyPanel Icon={isLoading && data.promo_id ? Loader2 : BadgePercent} title="Promo"
          hint={data.promo_id && !isLoading ? 'This promotion no longer exists. Choose another in the block settings.' : 'Choose a promotion in the block settings.'} />
      </section>
    )
  }
  // Same rule as promo_cta.eta: a light theme role, or a light custom colour.
  const lightBg = ['background', 'surface', 'border'].includes(data.bg) || (/^#[0-9a-fA-F]{6}$/.test(data.bg || '') && inkOn(data.bg) === '#000000')
  const bg = promoColour(data.bg || 'primary', 'var(--c-primary)')
  const fg = promoColour(data.fg, lightBg ? 'var(--c-text)' : '#fff')
  const card = data.style === 'card'
  const wrap = { ...innerContainerStyle(data.container, data.boxed_step), maxWidth: data.container === 'full' ? 'none' : (data.container === 'wide' ? 1100 : 780) }
  const text = (data.text || '').trim() || p.description || promoSummary(p)
  const terms = data.show_terms !== false ? promoTerms(p) : ''
  const running = promoRunning(p, localToday())
  const box = card
    ? { background: bg, color: fg, border: `2px dashed ${fg}`, outline: `8px solid ${bg}`, borderRadius: 'var(--r-lg, 12px)', padding: '32px 24px' }
    : { background: bg, color: fg, padding: '40px 24px' }
  const inner = (
    <>
      <div style={{ fontSize: '.8rem', fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', opacity: 0.85, marginBottom: 8 }}>{p.badge_text || 'Offer'}</div>
      <InlineText as="h2" value={data.heading} onChange={set('heading')} placeholder={p.name}
        style={{ fontFamily: 'var(--f-heading)', fontSize: 'clamp(1.6rem, 4vw, 2.4rem)', margin: '0 0 10px', color: 'inherit' }} />
      {text && <p style={{ fontSize: '1.1rem', margin: '0 0 16px', opacity: 0.95 }}>{text}</p>}
      {p.apply_mode === 'code' && p.code && data.show_code !== false && (
        <div style={{ display: 'inline-block', margin: '0 0 18px', padding: '8px 18px', border: '2px dashed currentColor', borderRadius: 999, fontWeight: 700, letterSpacing: '.08em' }}>
          Use code <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{p.code}</span>
        </div>
      )}
      <div>
        <span title={(data.button_link || '').trim() || promoLink(p)} style={{ display: 'inline-block', minHeight: 48, lineHeight: '48px', padding: '0 32px', borderRadius: 'var(--btn-radius, 999px)', background: fg, color: bg, fontWeight: 700 }}>
          {(data.button_text || '').trim() || 'Order now'}
        </span>
      </div>
      {terms && <p style={{ fontSize: '.85rem', opacity: 0.8, margin: '16px 0 0' }}>{terms}</p>}
    </>
  )
  return (
    <section className="block" style={{ padding: card ? '40px 0' : 0, position: 'relative' }}>
      {!running && (
        <div style={{ background: '#fef3c7', color: '#92400e', fontSize: 12, padding: '6px 12px', textAlign: 'center' }}>
          Hidden on the live site: this promotion is switched off, outside its dates or used up.
        </div>
      )}
      <div style={card ? wrap : undefined}>
        <div style={{ ...box, textAlign: 'center' }}>
          <div style={card ? undefined : wrap}>{inner}</div>
        </div>
      </div>
    </section>
  )
}

// ── Loyalty (migration 211) ──────────────────────────────
// Mirrors blocks/loyalty_cta.eta. The live site shows nothing while loyalty
// or its web app is off; here a note says so.

export function LoyaltyCtaCanvas({ data, onChange }) {
  const { data: res, isLoading } = useLoyaltyTeaser()
  const t = res?.teaser || null
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  if (!t) {
    return (
      <section className="block" style={{ padding: '32px 0' }} data-testid="loyalty-cta-canvas">
        <EmptyPanel Icon={isLoading ? Loader2 : Star} title="Loyalty"
          hint={isLoading ? 'Loading the programme…' : 'Hidden on the website: switch loyalty and its web app on (Loyalty page, Programme).'} />
      </section>
    )
  }
  const lightBg = ['background', 'surface', 'border'].includes(data.bg) || (/^#[0-9a-fA-F]{6}$/.test(data.bg || '') && inkOn(data.bg) === '#000000')
  const bg = promoColour(data.bg || 'primary', 'var(--c-primary)')
  const fg = promoColour(data.fg, lightBg ? 'var(--c-text)' : '#fff')
  const card = data.style === 'card'
  const wrap = { ...innerContainerStyle(data.container, data.boxed_step), maxWidth: data.container === 'full' ? 'none' : (data.container === 'wide' ? 1100 : 780) }
  const text = (data.text || '').trim() || teaserText(t)
  const rewards = data.show_rewards !== false ? t.rewards.slice(0, 3) : []
  const box = card
    ? { background: bg, color: fg, borderRadius: 'var(--r-lg, 12px)', padding: '32px 24px' }
    : { background: bg, color: fg, padding: '40px 24px' }
  const inner = (
    <>
      <div style={{ fontSize: '.8rem', fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', opacity: 0.85, marginBottom: 8 }}>{t.name}</div>
      <InlineText as="h2" value={data.heading} onChange={set('heading')} placeholder={'Join ' + t.name}
        style={{ fontFamily: 'var(--f-heading)', fontSize: 'clamp(1.6rem, 4vw, 2.4rem)', margin: '0 0 10px', color: 'inherit' }} />
      {text && <p style={{ fontSize: '1.1rem', margin: '0 0 16px', opacity: 0.95 }}>{text}</p>}
      {rewards.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 20px', display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
          {rewards.map(r => (
            <li key={r.id} style={{ border: '1px solid currentColor', borderRadius: 999, padding: '6px 14px', fontSize: '.95rem' }}>
              <strong>{r.name}</strong> · {r.points_cost} {t.points ? t.points.label : 'points'}
            </li>
          ))}
        </ul>
      )}
      <div>
        <span title={t.link} style={{ display: 'inline-block', minHeight: 48, lineHeight: '48px', padding: '0 32px', borderRadius: 'var(--btn-radius, 999px)', background: fg, color: bg, fontWeight: 700 }}>
          {(data.button_text || '').trim() || 'Join or sign in'}
        </span>
      </div>
    </>
  )
  return (
    <section className="block" style={{ padding: card ? '40px 0' : 0 }} data-testid="loyalty-cta-canvas">
      <div style={card ? wrap : undefined}>
        <div style={{ ...box, textAlign: 'center' }}>
          <div style={card ? undefined : wrap}>{inner}</div>
        </div>
      </div>
    </section>
  )
}

// ── Loyalty card ─────────────────────────────────────────
// Mirrors blocks/loyalty_card.eta: the guest's card, drawn on the site by
// /loyalty-api/app.js (api/src/assets/loyaltyApp.js). Here a sample shows
// how it looks signed out and signed in (tap to switch), and, while Gift
// vouchers are on and the block shows them (gift vouchers step A2), the
// Vouchers tab with a sample voucher worded by the vouchers' own rules.

const SAMPLE_QR = qrSvg('MCRN-SAMPLE-CARD', { margin: 2, title: 'Sample card' })
/** The sample voucher on the Vouchers tab: £32.50 left of £50, a year to go. */
function sampleVoucher() {
  const at = new Date()
  const v = { status: 'active', expires_at: new Date(at.getTime() + 365 * 86_400_000) }
  return { value: moneyShort(3250), left: leftWords(3250, 5000), expiry: expiryWords(v, at), status: STATUS_WORDS.active }
}

function hexLight(hex) {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex || '')) return false
  const n = parseInt(hex.slice(1), 16)
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.6
}

export function LoyaltyCardCanvas({ data }) {
  const api = useApi()
  const { data: res, isLoading } = useLoyaltyTeaser()
  const { data: site } = useQuery({ queryKey: ['tenant-site'], queryFn: () => api.get('/website/tenant-site'), staleTime: 60_000 })
  // Whether Gift vouchers are on (the Vouchers tab shows on the site only then):
  // GET /api/vouchers/shop, Website view is enough, under the voucher blocks' own key.
  const { data: shop } = useQuery({ queryKey: ['vouchers', 'shop'], queryFn: () => api.get('/vouchers/shop'), staleTime: 30_000, retry: false })
  const [view, setView] = useState('out')
  const t = res?.teaser || null
  if (!t) {
    return (
      <section className="block" style={{ padding: '32px 0' }} data-testid="loyalty-card-canvas">
        <EmptyPanel Icon={isLoading ? Loader2 : Star} title="Loyalty card"
          hint={isLoading ? 'Loading the programme…' : 'Hidden on the website: switch loyalty and its web app on (Loyalty page, Programme).'} />
      </section>
    )
  }
  const colours = site?.theme?.colors || {}
  const hexOf = v => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? v : colours[v === 'background' ? 'background' : v] || (v === 'primary' ? '#630812' : null))
  const accent = data.accent || 'primary'
  const onAccent = hexLight(hexOf(accent)) ? '#111111' : '#ffffff'
  const card = t.card || { background: '#1f2937', text: '#ffffff', accent: '#ffffff' }
  const cardBg = data.card_bg ? promoColour(data.card_bg, card.background) : card.background
  const cardText = data.card_text ? promoColour(data.card_text, card.text) : data.card_bg ? (hexLight(hexOf(data.card_bg)) ? '#111111' : '#ffffff') : card.text
  const cardAccent = data.card_text || data.card_bg ? cardText : card.accent
  const panel = promoColour(data.panel || 'surface', 'var(--c-surface)')
  const btn = { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 10, background: promoColour(accent, 'var(--c-primary)'), color: onAccent, fontWeight: 600, fontSize: 15, marginTop: 14 }
  const box = { background: panel, border: '1px solid var(--c-border)', borderRadius: 14, padding: 16, margin: '14px 0' }
  const max = data.container === 'wide' ? 1100 : data.container === 'boxed' ? 780 : 520
  const heading = (data.heading || '').trim()
  const intro = (data.intro || '').trim()
  const how = data.show_how !== false ? teaserText(t) : ''
  // The Vouchers tab (gift vouchers step A2): on the site only while Gift vouchers are on.
  const vouchers = data.show_vouchers !== false && !!shop?.on
  const tabs = [['card', 'My card'], ...(data.show_history !== false ? [['h', 'History']] : []), ...(vouchers ? [['v', 'Vouchers']] : []), ...(data.show_settings !== false ? [['s', 'Settings']] : [])]
  const shownView = view === 'v' && !vouchers ? 'in' : view
  const onTab = shownView === 'v' ? 'v' : 'card'
  const sample = vouchers ? sampleVoucher() : null
  return (
    <section className="block" style={{ padding: '40px 0' }} data-testid="loyalty-card-canvas">
      <div style={{ ...innerContainerStyle('boxed', data.boxed_step), maxWidth: max, fontFamily: 'var(--f-body)', color: 'var(--c-text)' }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginBottom: 6 }}>
          {[['out', 'Signed out'], ['in', 'Signed in'], ...(vouchers ? [['v', 'Vouchers']] : [])].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setView(k)} aria-pressed={shownView === k} data-testid={'loyalty-card-view-' + k} className="touch-manipulation"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, minWidth: 48, fontSize: 13, padding: '0 14px', borderRadius: 999, border: '1px solid var(--c-border)', background: shownView === k ? 'var(--c-text)' : 'transparent', color: shownView === k ? 'var(--c-bg)' : 'inherit' }}>
              {l}
            </button>
          ))}
        </div>
        {(shownView === 'out' || heading) && (
          <h2 style={{ fontFamily: 'var(--f-heading)', fontSize: 'clamp(1.6rem, 4vw, 2.2rem)', margin: '12px 0 6px', color: 'inherit' }}>{heading || t.name}</h2>
        )}
        {shownView === 'out' ? (
          <>
            {intro ? <p style={{ color: 'var(--c-muted)', fontSize: 14 }}>{intro}</p> : how ? <p style={{ color: 'var(--c-muted)', fontSize: 14 }}>{how}</p> : null}
            <div style={box}>
              <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 10 }}>Join or sign in</div>
              <div style={{ color: 'var(--c-muted)', fontSize: 14 }}>We&apos;ll email you a 6-digit code. No password needed.</div>
              <div style={{ fontWeight: 600, fontSize: 14, margin: '12px 0 6px' }}>Email</div>
              <div style={{ minHeight: 48, border: '1px solid var(--c-border)', borderRadius: 10, background: '#fff' }} />
              <div style={btn}>Send me a code</div>
            </div>
          </>
        ) : (
          <>
            {tabs.length > 1 && (
              <div style={{ display: 'flex', gap: 6, marginTop: 14 }}>
                {tabs.map(([k, l]) => (
                  <div key={k} style={{ ...btn, marginTop: 0, flex: 1, minWidth: 0, padding: '0 6px', fontSize: 14, ...(k === onTab ? {} : { background: 'transparent', color: 'inherit', border: '1px solid var(--c-border)' }) }}>{l}</div>
                ))}
              </div>
            )}
            {shownView === 'v' ? (
              <div data-testid="loyalty-card-vouchers-sample">
                <div style={{ fontWeight: 700, fontSize: 17, margin: '16px 0 0' }}>Your gift vouchers</div>
                <div style={box}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                    <strong>Gift voucher</strong>
                    <span style={{ fontSize: 12, fontWeight: 700, borderRadius: 999, padding: '3px 10px', background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46' }}>{sample.status}</span>
                  </div>
                  <div style={{ fontSize: 28, fontWeight: 800, lineHeight: 1.1, margin: '8px 0 2px' }}>{sample.value}</div>
                  <div style={{ color: 'var(--c-muted)', fontSize: 14 }}>{sample.left}</div>
                  <div style={{ fontSize: 15, margin: '8px 0 4px' }}>{sample.expiry}</div>
                  <div style={btn}>Show code</div>
                  <div style={{ borderTop: '1px solid var(--c-border)', marginTop: 10, padding: '13px 0 0', fontSize: 14, fontWeight: 600 }}>&#9656; History</div>
                </div>
                <div style={box}>
                  <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 6 }}>Add a gift voucher</div>
                  <div style={{ color: 'var(--c-muted)', fontSize: 14 }}>For one sent to another email of yours: its code and the email it was sent to.</div>
                  <div style={btn}>Add it to my account</div>
                </div>
              </div>
            ) : (
            <>
            <div style={{ background: cardBg, color: cardText, borderRadius: 18, padding: 18, margin: '14px 0', boxShadow: '0 6px 22px rgba(0,0,0,.12)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <div><div style={{ fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: cardAccent, fontWeight: 700 }}>Member</div><div style={{ fontSize: 18, fontWeight: 700 }}>Sam Sample</div></div>
                {t.points && <div style={{ textAlign: 'right' }}><div style={{ fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: cardAccent, fontWeight: 700 }}>{t.points.label}</div><div style={{ fontSize: 34, fontWeight: 800, lineHeight: 1.05 }}>120</div></div>}
              </div>
              <div style={{ background: '#fff', borderRadius: 12, padding: 10, margin: '16px auto 6px', width: 'min(240px, 70%)' }} dangerouslySetInnerHTML={{ __html: SAMPLE_QR }} />
              <div style={{ textAlign: 'center', letterSpacing: 2, fontSize: 15, opacity: 0.9 }}>123 456 789</div>
            </div>
            {data.show_stamps !== false && t.stamp_cards.length > 0 && (
              <div style={box}>
                <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 10 }}>Stamp cards</div>
                {t.stamp_cards.slice(0, 2).map(c => (
                  <div key={c.id} style={{ marginBottom: 8 }}>
                    <strong>{c.name}</strong>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                      {Array.from({ length: Math.min(c.stamps_needed, 12) }, (_, i) => (
                        <span key={i} style={{ width: 30, height: 30, borderRadius: '50%', border: '2px solid ' + promoColour(accent, 'var(--c-primary)'), background: i < 3 ? promoColour(accent, 'var(--c-primary)') : 'transparent' }} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {data.show_rewards !== false && t.rewards.length > 0 && (
              <div style={box}>
                <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 10 }}>Rewards</div>
                {t.rewards.slice(0, 3).map(r => (
                  <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: '1px solid var(--c-border)' }}>
                    <span><strong>{r.name}</strong><br /><span style={{ color: 'var(--c-muted)', fontSize: 14 }}>{r.summary}</span></span>
                    <span style={{ fontSize: 12, fontWeight: 700 }}>{r.points_cost} {t.points ? t.points.label : 'points'}</span>
                  </div>
                ))}
              </div>
            )}
            </>
            )}
          </>
        )}
      </div>
    </section>
  )
}

// ── Menu (inline) ────────────────────────────────────────

export function MenuInlineCanvas({ data, onChange }) {
  const api = useApi()
  const { data: menu, isLoading } = useQuery({
    queryKey: ['menu', data.menu_id],
    queryFn:  () => api.get(`/menus/${data.menu_id}`),
    enabled:  !!data.menu_id,
    staleTime: 30_000,
  })
  // Only tags shown on menus, as on the site (migration 146).
  const shownTags = menu ? menuTags(menu.dietary_tags) : []
  const tagsByCode = Object.fromEntries(shownTags.map(t => [t.code, t]))

  // Layout — block override beats menu default. Capped at 4 to match SSR.
  const colOverride = typeof data.columns === 'number' ? data.columns : null
  const cols = menu
    ? Math.max(1, Math.min(4, colOverride || menu.print_columns || 3))
    : 1
  const direction       = data.direction === 'rows' ? 'rows' : 'columns'
  const showHeaders     = data.show_section_headers !== false
  const showSubheader   = data.show_subheader      !== false
  const showDishPhotos    = data.show_dish_photos    !== false
  const showSectionImages = data.show_section_images !== false
  const subheaderText   = (data.subheader_text || '').trim() || (menu && menu.tagline) || ''

  // Block-level filters — match the SSR partial exactly so the canvas
  // preview reflects what the live site will render.
  const sectionFilter = Array.isArray(data.section_ids) ? data.section_ids : []
  const itemFilter    = Array.isArray(data.item_ids)    ? data.item_ids    : []
  const hidePrices    = !!data.hide_prices
  // Per-menu toggles (Menu details > Settings) — must mirror menu_inline.eta
  // exactly, or the canvas preview shows variants/prices the live site
  // actually hides. hideZeroPriced only blanks the price text (label
  // stays); hideUnpriced drops the option row entirely.
  const hideZeroPriced = !!(menu && menu.hide_zero_priced_variants)
  const hideUnpriced   = !!(menu && menu.hide_unpriced_variants)
  const isUnpriced = p => p == null || Number(p) === 0
  const formatVariantPrice = p => (hideZeroPriced && Number(p) === 0) ? '' : formatPrice(p)
  const filteredSections = (menu?.sections || [])
    .filter(s => (s.visibility || 'show') === 'show')   // same as the site (migration 136)
    .filter(s => sectionFilter.length === 0 || sectionFilter.includes(s.id))
    .map(s => ({
      ...s,
      items: (s.items || []).filter(it => itemFilter.length === 0 || itemFilter.includes(it.id)),
    }))
    .filter(s => s.items.length > 0)
  // The allergen notice under the menu, as menu_inline.eta (migration 147).
  const key = menu ? allergenKey(menu.dietary_tags, filteredSections, menu.allergen_notice) : null
  const showNotice = data.show_allergen_notice !== false && !!key &&
    !!(key.title || key.body || key.tags.length || key.removable)

  const containerStyle = direction === 'rows'
    ? { display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: '36px 48px', alignItems: 'start' }
    : { columnCount: cols, columnGap: 48, columnFill: 'balance' }

  return (
    <section className="block" style={{ padding: '64px 0' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <BlockHeading data={data} onChange={onChange} />
        {!data.menu_id ? (
          <EmptyPanel Icon={BookOpen} title="Menu"
            hint="No menu picked."
            where="Pick a menu in the block settings" />
        ) : isLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 24, color: 'var(--c-muted)' }}>
            <Loader2 className="animate-spin" size={20} />
          </div>
        ) : !menu ? (
          <EmptyPanel Icon={BookOpen} title="Menu" hint="Menu not found." where="Check that the menu still exists" />
        ) : (
          <>
            {showSubheader && subheaderText && (
              <p style={{ textAlign: 'center', fontFamily: 'Caveat, var(--f-heading), cursive', fontSize: '1.3rem', color: 'var(--c-primary)', margin: '-16px 0 24px' }}>
                {subheaderText}
              </p>
            )}
            {menu.intro_line && (
              <p style={{ textAlign: 'center', color: 'var(--c-muted)', maxWidth: 640, margin: '0 auto 32px', fontSize: '0.95rem' }}>
                {menu.intro_line}
              </p>
            )}
            <div style={containerStyle}>
              {filteredSections.map(s => (
                <div key={s.id} style={{ breakInside: 'avoid', marginBottom: direction === 'rows' ? 0 : 36 }}>
                  {showHeaders && (
                    <h3 style={{
                      fontFamily: 'var(--f-heading)', color: 'var(--c-primary)',
                      fontSize: '1.2rem', fontWeight: 600,
                      paddingBottom: 8, borderBottom: '1px solid var(--c-border)',
                      margin: '0 0 16px', display: 'flex',
                      alignItems: 'baseline', justifyContent: 'space-between', gap: 12,
                    }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        {showSectionImages && s.image_url && (
                          <img src={s.image_url} alt="" style={{ width: '1.3em', height: '1.3em', objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />
                        )}
                        <span>{s.title}</span>
                      </span>
                      {s.subtitle && <span style={{ fontSize: '0.78rem', fontWeight: 400, color: 'var(--c-muted)', fontStyle: 'italic' }}>{s.subtitle}</span>}
                    </h3>
                  )}
                  {(s.items || []).map(item => {
                    // Same as menu_inline.eta: a combo shows its description and price only.
                    const combo = item.kind === 'combo' ? comboMenuPrice(item, menu) : null
                    const groups = combo ? [] : (item.variant_groups || [])
                      .map(g => hideUnpriced ? { ...g, options: (g.options || []).filter(v => !isUnpriced(v.price_pence)) } : g)
                      .filter(g => !hideUnpriced || (g.options && g.options.length))
                    const adhoc  = combo ? [] : hideUnpriced
                      ? (item.variants || []).filter(v => !isUnpriced(v.price_pence))
                      : (item.variants || [])
                    const hasVar = adhoc.length > 0 || groups.some(g => g.options?.length)
                    const price = combo ? combo.pence : item.price_pence
                    return (
                    <div key={item.id} style={{ padding: '10px 0', borderBottom: '1px dotted var(--c-border)' }}>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                        {showDishPhotos && item.image_url && (
                          <img src={item.image_url} alt=""
                            style={{ width: 52, height: 52, objectFit: 'cover', borderRadius: 8, flexShrink: 0, background: 'var(--c-surface)' }} />
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                        <div>
                          <span style={{ fontFamily: 'var(--f-heading)', fontSize: '1rem', fontWeight: 500 }}>
                            {item.name}
                          </span>
                          {item.native_name && (
                            <span style={{ fontStyle: 'italic', fontWeight: 300, color: 'var(--c-muted)', fontSize: '0.85rem', marginLeft: 6 }}>
                              {item.native_name}
                            </span>
                          )}
                          {(item.dietary || []).map(code => {
                            const tag = tagsByCode[code]
                            if (!tag) return null
                            // Same as menu_inline.eta: a removable allergen gets an asterisk.
                            const removable = isRemovable(item, code)
                            return (
                              <span key={code} title={removable ? `${tag.label} (${key.removable_note.toLowerCase()})` : tag.label} style={{
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                minWidth: 14, height: 14, padding: '0 4px', borderRadius: 3,
                                color: '#fff', fontSize: 9, fontWeight: 700, marginLeft: 3,
                                background: tag.colour,
                              }}>{tag.glyph}{removable && <span style={{ alignSelf: 'flex-start', fontSize: '.85em', marginLeft: 1 }}>*</span>}</span>
                            )
                          })}
                        </div>
                        {((!hidePrices && price != null && !hasVar) || item.calories != null) && (
                          <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {!hidePrices && price != null && !hasVar && (
                              <span style={{ fontFamily: 'var(--f-heading)', color: 'var(--c-primary)', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
                                {(combo?.from ? 'from ' : '') + formatPrice(price)}
                              </span>
                            )}
                            {item.calories != null && (
                              <div style={{ fontSize: '0.72rem', color: 'var(--c-muted)' }}>{item.calories} kcal</div>
                            )}
                          </div>
                        )}
                      </div>
                      {item.description && (
                        <p style={{ fontSize: '0.88rem', color: 'var(--c-muted)', margin: '4px 0 0', lineHeight: 1.45 }}>{item.description}</p>
                      )}
                      {groups.map(g => (
                        <div key={g.group_id || g.name}>
                          {g.name && (
                            <div style={{ fontSize: '0.72rem', letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-muted)', marginTop: 8 }}>
                              {g.name}
                            </div>
                          )}
                          {g.options?.length > 0 && (
                            !hidePrices ? (
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0 8px', marginTop: 2, fontSize: '0.88rem' }}>
                                {g.options.map((v, i) => (
                                  <div key={v.option_id || i} style={{ display: 'contents' }}>
                                    <span>{v.label}</span>
                                    <span style={{ fontFamily: 'var(--f-heading)', color: 'var(--c-primary)', fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                                      {formatVariantPrice(v.price_pence)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div style={{ marginTop: 2, fontSize: '0.88rem' }}>
                                {g.options.map(v => v.label).join(' · ')}
                              </div>
                            )
                          )}
                        </div>
                      ))}
                      {adhoc.length > 0 && (
                        !hidePrices ? (
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0 8px', marginTop: 6, fontSize: '0.88rem' }}>
                            {adhoc.map((v, i) => (
                              <div key={i} style={{ display: 'contents' }}>
                                <span>{v.label}</span>
                                <span style={{ fontFamily: 'var(--f-heading)', color: 'var(--c-primary)', fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                                  {formatVariantPrice(v.price_pence)}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div style={{ marginTop: 6, fontSize: '0.88rem' }}>
                            {adhoc.map(v => v.label).join(' · ')}
                          </div>
                        )
                      )}
                        </div>
                      </div>
                    </div>
                    )
                  })}
                </div>
              ))}
            </div>
            {showNotice ? (
              <div style={{ maxWidth: 720, margin: '32px auto 0', textAlign: 'center', fontSize: '0.85rem', color: 'var(--c-muted)', lineHeight: 1.5 }}>
                {key.title && (
                  <div style={{ fontFamily: 'var(--f-heading)', fontSize: '1rem', fontWeight: 500, color: 'var(--c-text)', marginBottom: 4 }}>{key.title}</div>
                )}
                {key.body && <p style={{ margin: '0 0 8px' }}>{key.body}</p>}
                {(key.tags.length > 0 || key.removable) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '6px 14px' }}>
                    {key.tags.map(t => (
                      <span key={t.code} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <span style={{
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                          minWidth: 14, height: 14, padding: '0 4px', borderRadius: 3,
                          color: '#fff', fontSize: 9, fontWeight: 700, background: t.colour,
                        }}>{t.glyph}</span>
                        {t.label}
                      </span>
                    ))}
                    {key.removable && <span>* {key.removable_note}</span>}
                  </div>
                )}
              </div>
            ) : key?.removable && (
              <p style={{ textAlign: 'center', marginTop: 24, fontSize: '0.85rem', color: 'var(--c-muted)' }}>* {key.removable_note}</p>
            )}
          </>
        )}
      </div>
    </section>
  )
}

// ── AI chat (migration 148) ──────────────────────────────────
// A still picture of the website chat (blocks/ai_chat.eta): the builder
// never talks to the AI. Says when the chat is switched off, since the
// block is then hidden on the live site.
export function AiChatCanvas({ data, onChange }) {
  const api = useApi()
  const { data: ai } = useQuery({ queryKey: ['ai-settings'], queryFn: () => api.get('/ai/settings'), staleTime: 30_000, retry: false })
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const accent = promoColour(data.accent || 'primary', 'var(--c-primary)')
  const off = ai && (!ai.settings?.guest_chat_enabled || !ai.chat_configured)
  const launcher = data.mode === 'launcher'
  const panel = (
    <div style={{ border: '1px solid var(--c-border, #e5e7eb)', borderRadius: 'var(--r-lg, 12px)', overflow: 'hidden', background: 'var(--c-bg, #fff)', maxWidth: launcher ? 380 : 'none', marginLeft: launcher ? 'auto' : 0 }}>
      {launcher && <div style={{ background: accent, color: '#fff', padding: '12px 14px', fontWeight: 600 }}>{(data.heading || '').trim() || (data.button_text || '').trim() || 'Chat with us'}</div>}
      <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10, fontSize: '.95rem' }}>
        <div style={{ alignSelf: 'flex-end', background: accent, color: '#fff', borderRadius: '14px 14px 4px 14px', padding: '8px 12px' }}>Table for 2 on Friday at 7?</div>
        <div>Friday at 19:00 is free. Check the details below and press Confirm.</div>
        <div style={{ border: '1px solid var(--c-border, #e5e7eb)', borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ padding: '8px 12px', fontWeight: 600, background: 'var(--c-surface, #f9fafb)' }}>Book this table?</div>
          <div style={{ padding: '8px 12px', fontSize: '.9rem' }}>Friday at 19:00 · 2 people</div>
          <div style={{ padding: '0 12px 12px' }}>
            <span style={{ display: 'block', textAlign: 'center', background: accent, color: '#fff', borderRadius: 8, padding: '12px 0', fontWeight: 600 }}>Confirm booking</span>
          </div>
        </div>
      </div>
      <div style={{ borderTop: '1px solid var(--c-border, #e5e7eb)', padding: 10, color: 'var(--c-muted, #6b7280)', fontSize: '.9rem' }}>Type a message</div>
    </div>
  )
  return (
    <section className="block" style={{ padding: '40px 0' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        {off && (
          <p style={{ fontSize: 13, background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e', borderRadius: 8, padding: '6px 10px', margin: '0 0 12px' }}>
            Hidden on the live site: {ai.chat_configured ? 'Chat on your website is switched off (Pepper page, Settings).' : 'the AI chat isn\'t set up on the server yet.'}
          </p>
        )}
        {launcher ? (
          <>
            <p style={{ fontSize: 13, color: 'var(--c-muted)', margin: '0 0 12px' }}>Shows as a round "{(data.button_text || '').trim() || 'Chat with us'}" button in the bottom corner of the screen; this is the chat it opens.</p>
            {panel}
          </>
        ) : (
          <>
            <InlineText as="h2" value={data.heading ?? ''} onChange={set('heading')} placeholder="Chat with us" style={{ margin: '0 0 6px' }} />
            <InlineText as="p" value={data.intro ?? ''} onChange={set('intro')} placeholder="Intro" style={{ margin: '0 0 16px', color: 'var(--c-muted)' }} />
            {panel}
          </>
        )}
      </div>
    </section>
  )
}
