// src/routes/orderApi.js
//
// Public web-ordering API (migration 122). Mounted at /order-api. No
// auth: the venue id in the URL decides the tenant, and an order is only
// reachable by its public token (like a booking's manage_token). CORS is
// open so the ordering page works on custom domains too.
//
//   GET  /delivery.js                               shared/delivery.js: postcodes and areas
//   GET  /pricing.js                                shared/orderPricing.js for the ordering page
//   GET  /promotions.js, /menuSchedule.js, /loyalty.js, /businessNames.js, /siteConfig.js, /colour.js  the shared files pricing.js imports
//   GET  /pos/orderFlows.js, /pos/charges.js, /pos/ids.js, /tax.js   order flows and their charges (migration 236)
//   POST /venues/:venueId/promo-code                check a promo code (migration 131)
//   GET  /venues/:venueId                           menu, settings, dates, payment methods
//   GET  /venues/:venueId/slots?date=YYYY-MM-DD     collection times for a day
//   POST /venues/:venueId/postcode                  whether a delivery postcode exists: { state: found | retired | unknown | null }
//   POST /venues/:venueId/addresses                 the addresses at a delivery postcode, on the group's key: { addresses } | { off }
//   POST /venues/:venueId/quote                     price a basket (display only)
//   POST /venues/:venueId/voucher                   the Gift voucher box: what each code would take off this basket (O1, migration 358)
//   POST /venues/:venueId/orders                    place an order, start its payment (409 words_changed: the privacy words changed)
//   GET  /orders/:token                             order status for the guest
//   POST /orders/:token/pay                         restart an unpaid order's payment
//   POST /orders/:token/payments/:paymentId/confirm the browser finished a payment step
//
// Every price is recalculated on the server (orderSvc.createOrder); the
// quote route is only a convenience for showing totals.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { sql, withTenant, systemSql } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { getGateway, paymentContext, leastCharge } from '../services/paymentGateways/index.js'
import {
  loadSettings, loadOrderingMenu, loadPrivacy, publicItem, computeSlots, orderingDates, itemOffAt, basketCombos, basketFlows,
  createOrder, startPayment, applyPaymentResult, loadPublicOrderByToken, publicOrder, localParts,
  collectsFrom, deliversTo, orderGateways, specialDay, dayWindows,
} from '../services/orderSvc.js'
import { postcodeState } from '../services/postcodeCheck.js'
import { canFind, findAddresses } from '../services/addressLookup.js'
import { onlineFlows, publicFlows, flowDishIds } from '../services/orderFlowSvc.js'
import { cleanFlowsOff } from '../../../shared/pos/orderFlows.js'
import { priceBasket } from '../../../shared/orderPricing.js'
import { checkPostcode, areaMinimum } from '../../../shared/delivery.js'
import { venuePromotions, publicPromotion, findByCode } from '../services/promoSvc.js'
import { loadAllergenNotice } from './menus.js'
import { sessionMember, onlineRewardPicks, ensureProgramme, deviceLoyalty, tenantSite } from '../services/loyaltySvc.js'
import { depositWebhook } from '../services/depositSvc.js'
import { voucherWebhook, voucherDispute } from '../services/voucherSales.js'
import { stripeEvent } from '../services/paymentGateways/stripe.js'
import { quoteVouchers, vouchersOn, MAX_ORDER_VOUCHERS } from '../services/orderVouchers.js'
import { ownWebhookTenant, verifySignature, eventAccepted } from '../services/stripeConnect.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// shared/orderPricing.js imports ./promotions.js, which imports
// ./menuSchedule.js: all three are served side by side under /order-api,
// with ./menuTags.js (the allergen notice's key, migration 147) and
// ./loyalty.js (loyalty rewards in the basket, migration 211), which
// imports ./businessNames.js (the names rule, migration 337) and so
// ./siteConfig.js.
// Order flows (migration 236): ./pos/orderFlows.js, and ./pos/charges.js
// with what it imports (./pos/ids.js, ./tax.js), at the same paths.
const SHARED_JS = Object.fromEntries(['orderPricing', 'promotions', 'menuSchedule', 'menuTags', 'combos', 'loyalty',
  'businessNames', 'siteConfig', 'colour', 'pos/orderFlows', 'pos/charges', 'pos/ids', 'tax', 'delivery'].map(n =>
  [n, readFileSync(path.join(__dirname, '../../../shared/' + n + '.js'), 'utf8')]))

