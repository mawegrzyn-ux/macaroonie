// src/routes/voucherPos.js
//
// Gift vouchers on tills and kiosks (gift vouchers step V6, migration 330;
// docs/VOUCHERS.md 6.1 to 6.4, 6.6, 10 and 13): registered inside posApi.js's
// device scope, so every route has req.posDevice (a paired till or kiosk).
// The code is always in the body, never in an address (it is a bearer
// credential); each route takes 60 a minute, and wrong or unknown codes are
// counted per device in Postgres (voucher_tries: a kiosk 10 in 10 minutes, a
// till 30), answered alike, and lock the device out for 10 minutes. Nothing
// here is in the hub's HUB_PATHS: vouchers need the internet (D3).
//
//   POST /pos-api/vouchers/lookup        { code, order_type_id?, total? } (till, kiosk): what the
//                                        device may show (voucherSvc deviceView(): a kiosk the
//                                        spendable facts only, a till also the balance, expiry,
//                                        where valid, the recipient's first name, a card's sale)
//   POST /pos-api/vouchers/holds         { code, check_id, payment_id, amount } a money voucher, or
//                                        { code, check_id, line_ids, amount, check: { order_type_id,
//                                        lines, discounts } } an item voucher (till only): a spend
//                                        reserved for the event that will name it (voucher_hold_id)
//   POST /pos-api/vouchers/holds/:holdId/release   put it back (the device that took it)
//   POST /pos-api/vouchers/holds/:holdId/keep      a kiosk's paid order: kept to 24 hours
//   POST /pos-api/vouchers/issues        { form: digital, design_id, amount, check_id, staff_id, recipient?,
//                                        buyer?, from_name?, message?, deliver_on?, copy_to_buyer? } or
//                                        { form: card, code, amount?, check_id, staff_id, email? } (till only):
//                                        a voucher sale reserved on the check -> { issue_id, voucher_no,
//                                        hint, kind, form, amount, vat_rate, design_id, name, for }
//   POST /pos-api/vouchers/issues/:issueId/release  take the sale off before it is on the check
//
// Before step T1 no device sends the events that use these (payment.added
// with tender gift_voucher, discount.applied with voucher_hold_id,
// voucher.added); T1 checks them in the sequencer, T2 builds the till's
// screens and K1 the kiosk's.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import {
  lookupVoucher, reserveHold, releaseHold, keepHold, holdView, reserveIssue, releaseIssue,
  deviceVenue, deviceTries, triesLocked, countFailure, WRONG_CODE, TRIES_WORDS,
} from '../services/voucherSvc.js'
import { MAX_PENCE, MESSAGE_MAX } from '../../../shared/vouchers.js'

const UUID = z.string().uuid()
const CHECK_ID = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'A check id')
const REF = z.string().trim().min(1).max(64)
const CODE = z.string().trim().min(1).max(200)
const AMOUNT = z.number().int().positive().max(MAX_PENCE)
// A new options object for each route (Fastify keeps each route's config).
const LIMIT = () => ({ config: { rateLimit: { max: 60, timeWindow: '1 minute' } } })
const channelOf = d => (d.kind === 'kiosk' ? 'kiosk' : 'till')

function tillOrKiosk(d) {
  if (!['terminal', 'kiosk'].includes(d.kind)) throw httpError(403, 'Only tills and kiosks take gift vouchers')
}
function tillOnly(d, what) {
  if (d.kind !== 'terminal') throw httpError(403, what)
}

/** The staff member named on a till's call ({ id, name }), checked as this venue's (rule 4), or null. */
async function staffOf(tx, d, staffId) {
  if (!staffId || d.kind !== 'terminal') return null
  const [s] = await tx`SELECT id, name FROM cash_staff WHERE id = ${staffId} AND tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id}`
  if (!s) throw httpError(422, 'Unknown staff member', { code: 'staff' })
  return s
}

/**
 * fn(tx) behind the device's tries: refused while the device is locked out
 * (429); fn's { unknown: true } (no voucher of the tenant has the code, or it
 * isn't a code) counted as a failure in a transaction of its own (the
 * request's ends with the 404) and answered with the one wrong-code reply.
 */
async function withTries(d, fn) {
  const tries = deviceTries(d)
  const locked = await withTenant(d.tenant_id, tx => triesLocked(tx, d.tenant_id, tries.key))
  if (locked) throw httpError(429, TRIES_WORDS, { code: 'tries', locked_until: locked })
  const out = await withTenant(d.tenant_id, fn)
  if (out?.unknown) {
    await withTenant(d.tenant_id, tx => countFailure(tx, d.tenant_id, tries.key, tries))
    throw httpError(404, WRONG_CODE, { code: 'unknown' })
  }
  return out
}

const Line = z.object({
  id: REF,
  item_id: UUID.nullable().optional(),
  section_id: UUID.nullable().optional(),
  qty: z.number().positive().max(1000).optional(),
  unit_price: z.number().int().min(0).max(MAX_PENCE).optional(),
  status: z.string().max(20).nullable().optional(),
  voided: z.boolean().optional(),
  price_override: z.any().optional(),
}).passthrough()
const Discount = z.object({
  scope: z.string().max(20).optional(),
  line_ids: z.array(REF).max(200).optional(),
  comp: z.boolean().optional(),
}).passthrough()

