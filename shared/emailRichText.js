// shared/emailRichText.js (emails): rich text in guest emails, and its
// sanitiser (docs/claude/areas/emails.md; the email designer's spec 2.4).
//
// A text or footer block keeps its words as TipTap's JSON (a ProseMirror
// document) in data.doc, never as HTML. Nothing here parses HTML: the tree
// is rebuilt from RICH_TEXT's allow-list by cleanRichText(), and HTML and
// plain text are written from the cleaned tree, so no parser can disagree
// with a mail app's.
//
//   cleanRichText(doc, { maxChars, maxNodes })  the tree rebuilt from the
//       allow-list: any other node or mark is dropped with its content,
//       attributes are made anew (heading level 2 or 3, a field's key, a
//       link's href: a link field or a typedLink() address, else the words
//       keep no link), empty text nodes dropped, a nested list lifted a
//       level. The one sanitiser: normaliseDesign() (emailDesign.js)
//       calls it at save and at render, and the admin calls the same.
//   richTextParts(doc)        what a tree holds, for the checks: field keys,
//       link addresses, {key}s typed as words, characters and nodes.
//   richTextHtml(doc, ctx)    the tree as email HTML: only p, h2, h3, strong,
//       em, u, a, ul, ol, li and br, each block element with its inline
//       font-family, colour and line-height. Values through esc().
//   richTextPlain(doc, ctx)   the same tree as plain text.
//   kept(block, ctx)          a cleaned top-level block as the writers draw
//       it: null when it holds an empty maybe_empty field, a list without
//       such items (H13). The Pepper assist's keep rule (emailAssist.js)
//       calls it, so what a guest is sure to see is this one rule.
//   resolveLink(href, ctx)    a link's address as sent, or null (drawn as
//       words): a link field's value, or a typedLink() address made absolute.
//   esc(value)                the one escape for every text and attribute
//       value written into an email (& < > " ').
//
// ctx for the writers: { values: { key: text }, defs: { key: field }, font,
// colour, size, lineHeight, align, linkColour, origin, lastGap (the last
// block's bottom margin, 0 when left out) }. defs are the kind's
// field definitions (emailDesign.js); a paragraph, heading or list item that
// holds an empty field marked maybe_empty is left out of HTML and text (H13).

import { typedLink } from './links.js'

export const RICH_TEXT = Object.freeze({
  nodes: Object.freeze(['doc', 'paragraph', 'heading', 'text', 'hardBreak', 'bulletList', 'orderedList', 'listItem', 'field']),
  marks: Object.freeze(['bold', 'italic', 'underline', 'link']),
  headingLevels: Object.freeze([2, 3]),
})

// A field's key: lower-case letters and _, 1 to 40 of them. Every pattern
// below is made from it, and the admin's editor imports them.
const KEY = '[a-z_]{1,40}'

/** A field's key. */
export const FIELD_KEY = new RegExp('^' + KEY + '$')

/** A link written as a field ({manage_link}). */
export const LINK_FIELD = new RegExp('^\\{(' + KEY + ')\\}$')

/** A {key} just typed at the end of the words, not after a second brace (the editor's input rule). */
export const TYPED_FIELD = new RegExp('(?<!\\{)\\{(' + KEY + ')\\}$')

/**
 * A field's definition or value by its key, from the map's own entries only:
 * FIELD_KEY lets 'constructor' and '__proto__' through, and a key the kind
 * doesn't have must never read what every object inherits.
 */
export const fieldOf = (map, key) => (map != null && Object.hasOwn(map, key) ? map[key] : undefined)

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }

/** The one escape for every text and attribute value written into an email. */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ESC[c])
}

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const arr = v => (Array.isArray(v) ? v : [])
// Control characters out of a text node (a tab is a space).
const cleanText = s => s.replace(/\t/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '')

/** An empty document as the editor holds one. */
export const emptyDoc = () => ({ type: 'doc', content: [{ type: 'paragraph' }] })

// ── The sanitiser ───────────────────────────────────────────

/**
 * The tree rebuilt from the allow-list. maxChars and maxNodes cut it short
 * (the block limits, LIMITS in emailDesign.js); left out, nothing is cut.
 * Never empty: a document with nothing left holds one empty paragraph.
 */
export function cleanRichText(doc, { maxChars = Infinity, maxNodes = Infinity } = {}) {
  const budget = { chars: maxChars, nodes: maxNodes }
  const content = []
  if (isObj(doc) && doc.type === 'doc') {
    for (const n of arr(doc.content)) content.push(...cleanBlock(n, budget))
  }
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }
}

