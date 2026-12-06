// shared/businessNames.js: the group's three names and where each comes
// from, the "Using" lines, the placeholder filler and its typo check
// (docs/BUSINESS_NAMES.md, migration 337).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  businessNames, usingLine, fillNames, nameKeyLike, fillHint, wordingProblems, lengthProblem, cleanName, cleanWording, copyrightLine, companyLine,
  NAME_KEYS, WORDING_KEYS, FOOTER_KEYS, DEFAULT_VOUCHER_CONSENT, DEFAULT_NEWSLETTER, VOUCHER_CONSENT_MAX, NEWSLETTER_MAX, DEFAULT_COPYRIGHT,
} from '../businessNames.js'
import { ownLook, mergeLocationConfig } from '../siteConfig.js'

test('Brand name: trimmed, empty or blank uses the Account name', () => {
  assert.deepEqual(businessNames({ account_name: 'Acme Group', brand_name: '  One Thai ' }).brand, { name: 'One Thai', source: 'brand' })
  for (const blank of [null, undefined, '', '   ', '\t\n']) {
    assert.deepEqual(businessNames({ account_name: ' Acme Group ', brand_name: blank }).brand, { name: 'Acme Group', source: 'account' }, JSON.stringify(blank))
  }
  assert.equal(businessNames({ account_name: 'Acme Group' }).account, 'Acme Group')
  assert.deepEqual(businessNames().brand, { name: '', source: 'account' }, 'nothing at all: no name, no throw')
})

test('Website name: a location\'s own Site name only while it uses its own look', () => {
  const base = { account_name: 'Acme Group', brand_name: 'One Thai' }
  assert.deepEqual(businessNames(base).website, { name: 'One Thai', source: 'brand' }, 'no location: the Brand name')
  assert.deepEqual(businessNames({ ...base, location: { site_name: ' One Thai Soho ', use_brand_override: true } }).website,
    { name: 'One Thai Soho', source: 'location' })
  assert.deepEqual(businessNames({ ...base, location: { site_name: 'One Thai Soho', use_brand_override: false } }).website,
    { name: 'One Thai', source: 'brand' }, 'own look off: the location\'s name is not used')
  assert.deepEqual(businessNames({ ...base, location: { site_name: '  ', use_brand_override: true } }).website,
    { name: 'One Thai', source: 'brand' }, 'own look on, no name: the Brand name')
  assert.deepEqual(businessNames({ account_name: 'Acme Group', location: { site_name: null, use_brand_override: true } }).website,
    { name: 'Acme Group', source: 'account' }, 'down to the Account name')
  // The same test of the own look as the location merge.
  assert.equal(ownLook({ use_brand_override: true }), true)
  assert.equal(ownLook({ use_brand_override: false }), false)
  assert.equal(ownLook(null), false)
  assert.equal(mergeLocationConfig({ logo_url: 'g.png' }, { use_brand_override: false, logo_url: 'l.png' }).logo_url, 'g.png')
  assert.equal(mergeLocationConfig({ logo_url: 'g.png' }, { use_brand_override: true, logo_url: 'l.png' }).logo_url, 'l.png')
  // The name is never merged: it is read live by the rule (decision 3).
  assert.equal(mergeLocationConfig({ tagline: 'G' }, { use_brand_override: true, site_name: 'L' }).site_name, undefined)
})

test('Legal business name: empty uses the Brand name, and through it the Account name', () => {
  assert.deepEqual(businessNames({ account_name: 'A', brand_name: 'One Thai', legal_name: ' One Thai Restaurants Ltd ' }).legal,
    { name: 'One Thai Restaurants Ltd', source: 'legal' })
  assert.deepEqual(businessNames({ account_name: 'A', brand_name: 'One Thai', legal_name: ' ' }).legal, { name: 'One Thai', source: 'brand' })
  assert.deepEqual(businessNames({ account_name: 'Acme Group', legal_name: null }).legal, { name: 'Acme Group', source: 'account' })
  const n = businessNames({ account_name: 'A', brand_name: 'One Thai', legal_name: 'OT Ltd' })
  assert.deepEqual(n.values, { brand: 'One Thai', legal_name: 'OT Ltd' })
})

