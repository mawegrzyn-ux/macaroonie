// src/components/website-builder/blockRegistry.js
//
// Single source of truth for all available block types in the website
// page builder. Each entry has:
//
//   key:           unique block-type identifier (matches Eta partial name)
//   icon:          lucide-react component
//   label, description, category, also: from BLOCK_WORDS (builderWords.js)
//   defaultData:   shape created when the user adds this block
//   editor:        React component rendered when the user expands the block
//                  to edit it. Receives { data, onChange, scope }.
//   pullsFromConfig: true if the block reads from website_config / related
//                  tables at render time rather than its own `data` payload.
//                  Such blocks have an editor that lets the user choose
//                  display options (label, layout, etc.) but not content.
//
// To add a new block type:
//   1. Add an entry to LIST below, and its words to BLOCK_WORDS (builderWords.js)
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
import { BLOCK_GROUPS, BLOCK_WORDS, WIDTHS } from './builderWords'
import { ANCHOR_FALLBACK, sanitizeAnchorId, resolveBlockAnchor } from '@shared/blockAnchors.js'
import { GuestplanWidgetEditor } from './editors/GuestplanWidgetEditor'
import { OnlineOrderingEditor } from './editors/OnlineOrderingEditor'
import { PromoCtaEditor } from './editors/PromoCtaEditor'
import { LoyaltyCtaEditor } from './editors/LoyaltyCtaEditor'
import { LoyaltyCardEditor } from './editors/LoyaltyCardEditor'
import { VoucherShopEditor, VoucherBalanceEditor } from './editors/VoucherShopEditor'
import { AiChatEditor } from './editors/AiChatEditor'
import { HeadingEditor } from './editors/HeadingEditor'
// Each type's starting data is shared/blockDefaults.js, the API's too (Pepper's page assist).
import { BLOCK_DEFAULTS, HERO_DESIGN, newBlockOf } from '@shared/blockDefaults.js'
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
export const CONTAINER_OPTIONS = WIDTHS
export const DEFAULT_CONTAINER = 'boxed'

// Blocks that should NOT show the container width control in the inspector
// (because they're either intrinsically full-bleed, or just visual filler).
// Columns IS included in the toggle — its `container` controls the outer
// row's max-width before the columns split.
export const NO_CONTAINER_BLOCKS = new Set(['divider', 'header', 'footer', 'scrolling_text', 'online_ordering'])

// Blocks whose own editor sets their width (Narrow, Boxed, Wide: the gift
// voucher shop and balance look-up, the loyalty card) and whose partial knows no
// full bleed: the inspector leaves its Container width row out, so two rows
// never write data.container and Full bleed is never offered for nothing,
// but keeps the Boxed inset (gift vouchers W2 review fixes).
export const OWN_WIDTH_BLOCKS = new Set(['voucher_shop', 'voucher_balance', 'loyalty_card'])

// Blocks whose partial caps their own width by the Container width (Boxed
// 640 to 780 px, Wide 900 to 1100 px, Full bleed none): inside a column the
// row stays, as it still sizes them (step L1 hides it for the others).
export const CAPPED_WIDTH_BLOCKS = new Set([
  'faq', 'allergens', 'menu_pdfs', 'loyalty_cta', 'ai_chat', 'contact', 'opening_hours', 'guestplan_widget',
])

// Blocks that pin to the start (header) or end (footer) of the page when
// added — keeps the page-builder UX matching what the live site renders.
export const PIN_TO_TOP    = new Set(['header'])
export const PIN_TO_BOTTOM = new Set(['footer'])

