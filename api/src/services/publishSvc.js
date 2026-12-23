// src/services/publishSvc.js
//
// Publishing a tenant's website, its History and roll back (website S3 part
// 2, migration 340). Staging is the draft rows (tenant_site, each venue's
// website_config, website_pages); a publish freezes the content of those
// rows into a copy (buildPublishSnapshot()) and saves it as a History row
// (website_publishes), which the live site then serves (tenant_site.
// live_publish_id, read by siteDataSvc.js). Gallery images, menu PDF docs,
// allergen info, menus and schedule-derived opening hours are NOT part of a
// copy: they keep their own publish or moderation state and stay live.
//
//   publishTenantSite()  publish now, by Pepper or at a scheduled time: one
//                        locked transaction saves the copy with who, how,
//                        the change list and the check's error count. The
//                        same content as the live copy adds no row. The last
//                        10 publishes are kept (never the live one).
//   restoreVersion()     Copy to staging: a version back into the draft rows,
//                        except what a roll back keeps (keptFields(); the
//                        brand and theme too unless asked), pages made since
//                        kept as drafts, a draft of a page the version has
//                        replaced and published again (its confirm says so),
//                        built-in pages matched by kind, and locked blocks
//                        guarded on the pages it replaces.
//   putLiveNow()         the version laid over the live copy, checked first
//                        (nothing written on a refusal), then restored and
//                        published in one locked transaction.
//
// Every publish, restore and Put live now first locks the site's
// tenant_site row (FOR UPDATE), so two at once go one after the other.

import { createHash } from 'node:crypto'
import { withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { canonical, lockedChanges, lockedChangesText } from '../../../shared/blockLocks.js'
import { pageBlockChanges } from '../../../shared/blockChanges.js'
import { fileAddresses, filesWords } from '../../../shared/publishCheck.js'
import { pagePath, locationPagePath, pathOf } from '../../../shared/sitePages.js'
import { settlePages } from '../../../shared/pageTree.js'
import { BRAND_OVERRIDE_FIELDS, ownLook } from '../../../shared/siteConfig.js'
import { ensureSystemPages } from './systemPages.js'
import { getStorage } from './storageSvc.js'
import { buildPublishedTenantBundle } from './siteDataSvc.js'
import { checkBundle } from './publishCheckSvc.js'

// What a publish copies. Every field on them is a column of its table (a
// restore writes them back as columns; website-business-names.test.mjs
// checks each one).
// Names are not content: the Brand name and a location's own Site name are
// read live by the one names rule (shared/businessNames.js; decision 3 in
// docs/BUSINESS_NAMES.md), so they never wait for Publish and are neither
// published, compared nor restored. The group Site name is gone (migration
// 338 dropped the column and took the names out of every saved copy).
// The emergency banner is not content either (website S3 part 1): it is
// read live from tenant_site on staging and the live site alike (its fields
// are SITE_BANNER_FIELDS in shared/siteConfig.js), so it shows as soon as it
// is saved and is never published, compared or restored; migration 339 took
// it out of every saved copy.
// A change that rewrites the copies (a field renamed, an old block shape
// converted) must rewrite every website_publishes row, or an old version
// comes back with shapes the site no longer reads.
export const TENANT_SITE_CONTENT_FIELDS = [
  'logo_url', 'favicon_url', 'primary_colour', 'secondary_colour',
  'font_family', 'template_key', 'theme', 'social_links', 'og_image_url',
  'ga4_measurement_id', 'fb_pixel_id', 'tagline',
  'meta_title', 'meta_description', 'home_blocks', 'hide_locations_index',
  'locations_heading', 'locations_intro', 'default_widget_venue_id',
  'cookies_banner_enabled', 'cookies_banner_text', 'cookies_banner_accept_text',
  'cookies_banner_decline_text', 'widget_settings', 'bimi_svg',
  'header_config', 'footer_config', 'home_show_header', 'home_show_footer',
  'language',
]

// 'id' is not content — it's the stable website_config row id that
// gallery/menu-doc/allergen/manual-hours queries join against, and those
// stay live-shared, so the frozen config still needs it (see
// loadVenuePublicExtras in siteDataSvc.js). Never written back.
export const WEBSITE_CONFIG_CONTENT_FIELDS = [
  'id', 'tagline', 'logo_url', 'favicon_url', 'primary_colour', 'secondary_colour', 'font_family',
  'hero_image_url', 'hero_heading', 'hero_subheading', 'hero_cta_text', 'hero_cta_link',
  'about_heading', 'about_text', 'about_html', 'about_image_url',
  'address_line1', 'address_line2', 'city', 'postcode', 'country', 'latitude', 'longitude', 'google_maps_embed_url',
  'phone', 'email', 'social_links', 'online_ordering_links', 'delivery_links',
  'widget_venue_id', 'widget_theme', 'og_image_url', 'ga4_measurement_id', 'fb_pixel_id',
  'show_booking_widget', 'show_menu', 'show_allergens', 'show_gallery', 'show_find_us', 'show_contact',
  'show_ordering', 'show_delivery', 'template_key', 'theme', 'gallery_style', 'gallery_size',
  'opening_hours_source', 'page_blocks', 'show_header', 'show_footer', 'cuisine', 'price_range',
  // Without it the live site never applied a location's own Brand & theme
  // (mergeLocationConfig() reads it from the snapshot on production).
  'use_brand_override',
]

// parent_id and path (migration 378): where a page sits and its address
// below /p/. path is worked out by the table's trigger from the parent, so a
// restore writes parent_id and never path, and the lost-work test compares
// parent_id only (a derived path is not the operator's work).
export const PAGE_CONTENT_FIELDS = [
  'id', 'slug', 'title', 'content', 'blocks', 'kind', 'is_legal', 'sort_order', 'show_header', 'show_footer',
  'system_key', 'meta_title', 'meta_description', 'og_image_url', 'noindex', 'parent_id', 'path',
]

// ── What a roll back keeps (the one list, next to what a publish copies) ──
// A roll back (Copy to staging, Put live now) brings back the words, pages
// and design of a version and keeps these as they are now: they are setup
// or facts other parts of the app read from the draft rows straight away
// (booking emails, supplier orders, ordering hours, the till's colours), so
// an old version must never bring back an old phone number or a rebrand.
// The emergency banner, names, the site's address, custom domain, "Site is
// live" and the staging password are on no content list, so never touched.

// The site's analytics and booking widget setup.
export const KEEP_TENANT_SITE = ['ga4_measurement_id', 'fb_pixel_id', 'widget_settings', 'default_widget_venue_id']
// Each location's facts (address, map, phone, email, where its hours come
// from) and its analytics and booking widget setup.
export const KEEP_WEBSITE_CONFIG = [
  'address_line1', 'address_line2', 'city', 'postcode', 'country', 'latitude', 'longitude', 'google_maps_embed_url',
  'phone', 'email', 'opening_hours_source',
  'widget_venue_id', 'widget_theme', 'ga4_measurement_id', 'fb_pixel_id', 'show_booking_widget',
]
// The group's brand and theme (the Brand & theme area): kept unless the
// person ticks "Bring back the brand and theme too". The till, receipts,
// vouchers, emails, reports and the admin read it, not only the website.
export const TENANT_BRAND_FIELDS = [
  'logo_url', 'favicon_url', 'primary_colour', 'secondary_colour', 'font_family',
  'template_key', 'theme', 'tagline', 'bimi_svg',
]
// A location's own Brand & theme: the fields the site lays over the
// group's while the location uses its own look (BRAND_OVERRIDE_FIELDS and
// ownLook() in shared/siteConfig.js, the one list and the one test).
export const VENUE_BRAND_FIELDS = BRAND_OVERRIDE_FIELDS

/** The fields a roll back leaves as they are: { tenant, venue } sets. */
export function keptFields({ brand = false } = {}) {
  return {
    tenant: new Set([...KEEP_TENANT_SITE, ...(brand ? [] : TENANT_BRAND_FIELDS)]),
    venue:  new Set(['id', ...KEEP_WEBSITE_CONFIG, ...(brand ? [] : ['use_brand_override', ...VENUE_BRAND_FIELDS])]),
  }
}

/** What a roll back keeps, in words, for its confirm: the names the Website page has for them. */
export function keptWords({ brand = false } = {}) {
  return [
    'The notice across the site',
    ...(brand ? [] : ['The brand and theme: logo, browser icon, colours, fonts, tagline, the logo beside your emails, and each venue\'s own look']),
    'Each venue\'s address, map, phone, email and where its opening hours come from',
    'Visitor numbers and the booking widget\'s settings, for the website and each venue',
    'The web addresses, the preview\'s password and whether the website is switched on',
    'Menus, gallery, PDF menus, allergens, opening hours, reviews and promotions (always as they are today)',
  ]
}

export const HISTORY_KEPT = 10

const json = v => JSON.parse(JSON.stringify(v))
const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k)

