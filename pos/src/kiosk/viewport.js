// The kiosk on a screen unlike its design's (kioskBox(), kioskZoom() in
// shared/kiosk.js).
//
// Size: the page is zoomed so the kiosk is laid out at the design's size,
// as a browser's desktop mode does, without the browser setting (which would
// change every other site too). The scale comes from window.screen, the same
// both ways round, so turning the screen needs no change. Only the top
// window: a kiosk in a frame (the design editor's preview, a shared page's
// kiosk, a replay) is drawn at the size the page around it gives it. Two ways:
//
//   'tag'  phones and tablets: the viewport tag (initial, minimum and maximum
//          scale all the same). The browser lays the page out at the visible
//          size divided by the scale, so every size, position and touch it
//          reports matches the zoomed page. Zoomed in, the layout width is
//          given in pixels too, as width=device-width would leave a page
//          wider than the screen.
//   'css'  a computer's browser (Chrome in kiosk mode on Windows) ignores the
//          tag: a moment after setting it the page is still laid out as wide
//          as before, and takes a CSS zoom instead. Its scale comes from the
//          window, which a CSS zoom doesn't change, so a browser that already
//          scales the page (Chrome's own zoom, Desktop site on a phone) isn't
//          scaled twice. Made for a kiosk that fills its screen: an ordinary
//          window much smaller than it may stay unzoomed. Sizes in the kiosk's styles,
//          its container units, offsetWidth, scroll places and
//          ResizeObserver are then in the zoomed layout's pixels, but
//          window.innerWidth, getBoundingClientRect() and a touch's clientX
//          stay in the window's. So kiosk code takes those from
//          layoutWindow(), layoutRect() and layoutPoint(), never directly.
//
// Every way out of the kiosk today (Disconnect, a removed device, a move)
// reloads or leaves the page, which brings back pos/index.html's tag; the
// cleanup puts it back too, should the kiosk app ever close within the page.
//
// Shape: useKioskBox() places the kiosk (.k-root) in the window at the
// design's shape, centred, with bars around it; in every window, frames
// included, so a replay drawn at the recorded window size boxes the same way.

import { useLayoutEffect, useState } from 'react'
import { kioskZoom, kioskBox } from '@shared/kiosk.js'

/** The scale this screen is shown at for a design's screen (1 = as it is). */
export function screenZoom(screen) {
  const s = window.screen || {}
  return kioskZoom(s.width, s.height, screen)
}

const zoomedOut = k => `width=device-width, initial-scale=${k}, minimum-scale=${k}, maximum-scale=${k}, user-scalable=no, viewport-fit=cover`
const zoomedIn = (k, w) => `width=${w}, initial-scale=${k}, minimum-scale=${k}, maximum-scale=${k}, user-scalable=no, viewport-fit=cover`

// How long the browser gets to take the tag before the page is zoomed instead.
const TAG_FRAMES_MS = 60
const TAG_WAIT_MS = 500

// The zoom in use: { zoom (1 = none), by: 'tag' | 'css' | null }.
let applied = { zoom: 1, by: null }
const zoomListeners = new Set()

/** The zoom the kiosk is shown at now, and how: { zoom, by: 'tag' | 'css' | null }. */
export const kioskZoomNow = () => applied

function use(zoom, by) {
  if (applied.zoom === zoom && applied.by === by) return
  applied = { zoom, by }
  document.documentElement.style.zoom = by === 'css' ? String(zoom) : ''
  for (const l of zoomListeners) l()
}

const cssZoom = () => (applied.by === 'css' ? applied.zoom : 1)
/** The window in the kiosk's layout pixels: { w, h }. */
export const layoutWindow = () => ({ w: window.innerWidth / cssZoom(), h: window.innerHeight / cssZoom() })
/** A touch (clientX, clientY) in the kiosk's layout pixels: { x, y }. */
export const layoutPoint = (x, y) => ({ x: x / cssZoom(), y: y / cssZoom() })
/** Where an element is, in the kiosk's layout pixels: { left, top, right, bottom, width, height }. */
export function layoutRect(el) {
  const r = el.getBoundingClientRect()
  const k = cssZoom()
  return { left: r.left / k, top: r.top / k, right: r.right / k, bottom: r.bottom / k, width: r.width / k, height: r.height / k }
}

