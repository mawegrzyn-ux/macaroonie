// shared/pageAssist.js (website)
//
// Pepper in the page editor (docs/WEBSITE_BUILDER.md, Pepper in the page
// editor, 22 Dec 2026): what Pepper may do to the page open in the website's
// page builder. Pepper answers with a list of changes (ops: add, move,
// remove, set); this file alone decides which go in and builds the page that
// comes out. Pure: no model call and no database. The API's service
// (api/src/services/pageAssistAi.js) gives the model catalogueText() in its
// fixed instructions and pageView()'s data, and runs the answer through
// applyPageAnswer(); the page editor (PageBuilder.jsx) puts the page that
// comes back in its draft as unsaved changes, so Save stays the only save
// (design rule 5) and Undo takes the whole answer out.
//
//   PAGE_SCOPES, PAGE_PICKS, PAGE_LIMITS
//   PAGE_FIELDS      type -> { field: { kind, ... } }: what Pepper may write
//   ADDABLE_TYPES    the types Pepper may add: never the header or footer,
//                    nor a block that needs a set-up only the person can give
//                    (online ordering, a promotion, a Guestplan key) or whose
//                    content would be made up (typed dishes)
//   STYLE_SETTINGS   the Design tab's settings (shared/blockStyle.js) by the
//                    names Pepper uses
//   ANSWER_SCHEMA    the answer's shape (structured outputs)
//   catalogueText()  the types, their fields and the style settings, for the
//                    model's fixed instructions (cached)
//   htmlToText(html), textToHtml(text, { link, align }), richFixed(html)
//                    rich text as Pepper reads and writes it: paragraphs, ##
//                    headings, - lists, **bold** and [words](address)
//   designSettings(design)   a block's design as Pepper's settings
//   blockTitle(b)    a block as the notes name it
//   pageView(blocks, ctx) -> { data, input } | { error }
//   applyPageAnswer(blocks, answer, input, ctx)
//       -> { blocks, changed, notes, pictures, say } | { error, notes, say }
//
// What code decides, never the model (the designers' guard rails, the Pepper
// in the designers spec 2.0):
// - Locked blocks (shared/blockLocks.js) are never changed, moved or
//   removed, nor anything put into one; lockedChanges() is checked again on
//   the page that comes out, and any hit refuses the whole answer.
// - Words go through the designers' fact and claim checks
//   (shared/pepperAssist.js): an address, phone number, amount or link not on
//   the page, in the brief or in the group's own details, or an allergen or
//   diet word not in the box or the brief, keeps the box as it was, with a
//   note.
// - Links must be a page of the site, an anchor on the page (or of a block
//   added in the same answer), a pop-up, or an address already on the page,
//   in the brief or in the group's details (siteLink() first).
// - Pictures are a Media library picture by its ref, or a picture Pepper
//   describes for the person to make, upload or pick (pictures, never put in
//   the page): Pepper never makes a picture itself.
// - Style goes through normaliseDesign(); a font must be a theme font, one on
//   the Google list or one of the group's own (ctx.customFonts).
// - The block picked (scope 'block'): only it and what is inside it change.

import { BLOCK_DEFAULTS, newBlockOf } from './blockDefaults.js'
import { SLOT_FIELD, ANCHOR_FALLBACK, resolveBlockAnchor, sanitizeAnchorId } from './blockAnchors.js'
import {
  normaliseDesign, designContrasts, UNSTYLED_BLOCKS, OWN_FONT_BLOCKS, SCHEMES, SPACE_STEPS,
  GRADIENT_ANGLES, DEFAULT_GRADIENT, DEFAULT_SHADE, HEADING_SIZES as DESIGN_HEADING_SIZES, TEXT_SIZES,
  HEADING_WEIGHTS as DESIGN_WEIGHTS, HEADING_CASES, RADII, SHADOWS, BOX_WIDTHS, MIN_HEIGHTS, BORDER_WIDTHS,
  MIN_CONTRAST, colourValue,
} from './blockStyle.js'
import { HEADING_LEVELS, THEME_FONT_VARS } from './headingBlock.js'
import { COLUMN_RATIOS } from './columnsBlock.js'
import { isGoogleFont } from './fonts.js'
import { heroHeadingHtml } from './heroBlock.js'
import { lockedIds, lockedChanges } from './blockLocks.js'
import { siteLink } from './links.js'
import { plainChars, clip, factTokens, factSet, newClaims } from './pepperAssist.js'
import { ASSISTANT_NAME } from './assistant.js'

export const PAGE_SCOPES = Object.freeze(['page', 'block'])

/** The quick words for the page: each adds its sentence to the brief (addToBrief()). */
export const PAGE_PICKS = Object.freeze([
  { label: 'Even spacing', words: 'Make the space between the sections even and comfortable.' },
  { label: 'More inviting', words: 'Make the words warmer and more inviting.' },
  { label: 'Shorter', words: 'Make the words shorter.' },
  { label: 'Fix the spelling', words: 'Fix the spelling, grammar and punctuation only. Change nothing else.' },
].map(Object.freeze))

export const PAGE_LIMITS = Object.freeze({
  ops: 60,          // changes in one answer; past it the rest are left out
  adds: 20,         // blocks added in one answer
  blocks: 200,      // blocks on the page, anywhere, after the answer
  pictures: 60,     // Media library pictures offered to the model
  menus: 30,        // menus offered
  viewChars: 90000, // the page as the model reads it; past it, ask about one block
  say: 400,         // Pepper's own words to the person
  describe: 300,    // a picture Pepper describes
})

// ── What Pepper may write ───────────────────────────────────

// 'a Heading', 'an Online ordering'.
const aOrAn = w => (/^[aeiou]/i.test(String(w)) ? 'an ' : 'a ') + w
const line = max => Object.freeze({ kind: 'line', max })
// A line whose *starred* words are drawn in the accent font, held as HTML
// in the field named html (the hero's heading_html, <em> for those words).
const accentLine = (max, html) => Object.freeze({ kind: 'accent', max, html })
const rich = max => Object.freeze({ kind: 'rich', max })
const words = max => Object.freeze({ kind: 'words', max })
const pick = values => Object.freeze({ kind: 'choice', values: Object.freeze(values.map(String)) })
const nums = values => Object.freeze({ kind: 'choice', values: Object.freeze(values.map(String)), number: true })
const FLAG = Object.freeze({ kind: 'flag' })
const PICTURE = Object.freeze({ kind: 'picture' })
const MENU = Object.freeze({ kind: 'menu' })
const buttons = max => Object.freeze({ kind: 'buttons', max })
// A list of items: each item's title and text are written into the keys named.
const items = (max, title, text) => Object.freeze({ kind: 'items', max, title, text })
const phrases = (max, each) => Object.freeze({ kind: 'phrases', max, each })

const freezeEach = o => Object.freeze(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Object.freeze(v)])))

const ALIGN2 = ['left', 'center']
const ALIGN3 = ['left', 'center', 'right']
const CONTAINER = pick(['boxed', 'wide', 'full'])
const HEADING = line(120)
const RATIOS = [...new Set(Object.values(COLUMN_RATIOS).flat().map(r => r.value))]

export const PAGE_FIELDS = freezeEach({
  hero: {
    eyebrow_text: line(60), heading: accentLine(120, 'heading_html'), subheading: line(240), ctas: buttons(3),
    height: pick(['small', 'medium', 'large', 'full']), align: pick(ALIGN2), container: CONTAINER,
  },
  heading: {
    eyebrow: line(60), heading: HEADING, subheading: line(240), level: pick(HEADING_LEVELS),
    size: pick(['auto', 'sm', 'md', 'lg', 'xl', 'xxl']), align: pick(ALIGN3),
    decoration: pick(['none', 'bar', 'rules']), spacing: pick(['sm', 'md', 'lg']), container: CONTAINER,
  },
  text: { html: rich(4000), align: pick(ALIGN2), max_width: pick(['narrow', 'normal', 'wide']), container: CONTAINER },
  image: {
    url: PICTURE, alt: line(200), caption: line(200),
    max_width: pick(['narrow', 'normal', 'wide', 'full']), align: pick(ALIGN3), container: CONTAINER,
  },
  cta_strip: {
    heading: HEADING, subheading: line(240), ctas: buttons(3), align: pick(ALIGN3),
    image_url: PICTURE, image_alt: line(200), image_side: pick(['left', 'right']), container: CONTAINER,
  },
  story_with_stamp: {
    heading: HEADING, body_html: rich(3000), stamp_show: FLAG, stamp_number: line(8), stamp_label: line(24),
    image_url: PICTURE, image_side: pick(['left', 'right', 'none']), container: CONTAINER,
  },
  faq: { heading: HEADING, items: items(20, 'q', 'a'), container: CONTAINER },
  scrolling_text: { items: phrases(8, 40), speed: pick(['slow', 'medium', 'fast']) },
  reviews_band: { heading: HEADING, container: CONTAINER },
  order_options: { eyebrow_text: line(60), heading: HEADING, accent_text: line(80), body_text: line(300) },
  dish_list: { heading: HEADING, subheading: line(240) },
  menu_inline: { heading: HEADING, menu_id: MENU, hide_prices: FLAG, show_dish_photos: FLAG, container: CONTAINER },
  gallery: {
    heading: HEADING, layout: pick(['grid', 'masonry', 'horizontal']), columns: nums([2, 3, 4]),
    gap: pick(['tight', 'normal', 'wide']), aspect: pick(['square', '4:3', '16:9', 'natural']),
    show_captions: FLAG, container: CONTAINER,
  },
  opening_hours: { heading: HEADING },
  find_us: { heading: HEADING, show_directions_button: FLAG },
  contact: { heading: HEADING },
  menu_pdfs: { heading: HEADING },
  allergens: { heading: HEADING },
  reservations_widget: { heading: HEADING },
  ai_chat: { heading: HEADING, intro: line(240) },
  loyalty_cta: { heading: HEADING, text: line(300), button_text: line(40) },
  loyalty_card: { heading: HEADING, intro: line(240) },
  voucher_shop: { heading: HEADING, intro: line(240) },
  voucher_balance: { heading: HEADING, intro: line(240) },
  divider: { style: pick(['line', 'thick', 'space']), size: pick(['small', 'medium', 'large']) },
  columns: {
    count: nums([2, 3, 4]), ratio: pick(RATIOS), gap: pick(['tight', 'normal', 'wide']),
    align: pick(['top', 'center', 'bottom', 'stretch']), stackOn: pick(['mobile', 'tablet', 'never']), container: CONTAINER,
  },
  tabs: {
    tabs: items(6, 'label', null), style: pick(['underline', 'pills', 'boxed']),
    align: pick(['left', 'center', 'stretch']), mobile: pick(['tabs', 'accordion']), container: CONTAINER,
  },
})

