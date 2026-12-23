// Every picture the kiosk can show, kept on the device, so the whole menu
// still shows with the internet down, not only the dishes someone happened
// to open. The service worker keeps pictures in its kiosk-images cache as
// they load (pos/vite.config.js); this loads the ones that aren't there yet,
// a few at a time, after each menu change.
//
// Pictures on another address (cloud storage, S3) can't be kept that way: the
// service worker sees only a closed box, which would count as megabytes each.
// saveCloud() asks for them openly instead (a CORS request), which the storage
// has to allow (its CORS setting: docs/claude/areas/kiosk.md), and keeps them
// in a cache of their own, kiosk-cloud-images, where the service worker looks
// first. One the storage doesn't allow still shows from the network, and is
// counted (`elsewhere`) for the staff panel; one that only couldn't be reached
// isn't.
//
// The design's videos (start screen, reach band, banners) are kept too, in
// the kiosk-videos cache: a video element asks for parts of the file (Range),
// which can't be kept, so saveVideos() downloads each whole and the service
// worker plays the parts out of the saved file. Videos the design no longer
// plays are deleted (they are big), and one there is no room for (videoRoom()
// in shared/kiosk.js) isn't downloaded: it plays from the network only.
//
// A cloud video plays from its saved copy only in a <video crossorigin>
// (videoKept(), FitPicture in parts.jsx). A plain one gets closed boxes from
// the network, and the browser stops a video for good when parts from the
// network and from the saved copy meet, as they would when the copy arrives
// while it plays; so the service worker leaves plain cloud videos alone.
//
// Used by the kiosk store (store.js) only; previews and the kitchen test
// bench have no service worker and never call it.

import { configImages, configVideos, videoRoom } from '@shared/kiosk.js'

const CACHE = 'kiosk-images'
const CLOUD_CACHE = 'kiosk-cloud-images'
const VIDEO_CACHE = 'kiosk-videos'
const AT_ONCE = 3           // pictures loading at the same time
const LOAD_TIMEOUT_MS = 20000
const VIDEO_TIMEOUT_MS = 10 * 60 * 1000

let running = null
let next = null

/**
 * Load every picture in config that the device doesn't have yet. report()
 * gets { total, saved, busy, elsewhere }: saved is null where pictures can't
 * be kept (no service worker, e.g. the dev server); elsewhere, once done, is
 * how many are in cloud storage that doesn't let the kiosk save them. A
 * call while a pass runs is done after it, with the newest config.
 */
export function savePhotos(config, report) {
  next = { config, report }
  if (!running) {
    running = (async () => {
      try {
        while (next) {
          const job = next
          next = null
          await onePass(job.config, job.report)
        }
      } finally {
        running = null
      }
    })()
  }
  return running
}

async function onePass(config, report) {
  const urls = configImages(config, location.origin)
  if (!urls.length) return report({ total: 0, saved: 0, busy: false })
  if (typeof caches === 'undefined' || !(await controlled())) return report({ total: urls.length, saved: null, busy: false })
  const cache = await caches.open(CACHE)
  const cloud = await caches.open(CLOUD_CACHE)
  // Cloud pictures no longer on the menu go (kiosk-images cleans up by itself).
  const wanted = new Set(urls)
  for (const k of await cloud.keys()) if (!wanted.has(k.url)) await cloud.delete(k)
  const kept = async () => new Set([...await cache.keys(), ...await cloud.keys()].map(r => r.url))
  const have = await kept()
  const missing = urls.filter(u => !have.has(u))
  let loaded = urls.length - missing.length
  report({ total: urls.length, saved: loaded, busy: missing.length > 0 })
  if (!missing.length) return
  let i = 0
  const blocked = new Set()
  const worker = async () => {
    while (i < missing.length) {
      const url = missing[i++]
      const r = sameOrigin(url) ? (await load(url)) && 'saved' : await saveCloud(cloud, url)
      if (r === 'saved') report({ total: urls.length, saved: ++loaded, busy: true })
      else if (r === 'blocked') blocked.add(url)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, worker))
  // The service worker stores each picture as it arrives: count what is
  // really there (a picture that failed to load isn't).
  await new Promise(r => setTimeout(r, 500))
  const after = await kept()
  const left = urls.filter(u => !after.has(u))
  report({ total: urls.length, saved: urls.length - left.length, busy: false, elsewhere: left.filter(u => blocked.has(u)).length })
}

const sameOrigin = url => { try { return new URL(url, location.href).origin === location.origin } catch { return true } }

// Cloud videos saved on this device: their addresses.
let keptVideos = new Set()
const keptListeners = new Set()
function setKept(urls) {
  const list = new Set(urls.filter(u => !sameOrigin(u)))
  if (list.size === keptVideos.size && [...list].every(u => keptVideos.has(u))) return
  keptVideos = list
  for (const l of keptListeners) l()
}
/** Whether a cloud video plays from its saved copy (then its <video> asks with crossorigin). */
export const videoKept = src => !!src && keptVideos.has(src)
export const onVideosKept = fn => { keptListeners.add(fn); return () => keptListeners.delete(fn) }
/** At start, before the first video is drawn: what earlier runs saved. */
export async function loadKeptVideos() {
  try { if (typeof caches !== 'undefined') setKept((await (await caches.open(VIDEO_CACHE)).keys()).map(k => k.url)) } catch { /* none, then */ }
}

