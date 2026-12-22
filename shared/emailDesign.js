// shared/emailDesign.js (emails, public): the guest email block model
// (docs/claude/areas/emails.md; the email designer's spec 2.1 to 2.5).
//
// A design is one kind's blocks ({ v: 1, blocks }), stored beside its subject
// and preheader. The look is what every kind shares ({ v: 1, header, footer }).
// Every block is { id, type, data }, the page builder's tree shape: a section
// is type 'columns' with data.columns [{ id, blocks }] (SLOT_FIELD,
// shared/blockAnchors.js), so the website's blockTree.js works on it. This
// JSON is the only stored form: designToMjml() (emailMjml.js) draws it.
//
//   normaliseDesign(raw) / normaliseLook(raw)   the stored form: v 1 only,
//       unknown blocks and blocks out of place dropped, settings to their
//       allowed values, cut to LIMITS, rich text through cleanRichText().
//   designProblems(design, kind, { subject, preheader, brand, tenantId })
//   lookProblems(look, { brand, tenantId })
//       [{ level: 'error' | 'warning', code, message, where, block? }]: the
//       checks the designer runs as you type and the API runs on save,
//       preview and test. Errors refuse, warnings don't.
//   richText('Thanks, {guest_name}.\n\nSee you soon.')   a rich text tree for
//       the built-in designs.
//   lineTokens(text) / fillLine(text, values, defs)   a one-line box (subject,
//       preheader, heading, button label): fields as {key}, a brace itself as
//       {{ or }}.
//   COMMON_FIELDS, VENUE_FIELDS, kindFields(own, { venue }), LOOK_FIELDS,
//   commonValues(brand)   the fields every kind has; their values come from
//       the brand designToMjml() is given. venueValues(venue) the location
//       fields' values, which a venue kind's sender fills.
//
// A kinds file (shared/emails/<area>.js) imports this file, never the
// gathered shared/emails/index.js (rule 31).

import { cleanRichText, richTextParts, emptyDoc, FIELD_KEY, LINK_FIELD, absoluteUrl, fieldText, fieldOf } from './emailRichText.js'
import { typedLink } from './links.js'

export { emptyDoc }

export const DESIGN_VERSION = 1
export const FONT_STACK = 'Arial, Helvetica, sans-serif'
/**
 * The look's fonts (brand fonts, 22 Dec 2026): 'standard' draws every guest
 * email in FONT_STACK; 'brand' in the heading and body fonts of Brand &
 * theme (a Google font or the group's own), FONT_STACK behind them for the
 * email apps that load no fonts (emailMjml.js emailFonts()).
 */
export const LOOK_FONTS = Object.freeze(['standard', 'brand'])

export const BLOCK_TYPES = Object.freeze(['columns', 'heading', 'text', 'image', 'button', 'divider', 'spacer', 'details', 'logo', 'footer'])
/** What a column takes: never a section, the details or the footer. */
export const COLUMN_TYPES = Object.freeze(['heading', 'text', 'image', 'button', 'divider', 'spacer', 'logo'])
/** What the look's header and footer take: all but the details. */
export const LOOK_TYPES = Object.freeze(BLOCK_TYPES.filter(t => t !== 'details'))

export const BLOCK_LABELS = Object.freeze({
  columns: 'Section', heading: 'Heading', text: 'Text', image: 'Picture', button: 'Button', divider: 'Divider',
  spacer: 'Space', details: 'Details', logo: 'Logo', footer: 'Footer',
})

export const COLOUR_TOKENS = Object.freeze(['primary', 'accent', 'text', 'muted', 'border', 'card', 'outer'])
export const PADDING = Object.freeze({ none: 0, small: 12, medium: 24, large: 36 })
export const HEADING_SIZES = Object.freeze([26, 20, 16])
export const TEXT_SIZES = Object.freeze([15, 13])
export const LOGO_SIZES = Object.freeze([120, 160, 200])
export const SPACER_HEIGHTS = Object.freeze([8, 16, 24, 32, 48])
export const ALIGNS = Object.freeze(['left', 'center', 'right'])
export const IMAGE_WIDTH = Object.freeze({ min: 40, max: 600 })