function cleanBlock(n, budget) {
  if (!isObj(n) || budget.nodes <= 0) return []
  if (n.type === 'paragraph') {
    budget.nodes--
    const content = cleanInline(n.content, budget)
    return [content.length ? { type: 'paragraph', content } : { type: 'paragraph' }]
  }
  if (n.type === 'heading') {
    budget.nodes--
    const level = Number(n.attrs?.level) <= 2 ? 2 : 3
    const content = cleanInline(n.content, budget)
    return [content.length ? { type: 'heading', attrs: { level }, content } : { type: 'heading', attrs: { level } }]
  }
  if (n.type === 'bulletList' || n.type === 'orderedList') {
    budget.nodes--
    const items = cleanItems(n.content, budget, [])
    return items.length ? [{ type: n.type, content: items }] : []
  }
  return []
}

// A list item holds paragraphs; the items of a list inside it are lifted
// into the list it is in, after it.
function cleanItems(list, budget, out) {
  for (const it of arr(list)) {
    if (!isObj(it) || it.type !== 'listItem' || budget.nodes <= 0) continue
    budget.nodes--
    const paras = [], nested = []
    for (const c of arr(it.content)) {
      if (isObj(c) && c.type === 'paragraph') paras.push(...cleanBlock(c, budget))
      else if (isObj(c) && (c.type === 'bulletList' || c.type === 'orderedList')) nested.push(c)
    }
    if (paras.length) out.push({ type: 'listItem', content: paras })
    for (const l of nested) cleanItems(l.content, budget, out)
  }
  return out
}

function cleanInline(list, budget) {
  const out = []
  for (const n of arr(list)) {
    if (!isObj(n) || budget.nodes <= 0) continue
    if (n.type === 'text') {
      let text = typeof n.text === 'string' ? cleanText(n.text) : ''
      const marks = cleanMarks(n.marks)
      if (!text || marks === null || budget.chars <= 0) continue
      text = text.slice(0, budget.chars)
      budget.chars -= text.length
      budget.nodes--
      out.push(marks.length ? { type: 'text', text, marks } : { type: 'text', text })
    } else if (n.type === 'hardBreak') {
      budget.nodes--
      out.push({ type: 'hardBreak' })
    } else if (n.type === 'field') {
      const key = n.attrs?.key
      const marks = cleanMarks(n.marks)
      if (typeof key !== 'string' || !FIELD_KEY.test(key) || marks === null) continue
      budget.nodes--
      out.push(marks.length ? { type: 'field', attrs: { key }, marks } : { type: 'field', attrs: { key } })
    }
  }
  return out
}

// A link's address as stored: a link field written {key}, or an address
// typedLink() takes (a web address, mailto:, tel:, a site path), as it gives
// it; else '' and the words keep no link (javascript:, data:, vbscript:, in
// any case, with spaces or entities, never pass).
function cleanHref(href) {
  const s = typeof href === 'string' ? cleanText(href).trim() : ''
  if (!s) return ''
  if (LINK_FIELD.test(s)) return s
  return typedLink(s, { mail: true, paths: true }) || ''
}

// The allowed marks, made anew, each once; null when the node carries a mark
// the allow-list doesn't name (the node is then dropped with it). A link
// whose address is refused is left off: its words stay.
function cleanMarks(marks) {
  const out = []
  for (const m of arr(marks)) {
    if (!isObj(m) || !RICH_TEXT.marks.includes(m.type)) return null
    if (out.some(o => o.type === m.type)) continue
    if (m.type === 'link') {
      const href = cleanHref(m.attrs?.href)
      if (href) out.push({ type: 'link', attrs: { href } })
    } else {
      out.push({ type: m.type })
    }
  }
  return out
}

// ── What a tree holds ───────────────────────────────────────

const TYPED_KEY = new RegExp('\\{(' + KEY + ')\\}', 'g')

/**
 * What a tree holds, for the checks: { fields: [key], links: [href], typed:
 * ['{key}' read as words], chars, nodes }. Read from a cleaned tree, except
 * the links the save check reads from what was sent (the sanitiser drops a
 * refused one, which must still be an error at save).
 */