const uuid = z.string().uuid()

export const LineBody = z.object({
  item_id: uuid,
  qty:     z.number().int().min(1).max(99),
  choices: z.record(z.array(z.string().max(160)).max(20)).default({}),
  // A combo's picks (shared/combos.js): { stepId: [{ option_id, item_id, choices }] }
  combo:   z.record(z.array(z.object({
    option_id: z.string().max(80),
    item_id:   z.string().uuid().nullable().optional(),
    choices:   z.record(z.array(z.string().max(160)).max(20)).default({}),
  })).max(20)).optional(),
  note:    z.string().max(300).nullable().optional(),
})

// Promotions the guest asked for: codes typed, manual offers tapped.
const PromoFields = {
  promo_codes: z.array(z.string().trim().min(1).max(40)).max(5).default([]),
  promo_ids:   z.array(uuid).max(20).default([]),
  // Loyalty (migration 211): the guest's loyalty sign-in and the rewards
  // they picked (held ones by member_reward_id, points ones by reward_id).
  loyalty: z.object({
    session: z.string().max(80),
    rewards: z.array(z.object({ reward_id: uuid.optional(), member_reward_id: uuid.optional() })
      .refine(r => !!r.reward_id !== !!r.member_reward_id, 'Name one reward')).max(5).default([]),
  }).nullable().optional(),
}

// Order flows (migration 236): what the guest took off of what they put on
// by themselves (keys; only removable ones stay off), and the prompts asked.
const FlowFields = {
  flows_off:   z.array(z.string().max(120)).max(60).default([]),
  flows_asked: z.array(z.object({
    flow_id:  uuid,
    answer:   z.enum(['added', 'declined']),
    item_ids: z.array(uuid).max(24).default([]),
    n:        z.number().int().min(1).max(99).optional(),
  })).max(60).default([]),
}

// Collection, or delivery to a postcode the venue delivers to (migration 433).
const How = z.enum(['collection', 'delivery']).default('collection')

export const QuoteBody = z.object({
  lines:       z.array(LineBody).max(100),
  fulfilment:  How,
  postcode:    z.string().trim().max(12).optional(),
  tip_percent: z.number().int().min(0).max(50).default(0),
  ...PromoFields,
  ...FlowFields,
})

// Gift voucher codes (O1, docs/VOUCHERS.md 6.7): up to two on an order. The
// page keeps them in memory only, never in localStorage.
const VoucherCodes = z.array(z.string().trim().min(1).max(40)).max(MAX_ORDER_VOUCHERS)
// The box: the basket as the quote takes it, and the codes on the order with
// the one just typed last.
// The payment method picked so far: a card's least charge is left for it (leaveMinimum()).
const VoucherBody = QuoteBody.extend({ codes: VoucherCodes.min(1), payment_method: z.string().max(40).optional() })

const OrderBody = z.object({
  lines:            z.array(LineBody).min(1).max(100),
  when:             z.union([z.literal('asap'), z.string().datetime()]),
  customer: z.object({
    name:  z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(200),
    phone: z.string().trim().min(5).max(40),
  }),
  fulfilment:       How,
  // Where a delivery goes. Its area, charge and minimum are worked out from
  // the postcode on the server (createOrder()), never sent.
  delivery: z.object({
    line1:        z.string().trim().max(160),
    line2:        z.string().trim().max(160).nullable().optional(),
    town:         z.string().trim().max(80).nullable().optional(),
    postcode:     z.string().trim().max(12),
    instructions: z.string().trim().max(300).nullable().optional(),
  }).nullable().optional(),
  notes:            z.string().max(500).nullable().optional(),
  allergy_note:     z.string().max(500).nullable().optional(),
  // GDPR (migration 125): the guest must agree to the order-only use of
  // their details; the newsletter stays optional.
  data_consent:     z.literal(true, { errorMap: () => ({ message: 'Please agree to how we use your details for this order' }) }),
  marketing_opt_in: z.boolean().default(false),
  // Business names (decision 8): the fingerprint of the privacy words the
  // page showed (privacy.fingerprint); optional, so a page loaded before it
  // still orders. When the words changed since, 409 words_changed.
  consent_words:    z.string().trim().max(64).optional(),
  tip_percent:      z.number().int().min(0).max(50).default(0),
  // Optional when gift vouchers pay for the whole order (O1).
  payment_method:   z.string().min(1).max(40).optional(),
  voucher_codes:    VoucherCodes.default([]),
  ...PromoFields,
  ...FlowFields,
})