export const LIMITS = Object.freeze({
  blocks: 40,          // in a design, counting the blocks in sections
  lookBlocks: 12,      // in each of the look's header and footer
  heading: 200,
  text: 2000,          // characters in a text or footer
  textNodes: 200,      // nodes in a text or footer
  buttonLabel: 60,
  alt: 200,
  subject: 200,
  preheader: 150,
  designBytes: 64 * 1024,
})

export const FIELD_TYPES = Object.freeze(['text', 'multiline', 'link'])

// ── Fields ──────────────────────────────────────────────────

/** Every kind's fields, filled from the brand (commonValues()). */
export const COMMON_FIELDS = Object.freeze([
  { key: 'brand', label: 'Brand name', type: 'text', example: 'Thai Garden', group: 'Business' },
  { key: 'legal_name', label: 'Legal business name', type: 'text', example: 'Thai Garden Ltd', group: 'Business' },
  { key: 'year', label: 'This year', type: 'text', example: '2026', group: 'Business' },
  { key: 'site_link', label: 'Website link', type: 'link', example: 'https://thaigarden.macaroonie.com', group: 'Business' },
  { key: 'privacy_link', label: 'Privacy policy link', type: 'link', example: 'https://thaigarden.macaroonie.com/p/privacy', group: 'Business', maybe_empty: true },
].map(Object.freeze))

/** A venue kind's location fields: its sender fills them. */
export const VENUE_FIELDS = Object.freeze([
  { key: 'venue_name', label: 'Location name', type: 'text', example: 'Covent Garden', group: 'Location' },
  { key: 'venue_address', label: 'Location address', type: 'multiline', example: '42 Long Acre, London WC2E 9LG', group: 'Location', maybe_empty: true },
  { key: 'venue_phone', label: 'Location phone', type: 'text', example: '+44 20 7946 0958', group: 'Location', maybe_empty: true },
  { key: 'venue_email', label: 'Location email', type: 'text', example: 'hello@example.com', group: 'Location', maybe_empty: true },
].map(Object.freeze))

/**
 * A venue kind's location values, the one rule for them: venue is { name,
 * address_line1, city, postcode, phone, email } (the venue's row with its
 * website_config's contact details; never the sender's settings in their place).
 */
export function venueValues(venue) {
  return {
    venue_name: String(venue?.name ?? ''),
    venue_address: [venue?.address_line1, venue?.city, venue?.postcode].filter(Boolean).join(', '),
    venue_phone: String(venue?.phone ?? ''),
    venue_email: String(venue?.email ?? ''),
  }
}

/** A kind's whole field list: its own, the location's (venue kinds), the common ones. */
export function kindFields(own, { venue = true } = {}) {
  return [...own, ...(venue ? VENUE_FIELDS : []), ...COMMON_FIELDS]
}

/**
 * The look's fields: it is shared by every kind, so the location's are
 * blank in a group-only kind's email and marked maybe_empty (their line goes).
 */
export const LOOK_FIELDS = Object.freeze([...VENUE_FIELDS.map(f => Object.freeze({ ...f, maybe_empty: true })), ...COMMON_FIELDS])

/**
 * Field definitions by key, in a map with no prototype: {constructor} or
 * {__proto__} is no field of any kind (read keys with fieldOf()). A later
 * field of the same key wins.
 */
export function fieldMap(fields) {
  return Object.assign(Object.create(null), Object.fromEntries((fields || []).map(f => [f.key, f])))
}

/**
 * The common fields' values from the brand designToMjml() is given:
 * { name, legal_name, origin, privacy_link, year }.
 */
export function commonValues(brand = {}) {
  const origin = /^https?:\/\/[^\s/]+$/i.test(String(brand?.origin ?? '').trim().replace(/\/+$/, ''))
    ? String(brand.origin).trim().replace(/\/+$/, '') : ''
  return {
    brand: String(brand?.name ?? ''),
    legal_name: String(brand?.legal_name || brand?.name || ''),
    year: String(brand?.year || new Date().getFullYear()),
    site_link: origin,
    privacy_link: absoluteUrl(brand?.privacy_link, origin),
  }
}

