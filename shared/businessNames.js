// shared/businessNames.js
//
// The group's names (docs/BUSINESS_NAMES.md, migration 337): the one place
// that works out which name a group goes by and fills the name placeholders
// in wording guests read. The website, the office, the online ordering page,
// the till and every server reader call it; the server reads its inputs in
// one query (api/src/services/businessNamesSvc.js loadBusinessNames()).
// No I/O. Loaded in the browser without a bundler (the online ordering page,
// the menu screen player and the venue hub follow loyalty.js to it), so no
// regex lookbehind and only relative imports.
//
//   businessNames()   the three names, each with where it comes from:
//     Brand name      tenant_site.brand_name, trimmed; empty: the Account
//                     name (tenants.name)
//     Website name    a location's own Site name, only while the location
//                     uses its own look (website_config.use_brand_override,
//                     siteConfig.js ownLook()); otherwise the Brand name
//     Legal business name  tenant_business_details.legal_name; empty: the
//                     Brand name
//   usingLine()       "Using your brand name: One Thai", under a box left empty
//   fillNames()       {brand}, {legal_name} and (the footer only) {year}
//                     filled in, HTML-escaped when asked; same shape as
//                     fillQrText() in pos/ticketGraphics.js
//   nameKeyLike()     the name key a misspelt placeholder looks like
//   wordingProblems() a wording box's problems in words, before Save
//   copyrightLine()   the website footer's (c) line, typed or the default
//   companyLine()     the footer's company number and registered office
//
// Other placeholder sets ({venue} in the ordering block, {from} and {value}
// on voucher cards, {name} on the kiosk, {{venue_name}} in booking emails,
// the receipt QR values) are never filled or reported here: only a token
// close to one of these names counts.

import { ownLook } from './siteConfig.js'

/** Every name placeholder. */
export const NAME_KEYS = ['brand', 'legal_name', 'year']
/** What wording boxes take (consent, newsletter, loyalty). */
export const WORDING_KEYS = ['brand', 'legal_name']
/** What the footer's copyright line takes. */
export const FOOTER_KEYS = ['brand', 'legal_name', 'year']

/** What a gift voucher buyer agrees to, when the group hasn't written its own (Gift vouchers > Settings). */
export const DEFAULT_VOUCHER_CONSENT =
  'I agree to the gift voucher\'s terms, and that {legal_name} uses my details, and those I give for the person it is for, only to sell, send and look after this gift voucher.'
/** The group's newsletter sentence, when it hasn't written its own (Settings > Your business). */
export const DEFAULT_NEWSLETTER =
  'Send me the {brand} newsletter: occasional, carefully crafted emails with news and offers. Optional. I can unsubscribe at any time.'

export const VOUCHER_CONSENT_MAX = 600
export const NEWSLETTER_MAX = 400

/** The website footer's copyright line when the group hasn't typed its own (Website > Footer). */
export const DEFAULT_COPYRIGHT = '\u00a9 {year} {legal_name}.'

/** A name as typed, trimmed: '' when there is none. */
export const cleanName = v => String(v ?? '').trim()

/** A wording box's text to store: trimmed, or null when empty (the default is used). Never cut. */
export const cleanWording = v => cleanName(v) || null

/**
 * The group's names. Input: { account_name (tenants.name), brand_name,
 * legal_name, newsletter_text, location ({ site_name, use_brand_override }
 * of the location the words are for, or none) }. Each name is
 * { name, source }: source 'account', 'brand', 'location' or 'legal' says
 * where it came from (usingLine()).
 */
export function businessNames({ account_name, brand_name, legal_name, newsletter_text, location } = {}) {
  const account = cleanName(account_name)
  const ownBrand = cleanName(brand_name)
  const brand = ownBrand ? { name: ownBrand, source: 'brand' } : { name: account, source: 'account' }
  const ownSite = location && ownLook(location) ? cleanName(location.site_name) : ''
  const website = ownSite ? { name: ownSite, source: 'location' } : { ...brand }
  const ownLegal = cleanName(legal_name)
  const legal = ownLegal ? { name: ownLegal, source: 'legal' } : { ...brand }
  const values = { brand: brand.name, legal_name: legal.name }
  const ownNewsletter = cleanWording(newsletter_text)
  const text = ownNewsletter || DEFAULT_NEWSLETTER
  return {
    account,
    brand,
    website,
    legal,
    values,
    newsletter: { text, own: !!ownNewsletter, filled: fillNames(text, values).text },
  }
}

const SOURCE_WORDS = { account: 'your account name', brand: 'your brand name', location: 'this location\'s name' }

/**
 * The line under a name box left empty: "Using your brand name: One Thai".
 * `box` is the source the box itself fills ('brand' for Brand name, 'legal'
 * for Legal business name): null when the name is the box's own (it has a
 * value) or there is no name.
 */
export function usingLine(entry, box = null) {
  if (!entry?.name || entry.source === box || !SOURCE_WORDS[entry.source]) return null
  return 'Using ' + SOURCE_WORDS[entry.source] + ': ' + entry.name
}

const HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => HTML[c])

