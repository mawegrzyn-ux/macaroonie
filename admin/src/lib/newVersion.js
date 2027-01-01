// New versions of the office and the phone app, on a device that never closes them.
//
// A page load always gets the newest copy (index.html is never kept: see
// vite.config.js), but a tablet's home screen shortcut is only woken, never
// loaded again. It went on running the copy it started with for days, while
// the menu, which comes from the server, already had links that copy had no
// page for ("There is no page here", 1 Jan 2027).
//
// So the app asks the server which copy it serves: when it comes back on
// screen, every half hour, on an address it has no page for, and when a part
// of it can't be fetched. When there is a newer one it starts afresh at the
// first moment that costs nobody anything (newVersionRule.js): as the next
// page opens, or where it is once nobody is using it.
//
// Tills, kitchen screens and kiosks have their own (pos/src/lib/appUpdate.js).

import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { holdsWork } from '@/components/layout/leaveGuard'
import { personToken } from '@/lib/sharedDevice'
import { mainScript, isNewer, startAfresh } from './newVersionRule'

const CHECK_EVERY = 30 * 60_000
const ASK_AGAIN_MS = 60_000      // at most one question a minute, however often the screen wakes
const LINK_MS = 2000             // a page that opens this soon after a tap on a link is that link's
const TRIED = 'maca_new_version' // sessionStorage: the copy this tab last started afresh for

const running = typeof document === 'undefined' ? null : mainScript(document.documentElement.outerHTML)

let newer = null          // the server's copy, when it isn't the one running
let askedAt = 0
let asking = null
let typed = false
let lastTouch = Date.now()
let hiddenAt = null
let awayMs = null
let linkAt = 0
let shells = []           // what each mounted shell says keeps it busy
let started = false

/** Ask the server which copy it serves. True when it is another than the one running. */
async function ask() {
  if (!running || navigator.onLine === false) return false
  askedAt = Date.now()
  try {
    const res = await fetch('/index.html', { cache: 'no-store' })
    const served = res.ok ? mainScript(await res.text()) : null
    newer = isNewer(running, served) ? served : null
  } catch { /* no connection: asked again later */ }
  return !!newer
}
const look = () => (asking ??= ask().finally(() => { asking = null }))

const busy = () => holdsWork() || !!personToken() || shells.some(fn => fn())
  || !!document.querySelector('[role="dialog"], [role="alertdialog"]')

// Words typed, or spoken into a box (Pepper's microphone sends no input event).
const words = () => typed || [...document.querySelectorAll('textarea')].some(t => t.value.trim())

function tryNow(moved = false) {
  if (!shells.length) return   // a page with no shell around it (a designer full screen): left alone
  const idleMs = Date.now() - lastTouch
  if (newer && startAfresh({ ready: true, busy: busy(), moved, typed: words(), idleMs, awayMs })) reloadOnce()
}

// Once for each new copy: if the page that comes back is still the old one
// (something on the way kept it), it isn't tried over and over.
function reloadOnce() {
  try {
    if (sessionStorage.getItem(TRIED) === newer) return false
    sessionStorage.setItem(TRIED, newer)
  } catch { return false }
  window.location.reload()
  return true
}

/**
 * For a page that can't be shown by this copy (no such address, a part that
 * won't load): starts afresh when there is a newer one. Resolves false when
 * there isn't, or when work not saved would be lost by it.
 */
export async function reloadIfNewer() {
  if (!(await look())) return false
  return !holdsWork() && reloadOnce()
}

function start() {
  if (started || !running) return
  started = true
  const touched = () => { lastTouch = Date.now(); awayMs = null }
  window.addEventListener('pointerdown', touched, true)
  window.addEventListener('keydown', touched, true)
  window.addEventListener('input', () => { typed = true }, true)
  document.addEventListener('click', e => { if (e.target?.closest?.('a[href]')) linkAt = Date.now() }, true)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return }
    awayMs = hiddenAt ? Date.now() - hiddenAt : null
    hiddenAt = null
    if (newer || Date.now() - askedAt < ASK_AGAIN_MS) tryNow()
    else look().then(() => tryNow())
  })
  setInterval(() => look().then(() => tryNow()), CHECK_EVERY)
  setInterval(() => { if (!document.hidden) tryNow() }, 60_000)
}

/** In each shell (AppShell, MobileShell). open: a part of the shell that a fresh start would close on someone (Pepper's drawer). */
export function useNewVersion(open = false) {
  const qc = useQueryClient()
  const { pathname } = useLocation()
  const isOpen = useRef(open)
  isOpen.current = open
  useEffect(() => {
    start()
    const fn = () => isOpen.current || qc.isMutating() > 0
    shells.push(fn)
    return () => { shells = shells.filter(x => x !== fn) }
  }, [qc])
  // The page a tapped link opened: nothing is on it yet. After its first
  // drawing, so the menu's own panel has closed.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return undefined }
    typed = false
    if (!newer || Date.now() - linkAt > LINK_MS) return undefined
    const t = setTimeout(() => tryNow(true), 50)
    return () => clearTimeout(t)
  }, [pathname])
}
