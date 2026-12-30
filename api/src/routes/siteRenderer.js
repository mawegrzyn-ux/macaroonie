// src/routes/siteRenderer.js
//
// Server-side rendering of tenant public websites.
//
// One site per TENANT. The Host header resolves to either:
//   (a) `{tenant_site.subdomain_slug}.{PUBLIC_ROOT_DOMAIN}`, or
//   (b) a verified `tenant_site.custom_domain` (exact match).
//
// Routes (relative to the matched host):
//   GET /                          — tenant home page (home_blocks)
//   GET /locations                 — index of all venues (302 to the sole venue when N=1)
//   GET /locations/:venueSlug      — venue location page
//   GET /locations/:venueSlug/menu — venue menu list
//   GET /locations/:venueSlug/menu/:id — single menu PDF viewer
//   GET /menu                      — tenant-level menu hub (302 to the sole venue's menu when N=1)
//   GET /p/*                       — tenant-level custom CMS page, at its path
//                                    (/p/menus/lunch: pages inside pages, migration 378)
//   GET /locations/:venueSlug/p/*  — venue-level custom CMS page, the same way
//   GET /sitemap.xml, /robots.txt
//   GET /v/:token, /v/:token/print — the guest's gift voucher (services/voucherPage.js)
//   GET /vouchers                  — the gift voucher shop (the built-in page, or stand-alone)
//
// The same routes on `staging-{slug}.{root}` show the draft (behind the
// staging password, when there is one), and on `preview-{slug}.{root}` the
// copy a preview link shows (website S3 part 3, services/sitePreviewSvc.js;
// PREVIEW_ROUTES says what each route does there).
//
// Plus the embeddable booking widget (no host gate):
//   GET /widget/:venueId           — venue-direct widget (deep-link)
//   GET /widget/tenant/:tenantId   — tenant widget (location picker step 0)

import { loadTenantBundle, loadLocationBundle, soleVenueOf, loadReviewsForBlocks } from '../services/siteDataSvc.js'
import { readBlockPreview, sampleHeldVoucher } from '../services/blockPreview.js'
import { officeOrigin } from '../services/platformHost.js'
import { sql, withTenant, systemSql, tenantSql } from '../config/db.js'
import { listPromotions } from '../services/promoSvc.js'
import { promoSummary, promoTerms, promoLink, promoRunning, venueNow } from '../../../shared/promotions.js'
import { formatPence } from '../../../shared/orderPricing.js'
import { googleFontsUrl, FONT_WEIGHTS, isGoogleFont, themeFonts, themeFontName, fontStack, accentFontStyle } from '../../../shared/fonts.js'
import { fontFaceCss, brandFamilies } from '../../../shared/brandFonts.js'
import { brandFontsOf } from '../services/brandFontsSvc.js'
import { heroLayout, HERO_ACCENT_CSS } from '../../../shared/heroBlock.js'
import { headingLayout, styleString, blockFont } from '../../../shared/headingBlock.js'
import { allergenKey } from '../../../shared/menuTags.js'
import { menuItemPrices, menuCurrency } from '../../../shared/menuBlock.js'
import { sanitizeAnchorId, resolveBlockAnchor, claimAnchor } from '../../../shared/blockAnchors.js'
import { siteLink, scriptJson } from '../../../shared/links.js'
import { findUsContent, contactHasContent, contactSocials, SOCIAL_LABELS } from '../../../shared/placeBlocks.js'
import { ctaLayout } from '../../../shared/ctaBlock.js'
import { galleryOverlay, galleryOverlayLook, galleryIconSvg, GALLERY_BREAKS } from '../../../shared/galleryBlock.js'
import { faqAnswerLines, faqPageSchema } from '../../../shared/faqBlock.js'
import { siteLanguage } from '../../../shared/siteConfig.js'
import { columnsLayout, columnsClass, columnsCss } from '../../../shared/columnsBlock.js'
import { blockStyle, blockClass, blockCssClass, designFonts, blockBaseCss, siteColours, onColour, whiteWords, INK, BAND, UNSTYLED_BLOCKS, blockShown } from '../../../shared/blockStyle.js'
import { shopInk } from '../../../shared/voucherLayout.js'
import { env }            from '../config/env.js'
import {
  ORDER_PAGE_KEY, DEFAULT_ORDER_PAGE, LOYALTY_PAGE_KEY, DEFAULT_LOYALTY_PAGE, VOUCHERS_PAGE_KEY, DEFAULT_VOUCHERS_PAGE,
} from '../services/systemPages.js'
import { pagePath, locationPagePath, SYSTEM_PAGES, isLegalPage } from '../../../shared/sitePages.js'
import { pathSlugs, findPageAt } from '../../../shared/pageTree.js'
import { fillNames, copyrightLine, companyLine } from '../../../shared/businessNames.js'
import { loadBusinessNames } from '../services/businessNamesSvc.js'
import { serveLoyaltyApp } from '../services/loyaltyPage.js'
import { serveVoucherPage, serveVoucherShop } from '../services/voucherPage.js'
import { siteVouchers } from '../services/voucherSales.js'
import { loyaltyTeaser } from '../services/loyaltySvc.js'
import {
  loadStagingAccess, checkPassword, cookieValue, cookieOk, previewKeyOk,
  setCookieHeader, readCookie, safeNext,
} from '../services/stagingAccess.js'
import { PREVIEW_PREFIX, PREVIEW_COOKIE, readPreviewLink, loadPreviewCopy, previewBand } from '../services/sitePreviewSvc.js'
import { depositPublic, depositsOnline } from '../services/depositSvc.js'

// Exported so api/src/routes/website.js can validate against the same
// reserved list when an operator picks a subdomain slug.
export const RESERVED_SUBDOMAINS = new Set([
  'www', 'api', 'admin', 'app', 'mail', 'static', 'assets',
  'cdn', 'ws', 'stripe', 'webhook', 'webhooks',
  // The admin portal and the phone app (services/platformHost.js).
  'office', 'ops',
  // The till, kitchen screen and kiosk apps (routes/posSite.js) and venue hubs (docs/POS.md).
  'pos', 'kitchen', 'kds', 'kiosk', 'hub',
  // The customer displays (routes/posSite.js); display. forwards there.
  'customerdisplay', 'display',
  // The menu screens' player (routes/screenSite.js).
  'screens',
  // The installer app (routes/installerSite.js).
  'installer',
  // Every tenant's loyalty web app (routes/loyaltySite.js).
  'loyalty',
  // Sign-in addresses, never served here: auth. for an Auth0 custom domain,
  // login. for the Cognito plan's sign-in domain.
  'auth', 'login',
])

// The staging environment for a tenant always lives at
// staging-{subdomain_slug}.{root} — never on a custom domain (see
// migrations/082_website_staging_production.sql). This prefix is
// reserved (tenant_site has a CHECK constraint rejecting it, and
// api/src/routes/website.js's slug validation rejects it too) so a
// tenant's own subdomain can never collide with another tenant's
// staging host. Exported for the same reason as RESERVED_SUBDOMAINS above.
export const STAGING_PREFIX = 'staging-'

// A preview link's address, preview-{subdomain_slug}.{root} (website S3
// part 3, decision 15): reserved as "staging-" is (migration 341's CHECK,
// website.js's SlugSchema), never on a custom domain.
export { PREVIEW_PREFIX }

/*
 * What each route of this plugin does on a preview address (preview-{slug}),
 * by its route path; any other route, and any request but GET and HEAD, is
 * not found there (the staging password form, BIMI, the page builder's block
 * preview, the sitemap, llms.txt, the booking widget's own pages):
 *   page         the page from the link's copy (with a link: the ?preview=
 *                token or its cookie), its live blocks switched off
 *   unavailable  "Not available in a preview": pages only a real guest has
 *                a use for (a voucher, an order's status, the loyalty app's files)
 *   open         answered with no link (robots.txt: disallow everything)
 * A new site route is refused on a preview address until it is added here.
 */
const PREVIEW_ROUTES = {
  '/': 'page',
  '/locations': 'page',
  '/locations/:venueSlug': 'page',
  '/locations/:venueSlug/menu': 'page',
  '/locations/:venueSlug/menu/:id': 'page',
  '/menu': 'page',
  '/order': 'page',
  '/locations/:venueSlug/order': 'page',
  '/loyalty': 'page',
  '/vouchers': 'page',
  '/p/*': 'page',
  '/locations/:venueSlug/p/*': 'page',
  '/order/status/:token': 'unavailable',
  '/v/:token': 'unavailable',
  '/v/:token/print': 'unavailable',
  '/loyalty/c/:token': 'unavailable',
  '/loyalty/manifest.webmanifest': 'unavailable',
  '/loyalty/sw.js': 'unavailable',
  '/robots.txt': 'open',
}

