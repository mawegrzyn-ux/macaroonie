// Selling gift vouchers on the website (gift vouchers step W1, no migration;
// docs/VOUCHERS.md 6.8, D8, D9, D13 to D16, D25 to D27): the shop's facts
// (what is on sale on the website, the words, the Stripe account to pay);
// a purchase (the sale and its voucher pending with everything they need, a
// PaymentIntent on the group's account with 3D Secure, the platform's fee and
// a key per sale); the buyer's confirm and the Connect webhook settling it
// once (the voucher active, its emails queued, the buyer a customer with
// their own tick, the recipient never); a webhook alone still reaching the
// recipient; a payment that can't be activated refunded at once with a fixed
// key and the fee back; the minute job giving up a sale not paid in time
// (settling one Stripe has paid); the office's refund of an unused voucher
// only, on the account it was paid to, with the fee back; card disputes (on
// hold and its holds released; won back on; lost cancelled); purchase
// limits per address and per buyer email; a signed-in buyer's account; and
// another tenant's slug, sale or design never reached. Against a stand-in
// Stripe (support/fake-stripe-connect.mjs).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { startFakeStripe, PLATFORM_KEY } from './support/fake-stripe-connect.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { signPayload, forgetPlatformKeys } from '../src/services/stripeConnect.js'
import { withTenant } from '../src/config/db.js'
import { env } from '../src/config/env.js'
import { seal, unseal } from '../src/services/vault.js'
import { expireSales, PurchaseBody, EMAIL_LIMIT_WORDS } from '../src/services/voucherSales.js'
import { addressKey } from '../src/services/voucherSvc.js'
import { ensureProgramme, joinMember, newSession } from '../src/services/loyaltySvc.js'
import { expiryFor, localDay, addMonths, formatCode, PURCHASE_TRIES, DISPUTE_WORDS, NOT_PAID_WORDS } from '../../shared/vouchers.js'
import { ulid } from '../../shared/pos/ids.js'

const WEBHOOK = 'whsec_test_vouchers_web_1'
const SLUG = 'zqx-site'
const B_SLUG = 'yyc-site'
let ids, owner, operator, viewer, bOwner, fake, account, money, item, V, home
let n = 0
// Each call comes from an address of its own unless a test names one (the purchase limit counts per address).
const freshIp = () => '10.9.' + Math.floor(n / 200) + '.' + ((n++ % 200) + 1)
const freshEmail = () => 'buyer' + (++n) + '@web.test'
const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex')

async function call(method, url, { body, headers = {}, ip = freshIp() } = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: {
      [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, 'x-forwarded-for': ip,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers,
    },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}
/** A Connect webhook event, signed as Stripe signs it. */
async function hook(event, secret = WEBHOOK) {
  const app = await getApp()
  const raw = JSON.stringify(event)
  const res = await app.inject({
    method: 'POST', url: '/webhooks/payments/stripe',
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, 'content-type': 'application/json', 'stripe-signature': signPayload(raw, secret) },
    payload: raw,
  })
  return { status: res.statusCode, body: res.body }
}
const piEvent = (pi, type = 'payment_intent.succeeded', acct = account) => ({
  id: 'evt_' + pi.id + '_' + type, type, account: acct, data: { object: { ...pi } },
})
const disputeEvent = (type, dispute, acct = account) => ({
  id: 'evt_' + dispute.id + '_' + type + '_' + (dispute.status || ''), type, account: acct, data: { object: { object: 'dispute', ...dispute } },
})

/** A purchase on the shop: a £50 gift for Sam by default. */
const gift = (over = {}) => ({
  design_id: money.id, amount_pence: 5000, for_me: false,
  recipient: { name: 'Sam Lee', email: 'sam.lee@recipient.test' }, from_name: 'Alex', message: 'Happy birthday',
  buyer: { name: 'Alex Kay', email: freshEmail() }, consent: { terms: true, marketing: false }, ...over,
})
const buy = (body = gift(), { slug = SLUG, ip, headers } = {}) => call('POST', `/voucher-api/t/${slug}/purchases`, { body, ip, headers })
const confirm = (b, { slug = SLUG, k = b.k } = {}) => call('POST', `/voucher-api/t/${slug}/purchases/${b.sale_id}/confirm`, { body: { k } })
const status = (b, { slug = SLUG, k = b.k } = {}) => call('GET', `/voucher-api/t/${slug}/purchases/${b.sale_id}?k=${encodeURIComponent(k)}`)
/** Bought and paid through the shop's confirm: { b (the purchase reply), pi, sale, voucher }. */
async function bought(body = gift()) {
  const r = await buy(body)
  assert.equal(r.status, 201, r.body)
  fake.succeed(r.json.payment.payment_intent)
  const c = await confirm(r.json)
  assert.equal(c.status, 200, c.body)
  assert.equal(c.json.status, 'paid', c.body)
  return { b: r.json, pi: fake.st.pis[r.json.payment.payment_intent], sale: await saleRow(r.json.sale_id), voucher: await voucherOf(r.json.sale_id) }
}
const saleRow = id => sql`SELECT * FROM voucher_sales WHERE id = ${id}`.then(r => r[0])
// What A's buyers agree to, by the names rule: no Brand name (the Account
// name, Thai House) and the fixtures' Legal business name and newsletter
// sentence (Settings > Your business, shell.mjs).
const TERMS_A = 'I agree to the gift voucher\'s terms, and that Zqx Restaurants Ltd uses my details, and those I give for the person it is for, only to sell, send and look after this gift voucher.'
const NEWS_A = 'News from Thai House, run by Zqx Restaurants Ltd.'
const voucherOf = saleId => sql`SELECT * FROM vouchers WHERE sale_id = ${saleId}`.then(r => r[0])
const historyOf = id => sql`SELECT kind, amount_pence, uses, source_kind, source_id, channel, venue_id, created_by, note FROM voucher_history WHERE voucher_id = ${id} ORDER BY created_at, id`
const emailsOf = id => sql`SELECT kind, to_role, to_hint, due_at FROM voucher_emails WHERE voucher_id = ${id} ORDER BY created_at, id`
const laterDay = (day, n2) => new Date(Date.parse(day + 'T12:00:00Z') + n2 * 86_400_000).toISOString().slice(0, 10)
/** The status of a page on A's site (the shop's privacy link is relative to it). */
async function sitePage(url) {
  const app = await getApp()
  const res = await app.inject({ method: 'GET', url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, host: SLUG + '.' + env.PUBLIC_ROOT_DOMAIN } })
  return res.statusCode
}
const policyUrl = async () => (await call('GET', `/voucher-api/t/${SLUG}`)).json.words.policy_url
/** A's website switched on and published; put back with siteBack() as the fixtures left it (switched off: the
 *  stand-alone /vouchers page), its live History row (website S3 part 2) and History as they were. */
const siteNow = async () => ({
  ...(await sql`SELECT is_published, live_publish_id FROM tenant_site WHERE tenant_id = ${ids.a}`)[0],
  publishes: (await sql`SELECT id FROM website_publishes WHERE tenant_id = ${ids.a}`).map(r => r.id),
})
async function goLive() {
  await ok(owner.patch('/api/website/tenant-site', { is_published: true }))
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
}
async function siteBack(was) {
  await sql`UPDATE tenant_site SET is_published = ${was.is_published}, live_publish_id = ${was.live_publish_id} WHERE tenant_id = ${ids.a}`
  await sql`DELETE FROM website_publishes WHERE tenant_id = ${ids.a} AND NOT (id = ANY(${was.publishes}::uuid[]))`
}

