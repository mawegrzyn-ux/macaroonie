// src/components/screens/shared.jsx
//
// Pieces the digital signage pages and the board designer share (migration 166):
// the board renderer's styles and fonts, a scaled board preview, the menu
// data boards read, a venue's kit for Store status blocks
// (usePreviewTech(), 28 Nov 2026), and small form helpers. The renderer
// itself is shared/screenLayout.js, the same file the screens' player runs.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ColourPicker } from '@/components/ColourPicker'
import { useOfficeVenue } from '@/components/layout/venue'
import { errorText, inputCls } from '@/components/kit'
import { SCREEN_LAYOUT_CSS, boardContext, renderBoardHtml, screenFontsUrl, boardFonts, blockTech, wallRegion } from '@shared/screenLayout.js'
import { nextTileChange } from '@shared/techBoard.js'

export { errorText }

// The renderer's CSS, once, while any board is on the page.
let cssUsers = 0
let cssEl = null
export function useScreenCss() {
  useEffect(() => {
    cssUsers++
    if (!cssEl) {
      cssEl = document.createElement('style')
      cssEl.dataset.screenLayout = '1'
      cssEl.textContent = SCREEN_LAYOUT_CSS
      document.head.appendChild(cssEl)
    }
    return () => {
      cssUsers--
      if (!cssUsers && cssEl) { cssEl.remove(); cssEl = null }
    }
  }, [])
}

// Google Fonts for these boards (one stylesheet, kept while the page is open).
// `onLoaded` runs once the browser has the fonts, for re-measuring.
export function useBoardFonts(layouts, onLoaded) {
  const url = useMemo(() => screenFontsUrl([...new Set((layouts || []).flatMap(l => boardFonts(l)))]), [layouts])
  const cb = useRef(onLoaded)
  cb.current = onLoaded
  useEffect(() => {
    if (!url) return
    let link = document.querySelector(`link[data-screen-fonts="${CSS.escape(url)}"]`)
    if (!link) {
      link = document.createElement('link')
      link.rel = 'stylesheet'; link.href = url; link.dataset.screenFonts = url
      document.head.appendChild(link)
    }
    const done = () => document.fonts?.ready?.then(() => cb.current?.())
    link.addEventListener('load', done)
    done()
    return () => link.removeEventListener('load', done)
  }, [url])
}

/** Menus, tags, allergen notice and (for a venue) sold out dishes, as boards read them. */
export function useScreenData({ version = 'live', venueId = '' } = {}) {
  const api = useApi()
  return useQuery({
    queryKey: ['screen-menu-data', version, venueId || null],
    queryFn: () => api.get(`/screens/menu-data?version=${version}${venueId ? `&venue_id=${venueId}` : ''}`),
    staleTime: 30_000,
  })
}

/** Where a venue picked outside the office (no bar above the page there) is kept in this browser. */
export const SCREENS_PLACE_KEY = 'maca_screens_venue'
/** The venue a board or a playlist, which every venue shares, is drawn as at: the one the office works at. */
export function useSeenAt(venues) {
  const office = useOfficeVenue()
  return venues.find(v => v.id === office?.venueId) || (venues.length === 1 ? venues[0] : null)
}

/** Does any of these layouts have a Store status block? */
export const hasTechBlock = (...layouts) => layouts.some(l => (l?.blocks || []).some(b => b?.type === 'tech_status'))

/**
 * A venue's kit for the Store status blocks of a preview (28 Nov 2026): the
 * Tech board's own read (GET /api/tech-board/venues/:venueId, the query
 * Store tech > Tech board makes, so they share one cached read per venue)
 * and the platform's light, through blockTech(), the same as GET
 * /screen-api/tech gives that venue's screens. Worked out again every 30
 * seconds and when a tile's state runs out, as the Tech board is. The route
 * sends the tills and other kit only with Store tech view (kit false: the
 * block shows marked example kit rather than part of the real kit). While
 * loading { pending: true } ("Checking the kit"); with no venue, the marked
 * example: { example: why } or null (the renderer's own words); when the
 * first read fails, the marked example saying so (FAILED). A later read
 * that fails keeps the kit already read, as the Tech board page does (it
 * draws the same cached query).
 */
const PENDING = { pending: true }
export const FAILED = { example: 'this venue\'s kit couldn\'t be read just now', failed: true }
export function usePreviewTech(venueId, { example = null } = {}) {
  const api = useApi()
  const board = useQuery({
    queryKey: ['tech-board', venueId], queryFn: () => api.get('/tech-board/venues/' + venueId),
    enabled: !!venueId, staleTime: 30_000, refetchInterval: 60_000,
  })
  const light = useQuery({
    queryKey: ['status-light'], queryFn: () => api.get('/status/light'), enabled: !!venueId, staleTime: 30_000, refetchInterval: 60_000,
  })
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  // The same object until something changes, so a preview isn't drawn again for nothing.
  const asExample = useMemo(() => (example ? { example } : null), [example])
  const live = useMemo(() => (board.data ? blockTech(board.data, { light: light.data, now }) : null), [board.data, light.data, now])
  const tech = !venueId ? asExample : live || (board.isError ? FAILED : PENDING)
  // Again at the moment a tile's state runs out (a till turning Offline), as the player does.
  const wakeAt = tech?.tiles ? nextTileChange(tech.tiles, now) : null
  useEffect(() => {
    if (!wakeAt) return undefined
    const t = setTimeout(() => setNow(Date.now()), Math.max(0, wakeAt - Date.now()) + 250)
    return () => clearTimeout(t)
  }, [wakeAt])
  return tech
}