/* Theme-role → hex resolution for widget settings. Operators pick role
   names ('primary', 'accent', etc.) in the editor; the widget itself only
   speaks hex via its CSS custom properties. We resolve here once at render
   time using the tenant's theme palette, falling back to global defaults. */
const ROLE_HEX_DEFAULTS = {
  primary:    '#630812',
  accent:     '#f4a7b9',
  background: '#ffffff',
  surface:    '#f9f6f1',
  text:       '#1a1a1a',
  muted:      '#666666',
  border:     '#e5e7eb',
}
function resolveRoleHex(value, themeColours) {
  if (!value) return null
  if (typeof value !== 'string') return null
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value
  const palette = themeColours || {}
  return palette[value] || ROLE_HEX_DEFAULTS[value] || null
}
function resolveWidgetDefaults(widgetSettings, themeColours) {
  const ws = widgetSettings || {}
  const out = { ...ws }
  /* Replace role-name colour fields with their resolved hex so widget.eta
     can paint CSS custom properties without further lookups. */
  const colourFields = [
    'button_bg', 'button_fg', 'border_colour',
    'cal_open_bg', 'cal_open_fg', 'cal_open_border',
    'cal_closed_bg', 'cal_closed_fg', 'cal_closed_border',
  ]
  for (const k of colourFields) {
    out[k] = resolveRoleHex(ws[k], themeColours)
  }
  /* The confirmation page's buttons too (a role name reached the page as
     '#primary', so the button lost its colour). */
  if (Array.isArray(ws.confirmation_ctas)) {
    out.confirmation_ctas = ws.confirmation_ctas.map(c => (c && typeof c === 'object')
      ? { ...c, url: siteLink(c.url), bg: resolveRoleHex(c.bg, themeColours), fg: resolveRoleHex(c.fg, themeColours) }
      : c)
  }
  return out
}

/* The booking widget's confirmation text when it comes in the widget's
   address (a page's Reservations widget block passes its own, the share link
   passes the saved one): anyone can write an address, so only plain
   formatting is kept. Paragraphs, line breaks, bold, italic, underline,
   lists, headings and links (their address through siteLink(), shared/links.js)
   stay, without attributes; every other tag goes, its text kept as text. Text
   saved in the tenant's widget settings is drawn as written. */