function pick(row, fields) {
  const out = {}
  for (const f of fields) out[f] = row[f] ?? null
  return out
}

/** The fields of a snapshot part that are on a content list. A saved copy
 *  can hold a field taken off the lists since, or a column dropped since
 *  (migration 338 took the names out of every copy saved then, 339 the
 *  emergency banner); such a field is never compared or written back, so
 *  a restore writes only columns that exist and never changes the live
 *  banner. Fields the snapshot lacks stay out. */
function listed(part, fields) {
  const out = {}
  for (const f of fields) if (has(part, f)) out[f] = part[f]
  return out
}

/** A version's values over `base` (now): a kept field is base's while base
 *  has it, any other the version's, and one the version lacks (added to
 *  the lists since) base's: a missing setting means "as it is now", never blank. */
function layer(base, version, fields, keep) {
  const out = {}
  for (const f of fields) {
    if (keep.has(f) && has(base, f)) out[f] = base[f]
    else if (has(version, f)) out[f] = version[f]
    else if (has(base, f)) out[f] = base[f]
  }
  return out
}

/** The staging content as a publish would freeze it (JSON, as jsonb gives it back), inside `tx`. */
export async function buildPublishSnapshot(tx, tenantId) {
  const [tsRow] = await tx`SELECT * FROM tenant_site WHERE tenant_id = ${tenantId} LIMIT 1`
  if (!tsRow) throw httpError(404, 'No website set up for this tenant yet')

  const venueConfigs = await tx`
    SELECT wc.* FROM website_config wc
      JOIN venues v ON v.id = wc.venue_id AND v.tenant_id = ${tenantId}
     WHERE wc.tenant_id = ${tenantId}
  `
  const pages = await tx`SELECT * FROM website_pages WHERE tenant_id = ${tenantId} AND is_published = true`

  const venue_configs = {}
  for (const wc of venueConfigs) venue_configs[wc.venue_id] = pick(wc, WEBSITE_CONFIG_CONTENT_FIELDS)

  // Each group of pages inside one page counts its order from 0, so two
  // pages share a sort_order often: the id settles a tie, so the same rows
  // always give the same copy (a publish of nothing new adds no row).
  const sortPages = (arr) => arr.slice().sort((a, b) =>
    (a.sort_order - b.sort_order) || String(a.title).localeCompare(String(b.title)) || String(a.id).localeCompare(String(b.id)))

  const tenant_pages = sortPages(pages.filter(p => p.venue_id === null))
    .map(p => pick(p, PAGE_CONTENT_FIELDS))

  const venue_pages = {}
  for (const p of pages.filter(p => p.venue_id !== null)) {
    if (!venue_pages[p.venue_id]) venue_pages[p.venue_id] = []
    venue_pages[p.venue_id].push(p)
  }
  for (const vid of Object.keys(venue_pages)) {
    venue_pages[vid] = sortPages(venue_pages[vid]).map(p => pick(p, PAGE_CONTENT_FIELDS))
  }

  return json({
    tenant_site: pick(tsRow, TENANT_SITE_CONTENT_FIELDS),
    tenant_pages,
    venue_configs,
    venue_pages,
  })
}

// ── The change list: what one copy has that another doesn't ─────────────

// tenant_site content fields grouped and named as the Website page names them;
// a field in no group is reported as "Other settings". The labels are kept in
// each publish's row: ones made before 23 Dec 2026 hold the older names, which
// the admin shows as these (changeName(), components/website/websiteWords.js).
const TENANT_AREAS = [
  ['Home page',           ['home_blocks']],
  ['Header',              ['header_config', 'home_show_header']],
  ['Footer',              ['footer_config', 'home_show_footer']],
  ['Social pages',        ['social_links']],
  ['Brand & theme',       TENANT_BRAND_FIELDS],
  ['On Google',           ['meta_title', 'meta_description', 'og_image_url', 'language']],
  ['Visitor numbers',     ['ga4_measurement_id', 'fb_pixel_id']],
  ['Cookie notice',       ['cookies_banner_enabled', 'cookies_banner_text', 'cookies_banner_accept_text', 'cookies_banner_decline_text']],
  ['Venues page',         ['hide_locations_index', 'locations_heading', 'locations_intro']],
  ['Booking widget',      ['widget_settings', 'default_widget_venue_id']],
]
const VENUE_PAGE_FIELDS = ['page_blocks', 'show_header', 'show_footer']

const same = (a, b) => canonical(a) === canonical(b)

/** A page in a change's words: 'page "Menu"', 'Ware: pop-up "Offer"' (pageLabel() starts it with a capital). */
const pageName = (p, prefix = '') => prefix + (p.kind === 'modal' ? 'pop-up' : 'page') + ' "' + (p.title || p.slug) + '"'
const pageLabel = (p, prefix = '') => pageName(p, prefix).replace(/^./, c => c.toUpperCase())

/**
 * Whether a location's own brand and theme differ between two of its
 * configs as the site shows them: whether it uses its own look (ownLook(),
 * the site's own test, shared/siteConfig.js), and its brand fields
 * (BRAND_OVERRIDE_FIELDS) only while either side does (they show nowhere
 * otherwise; an old copy can hold colours a tenant theme save stripped
 * since). Shared by the change list (changesBetween()) and the brand tick
 * (brandDiffers()). fields: the brand fields to compare; override: whether
 * use_brand_override itself is compared.
 */
function venueBrandDiffers(a, b, { fields = VENUE_BRAND_FIELDS, override = true } = {}) {
  const onA = ownLook(a), onB = ownLook(b)
  return (override && onA !== onB) || ((onA || onB) && fields.some(f => !same(a?.[f], b?.[f])))
}

/** The fields two copies of a page differ in, path left out: it follows
 *  from the parent and the slugs (a page whose only difference is its path
 *  moved with a page it sits inside: diffPages() says when that is listed).
 *  A field one copy lacks counts as null. */
function pageDiffers(a, b) {
  return [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])]
    .filter(f => f !== 'path' && !same(a?.[f], b?.[f]))
}

/**
 * The page entries of the change list for one scope (the site's pages, or a
 * location's): each page added, changed or removed; a page whose parent
 * changed as "<page> moved to <its address>"; pages whose only change is
 * their order as one "Page order" entry for the scope (no ref: no blocks
 * changed). A page whose path changed with the same parent (a page above it
 * moved or was renamed) is not listed for that while a page above it that
 * is listed explains it: its parent is in a copy, so the parent is new,
 * removed or hidden, or its own path changed and the same rule applies to
 * it, up to a page listed. A parent in neither copy (a draft both times)
 * explains nothing, so the page is listed as "<page> now at <its address>"
 * (kind changed, with its ref), or the live address stays out of date with
 * nothing to publish. address(p): the page's address there.
 */
function diffPages(next = [], was = [], prefix = '', venueId = null, address = pagePath) {
  const out = []
  const byId = new Map(was.map(p => [p.id, p]))
  const nextIds = new Set(next.map(p => p.id))
  const inScope = venueId ? { venue_id: venueId } : {}
  const at = p => ({ ...inScope, page_id: p.id, ref: 'page:' + p.id })
  let reordered = false
  for (const p of next) {
    const before = byId.get(p.id)
    if (!before) { out.push({ label: 'New ' + pageName(p, prefix), kind: 'added', ...at(p) }); continue }
    const fields = pageDiffers(p, before)
    const carried = !!p.parent_id && !fields.includes('parent_id') && pathOf(p) !== pathOf(before)
      && !nextIds.has(p.parent_id) && !byId.has(p.parent_id)
    if (!fields.length && !carried) continue
    if (!carried && fields.every(f => f === 'sort_order')) { reordered = true; continue }
    const where = fields.includes('parent_id') ? ' moved to ' + address(p) : carried ? ' now at ' + address(p) : ''
    out.push({ label: pageLabel(p, prefix) + where, kind: 'changed', ...at(p) })
  }
  for (const p of was) {
    if (!nextIds.has(p.id)) out.push({ label: pageLabel(p, prefix) + ' removed or hidden', kind: 'removed', ...at(p) })
  }
  if (reordered) out.push({ label: (prefix + 'page order').replace(/^./, c => c.toUpperCase()), kind: 'changed', ...inScope })
  return out
}

