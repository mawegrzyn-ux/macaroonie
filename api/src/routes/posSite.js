// src/routes/posSite.js
//
// Serves the till app (pos/, built to pos/dist) on pos.{root}, and the same
// build on kitchen.{root} (kitchen screens) and kiosk.{root} (self-order
// kiosks) and customerdisplay.{root} (customer displays; display.{root}
// forwards there) (services/platformHost.js); the app opens the till, kitchen or
// kiosk app from the address (pos/src/lib/appHost.js). kds.{root} forwards to
// kitchen.{root}. The *.{root} wildcard server block already sends these
// hosts to the API, so they need no server setup of their own.
//
// A global onRequest hook (fastify-plugin), these hosts only:
//   /pos-api, /ws, /uploads   pass through to their routes
//   http:// (X-Forwarded-Proto) redirected to https:// (the PIN check needs it)
//   /hub on pos.{root}         the page with the venue hub's installer (/pos-api/hub/setup)
//   /android                  Macaroonie Player's APK (the Android app) (services/androidAppSvc.js,
//                             migration 213), or a page saying there isn't one yet
//   /receipt/<token>          a guest's receipt from a kiosk (the route below, migration 209)
//   /manifest.webmanifest     the build's manifest named for the host (Till,
//                             Kitchen, Kiosk, Display), so each installs as its own app
//   a file in pos/dist        that file (hashed assets cached for a year;
//                             index.html, sw.js and the manifest never cached)
//   anything else (GET)       index.html (the app has its own screens)
//   framing                   helmet's SAMEORIGIN, except the office's previews (a kiosk
//                             design's, the kitchen bench in look mode, a practice group's
//                             live restaurant): framedPreview()

import fp from 'fastify-plugin'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { platformHostKind, KITCHEN_SUBDOMAIN, DISPLAY_SUBDOMAIN } from '../services/platformHost.js'
import { env } from '../config/env.js'
import { receiptPage } from '../services/receiptSvc.js'
import { androidApp, APK_MIME } from '../services/androidAppSvc.js'
import { readSeat } from '../services/deviceSeats.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.resolve(__dirname, '..', '..', '..', 'pos', 'dist')

const PASS_PREFIXES = ['/pos-api', '/ws', '/uploads/', '/api/', '/receipt/', '/remote-api']

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
}

const APP_HOSTS = new Set(['pos', 'kitchen', 'kiosk', 'customerdisplay'])
// A shorter name people try, and where it goes.
const FORWARDS = { kds: KITCHEN_SUBDOMAIN, display: DISPLAY_SUBDOMAIN }

// The install name of each host's app (the build's own manifest is the till's).
const APP_NAMES = {
  kitchen: { name: 'Macaroonie Kitchen', short_name: 'Kitchen', description: 'Macaroonie kitchen screen' },
  kiosk: { name: 'Macaroonie Kiosk', short_name: 'Kiosk', description: 'Macaroonie self-order kiosk' },
  customerdisplay: { name: 'Macaroonie Customer Display', short_name: 'Display', description: 'Macaroonie customer display' },
}

