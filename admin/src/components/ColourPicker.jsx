// The office's one colour field, for builders that store a colour code (menu
// screen boards, kiosk designs, tag colours, Brand & theme): the colour in
// use as a swatch that opens the device's own picker, its name, the code for
// those who have one, and the group's website colours to tap. Background
// fields can also offer See-through (`clear`), stored as the word
// 'transparent'. `warning` says when words won't be readable on it.
//
// The website builder stores theme role names instead and uses
// ThemeColourPicker (website-builder/ThemeColourPicker.jsx), which looks the
// same and has its own colour too.
//
// Every target is 48 px (design rule 1); `size` is taken and changes nothing.
//
// themeSwatches={false} leaves the website's colours out, for a page that
// offers the brand's colours its own way (Brand & theme itself; the email
// designer's colour tokens, which follow the brand where a fixed code wouldn't).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, inputCls } from '@/components/kit'
import { BRAND_COLOURS } from '@/components/website/brandWords'

/** The brand's colours, [key, name], in order. */
export const THEME_COLOUR_ROLES = BRAND_COLOURS.map(c => [c.key, c.label])

const HEX = /^#[0-9a-f]{6}$/i

/** The website theme's colours (GET /api/me's site_theme), one swatch per distinct colour. */
export function useThemeColours() {
  const api = useApi()
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const theme = me?.site_theme
  return useMemo(() => {
    const seen = new Set()
    const out = []
    for (const [key, label] of THEME_COLOUR_ROLES) {
      const hex = HEX.test(theme?.[key] || '') ? theme[key].toLowerCase() : null
      if (!hex || seen.has(hex)) continue
      seen.add(hex)
      out.push({ key, label, hex })
    }
    return out
  }, [theme])
}

/** Black or white, whichever reads better on the colour. */
export function inkOn(hex) {
  if (!HEX.test(hex || '')) return '#000000'
  const n = parseInt(hex.slice(1), 16)
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.6 ? '#000000' : '#ffffff'
}

const swatchCls = active => cn('relative shrink-0 w-12 h-12 rounded-lg border border-black/20 touch-manipulation flex items-center justify-center disabled:opacity-60',
  active && 'ring-2 ring-foreground ring-offset-2')

/** One colour to tap; ticked when it is the one in use. `size` is taken and changes nothing. */
export function Swatch({ hex, label, active, onClick, disabled }) {
  return (
    // kit-ok: a colour, tapped to use it
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={!!active}
      aria-label={label + ' ' + hex} title={label + ' (' + hex + ')'} className={swatchCls(active)} style={{ background: hex }}>
      {active && <Check className="w-5 h-5" style={{ color: inkOn(hex) }} />}
    </button>
  )
}

export const CLEAR = 'transparent'

/** A checkerboard: what a see-through colour looks like on a swatch. */
export const CHECKER = 'repeating-conic-gradient(#d4d4d4 0% 25%, #ffffff 0% 50%) 50% / 10px 10px'

/** The See-through swatch. */
export function ClearSwatch({ active, onClick, disabled, label = 'See-through' }) {
  return (
    // kit-ok: a colour, tapped to use it
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={!!active}
      aria-label={label} title={label + ' (no colour: what is behind shows)'} data-testid="colour-clear"
      className={swatchCls(active)} style={{ background: CHECKER }}>
      {active && <Check className="w-5 h-5 text-black" />}
    </button>
  )
}

/** The colour in use, as a swatch with the device's own picker under it. No colour yet: a checkerboard, or `fallback`. */
export function ColourWell({ value, fallback, label, onChange, disabled, clear }) {
  const hex = HEX.test(value || '') ? value.toLowerCase() : HEX.test(fallback || '') ? fallback.toLowerCase() : null
  return (
    <span className={cn('relative shrink-0 w-12 h-12 rounded-lg border border-black/20 overflow-hidden focus-within:ring-2 focus-within:ring-primary/40', disabled && 'opacity-60')}
      style={{ background: clear || !hex ? CHECKER : hex }}>
      <input type="color" value={hex || '#000000'} disabled={disabled} aria-label={label} title={label}
        onChange={e => onChange(e.target.value.toLowerCase())}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer touch-manipulation disabled:cursor-default" />
    </span>
  )
}

