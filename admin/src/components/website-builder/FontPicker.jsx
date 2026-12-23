// components/website-builder/FontPicker.jsx
//
// A font: the one in use, written in itself, and a window to pick another
// with the same words in each, so they can be compared. The group's own fonts
// (brand fonts, shared/brandFonts.js) come first, drawn through the
// @font-face rules useBrandFonts() puts on the page; ownFonts={false} leaves
// them out (a list that can't draw them).
//
// Google's fonts are loaded once per list, whichever picker asks first. The
// window is drawn in <body>: designers sit in fieldsets and scrolled panels.

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import { googleFontsUrl, fontStack } from '@shared/fonts.js'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/kit'
import { useBrandFonts } from './useBrandFonts'

const loaded = new Set()

// Font list and per-font weights live in shared/fonts.js (also used by the
// menu designer); googleFontsUrl() asks each font only for weights it has.
function ensureFontsLoaded(fonts) {
  const href = googleFontsUrl(fonts)
  if (!href || loaded.has(href)) return
  loaded.add(href)
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

const SAMPLE = 'Fresh food, made with care. £9.50'

export function FontPicker({ value, onChange, fonts, placeholder = 'Pick a font', ownFonts = true, label = 'Font' }) {
  const [open, setOpen] = useState(false)
  const { families } = useBrandFonts()
  const own = ownFonts ? families.filter(f => !fonts.includes(f)) : []
  const groups = [
    ...(own.length ? [{ label: 'Your own fonts', fonts: own }] : []),
    { label: own.length ? 'Other fonts' : null, fonts },
  ]
  useEffect(() => { ensureFontsLoaded(fonts) }, [fonts])

  return (
    <>
      {/* kit-ok: the font in use, written in itself: the whole box opens the list */}
      <button type="button" onClick={() => setOpen(true)} aria-label={label + ': ' + (value || placeholder)} data-testid="font-picker"
        className="w-full border rounded-lg px-3 bg-background text-left flex items-center justify-between gap-2 min-h-[48px] touch-manipulation hover:bg-muted disabled:opacity-60">
        <span className={cn('min-w-0 truncate text-lg', !value && 'text-sm text-muted-foreground')} style={value ? { fontFamily: fontStack(value) } : undefined}>{value || placeholder}</span>
        <ChevronDown className="w-4 h-4 shrink-0 text-muted-foreground" />
      </button>
      {open && createPortal(
        // Taps in it aren't taps on what the picker sits in.
        <div onClick={e => e.stopPropagation()}>
          <Modal title={label === 'Font' ? 'Pick a font' : label} onClose={() => setOpen(false)} dirty={false} testid="font-list">
            {groups.map(g => (
              <div key={g.label || 'all'} className="space-y-1">
                {g.label && <p className="text-sm font-semibold">{g.label}</p>}
                <div className="rounded-xl border divide-y overflow-hidden">
                  {g.fonts.map(font => (
                    // kit-ok: a font, the whole row is one tap target
                    <button key={font} type="button" aria-pressed={value === font} onClick={() => { onChange(font); setOpen(false) }}
                      className={cn('w-full px-4 py-2 min-h-[64px] text-left flex items-center gap-3 touch-manipulation hover:bg-muted', value === font && 'bg-muted')}>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs text-muted-foreground">{font}</span>
                        <span className="block truncate text-xl" style={{ fontFamily: fontStack(font) }}>{SAMPLE}</span>
                      </span>
                      {value === font && <Check className="w-5 h-5 shrink-0" aria-label="In use" />}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </Modal>
        </div>,
        document.body,
      )}
    </>
  )
}
