// src/routes/depositLink.js
//
// The guest's pay-your-deposit page (bookings wave 4, migration 391,
// services/depositRequestSvc.js). No sign-in: the link's token is the key,
// and only its sha256 is kept. Registered at /manage/pay (api/src/areas/
// bookings.js), beside the manage page, on the group's site.
//
//   GET  /manage/pay/:token          the page: the booking, what is asked,
//                                    the policy words, Stripe's form
//   POST /manage/pay/:token/start    { agreed } -> what Stripe.js needs (a
//                                    PaymentIntent, or a SetupIntent for a
//                                    card hold once the guest agreed)
//   POST /manage/pay/:token/confirm  { intent } -> read back from Stripe and
//                                    settled: { status: paid | card_held |
//                                    pending | failed | refunded, message }

import { z } from 'zod'
import { env } from '../config/env.js'
import { withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { payPage, startRequest, confirmRequest } from '../services/depositRequestSvc.js'
import { refundRule } from '../services/depositSvc.js'
import { guestPageLook } from '../services/guestBookingSvc.js'
import { loadBusinessNames } from '../services/businessNamesSvc.js'
import { money } from '../../../shared/deposits.js'

const StartBody = z.object({ agreed: z.boolean().optional() })
const ConfirmBody = z.object({ intent: z.string().regex(/^(pi|seti)_[A-Za-z0-9_]{1,250}$/) })

function when(instant, tz, opts) {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Europe/London', ...opts }).format(new Date(instant))
  } catch {
    return new Date(instant).toISOString()
  }
}

export default async function depositLinkRoutes(app) {
  app.get('/:token', async (req, reply) => {
    const found = await payPage(req.params.token)
    reply.header('Cache-Control', 'no-store')
    reply.header('Referrer-Policy', 'no-referrer')
    if (!found) {
      return reply.code(404).view('site/not-found.eta', { message: 'This payment link isn\'t valid.', rootDomain: env.PUBLIC_ROOT_DOMAIN })
    }
    const { r, booking, venue, tenantId, closed } = found
    // The group's name, logo, colours and fonts, as on the manage page beside it.
    const { names, look } = await withTenant(tenantId, async tx => ({
      names: await loadBusinessNames(tx, tenantId, { venueId: venue.id }),
      look: await guestPageLook(tx, tenantId, venue.id),
    }))
    const tz = venue.timezone
    const refund = r.kind === 'deposit' ? refundRule({ refund_hours_before: r.refund_hours_before }, booking.starts_at) : null
    return reply.view('bookings/pay.eta', {
      token: req.params.token,
      look,
      siteName: names?.website.name || '',
      venueName: venue.name,
      kind: r.kind,
      amount: money(r.amount_pence, r.currency),
      date: when(booking.starts_at, tz, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      time: when(booking.starts_at, tz, { hour: '2-digit', minute: '2-digit', hour12: false }),
      covers: booking.covers,
      guestName: booking.guest_name,
      payBy: r.pay_by && !closed ? when(r.pay_by, tz, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }) : null,
      policy: r.policy,
      refundWords: r.kind !== 'deposit' ? null
        : r.refund_hours_before == null ? 'The deposit isn\'t refunded if you cancel.'
        : 'Refunded if you cancel before ' + when(refund.until, tz, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }) + '.',
      closed,
      manageLink: '/manage/' + booking.manage_token,
      rootDomain: env.PUBLIC_ROOT_DOMAIN,
    })
  })

  app.post('/:token/start', async (req) => {
    const body = StartBody.parse(req.body || {})
    return startRequest(req.params.token, { agreed: !!body.agreed })
  })

  app.post('/:token/confirm', async (req, reply) => {
    const body = ConfirmBody.parse(req.body || {})
    const res = await confirmRequest(req.params.token, { intent: body.intent })
    if (res.status === 'pending') return reply.code(202).send(res)
    if (res.status === 'failed') throw httpError(402, res.message)
    if (res.status === 'refunded') return reply.code(409).send({ error: res.message, refunded: true })
    return res
  })
}
