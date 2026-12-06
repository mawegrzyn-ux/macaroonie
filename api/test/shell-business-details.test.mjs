// Settings > Your business (migration 337, docs/BUSINESS_NAMES.md): the
// group's Legal business name, privacy contact email, company number,
// registered office and newsletter sentence (GET/PUT /api/business-details),
// and the website area's loader (services/businessNamesSvc.js), which every
// server reader of the group's names calls.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { loadBusinessNames } from '../src/services/businessNamesSvc.js'
import { DEFAULT_NEWSLETTER } from '../../shared/businessNames.js'

let ids, owner, operator, viewer, otherOwner
const EMPTY = { legal_name: null, privacy_email: null, company_number: null, registered_office: null, newsletter_text: null }
const FULL = {
  legal_name: '  Zqb Thai House Ltd  ', privacy_email: ' privacy@zqb.example ', company_number: '01234567',
  registered_office: '1 High Street, Ware', newsletter_text: ' News from {brand}, run by {legal_name}. ',
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  otherOwner = as(B.owner, ids.b)
})
after(closeApp)

test('before any save: nothing saved, every name the Account name, the default newsletter sentence', async () => {
  const r = await ok(owner.get('/api/business-details'))
  assert.deepEqual(r.details, { ...EMPTY, updated_by: null, updated_at: null })
  assert.deepEqual(r.inputs, { account_name: 'Thai House', brand_name: null })
  assert.deepEqual(r.names.brand, { name: 'Thai House', source: 'account' })
  assert.deepEqual(r.names.legal, { name: 'Thai House', source: 'account' })
  assert.deepEqual(r.names.website, { name: 'Thai House', source: 'account' })
  assert.deepEqual(r.names.newsletter, { text: DEFAULT_NEWSLETTER, own: false, filled: DEFAULT_NEWSLETTER.replace('{brand}', 'Thai House') })
  // Settings View reads it (operator by default); no Settings access, no card.
  await ok(operator.get('/api/business-details'))
  assert.equal((await viewer.get('/api/business-details')).status, 403)
})

