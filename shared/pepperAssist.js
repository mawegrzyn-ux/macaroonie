// shared/pepperAssist.js (pepper, public): the parts every "Write with
// Pepper" assist in a designer shares (docs/claude/areas/pepper.md; the
// Pepper in the designers spec, sections 2.0 to 2.0.3 and 4.2). The email
// designer was the first (shared/emailAssist.js); the printed menu, kiosk,
// till layout and menu screen designers follow it.
//
// Pure: no model call and no database. Each designer keeps its own rule
// file (which boxes, their refs, limits and how a box's words are read and
// set back), and runs the model's answer through applyBoxes() here, so the
// keep rule is one implementation (rule 12).
//
//   BRIEF_MAX, TOKENS_MAX, ASSIST_PICKS, addToBrief(brief, words)
//       the brief's limit, the answer's token limit, the four quick words.
//   plainChars(s), clip(s, n)   words cleaned of what breaks builds (rule 25);
//       words cut short for a note.
//   tokenBudget(boxes, write)   the answer's token budget, or null past TOKENS_MAX.
//   factTokens(text), factSet(texts), briefLinks(brief)
//       addresses, phone numbers and amounts as compare keys (2.0.2, facts).
//   claimWords({ tagLabels, names }), newClaims(text, { had, claims })
//       allergen and diet words (2.0.2, claims).
//   emptyAllowed(box, { oneBox, fillEmpty, empty })   whether an empty box may be written (2.0.1).
//   applyBoxes(boxes, answer, opts), orderNotes(notes)
//       the keep rule: which boxes take Pepper's words, with a note for each
//       that keeps its own.

import { typedLink } from './links.js'
import { STANDARD_ALLERGENS } from './menuTags.js'
import { ASSISTANT_NAME } from './assistant.js'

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

/**
 * What a model can write that breaks builds and templates (rule 25) or a
 * line: U+2028 and U+2029 as line breaks, a tab or no-break space as a
 * space, zero-width characters and other control characters out.
 */
export function plainChars(s) {
  return String(s ?? '')
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/[\t\u00a0]/g, ' ')
    .replace(/[\ufeff\u200b-\u200d\u2060]/g, '')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '')
}

/**
 * Words cut to about n characters for a note, at a space where there is one
 * in the second half, so a field is never cut in two.
 */
export function clip(s, n = 30) {
  if (s.length <= n) return s
  const cut = s.slice(0, n + 1).lastIndexOf(' ')
  return s.slice(0, cut > n / 2 ? cut : n).trimEnd() + '...'
}

/**
 * The answer's token budget (guard rail 10): 1000, plus 100 for each box to
 * write, plus half the characters of their words as sent. null when it
 * would pass TOKENS_MAX: the ask is refused before any model call.
 *   boxes: [{ ref, words }]; write: [ref]
 */
export function tokenBudget(boxes, write) {
  const refs = arr(write)
  const chars = arr(boxes).filter(b => refs.includes(b.ref)).reduce((n, b) => n + lineOf(b.words).length, 0)
  const budget = 1000 + 100 * refs.length + Math.ceil(chars / 2)
  return budget > TOKENS_MAX ? null : budget
}

// ── Facts: addresses, phone numbers and amounts (2.0.2) ─────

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
 * The address-, phone- and amount-like tokens in plain words (2.0.2), each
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
 * The compare keys of every fact in some words (a design's words, its
 * links, the brief, the data the model is given), for applyBoxes()'s facts:
 * factTokens()'s keys, and a web address's host too (the model may be given it).
 */
