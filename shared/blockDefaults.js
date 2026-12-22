// shared/blockDefaults.js (website, public)
//
// What a new website block holds: each block type's starting data, the one
// list for the page builder (blockRegistry.js newBlock(), which adds the
// label, icon and editor) and the API (Pepper's page assist,
// shared/pageAssist.js), so a block Pepper adds starts as one added by hand
// (rule 12). Moved here from blockRegistry.js on 22 Dec 2026.
//
//   BLOCK_DEFAULTS            type -> its starting data (frozen: copy it)
//   BLOCK_TYPES               every type, in the registry's order
//   HERO_DESIGN               a new hero's background (also the templates')
//   newBlockOf(type, newId)   { id, type, data }: a copy of the defaults with
//                             anchor_id '' and fresh ids for a container's
//                             columns or tabs; newId() gives an id (the
//                             builder's crypto.randomUUID, the API's
//                             node:crypto randomUUID). Throws on an unknown type.
//
// A template block doesn't take these (blockRegistry.js PAGE_TEMPLATES write
// their data as it is meant), so a default design is written into each
// template block too (website notes, step D1).

import { HEADING_DEFAULTS } from './headingBlock.js'
import { CTA_DEFAULTS } from './ctaBlock.js'
import { DEFAULT_GRADIENT } from './blockStyle.js'
import { SLOT_FIELD } from './blockAnchors.js'

function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v)
    for (const k of Object.keys(v)) deepFreeze(v[k])
  }
  return v
}

// A new hero's background: the theme's primary to accent gradient (the
// Design tab, shared/blockStyle.js), white words on it.
export const HERO_DESIGN = deepFreeze({ bg: { ...DEFAULT_GRADIENT } })

