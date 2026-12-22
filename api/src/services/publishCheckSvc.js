// src/services/publishCheckSvc.js
//
// The check before publishing (website builder step S2): the staging site as
// a publish would make it live (the home page, every location page, and the
// pages and pop-ups ticked Published), drawn from the same bundles the site
// renders with (siteDataSvc.js), run through the one rule set in
// shared/publishCheck.js. Shown in the Publish window; POST publish and
// schedule-publish refuse while it finds errors unless the caller ticks
// "Publish anyway" (accept_errors).
//
// checkBundle() runs the same check over any tenant bundle: the staging one
// (publishCheck(), only the pages ticked Published) or a version's from
// History (website S3 part 2: Put live now checks the version laid over the
// live copy before writing anything; its pages are all published, as a
// published copy holds no others, and it can name files no longer stored).
//
// Pages inside pages (migration 378): each page unit carries its address
// (path), its parent_id, and the pages that don't go live are passed beside
// the published ones (tenantDrafts, venueDrafts), so the check names the
// unpublished page a published one sits inside (parent_draft). The site's
// own header and footer config go in for their links to a moved page's old
// address (moved_link).

import { tenantSql } from '../config/db.js'
import { loadTenantBundle, loadLocationBundle, soleVenueOf } from './siteDataSvc.js'
import { checkSite } from '../../../shared/publishCheck.js'
import { siteColours } from '../../../shared/blockStyle.js'
import { pagePath, locationPagePath } from '../../../shared/sitePages.js'

// The data a page's blocks draw from, as the site has it for that page.
function ctxOf(bundle) {
  return {
    config: bundle.config || {},
    opening_hours: bundle.opening_hours || [],
    menus_by_id: bundle.menus_by_id || {},
    gallery_items_by_block: bundle.gallery_items_by_block || {},
    reviews_by_block: bundle.reviews_by_block || {},
    media_alt: bundle.media_alt || {},
    venue_slug: bundle.venue?.slug || null,
    colours: siteColours(bundle.config || {}),
  }
}

const pageName = p => (p.kind === 'modal' ? 'Pop-up' : 'Page') + ' "' + (p.title || p.slug) + '"'

/** { checked, errors, warnings }; checked is false while the site has no address yet. */
export async function publishCheck(tenantId) {
  const [ts] = await tenantSql(tenantId)`SELECT subdomain_slug FROM tenant_site WHERE tenant_id = ${tenantId} LIMIT 1`
  if (!ts?.subdomain_slug) return { checked: false, errors: [], warnings: [] }
  const tb = await loadTenantBundle({ slug: ts.subdomain_slug, isStaging: true })
  if (!tb || tb.tenant_id !== tenantId) return { checked: false, errors: [], warnings: [] }
  return checkBundle(tb)
}

/**
 * The check over a tenant bundle (siteDataSvc.js): the home page, every
 * location page (loadLocationBundle(), which follows the bundle: staging, the
 * live copy or a version) and the pages and pop-ups that go live.
 * allPublished: every page in the bundle goes live (a version's pages carry
 * no is_published); else only those ticked Published (staging).
 * missing: addresses of files storage no longer has (warnings).
 * -> { checked: true, errors, warnings }
 */
export async function checkBundle(tb, { allPublished = false, missing = [] } = {}) {
  const goesLive = p => allPublished || p.is_published
  const tenantCtx = ctxOf(tb)
  const tenantPages = (tb.pages || []).filter(goesLive)
  const tenantDrafts = (tb.pages || []).filter(p => !goesLive(p))
  const units = [{
    place: { label: 'Home page', section: 'tenant-page', venue_id: null, page_id: null },
    kind: 'home', path: '/', blocks: tb.tenant_site.home_blocks || [], ctx: tenantCtx, venue_slug: null,
  }]
  for (const p of tenantPages) {
    units.push({
      place: { label: pageName(p), section: 'tenant-pages', venue_id: null, page_id: p.id },
      kind: p.kind === 'modal' ? 'modal' : 'page', title: p.title, slug: p.slug, description: p.meta_description,
      path: pagePath(p), parent_id: p.parent_id ?? null,
      content: p.content, is_legal: p.is_legal, og_image_url: p.og_image_url,
      blocks: p.blocks || [], ctx: tenantCtx, venue_slug: null,
    })
  }

  const venues = tb.venues || []
  // One location: the site has no location page (/locations/{slug} goes
  // home, the address's #anchor with it) and the builder doesn't offer one,
  // so its blocks aren't checked and links into it look on the home page.
  const sole = !!soleVenueOf(venues)
  const venuePages = {}, venueDrafts = {}, locationBlocks = {}
  // A few locations at a time: each bundle is a handful of queries.
  for (let i = 0; i < venues.length; i += 4) {
    const bundles = await Promise.all(venues.slice(i, i + 4).map(v => loadLocationBundle(tb, v.slug)))
    bundles.forEach((lb, j) => {
      const v = venues[i + j]
      if (!lb) return
      const ctx = ctxOf(lb)
      const pages = (lb.location_pages || []).filter(goesLive)
      venuePages[v.slug] = pages
      venueDrafts[v.slug] = (lb.location_pages || []).filter(p => !goesLive(p))
      locationBlocks[v.slug] = sole ? (tb.tenant_site.home_blocks || []) : (lb.config?.page_blocks || [])
      if (!sole) {
        units.push({
          place: { label: v.name + ': location page', section: 'page', venue_id: v.id, page_id: null },
          kind: 'location', path: '/locations/' + v.slug, blocks: locationBlocks[v.slug], ctx, venue_slug: v.slug,
        })
      }
      for (const p of pages) {
        units.push({
          place: { label: v.name + ': ' + pageName(p).replace(/^./, c => c.toLowerCase()), section: 'pages', venue_id: v.id, page_id: p.id },
          kind: p.kind === 'modal' ? 'modal' : 'page', title: p.title, slug: p.slug, description: p.meta_description,
          path: locationPagePath(v.slug, p), parent_id: p.parent_id ?? null,
          content: p.content, is_legal: p.is_legal, og_image_url: p.og_image_url,
          blocks: p.blocks || [], ctx, venue_slug: v.slug,
        })
      }
    })
  }

  const result = checkSite({
    units,
    homeBlocks: tb.tenant_site.home_blocks || [],
    tenantPages,
    venues: venues.map(v => ({ slug: v.slug })),
    venuePages,
    locationBlocks,
    siteDescription: tb.tenant_site.meta_description,
    header: tb.tenant_site.header_config,
    footer: tb.tenant_site.footer_config,
    missingFiles: missing,
    tenantDrafts,
    venueDrafts,
  })
  return { checked: true, ...result }
}