/**
 * What `next` (a copy about to go live) changes on `was` (the copy live
 * now): each Website menu area, page and location, as
 * [{ label, kind: 'changed'|'added'|'removed', venue_id?, page_id?, ref? }].
 * ref names a page whose blocks Show changes lists (publishChanges()):
 * 'home', 'page:<id>' or 'venue:<id>' (a location page).
 * venueName: { [venue id]: name }; a location deleted since is left out.
 * venueSlug: { [venue id]: slug }, for a moved location page's address.
 */
export function changesBetween(next, was, venueName, venueSlug = {}) {
  const changes = []
  const nextTs = next.tenant_site || {}, wasTs = listed(was.tenant_site, TENANT_SITE_CONTENT_FIELDS)
  const changed = Object.keys({ ...nextTs, ...wasTs }).filter(f => !same(nextTs[f], wasTs[f]))
  for (const [label, fields] of TENANT_AREAS) {
    if (changed.some(f => fields.includes(f))) changes.push({ label, kind: 'changed', ...(fields.includes('home_blocks') ? { ref: 'home' } : {}) })
  }
  if (changed.some(f => !TENANT_AREAS.some(([, fields]) => fields.includes(f)))) {
    changes.push({ label: 'Other settings', kind: 'changed' })
  }

  changes.push(...diffPages(next.tenant_pages, was.tenant_pages))

  const venueIds = [...new Set([
    ...Object.keys(next.venue_configs || {}), ...Object.keys(was.venue_configs || {}),
    ...Object.keys(next.venue_pages || {}), ...Object.keys(was.venue_pages || {}),
  ])]
  for (const vid of venueIds) {
    if (!venueName[vid]) continue                       // venue deleted since
    const name = venueName[vid]
    const a = next.venue_configs?.[vid] || {}, b = listed(was.venue_configs?.[vid], WEBSITE_CONFIG_CONTENT_FIELDS)
    const fields = Object.keys({ ...a, ...b }).filter(f => f !== 'use_brand_override' && !same(a[f], b[f]))
    // A location's own brand counts only while it is shown.
    if (venueBrandDiffers(a, b)) {
      changes.push({ label: name + ': its own look', kind: 'changed', venue_id: vid })
    }
    if (fields.some(f => VENUE_PAGE_FIELDS.includes(f))) changes.push({ label: name + ': its own page', kind: 'changed', venue_id: vid, ref: 'venue:' + vid })
    if (fields.some(f => !VENUE_PAGE_FIELDS.includes(f) && !VENUE_BRAND_FIELDS.includes(f))) {
      changes.push({ label: name + ': hours, address, contact and links', kind: 'changed', venue_id: vid })
    }
    const address = p => venueSlug[vid] ? locationPagePath(venueSlug[vid], p) : pagePath(p)
    changes.push(...diffPages(next.venue_pages?.[vid], was.venue_pages?.[vid], name + ': ', vid, address))
  }
  return changes
}

/** The tenant's locations: { names, slugs }, each { [venue id]: value }. */
async function venueMaps(tx, tenantId) {
  const rows = await tx`SELECT id, name, slug FROM venues WHERE tenant_id = ${tenantId}`
  return {
    names: Object.fromEntries(rows.map(v => [v.id, v.name])),
    slugs: Object.fromEntries(rows.map(v => [v.id, v.slug])),
  }
}

// ── History rows ─────────────────────────────────────────────────────────

const SUMMARY = ['id', 'published_at', 'how', 'by_name', 'changes', 'check_errors', 'restored_from', 'restored_from_at']
/** A History row without its copy, for the admin and Pepper. */
const summaryOf = (row, liveId) => ({ ...pick(row, SUMMARY), is_live: row.id === liveId })

/** The site's row, locked for this transaction: publishes, restores and Put live now go one at a time. */
async function lockSite(tx, tenantId) {
  const [site] = await tx`SELECT tenant_id, live_publish_id FROM tenant_site WHERE tenant_id = ${tenantId} FOR UPDATE`
  if (!site) throw httpError(404, 'No website set up for this tenant yet')
  return site
}

async function liveRow(tx, tenantId, liveId) {
  if (!liveId) return null
  const [row] = await tx`SELECT * FROM website_publishes WHERE id = ${liveId} AND tenant_id = ${tenantId}`
  return row || null
}

/**
 * Saves `snapshot` (staging's copy when not given) as the live History row,
 * the site's row already locked. The same content as the live copy adds no
 * row and leaves "Last published" alone. Clears the scheduled publish time
 * unless keepSchedule (the caller cancels the job itself).
 */
async function publishLocked(tx, tenantId, site, { snapshot = null, how, by = null, checkErrors = null, restoredFrom = null, keepSchedule = false }) {
  const snap = snapshot || await buildPublishSnapshot(tx, tenantId)
  const live = await liveRow(tx, tenantId, site.live_publish_id)
  const schedule = keepSchedule ? tx`` : tx`, scheduled_publish_at = NULL`
  if (live && same(snap, live.snapshot)) {
    await tx`UPDATE tenant_site SET updated_at = now() ${schedule} WHERE tenant_id = ${tenantId}`
    return { publish: summaryOf(live, live.id), identical: true }
  }
  const venues = live ? await venueMaps(tx, tenantId) : null
  const changes = live ? changesBetween(snap, live.snapshot, venues.names, venues.slugs) : []
  const [row] = await tx`
    INSERT INTO website_publishes
      (tenant_id, kind, snapshot, how, by_name, changes, check_errors, restored_from, restored_from_at)
    VALUES
      (${tenantId}, 'publish', ${tx.json(snap)}, ${how}, ${by}, ${tx.json(changes)}, ${checkErrors},
       ${restoredFrom?.id ?? null}, ${restoredFrom?.published_at ?? null})
    RETURNING *
  `
  await tx`UPDATE tenant_site SET live_publish_id = ${row.id}, updated_at = now() ${schedule} WHERE tenant_id = ${tenantId}`
  await tidyCopies(tx, tenantId)
  return { publish: summaryOf(row, row.id), identical: false }
}

/**
 * What is kept of a site's copies (decision 14), on each publish and each
 * preview link made (services/sitePreviewSvc.js), as menu preview links
 * are tidied: preview links that ended or were stopped over a day ago go;
 * then History keeps its last HISTORY_KEPT publishes and always the live
 * one, and a version past them only while a link to it is kept; a frozen
 * copy goes once no link shows it. The one rule: nothing else deletes copies.
 */
export async function tidyCopies(tx, tenantId) {
  await tx`
    DELETE FROM website_preview_links
     WHERE tenant_id = ${tenantId}
       AND LEAST(ends_at, COALESCE(stopped_at, ends_at)) < now() - interval '1 day'`
  await tx`
    DELETE FROM website_publishes wp
     WHERE wp.tenant_id = ${tenantId} AND wp.kind = 'publish'
       AND wp.id NOT IN ${historyIds(tx, tenantId)}
       AND NOT EXISTS (SELECT 1 FROM website_preview_links pl WHERE pl.tenant_id = ${tenantId} AND pl.publish_id = wp.id)`
  await tx`
    DELETE FROM website_publishes wp
     WHERE wp.tenant_id = ${tenantId} AND wp.kind = 'frozen'
       AND NOT EXISTS (SELECT 1 FROM website_preview_links pl WHERE pl.tenant_id = ${tenantId} AND pl.publish_id = wp.id)`
}

/**
 * The ids of the versions History holds, as a subquery for `IN` / `NOT IN`:
 * the last HISTORY_KEPT publishes, newest first, and always the live one
 * (decision 14). The one rule for what History is: its list
 * (listPublishes()), the versions its routes open (loadVersion()), a link's
 * version (inHistory()), the links list's in_history (sitePreviewSvc.js) and
 * what tidyCopies() keeps all read it. Never NULL (NOT IN would match nothing).
 */