before(async () => {
  fake = await startFakeStripe()
  env.STRIPE_API_URL = fake.base
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures A')
  const fb = await fillTenant(B.owner, ids.b, { mark: 'Yyc', slug: 'yyc' })
  assert.deepEqual(fb.failed, [], 'fixtures B')
  V = filled.ids.venue
  owner = as(A.owner, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  // The platform's keys, then the group's own Stripe account, connected and taking payments.
  await ok(as(PLATFORM, null).put('/api/platform/stripe', { secret: PLATFORM_KEY, publishable: 'pk_test_pub_5678', webhook: WEBHOOK }))
  const link = await ok(owner.post('/api/stripe/connect', { return_url: 'https://office.macaroonie.com/vouchers' }))
  account = link.url.split('/').at(-1)
  fake.enable(account)
  await ok(owner.post('/api/stripe/refresh', {}))
  // The platform's fee on online sales (D16): 2.5%.
  await sql`UPDATE tenants SET ordering_fee_percent = 2.5 WHERE id = ${ids.a}`
  const designs = await ok(owner.get('/api/vouchers/designs'))
  money = designs.find(d => d.kind === 'money' && d.status === 'on_sale')
  item = designs.find(d => d.kind === 'item' && d.status === 'on_sale')
  assert.ok(money && item, 'the fixtures\' designs')
  ;[home] = await sql`
    SELECT v.id, v.timezone FROM venues v LEFT JOIN tenant_site ts ON ts.tenant_id = v.tenant_id
     WHERE v.tenant_id = ${ids.a} AND v.is_active ORDER BY (v.id = ts.default_widget_venue_id) DESC NULLS LAST, v.created_at, v.id LIMIT 1`
})
after(async () => { await closeApp(); await fake?.close() })

test('the fixture bought a gift on the website through the stand-in Stripe, and put Stripe back as it was', async () => {
  const [web] = await sql`SELECT * FROM voucher_sales WHERE tenant_id = ${ids.a} AND channel = 'web' AND created_by = 'Website' ORDER BY created_at LIMIT 1`
  assert.equal(web.status, 'paid')
  assert.ok(web.gateway_ref && web.stripe_account, 'paid on a Stripe account')
  assert.equal((await voucherOf(web.id)).status, 'active')
  const [{ n: linked }] = await sql`SELECT count(*)::int AS n FROM tenants WHERE id = ${ids.b} AND stripe_account_id IS NOT NULL`
  assert.equal(linked, 0, 'B\'s account was unlinked after its fixture\'s sale')
})

test('the shop: what is on sale on the website, its words, the send dates and the Stripe account; 404 for an unknown slug or Vouchers off', async () => {
  // A design not sold on the website and a draft stay off the shop.
  const offWeb = await ok(owner.post('/api/vouchers/designs', {
    name: 'Office only', kind: 'money', status: 'on_sale', layout: {},
    product: { amounts: [3000], sell: { web: false, till: true, office: true } },
  }))
  const draft = await ok(owner.post('/api/vouchers/designs', { name: 'Not yet', kind: 'money', status: 'draft', layout: {}, product: { amounts: [3000] } }))
  const r = await call('GET', `/voucher-api/t/${SLUG}`)
  assert.equal(r.status, 200, r.body)
  const shop = r.json
  const ids2 = shop.designs.map(d => d.id)
  assert.ok(ids2.includes(money.id) && ids2.includes(item.id), 'the money and the item design')
  assert.ok(!ids2.includes(offWeb.id) && !ids2.includes(draft.id), 'not sold on the website, or a draft: left out')
  const m = shop.designs.find(d => d.id === money.id)
  assert.deepEqual(m.amounts, [2500, 5000])
  assert.deepEqual(m.open, { min: 1000, max: 20000 })
  assert.ok(m.layout?.front, 'the card, for the shop to draw')
  assert.equal(shop.designs.find(d => d.id === item.id).item.label, 'Zqx Pad Thai for two')
  assert.deepEqual(shop.payment, { ready: true, publishable_key: 'pk_test_pub_5678', account })
  assert.equal(shop.send.hour, 9)
  assert.equal(shop.send.time_zone, home.timezone || 'Europe/London')
  // 12 months on, on Head office's calendar (a 29th of February runs to the 28th).
  const tz = shop.send.time_zone
  assert.equal(shop.send.last_day, localDay(addMonths(new Date(shop.send.today + 'T12:00:00Z'), 12, tz), tz), '12 months on')
  assert.equal(Number(shop.send.last_day.slice(0, 4)), Number(shop.send.today.slice(0, 4)) + 1)
  // The words, by the names rule (business names): the default sentence names
  // the Legal business name; the newsletter tick is the group's own sentence.
  assert.equal(shop.words.terms_text, TERMS_A)
  assert.equal(shop.words.marketing_text, NEWS_A)
  assert.equal(shop.words.policy_url, null, 'no privacy page published')
  assert.match(shop.words.fingerprint, /^[0-9a-f]{16}$/)
  assert.equal(shop.limits.message, 300)
  // Never a code, a sale or another tenant's design.
  const [bDesign] = await sql`SELECT id FROM voucher_designs WHERE tenant_id = ${ids.b} LIMIT 1`
  assert.ok(!r.body.includes(bDesign.id))
  assert.ok(!/MV1\.|code_hash|code_secret/.test(r.body))
  assert.equal((await call('GET', '/voucher-api/t/no-such-site')).status, 404)
  assert.equal((await call('GET', '/voucher-api/t/Bad%20Slug!')).status, 404)
  // B's Vouchers off: its shop is gone.
  const bSettings = await ok(bOwner.get('/api/vouchers/settings'))
  await ok(bOwner.put('/api/vouchers/settings', { enabled: false, settings: bSettings.settings }))
  assert.equal((await call('GET', `/voucher-api/t/${B_SLUG}`)).status, 404)
  assert.equal((await buy(gift({ design_id: money.id }), { slug: B_SLUG })).status, 404)
  await ok(bOwner.put('/api/vouchers/settings', { enabled: true, settings: bSettings.settings }))
  // B has no Stripe account: its shop says it can't take payments, and a purchase there is refused.
  const bShop = await call('GET', `/voucher-api/t/${B_SLUG}`)
  assert.deepEqual(bShop.json.payment, { ready: false, publishable_key: null, account: null })
  const [bMoney] = await sql`SELECT id FROM voucher_designs WHERE tenant_id = ${ids.b} AND kind = 'money' AND status = 'on_sale' LIMIT 1`
  const refused = await buy(gift({ design_id: bMoney.id }), { slug: B_SLUG })
  assert.equal(refused.status, 409, refused.body)
  assert.equal(refused.json.code, 'payments')
})

test('a purchase: the sale and its voucher pending with everything they need, a PaymentIntent on the group\'s account with 3D Secure, the fee and a key per sale', async () => {
  const sendOn = laterDay(localDay(new Date(), home.timezone || 'Europe/London'), 3)
  const body = gift({ deliver_on: sendOn, copy_to_buyer: true, consent: { terms: true, marketing: true } })
  const r = await buy(body)
  assert.equal(r.status, 201, r.body)
  assert.equal(r.json.status, 'pending')
  assert.equal(r.json.amount_pence, 5000)
  assert.match(r.json.k, /^[A-Za-z0-9_-]{32}$/)
  assert.equal(r.json.payment.account, account)
  assert.equal(r.json.payment.publishable_key, 'pk_test_pub_5678')
  assert.match(r.json.payment.client_secret, /_secret_/)
  const sale = await saleRow(r.json.sale_id)
  assert.equal(sale.tenant_id, ids.a)
  assert.equal(sale.channel, 'web')
  assert.equal(sale.status, 'pending')
  assert.equal(sale.venue_id, home.id, 'Head office: the default widget venue (D25)')
  assert.equal(sale.total_pence, 5000)
  assert.equal(sale.platform_fee_pence, 125, '2.5% of £50')
  assert.equal(sale.stripe_account, account)
  assert.equal(sale.gateway_ref, r.json.payment.payment_intent)
  assert.equal(sale.status_token_hash, sha256(r.json.k), 'only the key\'s hash is kept')
  assert.equal(sale.buyer_name, 'Alex Kay')
  assert.equal(unseal(sale.buyer_email_secret), body.buyer.email, 'sealed')
  assert.equal(sale.created_by, 'Website')
  assert.equal(sale.consent.terms.text, TERMS_A, 'the words the buyer was shown')
  assert.equal(sale.consent.marketing.text, NEWS_A)
  assert.equal(sale.consent.policy_url, null)
  assert.deepEqual(sale.items, [{ design_id: money.id, amount_pence: 5000, for_me: false, deliver_on: sendOn, copy_to_buyer: true }])
  const v = await voucherOf(sale.id)
  assert.equal(v.status, 'pending')
  assert.equal(v.sold_channel, 'web')
  assert.equal(v.sold_venue_id, null, 'sold at Head office')
  assert.equal(v.face_value_pence, 5000)
  assert.equal(v.balance_pence, 0, 'nothing on it until it is paid')
  assert.equal(v.expires_at, null)
  assert.equal(v.activated_at, null)
  assert.ok(v.code_hash && v.code_secret && v.page_token_hash, 'its code and page made now')
  assert.equal(v.deliver_on.toISOString?.().slice(0, 10) ?? String(v.deliver_on), sendOn)
  assert.ok(v.deliver_at, 'sent at 09:00 on its day')
  assert.equal(unseal(v.recipient_email_secret), 'sam.lee@recipient.test')
  assert.equal(v.recipient_name, 'Sam Lee')
  assert.equal(v.from_name, 'Alex')
  assert.equal(v.message, 'Happy birthday')
  assert.equal(unseal(v.buyer_email_secret), body.buyer.email)
  assert.equal((await historyOf(v.id)).length, 0, 'no history until it is paid')
  assert.equal((await emailsOf(v.id)).length, 0, 'no email until it is paid')
  // The PaymentIntent on the group's account.
  const pi = fake.st.pis[r.json.payment.payment_intent]
  assert.equal(pi.account, account)
  assert.equal(pi.amount, 5000)
  assert.equal(pi.currency, 'gbp')
  assert.equal(pi.application_fee_amount, 125)
  assert.equal(pi.allow_redirects, 'never')
  assert.equal(pi.receipt_email, body.buyer.email)
  assert.deepEqual(pi.metadata, { kind: 'voucher', voucher_sale_id: sale.id, tenant_id: ids.a })
  const made = fake.calls.find(c => c.path === '/v1/payment_intents' && c.method === 'POST' && c.idem === 'mcrn-voucher-sale-' + sale.id)
  assert.ok(made, 'one idempotency key per sale')
  assert.match(made.body, /payment_method_options%5Bcard%5D%5Brequest_three_d_secure%5D=any/, '3D Secure requested')
  // The code is never in a reply.
  const code = formatCode(unseal(v.code_secret))
  assert.ok(!r.body.includes(code) && !r.body.includes(unseal(v.code_secret)))
  // Its status: the key opens it; a wrong key or another tenant's slug doesn't.
  const s = await status(r.json)
  assert.equal(s.status, 200, s.body)
  assert.equal(s.json.status, 'pending')
  assert.equal(s.json.recipient_first_name, 'Sam')
  assert.equal(s.json.voucher, null, 'no voucher number before it is paid')
  assert.ok(!s.body.includes(code))
  assert.equal((await status(r.json, { k: 'x'.repeat(32) })).status, 404)
  assert.equal((await status(r.json, { slug: B_SLUG })).status, 404)
})

test('the words buyers agree to (business names): changed while the shop was open, the purchase asks for the ticks again; the privacy link recorded; a shop page without the fingerprint still buys', async () => {
  const shop0 = (await call('GET', `/voucher-api/t/${SLUG}`)).json
  assert.equal(shop0.words.terms_text, TERMS_A)
  const s = await ok(owner.get('/api/vouchers/settings'))
  const OWN = 'I agree that {legal_name} keeps my details to sell and send this {brand} voucher.'
  const OWN_FILLED = 'I agree that Zqx Restaurants Ltd keeps my details to sell and send this Thai House voucher.'
  await ok(owner.put('/api/vouchers/settings', { enabled: true, settings: { ...s.settings, consent_text: OWN } }))
  const was = await siteNow()
  const [page] = await sql`
    INSERT INTO website_pages (tenant_id, venue_id, slug, title, content, is_published, is_legal, sort_order)
    VALUES (${ids.a}, NULL, 'privacy', 'Privacy', '<p>How we look after your details.</p>', true, true, 90) RETURNING id`
  try {
    await goLive()
    // The shop as it is now: the group's own sentence, its names filled in, and the live privacy page.
    const shop1 = (await call('GET', `/voucher-api/t/${SLUG}`)).json
    assert.equal(shop1.words.terms_text, OWN_FILLED)
    assert.equal(shop1.words.marketing_text, NEWS_A)
    assert.equal(shop1.words.policy_url, '/p/privacy')
    assert.notEqual(shop1.words.fingerprint, shop0.words.fingerprint)
    // A buyer who opened the shop before the change: asked to tick again, with the new words; nothing stored.
    const [{ n: before }] = await sql`SELECT count(*)::int AS n FROM voucher_sales WHERE tenant_id = ${ids.a}`
    const stale = await buy(gift({ consent: { terms: true, marketing: true, words: shop0.words.fingerprint } }))
    assert.equal(stale.status, 409, stale.body)
    assert.equal(stale.json.code, 'words_changed')
    assert.match(stale.json.error, /tick again/)
    assert.deepEqual(stale.json.words, shop1.words)
    const [{ n: after }] = await sql`SELECT count(*)::int AS n FROM voucher_sales WHERE tenant_id = ${ids.a}`
    assert.equal(after, before, 'no sale started')
    // Ticked again: the sale records the words the buyer was shown, and the privacy page they were pointed to.
    const again = await buy(gift({ consent: { terms: true, marketing: true, words: stale.json.words.fingerprint } }))
    assert.equal(again.status, 201, again.body)
    const sale = await saleRow(again.json.sale_id)
    assert.equal(sale.consent.terms.text, OWN_FILLED)
    assert.equal(sale.consent.marketing.text, NEWS_A)
    assert.equal(sale.consent.policy_url, '/p/privacy')
    // A shop page loaded before the fingerprint was sent (its script is cached): not refused; today's words recorded.
    const old = await buy(gift())
    assert.equal(old.status, 201, old.body)
    const oldSale = await saleRow(old.json.sale_id)
    assert.equal(oldSale.consent.terms.text, OWN_FILLED)
    assert.equal(oldSale.consent.marketing, null, 'no newsletter tick')
  } finally {
    await sql`DELETE FROM website_pages WHERE id = ${page.id}`
    await siteBack(was)
    await ok(owner.put('/api/vouchers/settings', { enabled: true, settings: s.settings }))
  }
  assert.equal((await call('GET', `/voucher-api/t/${SLUG}`)).json.words.fingerprint, shop0.words.fingerprint, 'the same words, the same fingerprint')
})

test('the privacy link is the page the live site serves: none while the page is only a draft or the site is off; a draft renamed since the last Publish keeps the live address', async () => {
  const was = await siteNow()
  assert.equal(was.is_published, false, 'the fixtures leave A\'s site switched off')
  const made = await ok(owner.post('/api/website/legal-pages', {}))
  assert.deepEqual(made.pages.map(p => p.slug + ' ' + p.status), ['terms created', 'privacy created', 'cookies created'])
  try {
    // Made (Website > Pages, Make legal pages) but never published: a group
    // selling vouchers through the stand-alone /vouchers page. The live site
    // doesn't serve the page, so the shop links nothing, Settings says so
    // and the sale records no link.
    assert.equal(await sitePage('/vouchers'), 200, 'the shop is served')
    assert.equal(await sitePage('/p/privacy'), 404, 'the privacy page is not')
    assert.equal(await policyUrl(), null, 'no link to a page guests can\'t open')
    assert.equal((await ok(owner.get('/api/vouchers/settings'))).privacy_url, null)
    const r = await buy(gift())
    assert.equal(r.status, 201, r.body)
    assert.equal((await saleRow(r.json.sale_id)).consent.policy_url, null, 'the sale records no link')
    // Switched on and published: the link, and it opens.
    await goLive()
    assert.equal(await sitePage('/p/privacy'), 200)
    assert.equal(await policyUrl(), '/p/privacy')
    assert.equal((await ok(owner.get('/api/vouchers/settings'))).privacy_url, '/p/privacy')
    // Renamed in the draft, not published again: the live address, which still opens.
    await sql`UPDATE website_pages SET slug = 'privacy-notice' WHERE tenant_id = ${ids.a} AND venue_id IS NULL AND slug = 'privacy'`
    assert.equal(await policyUrl(), '/p/privacy')
    assert.equal(await sitePage('/p/privacy-notice'), 404)
    // Published again: a legal page whose slug holds privacy.
    await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
    assert.equal(await policyUrl(), '/p/privacy-notice')
    assert.equal(await sitePage('/p/privacy-notice'), 200)
    // The site switched off: the live site serves no pages, so no link.
    await ok(owner.patch('/api/website/tenant-site', { is_published: false }))
    assert.equal(await sitePage('/p/privacy-notice'), 404)
    assert.equal(await policyUrl(), null)
  } finally {
    await sql`DELETE FROM website_pages WHERE tenant_id = ${ids.a} AND venue_id IS NULL AND slug IN ('terms', 'privacy', 'privacy-notice', 'cookies')`
    await siteBack(was)
  }
  assert.equal(await sitePage('/vouchers'), 200, 'the stand-alone shop again')
})

test('words for what is wrong, in the order the shop asks; a malformed purchase refused', async () => {
  const bad = async (over, field) => {
    const r = await buy(gift(over))
    assert.equal(r.status, 422, r.body)
    assert.equal(r.json.code, field, r.body)
  }
  await bad({ amount_pence: 999 }, 'amount')
  await bad({ recipient: { name: 'Sam', email: 'nope' } }, 'recipient_email')
  await bad({ deliver_on: laterDay(localDay(new Date(), 'Europe/London'), 400) }, 'deliver_on')
  await bad({ for_me: true, recipient: null, deliver_on: laterDay(localDay(new Date(), 'Europe/London'), 2) }, 'deliver_on')
  await bad({ buyer: { name: 'Alex', email: 'alex@' } }, 'buyer_email')
  await bad({ consent: { terms: false } }, 'terms')
  await bad({ design_id: crypto.randomUUID() }, 'design')
  const [bMoney] = await sql`SELECT id FROM voucher_designs WHERE tenant_id = ${ids.b} AND kind = 'money' LIMIT 1`
  await bad({ design_id: bMoney.id }, 'design')
  const malformed = await buy({ ...gift(), surprise: true })
  assert.equal(malformed.status, 400, malformed.body)
  assert.ok(PurchaseBody, 'the shop\'s body is the service\'s')
})

test('confirm and the webhook settle a sale once: the voucher active from the later of now and its send time, its emails queued, the buyer a customer with their own tick, the recipient never', async () => {
  const sendOn = laterDay(localDay(new Date(), home.timezone || 'Europe/London'), 5)
  const body = gift({ deliver_on: sendOn, copy_to_buyer: true, consent: { terms: true, marketing: true }, recipient: { name: 'Robin Ng', email: 'robin.ng@recipient.test' } })
  const r = await buy(body)
  assert.equal(r.status, 201, r.body)
  // Not paid yet: Stripe says so, and the voucher waits.
  const early = await confirm(r.json)
  assert.equal(early.json.status, 'pending')
  assert.equal((await voucherOf(r.json.sale_id)).status, 'pending')
  // A card refused: Stripe's words, and it can be paid again.
  fake.decline(r.json.payment.payment_intent)
  const declined = await confirm(r.json)
  assert.equal(declined.json.status, 'pending')
  assert.equal(declined.json.declined, 'Your card was declined.')
  fake.succeed(r.json.payment.payment_intent)
  const paid = await confirm(r.json)
  assert.equal(paid.status, 200, paid.body)
  assert.equal(paid.json.status, 'paid')
  const v = await voucherOf(r.json.sale_id)
  assert.equal(v.status, 'active')
  assert.equal(v.balance_pence, 5000)
  assert.equal(paid.json.voucher.voucher_no, v.voucher_no)
  // Expiry from the later of activation and the send time, on Head office's calendar (D1, D25).
  assert.equal(new Date(v.expires_at).toISOString(), expiryFor(v.rules, v.activated_at, v.deliver_at, { tz: home.timezone || 'Europe/London' }).toISOString())
  assert.equal(paid.json.voucher.expires_on, localDay(v.expires_at, home.timezone || 'Europe/London'))
  assert.ok(paid.json.voucher.expires_on >= laterDay(sendOn, 364), 'a year from the send date, not from today')
  const h = await historyOf(v.id)
  assert.deepEqual(h.map(x => [x.kind, x.amount_pence, x.source_kind, x.source_id, x.channel, x.venue_id, x.created_by]),
    [['issue', 5000, 'sale', r.json.sale_id, 'web', null, 'Website']])
  // The recipient's at its send time; the buyer's copy (a receipt with no code, D15) now.
  // (Made in one transaction, so they share created_at: found by kind.)
  const e = await emailsOf(v.id)
  assert.deepEqual(e.map(x => [x.kind, x.to_role]).sort(), [['buyer', 'buyer'], ['recipient', 'recipient']])
  assert.equal(new Date(e.find(x => x.kind === 'recipient').due_at).toISOString(), new Date(v.deliver_at).toISOString())
  assert.ok(new Date(e.find(x => x.kind === 'buyer').due_at).getTime() <= Date.now() + 1000, 'the buyer\'s copy now')
  // The buyer is a customer, with their own newsletter tick (D26); the recipient never is.
  const [cust] = await sql`SELECT * FROM customers WHERE tenant_id = ${ids.a} AND lower(email) = ${body.buyer.email}`
  assert.ok(cust, 'the buyer is a customer')
  assert.equal(cust.name, 'Alex Kay')
  assert.equal(cust.marketing_opt_in, true)
  assert.equal(cust.marketing_opt_in_source, 'voucher')
  const [none] = await sql`SELECT id FROM customers WHERE tenant_id = ${ids.a} AND lower(email) = 'robin.ng@recipient.test'`
  assert.equal(none, undefined, 'the recipient isn\'t a customer')
  const sale = await saleRow(r.json.sale_id)
  assert.equal(sale.status, 'paid')
  assert.equal(sale.customer_id, cust.id)
  assert.ok(sale.paid_at)
  // The webhook for the same payment, then the confirm again: nothing more.
  const pi = fake.st.pis[r.json.payment.payment_intent]
  assert.equal((await hook(piEvent(pi))).status, 200)
  assert.equal((await confirm(r.json)).json.status, 'paid')
  assert.equal((await historyOf(v.id)).length, 1, 'activated once')
  assert.equal((await emailsOf(v.id)).length, 2, 'emailed once')
  // A buyer who didn't tick isn't opted in.
  const quiet = await bought(gift())
  const [c2] = await sql`SELECT marketing_opt_in FROM customers WHERE id = ${quiet.sale.customer_id}`
  assert.equal(c2.marketing_opt_in, false, 'not ticking is no opt-in')
})

test('a sale settled by the webhook alone still reaches its recipient; the webhook sent twice, or racing the confirm, settles once', async () => {
  const r = await buy(gift({ recipient: { name: 'Kim Park', email: 'kim.park@recipient.test' } }))
  fake.succeed(r.json.payment.payment_intent)
  const pi = fake.st.pis[r.json.payment.payment_intent]
  const first = await hook(piEvent(pi))
  assert.equal(first.status, 200, first.body)
  assert.equal((await hook(piEvent(pi))).status, 200, 'sent again')
  const v = await voucherOf(r.json.sale_id)
  assert.equal(v.status, 'active')
  assert.equal((await saleRow(r.json.sale_id)).status, 'paid')
  const e = await emailsOf(v.id)
  assert.deepEqual(e.map(x => [x.kind, x.to_hint]), [['recipient', 'k***@recipient.test']], 'the voucher goes to its recipient, now')
  assert.ok(new Date(e[0].due_at).getTime() <= Date.now() + 1000)
  assert.equal((await historyOf(v.id)).filter(x => x.kind === 'issue').length, 1)
  // The shop's confirm and the webhook at the same moment.
  const r2 = await buy(gift())
  fake.succeed(r2.json.payment.payment_intent)
  const pi2 = fake.st.pis[r2.json.payment.payment_intent]
  const results = await Promise.all([confirm(r2.json), hook(piEvent(pi2)), confirm(r2.json), hook(piEvent(pi2))])
  assert.deepEqual(results.map(x => x.status), [200, 200, 200, 200])
  const v2 = await voucherOf(r2.json.sale_id)
  assert.equal((await historyOf(v2.id)).filter(x => x.kind === 'issue').length, 1, 'one issue')
  assert.equal((await emailsOf(v2.id)).length, 1, 'one email')
  // A webhook naming another tenant changes nothing (its sale isn't that tenant's).
  const r3 = await buy(gift())
  fake.succeed(r3.json.payment.payment_intent)
  const pi3 = fake.st.pis[r3.json.payment.payment_intent]
  assert.equal((await hook(piEvent({ ...pi3, metadata: { ...pi3.metadata, tenant_id: ids.b } }))).status, 200)
  assert.equal((await saleRow(r3.json.sale_id)).status, 'pending')
  // Nor one from another Stripe account than the sale was made on.
  assert.equal((await hook(piEvent(pi3, 'payment_intent.succeeded', 'acct_elsewhere'))).status, 200)
  assert.equal((await saleRow(r3.json.sale_id)).status, 'pending')
  // A badly signed one is refused.
  assert.equal((await hook(piEvent(pi3), 'whsec_wrong')).status, 400)
})

test('a payment that can\'t be activated is refunded at once, with a fixed key and the fee back', async () => {
  // The office cancelled the voucher while it waited for its payment.
  const r = await buy(gift())
  const v = await voucherOf(r.json.sale_id)
  await ok(owner.post(`/api/vouchers/${v.id}/cancel`, { reason: 'Asked us to stop it', confirm: 'CANCEL' }))
  fake.succeed(r.json.payment.payment_intent)
  const c = await confirm(r.json)
  assert.equal(c.status, 200, c.body)
  assert.equal(c.json.status, 'refunded')
  const refunds = fake.st.refunds.filter(x => x.payment_intent === r.json.payment.payment_intent)
  assert.equal(refunds.length, 1)
  assert.equal(refunds[0].account, account, 'on the account it was paid to')
  assert.equal(refunds[0].refund_application_fee, true, 'the platform\'s fee back')
  assert.equal(refunds[0].amount, 5000)
  assert.ok(fake.calls.some(x => x.path === '/v1/refunds' && x.idem === 'mcrn-voucher-unsold-' + r.json.payment.payment_intent), 'a fixed key')
  const sale = await saleRow(r.json.sale_id)
  assert.equal(sale.status, 'refunded')
  assert.equal(sale.refunded_pence, 5000)
  assert.equal(sale.refunds.length, 1)
  assert.equal(sale.refunds[0].fee_back, true)
  // The webhook later: the same refund, recorded once.
  const pi = fake.st.pis[r.json.payment.payment_intent]
  assert.equal((await hook(piEvent(pi))).status, 200)
  assert.equal(fake.st.refunds.filter(x => x.payment_intent === pi.id).length, 1)
  assert.equal((await saleRow(r.json.sale_id)).refunds.length, 1)
  assert.equal((await voucherOf(r.json.sale_id)).status, 'cancelled')
})

test('the minute job gives up a sale not paid in 30 minutes (voucher cancelled with no value, people cleared, payment cancelled), settles one Stripe has paid, and refunds a payment that comes after', async () => {
  const late = await buy(gift({ recipient: { name: 'Lee Late', email: 'lee.late@recipient.test' } }))
  const paidQuietly = await buy(gift())
  fake.succeed(paidQuietly.json.payment.payment_intent)
  const at = new Date(Date.now() + 31 * 60_000)
  // Not yet: 29 minutes.
  await expireSales({ tenantId: ids.a, at: new Date(Date.now() + 29 * 60_000) })
  assert.equal((await saleRow(late.json.sale_id)).status, 'pending')
  const out = await expireSales({ tenantId: ids.a, at })
  assert.ok(out.expired >= 1 && out.settled >= 1, JSON.stringify(out))
  const sale = await saleRow(late.json.sale_id)
  assert.equal(sale.status, 'expired')
  assert.equal(sale.buyer_name, null)
  assert.equal(sale.buyer_email_secret, null)
  assert.equal(sale.buyer_email_hint, null)
  assert.deepEqual(sale.consent, {})
  assert.ok(sale.buyer_email_hash, 'the hash stays a day, for the purchase limit')
  const v = await voucherOf(late.json.sale_id)
  assert.equal(v.status, 'cancelled')
  assert.equal(v.balance_pence, 0)
  assert.equal(v.recipient_email_secret, null)
  assert.equal(v.recipient_name, null)
  assert.equal(v.buyer_email_secret, null)
  assert.equal(v.message, null)
  assert.deepEqual((await historyOf(v.id)).map(x => [x.kind, x.amount_pence, x.source_kind, x.note]), [['cancel', 0, 'sale', NOT_PAID_WORDS]])
  assert.equal(fake.st.pis[late.json.payment.payment_intent].status, 'canceled', 'its payment cancelled at Stripe')
  // The one Stripe had paid was settled, not given up.
  assert.equal((await saleRow(paidQuietly.json.sale_id)).status, 'paid')
  assert.equal((await voucherOf(paidQuietly.json.sale_id)).status, 'active')
  // A payment that still comes (a race at Stripe) is refunded.
  fake.succeed(late.json.payment.payment_intent)
  const lateHook = await hook(piEvent(fake.st.pis[late.json.payment.payment_intent]))
  assert.equal(lateHook.status, 200)
  assert.equal((await saleRow(late.json.sale_id)).status, 'refunded')
  assert.equal(fake.st.refunds.filter(x => x.payment_intent === late.json.payment.payment_intent).length, 1)
  // A day after a sale was given up, the hash goes too.
  const [given] = await sql`SELECT id FROM voucher_sales WHERE tenant_id = ${ids.a} AND status = 'expired' AND buyer_email_hash IS NOT NULL LIMIT 1`
  if (given) {
    await expireSales({ tenantId: ids.a, at: new Date(Date.now() + 25 * 3_600_000) })
    assert.equal((await saleRow(given.id)).buyer_email_hash, null)
  }
  // A cancelled PaymentIntent gives its pending sale up at once.
  const dropped = await buy(gift())
  const dpi = fake.st.pis[dropped.json.payment.payment_intent]
  assert.equal((await hook(piEvent({ ...dpi, status: 'canceled' }, 'payment_intent.canceled'))).status, 200)
  assert.equal((await saleRow(dropped.json.sale_id)).status, 'failed')
  assert.equal((await voucherOf(dropped.json.sale_id)).status, 'cancelled')
})

test('the office refunds a website sale only while its voucher is unused: to the account it was paid to, the fee back, the voucher cancelled; owner or admin', async () => {
  const spent = await bought()
  await ok(owner.post(`/api/vouchers/${spent.voucher.id}/adjust`, { amount_pence: -500, reason: 'Spent offline' }))
  // The sale's page is told why before anyone types a reason: the same words the refund answers with (review fixes).
  const spentView = await ok(owner.get(`/api/vouchers/sales/${spent.b.sale_id}`))
  const no = await owner.post(`/api/vouchers/sales/${spent.b.sale_id}/refund`, { reason: 'Changed their mind' })
  assert.equal(no.status, 409, no.body)
  assert.match(no.json.error, /has been spent from/)
  assert.equal(spentView.refund_problem, no.json.error, 'the page and the refund say the same')
  const unused = await bought()
  assert.equal((await ok(owner.get(`/api/vouchers/sales/${unused.b.sale_id}`))).refund_problem, null, 'an unused voucher\'s sale can be refunded')
  assert.equal((await operator.post(`/api/vouchers/sales/${unused.b.sale_id}/refund`, { reason: 'x' })).status, 403, 'Use isn\'t enough')
  assert.equal((await viewer.post(`/api/vouchers/sales/${unused.b.sale_id}/refund`, { reason: 'x' })).status, 403)
  assert.equal((await bOwner.post(`/api/vouchers/sales/${unused.b.sale_id}/refund`, { reason: 'x' })).status, 404, 'another tenant\'s sale')
  assert.equal((await owner.post(`/api/vouchers/sales/${unused.b.sale_id}/refund`, {})).status, 400, 'a reason')
  const before = fake.st.refunds.length
  const done = await owner.post(`/api/vouchers/sales/${unused.b.sale_id}/refund`, { reason: 'Changed their mind' })
  assert.equal(done.status, 200, done.body)
  assert.equal(done.json.status, 'refunded')
  assert.equal(done.json.refunded_pence, 5000)
  assert.equal(done.json.refunds.length, 1)
  assert.equal(done.json.refunds[0].fee_back, true)
  assert.equal(done.json.vouchers[0].status, 'cancelled')
  assert.equal(fake.st.refunds.length, before + 1)
  const re = fake.st.refunds.at(-1)
  assert.equal(re.payment_intent, unused.pi.id)
  assert.equal(re.account, account, 'on the account it was paid to')
  assert.equal(re.amount, 5000)
  assert.equal(re.refund_application_fee, true, 'the platform\'s fee back')
  assert.ok(fake.calls.some(x => x.path === '/v1/refunds' && x.idem === 'mcrn-voucher-refund-' + unused.b.sale_id + '-0-5000'))
  const h = await historyOf(unused.voucher.id)
  assert.deepEqual(h.at(-1), { ...h.at(-1), kind: 'cancel', amount_pence: -5000, source_kind: 'refund', source_id: re.id })
  const again = await owner.post(`/api/vouchers/sales/${unused.b.sale_id}/refund`, { reason: 'Again' })
  assert.equal(again.status, 409)
  assert.equal(again.json.error, 'This sale has been refunded already')
  assert.equal(done.json.refund_problem, again.json.error)
  // An office sale was paid outside Macaroonie.
  const [office] = await sql`SELECT id FROM voucher_sales WHERE tenant_id = ${ids.a} AND channel = 'office' LIMIT 1`
  const out = await owner.post(`/api/vouchers/sales/${office.id}/refund`, { reason: 'x' })
  assert.equal(out.status, 409)
  assert.match(out.json.error, /paid outside Macaroonie/)
  // The Sales tab's list: website sales only, with their refunds.
  const web = (await ok(owner.get('/api/vouchers/sales?channel=web'))).rows
  assert.ok(web.every(s => s.channel === 'web'))
  assert.equal(web.find(s => s.id === unused.b.sale_id).refunds[0].amount_pence, 5000)
  assert.equal(web.find(s => s.id === unused.b.sale_id).payment_ref, unused.pi.id)
})

test('a card dispute puts the voucher on hold and releases its holds; won, it comes off hold; lost, what is left is cancelled; each once', async () => {
  const p = await bought()
  // A till holding £5 of it right now.
  const [hold] = await sql`
    INSERT INTO voucher_holds (tenant_id, voucher_id, kind, amount_pence, channel, venue_id, check_id, payment_id, expires_at)
    VALUES (${ids.a}, ${p.voucher.id}, 'money', 500, 'till', ${V}, ${ulid()}, ${ulid()}, now() + interval '2 hours')
    RETURNING id`
  const dispute = { id: 'dp_web_1', payment_intent: p.pi.id, status: 'needs_response', reason: 'fraudulent', amount: 5000 }
  assert.equal((await hook(disputeEvent('charge.dispute.created', dispute))).status, 200)
  let v = await voucherOf(p.b.sale_id)
  assert.equal(v.status, 'frozen')
  const [h1] = await sql`SELECT status, release_reason FROM voucher_holds WHERE id = ${hold.id}`
  assert.equal(h1.status, 'released', 'its holds released')
  let sale = await saleRow(p.b.sale_id)
  assert.equal(sale.status, 'disputed')
  assert.equal(sale.disputes.length, 1)
  assert.equal(sale.disputes[0].before, 'paid')
  const frozen = (await historyOf(v.id)).filter(x => x.kind === 'frozen')
  assert.deepEqual(frozen.map(x => [x.source_kind, x.source_id, x.note]), [['dispute', 'dp_web_1', DISPUTE_WORDS.frozen]])
  // Sent again: nothing more. Refunding now is the bank's to decide.
  assert.equal((await hook(disputeEvent('charge.dispute.created', dispute))).status, 200)
  assert.equal((await historyOf(v.id)).filter(x => x.kind === 'frozen').length, 1)
  assert.equal((await saleRow(p.b.sale_id)).disputes.length, 1)
  const ref = await owner.post(`/api/vouchers/sales/${p.b.sale_id}/refund`, { reason: 'x' })
  assert.equal(ref.status, 409)
  assert.match(ref.json.error, /dispute/)
  // Still open: nothing changes.
  assert.equal((await hook(disputeEvent('charge.dispute.closed', { ...dispute, status: 'under_review' }))).status, 200)
  assert.equal((await voucherOf(p.b.sale_id)).status, 'frozen')
  // Won: off hold, and the sale paid again.
  assert.equal((await hook(disputeEvent('charge.dispute.closed', { ...dispute, status: 'won' }))).status, 200)
  v = await voucherOf(p.b.sale_id)
  assert.equal(v.status, 'active')
  assert.equal(v.balance_pence, 5000)
  sale = await saleRow(p.b.sale_id)
  assert.equal(sale.status, 'paid')
  assert.equal(sale.disputes[0].outcome, 'won')
  assert.deepEqual((await historyOf(v.id)).filter(x => x.kind === 'unfrozen').map(x => [x.source_kind, x.source_id]), [['dispute', 'dp_web_1']])
  assert.equal((await hook(disputeEvent('charge.dispute.closed', { ...dispute, status: 'won' }))).status, 200)
  assert.equal((await historyOf(v.id)).filter(x => x.kind === 'unfrozen').length, 1, 'once')
  // Lost: what is left is cancelled; the sale stays disputed.
  const q = await bought()
  await ok(owner.post(`/api/vouchers/${q.voucher.id}/adjust`, { amount_pence: -1500, reason: 'Lunch' }))
  const lost = { id: 'dp_web_2', payment_intent: q.pi.id, status: 'needs_response', reason: 'fraudulent', amount: 5000 }
  await hook(disputeEvent('charge.dispute.created', lost))
  assert.equal((await voucherOf(q.b.sale_id)).status, 'frozen')
  assert.equal((await hook(disputeEvent('charge.dispute.closed', { ...lost, status: 'lost' }))).status, 200)
  const qv = await voucherOf(q.b.sale_id)
  assert.equal(qv.status, 'cancelled')
  assert.equal(qv.balance_pence, 0)
  const cancel = (await historyOf(qv.id)).filter(x => x.kind === 'cancel')
  assert.deepEqual(cancel.map(x => [x.amount_pence, x.source_kind, x.source_id, x.note]), [[-3500, 'dispute', 'dp_web_2', DISPUTE_WORDS.lost]])
  const qs = await saleRow(q.b.sale_id)
  assert.equal(qs.status, 'disputed')
  assert.equal(qs.disputes[0].outcome, 'lost')
  await hook(disputeEvent('charge.dispute.closed', { ...lost, status: 'lost' }))
  assert.equal((await historyOf(qv.id)).filter(x => x.kind === 'cancel').length, 1, 'once')
  // A dispute on a payment that isn't a voucher sale's (an online order's) is left alone.
  assert.equal((await hook(disputeEvent('charge.dispute.created', { id: 'dp_other', payment_intent: 'pi_not_ours', status: 'needs_response', amount: 900 }))).status, 200)
  // One from another account than the sale was paid on changes nothing.
  const r = await bought()
  await hook(disputeEvent('charge.dispute.created', { id: 'dp_web_3', payment_intent: r.pi.id, status: 'needs_response', amount: 5000 }, 'acct_elsewhere'))
  assert.equal((await voucherOf(r.b.sale_id)).status, 'active')
})

test('purchase limits in Postgres: 5 attempts an hour from one address, 3 purchases a day for one buyer email', async () => {
  const ip = '10.77.0.1'
  // Attempts count whatever happens to them, malformed and refused ones too.
  assert.equal((await buy(gift({ amount_pence: 1 }), { ip })).status, 422)
  assert.equal((await buy({ nonsense: true }, { ip })).status, 400)
  for (let i = 0; i < PURCHASE_TRIES.ip - 2; i++) assert.equal((await buy(gift(), { ip })).status, 201)
  const sixth = await buy(gift(), { ip })
  assert.equal(sixth.status, 429, sixth.body)
  assert.equal(sixth.json.code, 'tries')
  assert.equal((await buy(gift(), { ip: '10.77.0.2' })).status, 201, 'another address may buy')
  const email = 'often@web.test'
  for (let i = 0; i < PURCHASE_TRIES.email; i++) {
    const r = await buy(gift({ buyer: { name: 'Often', email } }))
    assert.equal(r.status, 201, r.body)
  }
  const fourth = await buy(gift({ buyer: { name: 'Often', email: 'OFTEN@web.test' } }))
  assert.equal(fourth.status, 429, fourth.body)
  assert.equal(fourth.json.code, 'email_tries', 'the same email in any case')
  // None of them was paid: the words count purchases started, never ones bought (review fixes).
  assert.equal(fourth.json.error, EMAIL_LIMIT_WORDS)
  assert.doesNotMatch(fourth.json.error, /bought/)
  assert.match(fourth.json.error, /started 3 gift voucher purchases/)
  const [{ n: sales }] = await sql`SELECT count(*)::int AS n FROM voucher_sales WHERE tenant_id = ${ids.a} AND buyer_email_hint = 'o***@web.test'`
  assert.equal(sales, PURCHASE_TRIES.email)
})

test('a buyer who changes the purchase before paying gives it up at once: the payment cancelled, and it never counts towards their 3 a day; one whose card was tried still counts (W2 review fixes)', async () => {
  const email = 'changer@web.test'
  const mine = () => gift({ buyer: { name: 'Chris Changer', email } })
  const giveUp = (b, { slug = SLUG, k = b.k } = {}) => call('POST', `/voucher-api/t/${slug}/purchases/${b.sale_id}/cancel`, { body: { k } })
  // Continue, Change something, Continue... four times: never refused for the email.
  for (let i = 0; i < PURCHASE_TRIES.email + 1; i++) {
    const r = await buy(mine())
    assert.equal(r.status, 201, 'purchase ' + (i + 1) + ': ' + r.body)
    const g = await giveUp(r.json)
    assert.equal(g.status, 200, g.body)
    assert.equal(g.json.given_up, true)
    assert.equal(g.json.status, 'expired')
    assert.equal(fake.st.pis[r.json.payment.payment_intent].status, 'canceled', 'its payment cancelled at Stripe: it can\'t be paid after')
    const sale = await saleRow(r.json.sale_id)
    assert.equal(sale.status, 'expired')
    assert.equal(sale.buyer_email_hash, null, 'no card tried: it doesn\'t count, so its hash goes at once')
    assert.equal(sale.buyer_email_secret, null)
    const v = await voucherOf(r.json.sale_id)
    assert.equal(v.status, 'cancelled')
    assert.equal(v.recipient_email_secret, null, 'its people cleared at once')
    assert.deepEqual((await historyOf(v.id)).map(x => [x.kind, x.amount_pence, x.note]), [['cancel', 0, 'Given up by the buyer before paying, to change it']])
    // Given up twice: the same answer, nothing more.
    const again = await giveUp(r.json)
    assert.equal(again.status, 200)
    assert.equal(again.json.status, 'expired')
  }
  // A card tried on it (declined) and then given up: it counts, as a card tester's would (D27).
  const tried = await buy(mine())
  fake.decline(tried.json.payment.payment_intent)
  const tg = await giveUp(tried.json)
  assert.equal(tg.json.given_up, true)
  assert.ok((await saleRow(tried.json.sale_id)).buyer_email_hash, 'a card was tried: the hash stays a day')
  // Paid at Stripe before the change reached us (a lost confirm): settled, never given up.
  const paidFirst = await buy(mine())
  fake.succeed(paidFirst.json.payment.payment_intent)
  const pg = await giveUp(paidFirst.json)
  assert.equal(pg.status, 200, pg.body)
  assert.equal(pg.json.given_up, false)
  assert.equal(pg.json.status, 'paid')
  assert.ok(pg.json.voucher?.voucher_no, 'the confirmation\'s facts')
  assert.equal((await voucherOf(paidFirst.json.sale_id)).status, 'active')
  // A wrong key, or another tenant's slug, finds nothing; a malformed body is refused.
  const other = await buy(mine())
  assert.equal((await giveUp(other.json, { k: 'x'.repeat(32) })).status, 404)
  assert.equal((await giveUp(other.json, { slug: B_SLUG })).status, 404)
  assert.equal((await call('POST', `/voucher-api/t/${SLUG}/purchases/${other.json.sale_id}/cancel`, { body: { k: other.json.k, extra: 1 } })).status, 400)
  assert.equal((await saleRow(other.json.sale_id)).status, 'pending', 'left as it was')
})

test('the purchase says when the gift\'s email goes: sends_at while it waits for its send time, null once it has gone (W2 review fixes)', async () => {
  const tz = home.timezone || 'Europe/London'
  const tomorrow = laterDay(localDay(new Date(), tz), 1)
  const { b, voucher } = await bought(gift({ deliver_on: tomorrow }))
  const later = await status(b)
  assert.equal(later.status, 200, later.body)
  assert.equal(new Date(later.json.sends_at).toISOString(), new Date(voucher.deliver_at).toISOString(), 'it waits for 09:00 on the day')
  // Today's send date bought before the send hour waits too; after it, it goes at once.
  await sql`UPDATE vouchers SET deliver_at = now() + interval '90 minutes' WHERE id = ${voucher.id}`
  assert.ok((await status(b)).json.sends_at, 'today before the send hour: not emailed yet')
  await sql`UPDATE vouchers SET deliver_at = now() - interval '1 minute' WHERE id = ${voucher.id}`
  assert.equal((await status(b)).json.sends_at, null, 'its time has come: emailed now')
  const now = await bought(gift())
  assert.equal((await status(now.b)).json.sends_at, null, 'sent now')
  const forMe = await bought(gift({ for_me: true, recipient: null, from_name: null, message: null }))
  assert.equal((await status(forMe.b)).json.sends_at, null, 'for themselves: emailed now')
})

test('the address limit counts the address nginx saw, never one the client wrote into X-Forwarded-For; so does the route\'s own limit (review fixes)', async () => {
  // nginx appends the address it saw to whatever the client sent ($proxy_add_x_forwarded_for).
  const spoofed = []
  for (let i = 0; i < PURCHASE_TRIES.ip + 2; i++) spoofed.push((await buy({ nonsense: true }, { ip: '6.6.6.' + i + ', 10.3.3.3' })).status)
  assert.deepEqual(spoofed, [...Array(PURCHASE_TRIES.ip).fill(400), 429, 429], 'a new left-most address each time is still 10.3.3.3')
  // The route's 10 a minute, without the in-process call's pass: the 11th from one address is refused by the route.
  const app = await getApp()
  const seen = []
  for (let i = 0; i < 11; i++) {
    const res = await app.inject({
      method: 'POST', url: `/voucher-api/t/${SLUG}/purchases`, payload: '{}',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '7.7.7.' + i + ', 10.3.4.4' },
    })
    seen.push(res.statusCode !== 429 ? res.statusCode : res.json().code === 'tries' ? 'tries' : 'route')
  }
  assert.deepEqual(seen, [400, 400, 400, 400, 400, 'tries', 'tries', 'tries', 'tries', 'tries', 'route'])
})