export function factSet(texts) {
  const keys = new Set()
  for (const text of arr(texts)) {
    for (const t of factTokens(text)) {
      keys.add(t.key)
      if (t.key.startsWith('web:')) keys.add('web:' + t.key.slice(4).split(/[/?#:]/)[0])
    }
  }
  return keys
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

// ── Claims: allergen and diet words (2.0.2) ─────────────────

const LETTER = '[\\p{L}\\p{N}]'
const HYPHEN = '[-\\u2010\\u2011]'
// A claim's key: lower case, a run of spaces or hyphens as one '-', so "Dairy
// free" and "dairy-free" are one claim ("free from" keeps its own key).
const claimKey = s => String(s).toLowerCase().trim().replace(/[\s\-\u2010\u2011]+/g, '-')
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// A name as a pattern: any case, any spacing, a hyphen as any hyphen or a
// space, the last word with or without a plural s or es ("Nuts" finds
// "nut" and "nuts").
function namePattern(name) {
  const words = claimKey(name).split(/[\s-]+/).filter(Boolean)
  if (!words.length) return null
  const last = words.length - 1
  const stem = words[last].length > 3 && words[last].endsWith('s') ? words[last].slice(0, -1) : words[last]
  const body = [...words.slice(0, last), stem].map(escapeRe).join('(?:\\s+|' + HYPHEN + '\\s*)') + '(?:s|es)?'
  return '(?<!' + LETTER + ')' + body + '(?!' + LETTER + ')'
}

/**
 * The allergen and diet words Pepper may not add (2.0.2): the 14 allergens
 * (STANDARD_ALLERGENS, English), the group's own allergen and dietary tag
 * labels ("Vegan", "Gluten-free"), and names a designer adds (the kiosk:
 * the allergens in the design's language, ALLERGEN_NAMES in
 * shared/kioskText.js). newClaims() also finds any word ending "-free" and
 * the phrase "free from" without being told.
 * -> a frozen [{ key, re }] for newClaims()
 */
export function claimWords({ tagLabels = [], names = [] } = {}) {
  const out = [], seen = new Set()
  for (const name of [...STANDARD_ALLERGENS.map(a => a.label), ...arr(tagLabels), ...arr(names)]) {
    if (typeof name !== 'string' || !name.trim()) continue
    const key = claimKey(name)
    const pattern = namePattern(name)
    if (seen.has(key) || !pattern) continue
    seen.add(key)
    out.push(Object.freeze({ key, re: new RegExp(pattern, 'giu') }))
  }
  out.push(Object.freeze({ key: null, re: new RegExp('(?<!' + LETTER + ')' + LETTER + '+' + HYPHEN + 'free(?!' + LETTER + ')', 'giu') }))
  out.push(Object.freeze({ key: 'free from', re: new RegExp('(?<!' + LETTER + ')free\\s+from(?!' + LETTER + ')', 'giu') }))
  return Object.freeze(out)
}

const STANDARD_CLAIMS = claimWords()

// Every claim in some words: [{ key, word, from, to }] (a "-free" word's key is the word).
function claimsIn(text, claims) {
  const s = plainChars(text)
  const out = []
  for (const c of claims) {
    for (const m of s.matchAll(c.re)) out.push({ key: c.key ?? claimKey(m[0]), word: m[0], from: m.index, to: m.index + m[0].length })
  }
  return out
}

// The keys of "X free" written with a space in had: the box or the brief
// that says "nut free" holds Pepper's "nut-free". Read on the had side only,
// so "feel free" in Pepper's words is never a claim.
const SPACED_FREE = new RegExp('(?<!' + LETTER + ')(' + LETTER + '+)\\s+free(?!' + LETTER + ')', 'giu')
const spacedFree = text => [...plainChars(text).matchAll(SPACED_FREE)].map(m => claimKey(m[1]) + '-free')

/**
 * The allergen and diet words in text that the words in had (the box's own
 * words as sent, the brief) don't hold, each once, as Pepper wrote them; a
 * word inside a longer one found ("nut" in "nut-free") is named once, by
 * the longer. claims: claimWords()'s list (the 14 allergens alone when
 * not given). -> [string]
 */
export function newClaims(text, { had = [], claims = STANDARD_CLAIMS } = {}) {
  const held = new Set(arr(had).flatMap(h => [...claimsIn(h, claims).map(c => c.key), ...spacedFree(h)]))
  const found = claimsIn(text, claims).filter(c => !held.has(c.key))
  const out = [], keys = new Set()
  for (const c of found.sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (found.some(o => o !== c && o.from <= c.from && o.to >= c.to && o.to - o.from > c.to - c.from)) continue
    if (keys.has(c.key)) continue
    keys.add(c.key)
    out.push(c.word)
  }
  return out
}

// ── Empty boxes (2.0.1) ─────────────────────────────────────

/**
 * Whether Pepper may write a box (2.0.1): one with words always; an empty
 * one only when the person asked for that one box (oneBox), or ticked "Also
 * fill empty boxes" (fillEmpty). Code decides, never the model: a designer
 * leaves a box out of the refs to write when this is false. empty: the
 * designer's own reading of the box (a till pop-up titled "Pop-up"), else
 * its words as sent are blank.
 */
export function emptyAllowed(box, { oneBox = false, fillEmpty = false, empty } = {}) {
  const isEmpty = typeof empty === 'boolean' ? empty : !lineOf(box?.words).trim()
  return !isEmpty || oneBox === true || fillEmpty === true
}

// ── The answer into the boxes ───────────────────────────────

// 'a', 'a and b', 'a, b and c'.
const andList = parts => (parts.length <= 1 ? (parts[0] || '') : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1])

// A one-line box's words as read when a designer gives no reader of its
// own: the characters that break builds out, one line, trimmed.
const readLine = (box, words) => ({ value: plainChars(words).replace(/\s+/g, ' ').trim() })

/**
 * The keep rule every designer assist shares (2.0 point 4, 2.0.2): which of
 * the model's words go in. The draft is never touched: the caller sets the
 * changed boxes on its own copy.
 *   boxes:  [{ ref, words (as sent), old?, max?, ... }] in the order the notes follow
 *   answer: { boxes: [{ ref, words }] }
 *   opts:
 *     write   [ref]: the refs Pepper may write; any other is ignored
 *     read(box, words) -> { value, plain?, notes?, same?, empty?, wasEmpty?, long? }
 *             the box's reading of Pepper's words: value is what would be
 *             set, plain its words for the checks (value when not given),
 *             notes go in before any other, same is no change (value equal
 *             to the box's old words when not given), empty (plain is
 *             blank when not given), wasEmpty (the old words were blank),
 *             long (past box.max).
 *             One line, cleaned, when not given.
 *     facts   Set of factTokens() keys the design and the brief hold
 *             (factSet()); every box's words and the brief when not given
 *     claims  claimWords()'s list: when given, an allergen or diet word the
 *             box's own words and the brief don't hold keeps the box's words
 *     brief   the brief, for the facts and the claims
 *     check(box, value, plain) -> a note, or null: the designer's own last rule
 *     name(box) -> the box's name in notes (box.name, else its ref)
 *     where   the design in the facts note ('the email'; 'the design' when not given)
 *   -> { changed: Map(ref -> value), notes: [{ at, text }] } (at: the box's
 *      place in boxes; orderNotes() puts them in box order, each once)
 * In order: the answer's boxes (refs to write only, the first of each,
 * words that are strings); words exactly as sent are no change; each read,
 * and kept at the first check it fails: the same once read (no note),
 * empty (a note only when it had words), past its limit, a new address,
 * phone number or amount, a new allergen or diet word, the designer's check.
 */
export function applyBoxes(boxes, answer, opts = {}) {
  const list = arr(boxes)
  const write = new Set(arr(opts.write))
  const read = typeof opts.read === 'function' ? opts.read : readLine
  const brief = lineOf(opts.brief)
  const facts = opts.facts instanceof Set ? opts.facts : factSet([...list.map(b => lineOf(b.words)), brief])
  const where = opts.where || 'the design'
  const nameOf = typeof opts.name === 'function' ? opts.name : b => b.name || b.ref
  const notes = []
  const note = (at, text) => notes.push({ at, text })

  const said = new Map()
  for (const a of arr(answer?.boxes)) {
    if (isObj(a) && typeof a.ref === 'string' && write.has(a.ref) && typeof a.words === 'string' && !said.has(a.ref)) said.set(a.ref, a.words)
  }

  const changed = new Map()
  list.forEach((box, at) => {
    // Not written, or written back exactly as sent: no change.
    if (!said.has(box.ref) || said.get(box.ref) === box.words) return
    const r = read(box, said.get(box.ref)) || {}
    arr(r.notes).forEach(n => note(at, n))
    const old = lineOf(box.old ?? box.words)
    const value = r.value
    const plain = lineOf(r.plain ?? value)
    if (r.same ?? value === old) return
    const name = nameOf(box)
    if (r.empty ?? !plain.trim()) {
      if (!(r.wasEmpty ?? !old.trim())) note(at, ASSISTANT_NAME + ' left ' + name + ' empty, so it keeps its words.')
      return
    }
    if (r.long ?? (typeof box.max === 'number' && lineOf(value).length > box.max)) {
      note(at, ASSISTANT_NAME + '\'s words for ' + name + ' were too long, so it keeps its words.')
      return
    }
    const made = factTokens(plain).filter(t => !facts.has(t.key))
    if (made.length) {
      note(at, made.some(t => t.kind === 'address')
        ? ASSISTANT_NAME + ' wrote an address or phone number that isn\'t in ' + where + ' or what you asked for, so ' + name + ' keeps its words.'
        : ASSISTANT_NAME + ' wrote a price or an offer that isn\'t in ' + where + ' or what you asked for, so ' + name + ' keeps its words.')
      return
    }
    if (opts.claims) {
      const claimed = newClaims(plain, { had: [lineOf(box.words), brief], claims: opts.claims })
      if (claimed.length) {
        note(at, ASSISTANT_NAME + ' wrote ' + andList(claimed.map(w => '"' + w + '"'))
          + (claimed.length === 1 ? ', an allergen or diet word that isn\'t' : ', allergen or diet words that aren\'t')
          + ' in its words or what you asked for, so ' + name + ' keeps its words.')
        return
      }
    }
    const own = typeof opts.check === 'function' ? opts.check(box, value, plain) : null
    if (own) { note(at, own); return }
    changed.set(box.ref, value)
  })
  return { changed, notes }
}

/** applyBoxes()'s notes (and any a designer adds) in box order, then the order made, each once. -> [string] */
export function orderNotes(notes) {
  const seen = new Set()
  return arr(notes).map((n, i) => ({ ...n, i })).sort((a, b) => a.at - b.at || a.i - b.i)
    .map(n => n.text).filter(t => (seen.has(t) ? false : seen.add(t)))
}
