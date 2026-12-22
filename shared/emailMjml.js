// shared/emailMjml.js (emails): a guest email's design drawn as MJML markup,
// with its plain text from the same tree (the email designer's spec 3.1, 3.3,
// 3.5 and 3.6). Pure and synchronous: it imports only shared/ files and never
// MJML itself. The one compile is compileEmail() in
// api/src/services/guestEmails.js, on the server.
//
//   designToMjml({ kind, design, subject, preheader, look, brand, fields,
//                  details, scheme = 'auto' })
//     -> { mjml, text, subject, preheader, problems }
//
//   kind       the kind's record (shared/emails/<area>.js): fields, venue,
//              detail_options, ...
//   design     { v: 1, blocks } (a row's design); subject and preheader are
//              the row's, else design.subject and design.preheader
//   look       { v: 1, header, footer }, or null for the built-in look
//   brand      { name, legal_name, logo_url, colours (brandColours()), legal
//              (the legal lines, plain text), origin, privacy_link, year }
//   fields     the kind's values, formatted (the venue's clock, money as
//              text); the common fields come from the brand (commonValues())
//   details    the kind's parts (detailsFor()): rows, lines, code, card, pre
//              (a code or a card part may carry a label drawn above it)
//   scheme     'auto' (every send: the dark rules inside
//              prefers-color-scheme), 'light' (none) or 'dark' (the rules
//              unconditional), for the preview
//
// The design and look are normalised first (the sanitiser included), so a
// row is drawn the same whatever wrote it. Every text and attribute value
// goes through the one esc() (E2); values are filled after the tree is
// cleaned, so a value is always printed as typed (E1). A block that holds an
// empty maybe_empty field is left out (H13). The subject and preheader are
// returned as plain text (E4) and escaped where MJML writes them verbatim
// (mj-title, mj-preview).

import {
  normaliseDesign, normaliseLook, defaultLook, designProblems, lookProblems, fillLine, lineHoldsEmpty,
  commonValues, tokenColours, fieldMap, LOOK_FIELDS, PADDING, FONT_STACK, emailPicture,
} from './emailDesign.js'
import { esc, richTextHtml, richTextPlain, resolveLink, absoluteUrl, LINK_FIELD, fieldOf } from './emailRichText.js'
import { readableOn } from './themeKit.js'
import { googleFontsUrl, isFontName, isGoogleFont } from './fonts.js'
import { fontFaceCss } from './brandFonts.js'

export const SCHEMES = Object.freeze(['auto', 'light', 'dark'])

/** The dark scheme's colours; a hex or primary colour gets a variant readable on DARK.card. */
export const DARK = Object.freeze({ outer: '#111111', card: '#1c1c1e', text: '#e8e8ea', muted: '#a1a1a6', border: '#3a3a3c' })

const MONO = 'Courier New, Courier, monospace'
const PAD = '8px 24px'
// After the preheader, so the body's first words stay out of the inbox line (H2).
const PREHEADER_PAD = '&#847;&zwnj;&nbsp;'.repeat(60)
const APPLE_LINKS = 'a[x-apple-data-detectors]{color:inherit !important;text-decoration:none !important;font-size:inherit !important;font-family:inherit !important;font-weight:inherit !important;line-height:inherit !important;}'

const attr = (name, value) => ' ' + name + '="' + esc(value) + '"'
const arr = v => (Array.isArray(v) ? v : [])