// What each type is, in the model's words and the notes'.
const TYPES = Object.freeze({
  hero: ['Welcome banner', 'the big opening banner of a page: a small line above, a heading, a line below and up to three buttons, over a background set with the style settings (a picture, a gradient or a colour)'],
  heading: ['Heading', 'a section title (h1 to h4) with an optional small line above and a line below'],
  text: ['Text', 'paragraphs of words, with ## headings, - lists, **bold** words and [words](address) links'],
  image: ['Picture', 'one picture with alt text and an optional caption'],
  cta_strip: ['Banner with buttons', 'a coloured band with a heading, a line below, up to three buttons and an optional picture beside the words'],
  story_with_stamp: ['Story', 'a two-column story: a heading, text and a picture, with an optional round stamp such as 25 years'],
  faq: ['Questions and answers', 'questions and answers: each item\'s title is the question and its text the answer'],
  scrolling_text: ['Scrolling text', 'a band of short phrases moving across the screen: each item\'s title is one phrase'],
  reviews_band: ['Reviews', 'the group\'s real guest reviews in a strip; a band Pepper adds shows only real reviews, never written ones'],
  order_options: ['Ways to order', 'takeaway and delivery cards; the cards are the person\'s to set, Pepper writes the words above them'],
  dish_list: ['Dishes you type in', 'dishes typed into the block; Pepper writes only its heading and line below'],
  menu_inline: ['Menu', 'one of the group\'s menus drawn on the page with its dishes and prices (menu_id: a menu\'s ref)'],
  gallery: ['Gallery', 'pictures from the Media library in a grid'],
  opening_hours: ['Opening hours', 'the opening times, from the location\'s own settings'],
  find_us: ['Find us', 'the address and a map, from the contact details'],
  contact: ['Contact', 'phone, email and social links, from the contact details'],
  menu_pdfs: ['PDF menus', 'the location\'s uploaded PDF menus'],
  allergens: ['Allergens', 'allergen information from the location\'s settings'],
  reservations_widget: ['Booking widget', 'the table booking form (its anchor is #reservations)'],
  ai_chat: ['AI chat', 'the website chat that answers guests; it shows only while the chat is switched on'],
  loyalty_cta: ['Loyalty', 'promotes the loyalty programme with a button to join; it shows only while loyalty is on'],
  loyalty_card: ['Loyalty card', 'the guest\'s own loyalty card, to join or sign in; it shows only while loyalty is on'],
  voucher_shop: ['Gift voucher shop', 'sells the group\'s gift vouchers'],
  voucher_balance: ['Gift voucher balance', 'guests check what is left on a gift voucher'],
  divider: ['Line or space', 'a line or a space between sections'],
  columns: ['Columns', 'a row of two to four columns side by side, each holding other blocks (count: how many, when added)'],
  tabs: ['Tabs', 'tabs that each hold other blocks; guests switch between them (tabs: one item per tab, its title the tab\'s label)'],
  header: ['Header', 'the site\'s header'],
  footer: ['Footer', 'the site\'s footer'],
  online_ordering: ['Online ordering', 'the online ordering menu and checkout'],
  promo_cta: ['Promotion', 'one online ordering promotion'],
  guestplan_widget: ['Guestplan booking widget', 'a third-party booking widget'],
})

/** A block type's name as the page builder shows it ('cta_strip': 'Banner with buttons'), or null for one there isn't. */
export const blockTypeName = type => (Object.hasOwn(TYPES, type) ? TYPES[type][0] : null)

export const ADDABLE_TYPES = Object.freeze(Object.keys(PAGE_FIELDS).filter(t => t !== 'dish_list' && t !== 'order_options'))
const ADDABLE = new Set(ADDABLE_TYPES)
// Blocks a Pepper block is never put inside (the builder's offeredBlocks()).
const CONTAINERS = new Set(Object.keys(SLOT_FIELD))
const PINNED = new Set(['header', 'footer'])

// Field names as the notes say them.
const FIELD_WORDS = {
  eyebrow_text: 'line above', eyebrow: 'line above', subheading: 'line below', ctas: 'buttons', html: 'text',
  body_html: 'text', url: 'picture', image_url: 'picture', alt: 'words for what the picture shows', image_alt: 'words for what the picture shows',
  items: 'items', accent_text: 'accent words', body_text: 'text', intro: 'intro', button_text: 'button',
  stamp_number: 'stamp', stamp_label: 'stamp words', tabs: 'tab labels', menu_id: 'menu',
}
const fieldWords = name => FIELD_WORDS[name] || String(name).replace(/_/g, ' ')

// ── Style settings ──────────────────────────────────────────

const COLOUR_WORDS = 'a theme colour (primary, accent, background, surface, text, muted, border) or a colour code such as #1f2937'
const FONT_WORDS = 'a theme font (@heading, @body, @script), a font on the list or one of the group\'s own fonts'

export const STYLE_SETTINGS = Object.freeze({
  scheme: { values: ['theme', ...SCHEMES], words: 'the block\'s colour scheme; theme takes it off' },
  background: { values: ['none', 'colour', 'gradient', 'picture'], words: 'what the background is (none: the scheme\'s); give background_colour, the gradient_ settings or background_picture with it' },
  background_colour: { words: COLOUR_WORDS },
  gradient_from: { words: COLOUR_WORDS },
  gradient_to: { words: COLOUR_WORDS },
  gradient_angle: { values: GRADIENT_ANGLES.map(String), words: 'degrees' },
  background_picture: { words: 'a Media library picture\'s ref (m3), new: and a description of a picture to make, or none' },
  picture_shade: { values: ['0', '0.2', '0.4', '0.6'], words: 'how dark the shade over a background picture is' },
  space_above: { values: ['theme', ...SPACE_STEPS.map(String)], words: 'steps from 0 (none) to 5' },
  space_below: { values: ['theme', ...SPACE_STEPS.map(String)], words: 'steps from 0 (none) to 5' },
  space_above_phone: { values: ['theme', ...SPACE_STEPS.map(String)], words: 'on phones' },
  space_below_phone: { values: ['theme', ...SPACE_STEPS.map(String)], words: 'on phones' },
  show_on: { values: ['both', 'desktop', 'phone'], words: 'the devices the block shows on' },
  heading_colour: { words: COLOUR_WORDS + ', or theme' },
  text_colour: { words: COLOUR_WORDS + ', or theme' },
  link_colour: { words: COLOUR_WORDS + ', or theme' },
  button_colour: { words: COLOUR_WORDS + ', or theme' },
  button_words_colour: { words: COLOUR_WORDS + ', or theme' },
  card_colour: { words: COLOUR_WORDS + ', or theme' },
  heading_font: { words: FONT_WORDS + ', or theme' },
  text_font: { words: FONT_WORDS + ', or theme' },
  heading_size: { values: ['theme', ...Object.keys(DESIGN_HEADING_SIZES)] },
  heading_weight: { values: ['theme', ...DESIGN_WEIGHTS.map(String)] },
  heading_case: { values: ['theme', ...HEADING_CASES] },
  text_size: { values: ['theme', ...Object.keys(TEXT_SIZES)] },
  border: { values: BORDER_WIDTHS.map(String), words: 'pixels; 0 takes it off' },
  border_colour: { words: COLOUR_WORDS },
  corners: { values: ['theme', ...Object.keys(RADII)] },
  shadow: { values: ['none', ...Object.keys(SHADOWS)] },
  width: { values: ['full', ...Object.keys(BOX_WIDTHS)], words: 'the block\'s own width; full takes it off' },
  min_height: { values: ['none', ...Object.keys(MIN_HEIGHTS)] },
})

