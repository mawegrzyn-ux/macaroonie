// src/components/website-builder/blockRegistry.js
//
// Single source of truth for all available block types in the website
// page builder. Each entry has:
//
//   key:           unique block-type identifier (matches Eta partial name)
//   label:         what's shown in the picker
//   description:   one-line tooltip in the picker
//   icon:          lucide-react component
//   category:      grouping in the block picker ('hero' | 'content' | 'data' | 'layout')
//   defaultData:   shape created when the user adds this block
//   editor:        React component rendered when the user expands the block
//                  to edit it. Receives { data, onChange, scope }.
//   pullsFromConfig: true if the block reads from website_config / related
//                  tables at render time rather than its own `data` payload.
//                  Such blocks have an editor that lets the user choose
//                  display options (label, layout, etc.) but not content.
//
// To add a new block type:
//   1. Add an entry to BLOCKS below
//   2. Add a matching Eta partial under views/site/templates/<key>.eta
//      that knows how to render the block with merged config + data
//   3. Add the partial dispatch line to block-renderer.eta

import {
  Image as ImageIcon, Type, Sparkles, MapPin, Phone,
  Calendar, Clock, BookOpen, AlignLeft, Minus, FileText, AlertTriangle,
  Layout, Columns, PanelTop, PanelBottom, Megaphone, Quote, ChefHat, BookText,
  ShoppingBag, BookOpen as MenuIcon, ExternalLink, BadgePercent, Heading, Folders, MessageCircle, Star, QrCode,
  Ticket, Search,
} from 'lucide-react'

import { HeroEditor }          from './editors/HeroEditor'
import { TextEditor }          from './editors/TextEditor'
import { ImageBlockEditor }    from './editors/ImageBlockEditor'
import { CtaStripEditor }      from './editors/CtaStripEditor'
import { DataBlockEditor }     from './editors/DataBlockEditor'
import { FindUsEditor }        from './editors/FindUsEditor'
import { DividerEditor }       from './editors/DividerEditor'
import { FaqEditor }           from './editors/FaqEditor'
import { ColumnsEditor }       from './editors/ColumnsEditor'
import { TabsEditor }          from './editors/TabsEditor'
import { SLOT_FIELD }          from './blockTree'
import { GuestplanWidgetEditor } from './editors/GuestplanWidgetEditor'
import { OnlineOrderingEditor } from './editors/OnlineOrderingEditor'
import { PromoCtaEditor } from './editors/PromoCtaEditor'
import { LoyaltyCtaEditor } from './editors/LoyaltyCtaEditor'
import { LoyaltyCardEditor } from './editors/LoyaltyCardEditor'
import { VoucherShopEditor, VoucherBalanceEditor } from './editors/VoucherShopEditor'
import { AiChatEditor } from './editors/AiChatEditor'
import { HeadingEditor } from './editors/HeadingEditor'
import { HEADING_DEFAULTS } from '@shared/headingBlock.js'
import {
  HeaderBlockEditor, FooterBlockEditor,
  StoryWithStampEditor, DishListEditor, ReviewsBandEditor,
  OrderOptionsEditor, MenuInlineEditor, ReservationsWidgetEditor,
  ScrollingTextEditor, GalleryEditor,
} from './editors/SiteBlockEditors'

// Sectional blocks (everything except divider + columns) get a shared
// `container` field controlling whether the block is boxed (within the
// site's max-width) or full-bleed. New blocks should set this in their
// defaultData; rendering reads `data.container` and switches the wrapper.
export const CONTAINER_OPTIONS = [
  { value: 'boxed', label: 'Boxed',     hint: 'Stays within the site\u2019s container width.' },
  { value: 'wide',  label: 'Wide',      hint: 'A bit wider than boxed.' },
  { value: 'full',  label: 'Full bleed', hint: 'Edge-to-edge of the viewport.' },
]
export const DEFAULT_CONTAINER = 'boxed'

// Blocks that should NOT show the container width control in the inspector
// (because they're either intrinsically full-bleed, or just visual filler).
// Columns IS included in the toggle — its `container` controls the outer
// row's max-width before the columns split.
export const NO_CONTAINER_BLOCKS = new Set(['divider', 'header', 'footer', 'scrolling_text', 'online_ordering'])

