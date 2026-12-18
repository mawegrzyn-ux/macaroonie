// src/services/paymentGateways/giftVoucher.js
//
// The gift voucher part of an online order (docs/VOUCHERS.md 6.7, step O1,
// migration 358). Not a payment method a venue offers: it is kept out of
// GATEWAYS (index.js), so Ordering setup never lists it and checkout never
// shows it. The checkout's Gift voucher box sits apart from the payment
// methods; createOrder() writes an order_payments row with this key for each
// voucher (services/orderVouchers.js), and getGateway() finds it so that
// refundOrder() can give the money back.
//
//   start()   the vouchers cover the whole order: nothing to pay now, the
//             order is placed (startPayment()'s 'none' branch uses them)
//   refund()  gives the amount back to the voucher (history credit, source
//             refund) in a transaction of its own, before refundOrder()
//             records the refund. Its source id names the payment, what was
//             refunded of it so far and the amount, so a refund tried again
//             after a failed record credits once (the unique index on
//             voucher_history). A voucher that expired or was cancelled since
//             gets the credit and the same amount expired or cancelled again:
//             nothing becomes spendable that shouldn't be, and the office's
//             Extend puts what lapsed back (V2).

import { withTenant } from '../../config/db.js'
import { httpError } from '../../middleware/error.js'
import { addHistory } from '../voucherSvc.js'

export const GIFT_VOUCHER = 'gift_voucher'

export default {
  key: GIFT_VOUCHER,
  label: 'Gift voucher',
  adminLabel: 'Gift voucher',
  online: false,
  description: 'The part of an online order a gift voucher paid.',

  isAvailable() { return true },

  async start() {
    return { status: 'none' }
  },

  async refund({ payment, amount_pence }) {
    const voucherId = payment?.raw?.voucher_id
    const amount = Math.round(Number(amount_pence) || 0)
    if (!voucherId || !(amount > 0)) throw httpError(422, 'This gift voucher payment can\'t be refunded')
    const sourceId = payment.id + ':' + (Number(payment.refunded_pence) || 0) + ':' + amount
    return withTenant(payment.tenant_id, async tx => {
      const [v] = await tx`SELECT * FROM vouchers WHERE id = ${voucherId} AND tenant_id = ${payment.tenant_id} FOR UPDATE`
      if (!v) throw httpError(409, 'The gift voucher this order used is gone: refund the guest another way', { code: 'voucher' })
      const was = v.status
      const row = { source_kind: 'refund', source_id: sourceId, venue_id: payment.raw?.venue_id || null, channel: 'online' }
      const { history } = await addHistory(tx, v, { ...row, kind: 'credit', amount_pence: amount, note: 'Online order refunded' })
      if (history && (was === 'expired' || was === 'cancelled')) {
        const [now] = await tx`SELECT * FROM vouchers WHERE id = ${v.id} AND tenant_id = ${payment.tenant_id}`
        await addHistory(tx, now, {
          ...row, kind: was === 'expired' ? 'expire' : 'cancel', amount_pence: -amount,
          note: 'Refunded to a voucher that had ' + (was === 'expired' ? 'expired' : 'been cancelled'), status: was,
        })
      }
      return { ref: history?.id || null }
    })
  },
}