/**
 * What a preview's Store status blocks draw as at a venue, in words for the
 * line under it ("...its sold out dishes and, <these words>."), from what
 * usePreviewTech() gave them, as techBlockShows() draws each block: the
 * venue's kit; for a viewer without Store tech view (kit false) the menu
 * screens, and marked example kit in a block that shows the tills and other
 * kit on its screens; the marked example when the read failed.
 */
export function previewTechWords(tech) {
  if (tech?.failed) return 'in Store status, example kit, marked as such: its kit couldn\'t be read just now'
  if (tech?.kit === false) {
    return 'in Store status, its signage screens; your role can\'t see the tills and other kit (Store tech), so a board that shows them on its screens draws example kit here, marked as such'
  }
  return 'in Store status, its kit as Store tech > Device status shows it'
}

/**
 * A board drawn small (the same HTML the screen shows), `width` px wide.
 * tech: its Store status blocks' kit (usePreviewTech()); without it they
 * draw example kit, marked as an example on the block.
 */
export function BoardPreview({ design, data, tech = null, width = 240, wall = null, className }) {
  useScreenCss()
  useBoardFonts(useMemo(() => [design?.layout || {}], [design]))
  const W = design?.width || 1920
  const H = design?.height || 1080
  // One screen of a wall shows its part of the board (wallRegion()).
  const { x, y, w, h } = wallRegion(W, H, wall)
  const s = width / w
  const html = useMemo(() => {
    if (!design) return ''
    try {
      // still: thumbnails show a frame of each video and nothing moves.
      const ctx = boardContext(design.layout || {}, { ...(data || {}), width: W, height: H, still: true, tech })
      return renderBoardHtml(ctx)
    } catch { return '' }
  }, [design, data, tech, W, H])
  return (
    <div className={cn('own-look relative overflow-hidden rounded-md border bg-black shrink-0', className)} style={{ width, height: Math.round(h * s) }} aria-hidden>
      <div style={{ transform: `scale(${s}) translate(${-x}px, ${-y}px)`, transformOrigin: '0 0', width: W, height: H, pointerEvents: 'none' }}
        dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}

/** A video's length in seconds (a playlist can show it for just that long), or null when it can't be read. */
export function readVideoSeconds(url) {
  return new Promise(resolve => {
    const v = document.createElement('video')
    let done = false
    const finish = d => {
      if (done) return
      done = true
      v.removeAttribute('src')
      try { v.load() } catch { /* gone */ }
      resolve(d)
    }
    v.preload = 'metadata'
    v.muted = true
    v.onloadedmetadata = () => finish(Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : null)
    v.onerror = () => finish(null)
    setTimeout(() => finish(null), 15000)
    v.src = url
  })
}

/** Re-render every `ms` (online state, clocks). */
export function useTick(ms = 30_000) {
  const [, set] = useState(0)
  useEffect(() => { const t = setInterval(() => set(x => x + 1), ms); return () => clearInterval(t) }, [ms])
}

export const ROTATIONS = [
  { value: 0, label: 'Upright' },
  { value: 90, label: 'On its side, turned right' },
  { value: 180, label: 'Upside down' },
  { value: 270, label: 'On its side, turned left' },
]

export const FITS = [
  { value: 'contain', label: 'Show all of it, with bars' },
  { value: 'cover', label: 'Fill the screen, losing the edges' },
  { value: 'stretch', label: 'Stretch it to fit' },
]

/** A board colour: the website theme's colours, then a custom one; `optional` allows none (null), `clear` See-through. */
export function ColourField({ label, value, onChange, optional = false, placeholder = 'Board colour', clear = false }) {
  return <ColourPicker size="touch" label={label} value={value} onChange={onChange} optional={optional} placeholder={placeholder} clear={clear} />
}

/** Whole-number box that keeps what was typed while focused. */
export function PxBox({ label, value, onChange, min = 0, max = 10000, suffix = 'px', className }) {
  const [text, setText] = useState(value == null ? '' : String(value))
  const [focused, setFocused] = useState(false)
  useEffect(() => { if (!focused) setText(value == null ? '' : String(value)) }, [value, focused])
  return (
    <label className={cn('block', className)}>
      {label && <span className="block text-sm font-medium mb-1">{label}</span>}
      <span className="flex items-center gap-1">
        <input inputMode="numeric" value={text}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onChange={e => {
            const t = e.target.value.replace(/[^0-9-]/g, '')
            setText(t)
            const n = Number(t)
            if (t !== '' && t !== '-' && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, Math.round(n))))
          }}
          className={cn(inputCls, 'min-w-0 px-2 tabular-nums')} />
        {suffix && <span className="text-sm text-muted-foreground">{suffix}</span>}
      </span>
    </label>
  )
}
