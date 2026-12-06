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