test('a burst of purchases from one address at once gets past the address limit only 5 times (review fixes)', async () => {
  const ip = '10.2.2.2'
  const all = await Promise.all(Array.from({ length: 10 }, () => buy({ nonsense: true }, { ip })))
  assert.deepEqual(all.map(r => r.status).sort(), [...Array(PURCHASE_TRIES.ip).fill(400), ...Array(10 - PURCHASE_TRIES.ip).fill(429)])
  // The address as a keyed hash (W3 review fixes), never a plain sha256 anyone could work back.
  const [t] = await sql`SELECT failures FROM voucher_tries WHERE tenant_id = ${ids.a} AND key = ${addressKey('buy-ip', ip)}`
  assert.equal(t.failures, PURCHASE_TRIES.ip, 'attempts refused while locked aren\'t counted')
  assert.equal((await sql`SELECT 1 FROM voucher_tries WHERE key = ${'buy-ip:' + sha256(ip)}`).length, 0)
})

test('a Stripe refusal when a purchase starts reaches the guest in the shop\'s words; the sale is given up with Stripe\'s words kept for the office (review fixes)', async () => {
  const lastWeb = () => sql`SELECT * FROM voucher_sales WHERE tenant_id = ${ids.a} AND channel = 'web' ORDER BY created_at DESC, id DESC LIMIT 1`.then(r => r[0])
  const NOT_ONLINE = 'Gift vouchers can\'t be bought online here just now: please ask the restaurant'
  // The platform's key revoked at Stripe before a new one is saved: Stripe answers 401.
  // (Written straight in: the Platform page checks a key with Stripe before saving it.)
  const [saved] = await sql`SELECT value FROM platform_secrets WHERE name = 'stripe_secret_key'`
  await sql`UPDATE platform_secrets SET value = ${seal('sk_test_revoked_key_0000')} WHERE name = 'stripe_secret_key'`
  forgetPlatformKeys()
  try {
    const r = await buy(gift())
    assert.equal(r.status, 409, r.body)
    assert.deepEqual([r.json.code, r.json.error], ['payments', NOT_ONLINE])
    const sale = await lastWeb()
    assert.equal(sale.status, 'failed')
    const v = await voucherOf(sale.id)
    assert.equal(v.status, 'cancelled')
    assert.match(v.cancel_reason, /couldn't be started: Stripe refused the platform's key/, 'the office sees why')
  } finally {
    await sql`UPDATE platform_secrets SET value = ${saved.value} WHERE name = 'stripe_secret_key'`
    forgetPlatformKeys()
  }
  // Stripe's own refusal, in its developer's words.
  const acct = fake.st.accounts[account]
  delete fake.st.accounts[account]
  try {
    const r = await buy(gift())
    assert.equal(r.status, 409, r.body)
    assert.deepEqual([r.json.code, r.json.error], ['payments', NOT_ONLINE])
    assert.match((await voucherOf((await lastWeb()).id)).cancel_reason, /does not have access to account/)
  } finally {
    fake.st.accounts[account] = acct
  }
  // Stripe can't be reached: the guest may try again.
  const url = env.STRIPE_API_URL
  env.STRIPE_API_URL = 'http://127.0.0.1:9'
  try {
    const r = await buy(gift())
    assert.equal(r.status, 502, r.body)
    assert.equal(r.json.code, 'payment_start')
    assert.doesNotMatch(r.json.error, /Stripe|Platform/)
    assert.equal((await lastWeb()).status, 'failed')
  } finally {
    env.STRIPE_API_URL = url
  }
  assert.equal((await buy(gift())).status, 201, 'Stripe back: purchases start again')
})

