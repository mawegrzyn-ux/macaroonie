// src/routes/website.js
//
// Tenant Website Builder — authenticated admin CRUD.
//
// Architecture (post-migration 043): one site per TENANT.
//   tenant_site (singleton per tenant) — site identity (subdomain,
//     custom domain, home_blocks, SEO, brand defaults, emergency banner)
//   website_config (one per venue)     — per-location page content
//     (hero, gallery, hours, address, menus, allergens, contact)
//
// Public site rendering lives in ./siteRenderer.js — this file is admin-only.

import { z }     from 'zod'
import crypto    from 'node:crypto'
import dns        from 'node:dns/promises'
import fs         from 'node:fs/promises'
import { withTenant, sql, systemSql } from '../config/db.js'
import { env }    from '../config/env.js'
import { getStorage } from '../services/storageSvc.js'
import { requireAuth, requirePermission, requireAnyPermission } from '../middleware/auth.js'
import { whoDid } from '../middleware/sharedDevice.js'
import { viaPepper } from '../middleware/via.js'
import { httpError } from '../middleware/error.js'
import { normalizeBimiSvg } from '../services/bimiSvg.js'
import { loadOpeningHours } from '../services/siteDataSvc.js'
import { RESERVED_SUBDOMAINS, STAGING_PREFIX } from './siteRenderer.js'
import {
  publishTenantSite, publishStatus, publishChanges, listPublishes, restorePreview, restoreVersion, putLiveNow, checkErrorsText,
} from '../services/publishSvc.js'
import {
  PREVIEW_PREFIX, PREVIEW_SLUG_MAX, PREVIEW_DAYS, DEFAULT_DAYS,
  createPreviewLink, listPreviewLinks, stopPreviewLink, stopAllPreviewLinks,
} from '../services/sitePreviewSvc.js'
import { publishCheck } from '../services/publishCheckSvc.js'
import { lockedChanges, lockedChangesText, canLockBlocks as canLockRole } from '../../../shared/blockLocks.js'
import { ensureSystemPages } from '../services/systemPages.js'
import { SYSTEM_PAGES, LEGAL_SLUGS, pagePath, locationPagePath } from '../../../shared/sitePages.js'
import { nestingProblem, siblingGroup } from '../../../shared/pageTree.js'
import { wordingProblems, FOOTER_KEYS } from '../../../shared/businessNames.js'
import { loadBusinessNames, publicNames } from '../services/businessNamesSvc.js'
import { webLink, siteLink, typedLink } from '../../../shared/links.js'
import { isFontName } from '../../../shared/fonts.js'
import { SITE_LANGUAGE_CODES, BANNER_SEVERITIES } from '../../../shared/siteConfig.js'
import { publishQueue } from '../jobs/queues.js'
import { hashPassword, loadStagingAccess, previewKey, stagingOrigin, MIN_PASSWORD } from '../services/stagingAccess.js'
import { ICON_MIME, mayBeIcon, isIcon } from '../utils/icon.js'
import { PREVIEW_BLOCK_TYPES, PREVIEW_MAX_BLOCK, blockPreviewToken } from '../services/blockPreview.js'

// Website permission: view reads, manage changes. GET /tenant-site stays open
// (Ordering setup, Emails and Promotions read the site's settings), and image
// uploads also serve Promotions and Menus.
const PERM = {
  view:   requirePermission('website', 'view'),
  manage: requirePermission('website', 'manage'),
  upload: requireAnyPermission(['website', 'promotions', 'menus'], 'manage'),
}

// ── Schemas ──────────────────────────────────────────────────

const HEX_COLOUR = /^#(?:[0-9a-fA-F]{3}){1,2}$/

// A `staging-` prefix is reserved globally — that's where every tenant's
// own staging site lives (see migrations/082_website_staging_production.sql
// and siteRenderer.js's resolveSiteHost). Without this, an operator could
// claim e.g. subdomain_slug = 'staging-foo', which would collide with
// tenant "foo"'s staging host. RESERVED_SUBDOMAINS is the same infra-name
// list resolveSiteHost() itself refuses to treat as a tenant site.
// "preview-" likewise: preview links open on preview-{slug} (website S3
// part 3, migration 341). An address is at most PREVIEW_SLUG_MAX (55)
// characters, so its staging- and preview- addresses stay within DNS's 63.
const SlugSchema = z.string()
  .min(1).max(PREVIEW_SLUG_MAX, 'An address can be ' + PREVIEW_SLUG_MAX + ' characters at most, so its staging and preview addresses fit')
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, 'Slug must be lowercase alphanumeric with hyphens')
  .refine(s => !s.startsWith(STAGING_PREFIX), '"staging-" is a reserved prefix')
  .refine(s => !s.startsWith(PREVIEW_PREFIX), 'Addresses starting preview- are kept for preview links')
  .refine(s => !RESERVED_SUBDOMAINS.has(s), 'That subdomain is reserved')

const SchedulePublishBody = z.object({
  at: z.coerce.date(),
  accept_errors: z.boolean().optional(),
})
const PublishBody = z.object({
  accept_errors: z.boolean().optional(),
}).default({})
// Publish history (website S3 part 2): one version, and rolling back to it.
// brand: bring back the brand and theme too; cancel_scheduled: cancel a
// scheduled publish waiting (it would publish the restored staging).
const PublishIdParams = z.object({ publishId: z.string().uuid() })
const VersionQuery = z.object({ brand: z.enum(['true', 'false', '1', '0']).optional() })
const RestoreBody = z.object({
  brand: z.boolean().optional(),
  cancel_scheduled: z.boolean().optional(),
}).default({})
const PutLiveBody = z.object({
  brand: z.boolean().optional(),
  cancel_scheduled: z.boolean().optional(),
  accept_errors: z.boolean().optional(),
}).default({})