test('saving: the whole card, trimmed, the names worked out by the rule, who saved it; empty clears', async () => {
  await ok(owner.patch('/api/website/tenant-site', { brand_name: 'Zqb Thai' }))
  const r = await ok(owner.put('/api/business-details', FULL))
  assert.deepEqual({ ...r.details, updated_at: undefined }, {
    legal_name: 'Zqb Thai House Ltd', privacy_email: 'privacy@zqb.example', company_number: '01234567',
    registered_office: '1 High Street, Ware', newsletter_text: 'News from {brand}, run by {legal_name}.',
    updated_by: A.owner + '@test.local', updated_at: undefined,
  })
  assert.ok(r.details.updated_at)
  assert.deepEqual(r.names.brand, { name: 'Zqb Thai', source: 'brand' })
  assert.deepEqual(r.names.legal, { name: 'Zqb Thai House Ltd', source: 'legal' })
  assert.deepEqual(r.names.newsletter, { text: 'News from {brand}, run by {legal_name}.', own: true, filled: 'News from Zqb Thai, run by Zqb Thai House Ltd.' })
  assert.deepEqual(await ok(owner.get('/api/business-details')), r, 'read back the same')

  // Another group sees none of it.
  const other = await ok(otherOwner.get('/api/business-details'))
  assert.equal(other.details.legal_name, null)
  assert.equal(other.names.brand.name, 'Other Co')

  // The whole card each time (rule 13): a field left out is refused.
  const { company_number: _c, ...missing } = FULL
  assert.equal((await owner.put('/api/business-details', missing)).status, 400)

  const cleared = await ok(owner.put('/api/business-details', { ...EMPTY, legal_name: '   ', newsletter_text: '' }))
  assert.deepEqual({ ...cleared.details, updated_by: undefined, updated_at: undefined }, { ...EMPTY, updated_by: undefined, updated_at: undefined })
  assert.deepEqual(cleared.names.legal, { name: 'Zqb Thai', source: 'brand' }, 'empty: the Brand name')
  assert.equal(cleared.names.newsletter.own, false)
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM tenant_business_details WHERE tenant_id = ${ids.a}`
  assert.equal(n, 1, 'one row per group')
})

test('a misspelt placeholder is refused in words; nothing is saved', async () => {
  await ok(owner.put('/api/business-details', FULL))
  const res = await owner.put('/api/business-details', { ...FULL, newsletter_text: 'Send me the {brnad} newsletter.' })
  assert.equal(res.status, 400)
  assert.equal(res.json.code, 'newsletter_text')
  assert.deepEqual(res.json.problems, ['{brnad} isn\'t a name we can fill in: use {brand} or {legal_name}'])
  assert.equal(res.json.error, '{brnad} isn\'t a name we can fill in: use {brand} or {legal_name}')
  const year = await owner.put('/api/business-details', { ...FULL, newsletter_text: 'News {year}', legal_name: 'Zqb Refused Ltd' })
  assert.equal(year.status, 400, '{year} is the footer\'s only')
  const kept = await ok(owner.get('/api/business-details'))
  assert.equal(kept.details.newsletter_text, 'News from {brand}, run by {legal_name}.', 'the refused sentences were not saved')
  assert.equal(kept.details.legal_name, 'Zqb Thai House Ltd', 'nor anything else on the refused card')
  // Other placeholder sets are left alone.
  const fine = await ok(owner.put('/api/business-details', { ...FULL, newsletter_text: 'News from {brand} at {venue}.' }))
  assert.equal(fine.names.newsletter.filled, 'News from Zqb Thai at {venue}.')
  await ok(owner.put('/api/business-details', FULL))
})

test('over the limit is refused in words, never cut short; a bad email is refused', async () => {
  const CHANGED = { ...FULL, newsletter_text: 'Zqb changed {brand}.' }
  const long = 'News from {brand}. ' + 'x'.repeat(400)
  const res = await owner.put('/api/business-details', { ...FULL, newsletter_text: long })
  assert.equal(res.status, 400)
  assert.equal(res.json.code, 'newsletter_text')
  assert.deepEqual(res.json.problems, ['The newsletter sentence is ' + long.length + ' characters long: the most is 400. Take ' + (long.length - 400) + ' out.'])
  const both = await owner.put('/api/business-details', { ...FULL, newsletter_text: '{brnad} ' + long })
  assert.equal(both.json.problems.length, 2, 'every problem at once')
  const huge = await owner.put('/api/business-details', { ...FULL, newsletter_text: 'x'.repeat(4001) })
  assert.equal(huge.status, 400)
  assert.deepEqual(huge.json.problems, ['The newsletter sentence is 4001 characters long: the most is 400. Take 3601 out.'], 'in words, however long')

  // The plain details: each limit in words too, counted once trimmed.
  for (const [f, max, what] of [['legal_name', 200, 'The legal business name'], ['company_number', 40, 'The company number'],
    ['registered_office', 400, 'The registered office'], ['privacy_email', 254, 'The privacy contact email']]) {
    const over = await owner.put('/api/business-details', { ...CHANGED, [f]: 'x'.repeat(max + 1) })
    assert.equal(over.status, 400, f)
    assert.equal(over.json.code, f)
    assert.equal(over.json.error, what + ' is ' + (max + 1) + ' characters long: the most is ' + max + '. Take 1 out.')
  }
  const email = await owner.put('/api/business-details', { ...CHANGED, privacy_email: 'not an address' })
  assert.equal(email.status, 400)
  assert.equal(email.json.code, 'privacy_email')
  assert.match(email.json.error, /isn't an email address/)
  const r = await ok(owner.get('/api/business-details'))
  assert.equal(r.details.newsletter_text, 'News from {brand}, run by {legal_name}.', 'nothing on the refused cards was saved')

  // Exactly at the limit once trimmed: saved.
  const office = ' ' + 'Zqb'.padEnd(400, 'x') + ' '
  const fits = await ok(owner.put('/api/business-details', { ...FULL, registered_office: office }))
  assert.equal(fits.details.registered_office, office.trim())
  await ok(owner.put('/api/business-details', FULL))
})

test('Settings View cannot save', async () => {
  const res = await operator.put('/api/business-details', { ...FULL, legal_name: 'Zqb Operator Ltd' })
  assert.equal(res.status, 403)
  assert.equal((await viewer.put('/api/business-details', FULL)).status, 403)
  assert.equal((await ok(owner.get('/api/business-details'))).details.legal_name, 'Zqb Thai House Ltd')
})

// A stand-in transaction that counts the queries the loader runs.
function counting() {
  const seen = []
  const tx = (strings, ...values) => { seen.push(strings.join('?')); return sql(strings, ...values) }
  return { tx, seen }
}

test('the loader: one query; a location\'s own name only while it uses its own look', async () => {
  const venue = await ok(owner.post('/api/venues', { name: 'Zqb Ware', slug: 'zqb-ware', timezone: 'Europe/London' }))
  await ok(owner.post('/api/website/config', { venue_id: venue.id }))

  for (const opts of [{}, { venueId: venue.id }]) {
    const c = counting()
    const got = await loadBusinessNames(c.tx, ids.a, opts)
    assert.equal(c.seen.length, 1, 'one query, with or without a location')
    assert.deepEqual(got, await loadBusinessNames(sql, ids.a, opts), 'the same answer as on a real transaction')
  }

  let n = await loadBusinessNames(sql, ids.a)
  assert.deepEqual(n.website, { name: 'Zqb Thai', source: 'brand' }, 'no location: the Brand name')
  assert.deepEqual(n.values, { brand: 'Zqb Thai', legal_name: 'Zqb Thai House Ltd' })
  assert.equal(n.details.privacy_email, 'privacy@zqb.example')
  assert.deepEqual(n.inputs, { account_name: 'Thai House', brand_name: 'Zqb Thai' })

  n = await loadBusinessNames(sql, ids.a, { venueId: venue.id })
  assert.deepEqual(n.website, { name: 'Zqb Thai', source: 'brand' }, 'a location with no name of its own')

  await ok(owner.patch('/api/website/config?venue_id=' + venue.id, { site_name: 'Zqb Thai Ware' }))
  n = await loadBusinessNames(sql, ids.a, { venueId: venue.id })
  assert.deepEqual(n.website, { name: 'Zqb Thai', source: 'brand' }, 'its own name, but its own look is off')

  await ok(owner.patch('/api/website/config?venue_id=' + venue.id, { use_brand_override: true }))
  n = await loadBusinessNames(sql, ids.a, { venueId: venue.id })
  assert.deepEqual(n.website, { name: 'Zqb Thai Ware', source: 'location' }, 'read live, no Publish needed')
  assert.deepEqual(n.brand, { name: 'Zqb Thai', source: 'brand' }, 'the Brand name is the group\'s still')
  assert.equal(n.values.brand, 'Zqb Thai', 'wording names the group')

  // A location of another group never lends its name.
  n = await loadBusinessNames(sql, ids.b, { venueId: venue.id })
  assert.deepEqual(n.website, { name: 'Other Co', source: 'account' })
  assert.equal(await loadBusinessNames(sql, '00000000-0000-0000-0000-000000000000'), null, 'no such group')
})
