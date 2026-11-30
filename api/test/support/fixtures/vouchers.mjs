// Gift vouchers (migration 327): Vouchers on (the website fixture gave the
// tenant its site address), a money design on sale and an item design on
// sale for the menus fixture's dish, eaten in, and (step V2) a voucher
// issued from the office with a buyer and a recipient, then extended, and
// (step V4) a batch of three printed cards at a fixed value, and (step V5)
// emailed again through Send again: its recipient's email and the resend
// wait in voucher_emails (nothing sends them in the tests), and (step V6) a
// till of its own looking a voucher up by its code, holding £5 of it for a
// payment on a check and reserving a voucher sale on that check
// (voucher_holds, voucher_issues; the device routes are /pos-api, which the
// sweep leaves out, so their ids are only reached here), then removed (an
// extra till changed other areas' device counts), and (step W1) a website
// sale through the stand-in Stripe (webSale() below): a gift bought on the
// shop and paid, its voucher active and its emails queued. Hands on
// made.voucherDesigns, made.voucher, made.voucherBatch and made.voucherWebSale.
import { ok, getApp } from '../app.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../../../src/middleware/auth.js'
import { env } from '../../../src/config/env.js'
import { forgetPlatformKeys } from '../../../src/services/stripeConnect.js'
import { startFakeStripe, PLATFORM_KEY } from '../fake-stripe-connect.mjs'
import { ulid } from '../../../../shared/pos/ids.js'

export const order = 205

// The tenant sweep's id kinds for this area's named id parameters.
export const kinds = {
  designId: ['voucher_designs'], voucherId: ['vouchers'], saleId: ['voucher_sales'], batchId: ['voucher_batches'],
  holdId: ['voucher_holds'], issueId: ['voucher_issues'],
}

/** A call as a linked till (Device <id>.<secret>), as the till makes it. */
async function asDevice(d, method, url, body) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { authorization: `Device ${d.id}.${d.secret}`, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, 'content-type': 'application/json' },
    payload: JSON.stringify(body),
  })
  if (res.statusCode >= 400) throw new Error(method + ' ' + url + ': ' + res.statusCode + ' ' + res.body)
  return res.json()
}

const laterDay = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)

/**
 * A website sale (W1) through the stand-in Stripe the ordering tests use,
 * started for this one sale: the platform's keys (the .env's, in this
 * process only) and the tenant's Stripe account (connected through
 * /api/stripe) last as long as the sale, and are put back after it, so other
 * areas' tests find Stripe as they left it (keys from the .env, no account
 * linked). A tenant that has an account of its own already (a test's own
 * Stripe) is left alone. The purchase and its confirm are the shop's public
 * calls, not kept as writes: the sweep leaves /voucher-api out (PUBLIC) and
 * vouchers-web.test.mjs tests them across tenants. Returns { sale_id, k }.
 */
async function webSale(ctx, design) {
  const { c, mark, slug } = ctx
  const stripe = await ok(c.get('/api/stripe'), 'Stripe')
  if (stripe.connected) return null
  const fake = await startFakeStripe()
  // Its ids (acct_n, pi_n) start far from a test's own stand-in's, which also
  // start at 1: a PaymentIntent's id is one sale's for good (gateway_ref is unique).
  fake.st.n = 900_000_000 + Math.floor(Math.random() * 99_000_000)
  const was ={ url: env.STRIPE_API_URL, secret: env.STRIPE_SECRET_KEY, publishable: env.STRIPE_PUBLISHABLE_KEY }
  env.STRIPE_API_URL = fake.base
  env.STRIPE_SECRET_KEY = PLATFORM_KEY
  env.STRIPE_PUBLISHABLE_KEY = 'pk_test_fixture_1234'
  forgetPlatformKeys()
  try {
    const link = await ok(c.post('/api/stripe/connect', { return_url: 'https://office.macaroonie.com/vouchers' }), 'connect Stripe')
    fake.enable(link.url.split('/').at(-1))
    await ok(c.post('/api/stripe/refresh', {}), 'Stripe refresh')
    const bought = await ok(c.post(`/voucher-api/t/${slug}-site/purchases`, {
      design_id: design.id, amount_pence: 5000, for_me: false,
      recipient: { name: mark + ' Web Recipient', email: 'web.recipient@' + slug + '.test' },
      from_name: mark + ' Web Buyer', message: mark + ' bought online',
      buyer: { name: mark + ' Web Buyer', email: 'web.buyer@' + slug + '.test' },
      consent: { terms: true, marketing: false },
    }), 'website purchase')
    fake.succeed(bought.payment.payment_intent)
    const paid = await ok(c.post(`/voucher-api/t/${slug}-site/purchases/${bought.sale_id}/confirm`, { k: bought.k }), 'confirm the purchase')
    if (paid.status !== 'paid') throw new Error('website purchase not paid: ' + paid.status)
    return { sale_id: bought.sale_id, k: bought.k }
  } finally {
    // Unlinked again, as it was; the sale keeps the account it was paid to.
    await c.delete('/api/stripe')
    env.STRIPE_API_URL = was.url
    env.STRIPE_SECRET_KEY = was.secret
    env.STRIPE_PUBLISHABLE_KEY = was.publishable
    forgetPlatformKeys()
    await fake.close()
  }
}

