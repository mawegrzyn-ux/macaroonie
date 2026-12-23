// The brand as the website draws it, small: the bar at the top with the logo,
// name and tagline, a banner, words on the page and on a card, and the foot.
// Plain divs with the theme's values, no iframe, so it changes as you type.
// Its values are the site's own (api/src/views/site/shared/head.eta): headings
// in the main colour, white words on buttons.

import { useFontLink } from '@/components/themes/ThemeMaker'
import { useBrandFonts } from '@/components/website-builder/useBrandFonts'
import { googleFontsUrl, themeFonts, fontStack } from '@shared/fonts.js'

export function BrandPreview({ theme: t, name, tagline, logo, className }) {
  const accent = themeFonts(t.typography).accent
  useBrandFonts()   // the group's own fonts, on the page
  useFontLink(googleFontsUrl([t.typography.heading_font, t.typography.body_font, accent]))
  const c = t.colors
  const heading = { fontFamily: fontStack(t.typography.heading_font), fontWeight: t.typography.heading_weight, lineHeight: 1.15 }
  const size = t.typography.base_size_px, up = n => Math.round(size * t.typography.heading_scale ** n)
  const button = {
    display: 'inline-block', padding: Math.round(t.buttons.padding_y_px * 0.75) + 'px ' + Math.round(t.buttons.padding_x_px * 0.75) + 'px',
    borderRadius: t.buttons.radius_px, fontWeight: t.buttons.weight, fontSize: Math.max(13, size - 2),
  }
  return (
    <div className={className} data-testid="theme-preview" aria-label="How the website looks with this brand" role="img">
      <div className="overflow-hidden" style={{
        background: c.background, color: c.text, border: '1px solid ' + c.border, borderRadius: 16,
        fontFamily: fontStack(t.typography.body_font), fontSize: size, lineHeight: t.typography.line_height,
        ...(c.background_image ? { backgroundImage: 'url("' + String(c.background_image).replace(/"/g, '%22') + '")', backgroundSize: 'cover' } : {}),
      }}>
        <div className="flex items-center gap-2 px-4 py-3" style={{ borderBottom: '1px solid ' + c.border, background: c.background }}>
          {logo && <img src={logo} alt="" className="max-w-[45%] object-contain" style={{ height: Math.min(48, t.logo.height_px) }} />}
          {(!logo || t.logo.show_name_beside) && <span className="min-w-0 truncate" style={{ ...heading, color: c.primary, fontSize: size + 2 }}>{name}</span>}
        </div>
        <div className="px-4 py-6" style={{ background: 'linear-gradient(135deg, ' + c.primary + ', ' + c.accent + ')', color: '#ffffff' }}>
          <p className="break-words" style={{ ...heading, fontSize: up(3) }}>{name}</p>
          <p data-testid="theme-preview-accent" style={{ fontFamily: fontStack(accent), fontSize: 22, fontWeight: 600 }}>made with care</p>
          {tagline && <p className="mt-1 break-words">{tagline}</p>}
          <span className="mt-3" style={{ ...button, background: c.primary, color: '#ffffff', border: '1px solid rgba(255, 255, 255, 0.6)' }}>Book a table</span>
        </div>
        <div className="px-4 py-4 space-y-3">
          <p style={{ ...heading, color: c.primary, fontSize: up(1) }}>About us</p>
          <p>Seasonal food, served all day. <span style={{ color: c.primary, textDecoration: 'underline' }}>See the menu</span></p>
          <div className="p-3" style={{ background: c.surface, border: '1px solid ' + c.border, borderRadius: t.radii.md_px }}>
            <p style={{ ...heading, fontSize: size + 1 }}>Today&apos;s special</p>
            <p style={{ color: c.muted, fontSize: Math.max(13, size - 2) }}>Until it runs out</p>
          </div>
          <span style={{ ...button, background: c.primary, color: '#ffffff' }}>Order online</span>
        </div>
      </div>
    </div>
  )
}
