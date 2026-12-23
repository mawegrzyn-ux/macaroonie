// src/routes/depositRequests.js
//
// Deposit requests, staff side (/api/deposit-requests; bookings wave 4,
// migration 391, services/depositRequestSvc.js): ask for a deposit (or a
// card hold, by the venue's rule) after a booking is made, with a pay link
// emailed to the guest; send it again, cancel it, and charge a held card
// the no-show or late cancel fee.
//
//   GET  /?booking_id=             the booking's latest request, the rule's
//                                  quote, whether Stripe takes payments    bookings view
//   POST /                          { booking_id, amount_pence?, pay_by?,
//                                    send_email? }  -> { request, link, emailing }  bookings manage
//   POST /:requestId/resend         a new link (the old one stops), emailed  bookings manage
//   POST /:requestId/cancel         the link stops; a held card is let go    bookings manage
//   POST /:requestId/charge         { amount_pence? } the held card is charged
//                                   (booking No-show, or a late cancel)      owner / admin + bookings manage

import { z } from 'zod'
import { requireAuth, requireRole, requirePermission } from '../middleware/auth.js'
import {
  bookingRequests, createRequest, resendRequest, cancelRequest, chargeHeldCard,
} from '../services/depositRequestSvc.js'

const PERM = {
  view:   requirePermission('bookings', 'view'),
  manage: requirePermission('bookings', 'manage'),
  // Charging a card moves money: owner or admin too, as refunds.
  charge: [requireRole('admin', 'owner'), requirePermission('bookings', 'manage')],
}

const Uuid = z.string().uuid()
const CreateBody = z.object({
  booking_id:   Uuid,
  amount_pence: z.number().int().positive().max(10_000_000).optional(),
  pay_by:       z.string().datetime({ offset: true }).nullable().optional(),
  send_email:   z.boolean().optional(),
})
const ResendBody = z.object({ send_email: z.boolean().optional() })
const ChargeBody = z.object({ amount_pence: z.number().int().positive().max(10_000_000).optional() })
const Params = z.object({ requestId: Uuid })

export default async function depositRequestsRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/', { preHandler: PERM.view }, async (req) => {
    const { booking_id } = z.object({ booking_id: Uuid }).parse(req.query)
    return bookingRequests(req.tenantId, booking_id)
  })

  app.post('/', { preHandler: PERM.manage }, async (req, reply) => {
    const body = CreateBody.parse(req.body || {})
    const made = await createRequest(req.tenantId, {
      bookingId: body.booking_id, amountPence: body.amount_pence, payBy: body.pay_by ?? null, sendEmail: body.send_email ?? true,
    }, req.log)
    return reply.code(201).send(made)
  })

  app.post('/:requestId/resend', { preHandler: PERM.manage }, async (req) => {
    const { requestId } = Params.parse(req.params)
    const body = ResendBody.parse(req.body || {})
    return resendRequest(req.tenantId, requestId, { sendEmail: body.send_email ?? true }, req.log)
  })

  app.post('/:requestId/cancel', { preHandler: PERM.manage }, async (req) => {
    const { requestId } = Params.parse(req.params)
    return { request: await cancelRequest(req.tenantId, requestId) }
  })

  // 200 charged; 202 the bank is still processing it (Charge again reads it back).
  app.post('/:requestId/charge', { preHandler: PERM.charge }, async (req, reply) => {
    const { requestId } = Params.parse(req.params)
    const body = ChargeBody.parse(req.body || {})
    const out = await chargeHeldCard(req.tenantId, requestId, { amountPence: body.amount_pence })
    return reply.code(out.pending ? 202 : 200).send(out)
  })
}
