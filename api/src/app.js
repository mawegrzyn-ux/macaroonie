// src/app.js
import Fastify   from 'fastify'
import cors      from '@fastify/cors'
import helmet    from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import multipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import fastifyView  from '@fastify/view'
import { Eta }   from 'eta'
import path      from 'node:path'
import fs        from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { env }          from './config/env.js'
import { errorHandler } from './middleware/error.js'
import { refuseOtherTenantsVenues } from './middleware/venue.js'
import { enforceVenueLimit } from './middleware/venueLimit.js'
import { enterRequest, serveRequest } from './config/venueLimit.js'
import { recordSharedChange } from './middleware/sharedDevice.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from './middleware/auth.js'

// The plugins whose place matters stay here: the host sites (their global
// onRequest hooks come before every route), the payment webhooks and the
// tenant site renderer. Every other route plugin is in an area file (AREAS).
import platformSite       from './routes/platformSite.js'
import posSite            from './routes/posSite.js'
import screenSite         from './routes/screenSite.js'
import installerSite      from './routes/installerSite.js'
import loyaltySite        from './routes/loyaltySite.js'
import { paymentWebhookRoutes }    from './routes/orderApi.js'
import { gloriafoodWebhookRoutes } from './routes/gloriafood.js'
import siteRendererRoutes from './routes/siteRenderer.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// The feature routes, one file per area (docs/PARALLEL_WORK.md 3.5):
// api/src/areas/<area>.js exports routes: [[plugin, options], ...]. Every
// file in the folder, by name; loaded once, when this file is first imported.
const AREAS_DIR = path.join(__dirname, 'areas')
const AREAS = []
for (const file of fs.readdirSync(AREAS_DIR).filter(f => f.endsWith('.js')).sort()) {
  const { routes } = await import(pathToFileURL(path.join(AREAS_DIR, file)).href)
  if (!Array.isArray(routes)) throw new Error('areas/' + file + ' must export routes: [[plugin, options], ...]')
  AREAS.push({ area: file.slice(0, -3), routes })
}

// How long a kept-alive connection may sit idle once the server is stopping
// (closeHttp()). Node closes it about a second after this past its last
// answer, so the stop isn't held for Fastify's 72 s keep-alive by an nginx
// connection that was busy when the stop began.
export const STOPPING_IDLE_MS = 250
// How long a stopping server goes on answering with Connection: close before
// anything is closed (drainHttp()).
export const STOPPING_DRAIN_MS = 1000

/**
 * The first step of a stop (server.js's shutdown()), before anything closes:
 * for STOPPING_DRAIN_MS every answer says Connection: close. nginx keeps up to
 * 32 idle connections to the API and sends the next request on the one used
 * last, so by the end the ones it still holds to this process are ones it
 * wasn't using. Without it, an idle connection could be picked for a request
 * in the instant it was closed, and a POST that met that came back as a 502 (a
 * kiosk's or till's order among them): 11 of 11,130 in 6 reloads of 2 workers
 * behind nginx, none of 16,046 with it (outstanding 416, 23 Dec 2026).
 */
export async function drainHttp(app, ms = STOPPING_DRAIN_MS) {
  app.stopping.now = true
  await new Promise(r => setTimeout(r, ms))
}

/**
 * Stop taking requests and finish the running ones (server.js's shutdown()).
 * Idle connections close at once (Fastify); one that is busy answers, then
 * closes STOPPING_IDLE_MS after its last answer, unless another request comes
 * on it first, which is answered with Connection: close.
 */
export function closeHttp(app) {
  app.server.keepAliveTimeout = STOPPING_IDLE_MS
  return app.close()
}

