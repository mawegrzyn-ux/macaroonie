// src/venueAccess/vouchers.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // Not ready for a limited person: refused.
  ...later(
    'GET /api/vouchers',
    'GET /api/vouchers/:voucherId',
    'POST /api/vouchers/:voucherId/adjust',
    'POST /api/vouchers/:voucherId/cancel',
    'GET /api/vouchers/:voucherId/emails',
    'POST /api/vouchers/:voucherId/extend',
    'POST /api/vouchers/:voucherId/forget',
    'POST /api/vouchers/:voucherId/freeze',
    'GET /api/vouchers/:voucherId/history',
    'GET /api/vouchers/:voucherId/print',
    'PATCH /api/vouchers/:voucherId/recipient',
    'POST /api/vouchers/:voucherId/reissue',
    'POST /api/vouchers/:voucherId/resend',
    'POST /api/vouchers/:voucherId/unfreeze',
    'GET /api/vouchers/batches',
    'POST /api/vouchers/batches',
    'GET /api/vouchers/batches/:batchId',
    'POST /api/vouchers/batches/:batchId/cancel',
    'GET /api/vouchers/batches/:batchId/print',
    'GET /api/vouchers/brand',
    'GET /api/vouchers/catalog',
    'GET /api/vouchers/designs',
    'POST /api/vouchers/designs',
    'DELETE /api/vouchers/designs/:designId',
    'GET /api/vouchers/designs/:designId',
    'PUT /api/vouchers/designs/:designId',
    'POST /api/vouchers/designs/:designId/copy',
    'PUT /api/vouchers/designs/order',
    'POST /api/vouchers/issue',
    'GET /api/vouchers/other-payments',
    'GET /api/vouchers/sales',
    'GET /api/vouchers/sales/:saleId',
    'POST /api/vouchers/sales/:saleId/refund',
    'GET /api/vouchers/settings',
    'PUT /api/vouchers/settings',
    'GET /api/vouchers/shop',
    'GET /api/vouchers/summary',
    'GET /api/vouchers/today',
  ),
}