const HoldBody = z.object({
  code: CODE,
  check_id: CHECK_ID,
  payment_id: REF.optional(),
  line_ids: z.array(REF).min(1).max(20).optional(),
  amount: AMOUNT,
  check: z.object({
    order_type_id: UUID.nullable().optional(),
    lines: z.array(Line).max(500).default([]),
    discounts: z.array(Discount).max(100).default([]),
  }).optional(),
  staff_id: UUID.nullable().optional(),
}).refine(b => !!b.payment_id !== !!b.line_ids, 'Name the payment (a money voucher) or the dishes (an item voucher)')

const Person = z.object({
  name: z.string().trim().max(120).nullable().optional(),
  email: z.string().trim().max(200).nullable().optional(),
})
const IssueBody = z.discriminatedUnion('form', [
  z.object({
    form: z.literal('digital'),
    design_id: UUID,
    amount: AMOUNT.optional(),
    check_id: CHECK_ID,
    staff_id: UUID.nullable().optional(),
    recipient: Person.nullable().optional(),
    buyer: Person.nullable().optional(),
    from_name: z.string().trim().max(120).nullable().optional(),
    message: z.string().trim().max(MESSAGE_MAX).nullable().optional(),
    deliver_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    copy_to_buyer: z.boolean().default(false),
  }),
  z.object({
    form: z.literal('card'),
    code: CODE,
    design_id: UUID.optional(),
    amount: AMOUNT.optional(),
    check_id: CHECK_ID,
    staff_id: UUID.nullable().optional(),
    email: z.string().trim().max(200).nullable().optional(),
  }),
])

export function voucherDeviceRoutes(scoped) {
  scoped.post('/vouchers/lookup', LIMIT(), async req => {
    const d = req.posDevice
    tillOrKiosk(d)
    const body = z.object({
      code: CODE,
      order_type_id: UUID.nullable().optional(),
      total: z.number().int().min(0).max(MAX_PENCE).nullable().optional(),
    }).parse(req.body || {})
    const out = await withTries(d, async tx => {
      const venue = await deviceVenue(tx, d.tenant_id, d.venue_id)
      const voucher = await lookupVoucher(tx, d.tenant_id, {
        code: body.code, kind: d.kind, venue, order_type_id: body.order_type_id || null, total: body.total ?? null,
      })
      return voucher ? { voucher } : { unknown: true }
    })
    return out
  })

  scoped.post('/vouchers/holds', LIMIT(), async (req, reply) => {
    const d = req.posDevice
    tillOrKiosk(d)
    const body = HoldBody.parse(req.body || {})
    if (body.line_ids && d.kind === 'kiosk') throw httpError(403, 'Item vouchers are used at the till', { code: 'kiosk' })
    const out = await withTries(d, async tx => {
      const venue = await deviceVenue(tx, d.tenant_id, d.venue_id)
      const staff = await staffOf(tx, d, body.staff_id)
      const r = await reserveHold(tx, d.tenant_id, {
        code: body.code, channel: channelOf(d), venue, check_id: body.check_id, payment_id: body.payment_id || null,
        line_ids: body.line_ids || null, amount: body.amount, order_type_id: body.check?.order_type_id || null,
        check: body.check || null, device_id: d.id, staff_id: staff?.id || null,
      })
      if (r.unknown) return r
      return { hold: holdView(r.hold, r.voucher), again: !!r.again }
    })
    return reply.code(out.again ? 200 : 201).send({ hold: out.hold })
  })

  scoped.post('/vouchers/holds/:holdId/release', LIMIT(), async req => {
    const d = req.posDevice
    tillOrKiosk(d)
    const hold = await withTenant(d.tenant_id, async tx => {
      const h = await releaseHold(tx, d.tenant_id, req.params.holdId, { device_id: d.id, reason: 'Put back at the ' + channelOf(d) })
      return holdView(h)
    })
    return { hold }
  })

  scoped.post('/vouchers/holds/:holdId/keep', LIMIT(), async req => {
    const d = req.posDevice
    tillOrKiosk(d)
    const hold = await withTenant(d.tenant_id, async tx => holdView(await keepHold(tx, d.tenant_id, req.params.holdId, { device_id: d.id })))
    return { hold }
  })

  scoped.post('/vouchers/issues', LIMIT(), async (req, reply) => {
    const d = req.posDevice
    tillOnly(d, 'Gift vouchers are sold at the till')
    const body = IssueBody.parse(req.body || {})
    const run = async tx => {
      const venue = await deviceVenue(tx, d.tenant_id, d.venue_id)
      const staff = await staffOf(tx, d, body.staff_id)
      // Who sold it, as the office reads it: the staff member, else the till.
      const r = await reserveIssue(tx, d.tenant_id, body, { venue, device_id: d.id, staff_id: staff?.id || null, by: staff?.name || d.name || null })
      return r.unknown ? r : { issue: r }
    }
    // A printed card is named by its code, so its look-up counts in the device's tries.
    const out = body.form === 'card' ? await withTries(d, run) : await withTenant(d.tenant_id, run)
    return reply.code(201).send(out.issue)
  })

  scoped.post('/vouchers/issues/:issueId/release', LIMIT(), async req => {
    const d = req.posDevice
    tillOnly(d, 'Gift vouchers are sold at the till')
    return withTenant(d.tenant_id, tx => releaseIssue(tx, d.tenant_id, req.params.issueId, { device_id: d.id, by: d.name || null }))
  })
}