const CONFIRM_TAGS = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'a'])
// Kept as the nearest tag above, so their lines stay apart.
const CONFIRM_AS = { div: 'p', h1: 'h2', h5: 'h4', h6: 'h4' }
function confirmHtmlFromAddress(raw) {
  // Text keeps its entities (&amp; &nbsp; &#39;); a bare & < or > is escaped.
  const text = t => t.replace(/&(?![a-z]+;|#\d+;|#x[0-9a-f]+;)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  let out = ''
  for (const part of String(raw).slice(0, 2000).split(/(<[^<>]*>)/)) {
    if (!part) continue
    const tag = /^<(\/?)([a-z][a-z0-9]*)\b([^>]*)>$/i.exec(part)
    if (!tag) {
      if (!/^<[^<>]*>$/.test(part)) out += text(part) // a comment or <!doctype> goes
      continue
    }
    const name = CONFIRM_AS[tag[2].toLowerCase()] || tag[2].toLowerCase()
    if (!CONFIRM_TAGS.has(name)) continue
    if (tag[1]) { if (name !== 'br') out += '</' + name + '>'; continue }
    if (name !== 'a') { out += '<' + name + '>'; continue }
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(tag[3])
    const link = href && siteLink(String(href[1] ?? href[2] ?? href[3]).replace(/&(amp|#38|#x26);/gi, '&'))
    out += link
      ? '<a href="' + link.replace(/&/g, '&amp;') + '" target="_blank" rel="noopener noreferrer">'
      : '<a>'
  }
  return out.trim() || null
}

// confBody in the address that is the tenant's saved confirmation text (the
// Reservations widget page's share link copies it in): the widget uses the
// saved text, as written, as on the tenant's own site.
function isSavedConfirmText(raw, ws) {
  const saved = ws && ws.confirmation_body_html
  return !!(raw && saved && String(raw) === String(saved))
}

const SUBDOMAIN_RE = new RegExp(
  `^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\\.${env.PUBLIC_ROOT_DOMAIN.replace(/\./g, '\\.')}$`,
  'i',
)

const KNOWN_TEMPLATES = new Set(['classic', 'modern', 'onethai'])
const DEFAULT_TEMPLATE = 'classic'

/**
 * Extracts a tenant site identifier from the request's Host header.
 * Returns `{ slug, customDomain, isStaging, isPreview }` or null if the
 * host is bare-root / reserved subdomain. A `staging-{slug}` host resolves
 * to that tenant's slug with `isStaging: true`, a `preview-{slug}` host
 * with `isPreview: true` (a preview link's address) — both only ever on
 * the wildcard subdomain, never on a custom domain. A slug that still
 * starts with either prefix is no site's (the prefixes are reserved).
 */
export function resolveSiteHost(host) {
  if (!host) return null
  const hostname = host.split(':')[0].toLowerCase()
  if (hostname === env.PUBLIC_ROOT_DOMAIN.toLowerCase()) return null

  const m = hostname.match(SUBDOMAIN_RE)
  if (m) {
    let slug = m[1].toLowerCase()
    let isStaging = false
    let isPreview = false
    if (slug.startsWith(PREVIEW_PREFIX)) {
      isPreview = true
      slug = slug.slice(PREVIEW_PREFIX.length)
    } else if (slug.startsWith(STAGING_PREFIX)) {
      isStaging = true
      slug = slug.slice(STAGING_PREFIX.length)
    }
    if (!slug || RESERVED_SUBDOMAINS.has(slug) || slug.startsWith(STAGING_PREFIX) || slug.startsWith(PREVIEW_PREFIX)) return null
    return { slug, customDomain: null, isStaging, isPreview }
  }
  return { slug: null, customDomain: hostname, isStaging: false, isPreview: false }
}

// Back-compat for any importer
export function extractSubdomain(host) {
  return resolveSiteHost(host)?.slug ?? null
}

function templateOf(cfg) {
  const key = cfg?.template_key
  return KNOWN_TEMPLATES.has(key) ? key : DEFAULT_TEMPLATE
}

// Optional staging password (migration 158, services/stagingAccess.js).
// Every route in this plugin on a staging host asks for it, except these.
const STAGING_LOGIN_PATH = '/_staging/login'
const STAGING_OPEN = new Set(['/bimi.svg', '/.well-known/bimi.svg', '/robots.txt', STAGING_LOGIN_PATH])

/** The staging password for a slug's tenant, or null when there is none. */
async function stagingGate(slug) {
  const [ts] = await systemSql`
    SELECT ts.tenant_id
      FROM tenant_site ts
      JOIN tenants t ON t.id = ts.tenant_id AND t.is_active = true
     WHERE ts.subdomain_slug = ${slug}
     LIMIT 1
  `
  if (!ts) return null
  const access = await loadStagingAccess(ts.tenant_id)
  if (!access) return null
  return { tenantId: ts.tenant_id, hash: access.password_hash }
}

/** The name the staging password page shows: the website name (the Brand name), read only when the page is drawn. */
async function stagingName(tenantId) {
  const n = await withTenant(tenantId, tx => loadBusinessNames(tx, tenantId))
  return n?.website.name || ''
}

/** req.url without one query parameter (?staging_key, ?preview), for the redirect after a link is opened. */
function withoutParam(url, name) {
  const u = new URL(url, 'http://x')
  u.searchParams.delete(name)
  return safeNext(u.pathname + u.search)
}
const withoutKey = url => withoutParam(url, 'staging_key')

function renderStagingLogin(reply, { name, next, error }) {
  reply.header('Cache-Control', 'no-store')
  reply.header('X-Frame-Options', 'SAMEORIGIN')
  return reply.view('site/staging_login.eta', { name, next: safeNext(next), error })
}

export default async function siteRendererRoutes(app) {

  app.addHook('onRequest', async (req, reply) => {
    req.siteHost = resolveSiteHost(req.hostname || req.headers.host)
    if (req.siteHost?.isPreview) return previewGate(req, reply)
    // Belt-and-suspenders on top of the <meta name="robots"> tag in
    // head.eta (which only covers HTML page renders) — this header
    // covers every response on a staging host, including robots.txt/
    // sitemap.xml/non-HTML routes, and works even for crawlers that
    // ignore HTML meta tags.
    if (!req.siteHost?.isStaging) return
    reply.header('X-Robots-Tag', 'noindex, nofollow')

    // Staging password: a valid cookie, or a signed preview link from the
    // Website admin (sets the cookie, then the same URL without the key).
    if (STAGING_OPEN.has(req.routeOptions?.url)) return
    const gate = await stagingGate(req.siteHost.slug)
    if (!gate || cookieOk(readCookie(req), gate.tenantId, gate.hash)) return
    const key = req.query?.staging_key
    const read = req.method === 'GET' || req.method === 'HEAD'
    if (read && key && previewKeyOk(key, gate.tenantId, gate.hash)) {
      reply.header('Set-Cookie', setCookieHeader(cookieValue(gate.tenantId, gate.hash)))
      reply.redirect(withoutKey(req.url), 302)
      return reply
    }
    reply.code(401)
    await renderStagingLogin(reply, {
      name: await stagingName(gate.tenantId),
      next: key ? withoutKey(req.url) : req.url,
      error: key ? 'That preview link has expired. Open staging from the Website page again, or enter the password.' : null,
    })
    return reply
  })

  /*
   * A preview address (website S3 part 3). Every answer: not indexed, not
   * stored, no referrer. Then, for a route PREVIEW_ROUTES lets through, the
   * link: a ?preview= token wins over the cookie and, when it is running,
   * sets the cookie (until the link ends) and sends the visitor to the same
   * address without it, so the token doesn't stay in the address bar or the
   * history. An ended or stopped link shows "This preview link has ended"
   * (410) and clears the cookie. A token that finds no link (one tidied away
   * a day after it ended or was stopped, tidyCopies(), or a link cut short)
   * gets the same page worded for both, 404, as the two can't be told apart;
   * no token or cookie at all is not found. A token is one of this
   * address's site's or nothing (readPreviewLink()).
   * A page route then gets the link's copy on req.siteHost.preview, which
   * loadTenantBundle() draws.
   */
  async function previewGate(req, reply) {
    reply.header('X-Robots-Tag', 'noindex, nofollow')
    reply.header('Cache-Control', 'no-store')
    reply.header('Referrer-Policy', 'no-referrer')
    const read = req.method === 'GET' || req.method === 'HEAD'
    const use = read ? PREVIEW_ROUTES[req.routeOptions?.url] : null
    if (use === 'open') return
    const clear = () => reply.header('Set-Cookie', setCookieHeader('', { name: PREVIEW_COOKIE, maxAge: 0 }))
    const notFound = async message => {
      await renderNotFound(reply, message)
      return reply
    }
    const ended = async tenantId => {
      clear()
      reply.code(410)
      await reply.view('site/preview_ended.eta', { name: await stagingName(tenantId) })
      return reply
    }
    // No link for the token: never made, cut short, or ended and since
    // removed. A cookie that found none is cleared; an address's token
    // leaves the cookie of another link alone.
    const gone = async ({ fromCookie = false } = {}) => {
      if (fromCookie) clear()
      reply.code(404)
      await reply.view('site/preview_ended.eta', { gone: true })
      return reply
    }
    if (!use) return notFound('Page not found')

    const slug = req.siteHost.slug
    const asked = Array.isArray(req.query?.preview) ? req.query.preview[0] : req.query?.preview
    if (asked) {
      const found = await readPreviewLink(slug, asked)
      if (found.state === 'ended') return ended(found.tenantId)
      if (found.state !== 'ok') return gone()
      reply.header('Set-Cookie', setCookieHeader(String(asked), { name: PREVIEW_COOKIE, maxAge: Math.max(1, found.link.secondsLeft) }))
      reply.redirect(withoutParam(req.url, 'preview'), 302)
      return reply
    }
    const held = readCookie(req, PREVIEW_COOKIE)
    const found = held ? await readPreviewLink(slug, held) : { state: 'none' }
    if (found.state === 'ended') return ended(found.tenantId)
    if (held && found.state !== 'ok') return gone({ fromCookie: true })
    if (found.state !== 'ok') return notFound('Open the preview link you were sent to see this preview.')
    if (use === 'unavailable') return notFound('Not available in a preview')
    const snapshot = await loadPreviewCopy(found.link)
    if (!snapshot) return ended(found.link.tenantId)
    req.siteHost.preview = { ...found.link, snapshot }
  }

  // ── POST /_staging/login ─────────────────────────────────
  // The staging password form. Right password: cookie, back to the page.
  app.post(STAGING_LOGIN_PATH, { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!req.siteHost?.isStaging) return reply.callNotFound()
    const next = safeNext(req.body?.next)
    const gate = await stagingGate(req.siteHost.slug)
    if (!gate) return reply.redirect(next, 303)
    if (!(await checkPassword(req.body?.password, gate.hash))) {
      reply.code(401)
      return renderStagingLogin(reply, { name: await stagingName(gate.tenantId), next, error: 'That password isn\'t right.' })
    }
    reply.header('Set-Cookie', setCookieHeader(cookieValue(gate.tenantId, gate.hash)))
    return reply.redirect(next, 303)
  })

  async function serveBimi(req, reply) {
    if (!req.siteHost) return reply.callNotFound()
    const { slug, customDomain } = req.siteHost
    const [row] = slug
      ? await systemSql`SELECT bimi_svg FROM tenant_site WHERE subdomain_slug = ${slug} LIMIT 1`
      : await systemSql`SELECT bimi_svg FROM tenant_site WHERE lower(custom_domain) = ${customDomain} AND custom_domain_verified = true LIMIT 1`
    if (!row?.bimi_svg) {
      reply.code(404).type('text/plain')
      return 'Not found'
    }
    reply
      .header('Content-Type', 'image/svg+xml; charset=utf-8')
      .header('Cache-Control', 'public, max-age=3600')
      .header('Access-Control-Allow-Origin', '*')
    return row.bimi_svg
  }

  app.get('/bimi.svg', serveBimi)
  app.get('/.well-known/bimi.svg', serveBimi)

  // Shared block renderers the Eta partials call (it.siteBlocks), so a
  // block's styles live in one file used by the site and the builder canvas.
  // The site's fonts load with their italics (words can be set in italics).
  const siteFontsUrl = names => googleFontsUrl(names, { italic: true })
  // A legal page's drawn HTML with {brand} and {legal_name} filled in, the
  // names escaped for HTML (decision 7 in docs/BUSINESS_NAMES.md;
  // shared/page_body.eta). Other words in braces are left as they are.
  const fillPageNames = (html, values) => fillNames(html, values, { html: true }).text
  const SITE_BLOCKS = { headingLayout, ctaLayout, heroLayout, HERO_ACCENT_CSS, blockFont, styleString, googleFontsUrl: siteFontsUrl, FONT_WEIGHTS, isGoogleFont, themeFonts, themeFontName, fontStack, accentFontStyle, allergenKey, shopInk, menuItemPrices, menuCurrency,
    sanitizeAnchorId, resolveBlockAnchor, claimAnchor, findUsContent, contactHasContent, contactSocials, SOCIAL_LABELS, siteLink, scriptJson,
    columnsLayout, columnsClass, columnsCss, blockStyle, blockClass, blockCssClass, designFonts, blockBaseCss, siteColours, onColour, whiteWords, INK, BAND, UNSTYLED_BLOCKS, blockShown,
    faqAnswerLines, faqPageSchema, siteLanguage, galleryOverlay, galleryOverlayLook, galleryIconSvg, GALLERY_BREAKS,
    // The names (it.names, siteDataSvc.js): the footer's lines, the legal pages.
    copyrightLine, companyLine, isLegalPage, fillPageNames,
    // A page's address (the footer's legal links, the cookie banner's policy link).
    pagePath }

  // The group's own fonts (brand fonts, migration 377): every face's
  // @font-face rule in the page's head (shared/head.eta; a browser fetches
  // only the files the page's words use), and the families' names (the
  // booking widget block passes one to its frame only when it is one).
  const brandFontData = async tenantId => {
    const fonts = await brandFontsOf(tenantId)
    return { brandFontCss: fontFaceCss(fonts), brandFamilies: brandFamilies(fonts) }
  }

  const renderSite = async (reply, view, data) => {
    const tpl = templateOf(data.config)
    // Staging may be behind a password: never let a shared cache keep it.
    // A preview is never stored at all.
    reply.header('Cache-Control', data.sitePreview ? 'no-store' : data.isStaging ? 'private, no-cache' : 'public, max-age=0, must-revalidate')
    reply.header('X-Frame-Options', 'SAMEORIGIN')
    // anchorsUsed: the element ids the page's blocks have taken, so two
    // blocks never give the page one id twice (blocks/renderer.eta).
    // faqSchema: the questions the page's FAQ blocks show, for its one
    // FAQPage (blocks/faq.eta, shared/chrome_footer.eta).
    return reply.view(`site/templates/${tpl}/${view}.eta`, {
      ...data, siteBlocks: SITE_BLOCKS, anchorsUsed: new Set(), faqSchema: [], ...(await brandFontData(data.tenant_id)),
    })
  }

  const renderNotFound = async (reply, message = 'Site not found') => {
    reply.code(404)
    return reply.view('site/not-found.eta', {
      message,
      rootDomain: env.PUBLIC_ROOT_DOMAIN,
    })
  }

  const orderingVenues = async bundle => {
    const ids = (bundle.venues || []).map(v => v.id)
    if (!ids.length) return []
    const rows = await systemSql`SELECT venue_id FROM ordering_settings WHERE venue_id = ANY(${ids}::uuid[]) AND is_enabled = true`
    const on = new Set(rows.map(r => r.venue_id))
    return bundle.venues.filter(v => on.has(v.id))
  }

  // Promotions running today (switched on, within their dates, not used
  // up), for the Promo block (blocks/promo_cta.eta): { [id]: card }. Live
  // data, not part of the published snapshot, so a block hides itself as
  // soon as its promotion ends. A code promotion's code is on the card
  // because putting it in a Promo block is how an operator publishes it.
  const sitePromotions = async bundle => {
    if (!bundle.tenant_id) return {}
    const rows = await withTenant(bundle.tenant_id, tx => listPromotions(tx, bundle.tenant_id))
    if (!rows.length) return {}
    const first = (bundle.venues || [])[0] || {}
    const today = venueNow(first.timezone || 'Europe/London').date
    const money = p => formatPence(p, first.currency || 'GBP')
    const ordering = bundle.ordering_venues || []
    const out = {}
    for (const p of rows) {
      if (!promoRunning(p, today)) continue
      // An offer for one venue links to that venue's ordering page when
      // guests would otherwise have to pick a location first.
      const only = p.venue_ids?.length === 1 && ordering.length > 1 ? ordering.find(v => v.id === p.venue_ids[0]) : null
      out[p.id] = {
        id: p.id, name: p.name, description: p.description, badge_text: p.badge_text,
        apply_mode: p.apply_mode, code: p.apply_mode === 'code' ? p.code : null,
        summary: promoSummary(p, money), terms: promoTerms(p, money),
        link: promoLink(p, only ? '/locations/' + only.slug + '/order' : '/order'),
      }
    }
    return out
  }

  // What a page's blocks read live on every request, never from the publish snapshot.
  const addLiveData = async bundle => {
    // Venues taking online orders, for the Online ordering block
    // (blocks/online_ordering.eta), which can sit on any page.
    bundle.ordering_venues = await orderingVenues(bundle)
    bundle.site_promotions = await sitePromotions(bundle)
    // The Loyalty block (blocks/loyalty_cta.eta): live, like promotions, so it
    // hides itself as soon as loyalty or its web app is switched off.
    bundle.site_loyalty = bundle.tenant_id ? await withTenant(bundle.tenant_id, tx => loyaltyTeaser(tx, bundle.tenant_id)) : null
    // The gift voucher shop block (blocks/voucher_shop.eta, W2): null while
    // Vouchers are off, so the block shows nothing and /vouchers is not found.
    bundle.site_vouchers = bundle.tenant_id ? await withTenant(bundle.tenant_id, tx => siteVouchers(tx, bundle.tenant_id)) : null
    return bundle
  }

  const loadOrRender404 = async (req, reply) => {
    if (!req.siteHost) return null
    const bundle = await loadTenantBundle(req.siteHost)
    if (!bundle) {
      await renderNotFound(reply)
      return null
    }
    return addLiveData(bundle)
  }

  /**
   * The site's tenant from the host (tenant_site, system mode), published or
   * not, as the voucher page finds it; or null. An active tenant only, as
   * resolveTenantSite() (the rest of the site) and tenantOfSlug() (the shop's
   * API) find it: a deactivated tenant's /vouchers and /v/<token> are not
   * found, never a branded page whose API answers 404 (W2 review fixes).
   */
  async function hostTenant(req) {
    const { slug, customDomain } = req.siteHost
    const [row] = slug
      ? await systemSql`
          SELECT ts.tenant_id FROM tenant_site ts JOIN tenants t ON t.id = ts.tenant_id AND t.is_active
           WHERE ts.subdomain_slug = ${slug} LIMIT 1`
      : await systemSql`
          SELECT ts.tenant_id FROM tenant_site ts JOIN tenants t ON t.id = ts.tenant_id AND t.is_active
           WHERE lower(ts.custom_domain) = ${customDomain} AND ts.custom_domain_verified = true LIMIT 1`
    return row?.tenant_id || null
  }

  /**
   * The tenant pages the sitemap or llms.txt lists: the Gift vouchers page
   * only while Vouchers are on (it is not found while they are off); the
   * members' Loyalty page only where `loyalty` (llms.txt, not the sitemap);
   * never a page hidden from search engines (noindex, migration 335).
   */
  const listedPages = async (bundle, { loyalty = false } = {}) => {
    const vouchersOn = bundle.tenant_id && bundle.pages.some(p => p.system_key === VOUCHERS_PAGE_KEY)
      ? !!(await withTenant(bundle.tenant_id, tx => siteVouchers(tx, bundle.tenant_id)))
      : false
    return bundle.pages.filter(p => !p.noindex && (loyalty || p.system_key !== LOYALTY_PAGE_KEY) && (p.system_key !== VOUCHERS_PAGE_KEY || vouchersOn))
  }

  const baseCtx = (req, bundle) => {
    const host = (req.hostname || req.headers.host || '').split(':')[0]
    const siteUrl = `${env.PUBLIC_SITE_SCHEME}://${host || bundle.tenant_site.subdomain_slug + '.' + env.PUBLIC_ROOT_DOMAIN}`
    return {
      ...bundle,
      rootDomain: env.PUBLIC_ROOT_DOMAIN,
      siteUrl,
      // The address of the page being drawn: its canonical link (shared/head.eta).
      // The address asked for, without its query or a trailing slash: the
      // page's canonical link (head.eta). Not shared/sitePages.js pagePath().
      requestPath: String(req.url || '/').split('?')[0].replace(/\/+$/, '') || '/',
      isStaging: !!req.siteHost?.isStaging,
      // A preview link's band (shared/preview_band.eta), and what the page
      // leaves out in a preview (no analytics, no cookie banner, no app
      // install, live blocks switched off: shared/head.eta, blocks/renderer.eta).
      sitePreview: bundle.preview ? previewBand(bundle.preview, bundle.venues?.[0]?.timezone) : null,
    }
  }

  // ── GET /_preview/block ──────────────────────────────────
  // One block for the page builder's live preview (services/blockPreview.js):
  // the draft site, as staging shows it, with the block as the builder has
  // it (saved or not). Only the admin may frame it; never cached or
  // indexed. In production only on the site's own address, which is where
  // the builder's link points.
  app.get('/_preview/block', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    reply.header('X-Robots-Tag', 'noindex, nofollow')
    reply.header('Content-Security-Policy', `frame-ancestors 'self' ${officeOrigin()}`)
    // Helmet's X-Frame-Options: SAMEORIGIN would stop the admin framing it;
    // frame-ancestors above says who may.
    reply.removeHeader('X-Frame-Options')
    reply.raw.removeHeader('X-Frame-Options')
    const gone = () => {
      reply.code(404)
      return reply.view('site/not-found.eta', {
        message: 'This preview has run out. The page builder makes a new one by itself.',
        rootDomain: env.PUBLIC_ROOT_DOMAIN,
      })
    }
    // Never on a preview link's address (PREVIEW_ROUTES refuses it there first).
    if (req.siteHost?.isPreview) return gone()
    const p = await readBlockPreview(req.query?.t)
    if (!p) return gone()
    if (env.NODE_ENV === 'production' && (req.siteHost?.slug !== p.s || req.siteHost?.isStaging)) return gone()
    const tenantBundle = await loadTenantBundle({ slug: p.s, isStaging: true })
    if (!tenantBundle || tenantBundle.tenant_id !== p.t) return gone()
    const venue = p.v ? (tenantBundle.venues || []).find(v => v.id === p.v) : null
    const bundle = (venue && await loadLocationBundle(tenantBundle, venue.slug)) || tenantBundle
    // What the page's blocks read live (ordering venues, promotions, loyalty, gift vouchers).
    await addLiveData(bundle)
    const block = { id: String(p.b.id || 'preview'), type: p.b.type, data: p.b.data || {} }
    bundle.reviews_by_block = { ...(bundle.reviews_by_block || {}), ...(await loadReviewsForBlocks(p.t, [block])) }
    return reply.view('site/block_preview.eta', {
      ...baseCtx(req, bundle),
      ...(await brandFontData(p.t)),
      isStaging: true,
      block,
      blockPreview: {
        type: block.type, sample: !!p.o?.sample,
        // The sample member's gift voucher (the card's Vouchers tab), while Gift vouchers are on.
        ...(p.o?.sample && block.type === 'loyalty_card' && bundle.site_vouchers ? { sample_vouchers: [sampleHeldVoucher()] } : {}),
      },
      siteBlocks: SITE_BLOCKS,
    })
  })

  // ── Home (tenant) ──────────────────────────────────────
  app.get('/', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const bundle = await loadOrRender404(req, reply)
    if (!bundle) return
    return renderSite(reply, 'index', {
      ...baseCtx(req, bundle),
      page: { kind: 'home' },
    })
  })

  // ── Locations index ────────────────────────────────────
  // Single-venue tenants have no dedicated Location page at all — that
  // venue's data (find us, hours, gallery, menus, allergens) already
  // renders as blocks on the tenant home page, so both /locations and
  // /locations/:slug just go home.
  app.get('/locations', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const bundle = await loadOrRender404(req, reply)
    if (!bundle) return
    if (soleVenueOf(bundle.venues)) return reply.redirect('/', 302)
    if (bundle.tenant_site.hide_locations_index) {
      return renderNotFound(reply, 'Locations index disabled')
    }
    return renderSite(reply, 'locations', {
      ...baseCtx(req, bundle),
      page: { kind: 'locations' },
    })
  })

  // ── Single location ────────────────────────────────────
  app.get('/locations/:venueSlug', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const tenantBundle = await loadOrRender404(req, reply)
    if (!tenantBundle) return
    if (soleVenueOf(tenantBundle.venues)) return reply.redirect('/', 302)
    const bundle = await loadLocationBundle(tenantBundle, req.params.venueSlug)
    if (!bundle) return renderNotFound(reply, 'Location not found')
    return renderSite(reply, 'location', {
      ...baseCtx(req, bundle),
      page: { kind: 'location' },
    })
  })

  // ── Single location: menu list ─────────────────────────
  app.get('/locations/:venueSlug/menu', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const tenantBundle = await loadOrRender404(req, reply)
    if (!tenantBundle) return
    const bundle = await loadLocationBundle(tenantBundle, req.params.venueSlug)
    if (!bundle) return renderNotFound(reply, 'Location not found')
    if (bundle.config.show_menu === false) return renderNotFound(reply, 'Menu not available')
    return renderSite(reply, 'menu', {
      ...baseCtx(req, bundle),
      page: { kind: 'menu' },
      activeMenu: null,
    })
  })

  // ── Single location: menu PDF ──────────────────────────
  app.get('/locations/:venueSlug/menu/:id', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const tenantBundle = await loadOrRender404(req, reply)
    if (!tenantBundle) return
    const bundle = await loadLocationBundle(tenantBundle, req.params.venueSlug)
    if (!bundle) return renderNotFound(reply, 'Location not found')
    if (bundle.config.show_menu === false) return renderNotFound(reply, 'Menu not available')
    const activeMenu = bundle.menus.find(m => m.id === req.params.id)
    if (!activeMenu) return renderNotFound(reply, 'Menu document not found')
    return renderSite(reply, 'menu', {
      ...baseCtx(req, bundle),
      page: { kind: 'menu' },
      activeMenu,
    })
  })

  // ── Tenant menu hub ────────────────────────────────────
  // Multi-venue: pick a location. Single-venue: skip the picker.
  app.get('/menu', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const bundle = await loadOrRender404(req, reply)
    if (!bundle) return
    const sole = soleVenueOf(bundle.venues)
    if (sole) return reply.redirect(`/locations/${sole.slug}/menu`, 302)
    return renderSite(reply, 'menu_hub', {
      ...baseCtx(req, bundle),
      page: { kind: 'menu_hub' },
    })
  })

  // ── Web ordering (migration 122) ───────────────────────
  // /order                       single ordering venue: its menu; several: pick one
  // /locations/:venueSlug/order  one venue's ordering page
  // /order/status/:token         an order's live status (the token is the key)
  const renderOrder = (req, reply, bundle, extra) => renderSite(reply, 'order', {
    ...baseCtx(req, bundle),
    page: { kind: 'order' },
    pageTitle: 'Order online – ' + bundle.names.website.name,
    ...extra,
  })

  // /order and /locations/:slug/order render the tenant's built-in
  // ordering page (migration 126, services/systemPages.js): whatever blocks
  // the operator put on it, with the Online ordering block showing the
  // venue (or the location picker) chosen here.
  const renderOrderPage = (req, reply, bundle, extra) => {
    const orderPage = (bundle.pages || []).find(p => p.system_key === ORDER_PAGE_KEY) || DEFAULT_ORDER_PAGE
    return renderSite(reply, 'page', {
      ...baseCtx(req, bundle),
      page: { kind: 'custom', ...orderPage },
      pageTitle: orderPage.title + ' – ' + bundle.names.website.name,
      ...extra,
    })
  }

  app.get('/order', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const bundle = await loadOrRender404(req, reply)
    if (!bundle) return
    const venues = bundle.ordering_venues
    if (!venues.length) return renderNotFound(reply, 'Online ordering is not available')
    if (venues.length === 1) return renderOrderPage(req, reply, bundle, { orderView: 'order', orderVenue: venues[0] })
    return renderOrderPage(req, reply, bundle, { orderView: 'pick', orderVenues: venues })
  })

  app.get('/locations/:venueSlug/order', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const bundle = await loadOrRender404(req, reply)
    if (!bundle) return
    const venue = bundle.ordering_venues.find(v => v.slug === req.params.venueSlug)
    if (!venue) return renderNotFound(reply, 'Online ordering is not available here')
    return renderOrderPage(req, reply, bundle, { orderView: 'order', orderVenue: venue })
  })

  // ── Loyalty ─────────────────────────────────────────────
  // /loyalty renders the tenant's built-in Loyalty page (migration 214,
  // services/systemPages.js): whatever blocks the operator put on it around
  // the Loyalty card block (blocks/loyalty_card.eta). Not found while
  // loyalty or its web app is off. The page's manifest and worker keep it
  // installable as before (services/loyaltyPage.js); the stand-alone web
  // app is loyalty.<domain>/<slug> (routes/loyaltySite.js).
  app.get('/loyalty', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const bundle = await loadOrRender404(req, reply)
    if (!bundle) return
    if (!bundle.site_loyalty) return renderNotFound(reply, 'Loyalty isn\'t open here')
    const page = (bundle.pages || []).find(p => p.system_key === LOYALTY_PAGE_KEY) || DEFAULT_LOYALTY_PAGE
    return renderSite(reply, 'page', {
      ...baseCtx(req, bundle),
      page: { kind: 'custom', ...page },
      pageTitle: page.title + ' – ' + bundle.names.website.name,
      // Installable, except in a preview (its card is switched off there).
      loyaltyPwa: !bundle.preview,
    })
  })
  async function loyaltyApp(req, reply, what) {
    if (!req.siteHost) return reply.callNotFound()
    const { slug, customDomain } = req.siteHost
    const [row] = slug
      ? await systemSql`SELECT tenant_id, subdomain_slug FROM tenant_site WHERE subdomain_slug = ${slug} LIMIT 1`
      : await systemSql`SELECT tenant_id, subdomain_slug FROM tenant_site WHERE lower(custom_domain) = ${customDomain} AND custom_domain_verified = true LIMIT 1`
    if (row?.subdomain_slug) await serveLoyaltyApp(reply, { tenantId: row.tenant_id, slug: row.subdomain_slug, base: '/loyalty', what })
    // A Fastify reply is a thenable that resolves to undefined: whether it went is reply.sent, never the
    // awaited value (website steps' merge fixes: a not-found page was rendered after every page, "Reply was already sent").
    if (reply.sent) return reply
    return renderNotFound(reply, 'Loyalty isn\'t open here')
  }
  app.get('/loyalty/c/:token', (req, reply) => (req.siteHost ? reply.redirect('/loyalty', 302) : reply.callNotFound()))
  app.get('/loyalty/manifest.webmanifest', (req, reply) => loyaltyApp(req, reply, 'manifest'))
  app.get('/loyalty/sw.js', (req, reply) => loyaltyApp(req, reply, 'sw'))

  // ── The guest's gift voucher (gift vouchers step V5) ────
  // /v/<token>: the voucher its email links to, /v/<token>/print its print
  // page. The tenant comes from tenant_site by the host (system mode), as the
  // loyalty app's does, never from the published snapshot, so it works with
  // no published site (D29); here, so the staging password covers it.
  // services/voucherPage.js finds the voucher by the token's hash and this
  // tenant: a wrong token, or another tenant's, is a plain not found.
  async function voucherPage(req, reply, print) {
    if (!req.siteHost) return reply.callNotFound()
    const tenantId = await hostTenant(req)
    if (tenantId) await serveVoucherPage(reply, { tenantId, token: req.params.token, print })
    // Sent or not is reply.sent: the awaited reply resolves to undefined (website steps' merge fixes).
    if (reply.sent) return reply
    reply.header('X-Robots-Tag', 'noindex, nofollow')
    reply.header('Cache-Control', 'no-store')
    return renderNotFound(reply, 'Voucher not found')
  }
  app.get('/v/:token', (req, reply) => voucherPage(req, reply, false))
  app.get('/v/:token/print', (req, reply) => voucherPage(req, reply, true))

  // ── Gift vouchers (gift vouchers step W2, migration 331) ──
  // /vouchers: the tenant's built-in Gift vouchers page (services/
  // systemPages.js), whatever blocks the operator put round the shop block.
  // Not found while Vouchers are off. Then, in order (docs/VOUCHERS.md 9):
  //   1. the page from the bundle (the published snapshot; on staging, the draft);
  //   2. DEFAULT_VOUCHERS_PAGE for a site published before the page existed
  //      (newer than its snapshot), until it is published again, as /loyalty;
  //   3. with no published site, the stand-alone page (voucher_app.eta's shop
  //      view, services/voucherPage.js serveVoucherShop()): Vouchers need the
  //      site's address, not a published site (D29). Found from tenant_site by
  //      the host, as the voucher page is.
  app.get('/vouchers', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const NOT_SOLD = 'Gift vouchers aren\'t sold here'
    const found = await loadTenantBundle(req.siteHost)
    if (found) {
      const bundle = await addLiveData(found)
      if (!bundle.site_vouchers) return renderNotFound(reply, NOT_SOLD)
      const page = (bundle.pages || []).find(p => p.system_key === VOUCHERS_PAGE_KEY) || DEFAULT_VOUCHERS_PAGE
      return renderSite(reply, 'page', {
        ...baseCtx(req, bundle),
        page: { kind: 'custom', ...page },
        pageTitle: page.title + ' – ' + bundle.names.website.name,
      })
    }
    // A preview shows the copy's page or nothing, never the stand-alone shop.
    if (req.siteHost.isPreview) return renderNotFound(reply, NOT_SOLD)
    const tenantId = await hostTenant(req)
    if (tenantId) await serveVoucherShop(reply, { tenantId })
    // Sent or not is reply.sent: the awaited reply resolves to undefined (website steps' merge fixes).
    if (reply.sent) return reply
    return renderNotFound(reply, NOT_SOLD)
  })

  app.get('/order/status/:token', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const bundle = await loadOrRender404(req, reply)
    if (!bundle) return
    if (!/^[0-9a-f-]{36}$/i.test(req.params.token)) return renderNotFound(reply, 'Order not found')
    reply.header('X-Robots-Tag', 'noindex')
    return renderOrder(req, reply, bundle, { orderView: 'status', orderToken: req.params.token })
  })

  // ── Pages at their path (/p/menus/lunch: pages inside pages, migration 378) ──
  // The path is read from the raw address (req.raw.url, before decoding,
  // its query cut off), so an encoded slash or any % is no page's address.
  // pathSlugs() then findPageAt() (shared/pageTree.js) among one scope's
  // pages: the page at that path is drawn; a page that moved (no page at
  // that path, one with its last slug) 302s to its address with the query
  // kept, and is drawn instead where that address is the one asked for (so
  // a copy whose pages carry no path can't loop); else Page not found.
  const rawUrlOf = req => String(req.raw?.url ?? req.url ?? '')
  const rawPathOf = req => rawUrlOf(req).split('?')[0]
  const queryOf = req => { const u = rawUrlOf(req), i = u.indexOf('?'); return i < 0 ? '' : u.slice(i) }
  const pageAt = (req, pattern, pages) => {
    const m = pattern.exec(rawPathOf(req))
    return m ? findPageAt(pages, pathSlugs(m[1])) : null
  }
  const drawPage = (req, reply, bundle, page) => renderSite(reply, 'page', {
    ...baseCtx(req, bundle),
    page: { kind: 'custom', ...page },
  })

  // ── Tenant custom page ─────────────────────────────────
  app.get('/p/*', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const bundle = await loadOrRender404(req, reply)
    if (!bundle) return
    const found = pageAt(req, /^\/p\/(.*)$/, bundle.pages)
    if (!found) return renderNotFound(reply, 'Page not found')
    const { page, moved } = found
    if (moved) {
      const to = pagePath(page)
      if (to !== rawPathOf(req)) return reply.redirect(to + queryOf(req), 302)
    }
    // The built-in pages live at their own address (/order, /loyalty, /vouchers).
    if (page.system_key && SYSTEM_PAGES[page.system_key]) return reply.redirect(SYSTEM_PAGES[page.system_key].path, 302)
    return drawPage(req, reply, bundle, page)
  })

  // ── Venue custom page ──────────────────────────────────
  app.get('/locations/:venueSlug/p/*', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    const tenantBundle = await loadOrRender404(req, reply)
    if (!tenantBundle) return
    const bundle = await loadLocationBundle(tenantBundle, req.params.venueSlug)
    if (!bundle) return renderNotFound(reply, 'Location not found')
    const found = pageAt(req, /^\/locations\/[^/]+\/p\/(.*)$/, bundle.location_pages || [])
    if (!found) return renderNotFound(reply, 'Page not found')
    const { page, moved } = found
    if (moved) {
      const to = locationPagePath(bundle.venue.slug, page)
      if (to !== rawPathOf(req)) return reply.redirect(to + queryOf(req), 302)
    }
    return drawPage(req, reply, bundle, page)
  })

  // ── Sitemap / robots ───────────────────────────────────
  // Staging and preview addresses are never meant to be discoverable — no
  // point exposing a sitemap or llms.txt for them, and robots.txt
  // unconditionally disallows everything regardless of the tenant's real
  // is_published state.
  app.get('/sitemap.xml', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    if (req.siteHost.isStaging || req.siteHost.isPreview) return reply.callNotFound()
    const bundle = await loadTenantBundle(req.siteHost)
    if (!bundle) { reply.code(404); return 'Not found' }
    const host = (req.hostname || req.headers.host || '').split(':')[0]
    const base = `${env.PUBLIC_SITE_SCHEME}://${host}`
    const multiVenue = bundle.venues.length > 1
    const urls = [
      `${base}/`,
      ...((multiVenue && !bundle.tenant_site.hide_locations_index) ? [`${base}/locations`] : []),
      ...(multiVenue ? bundle.venues.map(v => `${base}/locations/${v.slug}`) : []),
      ...(await listedPages(bundle)).map(p => base + pagePath(p)),
    ]
    const body =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      urls.map(u => `  <url><loc>${u}</loc></url>`).join('\n') +
      `\n</urlset>`
    reply.type('application/xml').send(body)
  })

  app.get('/robots.txt', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    if (req.siteHost.isStaging || req.siteHost.isPreview) {
      return reply.type('text/plain').send('User-agent: *\nDisallow: /\n')
    }
    const host = (req.hostname || req.headers.host || '').split(':')[0]
    const base = env.PUBLIC_SITE_SCHEME + '://' + host
    reply.type('text/plain').send(
      'User-agent: *\nAllow: /\nSitemap: ' + base + '/sitemap.xml\n\n' +
      '# AI/LLM readable content index\n# llms.txt: ' + base + '/llms.txt\n'
    )
  })

  app.get('/llms.txt', async (req, reply) => {
    if (!req.siteHost) return reply.callNotFound()
    if (req.siteHost.isStaging || req.siteHost.isPreview) return reply.callNotFound()
    const bundle = await loadTenantBundle(req.siteHost)
    if (!bundle) { reply.code(404); return 'Not found' }

    const host = (req.hostname || req.headers.host || '').split(':')[0]
    const base = env.PUBLIC_SITE_SCHEME + '://' + host
    const ts   = bundle.tenant_site
    const name = bundle.names.website.name
    const desc = ts.meta_description || ''

    const lines = []
    lines.push('# ' + name)
    lines.push('')
    if (desc) {
      lines.push('> ' + desc)
      lines.push('')
    }

    if (bundle.venues.length > 1) {
      lines.push('## Locations')
      lines.push('')
      for (const v of bundle.venues) {
        const addr = [v.address_line1, v.city, v.postcode].filter(Boolean).join(', ')
        lines.push('- [' + v.name + '](' + base + '/locations/' + v.slug + ')' + (addr ? ': ' + addr : ''))
      }
      lines.push('')
    }

    if (bundle.venues.length) {
      lines.push('## Book a Table')
      lines.push('')
      for (const v of bundle.venues) {
        lines.push('- [Book at ' + v.name + '](' + base + '/reservations/' + v.id + ')')
      }
      lines.push('')
    }

    if (bundle.venues.length > 1 && !ts.hide_locations_index) {
      lines.push('## Browse All Locations')
      lines.push('')
      lines.push('- ' + base + '/locations')
      lines.push('')
    }

    const pages = await listedPages(bundle, { loyalty: true })
    if (pages.length) {
      lines.push('## Pages')
      lines.push('')
      for (const p of pages) {
        lines.push('- [' + p.title + '](' + base + pagePath(p) + ')')
      }
      lines.push('')
    }

    lines.push('## Machine-Readable Data')
    lines.push('')
    lines.push('- [sitemap.xml](' + base + '/sitemap.xml)')

    reply.type('text/plain').send(lines.join('\n') + '\n')
  })

  // ── Reservations widget — venue direct (deep link) ─────
  // Works on apex AND any tenant subdomain — no siteHost gate.
  // Replaced the legacy /widget/* routes (buggy slot filter, native
  // date input). New widget at views/site/reservations_widget.eta.
  app.get('/reservations/:venueId', async (req, reply) => {
    const venueId = req.params.venueId
    const theme   = req.query.theme === 'dark' ? 'dark' : 'light'
    const accentRaw = String(req.query.accent || '')
    const accent  = /^#?[0-9a-fA-F]{6}$/.test(accentRaw)
      ? (accentRaw.startsWith('#') ? accentRaw : '#' + accentRaw)
      : null
    /* Optional: parent passes ?bg= and ?text= so the widget melts visually
       into the host card (no white-on-cream double-card effect). */
    const _hex = (s) => {
      const v = String(s || '').replace(/^#/, '')
      return /^[0-9a-fA-F]{6}$/.test(v) ? '#' + v : null
    }
    const bg   = _hex(req.query.bg)
    const text = _hex(req.query.text)
    /* Widget chrome customisation. All optional — render path falls back
       to tenant_site.widget_settings for anything not in the URL, then
       to built-in defaults. */
    const _intInRange = (s, lo, hi) => {
      const n = parseInt(s, 10)
      return Number.isFinite(n) && n >= lo && n <= hi ? n : null
    }
    const widgetCustom = {
      headerShow:     req.query.headerShow === '0' ? false
                    : req.query.headerShow === '1' ? true : null,
      headerText:     req.query.header     ? String(req.query.header).slice(0, 120)     : null,
      subheaderText:  req.query.sub        ? String(req.query.sub).slice(0, 160)        : null,
      buttonBg:       _hex(req.query.btnBg),
      buttonFg:       _hex(req.query.btnFg),
      buttonRadiusPx: _intInRange(req.query.btnR,  0, 40),
      cardRadiusPx:   _intInRange(req.query.cardR, 0, 40),
      borderColour:   _hex(req.query.brd),
      fontFamily:     req.query.font   ? String(req.query.font).slice(0, 100)   : null,
      fontSizePx:     _intInRange(req.query.fontS, 11, 22),
      // Per-element typography
      fontCalendarFamily: req.query.calFont  ? String(req.query.calFont).slice(0, 100)  : null,
      fontCalendarSizePx: _intInRange(req.query.calSz,  10, 28),
      fontSlotsFamily:    req.query.slotFont ? String(req.query.slotFont).slice(0, 100) : null,
      fontSlotsSizePx:    _intInRange(req.query.slotSz, 10, 28),
      // Calendar day colours (overrides resolve from role names → hex
      // upstream when reading tenant defaults; URL params are hex direct).
      calOpenBg:      _hex(req.query.coBg),
      calOpenFg:      _hex(req.query.coFg),
      calOpenBorder:  _hex(req.query.coBd),
      calClosedBg:    _hex(req.query.ccBg),
      calClosedFg:    _hex(req.query.ccFg),
      calClosedBorder:_hex(req.query.ccBd),
      largePartyText: req.query.lp     ? String(req.query.lp).slice(0, 300)     : null,
      debugEnabled:   req.query.debug === '1' ? true
                    : req.query.debug === '0' ? false : null,
      // ── Confirmation page ─────────────────────────────────
      confirmHeading:  req.query.confHead ? String(req.query.confHead).slice(0, 200) : null,
      confirmBodyHtml: req.query.confBody ? confirmHtmlFromAddress(req.query.confBody) : null,
      confirmCtas:     (() => {
        try {
          const raw = JSON.parse(decodeURIComponent(req.query.ctas || ''))
          if (!Array.isArray(raw)) return null
          return raw.slice(0, 6).map(c => ({
            label: String(c.label || '').slice(0, 80),
            url:   siteLink(String(c.url || '').slice(0, 300)),
            bg:    _hex(c.bg) || null,
            fg:    _hex(c.fg) || null,
          })).filter(c => c.label && c.url)
        } catch { return null }
      })(),
    }

    const [venue] = await systemSql`
      SELECT v.id, v.tenant_id, v.name, v.timezone,
             br.slot_duration_mins, br.min_covers, br.max_covers,
             br.book_until_days, br.hold_ttl_secs,
             ts.primary_colour, ts.font_family,
             ts.widget_settings, ts.theme,
             wc.hero_heading,
             dr.requires_deposit, dr.deposit_type, dr.deposit_amount, dr.currency, dr.refund_hours_before, dr.bands, dr.collect, dr.cancel_charge_hours
        FROM venues v
        LEFT JOIN booking_rules  br ON br.venue_id  = v.id
        LEFT JOIN tenant_site    ts ON ts.tenant_id = v.tenant_id
        LEFT JOIN website_config wc ON wc.venue_id  = v.id
        LEFT JOIN deposit_rules  dr ON dr.venue_id  = v.id
       WHERE v.id = ${venueId} AND v.is_active = true
       LIMIT 1
    `
    if (!venue) {
      reply.code(404)
      return reply.view('site/not-found.eta', { message: 'Venue not found', rootDomain: env.PUBLIC_ROOT_DOMAIN })
    }

    reply.header('X-Frame-Options', 'ALLOWALL')
    reply.header('Content-Security-Policy', "frame-ancestors *")
    /* Pre-prod: no caching on the widget HTML so iterating on the
       widget JS (filter logic, calendar, etc.) is immediate. Flip to
       `public, max-age=300` once the widget stabilises. */
    reply.header('Cache-Control', 'no-cache, no-store, must-revalidate')

    // The widget's own name: the website name for this location (its own
    // Site name while it uses its own look, else the Brand name), live.
    const names = await withTenant(venue.tenant_id, tx => loadBusinessNames(tx, venue.tenant_id, { venueId: venue.id }))

    if (isSavedConfirmText(req.query.confBody, venue.widget_settings)) widgetCustom.confirmBodyHtml = null
    // The group's own fonts: a name the widget takes (_knownFont) and its @font-face rules.
    const ownFonts = await brandFontsOf(venue.tenant_id)
    return reply.view('site/reservations_widget.eta', {
      brandFamilies: brandFamilies(ownFonts), brandFontCss: fontFaceCss(ownFonts),
      mode: 'venue',
      venues: [{
        id:                  venue.id,
        name:                venue.name,
        slot_duration_mins:  venue.slot_duration_mins ?? 90,
        min_covers:          venue.min_covers ?? 1,
        max_covers:          venue.max_covers ?? 8,
        booking_window_days: venue.book_until_days ?? 30,
        hold_ttl_secs:       venue.hold_ttl_secs ?? 300,
        deposit:             depositPublic(venue, venue.requires_deposit ? await depositsOnline(venue.tenant_id) : false),
      }],
      initialVenueId: venue.id,
      siteName:       names?.website.name || '',
      // Relative path — the widget iframe and the API share an origin
      // (whichever subdomain the iframe is served from also proxies
      // /widget-api/* to the API), so a relative URL avoids CORS entirely.
      apiBase:        `/widget-api`,
      accent:         accent || venue.primary_colour || '#2563eb',
      theme,
      font_family:    venue.font_family || 'system-ui',
      bg, text,
      widgetCustom,
      scriptJson,
      tenantWidgetDefaults: resolveWidgetDefaults(venue.widget_settings, venue.theme && venue.theme.colors),
    })
  })

  // ── Reservations widget — tenant mode (location picker) ─
  // Loads ALL active venues for the tenant. Step 0 in the UI is
  // location selection; can be skipped via ?venue=<id> deep link.
  app.get('/reservations/tenant/:tenantId', async (req, reply) => {
    const tenantId = req.params.tenantId
    const theme    = req.query.theme === 'dark' ? 'dark' : 'light'
    const accentRaw = String(req.query.accent || '')
    const accent   = /^#?[0-9a-fA-F]{6}$/.test(accentRaw)
      ? (accentRaw.startsWith('#') ? accentRaw : '#' + accentRaw)
      : null
    const _hex = (s) => {
      const v = String(s || '').replace(/^#/, '')
      return /^[0-9a-fA-F]{6}$/.test(v) ? '#' + v : null
    }
    const bg   = _hex(req.query.bg)
    const text = _hex(req.query.text)
    const _intInRange = (s, lo, hi) => {
      const n = parseInt(s, 10)
      return Number.isFinite(n) && n >= lo && n <= hi ? n : null
    }
    const widgetCustom = {
      headerShow:     req.query.headerShow === '0' ? false
                    : req.query.headerShow === '1' ? true : null,
      headerText:     req.query.header     ? String(req.query.header).slice(0, 120)     : null,
      subheaderText:  req.query.sub        ? String(req.query.sub).slice(0, 160)        : null,
      buttonBg:       _hex(req.query.btnBg),
      buttonFg:       _hex(req.query.btnFg),
      buttonRadiusPx: _intInRange(req.query.btnR,  0, 40),
      cardRadiusPx:   _intInRange(req.query.cardR, 0, 40),
      borderColour:   _hex(req.query.brd),
      fontFamily:     req.query.font   ? String(req.query.font).slice(0, 100)   : null,
      fontSizePx:     _intInRange(req.query.fontS, 11, 22),
      // Per-element typography
      fontCalendarFamily: req.query.calFont  ? String(req.query.calFont).slice(0, 100)  : null,
      fontCalendarSizePx: _intInRange(req.query.calSz,  10, 28),
      fontSlotsFamily:    req.query.slotFont ? String(req.query.slotFont).slice(0, 100) : null,
      fontSlotsSizePx:    _intInRange(req.query.slotSz, 10, 28),
      // Calendar day colours (overrides resolve from role names → hex
      // upstream when reading tenant defaults; URL params are hex direct).
      calOpenBg:      _hex(req.query.coBg),
      calOpenFg:      _hex(req.query.coFg),
      calOpenBorder:  _hex(req.query.coBd),
      calClosedBg:    _hex(req.query.ccBg),
      calClosedFg:    _hex(req.query.ccFg),
      calClosedBorder:_hex(req.query.ccBd),
      largePartyText: req.query.lp     ? String(req.query.lp).slice(0, 300)     : null,
      debugEnabled:   req.query.debug === '1' ? true
                    : req.query.debug === '0' ? false : null,
      // ── Confirmation page ─────────────────────────────────
      confirmHeading:  req.query.confHead ? String(req.query.confHead).slice(0, 200) : null,
      confirmBodyHtml: req.query.confBody ? confirmHtmlFromAddress(req.query.confBody) : null,
      confirmCtas:     (() => {
        try {
          const raw = JSON.parse(decodeURIComponent(req.query.ctas || ''))
          if (!Array.isArray(raw)) return null
          return raw.slice(0, 6).map(c => ({
            label: String(c.label || '').slice(0, 80),
            url:   siteLink(String(c.url || '').slice(0, 300)),
            bg:    _hex(c.bg) || null,
            fg:    _hex(c.fg) || null,
          })).filter(c => c.label && c.url)
        } catch { return null }
      })(),
    }
    const initialVenueId = req.query.venue || null

    const [tenantSite] = await tenantSql(tenantId)`
      SELECT ts.primary_colour, ts.font_family, ts.widget_settings,
             ts.theme
        FROM tenants t
        LEFT JOIN tenant_site ts ON ts.tenant_id = t.id
       WHERE t.id = ${tenantId} AND t.is_active = true
       LIMIT 1
    `
    if (!tenantSite) {
      reply.code(404)
      return reply.view('site/not-found.eta', { message: 'Tenant not found', rootDomain: env.PUBLIC_ROOT_DOMAIN })
    }

    const venues = await tenantSql(tenantId)`
      SELECT v.id, v.name, v.timezone,
             br.slot_duration_mins, br.min_covers, br.max_covers,
             br.book_until_days, br.hold_ttl_secs,
             wc.address_line1, wc.city, wc.postcode,
             dr.requires_deposit, dr.deposit_type, dr.deposit_amount, dr.currency, dr.refund_hours_before, dr.bands, dr.collect, dr.cancel_charge_hours
        FROM venues v
        LEFT JOIN booking_rules  br ON br.venue_id  = v.id
        LEFT JOIN website_config wc ON wc.venue_id  = v.id
        LEFT JOIN deposit_rules  dr ON dr.venue_id  = v.id
       WHERE v.tenant_id = ${tenantId} AND v.is_active = true
       ORDER BY v.name
    `
    if (!venues.length) {
      reply.code(404)
      return reply.view('site/not-found.eta', { message: 'No bookable locations', rootDomain: env.PUBLIC_ROOT_DOMAIN })
    }
    const online = venues.some(v => v.requires_deposit) ? await depositsOnline(tenantId) : false
    // The widget's own name: the whole group's, so the Brand name.
    const names = await withTenant(tenantId, tx => loadBusinessNames(tx, tenantId))

    reply.header('X-Frame-Options', 'ALLOWALL')
    reply.header('Content-Security-Policy', "frame-ancestors *")
    /* Pre-prod: no caching on the widget HTML so iterating on the
       widget JS (filter logic, calendar, etc.) is immediate. Flip to
       `public, max-age=300` once the widget stabilises. */
    reply.header('Cache-Control', 'no-cache, no-store, must-revalidate')

    if (isSavedConfirmText(req.query.confBody, tenantSite.widget_settings)) widgetCustom.confirmBodyHtml = null
    const ownFonts = await brandFontsOf(tenantId)
    return reply.view('site/reservations_widget.eta', {
      brandFamilies: brandFamilies(ownFonts), brandFontCss: fontFaceCss(ownFonts),
      mode: 'tenant',
      venues: venues.map(v => ({
        id:                  v.id,
        name:                v.name,
        address_line1:       v.address_line1 || null,
        city:                v.city || null,
        postcode:            v.postcode || null,
        slot_duration_mins:  v.slot_duration_mins ?? 90,
        min_covers:          v.min_covers ?? 1,
        max_covers:          v.max_covers ?? 8,
        booking_window_days: v.book_until_days ?? 30,
        hold_ttl_secs:       v.hold_ttl_secs ?? 300,
        deposit:             depositPublic(v, online),
      })),
      initialVenueId,
      siteName:       names?.website.name || '',
      // Relative path — the widget iframe and the API share an origin
      // (whichever subdomain the iframe is served from also proxies
      // /widget-api/* to the API), so a relative URL avoids CORS entirely.
      apiBase:        `/widget-api`,
      accent:         accent || tenantSite.primary_colour || '#2563eb',
      theme,
      font_family:    tenantSite.font_family || 'system-ui',
      bg, text,
      widgetCustom,
      scriptJson,
      tenantWidgetDefaults: resolveWidgetDefaults(tenantSite.widget_settings, tenantSite.theme && tenantSite.theme.colors),
    })
  })
}