// null removes the staging password.
const StagingAccessBody = z.object({
  password: z.string()
    .min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters`)
    .max(200)
    .refine(s => s.trim().length > 0, 'Use at least one letter or number')
    .nullable(),
})

// Zod's url() takes javascript: and data: links: a social link must be a web
// address (shared/links.js, rule 18), the banner's link one the site draws.
// A bare instagram.com/name is taken, with https:// put in front.
const SocialLinksSchema = z.record(z.string(), z.string().max(500).transform((v, ctx) => {
  if (!v.trim()) return ''
  const link = webLink(typedLink(v, { mail: false, paths: false }))
  if (!link) ctx.addIssue({ code: 'custom', message: 'Use a web address, such as instagram.com/yourname' })
  return link || ''
}))
const SiteLinkSchema = z.string().max(500)
  .refine(v => !v.trim() || !!siteLink(v), 'Use a web address, a page (/menu), an anchor (#menu), mailto: or tel:')

const WebAddress = z.string().max(2000).refine(v => !!webLink(v), 'Use a web address, such as https://example.com')

const OrderingLink = z.object({
  name:     z.string().min(1).max(100),
  url:      WebAddress,
  logo_key: z.string().optional(),
})

const DeliveryLink = z.object({
  provider: z.enum(['deliveroo', 'justeat', 'ubereats', 'gogetters', 'foodhub', 'other']),
  url:      WebAddress,
  label:    z.string().optional(),
})

const ThemeSchema = z.object({
  colors: z.object({
    primary:    z.string().regex(HEX_COLOUR).optional(),
    accent:     z.string().regex(HEX_COLOUR).optional(),
    background: z.string().regex(HEX_COLOUR).optional(),
    surface:    z.string().regex(HEX_COLOUR).optional(),
    text:       z.string().regex(HEX_COLOUR).optional(),
    muted:      z.string().regex(HEX_COLOUR).optional(),
    border:     z.string().regex(HEX_COLOUR).optional(),
    // Behind the page colour (head.eta); was missing here, so Zod dropped it on save.
    background_image: z.string().max(2000).nullable().optional(),
  }).partial().optional(),
  typography: z.object({
    heading_font:    z.string().max(100).optional(),
    body_font:       z.string().max(100).optional(),
    // The accent font (handwritten touches): a font of the list or one of
    // the group's own (brand fonts), by shared/fonts.js isFontName().
    script_font:     z.string().refine(isFontName, 'Pick a font from the list').optional(),
    base_size_px:    z.number().int().min(12).max(22).optional(),
    heading_scale:   z.number().min(1).max(2).optional(),
    heading_weight:  z.number().int().min(300).max(900).optional(),
    body_weight:     z.number().int().min(300).max(900).optional(),
    line_height:     z.number().min(1).max(2.4).optional(),
    letter_spacing:  z.string().max(20).optional(),
  }).partial().optional(),
  spacing: z.object({
    container_max_px:     z.number().int().min(600).max(1600).optional(),
    boxed_step:           z.number().int().min(1).max(5).optional(),
    boxed_step_mobile:    z.number().int().min(1).max(5).optional().nullable(),
    // Per-tenant override of what each of the 5 boxed-inset steps actually
    // means. Falls back to DEFAULT_BOXED_STEPS (16/24/40/64/96px) in
    // head.eta / boxedLayout.js when absent or the wrong length. Always
    // exactly 5 entries — step numbers (1-5) referenced by boxed_step,
    // boxed_step_mobile, and every block's own boxed_step override all
    // index into this same array. mobile_value/mobile_unit are optional and
    // apply on phone portrait only (head.eta); they must be listed here or
    // Zod strips them on save.
    boxed_steps: z.array(z.object({
      value:        z.number().min(0).max(200),
      unit:         z.enum(['px', '%']),
      mobile_value: z.number().min(0).max(200).optional(),
      mobile_unit:  z.enum(['px', '%']).optional(),
    })).length(5).optional(),
    section_y_px:         z.number().int().min(16).max(200).optional(),
    section_y_mobile_px:  z.number().int().min(12).max(160).optional(),
    gap_px:               z.number().int().min(4).max(60).optional(),
  }).partial().optional(),
  radii: z.object({
    sm_px: z.number().int().min(0).max(32).optional(),
    md_px: z.number().int().min(0).max(48).optional(),
    lg_px: z.number().int().min(0).max(80).optional(),
  }).partial().optional(),
  logo: z.object({
    height_px:          z.number().int().min(16).max(120).optional(),
    show_name_beside:   z.boolean().optional(),
  }).partial().optional(),
  buttons: z.object({
    radius_px:     z.number().int().min(0).max(40).optional(),
    padding_y_px:  z.number().int().min(4).max(32).optional(),
    padding_x_px:  z.number().int().min(4).max(60).optional(),
    weight:        z.number().int().min(300).max(900).optional(),
  }).partial().optional(),
  hero: z.object({
    overlay_opacity:  z.number().min(0).max(1).optional(),
    min_height_px:    z.number().int().min(200).max(900).optional(),
  }).partial().optional(),
}).strict()

// A block: its type and data, plus (step E3) the name the outline shows,
// hidden (kept on the page, not drawn on the site) and locked (only owners
// and admins change or unlock it: lockedBlockChanges() below).
// A page builder block as a save takes it (also Pepper's page assist, routes/pageAssistAi.js).
export const BlockSchema = z.object({
  id:     z.string(),
  type:   z.string(),
  data:   z.record(z.string(), z.any()).default({}),
  name:   z.string().trim().max(60).optional(),
  hidden: z.boolean().optional(),
  locked: z.boolean().optional(),
})

// Locked blocks (step E3, shared/blockLocks.js): only an owner or an admin
// (and, on a shared device, an owner or admin signed in with their PIN, as
// requireRole() checks) changes, deletes, locks or unlocks one. Every save of
// a page's blocks (home, location page, extra pages and pop-ups) checks.
function canLockBlocks(req) {
  const accountOk = req.isPlatformAdmin || canLockRole(req.user?.role)
  const personOk = req.acting?.kind !== 'office' || canLockRole(req.acting.role)
  return accountOk && personOk
}
function refuseLockedChanges(req, before, after) {
  if (canLockBlocks(req)) return
  refuseChanges(lockedChanges(before || [], after || []))
}
function refuseChanges(changes) {
  if (changes.length) throw httpError(403, lockedChangesText(changes), { code: 'locked_blocks', locked_ids: changes.map(x => x.id) })
}

// The footer's copyright line takes {year}, {brand} and {legal_name}
// (shared/businessNames.js copyrightLine()): a misspelt one would show to
// guests as typed, so a save holding one is refused in words (the editor
// shows the same words under the box first). `footers` are footer data
// objects (tenant_site.footer_config) and block arrays, children included.
function refuseFooterNameTypos(...footers) {
  const texts = []
  const walk = blocks => {
    for (const b of Array.isArray(blocks) ? blocks : []) {
      if (b?.type === 'footer') texts.push(b.data?.copyright_text)
      for (const v of Object.values(b?.data || {})) {
        if (Array.isArray(v)) for (const slot of v) if (Array.isArray(slot?.blocks)) walk(slot.blocks)
      }
    }
  }
  for (const f of footers) {
    if (Array.isArray(f)) walk(f)
    else if (f && typeof f === 'object') texts.push(f.copyright_text)
  }
  const problems = [...new Set(texts.flatMap(t => wordingProblems(t, { keys: FOOTER_KEYS })))]
  if (problems.length) {
    throw httpError(422, 'The footer\'s copyright line: ' + problems.join('. '), { code: 'name_placeholder', problems })
  }
}
// Tenant-level site config (the "one site" table). There is no group Site
// name (migration 338): the website is called by the Brand name, and a
// site_name sent here is dropped like any key the schema doesn't name.
const TenantSiteBody = z.object({
  // Identity
  brand_name:       z.string().max(200).nullable().optional(),
  tagline:          z.string().max(300).nullable().optional(),
  logo_url:         z.string().nullable().optional(),
  favicon_url:      z.string().nullable().optional(),
  bimi_svg:         z.string().max(65536).nullable().optional(),
  primary_colour:   z.string().regex(HEX_COLOUR).optional(),
  secondary_colour: z.string().regex(HEX_COLOUR).nullable().optional(),
  font_family:      z.string().max(100).optional(),

  // Domain
  subdomain_slug:   SlugSchema.optional(),
  custom_domain:    z.string().toLowerCase().max(253).nullable().optional(),

  // Template + theme
  template_key:     z.enum(['classic', 'modern', 'onethai']).optional(),
  theme:            ThemeSchema.optional(),

  // Home page
  home_blocks:      z.array(BlockSchema).nullable().optional(),

  // Locations index
  hide_locations_index: z.boolean().optional(),
  locations_heading:    z.string().max(200).nullable().optional(),
  locations_intro:      z.string().nullable().optional(),

  // Default widget venue (skips location picker on home embed)
  default_widget_venue_id: z.string().uuid().nullable().optional(),

  // Tenant-level booking widget defaults — every booking_widget block
  // inherits these unless overridden on the block itself. All fields
  // optional; render path applies defaults for anything missing.
  // Colour fields accept theme role names ('primary'|'accent'|'background'|
  // 'surface'|'text'|'muted'|'border'), an empty string, or null. Legacy
  // hex values are also accepted so existing tenant rows keep validating
  // until the pre-prod data is rewritten.
  widget_settings: z.object({
    header_show:       z.boolean().nullable().optional(),
    header_text:       z.string().max(120).nullable().optional(),
    subheader_text:    z.string().max(160).nullable().optional(),
    button_bg:         z.string().max(60).nullable().optional(),
    button_fg:         z.string().max(60).nullable().optional(),
    button_radius_px:  z.number().int().min(0).max(40).nullable().optional(),
    card_radius_px:    z.number().int().min(0).max(40).nullable().optional(),
    border_colour:     z.string().max(60).nullable().optional(),
    font_family:       z.string().max(100).nullable().optional(),
    font_size_px:      z.number().int().min(11).max(22).nullable().optional(),
    /* Per-element typography. Each can override the base widget font. */
    font_calendar_family: z.string().max(100).nullable().optional(),
    font_calendar_size_px:z.number().int().min(10).max(28).nullable().optional(),
    font_slots_family:    z.string().max(100).nullable().optional(),
    font_slots_size_px:   z.number().int().min(10).max(28).nullable().optional(),
    /* Calendar day colours (theme role names; legacy hex still accepted). */
    cal_open_bg:        z.string().max(60).nullable().optional(),
    cal_open_fg:        z.string().max(60).nullable().optional(),
    cal_open_border:    z.string().max(60).nullable().optional(),
    cal_closed_bg:      z.string().max(60).nullable().optional(),
    cal_closed_fg:      z.string().max(60).nullable().optional(),
    cal_closed_border:  z.string().max(60).nullable().optional(),
    large_party_text:  z.string().max(300).nullable().optional(),
    debug_enabled:     z.boolean().nullable().optional(),
    /* The confirmation page (they were dropped by this object until 4 Dec 2026). */
    confirmation_heading:   z.string().max(200).nullable().optional(),
    confirmation_body_html: z.string().max(5000).nullable().optional(),
    confirmation_ctas: z.array(z.object({
      label: z.string().max(80).nullable().optional(),
      url:   SiteLinkSchema.nullable().optional(),
      bg:    z.string().max(60).nullable().optional(),
      fg:    z.string().max(60).nullable().optional(),
    })).max(6).nullable().optional(),
  }).optional(),

  // SEO
  meta_title:       z.string().max(200).nullable().optional(),
  meta_description: z.string().max(500).nullable().optional(),
  og_image_url:     z.string().nullable().optional(),
  // The site's language (one per site): <html lang> and og:locale.
  language:         z.enum(SITE_LANGUAGE_CODES).nullable().optional(),

  // Analytics
  ga4_measurement_id: z.string().max(50).nullable().optional(),
  fb_pixel_id:        z.string().max(50).nullable().optional(),

  // Brand-level socials cascade to every location
  social_links:     SocialLinksSchema.optional(),

  // Emergency banner (SITE_BANNER_FIELDS in shared/siteConfig.js): on every
  // page of the site, locations too, read live, so a save shows at once on
  // the live site and staging, with no publish (website S3 part 1).
  banner_enabled:   z.boolean().optional(),
  banner_text:      z.string().max(500).nullable().optional(),
  banner_link_url:  SiteLinkSchema.nullable().optional(),
  banner_link_text: z.string().max(100).nullable().optional(),
  banner_severity:  z.enum(BANNER_SEVERITIES).optional(),

  // Shared site-wide header / footer — the default every page uses
  // unless that specific page adds its own header/footer block (a
  // page-level override) or turns header/footer off entirely via
  // home_show_header / home_show_footer below. Same data shape as the
  // header/footer block's `data` (see
  // api/src/views/site/blocks/{header,footer}.eta) — kept as a loose
  // record like BlockSchema.data rather than a strict schema so the two
  // stay interchangeable without duplicating validation.
  header_config:    z.record(z.string(), z.any()).nullable().optional(),
  footer_config:    z.record(z.string(), z.any()).nullable().optional(),
  home_show_header: z.boolean().optional(),
  home_show_footer: z.boolean().optional(),

  // Cookie consent banner
  cookies_banner_enabled:     z.boolean().optional(),
  cookies_banner_text:        z.string().max(500).nullable().optional(),
  cookies_banner_accept_text: z.string().max(40).optional(),
  cookies_banner_decline_text: z.string().max(40).nullable().optional(),

  // Publishing
  is_published:     z.boolean().optional(),
})

// Per-venue location-page config (location-specific content only).
const VenueConfigBody = z.object({
  hero_image_url:   z.string().nullable().optional(),
  hero_heading:     z.string().max(200).nullable().optional(),
  hero_subheading:  z.string().max(500).nullable().optional(),
  hero_cta_text:    z.string().max(100).nullable().optional(),
  hero_cta_link:    z.string().max(500).nullable().optional(),

  about_heading:    z.string().max(200).nullable().optional(),
  about_text:       z.string().nullable().optional(),
  about_html:       z.string().nullable().optional(),
  about_image_url:  z.string().nullable().optional(),

  address_line1:    z.string().nullable().optional(),
  address_line2:    z.string().nullable().optional(),
  city:             z.string().nullable().optional(),
  postcode:         z.string().nullable().optional(),
  country:          z.string().length(2).nullable().optional(),
  latitude:         z.number().min(-90).max(90).nullable().optional(),
  longitude:        z.number().min(-180).max(180).nullable().optional(),
  google_maps_embed_url: z.string().nullable().optional(),

  phone:            z.string().max(50).nullable().optional(),
  email:            z.string().email().nullable().optional(),

  // Per-location social handles override the tenant ones for this venue
  social_links:          SocialLinksSchema.optional(),
  online_ordering_links: z.array(OrderingLink).optional(),
  delivery_links:        z.array(DeliveryLink).optional(),

  widget_venue_id:  z.string().uuid().nullable().optional(),
  widget_theme:     z.enum(['light', 'dark']).optional(),

  og_image_url:     z.string().nullable().optional(),
  // A location with a look of its own: its logo and browser icon.
  logo_url:         z.string().nullable().optional(),
  favicon_url:      z.string().nullable().optional(),
  tagline:          z.string().max(300).nullable().optional(),
  // The location's own Website name: read live by the names rule
  // (shared/businessNames.js) while use_brand_override is on (decision 9).
  site_name:        z.string().max(200).nullable().optional(),

  // SEO / AI structured data
  cuisine:          z.string().max(200).nullable().optional(),
  price_range:      z.string().max(20).nullable().optional(),

  primary_colour:   z.string().regex(HEX_COLOUR).optional(),
  secondary_colour: z.string().regex(HEX_COLOUR).nullable().optional(),
  font_family:      z.string().max(100).optional(),
  template_key:     z.enum(['classic', 'modern', 'onethai']).optional(),
  theme:            ThemeSchema.optional(),
  // When true, this venue's own brand/theme fields (identity, colours,
  // typography, layout — everything above from primary_colour through
  // theme, plus tagline/logo_url/favicon_url, and the name through the names
  // rule) fully REPLACE the tenant default for this location's pages. When
  // false (default), all of
  // those fields are ignored and the tenant's Brand & theme applies as-is
  // — no per-field blending. See BRAND_OVERRIDE_FIELDS in shared/siteConfig.js.
  use_brand_override: z.boolean().optional(),

  show_booking_widget: z.boolean().optional(),
  show_menu:          z.boolean().optional(),
  show_allergens:     z.boolean().optional(),
  show_gallery:       z.boolean().optional(),
  gallery_style:      z.enum(['grid', 'pinterest', 'horizontal']).optional(),
  gallery_size:       z.enum(['small', 'medium', 'large']).optional(),
  opening_hours_source: z.enum(['manual', 'venue']).optional(),

  show_find_us:       z.boolean().optional(),
  show_contact:       z.boolean().optional(),
  show_ordering:      z.boolean().optional(),
  show_delivery:      z.boolean().optional(),

  // Off entirely for this location page — leave true to use the shared
  // tenant header_config/footer_config, or the location's own
  // header/footer block in page_blocks if it has one.
  show_header:        z.boolean().optional(),
  show_footer:        z.boolean().optional(),

  page_blocks: z.array(BlockSchema).nullable().optional(),
})

const GalleryBody = z.object({
  image_url:  SiteLinkSchema.pipe(z.string().min(1)),
  caption:    z.string().max(300).nullable().optional(),
  sort_order: z.number().int().default(0),
})

// A picture for a page's social preview: one from the Media library (a
// /uploads/ path or the storage's web address) or a web address.
const PageImageSchema = z.string().max(1000)
  .refine(v => !v.trim() || !!webLink(v) || /^\/uploads\/[^\s"<>]+$/.test(v.trim()),
    'Pick a picture from the Media library, or use a web address')
  .transform(v => v.trim() || null)
const optText = max => z.string().max(max).transform(v => v.trim() || null)

const PageBody = z.object({
  slug:         z.string().regex(/^[a-z0-9][a-z0-9-]*$/).max(100),
  title:        z.string().min(1).max(200),
  content:      z.string().nullable().optional(),
  blocks:       z.array(BlockSchema).nullable().optional(),
  kind:         z.enum(['page', 'modal']).default('page'),
  is_published: z.boolean().default(true),
  is_legal:     z.boolean().optional(),
  // The page it sits inside (migration 378, shared/pageTree.js); null: the
  // top level. Its place among its siblings (sort_order) isn't sent: a new
  // or moved page goes last, and PATCH /pages/reorder orders a list (an old
  // client's sort_order is stripped as an unknown key, never refused).
  parent_id:    z.string().uuid().transform(id => id.toLowerCase()).nullable().optional(),
  // Ignored for kind:'modal' (modals render as an overlay inside the
  // current page, not a standalone page with its own chrome).
  show_header:  z.boolean().optional(),
  show_footer:  z.boolean().optional(),
  // Search and sharing (migration 335). Empty uses the site's own (SEO).
  meta_title:       optText(200).nullable().optional(),
  meta_description: optText(500).nullable().optional(),
  og_image_url:     PageImageSchema.nullable().optional(),
  noindex:          z.boolean().optional(),
  // venue_id provided as query param, not in body
})

// ── Default content for the generated legal pages ───────────
// Templates the operator can edit afterwards (decision 7 in
// docs/BUSINESS_NAMES.md). The names stay as {brand} and {legal_name},
// filled in each time the page is shown (shared/page_body.eta), so a name
// change shows without making the pages again. The contact email, company
// number and registered office (Settings > Your business) are written in
// when the copies are made, escaped for HTML: changing them needs fresh
// copies. Legal wording: the group checks it before relying on it.
const escapeHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

function defaultLegalContent(kind, { email, companyNumber, registeredOffice } = {}) {
  const today = new Date().toISOString().slice(0, 10)
  const mail = email ? escapeHtml(email) : null
  const contactLine = mail
    ? 'If you have any questions, or want to use any of your rights, email us at <a href="mailto:' + mail + '">' + mail + '</a>.'
    : 'If you have any questions, or want to use any of your rights, please contact us.'
  const number = companyNumber ? escapeHtml(companyNumber) : null
  const office = registeredOffice ? escapeHtml(String(registeredOffice).split(/\s*\n\s*/).filter(Boolean).join(', ')) : null
  const company = [number ? 'a company registered with number ' + number : null, office ? 'registered office ' + office : null]
    .filter(Boolean).join(', ')
  const whoWeAre = '{legal_name}' + (company ? ' (' + company + ')' : '')

  if (kind === 'terms') {
    return `<h2>Terms &amp; Conditions</h2>
<p><em>Last updated ${today}</em></p>
<p>Welcome to {brand}. This website is run by ${whoWeAre}. These terms cover your use of the site and the bookings, orders and gift vouchers made through it.</p>
<h3>Bookings</h3>
<p>Reservations made on this site are an offer to dine which we may accept or decline. A booking is only confirmed once you receive an email confirmation from us. Where a deposit is required, the booking is held for the agreed window.</p>
<h3>Cancellations and amendments</h3>
<p>You may cancel or change a booking using the link in your confirmation email, within the cancellation window for that venue. Late cancellations or no-shows may mean the deposit is kept.</p>
<h3>Online orders</h3>
<p>An order is confirmed when you receive our confirmation. Collection times are estimates. If we can't make an item, we will tell you and refund it.</p>
<h3>Gift vouchers</h3>
<p>A gift voucher can be used as its card or email says, until its expiry date. It can't be exchanged for cash, and we can't replace one that is lost.</p>
<h3>Allergens and dietary requirements</h3>
<p>If you or anyone in your party has a food allergy or intolerance, please tell us when you book or order, and again on arrival. Our kitchens handle allergens; we cannot guarantee any dish is free from cross-contamination.</p>
<h3>Liability</h3>
<p>Nothing in these terms excludes our liability for death or personal injury caused by negligence, fraud, or any other liability that cannot be excluded by law.</p>
<h3>Changes</h3>
<p>We may update these terms from time to time. The current version is always shown on this page.</p>
<p>${contactLine}</p>`
  }
  if (kind === 'privacy') {
    return `<h2>Privacy Policy</h2>
<p><em>Last updated ${today}</em></p>
<p>${whoWeAre} runs {brand} and is the controller of the personal data you give us through this site. This page explains what we collect and how we use it.</p>
<h3>What we collect</h3>
<ul>
<li><strong>Bookings</strong>: name, email, phone, party size, date and time, and any notes you give (for example allergies).</li>
<li><strong>Online orders</strong>: name, email, phone, what you ordered, and any notes and allergy information you give. Used only to prepare your order and contact you about it.</li>
<li><strong>Gift vouchers</strong>: your name and email, and the name, email and message for the person a voucher is for. Used only to sell, send and look after the voucher.</li>
<li><strong>Loyalty accounts</strong>: name, email, phone if you give it, and your points, rewards and visits.</li>
<li><strong>Marketing preferences</strong>: only when you opt in, for example by ticking the newsletter box.</li>
<li><strong>Site analytics</strong>: anonymous usage statistics (Google Analytics or Meta Pixel) where switched on. See our cookies policy.</li>
</ul>
<h3>How we use it</h3>
<p>To confirm and manage your reservation, order, gift voucher or loyalty account, to contact you about them, and, where you have opted in, to send our newsletter. You can unsubscribe at any time.</p>
<h3>Sharing</h3>
<p>We use these processors, under data processing agreements: Stripe for payments, our email provider for emails, an AI provider (Anthropic) for the chat assistant on this site where it is switched on, and Macaroonie, the platform that runs this site. We do not sell your data.</p>
<h3>Your rights</h3>
<p>You have the right to access, correct, export or delete your personal data, and to complain to your data protection authority.</p>
<h3>Retention</h3>
<p>We keep booking, order and voucher records for as long as tax and accounting law requires, then delete or anonymise them.</p>
<p>${contactLine}</p>`
  }
  if (kind === 'cookies') {
    return `<h2>Cookies Policy</h2>
<p><em>Last updated ${today}</em></p>
<p>This page explains the cookies set by {brand} (${whoWeAre}) and how to manage them.</p>
<h3>Strictly necessary</h3>
<p>These cookies make the site work, for example to remember your booking step or that you have answered this banner. They cannot be turned off.</p>
<h3>Analytics</h3>
<p>If you accept analytics cookies, we use Google Analytics (or similar) to understand traffic. These cookies do not personally identify you.</p>
<h3>Marketing</h3>
<p>If marketing pixels (for example Meta) are switched on, they set cookies that help us measure adverts. You can opt out at any time.</p>
<h3>Managing cookies</h3>
<p>You can change your choice in your browser settings, or by clearing this site's cookies and reloading the page: the consent banner will appear again.</p>
<p>${contactLine}</p>`
  }
  return ''
}

const MenuBody = z.object({
  label:      z.string().min(1).max(100),
  file_url:   SiteLinkSchema.pipe(z.string().min(1)),
  sort_order: z.number().int().default(0),
})

const OpeningHourRow = z.object({
  day_of_week: z.number().int().min(0).max(6),
  opens_at:    z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  closes_at:   z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  is_closed:   z.boolean().default(false),
  label:       z.string().max(50).nullable().optional(),
  sort_order:  z.number().int().default(0),
})

const AllergenBody = z.object({
  info_type:       z.enum(['document', 'structured']),
  document_url:    SiteLinkSchema.nullable().optional(),
  structured_data: z.array(z.object({
    dish:       z.string().min(1),
    allergens:  z.array(z.string()),
    notes:      z.string().optional(),
  })).optional(),
})

// ── Upload helpers ───────────────────────────────────────────

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'image/gif'])
const ALLOWED_DOC_MIME   = new Set(['application/pdf'])

const KIND_CONFIG = {
  images: { mimes: ALLOWED_IMAGE_MIME, maxBytes: 8  * 1024 * 1024 },
  menus:  { mimes: ALLOWED_DOC_MIME,   maxBytes: 25 * 1024 * 1024 },
  docs:   { mimes: ALLOWED_DOC_MIME,   maxBytes: 25 * 1024 * 1024 },
}

function extFromMime(mime) {
  switch (mime) {
    case 'image/jpeg':    return 'jpg'
    case 'image/png':     return 'png'
    case 'image/webp':    return 'webp'
    case 'image/svg+xml': return 'svg'
    case 'image/gif':     return 'gif'
    case ICON_MIME:       return 'ico'
    case 'application/pdf': return 'pdf'
    default:              return 'bin'
  }
}

async function ensureVenueConfig(tx, tenantId, venueId) {
  if (!venueId) return null
  const [cfg] = await tx`
    SELECT * FROM website_config
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
  `
  return cfg ?? null
}

// Why a built-in page can't be unpublished, and what to switch off instead.
const UNPUBLISH_WORDS = {
  order: 'The ordering page is always published. Pause or switch off online ordering in Online ordering setup instead.',
  loyalty: 'The loyalty page is always published. It shows only while loyalty and its web app are switched on (Loyalty, Settings).',
  vouchers: 'The gift vouchers page is always published. It shows only while gift vouchers are switched on (Gift vouchers, Settings).',
}

// ── Pages inside pages (migration 378, shared/pageTree.js) ──────
// A route that changes a scope's tree (the group's pages, or one
// location's: a new page, a move, a rename, a kind change, a delete, a
// reorder) locks the scope's rows first, then reads them, checks the change
// with the tree's rules (nestingProblem()) and only then writes: two people
// moving pages at once wait for each other, and a refusal comes in words.
// The table's trigger is the backstop: a check_violation it still raises
// ('website_pages_tree: ...') is answered 409, never the generic 500.

const TREE_RACE = 'The pages changed while you saved: reload the list and try again'

/** Locks the scope's pages (in id order, so two locks never cross), then reads them afresh. */
async function lockPageScope(tx, tenantId, venueId) {
  await tx`
    SELECT id FROM website_pages
     WHERE tenant_id = ${tenantId} AND venue_id IS NOT DISTINCT FROM ${venueId}::uuid
     ORDER BY id FOR UPDATE`
  return tx`
    SELECT * FROM website_pages
     WHERE tenant_id = ${tenantId} AND venue_id IS NOT DISTINCT FROM ${venueId}::uuid`
}

/** Runs a write to the page tree, answering the trigger's refusal as 409. */
async function treeWrite(work) {
  try {
    return await work()
  } catch (err) {
    if (err?.code === '23514' && String(err.message || '').startsWith('website_pages_tree:')) {
      throw httpError(409, TREE_RACE, { code: 'pages_changed' })
    }
    throw err
  }
}

/** The sort_order that puts a page last among the siblings of its group. */
function lastAmong(pages, { kind, parent_id }) {
  const group = siblingGroup(pages, { kind, parent_id })
  return group.length ? Math.max(...group.map(p => p.sort_order ?? 0)) + 1 : 0
}

/** A page's address as the site serves it (shared/sitePages.js), for the operator's words. */
async function pageAddressOf(tx, tenantId, page) {
  if (page.kind === 'modal') return '#modal/' + page.slug
  if (!page.venue_id) return pagePath(page)
  const [v] = await tx`SELECT slug FROM venues WHERE id = ${page.venue_id} AND tenant_id = ${tenantId}`
  return v ? locationPagePath(v.slug, page) : pagePath(page)
}

/** 409 in words when another page of the scope has the slug (a slug is used once per scope). */
async function refuseSlugTaken(tx, tenantId, pages, slug, selfId = null) {
  const other = pages.find(p => p.slug === slug && p.id !== selfId)
  if (!other) return
  throw httpError(409, slug + ' is already the address of ' + (other.title || other.slug) + ' ('
    + await pageAddressOf(tx, tenantId, other) + '): each page needs its own, even inside different pages', { code: 'slug_taken' })
}

function refuseNesting(page, parentId, pages) {
  const problem = nestingProblem(page, parentId, pages)
  if (problem) throw httpError(422, problem, { code: 'nesting' })
}

async function ensureTenantSite(tx, tenantId) {
  const [row] = await tx`
    SELECT * FROM tenant_site WHERE tenant_id = ${tenantId} LIMIT 1
  `
  if (row) return row
  const [created] = await tx`
    INSERT INTO tenant_site (tenant_id) VALUES (${tenantId})
    ON CONFLICT (tenant_id) DO UPDATE SET updated_at = now()
    RETURNING *
  `
  // Every site gets the built-in pages: Order online (migration 126),
  // Loyalty (migration 214) and Gift vouchers (migration 331).
  await ensureSystemPages(tx, tenantId)
  return created
}

// ── Custom domains ───────────────────────────────────────────
//
// A custom domain only reaches the site once this server has an nginx block
// for it (scripts/nginx-custom-domain.sh). Without one, nginx answers the
// domain from its default server: a bare 404. The domain sync
// (scripts/custom-domains-sync.sh, a systemd timer installed by the deploy)
// writes those blocks for verified domains and reports progress in
// DOMAIN_SYNC_DIR; the API only reads that and writes `kick` to start a run.

const HOSTNAME_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const NGINX_SITES_ENABLED = process.env.NGINX_SITES_ENABLED || '/etc/nginx/sites-enabled'
const DOMAIN_SYNC_DIR     = process.env.DOMAIN_SYNC_DIR     || '/var/lib/macaroonie-domains'
// The sync runs every minute; older than this means it isn't running here.
const SYNC_FRESH_MS = 5 * 60_000

/** The domain as guests type it: lower case, no scheme, path, port or
 *  trailing dot. Empty → null. Our own addresses are refused. */
export function cleanCustomDomain(value) {
  if (value == null) return null
  const host = String(value).trim().toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
  if (!host) return null
  if (!HOSTNAME_RE.test(host)) {
    throw httpError(422, `"${String(value).trim()}" isn't a domain name. Type it like www.yourrestaurant.com.`)
  }
  const root = env.PUBLIC_ROOT_DOMAIN.toLowerCase()
  if (host === root || host.endsWith('.' + root)) {
    throw httpError(422, `${host} is a Macaroonie address, and your site already has one. Enter a domain you own, like www.yourrestaurant.com.`)
  }
  return host
}

