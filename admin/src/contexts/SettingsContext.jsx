// src/contexts/SettingsContext.jsx
// The office's settings that every page draws with. The theme colour and the
// rail are the group's (GET /api/me office_look, migration 402): each shell
// hands them on with useGroupLook(me), and the last ones seen are kept in this
// browser only so the first paint has them. The status and timeline colours
// are this browser's own (localStorage).

import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { hexToHsl, isHex, officeColours, railColours } from '@/lib/officeColours'

export { hexToHsl }

const Ctx = createContext(null)

const STORAGE_KEY = 'maca_settings'
export const DEFAULT_THEME_HEX        = '#630812'
export const DEFAULT_TIMELINE_BG     = '#ffffff'
export const DEFAULT_GREY_COLOUR     = '#8c8c8c'
export const DEFAULT_START_LINE_COLOUR = '#630812'

export const DEFAULT_STATUS_COLOURS = {
  unconfirmed:     '#fed7aa',
  confirmed:       '#bfdbfe',
  reconfirmed:     '#c7d2fe',
  pending_payment: '#fde68a',
  arrived:         '#a5f3fc',
  seated:          '#86efac',
  checked_out:     '#e5e7eb',
  cancelled:       '#fca5a5',
  no_show:         '#d1d5db',
}

// Convert a hex colour + alpha to a CSS rgba() string.
// Used so stored hex colours can be applied with a specific opacity.
export function hexToRgba(hex, alpha = 1) {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return `rgba(140,140,140,${alpha})`
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${alpha})`
}

// ── Colour helpers ──────────────────────────────────────────────

// Pick white or near-black foreground based on luminance of the background hex.
function fgForHex(hex) {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return lum > 0.55 ? '224 14% 10%' : '0 0% 100%'
}

// Derive a darker border colour from a background hex by reducing HSL lightness ~30pp.
// Preserves hue and saturation so e.g. light blue → saturated blue.
export function deriveBorderFromBg(hex) {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return hex
  const r = parseInt(hex.slice(1, 3), 16) / 255
  const g = parseInt(hex.slice(3, 5), 16) / 255
  const b = parseInt(hex.slice(5, 7), 16) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  const delta = max - min
  let h = 0, s = 0
  if (delta > 0) {
    s = delta / (1 - Math.abs(2 * l - 1))
    if (max === r)      h = ((g - b) / delta) % 6
    else if (max === g) h = (b - r) / delta + 2
    else                h = (r - g) / delta + 4
    h *= 60; if (h < 0) h += 360
  }
  const newL = Math.max(0.05, l - 0.30)
  const c  = (1 - Math.abs(2 * newL - 1)) * s
  const x  = c * (1 - Math.abs((h / 60) % 2 - 1))
  const m  = newL - c / 2
  let rp = 0, gp = 0, bp = 0
  if      (h < 60)  { rp = c; gp = x; bp = 0 }
  else if (h < 120) { rp = x; gp = c; bp = 0 }
  else if (h < 180) { rp = 0; gp = c; bp = x }
  else if (h < 240) { rp = 0; gp = x; bp = c }
  else if (h < 300) { rp = x; gp = 0; bp = c }
  else              { rp = c; gp = 0; bp = x }
  return '#' + [rp + m, gp + m, bp + m]
    .map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0'))
    .join('')
}

// ── CSS variable application ────────────────────────────────────

export function applyTheme(hex, rail = 'colour') {
  const hsl = hexToHsl(hex)
  if (!hsl) return
  document.documentElement.style.setProperty('--primary', hsl)
  document.documentElement.style.setProperty('--primary-foreground', fgForHex(hex))
  // The office's own shades of it (lib/officeColours.js), read only under
  // :root[data-office] (index.css), so the phone app keeps its look.
  const c = officeColours(hex)
  for (const [name, value] of Object.entries({
    '--office-on-fill': hexToHsl(c.onFill), '--office-ink': hexToHsl(c.ink), '--office-ground': hexToHsl(c.ground),
    '--office-tile': hexToHsl(c.tile), '--office-line': hexToHsl(c.line), '--office-edge': hexToHsl(c.edge),
  })) document.documentElement.style.setProperty(name, value)
  document.documentElement.toggleAttribute('data-pale-theme', c.pale)
  look = { ...look, theme: hex, rail }
  applyRail()
}

// The rail needs both of the group's colours, and they arrive apart: the theme
// from the settings, the website's accent from GET /api/me.
let look = { theme: DEFAULT_THEME_HEX, accent: null, rail: 'colour' }
function applyRail() {
  const r = railColours(look.theme, look.accent, look.rail)
  for (const [name, value] of Object.entries({
    '--rail': r.rail, '--rail-words': r.onRail, '--rail-quiet': r.quiet, '--rail-hover': r.hover, '--rail-on': r.on, '--rail-on-words': r.onOn,
  })) document.documentElement.style.setProperty(name, value)
}

// Write --site-{role} CSS variables from the tenant's PUBLIC WEBSITE brand
// theme (tenant_site.theme.colors, via GET /api/me's `site_theme`). This is
// deliberately a separate namespace from --primary/--accent (the operator's
// own admin-portal colour pick in Settings, and the existing neutral
// hover-state --accent used by hover:bg-accent everywhere) — it exists so
// record-heavy admin pages (Cash Recon's section cards, etc.) can borrow the
// tenant's own brand colour for visual structure without repainting every
// hover surface in the app. `site_theme` always has a value (head.eta's own
// defaults) even for tenants who've never touched the Website builder.
export function applySiteTheme(siteTheme) {
  if (!siteTheme) return
  const root = document.documentElement.style
  for (const role of ['primary', 'accent', 'background', 'surface', 'text', 'muted', 'border']) {
    const hex = siteTheme[role]
    if (!/^#[0-9a-fA-F]{6}$/.test(hex || '')) continue
    root.setProperty(`--site-${role}`, hex)
    root.setProperty(`--site-${role}-fg`, `hsl(${fgForHex(hex)})`)
  }
  if (siteTheme.accent) root.setProperty('--site-accent-soft', hexToRgba(siteTheme.accent, 0.16))
  look = { ...look, accent: siteTheme.accent }
  applyRail()
}

// Write --status-{name}-bg and --status-{name}-bd CSS variables for each status.
// The CSS vars are consumed by .timeline-slot.{status} rules in index.css.
export function applyStatusColours(colours) {
  const root = document.documentElement.style
  for (const [status, bg] of Object.entries(colours)) {
    const key = status.replace(/_/g, '-')          // pending_payment → pending-payment
    root.setProperty(`--status-${key}-bg`, bg)
    root.setProperty(`--status-${key}-bd`, deriveBorderFromBg(bg))
  }
}

// ── Persistence ─────────────────────────────────────────────────

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {}
    return {
      themeHex:         s.themeHex         ?? DEFAULT_THEME_HEX,
      rail:             s.rail             ?? 'colour',
      statusColours:    { ...DEFAULT_STATUS_COLOURS, ...(s.statusColours ?? {}) },
      timelineBg:       s.timelineBg       ?? DEFAULT_TIMELINE_BG,
      greyColour:       s.greyColour       ?? DEFAULT_GREY_COLOUR,
      startLineColour:  s.startLineColour  ?? DEFAULT_START_LINE_COLOUR,
      showStartLine:          s.showStartLine          ?? true,
      headerBgStrips:         s.headerBgStrips         ?? false,
    }
  } catch {
    return {
      themeHex: DEFAULT_THEME_HEX, rail: 'colour', statusColours: DEFAULT_STATUS_COLOURS,
      timelineBg: DEFAULT_TIMELINE_BG, greyColour: DEFAULT_GREY_COLOUR,
      startLineColour: DEFAULT_START_LINE_COLOUR, showStartLine: true, headerBgStrips: false,
    }
  }
}

// ── Provider ────────────────────────────────────────────────────

export function SettingsProvider({ children }) {
  // Single state object avoids stale-closure issues in setters
  const [settings, setSettings] = useState(load)

  // Apply all customisations on first render (before any page visit)
  useEffect(() => {
    applyTheme(settings.themeHex, settings.rail)
    applyStatusColours(settings.statusColours)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Persist to localStorage and update state atomically
  function update(patch) {
    setSettings(prev => {
      const next = { ...prev, ...patch }
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch {}
      return next
    })
  }

  // The group's look, or a colour being tried on the Settings page.
  const setGroupLook = useCallback(({ colour, rail }) => {
    const hex = isHex(colour) ? colour : DEFAULT_THEME_HEX
    applyTheme(hex, rail)
    update({ themeHex: hex, rail })
  }, [])

  const setStatusColour = useCallback((status, hex) => {
    setSettings(prev => {
      const next = { ...prev, statusColours: { ...prev.statusColours, [status]: hex } }
      applyStatusColours(next.statusColours)
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch {}
      return next
    })
  }, [])

  const resetStatusColours = useCallback(() => {
    applyStatusColours(DEFAULT_STATUS_COLOURS)
    update({ statusColours: DEFAULT_STATUS_COLOURS })
  }, [])

  const setTimelineBg = useCallback((hex) => {
    update({ timelineBg: hex })
  }, [])

  const setGreyColour = useCallback((hex) => {
    update({ greyColour: hex })
  }, [])

  const setStartLineColour = useCallback((hex) => {
    update({ startLineColour: hex })
  }, [])

  const setShowStartLine = useCallback((val) => {
    update({ showStartLine: val })
  }, [])

  const setHeaderBgStrips = useCallback((val) => {
    update({ headerBgStrips: val })
  }, [])

  return (
    <Ctx.Provider value={{
      themeHex:                settings.themeHex,
      statusColours:           settings.statusColours,
      timelineBg:              settings.timelineBg,
      greyColour:              settings.greyColour,
      startLineColour:         settings.startLineColour,
      showStartLine:           settings.showStartLine,
      headerBgStrips:          settings.headerBgStrips,
      rail:                    settings.rail,
      setGroupLook,
      setStatusColour,
      resetStatusColours,
      setTimelineBg,
      setGreyColour,
      setStartLineColour,
      setShowStartLine,
      setHeaderBgStrips,
    }}>
      {children}
    </Ctx.Provider>
  )
}

export function useSettings() {
  return useContext(Ctx)
}

/** For a shell: draws the group's look as soon as GET /api/me says what it is. */
export function useGroupLook(me) {
  const { setGroupLook } = useSettings()
  const { colour, rail } = me?.office_look ?? {}
  useEffect(() => { if (rail) setGroupLook({ colour, rail }) }, [colour, rail, setGroupLook])
}