// Blocks whose own editor sets their width (Narrow, Boxed, Wide: the gift
// voucher shop, and from W3 the balance look-up) and whose partial knows no
// full bleed: the inspector leaves its Container width row out, so two rows
// never write data.container and Full bleed is never offered for nothing,
// but keeps the Boxed inset (gift vouchers W2 review fixes).
export const OWN_WIDTH_BLOCKS = new Set(['voucher_shop', 'voucher_balance'])

// Blocks that pin to the start (header) or end (footer) of the page when
// added — keeps the page-builder UX matching what the live site renders.
export const PIN_TO_TOP    = new Set(['header'])
export const PIN_TO_BOTTOM = new Set(['footer'])

export const BLOCKS = [
  // ── Site shell — header / footer ─────────────────────────
  {
    key:         'header',
    label:       'Header',
    description: 'Sticky site header — logo, nav links, booking CTA. Lives at the top of every page.',
    icon:        PanelTop,
    category:    'shell',
    defaultData: {
      brand_text: '',         // override site_name
      brand_subtitle: '',     // override tagline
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
    editor: HeaderBlockEditor,
  },
  {
    key:         'footer',
    label:       'Footer',
    description: 'Site footer — brand block, custom columns, legal links, copyright.',
    icon:        PanelBottom,
    category:    'shell',
    defaultData: {
      bg_colour:        '',
      show_brand_block: true,
      show_legal_links: true,
      show_powered_by:  true,
      columns:          [],
      copyright_text:   '',
    },
    editor: FooterBlockEditor,
  },

  // ── Themed content blocks ────────────────────────────────
  {
    key:         'scrolling_text',
    label:       'Scrolling text',
    description: 'Scrolling band of phrases — dish names, taglines. Loads its own font directly so what you pick is what visitors see. Colours and font sizes track the theme.',
    icon:        Megaphone,
    category:    'content',
    defaultData: {
      items:        ['Pad Thai', 'Massaman', 'Tom Yum', 'Pad Krapow', 'Green Curry', 'Som Tam', 'Spare Ribs', 'Khao Soi'],
      bg_style:     'primary',  // 'primary' | 'accent' | 'surface' (theme roles only)
      text_colour:  '',         // theme role name; '' = auto-contrast against bg
      font_family:  'Caveat',
      font_scale:   'lg',       // 'sm'|'base'|'lg'|'xl'|'2xl'|'3xl' — multiplier of theme base
      font_weight:  500,
      font_style:   'normal',
      speed:        'medium',
      show_separators: true,
    },
    editor: ScrollingTextEditor,
  },
  {
    key:         'story_with_stamp',
    label:       'Story with stamp',
    description: 'Two-column story section with optional dashed-pill "X years" stamp.',
    icon:        BookText,
    category:    'content',
    defaultData: {
      heading:      'Cooking for our neighbours.',
      body_html:    '<p>Tell your story — what makes your kitchen yours. Keep it short, keep it warm.</p>',
      stamp_show:   true,
      stamp_number: '10',
      stamp_label:  'years',
      image_url:    null,
      image_side:   'right',     // left | right | none
      container:    'boxed',
    },
    editor: StoryWithStampEditor,
  },
  {
    key:         'dish_list',
    label:       'Dish menu',
    description: 'Multi-column dish menu with name, native script, heat dots, price, and description.',
    icon:        ChefHat,
    category:    'content',
    defaultData: {
      heading:    'A Taste of the Menu',
      subheading: '',
      columns: [
        {
          title: 'The Classics',
          dishes: [
            { name: 'Pad Thai', thai: '', heat: '', price: '£11.50', desc: 'Wok-tossed rice noodles, tamarind, peanuts, lime.' },
          ],
        },
      ],
      container: 'boxed',
    },
    editor: DishListEditor,
  },
  {
    key:         'menu_inline',
    label:       'Menu (inline)',
    description: 'Embeds a structured menu (sections + dishes + variants + dietary tags) on the page. Pick which menu, sections, or specific dishes to render.',
    icon:        MenuIcon,
    category:    'data',
    defaultData: {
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
    editor:      MenuInlineEditor,
    pullsFromConfig: false,
  },
  {
    key:         'order_options',
    label:       'Order options',
    description: 'Takeaway / delivery card grid — eyebrow, heading with script accent, intro text, and 1-N cards (tag, optional badge, title, description, button).',
    icon:        ShoppingBag,
    category:    'content',
    defaultData: {
      eyebrow_text:  'Takeaway & Delivery',
      heading:       'Eating in tonight?',
      accent_text:   'We have got you.',
      body_text:     'Order direct for the best price, or use a delivery partner if that is easier.',
      bg_style:      'dark',          // dark | primary | surface | accent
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
    editor: OrderOptionsEditor,
  },
  {
    key:         'reviews_band',
    label:       'Reviews band',
    description: 'A coloured strip with 1–4 customer testimonials and stars.',
    icon:        Quote,
    category:    'content',
    defaultData: {
      heading:  '',
      bg_style: 'primary',         // primary | accent | dark | surface
      source:   'static',          // static | db
      items: [
        { stars: 5, text: 'A short, warm review goes here.', attr: 'Customer name, location' },
      ],
      container: 'boxed',
    },
    editor: ReviewsBandEditor,
  },

  {
    key:         'hero',
    label:       'Hero',
    description: 'Composable hero — eyebrow, centered logo with optional flourishes, rich heading (with inline script accents), subheading, multiple CTAs.',
    icon:        Sparkles,
    category:    'hero',
    defaultData: {
      // Background
      bg_style: 'image',          // image | gradient | transparent | surface
      image_url: null,
      overlay_opacity: 0.4,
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
        { text: 'Book a table', link: '#booking', style: 'primary' },
      ],
      // Layout
      height: 'medium',           // small | medium | large | full
      align: 'center',            // left | center
      container: 'boxed',         // boxed | wide | full
    },
    editor: HeroEditor,
  },
  {
    key:         'heading',
    label:       'Heading',
    description: 'A section title: H1 to H4, optional small line above and line below, font, colour and decoration.',
    icon:        Heading,
    category:    'content',
    defaultData: { ...HEADING_DEFAULTS },
    editor:      HeadingEditor,
  },
  {
    key:         'text',
    label:       'Rich text',
    description: 'A block of formatted text — headings, lists, links, inline images.',
    icon:        Type,
    category:    'content',
    defaultData: {
      html: '<p>Add your content here…</p>',
      max_width: 'normal',        // narrow | normal | wide
      align: 'left',              // left | center
      background: 'default',      // default | surface | accent
      container: 'boxed',
    },
    editor: TextEditor,
  },
  {
    key:         'image',
    label:       'Image',
    description: 'A single image with optional caption.',
    icon:        ImageIcon,
    category:    'content',
    defaultData: {
      url: null, alt: '', caption: '',
      max_width: 'normal',        // narrow | normal | wide | full
      align: 'center',            // left | center | right
      container: 'boxed',
    },
    editor: ImageBlockEditor,
  },
  {
    key:         'cta_strip',
    label:       'CTA strip',
    description: 'Coloured band with up to 3 buttons. Drives bookings or signups.',
    icon:        AlignLeft,
    category:    'content',
    defaultData: {
      heading: 'Hungry?', subheading: '',
      ctas: [{ text: 'Book a table', link: '#reservations', style: 'primary' }],
      bg_style: 'primary',        // primary | accent | dark | light
      container: 'boxed',
    },
    editor: CtaStripEditor,
  },
  {
    key:         'gallery',
    label:       'Gallery',
    description: 'Image gallery sourced from your Media library. Pick a category or hand-pick specific images.',
    icon:        Layout,
    category:    'data',
    defaultData: {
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
    },
    editor:      GalleryEditor,
    pullsFromConfig: false,
  },
  {
    key:         'opening_hours',
    label:       'Opening hours',
    description: 'Weekly schedule. Pulled from manual entries or venue schedule.',
    icon:        Clock,
    category:    'data',
    defaultData: { heading: 'Opening hours', container: 'boxed' },
    editor:      DataBlockEditor,
    pullsFromConfig: true,
  },
  {
    key:         'find_us',
    label:       'Find us',
    description: 'Address + map. Pulled from your contact details.',
    icon:        MapPin,
    category:    'data',
    defaultData: {
      heading: 'Find us', container: 'boxed',
      hide_address: false, hide_phone: false, hide_email: false,
      show_directions_button: false, directions_button_text: 'Get directions',
      directions_html: '',
    },
    editor:      FindUsEditor,
    pullsFromConfig: true,
  },
  {
    key:         'contact',
    label:       'Contact',
    description: 'Phone, email, social links.',
    icon:        Phone,
    category:    'data',
    defaultData: { heading: 'Get in touch', container: 'boxed' },
    editor:      DataBlockEditor,
    pullsFromConfig: true,
  },
  {
    key:         'reservations_widget',
    label:       'Reservations widget',
    description: 'Embeds the live reservations widget for the chosen venue. Per-block overrides for header text, button colour, font, radii, and the "larger party" message.',
    icon:        Calendar,
    category:    'data',
    defaultData: {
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
    editor:      ReservationsWidgetEditor,
    pullsFromConfig: true,
  },
  {
    key:         'online_ordering',
    label:       'Online ordering',
    description: 'The online ordering menu, basket and checkout. Already on your built-in Order online page (/order); add it to another page to take orders there too. One per page.',
    icon:        ShoppingBag,
    category:    'data',
    defaultData: {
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
    editor:      OnlineOrderingEditor,
  },
  {
    key:         'promo_cta',
    label:       'Promo',
    description: 'Advertises one online-ordering promotion with a button to the ordering page that has the offer ready. Hides itself when the promotion is off, ended or used up.',
    icon:        BadgePercent,
    category:    'data',
    defaultData: {
      promo_id: null, heading: '', text: '', show_code: true, show_terms: true,
      button_text: '', button_link: '', style: 'banner', bg: 'primary', fg: '',
      container: 'boxed',
    },
    editor:      PromoCtaEditor,
  },
  {
    key:         'loyalty_cta',
    label:       'Loyalty',
    description: 'Promotes your loyalty programme (how points and stamps are earned, a few rewards) with a button to join or sign in at /loyalty. Shows nothing while loyalty or its web app is off.',
    icon:        Star,
    category:    'data',
    defaultData: {
      heading: '', text: '', show_rewards: true, button_text: '', style: 'banner', bg: 'primary', fg: '',
      container: 'boxed',
    },
    editor:      LoyaltyCtaEditor,
  },
  {
    key:         'loyalty_card',
    label:       'Loyalty card',
    description: 'The guest\'s own loyalty card: join or sign in with an emailed code, then their QR card, points, stamp cards, rewards and history. On the built-in Loyalty page (/loyalty); it can go on any page. Shows nothing while loyalty or its web app is off.',
    icon:        QrCode,
    category:    'data',
    defaultData: {
      heading: '', intro: '', show_how: true, show_stamps: true, show_rewards: true, show_wallet: true,
      show_history: true, show_settings: true, container: 'narrow', accent: 'primary', panel: 'surface',
      card_bg: '', card_text: '',
    },
    editor:      LoyaltyCardEditor,
  },
  {
    key:         'voucher_shop',
    label:       'Gift voucher shop',
    description: 'Sells your gift vouchers: the guest picks a design and an amount, for themselves or for someone else, sees the card as it will look, and pays by card. On the built-in Gift vouchers page (/vouchers); it can go on any page. Only offered while gift vouchers are switched on, and shows nothing while they are off.',
    icon:        Ticket,
    category:    'data',
    defaultData: { heading: '', intro: '', show_face: true, container: 'boxed', accent: 'primary', panel: 'surface' },
    editor:      VoucherShopEditor,
  },
  {
    // Seeded on the built-in Gift vouchers page under the shop (migration 331);
    // built by gift vouchers step W3. See blocks/voucher_balance.eta.
    key:         'voucher_balance',
    label:       'Gift voucher balance',
    description: 'Guests check what is left on a gift voucher with its code and the email it was sent to, or sign in to their account to see their vouchers and show their codes. On the built-in Gift vouchers page (/vouchers); it can go on any page. Only offered while gift vouchers are switched on, and shows nothing while they are off.',
    icon:        Search,
    category:    'data',
    defaultData: { heading: '', intro: '', show_account: true, container: 'narrow', accent: 'primary', panel: 'surface' },
    editor:      VoucherBalanceEditor,
  },
  {
    key:         'ai_chat',
    label:       'AI chat',
    description: 'A chat that answers guests and books, changes or cancels tables. Only shows while Chat on your website is switched on (Pepper page, Settings).',
    icon:        MessageCircle,
    category:    'data',
    defaultData: {
      mode: 'inline', heading: 'Chat with us', intro: 'Ask a question, book a table or change a booking.',
      button_text: '', accent: 'primary', container: 'boxed',
    },
    editor:      AiChatEditor,
  },
  {
    key:         'guestplan_widget',
    label:       'Guestplan booking widget',
    description: 'Embeds a Guestplan reservations widget via their official loader script and access key. Third-party — look and feel is controlled by Guestplan, not this theme.',
    icon:        ExternalLink,
    category:    'data',
    defaultData: {
      heading:       '',
      container:     'boxed',
      access_key:    '',
      custom_css:    '',
    },
    editor:      GuestplanWidgetEditor,
  },
  {
    key:         'menu_pdfs',
    label:       'PDF menus',
    description: 'Lists the location\'s uploaded PDF menus. Only offered while PDF menus are switched on.',
    icon:        BookOpen,
    category:    'data',
    defaultData: { heading: 'Our menu', container: 'boxed' },
    editor:      DataBlockEditor,
    pullsFromConfig: true,
  },
  {
    key:         'allergens',
    label:       'Allergens',
    description: 'Allergen info, either as a PDF download or a structured table.',
    icon:        AlertTriangle,
    category:    'data',
    defaultData: { heading: 'Allergen information', container: 'boxed' },
    editor:      DataBlockEditor,
    pullsFromConfig: true,
  },
  {
    key:         'faq',
    label:       'FAQ',
    description: 'Q & A list — for parking, dietary, accessibility, etc.',
    icon:        FileText,
    category:    'content',
    defaultData: {
      heading: 'Frequently asked',
      items:   [{ q: 'Do you take walk-ins?', a: 'Yes — subject to availability.' }],
      container: 'boxed',
    },
    editor: FaqEditor,
  },
  {
    key:         'divider',
    label:       'Divider',
    description: 'A visual break — line, space, or shape.',
    icon:        Minus,
    category:    'layout',
    defaultData: { style: 'line', size: 'medium', color: 'auto' },
    editor:      DividerEditor,
  },
  {
    key:         'columns',
    label:       'Columns',
    description: 'A row of 1–4 columns, each holding any other blocks.',
    icon:        Columns,
    category:    'layout',
    isContainer: true,
    defaultData: {
      columns: [
        { id: null, blocks: [] },
        { id: null, blocks: [] },
      ],
      gap:        'normal',  // tight | normal | wide
      align:      'top',     // top | center | bottom
      stackOn:    'mobile',  // mobile | tablet | never
      background: 'default', // default | surface | accent
      container:  'boxed',
    },
    editor: ColumnsEditor,
  },
  {
    key:         'tabs',
    label:       'Tabs',
    description: 'Tabs that each hold any other blocks; visitors switch between them.',
    icon:        Folders,
    category:    'layout',
    isContainer: true,
    defaultData: {
      tabs: [
        { id: null, label: 'Tab 1', anchor: '', blocks: [] },
        { id: null, label: 'Tab 2', anchor: '', blocks: [] },
      ],
      style:         'underline', // underline | pills | boxed
      align:         'center',    // left | center | stretch
      active_colour: '',          // theme role; '' = primary
      mobile:        'tabs',      // tabs | accordion
      background:    'default',   // default | surface | accent
      container:     'boxed',
    },
    editor: TabsEditor,
  },
]

export const BLOCK_BY_KEY = Object.fromEntries(BLOCKS.map(b => [b.key, b]))

/** HTML id used for in-page links (`#menu`). Empty unless the operator set one,
 *  except a few blocks that already shipped with a well-known fallback. */
export const ANCHOR_FALLBACK = {
  reservations_widget: 'reservations',
  opening_hours:       'hours',
  find_us:             'find-us',
}

export function sanitizeAnchorId(raw) {
  return String(raw || '')
    .replace(/^#/, '')
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

export function resolveBlockAnchor(type, data) {
  return sanitizeAnchorId(data?.anchor_id) || ANCHOR_FALLBACK[type] || ''
}

/** Walk a block tree (including nested columns) and return unique anchors. */
export function collectAnchors(blocks) {
  const out = []
  const seen = new Set()
  function walk(list) {
    for (const b of list || []) {
      const id = resolveBlockAnchor(b?.type, b?.data)
      if (id && !seen.has(id)) {
        seen.add(id)
        const heading = (b.data?.heading || b.data?.brand_text || '').toString().trim()
        const typeLabel = BLOCK_BY_KEY[b.type]?.label || b.type
        out.push({ id, label: heading || typeLabel, type: b.type })
      }
      // A tab's own link anchor opens that tab.
      if (b?.type === 'tabs') {
        for (const tab of b.data?.tabs || []) {
          const a = sanitizeAnchorId(tab.anchor)
          if (a && !seen.has(a)) { seen.add(a); out.push({ id: a, label: `${tab.label || 'Tab'} (tab)`, type: 'tabs' }) }
        }
      }
      const f = SLOT_FIELD[b?.type]
      if (f) for (const col of b.data?.[f] || []) walk(col.blocks)
    }
  }
  walk(blocks)
  return out
}

export function newBlock(key) {
  const def = BLOCK_BY_KEY[key]
  if (!def) throw new Error(`Unknown block type: ${key}`)
  const data = structuredClone(def.defaultData)
  if (!('anchor_id' in data)) data.anchor_id = ''
  // Container blocks need their child slots (columns / tabs) to get fresh ids too.
  const f = SLOT_FIELD[key]
  if (def.isContainer && f && Array.isArray(data[f])) {
    data[f] = data[f].map(c => ({ ...c, id: crypto.randomUUID() }))
  }
  return {
    id:   crypto.randomUUID(),
    type: key,
    data,
  }
}

export const BLOCK_CATEGORIES = [
  { key: 'shell',   label: 'Site shell (header / footer)' },
  { key: 'hero',    label: 'Hero' },
  { key: 'content', label: 'Content' },
  { key: 'layout',  label: 'Layout' },
  { key: 'data',    label: 'Live data' },
]

// ── Starting templates ──────────────────────────────────────
//
// Each preset is an array of block definitions (without ids — those
// are generated on apply). Keep these short — the user can always
// add more after loading.

// Page templates bundle:
//   - blocks:     starter set of page-builder blocks (home_blocks / page_blocks)
//   - style_pack: which CSS shell wraps the rendered page (== template_key on
//                 tenant_site / website_config). Drives header / footer / fonts
//                 / decorative chrome on the live site.
//
// Picking a template is one step that applies both — no separate "site
// template" picker. `style_pack: null` means "leave as-is" (used for empty
// scaffolds where the operator has likely already chosen a style).
export const PAGE_TEMPLATES = [
  {
    key:         'restaurant-classic',
    label:       'Restaurant — Classic',
    description: 'Warm, traditional layout. Hero, story, gallery, menu PDFs, opening hours, find us, contact.',
    style_pack:  'classic',
    blocks: [
      { type: 'hero',          data: { heading: 'Welcome', subheading: 'Seasonal food, served all day.', cta_text: 'Book a table', cta_link: '#reservations', height: 'large' } },
      { type: 'text',          data: { html: '<h2>Our story</h2><p>Tell your guests what makes you different. Keep it warm, keep it short.</p>', max_width: 'narrow' } },
      { type: 'gallery',       data: { heading: 'Gallery' } },
      { type: 'menu_pdfs',     data: { heading: 'Menus' } },
      { type: 'opening_hours', data: { heading: 'Opening hours' } },
      { type: 'find_us',       data: { heading: 'Find us' } },
      { type: 'contact',       data: { heading: 'Get in touch' } },
    ],
  },
  {
    key:         'modern-bistro',
    label:       'Modern Bistro',
    description: 'Editorial, full-bleed hero, transparent header. Two-column about, CTA strip, menu PDFs, booking widget.',
    style_pack:  'modern',
    blocks: [
      { type: 'hero',           data: { heading: 'Tonight, well-fed.', subheading: 'Modern bistro in the heart of town.', cta_text: 'Reserve →', cta_link: '#reservations', height: 'medium', align: 'left' } },
      { type: 'story_with_stamp', data: { heading: 'A small kitchen, big ambitions.', body_html: '<p>Family-run since the 90s, serving honest food in a modern setting.</p>', stamp_show: false, image_side: 'right', image_url: null, container: 'boxed' } },
      { type: 'cta_strip',      data: { heading: 'Bring the team.', subheading: 'Group bookings up to 30 — book online or call us.', ctas: [{ text: 'Make a reservation', link: '#reservations', style: 'primary' }], bg_style: 'primary' } },
      { type: 'gallery',        data: { heading: 'In the kitchen' } },
      { type: 'menu_pdfs',      data: { heading: 'Menus' } },
      { type: 'reservations_widget', data: { heading: 'Book a table' } },
      { type: 'find_us',        data: { heading: 'Find us' } },
    ],
  },
  {
    key:         'minimal-cafe',
    label:       'Minimal Café',
    description: 'Clean and quick. Classic shell, minimal blocks: hero, menu PDFs, hours, find us, single image, contact.',
    style_pack:  'classic',
    blocks: [
      { type: 'hero',          data: { heading: 'Coffee. Cake. Quiet.', subheading: '', cta_text: '', cta_link: '', height: 'small' } },
      { type: 'menu_pdfs',     data: { heading: 'Menus' } },
      { type: 'opening_hours', data: { heading: 'When we\'re open' } },
      { type: 'find_us',       data: { heading: 'Find us' } },
      { type: 'image',         data: { url: null, alt: '', caption: '', max_width: 'wide', align: 'center' } },
      { type: 'contact',       data: { heading: 'Drop us a line' } },
    ],
  },
  {
    // Thai-restaurant aesthetic — burgundy + cream, Fraunces serif, Caveat
    // script accents. Seeds the full block list the operator can edit:
    // header → hero → scrolling text → story → dish menu → reviews →
    // find us → contact → booking → footer. Picking this template also
    // auto-applies matching theme defaults (see Website.jsx TemplateSection).
    key:         'onethai',
    label:       'Onethai — Thai Restaurant',
    description: 'Full block layout in the burgundy/cream Fraunces+Caveat aesthetic — header, hero, scrolling text band, story, dish menu, reviews, visit, contact, booking, footer. Edit each block to customise.',
    style_pack:  'onethai',
    template_key: 'onethai',
    theme_defaults: {
      colors: {
        primary:    '#630812',
        accent:     '#c9302c',
        background: '#faf6ef',
        surface:    '#f3ead8',
        text:       '#2a1c1a',
        muted:      '#7a6b62',
        border:     '#e5e7eb',
      },
      typography: {
        heading_font: 'Fraunces',
        body_font:    'Inter',
      },
    },
    blocks: [
      { type: 'header',           data: {
        brand_text: '', brand_subtitle: '', show_logo: true, sticky: true,
        links: [
          { label: 'Menu',  url: '/menu' },
          { label: 'Visit', url: '#find-us' },
        ],
        cta: { show: true, text: 'Book a Table', url: '#reservations' },
      }},
      { type: 'hero',             data: {
        bg_style: 'transparent',
        eyebrow_text: '— Your Local Thai —',
        show_dotted_divider: true,
        logo_url: '/template-assets/onethai/logo.png',
        logo_size: 'large',
        flourish_left_url:  '/template-assets/onethai/icons/icon-chilli.png',
        flourish_right_url: '/template-assets/onethai/icons/icon-chilli.png',
        heading_html: 'A small Thai cafe<br />with <em>very loyal</em> regulars.',
        subheading: 'Tucked away in our neighbourhood, cooking the dishes we grew up on for years.',
        ctas: [
          { text: 'Book a table',  link: '#reservations', style: 'primary' },
          { text: 'See the menu',  link: '#menu',    style: 'secondary' },
        ],
        height: 'large', align: 'center', container: 'boxed',
      }},
      { type: 'scrolling_text',   data: {
        items: ['Pad Thai', 'Massaman', 'Tom Yum', 'Pad Krapow', 'Green Curry', 'Som Tam', 'Spare Ribs', 'Khao Soi'],
        bg_style: 'primary', font_family: 'Caveat', font_size: 28, font_weight: 500, font_style: 'normal',
        speed: 'medium', show_separators: true,
      }},
      { type: 'story_with_stamp', data: {
        heading: 'Cooking for our neighbours.',
        body_html: '<p>One Thai opened on a quiet stretch of West Street years ago, with a short menu, a few tables, and the kind of nervous optimism you only have when you\'re cooking your grandmother\'s recipes for strangers.</p><p>The menu has grown — a little classic, a little modern, always honest — but the room is still small, the kitchen is still ours.</p>',
        stamp_show: true, stamp_number: '10', stamp_label: 'years in the area',
        image_url: null, image_side: 'right', container: 'boxed',
      }},
      { type: 'dish_list',        data: {
        heading: 'A Taste of the Menu', subheading: 'Classics, and a few quiet experiments.',
        columns: [
          {
            title: 'The Classics',
            dishes: [
              { name: 'Pad Thai',         thai: 'ผัดไทย',     heat: '',    price: '£11.50', desc: 'Wok-tossed rice noodles, tamarind, peanuts, lime. The benchmark.' },
              { name: 'Massaman Beef',    thai: 'มัสมั่น',     heat: '●●○', price: '£13.80', desc: 'Slow-cooked beef, potato, peanuts, cinnamon, star anise.' },
              { name: 'Tom Yum Goong',    thai: 'ต้มยำกุ้ง',   heat: '●●●', price: '£8.50',  desc: 'King prawns, lemongrass, lime leaf, galangal.' },
              { name: 'Green Curry',      thai: 'แกงเขียวหวาน', heat: '●●○', price: '£12.50', desc: 'House-made curry paste, Thai basil, bamboo shoots.' },
            ],
          },
          {
            title: 'House Favourites',
            dishes: [
              { name: 'Spare Ribs',     thai: 'ซี่โครงอบ', heat: '',    price: '£9.80',  desc: 'Slow-marinated, twice-cooked.' },
              { name: 'Pad Krapow Moo', thai: 'ผัดกะเพรา', heat: '●●●', price: '£11.80', desc: 'Minced pork, holy basil, chilli, fried egg.' },
              { name: 'Khao Soi',       thai: 'ข้าวซอย',  heat: '●●○', price: '£13.20', desc: 'Northern egg noodles, coconut curry, pickled mustard.' },
              { name: 'Som Tam',        thai: 'ส้มตำ',    heat: '●●●', price: '£8.20',  desc: 'Green papaya salad, lime, palm sugar, peanuts.' },
            ],
          },
        ],
        container: 'boxed',
      }},
      { type: 'menu_pdfs',        data: { heading: 'Download our menus', container: 'boxed' } },
      { type: 'reviews_band',     data: {
        heading: '', bg_style: 'primary',
        items: [
          { stars: 5, text: 'Probably the best Thai food this side of Bangkok — and I drive past three other places to get here.', attr: 'Mark, regular since 2018' },
          { stars: 5, text: 'Tiny place, huge flavours. The spare ribs are dangerously good and the staff actually remember you.', attr: 'Sarah, Hertford' },
          { stars: 5, text: 'A proper neighbourhood gem. We have been coming here for years and it never disappoints.', attr: 'James & Priya' },
        ],
        container: 'boxed',
      }},
      { type: 'find_us',          data: { heading: 'Find us', container: 'boxed' } },
      { type: 'contact',          data: { heading: 'Get in touch', container: 'boxed' } },
      { type: 'order_options',    data: {
        eyebrow_text: 'Takeaway & Delivery',
        heading:      'Eating in tonight?',
        accent_text:  'We have got you.',
        body_text:    "Order direct for the best price, or use Deliveroo or Just Eat if that is easier. We don't mind.",
        bg_style:     'dark',
        cards: [
          { tag: 'Direct Collection', badge: '15% OFF', title: 'Order with us',  description: 'Best prices, no middleman, ready when you walk in.', cta_text: 'Order now',     cta_url: '/order' },
          { tag: 'Delivery',          badge: '',         title: 'Deliveroo',     description: 'To your door, usually within the hour.',              cta_text: 'Open Deliveroo', cta_url: 'https://deliveroo.co.uk/' },
          { tag: 'Delivery',          badge: '',         title: 'Just Eat',      description: 'Same menu, different driver.',                         cta_text: 'Open Just Eat',  cta_url: 'https://just-eat.co.uk/' },
        ],
        container: 'boxed',
      }},
      { type: 'reservations_widget',   data: { heading: 'Reserve your table', container: 'boxed' } },
      { type: 'footer',           data: {
        show_brand_block: true, show_legal_links: true, show_powered_by: true,
        columns: [], copyright_text: '',
      }},
    ],
  },
  {
    key:         'from-scratch',
    label:       'From scratch',
    description: 'Empty page. Pick blocks one by one. Keeps your current style.',
    style_pack:  null,
    blocks: [],
  },
]