/** The IPs a custom domain's A records should point at: whatever the site's
 *  own Macaroonie address and the root domain resolve to, plus APP_PUBLIC_IPS. */
async function platformIps(slug) {
  const root = env.PUBLIC_ROOT_DOMAIN.toLowerCase()
  const names = [...new Set([slug ? `${slug}.${root}` : null, root].filter(Boolean))]
  const found = await Promise.all(names.map(n => dns.resolve4(n).catch(() => [])))
  const extra = (process.env.APP_PUBLIC_IPS || '').split(',').map(s => s.trim()).filter(Boolean)
  return [...new Set([...extra, ...found.flat()])]
}

/** Whether this server serves the domain: 'https', 'http' (no certificate
 *  yet) or 'none'. null when this isn't the nginx server (local dev). */
async function domainServerStatus(domain) {
  if (!domain || !HOSTNAME_RE.test(domain)) return null
  try { await fs.access(NGINX_SITES_ENABLED) } catch { return null }
  try {
    const conf = await fs.readFile(`${NGINX_SITES_ENABLED}/macaroonie-domain-${domain}`, 'utf8')
    return /listen\s+443/.test(conf) ? 'https' : 'http'
  } catch {
    return 'none'
  }
}

/** What the domain sync says about the domain. `auto`: the sync has run in
 *  the last few minutes, so it will switch the domain on by itself. `state`:
 *  its last word on this domain ({ status: working | waiting_dns | http |
 *  error | https, message, attempts, next_try (ms) }), or null. */