// Own-font blocks keep their fonts in their own fields (OWN_FONT_BLOCKS):
// the style settings write those instead of the Design tab's Type.
const OWN_FONTS = Object.freeze({
  hero: { heading_font: 'heading_font', text_font: 'text_font' },
  heading: { heading_font: 'font_family' },
  cta_strip: { heading_font: 'heading_font', text_font: 'text_font' },
  scrolling_text: { text_font: 'font_family' },
})

// ── The answer's shape ──────────────────────────────────────

const S = { type: 'string' }
const objOf = props => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false })
const listOf = item => ({ type: 'array', items: item })
const ITEM = objOf({ title: S, text: S, link: S, style: S })
const FIELD = objOf({ name: S, text: S, items: listOf(ITEM) })
const SETTING = objOf({ name: S, value: S })
const OP = objOf({
  do: { type: 'string', enum: ['add', 'move', 'remove', 'set'] },
  ref: S, type: S, after: S, into: S, slot: { type: 'integer' },
  fields: listOf(FIELD), style: listOf(SETTING),
})
export const ANSWER_SCHEMA = Object.freeze(objOf({ say: S, ops: listOf(OP) }))

// ── The catalogue (fixed instructions) ──────────────────────

function fieldLine(name, f) {
  switch (f.kind) {
    case 'line': return name + ' (line, at most ' + f.max + ' characters)'
    case 'accent': return name + ' (words, at most ' + f.max + ' characters, 3 lines at most: a new line is a line break; words between *stars* are drawn in the accent font)'
    case 'rich': return name + ' (rich text, at most ' + f.max + ' characters)'
    case 'words': return name + ' (words, at most ' + f.max + ' characters)'
    case 'choice': return name + ' (one of: ' + f.values.join(', ') + ')'
    case 'flag': return name + ' (yes or no)'
    case 'picture': return name + ' (a picture)'
    case 'menu': return name + ' (a menu\'s ref)'
    case 'buttons': return name + ' (buttons, at most ' + f.max + ')'
    case 'items': return name + ' (items, at most ' + f.max + ')'
    case 'phrases': return name + ' (items, at most ' + f.max + ', each at most ' + f.each + ' characters)'
    default: return name
  }
}

/** The block types, their fields and the style settings, as the model's fixed instructions give them. */
export function catalogueText() {
  const out = ['Block types (type: what it is; added: whether you may add one; fields):']
  for (const [type, [, what]] of Object.entries(TYPES)) {
    const fields = PAGE_FIELDS[type]
    out.push('- ' + type + ': ' + what + '. Added: ' + (ADDABLE.has(type) ? 'yes' : 'no')
      + (fields ? '. Fields: ' + Object.entries(fields).map(([n, f]) => fieldLine(n, f)).join('; ') : '. No fields') + '.')
  }
  out.push('', 'Style settings (any block but the header and footer; name: values):')
  for (const [name, s] of Object.entries(STYLE_SETTINGS)) {
    out.push('- ' + name + ': ' + [s.values ? s.values.join(', ') : '', s.words || ''].filter(Boolean).join('; '))
  }
  return out.join('\n')
}

// ── Rich text ───────────────────────────────────────────────

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': '\'', apos: '\'', nbsp: ' ' }
const decode = s => s.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (m, k) => ENTITIES[k])
  .replace(/&#(\d{1,6});/g, (m, n) => { const c = Number(n); return c > 31 && c < 0x110000 ? String.fromCodePoint(c) : '' })
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const stripTags = s => s.replace(/<[^>]*>/g, '')

// Characters as HTML writes them: the few named ones, decimal and hex.
const decodeAll = t => String(t).replace(/&(?:(amp|lt|gt|quot|#39|apos|nbsp)|#(\d{1,7})|#x([0-9a-f]{1,6}));/gi, (m, name, dec, hex) => {
  if (name) return ENTITIES[name.toLowerCase()]
  const c = dec ? Number(dec) : parseInt(hex, 16)
  return c > 31 && c < 0x110000 ? String.fromCodePoint(c) : ''
})

// A heading with accent words (<em>) as Pepper reads it: the words, the
// accent words between *stars*, a line break as a new line; '' when it has
// no words.
function accentText(html) {
  const clean = heroHeadingHtml(html).replace(/<em>(\s*)<\/em>/g, '$1')
  const t = decodeAll(stripTags(clean.replace(/<br>/g, '\n').replace(/<em>([\s\S]*?)<\/em>/g, '*$1*')))
  const lines = t.split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean)
  return lines.join(' ').replace(/\*/g, '').trim() ? lines.join('\n') : ''
}
// A heading Pepper can't write back as it is: a star of its own (it would
// read as accent words) or a named character other than decodeAll()'s.
function accentFixed(html) {
  const clean = heroHeadingHtml(html)
  return /\*/.test(stripTags(clean)) || /&(?!(?:amp|lt|gt|quot|#39|apos|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});)[a-z][a-z0-9]*;/i.test(clean)
}
// Pepper's words with *starred* accent words as the heading's HTML (a new
// line is a <br>, 3 lines at most; only & < and > escaped, as the hero's
// editors write it), and its plain words.
function accentHtml(text) {
  const lines = String(text).split('\n').map(l => plainChars(l).replace(/[ \t]+/g, ' ').trim()).filter(Boolean).slice(0, 3)
  const escText = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const html = lines.map(l => escText(l).replace(/\*([^*\n]+)\*/g, '<em>$1</em>').replace(/\*/g, '')).join('<br>')
  return { html, plain: lines.map(l => l.replace(/\*/g, '')).join(' ').trim(), text: lines.join('\n') }
}

/**
 * Rich text Pepper can't write back without losing something the person
 * set (underlined words, a quote, a picture, a table, a font or colour):
 * Pepper is told not to write it, and a write is refused. Text alignment
 * is kept (textToHtml's align), so it doesn't count.
 */
export function richFixed(html) {
  const s = String(html ?? '')
  if (/<(u|s|del|blockquote|img|table|iframe|video|figure|span|font|code|pre)\b/i.test(s)) return true
  return /<[a-z][^>]*\sstyle\s*=\s*["'](?![^"']*text-align\s*:\s*(left|center|right|justify)\s*;?\s*["'])/i.test(s)
}

/** A rich text field as Pepper reads it: see the file's header. */
export function htmlToText(html) {
  let s = String(html ?? '').replace(/\r\n?/g, '\n').replace(/\n/g, ' ')
  // A paragraph that starts like a heading, a line across or a list item
  // stays words: a \ goes before it (textToHtml() takes it off).
  s = s.replace(/(<p\b[^>]*>)(\s*)(?=#{1,3}\s|-{3,}\s*<|[-*\u2022]\s|\d{1,3}[.)]\s)/gi, '$1$2\\')
  s = s.replace(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi,
    (m, h1, h2, inner) => '[' + stripTags(inner).trim() + '](' + decode(h1 ?? h2 ?? '') + ')')
  s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, t, inner) => '**' + inner + '**')
  s = s.replace(/<hr\b[^>]*>/gi, '\n\n---\n\n')
  s = s.replace(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n# $1\n\n')
  s = s.replace(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n')
  s = s.replace(/<h[3-6]\b[^>]*>([\s\S]*?)<\/h[3-6]>/gi, '\n\n### $1\n\n')
  let n = 0
  s = s.replace(/<(ol|ul)\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, kind, inner) => {
    n = 0
    return '\n\n' + inner.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi,
      (mm, li) => '\n' + (kind.toLowerCase() === 'ol' ? (++n) + '. ' : '- ') + li.replace(/<\/?p\b[^>]*>/gi, ' ').trim()) + '\n\n'
  })
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div)>/gi, '\n\n')
  s = decode(stripTags(s))
  return s.split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

// A rich text's alignment when every paragraph and heading shares one.
function richAlign(html) {
  const found = [...String(html ?? '').matchAll(/<(p|h1|h2|h3)\b([^>]*)>/gi)]
  if (!found.length) return null
  const aligns = found.map(m => (/text-align\s*:\s*(left|center|right|justify)/i.exec(m[2]) || [])[1] || null)
  return aligns.every(a => a && a === aligns[0]) ? aligns[0].toLowerCase() : null
}

// One line's words as HTML: **bold** and [words](address) (the address
// through link(): a link it refuses keeps only its words).
function inlineHtml(text, link) {
  const out = []
  let last = 0
  const re = /\[([^\]\n]+)\]\(([^)\n]+)\)/g
  let m
  const bold = s => esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  while ((m = re.exec(text))) {
    out.push(bold(text.slice(last, m.index)))
    const href = link ? link(m[2]) : null
    out.push(href ? '<a href="' + esc(href) + '">' + bold(m[1]) + '</a>' : bold(m[1]))
    last = m.index + m[0].length
  }
  out.push(bold(text.slice(last)))
  return out.join('').replace(/\*\*/g, '')
}

