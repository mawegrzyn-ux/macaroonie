// shared/emailAssist.js (emails): Pepper's words in the email designer, and
// the rule that alone decides what may change (docs/claude/areas/emails.md;
// the Pepper assist spec 7.1, 7.3 and 7.5.2).
//
// Pure: no model call and no database. The route's service
// (api/src/services/emailAssistAi.js) sends assistData() to the model and
// reads its answer back through applyWords(); the designer loads the
// proposal into its draft as unsaved changes, and only Save stores it.
//
// The model is given refs, never ids, addresses, examples or sample values
// (rule 19): the boxes are subject, preheader, then B1, B2 ... for every
// heading, text, button and footer block in flatBlocks() order; each typed
// address on rich text is L1, L2 ... with its kind and, for a web address,
// its host; an address in the brief gets a ref too. Fields go with their
// label, type and whether they may be empty.
//
//   assistBoxes(draft, kind, { scope, blockId, brief })   the boxes with their
//       words as sent, the links, the refs to write and the answer's token
//       budget; or { error: 'block' | 'too_long' | 'scope' }.
//   assistData(kind, input, { brand, venue, hasDetails })   the model's data.
//   docToWords(doc, linkRef, own) / wordsToDoc(words, { defs, links, linkWords })
//       rich text as the small markup the model reads and writes, and back
//       (7.3.2); a link whose words are its own address goes as [L1](L1).
//   cleanLine(words, { defs, only, had, empties, box })   a one-line box.
//   briefLinks(brief), factTokens(text), shown(draft, kind, boxes), boxName(box)
//   applyWords(draft, kind, answer, input)   the proposal: only words change,
//       fields only from the kind's list, nothing a guest was sure to see lost
//       (kept() and lineHoldsEmpty(), the renderer's own rules), no empty
//       box, the limits held, no address, phone number or amount that the
//       email and the brief don't hold, every rich text through cleanRichText().
//
// The admin imports BRIEF_MAX, ASSIST_TYPES, ASSIST_PICKS and addToBrief().

import { flatBlocks, fieldMap, lineTokens, lineHoldsEmpty, fillLine, LIMITS, BLOCK_LABELS } from './emailDesign.js'
import { cleanRichText, richTextParts, kept, fieldOf, FIELD_KEY, LINK_FIELD, RICH_TEXT } from './emailRichText.js'
import { typedLink } from './links.js'

/** What Pepper is asked to write: one text or footer block, or the whole email. */
export const ASSIST_SCOPES = Object.freeze(['block', 'email'])
/** The block types scope 'block' writes. */
export const ASSIST_TYPES = Object.freeze(['text', 'footer'])
/** A brief's characters at most. */
export const BRIEF_MAX = 500
/** The answer's token budget at most: askForJson()'s default; past it the request is refused before the call. */
export const TOKENS_MAX = 16000

/** The quick words: each adds its sentence to the brief, nothing else. */
export const ASSIST_PICKS = Object.freeze([
  { label: 'Friendlier', words: 'Make it friendlier and more personal.' },
  { label: 'Shorter', words: 'Make it shorter.' },
  { label: 'More formal', words: 'Make it more formal.' },
  { label: 'Fix the spelling', words: 'Fix the spelling, grammar and punctuation only. Change nothing else.' },
].map(Object.freeze))

/**
 * A quick word's sentence added to the brief: after the brief's own words
 * (closed with a full stop), never twice and never past BRIEF_MAX (the brief
 * comes back as it was).
 */
export function addToBrief(brief, words) {
  const was = String(brief ?? '')
  const b = was.trim(), w = String(words ?? '').trim()
  if (!w || b.includes(w)) return was
  const out = b ? (/[.!?]$/.test(b) ? b : b + '.') + ' ' + w : w
  return out.length > BRIEF_MAX ? was : out
}

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const arr = v => (Array.isArray(v) ? v : [])
const lineOf = v => (v == null ? '' : String(v))

// The block types that hold words, where their words are, and their limits.
const WORD_TYPES = ['heading', 'text', 'button', 'footer']
const RICH = ['text', 'footer']
const WORDS_IN = { heading: 'text', button: 'label', text: 'doc', footer: 'doc' }
const MAX = { heading: LIMITS.heading, button: LIMITS.buttonLabel, text: LIMITS.text, footer: LIMITS.text }
const BOX_WORD = { subject: 'subject', preheader: 'inbox line' }

// A field's key, the one key rule (FIELD_KEY is ^[a-z_]{1,40}$).
const KEY = FIELD_KEY.source.slice(1, -1)
// A letter or digit: an italic _ opens and closes only away from one.
const WORD_CHAR = /[\p{L}\p{N}]/u

/**
 * What a model can write that breaks builds and templates (rule 25) or a
 * line: U+2028 and U+2029 as line breaks, a tab or no-break space as a
 * space, zero-width characters and other control characters out.
 */
function plainChars(s) {
  return String(s ?? '')
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/[\t\u00a0]/g, ' ')
    .replace(/[\ufeff\u200b-\u200d\u2060]/g, '')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '')
}

// Words cut to about n characters for a note, at a space where there is one
// in the second half, so a field is never cut in two.
function clip(s, n = 30) {
  if (s.length <= n) return s
  const cut = s.slice(0, n + 1).lastIndexOf(' ')
  return s.slice(0, cut > n / 2 ? cut : n).trimEnd() + '...'
}

// ── The draft's boxes ───────────────────────────────────────

// The blocks of a design that hold words, with their place in flatBlocks()
// order and whether they sit in a section's column.
function wordBlocks(design) {
  const all = flatBlocks(isObj(design) ? design.blocks : [])
  const inner = new Set()
  for (const b of all) {
    if (b.type !== 'columns') continue
    for (const c of arr(b.data?.columns)) for (const x of flatBlocks(c?.blocks)) inner.add(x)
  }
  return all.map((b, at) => ({ b, at, inSection: inner.has(b) })).filter(x => WORD_TYPES.includes(x.b.type))
}

const blockAt = (draft, at) => flatBlocks(isObj(draft?.design) ? draft.design.blocks : [])[at]

// A box's value in a draft (the one sent, or the proposal).
function valueOf(draft, box) {
  if (box.where === 'subject') return draft?.subject
  if (box.where === 'preheader') return draft?.preheader
  const d = blockAt(draft, box.at)?.data
  return isObj(d) ? d[WORDS_IN[box.type]] : undefined
}

const buttonLink = (draft, box) => (box.type === 'button' ? blockAt(draft, box.at)?.data?.link : undefined)

function setValue(proposal, box, value) {
  if (box.where === 'subject') proposal.subject = value
  else if (box.where === 'preheader') proposal.preheader = value
  else {
    const b = blockAt(proposal, box.at)
    if (!b) return
    if (!isObj(b.data)) b.data = {}
    b.data[WORDS_IN[box.type]] = value
  }
}

// A box back to its words as sent, exactly (the whole block's data for a block).
function putBack(proposal, draft, box) {
  if (box.where === 'subject') proposal.subject = draft?.subject
  else if (box.where === 'preheader') proposal.preheader = draft?.preheader
  else {
    const b = blockAt(proposal, box.at)
    if (b) b.data = structuredClone(blockAt(draft, box.at)?.data)
  }
}