export async function buildApp() {
  const app = Fastify({
    logger: {
      level:     env.LOG_LEVEL || (env.NODE_ENV === 'production' ? 'info' : 'debug'),
      transport: env.NODE_ENV !== 'production' && env.LOG_LEVEL !== 'silent'
        ? { target: 'pino-pretty', options: { colorize: true } }
        : undefined,
    },
    // X-Forwarded-* only from nginx on this machine (upstream 127.0.0.1).
    // nginx appends the address it saw to whatever the client sent, so
    // trusting every hop let the client choose req.ip (the rate limits and
    // the gift voucher purchase limit are keyed on it): from loopback only,
    // req.ip is the address nginx appended.
    trustProxy: 'loopback',
    // A stopping server (closeHttp(), below) still answers a request that
    // arrives on a kept-alive connection, with Connection: close. Fastify's
    // default answers it 503, which nginx passes on and never retries,
    // whatever the method (review of outstanding 283, 19 Dec 2026).
    return503OnClosing: false,
  })

  // Set by drainHttp(): from then on every answer ends its connection.
  const stopping = { now: false }
  app.decorate('stopping', stopping)
  app.addHook('onSend', async (_req, reply, payload) => {
    if (stopping.now) reply.header('connection', 'close')
    return payload
  })

  // Every route as it is added: the cross-tenant sweep in api/test calls
  // each one that takes an id. Each route also gets the check that refuses
  // another tenant's venue id in its query or body (middleware/venue.js),
  // last, so it runs after the plugin's requireAuth has set req.tenantId.
  const routeList = []
  app.decorate('routeList', routeList)
  // Each change made on a shared device, with the person it was made as
  // (middleware/sharedDevice.js, migration 280).
  app.addHook('onResponse', recordSharedChange)
  app.addHook('onRoute', r => {
    for (const method of [].concat(r.method)) routeList.push({ method, url: r.url })
    const pre = [].concat(r.preHandler || [])
    // Then whether the person has the venue at all, and whether the route is
    // open to someone limited to certain venues (docs/VENUE_ACCESS.md).
    if (!pre.includes(refuseOtherTenantsVenues)) r.preHandler = [...pre, refuseOtherTenantsVenues, enforceVenueLimit]
    const stock = pre.find(f => f.needs?.module === 'stock')
    if (stock) r.config = { ...r.config, stockLevel: stock.needs.level }
    // The route's own work runs with the request's limit on every transaction.
    // Wrapped here, not only entered in onRequest below: reading a body can
    // lose the async context. (A HEAD route shares its GET's wrapped handler.)
    if (!r.handler.limited) {
      const handler = r.handler
      r.handler = function (req, reply) { return serveRequest(req, () => handler.call(this, req, reply)) }
      r.handler.limited = true
    }
  })
  app.addHook('onRequest', (req, _reply, done) => enterRequest(req, done))

  // ── Security ────────────────────────────────────────────
  // Helmet's CSP is incompatible with the inline styles/scripts we emit in SSR
  // templates for per-tenant themes, GA, FB pixel. Disable CSP only.
  await app.register(helmet, { global: true, contentSecurityPolicy: false })

  await app.register(cors, {
    origin:      env.NODE_ENV === 'production'
      ? [new RegExp(`\\.${env.PUBLIC_ROOT_DOMAIN.replace(/\./g, '\\.')}$`)]
      : true,
    credentials: true,
  })
  await app.register(rateLimit, {
    max:      200,
    timeWindow: '1 minute',
    // The AI tools call the API in-process (app.inject, src/ai/context.js):
    // those requests all come from 127.0.0.1 and would share one bucket.
    // The outer request (/mcp, the chat) is already counted.
    allowList: req => req.headers[INTERNAL_CALL_HEADER] === INTERNAL_CALL_SECRET,
  })

  // Guest /manage forms POST as application/x-www-form-urlencoded.
  // Fastify 4 only parses JSON by default — without this, Save changes
  // returns 415 Unsupported Media Type.
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (req, body, done) => {
      try {
        done(null, Object.fromEntries(new URLSearchParams(body)))
      } catch (err) {
        done(err)
      }
    },
  )

  // ── Multipart uploads (website builder) ─────────────────
  await app.register(multipart, {
    limits: {
      fileSize: 30 * 1024 * 1024,   // 30 MB hard ceiling; route enforces tighter limits
      files:    1,
      fields:   5,
    },
  })

  // ── View engine for tenant SSR sites ────────────────────
  // Ensure upload directory exists at boot so @fastify/static is happy.
  try { fs.mkdirSync(env.UPLOAD_DIR, { recursive: true }) } catch { /* ignore */ }

  const eta = new Eta({
    views:      path.join(__dirname, 'views'),
    cache:      env.NODE_ENV === 'production',
    autoEscape: true,
  })
  await app.register(fastifyView, {
    engine:   { eta },
    root:     path.join(__dirname, 'views'),
    viewExt:  'eta',
    propertyName: 'view',
  })

  // ── Uploaded files (served on all hosts) ────────────────
  // Public pictures that other sites show: the office's email preview loads
  // a logo from the tenant's site address, and mail apps that don't fetch
  // through a proxy load it from wherever they run. Helmet's
  // Cross-Origin-Resource-Policy (same-origin, on every reply) made browsers
  // refuse them, so these two folders say cross-origin. API answers keep
  // same-origin.
  const anySite = res => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
  await app.register(fastifyStatic, {
    root:   env.UPLOAD_DIR,
    prefix: '/uploads/',
    decorateReply: false,
    cacheControl: true,
    maxAge: '30d',
    setHeaders: anySite,
  })

  // ── Template-shipped assets (icons, dividers, etc.) ─────
  // Lives in api/public/template-assets/{template_key}/... and is served at
  // /template-assets/{template_key}/... — same on apex, subdomain, custom-domain.
  await app.register(fastifyStatic, {
    root:   path.join(__dirname, '..', 'public', 'template-assets'),
    prefix: '/template-assets/',
    decorateReply: false,
    cacheControl: true,
    maxAge: '30d',
    setHeaders: anySite,
  })

  // ── Error handler ─────────────────────────────────────────
  // Before any route plugin: each plugin keeps the error handler that is
  // set when it is registered, so a handler set after the routes never
  // runs (every error then went out as Fastify's default body, with the
  // status text in `error` instead of the message).
  app.setErrorHandler(errorHandler)

  // ── Routes ───────────────────────────────────────────────

  // The platform page on the apex domain (register interest) and the
  // redirect of old admin paths there to office.{root}. Its hook is global,
  // so it is registered before every route plugin.
  await app.register(platformSite)
  // The till app on pos.{root} (routes/posSite.js); global hook like platformSite.
  await app.register(posSite)
  // Menu screens' player on screens.{root} (routes/screenSite.js).
  await app.register(screenSite)
  // The installer app (the admin build) on installer.{root} (routes/installerSite.js).
  await app.register(installerSite)
  // Every tenant's loyalty web app on loyalty.{root}/<slug> (routes/loyaltySite.js).
  await app.register(loyaltySite)

  // Payment gateway webhooks (raw body, per gateway): web orders, and on
  // the Stripe Connect endpoint booking deposits too.
  await app.register(paymentWebhookRoutes)
  // GloriaFood "Push Accepted Order" (migration 159): POST /webhooks/gloriafood/:token
  await app.register(gloriafoodWebhookRoutes)

  // Tenant SSR site renderer.
  // Only fires when the Host header matches `{slug}.{PUBLIC_ROOT_DOMAIN}` and
  // the slug is not reserved (api, www, …). All handlers short-circuit with
  // reply.callNotFound() when no subdomain is present, so requests from the
  // bare root domain (e.g. macaroonie.com/api/health) fall through cleanly to
  // the /api/* routes registered below. No path conflicts because the site
  // routes only use '/', '/menu', '/menu/:id', '/p/:pageSlug', '/sitemap.xml',
  // '/robots.txt' — none of which shadow '/api/*' or '/uploads/*'.
  await app.register(siteRendererRoutes)

  // Feature routes: every area file's (AREAS, above), after everything
  // above, area by area in name order. A route plugin's place among the
  // others doesn't matter: Fastify matches routes by path, not order.
  for (const { routes } of AREAS) {
    for (const [plugin, opts] of routes) await app.register(plugin, opts)
  }

  // ── Health check ─────────────────────────────────────────
  app.get('/api/health', async () => ({ ok: true, env: env.NODE_ENV }))


  return app
}
