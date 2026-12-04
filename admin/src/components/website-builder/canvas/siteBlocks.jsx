// canvas/siteBlocks.jsx
//
// React canvas mirrors of the six "site shell" / themed blocks. These
// match the corresponding Eta partials in api/src/views/site/blocks/
// so what the operator drags around in the admin matches what gets
// rendered to the live site. Inline edits use InlineText / InlineRichText
// where it makes sense; the rest of the controls live in the editor.

import { useEffect } from 'react'
import { InlineText }     from './InlineText'
import { InlineRichText } from './InlineRichText'
import { innerContainerStyle } from '../boxedLayout'
import { LiveBlockFrame, EmptyPanel } from './LiveBlockFrame'
import { Star } from 'lucide-react'

const FONT_WEIGHTS = {
  'Inter': '300;400;500;600;700;800', 'Fraunces': '300;400;500;600;700;800',
  'Caveat': '400;500;600;700', 'Playfair Display': '400;500;600;700;800',
  'Poppins': '300;400;500;600;700;800', 'Lora': '400;500;600;700',
  'Montserrat': '300;400;500;600;700;800', 'Roboto': '300;400;500;700',
  'Open Sans': '300;400;500;600;700;800', 'Source Sans Pro': '300;400;600;700',
  'Raleway': '300;400;500;600;700;800', 'Merriweather': '300;400;700;900',
  'Work Sans': '300;400;500;600;700;800', 'Karla': '300;400;500;600;700;800',
  'DM Sans': '400;500;700', 'DM Serif Display': '400',
  'Space Grotesk': '300;400;500;600;700', 'Manrope': '300;400;500;600;700;800',
  'Cormorant Garamond': '300;400;500;600;700', 'Libre Baskerville': '400;700',
  'Nunito': '300;400;500;600;700;800', 'Rubik': '300;400;500;600;700;800',
}

// Lazy-load a Google Font when the canvas mounts a block that uses it.
// One <link> per font name; subsequent uses reuse the same node.
const _loadedFonts = new Set()
function ensureGoogleFont(name) {
  if (!name || _loadedFonts.has(name)) return
  const weights = FONT_WEIGHTS[name] || '400;500;700'
  const link = document.createElement('link')
  link.rel  = 'stylesheet'
  link.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(name) + ':wght@' + weights + '&display=swap'
  link.dataset.macaFont = name
  document.head.appendChild(link)
  _loadedFonts.add(name)
}

const ASSETS = '/template-assets/onethai'

// Helper: pull tenant-site brand text + tagline + logo. Falls back to
// auto-derive from `it.config.site_name` etc. — same logic Eta uses.
function brandFrom(data, config) {
  const ts = config?.template_key !== undefined && config?.template_key !== null ? config : null
  return {
    siteName:    data.brand_text     || ts?.site_name || ts?.brand_name || '',
    subtitle:    data.brand_subtitle || ts?.tagline   || '',
    logoUrl:     ts?.logo_url || null,
  }
}

// ── Header ────────────────────────────────────────────────────