async function domainSyncInfo(domain) {
  let auto = false
  try {
    const st = await fs.stat(`${DOMAIN_SYNC_DIR}/last-run`)
    auto = Date.now() - st.mtimeMs < SYNC_FRESH_MS
  } catch { /* not installed */ }
  let state = null
  if (domain && HOSTNAME_RE.test(domain)) {
    try {
      const s = JSON.parse(await fs.readFile(`${DOMAIN_SYNC_DIR}/${domain}.json`, 'utf8'))
      state = {
        status:   s.status || null,
        message:  s.message || null,
        attempts: Number(s.attempts) || 0,
        next_try: s.next_try ? Number(s.next_try) * 1000 : null,
      }
    } catch { /* no word yet */ }
  }
  return { auto, state }
}

/** Ask the domain sync to run now (it otherwise runs within a minute). */
async function kickDomainSync() {
  try { await fs.writeFile(`${DOMAIN_SYNC_DIR}/kick`, `${Date.now()}\n`) } catch { /* not installed */ }
}

async function domainServerFields(domain) {
  const [status, sync] = await Promise.all([domainServerStatus(domain), domainSyncInfo(domain)])
  return { server_status: status, server_auto: sync.auto, server_state: sync.state }
}

// ── Plugin ───────────────────────────────────────────────────