test('the Sales tab reaches every sale: given-up sales only when asked for, older ones page by page, never another tenant\'s (review fixes)', async () => {
  const p = await bought()
  // 120 purchases given up after it (abandoned carts), as the minute job leaves them.
  const made = await sql`
    INSERT INTO voucher_sales (tenant_id, channel, status, total_pence, created_by, created_at)
    SELECT ${ids.a}, 'web', CASE WHEN g % 2 = 0 THEN 'expired' ELSE 'failed' END, 5000, 'Website',
           (SELECT created_at FROM voucher_sales WHERE id = ${p.b.sale_id}) + make_interval(secs => g * 0.001)
      FROM generate_series(1, 120) g
    RETURNING id`
  try {
    // Every sale but those given up, newest first: the paid sale is on the first page.
    const first = await ok(owner.get('/api/vouchers/sales?channel=web'))
    assert.ok(first.rows.some(s => s.id === p.b.sale_id), 'the paid sale is on the first page')
    assert.ok(first.rows.every(s => !['failed', 'expired'].includes(s.status)), 'given-up sales left out')
    // Given up, when asked for.
    const gone = await ok(owner.get('/api/vouchers/sales?channel=web&status=given_up'))
    assert.ok(gone.rows.length && gone.rows.every(s => ['failed', 'expired'].includes(s.status)))
    assert.ok(gone.next, 'more than a page of them')
    // Every sale, page by page: the paid sale is reached past the given-up ones.
    let before = null
    let pages = 0
    let found = false
    const seen = new Set()
    do {
      const page = await ok(owner.get('/api/vouchers/sales?channel=web&status=all' + (before ? '&before=' + before : '')))
      pages++
      for (const s of page.rows) { assert.ok(!seen.has(s.id), 'no sale twice'); seen.add(s.id) }
      if (page.rows.some(s => s.id === p.b.sale_id)) found = true
      before = page.next
    } while (before && !found && pages < 20)
    assert.ok(found, 'the paid sale reached')
    assert.ok(pages >= 3, 'past two pages of given-up sales')
    // Another tenant's sale as the cursor finds nothing; a limit past 100 is refused.
    const [bSale] = await sql`SELECT id FROM voucher_sales WHERE tenant_id = ${ids.b} LIMIT 1`
    assert.ok(bSale, 'B has a sale (its fixture)')
    assert.deepEqual((await ok(owner.get('/api/vouchers/sales?status=all&before=' + bSale.id))).rows, [])
    assert.equal((await owner.get('/api/vouchers/sales?before=not-an-id')).status, 400)
    assert.equal((await owner.get('/api/vouchers/sales?limit=500')).status, 400)
    // The voucher's own record names its sale, for the drawer's way back to it.
    assert.equal((await ok(owner.get('/api/vouchers/' + p.voucher.id))).sale.id, p.b.sale_id)
  } finally {
    await sql`DELETE FROM voucher_sales WHERE id = ANY(${made.map(r => r.id)})`
  }
})

