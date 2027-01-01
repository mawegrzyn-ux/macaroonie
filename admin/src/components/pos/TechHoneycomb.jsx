// src/components/pos/TechHoneycomb.jsx
//
// Device status as a honeycomb (28 Nov 2026), loaded only when it is shown
// (TechBoardSection.jsx, React.lazy): the hexagons drawn by shared/techHex.js
// from the tile model of shared/techBoard.js, the same drawing the menu
// screen Store status block uses. Each hexagon is a button (data-tile = the
// tile's key) of its own, kept by React by its key (honeycombParts()), so
// when the clock ticks only the words inside change and the keyboard focus
// stays on it; only the hexagon itself takes a tap. Tapping one opens
// TileSheet with its details and the link to where it is set up. FullBoard
// is the full screen view for a back office TV or tablet: the Fullscreen API
// on its own element, else a view over the whole window (iPhone and iPad
// Safari have no Fullscreen API for elements), dark, the venue's name and
// time, the platform's light, Escape or Close to leave. The details are the
// kit's drawer, drawn inside the full screen view when that is open: the
// focus goes back to the hexagon it came from.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { X, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn, Drawer, btnCls } from '@/components/kit'
import { honeycomb, fitSize, honeycombParts, legendHtml, markSvg, TECH_HEX_CSS } from '@shared/techHex.js'
import { TECH_KIND } from '@shared/techBoard.js'
import { Facts, ToneMark } from './deviceParts'
import { agoWords, boardSentence, tileFacts, tileNeeds, tileSays } from '@shared/deviceWords.js'

// The admin's colours for the labels around the hexagons (the fills are the
// states' own, shared/techHex.js HEX_COLOURS).
const ADMIN_CSS = `
.tech-hex { --hx-text: hsl(var(--foreground)); --hx-sub: hsl(var(--muted-foreground)); --hx-focus: hsl(var(--primary)); }
.tech-hex.is-dark { --hx-text: #e5e7eb; --hx-sub: #a3aebf; --hx-focus: #93c5fd; color: #e5e7eb; }
.tech-hex .hx-legend { font-size: 14px; }
.tech-full .hx-legend { font-size: clamp(14px, 1.1vw, 20px); }
/* Nothing under 13 px, however many hexagons there are. */
.tech-hex .hx-label { font-size: max(0.24em, 15px); max-height: none; }
.tech-hex .hx-badge { font-size: max(0.82em, 13px); }
.tech-hex .hx-name { font-size: max(0.2em, 13px); }
.tech-hex .hx-word { font-size: max(0.18em, 13px); }
.tech-hex .hx-seen { font-size: max(0.15em, 13px); max-width: 84%; }
.tech-hex .hx-health .hx-title { font-size: max(0.18em, 15px); }
.tech-hex .hx-health .hx-counts, .tech-hex .hx-health .hx-plat { font-size: max(0.13em, 13px); }
`
export function HexStyles() {
  return <style>{TECH_HEX_CSS + ADMIN_CSS}</style>
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]'
/** Keep Tab inside root (a dialog): from the last to the first and back, and in from outside. */
function trapTab(e, root) {
  if (e.key !== 'Tab' || !root) return
  const list = [...root.querySelectorAll(FOCUSABLE)].filter(el => el.tabIndex >= 0 && el.getClientRects().length)
  if (!list.length) return
  const first = list[0]
  const last = list[list.length - 1]
  const at = document.activeElement
  if (!root.contains(at)) { e.preventDefault(); (e.shiftKey ? last : first).focus() } else if (e.shiftKey && at === first) { e.preventDefault(); last.focus() } else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus() }
}

/** The size of an element, kept up to date. */
function useBox(ref) {
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const read = () => setBox(b => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }))
    read()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return box
}

/**
 * The hexagons. fit: fill the element (full screen; it needs a height);
 * else wrap at its width at a comfortable size (the page scrolls). On a
 * phone the groups wrap one to a row, so the hexagons grow to the width.
 */
export function Honeycomb({ model, now, selected, onOpen, fit = false, dark = false }) {
  const ref = useRef(null)
  const box = useBox(ref)
  const parts = useMemo(() => {
    if (!box.w || !model) return null
    const base = 78
    const layout = fit ? honeycomb(model, { aspect: box.w / Math.max(1, box.h) }) : honeycomb(model, { maxWidth: box.w / base })
    const size = fit ? fitSize(layout, box.w, box.h, 230) : Math.min(base, box.w / Math.max(1, layout.width))
    return honeycombParts(model, layout, { size, now, selected, dark })
  }, [model, box.w, box.h, fit, now, selected, dark])
  const onClick = e => {
    const el = e.target.closest('[data-tile]')
    if (!el || !ref.current?.contains(el)) return
    el.focus()   // Safari leaves a tapped button without it: the details give it back here
    onOpen(el.dataset.tile)
  }
  return (
    <div ref={ref} onClick={onClick} data-testid="tech-hex"
      className={cn('w-full flex justify-center', fit && 'h-full items-center overflow-hidden')}>
      {parts && (
        <div className={parts.cls} style={parts.style}>
          {parts.labels.map(l => <div key={l.key} className="hx-label" data-group={l.key} style={l.style} dangerouslySetInnerHTML={{ __html: l.html }} />)}
          {parts.tiles.map(t => (
            // kit-ok: a hexagon of the picture
            <button key={t.key} type="button" className={t.cls} data-tile={t.key} data-tone={t.tone} data-kind={t.kind || undefined} style={t.style}
              aria-label={t.label} aria-haspopup="dialog" aria-expanded={t.selected} dangerouslySetInnerHTML={{ __html: t.html }} />
          ))}
        </div>
      )}
    </div>
  )
}