export function richTextParts(doc) {
  const out = { fields: [], links: [], typed: [], chars: 0, nodes: 0 }
  const walk = n => {
    if (!isObj(n)) return
    if (n.type !== 'doc') out.nodes++
    if (n.type === 'text' && typeof n.text === 'string') {
      out.chars += n.text.length
      for (const m of n.text.matchAll(TYPED_KEY)) out.typed.push(m[0])
    }
    if (n.type === 'field' && typeof n.attrs?.key === 'string') out.fields.push(n.attrs.key)
    for (const m of arr(n.marks)) if (isObj(m) && m.type === 'link' && typeof m.attrs?.href === 'string' && m.attrs.href.trim()) out.links.push(m.attrs.href.trim())
    for (const c of arr(n.content)) walk(c)
  }
  walk(doc)
  return out
}

// ── Links and values ────────────────────────────────────────

/** An address made absolute: a site path with the origin, an https:// or mailto: address as it is; else ''. */
export function absoluteUrl(url, origin = '') {
  const u = String(url ?? '').trim()
  if (!u) return ''
  if (/^\/(?!\/)/.test(u)) {
    const o = String(origin ?? '').trim().replace(/\/+$/, '')
    return /^https?:\/\/[^\s/]+$/i.test(o) ? o + u : ''
  }
  return typedLink(u, { mail: true, paths: false }) || ''
}

/**
 * A link's address as it is sent, or null when it can't be (the words are
 * drawn without a link): {key} naming a link field takes the field's value
 * (an empty one, or a text field, gives null); else the typed address as
 * typedLink() takes it, a site path made absolute with the origin.
 */
export function resolveLink(href, { values = {}, defs = {}, origin = '' } = {}) {
  const s = String(href ?? '').trim()
  const field = LINK_FIELD.exec(s)
  if (field) {
    const def = fieldOf(defs, field[1])
    if (!def || def.type !== 'link') return null
    return absoluteUrl(fieldOf(values, field[1]), origin) || null
  }
  const typed = typedLink(s, { mail: true, paths: true })
  if (!typed) return null
  return absoluteUrl(typed, origin) || null
}

/** A field's value as text ('' for none). Only a multiline field keeps its line breaks. */
export function fieldText(key, { values = {}, defs = {} } = {}) {
  const v = String(fieldOf(values, key) ?? '')
  return fieldOf(defs, key)?.type === 'multiline' ? v : v.replace(/\n/g, ' ')
}

// A field that may be blank and is (H13): its line is left out.
const emptyField = (key, ctx) => !!fieldOf(ctx.defs, key)?.maybe_empty && !String(fieldOf(ctx.values, key) ?? '').trim()

/** Whether inline content holds a maybe_empty field that is empty. */
function holdsEmpty(nodes, ctx) {
  return arr(nodes).some(n => n.type === 'field' && emptyField(n.attrs.key, ctx))
}

/**
 * A cleaned top-level block as HTML and plain text draw it: null when a
 * paragraph or heading holds an empty maybe_empty field, a list without the
 * items that do (null when none is left). ctx: { values, defs }.
 */
export function kept(block, ctx) {
  if (block.type === 'bulletList' || block.type === 'orderedList') {
    const items = block.content.filter(it => !it.content.some(p => holdsEmpty(p.content, ctx)))
    return items.length ? { ...block, content: items } : null
  }
  return holdsEmpty(block.content, ctx) ? null : block
}

// Inline nodes in runs that share a link (one <a> for words split by a mark).
function linkRuns(nodes) {
  const runs = []
  for (const n of arr(nodes)) {
    const href = n.type === 'hardBreak' ? null : (arr(n.marks).find(m => m.type === 'link')?.attrs.href ?? null)
    const last = runs[runs.length - 1]
    if (last && last.href === href && href !== null) last.nodes.push(n)
    else runs.push({ href, nodes: [n] })
  }
  return runs
}

// ── HTML ────────────────────────────────────────────────────

const FONT = 'Arial, Helvetica, sans-serif'

function styleOf(ctx) {
  return {
    font: ctx.font || FONT,
    colour: ctx.colour || '#1a1a1a',
    size: Number(ctx.size) || 15,
    lineHeight: ctx.lineHeight || 1.5,
    align: ctx.align || 'left',
    link: ctx.linkColour || ctx.colour || '#1a1a1a',
  }
}

const attr = (name, value) => ' ' + name + '="' + esc(value) + '"'