export async function resolveVenue(venueId) {
  if (!uuid.safeParse(venueId).success) return null
  const [venue] = await systemSql`
    SELECT v.id, v.tenant_id, v.name, v.timezone, v.currency, v.slug,
           wc.address_line1, wc.city, wc.postcode, wc.phone
      FROM venues v
      JOIN tenants t ON t.id = v.tenant_id AND t.is_active = true
      LEFT JOIN website_config wc ON wc.venue_id = v.id
     WHERE v.id = ${venueId} AND v.is_active = true
     LIMIT 1
  `
  return venue ?? null
}

async function requireOrderingVenue(venueId) {
  const venue = await resolveVenue(venueId)
  if (!venue) throw httpError(404, 'Venue not found')
  const settings = await withTenant(venue.tenant_id, tx => loadSettings(tx, venue.id))
  if (!settings.is_enabled) throw httpError(404, 'Online ordering is not available here')
  return { venue, settings }
}

/** A basket as its order would be priced (the checkout, and a phone order at the till: phoneOrderSvc.js). */
export async function priceQuote(venue, settings, body) {
  const at = localParts(new Date(), venue.timezone)
  const [menu, promos, flows] = await withTenant(venue.tenant_id, async tx => [
    await loadOrderingMenu(tx, venue, settings, { fulfilment: body.fulfilment }),
    await venuePromotions(tx, venue, at.date),
    await onlineFlows(tx, venue, settings, body.fulfilment),
  ])
  const tip = settings.tips_enabled && settings.tip_percents.includes(body.tip_percent) ? body.tip_percent : 0
  const unlocked = body.promo_codes.map(c => findByCode(promos, c)?.id).filter(Boolean)
  // Loyalty rewards the guest picked: checked, priced, not taken out yet.
  let rewards = []
  let loyaltyError = null
  if (body.loyalty?.session) {
    const member = await sessionMember(venue.tenant_id, body.loyalty.session)
    if (!member) loyaltyError = { code: 'loyalty_signed_out', error: 'Sign in to your loyalty card again' }
    else {
      try {
        const picks = await withTenant(venue.tenant_id, async tx =>
          onlineRewardPicks(tx, member, await ensureProgramme(tx, venue.tenant_id), venue.id, body.loyalty.rewards))
        rewards = picks.map(p => ({ ...p.reward, id: p.want.member_reward_id || p.want.reward_id }))
      } catch (err) { loyaltyError = { code: 'reward_invalid', error: err.message } }
    }
  }
  // A delivery's charge and minimum, by its postcode (none typed yet: neither).
  const where = body.fulfilment === 'delivery' ? checkPostcode(deliversTo(settings), body.postcode) : null
  const q = priceBasket(menu.itemsById, body.lines, {
    tipPercent: tip, promos, promoCtx: { at, venueId: venue.id, unlocked, chosen: body.promo_ids }, combos: basketCombos(menu), rewards,
    flows: basketFlows(flows, menu, settings, { off: cleanFlowsOff(body.flows_off) }),
    delivery: where?.ok ? { fee_pence: where.area.fee_pence } : null,
  })
  return {
    ...q, min_order_pence: where?.ok ? areaMinimum(where.area, settings.min_order_pence) : settings.min_order_pence, loyalty_error: loyaltyError,
    ...(where ? { delivery: where.ok ? { postcode: where.postcode, area_id: where.area.id } : { error: where.error, code: where.code } } : {}),
  }
}

function publicStatus(res, venue) {
  const { order, items, promotions } = res
  return publicOrder(order, items, venue, promotions)
}

