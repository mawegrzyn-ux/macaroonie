// src/areas/vouchers.js
//
// The vouchers area's route plugins (docs/claude/areas/vouchers.md). app.js
// registers every area file's routes, each as app.register(plugin, options),
// after the infrastructure (docs/PARALLEL_WORK.md 3.5). Fastify routes don't
// depend on their order, so the files need none. Later steps add the public
// /voucher-api (W1) here; the device routes (V6) go inside posApi.js's
// device scope, as loyaltyPos.js does.

import voucherRoutes from '../routes/vouchers.js'

export const routes = [
  [voucherRoutes, { prefix: '/api/vouchers' }],
]