/** A colour's code, for those who have one: a wrong or half-typed one says so and changes nothing. */
export function CodeBox({ value, label, placeholder = '#000000', optional, clear, disabled, onChange, className }) {
  const [text, setText] = useState(null)   // what is being typed, or null
  const typed = (text ?? '').trim()
  const wrong = text !== null && typed !== '' && !HEX.test(typed) && !/^#?[0-9a-f]{0,5}$/i.test(typed) && !(clear && CLEAR.startsWith(typed.toLowerCase()))
  // Pasted without its #, as many brand guides write it.
  const codeOf = t => (/^[0-9a-f]{6}$/i.test(t) ? '#' + t : t).toLowerCase()
  return (
    <span className={cn('min-w-0', className)}>
      <input value={text ?? (value || '')} disabled={disabled} maxLength={clear ? 11 : 7} spellCheck={false} autoComplete="off"
        placeholder={placeholder} aria-label={label} aria-invalid={wrong}
        onFocus={() => setText(value || '')} onBlur={() => setText(null)}
        onChange={e => {
          const t = e.target.value.trim()
          setText(t)
          if (HEX.test(codeOf(t))) onChange(codeOf(t))
          else if (clear && t.toLowerCase() === CLEAR) onChange(CLEAR)
          else if (!t && optional) onChange(null)
        }}
        className={cn(inputCls, 'tabular-nums px-2.5')} />
      {wrong && <span className="block text-xs text-red-700 mt-1" role="alert">A code is # and six letters or digits, like #630812.</span>}
    </span>
  )
}

/**
 * @param value     '#rrggbb', 'transparent' (with `clear`), or null / '' when optional and not set
 * @param optional  allow no colour (shows `placeholder` and a button back to none)
 * @param fallback  with `optional`: the colour in use while none is set (shown on the swatch)
 * @param clear     offer See-through (a background with nothing in it)
 * @param hint      what the colour is for, under its name
 * @param warning   why words won't be readable with it, in words
 * @param themeSwatches  false: none of the website's colours to tap
 */
export function ColourPicker({ label, value, onChange, optional = false, placeholder = 'Not set', fallback = null, disabled = false, clear = false, testId, themeSwatches = true, hint, warning }) {
  const themeColours = useThemeColours()
  const theme = themeSwatches ? themeColours : []
  const isClear = clear && value === CLEAR
  const current = HEX.test(value || '') ? value.toLowerCase() : ''
  return (
    <div data-testid={testId} role="group" aria-label={label || 'Colour'}>
      {label && <p className="text-sm font-medium mb-1">{label}{hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}</p>}
      <div className="flex items-start gap-2">
        <ColourWell value={current} fallback={fallback} clear={isClear} disabled={disabled} onChange={onChange}
          label={(label ? label + ': ' : '') + 'pick any colour'} />
        <CodeBox value={value} label={(label || 'Colour') + ' code'} optional={optional} clear={clear} disabled={disabled} onChange={onChange}
          placeholder={optional ? placeholder : '#000000'} className="flex-1 max-w-[12rem]" />
        {optional && value && !disabled && <Btn className="px-3" onClick={() => onChange(null)}>Reset</Btn>}
      </div>
      {(theme.length > 0 || clear) && (
        <div className="flex flex-wrap gap-1.5 mt-2" role="group" aria-label={(label ? label + ': ' : '') + 'your website\'s colours'}>
          {clear && <ClearSwatch active={isClear} disabled={disabled} onClick={() => onChange(CLEAR)} />}
          {theme.map(s => (
            <Swatch key={s.key} hex={s.hex} label={s.label} active={current === s.hex} disabled={disabled} onClick={() => onChange(s.hex)} />
          ))}
        </div>
      )}
      {warning && <p className="text-xs text-amber-800 mt-1.5" role="status">{warning}</p>}
    </div>
  )
}

/**
 * A toolbar button that opens the same choice in a small panel (a rich
 * text editor's text colour): theme swatches, a custom colour, and
 * optionally back to the default.
 */
export function ColourMenuButton({ title = 'Text colour', onPick, onClear, clearLabel = 'Default colour', align = 'left', className, children }) {
  const theme = useThemeColours()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const down = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    // First, and as answered: a window it sits in stays open.
    const key = e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setOpen(false) } }
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key, true) }
  }, [open])
  const pick = hex => { onPick(hex); setOpen(false) }
  return (
    <span ref={ref} className="relative inline-flex">
      {/* kit-ok: a toolbar's own key, drawn by the toolbar (className) */}
      <button type="button" title={title} aria-label={title} aria-expanded={open} onClick={() => setOpen(o => !o)}
        className={cn('touch-manipulation', className)}>
        {children}
      </button>
      {open && (
        <div role="dialog" aria-label={title}
          className={cn('absolute z-30 top-full mt-1 w-[248px] rounded-lg border bg-background shadow-lg p-3 space-y-2', align === 'right' ? 'right-0' : 'left-0')}>
          {theme.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Your website's colours">
              {theme.map(s => <Swatch key={s.key} hex={s.hex} label={s.label} onClick={() => pick(s.hex)} />)}
            </div>
          )}
          <label className="flex items-center gap-2 text-sm cursor-pointer min-h-[48px]">
            <input type="color" defaultValue="#000000" onChange={e => onPick(e.target.value.toLowerCase())}
              className="w-12 h-12 rounded-lg border bg-background p-1 cursor-pointer touch-manipulation" />
            Pick any colour
          </label>
          {onClear && <Btn className="w-full" onClick={() => { onClear(); setOpen(false) }}>{clearLabel}</Btn>}
        </div>
      )}
    </span>
  )
}
