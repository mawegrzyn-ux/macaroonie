// src/routes/voucherApi.js
//
// Gift vouchers' public routes, /voucher-api (docs/VOUCHERS.md 10), mounted
// by src/areas/vouchers.js. No sign-in: each route is reached by a key of its
// own. Step V5 starts it with the hosted QR picture the emails show; W1 adds
// the shop's routes, found by the site's slug in system mode, then
// withTenant (services/voucherSales.js). In the tenant sweep's PUBLIC list:
// these routes have their own cross-tenant tests (vouchers-web.test.mjs).
//
//   GET  /qr/:token.png   the voucher's code as a QR picture (mail apps block
//                         data pictures). The token is the voucher page's
//                         (voucherPage.js voucherQrPng(): by its hash, only
//                         while the voucher can be spent); anything else 404.
//                         Never cached: a new code makes a new token.
//   GET  /t/:slug         the shop (W1): the designs on sale on the website, the
//                         words, the send dates, the brand, and the Stripe
//                         account and publishable key to pay with; 404 while
//                         Vouchers are off
//   POST /t/:slug/purchases               a purchase (10 a minute, plus 5
//                         attempts an hour per address and 3 purchases a day per
//                         buyer email in Postgres, D27): 201 { sale_id, k,
//                         payment { payment_intent, client_secret, ... } };
//                         Authorization: Loyalty <session> buys as a guest account
//   POST /t/:slug/purchases/:saleId/confirm   { k }: Stripe is asked how the
//                         payment went and the sale settled once
//   POST /t/:slug/purchases/:saleId/cancel    { k }: the shop's Change something
//                         (W2 review fixes): the purchase given up before it is
//                         paid, its payment cancelled at Stripe; not counted
//                         against the buyer's 3 a day unless a card was tried on
//                         it; one paid meanwhile is settled instead (given_up false)
//   GET  /t/:slug/purchases/:saleId?k=   the purchase as its buyer sees it (hints only)
//
// The balance look-up and the guest's account (step W3; services/voucherLookup.js,
// the rule shared/vouchers.js lookupShows(), D15). The code always in the body:
//   POST /t/:slug/balance { code, email }   (20 a minute, plus failed tries per address,
//                         code and site in Postgres) the holder's email: status, balance or
//                         uses, expiry, where valid, history; a gift's buyer: the value and
//                         send day before it goes, then status and expiry; else 404, one answer
//   GET  /t/:slug/me/vouchers               Authorization: Loyalty <session>: the vouchers
//                         sent to the account's email attached, then { held, gifts, attached, account }
//   POST /t/:slug/me/vouchers { code, email }   Add a voucher: the holder's email only, the
//                         holder moved to this account (tries as the look-up)
//   GET  /t/:slug/me/vouchers/:voucherId/code   the code and QR of a voucher the account
//                         holds, while it can be spent
//
// The shop's own script (step W2; docs/VOUCHERS.md 9), loaded by the shop
// block (views/site/blocks/voucher_shop.eta) and the stand-alone /vouchers
// page (views/site/voucher_app.eta) with no bundler:
//   GET  /app.js          assets/voucherApp.js: mountVoucherShop()
//   GET  /<file>.js       the shared files it imports, from shared/: the card's one
//                         renderer (voucherLayout.js) and its whole import tree
//                         (SHOP_FILES; api/test/browser-modules.test.mjs follows every
//                         import, so a file a shared module starts importing fails there)
// Each is read once at API start: restart the API after changing one.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { voucherQrPng } from '../services/voucherPage.js'
import { tenantOfSlug, shopView, startPurchase, confirmPurchase, purchaseOf, givePurchaseUp } from '../services/voucherSales.js'
import { lookupBalance, accountOf, accountVouchers, addToAccount, accountVoucherCode } from '../services/voucherLookup.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const read = rel => fs.readFileSync(path.join(HERE, rel), 'utf8')
/** The shared files the shop's script loads, by the name it imports them as. */
export const SHOP_FILES = ['voucherLayout.js', 'vouchers.js', 'printGrid.js', 'fonts.js', 'colour.js', 'qr.js', 'localInfo.js', 'links.js', 'businessNames.js', 'siteConfig.js']
const SCRIPTS = new Map([
  ['app.js', read('../assets/voucherApp.js')],
  ...SHOP_FILES.map(f => [f, read('../../../shared/' + f)]),
])

