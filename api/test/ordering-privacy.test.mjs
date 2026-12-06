// Online orders on the business names rule (docs/BUSINESS_NAMES.md row 6,
// decisions 6 and 8): the checkout's privacy words come from loadPrivacy()
// in services/orderSvc.js. The order sentence is fixed and names the Legal
// business name (else the Brand name, else the Account name); the newsletter
// sentence is the group's own (Settings > Your business, else the default),
// with {brand} and {legal_name} filled in; the group Site name is never read.
// The page sends back the fingerprint of the words it showed, an order whose
// words changed since is refused (409 words_changed, the new words, nothing
// stored), and the order records the words shown with the privacy page.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { ORDER_CONSENT, WORDS_CHANGED_WORDS } from '../src/services/orderSvc.js'
import { DEFAULT_NEWSLETTER } from '../../shared/businessNames.js'

let ids, owner, V, dish, when
const guest = as(null, null)
const EMPTY = { legal_name: null, privacy_email: null, company_number: null, registered_office: null, newsletter_text: null }
const page = async () => (await ok(guest.get(`/order-api/venues/${V}`), 'ordering page')).privacy
const consentOf = async token => (await sql`SELECT consent FROM orders WHERE public_token = ${token}`)[0]?.consent

// An order of one dish for the first collection time tomorrow (placeOrders()
// in support/onlineDays.mjs picks the same), with the guest's ticks.
const order = (email, extra = {}) => guest.post(`/order-api/venues/${V}/orders`, {
  lines: [{ item_id: dish.id, qty: 1, choices: Object.fromEntries((dish.choices || []).filter(c => c.min > 0).map(c => [c.key, c.options.slice(0, c.min).map(o => o.id)])) }],
  when, data_consent: true, payment_method: 'pay_at_venue',
  customer: { name: 'Zqp Guest', email, phone: '07700900321' },
  ...extra,
})

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  const menu = await ok(guest.get(`/order-api/venues/${V}`))
  dish = menu.menus.flatMap(m => m.sections.flatMap(s => s.items)).find(i => i.price_pence > 0 && !i.sold_out && i.kind !== 'combo')
  assert.ok(dish, 'a dish to order')
  const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10)
  when = (await ok(guest.get(`/order-api/venues/${V}/slots?date=${tomorrow}`))).slots.find(x => x.available)?.at
  assert.ok(when, 'a collection time tomorrow')
})
after(() => closeApp())