/** All the ordering page draws from: the venue, its menus, prices, times and offers (also a guest changing a phone order, services/phoneOrderSvc.js). */
export async function orderingPage(venue, settings) {
  const today = localParts(new Date(), venue.timezone).date
  const [menu, privacy, promos, allergenNotice, loyalty, site, flows, giftVouchers, findAddress] = await withTenant(venue.tenant_id, async tx => [
    await loadOrderingMenu(tx, venue, settings, { dates: orderingDates(venue, settings), now: new Date() }),
    await loadPrivacy(tx, venue.tenant_id),
    await venuePromotions(tx, venue, today),
    await loadAllergenNotice(tx, venue.tenant_id),
    await deviceLoyalty(tx, venue.tenant_id, venue.id, 'online'),
    await tenantSite(tx, venue.tenant_id),
    await onlineFlows(tx, venue, settings),
    await vouchersOn(tx, venue.tenant_id),
    await canFind(tx, venue.tenant_id),
  ])
  const payCtx = { venue, ...(await paymentContext(venue)) }
  const payBy = how => orderGateways(settings, payCtx, how).map(g => ({ key: g.key, label: how === 'delivery' && !g.online ? 'Pay the driver' : g.label, online: !!g.online }))
  const dates = orderingDates(venue, settings)
  const areas = deliversTo(settings)
  const byDelivery = areas.length ? payBy('delivery') : []
  return {
    venue: {
      id: venue.id, name: venue.name, slug: venue.slug, timezone: venue.timezone, currency: venue.currency || 'GBP',
      address_line1: venue.address_line1, city: venue.city, postcode: venue.postcode, phone: venue.phone,
    },
    ordering: {
      // Paused, or a delivery is all there is and it has no way to be paid.
      is_paused: settings.is_paused || (!collectsFrom(settings) && !byDelivery.length),
      pause_message: settings.is_paused ? (settings.pause_message || null) : null,
      allow_asap: settings.allow_asap,
      min_order_pence: settings.min_order_pence,
      tips_enabled: settings.tips_enabled,
      tip_percents: settings.tips_enabled ? settings.tip_percents : [],
      // Whether guests can order to collect (migration 435).
      collection: collectsFrom(settings),
      collection_instructions: settings.collection_instructions,
      dates,
      // Dates with a name of their own (New Year's Eve), and the ones that can be ordered for early.
      special_days: dates.map(date => ({ date, name: specialDay(settings, date)?.name || '', open: dayWindows(settings, date).length > 0 }))
        .filter(d => d.name || !d.open),
      // Delivery (migration 433), or null: the areas with their charges, so
      // the page prices as the server will (shared/delivery.js). Off while
      // a delivery has no way to be paid.
      delivery: byDelivery.length ? {
        areas: areas.map(a => ({ id: a.id, name: a.name || '', postcodes: a.postcodes, fee_pence: a.fee_pence || 0, min_order_pence: areaMinimum(a, settings.min_order_pence) })),
        note: settings.delivery_instructions || null,
        payment_methods: byDelivery,
        // Guests can pick their address from a list (migration 436).
        find_address: findAddress,
      } : null,
      today: localParts(new Date(), venue.timezone).date,
      payment_methods: payBy('collection'),
      // The checkout's Gift voucher box shows while the group takes gift vouchers (O1).
      gift_vouchers: giftVouchers,
    },
    menus: menu.menus.map(m => ({ ...m, sections: m.sections.map(s => ({ ...s, items: s.items.map(publicItem) })) })),
    // Combos' dishes (orderable alone or not) and sections' dishes, for
    // the combo steps (shared/combos.js).
    combo_parts: Object.fromEntries(Object.entries(menu.partsById).filter(([id]) => menu.comboPartIds.has(id)).map(([id, it]) => [id, publicItem(it)])),
    section_items: menu.sectionItems,
    dietary_tags: menu.dietary_tags,
    allergen_notice: allergenNotice,   // migration 147
    privacy,
    // Automatic and tap-to-apply offers; a code offer only reaches the
    // guest through /promo-code, once they have typed its code.
    promotions: promos.filter(p => p.apply_mode !== 'code').map(p => publicPromotion(p)),
    has_promo_codes: promos.some(p => p.apply_mode === 'code'),
    // Loyalty (migration 211): earning and spending on online orders here;
    // the guest signs in through /loyalty-api/t/<slug> (the web app's sign-in).
    // Order flows on online ordering (migration 236): prompts, and dishes
    // and charges put on by themselves (shared/pos/orderFlows.js), with
    // the dishes they put on (one in a section hidden on the website too).
    // The server works them out again when the order is placed.
    flows: flows ? {
      ...publicFlows(flows),
      items: Object.fromEntries(flowDishIds(flows).filter(id => menu.partsById[id]).map(id => [id, publicItem(menu.partsById[id])])),
    } : null,
    loyalty: loyalty && site?.slug ? {
      slug: site.slug, name: loyalty.name, points: loyalty.points, points_label: loyalty.points_label,
      per_pound: loyalty.per_pound, min_spend_pence: loyalty.min_spend_pence, earn: loyalty.earn, redeem: loyalty.redeem,
      terms_text: loyalty.signup.terms_text, marketing_text: loyalty.signup.marketing_text, ask_phone: loyalty.signup.ask_phone,
    } : null,
  }
}

