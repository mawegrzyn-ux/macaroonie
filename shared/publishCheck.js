// shared/publishCheck.js
//
// The website's check before publishing (website builder step S2): what is
// about to go live that a guest would trip over. Run by the API over the
// staging bundles (api/src/services/publishCheckSvc.js) and shown in the
// Publish window, each problem with Go to block.
//
// Two levels (decision 4 in docs/WEBSITE_BUILDER.md):
//   error    broken links and test pages: publishing needs a tick to go ahead
//   warning  data blocks that will show nothing, pictures without alt text,
//            pages without a description, two blocks asking for one anchor,
//            block colours that are hard to read, a misspelt name
//            placeholder in the footer's copyright line or on a legal page
//            (shared/businessNames.js; guests would see it as typed)
// A hidden block (E3) is left out of everything: the site doesn't draw it.

import { resolveBlockAnchor, sanitizeAnchorId, SLOT_FIELD } from './blockAnchors.js'
import { SYSTEM_PAGES } from './sitePages.js'
import { findUsContent, contactHasContent } from './placeBlocks.js'
import { ctaLayout } from './ctaBlock.js'
import { galleryLinks } from './galleryBlock.js'
import { designContrasts, UNSTYLED_BLOCKS, MIN_CONTRAST, blockShown } from './blockStyle.js'
import { fillNames, WORDING_KEYS, FOOTER_KEYS } from './businessNames.js'
import { isLegalPage } from './sitePages.js'

// Words that mark a page as not meant for guests yet, in its title or address.
export const TEST_PAGE_WORDS = /\b(test|tests|testing|dummy|temp|tmp|untitled|lorem|ipsum|asdf)\b/i

// Contrast under MIN_CONTRAST (shared/blockStyle.js) is a warning.
export { MIN_CONTRAST }

// Addresses the site serves that are not pages the builder makes.
const OTHER_PATHS = /^\/(uploads|template-assets|reservations|widget-api|order-api|manage|v|webhooks)(\/|$)|^\/(sitemap\.xml|robots\.txt|llms\.txt|favicon\.ico)$/i
// A file (a picture, a PDF) rather than a page.
const FILE_PATH = /\.[a-z0-9]{2,5}$/i
// Data keys that hold a link (the LinkPicker's fields). A block's picture
// (`url` on the Image block) is a file or another site, never judged.
const LINK_KEYS = new Set(['link', 'url', 'href', 'cta_url', 'button_link', 'link_url'])

/** A page's blocks as the site draws them: hidden ones (and their children) left out (blockShown()). */
export function shownBlocks(blocks) {
  return (Array.isArray(blocks) ? blocks : []).filter(blockShown)
}

/** Every block the site draws, children of Columns and Tabs included, in page order. */
export function eachShownBlock(blocks, fn, parent = null) {
  for (const b of shownBlocks(blocks)) {
    fn(b, parent)
    const f = SLOT_FIELD[b.type]
    const slots = f && Array.isArray(b.data?.[f]) ? b.data[f] : []
    for (const s of slots) eachShownBlock(s?.blocks, fn, b)
  }
}

/** The ids a page's blocks give it, in page order, with repeats (the site keeps the first). */
export function anchorsOf(blocks) {
  const out = []
  eachShownBlock(blocks, b => {
    const id = resolveBlockAnchor(b.type, b.data)
    if (id) out.push({ id, block: b })
    if (b.type === 'tabs') {
      for (const tab of b.data?.tabs || []) {
        const a = sanitizeAnchorId(tab?.anchor)
        if (a) out.push({ id: a, block: b, tab: true })
      }
    }
  })
  return out
}

// Every link a block's own settings hold (not its children's): link fields,
// links in its text (href="...") and in FAQ answers ([words](link)).
function linksOf(block) {
  const out = []
  const slotKey = SLOT_FIELD[block.type]
  function walk(v, key) {
    if (typeof v === 'string') {
      if (LINK_KEYS.has(key)) out.push(v)
      if (v.includes('href=')) for (const m of v.matchAll(/href\s*=\s*["']([^"']*)["']/gi)) out.push(m[1])
      if (v.includes('](')) for (const m of v.matchAll(/\]\(([^)\s]+)\)/g)) out.push(m[1].replace(/%28/g, '(').replace(/%29/g, ')'))
      return
    }
    if (Array.isArray(v)) { for (const x of v) walk(x, key); return }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k)
  }
  for (const [k, v] of Object.entries(block.data || {})) {
    if (k === slotKey || k === 'design') continue
    // A gallery's buttons are read for the pictures it shows (galleryLinks()).
    if (block.type === 'gallery' && k === 'overlays') continue
    walk(v, k)
  }
  return [...new Set(out.map(s => String(s).trim()).filter(Boolean))]
}