test('the buyer becomes a customer and keeps the phone on file; a buyer signed in to a guest account bought it, and holds what they bought for themselves', async () => {
  const known = await ok(owner.post('/api/customers', { name: 'Pat Known', email: 'pat.known@web.test', phone: '07700 900123' }))
  const p = await bought(gift({ buyer: { name: 'Pat Known', email: 'pat.known@web.test' } }))
  assert.equal(p.sale.customer_id, known.id, 'the customer on file')
  const [cust] = await sql`SELECT phone, marketing_opt_in FROM customers WHERE id = ${known.id}`
  assert.equal(cust.phone, '07700 900123', 'a voucher asks no phone: the one on file stays')
  assert.equal(cust.marketing_opt_in, false)
  // A guest account, signed in while buying (Authorization: Loyalty <session>).
  const session = await withTenant(ids.a, async tx => {
    const programme = await ensureProgramme(tx, ids.a)
    const { member } = await joinMember(tx, { tenantId: ids.a, programme, name: 'Mo Member', email: 'mo.member@web.test', channel: 'web' })
    return { token: await newSession(tx, member), id: member.id }
  })
  const mine = await buy(gift({ for_me: true, recipient: null, from_name: null, message: null, buyer: { name: 'Mo', email: 'someone.else@web.test' } }), { headers: { authorization: 'Loyalty ' + session.token } })
  assert.equal(mine.status, 201, mine.body)
  const s = await saleRow(mine.json.sale_id)
  assert.equal(s.account_id, session.id)
  assert.equal(unseal(s.buyer_email_secret), 'mo.member@web.test', 'the account\'s own email')
  fake.succeed(mine.json.payment.payment_intent)
  assert.equal((await confirm(mine.json)).json.status, 'paid')
  const v = await voucherOf(mine.json.sale_id)
  assert.equal(v.buyer_account_id, session.id)
  assert.equal(v.holder_account_id, session.id, 'for themselves: theirs')
  assert.equal(v.from_name, null)
  // Bought for themselves: the voucher itself goes to the buyer.
  assert.deepEqual((await emailsOf(v.id)).map(x => [x.kind, x.to_role, x.to_hint]), [['buyer', 'buyer', 'm***@web.test']])
  const st = await status(mine.json)
  assert.equal(st.json.for_me, true)
  assert.equal(st.json.emailed_to, 'm***@web.test')
  // A gift bought signed in: the account bought it, the recipient holds it.
  const theirs = await buy(gift(), { headers: { authorization: 'Loyalty ' + session.token } })
  fake.succeed(theirs.json.payment.payment_intent)
  await confirm(theirs.json)
  const tv = await voucherOf(theirs.json.sale_id)
  assert.equal(tv.buyer_account_id, session.id)
  assert.equal(tv.holder_account_id, null)
  // A sign-in that isn't one is refused.
  assert.equal((await buy(gift(), { headers: { authorization: 'Loyalty ls_' + 'x'.repeat(32) } })).status, 401)
})