/** The colour tokens from Brand & theme (brandColours()): outer is the theme's surface, card white. */
export function tokenColours(colours = {}) {
  const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v ?? '')) ? String(v).toLowerCase() : d)
  return {
    primary: hex(colours.primary, '#630812'),
    accent: hex(colours.accent, '#f4a7b9'),
    text: hex(colours.text, '#1a1a1a'),
    muted: hex(colours.muted, '#666666'),
    border: hex(colours.border, '#e5e7eb'),
    card: '#ffffff',
    outer: hex(colours.surface, '#f9f6f1'),
  }
}

// ── Blocks ──────────────────────────────────────────────────

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'
const BLOCK_ID = /^[A-Za-z0-9_-]{1,40}$/

/** A block id: 8 random characters. */
export function newId() {
  const bytes = new Uint8Array(8)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, b => ID_CHARS[b % ID_CHARS.length]).join('')
}

/** Each block type's settings when it is added. */
export const BLOCK_DEFAULTS = Object.freeze({
  columns: () => ({ columns: [{ id: newId(), blocks: [] }], background: 'none', padding: 'medium' }),
  heading: () => ({ text: '', size: 26, align: 'left', colour: 'text' }),
  text: () => ({ doc: emptyDoc(), size: 15, align: 'left', colour: 'text' }),
  image: () => ({ src: '', alt: '', width: 'full', align: 'center', link: '' }),
  button: () => ({ label: '', link: '', style: 'filled', colour: 'primary', align: 'center', full_width: false }),
  divider: () => ({ colour: 'border', thickness: 1, space: 'medium' }),
  spacer: () => ({ height: 16 }),
  details: () => ({ heading: '', options: {} }),
  logo: () => ({ size: 160, align: 'center', src: '', link_to_site: true }),
  footer: () => ({ doc: emptyDoc(), legal: true, privacy_link: true, align: 'center' }),
})

/** A new block of a type, its settings over the defaults. */
export function newBlock(type, data = {}, id = newId()) {
  return { id, type, data: { ...BLOCK_DEFAULTS[type](), ...data } }
}

/** A design from blocks given without ids: each gets prefix and its place (fixed ids for the built-ins). */
export function makeDesign(prefix, blocks) {
  let n = 0
  const ids = list => list.map(b => ({
    ...b,
    id: b.id || prefix + (++n),
    data: b.type === 'columns' ? { ...b.data, columns: b.data.columns.map(c => ({ id: c.id || prefix + (++n), blocks: ids(c.blocks || []) })) } : b.data,
  }))
  return { v: 1, blocks: ids(blocks) }
}

/** The built-in look: the logo at the top; the location's name and address (or the brand) with the legal lines at the foot. */
export function defaultLook({ venue = true } = {}) {
  return {
    v: 1,
    header: [{ id: 'lh1', type: 'logo', data: { size: 160, align: 'center', src: '', link_to_site: true } }],
    footer: [{
      id: 'lf1', type: 'footer',
      data: { doc: richText(venue ? '{venue_name} - {venue_address}' : '{brand}'), legal: true, privacy_link: true, align: 'center' },
    }],
    fonts: 'standard',
  }
}

// ── Normalising ─────────────────────────────────────────────

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const arr = v => (Array.isArray(v) ? v : [])
const oneLine = (v, max = Infinity) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, max)
const pick = (v, list, d) => (list.includes(v) ? v : d)
const pickNum = (v, list, d) => (list.includes(Number(v)) ? Number(v) : d)

