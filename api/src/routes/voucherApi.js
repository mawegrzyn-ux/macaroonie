// src/routes/voucherApi.js
//
// Gift vouchers' public routes, /voucher-api (docs/VOUCHERS.md 10), mounted
// by src/areas/vouchers.js. No sign-in: each route is reached by a key of its
// own. Step V5 starts it with the hosted QR picture the emails show; W1 adds
// the shop's routes (found by the site's slug in system mode, then
// withTenant) and the files the website blocks load.
//
//   GET /qr/:token.png   the voucher's code as a QR picture (mail apps block
//                        data pictures). The token is the voucher page's
//                        (voucherPage.js voucherQrPng(): by its hash, only
//                        while the voucher can be spent); anything else 404.
//                        Never cached: a new code makes a new token.

import { voucherQrPng } from '../services/voucherPage.js'

export default async function voucherApiRoutes(app) {
  app.get('/qr/:token.png', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const png = await voucherQrPng(String(req.params.token || ''))
    if (!png) return reply.code(404).send({ error: 'Not found' })
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('X-Robots-Tag', 'noindex, nofollow')
      .type('image/png')
      .send(Buffer.from(png))
  })
}
