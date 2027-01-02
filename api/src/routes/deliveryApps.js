// src/routes/deliveryApps.js
//
// Deliveroo and Just Eat orders from another tool, for Cash-up (migration
// 448). Mounted at /api/delivery-apps; the address the tool sends to
// (deliveryAppsWebhookRoutes) is at the root.
//
//   GET  /venues/:venueId/link          the address, the key's last four, on or off, the mapping
//   PUT  /venues/:venueId/link          { is_on, rung_up_on_till, day_starts_at, mappings }: all of it each time
//   POST /venues/:venueId/key           a new key, in the answer once; the one before stops working
//   GET  /venues/:venueId/arrivals      the last days: did each app's report come in, and what it holds
//   GET  /venues/:venueId/day?date=     one trading day's orders and refunds, with the day's figures
//   GET  /venues/:venueId/payouts       the weekly invoices, each payout against the bank
//   PUT  /venues/:venueId/payouts/:payoutId   { in_bank: { amount, date } | null } what arrived in the bank
//   POST /venues/:venueId/preview       { from, to } the figures next to what the cash-up has
//   POST /venues/:venueId/apply         { dates } write the mapped lines for those days
//   POST /webhooks/delivery-apps        the other tool's daily push (Authorization: Bearer <the venue's key>)
//
// Setting up is owner/admin with Cash-up manage, as GloriaFood. The key is
// kept as a hash only. Apply works from the stored orders, never from figures
// the browser sends, and leaves a day already sent in alone.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requireRole, requirePermission } from '../middleware/auth.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { httpError } from '../middleware/error.js'
import { officeOrigin } from '../services/platformHost.js'
import { datesBetween } from '../services/loyverseSvc.js'
import { fillReconDay, reconFields } from '../services/reconFill.js'
import { markUsageDirty } from '../services/stockUsageSvc.js'
import { mappedFields, cleanMappings, currentValues } from '../services/reconMapping.js'
import {
  newKey, hashKey, linkOfKey, takePush, payouts, loadLink, readDays, dayOrders, sentInDifferent, tradingDayOf, NAMES_DAYS, PUSH_DAYS,
} from '../services/deliveryAppsSvc.js'
import { APP_KEYS, appLabel, isValidTerm, moneyPence, sumTerms, termValue } from '../../../shared/deliveryApps.js'
import { fireReviewRules } from '../services/reviewsSvc.js'

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const MAX_DAYS = 31
const ARRIVAL_DAYS = 14
const NOT_SET_UP = 'Deliveroo and Just Eat aren\'t set up at this venue yet. Do it in Cash-up settings > Deliveroo and Just Eat.'

const by = req => req.user?.email ?? null
const canView  = [requirePermission('cash_recon', 'view')]
const canFill  = [requirePermission('cash_recon', 'use')]
const canSetup = [requireRole('admin', 'owner'), requirePermission('cash_recon', 'manage')]

const Term = z.object({ sign: z.union([z.literal(1), z.literal(-1)]), kind: z.string().max(40), ref: z.string().max(40) })
const GroupMap = z.record(z.string(), z.array(Term).max(30)).default({})
const LinkBody = z.object({
  is_on: z.boolean(),
  rung_up_on_till: z.boolean().nullable(),
  day_starts_at: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  mappings: z.object({ income: GroupMap, takings: GroupMap, sc: GroupMap }),
}).strict()

const pounds = p => (p == null ? null : Math.round(p) / 100)
export const pushAddress = () => officeOrigin() + '/webhooks/delivery-apps'

function linkView(l) {
  if (!l) return null
  return {
    venue_id: l.venue_id, has_key: !!l.key_hash, key_hint: l.key_hint, key_made_at: l.key_made_at, key_made_by: l.key_made_by,
    is_on: l.is_on, rung_up_on_till: l.rung_up_on_till, day_starts_at: l.day_starts_at, mappings: l.mappings || {}, sent_as: l.sent_as,
    last_push_at: l.last_push_at, last_error: l.last_error, last_error_at: l.last_error_at, updated_at: l.updated_at,
  }
}

/** When a venue's trading day starts until somebody says: as its till's or GloriaFood's does. */
async function usualStart(tx, tenantId, venueId) {
  const [r] = await tx`
    SELECT COALESCE(
      (SELECT left(day_starts_at::text, 5) FROM pos_settings WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}),
      (SELECT day_starts_at FROM gloriafood_venue_links WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}), '00:00') AS at`
  return r.at
}

