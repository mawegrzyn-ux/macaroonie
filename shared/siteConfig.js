// shared/siteConfig.js
//
// The config a website page is drawn with: the tenant's site (tenant_site)
// with a location's website_config laid over it. The one rule for the live
// site (api/src/services/siteDataSvc.js builds every bundle with it) and the
// page builder (PageBuilder.jsx previews each page with it), so a block's
// builder preview reads the address, phone and links the site reads.

// A venue with website_config.use_brand_override = true replaces the
// tenant's Brand & theme with its own values for these fields — wholesale,
// not blended (see BrandSection.jsx "Add site override", which seeds these
// from the tenant default at the moment the override is created).
// A location's own Site name is not one of them: names are read live by the
// one names rule (shared/businessNames.js businessNames(), decision 3 in
// docs/BUSINESS_NAMES.md), never from the merged or published config.
export const BRAND_OVERRIDE_FIELDS = [
  'tagline', 'logo_url', 'favicon_url',
  'primary_colour', 'secondary_colour', 'font_family', 'template_key',
  'theme', 'og_image_url',
]

/** Whether a location uses its own look (website_config.use_brand_override):
 *  only then do its Brand & theme fields and its own Site name apply.
 *  The one test of it: mergeLocationConfig() here and the website name in
 *  shared/businessNames.js. */
export const ownLook = venueConfig => !!venueConfig?.use_brand_override

// Merge a per-venue website_config OVER a tenant_site so renderers can read
// a single flat config object regardless of which view they're producing.
export function mergeLocationConfig(tenantSite, venueConfig) {
  if (!venueConfig) return tenantSite
  const merged = { ...tenantSite }

  // Brand & theme is all-or-nothing per venue — either this location uses
  // the tenant default untouched, or its own complete override. No
  // per-field blending: that's what used to let a stale venue-level value
  // silently bleed into the live site (see the removed brandTheme.js).
  if (ownLook(venueConfig)) {
    for (const key of BRAND_OVERRIDE_FIELDS) {
      if (venueConfig[key] != null) merged[key] = venueConfig[key]
    }
  }

  merged.social_links = {
    ...(tenantSite.social_links || {}),
    ...(venueConfig.social_links || {}),
  }

  // Per-location fields — these have no tenant-level fallback because they
  // are fundamentally per-location (address, hero photo of THIS venue, etc.)
  const PER_LOCATION = [
    'hero_image_url', 'hero_heading', 'hero_subheading', 'hero_cta_text', 'hero_cta_link',
    'about_heading', 'about_text', 'about_html', 'about_image_url',
    'address_line1', 'address_line2', 'city', 'postcode', 'country',
    'latitude', 'longitude', 'google_maps_embed_url',
    'phone', 'email',
    'online_ordering_links', 'delivery_links',
    'widget_venue_id', 'widget_theme',
    'show_booking_widget', 'show_menu', 'show_allergens', 'show_gallery',
    'gallery_style', 'gallery_size',
    'show_find_us', 'show_contact', 'show_ordering', 'show_delivery',
    'show_header', 'show_footer',
    'opening_hours_source',
    'page_blocks',
  ]
  for (const key of PER_LOCATION) {
    if (venueConfig[key] !== undefined && venueConfig[key] !== null) {
      merged[key] = venueConfig[key]
    }
  }

  return merged
}

// The site's language (tenant_site.language, migration 335): one per site,
// for <html lang> and og:locale on every page (api/src/views/site/shared/
// head.eta), picked in Website, SEO. Pages in more than one language are
// a later step (N4 in docs/WEBSITE_BUILDER.md).
export const SITE_LANGUAGES = [
  { code: 'en-GB', name: 'English (UK)' },
  { code: 'en-IE', name: 'English (Ireland)' },
  { code: 'en-US', name: 'English (US)' },
  { code: 'es-ES', name: 'Español' },
  { code: 'ca-ES', name: 'Català' },
  { code: 'fr-FR', name: 'Français' },
  { code: 'de-DE', name: 'Deutsch' },
  { code: 'it-IT', name: 'Italiano' },
  { code: 'pt-PT', name: 'Português' },
  { code: 'nl-NL', name: 'Nederlands' },
  { code: 'pl-PL', name: 'Polski' },
]
export const DEFAULT_SITE_LANGUAGE = 'en-GB'
export const SITE_LANGUAGE_CODES = SITE_LANGUAGES.map(l => l.code)

/** The site's language as a page writes it: lang for <html lang> ('it-IT'),
 *  locale for og:locale ('it_IT'). Empty or not on the list: English (UK). */
export function siteLanguage(code) {
  const lang = SITE_LANGUAGE_CODES.includes(code) ? code : DEFAULT_SITE_LANGUAGE
  return { lang, locale: lang.replace('-', '_') }
}

// The emergency banner (Website > Emergency banner, Pepper's
// set_website_banner): the strip at the top of every page of the site.
// Its columns on tenant_site, the one list of them (website S3 part 1):
// the banner is read from the live tenant_site row on staging and on the
// live site alike, so it shows as soon as it is saved. It is not content: it
// is on no publish list (api/src/services/publishSvc.js), never published,
// compared or brought back from History (Copy to staging, Put live now), and
// migration 339 took it out of every saved published copy. Locations have no
// banner of their own.
export const SITE_BANNER_FIELDS = [
  'banner_enabled', 'banner_text', 'banner_link_url', 'banner_link_text', 'banner_severity',
]
export const BANNER_SEVERITIES = ['info', 'warn', 'alert']

/** The banner a page shows, from a tenant_site row: null while it is off or
 *  has no words, else { text, severity (an unknown one is 'info'), link_url,
 *  link_text }. The link is as saved: a page draws it through siteLink()
 *  (shared/links.js; head.eta). */
export function siteBanner(tenantSite) {
  const ts = tenantSite || {}
  const text = String(ts.banner_text ?? '').trim()
  if (!ts.banner_enabled || !text) return null
  return {
    text,
    severity: BANNER_SEVERITIES.includes(ts.banner_severity) ? ts.banner_severity : 'info',
    link_url: String(ts.banner_link_url ?? '').trim() || null,
    link_text: String(ts.banner_link_text ?? '').trim() || null,
  }
}