test('the checkout words: the Legal business name, else the Brand name, else the Account name; the group newsletter sentence; never the Site name', async () => {
  // Nothing set: the Account name (the seed's "Thai House") in both, the default newsletter sentence.
  await ok(owner.put('/api/business-details', EMPTY), 'business details cleared')
  // The group Site name is no name of the rule's (decision 1): set, it is never shown.
  await ok(owner.patch('/api/website/tenant-site', { brand_name: null, site_name: 'Zqp Wingstop' }), 'names cleared')
  const plain = await page()
  assert.equal(plain.data_text, ORDER_CONSENT.replace('{legal_name}', 'Thai House'))
  assert.equal(plain.marketing_text, DEFAULT_NEWSLETTER.replace('{brand}', 'Thai House'))
  assert.equal(plain.business, 'Thai House')
  assert.match(plain.fingerprint, /^[0-9a-f]{16}$/)

  // A Brand name: both sentences name it.
  await ok(owner.patch('/api/website/tenant-site', { brand_name: 'Zqp Thai' }), 'brand name')
  const brand = await page()
  assert.equal(brand.data_text, 'I agree that Zqp Thai uses my details, including any allergy information I give, only to prepare this order and to contact me about it.')
  assert.equal(brand.marketing_text, DEFAULT_NEWSLETTER.replace('{brand}', 'Zqp Thai'))
  assert.equal(brand.business, 'Zqp Thai')
  assert.notEqual(brand.fingerprint, plain.fingerprint, 'other words, another fingerprint')

  // A Legal business name and the group's own newsletter sentence.
  await ok(owner.put('/api/business-details', { ...EMPTY, legal_name: 'Zqp Thai Restaurants Ltd', newsletter_text: 'News from {brand}, run by {legal_name}.' }), 'business details')
  const legal = await page()
  assert.equal(legal.data_text, 'I agree that Zqp Thai Restaurants Ltd uses my details, including any allergy information I give, only to prepare this order and to contact me about it.')
  assert.equal(legal.marketing_text, 'News from Zqp Thai, run by Zqp Thai Restaurants Ltd.')
  assert.equal(legal.business, 'Zqp Thai', 'the brand, not the company')
  for (const p of [plain, brand, legal]) assert.doesNotMatch(p.data_text + p.marketing_text, /Wingstop|\{/, 'no Site name, nothing left in braces')
  assert.deepEqual(await page(), legal, 'the same words, the same fingerprint')
})

test('an order records the words shown; words changed since the page loaded ask for the ticks again; a page without the fingerprint still orders', async () => {
  await ok(owner.post('/api/website/legal-pages', {}), 'legal pages')
  // Made but not published: the live site doesn't serve it, so no link (privacyPagePath()).
  assert.equal((await page()).policy_url, null, 'a draft page: no link')
  await ok(owner.patch('/api/website/tenant-site', { is_published: true }), 'site on')
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }), 'published')
  const shown = await page()
  assert.equal(shown.policy_url, '/p/privacy', 'the privacy page the live site serves')

  // The words shown, with the newsletter ticked.
  const placed = await order('zqp1@example.test', { consent_words: shown.fingerprint, marketing_opt_in: true })
  assert.equal(placed.status, 201, placed.body)
  const recorded = await consentOf(placed.json.token)
  assert.equal(recorded.data.text, shown.data_text)
  assert.equal(recorded.marketing.text, shown.marketing_text)
  assert.equal(recorded.policy_url, '/p/privacy')

  // The Legal business name changes while a guest has the page open.
  await ok(owner.put('/api/business-details', { ...EMPTY, legal_name: 'Zqp Holdings Ltd', newsletter_text: 'News from {brand}, run by {legal_name}.' }), 'renamed')
  const [{ n: before }] = await sql`SELECT count(*)::int AS n FROM orders WHERE venue_id = ${V}`
  const stale = await order('zqp2@example.test', { consent_words: shown.fingerprint, marketing_opt_in: true })
  assert.equal(stale.status, 409, stale.body)
  assert.equal(stale.json.code, 'words_changed')
  assert.equal(stale.json.error, WORDS_CHANGED_WORDS)
  const now = await page()
  assert.deepEqual(stale.json.privacy, now, 'the new words to show, with their fingerprint')
  assert.match(now.data_text, /^I agree that Zqp Holdings Ltd uses my details/)
  assert.equal(now.marketing_text, 'News from Zqp Thai, run by Zqp Holdings Ltd.')
  const [{ n: afterRefusal }] = await sql`SELECT count(*)::int AS n FROM orders WHERE venue_id = ${V}`
  assert.equal(afterRefusal, before, 'no order stored')
  assert.equal((await sql`SELECT 1 FROM customers WHERE tenant_id = ${ids.a} AND email = 'zqp2@example.test'`).length, 0, 'no customer stored, nobody subscribed')

  // Ticked again on the new words: placed, the new words recorded.
  const again = await order('zqp2@example.test', { consent_words: stale.json.privacy.fingerprint, marketing_opt_in: true })
  assert.equal(again.status, 201, again.body)
  const second = await consentOf(again.json.token)
  assert.equal(second.data.text, now.data_text)
  assert.equal(second.marketing.text, now.marketing_text)

  // A page loaded before the fingerprint was sent: not refused, today's words recorded; no newsletter tick, none recorded.
  const old = await order('zqp3@example.test')
  assert.equal(old.status, 201, old.body)
  const third = await consentOf(old.json.token)
  assert.equal(third.data.text, now.data_text)
  assert.equal(third.marketing, null)
  assert.equal(third.policy_url, '/p/privacy')
})