test('an item voucher sells at its price on the website, with its VAT at sale', async () => {
  const r = await buy(gift({ design_id: item.id, amount_pence: undefined }))
  assert.equal(r.status, 201, r.body)
  const s = await saleRow(r.json.sale_id)
  assert.equal(s.total_pence, 2500)
  assert.ok(s.vat_pence > 0, 'single-purpose: VAT at sale (D2)')
  const v = await voucherOf(r.json.sale_id)
  assert.equal(v.kind, 'item')
  assert.equal(v.vat_kind, 'spv')
})

test('another tenant\'s slug never reaches a sale, and the office\'s list never carries a code', async () => {
  const p = await bought()
  assert.equal((await confirm(p.b, { slug: B_SLUG })).status, 404)
  assert.equal((await status(p.b, { slug: B_SLUG })).status, 404)
  assert.equal((await call('GET', `/voucher-api/t/${SLUG}/purchases/not-an-id?k=${p.b.k}`)).status, 404)
  const list = await owner.get('/api/vouchers/sales?status=all')
  const one = await owner.get('/api/vouchers/sales/' + p.b.sale_id)
  const code = unseal(p.voucher.code_secret)
  for (const res of [list, one]) {
    assert.equal(res.status, 200)
    assert.ok(!res.body.includes(code) && !res.body.includes(formatCode(code)), 'no code')
    assert.ok(!res.body.includes(p.b.k), 'no purchase key')
  }
  assert.equal(one.json.vouchers[0].id, p.voucher.id)
  assert.equal((await bOwner.get('/api/vouchers/sales/' + p.b.sale_id)).status, 404)
})