test('the "Using" line: where an empty box\'s name comes from; none when the box has its own', () => {
  const n = businessNames({ account_name: 'Acme Group', brand_name: 'One Thai' })
  assert.equal(usingLine(n.legal, 'legal'), 'Using your brand name: One Thai')
  assert.equal(usingLine(businessNames({ account_name: 'A', brand_name: 'B', legal_name: 'L' }).legal, 'legal'), null, 'typed: no line')
  assert.equal(usingLine(n.brand, 'brand'), null, 'the Brand name box with a value')
  assert.equal(usingLine(businessNames({ account_name: 'Acme Group' }).brand, 'brand'), 'Using your account name: Acme Group')
  assert.equal(usingLine(businessNames({ account_name: 'A', brand_name: 'B', location: { site_name: 'B Soho', use_brand_override: true } }).website),
    'Using this location\'s name: B Soho')
  assert.equal(usingLine({ name: '', source: 'brand' }), null, 'no name: no line')
  assert.equal(usingLine(null), null)
})

test('the newsletter sentence: the group\'s own or the default, with the names filled in', () => {
  const d = businessNames({ account_name: 'A', brand_name: 'One Thai' }).newsletter
  assert.equal(d.text, DEFAULT_NEWSLETTER)
  assert.equal(d.own, false)
  assert.equal(d.filled, 'Send me the One Thai newsletter: occasional, carefully crafted emails with news and offers. Optional. I can unsubscribe at any time.')
  const own = businessNames({ account_name: 'A', brand_name: 'One Thai', legal_name: 'OT Ltd', newsletter_text: '  News from {brand} ({legal_name}).  ' }).newsletter
  assert.deepEqual(own, { text: 'News from {brand} ({legal_name}).', own: true, filled: 'News from One Thai (OT Ltd).' })
  assert.equal(businessNames({ account_name: 'A', newsletter_text: '   ' }).newsletter.own, false, 'blank: the default')
})

test('the two default sentences and the limits, as the plan gives them', () => {
  assert.equal(DEFAULT_VOUCHER_CONSENT, 'I agree to the gift voucher\'s terms, and that {legal_name} uses my details, and those I give for the person it is for, only to sell, send and look after this gift voucher.')
  assert.equal(DEFAULT_NEWSLETTER, 'Send me the {brand} newsletter: occasional, carefully crafted emails with news and offers. Optional. I can unsubscribe at any time.')
  assert.equal(VOUCHER_CONSENT_MAX, 600)
  assert.equal(NEWSLETTER_MAX, 400)
  assert.deepEqual(wordingProblems(DEFAULT_VOUCHER_CONSENT, { max: VOUCHER_CONSENT_MAX }), [])
  assert.deepEqual(wordingProblems(DEFAULT_NEWSLETTER, { max: NEWSLETTER_MAX }), [])
  assert.deepEqual(NAME_KEYS, ['brand', 'legal_name', 'year'])
  assert.deepEqual(WORDING_KEYS, ['brand', 'legal_name'])
  assert.deepEqual(FOOTER_KEYS, ['brand', 'legal_name', 'year'])
})

test('fillNames: the names put in, every time they appear, in one pass', () => {
  const values = { brand: 'One Thai', legal_name: 'One Thai Restaurants Ltd' }
  assert.deepEqual(fillNames('{brand} and {brand}, run by {legal_name}.', values),
    { text: 'One Thai and One Thai, run by One Thai Restaurants Ltd.', unknown: [], used: ['brand', 'legal_name'] })
  assert.equal(fillNames('{brand}', { brand: '{legal_name}' }).text, '{legal_name}', 'a name holding braces is not filled again')
  assert.equal(fillNames('Hi {brand}', { brand: '  Ware  ' }).text, 'Hi Ware', 'names are trimmed')
  assert.equal(fillNames('Hi {brand}', {}).text, 'Hi ', 'a name not given goes in empty')
  assert.deepEqual(fillNames(null, values), { text: '', unknown: [], used: [] })
})

test('fillNames: escaped for HTML only when asked', () => {
  const values = { brand: 'Tom & Jerry\'s <Diner>', legal_name: 'T&J "Ltd"' }
  assert.equal(fillNames('<b>{brand}</b> {legal_name}', values, { html: true }).text,
    '<b>Tom &amp; Jerry&#39;s &lt;Diner&gt;</b> T&amp;J &quot;Ltd&quot;', 'the names escaped, the text around them as given')
  assert.equal(fillNames('{brand}', values).text, 'Tom & Jerry\'s <Diner>', 'plain text: as typed')
})

