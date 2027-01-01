// src/routes/phoneOrders.js
//
// Phone orders (docs/TEXT_MESSAGES.md 5; services/phoneOrderSvc.js).
//
// A linked till's (phoneDeviceRoutes(), inside /pos-api, which knows the device):
//   GET  /phone-orders            today's: waiting, paid, run out
//   GET  /phone-orders/menu       the online menu, its days and what else staff need; or { problem }
//   GET  /phone-orders/slots      ?date= &how= &items=id,id
//   POST /phone-orders/quote      what the basket costs
//   POST /phone-orders/addresses  { postcode }: on the group's own Ideal Postcodes key
//   POST /phone-orders            PhoneOrderBody: placed, and the link texted
//   POST /phone-orders/:id/send   { staff_id }: the link again
//   POST /phone-orders/:id/cancel { staff_id }: while it isn't paid
//
// The guest's page, /manage/order (phonePayRoutes()); the token of the text is the key:
//   GET  /:token                  the order and the card form. Looking changes nothing
//   POST /:token/start            what the card form needs; 409 sold_out or closed
//   POST /:token/confirm          { payment_id }: the payment provider is asked how it went

import { z } from 'zod'
import { env } from '../config/env.js'
import { httpError } from '../middleware/error.js'
import {
  phoneMenu, phoneSlots, phoneQuote, phoneAddresses, placePhoneOrder, resendLink, cancelPhoneOrder, phoneOrders, payPage, startPaying, confirmPaying,
  changePage, changeMenu, changeSlots, changeByGuest,
} from '../services/phoneOrderSvc.js'
import { LineBody, QuoteBody } from './orderApi.js'
import { countParts } from '../../../shared/combos.js'

const Uuid = z.string().uuid()
const Text = max => z.string().trim().max(max).nullable().default(null).transform(v => v || null)
const Who = z.object({ staff_id: Uuid, approved_by: Uuid.nullable().optional() })
const PhoneOrderBody = Who.extend({
  key:        z.string().min(10).max(64),
  lines:      z.array(LineBody).min(1).max(100),
  fulfilment: z.enum(['collection', 'delivery']),
  when:       z.union([z.literal('asap'), z.string().datetime()]),
  name:       z.string().trim().min(1).max(120),
  phone:      z.string().trim().min(5).max(40),
  delivery:   z.object({ line1: z.string().trim().max(160), line2: Text(160), town: Text(80), postcode: z.string().trim().max(12), instructions: Text(300) }).nullable().default(null),
  notes:      Text(500),
  // Asked on the phone every time: a note, or that there is none.
  allergies_asked: z.literal(true, { errorMap: () => ({ message: 'Ask about allergies first' }) }),
  allergy_note: Text(500),
  replaces:   Uuid.nullable().default(null),
})

// What the guest leaves out stays as staff took it.
const ChangeBody = z.object({
  order:    Uuid,
  lines:    z.array(LineBody).min(1).max(100).optional(),
  when:     z.union([z.literal('asap'), z.string().datetime()]).optional(),
  delivery: z.object({ line1: z.string().trim().min(1, 'Type the address').max(160), line2: Text(160), town: Text(80), postcode: z.string().trim().min(1).max(12), instructions: Text(300) }).optional(),
  notes:    z.string().trim().max(500).optional(),
  allergy_add: z.string().trim().max(300).optional(),
})
const SlotsQuery = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), items: z.string().max(4000).default('') })
const idsOf = text => text.split(',').filter(id => Uuid.safeParse(id).success).slice(0, 100)

const idOf = req => { const r = Uuid.safeParse(req.params.id); if (!r.success) throw httpError(404, 'Order not found'); return r.data }

export function phoneDeviceRoutes(app) {
  const limit = max => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } })
  const till = req => { if (req.posDevice.kind !== 'terminal') throw httpError(403, 'Only a till takes phone orders'); return req.posDevice }

  app.get('/phone-orders', async req => ({ orders: await phoneOrders(till(req)) }))
  app.get('/phone-orders/menu', async req => phoneMenu(till(req)))
  app.get('/phone-orders/slots', async req => {
    const q = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), how: z.enum(['collection', 'delivery']).default('collection'), items: z.string().max(4000).default(''), replaces: Uuid.nullable().default(null) }).parse(req.query)
    return phoneSlots(till(req), { ...q, items: idsOf(q.items) })
  })
  app.post('/phone-orders/quote', async req => phoneQuote(till(req), QuoteBody.parse(req.body)))
  app.post('/phone-orders/addresses', limit(20), async req => phoneAddresses(till(req), z.object({ postcode: z.string().trim().max(12) }).parse(req.body).postcode))
  app.post('/phone-orders', limit(20), async req => placePhoneOrder(till(req), PhoneOrderBody.parse(req.body)))
  app.post('/phone-orders/:id/send', limit(20), async req => resendLink(till(req), idOf(req), Who.parse(req.body)))
  app.post('/phone-orders/:id/cancel', limit(20), async req => { await cancelPhoneOrder(till(req), idOf(req), Who.parse(req.body)); return { ok: true } })
}