export function HeaderCanvas({ data, onChange, selected, config }) {
  const { siteName, subtitle, logoUrl } = brandFrom(data, config)
  const links = data.links || []
  const cta = data.cta || {}
  const setLinkLabel = (i, label) => {
    const next = links.slice(); next[i] = { ...next[i], label }
    onChange({ ...data, links: next })
  }

  return (
    <header style={{
      position: data.sticky !== false ? 'sticky' : 'static',
      top: 0, zIndex: 20,
      background: 'rgba(250, 246, 239, 0.92)',
      backdropFilter: 'blur(12px)',
      borderBottom: '1px solid var(--c-border)',
      padding: '14px 32px',
    }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 24, maxWidth: 'var(--cw, 1240px)', margin: '0 auto',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {data.show_logo !== false && logoUrl && (
            <img src={logoUrl} alt="" style={{ width: 56, height: 56, objectFit: 'contain' }} />
          )}
          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1 }}>
            <span style={{
              fontFamily: 'var(--f-heading), serif',
              fontWeight: 600, fontSize: '1.5rem',
              color: 'var(--c-primary)',
            }}>
              {siteName || 'Brand name'}
            </span>
            {subtitle && (
              <span style={{
                fontFamily: 'var(--f-body), sans-serif',
                textTransform: 'uppercase', letterSpacing: '0.3em',
                fontSize: '0.6rem', color: 'var(--c-muted)', marginTop: 4,
              }}>
                {subtitle}
              </span>
            )}
          </div>
        </div>
        <nav style={{ display: 'flex', gap: 28, alignItems: 'center' }}>
          {links.map((link, i) => (
            <InlineText key={i} as="span"
              value={link.label}
              onChange={(label) => setLinkLabel(i, label)}
              placeholder="Link"
              style={{ fontSize: 14, fontWeight: 500, color: 'var(--c-text)' }} />
          ))}
          {cta.show !== false && (
            <InlineText as="span"
              value={cta.text}
              onChange={(text) => onChange({ ...data, cta: { ...cta, text } })}
              placeholder="Book a Table"
              style={{
                background: 'var(--c-primary)', color: '#fff',
                padding: '10px 22px', borderRadius: 999,
                fontSize: 14, fontWeight: 500,
              }} />
          )}
        </nav>
      </div>
      {selected && (
        <div style={{
          position: 'absolute', bottom: -22, left: '50%', transform: 'translateX(-50%)',
          fontSize: 11, color: 'var(--c-muted)', background: 'rgba(0,0,0,0.04)',
          padding: '2px 8px', borderRadius: 4,
        }}>
          Header — {links.length} link{links.length === 1 ? '' : 's'} · open the block settings to add more
        </div>
      )}
    </header>
  )
}

// ── Footer ────────────────────────────────────────────────────

export function FooterCanvas({ data, onChange, config }) {
  const { siteName, subtitle, logoUrl } = brandFrom(data, config)
  const cols = data.columns || []
  const copyright = data.copyright_text || `© ${new Date().getFullYear()} ${siteName || 'Your brand'}.`
  // Mirrors footer.eta's ROLE_VAR map — 'background' role is --c-bg, not
  // --c-background (that var doesn't exist; head.eta only emits --c-bg).
  const ROLE_VAR = {
    primary: '--c-primary', accent: '--c-accent', background: '--c-bg',
    surface: '--c-surface', text: '--c-text', muted: '--c-muted', border: '--c-border',
  }
  const footerBg = /^#[0-9a-fA-F]{6}$/.test(data.bg_colour || '') ? data.bg_colour
    : ROLE_VAR[data.bg_colour] ? `var(${ROLE_VAR[data.bg_colour]})` : 'var(--c-bg, #faf6ef)'

  return (
    <footer style={{
      background: footerBg,
      padding: '64px 32px 30px',
      borderTop: '1px solid var(--c-border)',
    }}>
      <div style={{ maxWidth: 'var(--cw, 1240px)', margin: '0 auto' }}>
        <div style={{
          display: 'grid',
          gridTemplateColumns: data.show_brand_block === false
            ? `repeat(${Math.max(1, cols.length || 1)}, 1fr)`
            : `2fr ${cols.map(() => '1fr').join(' ') || '1fr'}`,
          gap: 48, marginBottom: 48,
        }}>
          {data.show_brand_block !== false && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'flex-start' }}>
              {logoUrl && <img src={logoUrl} alt="" style={{ width: 90, height: 90, objectFit: 'contain' }} />}
              <div style={{ fontFamily: 'var(--f-heading)', fontSize: 18, fontWeight: 700, color: 'var(--c-primary)' }}>
                {siteName || 'Brand name'}
              </div>
              {subtitle && <p style={{ color: 'var(--c-muted)', maxWidth: 320, fontStyle: 'italic', fontFamily: 'var(--f-heading)', margin: 0 }}>{subtitle}</p>}
            </div>
          )}

          {cols.map((col, ci) => (
            <div key={ci}>
              <h5 style={{
                color: 'var(--c-primary)', marginBottom: 14,
                fontFamily: 'var(--f-body)', textTransform: 'uppercase',
                letterSpacing: '0.18em', fontSize: '0.72rem', fontWeight: 500,
              }}>{col.title || 'Column title'}</h5>
              {(col.items || []).map((it, ii) => (
                <div key={ii} style={{ marginBottom: 8, color: 'var(--c-text)', fontSize: '0.92rem' }}>
                  {it.label || <span style={{ color: 'var(--c-muted)' }}>(empty)</span>}
                </div>
              ))}
            </div>
          ))}
        </div>

        <div style={{
          paddingTop: 24, borderTop: '1px solid var(--c-border)',
          fontSize: 13, color: 'var(--c-muted)',
          display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
        }}>
          <span>{copyright}</span>
          {data.show_legal_links !== false && (
            <span style={{ display: 'flex', gap: 14 }}>
              <span>Terms</span><span>Privacy</span><span>Cookies</span>
            </span>
          )}
          {data.show_powered_by !== false && (
            <span style={{ fontFamily: 'var(--f-heading)' }}>Powered by Macaroonie</span>
          )}
        </div>
      </div>
    </footer>
  )
}