const KeyBody = z.object({ k: z.string().max(64) }).strict()
const KeyQuery = z.object({ k: z.string().max(64) }).strict()
/** A guest account's sign-in sent with a purchase, or null. */
const sessionOf = req => /^Loyalty (\S+)$/.exec(String(req.headers.authorization || ''))?.[1] || null

export default async function voucherApiRoutes(app) {
  // The shop's script and its shared files (W2). Public, cached for 5 minutes like /loyalty-api/app.js.
  for (const [name, src] of SCRIPTS) {
    app.get('/' + name, async (req, reply) => {
      reply.header('Cache-Control', 'public, max-age=300')
      return reply.type('application/javascript; charset=utf-8').send(src)
    })
  }

  app.get('/qr/:token.png', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const png = await voucherQrPng(String(req.params.token || ''))
    if (!png) return reply.code(404).send({ error: 'Not found' })
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('X-Robots-Tag', 'noindex, nofollow')
      // Shown in the voucher emails, from wherever the mail app runs (see
      // the uploads in app.js): not Helmet's same-origin.
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .type('image/png')
      .send(Buffer.from(png))
  })

  // ── The shop (gift vouchers step W1) ────────────────────────────────────

  app.get('/t/:slug', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const tenantId = await tenantOfSlug(req.params.slug)
    const shop = await shopView(tenantId)
    reply.header('Cache-Control', 'no-store')
    return shop
  })

  app.post('/t/:slug/purchases', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const tenantId = await tenantOfSlug(req.params.slug)
    const out = await startPurchase({ tenantId, body: req.body, ip: req.ip, session: sessionOf(req) })
    reply.header('Cache-Control', 'no-store')
    return reply.code(201).send(out)
  })

  app.post('/t/:slug/purchases/:saleId/confirm', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const tenantId = await tenantOfSlug(req.params.slug)
    const { k } = KeyBody.parse(req.body || {})
    const out = await confirmPurchase({ tenantId, saleId: req.params.saleId, k })
    reply.header('Cache-Control', 'no-store')
    return out
  })

  app.post('/t/:slug/purchases/:saleId/cancel', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const tenantId = await tenantOfSlug(req.params.slug)
    const { k } = KeyBody.parse(req.body || {})
    const out = await givePurchaseUp({ tenantId, saleId: req.params.saleId, k })
    reply.header('Cache-Control', 'no-store')
    return out
  })

  app.get('/t/:slug/purchases/:saleId', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const tenantId = await tenantOfSlug(req.params.slug)
    const { k } = KeyQuery.parse(req.query || {})
    const out = await purchaseOf({ tenantId, saleId: req.params.saleId, k })
    reply.header('Cache-Control', 'no-store').header('X-Robots-Tag', 'noindex, nofollow')
    return out
  })

  // ── The balance look-up and the guest's account (gift vouchers step W3) ─

  app.post('/t/:slug/balance', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const tenantId = await tenantOfSlug(req.params.slug)
    const out = await lookupBalance({ tenantId, body: req.body, ip: req.ip })
    reply.header('Cache-Control', 'no-store').header('X-Robots-Tag', 'noindex, nofollow')
    return out
  })

  app.get('/t/:slug/me/vouchers', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const tenantId = await tenantOfSlug(req.params.slug)
    const { member, loyalty } = await accountOf(tenantId, sessionOf(req))
    const out = await accountVouchers({ tenantId, member, loyalty })
    reply.header('Cache-Control', 'no-store')
    return out
  })

  app.post('/t/:slug/me/vouchers', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const tenantId = await tenantOfSlug(req.params.slug)
    const { member, loyalty } = await accountOf(tenantId, sessionOf(req))
    const out = await addToAccount({ tenantId, member, loyalty, body: req.body, ip: req.ip })
    reply.header('Cache-Control', 'no-store')
    return out
  })

  app.get('/t/:slug/me/vouchers/:voucherId/code', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const tenantId = await tenantOfSlug(req.params.slug)
    const { member } = await accountOf(tenantId, sessionOf(req))
    const out = await accountVoucherCode({ tenantId, member, id: req.params.voucherId })
    reply.header('Cache-Control', 'no-store').header('X-Robots-Tag', 'noindex, nofollow')
    return out
  })
}