/**
 * Another address's file, asked for openly (CORS) so it can be kept and
 * played back. Always from the network: the same file shown a moment ago may
 * be in the browser's own cache without the header that allows this, which
 * would refuse it. Throws when the storage doesn't allow it or isn't there.
 */
const openly = (url, signal) => fetch(url, { signal, mode: 'cors', credentials: 'omit', cache: 'reload' })

/** After openly() threw: 'blocked' when the storage answers but doesn't allow it (its CORS setting), 'failed' when it can't be reached. */
async function whyNot(url) {
  if (sameOrigin(url)) return 'failed'
  try {
    await fetch(url, { method: 'HEAD', mode: 'no-cors', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) })
    return 'blocked'
  } catch { return 'failed' }
}

/** A cloud picture: 'saved' | 'blocked' | 'failed'. */
async function saveCloud(cache, url) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), LOAD_TIMEOUT_MS)
  try {
    const res = await openly(url, ctrl.signal)
    if (res.status !== 200 || !/^image\//i.test(res.headers.get('content-type') || '')) return 'failed'
    await cache.put(url, res)
    return 'saved'
  } catch (err) {
    return err?.name === 'TypeError' ? whyNot(url) : 'failed'
  } finally {
    clearTimeout(timer)
  }
}

let videosRunning = null
let videosNext = null

/**
 * Download the design's videos the device doesn't have yet, one at a time,
 * and delete the ones it no longer plays. report() gets { total, saved,
 * busy, elsewhere, big }, saved null where videos can't be kept, elsewhere as
 * savePhotos(), big how many there is no room for. Like savePhotos(), a call
 * while a pass runs is done after it.
 */
export function saveVideos(config, report) {
  videosNext = { config, report }
  if (!videosRunning) {
    videosRunning = (async () => {
      try {
        while (videosNext) {
          const job = videosNext
          videosNext = null
          await videoPass(job.config, job.report)
        }
      } finally {
        videosRunning = null
      }
    })()
  }
  return videosRunning
}

async function videoPass(config, report) {
  const urls = configVideos(config, location.origin)
  if (typeof caches === 'undefined' || !(await controlled())) return report({ total: urls.length, saved: urls.length ? null : 0, busy: false })
  const cache = await caches.open(VIDEO_CACHE)
  const keys = await cache.keys()
  for (const k of keys) if (!urls.includes(k.url)) await cache.delete(k)
  const have = new Set(keys.map(k => k.url))
  const kept = urls.filter(u => have.has(u))
  setKept(kept)
  let saved = urls.filter(u => have.has(u)).length
  let elsewhere = 0
  let big = 0
  report({ total: urls.length, saved, busy: saved < urls.length })
  for (const url of urls) {
    if (have.has(url)) continue
    const r = await downloadVideo(cache, url)
    if (r === 'saved') { kept.push(url); setKept(kept); report({ total: urls.length, saved: ++saved, busy: true }) }
    else if (r === 'big') big++
    else if (r === 'blocked') elsewhere++
  }
  report({ total: urls.length, saved, busy: false, elsewhere, big })
}

/** The bytes the videos on this device take, as their storage said when they came. */
async function videoBytes(cache) {
  let n = 0
  for (const k of await cache.keys()) n += Number((await cache.match(k, { ignoreVary: true }))?.headers.get('content-length')) || 0
  return n
}
const storageEstimate = async () => { try { return await navigator.storage?.estimate?.() } catch { return null } }

// The whole file (no Range), stored only when it is a video that came back
// whole and there is room for it: 'saved' | 'big' | 'blocked' | 'failed'.
async function downloadVideo(cache, url) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), VIDEO_TIMEOUT_MS)
  try {
    const res = sameOrigin(url) ? await fetch(url, { signal: ctrl.signal, credentials: 'same-origin' }) : await openly(url, ctrl.signal)
    if (res.status !== 200 || !/^video\//i.test(res.headers.get('content-type') || '')) return 'failed'
    const size = Number(res.headers.get('content-length')) || 0
    if (size > videoRoom(await videoBytes(cache), await storageEstimate())) {
      ctrl.abort()   // Only its size was wanted: the rest isn't downloaded.
      return 'big'
    }
    await cache.put(url, res)
    return 'saved'
  } catch (err) {
    return err?.name === 'QuotaExceededError' ? 'big' : err?.name === 'TypeError' ? whyNot(url) : 'failed'
  } finally {
    clearTimeout(timer)
  }
}

// The page is controlled by the service worker (the first visit only once it
// has started; it claims the page as soon as it is active).
function controlled() {
  const sw = navigator.serviceWorker
  if (!sw) return Promise.resolve(false)
  if (sw.controller) return Promise.resolve(true)
  return new Promise(resolve => {
    const done = ok => { sw.removeEventListener('controllerchange', on); clearTimeout(timer); resolve(ok) }
    const on = () => done(true)
    sw.addEventListener('controllerchange', on)
    const timer = setTimeout(() => done(!!sw.controller), 60000)
  })
}

// An <img> load, so the service worker sees a picture request and keeps it
// (a fetch() wouldn't match its picture rule).
function load(url) {
  return new Promise(resolve => {
    const img = new Image()
    const done = ok => { clearTimeout(timer); img.onload = img.onerror = null; resolve(ok) }
    const timer = setTimeout(() => done(false), LOAD_TIMEOUT_MS)
    img.onload = () => done(true)
    img.onerror = () => done(false)
    img.decoding = 'async'
    try { img.fetchPriority = 'low' } catch { /* older browsers */ }
    img.src = url
  })
}