export function historyIds(tx, tenantId) {
  return tx`(
    SELECT id FROM (SELECT id FROM website_publishes
                     WHERE tenant_id = ${tenantId} AND kind = 'publish'
                     ORDER BY published_at DESC, created_at DESC
                     LIMIT ${HISTORY_KEPT}) last_kept
    UNION
    SELECT live_publish_id FROM tenant_site WHERE tenant_id = ${tenantId} AND live_publish_id IS NOT NULL)`
}

/** Whether a publish is one History shows (historyIds()), in `tx`. */
export async function inHistory(tx, tenantId, publishId) {
  const [row] = await tx`
    SELECT 1 FROM website_publishes wp
     WHERE wp.id = ${publishId} AND wp.tenant_id = ${tenantId} AND wp.kind = 'publish'
       AND wp.id IN ${historyIds(tx, tenantId)}`
  return !!row
}

/**
 * Publish: staging's content goes live as a new History row.
 * how: 'now' | 'scheduled' | 'pepper'; by: the name shown (whoDid(), or who
 * scheduled it); checkErrors: the check's error count when it ran.
 * -> { publish: { id, published_at, how, by_name, changes, check_errors, ..., is_live }, identical }
 */
export async function publishTenantSite(tenantId, { how = 'now', by = null, checkErrors = null } = {}) {
  return withTenant(tenantId, async tx => {
    const site = await lockSite(tx, tenantId)
    return publishLocked(tx, tenantId, site, { how, by, checkErrors })
  })
}

/**
 * Whether the live site matches staging, and if not, what publishing would
 * change. With the live History row's who, how and when ("Last published").
 */
