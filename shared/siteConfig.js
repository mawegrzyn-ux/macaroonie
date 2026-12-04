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
export const BRAND_OVERRIDE_FIELDS = [
  'site_name', 'tagline', 'logo_url', 'favicon_url',
  'primary_colour', 'secondary_colour', 'font_family', 'template_key',
  'theme', 'og_image_url',
]

// Merge a per-venue website_config OVER a tenant_site so renderers can read
// a single flat config object regardless of which view they're producing.
export function mergeLocationConfig(tenantSite, venueConfig) {
  if (!venueConfig) return tenantSite
  const merged = { ...tenantSite }

  // Brand & theme is all-or-nothing per venue — either this location uses
  // the tenant default untouched, or its own complete override. No
  // per-field blending: that's what used to let a stale venue-level value
  // silently bleed into the live site (see the removed brandTheme.js).
  if (venueConfig.use_brand_override) {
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