/** The venue's row, made when it has none. */
async function ensureLink(tx, tenantId, venueId, who) {
  await tx`
    INSERT INTO delivery_app_links (tenant_id, venue_id, day_starts_at, created_by)
    VALUES (${tenantId}, ${venueId}, ${await usualStart(tx, tenantId, venueId)}, ${who})
    ON CONFLICT (venue_id) DO NOTHING`
}

function spanOf(from, to) {
  if (to < from) throw httpError(400, 'The end date is before the start date')
  const dates = datesBetween(from, to)
  if (dates.length > MAX_DAYS) throw httpError(400, 'Pick ' + MAX_DAYS + ' days or fewer')
  return dates
}

async function venueDays(tx, tenantId, venueId, dates) {
  const link = await loadLink(tx, tenantId, venueId)
  if (!link) throw httpError(422, NOT_SET_UP)
  const fields = mappedFields(await reconFields(tx, tenantId, venueId), link.mappings, isValidTerm)
  return { link, fields, days: await readDays(tx, { tenantId, venueId, link, dates }) }
}

/** One app's day as the pages show it: counts as they are, money in pounds. */
const appDay = (source, d) => {
  const { figures, ...rest } = d
  return { source, label: appLabel(source), ...rest, figures: Object.fromEntries(Object.entries(figures).map(([k, v]) => [k, pounds(v)])) }
}
const appsOf = day => APP_KEYS.map(k => appDay(k, day[k]))