export const BLOCK_DEFAULTS = deepFreeze({
  header: {
    brand_subtitle: '',     // override tagline (the name is the website name, read live)
    show_logo: true,
    sticky:    true,
    links: [
      { label: 'Menu', url: '/menu' },
    ],
    cta: { show: true, text: 'Book a Table', url: '#reservations' },
    // Mobile-only visibility flags (≤ mobile_breakpoint px)
    mobile_show_logo:     true,
    mobile_show_brand:    true,
    mobile_show_subtitle: false,
    mobile_show_links:    false,
    mobile_show_cta:      true,
    mobile_breakpoint:    768,
  },
  footer: {
    bg_colour:        '',
    show_brand_block: true,
    show_legal_links: true,
    show_powered_by:  true,
    columns:          [],
    copyright_text:   '',
  },
  scrolling_text: {
    items:        ['Fresh every day', 'Made to order', 'Book a table', 'Order online'],
    design:       { scheme: 'brand' },  // the Design tab (shared/blockStyle.js)
    text_colour:  '',         // theme role name; '' = auto-contrast against bg
    font_family:  '',         // '' = the theme's accent font (Brand & theme)
    font_scale:   'lg',       // 'sm'|'base'|'lg'|'xl'|'2xl'|'3xl' — multiplier of theme base
    font_weight:  500,
    font_style:   'normal',
    speed:        'medium',
    show_separators: true,
  },
  story_with_stamp: {
    heading:      'Our story',
    body_html:    '<p>We cook the food we love to eat, fresh in our own kitchen, and we are glad you found us.</p>',
    stamp_show:   false,
    stamp_number: '',
    stamp_label:  'years',
    image_url:    null,
    image_side:   'right',     // left | right | none
    container:    'boxed',
  },
  dish_list: {
    heading:    'A Taste of the Menu',
    subheading: '',
    columns: [
      {
        title: 'The Classics',
        dishes: [
          { name: 'House special', thai: '', heat: '', price: '', desc: 'Ask us what the kitchen is cooking today.' },
        ],
      },
    ],
    container: 'boxed',
  },
  menu_inline: {
    heading:    'Our menu',
    menu_id:    null,
    // Optional filters — empty array = no filter (show all). When non-empty,
    // only listed sections/items render. Stored as id arrays so re-ordering
    // or renaming on the menu side doesn't break the block.
    section_ids: [],
    item_ids:    [],
    hide_prices: false,
    // Layout controls
    columns:     null,       // null = use menu.print_columns; 1-4 overrides
    direction:   'columns',  // 'columns' = CSS multi-col (snake), 'rows' = grid (left→right wrap)
    show_section_headers: true,
    // Subheader (menu tagline rendered in script font)
    show_subheader: true,
    subheader_text: '',      // blank = use menu.tagline
    show_allergen_notice: true,   // the allergen notice under the menu (migration 147)
    show_dish_photos:    true,    // false = no photo beside each dish
    show_section_images: true,    // false = no picture beside each category heading
    container:   'boxed',
  },
  order_options: {
    eyebrow_text:  'Takeaway & Delivery',
    heading:       'Eating in tonight?',
    accent_text:   'We have got you.',
    body_text:     'Order direct for the best price, or use a delivery partner if that is easier.',
    design:        { scheme: 'dark' },  // the Design tab (shared/blockStyle.js)
    cards: [
      {
        tag:         'Direct Collection',
        badge:       '15% OFF',
        title:       'Order with us',
        description: 'Best prices, no middleman, ready when you walk in.',
        cta_text:    'Order now',
        cta_url:     '/order',
      },
      {
        tag:         'Delivery',
        badge:       '',
        title:       'Deliveroo',
        description: 'To your door, usually within the hour.',
        cta_text:    'Open Deliveroo',
        cta_url:     'https://deliveroo.co.uk/',
      },
      {
        tag:         'Delivery',
        badge:       '',
        title:       'Just Eat',
        description: 'Same menu, different driver.',
        cta_text:    'Open Just Eat',
        cta_url:     'https://just-eat.co.uk/',
      },
    ],
    container: 'boxed',
  },
  reviews_band: {
    heading:  '',
    design:   { scheme: 'brand' },   // the Design tab (shared/blockStyle.js)
    source:   'static',          // static | db
    items: [
      { stars: 5, text: 'A short, warm review goes here.', attr: 'Customer name, location' },
    ],
    container: 'boxed',
  },
  hero: {
    // Background: the Design tab (picture, gradient, colour or scheme)
    design: HERO_DESIGN,
    // Pre-header
    eyebrow_text: '',           // small uppercase line above the logo
    show_dotted_divider: false, // dotted-line + dot ornament under the eyebrow
    // Centered logo (optional)
    logo_url: null,
    logo_size: 'medium',        // small | medium | large
    // Decorative flourishes flanking the logo (URLs or null)
    flourish_left_url:  null,
    flourish_right_url: null,
    // Heading — html allows inline <em>script accent</em> styling
    heading: 'Welcome',
    heading_html: '',           // when set, takes precedence over heading
    subheading: '',
    // Call-to-actions — array of { text, link, style }
    ctas: [
      { text: 'Book a table', link: '#reservations', style: 'primary' },
    ],
    // Layout
    height: 'medium',           // small | medium | large | full
    align: 'center',            // left | center
    container: 'boxed',         // boxed | wide | full
  },
  heading: { ...HEADING_DEFAULTS },
  text: {
    html: '<p>Add your content here…</p>',
    max_width: 'normal',        // narrow | normal | wide
    align: 'left',              // left | center
    container: 'boxed',
  },
  image: {
    url: null, alt: '', caption: '',
    max_width: 'normal',        // narrow | normal | wide | full
    align: 'center',            // left | center | right
    container: 'boxed',
  },
  cta_strip: { ...CTA_DEFAULTS, design: { scheme: 'brand' }, ctas: CTA_DEFAULTS.ctas.map(b => ({ ...b })) },
  gallery: {
    heading:     'Gallery',
    container:   'boxed',
    // Source mode + selection
    source:      'category',  // 'category' | 'items'
    category_id: null,        // null = all images for the tenant (when source='category')
    item_ids:    [],          // explicit list (when source='items')
    // Layout
    layout:      'grid',      // 'grid' | 'masonry' | 'horizontal'
    columns:     3,           // 2 | 3 | 4 (grid + masonry only)
    gap:         'normal',    // 'tight' | 'normal' | 'wide'
    aspect:      'square',    // 'square' | '4:3' | '16:9' | 'natural'
    max_items:   null,        // optional cap (null = no limit)
    // Display
    show_captions: false,
    lightbox:      true,
    // Words and a button over each picture (shared/galleryBlock.js)
    overlays:      {},        // { [media item id]: { text, link, icon, label } }
    overlay_style: 'shade',   // 'shade' | 'dark' | 'light' | 'brand'
    overlay_size:  'md',      // 'sm' | 'md' | 'lg'
  },
  opening_hours: { heading: 'Opening hours', container: 'boxed' },
  find_us: {
    heading: 'Find us', container: 'boxed',
    hide_address: false, hide_phone: false, hide_email: false,
    show_directions_button: false, directions_button_text: 'Get directions',
    directions_html: '',
  },
  contact: { heading: 'Get in touch', container: 'boxed' },
  reservations_widget: {
    heading:   'Reserve a table',
    container: 'boxed',
    // Anchor / HTML id — lets you link to this block from anywhere
    // with <a href="#your-anchor">. Defaults to `reservations` when blank.
    anchor_id: '',
    // Per-block widget chrome overrides — leave blank/null to inherit
    // tenant-level defaults from /website/reservations-widget. Colours are theme
    // role names ('primary'|'accent'|...|'border') — empty = inherit.
    venue_id:        null,
    header_show:     null,  // null = inherit; true/false = force
    header_text:     '',
    subheader_text:  '',
    button_bg:       '',
    button_fg:       '',
    button_radius_px: null,
    card_radius_px:   null,
    border_colour:   '',
    font_family:     '',
    font_size_px:    null,
    // Per-element typography (independent of body font)
    font_calendar_family:  '',
    font_calendar_size_px: null,
    font_slots_family:     '',
    font_slots_size_px:    null,
    // Calendar day colours (theme role names)
    cal_open_bg:        '',
    cal_open_fg:        '',
    cal_open_border:    '',
    cal_closed_bg:      '',
    cal_closed_fg:      '',
    cal_closed_border:  '',
    large_party_text:  '',
    debug_enabled:     null,
    // Confirmation page overrides
    confirmation_heading:  '',
    confirmation_body_html: '',
    confirmation_ctas:     [],
  },
  online_ordering: {
    heading:    '',
    hide_title: false,
    venue_id:   null,   // null = automatic (see blocks/online_ordering.eta)
    title_text: '', subtitle_text: '', hide_subtitle: false,
    basket_mode: 'side',       // 'side' | 'modal' (pop-up only)
    basket_sticky: true, basket_bg: '', basket_text: '', show_vat: true, show_promo_box: true,
    sticky_nav: true, sticky_offset: 0,
    show_search: false, search_style: 'bar', highlight_favourites: false, favourite_label: '', favourite_bg: '', favourite_text: '',
    item_notes: true,
  },
  promo_cta: {
    promo_id: null, heading: '', text: '', show_code: true, show_terms: true,
    button_text: '', button_link: '', style: 'banner', bg: 'primary', fg: '',
    container: 'boxed',
  },
  loyalty_cta: {
    heading: '', text: '', show_rewards: true, button_text: '', style: 'banner', bg: 'primary', fg: '',
    container: 'boxed',
  },
  loyalty_card: {
    heading: '', intro: '', show_how: true, show_stamps: true, show_rewards: true, show_wallet: true,
    show_history: true, show_settings: true, container: 'narrow', accent: 'primary', panel: 'surface',
    card_bg: '', card_text: '',
  },
  voucher_shop: { heading: '', intro: '', show_face: true, container: 'boxed', accent: 'primary', panel: 'surface' },
  voucher_balance: { heading: '', intro: '', show_account: true, container: 'narrow', accent: 'primary', panel: 'surface' },
  ai_chat: {
    mode: 'inline', heading: 'Chat with us', intro: 'Ask a question, book a table or change a booking.',
    button_text: '', accent: 'primary', container: 'boxed',
  },
  guestplan_widget: {
    heading:       '',
    container:     'boxed',
    access_key:    '',
    custom_css:    '',
  },
  menu_pdfs: { heading: 'Our menu', container: 'boxed' },
  allergens: { heading: 'Allergen information', container: 'boxed' },
  faq: {
    heading: 'Frequently asked',
    items:   [{ q: 'Do you take walk-ins?', a: 'Yes — subject to availability.' }],
    container: 'boxed',
  },
  divider: { style: 'line', size: 'medium', color: 'auto' },
  columns: {
    columns: [
      { id: null, blocks: [] },
      { id: null, blocks: [] },
    ],
    gap:        'normal',  // tight | normal | wide
    align:      'top',     // top | center | bottom
    stackOn:    'mobile',  // mobile | tablet | never
    container:  'boxed',
  },
  tabs: {
    tabs: [
      { id: null, label: 'Tab 1', anchor: '', blocks: [] },
      { id: null, label: 'Tab 2', anchor: '', blocks: [] },
    ],
    style:         'underline', // underline | pills | boxed
    align:         'center',    // left | center | stretch
    active_colour: '',          // theme role; '' = primary
    mobile:        'tabs',      // tabs | accordion
    container:     'boxed',
  },
})

export const BLOCK_TYPES = Object.freeze(Object.keys(BLOCK_DEFAULTS))

/** A new block of a type: see the header. */
export function newBlockOf(type, newId) {
  if (!Object.prototype.hasOwnProperty.call(BLOCK_DEFAULTS, type)) throw new Error('Unknown block type: ' + type)
  const data = structuredClone(BLOCK_DEFAULTS[type])
  if (!('anchor_id' in data)) data.anchor_id = ''
  const f = SLOT_FIELD[type]
  if (f && Array.isArray(data[f])) data[f] = data[f].map(c => ({ ...c, id: newId() }))
  return { id: newId(), type, data }
}
