// src/areas/vouchers.js
//
// The vouchers area's route plugins (docs/claude/areas/vouchers.md). app.js
// registers every area file's routes, each as app.register(plugin, options),
// after the infrastructure (docs/PARALLEL_WORK.md 3.5). Fastify routes don't
// depend on their order, so the files need none. The public /voucher-api
// (V5: the emails' QR picture; W1 adds the shop's routes) is here; the guest's
// voucher page is in siteRenderer.js (the staging password covers it); the
// device routes (V6) go inside posApi.js's device scope, as loyaltyPos.js does.

import voucherRoutes from '../routes/vouchers.js'
import voucherApiRoutes from '../routes/voucherApi.js'

export const routes = [
  [voucherRoutes, { prefix: '/api/vouchers' }],
  [voucherApiRoutes, { prefix: '/voucher-api' }],
]