const LIST = [
  // ── Site shell — header / footer ─────────────────────────
  {
    key:         'header',
    icon:        PanelTop,
    defaultData: BLOCK_DEFAULTS.header,
    editor: HeaderBlockEditor,
  },
  {
    key:         'footer',
    icon:        PanelBottom,
    defaultData: BLOCK_DEFAULTS.footer,
    editor: FooterBlockEditor,
  },

  // ── Themed content blocks ────────────────────────────────
  {
    key:         'scrolling_text',
    icon:        Megaphone,
    defaultData: BLOCK_DEFAULTS.scrolling_text,
    editor: ScrollingTextEditor,
  },
  {
    key:         'story_with_stamp',
    icon:        BookText,
    defaultData: BLOCK_DEFAULTS.story_with_stamp,
    editor: StoryWithStampEditor,
  },
  {
    key:         'dish_list',
    icon:        ChefHat,
    defaultData: BLOCK_DEFAULTS.dish_list,
    editor: DishListEditor,
  },
  {
    key:         'menu_inline',
    icon:        MenuIcon,
    defaultData: BLOCK_DEFAULTS.menu_inline,
    editor:      MenuInlineEditor,
    pullsFromConfig: false,
  },
  {
    key:         'order_options',
    icon:        ShoppingBag,
    defaultData: BLOCK_DEFAULTS.order_options,
    editor: OrderOptionsEditor,
  },
  {
    key:         'reviews_band',
    icon:        Quote,
    defaultData: BLOCK_DEFAULTS.reviews_band,
    editor: ReviewsBandEditor,
  },

  {
    key:         'hero',
    icon:        Sparkles,
    defaultData: BLOCK_DEFAULTS.hero,
    editor: HeroEditor,
  },
  {
    key:         'heading',
    icon:        Heading,
    defaultData: BLOCK_DEFAULTS.heading,
    editor:      HeadingEditor,
  },
  {
    key:         'text',
    icon:        Type,
    defaultData: BLOCK_DEFAULTS.text,
    editor: TextEditor,
  },
  {
    key:         'image',
    icon:        ImageIcon,
    defaultData: BLOCK_DEFAULTS.image,
    editor: ImageBlockEditor,
  },
  {
    key:         'cta_strip',
    icon:        AlignLeft,
    // Every setting and what it does: shared/ctaBlock.js.
    // A new strip is a band in the brand colour (the Design tab's Brand scheme).
    defaultData: BLOCK_DEFAULTS.cta_strip,
    editor: CtaStripEditor,
  },
  {
    key:         'gallery',
    icon:        Layout,
    defaultData: BLOCK_DEFAULTS.gallery,
    editor:      GalleryEditor,
    pullsFromConfig: false,
  },
  {
    key:         'opening_hours',
    icon:        Clock,
    defaultData: BLOCK_DEFAULTS.opening_hours,
    editor:      DataBlockEditor,
    pullsFromConfig: true,
  },
  {
    key:         'find_us',
    icon:        MapPin,
    defaultData: BLOCK_DEFAULTS.find_us,
    editor:      FindUsEditor,
    pullsFromConfig: true,
  },
  {
    key:         'contact',
    icon:        Phone,
    defaultData: BLOCK_DEFAULTS.contact,
    editor:      DataBlockEditor,
    pullsFromConfig: true,
  },
  {
    key:         'reservations_widget',
    icon:        Calendar,
    defaultData: BLOCK_DEFAULTS.reservations_widget,
    editor:      ReservationsWidgetEditor,
    pullsFromConfig: true,
  },
  {
    key:         'online_ordering',
    icon:        ShoppingBag,
    defaultData: BLOCK_DEFAULTS.online_ordering,
    editor:      OnlineOrderingEditor,
  },
  {
    key:         'promo_cta',
    icon:        BadgePercent,
    defaultData: BLOCK_DEFAULTS.promo_cta,
    editor:      PromoCtaEditor,
  },
  {
    key:         'loyalty_cta',
    icon:        Star,
    defaultData: BLOCK_DEFAULTS.loyalty_cta,
    editor:      LoyaltyCtaEditor,
  },
  {
    key:         'loyalty_card',
    icon:        QrCode,
    defaultData: BLOCK_DEFAULTS.loyalty_card,
    editor:      LoyaltyCardEditor,
  },
  {
    key:         'voucher_shop',
    icon:        Ticket,
    defaultData: BLOCK_DEFAULTS.voucher_shop,
    editor:      VoucherShopEditor,
  },
  {
    // Seeded on the built-in Gift vouchers page under the shop (migration 331);
    // built by gift vouchers step W3. See blocks/voucher_balance.eta.
    key:         'voucher_balance',
    icon:        Search,
    defaultData: BLOCK_DEFAULTS.voucher_balance,
    editor:      VoucherBalanceEditor,
  },
  {
    key:         'ai_chat',
    icon:        MessageCircle,
    defaultData: BLOCK_DEFAULTS.ai_chat,
    editor:      AiChatEditor,
  },
  {
    key:         'guestplan_widget',
    icon:        ExternalLink,
    defaultData: BLOCK_DEFAULTS.guestplan_widget,
    editor:      GuestplanWidgetEditor,
  },
  {
    key:         'menu_pdfs',
    icon:        BookOpen,
    defaultData: BLOCK_DEFAULTS.menu_pdfs,
    editor:      DataBlockEditor,
    pullsFromConfig: true,
  },
  {
    key:         'allergens',
    icon:        AlertTriangle,
    defaultData: BLOCK_DEFAULTS.allergens,
    editor:      DataBlockEditor,
    pullsFromConfig: true,
  },
  {
    key:         'faq',
    icon:        FileText,
    defaultData: BLOCK_DEFAULTS.faq,
    editor: FaqEditor,
  },
  {
    key:         'divider',
    icon:        Minus,
    defaultData: BLOCK_DEFAULTS.divider,
    editor:      DividerEditor,
  },
  {
    key:         'columns',
    icon:        Columns,
    isContainer: true,
    defaultData: BLOCK_DEFAULTS.columns,
    editor: ColumnsEditor,
  },
  {
    key:         'tabs',
    icon:        Folders,
    isContainer: true,
    defaultData: BLOCK_DEFAULTS.tabs,
    editor: TabsEditor,
  },
]