// A word in braces, with a brace either side when doubled ({{venue_name}}).
const TOKEN = /(\{?)\{([^{}\n]{1,40})\}(\}?)/g

const normal = word => String(word ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_')

// Optimal string alignment distance (a swap of two letters counts as one).
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

/**
 * The name key a word in braces looks like, or null: the key itself in
 * another case or spacing ({Brand}, {legal name}), a typing mistake ({brnad},
 * {legal_nme}: one letter off for a short key, two for a longer one), or a
 * key with more or less on the end ({brand_name}, {legal}, {years}).
 */
export function nameKeyLike(word) {
  const w = normal(word)
  if (!w) return null
  for (const key of NAME_KEYS) {
    if (w === key) return key
    if (distance(w, key) <= (key.length <= 4 ? 1 : 2)) return key
    if (w.length >= 3 && (w.startsWith(key) || key.startsWith(w))) return key
  }
  return null
}

/**
 * The text with the names put in: { text, unknown, used }. `keys` are the
 * placeholders this box takes (WORDING_KEYS, or FOOTER_KEYS for the footer);
 * {year} takes values.year, else this year. With `html` the names are
 * escaped for HTML (the text around them is the caller's). A token that is
 * close to a name but not one this box takes stays as typed and is listed in
 * `unknown` as typed, braces included; any other word in braces ({venue},
 * {{venue_name}}) is left alone and not listed.
 */
export function fillNames(text, values = {}, { keys = WORDING_KEYS, html = false } = {}) {
  const unknown = new Set(), used = new Set()
  const out = String(text ?? '').replace(TOKEN, (whole, open, word, close) => {
    const doubled = !!(open || close)
    if (!doubled && keys.includes(word)) {
      used.add(word)
      const raw = word === 'year'
        ? String(values.year ?? new Date().getFullYear())
        : cleanName(values[word])
      return html ? escapeHtml(raw) : raw
    }
    if (nameKeyLike(word)) unknown.add(whole)
    return whole
  })
  return { text: out, unknown: [...unknown], used: [...used] }
}

const orList = items => (items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' or ' + items[items.length - 1])

/** The hint under a wording box: "{brand} becomes One Thai. {legal_name} becomes One Thai Restaurants Ltd." */
export function fillHint(values = {}, keys = WORDING_KEYS) {
  return keys.map(k => '{' + k + '} becomes ' + (k === 'year' ? String(values.year ?? new Date().getFullYear()) : cleanName(values[k])) + '.').join(' ')
}

/**
 * Text over a box's limit, in words ("The registered office is 401
 * characters long: the most is 400. Take 1 out."), counted once trimmed;
 * null when it fits or there is no limit. The one sentence for every box
 * with a limit: the wording boxes (wordingProblems()) and the plain details
 * on Settings > Your business.
 */
export function lengthProblem(text, max, what = 'This sentence') {
  const t = cleanName(text)
  if (max == null || t.length <= max) return null
  return what + ' is ' + t.length + ' characters long: the most is ' + max + '. Take ' + (t.length - max) + ' out.'
}

/**
 * A wording box's problems, in words, before it is saved: each misspelt
 * placeholder ("{brnad} isn't a name we can fill in: use {brand} or
 * {legal_name}") and text over the box's limit. Nothing is ever cut short.
 * [] when it can be saved. Empty text is fine (the default is used).
 */
export function wordingProblems(text, { keys = WORDING_KEYS, max = null, what = 'This sentence' } = {}) {
  const t = cleanName(text)
  if (!t) return []
  const problems = []
  const use = orList(keys.map(k => '{' + k + '}'))
  for (const token of fillNames(t, {}, { keys }).unknown) {
    problems.push(token + ' isn\'t a name we can fill in: use ' + use)
  }
  const long = lengthProblem(t, max, what)
  if (long) problems.push(long)
  return problems
}

/**
 * The footer's copyright line as guests read it: the typed text, or
 * DEFAULT_COPYRIGHT when the box is empty, with {year}, {brand} and
 * {legal_name} filled in. Plain text: the template escapes it.
 */
export function copyrightLine(text, values = {}) {
  return fillNames(cleanName(text) || DEFAULT_COPYRIGHT, values, { keys: FOOTER_KEYS }).text
}

/**
 * The footer's company line, when Settings > Your business has a company
 * number or a registered office: "One Thai Restaurants Ltd. Company number
 * 01234567. Registered office: 1 High Street, London." null when neither is
 * filled. Plain text; an office typed on several lines is joined with commas.
 */
export function companyLine({ legal_name, company_number, registered_office } = {}) {
  const number = cleanName(company_number)
  const office = cleanName(registered_office).split(/\s*\n\s*/).filter(Boolean).join(', ')
  if (!number && !office) return null
  const stop = t => (/[.!?]$/.test(t) ? t : t + '.')
  return [
    cleanName(legal_name) ? stop(cleanName(legal_name)) : '',
    number ? 'Company number ' + stop(number) : '',
    office ? 'Registered office: ' + stop(office) : '',
  ].filter(Boolean).join(' ')
}