// ── Scrolling text ─────────────────────────────────────────────
//
// Loads its own Google Font in useEffect, then applies it directly to the
// scrolling band. No theme cascade, no fallbacks that drift to the body
// font. What the operator picks here is exactly what visitors see.

const SCROLL_SCALE_MAP = { sm: 1, base: 1.125, lg: 1.5, xl: 2, '2xl': 2.5, '3xl': 3.5 }
const ROLE_KEYS = ['primary','accent','background','surface','text','muted','border']

function resolveRoleOrHex(v) {
  if (!v) return null
  if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) return v
  if (ROLE_KEYS.indexOf(v) !== -1) return `var(--c-${v === 'background' ? 'bg' : v})`
  return null
}

export function ScrollingTextCanvas({ data }) {
  const items = (data.items || []).filter(x => x && String(x).trim() !== '')
  const fontName  = (data.font_family && data.font_family.trim()) || 'Caveat'
  const fontScale = SCROLL_SCALE_MAP[data.font_scale] || SCROLL_SCALE_MAP.lg
  const fontWeight= data.font_weight || 500
  const fontStyle = data.font_style === 'italic' ? 'italic' : 'normal'

  useEffect(() => { ensureGoogleFont(fontName) }, [fontName])

  // Backgrounds are theme roles only — matches scrolling_text.eta exactly.
  const bg = {
    primary: 'var(--c-primary)',
    accent:  'var(--c-accent)',
    surface: 'var(--c-surface)',
  }[data.bg_style || 'primary'] || 'var(--c-primary)'
  const fgPicked  = resolveRoleOrHex(data.text_colour)
  const fgDefault = data.bg_style === 'surface' ? 'var(--c-text)' : 'var(--c-background)'
  const fg = fgPicked || fgDefault

  const showSeparators = data.show_separators !== false
  const looped = items.length ? [...items, ...items] : []

  return (
    <div style={{
      background: bg, color: fg,
      padding: '18px 0', overflow: 'hidden',
      borderTop: '1px solid rgba(0,0,0,0.15)',
      borderBottom: '1px solid rgba(0,0,0,0.15)',
    }}>
      <div style={{
        display: 'flex', gap: 48, whiteSpace: 'nowrap',
        // !important is enforced server-side in the SSR partial; the canvas
        // relies on inline styles which already win over class-based rules.
        fontFamily: `"${fontName}", system-ui, sans-serif`,
        fontSize: `calc(var(--fs-base, 16px) * ${fontScale})`,
        fontWeight,
        fontStyle,
        paddingLeft: 32,
      }}>
        {looped.length === 0 ? (
          <span style={{ opacity: 0.6 }}>Add phrases in the block settings →</span>
        ) : looped.map((item, i) => (
          <span key={i} style={{ display: 'flex', alignItems: 'center', gap: 48 }}>
            {item}
            {showSeparators && <span style={{ width: 6, height: 6, background: 'currentColor', borderRadius: '50%', opacity: 0.7 }} />}
          </span>
        ))}
      </div>
    </div>
  )
}

// ── Story with stamp ──────────────────────────────────────────