// Each block's name, its one line and its group in the Add a block window are
// builderWords.js's, in the order they are listed there.
const ORDER = Object.keys(BLOCK_WORDS)
export const BLOCKS = LIST
  .map(b => ({ ...b, label: BLOCK_WORDS[b.key].name, description: BLOCK_WORDS[b.key].line, category: BLOCK_WORDS[b.key].group, also: BLOCK_WORDS[b.key].also }))
  .sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key))

export const BLOCK_BY_KEY = Object.fromEntries(BLOCKS.map(b => [b.key, b]))

// The HTML id used for in-page links (`#menu`): one rule with the site's
// renderer.eta, in shared/blockAnchors.js.
export { ANCHOR_FALLBACK, sanitizeAnchorId, resolveBlockAnchor }

/** Walk a block tree (including nested columns) and return unique anchors. */
export function collectAnchors(blocks) {
  const out = []
  const seen = new Set()
  function walk(list) {
    for (const b of list || []) {
      const id = resolveBlockAnchor(b?.type, b?.data)
      if (id && !seen.has(id)) {
        seen.add(id)
        const heading = (b.data?.heading || '').toString().trim()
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
  if (!BLOCK_BY_KEY[key]) throw new Error(`Unknown block type: ${key}`)
  return newBlockOf(key, () => crypto.randomUUID())
}

export const BLOCK_CATEGORIES = BLOCK_GROUPS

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
    label:       'Classic restaurant',
    description: 'Warm and traditional: your story, pictures, menus, hours and how to find you.',
    style_pack:  'classic',
    blocks: [
      { type: 'hero',          data: { design: HERO_DESIGN, heading: 'Welcome', subheading: 'Seasonal food, served all day.', ctas: [{ text: 'Book a table', link: '#reservations', style: 'primary' }], height: 'large' } },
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
    label:       'Modern bistro',
    description: 'A big picture across the page, then your story, a banner, menus and table booking.',
    style_pack:  'modern',
    blocks: [
      { type: 'hero',           data: { design: HERO_DESIGN, heading: 'Tonight, well-fed.', subheading: 'Modern bistro in the heart of town.', ctas: [{ text: 'Reserve a table', link: '#reservations', style: 'primary' }], height: 'medium', align: 'left' } },
      { type: 'story_with_stamp', data: { heading: 'A small kitchen, big ambitions.', body_html: '<p>Family-run since the 90s, serving honest food in a modern setting.</p>', stamp_show: false, image_side: 'right', image_url: null, container: 'boxed' } },
      { type: 'cta_strip',      data: { heading: 'Bring the team.', subheading: 'Group bookings up to 30 — book online or call us.', ctas: [{ text: 'Make a reservation', link: '#reservations', style: 'primary' }], design: { scheme: 'brand' } } },
      { type: 'gallery',        data: { heading: 'In the kitchen' } },
      { type: 'menu_pdfs',      data: { heading: 'Menus' } },
      { type: 'reservations_widget', data: { heading: 'Book a table' } },
      { type: 'find_us',        data: { heading: 'Find us' } },
    ],
  },
  {
    key:         'minimal-cafe',
    label:       'Simple cafe',
    description: 'Short and clean: menus, hours, a picture and how to find you.',
    style_pack:  'classic',
    blocks: [
      { type: 'hero',          data: { design: HERO_DESIGN, heading: 'Coffee. Cake. Quiet.', subheading: '', ctas: [], height: 'small' } },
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
    // header → hero → scrolling text → story → menu → reviews →
    // find us → contact → booking → footer. Picking this template also
    // auto-applies matching theme defaults (see Website.jsx TemplateSection).
    // Generic (the owner, 4 Dec 2026, docs/WEBSITE_BUILDER.md decision 7): no
    // real restaurant's logo, address, dishes, prices or guests' words; the
    // menu and reviews come from the group's own (menu_inline, reviews list).
    // The key stays 'onethai': it names the template's style pack.
    key:         'onethai',
    label:       'Thai cafe',
    description: 'A full page in burgundy and cream with handwritten touches: your story, menu, reviews, booking and more.',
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
        script_font:  'Caveat',
      },
    },
    blocks: [
      { type: 'header',           data: {
        brand_subtitle: '', show_logo: true, sticky: true,
        links: [
          { label: 'Menu',  url: '/menu' },
          { label: 'Visit', url: '#find-us' },
        ],
        cta: { show: true, text: 'Book a Table', url: '#reservations' },
      }},
      { type: 'hero',             data: {
        eyebrow_text: '— Your Local Thai —',
        show_dotted_divider: true,
        logo_url: null,
        logo_size: 'large',
        flourish_left_url:  null,
        flourish_right_url: null,
        heading_html: 'A small Thai cafe<br />with <em>very loyal</em> regulars.',
        heading_weight: '400',
        subheading: 'Tucked away in our neighbourhood, cooking the dishes we grew up on for years.',
        ctas: [
          { text: 'Book a table',  link: '#reservations', style: 'primary' },
          { text: 'See the menu',  link: '#menu',    style: 'secondary' },
        ],
        height: 'large', align: 'center', container: 'boxed',
      }},
      { type: 'scrolling_text',   data: {
        items: ['Pad Thai', 'Massaman', 'Tom Yum', 'Pad Krapow', 'Green Curry', 'Som Tam', 'Spare Ribs', 'Khao Soi'],
        design: { scheme: 'brand' }, font_family: '', font_size: 28, font_weight: 500, font_style: 'normal',
        speed: 'medium', show_separators: true,
      }},
      { type: 'story_with_stamp', data: {
        heading: 'Cooking for our neighbours.',
        body_html: '<p>We cook the dishes we grew up with, fresh every day in our own kitchen, for the people who live and work around us.</p><p>Come in, sit down and let us look after you.</p>',
        stamp_show: false, stamp_number: '', stamp_label: 'years in the area',
        image_url: null, image_side: 'right', container: 'boxed',
      }},
      { type: 'menu_inline',      data: { heading: 'A Taste of the Menu', subheader_text: 'Classics, and a few quiet experiments.', anchor_id: 'menu', container: 'boxed' } },
      { type: 'menu_pdfs',        data: { heading: 'Download our menus', container: 'boxed' } },
      { type: 'reviews_band',     data: { heading: '', design: { scheme: 'brand' }, source: 'db', container: 'boxed' } },
      { type: 'find_us',          data: { heading: 'Find us', container: 'boxed' } },
      { type: 'contact',          data: { heading: 'Get in touch', container: 'boxed' } },
      { type: 'order_options',    data: {
        eyebrow_text: 'Takeaway & Delivery',
        heading:      'Eating in tonight?',
        accent_text:  'We have got you.',
        body_text:    "Order direct for the best price, or use Deliveroo or Just Eat if that is easier. We don't mind.",
        design:       { scheme: 'dark' },
        cards: [
          { tag: 'Direct Collection', badge: '',         title: 'Order with us',  description: 'Order direct, ready when you walk in.',              cta_text: 'Order now',     cta_url: '/order' },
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
    label:       'An empty page',
    description: 'You add the blocks yourself. The look of the website stays as it is.',
    style_pack:  null,
    blocks: [],
  },
]