/** A colour as stored: a token, #rrggbb or transparent (a section also none); else the fallback. */
export function cleanColour(v, fallback, { none = false } = {}) {
  const s = String(v ?? '').trim().toLowerCase()
  if (COLOUR_TOKENS.includes(s) || /^#[0-9a-f]{6}$/.test(s) || s === 'transparent') return s
  if (/^#[0-9a-f]{3}$/.test(s)) return '#' + [...s.slice(1)].map(c => c + c).join('')
  if (none && s === 'none') return s
  return fallback
}

function cleanOptions(o) {
  const out = {}
  if (!isObj(o)) return out
  for (const [k, v] of Object.entries(o).slice(0, 12)) if (FIELD_KEY.test(k) && typeof v === 'boolean') out[k] = v
  return out
}

function cleanImageWidth(v) {
  if (v === 'full') return 'full'
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n > 0 ? Math.min(IMAGE_WIDTH.max, Math.max(IMAGE_WIDTH.min, n)) : 'full'
}

const richLimits = { maxChars: LIMITS.text, maxNodes: LIMITS.textNodes }

function cleanData(type, d) {
  switch (type) {
    case 'heading': return { text: oneLine(d.text, LIMITS.heading), size: pickNum(d.size, HEADING_SIZES, 26), align: pick(d.align, ALIGNS, 'left'), colour: cleanColour(d.colour, 'text') }
    case 'text': return { doc: cleanRichText(d.doc, richLimits), size: pickNum(d.size, TEXT_SIZES, 15), align: pick(d.align, ALIGNS, 'left'), colour: d.colour === 'muted' ? 'muted' : 'text' }
    case 'image': return { src: oneLine(d.src).trim(), alt: oneLine(d.alt, LIMITS.alt), width: cleanImageWidth(d.width), align: pick(d.align, ALIGNS, 'center'), link: oneLine(d.link).trim() }
    case 'button': return { label: oneLine(d.label, LIMITS.buttonLabel), link: oneLine(d.link).trim(), style: pick(d.style, ['filled', 'outline'], 'filled'), colour: cleanColour(d.colour, 'primary'), align: pick(d.align, ALIGNS, 'center'), full_width: d.full_width === true }
    case 'divider': return { colour: cleanColour(d.colour, 'border'), thickness: pickNum(d.thickness, [1, 2], 1), space: pick(d.space, ['small', 'medium'], 'medium') }
    case 'spacer': return { height: pickNum(d.height, SPACER_HEIGHTS, 16) }
    case 'details': return { heading: oneLine(d.heading, LIMITS.heading), options: cleanOptions(d.options) }
    case 'logo': return { size: pickNum(d.size, LOGO_SIZES, 160), align: pick(d.align, ALIGNS, 'center'), src: oneLine(d.src).trim(), link_to_site: d.link_to_site !== false }
    case 'footer': return { doc: cleanRichText(d.doc, richLimits), legal: d.legal !== false, privacy_link: d.privacy_link !== false, align: pick(d.align, ALIGNS, 'center') }
    default: return {}
  }
}

function idFor(v, ctx) {
  let id = typeof v === 'string' && BLOCK_ID.test(v) && !ctx.ids.has(v) ? v : newId()
  while (ctx.ids.has(id)) id = newId()
  ctx.ids.add(id)
  return id
}

const typesFor = where => (where === 'column' ? COLUMN_TYPES : where === 'look' ? LOOK_TYPES : BLOCK_TYPES)

function cleanList(list, where, ctx) {
  const out = []
  for (const raw of arr(list)) {
    if (ctx.count >= ctx.max) break
    if (!isObj(raw) || !typesFor(where).includes(raw.type)) continue
    if (raw.type === 'details') { if (ctx.details) continue; ctx.details = 1 }
    ctx.count++
    const id = idFor(raw.id, ctx)
    const d = isObj(raw.data) ? raw.data : {}
    const data = raw.type === 'columns'
      ? {
          columns: (arr(d.columns).length ? arr(d.columns).slice(0, 2) : [{}]).map(c => ({ id: idFor(c?.id, ctx), blocks: cleanList(c?.blocks, 'column', ctx) })),
          background: cleanColour(d.background, 'none', { none: true }),
          padding: pick(d.padding, Object.keys(PADDING), 'medium'),
        }
      : cleanData(raw.type, d)
    out.push({ id, type: raw.type, data })
  }
  return out
}

/** A design as stored: { v: 1, blocks }. Anything but v 1 gives no blocks. */
export function normaliseDesign(raw) {
  if (!isObj(raw) || raw.v !== DESIGN_VERSION) return { v: DESIGN_VERSION, blocks: [] }
  return { v: DESIGN_VERSION, blocks: cleanList(raw.blocks, 'design', { ids: new Set(), count: 0, max: LIMITS.blocks, details: 0 }) }
}

/** A look as stored: { v: 1, header, footer, fonts }. Anything but v 1 gives the built-in look. */
export function normaliseLook(raw) {
  if (!isObj(raw) || raw.v !== DESIGN_VERSION) return defaultLook()
  const ids = new Set()
  return {
    v: DESIGN_VERSION,
    header: cleanList(raw.header, 'look', { ids, count: 0, max: LIMITS.lookBlocks, details: 1 }),
    footer: cleanList(raw.footer, 'look', { ids, count: 0, max: LIMITS.lookBlocks, details: 1 }),
    fonts: LOOK_FONTS.includes(raw.fonts) ? raw.fonts : 'standard',
  }
}

/** Every block of a list, sections' children after their section. */
export function flatBlocks(list) {
  const out = []
  const walk = l => { for (const b of arr(l)) { if (!isObj(b)) continue; out.push(b); if (b.type === 'columns') for (const c of arr(b.data?.columns)) walk(c?.blocks) } }
  walk(list)
  return out
}

// ── One-line boxes ──────────────────────────────────────────

/**
 * A one-line box read as parts: { text }, { field: key } for {key}, { bad }
 * for braces round something that is no key ({Guest Name}); a brace itself
 * is {{ or }}. problems: [{ token }] for a brace on its own.
 */
export function lineTokens(text) {
  const s = String(text ?? '')
  const parts = [], problems = []
  let buf = ''
  const flush = () => { if (buf) { parts.push({ text: buf }); buf = '' } }
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if ((c === '{' || c === '}') && s[i + 1] === c) { buf += c; i++; continue }
    if (c === '{') {
      const j = s.indexOf('}', i + 1)
      const inner = j < 0 ? null : s.slice(i + 1, j)
      if (inner !== null && FIELD_KEY.test(inner)) { flush(); parts.push({ field: inner }); i = j; continue }
      if (inner !== null && inner.length && inner.length <= 40 && !inner.includes('{')) { flush(); parts.push({ bad: '{' + inner + '}' }); i = j; continue }
      problems.push({ token: '{' })
      buf += c
      continue
    }
    if (c === '}') problems.push({ token: '}' })
    buf += c
  }
  flush()
  return { parts, problems }
}

/** A one-line box with its fields filled: plain text (a field's line breaks as spaces). An unknown field is blank. */
export function fillLine(text, values = {}, defs = {}) {
  return lineTokens(text).parts.map(p => (p.text ?? p.bad ?? (fieldOf(defs, p.field) ? fieldText(p.field, { values, defs: {} }) : ''))).join('')
}

/** Whether a one-line box holds a maybe_empty field that is empty (H13: the block is left out). */
export function lineHoldsEmpty(text, values = {}, defs = {}) {
  return lineTokens(text).parts.some(p => p.field && fieldOf(defs, p.field)?.maybe_empty && !String(fieldOf(values, p.field) ?? '').trim())
}

// ── Rich text for the built-ins ─────────────────────────────

/**
 * A rich text tree from words with {key}s: paragraphs at blank lines, a
 * line break within one as a break, {key} as a field node.
 */
export function richText(src) {
  const paras = String(src ?? '').split(/\n{2,}/)
  return {
    type: 'doc',
    content: paras.map(p => {
      const content = []
      p.split('\n').forEach((line, i) => {
        if (i) content.push({ type: 'hardBreak' })
        for (const part of lineTokens(line).parts) {
          if (part.field) content.push({ type: 'field', attrs: { key: part.field } })
          else if (part.text || part.bad) content.push({ type: 'text', text: part.text ?? part.bad })
        }
      })
      return content.length ? { type: 'paragraph', content } : { type: 'paragraph' }
    }),
  }
}

// ── Checks ──────────────────────────────────────────────────

const PICTURE = /\.(png|jpe?g|gif)$/i
const UPLOAD = /^\/uploads\/([0-9a-f-]{36})\/(?!.*\.\.)[^\s?#]+$/i

/** Whether an address names a picture mail apps show: PNG, JPEG or GIF, by its extension. */
export function emailPicture(url) {
  return PICTURE.test(String(url ?? '').trim().split(/[?#]/)[0])
}

/** The fields a design (and its subject and preheader) uses, each once. */
export function fieldsUsed(design, { subject = '', preheader = '' } = {}) {
  const keys = new Set()
  const line = t => { for (const p of lineTokens(t).parts) if (p.field) keys.add(p.field) }
  const link = l => { const m = LINK_FIELD.exec(String(l ?? '').trim()); if (m) keys.add(m[1]) }
  const rich = doc => { const r = richTextParts(cleanRichText(doc)); r.fields.forEach(k => keys.add(k)); r.links.forEach(link) }
  line(subject); line(preheader)
  for (const b of flatBlocks(design?.blocks)) {
    const d = b.data || {}
    if (b.type === 'heading') line(d.text)
    if (b.type === 'details') line(d.heading)
    if (b.type === 'button') { line(d.label); link(d.link) }
    if (b.type === 'image') link(d.link)
    if (b.type === 'text' || b.type === 'footer') rich(d.doc)
  }
  return [...keys]
}

const shorten = s => (s.length > 40 ? s.slice(0, 37) + '...' : s)

function checker(out, where) {
  return (level, code, message, block) => out.push(block ? { level, code, message, where, block } : { level, code, message, where })
}

// Structure, lengths and rich text's links, on what was sent: a section in a
// column, an unknown block, a limit passed, a refused link is an error, never
// silently cut or dropped.
function structure(list, where, add, max, defs) {
  let count = 0, details = 0
  const walk = (l, place) => {
    for (const b of arr(l)) {
      if (!isObj(b)) continue
      count++
      const label = BLOCK_LABELS[b.type]
      if (!label) add('error', 'type', 'A block the designer doesn\'t know (' + shorten(String(b.type)) + ') can\'t be saved.', b.id)
      else if (!typesFor(place).includes(b.type)) {
        add('error', 'placement', place === 'column' ? label + ' can\'t go in a section\'s column.' : label + ' can\'t go in the look.', b.id)
      }
      if (b.type === 'details') details++
      const d = isObj(b.data) ? b.data : {}
      if (b.type === 'heading' && String(d.text ?? '').length > LIMITS.heading) add('error', 'limit', 'A heading has at most ' + LIMITS.heading + ' characters.', b.id)
      if (b.type === 'details' && String(d.heading ?? '').length > LIMITS.heading) add('error', 'limit', 'A heading has at most ' + LIMITS.heading + ' characters.', b.id)
      if (b.type === 'button' && String(d.label ?? '').length > LIMITS.buttonLabel) add('error', 'limit', 'A button\'s words are at most ' + LIMITS.buttonLabel + ' characters.', b.id)
      if (b.type === 'image' && String(d.alt ?? '').length > LIMITS.alt) add('error', 'limit', 'A picture\'s words are at most ' + LIMITS.alt + ' characters.', b.id)
      if (b.type === 'text' || b.type === 'footer') {
        for (const href of new Set(richTextParts(d.doc).links)) linkProblems(href, defs, add, b.id)
        const r = richTextParts(cleanRichText(d.doc))
        if (r.chars > LIMITS.text) add('error', 'limit', 'A text has at most ' + LIMITS.text.toLocaleString('en-GB') + ' characters: this one has ' + r.chars.toLocaleString('en-GB') + '.', b.id)
        else if (r.nodes > LIMITS.textNodes) add('error', 'limit', 'This text has too many parts (lines, fields, styles): split it into two texts.', b.id)
      }
      if (b.type === 'columns') {
        const cols = d.columns
        if (!Array.isArray(cols) || cols.length < 1 || cols.length > 2) add('error', 'limit', 'A section has one or two columns.', b.id)
        for (const c of arr(cols)) walk(c?.blocks, 'column')
      }
    }
  }
  walk(list, where === 'blocks' ? 'design' : 'look')
  if (count > max) add('error', 'limit', 'At most ' + max + ' blocks' + (where === 'blocks' ? ', counting the ones in sections' : '') + ': this has ' + count + '.')
  return details
}

function lineProblems(text, defs, add, block, { subjectFields } = {}) {
  const { parts, problems } = lineTokens(text)
  if (problems.length) add('error', 'brace', 'A brace on its own is written {{ or }}.', block)
  for (const p of parts) {
    if (p.bad) add('error', 'field', shorten(p.bad) + ' isn\'t a field in this email.', block)
    if (!p.field) continue
    const def = fieldOf(defs, p.field)
    if (!def) add('error', 'field', '{' + p.field + '} isn\'t a field in this email.', block)
    else if (def.type === 'link') add('error', 'field_type', '{' + p.field + '} is a link: put it on a button or a link, not in the words.', block)
    else if (subjectFields && !subjectFields.includes(p.field)) {
      add('error', 'subject_field', '{' + p.field + '} can\'t go in this email\'s subject: use ' + subjectFields.map(k => '{' + k + '}').join(', ') + '.', block)
    }
  }
}

function linkProblems(href, defs, add, block) {
  const s = String(href ?? '').trim()
  const field = LINK_FIELD.exec(s)
  if (field) {
    const def = fieldOf(defs, field[1])
    if (!def) add('error', 'field', '{' + field[1] + '} isn\'t a field in this email.', block)
    else if (def.type !== 'link') add('error', 'field_type', '{' + field[1] + '} is words, not a link address: pick a link field or type an address.', block)
    return
  }
  if (!typedLink(s, { mail: true, paths: true })) {
    add('error', 'link', shorten(s) + ' isn\'t a link we can send: type a web address (https://...), mailto: or tel:, or pick a link field.', block)
  }
}

function pictureProblems(src, add, block, tenantId) {
  const s = String(src ?? '').trim()
  const upload = UPLOAD.exec(s)
  if (upload) {
    if (tenantId && upload[1].toLowerCase() !== String(tenantId).toLowerCase()) add('error', 'image', 'This picture isn\'t one of yours: pick it from the Media library.', block)
  } else if (!/^https:\/\/[^\s]+$/i.test(s)) {
    add('error', 'image', 'A picture comes from the Media library or an https:// address.', block)
  }
  if (!emailPicture(s)) add('error', 'image_type', 'Mail apps show PNG, JPEG or GIF pictures, not SVG or WebP: pick one of those.', block)
}

// Fields and {key}s typed as words, on the cleaned tree (its links are
// checked by structure(), on what was sent: the sanitiser drops a refused one).
function richProblems(doc, defs, add, block) {
  const r = richTextParts(cleanRichText(doc))
  for (const k of new Set(r.fields)) {
    const def = fieldOf(defs, k)
    if (!def) add('error', 'field', '{' + k + '} isn\'t a field in this email.', block)
    else if (def.type === 'link') add('error', 'field_type', '{' + k + '} is a link: make it a link on some words, not the words themselves.', block)
  }
  for (const t of new Set(r.typed)) {
    const k = t.slice(1, -1)
    add('error', 'field', fieldOf(defs, k) ? t + ' is typed as words: put it in with Insert field.' : t + ' isn\'t a field in this email.', block)
  }
}

// Fields, links and pictures, on the normalised blocks.
function content(blocks, defs, add, { brand, tenantId } = {}) {
  for (const b of flatBlocks(blocks)) {
    const d = b.data
    if (b.type === 'heading') lineProblems(d.text, defs, add, b.id)
    if (b.type === 'details') lineProblems(d.heading, defs, add, b.id)
    if (b.type === 'text' || b.type === 'footer') richProblems(d.doc, defs, add, b.id)
    if (b.type === 'button') {
      lineProblems(d.label, defs, add, b.id)
      if (!d.label.trim()) add('warning', 'no_label', 'This button has no words: it is left out.', b.id)
      if (!d.link) add('warning', 'no_link', 'This button has no link: it is left out.', b.id)
      else linkProblems(d.link, defs, add, b.id)
    }
    if (b.type === 'image') {
      if (!d.src) add('warning', 'no_image', 'No picture picked: the block is left out.', b.id)
      else pictureProblems(d.src, add, b.id, tenantId)
      if (d.src && !d.alt.trim()) add('warning', 'alt', 'Add words for the picture: mail apps that hide pictures show them.', b.id)
      if (d.link) linkProblems(d.link, defs, add, b.id)
    }
    if (b.type === 'logo') {
      if (d.src) pictureProblems(d.src, add, b.id, tenantId)
      else if (brand?.logo_url && !emailPicture(brand.logo_url)) {
        add('warning', 'logo_svg', 'Mail apps can\'t show an SVG or WebP logo: pick a PNG for emails. Until then the brand name is drawn.', b.id)
      }
    }
  }
}

const byteLength = s => new TextEncoder().encode(s).length

/**
 * A design's problems for a kind: [{ level, code, message, where, block? }],
 * where 'blocks', 'subject' or 'preheader'. Structure and limits are read
 * from what was sent; fields, links and pictures from the normalised design.
 * subject and preheader are checked when given.
 */
export function designProblems(design, kind, { subject, preheader, brand, tenantId } = {}) {
  const out = []
  const add = checker(out, 'blocks')
  const defs = fieldMap(kind?.fields)
  if (!isObj(design) || design.v !== DESIGN_VERSION) add('error', 'version', 'This design was made for another version of the designer: start again from the built-in design.')
  const blocks = isObj(design) ? arr(design.blocks) : []
  const details = structure(blocks, 'blocks', add, LIMITS.blocks, defs)
  if (byteLength(JSON.stringify(design ?? null)) > LIMITS.designBytes) add('error', 'limit', 'This design is too big to save (over 64 KB): take some blocks out.')
  const clean = normaliseDesign(isObj(design) ? { ...design, v: DESIGN_VERSION } : null)
  content(clean.blocks, defs, add, { brand, tenantId })
  if (kind?.details === 'required' && !details) add('error', 'details_missing', 'This email needs its Details block: add it back.')
  if (details > 1) add('error', 'details_twice', 'One Details block only: remove the second.')

  if (subject !== undefined) {
    const s = String(subject ?? '')
    const addS = checker(out, 'subject')
    if (!s.trim()) addS('error', 'subject_empty', 'Write a subject.')
    if (s.length > LIMITS.subject) addS('error', 'limit', 'A subject has at most ' + LIMITS.subject + ' characters.')
    lineProblems(s, defs, addS, undefined, { subjectFields: kind?.subject_fields })
  }
  if (preheader !== undefined) {
    const p = String(preheader ?? '')
    const addP = checker(out, 'preheader')
    if (p.length > LIMITS.preheader) addP('error', 'limit', 'The inbox line has at most ' + LIMITS.preheader + ' characters.')
    lineProblems(p, defs, addP)
  }
  const used = fieldsUsed(clean, { subject: subject ?? '', preheader: preheader ?? '' })
  for (const r of kind?.recommends || []) {
    if (!used.includes(r.key)) add('warning', 'recommends', r.why || ('{' + r.key + '} is missing.'))
  }
  return out
}

/** The look's problems: [{ level, code, message, where: 'header' | 'footer', block? }]. */
export function lookProblems(look, { brand, tenantId } = {}) {
  const out = []
  const defs = fieldMap(LOOK_FIELDS)
  if (!isObj(look) || look.v !== DESIGN_VERSION) checker(out, 'header')('error', 'version', 'This look was made for another version of the designer: start again from the built-in look.')
  if (byteLength(JSON.stringify(look ?? null)) > LIMITS.designBytes) checker(out, 'header')('error', 'limit', 'This look is too big to save (over 64 KB): take some blocks out.')
  const clean = normaliseLook(isObj(look) ? { ...look, v: DESIGN_VERSION } : null)
  for (const part of ['header', 'footer']) {
    const add = checker(out, part)
    structure(isObj(look) ? arr(look[part]) : [], part, add, LIMITS.lookBlocks, defs)
    content(clean[part], defs, add, { brand, tenantId })
  }
  return out
}

/** Whether a list of problems holds an error. */
export const hasErrors = problems => (problems || []).some(p => p.level === 'error')