export async function publishStatus(tenantId) {
  return withTenant(tenantId, async tx => {
    const [ts] = await tx`
      SELECT ts.scheduled_publish_at, wp.id AS publish_id, wp.snapshot, wp.published_at, wp.how, wp.by_name
        FROM tenant_site ts
        LEFT JOIN website_publishes wp ON wp.id = ts.live_publish_id AND wp.tenant_id = ts.tenant_id
       WHERE ts.tenant_id = ${tenantId}
       LIMIT 1`
    if (!ts) return { exists: false }
    const base = {
      exists: true, publish_id: ts.publish_id, published_at: ts.published_at, how: ts.how, by_name: ts.by_name,
      scheduled_publish_at: ts.scheduled_publish_at,
    }
    if (!ts.snapshot) return { ...base, never_published: true, in_sync: false, changes: [] }
    const venues = await venueMaps(tx, tenantId)
    const changes = changesBetween(await buildPublishSnapshot(tx, tenantId), ts.snapshot, venues.names, venues.slugs)
    return { ...base, never_published: false, in_sync: changes.length === 0, changes }
  })
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Show changes (the Publish tab, decision 13): one page's blocks on the live
 * site against what Publish would put live, as a plain list (added,
 * removed, changed, moved, and moved into or out of a Columns or Tabs
 * block: pageBlockChanges(), shared/blockChanges.js). ref is a change's ref
 * (changesBetween()): 'home', 'page:<id>' (a page or pop-up, the site's or a
 * location's) or 'venue:<id>' (a location page). 400 for any other ref;
 * 404 for a location that isn't the tenant's, or a page neither copy has.
 * live_path and staging_path are the page's address on the live site and on
 * staging (View live, View staging), null where it isn't served: a page not
 * in the live copy has no live address, a page deleted since has no staging
 * one (staging serves Draft pages too). A pop-up is served at its page
 * address as well (siteRenderer.js).
 * -> { ref, label, live_path, staging_path, blocks: { added, removed, changed, moved, parentChanged, count } }
 */
export async function publishChanges(tenantId, ref) {
  const r = String(ref || '')
  const at = r.indexOf(':')
  const kind = at < 0 ? r : r.slice(0, at)
  const id = at < 0 ? '' : r.slice(at + 1).toLowerCase()
  if (!(r === 'home' || ((kind === 'page' || kind === 'venue') && UUID_RE.test(id)))) {
    throw httpError(400, 'Ask for home, page:<id> or venue:<id>')
  }
  return withTenant(tenantId, async tx => {
    const [site] = await tx`SELECT live_publish_id FROM tenant_site WHERE tenant_id = ${tenantId}`
    if (!site) throw httpError(404, 'No website set up for this tenant yet')
    const live = (await liveRow(tx, tenantId, site.live_publish_id))?.snapshot || {}
    const next = await buildPublishSnapshot(tx, tenantId)
    let label, before, after, livePath = null, stagingPath = null
    if (r === 'home') {
      label = 'Home page'
      before = live.tenant_site?.home_blocks
      after = next.tenant_site?.home_blocks
      livePath = stagingPath = '/'
    } else if (kind === 'venue') {
      const [venue] = await tx`SELECT id, name, slug FROM venues WHERE id = ${id} AND tenant_id = ${tenantId}`
      if (!venue) throw httpError(404, 'Location not found')
      label = venue.name + ': its own page'
      before = live.venue_configs?.[venue.id]?.page_blocks
      after = next.venue_configs?.[venue.id]?.page_blocks
      livePath = stagingPath = venue.slug ? '/locations/' + venue.slug : null
    } else {
      // Where a copy has the page: among the site's pages, or a location's.
      const findIn = snap => {
        const own = (snap.tenant_pages || []).find(p => p.id === id)
        if (own) return { page: own, venueId: null }
        for (const [vid, list] of Object.entries(snap.venue_pages || {})) {
          const p = (list || []).find(x => x.id === id)
          if (p) return { page: p, venueId: vid }
        }
        return null
      }
      const now = findIn(next), was = findIn(live)
      if (!now && !was) throw httpError(404, 'Page not found')
      const p = (now || was).page
      label = (p.kind === 'modal' ? 'Pop-up' : 'Page') + ' "' + (p.title || p.slug) + '"'
      before = was?.page.blocks
      after = now?.page.blocks
      const [row] = await tx`SELECT slug, path, system_key, venue_id FROM website_pages WHERE id = ${id} AND tenant_id = ${tenantId}`
      const venueIds = [was?.venueId, row?.venue_id].filter(Boolean)
      const slugs = new Map(venueIds.length
        ? (await tx`SELECT id, slug FROM venues WHERE tenant_id = ${tenantId} AND id = ANY(${venueIds}::uuid[])`).map(v => [v.id, v.slug])
        : [])
      const addressOf = (pg, vid) => {
        if (!vid) return pagePath(pg)
        const vs = slugs.get(vid)
        return vs ? locationPagePath(vs, pg) : null
      }
      livePath = was ? addressOf(was.page, was.venueId) : null
      stagingPath = row ? addressOf(row, row.venue_id) : null
    }
    return {
      ref: kind === 'home' ? 'home' : kind + ':' + id, label,
      live_path: livePath, staging_path: stagingPath,
      blocks: pageBlockChanges(before || [], after || []),
    }
  })
}

/**
 * The copy a preview link shows (website S3 part 3): `version` (a History
 * row's copy, or a frozen copy of staging) laid over `live` (the live
 * copy), never over staging. Every content field is set: the version's,
 * else (a field added to the lists since the version) the live copy's,
 * else null, so the bundle's spread over the draft row
 * (buildPublishedTenantBundle()) never shows an unpublished value. A
 * location the version doesn't have (added since) is as the live site has
 * it. Names, the banner and live data are not in copies (read live).
 */
export function previewCopy(version, live) {
  const v = version || {}, l = live || {}
  const fill = (a, b, fields) => {
    const out = {}
    for (const f of fields) out[f] = has(a, f) ? a[f] : has(b, f) ? b[f] : null
    return out
  }
  const out = {
    tenant_site: fill(v.tenant_site, l.tenant_site, TENANT_SITE_CONTENT_FIELDS),
    tenant_pages: v.tenant_pages || [],
    venue_configs: {},
    venue_pages: {},
  }
  const venueIds = new Set([
    ...Object.keys(v.venue_configs || {}), ...Object.keys(v.venue_pages || {}),
    ...Object.keys(l.venue_configs || {}), ...Object.keys(l.venue_pages || {}),
  ])
  for (const vid of venueIds) {
    const inVersion = has(v.venue_configs, vid) || has(v.venue_pages, vid)
    const lc = l.venue_configs?.[vid]
    if (inVersion ? has(v.venue_configs, vid) || lc : lc) {
      out.venue_configs[vid] = fill(inVersion ? v.venue_configs?.[vid] : lc, lc, WEBSITE_CONFIG_CONTENT_FIELDS)
    }
    const pages = inVersion ? v.venue_pages?.[vid] : l.venue_pages?.[vid]
    if (pages) out.venue_pages[vid] = pages
  }
  return json(out)
}

/** History (historyIds()): the last 10 publishes and the live one, newest first, without their copies. */
export async function listPublishes(tenantId) {
  return withTenant(tenantId, async tx => {
    const [site] = await tx`SELECT live_publish_id FROM tenant_site WHERE tenant_id = ${tenantId}`
    const rows = await tx`
      SELECT id, published_at, how, by_name, changes, check_errors, restored_from, restored_from_at
        FROM website_publishes
       WHERE tenant_id = ${tenantId} AND kind = 'publish' AND id IN ${historyIds(tx, tenantId)}
       ORDER BY published_at DESC, created_at DESC`
    return rows.map(r => summaryOf(r, site?.live_publish_id ?? null))
  })
}

/**
 * One History row of the tenant's, with its copy (Preview of a roll back,
 * Copy to staging, Put live now); 404 once History no longer holds it,
 * even while a preview link keeps its copy (historyIds()).
 */
async function loadVersion(tx, tenantId, publishId) {
  const [row] = await tx`
    SELECT * FROM website_publishes
     WHERE id = ${publishId} AND tenant_id = ${tenantId} AND kind = 'publish'
       AND id IN ${historyIds(tx, tenantId)}`
  if (!row) throw httpError(404, 'That version is no longer kept. History keeps the last ' + HISTORY_KEPT + ' publishes.')
  return row
}

// ── Roll back ────────────────────────────────────────────────────────────

async function loadStaging(tx, tenantId) {
  const [ts] = await tx`SELECT * FROM tenant_site WHERE tenant_id = ${tenantId}`
  if (!ts) throw httpError(404, 'No website set up for this tenant yet')
  const configs = await tx`SELECT * FROM website_config WHERE tenant_id = ${tenantId}`
  // Every content field, so what a restore writes over a page can be
  // compared with what the page has (replacedPages()).
  const pages = await tx`
    SELECT ${tx([...PAGE_CONTENT_FIELDS, 'venue_id', 'is_published'])}
      FROM website_pages WHERE tenant_id = ${tenantId}`
  const venues = await venueMaps(tx, tenantId)
  return {
    ts,
    configs: new Map(configs.map(c => [c.venue_id, c])),
    pages,
    venues: venues.names,
    venueSlugs: venues.slugs,
  }
}

/**
 * What a restore of `snap` over staging `st` writes, without writing it:
 *   scope         the locations it covers: those in the version that still
 *                 exist (one deleted since is skipped; one added since is
 *                 left as it is)
 *   tenantFields  tenant_site columns; venueFields { [venue id]: columns }
 *   writes        [{ id, venue_id, page, before }]: each page of the
 *                 version, replacing the staging page with its id (or a
 *                 built-in page of the same kind: system_key), or added;
 *                 page carries the settled parent_id and path (below)
 *   kept          staging pages it doesn't replace: made since (or not
 *                 published then), kept as drafts; built-in pages as they are
 *   renamed       [{ id, from, to }]: kept pages whose slug a restored
 *                 page takes, given -2, -3 ...
 *   places        Map(id -> { parent_id, path }): where each page it writes
 *                 or keeps sits after it (settlePages())
 *   moved         ids of kept pages it moves to the top level
 *   lockPairs     [[before, after]] block lists, for the lock rule: only
 *                 what it replaces, never a kept page
 * The same snapshot and staging rows always give the same plan (Put live
 * now makes it twice and compares the copies).
 */
function planRestore(snap, st, { brand = false, seed = '' } = {}) {
  const keep = keptFields({ brand })

  const tenantFields = {}
  for (const [f, v] of Object.entries(listed(snap.tenant_site, TENANT_SITE_CONTENT_FIELDS))) {
    if (!keep.tenant.has(f)) tenantFields[f] = v
  }

  const scope = [...new Set([...Object.keys(snap.venue_configs || {}), ...Object.keys(snap.venue_pages || {})])]
    .filter(vid => st.venues[vid])
  const venueFields = {}
  for (const vid of scope) {
    if (!st.configs.has(vid)) continue
    const f = {}
    for (const [k, v] of Object.entries(listed(snap.venue_configs?.[vid], WEBSITE_CONFIG_CONTENT_FIELDS))) {
      if (!keep.venue.has(k)) f[k] = v
    }
    if (Object.keys(f).length) venueFields[vid] = f
  }

  const inScope = new Set(scope)
  const byId = new Map(st.pages.map(p => [p.id, p]))
  const bySystem = new Map(st.pages.filter(p => p.system_key).map(p => [p.system_key, p]))
  const wanted = [
    ...(snap.tenant_pages || []).map(page => ({ page, venue_id: null })),
    ...scope.flatMap(vid => (snap.venue_pages?.[vid] || []).map(page => ({ page, venue_id: vid }))),
  ]
  const matched = new Set()
  const writes = []
  for (const { page, venue_id } of wanted) {
    let before = byId.get(page.id)
    if (before && ((before.venue_id ?? null) !== venue_id || matched.has(before.id))) before = null
    if (!before && page.system_key && venue_id === null) {
      const sys = bySystem.get(page.system_key)
      if (sys && !matched.has(sys.id)) before = sys
    }
    if (before) matched.add(before.id)
    const id = before ? before.id : (page.id && !byId.has(page.id) ? page.id : newPageId(seed + ':' + venue_id + ':' + page.id + ':' + page.slug))
    writes.push({ id, venue_id, page, before: before || null })
  }

  const kept = st.pages.filter(p => (p.venue_id === null || inScope.has(p.venue_id)) && !matched.has(p.id))

  // Addresses: each scope (the site, each location) is one namespace.
  const taken = new Map()
  const key = vid => vid ?? ''
  const take = (vid, slug) => { if (!taken.has(key(vid))) taken.set(key(vid), new Set()); taken.get(key(vid)).add(slug) }
  const isTaken = (vid, slug) => !!taken.get(key(vid))?.has(slug)
  for (const w of writes) take(w.venue_id, w.page.slug)
  const clashing = []
  for (const p of kept) { if (isTaken(p.venue_id, p.slug)) clashing.push(p); else take(p.venue_id, p.slug) }
  const renamed = []
  for (const p of clashing) {
    let n = 2
    while (isTaken(p.venue_id, p.slug + '-' + n)) n++
    take(p.venue_id, p.slug + '-' + n)
    renamed.push({ id: p.id, from: p.slug, to: p.slug + '-' + n })
  }

  // Where each page sits (pages inside pages, migration 378): per scope, the
  // version's pages laid over the pages it keeps, settled on a tree the
  // rules allow (settlePages(), shared/pageTree.js, the one rule). A
  // version's page sits inside the page the restore gives its parent's id
  // to (newPageId() may give another); a parent the version lacks (a draft
  // then) is staging's page with that id where it keeps one. A kept page
  // keeps staging's parent, under its new slug. Where a parent is gone, a
  // modal or a built-in page, or a page would close a loop or sit deeper
  // than pages go, a page moves to the top level, a kept one before the
  // version's. Each write then carries the settled parent_id and path, so
  // what applyRestore() writes, the confirm (replacedPages()) and Put live
  // now's copy (liveTarget()) read one value.
  const renamedTo = new Map(renamed.map(r => [r.id, r.to]))
  const places = new Map()
  const moved = []
  for (const vid of [null, ...scope]) {
    const mine = writes.filter(w => w.venue_id === vid)
    const keptHere = kept.filter(p => (p.venue_id ?? null) === vid)
    if (!mine.length && !keptHere.length) continue
    const idOf = new Map(mine.map(w => [w.page.id, w.id]))
    const rows = [
      ...mine.map(w => ({
        id: w.id, slug: w.page.slug, kind: w.page.kind ?? w.before?.kind ?? 'page',
        system_key: w.before ? w.before.system_key ?? null : (vid === null ? w.page.system_key ?? null : null),
        parent_id: w.page.parent_id == null ? null : idOf.get(w.page.parent_id) ?? w.page.parent_id,
      })),
      ...keptHere.map(p => ({
        id: p.id, slug: renamedTo.get(p.id) ?? p.slug, kind: p.kind, system_key: p.system_key ?? null, parent_id: p.parent_id ?? null,
      })),
    ]
    const tree = settlePages(rows, { prefer: new Set(mine.map(w => w.id)) })
    for (const r of rows) places.set(r.id, { parent_id: tree.parent.get(r.id), path: tree.path.get(r.id) })
    const keptIds = new Set(keptHere.map(p => p.id))
    moved.push(...tree.moved.filter(id => keptIds.has(id)))
  }
  for (const w of writes) w.page = { ...w.page, ...places.get(w.id) }

  const lockPairs = []
  if (has(tenantFields, 'home_blocks')) lockPairs.push([st.ts.home_blocks, tenantFields.home_blocks])
  for (const [vid, f] of Object.entries(venueFields)) {
    if (has(f, 'page_blocks')) lockPairs.push([st.configs.get(vid).page_blocks, f.page_blocks])
  }
  for (const w of writes) lockPairs.push([w.before?.blocks, w.page.blocks])

  return { scope, tenantFields, venueFields, writes, kept, renamed, places, moved, lockPairs }
}

/** A page id for a version's page whose own id staging uses elsewhere: the
 *  same every time for the same version and page, so the plan Put live now
 *  checks and the one it writes match. */
function newPageId(seed) {
  const h = createHash('sha256').update(seed).digest('hex')
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-' +
    ((parseInt(h[16], 16) & 3) | 8).toString(16) + h.slice(17, 20) + '-' + h.slice(20, 32)
}

/** 403 locked_blocks when the restore would change a locked block and the person may not. */
function refuseLocked(plan, mayChangeLocked) {
  if (mayChangeLocked) return
  const changes = plan.lockPairs.flatMap(([before, after]) => lockedChanges(before || [], after || []))
  if (changes.length) {
    throw httpError(403, lockedChangesText(changes), { code: 'locked_blocks', locked_ids: changes.map(x => x.id) })
  }
}

/** The ids of the pages a copy holds: the site's and every location's. */
function copyPageIds(snap) {
  return new Set([
    ...(snap?.tenant_pages || []).map(p => p.id),
    ...Object.values(snap?.venue_pages || {}).flatMap(pages => (pages || []).map(p => p.id)),
  ])
}

/** The content a restore writes to a page (applyRestore()): the version's,
 *  with the settled parent_id (planRestore()); a field the version lacks
 *  (added since) keeps its value; the page's id and built-in kind are its
 *  own, and its path the trigger's (from the parent, never written). */
function pageContent(w) {
  const { id: _id, system_key: _key, path: _path, ...f } = listed(w.page, PAGE_CONTENT_FIELDS)
  return f
}

/**
 * The fields of `writes` (what a restore writes) that overwrite work staging
 * has done since the last publish: each one whose written value differs from
 * staging's (`now`) where staging's differs from the live copy's (`was`;
 * null when the live site hasn't it at all: then all of staging's is
 * work). The one test of what a roll back loses, for settings
 * (lostSettings()) and pages (replacedPages()): a change staging already
 * shares with the version, or one the restore leaves as it is (a kept
 * field, a field the version lacks), is never lost.
 */
function overwrittenWork(now, was, writes) {
  return Object.keys(writes || {}).filter(f => !same(writes[f], now?.[f]) && (!was || !same(now?.[f], was[f])))
}

/**
 * Staging's settings changes since the last publish that a restore
 * overwrites, as the change list names them ([{ label, kind }]): staging's
 * site and each location's config against the same with each overwritten
 * field (overwrittenWork() over the plan's tenantFields and venueFields)
 * put back as the live copy has it, so an area is listed only for work it
 * loses, a location's own brand by the change list's rule (only while it
 * shows). On the Live row (the version is the live copy) that is every
 * unpublished change it writes over.
 */
function lostSettings(plan, staging, live, venueName) {
  const back = (now, was, writes) => {
    const out = { ...(now || {}) }
    for (const f of overwrittenWork(now, was, writes)) out[f] = was ? was[f] ?? null : null
    return out
  }
  const now = { tenant_site: staging.tenant_site || {}, venue_configs: {} }
  const lostBack = { tenant_site: back(staging.tenant_site, live?.tenant_site || null, plan.tenantFields), venue_configs: {} }
  for (const [vid, writes] of Object.entries(plan.venueFields)) {
    const cfg = staging.venue_configs?.[vid] || {}
    now.venue_configs[vid] = cfg
    lostBack.venue_configs[vid] = back(cfg, live?.venue_configs?.[vid] || null, writes)
  }
  return changesBetween(now, lostBack, venueName).map(({ label, kind }) => ({ label, kind }))
}

/**
 * Staging's pages a restore writes over that have work the live site
 * hasn't, from the plan's writes, so the confirm lists what applyRestore()
 * does (it writes the version's content and is_published true). Work is
 * overwrittenWork() against the live copy's page (by id, or by system_key
 * for a built-in page):
 *   'draft'    a draft whose work the restore overwrites (words or details
 *              changed since the last publish, or any, when the live site
 *              hasn't the page): its unpublished work is replaced, and it
 *              is published again
 *   'removed'  a page on the live site that staging hid since with no work
 *              of its own lost ('Page "X" hidden': its words as the live
 *              site's or the version's, so the hide is all that is lost) or
 *              deleted since ('... deleted'), which the version brings back
 *   'changed'  published and edited since the last publish, the edits
 *              overwritten
 * A draft whose content the restore leaves as it is that the live site
 * hasn't either is not listed: staging and the live site agree it is off,
 * and showing it is the version's own doing. Pages kept as drafts never
 * are (draftsOf() names them). live: the live copy; venueName:
 * { [venue id]: name }.
 * -> [{ label, kind: 'draft' | 'removed' | 'changed', page_id, venue_id? }]
 */
function replacedPages(plan, live, venueName) {
  const onLive = new Map(), liveSystem = new Map()
  for (const p of live?.tenant_pages || []) {
    onLive.set(p.id, p)
    if (p.system_key) liveSystem.set(p.system_key, p)
  }
  for (const pages of Object.values(live?.venue_pages || {})) for (const p of pages || []) onLive.set(p.id, p)

  const out = []
  for (const w of plan.writes) {
    const prefix = w.venue_id ? venueName[w.venue_id] + ': ' : ''
    const at = { ...(w.venue_id ? { venue_id: w.venue_id } : {}), page_id: w.before?.id ?? w.id }
    const after = pageContent(w)
    const fields = Object.keys(after)
    if (w.before) {
      const was = onLive.get(w.before.id) || (w.venue_id === null && w.before.system_key ? liveSystem.get(w.before.system_key) : null)
      const work = overwrittenWork(pick(w.before, fields), was ? pick(was, fields) : null, after).length > 0
      if (!w.before.is_published) {
        // Published again: its own work is lost, or, with none, the hide,
        // when the live site still shows the page.
        if (work) out.push({ label: pageLabel(w.before, prefix), kind: 'draft', ...at })
        else if (was) out.push({ label: pageLabel(w.before, prefix) + ' hidden', kind: 'removed', ...at })
      } else if (work) out.push({ label: pageLabel(w.before, prefix), kind: 'changed', ...at })
    } else {
      const was = onLive.get(w.id)
      if (was) out.push({ label: pageLabel(was, prefix) + ' deleted', kind: 'removed', ...at })
    }
  }
  return out
}

/**
 * Pages kept as drafts by a restore, for its answer and its confirm.
 * was_live: the page is on the live site (in `live`, the live copy before
 * the roll back), so it comes off it (at the next publish after Copy to
 * staging, at once with Put live now). Never staging's is_published: a page
 * made since the last publish is published in staging and on no live site.
 * Where it sits after (paths below /p/; the address with venue_slug):
 *   renamed_to    its new path, when a restored page takes its slug
 *   moved_to_top  it moves to the top level: the page it sits inside can't
 *                 hold it after the roll back (planRestore()'s moved)
 *   new_path      its path after, whenever it changes (renamed, moved, or
 *                 a page it sits inside moved or renamed); else null
 * st: staging as loadStaging() reads it (the locations' names and slugs).
 */
function draftsOf(plan, st, live) {
  const onLive = copyPageIds(live)
  const moved = new Set(plan.moved)
  return plan.kept.filter(p => !p.system_key).map(p => {
    const after = plan.places.get(p.id)?.path ?? pathOf(p)
    return {
      id: p.id, title: p.title, slug: p.slug, kind: p.kind, path: pathOf(p),
      venue_id: p.venue_id, venue_name: p.venue_id ? st.venues[p.venue_id] ?? null : null,
      venue_slug: p.venue_id ? st.venueSlugs?.[p.venue_id] ?? null : null,
      was_live: onLive.has(p.id),
      renamed_to: plan.renamed.some(r => r.id === p.id) ? after : null,
      moved_to_top: moved.has(p.id),
      new_path: after !== pathOf(p) ? after : null,
    }
  })
}

/** Writes a planned restore into staging (inside the locked transaction). */
async function applyRestore(tx, tenantId, plan) {
  const tf = plan.tenantFields
  if (Object.keys(tf).length) {
    await tx`UPDATE tenant_site SET ${tx(tf, ...Object.keys(tf))}, updated_at = now() WHERE tenant_id = ${tenantId}`
  } else {
    await tx`UPDATE tenant_site SET updated_at = now() WHERE tenant_id = ${tenantId}`
  }
  for (const [venueId, f] of Object.entries(plan.venueFields)) {
    await tx`
      UPDATE website_config SET ${tx(f, ...Object.keys(f))}, updated_at = now()
       WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
  }

  // First every page it writes that is there now, and every kept page the
  // settle moves, goes to the top level in one statement, so no page
  // passes through a place the tree's trigger refuses (too deep, inside
  // itself, inside a modal) on its way to its settled one (planRestore()).
  const loose = [...plan.writes.filter(w => w.before).map(w => w.id), ...plan.moved]
  if (loose.length) {
    await tx`UPDATE website_pages SET parent_id = NULL WHERE tenant_id = ${tenantId} AND id = ANY(${loose}::uuid[]) AND parent_id IS NOT NULL`
  }

  // Pages whose address changes move to a free one first, so two pages can
  // swap addresses without meeting the one-address-per-page rule midway.
  const moving = [
    ...plan.writes.filter(w => w.before && w.before.slug !== w.page.slug).map(w => w.id),
    ...plan.renamed.map(r => r.id),
  ]
  if (moving.length) {
    await tx`UPDATE website_pages SET slug = 'restore-' || id::text WHERE tenant_id = ${tenantId} AND id = ANY(${moving}::uuid[])`
  }
  const drafts = plan.kept.filter(p => !p.system_key && p.is_published).map(p => p.id)
  if (drafts.length) {
    await tx`UPDATE website_pages SET is_published = false, updated_at = now() WHERE tenant_id = ${tenantId} AND id = ANY(${drafts}::uuid[])`
  }
  for (const r of plan.renamed) {
    await tx`UPDATE website_pages SET slug = ${r.to}, updated_at = now() WHERE tenant_id = ${tenantId} AND id = ${r.id}`
  }
  // Parents before the pages inside them: by the depth of the settled path.
  const depth = w => pathOf(w.page).split('/').length
  const ordered = plan.writes.map((w, i) => ({ w, i })).sort((a, b) => (depth(a.w) - depth(b.w)) || (a.i - b.i)).map(x => x.w)
  for (const w of ordered) {
    const f = pageContent(w)
    if (w.before) {
      const cols = { ...f, venue_id: w.venue_id, is_published: true }
      await tx`UPDATE website_pages SET ${tx(cols, ...Object.keys(cols))}, updated_at = now() WHERE tenant_id = ${tenantId} AND id = ${w.id}`
    } else {
      const p = w.page
      await tx`
        INSERT INTO website_pages
          (id, tenant_id, venue_id, slug, title, content, blocks, kind, is_legal, sort_order, show_header, show_footer, system_key,
           meta_title, meta_description, og_image_url, noindex, parent_id, is_published)
        VALUES
          (${w.id}, ${tenantId}, ${w.venue_id}, ${p.slug}, ${p.title}, ${p.content ?? null}, ${tx.json(p.blocks || [])},
           ${p.kind || 'page'}, ${!!p.is_legal}, ${p.sort_order ?? 0}, ${p.show_header ?? true}, ${p.show_footer ?? true},
           ${w.venue_id === null ? p.system_key ?? null : null},
           ${p.meta_title ?? null}, ${p.meta_description ?? null}, ${p.og_image_url ?? null}, ${!!p.noindex}, ${p.parent_id ?? null}, true)
      `
    }
  }
  // A built-in page neither the version nor staging has comes back new.
  await ensureSystemPages(tx, tenantId)
}

/**
 * The copy Put live now puts live: the version laid over the live copy.
 * What a roll back keeps is the live copy's, never staging's, so nothing
 * unpublished slips out; locations not in the version stay as they are live;
 * pages get the ids the restore gives them in staging.
 */
function liveTarget(snap, live, plan, { brand = false } = {}) {
  const keep = keptFields({ brand })
  const pagesOf = venueId => plan.writes.filter(w => w.venue_id === venueId)
    .map(w => ({ ...listed(w.page, PAGE_CONTENT_FIELDS), id: w.id }))
  const out = {
    tenant_site: layer(live?.tenant_site, snap.tenant_site, TENANT_SITE_CONTENT_FIELDS, keep.tenant),
    tenant_pages: pagesOf(null),
    venue_configs: {},
    venue_pages: {},
  }
  const inScope = new Set(plan.scope)
  for (const vid of plan.scope) {
    if (snap.venue_configs?.[vid] || live?.venue_configs?.[vid]) {
      out.venue_configs[vid] = layer(live?.venue_configs?.[vid], snap.venue_configs?.[vid], WEBSITE_CONFIG_CONTENT_FIELDS, keep.venue)
    }
    const pages = pagesOf(vid)
    if (pages.length) out.venue_pages[vid] = pages
  }
  for (const [vid, cfg] of Object.entries(live?.venue_configs || {})) {
    if (!inScope.has(vid) && plan.venues[vid]) out.venue_configs[vid] = cfg
  }
  for (const [vid, pages] of Object.entries(live?.venue_pages || {})) {
    if (!inScope.has(vid) && plan.venues[vid]) out.venue_pages[vid] = pages
  }
  return json(out)
}

/** A version's plan and what Put live now would put live, read without locking. */
async function readPlan(tx, tenantId, publishId, { brand }) {
  const [site] = await tx`SELECT live_publish_id FROM tenant_site WHERE tenant_id = ${tenantId}`
  const version = await loadVersion(tx, tenantId, publishId)
  const st = await loadStaging(tx, tenantId)
  const live = await liveRow(tx, tenantId, site?.live_publish_id)
  const plan = { ...planRestore(version.snapshot, st, { brand, seed: version.id }), venues: st.venues }
  const target = liveTarget(version.snapshot, live?.snapshot, plan, { brand })
  return { site, version, st, live, plan, target }
}

/** The check over a copy about to go live (checkBundle()); null when it can't run. */
async function checkCopy(tenantId, snap, { missing = [] } = {}, log) {
  try {
    const [ts] = await withTenant(tenantId, tx => tx`
      SELECT ts.*, t.name AS tenant_name, t.slug AS tenant_slug
        FROM tenant_site ts JOIN tenants t ON t.id = ts.tenant_id
       WHERE ts.tenant_id = ${tenantId}`)
    if (!ts) return null
    const bundle = await buildPublishedTenantBundle(ts, snap)
    return await checkBundle(bundle, { allPublished: true, missing })
  } catch (err) {
    log?.warn({ err, tenantId }, 'publish check of a version failed')
    return null
  }
}

/**
 * The file addresses (fileAddresses()) of what a restore takes from the
 * version, the plan's writes, as the site would then show them: a
 * location's own brand fields (VENUE_BRAND_FIELDS) only while the config it
 * writes (its fields over `configs[venue id]`) uses its own look (ownLook(),
 * as mergeLocationConfig() draws it, and venueBrandDiffers()); otherwise
 * they are written and shown nowhere. configs: staging's (both actions
 * write it) or the live copy's (Put live now).
 */
function takenFiles(plan, configs) {
  const venue_configs = {}
  for (const [vid, f] of Object.entries(plan.venueFields)) {
    venue_configs[vid] = ownLook({ ...configs?.[vid], ...f })
      ? f
      : Object.fromEntries(Object.entries(f).filter(([k]) => !VENUE_BRAND_FIELDS.includes(k)))
  }
  return fileAddresses({ tenant_site: plan.tenantFields, venue_configs, pages: plan.writes.map(pageContent) })
}

/** The file addresses (fileAddresses()) that storage no longer has (only our own uploads are asked about). */
async function missingFiles(urls) {
  const storage = getStorage()
  if (typeof storage.exists !== 'function') return []
  const gone = []
  for (let i = 0; i < urls.length; i += 8) {
    const batch = urls.slice(i, i + 8)
    const found = await Promise.all(batch.map(u => storage.exists(u).catch(() => null)))
    batch.forEach((u, j) => { if (found[j] === false) gone.push(u) })
  }
  return gone
}

/** The refusal words when the check finds errors (publish, schedule, Put live now). */
export function checkErrorsText(n) {
  return 'The check before publishing found ' + n + ' problem' + (n === 1 ? '' : 's') +
    ' to fix first. Fix ' + (n === 1 ? 'it' : 'them') + ', or tick Publish anyway.'
}

/**
 * Whether a version's brand and theme differ from another copy's
 * (staging's, or the live one's), as the site shows them: the site's
 * (TENANT_BRAND_FIELDS), and each location's own by venueBrandDiffers(),
 * the change list's rule (its brand fields count only while either side has
 * use_brand_override on). Only the fields both hold: a field one of them
 * lacks is one the brand tick doesn't decide (a roll back takes the
 * version's where the base has none, layer()).
 */
function brandDiffers(version, other, scope) {
  const held = (mine, theirs) => f => has(mine, f) && has(theirs, f)
  const site = TENANT_BRAND_FIELDS.filter(held(version.tenant_site, other?.tenant_site))
  if (!same(listed(version.tenant_site, site), listed(other?.tenant_site, site))) return true
  return scope.some(vid => {
    const mine = version.venue_configs?.[vid], theirs = other?.venue_configs?.[vid]
    const both = held(mine, theirs)
    return venueBrandDiffers(mine, theirs, { fields: VENUE_BRAND_FIELDS.filter(both), override: both('use_brand_override') })
  })
}

/**
 * What Copy to staging and Put live now would do with one version, for
 * their confirms, writing nothing:
 *   version        the History row (no copy)
 *   brand_differs       whether its brand and theme differ from staging's
 *                       (Copy to staging shows the "Bring back the brand and
 *                       theme too" tick only then)
 *   brand_differs_live  whether they differ from the live copy's (Put live
 *                       now shows the tick when either differs: unticked, the
 *                       live site keeps its own brand and staging its own)
 *   kept           what a roll back keeps, in words
 *   lost           [{ label, kind }]: staging's changes since the last
 *                  publish that it overwrites (overwrittenWork(): settings
 *                  by lostSettings(), pages by replacedPages()); kind
 *                  'draft' is a draft page whose unpublished work it
 *                  replaces, publishing it again, and a live page hidden or
 *                  deleted on staging since that it brings back is 'removed'
 *   drafts         pages kept as drafts (and renamed where a restored page
 *                  takes their address)
 *   missing_files  { count, words, urls }: pictures and PDFs among what
 *                  the roll back takes from the version (both actions write
 *                  the same into staging) that storage no longer has, a
 *                  location's own look only while it shows (takenFiles())
 *   scheduled_publish_at
 *   check          the check over what Put live now would put live, with
 *                  the files gone among what it puts there
 */
export async function restorePreview(tenantId, publishId, { brand = false } = {}, log) {
  const r = await withTenant(tenantId, async tx => {
    const read = await readPlan(tx, tenantId, publishId, { brand })
    const stagingSnap = await buildPublishSnapshot(tx, tenantId)
    const [sched] = await tx`SELECT scheduled_publish_at FROM tenant_site WHERE tenant_id = ${tenantId}`
    return { ...read, stagingSnap, scheduled_publish_at: sched?.scheduled_publish_at ?? null }
  })
  const { version, st, live, plan, target, stagingSnap } = r

  // Staging's unpublished changes it overwrites, by the one test over the
  // plan's writes (overwrittenWork()): the site's and locations' settings
  // (lostSettings()) and pages (replacedPages()), drafts included; what it
  // keeps, a field the version lacks and pages kept as drafts never count.
  const lost = live
    ? [
        ...lostSettings(plan, stagingSnap, live.snapshot, st.venues),
        ...replacedPages(plan, live.snapshot, st.venues).map(({ label, kind }) => ({ label, kind })),
      ]
    : []

  // Files gone from storage, among what the roll back takes from the
  // version (the plan's writes, takenFiles()): a field it keeps is never
  // one (the logo, with the brand unticked), whether staging's or the live
  // site's: the action leaves it as it is. missing_files: what it writes
  // into staging (both actions do); the check: what Put live now puts live
  // (the same writes over the live copy). The two differ only for a version
  // that predates use_brand_override in the copies, whose brand fields
  // then show by each side's own look.
  const intoStaging = takenFiles(plan, stagingSnap.venue_configs)
  const ontoLive = takenFiles(plan, live?.snapshot?.venue_configs)
  const found = await missingFiles([...new Set([...intoStaging, ...ontoLive])])
  const gone = found.filter(u => intoStaging.includes(u))
  const check = await checkCopy(tenantId, target, { missing: found.filter(u => ontoLive.includes(u)) }, log)

  return {
    version: summaryOf(version, r.site?.live_publish_id ?? null),
    brand: !!brand,
    brand_differs: brandDiffers(version.snapshot, stagingSnap, plan.scope),
    brand_differs_live: brandDiffers(version.snapshot, live?.snapshot, plan.scope),
    kept: keptWords({ brand }),
    lost,
    drafts: draftsOf(plan, st, live?.snapshot),
    missing_files: { count: gone.length, words: gone.length ? filesWords(gone) : null, urls: gone },
    scheduled_publish_at: r.scheduled_publish_at,
    check: check || { checked: false, errors: [], warnings: [] },
  }
}

/**
 * Copy to staging: the version back into the draft rows (planRestore()),
 * in one locked transaction. Nothing goes live. mayChangeLocked: whether
 * the person may change locked blocks (owners and admins); else a restore
 * that would is refused (403 locked_blocks) and writes nothing.
 * -> { version, drafts }
 */
export async function restoreVersion(tenantId, publishId, { brand = false, mayChangeLocked = false } = {}) {
  return withTenant(tenantId, async tx => {
    const site = await lockSite(tx, tenantId)
    const version = await loadVersion(tx, tenantId, publishId)
    const st = await loadStaging(tx, tenantId)
    const live = await liveRow(tx, tenantId, site.live_publish_id)
    const plan = planRestore(version.snapshot, st, { brand, seed: version.id })
    refuseLocked(plan, mayChangeLocked)
    await applyRestore(tx, tenantId, plan)
    return { version: summaryOf(version, site.live_publish_id), drafts: draftsOf(plan, st, live?.snapshot) }
  })
}

/**
 * Put live now: the quick undo of a bad publish. The check runs first on
 * what would go live (the version laid over the live copy, liveTarget());
 * its errors refuse unless acceptErrors, and nothing is written. Then, in
 * one locked transaction, the version is copied to staging and its copy
 * published (how 'put_live', restored_from the version). A refusal (check,
 * locks) leaves staging and the live site exactly as they were.
 * -> { publish, identical, drafts }
 */
export async function putLiveNow(tenantId, publishId, { brand = false, acceptErrors = false, by = null, mayChangeLocked = false, keepSchedule = true } = {}, log) {
  const before = await withTenant(tenantId, tx => readPlan(tx, tenantId, publishId, { brand }))
  refuseLocked(before.plan, mayChangeLocked)
  const check = await checkCopy(tenantId, before.target, {}, log)
  const errors = check ? check.errors.length : null
  if (errors && !acceptErrors) throw httpError(409, checkErrorsText(errors), { code: 'publish_check' })

  return withTenant(tenantId, async tx => {
    const site = await lockSite(tx, tenantId)
    const now = await readPlan(tx, tenantId, publishId, { brand })
    // Published, restored or edited between the check and the lock: what
    // was checked isn't what would go live.
    if (!same(now.target, before.target)) {
      throw httpError(409, 'The website changed while the version was being checked. Try again.', { code: 'site_changed' })
    }
    refuseLocked(now.plan, mayChangeLocked)
    await applyRestore(tx, tenantId, now.plan)
    const result = await publishLocked(tx, tenantId, site, {
      snapshot: now.target, how: 'put_live', by, checkErrors: errors,
      restoredFrom: now.version, keepSchedule,
    })
    // The live copy as it was before this publish: the drafts that were on it came off.
    return { ...result, drafts: draftsOf(now.plan, now.st, now.live?.snapshot) }
  })
}