// ── The website steps' merge fixes (30 Nov 2026) ────────────────────────────

test('a purchase never paid isn\'t a voucher sold: the Vouchers list leaves it out unless asked for (Never sold), and Cancelled keeps to vouchers that were sold (web merge fixes)', async () => {
  // Continue, then Change something; and another left unpaid past 30 minutes.
  const changed = await buy(gift({ amount_pence: 2500 }))
  assert.equal(changed.status, 201, changed.body)
  const back = await call('POST', `/voucher-api/t/${SLUG}/purchases/${changed.json.sale_id}/cancel`, { body: { k: changed.json.k } })
  assert.equal(back.json?.given_up, true, back.body)
  const unpaid = await buy(gift({ amount_pence: 4000 }))
  assert.equal(unpaid.status, 201, unpaid.body)
  await expireSales({ tenantId: ids.a, at: new Date(Date.now() + 31 * 60_000) })
  const never = [await voucherOf(changed.json.sale_id), await voucherOf(unpaid.json.sale_id)]
  for (const v of never) assert.deepEqual([v.status, v.activated_at, v.balance_pence, v.sold_channel], ['cancelled', null, 0, 'web'])
  // A voucher sold and then cancelled in the office is a cancelled voucher.
  const { voucher: sold } = await bought(gift())
  await ok(owner.post(`/api/vouchers/${sold.id}/cancel`, { reason: 'Changed their mind', confirm: 'CANCEL' }))
  const ids2 = async q => (await ok(owner.get('/api/vouchers?limit=200' + q))).rows.map(r => r.id)
  const listed = await ids2('')
  assert.ok(!never.some(v => listed.includes(v.id)), 'never sold: off the list, as printed cards never sold are')
  assert.ok(listed.includes(sold.id))
  const cancelled = await ids2('&status=cancelled')
  assert.ok(cancelled.includes(sold.id))
  assert.ok(!never.some(v => cancelled.includes(v.id)), 'Cancelled lists vouchers that were sold')
  const neverList = await ids2('&status=never_sold')
  assert.ok(never.every(v => neverList.includes(v.id)), 'Never sold lists them')
  assert.ok(!neverList.includes(sold.id))
  // Its number still finds it, and the record says it was never sold.
  assert.deepEqual(await ids2('&q=' + never[0].voucher_no), [never[0].id])
  const one = await ok(owner.get('/api/vouchers/' + never[0].id))
  assert.deepEqual([one.state, one.activated_at, one.sale.status], ['cancelled', null, 'expired'])
  assert.equal((await owner.get('/api/vouchers?status=unicorn')).status, 400)
})