/** A value as it may be printed: control characters out, line breaks kept only in a multiline field (E3). */
export function cleanValue(v, def) {
  const s = String(v ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
  return def?.type === 'multiline' ? s : s.replace(/\n/g, ' ')
}

/** A subject or inbox line as plain text: fields filled, breaks and tabs as spaces, cut at 200 characters (E4). */
export function plainLine(text, values, defs) {
  return fillLine(text, values, defs).replace(/[\r\n\t]+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').replace(/ {2,}/g, ' ').trim().slice(0, 200)
}

/**
 * The fonts an email is drawn with (the look's fonts, LOOK_FONTS): with
 * 'brand' and the brand's fonts (brand.fonts from emailContext(): { heading,
 * body, faces }), each a font's name before FONT_STACK, a Google one linked
 * by mj-font and the group's own by @font-face with absolute addresses;
 * else FONT_STACK. -> { body, heading, head } (head: what goes in mj-head).
 */
export function emailFonts(look, brand) {
  const f = brand?.fonts
  if (look?.fonts !== 'brand' || !f) return { body: FONT_STACK, heading: FONT_STACK, head: '' }
  const stack = n => (isFontName(n) ? "'" + n + "', " + FONT_STACK : FONT_STACK)
  const names = [...new Set([f.heading, f.body].filter(isFontName))]
  const own = fontFaceCss(f.faces || [], { names })
  const head = names.filter(isGoogleFont).map(n => '<mj-font' + attr('name', n) + attr('href', googleFontsUrl([n])) + ' />').join('')
    + (own ? '<mj-style>' + own + '</mj-style>' : '')
  return { body: stack(f.body), heading: stack(f.heading), head }
}

export function designToMjml({ kind, design, subject, preheader, look = null, brand = {}, fields = {}, details = [], scheme = 'auto' } = {}) {
  const k = kind || { fields: [], venue: true }
  const defs = fieldMap(k.fields)
  const lookDefs = fieldMap(LOOK_FIELDS)
  const allDefs = fieldMap([...LOOK_FIELDS, ...(k.fields || [])])
  const raw = { ...commonValues(brand), ...fields }
  const values = Object.fromEntries(Object.entries(raw).map(([key, v]) => [key, cleanValue(v, fieldOf(allDefs, key))]))
  const origin = values.site_link
  const colours = tokenColours(brand?.colours)
  const mode = SCHEMES.includes(scheme) ? scheme : 'auto'

  const d = normaliseDesign(design)
  const l = look == null ? defaultLook({ venue: k.venue !== false }) : normaliseLook(look)
  const ef = emailFonts(l, brand)
  const subjectText = subject ?? design?.subject ?? ''
  const preheaderText = preheader ?? design?.preheader ?? ''
  const outSubject = plainLine(subjectText, values, defs)
  const outPreheader = plainLine(preheaderText, values, defs)

  const problems = [
    ...designProblems(design, k, { subject: subjectText, preheader: preheaderText, brand }),
    ...(look == null ? [] : lookProblems(look, { brand })),
  ]

  // ── Colours and the dark scheme's classes ──
  const resolve = c => (c === 'transparent' ? 'transparent' : colours[c] || c)
  const darkClasses = new Map()   // 'text|#hex' -> e-dN
  const darkClass = (kindOf, colour) => {
    const key = kindOf + '|' + colour
    if (!darkClasses.has(key)) darkClasses.set(key, 'e-d' + (darkClasses.size + 1))
    return darkClasses.get(key)
  }
  // A text colour on a background, and its class for the dark scheme (none
  // in a section with a background of its own: it keeps its colours).
  const ink = (token, ctx) => {
    const c = resolve(token)
    const colour = c === 'transparent' ? c : readableOn(c, ctx.bg)
    if (ctx.keep) return { colour, cls: '' }
    const dark = token === 'text' ? DARK.text : token === 'muted' ? DARK.muted : readableOn(c === 'transparent' ? colours.text : c, DARK.card)
    return { colour, cls: dark === DARK.text ? 'e-text' : 'e-text ' + darkClass('text', dark) }
  }
  const linkColour = ctx => readableOn(colours.primary, ctx.bg)
  const cssClass = cls => (cls ? attr('css-class', cls) : '')

  // ── Values in blocks ──
  const linkOf = (link, ctx) => {
    const s = String(link ?? '').trim()
    if (!s) return null
    const field = LINK_FIELD.exec(s)
    if (field && fieldOf(ctx.defs, field[1])?.maybe_empty && !fieldOf(values, field[1])) return null
    return resolveLink(s, { values, defs: ctx.defs, origin })
  }
  const pictureOf = src => {
    const s = String(src ?? '').trim()
    if (!s) return null
    const abs = s.startsWith('/uploads/') ? absoluteUrl(s, origin) : s
    return /^https:\/\/[^\s]+$/i.test(abs) && emailPicture(abs) ? abs : null
  }
  const richCtx = (ctx, extra) => ({ values, defs: ctx.defs, origin, font: ef.body, linkColour: linkColour(ctx), ...extra })

  // ── Blocks (each -> { mj, text } or null when left out) ──
  const heading = (b, ctx) => {
    const { text, size, align, colour } = b.data
    if (lineHoldsEmpty(text, values, ctx.defs)) return null
    const words = fillLine(text, values, ctx.defs).trim()
    if (!words) return null
    const { colour: c, cls } = ink(colour, ctx)
    const style = 'margin:0;font-family:' + ef.heading + ';font-size:' + size + 'px;line-height:1.25;font-weight:bold;color:' + c + ';text-align:' + align
    return {
      mj: '<mj-text' + cssClass(cls) + attr('align', align) + attr('color', c) + attr('font-size', size + 'px') + attr('line-height', '1.25') + attr('padding', PAD) + '>'
        + '<h2' + attr('style', style) + '>' + esc(words) + '</h2></mj-text>',
      text: words,
    }
  }

  const text = (b, ctx) => {
    const { doc, size, align, colour } = b.data
    const { colour: c, cls } = ink(colour, ctx)
    const rc = richCtx(ctx, { colour: c, size, lineHeight: 1.5, align })
    const html = richTextHtml(doc, rc)
    if (!html) return null
    return {
      mj: '<mj-text' + cssClass(cls) + attr('align', align) + attr('color', c) + attr('font-size', size + 'px') + attr('line-height', '1.5') + attr('padding', PAD) + '>' + html + '</mj-text>',
      text: richTextPlain(doc, rc),
    }
  }

  const image = (b, ctx) => {
    const { src, alt, width, align, link } = b.data
    const pic = pictureOf(src)
    if (!pic) return null
    const href = link ? linkOf(link, ctx) : null
    return {
      mj: '<mj-image' + attr('src', pic) + attr('alt', alt) + attr('align', align) + (width === 'full' ? '' : attr('width', Math.min(600, width) + 'px'))
        + (href ? attr('href', href) : '') + attr('padding', PAD) + ' />',
      text: href ? (alt.trim() ? alt.trim() + ': ' + href : href) : '',
    }
  }

  const button = (b, ctx) => {
    const { label, link, style, colour, align, full_width } = b.data
    if (lineHoldsEmpty(label, values, ctx.defs)) return null
    const words = fillLine(label, values, ctx.defs).trim()
    const href = linkOf(link, ctx)
    if (!words || !href) return null
    const c = resolve(colour) === 'transparent' ? colours.primary : resolve(colour)
    let attrs, cls = ''
    if (style === 'outline') {
      const fg = readableOn(c, ctx.bg)
      attrs = attr('background-color', 'transparent') + attr('color', fg) + attr('border', '2px solid ' + c)
      if (!ctx.keep) cls = 'e-btn ' + darkClass('button', readableOn(c, DARK.card))
    } else {
      attrs = attr('background-color', c) + attr('color', readableOn('#ffffff', c))
    }
    return {
      mj: '<mj-button' + cssClass(cls) + attr('href', href) + attrs + attr('align', align) + attr('font-size', '15px') + attr('font-weight', 'bold')
        + attr('inner-padding', '12px 24px') + attr('border-radius', '6px') + (full_width ? attr('width', '100%') : '') + attr('padding', PAD) + '>' + esc(words) + '</mj-button>',
      text: words + ': ' + href,
    }
  }

  const divider = (b, ctx) => {
    const { colour, thickness, space } = b.data
    const c = resolve(colour) === 'transparent' ? colours.border : resolve(colour)
    let cls = ''
    if (!ctx.keep) {
      const dark = colour === 'border' ? DARK.border : readableOn(c, DARK.card, 3)
      cls = dark === DARK.border ? 'e-rule' : 'e-rule ' + darkClass('rule', dark)
    }
    return {
      mj: '<mj-divider' + cssClass(cls) + attr('border-color', c) + attr('border-width', thickness + 'px') + attr('padding', space === 'small' ? '8px 24px' : '16px 24px') + ' />',
      text: '',
    }
  }

  const spacer = b => ({ mj: '<mj-spacer' + attr('height', b.data.height + 'px') + ' />', text: '' })

  const logo = (b, ctx) => {
    const { size, align, src, link_to_site } = b.data
    const pic = pictureOf(src) || (src ? null : pictureOf(brand?.logo_url))
    const href = link_to_site && origin ? origin : null
    const name = String(brand?.name ?? '').trim()
    if (pic) {
      return { mj: '<mj-image' + attr('src', pic) + attr('alt', name || 'Logo') + attr('align', align) + attr('width', size + 'px') + (href ? attr('href', href) : '') + attr('padding', PAD) + ' />', text: '' }
    }
    if (!name) return null
    const { colour: c, cls } = ink('text', ctx)
    const style = 'margin:0;font-family:' + ef.heading + ';font-size:22px;line-height:1.25;font-weight:bold;color:' + c + ';text-align:' + align
    const words = href ? '<a' + attr('href', href) + attr('style', 'color:' + c + ';text-decoration:none') + '>' + esc(name) + '</a>' : esc(name)
    return { mj: '<mj-text' + cssClass(cls) + attr('align', align) + attr('color', c) + attr('padding', PAD) + '><p' + attr('style', style) + '>' + words + '</p></mj-text>', text: name }
  }

  const footer = (b, ctx) => {
    const { doc, legal, privacy_link, align } = b.data
    const { colour: c, cls } = ink('muted', ctx)
    const rc = richCtx(ctx, { colour: c, size: 12, lineHeight: 1.5, align })
    const p = (inner, last) => '<p' + attr('style', 'margin:' + (last ? '0' : '0 0 8px') + ';font-family:' + ef.body + ';font-size:12px;line-height:1.5;color:' + c + ';text-align:' + align) + '>' + inner + '</p>'
    const lines = legal ? arr(brand?.legal).map(t => cleanValue(t)).filter(t => t.trim()) : []
    const privacy = privacy_link && values.privacy_link ? values.privacy_link : ''
    const extra = [...lines.map(t => esc(t)), ...(privacy ? ['<a' + attr('href', privacy) + attr('style', 'color:' + c + ';text-decoration:underline') + '>Privacy policy</a>'] : [])]
    const html = richTextHtml(doc, { ...rc, lastGap: extra.length ? 8 : 0 }) + extra.map((x, i) => p(x, i === extra.length - 1)).join('')
    if (!html) return null
    const plain = [richTextPlain(doc, rc), ...lines, ...(privacy ? ['Privacy policy: ' + privacy] : [])].filter(t => t.trim())
    return { mj: '<mj-text' + cssClass(cls) + attr('align', align) + attr('color', c) + attr('font-size', '12px') + attr('line-height', '1.5') + attr('padding', PAD) + '>' + html + '</mj-text>', text: plain.join('\n') }
  }

  const detailsBlock = (b, ctx) => {
    const opts = { ...Object.fromEntries(arr(k.detail_options).map(o => [o.key, !!o.default])), ...b.data.options }
    const parts = arr(details).map(part => detailPart(part, ctx, opts)).filter(Boolean)
    if (!parts.length) return null
    const out = []
    if (b.data.heading && !lineHoldsEmpty(b.data.heading, values, ctx.defs)) {
      const words = fillLine(b.data.heading, values, ctx.defs).trim()
      if (words) {
        const { colour: c, cls } = ink('text', ctx)
        const style = 'margin:0;font-family:' + ef.heading + ';font-size:18px;line-height:1.3;font-weight:bold;color:' + c
        out.push({ mj: '<mj-text' + cssClass(cls) + attr('color', c) + attr('padding', PAD) + '><h3' + attr('style', style) + '>' + esc(words) + '</h3></mj-text>', text: words })
      }
    }
    out.push(...parts)
    return { mj: out.map(o => o.mj).join(''), text: out.map(o => o.text).filter(Boolean).join('\n\n') }
  }

  // The kind's parts (rows, lines, code, card, pre), escaped.
  const detailPart = (part, ctx, opts) => {
    if (!part || typeof part !== 'object') return null
    const t = ink('text', ctx).colour, m = ink('muted', ctx).colour, border = colours.border
    const cell = 'font-family:' + ef.body + ';font-size:15px;line-height:1.4;vertical-align:top;'
    const valueHtml = v => cleanValue(v, { type: 'multiline' }).split('\n').map(esc).join('<br>')
    const table = (cls, rows) => '<mj-table' + cssClass(ctx.keep ? '' : cls) + attr('role', 'presentation') + attr('padding', PAD) + attr('font-size', '15px') + attr('line-height', '1.4') + attr('color', t) + '>' + rows + '</mj-table>'
    if (part.type === 'rows') {
      const rows = arr(part.rows).filter(r => (!r.option || opts[r.option]) && String(r.value ?? '').trim())
      if (!rows.length) return null
      return {
        mj: table('e-table', rows.map(r => '<tr><td class="e-l"' + attr('style', cell + 'padding:8px 12px 8px 0;border-bottom:1px solid ' + border + ';color:' + m + ';width:35%') + '>' + esc(cleanValue(r.label)) + '</td>'
          + '<td' + attr('style', cell + 'padding:8px 0;border-bottom:1px solid ' + border + ';color:' + t + ';font-weight:bold') + '>' + valueHtml(r.value) + '</td></tr>').join('')),
        text: rows.map(r => cleanValue(r.label) + ': ' + cleanValue(r.value, { type: 'multiline' })).join('\n'),
      }
    }
    if (part.type === 'lines') {
      // A line or a total with an option shows only while the block's option is on, as a row does.
      const shown = x => x && (!x.option || opts[x.option])
      const lines = arr(part.lines).filter(shown), totals = arr(part.totals).filter(shown)
      if (!lines.length && !totals.length) return null
      const rows = lines.map(li => {
        const sub = arr(li.sub).map(s => cleanValue(s)).filter(s => s.trim())
        const name = (li.qty != null ? esc(cleanValue(li.qty)) + ' x ' : '') + esc(cleanValue(li.name))
          + sub.map(s => '<br><span class="e-s"' + attr('style', 'font-size:13px;color:' + m) + '>' + esc(s) + '</span>').join('')
        return '<tr><td' + attr('style', cell + 'padding:6px 12px 6px 0;color:' + t) + '>' + name + '</td><td align="right"' + attr('style', cell + 'padding:6px 0;color:' + t + ';text-align:right;white-space:nowrap') + '>' + esc(cleanValue(li.amount)) + '</td></tr>'
      })
      totals.forEach((tot, i) => {
        const kind = ['discount', 'total', 'small'].includes(tot.kind) ? tot.kind : 'normal'
        const first = i === 0 ? 'border-top:1px solid ' + border + ';' : ''
        const look = kind === 'total' ? 'font-weight:bold;font-size:17px;color:' + t + ';' : kind === 'small' ? 'font-size:13px;color:' + m + ';' : 'color:' + (kind === 'discount' ? m : t) + ';'
        rows.push('<tr><td' + attr('style', cell + first + 'padding:6px 12px 6px 0;' + look) + '>' + esc(cleanValue(tot.label)) + '</td><td align="right"' + attr('style', cell + first + 'padding:6px 0;text-align:right;white-space:nowrap;' + look) + '>' + esc(cleanValue(tot.amount)) + '</td></tr>')
      })
      const plain = [
        ...lines.map(li => (li.qty != null ? cleanValue(li.qty) + ' x ' : '') + cleanValue(li.name) + '  ' + cleanValue(li.amount)
          + arr(li.sub).map(s => cleanValue(s)).filter(s => s.trim()).map(s => '\n  - ' + s).join('')),
        ...totals.map(tot => cleanValue(tot.label) + ': ' + cleanValue(tot.amount)),
      ]
      return { mj: table('e-table', rows.join('')), text: plain.join('\n') }
    }
    if (part.type === 'code') {
      const code = cleanValue(part.code).trim()
      if (!code) return null
      const { colour: c, cls } = ink('text', ctx)
      // A label above the code ('Your code'), as the card has one; a caption under it.
      const label = cleanValue(part.label).trim(), caption = cleanValue(part.caption).trim()
      const qr = pictureOf(part.qr_url)
      const mu = ink('muted', ctx)
      const small = words => '<mj-text' + cssClass(mu.cls) + attr('align', 'center') + attr('color', mu.colour) + attr('padding', PAD) + '><p'
        + attr('style', 'margin:0;font-family:' + ef.body + ';font-size:13px;line-height:1.5;color:' + mu.colour + ';text-align:center') + '>' + esc(words) + '</p></mj-text>'
      const out = label ? [small(label)] : []
      out.push('<mj-text' + cssClass(cls) + attr('align', 'center') + attr('color', c) + attr('padding', PAD) + '><p'
        + attr('style', 'margin:0;font-family:' + MONO + ';font-size:28px;line-height:1.3;letter-spacing:4px;font-weight:bold;color:' + c + ';text-align:center') + '>' + esc(code) + '</p></mj-text>')
      if (qr) out.push('<mj-image' + attr('src', qr) + attr('alt', 'QR code') + attr('width', '160px') + attr('align', 'center') + attr('padding', PAD) + ' />')
      if (caption) out.push(small(caption))
      return { mj: out.join(''), text: [label ? label + ': ' + code : code, caption].filter(Boolean).join('\n') }
    }
    if (part.type === 'card') {
      const value = cleanValue(part.value).trim()
      if (!value) return null
      const bg = colours.primary, fg = readableOn('#ffffff', bg)
      const label = cleanValue(part.label).trim(), caption = cleanValue(part.caption).trim()
      const para = (words, size, extra) => '<p' + attr('style', 'margin:' + extra + ';font-family:' + ef.body + ';font-size:' + size + 'px;line-height:1.3;color:' + fg + ';text-align:center' + (size > 20 ? ';font-weight:bold' : '')) + '>' + esc(words) + '</p>'
      const inner = (label ? para(label, 14, '0 0 4px') : '') + para(value, 32, caption ? '0 0 4px' : '0') + (caption ? para(caption, 13, '0') : '')
      return {
        mj: table('e-panel', '<tr><td' + attr('bgcolor', bg) + attr('style', 'background:' + bg + ';background-color:' + bg + ';border-radius:8px;padding:24px;text-align:center') + '>' + inner + '</td></tr>'),
        text: [label ? label + ': ' + value : value, caption].filter(Boolean).join('\n'),
      }
    }
    if (part.type === 'pre') {
      const body = cleanValue(part.text, { type: 'multiline' })
      if (!body.trim()) return null
      const { colour: c, cls } = ink('text', ctx)
      const html = body.split('\n').map(line => esc(line).replace(/ /g, '&nbsp;')).join('<br>')
      // A caption under it, as the code part's: words every guest gets, which no
      // text block holds (so nobody, Pepper included, rewrites them).
      const caption = cleanValue(part.caption).trim()
      const mu = ink('muted', ctx)
      const under = caption
        ? '<mj-text' + cssClass(mu.cls) + attr('color', mu.colour) + attr('padding', PAD) + '><p'
          + attr('style', 'margin:0;font-family:' + ef.body + ';font-size:13px;line-height:1.5;color:' + mu.colour) + '>' + esc(caption) + '</p></mj-text>'
        : ''
      return {
        mj: '<mj-text' + cssClass(cls) + attr('color', c) + attr('padding', PAD) + '><p' + attr('style', 'margin:0;font-family:' + MONO + ';font-size:13px;line-height:1.4;color:' + c) + '>' + html + '</p></mj-text>' + under,
        text: [body, caption].filter(Boolean).join('\n\n'),
      }
    }
    return null
  }

  const DRAW = { heading, text, image, button, divider, spacer, logo, footer, details: detailsBlock }

  // A section: its columns side by side; left out when every column is empty.
  const section = (b, ctx) => {
    const bgToken = b.data.background
    const own = bgToken !== 'none' && bgToken !== 'transparent'
    const bg = own ? resolve(bgToken) : ctx.bg
    const inner = { ...ctx, bg, keep: ctx.keep || own }
    const cols = b.data.columns.map(c => c.blocks.map(x => DRAW[x.type]?.(x, inner)).filter(Boolean))
    if (!cols.some(c => c.length)) return null
    const p = PADDING[b.data.padding] ?? 24
    return {
      mj: '<mj-section' + (own ? attr('background-color', bg) + attr('css-class', 'e-keep') : '') + attr('padding', p + 'px 0px') + '>'
        + cols.map(c => '<mj-column>' + c.map(o => o.mj).join('') + '</mj-column>').join('') + '</mj-section>',
      text: cols.flat().map(o => o.text).filter(Boolean).join('\n\n'),
    }
  }

  // A list's blocks as sections: a section as it is, the blocks between
  // sections gathered into one single-column section each.
  const drawList = (blocks, ctx, padding) => {
    const out = []
    let run = []
    const flush = () => {
      const items = run.map(x => DRAW[x.type]?.(x, ctx)).filter(Boolean)
      if (items.length) {
        out.push({ mj: '<mj-section' + attr('padding', padding) + '><mj-column>' + items.map(o => o.mj).join('') + '</mj-column></mj-section>', text: items.map(o => o.text).filter(Boolean).join('\n\n') })
      }
      run = []
    }
    for (const b of blocks) {
      if (b.type === 'columns') { flush(); const s = section(b, ctx); if (s) out.push(s) } else run.push(b)
    }
    flush()
    return out
  }

  const outer = { bg: colours.outer, keep: false, defs: lookDefs }
  const header = drawList(l.header, outer, '20px 0px 12px')
  const body = drawList(d.blocks, { bg: colours.card, keep: false, defs }, '16px 0px')
  const foot = drawList(l.footer, outer, '16px 0px 24px')

  // ── The dark rules (H11) ──
  const colourRules = [
    ['.e-text div, .e-text h2, .e-text h3, .e-text p, .e-text ul, .e-text ol, .e-text li', 'color:' + DARK.text],
    ['.e-text a', 'color:' + readableOn(colours.primary, DARK.card)],
    ['.e-rule p', 'border-top-color:' + DARK.border],
    ['.e-table td', 'color:' + DARK.text + ';border-color:' + DARK.border],
    ['.e-table td.e-l', 'color:' + DARK.muted],
    ['.e-table .e-s', 'color:' + DARK.muted],
  ]
  for (const [key, cls] of darkClasses) {
    const [kindOf, colour] = key.split('|')
    if (kindOf === 'text') colourRules.push([['div', 'h2', 'h3', 'p', 'ul', 'ol', 'li'].map(t => '.e-text.' + cls + ' ' + t).join(', '), 'color:' + colour])
    if (kindOf === 'rule') colourRules.push(['.e-rule.' + cls + ' p', 'border-top-color:' + colour])
    if (kindOf === 'button') colourRules.push(['.e-btn.' + cls + ' td', 'border-color:' + colour], ['.e-btn.' + cls + ' a', 'color:' + colour])
  }
  const bgRules = [
    ['.e-body, .e-body > div[role="article"]', DARK.outer],
    ['.e-card, .e-card > table', DARK.card],
  ]
  const important = decls => decls.split(';').map(x => x + ' !important').join(';')
  const rule = (sel, decls) => sel + '{' + important(decls) + ';}'
  const bgDecls = c => 'background:' + c + ';background-color:' + c
  const darkCss = [...bgRules.map(([s, c]) => rule(s, bgDecls(c))), ...colourRules.map(([s, x]) => rule(s, x))].join('\n')
  const prefix = (p, sel) => sel.split(', ').map(s => p + ' ' + s).join(', ')
  const outlookCss = [
    ...bgRules.map(([s, c]) => rule(prefix('[data-ogsb]', s), bgDecls(c))),
    ...colourRules.map(([s, x]) => rule(prefix('[data-ogsc]', s), x)),
  ].join('\n')
  const css = mode === 'light' ? APPLE_LINKS
    : mode === 'dark' ? APPLE_LINKS + '\n' + darkCss
      : APPLE_LINKS + '\n@media (prefers-color-scheme: dark) {\n' + darkCss + '\n}\n' + outlookCss
  const schemeMeta = mode === 'light' ? 'light' : 'light dark'

  const head = '<mj-head>'
    + '<mj-title>' + esc(outSubject) + '</mj-title>'
    + (outPreheader ? '<mj-preview>' + esc(outPreheader) + PREHEADER_PAD + '</mj-preview>' : '')
    + '<mj-attributes><mj-all' + attr('font-family', ef.body) + ' /></mj-attributes>' + ef.head
    + '<mj-raw><meta name="x-apple-disable-message-reformatting" /><meta name="color-scheme"' + attr('content', schemeMeta) + ' />'
    + '<meta name="supported-color-schemes"' + attr('content', schemeMeta) + ' /></mj-raw>'
    + '<mj-style>' + css + '</mj-style>'
    + '</mj-head>'
  const mjBody = '<mj-body' + attr('background-color', colours.outer) + attr('width', '600px') + attr('css-class', 'e-body') + '>'
    + header.map(o => o.mj).join('')
    + (body.length ? '<mj-wrapper' + attr('background-color', colours.card) + attr('css-class', 'e-card') + attr('padding', '0px') + attr('border-radius', '8px') + '>' + body.map(o => o.mj).join('') + '</mj-wrapper>' : '')
    + foot.map(o => o.mj).join('')
    + '</mj-body>'
  const mjml = '<mjml' + attr('lang', 'en') + '>' + head + mjBody + '</mjml>'

  const plain = [...header, ...body, ...foot].map(o => o.text).filter(t => t && t.trim()).join('\n\n').trim()
  return { mjml, text: plain, subject: outSubject, preheader: outPreheader, problems }
}