export default async function orderApiRoutes(app) {
  app.addHook('onRequest', async (req, reply) => {
    reply.header('Access-Control-Allow-Origin', '*')
    reply.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    reply.header('Access-Control-Allow-Headers', 'Content-Type')
    reply.header('Cache-Control', 'no-store')
  })
  app.options('/*', async (req, reply) => reply.code(204).send())

  const serveJs = name => async (req, reply) => {
    reply.header('Cache-Control', 'public, max-age=300')
    reply.type('application/javascript; charset=utf-8')
    return SHARED_JS[name]
  }
  app.get('/pricing.js', serveJs('orderPricing'))
  app.get('/promotions.js', serveJs('promotions'))
  app.get('/menuSchedule.js', serveJs('menuSchedule'))
  app.get('/menuTags.js', serveJs('menuTags'))
  app.get('/combos.js', serveJs('combos'))
  app.get('/loyalty.js', serveJs('loyalty'))
  app.get('/businessNames.js', serveJs('businessNames'))
  app.get('/siteConfig.js', serveJs('siteConfig'))
  app.get('/colour.js', serveJs('colour'))
  app.get('/pos/orderFlows.js', serveJs('pos/orderFlows'))
  app.get('/pos/charges.js', serveJs('pos/charges'))
  app.get('/pos/ids.js', serveJs('pos/ids'))
  app.get('/tax.js', serveJs('tax'))
  app.get('/delivery.js', serveJs('delivery'))

  app.get('/venues/:venueId', async (req) => {
    const { venue, settings } = await requireOrderingVenue(req.params.venueId)
    return orderingPage(venue, settings)
  })

  // A promo code typed at the basket: the offer it opens, so the page can
  // show the discount (the server applies it again when the order is placed).
  app.post('/venues/:venueId/promo-code', async (req) => {
    const { venue } = await requireOrderingVenue(req.params.venueId)
    const { code } = z.object({ code: z.string().trim().min(1).max(40) }).parse(req.body || {})
    const today = localParts(new Date(), venue.timezone).date
    const promos = await withTenant(venue.tenant_id, tx => venuePromotions(tx, venue, today))
    const p = findByCode(promos, code)
    if (!p) throw httpError(404, "That code isn't valid")
    return { promotion: publicPromotion(p, { withCode: true }) }
  })

  app.get('/venues/:venueId/slots', async (req) => {
    const { venue, settings } = await requireOrderingVenue(req.params.venueId)
    const date = String(req.query?.date || localParts(new Date(), venue.timezone).date)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, 'date must be YYYY-MM-DD')
    // ?items=id,id (the basket): only times when every dish is on its menu.
    const how = How.catch('collection').parse(req.query?.how)
    const itemIds = String(req.query?.items || '').split(',').filter(id => uuid.safeParse(id).success).slice(0, 100)
    return withTenant(venue.tenant_id, async tx => {
      let isOn = null
      if (itemIds.length) {
        const { itemMenus } = await loadOrderingMenu(tx, venue, settings)
        const dow = new Date(date + 'T00:00:00Z').getUTCDay()
        isOn = minutes => !itemOffAt(itemIds.filter(id => itemMenus[id]), itemMenus, settings, { date, dow, minutes })
      }
      return computeSlots(tx, { venue, settings, date, isOn, fulfilment: how })
    })
  })

  app.post('/venues/:venueId/quote', async (req) => {
    const { venue, settings } = await requireOrderingVenue(req.params.venueId)
    const body = QuoteBody.parse(req.body)
    return priceQuote(venue, settings, body)
  })

  // Whether the postcode exists, once it is in one of the areas. It never stops
  // an order (services/postcodeCheck.js): the page only asks the guest to look
  // again. In the body, so the postcode isn't in the server's log.
  app.post('/venues/:venueId/postcode', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { settings } = await requireOrderingVenue(req.params.venueId)
    const { postcode } = z.object({ postcode: z.string().trim().max(12) }).parse(req.body || {})
    const where = checkPostcode(deliversTo(settings), postcode)
    return { state: where.ok ? await postcodeState(where.postcode, { ip: req.ip }) : null }
  })

  // The addresses at a postcode, when the guest asks for them: it can cost the
  // group a credit, so only for a delivery that could be ordered now
  // (services/addressLookup.js has the limits). An address picked is a typed
  // one from here on: the order's area and charge still come from its postcode.
  app.post('/venues/:venueId/addresses', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { venue, settings } = await requireOrderingVenue(req.params.venueId)
    const { postcode } = z.object({ postcode: z.string().trim().max(12) }).parse(req.body || {})
    const where = checkPostcode(deliversTo(settings), postcode)
    if (!where.ok || settings.is_paused) return { off: 'unavailable' }
    return findAddresses(venue, where.postcode, { ip: req.ip })
  })

  // The checkout's Gift voucher box (O1, docs/VOUCHERS.md 6.7, 13): the
  // basket priced here as the quote prices it (never a total the page
  // sends), then what each code would take off it, never a balance (D15).
  // Wrong codes count against the address with placement's (10 an hour);
  // the route's own limit is on top.
  app.post('/venues/:venueId/voucher', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const { venue, settings } = await requireOrderingVenue(req.params.venueId)
    const body = VoucherBody.parse(req.body || {})
    const q = await priceQuote(venue, settings, body)
    return quoteVouchers(venue, {
      codes: body.codes, due: q.lines.length ? q.total_pence : 0, ip: req.ip,
      minimum: leastCharge(body.payment_method, venue.currency),
    })
  })

  app.post('/venues/:venueId/orders', async (req, reply) => {
    const venue = await resolveVenue(req.params.venueId)
    if (!venue) throw httpError(404, 'Venue not found')
    const parsed = OrderBody.safeParse(req.body)
    if (!parsed.success) {
      const first = parsed.error.issues[0]
      const msg = !first ? 'Invalid order' : first.path[0] === 'data_consent' ? first.message : `${first.path.join('.')}: ${first.message}`
      throw httpError(400, msg)
    }
    const res = await createOrder({ venue, body: parsed.data, ip: req.ip })
    return reply.code(201).send({
      token: res.order.public_token,
      order_number: res.order.order_number,
      status: res.order.status,
      payment: res.client,
    })
  })

  app.get('/orders/:token', async (req) => {
    if (!uuid.safeParse(req.params.token).success) throw httpError(404, 'Order not found')
    const res = await loadPublicOrderByToken(req.params.token)
    if (!res) throw httpError(404, 'Order not found')
    return publicStatus(res, res.venue)
  })

  // Try the payment again (e.g. after a declined card).
  app.post('/orders/:token/pay', async (req) => {
    if (!uuid.safeParse(req.params.token).success) throw httpError(404, 'Order not found')
    const res = await loadPublicOrderByToken(req.params.token)
    if (!res) throw httpError(404, 'Order not found')
    if (res.order.status !== 'pending_payment') throw httpError(409, 'This order does not need paying')
    const venue = await resolveVenue(res.order.venue_id)
    const settings = await withTenant(venue.tenant_id, tx => loadSettings(tx, venue.id))
    const gateway = getGateway(res.order.payment_method)
    if (!gateway) throw httpError(422, 'That payment method is not available')
    const started = await startPayment(venue, res.order, settings, gateway)
    return { status: started.order.status, payment: started.client }
  })

  app.post('/orders/:token/payments/:paymentId/confirm', async (req) => {
    if (!uuid.safeParse(req.params.token).success || !uuid.safeParse(req.params.paymentId).success) {
      throw httpError(404, 'Payment not found')
    }
    const res = await loadPublicOrderByToken(req.params.token)
    if (!res) throw httpError(404, 'Order not found')
    const [payment] = await withTenant(res.order.tenant_id, tx => tx`
      SELECT * FROM order_payments WHERE id = ${req.params.paymentId} AND order_id = ${res.order.id}
    `)
    if (!payment) throw httpError(404, 'Payment not found')
    const gateway = getGateway(payment.gateway)
    if (!gateway?.confirmFromClient) throw httpError(409, 'This payment is confirmed by the payment provider')
    const result = await gateway.confirmFromClient({ payment, body: req.body || {} })
    await applyPaymentResult(res.order.tenant_id, payment.id, result)
    const fresh = await loadPublicOrderByToken(req.params.token)
    return publicStatus(fresh, fresh.venue)
  })
}