const say = (at, tz, opts) => new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Europe/London', ...opts }).format(new Date(at))
const TIME = { hour: '2-digit', minute: '2-digit', hour12: false }

export default async function phonePayRoutes(app) {
  const limited = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }

  app.get('/:token', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    reply.header('Referrer-Policy', 'no-referrer')
    const found = await payPage(req.params.token)
    if (!found) return reply.code(404).view('site/not-found.eta', { message: 'This payment link isn\'t valid.', rootDomain: env.PUBLIC_ROOT_DOMAIN })
    const { order: o, items, promotions, venue, names, look, privacy, settings, closed } = found
    const money = p => new Intl.NumberFormat('en-GB', { style: 'currency', currency: o.currency || 'GBP' }).format((Number(p) || 0) / 100)
    const tz = venue.timezone
    const day = say(o.promised_at, tz, { weekday: 'long', day: 'numeric', month: 'long' })
    const today = day === say(new Date(), tz, { weekday: 'long', day: 'numeric', month: 'long' })
    const delivers = o.fulfilment === 'delivery'
    return reply.view('orders/pay.eta', {
      token: req.params.token, orderId: o.id, look, closed, siteName: names?.website.name || '', venueName: venue.name, number: o.order_number,
      heading: (delivers ? 'Delivery' : 'Collection') + (today ? '' : ' on ' + day) + (o.is_asap && !closed ? ', about ' : ' at ') + say(o.promised_at, tz, TIME),
      // No more of where they live than tells them it is their order.
      where: delivers ? [o.delivery?.line1, o.delivery?.postcode].filter(Boolean).join(', ') : [venue.address_line1, venue.city, venue.postcode].filter(Boolean).join(', '),
      note: delivers ? settings.delivery_instructions : settings.collection_instructions,
      changed: !closed && !!o.guest_change, canChange: !closed && found.mayChange, asap: o.is_asap, moved: !o.is_asap && !!o.requested_for && new Date(o.promised_at) > new Date(o.requested_for),
      allergy: o.allergy_note,
      lines: items.map(i => ({
        qty: i.qty, name: i.name, total: money(i.line_total_pence), note: i.note,
        sub: [...(i.options || []).map(x => x.label), ...countParts(i.parts || []).map(({ part: p, count }) => (count > 1 ? count + ' x ' : '') + p.name + (p.options?.length ? ' (' + p.options.map(x => x.label).join(', ') + ')' : ''))].filter(Boolean).join(', '),
      })),
      extras: [...promotions.map(p => [p.name, '-' + money(p.discount_pence)]), ...(o.charges || []).map(c => [c.label || c.name, money(c.amount_pence)])],
      total: money(o.total_pence), payBy: closed ? null : say(o.pay_by, tz, TIME), phone: venue.phone, tel: String(venue.phone || '').replace(/[^0-9+]/g, ''),
      policy: privacy.policy_url,
      rootDomain: env.PUBLIC_ROOT_DOMAIN,
    })
  })

  // The guest changes it before paying, when the venue allows it.
  app.get('/:token/change', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    reply.header('Referrer-Policy', 'no-referrer')
    const page = await changePage(req.params.token)
    // Paid, over or not allowed: the order's own page says which.
    if (!page) return reply.redirect('/manage/order/' + encodeURIComponent(req.params.token))
    const base = '/manage/order/' + encodeURIComponent(req.params.token)
    return reply.view('orders/change.eta', { look: page.look, orderView: 'order', orderVenue: { id: page.venue.id, name: page.venue.name }, orderToken: null, orderChange: { ...page.change, base }, orderOptions: { promoBox: false } })
  })
  app.get('/:token/menu', limited, async (req, reply) => { reply.header('Cache-Control', 'no-store'); return changeMenu(req.params.token) })
  app.get('/:token/slots', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async req => {
    const q = SlotsQuery.parse(req.query)
    return changeSlots(req.params.token, { date: q.date, items: idsOf(q.items) })
  })
  app.post('/:token/change', limited, async req => changeByGuest(req.params.token, ChangeBody.parse(req.body)))

  app.post('/:token/start', limited, async req =>
    startPaying(req.params.token, z.object({ order: Uuid.nullish() }).parse(req.body || {}).order ?? null))
  app.post('/:token/confirm', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async req =>
    confirmPaying(req.params.token, z.object({ payment_id: Uuid, outcome: z.string().max(20).nullable().optional() }).parse(req.body || {})))
}