/** What each ring and fill means: only the kinds the venue has. */
export function Legend({ model }) {
  return <div data-testid="tech-legend" dangerouslySetInnerHTML={{ __html: legendHtml(model) }} />
}

/** A state in its hexagon's own colour, with its mark. */
function ToneChip({ tone, children, className, style }) {
  const fill = { ok: 'bg-[#15803d] text-white', warn: 'bg-[#fbbf24] text-[#1c1917]', bad: 'bg-[#b91c1c] text-white', muted: 'bg-[#cbd5e1] text-[#1e293b]' }[tone]
  return (
    <span className={cn('inline-flex items-center gap-[0.4em] rounded-full px-[0.75em] py-[0.3em] text-sm font-semibold', fill, className)} style={style} data-tone={tone}>
      <span className="inline-flex w-[1.15em] h-[1.15em] [&>svg]:w-full [&>svg]:h-full [&>svg]:fill-none [&>svg]:stroke-current [&>svg]:[stroke-width:3]" dangerouslySetInnerHTML={{ __html: markSvg(tone, 'hx-chip') }} />
      {children}
    </span>
  )
}

const COUNTS = [['ok', 'Working'], ['bad', 'Not working'], ['warn', 'Need a look'], ['muted', 'Not linked or not checked']]

/** A tile's details, or the venue's health (key 'health'), in a drawer over the page or inside the full screen view. */
export function TileSheet({ openKey, model, now, onClose, onOpen }) {
  const health = openKey === 'health'
  const tile = health ? null : model?.tiles.find(t => t.key === openKey)
  if (!health && !tile) return null
  if (health) {
    const h = model.health
    return (
      <div data-testid="tech-sheet" className="text-foreground">
        <Drawer title="The whole venue" onClose={onClose} dirty={false}>
          <p className="text-sm">{boardSentence(model, now)}</p>
          <ul className="grid grid-cols-2 gap-2 text-sm">
            {COUNTS.map(([t, words]) => (
              <li key={t} className="rounded-xl bg-muted px-4 py-3"><span className="block text-xl font-bold tabular-nums">{h.counts[t]}</span>{words}</li>
            ))}
          </ul>
          {h.platform && <p className="flex items-center gap-2 text-sm font-semibold"><ToneMark tone={h.platform.tone} />{h.platform.text}.</p>}
          {model.attention.length > 0 && (
            <div>
              <p className="text-base font-semibold mb-2">Needs a look</p>
              <div className="rounded-xl border divide-y overflow-hidden">
                {model.attention.map(t => (
                  // kit-ok: a whole row that opens a device's details
                  <button key={t.key} type="button" onClick={() => onOpen(t.key)} className="block w-full text-left min-h-[52px] px-4 py-2 text-sm bg-background touch-manipulation hover:bg-muted">
                    <span className="font-semibold">{t.name}</span> {tileNeeds(t, now).does}.
                  </button>
                ))}
              </div>
            </div>
          )}
        </Drawer>
      </div>
    )
  }
  const kind = TECH_KIND[tile.kind]
  const need = tileNeeds(tile, now)
  return (
    <div data-testid="tech-sheet" className="text-foreground">
      <Drawer title={tile.name} subtitle={kind.one} onClose={onClose} dirty={false}
        footer={<><Link to={tile.link} onClick={onClose} data-testid="tech-sheet-link" className={btnCls('main')}>Open {kind.label}</Link><Btn onClick={onClose}>Close</Btn></>}>
        <div className="flex gap-3">
          <ToneMark tone={tile.tone} />
          <div className="text-sm min-w-0 break-words">
            <p className="font-semibold" data-testid="tech-sheet-status">{tileSays(tile, now)}</p>
            {need && <p>{need.todo}</p>}
          </div>
        </div>
        <Facts rows={tileFacts(tile, now).map(f => [f.label, f.value])} />
      </Drawer>
    </div>
  )
}

const ON_DARK = 'border-white/30 bg-transparent text-white hover:bg-white/10 office:hover:bg-white/10'

