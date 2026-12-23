// components/website-builder/ThemeColourPicker.jsx
//
// The colour field of the website's blocks: the brand's seven colours to tap,
// then any other colour. A brand colour is stored by its ROLE NAME (a
// string), any other as '#rrggbb'. SSR partials and canvas blocks resolve a
// role to var(--c-...) and pass a code through as it is.
//
// Why role names for brand picks: a new main colour on Brand & theme reaches
// every block by itself, and only colours of a block's own stay as they were.
//
// It looks as ColourPicker does (components/ColourPicker.jsx), which stores
// codes only.

import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { CodeBox, inkOn } from '@/components/ColourPicker'
import { BRAND_COLOURS } from '@/components/website/brandWords'

const HEX = /^#[0-9a-fA-F]{6}$/

/** The brand's colours: { key, label, hint }, in order. */
export const THEME_ROLES = BRAND_COLOURS

const ROLE_DEFAULTS = {
  primary:    '#630812',
  accent:     '#f4a7b9',
  background: '#ffffff',
  surface:    '#f9f6f1',
  text:       '#1a1a1a',
  muted:      '#666666',
  border:     '#e5e7eb',
}

/**
 * Resolve a role name (or a colour code) to a hex string using the supplied
 * theme. Used for swatch previews; SSR rendering uses var(--c-{role})
 * directly so no resolution is needed at render time.
 */
export function resolveRole(value, theme) {
  if (!value) return null
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value
  const colours = (theme && theme.colors) || {}
  return colours[value] || ROLE_DEFAULTS[value] || null
}

const swatchCls = on => cn('relative shrink-0 w-12 h-12 rounded-lg border border-black/20 touch-manipulation flex items-center justify-center overflow-hidden',
  on && 'ring-2 ring-foreground ring-offset-2')

function SwatchButton({ active, onClick, label, hint, background, ink }) {
  return (
    // kit-ok: a colour, tapped to use it
    <button type="button" onClick={onClick} title={hint ? label + '. ' + hint : label} aria-label={label} aria-pressed={!!active}
      className={swatchCls(active)} style={{ background }}>
      {active && <Check className="w-5 h-5" style={{ color: ink }} />}
    </button>
  )
}

/**
 * @param {string|null} value - role name ('primary'|'accent'|...), '#rrggbb', or ''/null = inherit
 * @param {(v: string) => void} onChange - new role name or colour code (or '' for none)
 * @param {boolean} allowNone - offer no colour of its own
 * @param {string} noneLabel - what that means here
 * @param {boolean} allowCustom - offer any other colour after the brand's
 */
export function ThemeColourPicker({ value, onChange, allowNone = true, noneLabel = 'As the brand has it', allowCustom = true }) {
  const api = useApi()
  const { data: tenantSite } = useQuery({
    queryKey: ['tenant-site'],
    queryFn:  () => api.get('/website/tenant-site'),
    staleTime: 60_000,
  })
  const colours = tenantSite?.theme?.colors || {}
  const custom = typeof value === 'string' && HEX.test(value)
  const role = THEME_ROLES.find(r => r.key === value)
  return (
    <div className="space-y-2" role="group">
      <div className="flex flex-wrap gap-1.5">
        {allowNone && (
          // Hatched: no colour of its own, rather than a pale one.
          <SwatchButton active={!value} onClick={() => onChange('')} label={noneLabel} ink="#1b2026"
            background="repeating-linear-gradient(45deg, #d4d8dd 0 4px, #f9fafb 4px 8px)" />
        )}
        {THEME_ROLES.map(r => {
          const hex = colours[r.key] || ROLE_DEFAULTS[r.key]
          return <SwatchButton key={r.key} active={value === r.key} onClick={() => onChange(r.key)} label={r.label} hint={r.hint} background={hex} ink={inkOn(hex)} />
        })}
        {allowCustom && (
          // The device's colour picker under a swatch: the rainbow until
          // another colour is in use, then that colour.
          <label title="Another colour" className={cn(swatchCls(custom), 'cursor-pointer focus-within:ring-2 focus-within:ring-primary/40')}
            style={{ background: custom ? value : 'conic-gradient(#ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)' }}>
            <input type="color" value={custom ? value.toLowerCase() : '#888888'} aria-label="Another colour"
              onChange={e => onChange(e.target.value.toLowerCase())}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
            {custom && <Check className="w-5 h-5 pointer-events-none" style={{ color: inkOn(value) }} />}
          </label>
        )}
      </div>
      {custom ? (
        <div className="flex flex-wrap items-center gap-2">
          <CodeBox value={value} label="Colour code" onChange={v => onChange(v)} className="w-28" />
          <span className="text-xs text-muted-foreground flex-1 min-w-[9rem]">Its own colour. It stays when the brand&apos;s colours change.</span>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{role ? role.label + ', from Brand & theme' : value || (allowNone ? noneLabel : '')}</p>
      )}
    </div>
  )
}