// Webhooks from payment providers: POST /webhooks/payments/:gateway.
// Registered at the root with a raw-body parser so a gateway can check
// the provider's signature over the exact bytes it sent.
export async function paymentWebhookRoutes(app) {
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => done(null, body))

  // A group's own Stripe account (own mode, migration 332): the endpoint
  // saveOwnKeys() made on that account. The token finds the group (only its
  // hash is stored), the group's own signing secret checks the event, and
  // the same handlers as the Connect endpoint's act on it for that group only.
  app.post('/webhooks/payments/stripe-own/:token', async (req, reply) => {
    const own = await ownWebhookTenant(req.params.token)
    if (!own) return reply.code(404).send({ error: 'Unknown endpoint' })
    let event
    try {
      event = verifySignature(req.body, req.headers['stripe-signature'], own.secret)
    } catch (err) {
      req.log.warn({ err: err?.message, tenant: own.tenantId }, 'Own Stripe account webhook rejected')
      return reply.code(400).send({ error: 'Invalid webhook' })
    }
    return handlePaymentEvent(req, reply, stripeEvent(event, own.account), { gateway: 'stripe', own: own.tenantId })
  })

  app.post('/webhooks/payments/:gateway', async (req, reply) => {
    const gateway = getGateway(req.params.gateway)
    if (!gateway?.parseWebhook) return reply.code(404).send({ error: 'Unknown gateway' })
    let event
    try {
      event = await gateway.parseWebhook({ rawBody: req.body, headers: req.headers })
    } catch (err) {
      req.log.warn({ err, gateway: gateway.key }, 'Payment webhook rejected')
      return reply.code(400).send({ error: 'Invalid webhook' })
    }
    return handlePaymentEvent(req, reply, event, { gateway: gateway.key, own: null })
  })
}