let manifestCache = null
function manifestFor(host) {
  if (!manifestCache) {
    try { manifestCache = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.webmanifest'), 'utf8')) } catch { return null }
  }
  return { ...manifestCache, ...(APP_NAMES[host] || {}) }
}

const NO_CACHE = new Set(['/index.html', '/sw.js', '/registerSW.js', '/manifest.webmanifest'])

/**
 * Pages the office shows in its own frames, so the platform's own hosts may
 * frame them (helmet's SAMEORIGIN refuses every other address): a kiosk
 * design's live preview (?kiosk_preview=, Store tech > Kiosks) and the kitchen
 * test bench in look mode (?kitchen_test=...&look=1), the kitchen screen
 * designer's preview, with the screens the bench frames in look mode (they
 * carry look=1 too); and one kitchen screen of the live view to watch
 * (?kitchen_live=...&watch=1, the restaurant scene, docs/RESTAURANT_SCENE.md),
 * where no tap changes anything; and a device switched on in the live
 * restaurant of a practice group (?seat=, services/deviceSeats.js: the token is
 * checked, and the group). The plain bench, the live view itself and every device's own page stay unframed.
 * A parameter counts only with a value, as App.jsx reads it: an empty one
 * draws the device's own page, which must stay unframed.
 */
async function framedPreview(url) {
  const q = new URLSearchParams(String(url).split('?')[1] || '')
  const on = k => !!q.get(k)
  return on('kiosk_preview') || (on('kitchen_test') && q.get('look') === '1') || (on('kitchen_live') && q.get('watch') === '1')
    || (on('seat') && !!await readSeat(q.get('seat')))
}

function fileFor(urlPath) {
  let p
  try { p = decodeURIComponent(urlPath) } catch { return null }
  const full = path.resolve(DIST, '.' + p)
  if (!full.startsWith(DIST + path.sep)) return null
  try {
    const st = fs.statSync(full)
    return st.isFile() ? full : null
  } catch { return null }
}

function notePage(title, text) {
  return '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + title + '</title>'
    + '<p style="font-family:system-ui,sans-serif;max-width:420px;margin:40px auto;padding:0 16px;line-height:1.5">' + text + '</p>'
}

/**
 * The Android app's download: the copy kept on this server (local storage)
 * is sent as macaroonie-player.apk; a copy in S3 storage is a redirect to it.
 */
async function sendAndroidApp(reply) {
  const app = await androidApp()
  reply.header('Cache-Control', 'no-cache, no-store, must-revalidate')
  if (!app) {
    reply.code(404).type('text/html; charset=utf-8')
      .send(notePage('Macaroonie Player', 'Macaroonie Player, the Android app, isn\'t available here yet. Ask your Macaroonie contact for it, or use this address in the browser.'))
    return reply
  }
  if (!app.url.startsWith('/uploads/')) {
    reply.code(302).header('location', app.url).send()
    return reply
  }
  const file = path.resolve(env.UPLOAD_DIR, app.url.slice('/uploads/'.length))
  let size = 0
  try {
    if (!file.startsWith(path.resolve(env.UPLOAD_DIR) + path.sep)) throw new Error('outside')
    size = fs.statSync(file).size
  } catch {
    reply.code(404).type('text/html; charset=utf-8')
      .send(notePage('Macaroonie Player', 'The app\'s file is missing on the server. Ask your Macaroonie contact to add it again on the Platform page.'))
    return reply
  }
  reply.header('Content-Disposition', 'attachment; filename="macaroonie-player.apk"')
  reply.header('Content-Length', size)
  reply.header('X-Content-Type-Options', 'nosniff')
  reply.type(APK_MIME).send(fs.createReadStream(file))
  return reply
}

async function posSite(app) {
  // A guest's receipt (services/receiptSvc.js): the link is the key. Only on
  // the device addresses; never cached or indexed, and the page sends no referrer.
  app.get('/receipt/:token', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const host = platformHostKind(req.hostname || req.headers.host)
    if (!APP_HOSTS.has(host)) return reply.code(404).send({ error: 'Not found' })
    const html = await receiptPage(req.params.token)
    reply.header('Cache-Control', 'no-store')
    reply.header('Referrer-Policy', 'no-referrer')
    reply.header('X-Robots-Tag', 'noindex, nofollow')
    reply.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
    if (!html) {
      return reply.code(404).type('text/html; charset=utf-8')
        .send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Receipt</title>'
          + '<p style="font-family:system-ui,sans-serif;max-width:420px;margin:40px auto;padding:0 16px">This receipt link doesn\'t work: it may be older than a year, or not all of it was copied.</p>')
    }
    return reply.type('text/html; charset=utf-8').send(html)
  })

  app.addHook('onRequest', async (req, reply) => {
    const host = platformHostKind(req.hostname || req.headers.host)
    if (!APP_HOSTS.has(host) && !FORWARDS[host]) return
    if (req.method !== 'GET' && req.method !== 'HEAD') return
    const urlPath = req.url.split('?')[0]
    if (PASS_PREFIXES.some(p => urlPath === p.replace(/\/$/, '') || urlPath.startsWith(p))) return
    if (FORWARDS[host]) {
      const to = String(req.hostname || req.headers.host).replace(/^[^.]+\./, FORWARDS[host] + '.')
      reply.code(301).header('location', 'https://' + to + req.url).send()
      return reply
    }
    // The till signs people in with WebCrypto, which browsers only offer on
    // https://, so a page opened over http:// (behind nginx) goes to https://.
    if (req.headers['x-forwarded-proto'] === 'http') {
      reply.code(301).header('location', 'https://' + (req.hostname || req.headers.host) + req.url).send()
      return reply
    }

    // A short address to type on a mini PC: the page with the hub's installer.
    if (host === 'pos' && (urlPath === '/hub' || urlPath === '/hub/')) {
      reply.code(302).header('location', '/pos-api/hub/setup').send()
      return reply
    }

    // A short address to type on a PC: the page with Macaroonie Remote (remote access).
    if (urlPath === '/remote' || urlPath === '/remote/') {
      reply.code(302).header('location', '/remote-api/setup').send()
      return reply
    }

    // The Android app, the same file on every device address.
    if (urlPath === '/android' || urlPath === '/android/') return sendAndroidApp(reply)

    if (urlPath === '/manifest.webmanifest' && host !== 'pos') {
      const m = manifestFor(host)
      if (m) {
        reply.header('Cache-Control', 'no-cache, no-store, must-revalidate')
        reply.type(MIME['.webmanifest']).send(JSON.stringify(m))
        return reply
      }
    }

    const file = (urlPath !== '/' && fileFor(urlPath)) || fileFor('/index.html')
    // The app's page (or the note below while there is no build) may be framed
    // by the platform's own hosts for the office's previews (framedPreview()).
    // The app's service worker leaves these pages to the network (pos/vite.config.js).
    if ((!file || path.extname(file) === '.html') && await framedPreview(req.url)) {
      reply.raw.removeHeader('x-frame-options')
      reply.removeHeader('x-frame-options')
      const root = env.PUBLIC_ROOT_DOMAIN.toLowerCase()
      reply.header('Content-Security-Policy', `frame-ancestors 'self' ${env.PUBLIC_SITE_SCHEME}://${root} ${env.PUBLIC_SITE_SCHEME}://*.${root}`)
    }
    if (!file) {
      reply.code(503).type('text/plain').send('The device app has not been built yet (pos/dist).')
      return reply
    }
    const rel = '/' + path.relative(DIST, file).split(path.sep).join('/')
    const ext = path.extname(file)
    reply.header('Cache-Control', NO_CACHE.has(rel) || ext === '.html' || /^\/workbox-/.test(rel)
      ? 'no-cache, no-store, must-revalidate'
      : rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600')
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.type(MIME[ext] || 'application/octet-stream').send(fs.createReadStream(file))
    return reply
  })
}

export default fp(posSite, { name: 'pos-site' })
