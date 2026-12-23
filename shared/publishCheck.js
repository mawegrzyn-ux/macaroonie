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
//            (shared/businessNames.js; guests would see it as typed), a
//            picture or PDF no longer stored (site.missingFiles: a website
//            version brought back from History can name files deleted or
//            replaced since, website S3 part 2; the API asks storage, the
//            rule only names where they are used, so it is never an error),
//            a link to a page's old address (the page moved inside another
//            or out of one: the site forwards it, findPageAt() in
//            shared/pageTree.js), the header's and footer's included, and
//            a published page inside a page that isn't published
// A hidden block (E3) is left out of everything: the site doesn't draw it.

import { resolveBlockAnchor, sanitizeAnchorId, SLOT_FIELD, ANCHOR_FALLBACK } from './blockAnchors.js'
import { SYSTEM_PAGES, pagePath, locationPagePath } from './sitePages.js'
import { pathSlugs, findPageAt } from './pageTree.js'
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

// A stored file's address inside a value: one of our uploads, or any web
// address (storage decides which are ours: its exists() answers null for the
// rest). Inside HTML too, so a picture in a page's text counts.
const FILE_REF = /(?:\/uploads\/|https?:\/\/)[^\s"'<>()\\]+/g
// At most this many addresses are looked up for one version.
export const MAX_FILE_LOOKUPS = 400

/** Every file address a value holds (block data, a page's HTML, a whole site copy), once each, in order. */
export function fileAddresses(value) {
  const out = new Set()
  const walk = v => {
    if (out.size >= MAX_FILE_LOOKUPS) return
    if (typeof v === 'string') {
      for (const m of v.matchAll(FILE_REF)) { if (out.size < MAX_FILE_LOOKUPS) out.add(m[0].replace(/[.,;:!?]+$/, '')) }
    } else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  walk(value)
  return [...out]
}

const PICTURE_FILE = /\.(jpe?g|png|gif|webp|avif|svg|ico|bmp)$/i
/** 'picture', 'pdf' or 'file', by the address's ending. */
export function fileKind(url) {
  const path = String(url || '').split(/[?#]/)[0]
  if (/\.pdf$/i.test(path)) return 'pdf'
  return PICTURE_FILE.test(path) ? 'picture' : 'file'
}

/** "2 pictures and 1 PDF": the missing files in words. */
export function filesWords(urls) {
  const n = { picture: 0, pdf: 0, file: 0 }
  for (const u of urls) n[fileKind(u)]++
  const parts = []
  if (n.picture) parts.push(n.picture + (n.picture === 1 ? ' picture' : ' pictures'))
  if (n.pdf) parts.push(n.pdf + (n.pdf === 1 ? ' PDF' : ' PDFs'))
  if (n.file) parts.push(n.file + (n.file === 1 ? ' file' : ' files'))
  return parts.join(' and ')
}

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

/** A link's address as the site reads it: the query cut off, the anchor apart, trailing slashes dropped. */
function linkTarget(v) {
  const hashAt = v.indexOf('#')
  let path = (hashAt >= 0 ? v.slice(0, hashAt) : v).split('?')[0]
  if (path.length > 1) path = path.replace(/\/+$/, '')
  return { path, anchor: hashAt >= 0 ? v.slice(hashAt + 1) : '' }
}

/**
 * The page an address below /p/ ('menus/lunch') goes to among `pages` (one
 * scope's): findPageAt()'s { page, moved }, or null. A built-in page lives at
 * its own address (/order), so /p/<its slug> finds nothing, as before.
 */
function pageAt(pages, rest) {
  return findPageAt((pages || []).filter(p => !p.system_key), pathSlugs(rest))
}

// The blocks a link finds without a name given to them, as the page builder names them.
const PART_BLOCKS = { reservations_widget: 'Booking widget', opening_hours: 'Opening hours', find_us: 'Find us', contact: 'Contact' }
const NAMED_IN = 'under More in its settings, Link to this block'
/** How a link to a part of a page that isn't there is put right. */
const partFix = a => {
  const type = Object.keys(ANCHOR_FALLBACK).find(k => ANCHOR_FALLBACK[k] === a)
  return type ? 'Add the ' + PART_BLOCKS[type] + ' block there, or pick another link'
    : 'Pick another link, or give a block there that name, ' + NAMED_IN
}

/**
 * Why a link goes nowhere on the published site, or null when it goes
 * somewhere (or isn't one the check can judge: another site, an email, a
 * phone number). `site` is what the publish makes live (see checkSite).
 * A link to a page's old address goes somewhere (the site forwards it):
 * movedLink() says where.
 */
export function brokenLink(href, unit, site) {
  const v = String(href || '').trim()
  if (!v || !(v.startsWith('/') || v.startsWith('#')) || v.startsWith('//')) return null
  const anchors = blocks => anchorsOf(blocks).map(a => a.id)
  const missingOn = (blocks, a, where) =>
    (a && !anchors(blocks).includes(a)) ? 'goes to a part of ' + where + ' called ' + a + ', and there isn\'t one. ' + partFix(a) : null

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
  const { path, anchor: a } = linkTarget(v)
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
  // A page inside pages is at its path (/p/menus/lunch).
  let m = path.match(/^\/p\/(.+)$/)
  if (m) {
    const found = pageAt(site.tenantPages, m[1])
    if (!found) return 'goes to ' + path + ', a page that isn\'t on the published site'
    return missingOn(found.page.blocks, a, 'that page')
  }
  m = path.match(/^\/locations\/([^/]+)(\/.*)?$/)
  if (m) {
    const venue = site.venues.find(x => x.slug === m[1])
    if (!venue) return 'goes to ' + path + ', a venue that isn\'t on the site'
    const rest = m[2] || ''
    if (!rest) return missingOn(site.locationBlocks[venue.slug], a, 'that venue\'s page')
    if (rest === '/menu' || rest.startsWith('/menu/') || rest === '/order') return null
    const pm = rest.match(/^\/p\/(.+)$/)
    if (pm) {
      const found = pageAt(site.venuePages[venue.slug], pm[1])
      if (!found) return 'goes to ' + path + ', a page that isn\'t on the published site'
      return missingOn(found.page.blocks, a, 'that page')
    }
    return 'goes to ' + path + ', which isn\'t a page on the site'
  }
  return 'goes to ' + path + ', which isn\'t a page on the site'
}

/**
 * Where a link to a page's old address goes now: the page's address
 * (pagePath(), locationPagePath()) when the link names an address no page
 * has but a page with its last slug does (the page moved inside another,
 * or out of one, or the page it sat inside was renamed: the site forwards
 * the old address there), else null. The link works, so it is a warning
 * (moved_link): the forward lasts only while no page takes that address.
 */
export function movedLink(href, _unit, site) {
  const v = String(href || '').trim()
  if (!v.startsWith('/') || v.startsWith('//')) return null
  const { path } = linkTarget(v)
  let m = path.match(/^\/p\/(.+)$/)
  if (m) {
    const found = pageAt(site.tenantPages, m[1])
    return found?.moved ? pagePath(found.page) : null
  }
  m = path.match(/^\/locations\/([^/]+)\/p\/(.+)$/)
  if (m) {
    const found = pageAt(site.venuePages?.[m[1]], m[2])
    return found?.moved ? locationPagePath(m[1], found.page) : null
  }
  return null
}

const movedWords = (href, now) => 'has a link that goes to ' + linkTarget(String(href).trim()).path + ', which now lives at ' + now +
  ': the old address forwards there, but change the link'

/**
 * Whether a block draws nothing on the site, by the rule its partial uses
 * (api/src/views/site/blocks/*.eta); the reason, or null.
 */
export function emptyBlock(block, ctx) {
  const d = block.data || {}
  switch (block.type) {
    case 'opening_hours':
      return (ctx.opening_hours || []).length ? null
        : (ctx.venue_slug ? 'has no hours to show: set them on the Booking hours page or in Opening hours'
          : 'shows hours only on a venue\'s page (or on the home page when there is one venue)')
    case 'find_us':
      return findUsContent(ctx.config || {}, d).has ? null : 'has no address or map to show'
    case 'contact':
      return contactHasContent(ctx.config || {}) ? null : 'has no phone, email or social pages to show'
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
 *   header         the site's own header (tenant_site.header_config), for its links
 *   footer         the site's own footer (tenant_site.footer_config), for its copyright line and links
 *   missingFiles   addresses of files storage no longer has (optional; a version's check)
 *   tenantDrafts   the site's pages that don't go live (optional), and
 *   venueDrafts    { [venue slug]: a location's }: a page's parent among them is named
 * Pages carry id, parent_id and path (shared/pageTree.js) to be found at
 * their addresses. A page unit can also carry content (its HTML) and
 * is_legal: a legal page's names are filled in when it is shown
 * (shared/sitePages.js isLegalPage()), og_image_url (its sharing picture),
 * and parent_id (the page it sits inside; its path is then its address).
 * The header's and footer's own links are read only for a moved page's old
 * address (moved_link); their broken links are not looked for.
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
  // Files no longer stored: named on the block (or page) that shows them;
  // any left (the logo, the favicon, the site's sharing picture) on the home page.
  const missing = [...new Set(site.missingFiles || [])]
  const namedFiles = new Set()
  const goneIn = value => {
    if (!missing.length || value == null) return []
    const text = typeof value === 'string' ? value : JSON.stringify(value)
    const gone = missing.filter(u => text.includes(u))
    gone.forEach(u => namedFiles.add(u))
    return gone
  }
  const missingText = (gone, where) => 'uses ' + filesWords(gone) + ' no longer stored (deleted or changed in Media since)' +
    where + ': ' + (gone.length === 1 ? 'it shows' : 'they show') + ' blank. Pick ' + (gone.length === 1 ? 'it' : 'them') + ' again'

  // The site's own footer: its copyright line takes {year}, {brand} and {legal_name}.
  const footerUnit = { place: { label: 'Footer', section: 'tenant-footer', venue_id: null, page_id: null }, venue_slug: null, blocks: [] }
  const siteFooter = misspeltNames(site.footer?.copyright_text, FOOTER_KEYS)
  if (siteFooter.length) {
    add('warning', 'name_placeholder', nameProblem(siteFooter, 'in its copyright line', FOOTER_KEYS), footerUnit, { id: null, type: 'footer' })
  }
  // The site's own header and footer links (their config, not blocks): a
  // link to a moved page's old address, placed on Website's Header or Footer.
  const headerUnit = { place: { label: 'Header', section: 'tenant-header', venue_id: null, page_id: null }, venue_slug: null, blocks: [] }
  for (const [config, unit, type] of [[site.header, headerUnit, 'header'], [site.footer, footerUnit, 'footer']]) {
    if (!config || typeof config !== 'object') continue
    for (const href of linksOf({ type, data: config })) {
      const now = movedLink(href, unit, site)
      if (now) add('warning', 'moved_link', movedWords(href, now), unit, { id: null, type })
    }
  }

  for (const unit of site.units || []) {
    // A legal page's own HTML is filled in when it is shown (only while it
    // has no blocks: a page with blocks never shows its HTML).
    const legal = (unit.kind === 'page' || unit.kind === 'modal') && isLegalPage(unit)
    if (legal && !(unit.blocks || []).length) {
      const inHtml = misspeltNames(unit.content, WORDING_KEYS)
      if (inHtml.length) add('warning', 'name_placeholder', nameProblem(inHtml, 'in its text', WORDING_KEYS), unit, null)
    }

    // A page's own HTML and sharing picture, gone from storage.
    if (unit.kind === 'page' || unit.kind === 'modal') {
      const gone = goneIn([unit.blocks && unit.blocks.length ? null : unit.content, unit.og_image_url])
      if (gone.length) add('warning', 'missing_file', missingText(gone, ' in its text or sharing picture'), unit, null)
    }

    // A page inside a page that isn't published: the site serves it at its
    // path, while the page it sits inside shows Page not found.
    if (unit.kind === 'page' && unit.parent_id) {
      const shown = unit.venue_slug ? site.venuePages?.[unit.venue_slug] : site.tenantPages
      if (!(shown || []).some(p => p.id === unit.parent_id)) {
        const drafts = unit.venue_slug ? site.venueDrafts?.[unit.venue_slug] : site.tenantDrafts
        const parent = (drafts || []).find(p => p.id === unit.parent_id)
        const at = parent
          ? (unit.venue_slug ? locationPagePath(unit.venue_slug, parent) : pagePath(parent))
          : (/\/p\/.+\/[^/]+$/.test(unit.path || '') ? unit.path.replace(/\/[^/]+$/, '') : 'its address')
        add('warning', 'parent_draft', 'lives inside ' + (parent ? '"' + (parent.title || parent.slug) + '", which' : 'a page that') +
          ' isn\'t published: ' + at + ' shows Page not found while this page is live', unit, null)
      }
    }

    // Test pages about to go live.
    if ((unit.kind === 'page' || unit.kind === 'modal') && (TEST_PAGE_WORDS.test(unit.title || '') || TEST_PAGE_WORDS.test(String(unit.slug || '').replace(/[-_]/g, ' ')))) {
      add('error', 'test_page', 'looks like a test page and goes live with this publish. In its details, untick Goes live when you next publish, or rename it if it is meant for guests', unit, null)
    }
    // No description for search engines.
    if (unit.kind === 'home' && !String(site.siteDescription || '').trim()) {
      add('warning', 'no_description', 'has no description for Google: add one under On Google', unit, null)
    } else if (unit.kind === 'page' && !String(unit.description || '').trim()) {
      add('warning', 'no_description', String(site.siteDescription || '').trim()
        ? 'has no description of its own: Google shows the website\'s'
        : 'has no description for Google: add one in its details', unit, null)
    }

    // Two blocks asking for one anchor: the second gets none.
    const seen = new Map()
    for (const a of anchorsOf(unit.blocks)) {
      if (seen.has(a.id) && seen.get(a.id) !== a.block.id) {
        add('warning', 'duplicate_anchor', 'has the same name for links, ' + a.id + ', as an earlier block on this page: links go to the first. Give one of them another name, ' + NAMED_IN, unit, a.block)
      } else if (!seen.has(a.id)) seen.set(a.id, a.block.id)
    }

    eachShownBlock(unit.blocks, block => {
      const shownLinks = block.type === 'gallery'
        ? galleryLinks(block.data, ((unit.ctx && unit.ctx.gallery_items_by_block) || {})[block.id])
        : []
      for (const href of new Set([...linksOf(block), ...shownLinks])) {
        const why = brokenLink(href, unit, site)
        if (why) add('error', 'broken_link', 'has a link that ' + why, unit, block)
        const now = movedLink(href, unit, site)
        if (now) add('warning', 'moved_link', movedWords(href, now), unit, block)
      }
      const empty = emptyBlock(block, unit.ctx || {})
      if (empty) add('warning', 'empty_block', empty + ', so the site shows nothing for it', unit, block)
      const gone = goneIn(block.data)
      if (gone.length) add('warning', 'missing_file', missingText(gone, ''), unit, block)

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
        add('warning', 'missing_alt', 'has a picture with no words for guests who can\'t see it: fill in What the picture shows, in its settings', unit, block)
      }
      if (block.type === 'gallery') {
        const items = ((unit.ctx && unit.ctx.gallery_items_by_block) || {})[block.id] || []
        const without = items.filter(x => !String(x.alt_text || '').trim()).length
        if (without) add('warning', 'missing_alt', 'has ' + without + ' picture' + (without === 1 ? '' : 's') + ' with no words for guests who can\'t see ' + (without === 1 ? 'it' : 'them') + ': in Media, fill in What it shows', unit, block)
      }

      if (!UNSTYLED_BLOCKS.has(block.type)) {
        const colours = unit.ctx && unit.ctx.colours
        for (const c of designContrasts(d.design, colours, block.type)) {
          if (c.ratio < MIN_CONTRAST) {
            add('warning', 'contrast', 'has ' + c.what + ' that are hard to read (' + c.ratio.toFixed(1) + ' to 1, aim for ' + MIN_CONTRAST + ' or more): change its colours under Look in its settings', unit, block)
          }
        }
      }
    })
  }
  const rest = missing.filter(u => !namedFiles.has(u))
  const homeUnit = (site.units || []).find(u => u.kind === 'home')
  if (rest.length && homeUnit) add('warning', 'missing_file', missingText(rest, ' in the site\'s look (logo, browser icon, sharing picture or background)'), homeUnit, null)
  return { errors, warnings }
}