export default async function deliveryAppsRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireOwnVenue('venueId'))

  app.get('/venues/:venueId/link', { preHandler: canView }, async req => withTenant(req.tenantId, async tx => ({
    address: pushAddress(), names_days: NAMES_DAYS, push_days: PUSH_DAYS, usual_start: await usualStart(tx, req.tenantId, req.params.venueId),
    link: linkView(await loadLink(tx, req.tenantId, req.params.venueId)),
  })))

  app.put('/venues/:venueId/link', { preHandler: canSetup }, async req => {
    const { venueId } = req.params
    const body = LinkBody.parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await ensureLink(tx, req.tenantId, venueId, by(req))
      const [was] = await tx`SELECT rung_up_on_till, day_starts_at FROM delivery_app_links WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      const mappings = cleanMappings(await reconFields(tx, req.tenantId, venueId), body.mappings, isValidTerm)
      await tx`
        UPDATE delivery_app_links
           SET is_on = ${body.is_on}, rung_up_on_till = ${body.rung_up_on_till}, day_starts_at = ${body.day_starts_at}, mappings = ${tx.json(mappings)}, updated_at = now()
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      // Whether they take stock off, or on which day, changed.
      if (was.rung_up_on_till !== body.rung_up_on_till || was.day_starts_at !== body.day_starts_at) await markUsageDirty(tx, req.tenantId, { venueIds: [venueId] })
      return { link: linkView(await loadLink(tx, req.tenantId, venueId)) }
    })
  })

  app.post('/venues/:venueId/key', { preHandler: canSetup }, async req => {
    const { venueId } = req.params
    const key = newKey()
    return withTenant(req.tenantId, async tx => {
      await ensureLink(tx, req.tenantId, venueId, by(req))
      await tx`
        UPDATE delivery_app_links
           SET key_hash = ${hashKey(key)}, key_hint = ${key.slice(-4)}, key_made_at = now(), key_made_by = ${by(req)}, is_on = true, updated_at = now()
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      return { key, link: linkView(await loadLink(tx, req.tenantId, venueId)) }
    })
  })

  // Did each day come in? From the first report on, at most ARRIVAL_DAYS back,
  // up to yesterday: today's report comes tomorrow.
  app.get('/venues/:venueId/arrivals', { preHandler: canView }, async req => {
    const { venueId } = req.params
    return withTenant(req.tenantId, async tx => {
      const link = await loadLink(tx, req.tenantId, venueId)
      if (!link?.first_report) return { days: [] }
      const today = tradingDayOf(new Date(), link.timezone, link.day_starts_at)
      const all = datesBetween(minusDays(today, ARRIVAL_DAYS), minusDays(today, 1)).filter(d => d >= link.first_report)
      if (!all.length) return { days: [] }
      const days = await readDays(tx, { tenantId: req.tenantId, venueId, link, dates: all })
      const morning = Number(new Intl.DateTimeFormat('en-GB', { timeZone: link.timezone, hour: '2-digit', hourCycle: 'h23' }).format(new Date())) < 12
      const sent = new Set((await tx`
        SELECT DISTINCT report_date::text AS d FROM delivery_app_pushes
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND report_date = ANY(${all}::date[])`).map(r => r.d))
      const different = new Map((await sentInDifferent(tx, { tenantId: req.tenantId, venueId, dates: all })).map(d => [d.date, d.lines]))
      // An app the venue doesn't use is never in a report: it isn't missed.
      const used = new Set((await tx`SELECT DISTINCT source FROM delivery_app_days WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`).map(r => r.source))
      return {
        currency: link.currency,
        days: all.reverse().map(date => ({
          date, arrived: sent.has(date), sent_in_different: different.get(date) ?? null,
          // Yesterday's comes this morning: not late before midday.
          due: date === minusDays(today, 1) && morning,
          apps: APP_KEYS.filter(k => used.has(k)).map(k => appDay(k, days[date][k])),
        })),
      }
    })
  })

  app.get('/venues/:venueId/day', { preHandler: canView }, async req => {
    const { venueId } = req.params
    const { date } = z.object({ date: DATE }).parse(req.query || {})
    return withTenant(req.tenantId, async tx => {
      const link = await loadLink(tx, req.tenantId, venueId)
      if (!link) throw httpError(422, NOT_SET_UP)
      const day = await dayOrders(tx, { tenantId: req.tenantId, venueId, link, date })
      const [different] = await sentInDifferent(tx, { tenantId: req.tenantId, venueId, dates: [date] })
      return {
        date, timezone: link.timezone, currency: link.currency, day_starts_at: link.day_starts_at,
        sent_in_different: different?.lines ?? null, apps: appsOf(day.apps), orders: day.orders, refunds: day.refunds,
      }
    })
  })

  const payoutList = async (tx, req) => {
    const [v] = await tx`SELECT timezone, currency FROM venues WHERE id = ${req.params.venueId} AND tenant_id = ${req.tenantId}`
    const today = tradingDayOf(new Date(), v.timezone || 'Europe/London', '00:00')
    return { currency: v.currency || 'GBP', today, payouts: await payouts(tx, { tenantId: req.tenantId, venueId: req.params.venueId, today }) }
  }
  app.get('/venues/:venueId/payouts', { preHandler: canView }, async req => withTenant(req.tenantId, tx => payoutList(tx, req)))

  app.put('/venues/:venueId/payouts/:payoutId', { preHandler: canFill }, async req => {
    const { venueId, payoutId } = z.object({ venueId: z.string().uuid(), payoutId: z.string().uuid() }).parse(req.params)
    const { in_bank } = z.object({ in_bank: z.object({ amount: z.number().min(0).max(1_000_000), date: z.string().date() }).strict().nullable() }).strict().parse(req.body)
    return withTenant(req.tenantId, async tx => {
      const rows = await tx`
        UPDATE delivery_app_invoices
           SET in_bank_pence = ${in_bank ? moneyPence(in_bank.amount) : null}, in_bank_on = ${in_bank?.date ?? null},
               in_bank_by = ${in_bank ? by(req) : null}, in_bank_at = ${in_bank ? new Date() : null}, updated_at = now()
         WHERE id = ${payoutId} AND venue_id = ${venueId} AND tenant_id = ${req.tenantId} RETURNING id`
      if (!rows.length) throw httpError(404, 'That payout isn\'t here any more')
      return payoutList(tx, req)
    })
  })

  app.post('/venues/:venueId/preview', { preHandler: canView }, async req => {
    const { venueId } = req.params
    const body = z.object({ from: DATE, to: DATE }).parse(req.body)
    const dates = spanOf(body.from, body.to)
    return withTenant(req.tenantId, async tx => {
      const { link, fields, days } = await venueDays(tx, req.tenantId, venueId, dates)
      const current = await currentValues(tx, req.tenantId, venueId, dates)
      return {
        currency: link.currency, day_starts_at: link.day_starts_at, last_push_at: link.last_push_at, last_error: link.last_error,
        fields: fields.map(f => ({ key: f.key, group: f.group, id: f.id, name: f.name, terms: f.terms })),
        days: dates.map(date => ({
          date,
          status: current[date].report?.status || null,
          filled_at: current[date].report?.delivery_apps_filled_at || null,
          filled_by: current[date].report?.delivery_apps_filled_by || null,
          orders: APP_KEYS.reduce((n, k) => n + days[date][k].orders, 0),
          // Something to fill: a line whose every figure is known.
          known: fields.some(f => sumTerms(days[date], f.terms) != null),
          apps: appsOf(days[date]),
          values: Object.fromEntries(fields.map(f => [f.key, { source: pounds(sumTerms(days[date], f.terms)), current: current[date].values[f.key] ?? null }])),
        })),
      }
    })
  })

  app.post('/venues/:venueId/apply', { preHandler: canFill }, async req => {
    const body = z.object({ dates: z.array(DATE).min(1).max(MAX_DAYS) }).parse(req.body)
    return applyDeliveryAppDays(req.tenantId, req.params.venueId, body.dates, { by: by(req) })
  })
}

const minusDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10) }

/**
 * Fills cash-up days from Deliveroo and Just Eat (the apply route, the one
 * Fill in button and the scheduled fill, services/reconRetrieve.js), through
 * fillReconDay(). A line with a figure that isn't known is left as it is and
 * listed in `waiting`, never filled with nought. With onlyWithSales (several
 * days at once, the scheduled fill) a day with no sales is left out, unless one
 * of its lines holds something: a sale cancelled since is put right.
 * Returns { filled, skipped, kept, waiting }.
 */
export async function applyDeliveryAppDays(tenantId, venueId, dates, { by: who = null, keepHandEdits = false, onlyWithSales = false } = {}) {
  const wanted = [...new Set(dates)].sort()
  const span = spanOf(wanted[0], wanted[wanted.length - 1])
  return withTenant(tenantId, async tx => {
    const { link, fields, days } = await venueDays(tx, tenantId, venueId, span)
    if (!fields.length) throw httpError(422, 'Nothing is mapped yet. Choose what fills each line in Cash-up settings > Deliveroo and Just Eat.')
    const today = tradingDayOf(new Date(), link.timezone, link.day_starts_at)
    const current = onlyWithSales ? await currentValues(tx, tenantId, venueId, wanted) : null
    const filled = [], skipped = [], kept = [], waiting = []
    for (const date of wanted) {
      const day = days[date]
      if (onlyWithSales && date > today) { skipped.push({ date, reason: 'not_yet' }); continue }
      const known = fields.filter(f => sumTerms(day, f.terms) != null)
      if (!known.length) { skipped.push({ date, reason: 'no_reading' }); continue }
      if (onlyWithSales && !known.some(f => current[date].values[f.key] || f.terms.some(t => termValue(day, t) !== 0))) { skipped.push({ date, reason: 'no_sales' }); continue }
      const r = await fillReconDay(tx, {
        tenantId, venueId, date, source: 'delivery_apps', by: who, keepHandEdits,
        fields: known.map(f => ({ group: f.group, id: f.id, source: f.source, amount: pounds(sumTerms(day, f.terms)) })),
      })
      if (r.skipped) { skipped.push({ date, reason: r.skipped }); continue }
      filled.push(date)
      for (const k of r.kept || []) kept.push({ date, ...k, name: fields.find(f => f.group === k.group && f.id === k.id)?.name ?? null })
      for (const f of fields) if (!known.includes(f)) waiting.push({ date, group: f.group, id: f.id, name: f.name })
    }
    return { filled, skipped, kept, waiting }
  })
}

// ── The address the other tool sends to ──────────────────────
// One address for every venue: the key says which. It is checked before the
// body is read, so nobody without a key makes us read anything.
const MAX_BODY = 4 * 1024 * 1024
const RULE_DAYS = 14

export async function deliveryAppsWebhookRoutes(app) {
  app.decorateRequest('deliveryLink', null)
  app.post('/webhooks/delivery-apps', {
    bodyLimit: MAX_BODY,
    config: { rateLimit: { max: 30, timeWindow: '1 minute', keyGenerator: req => 'delivery-apps:' + req.ip } },
    preParsing: async (req, reply, payload) => {
      const key = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || '').trim())?.[1]
      req.deliveryLink = key ? await linkOfKey(key) : null
      if (!req.deliveryLink) throw httpError(401, 'The key is missing, wrong, replaced or switched off. Send it as: Authorization: Bearer <key>')
      return payload
    },
  }, async req => takePush(req.deliveryLink, req.body, {
    log: req.log,
    // A rule on low reviews is for news: not for the older ones a first report brings.
    onReviews: rows => fireReviewRules(app, req.deliveryLink.tenant_id, rows.filter(r => r.review_date && Date.now() - new Date(r.review_date).getTime() < RULE_DAYS * 86_400_000), req.log)
      .catch(err => req.log.warn({ err: err?.message }, 'Review rules failed')),
  }))
}