function linkKind(href) {
  if (/^mailto:/i.test(href)) return 'email'
  if (/^tel:/i.test(href)) return 'phone'
  if (href.startsWith('/')) return 'page or file on our site'
  return 'web page'
}

// A web address's host, never its path (an upload's path holds the tenant's id).
function hostOf(href) {
  if (!/^https?:\/\//i.test(href)) return null
  try { return new URL(href).hostname.toLowerCase() || null } catch { return null }
}

/**
 * The boxes of a draft, their refs and the links (7.3.1).
 *   draft: { subject, preheader, design }; kind: a registered kind
 *   -> { boxes: [{ ref, where: 'subject'|'preheader'|'block', block, type, max,
 *        words, old, at, inSection }], links: [{ ref, href, kind, host, brief,
 *        design, words }], write: [ref], budget, brief, hasDetails }
 *   (a link's words: its own address as the person wrote it on the words,
 *   or in the brief; never sent, put back for [L1](L1))
 *   or { error: 'block' } when scope 'block' names no text or footer of the
 *   design, { error: 'too_long' } when the budget (7.3.8) would pass
 *   TOKENS_MAX, { error: 'scope' } for a scope that is neither.
 * type is 'line' for the subject and the inbox line, else the block's type;
 * at is the block's place in flatBlocks() (-1 for a line).
 */
export function assistBoxes(draft, kind, { scope = 'email', blockId = null, brief = '' } = {}) {
  if (!ASSIST_SCOPES.includes(scope)) return { error: 'scope' }
  const design = isObj(draft?.design) ? draft.design : { blocks: [] }
  const boxes = [
    { ref: 'subject', where: 'subject', block: null, type: 'line', max: LIMITS.subject, old: draft?.subject, at: -1, inSection: false },
    { ref: 'preheader', where: 'preheader', block: null, type: 'line', max: LIMITS.preheader, old: draft?.preheader, at: -1, inSection: false },
  ]
  wordBlocks(design).forEach(({ b, at, inSection }, i) => {
    const d = isObj(b.data) ? b.data : {}
    boxes.push({ ref: 'B' + (i + 1), where: 'block', block: typeof b.id === 'string' ? b.id : null, type: b.type, max: MAX[b.type], old: d[WORDS_IN[b.type]], at, inSection })
  })

  // Every typed address on rich text, one ref each, then the brief's.
  const links = [], byHref = new Map()
  const addLink = (href, brief, design) => {
    const l = { ref: 'L' + (links.length + 1), href, kind: linkKind(href), host: hostOf(href), brief, design }
    links.push(l)
    byHref.set(href, l)
  }
  for (const box of boxes) {
    if (!RICH.includes(box.type)) continue
    for (const href of richTextParts(cleanRichText(box.old)).links) if (!LINK_FIELD.test(href) && !byHref.has(href)) addLink(href, null, true)
  }
  for (const { typed, href } of briefLinks(brief)) {
    const had = byHref.get(href)
    if (had) had.brief ??= typed
    else addLink(href, typed, false)
  }
  const linkRef = href => byHref.get(href)?.ref ?? null
  // A link whose words are its own address goes as [L1](L1); its words come back from here.
  const own = (href, words) => { const l = byHref.get(href); if (l && l.words == null) l.words = words }
  for (const box of boxes) box.words = RICH.includes(box.type) ? docToWords(box.old, linkRef, own) : lineWords(box.old)
  for (const l of links) if (l.words == null && l.brief) l.words = l.brief

  let write
  if (scope === 'block') {
    const box = boxes.find(b => b.block !== null && b.block === blockId && ASSIST_TYPES.includes(b.type))
    if (!box) return { error: 'block' }
    write = [box.ref]
  } else {
    write = boxes.map(b => b.ref)
  }
  const chars = boxes.filter(b => write.includes(b.ref)).reduce((n, b) => n + b.words.length, 0)
  const budget = 1000 + 100 * write.length + Math.ceil(chars / 2)
  if (budget > TOKENS_MAX) return { error: 'too_long' }
  const hasDetails = flatBlocks(design.blocks).some(b => b.type === 'details')
  return { boxes, links, write, budget, brief: String(brief ?? ''), hasDetails }
}

/**
 * A kind's sample details as words for the model (7.3.6): a rows part's
 * labels, fixed words for the other part types, never a value. Any other
 * part type is skipped.
 */
export function detailLabels(parts) {
  const out = []
  for (const p of arr(parts)) {
    if (!isObj(p)) continue
    if (p.type === 'rows') {
      for (const r of arr(p.rows)) {
        const l = plainChars(r?.label).replace(/\s+/g, ' ').trim().slice(0, 60)
        if (l) out.push(l)
      }
    } else if (p.type === 'lines') out.push('the order\'s items and totals')
    else if (p.type === 'code') out.push('a code')
    else if (p.type === 'card') out.push(plainChars(p.label).replace(/\s+/g, ' ').trim().slice(0, 60) || 'a card')
    else if (p.type === 'pre') out.push('the receipt')
  }
  return [...new Set(out)]
}

/**
 * The model's data block (7.3.6): the email's name and group, the brand's
 * and the location's names, the fields without examples, the details' labels,
 * the links as refs, every box's words and the refs to write. No id, address,
 * example or sample value.
 */
export function assistData(kind, input, { brand, venue, hasDetails } = {}) {
  const k = kind || {}
  const data = {
    email: { label: String(k.label ?? ''), group: String(k.group ?? '') },
    brand: String(brand?.name ?? '').trim() || null,
    location: String(venue?.name ?? '').trim() || null,
    fields: arr(k.fields).map(f => ({ key: f.key, label: f.label, type: f.type === 'link' ? 'link' : 'words', may_be_empty: !!f.maybe_empty })),
  }
  if (Array.isArray(k.subject_fields)) data.subject_fields = [...k.subject_fields]
  if (hasDetails ?? input?.hasDetails) data.details = detailLabels(k.sample?.details)
  data.links = arr(input?.links).map(l => (l.design
    ? { ref: l.ref, kind: l.kind, ...(l.host ? { host: l.host } : {}), ...(l.brief ? { in_brief: l.brief } : {}) }
    : { ref: l.ref, kind: l.kind, in_brief: l.brief }))
  data.boxes = arr(input?.boxes).map(b => ({ ref: b.ref, box: BOX_WORD[b.where] || b.type, ...(b.inSection ? { in_section: true } : {}), max: b.max, words: b.words }))
  data.write = [...arr(input?.write)]
  return data
}

// ── The markup (7.3.2) ──────────────────────────────────────

// Words as markup: \ { } [ ] _ * with a backslash anywhere in rich text; a
// one-line box has no italic, so _ stays.
const escRich = s => s.replace(/[\\{}[\]_*]/g, c => '\\' + c)
const escLine = s => s.replace(/[\\{}[\]*]/g, c => '\\' + c)

// A one-line box's words as sent: fields {key}, a brace (stored {{ or }}) as
// \{ or \}; braces round a non-key as the person typed them (an error the
// reader drops with a note).
function lineWords(text) {
  return lineTokens(lineOf(text)).parts.map(p => (p.field ? '{' + p.field + '}' : p.bad ? p.bad : escLine(p.text))).join('')
}

// A line of rich text markup as it may start: an empty line as \, and a
// space, #, - or a number's . or ) escaped so it reads back as words.
function lineStart(s) {
  if (s === '') return '\\'
  if (/^[\s#-]/.test(s)) return '\\' + s
  const m = /^\d+(?=[.)])/.exec(s)
  return m ? m[0] + '\\' + s.slice(m[0].length) : s
}

const hasMark = (n, type) => arr(n.marks).some(m => m.type === type)
const hrefOf = n => arr(n.marks).find(m => m.type === 'link')?.attrs?.href ?? null
const nodeWords = n => (n.type === 'text' ? escRich(n.text) : '{' + n.attrs.key + '}')

// Consecutive nodes that share a key.
function groupsOf(nodes, keyOf) {
  const out = []
  for (const n of nodes) {
    const key = keyOf(n)
    const last = out[out.length - 1]
    if (last && last.key === key) last.nodes.push(n)
    else out.push({ key, nodes: [n] })
  }
  return out
}

// Italic inside a bold group: _ only at word edges, as the reader takes it;
// spaces at its start and its end move out (drawn the same: a double-click
// selection takes the space after a word). Italic that starts or ends inside
// a word is written without it.
function italicWords(nodes) {
  let out = ''
  const groups = groupsOf(nodes, n => hasMark(n, 'italic'))
  groups.forEach((g, i) => {
    const words = g.nodes.map(nodeWords).join('')
    if (!g.key) { out += words; return }
    const lead = /^\s*/.exec(words)[0]
    const trail = /\s*$/.exec(words.slice(lead.length))[0]
    const body = words.slice(lead.length, words.length - trail.length)
    const before = (out + lead).slice(-1)
    const after = trail ? trail.charAt(0) : i + 1 < groups.length ? groups[i + 1].nodes.map(nodeWords).join('').charAt(0) : ''
    out += body && !WORD_CHAR.test(before) && !WORD_CHAR.test(after) ? lead + '_' + body + '_' + trail : words
  })
  return out
}

// Whether a typed link's words are its own address (the link button with no
// words picked writes the address as the words): then the ref stands in for
// them, so the address never reaches the model (7.3.1).
function ownAddress(nodes, href) {
  if (!nodes.every(n => n.type === 'text')) return false
  const words = nodes.map(n => n.text).join('').trim()
  return !!words && (words === href || typedLink(words, { mail: true, paths: true }) === href)
}

// Inline nodes with no hard break: link runs, bold inside them, italic inside
// that. A typed link whose words are its own address is written [L1](L1)
// (bold or italic kept when every word has it), and own(href, words) hears of it.
function inlineWords(nodes, linkRef, own) {
  let out = ''
  for (const run of groupsOf(nodes, hrefOf)) {
    const target = run.key === null ? null : LINK_FIELD.test(run.key) ? run.key : linkRef(run.key)
    if (target && target !== run.key && ownAddress(run.nodes, run.key)) {
      own?.(run.key, run.nodes.map(n => n.text).join('').trim())
      const all = type => run.nodes.every(n => hasMark(n, type))
      const italic = all('italic') ? '_' + target + '_' : target
      out += '[' + (all('bold') ? '**' + italic + '**' : italic) + '](' + target + ')'
      continue
    }
    let body = ''
    for (const g of groupsOf(run.nodes, n => hasMark(n, 'bold'))) body += g.key ? '**' + italicWords(g.nodes) + '**' : italicWords(g.nodes)
    out += target ? '[' + body + '](' + target + ')' : body
  }
  return out
}

// Inline nodes as lines, split at hard breaks.
function linesOf(nodes, linkRef, own) {
  const lines = [[]]
  for (const n of arr(nodes)) {
    if (n.type === 'hardBreak') lines.push([])
    else lines[lines.length - 1].push(n)
  }
  return lines.map(l => inlineWords(l, linkRef, own))
}

/**
 * A rich text tree as markup (7.3.2), from the cleaned tree. linkRef(href)
 * gives 'L1'... for a typed address; a link field is written as itself. A
 * typed link whose words are its own address is written [L1](L1), and
 * own(href, words) is told its words (wordsToDoc() puts them back). Two
 * lists of one type next to each other alternate their markers; a list
 * item's second paragraph is a line break in the item (drawn the same); a
 * heading's line break is a space; underline is left out.
 */
export function docToWords(doc, linkRef = () => null, own = null) {
  const out = []
  let last = null
  for (const b of cleanRichText(doc).content) {
    if (b.type === 'paragraph') {
      out.push(linesOf(b.content, linkRef, own).map(lineStart).join('\n'))
      last = null
    } else if (b.type === 'heading') {
      const nodes = arr(b.content).map(n => (n.type === 'hardBreak' ? { type: 'text', text: ' ' } : n))
      out.push((b.attrs.level === 2 ? '## ' : '### ') + lineStart(inlineWords(nodes, linkRef, own)))
      last = null
    } else {
      const alt = !!last && last.type === b.type && !last.alt
      const marker = b.type === 'bulletList' ? (alt ? '*' : '-') : (alt ? ')' : '.')
      out.push(b.content.map((it, i) => {
        const nodes = it.content.flatMap((p, j) => (j ? [{ type: 'hardBreak' }, ...arr(p.content)] : arr(p.content)))
        const lines = linesOf(nodes, linkRef, own).map(lineStart)
        return (b.type === 'bulletList' ? marker : (i + 1) + marker) + ' ' + lines[0] + lines.slice(1).map(l => '\n  ' + l).join('')
      }).join('\n'))
      last = { type: b.type, alt }
    }
  }
  return out.join('\n\n')
}

// ── Reading the model's markup ──────────────────────────────

const NOTE = {
  notField: k => k + ' isn\'t a field in this email, so it was left out.',
  linkAsWords: k => k + ' is a link, so it was left out of the words: put it on words with the link button.',
  wordsAsLink: k => k + ' is words, not a link, so those words have no link.',
  notFieldLink: k => k + ' isn\'t a field in this email, so those words have no link.',
  newLink: 'Pepper linked to an address that isn\'t in the email, so those words have no link.',
  subject: k => k + ' can\'t go in this email\'s subject, so it was left out.',
  emptyIn: (k, box) => k + ' can be empty, so it was left out of ' + box + ' (an empty field there hides the block).',
}

const FIELD_AT = new RegExp('^\\{\\{\\s*(' + KEY + ')\\s*\\}\\}|^\\{\\s*(' + KEY + ')\\s*\\}')
const BAD_AT = /^\{\{([^{}\n]{1,40})\}\}|^\{([^{}\n]{1,40})\}/
const REF = /^L(\d{1,4})$/i
const FIELD_TARGET = new RegExp('^\\{\\{?\\s*(' + KEY + ')\\s*\\}\\}?$')

// A field at s[i]: {key}, {{key}}, {{ key }} or { key } -> { key, end };
// braces round something that is no key -> { bad, end }; else null (a brace).
function fieldAt(s, i) {
  const rest = s.slice(i)
  let m = FIELD_AT.exec(rest)
  if (m) return { key: m[1] ?? m[2], end: i + m[0].length }
  m = BAD_AT.exec(rest)
  return m ? { bad: m[0], end: i + m[0].length } : null
}

// [words](target) at s[i] -> { text, target, end }, else null.
function linkAt(s, i) {
  let k = i + 1, depth = 0
  for (; k < s.length; k++) {
    if (s[k] === '\\') { k++; continue }
    if (s[k] === '[') depth++
    else if (s[k] === ']') { if (!depth) break; depth-- }
  }
  if (k >= s.length || s[k + 1] !== '(') return null
  let e = k + 2
  for (; e < s.length; e++) {
    if (s[e] === '\\') { e++; continue }
    if (s[e] === ')') break
  }
  if (e >= s.length) return null
  return { text: s.slice(i + 1, k), target: s.slice(k + 2, e).replace(/\\(.)/g, '$1').trim(), end: e + 1 }
}

// The next unescaped ** from s[from].
function boldEnd(s, from) {
  for (let k = from; k < s.length - 1; k++) {
    if (s[k] === '\\') { k++; continue }
    if (s[k] === '*' && s[k + 1] === '*') return k
  }
  return -1
}

// The _ that closes an italic opened at s[from - 1]: not followed by a letter or digit.
function italicEnd(s, from) {
  for (let k = from; k < s.length; k++) {
    if (s[k] === '\\') { k++; continue }
    if (s[k] === '_' && !WORD_CHAR.test(s.charAt(k + 1))) return k
  }
  return -1
}

const MARK_ORDER = t => RICH_TEXT.marks.indexOf(t)
const withMark = (marks, mark) => (marks.some(m => m.type === mark.type) ? marks : [...marks, mark].sort((a, b) => MARK_ORDER(a.type) - MARK_ORDER(b.type)))

function pushText(out, text, marks) {
  if (!text) return
  const last = out[out.length - 1]
  if (last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) { last.text += text; return }
  out.push(marks.length ? { type: 'text', text, marks } : { type: 'text', text })
}

// A link's mark from what the model wrote in its (): a ref of the email's or
// the brief's links, or a link field; else none, with a note.
function linkMark(target, ctx) {
  const ref = REF.exec(target)
  if (ref) {
    const href = fieldOf(ctx.links, 'L' + Number(ref[1]))
    if (typeof href === 'string' && href) return { type: 'link', attrs: { href } }
    ctx.notes.push(NOTE.newLink)
    return null
  }
  const f = FIELD_TARGET.exec(target)
  if (f) {
    const def = fieldOf(ctx.defs, f[1])
    if (def?.type === 'link') return { type: 'link', attrs: { href: '{' + f[1] + '}' } }
    ctx.notes.push(def ? NOTE.wordsAsLink('{' + f[1] + '}') : NOTE.notFieldLink('{' + f[1] + '}'))
    return null
  }
  ctx.notes.push(NOTE.newLink)
  return null
}

// A field the model wrote in rich text: a words field of the kind, else dropped with a note.
function fieldNode(f, marks, ctx) {
  if (f.bad) { ctx.notes.push(NOTE.notField(clip(f.bad, 40))); return null }
  const def = fieldOf(ctx.defs, f.key)
  if (!def) { ctx.notes.push(NOTE.notField('{' + f.key + '}')); return null }
  if (def.type === 'link') { ctx.notes.push(NOTE.linkAsWords('{' + f.key + '}')); return null }
  return marks.length ? { type: 'field', attrs: { key: f.key }, marks } : { type: 'field', attrs: { key: f.key } }
}

// One line's inline markup as nodes.
function parseInline(s, marks, ctx) {
  const out = []
  let buf = ''
  const flush = () => { pushText(out, buf, marks); buf = '' }
  for (let i = 0; i < s.length;) {
    const c = s[i]
    if (c === '\\') { buf += i + 1 < s.length ? s[i + 1] : c; i += 2; continue }
    if (c === '*' && s[i + 1] === '*') {
      const j = boldEnd(s, i + 2)
      if (j > i + 2) { flush(); out.push(...parseInline(s.slice(i + 2, j), withMark(marks, { type: 'bold' }), ctx)); i = j + 2; continue }
      buf += '**'; i += 2; continue
    }
    if (c === '_' && !WORD_CHAR.test(s.charAt(i - 1)) && s.charAt(i + 1).trim()) {
      const j = italicEnd(s, i + 1)
      if (j > i + 1) { flush(); out.push(...parseInline(s.slice(i + 1, j), withMark(marks, { type: 'italic' }), ctx)); i = j + 1; continue }
    }
    if (c === '[' && !ctx.inLink) {
      const l = linkAt(s, i)
      if (l) {
        flush()
        const mark = linkMark(l.target, ctx)
        const inner = parseInline(l.text, mark ? withMark(marks, mark) : marks, { ...ctx, inLink: true })
        // [L1](L1): the link's own words (its address as the person had it) for the ref.
        const ref = mark && REF.exec(l.target) ? 'L' + Number(REF.exec(l.target)[1]) : null
        const own = ref ? fieldOf(ctx.linkWords, ref) ?? mark.attrs.href : null
        out.push(...(own ? inner.map(n => (n.type === 'text' && n.text.trim().toUpperCase() === ref ? { ...n, text: own } : n)) : inner))
        i = l.end
        continue
      }
    }
    if (c === '{') {
      const f = fieldAt(s, i)
      if (f) {
        flush()
        const node = fieldNode(f, marks, ctx)
        if (node) out.push(node)
        i = f.end
        continue
      }
    }
    buf += c
    i++
  }
  flush()
  // Text nodes next to each other with the same marks (a nested part's) join.
  return out.reduce((acc, n) => {
    if (n.type === 'text') pushText(acc, n.text, n.marks ?? [])
    else acc.push(n)
    return acc
  }, [])
}

// A line holding only \ is empty.
const lineNodes = (s, ctx) => (s === '\\' ? [] : parseInline(s, [], ctx))

const HEADING = /^(#{1,6})(?:[ \t]+(.*))?$/
const BULLET = /^[ \t]*([-*])(?:[ \t]+(.*))?$/
const ORDERED = /^[ \t]*\d{1,3}([.)])(?:[ \t]+(.*))?$/

/**
 * Markup back to a tree (7.3.2), with the notes of 7.3.3 for what was left
 * out. Not cleaned: the caller runs cleanRichText(). defs: fieldMap(kind.fields);
 * links: { L1: href } (own keys only); linkWords: { L1: words } for a link
 * whose words are its own address, put back for [L1](L1) (else the address
 * itself). -> { doc, notes }
 */
export function wordsToDoc(words, { defs = {}, links = {}, linkWords = {} } = {}) {
  const notes = []
  const ctx = { defs, links, linkWords, notes, inLink: false }
  const blocks = []
  let para = null, list = null
  const nodesOf = lines => {
    const content = []
    lines.forEach((l, i) => { if (i) content.push({ type: 'hardBreak' }); content.push(...lineNodes(l, ctx)) })
    return content
  }
  const endPara = () => {
    if (!para) return
    const content = para.length === 1 && para[0] === '\\' ? [] : nodesOf(para)
    blocks.push(content.length ? { type: 'paragraph', content } : { type: 'paragraph' })
    para = null
  }
  const endList = () => {
    if (!list) return
    blocks.push({
      type: list.type,
      content: list.items.map(lines => {
        const content = nodesOf(lines)
        return { type: 'listItem', content: [content.length ? { type: 'paragraph', content } : { type: 'paragraph' }] }
      }),
    })
    list = null
  }
  for (const line of plainChars(words).split('\n')) {
    // A blank line ends a paragraph; a list ends only at a line that is none of its items.
    if (!line.trim()) { endPara(); continue }
    const h = HEADING.exec(line)
    if (h) {
      endPara(); endList()
      const content = lineNodes(h[2] ?? '', ctx)
      const attrs = { level: h[1].length <= 2 ? 2 : 3 }
      blocks.push(content.length ? { type: 'heading', attrs, content } : { type: 'heading', attrs })
      continue
    }
    const bullet = BULLET.exec(line)
    const item = bullet || ORDERED.exec(line)
    if (item) {
      endPara()
      const type = bullet ? 'bulletList' : 'orderedList'
      if (!list || list.type !== type || list.marker !== item[1]) { endList(); list = { type, marker: item[1], items: [] } }
      list.items.push([item[2] ?? ''])
      continue
    }
    if (list && /^[ \t]/.test(line)) { list.items[list.items.length - 1].push(line.replace(/^[ \t]+/, '')); continue }
    endList()
    ;(para ||= []).push(line)
  }
  endPara()
  endList()
  return { doc: { type: 'doc', content: blocks.length ? blocks : [{ type: 'paragraph' }] }, notes: [...new Set(notes)] }
}

/**
 * A one-line box from the model's words (7.3.2, 7.3.3): escapes read back,
 * line breaks and tabs as spaces, ** taken out, [words](anything) as its
 * words, a field kept only when it is a words field of the kind (in the
 * subject one of only, when given; in a heading or a button's words, with
 * empties false, a maybe_empty field only when had holds it), any other
 * brace stored doubled. box names the box in the empty-field note.
 * -> { text, notes }
 */
export function cleanLine(words, { defs = {}, only = null, had = [], empties = true, box = 'the heading' } = {}) {
  const notes = []
  const parts = []
  const keep = f => {
    if (f.bad) { notes.push(NOTE.notField(clip(f.bad, 40))); return null }
    const k = '{' + f.key + '}'
    const def = fieldOf(defs, f.key)
    if (!def) notes.push(NOTE.notField(k))
    else if (def.type === 'link') notes.push(NOTE.linkAsWords(k))
    else if (only && !only.includes(f.key)) notes.push(NOTE.subject(k))
    else if (!empties && def.maybe_empty && !had.includes(f.key)) notes.push(NOTE.emptyIn(k, box))
    else return f.key
    return null
  }
  const read = s => {
    let buf = ''
    const flush = () => { if (buf) parts.push({ text: buf }); buf = '' }
    for (let i = 0; i < s.length;) {
      const c = s[i]
      if (c === '\\') { buf += i + 1 < s.length ? s[i + 1] : c; i += 2; continue }
      if (c === '*' && s[i + 1] === '*') { i += 2; continue }
      if (c === '[') {
        const l = linkAt(s, i)
        if (l) { flush(); read(l.text); i = l.end; continue }
      }
      if (c === '{') {
        const f = fieldAt(s, i)
        if (f) { flush(); const key = keep(f); if (key) parts.push({ field: key }); i = f.end; continue }
      }
      buf += c
      i++
    }
    flush()
  }
  read(plainChars(words).replace(/\n/g, ' '))
  const text = parts.map(p => (p.field ? '{' + p.field + '}' : p.text.replace(/[{}]/g, c => c + c))).join('').replace(/\s+/g, ' ').trim()
  return { text, notes: [...new Set(notes)] }
}

// ── Facts: addresses, phone numbers and amounts (7.3.5) ─────

const webKey = u => u.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '')
const trimPunct = w => w.replace(/^[([{<"'\u2018\u201c]+/, '').replace(/[)\]}>"'.,;:!?\u2019\u201d]+$/, '')

/**
 * typedLink() for words in prose: a bare domain counts only when it ends in
 * lower case (thaigarden.co.uk, ThaiGarden.co.uk), so a missing space after
 * a full stop ("brunch.Parking", "soon.Thanks") or a name ("Mr.Smith") stays
 * words. An address with a scheme, mailto:, tel:, www. or a site path is as
 * typedLink() takes it.
 */
function proseLink(w, opts) {
  const t = typedLink(w, opts)
  if (!t || t !== 'https://' + w.trim() || /^www\./i.test(w)) return t
  const host = w.trim().split(/[/?#:]/)[0]
  const end = host.slice(host.lastIndexOf('.') + 1)
  return end === end.toLowerCase() ? t : null
}

// A word as an address's compare key, or null.
function addressKey(w) {
  if (/^[^@\s:/]+@[^@\s]+\.[^@\s]+$/.test(w)) return 'mail:' + w.toLowerCase()
  const t = proseLink(w, { mail: true, paths: false })
  if (t) {
    if (/^mailto:/i.test(t)) return 'mail:' + t.slice(7).split('?')[0].toLowerCase()
    if (/^tel:/i.test(t)) { const d = t.replace(/\D/g, ''); return d ? 'tel:' + d : null }
    return 'web:' + webKey(t)
  }
  return /^www\./i.test(w) ? 'web:' + webKey(w) : null
}

// A phone number: 7 or more digits with only spaces, +, -, (, ), . or / between.
const PHONE = /\+?\(?\d(?:[\s()+./-]*\d){6,}/g
// Dates (15.05.2026, 15/05/26, 2026-05-15) and times (19.30, 12.00-22.00)
// are taken out before phone numbers are looked for, so they never count as one.
const DATE = /(?<![\d./-])(?:\d{1,2}([./-])\d{1,2}\1(?:\d{4}|\d{2})|\d{4}([./-])\d{1,2}\2\d{1,2})(?![./-]?\d)/g
const TIME = /(?<![\d.,:])\d{1,2}[.:]\d{2}(?![.,:]?\d)/g
// An amount: a currency sign or code before or after a number, or a number before %.
const NUM = '\\d+(?:[.,]\\d+)*'
const CUR_CODES = ['GBP', 'EUR', 'USD', 'CHF', 'JPY', 'AUD', 'CAD', 'NZD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'TRY', 'AED', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR', 'EGP', 'ZAR', 'INR', 'SGD', 'HKD', 'THB']
const CUR = '[£€$¥]|(?<![A-Za-z])(?:' + CUR_CODES.join('|') + ')(?![A-Za-z])'
const MONEY = new RegExp('(' + CUR + ')\\s?(' + NUM + ')|(' + NUM + ')\\s?(' + CUR + ')', 'g')
const PERCENT = new RegExp('(' + NUM + ')\\s?%', 'g')
const SIGN_OF = { GBP: '£', EUR: '€', USD: '$', JPY: '¥' }

// A number as one compare form: the last . or , with one or two digits after
// it is the decimal point, any other groups thousands ('24,50' and '24.50'
// are 24.50; '1.000' is 1000).
function numberKey(num) {
  const m = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(num)
  const v = Number(m[1].replace(/[.,]/g, '') + (m[2] ? '.' + m[2] : ''))
  return Number.isInteger(v) ? String(v) : v.toFixed(2)
}

/**
 * The address-, phone- and amount-like tokens in plain words (7.3.5), each
 * once as a compare key: an address is whatever typedLink(t, { mail: true,
 * paths: false }) takes (a bare domain only with a lower-case ending), a
 * word with @ and a dot after it, or one starting www. (web:host/path,
 * mail:..., tel:digits); a phone number is 7 or more digits with only
 * spaces, +, -, (, ), . or / between, dates and times left out (tel:digits);
 * an amount is a currency sign or code before or after a number
 * ('£24.50', '24,50 €', 'GBP 24.50', all as '£24.50') or a number before %.
 * -> [{ kind: 'address' | 'amount', key }]
 */
export function factTokens(text) {
  const s = plainChars(text)
  const out = new Map()
  const add = (kind, key) => { if (key && !out.has(key)) out.set(key, { kind, key }) }
  for (const raw of s.split(/\s+/)) {
    const w = trimPunct(raw)
    if (w) add('address', addressKey(w))
  }
  for (const m of s.replace(DATE, ' ').replace(TIME, ' ').matchAll(PHONE)) {
    const d = m[0].replace(/\D/g, '')
    if (d.length >= 7) add('address', 'tel:' + d)
  }
  for (const m of s.matchAll(MONEY)) {
    const cur = (m[1] ?? m[4]).toUpperCase()
    add('amount', (SIGN_OF[cur] ?? cur) + numberKey(m[2] ?? m[3]))
  }
  for (const m of s.matchAll(PERCENT)) add('amount', numberKey(m[1]) + '%')
  return [...out.values()]
}

/**
 * The addresses in a brief that typedLink(s, { mail: true, paths: true })
 * takes (https://..., a bare domain with a lower-case ending, mailto:, tel:,
 * www., a site path), in order, each once. -> [{ typed, href }]
 */
export function briefLinks(brief) {
  const out = [], seen = new Set()
  for (const raw of plainChars(brief).split(/\s+/)) {
    const typed = trimPunct(raw)
    if (typed.length < 2) continue
    const href = proseLink(typed, { mail: true, paths: true })
    if (!href || seen.has(href)) continue
    seen.add(href)
    out.push({ typed, href })
  }
  return out
}

// A field as a word for the fact check, so "{brand}.co.uk",
// "bookings@{brand}.co.uk" and "www.{brand}.com" read as addresses (a
// space would hide them). Letters only, so it can sit in a host name.
const factWord = key => 'field' + String(key).replace(/[^a-z]/g, '') + 'x'

// A rich text's plain words for the fact check: text nodes, a field as a word.
function docPlain(doc) {
  const line = nodes => arr(nodes).map(n => (n.type === 'text' ? n.text : n.type === 'hardBreak' ? '\n' : n.type === 'field' ? factWord(n.attrs?.key) : ' ')).join('')
  return cleanRichText(doc).content.map(b => (b.type === 'paragraph' || b.type === 'heading'
    ? line(b.content)
    : b.content.map(it => it.content.map(p => line(p.content)).join('\n')).join('\n'))).join('\n')
}

const linePlain = text => lineTokens(lineOf(text)).parts.map(p => p.text ?? p.bad ?? factWord(p.field)).join('')

// The compare keys of every fact in the email as sent (its words and its
// links, pictures' and buttons' too) and in the brief; a web address's host
// counts too (the model is given it).
function factKeys(draft, brief) {
  const keys = new Set()
  const add = text => {
    for (const t of factTokens(text)) {
      keys.add(t.key)
      if (t.key.startsWith('web:')) keys.add('web:' + t.key.slice(4).split(/[/?#:]/)[0])
    }
  }
  add(linePlain(draft?.subject))
  add(linePlain(draft?.preheader))
  add(brief)
  for (const b of flatBlocks(isObj(draft?.design) ? draft.design.blocks : [])) {
    const d = isObj(b.data) ? b.data : {}
    if (b.type === 'heading') add(linePlain(d.text))
    if (b.type === 'details') add(linePlain(d.heading))
    if (b.type === 'button') { add(linePlain(d.label)); add(lineOf(d.link)) }
    if (b.type === 'image') { add(lineOf(d.alt)); add(lineOf(d.link)) }
    if (RICH.includes(b.type)) {
      add(docPlain(d.doc))
      for (const href of richTextParts(cleanRichText(d.doc)).links) add(href)
    }
  }
  return keys
}

// ── What a box shows (7.3.4) ────────────────────────────────

// A link as a thing: a link field of the kind by its key, a typed address
// as 'link:' + the address as stored; else null.
function linkThing(href, defs) {
  const s = lineOf(href).trim()
  if (!s) return null
  const f = LINK_FIELD.exec(s)
  if (f) return fieldOf(defs, f[1])?.type === 'link' ? f[1] : null
  const t = typedLink(s, { mail: true, paths: true })
  return t ? 'link:' + t : null
}

// The words fields of the kind a one-line box holds (fields that aren't the
// kind's, and link fields in the words, are errors already: they don't count).
function lineFields(text, defs) {
  return lineTokens(lineOf(text)).parts.filter(p => p.field && fieldOf(defs, p.field) && fieldOf(defs, p.field).type !== 'link').map(p => p.field)
}

// Every field filled, but the maybe_empty ones other than the thing blank:
// what a guest with the fewest details gets.
function fillFor(thing, defs) {
  const values = {}
  for (const key of Object.keys(defs)) values[key] = defs[key]?.maybe_empty && key !== thing ? '' : 'x'
  return values
}

// The things in a cleaned rich text node and everything in it.
function nodeThings(node, defs, out = new Set()) {
  if (!isObj(node)) return out
  if (node.type === 'field') {
    const def = fieldOf(defs, node.attrs?.key)
    if (def && def.type !== 'link') out.add(node.attrs.key)
  }
  for (const m of arr(node.marks)) if (m.type === 'link') { const t = linkThing(m.attrs?.href, defs); if (t) out.add(t) }
  for (const c of arr(node.content)) nodeThings(c, defs, out)
  return out
}

// The maybe_empty fields of one line, paragraph, heading or list item that
// sit together with other words or other fields (spaces and punctuation don't count).
function joinsIn(parts, defs) {
  const keys = parts.filter(p => p.field).map(p => p.field)
  const words = parts.some(p => p.words && /[\p{L}\p{N}]/u.test(p.words))
  return keys.filter(k => fieldOf(defs, k)?.maybe_empty && (words || keys.some(o => o !== k)))
}

// A unit's words (its fields not counted): runs of letters and digits, "you're" one word.
const WORD_RUN = /[\p{L}\p{N}]+(?:['\u2019][\p{L}\p{N}]+)*/gu
const wordsIn = parts => parts.reduce((n, p) => n + (p.words ? (String(p.words).match(WORD_RUN) || []).length : 0), 0)

// How many more words a box may put on a line with a maybe_empty field than
// its own longest such line had: a greeting reworded ("Hi {guest_name}," as
// "Hi there {guest_name}!"), never a sentence folded in (7.3.4, the join).
const JOIN_MORE_WORDS = 2

// One unit's joins into the box's: joins (Set) and joinWords (Map key -> the
// most words a unit holding that join has).
function addJoins(parts, defs, joins, joinWords) {
  const keys = joinsIn(parts, defs)
  if (!keys.length) return
  const n = wordsIn(parts)
  for (const k of keys) { joins.add(k); joinWords.set(k, Math.max(joinWords.get(k) ?? 0, n)) }
}

const nodeParts = nodes => arr(nodes).map(n => (n.type === 'field' ? { field: n.attrs.key } : { words: n.type === 'text' ? n.text : '' }))

// One box's things: { holds, sure, joins, joinWords }.
function thingsOf(box, value, link, defs) {
  const holds = new Set(), sure = new Set(), joins = new Set(), joinWords = new Map()
  if (box.type === 'line') {
    // The subject is never left out (plainLine()). The inbox line is only the
    // hidden <mj-preview>, cut short by inbox lists and no part of the plain
    // text: it holds things, and shows none of them for sure.
    for (const k of lineFields(value, defs)) { holds.add(k); if (box.where !== 'preheader') sure.add(k) }
    return { holds, sure, joins, joinWords }
  }
  if (box.type === 'heading' || box.type === 'button') {
    const text = lineOf(value)
    const things = lineFields(text, defs)
    const l = box.type === 'button' ? linkThing(link, defs) : null
    if (l) things.push(l)
    // A button is drawn only with its link: a maybe_empty link field hides it.
    const linkField = box.type === 'button' ? LINK_FIELD.exec(lineOf(link).trim())?.[1] : null
    for (const t of things) {
      holds.add(t)
      const values = fillFor(t, defs)
      const drawn = !lineHoldsEmpty(text, values, defs) && fillLine(text, values, defs).trim() !== ''
        && !(box.type === 'button' && (!l || (linkField && fieldOf(defs, linkField)?.maybe_empty && linkField !== t)))
      if (drawn) sure.add(t)
    }
    addJoins(lineTokens(text).parts.map(p => (p.field ? { field: p.field } : { words: p.text ?? p.bad })), defs, joins, joinWords)
    return { holds, sure, joins, joinWords }
  }
  const doc = cleanRichText(value)
  nodeThings(doc, defs, holds)
  for (const t of holds) {
    const ctx = { values: fillFor(t, defs), defs }
    if (doc.content.some(b => { const k = kept(b, ctx); return !!k && nodeThings(k, defs).has(t) })) sure.add(t)
  }
  for (const b of doc.content) {
    const units = b.type === 'bulletList' || b.type === 'orderedList' ? b.content.map(it => it.content.flatMap(p => arr(p.content))) : [arr(b.content)]
    for (const u of units) addJoins(nodeParts(u), defs, joins, joinWords)
  }
  return { holds, sure, joins, joinWords }
}

/**
 * Per box: the things (the kind's field keys, typed addresses as
 * 'link:' + the address) it holds, the ones it shows for sure (with every
 * maybe_empty field but the thing blank, by kept() and lineHoldsEmpty(), the
 * renderer's own rules; the subject shows all it holds, the inbox line none),
 * and the maybe_empty fields it holds together with other words or fields,
 * with the most words one of its lines puts beside each.
 * -> Map(ref -> { holds: Set, sure: Set, joins: Set, joinWords: Map })
 */
export function shown(draft, kind, boxes) {
  const defs = fieldMap(kind?.fields)
  const out = new Map()
  for (const box of arr(boxes)) out.set(box.ref, thingsOf(box, valueOf(draft, box), buttonLink(draft, box), defs))
  return out
}

// ── Names in notes ──────────────────────────────────────────

// A box's words as the person reads them, fields as {key}.
function wordsOf(box, value) {
  if (RICH.includes(box.type)) {
    const line = nodes => arr(nodes).map(n => (n.type === 'text' ? n.text : n.type === 'field' ? '{' + n.attrs.key + '}' : ' ')).join('')
    return cleanRichText(value).content.map(b => (b.type === 'paragraph' || b.type === 'heading'
      ? line(b.content) : b.content.map(it => it.content.map(p => line(p.content)).join(' ')).join(' '))).join(' ')
  }
  return lineTokens(lineOf(value)).parts.map(p => (p.field ? '{' + p.field + '}' : p.text ?? p.bad)).join('')
}

/**
 * A box's name in notes: 'the subject', 'the inbox line', 'the heading
 * "You're booked, {guest_name}!"' (its words as sent, the first 30
 * characters, then ...).
 */
export function boxName(box) {
  if (box?.where === 'subject') return 'the subject'
  if (box?.where === 'preheader') return 'the inbox line'
  const what = 'the ' + String(BLOCK_LABELS[box?.type] || 'block').toLowerCase()
  const words = clip(wordsOf(box || {}, box?.old).replace(/\s+/g, ' ').trim())
  return words ? what + ' "' + words + '"' : what
}

// The words a typed link was on in a box as sent (a button's words for a button).
function linkWordsIn(box, href) {
  if (box.type === 'button') return clip(wordsOf(box, box.old).trim())
  let words = ''
  const walk = n => {
    if (!isObj(n) || words) return
    const inline = arr(n.content).filter(c => c.type === 'text' || c.type === 'field')
    if (inline.length) {
      const run = []
      for (const c of arr(n.content)) {
        if (linkThing(hrefOf(c), {}) === href) run.push(c.type === 'text' ? c.text : '{' + c.attrs.key + '}')
        else if (run.length) break
      }
      if (run.length) { words = run.join(''); return }
    }
    arr(n.content).forEach(walk)
  }
  walk(cleanRichText(box.old))
  return clip(words.replace(/\s+/g, ' ').trim())
}

const thingName = t => '{' + t + '}'

// ── The answer into a proposal ──────────────────────────────

// Whether two rich texts are the same once cleaned: marks in one order, text
// nodes with the same marks joined.
function canon(doc) {
  const inline = list => {
    const out = []
    for (const n of arr(list)) {
      const marks = arr(n.marks).slice().sort((a, b) => MARK_ORDER(a.type) - MARK_ORDER(b.type))
      const last = out[out.length - 1]
      if (n.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) { last.text += n.text; continue }
      const copy = { ...n }
      delete copy.marks
      out.push(marks.length ? { ...copy, marks } : copy)
    }
    return out
  }
  const block = b => (b.type === 'bulletList' || b.type === 'orderedList'
    ? { type: b.type, content: b.content.map(it => ({ type: 'listItem', content: it.content.map(block) })) }
    : (b.content ? { ...b, content: inline(b.content) } : b))
  return JSON.stringify(cleanRichText(doc).content.map(block))
}

const emptyDocOf = doc => !nodeHasWords(cleanRichText(doc))
function nodeHasWords(n) {
  if (!isObj(n)) return false
  if (n.type === 'field' || (n.type === 'text' && String(n.text).trim())) return true
  return arr(n.content).some(nodeHasWords)
}
const hasUnderline = n => isObj(n) && (arr(n.marks).some(m => m.type === 'underline') || arr(n.content).some(hasUnderline))

/**
 * The model's answer into a proposal (7.3.3 to 7.3.5). The draft is not
 * changed; every part Pepper didn't write is returned exactly as sent (a
 * structuredClone with the boxes set).
 *   answer: { boxes: [{ ref, words }] }; input: assistBoxes()'s result
 *   -> { proposal: { subject, preheader, design },
 *        changed: [{ ref, where, block, type, name }], notes: [string] }
 * In order: the answer's boxes (refs to write only, the first of each,
 * words that are strings); each read (cleanLine(), or wordsToDoc() then
 * cleanRichText()) and sent back to its words as sent at the first check it
 * fails: empty, past its limit, a new address, phone number or amount, a new
 * join of a maybe_empty field with other words (or one the box had, with more
 * than JOIN_MORE_WORDS words more on its line); words exactly as sent are no
 * change; then the keep rule, until nothing a guest saw is missing (the inbox
 * line holds, never shows for sure); then a note for underlining that went.
 * Notes in box order, each once.
 */
export function applyWords(draft, kind, answer, input) {
  const defs = fieldMap(kind?.fields)
  const boxes = arr(input?.boxes)
  const write = new Set(arr(input?.write))
  const links = Object.create(null), linkWords = Object.create(null)
  for (const l of arr(input?.links)) {
    links[l.ref] = l.href
    if (typeof l.words === 'string' && l.words) linkWords[l.ref] = l.words
  }
  const proposal = structuredClone({ subject: draft?.subject, preheader: draft?.preheader, design: draft?.design })
  const notes = []
  const note = (at, text) => notes.push({ at, text })

  const said = new Map()
  for (const a of arr(answer?.boxes)) {
    if (isObj(a) && typeof a.ref === 'string' && write.has(a.ref) && typeof a.words === 'string' && !said.has(a.ref)) said.set(a.ref, a.words)
  }

  const facts = factKeys(draft, input?.brief)
  const changed = new Map()
  boxes.forEach((box, at) => {
    // Not written, or written back exactly as sent: no change (and nothing the
    // markup leaves out, such as underline, goes).
    if (!said.has(box.ref) || said.get(box.ref) === box.words) return
    const name = boxName(box)
    const link = buttonLink(draft, box)
    let value, empty, wasEmpty, long, plain
    if (RICH.includes(box.type)) {
      const r = wordsToDoc(said.get(box.ref), { defs, links, linkWords })
      r.notes.forEach(n => note(at, n))
      value = cleanRichText(r.doc)
      if (canon(value) === canon(box.old)) return
      const parts = richTextParts(value)
      empty = emptyDocOf(value)
      wasEmpty = emptyDocOf(box.old)
      long = parts.chars > LIMITS.text || parts.nodes > LIMITS.textNodes
      plain = docPlain(value)
    } else {
      const old = lineOf(box.old)
      const r = cleanLine(said.get(box.ref), {
        defs,
        only: box.where === 'subject' && Array.isArray(kind?.subject_fields) ? kind.subject_fields : null,
        had: lineTokens(old).parts.filter(p => p.field).map(p => p.field),
        empties: box.type === 'line',
        box: box.type === 'button' ? 'the button\'s words' : 'the heading',
      })
      r.notes.forEach(n => note(at, n))
      value = r.text
      if (value === old) return
      empty = !value.trim()
      wasEmpty = !old.trim()
      long = value.length > box.max
      plain = linePlain(value)
    }
    if (empty) { if (!wasEmpty) note(at, 'Pepper left ' + name + ' empty, so it keeps its words.'); return }
    if (long) { note(at, 'Pepper\'s words for ' + name + ' were too long, so it keeps its words.'); return }
    const made = factTokens(plain).filter(t => !facts.has(t.key))
    if (made.length) {
      note(at, made.some(t => t.kind === 'address')
        ? 'Pepper wrote an address or phone number that isn\'t in the email or what you asked for, so ' + name + ' keeps its words.'
        : 'Pepper wrote a price or an offer that isn\'t in the email or what you asked for, so ' + name + ' keeps its words.')
      return
    }
    // A join counts per line: a new one, or one the person made with more
    // than a few words put beside it (their longest such line, plus two).
    const had = thingsOf(box, box.old, link, defs).joinWords
    const joined = [...thingsOf(box, value, link, defs).joinWords].find(([k, n]) => !had.has(k) || n > had.get(k) + JOIN_MORE_WORDS)
    if (joined) {
      const [k] = joined
      note(at, had.has(k)
        ? thingName(k) + ' can be empty, and then its whole line is left out, so Pepper may not put more words on its line: ' + name + ' keeps its words.'
        : thingName(k) + ' can be empty, and then its whole line is left out, so it stays on a line of its own: ' + name + ' keeps its words.')
      return
    }
    changed.set(box.ref, value)
  })
  for (const box of boxes) if (changed.has(box.ref)) setValue(proposal, box, changed.get(box.ref))

  // The keep rule (7.3.4): a thing some box held before is still held after;
  // one the opened email held before (any box but the inbox line, which is
  // only the hidden preview) is still held there; one it showed for sure is
  // still shown for sure. While one is missing, every changed box whose old
  // words held it goes back (the inbox line only for a thing left out).
  const before = shown(draft, kind, boxes)
  const union = (map, part, open = false) => {
    const s = new Set()
    for (const [ref, v] of map) if (!open || ref !== 'preheader') for (const t of v[part]) s.add(t)
    return s
  }
  const heldBefore = union(before, 'holds'), openBefore = union(before, 'holds', true), sureBefore = union(before, 'sure')
  for (let round = 0; round <= boxes.length; round++) {
    const after = shown(proposal, kind, boxes)
    const heldAfter = union(after, 'holds'), openAfter = union(after, 'holds', true), sureAfter = union(after, 'sure')
    const lost = new Set([...heldBefore].filter(t => !heldAfter.has(t)))
    const inbox = new Set([...openBefore].filter(t => heldAfter.has(t) && !openAfter.has(t)))
    const hidden = new Set([...sureBefore].filter(t => openAfter.has(t) && !sureAfter.has(t)))
    if (!lost.size && !inbox.size && !hidden.size) break
    let back = 0
    boxes.forEach((box, at) => {
      if (!changed.has(box.ref)) return
      const held = [...before.get(box.ref).holds]
      const gone = held.find(t => lost.has(t))
      const moved = gone || box.ref === 'preheader' ? null : held.find(t => inbox.has(t) || hidden.has(t))
      const t = gone || moved
      if (!t) return
      const what = t.startsWith('link:') ? 'the link on "' + linkWordsIn(box, t) + '"' : thingName(t)
      note(at, gone
        ? 'Pepper left out ' + what + ', so ' + boxName(box) + ' keeps its words.'
        : inbox.has(t)
          ? 'Pepper put ' + what + ' only in the inbox line, which the opened email doesn\'t show, so ' + boxName(box) + ' keeps its words.'
          : 'Pepper put ' + what + ' where an empty field could hide it, so ' + boxName(box) + ' keeps its words.')
      putBack(proposal, draft, box)
      changed.delete(box.ref)
      back++
    })
    if (!back) break
  }

  boxes.forEach((box, at) => {
    if (changed.has(box.ref) && RICH.includes(box.type) && hasUnderline(cleanRichText(box.old))) {
      note(at, 'Pepper\'s words for ' + boxName(box) + ' have no underlining: put it back with the U button if you want it.')
    }
  })

  const seen = new Set()
  const ordered = notes.map((n, i) => ({ ...n, i })).sort((a, b) => a.at - b.at || a.i - b.i)
    .map(n => n.text).filter(t => (seen.has(t) ? false : seen.add(t)))
  return {
    proposal,
    changed: boxes.filter(b => changed.has(b.ref)).map(b => ({ ref: b.ref, where: b.where, block: b.block, type: b.type, name: boxName(b) })),
    notes: ordered,
  }
}