export async function fill(ctx) {
  const { mark, made, ids, step, put, post, patch, get, c } = ctx
  const settings = await step('voucher settings', () => get('/api/vouchers/settings'))
  if (settings) {
    // Guest accounts left as the loyalty fixture has them (accounts: false
    // keeps loyalty_programmes.accounts_open off): loyalty.test.mjs fills a
    // tenant without loyalty and starts from accounts closed.
    await step('vouchers on', () => put('/api/vouchers/settings', {
      enabled: true, settings: { ...settings.settings, accounts: false, site: { title: mark + ' Gift vouchers', intro: mark + ' treat someone' } },
    }))
  }
  const giftCard = await step('voucher money design', () => post('/api/vouchers/designs', {
    name: mark + ' Gift card', kind: 'money', status: 'on_sale', layout: {},
    product: { amounts: [2500, 5000], open: { min: 1000, max: 20000 }, venue_ids: null, description: mark + ' for any meal' },
  }))
  const tax = made.dish ? await step('voucher order types', () => get('/api/tax-rates')) : null
  const eatIn = tax?.order_types?.find(t => t.name === 'Eat in')
  const item = made.dish && eatIn ? await step('voucher item design', () => post('/api/vouchers/designs', {
    name: mark + ' Pad Thai for two', kind: 'item', status: 'on_sale', layout: {},
    product: {
      amounts: [2500], venue_ids: [ctx.V],
      item: { label: mark + ' Pad Thai for two', item_ids: [made.dish.id], qty: 2, order_type_ids: [eatIn.id] },
    },
  })) : null
  made.voucherDesigns = { money: giftCard, item }
  if (giftCard) ids.voucherDesign = giftCard.id

  // An office issue (V2): paid by bank transfer, for a named recipient; then
  // extended and re-addressed, so the voucher's id routes have rows to try.
  const issued = giftCard ? await step('voucher office issue', () => post('/api/vouchers/issue', {
    design_id: giftCard.id, amount_pence: 2500, count: 1, paid_by: 'bank_transfer', reference: mark + ' INV-1',
    buyer: { name: mark + ' Buyer', email: 'buyer@' + ctx.slug + '.test' },
    recipient: { name: mark + ' Recipient', email: 'recipient@' + ctx.slug + '.test' },
    from_name: mark + ' Buyer', message: mark + ' happy birthday',
  })) : null
  const voucher = issued?.vouchers?.[0]
  if (voucher) {
    await step('voucher extend', () => post(`/api/vouchers/${voucher.id}/extend`, { expires_on: laterDay(voucher.expires_on, 31), reason: mark + ' goodwill' }))
    await step('voucher recipient', () => patch(`/api/vouchers/${voucher.id}/recipient`, { name: mark + ' Recipient', email: 'recipient@' + ctx.slug + '.test' }))
    // V5: emailed to the recipient at issue; Send again queues one more.
    await step('voucher resend', () => post(`/api/vouchers/${voucher.id}/resend`, {}))
    made.voucher = { id: voucher.id, sale_id: issued.sale.id }
    ids.voucher = voucher.id
    ids.voucherSale = issued.sale.id
  }

  // A batch of printed cards (V4): three inactive cards at £25, so the
  // batch's id routes have a row to try.
  const batch = giftCard ? await step('voucher batch', () => post('/api/vouchers/batches', {
    design_id: giftCard.id, name: mark + ' Christmas cards', count: 3, value_pence: 2500,
  })) : null
  if (batch) {
    made.voucherBatch = { id: batch.id, card_ids: batch.vouchers.map(v => v.id) }
    ids.voucherBatch = batch.id
  }

  // V6: a voucher whose code the office is shown (no recipient email), and a
  // till of its own: it looks the code up, holds £5 for a payment on a check
  // and reserves a £25 voucher sale on the same check. Both stay reserved
  // (nothing sends the events that would use them before T1).
  const forTill = giftCard ? await step('voucher for the till', () => post('/api/vouchers/issue', {
    design_id: giftCard.id, amount_pence: 5000, count: 1, paid_by: 'cash', reference: mark + ' TILL-1',
  })) : null
  const code = forTill?.vouchers?.[0]?.code
  const till = code ? await step('voucher till', async () => {
    const shown = await ok(c.post('/pos-api/pairings', { app: 'terminal' }), 'device code')
    const linked = await post(`/api/pos/venues/${ctx.V}/link`, { code: shown.code, name: mark + ' Voucher till', settings: { mode: 'counter' } })
    return { id: linked.device.id, secret: shown.secret }
  }) : null
  if (till) {
    const checkId = ulid()
    await step('voucher look-up', () => asDevice(till, 'POST', '/pos-api/vouchers/lookup', { code }))
    const held = await step('voucher hold', () => asDevice(till, 'POST', '/pos-api/vouchers/holds', { code, check_id: checkId, payment_id: ulid(), amount: 500 }))
    const sale = await step('voucher till sale', () => asDevice(till, 'POST', '/pos-api/vouchers/issues', {
      form: 'digital', design_id: giftCard.id, amount: 2500, check_id: checkId,
      recipient: { name: mark + ' Till Recipient', email: 'till.recipient@' + ctx.slug + '.test' }, message: mark + ' enjoy',
    }))
    if (held?.hold) ids.voucherHold = held.hold.id
    if (sale?.issue_id) ids.voucherIssue = sale.issue_id
    // Removed again (Store tech's Remove: revoked, its rows kept), so the
    // venue's tills are the ones other areas' tests count on.
    await step('voucher till removed', () => ok(c.delete('/api/pos/devices/' + till.id), 'remove the voucher till'))
  }

  // W1: a £50 gift bought on the website and paid (a voucher_sales row on
  // channel web, its voucher active, the buyer a customer), so the sale's id
  // routes (saleId, the office's refund) have a website sale to try.
  const web = giftCard ? await step('voucher website sale', () => webSale(ctx, giftCard)) : null
  if (web) {
    made.voucherWebSale = web
    ids.voucherWebSale = web.sale_id
  }
}