/** Today's time at the venue, HH:MM. */
function clock(now, tz) {
  try { return new Date(now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz || undefined }) } catch { return new Date(now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) }
}

/**
 * The board full screen. It asks the browser for full screen on its own
 * element; where that isn't offered it already covers the window. Leaving
 * full screen (Escape, the browser's own way out) or Close calls onClose.
 * A dialog: Close has the focus when it opens and Tab stays inside it.
 */
export function FullBoard({ model, now, venueName, timezone, checkedAt, fetching, onRefresh, onClose, openKey, setOpenKey, closeSheet, attention }) {
  const ref = useRef(null)
  const closeBtn = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const [time, setTime] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setTime(Date.now()), 10_000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    const el = ref.current
    let entered = false
    const onChange = () => {
      if (document.fullscreenElement === el) entered = true
      else if (entered) { entered = false; closeRef.current() }
    }
    document.addEventListener('fullscreenchange', onChange)
    if (el?.requestFullscreen) el.requestFullscreen().catch(() => { /* not allowed here: the window-sized view stays */ })
    // The focus goes into the view (the page behind it is covered, or not drawn at all in full screen).
    closeBtn.current?.focus()
    const onKey = e => {
      if (e.key === 'Escape' && !e.defaultPrevented) closeRef.current()
      // A tile's details keep the Tab themselves; else Tab stays in the view.
      else if (!e.defaultPrevented && !el?.querySelector('[data-testid="tech-sheet"]')) trapTab(e, el)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      window.removeEventListener('keydown', onKey)
      if (document.fullscreenElement === el) document.exitFullscreen().catch(() => {})
    }
  }, [])
  const p = model?.health.platform
  return (
    // kit-ok: the picture on a whole TV, not a window over the page
    <div ref={ref} className="tech-full tech-hex is-dark fixed inset-0 z-[60] flex flex-col overflow-hidden" style={{ background: '#0b1220', color: '#e5e7eb' }}
      data-testid="tech-full" role="dialog" aria-modal="true" aria-label="Device status, full screen">
      <HexStyles />
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 px-[2vw] py-[1.2vh] border-b border-white/10">
        <div className="min-w-0">
          <h2 className="font-bold leading-tight" style={{ fontSize: 'clamp(20px, 2.2vw, 44px)' }}>{venueName || 'Device status'}</h2>
          <p className="text-[#a3aebf]" style={{ fontSize: 'clamp(13px, 0.95vw, 18px)' }}>Checked {agoWords(checkedAt, now)}, and again every 30 seconds.</p>
        </div>
        <span className="font-bold tabular-nums" style={{ fontSize: 'clamp(22px, 2.6vw, 52px)' }} data-testid="tech-full-clock">{clock(time, timezone)}</span>
        {p && (
          <span className="inline-flex items-center gap-2 font-semibold" data-testid="tech-full-platform">
            {/* The chip's own size, so it grows on a TV as the rest of the header does. */}
            <ToneChip tone={p.tone} style={{ fontSize: 'clamp(13px, 1.1vw, 22px)' }}>Macaroonie {p.word.toLowerCase()}</ToneChip>
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <Btn onClick={onRefresh} disabled={fetching} title="Check now" className={cn(ON_DARK, 'w-12 px-0')}><RefreshCw className={cn('w-5 h-5', fetching && 'animate-spin')} /></Btn>
          <Btn ref={closeBtn} onClick={onClose} data-testid="tech-full-close" className={ON_DARK}><X className="w-5 h-5" /> Close</Btn>
        </div>
      </header>
      {/* Not a <main>: the shell's own main holds the page. */}
      <div className="flex-1 min-h-0 px-[2vw] py-[2vh]">
        <Honeycomb model={model} now={now} fit dark selected={openKey} onOpen={setOpenKey} />
      </div>
      <footer className="px-[2vw] pb-[1.6vh] space-y-2">
        {attention}
        <Legend model={model} />
      </footer>
      <TileSheet openKey={openKey} model={model} now={now} onClose={closeSheet} onOpen={setOpenKey} />
    </div>
  )
}

/** The honeycomb on the page: the hexagons and the key. */
export default function HexBoard({ model, now, openKey, setOpenKey, dark }) {
  return (
    <div className={cn('tech-hex rounded-xl border overflow-hidden', dark ? 'is-dark' : 'bg-background')}
      style={dark ? { background: '#0f172a', borderColor: '#1e293b' } : undefined} data-testid="tech-hex-board" data-theme={dark ? 'dark' : 'light'}>
      <HexStyles />
      <div className="px-3 sm:px-4 pt-4 pb-4">
        <Honeycomb model={model} now={now} dark={dark} selected={openKey} onOpen={setOpenKey} />
      </div>
      <div className={cn('px-4 py-3 border-t', dark ? 'border-white/10' : '')}>
        <Legend model={model} />
      </div>
    </div>
  )
}