test('fillNames: {year} only where the box takes it (the footer)', () => {
  assert.equal(fillNames('© {year} {legal_name}', { legal_name: 'OT Ltd', year: 2026 }, { keys: FOOTER_KEYS }).text, '© 2026 OT Ltd')
  assert.equal(fillNames('© {year}', {}, { keys: FOOTER_KEYS }).text, '© ' + new Date().getFullYear(), 'no year given: this year')
  const notHere = fillNames('© {year} {brand}', { brand: 'B', year: 2026 })
  assert.equal(notHere.text, '© {year} B', 'a wording box leaves {year} as typed')
  assert.deepEqual(notHere.unknown, ['{year}'], 'and points it out')
})

test('fillNames: a misspelt or wrongly cased name stays as typed and is listed', () => {
  const r = fillNames('From {brnad} and {Brand}, {legal name}, {legal_nme}, {brand_name}, {legal}, {yaer}.', { brand: 'B', legal_name: 'L' }, { keys: FOOTER_KEYS })
  assert.equal(r.text, 'From {brnad} and {Brand}, {legal name}, {legal_nme}, {brand_name}, {legal}, {yaer}.')
  assert.deepEqual(r.unknown, ['{brnad}', '{Brand}', '{legal name}', '{legal_nme}', '{brand_name}', '{legal}', '{yaer}'])
  assert.deepEqual(r.used, [])
  assert.deepEqual(fillNames('{brnad} {brnad}', {}).unknown, ['{brnad}'], 'listed once')
})

test('fillNames: other placeholder sets are never filled or reported', () => {
  // The ordering block, voucher cards, the kiosk, booking emails, receipt QR codes.
  const others = ['{venue}', '{address}', '{value}', '{item}', '{recipient}', '{from}', '{message}', '{expiry}', '{number}', '{valid_at}',
    '{name}', '{n}', '{time}', '{date}', '{venue_name}', '{venue_address}', '{check_no}', '{order_no}', '{table}', '{order_type}',
    '{tent}', '{covers}', '{server}', '{total}', '{vat_number}', '{site}', '{receipt_link}',
    '{{venue_name}}', '{{guest_name}}', '{{date}}', '{{time}}', '{{covers}}', '{{manage_link}}']
  for (const t of others) {
    const r = fillNames(t + ' {brand}', { brand: 'B' }, { keys: FOOTER_KEYS })
    assert.equal(r.text, t + ' B', t + ' left alone')
    assert.deepEqual(r.unknown, [], t + ' not reported')
    assert.equal(nameKeyLike(t.replace(/[{}]/g, '')), null, t)
  }
  // A doubled name is not filled (another set's syntax), but is pointed out in a names box.
  const doubled = fillNames('{{brand}}', { brand: 'B' })
  assert.equal(doubled.text, '{{brand}}')
  assert.deepEqual(doubled.unknown, ['{{brand}}'])
  assert.equal(fillNames('{ }', {}).unknown.length, 0, 'empty braces')
  assert.equal(fillNames('{' + 'x'.repeat(50) + '}', {}).unknown.length, 0, 'long text in braces')
})

test('nameKeyLike: case, spacing, typing mistakes and more or less on the end', () => {
  for (const [w, k] of [['brand', 'brand'], ['Brand', 'brand'], [' BRAND ', 'brand'], ['brnad', 'brand'], ['bran', 'brand'], ['brands', 'brand'],
    ['brand_name', 'brand'], ['legal name', 'legal_name'], ['legal-name', 'legal_name'], ['legalname', 'legal_name'], ['legal_nme', 'legal_name'],
    ['legal', 'legal_name'], ['year', 'year'], ['yaer', 'year'], ['Year', 'year'], ['years', 'year']]) {
    assert.equal(nameKeyLike(w), k, w)
  }
  for (const w of ['', '  ', 'x', 'yr', 'venue', 'from', 'value', 'name', 'n', 'business', 'company', 'date', 'time']) {
    assert.equal(nameKeyLike(w), null, JSON.stringify(w))
  }
})

test('fillHint: what each placeholder becomes', () => {
  assert.equal(fillHint({ brand: 'One Thai', legal_name: 'One Thai Restaurants Ltd' }),
    '{brand} becomes One Thai. {legal_name} becomes One Thai Restaurants Ltd.')
  assert.equal(fillHint({ brand: 'B', legal_name: 'L', year: 2026 }, FOOTER_KEYS), '{brand} becomes B. {legal_name} becomes L. {year} becomes 2026.')
})