export default async function websiteRoutes(app) {

  app.addHook('preHandler', requireAuth)

  // ════════════════════════════════════════════════════════════
  //   TENANT-LEVEL SITE
  // ════════════════════════════════════════════════════════════

  // ── GET /website/tenant-site ────────────────────────────
  // Returns the tenant_site row, creating a stub if none exists.
  app.get('/tenant-site', async (req) => {
    return withTenant(req.tenantId, async tx => ensureTenantSite(tx, req.tenantId))
  })

  // ── PATCH /website/tenant-site ──────────────────────────
  app.patch('/tenant-site', { preHandler: PERM.manage}, async (req) => {
    const body = TenantSiteBody.parse(req.body)
    if ('custom_domain' in body) body.custom_domain = cleanCustomDomain(body.custom_domain)
    if ('bimi_svg' in body) {
      try {
        body.bimi_svg = normalizeBimiSvg(body.bimi_svg)
      } catch (e) {
        throw httpError(e.statusCode || 422, e.message)
      }
    }
    if (!Object.keys(body).length) throw httpError(400, 'No fields to update')

    let domainChanged = false
    const saved = await withTenant(req.tenantId, async tx => {
      const current = await ensureTenantSite(tx, req.tenantId)
      if ('home_blocks' in body) refuseLockedChanges(req, current.home_blocks, body.home_blocks)
      refuseFooterNameTypos(body.footer_config, body.home_blocks)

      // The Domain section sends the domain with every save; only a new
      // domain clears verification (it used to on every save, so switching
      // "Site is live" took a verified domain offline).
      if ('custom_domain' in body) {
        if (body.custom_domain === (current.custom_domain || null)) {
          delete body.custom_domain
        } else {
          body.custom_domain_verified = false
          domainChanged = true
          if (body.custom_domain) {
            const [taken] = await tx`
              SELECT 1 FROM tenant_site
               WHERE lower(custom_domain) = ${body.custom_domain}
                 AND tenant_id <> ${req.tenantId}
               LIMIT 1
            `
            if (taken) throw httpError(409, `Another site already uses ${body.custom_domain}.`)
          }
        }
      }
      const fields = Object.keys(body)
      if (!fields.length) return current

      // Subdomain uniqueness check across tenants (table-level).
      if (body.subdomain_slug) {
        const [hit] = await tx`
          SELECT 1 FROM tenant_site
           WHERE subdomain_slug = ${body.subdomain_slug}
             AND tenant_id     <> ${req.tenantId}
           LIMIT 1
        `
        if (hit) throw httpError(409, 'Subdomain already taken')
      }

      // Locations' own brand and theme are left alone: they apply only while
      // a location has its own override (use_brand_override), as a whole.
      const [row] = await tx`
        UPDATE tenant_site
           SET ${tx(body, ...fields)}, updated_at = now()
         WHERE tenant_id = ${req.tenantId}
        RETURNING *
      `
      // A new address stops every preview link (decision 17): they point at
      // the old one's preview address, no longer the site's. The answer says
      // how many stopped; the address form says so before the save.
      if ('subdomain_slug' in body && body.subdomain_slug !== current.subdomain_slug) {
        row.stopped_previews = await stopAllPreviewLinks(tx, req.tenantId, whoDid(req))
      }
      return row
    })
    // The old domain's server block comes off on the sync's next run.
    if (domainChanged) await kickDomainSync()
    return saved
  })

  // ── GET /website/tenant-site/dns-setup ──────────────────
  // Values the admin UI needs for the custom-domain how-to (CNAME target
  // and public A records). Auth required; not a secret — these are public DNS.
  app.get('/tenant-site/dns-setup', { preHandler: PERM.view }, async (req) => {
    const ts = await withTenant(req.tenantId, tx => ensureTenantSite(tx, req.tenantId))
    const root = env.PUBLIC_ROOT_DOMAIN.toLowerCase()
    const slug = ts?.subdomain_slug || null
    return {
      root_domain:             root,
      subdomain_slug:          slug,
      custom_domain:           ts?.custom_domain || null,
      custom_domain_verified:  !!ts?.custom_domain_verified,
      cname_target:            slug ? `${slug}.${root}` : root,
      a_records:               await platformIps(slug),
      ...(await domainServerFields(ts?.custom_domain)),
    }
  })

  // ── GET /website/tenant-site/slug-available?slug=foo ────
  // Global uniqueness check. An address SlugSchema refuses answers 400 with
  // the schema's own reason as `error` ("That subdomain is reserved"), which
  // the Domain section shows under the field: thrown as a ZodError, a plain
  // string schema's refusal is a form error, and the error handler sends only
  // field errors, so the reason was lost.
  app.get('/tenant-site/slug-available', { preHandler: PERM.view }, async (req) => {
    const parsed = SlugSchema.safeParse(req.query.slug)
    if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || 'Invalid address')
    const slug = parsed.data
    const [hit] = await systemSql`
      SELECT 1 FROM tenant_site
       WHERE subdomain_slug = ${slug}
         AND tenant_id     <> ${req.tenantId}
       LIMIT 1
    `
    return { available: !hit }
  })

  // ── POST /website/tenant-site/verify-domain ─────────────
  app.post('/tenant-site/verify-domain', { preHandler: PERM.manage}, async (req) => {
    const [ts] = await withTenant(req.tenantId, tx => tx`
      SELECT custom_domain, subdomain_slug FROM tenant_site
       WHERE tenant_id = ${req.tenantId}
    `)
    if (!ts?.custom_domain) throw httpError(422, 'No custom domain configured')

    const domain = ts.custom_domain
    const expectedCnameSuffix = env.PUBLIC_ROOT_DOMAIN.toLowerCase()
    const expectedIps = await platformIps(ts.subdomain_slug)

    let aRecords = []
    let cnameRecords = []
    try { aRecords = await dns.resolve4(domain) }     catch { /* no A records */ }
    try { cnameRecords = await dns.resolveCname(domain) } catch { /* no CNAME */ }

    const cnameMatch = cnameRecords.some(c => c.toLowerCase().endsWith(expectedCnameSuffix))
    const aMatch     = expectedIps.length > 0 && aRecords.some(a => expectedIps.includes(a))
    const verified   = cnameMatch || aMatch

    await withTenant(req.tenantId, tx => tx`
      UPDATE tenant_site
         SET custom_domain_verified = ${verified}, updated_at = now()
       WHERE tenant_id = ${req.tenantId}
    `)

    // Verified: the sync switches it on (or retries a failed certificate) now.
    if (verified) await kickDomainSync()
    const server = await domainServerFields(domain)
    return {
      verified, domain,
      a_records:     aRecords,
      cname_records: cnameRecords,
      expected: { cname_suffix: expectedCnameSuffix, ips: expectedIps },
      ...server,
      hint: !verified
        ? `Point ${domain} with a CNAME to ${ts.subdomain_slug ? ts.subdomain_slug + '.' : ''}${expectedCnameSuffix}` +
          (expectedIps.length ? `, or an A record to ${expectedIps.join(' or ')}.` : '.')
        : server.server_status === 'https'
          ? 'Domain verified.'
          : server.server_auto
            ? `DNS is right. We're switching ${domain} on now; it usually takes a minute or two.`
            : server.server_status === 'none'
              ? `DNS is right. ${domain} still has to be switched on on our server; until then it shows a 404.`
              : 'Domain verified.',
    }
  })

  // ── Staging → production publishing ─────────────────────
  // See migrations/082_website_staging_production.sql and 340. Editing
  // always happens on the "staging" tables; the live site serves the
  // History row tenant_site.live_publish_id names (website_publishes,
  // services/publishSvc.js) until the next publish. cancelScheduledPublish
  // removes any pending delayed job so re-scheduling / publishing now /
  // cancelling never leaves a stale job to fire later (it can't stop a job
  // already running: the publish lock puts the two one after the other).
  async function cancelScheduledPublish(tenantId) {
    const job = await publishQueue.getJob(`publish-${tenantId}`)
    if (job) await job.remove()
  }

  // ── GET /website/tenant-site/publish-status ─────────────
  // Whether the live site matches staging; if not, what publishing would
  // change (Website menu areas, pages, locations), with the live History
  // row's who, how and when (Last published). Shown by the Publish button.
  app.get('/tenant-site/publish-status', { preHandler: PERM.view }, async (req) => publishStatus(req.tenantId))

  // ── GET /website/tenant-site/publish-changes?ref= ───────
  // Show changes for one changed page in the publish status's list (website
  // S3 part 3, decision 13): its blocks on the live site against what
  // Publish would put live, as a plain list. ref is the change's ref:
  // 'home', 'page:<id>' or 'venue:<id>' (400 for another; 404 for another
  // tenant's location or page). live_path / staging_path: the page's address
  // on each (View live, View staging), null where it isn't served.
  // -> { ref, label, live_path, staging_path, blocks: { added, removed, changed, moved, parentChanged, count } }
  const ChangesQuery = z.object({ ref: z.string().min(1).max(80) })
  app.get('/tenant-site/publish-changes', { preHandler: PERM.view }, async (req) => {
    const { ref } = ChangesQuery.parse(req.query || {})
    return publishChanges(req.tenantId, ref)
  })

  // ── GET /website/tenant-site/publish-check ──────────────
  // The check before publishing (step S2, services/publishCheckSvc.js):
  // { checked, errors, warnings }, each with the page and block to go to.
  app.get('/tenant-site/publish-check', { preHandler: PERM.view }, async (req) => publishCheck(req.tenantId))

  // Publishing (now or at a time) while the check finds errors (broken
  // links, test pages) needs accept_errors: true, the Publish window's
  // "Publish anyway" tick (decision 4). Without it: 409, code publish_check
  // (the Publish window fetches the check again). The check runs either way:
  // History records how many errors a publish went out with.
  // -> the error count, or null when the check couldn't run.
  async function refuseOnErrors(tenantId, acceptErrors, log) {
    // A check that can't run (a location that fails to load, odd block
    // data) doesn't stop the publish: the Publish window says it didn't run
    // and offers no tick, so refusing here would refuse every publish.
    let check
    try { check = await publishCheck(tenantId) } catch (err) {
      log?.warn({ err, tenantId }, 'publish check failed; publishing without it')
      return null
    }
    if (!check.checked) return null
    const n = check.errors.length
    if (n && !acceptErrors) throw httpError(409, checkErrorsText(n), { code: 'publish_check' })
    return n
  }

  // ── POST /website/tenant-site/publish ───────────────────
  // Publish immediately: staging's content goes live as a new History row
  // (who, how, the change list, the check's error count; Pepper's publish is
  // recorded as Pepper's, for the person) and any scheduled publish is
  // cancelled. The same content as the live copy adds no row (identical).
  // -> { publish: { id, published_at, how, by_name, changes, check_errors, ... }, identical }
  app.post('/tenant-site/publish', { preHandler: PERM.manage}, async (req) => {
    const { accept_errors } = PublishBody.parse(req.body || {})
    const checkErrors = await refuseOnErrors(req.tenantId, accept_errors, req.log)
    await cancelScheduledPublish(req.tenantId)
    return publishTenantSite(req.tenantId, { how: viaPepper(req) || 'now', by: whoDid(req), checkErrors })
  })

  // ── POST /website/tenant-site/schedule-publish ──────────
  // Body: { at: ISO timestamp in the future }. Replaces any existing
  // scheduled publish (one pending publish per tenant — jobId dedup). The
  // job carries who scheduled it (History: "Scheduled by Sam").
  app.post('/tenant-site/schedule-publish', { preHandler: PERM.manage}, async (req) => {
    const { at, accept_errors } = SchedulePublishBody.parse(req.body)
    if (at.getTime() <= Date.now()) throw httpError(422, 'Scheduled time must be in the future')
    await refuseOnErrors(req.tenantId, accept_errors, req.log)

    await cancelScheduledPublish(req.tenantId)
    await publishQueue.add('publish', { tenantId: req.tenantId, by: whoDid(req) }, {
      delay:            at.getTime() - Date.now(),
      jobId:            `publish-${req.tenantId}`,
      removeOnComplete: true,
      removeOnFail:     true,
    })

    const [row] = await withTenant(req.tenantId, tx => tx`
      UPDATE tenant_site
         SET scheduled_publish_at = ${at.toISOString()}, updated_at = now()
       WHERE tenant_id = ${req.tenantId}
      RETURNING *
    `)
    return row
  })

  // ── DELETE /website/tenant-site/schedule-publish ────────
  // Cancels a pending scheduled publish. The live site is untouched.
  app.delete('/tenant-site/schedule-publish', { preHandler: PERM.manage}, async (req) => {
    await cancelScheduledPublish(req.tenantId)
    const [row] = await withTenant(req.tenantId, tx => tx`
      UPDATE tenant_site
         SET scheduled_publish_at = NULL, updated_at = now()
       WHERE tenant_id = ${req.tenantId}
      RETURNING *
    `)
    return row
  })

  // ── Publish history and roll back (website S3 part 2) ───
  // GET publishes: the last 10 publishes, newest first, without their
  // copies ([{ id, published_at, how, by_name, changes, check_errors,
  // restored_from, restored_from_at, is_live }]).
  app.get('/tenant-site/publishes', { preHandler: PERM.view }, async (req) => listPublishes(req.tenantId))

  // GET publishes/:publishId?brand=true: what Copy to staging and Put live
  // now would do with that version, writing nothing (restorePreview(): the
  // brand tick, what is kept, staging's changes it replaces, pages kept as
  // drafts, files no longer stored, a scheduled publish, the check of what
  // Put live now would put live). 404 once it has dropped off History.
  app.get('/tenant-site/publishes/:publishId', { preHandler: PERM.view }, async (req) => {
    const { publishId } = PublishIdParams.parse(req.params)
    const { brand } = VersionQuery.parse(req.query || {})
    return restorePreview(req.tenantId, publishId, { brand: brand === 'true' || brand === '1' }, req.log)
  })

  // Rolling back puts a version's blocks back: a locked block changed or
  // removed since, or one locked or unlocked, is refused below owner or
  // admin (403 locked_blocks), on the pages it replaces only.
  async function cancelIfAsked(req, cancel) {
    if (!cancel) return
    await cancelScheduledPublish(req.tenantId)
    await withTenant(req.tenantId, tx => tx`
      UPDATE tenant_site SET scheduled_publish_at = NULL, updated_at = now() WHERE tenant_id = ${req.tenantId}`)
  }

  // POST publishes/:publishId/restore { brand?, cancel_scheduled? }: Copy to
  // staging. The version replaces staging's content; what a roll back keeps
  // stays; pages made since are kept as drafts. Nothing goes live.
  // -> { version, drafts }
  app.post('/tenant-site/publishes/:publishId/restore', { preHandler: PERM.manage }, async (req) => {
    const { publishId } = PublishIdParams.parse(req.params)
    const { brand, cancel_scheduled } = RestoreBody.parse(req.body || {})
    const result = await restoreVersion(req.tenantId, publishId, { brand: !!brand, mayChangeLocked: canLockBlocks(req) })
    await cancelIfAsked(req, cancel_scheduled)
    return result
  })

  // POST publishes/:publishId/put-live { brand?, accept_errors?, cancel_scheduled? }:
  // Put live now. The check runs on what would go live first (409
  // publish_check without accept_errors, nothing written); then the version
  // is copied to staging and published in one step (how put_live). What a
  // roll back keeps goes live as the live site has it, never staging's.
  // -> { publish, identical, drafts }
  app.post('/tenant-site/publishes/:publishId/put-live', { preHandler: PERM.manage }, async (req) => {
    const { publishId } = PublishIdParams.parse(req.params)
    const { brand, accept_errors, cancel_scheduled } = PutLiveBody.parse(req.body || {})
    const result = await putLiveNow(req.tenantId, publishId, {
      brand: !!brand, acceptErrors: !!accept_errors, by: whoDid(req),
      mayChangeLocked: canLockBlocks(req), keepSchedule: !cancel_scheduled,
    }, req.log)
    if (cancel_scheduled) await cancelScheduledPublish(req.tenantId)
    return result
  })

  // ── Staging password (migration 158, services/stagingAccess.js) ──
  // GET: whether staging asks for a password (never the hash) and its
  // address. PUT { password | null }: set, change or remove it; any change
  // signs everyone out of staging. POST staging-link: the staging address
  // to open from here, with a 10-minute key when there is a password.
  async function stagingInfo(tenantId) {
    const [ts] = await withTenant(tenantId, tx => tx`
      SELECT subdomain_slug FROM tenant_site WHERE tenant_id = ${tenantId}
    `)
    const access = await loadStagingAccess(tenantId)
    return {
      slug: ts?.subdomain_slug || null,
      url: ts?.subdomain_slug ? stagingOrigin(ts.subdomain_slug) + '/' : null,
      access,
    }
  }
  const stagingView = ({ url, access }) => ({
    protected: !!access,
    updated_at: access?.updated_at || null,
    updated_by: access?.updated_by || null,
    url,
  })

  app.get('/tenant-site/staging-access', { preHandler: PERM.view }, async (req) => stagingView(await stagingInfo(req.tenantId)))

  app.put('/tenant-site/staging-access', { preHandler: PERM.manage}, async (req) => {
    const { password } = StagingAccessBody.parse(req.body)
    if (password === null) {
      await withTenant(req.tenantId, tx => tx`DELETE FROM staging_access WHERE tenant_id = ${req.tenantId}`)
    } else {
      const hash = await hashPassword(password)
      const by = req.user?.email || null
      await withTenant(req.tenantId, tx => tx`
        INSERT INTO staging_access (tenant_id, password_hash, updated_by, updated_at)
        VALUES (${req.tenantId}, ${hash}, ${by}, now())
        ON CONFLICT (tenant_id) DO UPDATE
          SET password_hash = EXCLUDED.password_hash, updated_by = EXCLUDED.updated_by, updated_at = now()
      `)
    }
    return stagingView(await stagingInfo(req.tenantId))
  })

  app.post('/tenant-site/staging-link', { preHandler: PERM.view }, async (req) => {
    const { url, access } = await stagingInfo(req.tenantId)
    if (!url) throw httpError(422, 'Give the website an address first (Web address) to get a preview.')
    if (!access) return { url, protected: false }
    return { url: url + '?staging_key=' + previewKey(req.tenantId, access.password_hash), protected: true }
  })

  // ── Preview links to share (website S3 part 3, migration 341) ──
  // services/sitePreviewSvc.js: a link anyone can open, on the site's
  // preview address, showing one History version or a frozen copy of what
  // Publish would put live now. The staging password doesn't touch them.
  //   GET  preview-links  every link running, or ended or stopped in the
  //        last day, newest first, never a token:
  //        { links: [{ id, label, hint, own, shows, publish_id, version_at,
  //        in_history, ends_at, stopped_at, stopped_by, created_by,
  //        created_at, state: live | ended | stopped }], slug, origin, can_share }
  //   POST preview-links { publish_id (a History version, or null: a frozen
  //        copy), days (1, 7 or 30), label, own (1 hour, Preview from
  //        History) } -> 201 { id, url, ends_at, hint, own }: the only time
  //        the link is shown. 404 for a version not in History (another
  //        tenant's too); 422 with no site address.
  //   POST preview-links/:previewLinkId/stop -> the link, stopped
  const PreviewLinkBody = z.object({
    publish_id: z.string().uuid().nullable().default(null),
    days:       z.number().int().refine(d => PREVIEW_DAYS.includes(d), 'A preview link lasts 1, 7 or 30 days').default(DEFAULT_DAYS),
    label:      z.string().trim().max(80).default(''),
    own:        z.boolean().default(false),
  })
  const PreviewLinkParams = z.object({ previewLinkId: z.string().uuid() })

  app.get('/tenant-site/preview-links', { preHandler: PERM.view }, async (req) => listPreviewLinks(req.tenantId))

  app.post('/tenant-site/preview-links', { preHandler: PERM.manage }, async (req, reply) => {
    const body = PreviewLinkBody.parse(req.body || {})
    const link = await createPreviewLink(req.tenantId, {
      publishId: body.publish_id, days: body.days, label: body.label, own: body.own, by: whoDid(req),
    })
    reply.code(201)
    return link
  })

  app.post('/tenant-site/preview-links/:previewLinkId/stop', { preHandler: PERM.manage }, async (req) => {
    const { previewLinkId } = PreviewLinkParams.parse(req.params)
    return stopPreviewLink(req.tenantId, previewLinkId, whoDid(req))
  })

  // ── POST /website/block-preview ─────────────────────────
  // A live-data block (services/blockPreview.js) as the builder has it now,
  // rendered by the site itself in a frame: answers the address to load,
  // on the restaurant's own site address in production (the block's
  // scripts call its public APIs; a third-party script stays away from the
  // admin), the same address through the dev server elsewhere. venue_id is
  // the page's location (refuseOtherTenantsVenues checks it and any venue
  // in the block's data).
  const BlockPreviewBody = z.object({
    block: z.object({
      id:   z.string().max(80).optional(),
      type: z.enum(PREVIEW_BLOCK_TYPES),
      data: z.record(z.any()).default({}),
    }),
    venue_id: z.string().uuid().nullable().optional(),
    sample:   z.boolean().optional(),
  })

  app.post('/block-preview', { preHandler: PERM.view }, async (req) => {
    const body = BlockPreviewBody.parse(req.body || {})
    const block = { id: body.block.id || 'preview', type: body.block.type, data: body.block.data }
    if (JSON.stringify(block).length > PREVIEW_MAX_BLOCK) {
      throw httpError(422, 'This block holds too much to preview here. Publish to staging to see it.')
    }
    const [ts] = await withTenant(req.tenantId, tx => tx`
      SELECT subdomain_slug FROM tenant_site WHERE tenant_id = ${req.tenantId}
    `)
    if (!ts?.subdomain_slug) throw httpError(422, 'Set the website\'s address in Domain to preview this block.')
    const token = await blockPreviewToken({
      tenantId: req.tenantId, slug: ts.subdomain_slug,
      venueId: body.venue_id || null, block, sample: !!body.sample,
    })
    const path = '/_preview/block?t=' + token
    const origin = env.NODE_ENV === 'production'
      ? `${env.PUBLIC_SITE_SCHEME}://${ts.subdomain_slug}.${env.PUBLIC_ROOT_DOMAIN}`
      : ''
    return { url: origin + path }
  })

  // ── GET /website/names?venue_id= ─────────────────────────
  // The names the office boxes show in their "Using" lines and the
  // builder's canvas draws (shared/businessNames.js, read live): the
  // Account, Brand, website and Legal business names with where each comes
  // from, the fill values, and the details the legal pages and footer use.
  // With venue_id, the website name is that location's own while it uses
  // its own look (refuseOtherTenantsVenues checks the venue).
  app.get('/names', { preHandler: PERM.view }, async (req) => {
    const { venue_id } = z.object({ venue_id: z.string().uuid().optional() }).parse(req.query || {})
    const n = await withTenant(req.tenantId, tx => loadBusinessNames(tx, req.tenantId, { venueId: venue_id || null }))
    if (!n) throw httpError(404, 'Group not found')
    return { account: n.account, ...publicNames(n) }
  })

  // ── Back-compat: brand-defaults endpoints alias tenant-site ─
  // (Old admin-portal builds use these. Both POST and PATCH do the same
  // upsert via ensureTenantSite — admin code may call POST when it thinks
  // the row doesn't exist yet, even though our GET always creates one.)
  app.get('/brand-defaults', { preHandler: PERM.view }, async (req) => {
    return withTenant(req.tenantId, async tx => ensureTenantSite(tx, req.tenantId))
  })

  async function brandDefaultsUpsert(req) {
    const body = TenantSiteBody.parse(req.body)
    // The domain changes only through PATCH /tenant-site (cleaning,
    // uniqueness, verification), and the home page's blocks only through it
    // too (the lock check, step E3): Brand & theme sends only the look.
    delete body.custom_domain
    delete body.home_blocks
    refuseFooterNameTypos(body.footer_config)
    const fields = Object.keys(body)
    if (!fields.length) throw httpError(400, 'No fields to update')
    return withTenant(req.tenantId, async tx => {
      await ensureTenantSite(tx, req.tenantId)
      const [row] = await tx`
        UPDATE tenant_site
           SET ${tx(body, ...fields)}, updated_at = now()
         WHERE tenant_id = ${req.tenantId}
        RETURNING *
      `
      return row
    })
  }

  app.patch('/brand-defaults', { preHandler: PERM.manage},
    async (req) => brandDefaultsUpsert(req))
  app.post('/brand-defaults',  { preHandler: PERM.manage},
    async (req) => brandDefaultsUpsert(req))

  // ════════════════════════════════════════════════════════════
  //   PER-VENUE LOCATION PAGE
  // ════════════════════════════════════════════════════════════

  // ── GET /website/configs ────────────────────────────────
  // Every venue's location-page config — used by the admin to show a
  // venue switcher with "configured / not configured" badges.
  app.get('/configs', { preHandler: PERM.view }, async (req) => {
    return withTenant(req.tenantId, tx => tx`
      SELECT v.id AS venue_id, v.name AS venue_name, v.slug AS venue_slug,
             wc.id AS config_id,
             wc.hero_image_url, wc.address_line1, wc.city,
             wc.show_booking_widget, wc.use_brand_override, wc.updated_at
        FROM venues v
        LEFT JOIN website_config wc ON wc.venue_id = v.id
       WHERE v.tenant_id = ${req.tenantId}
         AND v.is_active = true
       ORDER BY v.name
    `)
  })

  // ── GET /website/config?venue_id=X ──────────────────────
  app.get('/config', { preHandler: PERM.view }, async (req) => {
    const venueId = req.query.venue_id
    if (!venueId) throw httpError(400, 'venue_id is required')
    return withTenant(req.tenantId, async tx => {
      const cfg = await ensureVenueConfig(tx, req.tenantId, venueId)
      return cfg ?? {}
    })
  })

  // ── POST /website/config (create venue config row) ──────
  app.post('/config', { preHandler: PERM.manage}, async (req, reply) => {
    const venue_id = req.body?.venue_id || req.query.venue_id
    if (!venue_id) throw httpError(422, 'venue_id is required')

    const [cfg] = await withTenant(req.tenantId, async tx => {
      const [venue] = await tx`
        SELECT id FROM venues
         WHERE id = ${venue_id} AND tenant_id = ${req.tenantId} AND is_active = true
      `
      if (!venue) throw httpError(404, 'Venue not found')

      return tx`
        INSERT INTO website_config (tenant_id, venue_id)
        VALUES (${req.tenantId}, ${venue_id})
        ON CONFLICT (venue_id) DO UPDATE
          SET updated_at = now()
        RETURNING *
      `
    })
    return reply.code(201).send(cfg)
  })

  // ── PATCH /website/config?venue_id=X ────────────────────
  app.patch('/config', { preHandler: PERM.manage}, async (req) => {
    const venueId = req.query.venue_id || req.body?.venue_id
    if (!venueId) throw httpError(400, 'venue_id is required')

    // Strip venue_id from the body so it isn't passed to the dynamic UPDATE.
    const { venue_id: _vid, ...rest } = req.body ?? {}
    const body = VenueConfigBody.parse(rest)

    const fields = Object.keys(body)
    if (!fields.length) throw httpError(400, 'No fields to update')

    const [cfg] = await withTenant(req.tenantId, async tx => {
      const existing = await ensureVenueConfig(tx, req.tenantId, venueId)
      if (!existing) throw httpError(404, 'Venue config not found — POST to create it first')
      if ('page_blocks' in body) refuseLockedChanges(req, existing.page_blocks, body.page_blocks)
      refuseFooterNameTypos(body.page_blocks)

      return tx`
        UPDATE website_config
           SET ${tx(body, ...fields)}, updated_at = now()
         WHERE id = ${existing.id}
           AND tenant_id = ${req.tenantId}
        RETURNING *
      `
    })
    if (!cfg) throw httpError(404, 'Venue config not found')
    return cfg
  })

  // ── Gallery ─────────────────────────────────────────────

  app.get('/gallery', { preHandler: PERM.view }, async (req) => withTenant(req.tenantId, async tx => {
    const cfg = await ensureVenueConfig(tx, req.tenantId, req.query.venue_id)
    if (!cfg) return []
    return tx`
      SELECT * FROM website_gallery_images
       WHERE website_config_id = ${cfg.id}
       ORDER BY sort_order, created_at
    `
  }))

  app.post('/gallery', { preHandler: PERM.manage}, async (req, reply) => {
    const body = GalleryBody.parse(req.body)
    const [row] = await withTenant(req.tenantId, async tx => {
      const cfg = await ensureVenueConfig(tx, req.tenantId, req.query.venue_id)
      if (!cfg) throw httpError(404, 'Venue config not found')
      return tx`
        INSERT INTO website_gallery_images
          (tenant_id, website_config_id, image_url, caption, sort_order)
        VALUES
          (${req.tenantId}, ${cfg.id}, ${body.image_url},
           ${body.caption ?? null}, ${body.sort_order})
        RETURNING *
      `
    })
    return reply.code(201).send(row)
  })

  app.patch('/gallery/:id', { preHandler: PERM.manage}, async (req) => {
    const body = GalleryBody.partial().parse(req.body)
    const fields = Object.keys(body)
    if (!fields.length) throw httpError(400, 'No fields to update')
    const [row] = await withTenant(req.tenantId, tx => tx`
      UPDATE website_gallery_images
         SET ${tx(body, ...fields)}
       WHERE id = ${req.params.id}
         AND tenant_id = ${req.tenantId}
      RETURNING *
    `)
    if (!row) throw httpError(404, 'Gallery image not found')
    return row
  })

  app.delete('/gallery/:id', { preHandler: PERM.manage}, async (req) => {
    const [row] = await withTenant(req.tenantId, tx => tx`
      DELETE FROM website_gallery_images
       WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
      RETURNING id
    `)
    if (!row) throw httpError(404, 'Gallery image not found')
    return { ok: true }
  })

  app.patch('/gallery/reorder', { preHandler: PERM.manage}, async (req) => {
    const { ids } = z.object({ ids: z.array(z.string().uuid()).min(1) }).parse(req.body)
    await withTenant(req.tenantId, async tx => {
      for (let i = 0; i < ids.length; i++) {
        await tx`
          UPDATE website_gallery_images SET sort_order = ${i}
           WHERE id = ${ids[i]} AND tenant_id = ${req.tenantId}
        `
      }
    })
    return { ok: true }
  })

  // ── Custom pages ────────────────────────────────────────
  // Pages can be tenant-level (venue_id IS NULL) or venue-level
  // (venue_id = X). Pass `venue_id=tenant` for tenant-level, otherwise
  // a UUID for a specific venue. A page can sit inside another page of its
  // scope (parent_id, migration 378); its path (menus/lunch) is the table
  // trigger's, and comes back with the row. The tree's rules are
  // shared/pageTree.js's; a write that changes the tree locks the scope
  // first (lockPageScope(), above).

  function pageVenueFilter(req) {
    const v = req.query.venue_id
    if (!v || v === 'tenant') return null
    return v
  }

  app.get('/pages', { preHandler: PERM.view }, async (req) => withTenant(req.tenantId, async tx => {
    const venueId = pageVenueFilter(req)
    if (venueId) {
      return tx`
        SELECT * FROM website_pages
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}
         ORDER BY sort_order, title
      `
    }
    return tx`
      SELECT * FROM website_pages
       WHERE tenant_id = ${req.tenantId} AND venue_id IS NULL
       ORDER BY sort_order, title
    `
  }))

  // A new page goes last among its siblings (the pages inside its parent,
  // or the top level; a modal among the modals).
  app.post('/pages', { preHandler: PERM.manage}, async (req, reply) => {
    const body = PageBody.parse(req.body)
    const venueId = pageVenueFilter(req)
    refuseLockedChanges(req, [], body.blocks)
    refuseFooterNameTypos(body.blocks)
    const kind = body.kind || 'page'
    const parentId = body.parent_id ?? null
    const row = await treeWrite(() => withTenant(req.tenantId, async tx => {
      const pages = await lockPageScope(tx, req.tenantId, venueId)
      refuseNesting({ kind, slug: body.slug }, parentId, pages)
      await refuseSlugTaken(tx, req.tenantId, pages, body.slug)
      const [made] = await tx`
        INSERT INTO website_pages
          (tenant_id, venue_id, parent_id, slug, title, content, blocks, kind, is_published, sort_order,
           meta_title, meta_description, og_image_url, noindex)
        VALUES
          (${req.tenantId}, ${venueId}, ${parentId}, ${body.slug}, ${body.title},
           ${body.content ?? null},
           ${body.blocks ? tx.json(body.blocks) : null},
           ${kind},
           ${body.is_published}, ${lastAmong(pages, { kind, parent_id: parentId })},
           ${body.meta_title ?? null}, ${body.meta_description ?? null}, ${body.og_image_url ?? null}, ${!!body.noindex})
        RETURNING *
      `
      return made
    }))
    return reply.code(201).send(row)
  })

  // ── PATCH /website/pages/reorder?venue_id=tenant|<uuid> ──
  // One list of siblings in a new order: { kind, parent_id, ids }, the ids
  // of every page directly inside parent_id (null: the top level, built-in
  // pages included), or of every modal. A whole-list save (rule 13): ids
  // must be exactly that list's, else 409 with the list as it is now (ids),
  // so the admin reads it again. Only the places that change are written.
  // Registered before /pages/:id (a static path wins either way).
  const ReorderBody = z.object({
    kind:      z.enum(['page', 'modal']),
    parent_id: z.string().uuid().transform(id => id.toLowerCase()).nullable().optional(),
    ids:       z.array(z.string().uuid().transform(id => id.toLowerCase())).min(1).max(1000),
  })
  app.patch('/pages/reorder', { preHandler: PERM.manage }, async (req) => {
    const body = ReorderBody.parse(req.body)
    const venueId = pageVenueFilter(req)
    const ids = body.ids
    return treeWrite(() => withTenant(req.tenantId, async tx => {
      const pages = await lockPageScope(tx, req.tenantId, venueId)
      const group = siblingGroup(pages, { kind: body.kind, parent_id: body.kind === 'modal' ? null : (body.parent_id ?? null) })
      const now = group.map(p => p.id)
      const same = ids.length === now.length && new Set(ids).size === ids.length && ids.every(id => now.includes(id))
      if (!same) throw httpError(409, 'The list changed: here it is as it is now', { code: 'list_changed', ids: now })
      const place = new Map(group.map(p => [p.id, p.sort_order ?? 0]))
      const moves = ids.map((id, i) => [id, i]).filter(([id, i]) => place.get(id) !== i)
      if (moves.length) {
        await tx`
          UPDATE website_pages AS w SET sort_order = x.place::int
            FROM (VALUES ${tx(moves)}) AS x(id, place)
           WHERE w.id = x.id::uuid AND w.tenant_id = ${req.tenantId}
        `
      }
      return { ok: true, changed: moves.length }
    }))
  })

  app.patch('/pages/:id', { preHandler: PERM.manage}, async (req) => {
    const parsed = PageBody.partial().parse(req.body)
    // Only persist keys the client sent — Zod defaults must not overwrite
    // kind / is_published when PageBuilder saves { blocks } alone.
    const fields = Object.keys(req.body || {}).filter(k => k in parsed)
    if (!fields.length) throw httpError(400, 'No fields to update')
    const body = {}
    for (const k of fields) body[k] = parsed[k]
    const drop = k => { if (k in body) { delete body[k]; fields.splice(fields.indexOf(k), 1) } }
    return treeWrite(() => withTenant(req.tenantId, async tx => {
      const [cur] = await tx`SELECT * FROM website_pages WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      if (!cur) throw httpError(404, 'Page not found')
      if ('blocks' in body) refuseLockedChanges(req, cur.blocks, body.blocks)
      refuseFooterNameTypos(body.blocks)
      // A built-in page (migrations 126, 214, 331) always lives at its own
      // address as a published standalone page at the top level: only its
      // title and blocks change (shared/sitePages.js).
      if (cur.system_key) {
        const sys = SYSTEM_PAGES[cur.system_key]
        const What = sys.what.charAt(0).toUpperCase() + sys.what.slice(1)
        if ('kind' in body && body.kind !== 'page') throw httpError(422, What + ' can\'t be a modal')
        if ('is_published' in body && !body.is_published) {
          throw httpError(422, UNPUBLISH_WORDS[cur.system_key] || What + ' is always published.')
        }
        if (body.parent_id) refuseNesting(cur, body.parent_id, [])
        for (const k of ['slug', 'kind', 'is_published', 'parent_id']) drop(k)
        if (!fields.length) return cur
      }
      // A move, a rename or a kind change: the scope locked, then the
      // tree's rules and the slug against the pages as they are now. A page
      // that changes group (another parent, or a page becoming a modal)
      // goes last among its new siblings.
      if (['parent_id', 'kind', 'slug'].some(k => k in body)) {
        const pages = await lockPageScope(tx, req.tenantId, cur.venue_id)
        const now = pages.find(p => p.id === cur.id)
        if (!now) throw httpError(404, 'Page not found')
        const next = { ...now, kind: body.kind ?? now.kind, slug: body.slug ?? now.slug }
        const parentId = 'parent_id' in body ? (body.parent_id ?? null) : (now.parent_id ?? null)
        refuseNesting(next, parentId, pages)
        if ('slug' in body && body.slug !== now.slug) await refuseSlugTaken(tx, req.tenantId, pages, body.slug, now.id)
        if (parentId !== (now.parent_id ?? null) || next.kind !== now.kind) {
          body.sort_order = lastAmong(pages.filter(p => p.id !== now.id), { kind: next.kind, parent_id: parentId })
          fields.push('sort_order')
        }
      }
      if ('blocks' in body) body.blocks = body.blocks == null ? null : tx.json(body.blocks)
      const [row] = await tx`
        UPDATE website_pages
           SET ${tx(body, ...fields)}, updated_at = now()
         WHERE id = ${cur.id} AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      if (!row) throw httpError(404, 'Page not found')
      return row
    }))
  })

  // A page with pages inside it stays until they are moved out or deleted
  // (the table would send them to the top level: never through here).
  app.delete('/pages/:id', { preHandler: PERM.manage}, async (req) => {
    await treeWrite(() => withTenant(req.tenantId, async tx => {
      const [cur] = await tx`SELECT id, venue_id, system_key, blocks FROM website_pages WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      if (!cur) throw httpError(404, 'Page not found')
      if (cur.system_key) throw httpError(422, SYSTEM_PAGES[cur.system_key].what.replace(/^t/, 'T') + ' can\'t be deleted')
      refuseLockedChanges(req, cur.blocks, [])
      const pages = await lockPageScope(tx, req.tenantId, cur.venue_id)
      if (pages.some(p => p.parent_id === cur.id)) {
        throw httpError(409, 'It has pages inside it: move them out or delete them first', { code: 'has_pages_inside' })
      }
      const [gone] = await tx`
        DELETE FROM website_pages
         WHERE id = ${cur.id} AND tenant_id = ${req.tenantId}
        RETURNING id
      `
      if (!gone) throw httpError(404, 'Page not found')
    }))
    return { ok: true }
  })

  // ── POST /website/legal-pages ───────────────────────────
  // Makes Terms / Privacy / Cookies as group pages from the template
  // (defaultLegalContent()), which holds {brand} and {legal_name}.
  //   {}              makes the missing ones; existing pages are left alone
  //   { fresh: true } "Make fresh copies": the three existing pages get the
  //                   template again and lose their blocks (a page with
  //                   blocks never shows its HTML). A locked block refuses
  //                   it in words. Live on the next Publish.
  app.post('/legal-pages', { preHandler: PERM.manage }, async (req) => {
    const { fresh } = z.object({ fresh: z.boolean().optional() }).parse(req.body || {})
    const KINDS = [
      { slug: 'terms',    title: 'Terms & Conditions' },
      { slug: 'privacy',  title: 'Privacy Policy' },
      { slug: 'cookies',  title: 'Cookies Policy' },
    ]

    const created = await withTenant(req.tenantId, async tx => {
      const names = await loadBusinessNames(tx, req.tenantId)
      const d = names?.details || {}
      const ctx = { email: d.privacy_email, companyNumber: d.company_number, registeredOffice: d.registered_office }
      const existing = await tx`
        SELECT id, slug, blocks FROM website_pages
         WHERE tenant_id = ${req.tenantId}
           AND venue_id IS NULL
           AND slug = ANY(${LEGAL_SLUGS})
      `
      const bySlug = new Map(existing.map(p => [p.slug, p]))
      // Every lock first: nothing changes when one page refuses.
      if (fresh) refuseLockedChanges(req, existing.flatMap(p => p.blocks || []), [])

      const out = []
      for (const k of KINDS) {
        const page = bySlug.get(k.slug)
        if (page && !fresh) {
          out.push({ slug: page.slug, status: 'exists' })
          continue
        }
        if (page) {
          await tx`
            UPDATE website_pages
               SET content = ${defaultLegalContent(k.slug, ctx)}, blocks = NULL, is_legal = true, updated_at = now()
             WHERE id = ${page.id} AND tenant_id = ${req.tenantId}
          `
          out.push({ slug: page.slug, status: 'refreshed' })
          continue
        }
        const [row] = await tx`
          INSERT INTO website_pages
            (tenant_id, venue_id, slug, title, content, is_published, is_legal, sort_order)
          VALUES
            (${req.tenantId}, NULL, ${k.slug}, ${k.title},
             ${defaultLegalContent(k.slug, ctx)},
             true, true, 100)
          RETURNING id, slug
        `
        out.push({ slug: row.slug, status: 'created' })
      }
      return out
    })

    return { pages: created }
  })

  // ── Menus (PDF documents) ───────────────────────────────

  app.get('/menus', { preHandler: PERM.view }, async (req) => withTenant(req.tenantId, async tx => {
    const cfg = await ensureVenueConfig(tx, req.tenantId, req.query.venue_id)
    if (!cfg) return []
    return tx`
      SELECT * FROM website_menu_documents
       WHERE website_config_id = ${cfg.id}
       ORDER BY sort_order, created_at
    `
  }))

  app.post('/menus', { preHandler: PERM.manage}, async (req, reply) => {
    const body = MenuBody.parse(req.body)
    const [row] = await withTenant(req.tenantId, async tx => {
      const cfg = await ensureVenueConfig(tx, req.tenantId, req.query.venue_id)
      if (!cfg) throw httpError(404, 'Venue config not found')
      return tx`
        INSERT INTO website_menu_documents
          (tenant_id, website_config_id, label, file_url, sort_order)
        VALUES
          (${req.tenantId}, ${cfg.id}, ${body.label}, ${body.file_url}, ${body.sort_order})
        RETURNING *
      `
    })
    return reply.code(201).send(row)
  })

  app.delete('/menus/:id', { preHandler: PERM.manage}, async (req) => {
    const [row] = await withTenant(req.tenantId, tx => tx`
      DELETE FROM website_menu_documents
       WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
      RETURNING id
    `)
    if (!row) throw httpError(404, 'Menu document not found')
    return { ok: true }
  })

  // ── Opening hours (bulk upsert) ─────────────────────────

  app.get('/opening-hours', { preHandler: PERM.view }, async (req) => withTenant(req.tenantId, async tx => {
    const venueId = req.query.venue_id
    if (!venueId) return []
    const cfg = await ensureVenueConfig(tx, req.tenantId, venueId)
    return loadOpeningHours(tx, venueId, cfg)
  }))

  app.post('/opening-hours', { preHandler: PERM.manage}, async (req) => {
    const rows = z.array(OpeningHourRow).parse(req.body)
    await withTenant(req.tenantId, async tx => {
      const cfg = await ensureVenueConfig(tx, req.tenantId, req.query.venue_id)
      if (!cfg) throw httpError(404, 'Venue config not found')
      await tx`DELETE FROM website_opening_hours WHERE website_config_id = ${cfg.id}`
      if (rows.length) {
        await tx`
          INSERT INTO website_opening_hours ${tx(rows.map(r => ({
            tenant_id:          req.tenantId,
            website_config_id:  cfg.id,
            day_of_week:        r.day_of_week,
            opens_at:           r.is_closed ? null : (r.opens_at  ?? null),
            closes_at:          r.is_closed ? null : (r.closes_at ?? null),
            is_closed:          r.is_closed,
            label:              r.label      ?? null,
            sort_order:         r.sort_order,
          })))}
        `
      }
    })
    return { ok: true }
  })

  // ── Allergen info ───────────────────────────────────────

  app.get('/allergens', { preHandler: PERM.view }, async (req) => withTenant(req.tenantId, async tx => {
    const cfg = await ensureVenueConfig(tx, req.tenantId, req.query.venue_id)
    if (!cfg) return {}
    const [row] = await tx`
      SELECT * FROM website_allergen_info WHERE website_config_id = ${cfg.id}
    `
    return row ?? {}
  }))

  app.post('/allergens', { preHandler: PERM.manage}, async (req) => {
    const body = AllergenBody.parse(req.body)
    const [row] = await withTenant(req.tenantId, async tx => {
      const cfg = await ensureVenueConfig(tx, req.tenantId, req.query.venue_id)
      if (!cfg) throw httpError(404, 'Venue config not found')
      return tx`
        INSERT INTO website_allergen_info
          (tenant_id, website_config_id, info_type, document_url, structured_data)
        VALUES
          (${req.tenantId}, ${cfg.id}, ${body.info_type},
           ${body.document_url ?? null},
           ${tx.json(body.structured_data ?? [])})
        ON CONFLICT (website_config_id) DO UPDATE
           SET info_type       = EXCLUDED.info_type,
               document_url    = EXCLUDED.document_url,
               structured_data = EXCLUDED.structured_data,
               updated_at      = now()
        RETURNING *
      `
    })
    return row
  })

  // ── File upload ─────────────────────────────────────────
  app.post('/upload', { preHandler: PERM.upload}, async (req, reply) => {
    if (!req.isMultipart()) throw httpError(400, 'Expected multipart/form-data')

    const parts = req.parts()
    let kind = 'images'
    let scope = 'shared'
    let fileData = null

    for await (const part of parts) {
      if (part.type === 'field' && part.fieldname === 'kind')  kind  = String(part.value || 'images')
      else if (part.type === 'field' && part.fieldname === 'scope') scope = String(part.value || 'shared').slice(0, 100)
      else if (part.type === 'file'  && part.fieldname === 'file') {
        const cfg = KIND_CONFIG[kind] ?? KIND_CONFIG.images
        // Pictures may also be .ico files (favicons).
        const icon = cfg === KIND_CONFIG.images && mayBeIcon(part.mimetype, part.filename)
        if (!icon && !cfg.mimes.has(part.mimetype)) {
          throw httpError(422, cfg === KIND_CONFIG.images
            ? `Unsupported file type: ${part.mimetype || 'unknown'}. Use JPG, PNG, WebP, SVG, GIF or ICO.`
            : `Unsupported file type: ${part.mimetype || 'unknown'}. Use a PDF.`)
        }
        const chunks = []
        let total = 0
        for await (const chunk of part.file) {
          total += chunk.length
          if (total > cfg.maxBytes) {
            throw httpError(413, `File exceeds ${Math.round(cfg.maxBytes / 1024 / 1024)}MB limit`)
          }
          chunks.push(chunk)
        }
        const buffer = Buffer.concat(chunks)
        if (icon && !isIcon(buffer)) throw httpError(422, "That file isn't an .ico picture.")
        fileData = {
          buffer,
          mimetype: icon ? ICON_MIME : part.mimetype,
          filename: part.filename,
        }
      }
    }

    if (!fileData) throw httpError(400, 'No file provided')
    if (!KIND_CONFIG[kind]) throw httpError(422, 'Invalid kind')

    const ext     = extFromMime(fileData.mimetype)
    const storage = getStorage()
    const result  = await storage.put(req.tenantId, kind, ext, fileData.mimetype, fileData.buffer)

    let mediaItemId = null
    if (kind === 'images') {
      const hash = crypto.createHash('sha256').update(fileData.buffer).digest('hex')
      try {
        const [row] = await withTenant(req.tenantId, tx => tx`
          INSERT INTO media_items
            (tenant_id, scope, filename, url, storage_key, mimetype, bytes, hash)
          VALUES
            (${req.tenantId}, ${scope}, ${fileData.filename || `image.${ext}`},
             ${result.url}, ${result.key}, ${fileData.mimetype}, ${fileData.buffer.length}, ${hash})
          RETURNING id
        `)
        mediaItemId = row?.id ?? null
      } catch (e) {
        req.log.warn({ err: e?.message }, 'media_items mirror failed')
      }
    }

    return reply.code(201).send({
      url:           result.url,
      kind,
      bytes:         result.bytes,
      mimetype:      fileData.mimetype,
      driver:        env.STORAGE_DRIVER,
      media_item_id: mediaItemId,
    })
  })
}