export function StoryWithStampCanvas({ data, onChange, selected }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const showImage = data.image_side && data.image_side !== 'none' && data.image_url
  const cols = showImage ? '1fr 1.3fr' : '1fr'
  const imageOrder = data.image_side === 'right' ? 2 : 1

  return (
    <section className="block" style={{ padding: '110px 0', position: 'relative' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 80, alignItems: 'start' }}>
          {showImage && (
            <div style={{ order: imageOrder }}>
              <img src={data.image_url} alt="" style={{ width: '100%', borderRadius: 'var(--r-md, 8px)' }} />
            </div>
          )}
          <div style={{ order: imageOrder === 1 ? 2 : 1 }}>
            <InlineText as="h2"
              value={data.heading}
              onChange={set('heading')}
              placeholder="Story heading"
              style={{
                fontFamily: 'var(--f-heading)',
                fontSize: 'clamp(2rem, 4vw, 3rem)',
                fontWeight: 400, lineHeight: 1.05, letterSpacing: '-0.02em',
                color: 'var(--c-text)', marginBottom: 24,
              }} />
            <InlineRichText
              value={data.body_html}
              onChange={set('body_html')}
              placeholder="Tell your story…"
              className="prose"
              style={{ color: 'var(--c-muted)', lineHeight: 1.7, fontSize: '1.05rem' }} />
            {data.stamp_show !== false && (
              <div style={{
                display: 'inline-flex', alignItems: 'center', gap: 14, marginTop: 24,
                padding: '12px 22px', background: 'var(--c-surface)',
                border: '1px dashed var(--c-primary)', borderRadius: 999,
                color: 'var(--c-primary)',
                fontFamily: 'Caveat, var(--f-heading), cursive', fontSize: '1.4rem',
              }}>
                <span style={{
                  background: 'var(--c-primary)', color: '#fff',
                  width: 32, height: 32, borderRadius: '50%',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontFamily: 'var(--f-heading)', fontSize: '1rem', fontWeight: 500,
                }}>{data.stamp_number || '10'}</span>
                {data.stamp_label || 'years'}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

// ── Dish list ─────────────────────────────────────────────────

export function DishListCanvas({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const cols = data.columns || []
  const heatColors = { '●○○': 'var(--c-accent)', '●●○': '#dc6b00', '●●●': '#dc2626' }

  return (
    <section className="block" style={{ padding: '100px 0', background: 'var(--c-surface)' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <div style={{ marginBottom: 48 }}>
          <InlineText as="h2"
            value={data.heading}
            onChange={set('heading')}
            placeholder="A Taste of the Menu"
            style={{
              fontFamily: 'var(--f-heading)',
              fontSize: 'clamp(2rem, 4vw, 3rem)',
              fontWeight: 400, color: 'var(--c-primary)',
              marginBottom: 8,
            }} />
          {(data.subheading || true) && (
            <InlineText as="p"
              value={data.subheading}
              onChange={set('subheading')}
              placeholder="Optional subheading"
              style={{ color: 'var(--c-muted)', fontSize: '1.05rem', margin: 0 }} />
          )}
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${Math.max(1, cols.length || 1)}, 1fr)`,
          gap: '0 80px',
        }}>
          {cols.map((col, ci) => (
            <div key={ci}>
              <h3 style={{
                fontFamily: 'Caveat, var(--f-heading), cursive',
                fontWeight: 600, color: 'var(--c-primary)',
                fontSize: '1.7rem',
                paddingBottom: 14, marginBottom: 24,
                borderBottom: '1px solid var(--c-border)',
              }}>{col.title || 'Column'}</h3>
              {(col.dishes || []).map((dish, di) => (
                <div key={di} style={{
                  display: 'grid', gridTemplateColumns: 'auto 1fr auto',
                  alignItems: 'baseline', gap: 12, padding: '18px 0',
                  borderBottom: '1px dotted var(--c-border)',
                }}>
                  <div style={{ fontFamily: 'var(--f-heading)', fontSize: '1.1rem', fontWeight: 500 }}>
                    {dish.name || <span style={{ color: 'var(--c-muted)' }}>(unnamed dish)</span>}
                    {dish.thai && <span style={{ fontStyle: 'italic', fontWeight: 300, color: 'var(--c-muted)', fontSize: '0.9rem', marginLeft: 8 }}>{dish.thai}</span>}
                  </div>
                  {dish.heat ? <span style={{ color: heatColors[dish.heat] || 'var(--c-accent)', fontSize: '0.75rem', letterSpacing: '0.1em' }}>{dish.heat}</span> : <span />}
                  <div style={{ color: 'var(--c-primary)', fontWeight: 500, fontFamily: 'var(--f-heading)', fontVariantNumeric: 'tabular-nums' }}>{dish.price || ''}</div>
                  {dish.desc && <div style={{ gridColumn: '1 / -1', fontSize: '0.9rem', color: 'var(--c-muted)', marginTop: 4 }}>{dish.desc}</div>}
                </div>
              ))}
              {(col.dishes || []).length === 0 && (
                <p style={{ color: 'var(--c-muted)', fontSize: 13, fontStyle: 'italic' }}>
                  No dishes yet — add some in the block settings.
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

// ── Order options (takeaway / delivery cards) ────────────────

export function OrderOptionsCanvas({ data }) {
  const cards = data.cards || []
  const palettes = {
    dark:    { bg: '#1f1f1f',           fg: '#f5efe6',     card: 'rgba(245,239,230,0.05)', cardBd: 'rgba(245,239,230,0.15)', tag: 'var(--c-accent, #f5b8c0)', muted: 'rgba(245,239,230,0.65)', badgeBg: 'var(--c-accent, #f5b8c0)', badgeFg: 'var(--c-primary, #630812)' },
    primary: { bg: 'var(--c-primary)',  fg: '#fff',        card: 'rgba(255,255,255,0.06)', cardBd: 'rgba(255,255,255,0.18)', tag: 'var(--c-accent, #fff)',   muted: 'rgba(255,255,255,0.75)', badgeBg: '#fff',                  badgeFg: 'var(--c-primary, #630812)' },
    accent:  { bg: 'var(--c-accent)',   fg: '#fff',        card: 'rgba(255,255,255,0.08)', cardBd: 'rgba(255,255,255,0.2)',  tag: '#fff',                     muted: 'rgba(255,255,255,0.8)',  badgeBg: '#fff',                  badgeFg: 'var(--c-accent, #c9302c)' },
    surface: { bg: 'var(--c-surface)',  fg: 'var(--c-text)', card: 'var(--c-bg)',          cardBd: 'var(--c-border)',         tag: 'var(--c-primary)',         muted: 'var(--c-muted)',         badgeBg: 'var(--c-primary)',      badgeFg: '#fff' },
  }
  const p = palettes[data.bg_style || 'dark'] || palettes.dark

  return (
    <section className="block" style={{ padding: '100px 0', background: p.bg, color: p.fg, position: 'relative', overflow: 'hidden' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        {data.eyebrow_text && (
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 10,
            color: p.tag, marginBottom: 20,
            fontFamily: 'var(--f-body)', textTransform: 'uppercase',
            letterSpacing: '0.18em', fontSize: '0.72rem', fontWeight: 500,
          }}>{data.eyebrow_text}</div>
        )}
        {data.heading && (
          <h2 style={{
            fontFamily: 'var(--f-heading)', fontSize: 'clamp(2rem, 4vw, 3rem)',
            fontWeight: 400, letterSpacing: '-0.02em', lineHeight: 1.05,
            margin: '0 0 12px', color: p.fg,
          }}>{data.heading}</h2>
        )}
        {data.accent_text && (
          <p style={{
            fontFamily: 'Caveat, var(--f-heading), cursive',
            fontSize: 'clamp(1.6rem, 3vw, 2.4rem)',
            color: p.tag, margin: '0 0 24px', fontWeight: 500,
          }}>{data.accent_text}</p>
        )}
        {data.body_text && (
          <p style={{ color: p.muted, maxWidth: 560, margin: '0 0 50px' }}>
            {data.body_text}
          </p>
        )}

        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: 20, position: 'relative', zIndex: 1,
        }}>
          {cards.map((card, i) => (
            <div key={i} style={{
              background: p.card, border: `1px solid ${p.cardBd}`,
              padding: '32px 28px', borderRadius: 6,
              color: p.fg, display: 'block',
            }}>
              {(card.tag || card.badge) && (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 8,
                  fontSize: '0.7rem', textTransform: 'uppercase',
                  letterSpacing: '0.2em', color: p.tag, marginBottom: 18,
                }}>
                  {card.tag || ''}
                  {card.badge && (
                    <span style={{
                      display: 'inline-block', background: p.badgeBg, color: p.badgeFg,
                      fontSize: '0.68rem', padding: '3px 9px', borderRadius: 3,
                      letterSpacing: '0.05em', fontWeight: 600,
                    }}>{card.badge}</span>
                  )}
                </span>
              )}
              {card.title && (
                <h4 style={{
                  fontFamily: 'var(--f-heading)', fontSize: '1.5rem',
                  fontWeight: 500, margin: '0 0 8px', color: p.fg,
                }}>{card.title}</h4>
              )}
              {card.description && (
                <p style={{ fontSize: '0.88rem', color: p.muted, margin: '0 0 24px', lineHeight: 1.5 }}>
                  {card.description}
                </p>
              )}
              {card.cta_text && (
                <span style={{ fontSize: '0.85rem', display: 'inline-flex', alignItems: 'center', gap: 8, color: p.fg }}>
                  {card.cta_text} <span>→</span>
                </span>
              )}
            </div>
          ))}
          {cards.length === 0 && (
            <p style={{ color: p.muted, fontStyle: 'italic', fontSize: 13 }}>
              No cards yet — add some in the block settings.
            </p>
          )}
        </div>
      </div>
    </section>
  )
}

// ── Reviews band ──────────────────────────────────────────────

export function ReviewsBandCanvas({ data, config, selected, parentBlockId }) {
  // Reviews from the reviews list (source 'db'): the site renders the block
  // in a frame with the reviews it would show now.
  if (data.source === 'db') {
    return (
      <LiveBlockFrame type="reviews_band" title="Reviews" blockId={parentBlockId}
        data={data} config={config} selected={selected} minHeight={200} maxHeight={1400}
        note="The approved reviews this block shows on your site now." />
    )
  }
  const items = data.items || []
  // No reviews typed in: the site draws nothing (reviews_band.eta).
  if (items.length === 0) {
    return (
      <section className="block" style={{ padding: '24px 0' }}>
        <EmptyPanel Icon={Star} title="Reviews" hint="No reviews added yet."
          where="Add some in the block settings, or set Source to Live from review database" offSite />
      </section>
    )
  }
  const bgPalette = {
    primary: { bg: 'var(--c-primary)', fg: '#f5efe6', star: '#f5b8c0', divider: 'rgba(245,239,230,0.25)' },
    accent:  { bg: 'var(--c-accent)',  fg: '#fff',    star: '#fff7ed', divider: 'rgba(255,255,255,0.3)' },
    dark:    { bg: '#1f1f1f',           fg: '#f5f5f5', star: '#fbbf24', divider: 'rgba(245,245,245,0.2)' },
    surface: { bg: 'var(--c-surface)', fg: 'var(--c-text)', star: 'var(--c-primary)', divider: 'var(--c-border)' },
  }
  const palette = bgPalette[data.bg_style || 'primary'] || bgPalette.primary

  return (
    <section className="block" style={{ padding: '90px 0', background: palette.bg, color: palette.fg }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        {data.heading && (
          <h2 style={{ fontFamily: 'var(--f-heading)', textAlign: 'center', marginBottom: 40, color: palette.fg }}>
            {data.heading}
          </h2>
        )}
        <div style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${Math.max(1, Math.min(items.length || 1, 3))}, 1fr)`,
          gap: 40,
        }}>
          {items.map((r, i) => (
            <div key={i} style={{ borderLeft: `2px solid ${palette.divider}`, paddingLeft: 24 }}>
              <div style={{ color: palette.star, marginBottom: 14, letterSpacing: '0.15em', fontSize: '0.85rem' }}>
                {'★'.repeat(r.stars || 5)}
              </div>
              <p style={{ fontFamily: 'var(--f-heading)', fontStyle: 'italic', fontSize: '1.1rem', lineHeight: 1.5, marginBottom: 18 }}>
                {r.text || <span style={{ opacity: 0.5 }}>(empty review)</span>}
              </p>
              <p style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.15em', opacity: 0.75, margin: 0 }}>
                — {r.attr || 'Anonymous'}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