/**
 * Why a link goes nowhere on the published site, or null when it goes
 * somewhere (or isn't one the check can judge: another site, an email, a
 * phone number). `site` is what the publish makes live (see checkSite).
 */
export function brokenLink(href, unit, site) {
  const v = String(href || '').trim()
  if (!v || !(v.startsWith('/') || v.startsWith('#')) || v.startsWith('//')) return null
  const anchors = blocks => anchorsOf(blocks).map(a => a.id)
  const missingOn = (blocks, a, where) =>
    (a && !anchors(blocks).includes(a)) ? 'goes to #' + a + ', which no block on ' + where + ' has (change the link, or give a block that anchor on its Advanced tab)' : null

  if (v.startsWith('#modal/')) {
    const [slug, a] = v.slice('#modal/'.length).split(':')
    const modal = (unit.venue_slug && (site.venuePages[unit.venue_slug] || []).find(p => p.kind === 'modal' && p.slug === slug))
      || site.tenantPages.find(p => p.kind === 'modal' && p.slug === slug)
    if (!modal) return 'opens the pop-up "' + slug + '", which isn\'t on the published site'
    return missingOn(modal.blocks, a, 'that pop-up')
  }
  if (v === '#') return null
  if (v.startsWith('#')) return missingOn(unit.blocks, v.slice(1), 'this page')

  const hashAt = v.indexOf('#')
  // A page's address with a pop-up to open on it (/p/about#modal/deal): the
  // page, then the pop-up.
  // The pop-up is looked for where the link goes: a location's address
  // opens that location's pop-ups (and the site's), any other the site's.
  if (hashAt > 0 && v.startsWith('modal/', hashAt + 1)) {
    const lm = v.slice(0, hashAt).match(/^\/locations\/([^/?]+)/)
    return brokenLink(v.slice(0, hashAt), unit, site)
      || brokenLink(v.slice(hashAt), { venue_slug: lm ? lm[1] : null, blocks: [] }, site)
  }
  const a = hashAt >= 0 ? v.slice(hashAt + 1) : ''
  let path = (hashAt >= 0 ? v.slice(0, hashAt) : v).split('?')[0]
  if (path.length > 1) path = path.replace(/\/+$/, '')
  if (OTHER_PATHS.test(path) || FILE_PATH.test(path)) return null

  if (path === '/' || path === '') return missingOn(site.homeBlocks, a, 'the home page')
  if (path === '/menu' || path.startsWith('/menu/') || path === '/locations') return null
  for (const [key, sys] of Object.entries(SYSTEM_PAGES)) {
    if (path === sys.path) {
      const page = site.tenantPages.find(p => p.system_key === key)
      return page ? missingOn(page.blocks, a, sys.what) : null
    }
  }
  // A pop-up is a page of its own at its address too (siteRenderer.js).
  let m = path.match(/^\/p\/([^/]+)$/)
  if (m) {
    const page = site.tenantPages.find(p => !p.system_key && p.slug === m[1])
    if (!page) return 'goes to ' + path + ', a page that isn\'t on the published site'
    return missingOn(page.blocks, a, 'that page')
  }
  m = path.match(/^\/locations\/([^/]+)(\/.*)?$/)
  if (m) {
    const venue = site.venues.find(x => x.slug === m[1])
    if (!venue) return 'goes to ' + path + ', a location that isn\'t on the site'
    const rest = m[2] || ''
    if (!rest) return missingOn(site.locationBlocks[venue.slug], a, 'that location page')
    if (rest === '/menu' || rest.startsWith('/menu/') || rest === '/order') return null
    const pm = rest.match(/^\/p\/([^/]+)$/)
    if (pm) {
      const page = (site.venuePages[venue.slug] || []).find(p => p.slug === pm[1])
      if (!page) return 'goes to ' + path + ', a page that isn\'t on the published site'
      return missingOn(page.blocks, a, 'that page')
    }
    return 'goes to ' + path + ', which isn\'t a page on the site'
  }
  return 'goes to ' + path + ', which isn\'t a page on the site'
}

/**
 * Whether a block draws nothing on the site, by the rule its partial uses
 * (api/src/views/site/blocks/*.eta); the reason, or null.
 */