/**
 * Pepper's rich text as HTML the website's text block takes: paragraphs
 * (a line break inside one is <br>), #, ## and ### headings (h1, h2, h3;
 * h1: false makes # an h2, for a field that had none), --- alone for a line
 * across (hr), - or 1. lists, **bold** and links; a line starting with \
 * is words (the \ taken off). link(address) -> the address to draw or null;
 * align: the alignment every paragraph and heading gets (the field's own).
 */
export function textToHtml(text, { link = null, align = null, h1 = true } = {}) {
  const style = align && align !== 'left' ? ' style="text-align: ' + align + '"' : ''
  const out = []
  for (const part of plainChars(text).split(/\n{2,}/)) {
    const lines = part.split('\n').map(l => l.trim()).filter(Boolean)
    if (!lines.length) continue
    if (lines.every(l => /^[-*\u2022]\s+/.test(l))) {
      out.push('<ul>' + lines.map(l => '<li><p>' + inlineHtml(l.replace(/^[-*\u2022]\s+/, ''), link) + '</p></li>').join('') + '</ul>')
    } else if (lines.every(l => /^\d{1,3}[.)]\s+/.test(l))) {
      out.push('<ol>' + lines.map(l => '<li><p>' + inlineHtml(l.replace(/^\d{1,3}[.)]\s+/, ''), link) + '</p></li>').join('') + '</ol>')
    } else if (lines.length === 1 && /^-{3,}$/.test(lines[0])) {
      out.push('<hr>')
    } else if (lines.length === 1 && /^#{1,3}\s+/.test(lines[0])) {
      const level = /^#+/.exec(lines[0])[0].length
      const tag = 'h' + (level === 1 && !h1 ? 2 : level)
      out.push('<' + tag + style + '>' + inlineHtml(lines[0].replace(/^#{1,3}\s+/, ''), link) + '</' + tag + '>')
    } else {
      out.push('<p' + style + '>' + lines.map(l => inlineHtml(l.replace(/^\\(?=[-#*\u2022\d])/, ''), link)).join('<br>') + '</p>')
    }
  }
  return out.join('')
}

// ── A block's design as Pepper's settings ───────────────────

/** A block's design (data.design) as Pepper's style settings. */
export function designSettings(design) {
  const d = normaliseDesign(design)
  const out = {}
  if (d.scheme) out.scheme = d.scheme
  if (d.bg?.type === 'colour') Object.assign(out, { background: 'colour', background_colour: d.bg.colour })
  if (d.bg?.type === 'gradient') Object.assign(out, { background: 'gradient', gradient_from: d.bg.from, gradient_to: d.bg.to, gradient_angle: String(d.bg.angle) })
  if (d.bg?.type === 'image') Object.assign(out, { background: 'picture', background_picture: '(a picture)', picture_shade: String(d.bg.overlay?.opacity ?? 0) })
  if (d.space?.top != null) out.space_above = String(d.space.top)
  if (d.space?.bottom != null) out.space_below = String(d.space.bottom)
  if (d.space?.mobile?.top != null) out.space_above_phone = String(d.space.mobile.top)
  if (d.space?.mobile?.bottom != null) out.space_below_phone = String(d.space.mobile.bottom)
  if (d.visibility) out.show_on = d.visibility.devices[0] === 'mobile' ? 'phone' : 'desktop'
  const c = d.colours || {}
  for (const [k, name] of [['heading', 'heading_colour'], ['text', 'text_colour'], ['link', 'link_colour'], ['card', 'card_colour']]) if (c[k]) out[name] = c[k]
  if (c.button?.bg) out.button_colour = c.button.bg
  if (c.button?.fg) out.button_words_colour = c.button.fg
  const t = d.type || {}
  if (t.heading?.font) out.heading_font = t.heading.font
  if (t.heading?.size) out.heading_size = t.heading.size
  if (t.heading?.weight) out.heading_weight = String(t.heading.weight)
  if (t.heading?.case) out.heading_case = t.heading.case
  if (t.text?.font) out.text_font = t.text.font
  if (t.text?.size) out.text_size = t.text.size
  const b = d.box || {}
  if (b.border) Object.assign(out, { border: String(b.border.width), border_colour: b.border.colour })
  if (b.radius) out.corners = b.radius
  if (b.shadow) out.shadow = b.shadow
  if (b.width) out.width = b.width
  if (b.min_height) out.min_height = b.min_height
  return out
}

// ── Walking the page ────────────────────────────────────────

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const arr = v => (Array.isArray(v) ? v : [])
const str = v => (typeof v === 'string' ? v : v == null ? '' : String(v))
const oneLine = s => plainChars(s).replace(/\s+/g, ' ').trim()

function slotsOf(b) {
  const f = SLOT_FIELD[b?.type]
  return f && Array.isArray(b.data?.[f]) ? b.data[f] : []
}

// Every block depth first: fn(block, { parent, slot, list, index }).
function walk(blocks, fn, parent = null, slot = 0) {
  arr(blocks).forEach((b, index, list) => {
    if (!isObj(b)) return
    fn(b, { parent, slot, list, index })
    slotsOf(b).forEach((s, i) => walk(s?.blocks, fn, b, i + 1))
  })
}

// Where a block is: { block, list, index, parent, slot } or null.
function locate(blocks, id) {
  let hit = null
  walk(blocks, (b, at) => { if (!hit && b.id === id) hit = { block: b, ...at } })
  return hit
}

function descendants(b) {
  const out = new Set()
  slotsOf(b).forEach(s => walk(s?.blocks, x => out.add(x.id)))
  return out
}

function countBlocks(blocks) {
  let n = 0
  walk(blocks, () => { n++ })
  return n
}

// Every string in a value (a block's data), tags taken out of HTML.
function stringsIn(v, out = []) {
  if (typeof v === 'string') out.push(/<[a-z]/i.test(v) ? htmlToText(v) : v)
  else if (Array.isArray(v)) v.forEach(x => stringsIn(x, out))
  else if (isObj(v)) Object.values(v).forEach(x => stringsIn(x, out))
  return out
}

/** A block as the notes name it: its own name, else its type and heading. */
export function blockTitle(b) {
  const name = oneLine(b?.name)
  if (name) return name
  const type = (Object.hasOwn(TYPES, b?.type) ? TYPES[b.type] : [typeof b?.type === 'string' && b.type ? b.type : 'Block'])[0]
  const heading = oneLine(b?.data?.heading || b?.data?.eyebrow || '')
  return heading ? type + ' "' + clip(heading, 30) + '"' : type
}

// ── The page as the model reads it ──────────────────────────

const PICTURE_SET = '(a picture)'

function fieldValue(f, v, input, data) {
  switch (f.kind) {
    case 'line': case 'words': return str(v)
    case 'accent': return accentText(data?.[f.html]) || str(v)
    case 'rich': return htmlToText(v)
    case 'choice': return v == null ? '' : String(v)
    case 'flag': return v ? 'yes' : 'no'
    case 'picture': return !v ? '' : (input.pictureRefs.get(str(v)) || PICTURE_SET)
    case 'menu': return !v ? '' : (input.menuRefs.get(str(v)) || '')
    case 'buttons': return arr(v).map(b => ({ title: str(b?.text), link: str(b?.link), style: b?.style === 'secondary' ? 'secondary' : 'primary' }))
    default: return v
  }
}

function blockFields(b, input) {
  const fields = PAGE_FIELDS[b.type]
  if (!fields) return null
  const out = {}
  for (const [name, f] of Object.entries(fields)) {
    if (f.kind === 'items') {
      out[name] = arr(b.data?.[name]).map(it => ({ title: str(it?.[f.title]), ...(f.text ? { text: str(it?.[f.text]) } : {}) }))
    } else if (f.kind === 'phrases') {
      out[name] = arr(b.data?.[name]).map(p => ({ title: str(p) }))
    } else if (name === 'count') {
      out.count = String(slotsOf(b).length)
    } else {
      const v = fieldValue(f, b.data?.[name], input, b.data)
      if (v !== '' && !(Array.isArray(v) && !v.length)) out[name] = v
    }
  }
  return out
}

/**
 * The page for the model, and what applyPageAnswer() needs to read the
 * answer back.
 *   blocks: the draft as the editor sent it (the save's shape)
 *   ctx: {
 *     scope: 'page' | 'block', blockId (for 'block'),
 *     page: { name, kind: 'home' | 'location' | 'page' | 'modal', path },
 *     brand, locations: [{ name, address, phone, email }],
 *     pictures: [{ url, filename, alt, width, height }] (newest first),
 *     menus: [{ id, name }], paths: [site paths: '/', '/p/about', ...],
 *     modals: [pop-up slugs], hidden: [block types not offered on this page],
 *     customFonts: [the group's own font names], colours: siteColours(config),
 *   }
 * -> { data, input } or { error: 'block' | 'too_big' }
 */
export function pageView(blocks, ctx = {}) {
  const scope = ctx.scope === 'block' ? 'block' : 'page'
  const pictures = arr(ctx.pictures).filter(p => p && typeof p.url === 'string' && p.url).slice(0, PAGE_LIMITS.pictures)
  const menus = arr(ctx.menus).filter(m => m && m.id).slice(0, PAGE_LIMITS.menus)
  const input = {
    scope,
    target: null,
    refs: new Map(),          // ref -> block id
    pictures: new Map(),      // ref -> { url, alt }
    pictureRefs: new Map(),   // url -> ref
    menus: new Map(),         // ref -> menu id
    menuRefs: new Map(),      // menu id -> ref
    paths: new Set(['/', ...arr(ctx.paths).map(p => str(p).replace(/\/+$/, '') || '/')]),
    modals: new Set(arr(ctx.modals).map(str).filter(Boolean)),
    hidden: new Set(arr(ctx.hidden).map(str)),
    customFonts: new Set(arr(ctx.customFonts).map(str).filter(Boolean)),
    colours: ctx.colours || null,
    facts: null,
    fixed: new Set(),         // ids of blocks whose rich text Pepper may not write
    knownHrefs: new Set(),    // links already on the page (buttons, rich text), kept as they are
  }
  {
    const all = JSON.stringify(blocks || [])
    for (const m of all.matchAll(/"link":"((?:[^"\\]|\\.)*)"/g)) {
      const h = siteLink(JSON.parse('"' + m[1] + '"'))
      if (h) input.knownHrefs.add(h)
    }
    for (const m of all.matchAll(/href=\\"([^"\\]*)\\"/g)) {
      const h = siteLink(decodeAll(m[1]))
      if (h) input.knownHrefs.add(h)
    }
  }
  pictures.forEach((p, i) => {
    const ref = 'm' + (i + 1)
    input.pictures.set(ref, { url: p.url, alt: oneLine(p.alt) })
    if (!input.pictureRefs.has(p.url)) input.pictureRefs.set(p.url, ref)
  })
  menus.forEach((m, i) => {
    const ref = 'u' + (i + 1)
    input.menus.set(ref, str(m.id))
    input.menuRefs.set(str(m.id), ref)
  })

  const view = []
  const idRef = new Map()
  let n = 0
  walk(blocks, b => { const ref = 'b' + (++n); input.refs.set(ref, b.id); idRef.set(b.id, ref) })
  if (scope === 'block') {
    if (!ctx.blockId || !idRef.has(ctx.blockId)) return { error: 'block' }
    input.target = ctx.blockId
  }
  const locked = lockedIds(blocks)
  walk(blocks, (b, at) => {
    const v = { ref: idRef.get(b.id), type: b.type }
    if (b.name) v.name = oneLine(b.name)
    if (at.parent) { v.inside = idRef.get(at.parent.id); v.slot = at.slot }
    if (locked.has(b.id)) v.locked = true
    if (b.hidden) v.hidden = true
    const anchor = resolveBlockAnchor(b.type, b.data)
    if (anchor) v.anchor = '#' + anchor
    if (CONTAINERS.has(b.type)) v.slots = slotsOf(b).length
    const fields = blockFields(b, input)
    if (fields) v.fields = fields
    const rich = Object.entries(PAGE_FIELDS[b.type] || {}).filter(([, f]) => f.kind === 'rich').map(([k]) => k)
    if (rich.some(k => richFixed(b.data?.[k]))) {
      input.fixed.add(b.id)
      v.fixed = rich.filter(k => richFixed(b.data?.[k]))
    }
    if (!UNSTYLED_BLOCKS.has(b.type)) {
      const s = designSettings(b.data?.design)
      if (s.background_picture) s.background_picture = input.pictureRefs.get(normaliseDesign(b.data?.design).bg?.image_url) || PICTURE_SET
      if (Object.keys(s).length) v.style = s
      const own = OWN_FONTS[b.type] || {}
      for (const [setting, key] of Object.entries(own)) if (b.data?.[key]) (v.style ||= {})[setting] = str(b.data[key])
    }
    view.push(v)
  })

  // What a fact may be: anything on the page now, the group's own details.
  const texts = []
  walk(blocks, b => stringsIn(b.data, texts))
  const site = {
    brand: oneLine(ctx.brand),
    locations: arr(ctx.locations).map(l => ({
      name: oneLine(l?.name), address: oneLine(l?.address), phone: oneLine(l?.phone), email: oneLine(l?.email),
    })),
  }
  texts.push(site.brand, ...site.locations.flatMap(l => [l.name, l.address, l.phone, l.email]))
  input.facts = factSet(texts)
  input.pageText = texts.join('\n')

  const page = isObj(ctx.page) ? ctx.page : {}
  const data = {
    page: { name: oneLine(page.name), kind: str(page.kind) || 'page', path: str(page.path) },
    site,
    blocks: view,
    scope,
    ...(scope === 'block' ? { block: idRef.get(input.target) } : {}),
    can_add: ADDABLE_TYPES.filter(t => !input.hidden.has(t)),
    pictures: [...input.pictures.entries()].map(([ref], i) => ({
      ref, name: oneLine(pictures[i].filename), alt: oneLine(pictures[i].alt),
      ...(pictures[i].width && pictures[i].height ? { shape: pictures[i].width + 'x' + pictures[i].height } : {}),
    })),
    menus: menus.map((m, i) => ({ ref: 'u' + (i + 1), name: oneLine(m.name) })),
    links: [...input.paths, ...[...input.modals].map(s => '#modal/' + s)],
    fonts: [...input.customFonts],
  }
  if (JSON.stringify(data).length > PAGE_LIMITS.viewChars) return { error: 'too_big' }
  return { data, input }
}

// ── The answer into the page ────────────────────────────────

function notesList() {
  const list = [], seen = new Set()
  return {
    add(text) { if (text && !seen.has(text)) { seen.add(text); list.push(text) } },
    list,
  }
}

/**
 * Pepper's answer into a copy of the page (see the file's header).
 *   blocks: the draft as sent (never changed); answer: { say, ops };
 *   input: pageView()'s; ctx: { brief, claims (claimWords()), newId () -> id }
 * -> { blocks, changed: [{ block, what, title }], notes, pictures:
 *      [{ block, field, describe }], say }
 *    or { error: 'locked' | 'nothing', notes, say }
 */
export function applyPageAnswer(blocks, answer, input, ctx = {}) {
  const tree = structuredClone(arr(blocks))
  const notes = notesList()
  const changed = new Map()            // id -> Set of 'added' | 'moved' | 'changed'
  const removed = []                   // { block, title }
  const pictures = []
  const refs = new Map(input.refs)
  const locked = lockedIds(blocks)
  const brief = str(ctx.brief)
  const newId = typeof ctx.newId === 'function' ? ctx.newId : () => Math.random().toString(36).slice(2)
  const say = clip(oneLine(answer?.say), PAGE_LIMITS.say)
  const briefFacts = factSet([brief])
  let ops = arr(answer?.ops).filter(isObj)
  if (ops.length > PAGE_LIMITS.ops) {
    notes.add(ASSISTANT_NAME + ' gave more changes than one answer can hold, so the last ' + (ops.length - PAGE_LIMITS.ops) + ' were left out.')
    ops = ops.slice(0, PAGE_LIMITS.ops)
  }

  // Anchors a link may name: the page's, and those of blocks added now.
  const anchors = new Set()
  walk(tree, b => { const a = resolveBlockAnchor(b.type, b.data); if (a) anchors.add(a) })
  for (const op of ops) if (op.do === 'add' && ANCHOR_FALLBACK[op.type]) anchors.add(ANCHOR_FALLBACK[op.type])

  const mark = (id, what) => {
    const s = changed.get(id) || new Set()
    if (!s.has('added')) s.add(what)
    changed.set(id, s)
  }
  const inScope = id => {
    if (input.scope !== 'block') return true
    if (id === input.target) return true
    const t = locate(tree, input.target)
    return !!t && descendants(t.block).has(id)
  }
  const scopeNote = () => notes.add(ASSISTANT_NAME + ' changed only the block you picked. Ask about the whole page to change more.')

  // ── Words, links and pictures ──

  function linkFor(raw) {
    const href = siteLink(raw)
    if (!href) return null
    if (input.knownHrefs.has(href)) return href
    if (href.startsWith('#modal/')) return input.modals.has(href.slice(7).split(':')[0]) ? href : null
    if (href.startsWith('#')) return anchors.has(sanitizeAnchorId(href.slice(1))) ? href : null
    if (href.startsWith('/')) {
      const path = href.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
      return input.paths.has(path) ? href : null
    }
    // An address, an email or a phone number: only one already known, as
    // what it is (a web address by its own host, never a number inside it).
    const known = k => input.facts.has(k) || briefFacts.has(k)
    const kind = /^tel:/i.test(href) ? 'tel:' : /^mailto:/i.test(href) ? 'mail:' : /^https?:\/\//i.test(href) ? 'web:' : null
    if (!kind || (kind === 'mail:' && href.includes('?'))) return null
    const keys = factTokens(href).map(t => t.key).filter(k => k.startsWith(kind))
    const host = kind === 'web:' && /^https?:\/\/([^/?#:]+)/i.exec(href)
    if (host) keys.push('web:' + host[1].toLowerCase().replace(/^www\./, ''))
    return keys.some(known) ? href : null
  }

  // Every number in v is on the page or in the brief (a stamp's years).
  function numbersKnown(v) {
    const known = (input.pageText || '') + '\n' + brief
    return (v.match(/\d+/g) || []).every(n => new RegExp('(^|\\D)' + n + '(\\D|$)').test(known))
  }

  // A list's items as Pepper sent them, to the list's most (a note past it).
  function listItems(raw, max, where) {
    const all = arr(raw)
    if (all.length > max) notes.add(where + ': only the first ' + max + ' were kept.')
    return all.slice(0, max)
  }
  // An item's own words: the old item with the same words, else the one in its
  // place (Fix the spelling keeps the order), else none.
  function ownItem(old, i, wordsOf, same, keyOf = wordsOf) {
    const match = old.find(x => keyOf(x) === same) ?? old[i]
    return match == null ? '' : wordsOf(match)
  }

  // Why words can't go in (a note), or null.
  function wordsProblem(text, own, where) {
    const known = input.facts
    for (const t of factTokens(text)) {
      const host = t.key.startsWith('web:') ? 'web:' + t.key.slice(4).split(/[/?#:]/)[0] : null
      if (known.has(t.key) || briefFacts.has(t.key) || (host && (known.has(host) || briefFacts.has(host)))) continue
      return where + ' kept its own words: ' + ASSISTANT_NAME + '\'s named ' + t.key.replace(/^(web|mail|tel):/, '')
        + ', which isn\'t on this page, in your group\'s details or in what you asked.'
    }
    const claims = newClaims(text, { had: [own, brief], ...(ctx.claims ? { claims: ctx.claims } : {}) })
    if (claims.length) {
      return where + ' kept its own words: ' + ASSISTANT_NAME + '\'s said "' + claims[0]
        + '", an allergen or diet claim that wasn\'t there or in what you asked.'
    }
    return null
  }

  // A picture field's answer: { url } to set, { none }, { want }, or null (no change / refused).
  function pictureFor(text, block, field, where) {
    const v = oneLine(text)
    if (!v || v === PICTURE_SET) return null
    if (/^none$/i.test(v)) return { none: true }
    const want = /^new\s*:\s*(.*)$/i.exec(v)
    if (want) {
      const describe = clip(want[1].trim(), PAGE_LIMITS.describe)
      if (!describe) return null
      pictures.push({ block: block.id, field, describe })
      return { want: true }
    }
    const pic = input.pictures.get(v)
    if (!pic) {
      notes.add(where + ': ' + ASSISTANT_NAME + ' named a picture that isn\'t in Media, so it was left as it was.')
      return null
    }
    return { url: pic.url, alt: pic.alt }
  }

  // ── Fields ──

  function setFields(block, fields, isNew) {
    const defs = PAGE_FIELDS[block.type]
    // A block Pepper adds is named as new: its default heading isn't the person's.
    const title = isNew ? 'The new ' + (Object.hasOwn(TYPES, block.type) ? TYPES[block.type][0] : 'block') + ' block' : blockTitle(block)
    if (!defs) {
      if (arr(fields).length) notes.add(title + ' has nothing ' + ASSISTANT_NAME + ' can write: change it in its settings.')
      return
    }
    if (!isObj(block.data)) block.data = {}
    const d = block.data
    let unknown = false
    // A Columns block's count first: which ratios it takes depends on it.
    const ordered = arr(fields).filter(isObj).sort((a, b) => (b.name === 'count') - (a.name === 'count'))
    for (const f of ordered) {
      if (!isObj(f)) continue
      const name = str(f.name)
      const def = Object.hasOwn(defs, name) ? defs[name] : null
      if (!def) { unknown = true; continue }
      const where = title + '\'s ' + fieldWords(name)
      const text = str(f.text)
      switch (def.kind) {
        case 'line': {
          const v = oneLine(text)
          if (v.length > def.max) { notes.add(where + ' kept its own words: ' + ASSISTANT_NAME + '\'s were too long.'); break }
          if (name === 'stamp_number' && v && !numbersKnown(v)) {
            notes.add(where + ' was left as it was: ' + ASSISTANT_NAME + '\'s number isn\'t on this page or in what you asked.')
            break
          }
          const problem = v && wordsProblem(v, str(d[name]), where)
          if (problem) { notes.add(problem); break }
          d[name] = v
          break
        }
        case 'accent': {
          if (!isNew && accentFixed(d[def.html])) {
            notes.add(where + ' kept its own words: it has a star or a special character ' + ASSISTANT_NAME + ' can\'t keep.')
            break
          }
          const { html, plain, text: words } = accentHtml(text)
          // The same words as now (an answer that echoes the heading): no change.
          if (words === (accentText(d[def.html]) || str(d[name]))) break
          if (plain.length > def.max) { notes.add(where + ' kept its own words: ' + ASSISTANT_NAME + '\'s were too long.'); break }
          const problem = plain && wordsProblem(plain, accentText(d[def.html]).replace(/\*/g, '') || str(d[name]), where)
          if (problem) { notes.add(problem); break }
          d[name] = plain
          d[def.html] = html
          break
        }
        case 'words': {
          const v = plainChars(text).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
          if (v.length > def.max) { notes.add(where + ' kept its own words: ' + ASSISTANT_NAME + '\'s were too long.'); break }
          const problem = v && wordsProblem(v, str(d[name]), where)
          if (problem) { notes.add(problem); break }
          d[name] = v
          break
        }
        case 'rich': {
          if (!isNew && input.fixed.has(block.id) && richFixed(d[name])) {
            notes.add(where + ' kept its own words: it has formatting ' + ASSISTANT_NAME + ' can\'t keep (underlining, a quote, a picture or a table).')
            break
          }
          const plain = plainChars(text).trim()
          if (plain.length > def.max) { notes.add(where + ' kept its own words: ' + ASSISTANT_NAME + '\'s were too long.'); break }
          // A link's address is checked as a link (linkFor()), its words as words.
          const shown = plain.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, '$1')
          const problem = plain && wordsProblem(shown, htmlToText(d[name]), where)
          if (problem) { notes.add(problem); break }
          let dropped = false
          const html = textToHtml(plain, { align: richAlign(d[name]), h1: /<h1\b/i.test(str(d[name])), link: raw => { const h = linkFor(raw); if (!h) dropped = true; return h } })
          if (dropped) notes.add(where + ': a link ' + ASSISTANT_NAME + ' wrote goes nowhere on your site, so only its words were kept.')
          d[name] = html || '<p></p>'
          break
        }
        case 'choice': {
          const v = oneLine(text)
          if (!def.values.includes(v)) { unknown = true; break }
          if (name === 'count') { setCount(block, Number(v), isNew, title); break }
          if (name === 'ratio' && block.type === 'columns') {
            const ok = (COLUMN_RATIOS[slotsOf(block).length] || []).some(r => r.value === v)
            if (!ok) { unknown = true; break }
          }
          d[name] = def.number ? Number(v) : v
          break
        }
        case 'flag': {
          const v = oneLine(text).toLowerCase()
          if (v === 'yes' || v === 'true') d[name] = true
          else if (v === 'no' || v === 'false') d[name] = false
          else unknown = true
          break
        }
        case 'picture': {
          const p = pictureFor(text, block, name, where)
          if (!p) break
          if (p.none) d[name] = null
          if (p.url) {
            d[name] = p.url
            const altKey = name === 'url' ? 'alt' : name === 'image_url' && 'image_alt' in d ? 'image_alt' : null
            if (altKey && !oneLine(d[altKey]) && p.alt) d[altKey] = clip(p.alt, 200)
          }
          if (block.type === 'cta_strip' && name === 'image_url') d.visual = d.image_url ? 'image' : (d.visual === 'image' ? 'none' : d.visual)
          break
        }
        case 'menu': {
          const v = oneLine(text)
          if (!v) { d[name] = null; break }
          if (!input.menus.has(v)) { notes.add(where + ': ' + ASSISTANT_NAME + ' named a menu your group doesn\'t have, so it was left as it was.'); break }
          d[name] = input.menus.get(v)
          d.section_ids = []
          d.item_ids = []
          break
        }
        case 'buttons': {
          // A list changes as a whole (refuse() keeps every item as it was, so
          // none is lost to a check), each item checked against its own words
          // (ownItem()); a new block keeps only the items that pass, never its
          // template's.
          const old = arr(d[name])
          const items = listItems(f.items, def.max, where)
          const out = []
          let refused = false
          const refuse = why => { notes.add(why); if (!isNew) refused = true }
          for (let i = 0; i < items.length && !refused; i++) {
            const it = items[i]
            if (!isObj(it)) continue
            const words = oneLine(it.title)
            if (!words) continue
            if (words.length > 40) { refuse(where + (isNew ? ': a button\'s words were too long, so it was left out.' : ' were left as they were: a button\'s words were too long.')); continue }
            const own = ownItem(old, i, b => str(b?.text), words)
            const problem = wordsProblem(words, own, where)
            if (problem) { refuse(problem); continue }
            const link = linkFor(it.link)
            if (!link) {
              refuse(where + (isNew ? ': the button "' + clip(words, 30) + '" was left out: it goes nowhere on your site.'
                : ' were left as they were: the button "' + clip(words, 30) + '" goes nowhere on your site. Add it yourself with a link of your own.'))
              continue
            }
            out.push({ text: words, link, style: it.style === 'secondary' ? 'secondary' : 'primary' })
          }
          if (refused) break
          // A list that was there, all refused, stays; asked for none, none.
          if (isNew || out.length || !items.length) d[name] = out
          break
        }
        case 'items': {
          if (block.type === 'tabs') { setTabs(block, f.items, isNew, title); break }
          const old = arr(d[name])
          const items = listItems(f.items, def.max, where)
          const out = []
          let refused = false
          const refuse = why => { notes.add(why); if (!isNew) refused = true }
          for (let i = 0; i < items.length && !refused; i++) {
            const it = items[i]
            if (!isObj(it)) continue
            const q = oneLine(it.title)
            const a = plainChars(str(it.text)).replace(/[ \t]+/g, ' ').trim()
            if (!q) continue
            if (q.length > 200 || a.length > 1000) { refuse(where + (isNew ? ': one of ' + ASSISTANT_NAME + '\'s was too long, so it was left out.' : ' were left as they were: one of ' + ASSISTANT_NAME + '\'s was too long.')); continue }
            const own = ownItem(old, i, x => str(x?.[def.title]) + '\n' + str(x?.[def.text]), q, x => str(x?.[def.title]))
            const problem = wordsProblem(q + '\n' + a.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, '$1'), own, where)
            if (problem) { refuse(problem); continue }
            const answerText = a.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, (m, w, u) => {
              const h = linkFor(u)
              if (!h) notes.add(where + ': a link ' + ASSISTANT_NAME + ' wrote goes nowhere on your site, so only its words were kept.')
              return h ? '[' + w + '](' + h + ')' : w
            })
            out.push({ [def.title]: q, [def.text]: answerText })
          }
          if (refused) break
          if (isNew || out.length || !items.length) d[name] = out
          break
        }
        case 'phrases': {
          const old = arr(d[name])
          const items = listItems(f.items, def.max, where)
          const out = []
          let refused = false
          const refuse = why => { notes.add(why); if (!isNew) refused = true }
          for (let i = 0; i < items.length && !refused; i++) {
            const it = items[i]
            const ph = oneLine(isObj(it) ? it.title : it)
            if (!ph) continue
            if (ph.length > def.each) { refuse(where + (isNew ? ': one of ' + ASSISTANT_NAME + '\'s was too long, so it was left out.' : ' were left as they were: one of ' + ASSISTANT_NAME + '\'s was too long.')); continue }
            const own = ownItem(old, i, x => str(isObj(x) ? x.text : x), ph)
            const problem = wordsProblem(ph, own, where)
            if (problem) { refuse(problem); continue }
            out.push(ph)
          }
          if (refused) break
          // Scrolling words need some: none that pass keeps the ones there.
          if (out.length) d[name] = out
          break
        }
        default: unknown = true
      }
    }
    if (unknown) notes.add(title + ': some of ' + ASSISTANT_NAME + '\'s settings aren\'t ones this block takes, so they were left out.')
  }

  // A Columns block's number of columns: only when Pepper adds it, or to add empty columns.
  function setCount(block, count, isNew, title) {
    const cols = block.data.columns = arr(block.data.columns)
    if (count > cols.length) {
      while (cols.length < count) cols.push({ id: newId(), blocks: [] })
    } else if (count < cols.length) {
      if (!isNew && cols.slice(count).some(c => arr(c.blocks).length)) {
        notes.add(title + ' kept its columns: taking one out would take out the blocks in it.')
        return
      }
      cols.length = count
    }
    if (block.data.ratio && !(COLUMN_RATIOS[cols.length] || []).some(r => r.value === block.data.ratio)) delete block.data.ratio
  }

  // Tabs: labels for the tabs there are; more tabs only when Pepper adds the block, or empty ones.
  function setTabs(block, list, isNew, title) {
    const labels = arr(list).map(it => oneLine(isObj(it) ? it.title : it)).filter(Boolean).slice(0, 6)
    if (!labels.length) return
    const tabs = block.data.tabs = arr(block.data.tabs)
    labels.forEach((label, i) => {
      const problem = wordsProblem(label, str(tabs[i]?.label), title + '\'s tab')
      if (problem) { notes.add(problem); return }
      if (label.length > 40) return
      if (tabs[i]) tabs[i].label = label
      else tabs.push({ id: newId(), label, anchor: '', blocks: [] })
    })
    if (labels.length < tabs.length) {
      if (!isNew && tabs.slice(labels.length).some(t => arr(t.blocks).length)) {
        notes.add(title + ' kept its tabs: taking one out would take out the blocks in it.')
      } else if (tabs.length > 2 || labels.length >= 2) {
        tabs.length = Math.max(2, labels.length)
      }
    }
  }

  // ── Style ──

  function fontOk(v) {
    return Object.hasOwn(THEME_FONT_VARS, v) || isGoogleFont(v) || input.customFonts.has(v)
  }

  function setStyle(block, settings) {
    if (!arr(settings).length) return
    const title = blockTitle(block)
    if (UNSTYLED_BLOCKS.has(block.type)) { notes.add(title + ' takes its look from the site\'s header and footer settings.'); return }
    const was = JSON.stringify(block.data.design ?? null)
    const d = structuredClone(isObj(block.data.design) ? block.data.design : {})
    const own = OWN_FONTS[block.type] || {}
    let bad = false
    const colour = v => (v === 'theme' ? 'theme' : colourValue(v))
    for (const s of arr(settings)) {
      if (!isObj(s)) continue
      const name = str(s.name), v = oneLine(s.value)
      const def = Object.hasOwn(STYLE_SETTINGS, name) ? STYLE_SETTINGS[name] : null
      if (!def || (def.values && !def.values.includes(v))) { bad = true; continue }
      switch (name) {
        case 'scheme': if (v === 'theme') delete d.scheme; else d.scheme = v; break
        case 'background':
          if (v === 'none') delete d.bg
          else if (v === 'colour' && d.bg?.type !== 'colour') d.bg = { type: 'colour', colour: 'surface' }
          else if (v === 'gradient' && d.bg?.type !== 'gradient') d.bg = { ...DEFAULT_GRADIENT }
          else if (v === 'picture' && d.bg?.type !== 'image' && !arr(settings).some(x => x?.name === 'background_picture')) bad = true
          break
        case 'background_colour': { const c = colourValue(v); if (c) d.bg = { type: 'colour', colour: c }; else bad = true; break }
        case 'gradient_from': case 'gradient_to': {
          const c = colourValue(v)
          if (!c) { bad = true; break }
          d.bg = d.bg?.type === 'gradient' ? { ...d.bg } : { ...DEFAULT_GRADIENT }
          d.bg[name === 'gradient_from' ? 'from' : 'to'] = c
          break
        }
        case 'gradient_angle':
          d.bg = d.bg?.type === 'gradient' ? { ...d.bg } : { ...DEFAULT_GRADIENT }
          d.bg.angle = Number(v)
          break
        case 'background_picture': {
          const p = pictureFor(v, block, 'background', title + '\'s background')
          if (!p) break
          if (p.none) { if (d.bg?.type === 'image') delete d.bg; break }
          if (p.url) d.bg = { type: 'image', image_url: p.url, focal: [0.5, 0.5], overlay: d.bg?.type === 'image' && d.bg.overlay ? d.bg.overlay : { ...DEFAULT_SHADE } }
          break
        }
        case 'picture_shade': {
          if (d.bg?.type !== 'image') break
          const o = Number(v)
          d.bg = { ...d.bg }
          if (o > 0) d.bg.overlay = { colour: '#000000', opacity: o }
          else delete d.bg.overlay
          break
        }
        case 'space_above': case 'space_below': case 'space_above_phone': case 'space_below_phone': {
          const key = name.includes('above') ? 'top' : 'bottom'
          const space = d.space = isObj(d.space) ? { ...d.space } : {}
          const at = name.endsWith('_phone') ? (space.mobile = isObj(space.mobile) ? { ...space.mobile } : {}) : space
          if (v === 'theme') delete at[key]; else at[key] = Number(v)
          break
        }
        case 'show_on':
          if (v === 'both') delete d.visibility
          else d.visibility = { devices: [v === 'phone' ? 'mobile' : 'desktop'] }
          break
        case 'heading_colour': case 'text_colour': case 'link_colour': case 'card_colour': {
          const c = colour(v)
          if (!c) { bad = true; break }
          const key = name.replace('_colour', '')
          d.colours = isObj(d.colours) ? { ...d.colours } : {}
          if (c === 'theme') delete d.colours[key]; else d.colours[key] = c
          break
        }
        case 'button_colour': case 'button_words_colour': {
          const c = colour(v)
          if (!c) { bad = true; break }
          d.colours = isObj(d.colours) ? { ...d.colours } : {}
          const b = d.colours.button = isObj(d.colours.button) ? { ...d.colours.button } : {}
          const key = name === 'button_colour' ? 'bg' : 'fg'
          if (c === 'theme') delete b[key]; else b[key] = c
          break
        }
        case 'heading_font': case 'text_font': {
          if (v !== 'theme' && !fontOk(v)) { bad = true; break }
          if (OWN_FONT_BLOCKS.has(block.type)) {
            const key = own[name]
            if (!key) { bad = true; break }
            block.data[key] = v === 'theme' ? '' : v
            break
          }
          d.type = isObj(d.type) ? { ...d.type } : {}
          const part = name === 'heading_font' ? 'heading' : 'text'
          const t = d.type[part] = isObj(d.type[part]) ? { ...d.type[part] } : {}
          if (v === 'theme') delete t.font; else t.font = v
          break
        }
        case 'heading_size': case 'heading_weight': case 'heading_case': case 'text_size': {
          const part = name.startsWith('heading') ? 'heading' : 'text'
          const key = name.split('_')[1]
          d.type = isObj(d.type) ? { ...d.type } : {}
          const t = d.type[part] = isObj(d.type[part]) ? { ...d.type[part] } : {}
          if (v === 'theme') delete t[key]; else t[key] = key === 'weight' ? Number(v) : v
          break
        }
        case 'border': {
          d.box = isObj(d.box) ? { ...d.box } : {}
          const w = Number(v)
          if (w > 0) d.box.border = { width: w, colour: d.box.border?.colour || 'border' }
          else delete d.box.border
          break
        }
        case 'border_colour': {
          const c = colourValue(v)
          if (!c) { bad = true; break }
          d.box = isObj(d.box) ? { ...d.box } : {}
          if (d.box.border) d.box.border = { ...d.box.border, colour: c }
          break
        }
        case 'corners': d.box = isObj(d.box) ? { ...d.box } : {}; if (v === 'theme') delete d.box.radius; else d.box.radius = v; break
        case 'shadow': d.box = isObj(d.box) ? { ...d.box } : {}; if (v === 'none') delete d.box.shadow; else d.box.shadow = v; break
        case 'width': d.box = isObj(d.box) ? { ...d.box } : {}; if (v === 'full') delete d.box.width; else d.box.width = v; break
        case 'min_height': d.box = isObj(d.box) ? { ...d.box } : {}; if (v === 'none') delete d.box.min_height; else d.box.min_height = v; break
        default: bad = true
      }
    }
    if (bad) notes.add(title + ': some of ' + ASSISTANT_NAME + '\'s style settings weren\'t ones this block takes, so they were left out.')
    const next = normaliseDesign(d)
    if (JSON.stringify(next) === JSON.stringify(normaliseDesign(block.data.design))) return
    block.data.design = next
    if (was !== JSON.stringify(next) && input.colours) {
      for (const c of designContrasts(next, input.colours, block.type)) {
        if (c.ratio < MIN_CONTRAST) {
          notes.add(title + ': the ' + c.what + ' may be hard to read on its background: ' + c.ratio.toFixed(1)
            + ' to 1 (aim for ' + MIN_CONTRAST + ' or more). Pick a darker or lighter colour under Look in its settings before you save.')
          break
        }
      }
    }
  }

  // ── Where a block goes ──

  // The list and index a block goes to, or null (a note says why).
  function place(op, moving) {
    let list = tree, container = null, slotNo = 0
    const into = oneLine(op.into)
    if (into) {
      const id = refs.get(into)
      const at = id && locate(tree, id)
      if (at && moving && (moving.id === at.block.id || descendants(moving).has(at.block.id))) { notes.add(ASSISTANT_NAME + ' tried to put a block inside itself, so that change was left out.'); return null }
      if (!at || !CONTAINERS.has(at.block.type)) { notes.add(ASSISTANT_NAME + ' tried to put a block into one that holds no blocks, so that change was left out.'); return null }
      if (moving && CONTAINERS.has(moving.type)) { notes.add(blockTitle(moving) + ' can\'t go inside another Columns or Tabs block.'); return null }
      if (locked.has(at.block.id)) { notes.add(blockTitle(at.block) + ' is locked, so nothing was put into it.'); return null }
      const slots = slotsOf(at.block)
      if (!slots.length) { notes.add(blockTitle(at.block) + ' has no columns or tabs to put a block into, so that change was left out.'); return null }
      slotNo = Number.isInteger(op.slot) && op.slot >= 1 && op.slot <= slots.length ? op.slot : 1
      const slot = slots[slotNo - 1]
      slot.blocks = arr(slot.blocks)
      list = slot.blocks
      container = at.block
    }
    if (input.scope === 'block' && !(container && (container.id === input.target || inScope(container.id)))) { scopeNote(); return null }
    const after = oneLine(op.after)
    let index
    if (after === 'start') {
      index = list === tree && list[0]?.type === 'header' ? 1 : 0
    } else if (after) {
      const id = refs.get(after)
      const i = list.findIndex(b => b.id === id)
      if (i < 0) {
        index = list.length
        if (list === tree && list[index - 1]?.type === 'footer') index--
      } else {
        index = i + 1
        if (list === tree && list[i]?.type === 'footer') index = i
      }
    } else {
      index = list.length
      if (list === tree && list[index - 1]?.type === 'footer') index--
    }
    return { list, index, container }
  }

  // ── The changes, one by one ──

  let adds = 0
  for (const op of ops) {
    const kind = op.do
    if (kind === 'add') {
      const type = oneLine(op.type)
      if (!ADDABLE.has(type) || input.hidden.has(type)) {
        const what = Object.hasOwn(TYPES, type) ? aOrAn(TYPES[type][0]) + ' block' : 'that kind of block'
        notes.add(input.hidden.has(type)
          ? ASSISTANT_NAME + ' can\'t add ' + what + ': it isn\'t offered on this page.'
          : ASSISTANT_NAME + ' can\'t add ' + what + ' here: add it yourself if you need it.')
        continue
      }
      if (adds >= PAGE_LIMITS.adds) { notes.add('Only ' + PAGE_LIMITS.adds + ' blocks can be added in one go.'); continue }
      if (countBlocks(tree) >= PAGE_LIMITS.blocks) { notes.add('The page has as many blocks as it can take.'); continue }
      const at = place(op, null)
      if (!at) continue
      if (at.container && CONTAINERS.has(type)) { notes.add('A Columns or Tabs block can\'t go inside another one.'); continue }
      const block = newBlockOf(type, newId)
      if (type === 'reviews_band') { block.data.source = 'db'; block.data.items = [] }
      at.list.splice(at.index, 0, block)
      adds++
      const ref = oneLine(op.ref)
      if (ref && !refs.has(ref)) refs.set(ref, block.id)
      setFields(block, op.fields, true)
      setStyle(block, op.style)
      mark(block.id, 'added')
      continue
    }
    const id = refs.get(oneLine(op.ref))
    const at = id && locate(tree, id)
    if (!at) {
      if (op.ref) notes.add(ASSISTANT_NAME + ' named a block that isn\'t on the page, so that change was left out.')
      continue
    }
    const b = at.block
    if (!inScope(b.id)) { scopeNote(); continue }
    if (locked.has(b.id)) { notes.add(blockTitle(b) + ' is locked, so ' + ASSISTANT_NAME + ' left it as it was.'); continue }
    if (kind === 'set') {
      const before = JSON.stringify(b)
      setFields(b, op.fields, changed.get(b.id)?.has('added'))
      setStyle(b, op.style)
      if (JSON.stringify(b) !== before) mark(b.id, 'changed')
      continue
    }
    if (PINNED.has(b.type)) { notes.add('The ' + TYPES[b.type][0].toLowerCase() + ' stays where it is: it is the site\'s own.'); continue }
    if ([...descendants(b)].some(x => locked.has(x))) { notes.add(blockTitle(b) + ' holds a locked block, so it stays where it is.'); continue }
    if (kind === 'remove') {
      at.list.splice(at.index, 1)
      if (changed.get(b.id)?.has('added')) changed.delete(b.id)
      else removed.push({ block: b.id, what: 'removed', title: blockTitle(b) })
      for (const x of descendants(b)) changed.delete(x)
      continue
    }
    if (kind === 'move') {
      const from = { list: at.list, index: at.index }
      from.list.splice(from.index, 1)
      const to = place(op, b)
      if (!to) { from.list.splice(from.index, 0, b); continue }
      to.list.splice(to.index, 0, b)
      if (to.list !== from.list || to.index !== from.index) mark(b.id, 'moved')
      continue
    }
    notes.add(ASSISTANT_NAME + ' gave a change this page doesn\'t take, so it was left out.')
  }

  // Pictures for blocks taken out again in the same answer go too.
  const live = new Set()
  walk(tree, b => live.add(b.id))
  const wanted = pictures.filter(p => live.has(p.block))

  if (lockedChanges(blocks, tree).length) return { error: 'locked', notes: notes.list, say }
  const list = [...changed.entries()].filter(([id]) => live.has(id)).map(([id, whats]) => {
    const b = locate(tree, id).block
    const what = whats.has('added') ? 'added' : whats.has('changed') ? 'changed' : 'moved'
    return { block: id, what, title: blockTitle(b) }
  })
  if (!list.length && !removed.length && !wanted.length) return { error: 'nothing', notes: notes.list, say }
  return { blocks: tree, changed: [...list, ...removed], notes: notes.list, pictures: wanted, say }
}