test('wordingProblems: in words, under the box, never cut short', () => {
  assert.deepEqual(wordingProblems('Send me the {brnad} news', { max: NEWSLETTER_MAX }),
    ['{brnad} isn\'t a name we can fill in: use {brand} or {legal_name}'])
  assert.deepEqual(wordingProblems('© {yaer}', { keys: FOOTER_KEYS }),
    ['{yaer} isn\'t a name we can fill in: use {brand}, {legal_name} or {year}'])
  assert.deepEqual(wordingProblems('{year}', {}), ['{year} isn\'t a name we can fill in: use {brand} or {legal_name}'], 'not taken here')
  const long = 'x'.repeat(NEWSLETTER_MAX + 7)
  assert.deepEqual(wordingProblems(long, { max: NEWSLETTER_MAX, what: 'The newsletter sentence' }),
    ['The newsletter sentence is 407 characters long: the most is 400. Take 7 out.'])
  assert.deepEqual(wordingProblems('  ' + 'x'.repeat(NEWSLETTER_MAX) + '  ', { max: NEWSLETTER_MAX }), [], 'counted after trimming')
  assert.deepEqual(wordingProblems('', { max: 1 }), [], 'empty: the default is used')
  assert.deepEqual(wordingProblems(null), [])
  assert.deepEqual(wordingProblems('{venue} and {{venue_name}} from {brand}'), [], 'other sets are fine')
  assert.equal(wordingProblems('{brnad} ' + 'x'.repeat(500), { max: 400 }).length, 2, 'both problems')
})

test('lengthProblem: the one over-the-limit sentence, counted once trimmed', () => {
  assert.equal(lengthProblem('x'.repeat(401), 400, 'The registered office'),
    'The registered office is 401 characters long: the most is 400. Take 1 out.')
  assert.equal(lengthProblem(' ' + 'x'.repeat(400) + '\n', 400, 'The registered office'), null, 'spaces round it are not counted')
  assert.equal(lengthProblem('x'.repeat(41), 40), 'This sentence is 41 characters long: the most is 40. Take 1 out.', 'the default wording')
  assert.equal(lengthProblem('x'.repeat(5000), null), null, 'no limit')
  assert.equal(lengthProblem(null, 1), null)
  assert.equal(lengthProblem('', 0), null)
})

test('cleanName and cleanWording', () => {
  assert.equal(cleanName('  a  '), 'a')
  assert.equal(cleanName(null), '')
  assert.equal(cleanWording('  '), null)
  assert.equal(cleanWording(' Hi {brand} '), 'Hi {brand}')
})

test('copyrightLine: the typed line or the default, names and the year filled', () => {
  const values = { brand: 'One Thai', legal_name: 'One Thai Restaurants Ltd', year: 2026 }
  assert.equal(DEFAULT_COPYRIGHT, '© {year} {legal_name}.')
  assert.equal(copyrightLine('', values), '© 2026 One Thai Restaurants Ltd.', 'empty: the default')
  assert.equal(copyrightLine('  ', values), '© 2026 One Thai Restaurants Ltd.')
  assert.equal(copyrightLine('© {year} {brand}. All rights reserved.', values), '© 2026 One Thai. All rights reserved.')
  assert.equal(copyrightLine('Made by {brnad}', values), 'Made by {brnad}', 'a misspelt one stays as typed (Save refuses it)')
  assert.equal(copyrightLine('Smith & Sons', values), 'Smith & Sons', 'plain text: the template escapes it')
})

test('companyLine: only with a company number or a registered office', () => {
  assert.equal(companyLine({ legal_name: 'One Thai Restaurants Ltd' }), null)
  assert.equal(companyLine({ legal_name: 'One Thai Restaurants Ltd', company_number: ' 01234567 ' }),
    'One Thai Restaurants Ltd. Company number 01234567.')
  assert.equal(companyLine({ legal_name: 'One Thai Ltd.', registered_office: '1 High Street\n London \n\nW1 1AA' }),
    'One Thai Ltd. Registered office: 1 High Street, London, W1 1AA.', 'lines joined, no stop doubled')
  assert.equal(companyLine({ company_number: '42', registered_office: '1 High Street.' }), 'Company number 42. Registered office: 1 High Street.')
})