export function emptyBlock(block, ctx) {
  const d = block.data || {}
  switch (block.type) {
    case 'opening_hours':
      return (ctx.opening_hours || []).length ? null
        : (ctx.venue_slug ? 'has no hours to show: set them on the Schedule page or in Opening hours'
          : 'shows hours only on a location page (or on the home page of a group with one location)')
    case 'find_us':
      return findUsContent(ctx.config || {}, d).has ? null : 'has no address or map to show'
    case 'contact':
      return contactHasContent(ctx.config || {}) ? null : 'has no phone, email or social links to show'
    case 'menu_inline':
      if (!d.menu_id) return 'has no menu picked'
      return (ctx.menus_by_id || {})[d.menu_id] ? null : 'shows a menu that no longer exists'
    case 'gallery':
      return ((ctx.gallery_items_by_block || {})[block.id] || []).length ? null : 'has no pictures to show'
    case 'reviews_band': {
      const items = d.source === 'db' ? ((ctx.reviews_by_block || {})[block.id] || []) : (Array.isArray(d.items) ? d.items : [])
      return items.length ? null : 'has no reviews to show'
    }
    case 'cta_strip':
      return ctaLayout(d).has ? null : 'has no heading, text or button words'
    case 'image':
      return d.url ? null : 'has no picture'
    default:
      return null
  }
}

/**
 * The misspelt name placeholders in text the site fills in ({brnad},
 * {legal name}), each as typed: the footer's copyright line takes
 * FOOTER_KEYS, a legal page WORDING_KEYS. Other words in braces are fine.
 */
export function misspeltNames(text, keys = WORDING_KEYS) {
  return fillNames(text, {}, { keys }).unknown
}