/**
 * One verified payment event, from the Connect endpoint (own null) or a
 * group's own endpoint (own = that group's id), handed to what it is about.
 * Each handler acts only when eventAccepted() says so: an own endpoint for
 * its own group's payments, the Connect endpoint for a group that uses
 * Connect now (a group in own mode is settled by its own endpoint only).
 */
async function handlePaymentEvent(req, reply, event, { gateway, own }) {
  // A booking deposit paid in the reservations widget: book it now (an
  // error here is a 500, so Stripe sends the event again).
  if (event?.deposit) {
    await depositWebhook({ ...event.deposit, own })
    return { received: true }
  }
  // A gift voucher sale on the website (services/voucherSales.js): settled
  // once (or refunded, when its voucher can't be activated), and a card
  // dispute on one puts its voucher on hold or cancels what is left. An
  // error answers 500, so Stripe sends the event again.
  if (event?.voucher || event?.dispute) {
    try {
      if (event.voucher) await voucherWebhook({ ...event.voucher, own })
      else await voucherDispute({ ...event.dispute, own })
    } catch (err) {
      req.log.error({ err: err?.message, gateway }, 'Gift voucher payment webhook not handled')
      return reply.code(500).send({ error: 'Not handled' })
    }
    return { received: true }
  }
  if (!event?.ref) return { received: true }
  const [payment] = await systemSql`
    SELECT id, tenant_id FROM order_payments
     WHERE gateway = ${gateway} AND gateway_ref = ${event.ref} ${own ? systemSql`AND tenant_id = ${own}` : systemSql``}
     LIMIT 1
  `
  if (!payment) {
    req.log.warn({ gateway, ref: event.ref }, 'Payment webhook for an unknown payment')
    return { received: true }
  }
  if (gateway === 'stripe' && !await eventAccepted(payment.tenant_id, own)) {
    req.log.warn({ gateway, ref: event.ref, tenant: payment.tenant_id }, 'Stripe Connect webhook for a group on its own Stripe account: left alone')
    return { received: true }
  }
  await applyPaymentResult(payment.tenant_id, payment.id, { status: event.status, raw: event.raw || {} })
  return { received: true }
}