function inlineHtml(nodes, ctx, s) {
  let out = ''
  for (const run of linkRuns(nodes)) {
    let html = ''
    for (const n of run.nodes) {
      if (n.type === 'hardBreak') { html += '<br>'; continue }
      let h = n.type === 'text' ? esc(n.text) : fieldText(n.attrs.key, ctx).split('\n').map(esc).join('<br>')
      if (!h) continue
      const marks = arr(n.marks).map(m => m.type)
      if (marks.includes('underline')) h = '<u>' + h + '</u>'
      if (marks.includes('italic')) h = '<em>' + h + '</em>'
      if (marks.includes('bold')) h = '<strong>' + h + '</strong>'
      html += h
    }
    const href = run.href === null ? null : resolveLink(run.href, ctx)
    out += href && html ? '<a' + attr('href', href) + attr('style', 'color:' + s.link + ';text-decoration:underline') + '>' + html + '</a>' : html
  }
  return out
}

/**
 * The tree as email HTML (the tree is cleaned first). Every h2, h3, p, ul, ol
 * and li carries the block's font, colour and line-height inline: nothing
 * inherits from MJML's mj-text div, and Outlook for Windows styles a bare
 * heading its own way. An empty paragraph is &nbsp;, a line in every mail app.
 */
export function richTextHtml(doc, ctx = {}) {
  const s = styleOf(ctx)
  const blocks = cleanRichText(doc).content.map(b => kept(b, ctx)).filter(Boolean)
  const base = 'font-family:' + s.font + ';color:' + s.colour + ';text-align:' + s.align
  return blocks.map((b, i) => {
    const gap = i === blocks.length - 1 ? (Number(ctx.lastGap) || 0) : 12
    if (b.type === 'paragraph') {
      const style = 'margin:0 0 ' + gap + 'px;' + base + ';font-size:' + s.size + 'px;line-height:' + s.lineHeight
      return '<p' + attr('style', style) + '>' + (inlineHtml(b.content, ctx, s) || '&nbsp;') + '</p>'
    }
    if (b.type === 'heading') {
      const tag = b.attrs.level === 2 ? 'h2' : 'h3'
      const size = Math.round(s.size * (b.attrs.level === 2 ? 1.47 : 1.2))
      const style = 'margin:0 0 ' + Math.min(gap, 8) + 'px;' + base + ';font-size:' + size + 'px;line-height:1.3;font-weight:bold'
      return '<' + tag + attr('style', style) + '>' + (inlineHtml(b.content, ctx, s) || '&nbsp;') + '</' + tag + '>'
    }
    const tag = b.type === 'bulletList' ? 'ul' : 'ol'
    const listStyle = 'margin:0 0 ' + gap + 'px;padding:0 0 0 24px;' + base + ';font-size:' + s.size + 'px;line-height:' + s.lineHeight
    const itemStyle = 'margin:0 0 4px;' + base + ';font-size:' + s.size + 'px;line-height:' + s.lineHeight
    const items = b.content.map(it => '<li' + attr('style', itemStyle) + '>'
      + (it.content.map(p => inlineHtml(p.content, ctx, s)).join('<br>') || '&nbsp;') + '</li>')
    return '<' + tag + attr('style', listStyle) + '>' + items.join('') + '</' + tag + '>'
  }).join('')
}

// ── Plain text ──────────────────────────────────────────────

function inlinePlain(nodes, ctx) {
  let out = ''
  for (const run of linkRuns(nodes)) {
    let words = ''
    for (const n of run.nodes) {
      if (n.type === 'hardBreak') words += '\n'
      else if (n.type === 'text') words += n.text
      else words += fieldText(n.attrs.key, ctx)
    }
    const href = run.href === null ? null : resolveLink(run.href, ctx)
    out += href && words.trim() && words.trim() !== href ? words + ' (' + href + ')' : (href && !words.trim() ? href : words)
  }
  return out
}

/**
 * The same tree as plain text: a blank line between blocks (an empty
 * paragraph one more), headings on their own line, items as "- " or "1. ",
 * a link as "words (address)", breaks kept, marks dropped, values as they are.
 */
export function richTextPlain(doc, ctx = {}) {
  let out = '', extra = ''
  for (const block of cleanRichText(doc).content) {
    const b = kept(block, ctx)
    if (!b) continue
    let t
    if (b.type === 'paragraph' || b.type === 'heading') t = inlinePlain(b.content, ctx)
    else {
      t = b.content.map((it, i) => (b.type === 'bulletList' ? '- ' : (i + 1) + '. ')
        + it.content.map(p => inlinePlain(p.content, ctx)).join('\n')).join('\n')
    }
    if (!t.trim()) { if (out) extra += '\n'; continue }
    out += (out ? '\n\n' + extra : '') + t
    extra = ''
  }
  return out
}