/** Every piece of text in a block's own data (not its Columns' or Tabs' blocks, which are checked as blocks). */
export function blockTexts(block) {
  const out = []
  const slot = SLOT_FIELD[block?.type]
  const walk = v => {
    if (typeof v === 'string') out.push(v)
    else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  for (const [k, v] of Object.entries(block?.data || {})) if (k !== slot) walk(v)
  return out
}

const fillWords = keys => keys.map(k => '{' + k + '}').join(', ').replace(/, ([^,]*)$/, ' or $1')
const nameProblem = (tokens, where, keys) =>
  'has ' + tokens.join(' and ') + ' ' + where + ', which ' + (tokens.length === 1 ? 'isn\'t a name' : 'aren\'t names') +
  ' we can fill in: use ' + fillWords(keys) + '. Guests would see it as typed'

/**
 * The check. `site` is what a publish makes live:
 *   units          the pages to check: [{ place, path, kind ('home' | 'location' | 'page' | 'modal'),
 *                  title, slug, description, venue_slug, blocks, ctx }], where ctx is the
 *                  page's data as the site draws it (config, opening_hours, menus_by_id,
 *                  gallery_items_by_block, reviews_by_block, media_alt, venue_slug)
 *   homeBlocks     the home page's blocks
 *   tenantPages    published pages and pop-ups with no location: [{ slug, kind, system_key, blocks }]
 *   venues         [{ slug }]
 *   venuePages     { [venue slug]: published pages and pop-ups }
 *   locationBlocks { [venue slug]: the location page's blocks }
 *   siteDescription the site's own description (SEO), the pages' fallback
 *   footer         the site's own footer (tenant_site.footer_config), for its copyright line
 * A page unit can also carry content (its HTML) and is_legal: a legal page's
 * names are filled in when it is shown (shared/sitePages.js isLegalPage()).
 * Returns { errors, warnings }, each [{ level, code, text, place, block_id, block_type, block_name }].
 */
export function checkSite(site) {
  const errors = [], warnings = []
  const add = (level, code, text, unit, block) => {
    const issue = {
      level, code, text, place: unit.place,
      block_id: block?.id || null, block_type: block?.type || null, block_name: block?.name || null,
    }
    ;(level === 'error' ? errors : warnings).push(issue)
  }

  // The site's own footer: its copyright line takes {year}, {brand} and {legal_name}.
  const siteFooter = misspeltNames(site.footer?.copyright_text, FOOTER_KEYS)
  if (siteFooter.length) {
    add('warning', 'name_placeholder', nameProblem(siteFooter, 'in its copyright line', FOOTER_KEYS),
      { place: { label: 'Footer', section: 'tenant-footer', venue_id: null, page_id: null } }, { id: null, type: 'footer' })
  }

  for (const unit of site.units || []) {
    // A legal page's own HTML is filled in when it is shown (only while it
    // has no blocks: a page with blocks never shows its HTML).
    const legal = (unit.kind === 'page' || unit.kind === 'modal') && isLegalPage(unit)
    if (legal && !(unit.blocks || []).length) {
      const inHtml = misspeltNames(unit.content, WORDING_KEYS)
      if (inHtml.length) add('warning', 'name_placeholder', nameProblem(inHtml, 'in its HTML', WORDING_KEYS), unit, null)
    }

    // Test pages about to go live.
    if ((unit.kind === 'page' || unit.kind === 'modal') && (TEST_PAGE_WORDS.test(unit.title || '') || TEST_PAGE_WORDS.test(String(unit.slug || '').replace(/[-_]/g, ' ')))) {
      add('error', 'test_page', 'looks like a test page and goes live with this publish. Untick Published on it, or rename it if it is meant for guests', unit, null)
    }
    // No description for search engines.
    if (unit.kind === 'home' && !String(site.siteDescription || '').trim()) {
      add('warning', 'no_description', 'has no description for search engines: add one in SEO', unit, null)
    } else if (unit.kind === 'page' && !String(unit.description || '').trim()) {
      add('warning', 'no_description', String(site.siteDescription || '').trim()
        ? 'has no description of its own: search engines show the site\'s'
        : 'has no description for search engines: add one in the page\'s Search and sharing', unit, null)
    }

    // Two blocks asking for one anchor: the second gets none.
    const seen = new Map()
    for (const a of anchorsOf(unit.blocks)) {
      if (seen.has(a.id) && seen.get(a.id) !== a.block.id) {
        add('warning', 'duplicate_anchor', 'asks for the anchor #' + a.id + ', which an earlier block on this page has: links go to the first. Give one of them another anchor (Advanced tab)', unit, a.block)
      } else if (!seen.has(a.id)) seen.set(a.id, a.block.id)
    }

    eachShownBlock(unit.blocks, block => {
      const shownLinks = block.type === 'gallery'
        ? galleryLinks(block.data, ((unit.ctx && unit.ctx.gallery_items_by_block) || {})[block.id])
        : []
      for (const href of new Set([...linksOf(block), ...shownLinks])) {
        const why = brokenLink(href, unit, site)
        if (why) add('error', 'broken_link', 'has a link that ' + why, unit, block)
      }
      const empty = emptyBlock(block, unit.ctx || {})
      if (empty) add('warning', 'empty_block', empty + ', so the site shows nothing for it', unit, block)

      // Names the site fills in: a footer's copyright line, a legal page's block text.
      if (block.type === 'footer') {
        const bad = misspeltNames(block.data?.copyright_text, FOOTER_KEYS)
        if (bad.length) add('warning', 'name_placeholder', nameProblem(bad, 'in its copyright line', FOOTER_KEYS), unit, block)
      } else if (legal) {
        const bad = [...new Set(blockTexts(block).flatMap(t => misspeltNames(t, WORDING_KEYS)))]
        if (bad.length) add('warning', 'name_placeholder', nameProblem(bad, 'in its text', WORDING_KEYS), unit, block)
      }

      const d = block.data || {}
      const alt = (unit.ctx && unit.ctx.media_alt) || {}
      if (block.type === 'image' && d.url && !String(d.alt || '').trim() && !String(alt[d.url] || '').trim()) {
        add('warning', 'missing_alt', 'has a picture with no alt text: add it on the block or in the Media library', unit, block)
      }
      if (block.type === 'gallery') {
        const items = ((unit.ctx && unit.ctx.gallery_items_by_block) || {})[block.id] || []
        const without = items.filter(x => !String(x.alt_text || '').trim()).length
        if (without) add('warning', 'missing_alt', 'has ' + without + ' picture' + (without === 1 ? '' : 's') + ' with no alt text: add it in the Media library', unit, block)
      }

      if (!UNSTYLED_BLOCKS.has(block.type)) {
        const colours = unit.ctx && unit.ctx.colours
        for (const c of designContrasts(d.design, colours, block.type)) {
          if (c.ratio < MIN_CONTRAST) {
            add('warning', 'contrast', 'has ' + c.what + ' that are hard to read (' + c.ratio.toFixed(1) + ' to 1, aim for ' + MIN_CONTRAST + ' or more): change its colours on the Design tab', unit, block)
          }
        }
      }
    })
  }
  return { errors, warnings }
}