test('the office\'s cancel of a website voucher waiting for its payment clears its people at once, and a payment after it is refunded for that reason (web merge fixes)', async () => {
  const r = await buy(gift({ recipient: { name: 'Sam Late', email: 'sam.late@recipient.test' }, message: 'Happy birthday Sam' }))
  assert.equal(r.status, 201, r.body)
  const v = await voucherOf(r.json.sale_id)
  await ok(owner.post(`/api/vouchers/${v.id}/cancel`, { reason: 'Asked us to stop it', confirm: 'CANCEL' }))
  // No sale happened: its people go now (D21), as a given-up sale's and a till sale taken off.
  const after = await voucherOf(r.json.sale_id)
  assert.equal(after.status, 'cancelled')
  assert.equal(after.cancel_reason, 'Asked us to stop it')
  for (const k of ['buyer_name', 'buyer_email_hash', 'buyer_email_hint', 'buyer_email_secret', 'from_name', 'message',
    'recipient_name', 'recipient_email_hash', 'recipient_email_hint', 'recipient_email_secret', 'buyer_account_id', 'holder_account_id']) {
    assert.equal(after[k], null, k)
  }
  // The buyer pays anyway: refunded at once, and the sale says why.
  fake.succeed(r.json.payment.payment_intent)
  const c = await confirm(r.json)
  assert.equal(c.json.status, 'refunded', c.body)
  const sale = await saleRow(r.json.sale_id)
  assert.equal(sale.refunds[0].reason, 'Paid after its voucher was cancelled in the office: refunded at once')
  // One the minute job gave up keeps its own words.
  const late = await buy(gift())
  await expireSales({ tenantId: ids.a, at: new Date(Date.now() + 31 * 60_000) })
  fake.succeed(late.json.payment.payment_intent)
  assert.equal((await hook(piEvent(fake.st.pis[late.json.payment.payment_intent]))).status, 200)
  assert.equal((await saleRow(late.json.sale_id)).refunds[0].reason, 'Paid after the sale was given up: refunded at once')
})