const screenKey = s => (s ? [s.short, s.long, s.shape].join(':') : '')

/** Zoom the page to the design's screen. Returns the zoom in use, as kioskZoomNow(). */
export function useKioskViewport(screen) {
  const key = screenKey(screen)
  const [now, setNow] = useState(applied)
  useLayoutEffect(() => {
    if (window.parent !== window) return undefined
    const meta = document.querySelector('meta[name="viewport"]')
    if (!meta) return undefined
    const before = meta.getAttribute('content')
    const timers = []
    // Whether the browser took the tag: the page is laid out about the
    // screen's width over k wide, not the screen's. Never by
    // visualViewport.scale, which a guest's pinch changes too.
    const taken = k => {
      const s = window.screen || {}
      const wide = window.innerWidth > window.innerHeight
      const across = (wide ? Math.max(s.width, s.height) : Math.min(s.width, s.height)) || window.innerWidth
      return Math.abs(Math.log(window.innerWidth * k / across)) < Math.abs(Math.log(window.innerWidth / across))
    }
    let css = false     // seen not to take the tag
    let tagged = null   // the zoom the tag was seen to give: never a CSS zoom on top of it
    const byTag = k => { tagged = k; use(k, 'tag') }
    const byCss = () => {
      const z = kioskZoom(window.innerWidth, window.innerHeight, screen)
      use(z, z === 1 ? null : 'css')
      css = true
    }
    const settle = k => {
      for (const t of timers.splice(0)) clearTimeout(t)
      if (k === 1) return use(1, null)
      if (tagged === k || taken(k)) return byTag(k)
      // Seen not to take it already: only the window changed.
      if (css) return byCss()
      timers.push(setTimeout(() => { if (taken(k)) byTag(k) }, TAG_FRAMES_MS))
      timers.push(setTimeout(() => (taken(k) ? byTag(k) : byCss()), TAG_WAIT_MS))
    }
    const listen = () => setNow(applied)
    zoomListeners.add(listen)
    const apply = () => {
      const k = screenZoom(screen)
      const want = k < 1 ? zoomedOut(k) : k > 1 ? zoomedIn(k, Math.round((window.screen?.width || window.innerWidth) / k)) : before
      if (meta.getAttribute('content') !== want) meta.setAttribute('content', want)
      settle(k)
    }
    apply()
    // The screen itself changed (turned, a folding phone opened, another
    // display), or the browser took the tag late.
    window.addEventListener('resize', apply)
    return () => {
      window.removeEventListener('resize', apply)
      for (const t of timers) clearTimeout(t)
      zoomListeners.delete(listen)
      meta.setAttribute('content', before)
      use(1, null)
    }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return now
}

// The box the kiosk is in now, for code that sizes things from it (hexagons).
let current = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight, portrait: true, bars: false }

/** The kiosk's box now: { x, y, w, h, portrait, bars } in the kiosk's layout pixels. */
export const kioskBoxNow = () => current

/** The box's short side (what kiosk.css's cqmin is a hundredth of). */
export const boxShort = () => Math.min(current.w, current.h) || Math.min(window.innerWidth, window.innerHeight)

/**
 * Where the kiosk sits in this window for the design's screen, kept up to
 * date as the window changes. `fixed` (a replay's recorded [x, y, w, h])
 * wins, so a visit plays back exactly as the guest saw it.
 */
export function useKioskBox(screen, fixed = null) {
  const key = screenKey(screen)
  const measure = () => {
    const win = layoutWindow()
    if (Array.isArray(fixed) && fixed.length === 4) {
      const [x, y, w, h] = fixed
      return { x, y, w, h, portrait: h >= w, bars: w < win.w || h < win.h }
    }
    return kioskBox(win.w, win.h, screen)
  }
  const [box, setBox] = useState(measure)
  const fixedKey = Array.isArray(fixed) ? fixed.join(',') : ''
  useLayoutEffect(() => {
    const on = () => setBox(prev => {
      const next = measure()
      return prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h && prev.bars === next.bars ? prev : next
    })
    on()
    window.addEventListener('resize', on)
    zoomListeners.add(on)
    return () => { window.removeEventListener('resize', on); zoomListeners.delete(on) }
  }, [key, fixedKey]) // eslint-disable-line react-hooks/exhaustive-deps
  current = box
  return box
}
