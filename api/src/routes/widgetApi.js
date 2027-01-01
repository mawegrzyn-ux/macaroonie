// src/routes/widgetApi.js
//
// Public booking-widget API. Mounted at /widget-api.
//
// No auth — these endpoints are called by the embeddable widget on
// tenant marketing sites (different origin, no JWT). Authorisation is
// venue-scoped: the venueId in the URL determines which tenant + venue
// the request operates on. Aggressive rate limit per IP.
//
// Routes:
//   GET    /openapi.json                                — OpenAPI spec for AI agents / ChatGPT Actions
//   GET    /venues/lookup?slug=                        — resolve site slug → venue list
//   GET    /venues/:venueId                            — public venue info + booking rules
//   GET    /venues/:venueId/deposit?time=&covers=      — what that party is asked for (deposit bands)
//   GET    /venues/:venueId/schedule-summary           — open days of week
//   GET    /venues/:venueId/slots?date=&covers=        — available slots (table-availability aware)
//   POST   /venues/:venueId/book                       — AI one-shot booking (no hold step)
//   POST   /venues/:venueId/holds                      — create a hold (widget multi-step flow)
//   DELETE /venues/:venueId/holds/:holdId              — cancel a hold
//   POST   /venues/:venueId/holds/:holdId/confirm      — confirm a free booking
//   POST   /venues/:venueId/holds/:holdId/deposit      — the deposit's payment form (Stripe, services/depositSvc.js)
//   POST   /venues/:venueId/holds/:holdId/deposit/confirm — paid: read back from Stripe, book it

import { z } from 'zod'
import { sql, withTenant, systemSql } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { broadcastBooking } from '../services/broadcastSvc.js'
import { env } from '../config/env.js'
import {
  allocateBestFit,
  assertAllocationFree,
  canWidgetDisplace,
  tryDisplaceCombo,
  assertPlaceAtVenue,
} from '../services/occupancySvc.js'
import { bookFromHold, afterNewBooking, widgetBooking } from '../services/holdBooking.js'
import {
  depositPublic, depositsOnline, loadDepositRule, startDeposit, confirmDeposit, cancelDepositIntent,
  depositAt, depositQuote,
} from '../services/depositSvc.js'
import { loadBusinessNames } from '../services/businessNamesSvc.js'
import { visitorOf } from '../middleware/auth.js'
import { bookingInstant, assertGuestSlot } from '../services/guestBookingSvc.js'

// The moves engine's 409 moves_changed (others' bookings changed as they
// were being moved) is worded for staff. A guest, and Pepper speaking to
// one, gets the route's own refusal instead, with the same code.
const inGuestWords = words => err => {
  if (err?.code === 'moves_changed') throw httpError(409, words, { code: 'moves_changed' })
  throw err
}

// A hold's start: the venue's clock with no zone (the reservations page
// sends the date, T, the listed slot time and :00), or an instant with Z or
// an offset (Pepper, the simulator). Read by bookingInstant().
const STARTS_AT_REFUSED = 'starts_at must be a real date and time: YYYY-MM-DDTHH:MM on the venue\'s clock, or an instant with Z or an offset'

const HoldBody = z.object({
  starts_at:     z.string().max(64),
  covers:        z.number().int().min(1).max(50),
  table_id:      z.string().uuid().nullable().optional(),
  combination_id: z.string().uuid().nullable().optional(),
  guest_name:    z.string().min(1).max(200),
  guest_email:   z.string().email().nullable().optional(),
  guest_phone:   z.string().min(1).max(50).nullable().optional(),
  guest_notes:   z.string().max(2000).nullable().optional(),
})

const DepositBody = z.object({
  guest_notes:   z.string().max(2000).nullable().optional(),
  // A card hold venue: the guest agreed to the policy words (wave 4).
  agreed:        z.boolean().optional(),
})
const DepositQuery = z.object({
  time:   z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  covers: z.coerce.number().int().min(1).max(99),
})
const DepositConfirmBody = z.object({
  payment_intent: z.string().regex(/^pi_[A-Za-z0-9_]{1,250}$/).optional(),
  // A card hold's SetupIntent (wave 4).
  setup_intent:   z.string().regex(/^seti_[A-Za-z0-9_]{1,250}$/).optional(),
}).refine(b => !!b.payment_intent !== !!b.setup_intent, { message: 'payment_intent or setup_intent' })

const ConfirmBody = z.object({
  guest_name:    z.string().min(1).max(200).optional(),
  guest_email:   z.string().email().nullable().optional(),
  guest_phone:   z.string().min(1).max(50).nullable().optional(),
  guest_notes:   z.string().max(2000).nullable().optional(),
  covers:        z.number().int().min(1).max(50).optional(),
})

// Used by the AI one-shot booking endpoint POST /venues/:venueId/book
const BookBody = z.object({
  date:        z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD'),
  time:        z.string().regex(/^\d{2}:\d{2}$/, 'time must be HH:MM in venue local time'),
  covers:      z.number().int().min(1).max(50),
  guest_name:  z.string().min(1).max(200),
  guest_email: z.string().email().nullable().optional(),
  guest_phone: z.string().max(50).nullable().optional(),
  notes:       z.string().max(2000).nullable().optional(),
})

async function resolveTenant(venueId) {
  const [venue] = await systemSql`
    SELECT v.id, v.tenant_id, v.name, v.timezone, v.currency
      FROM venues v
      JOIN tenants t ON t.id = v.tenant_id AND t.is_active = true
     WHERE v.id = ${venueId} AND v.is_active = true
     LIMIT 1
  `
  return venue ?? null
}

export default async function widgetApiRoutes(app) {
  // Tighter rate limit on widget endpoints — public, abuse-prone.
  app.addHook('onRequest', async (req, reply) => {
    // Allow embedding from anywhere — these are public booking pages.
    reply.header('Access-Control-Allow-Origin', '*')
    reply.header('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS')
    reply.header('Access-Control-Allow-Headers', 'Content-Type')
  })

  // Preflight
  app.options('/*', async (req, reply) => reply.code(204).send())

  // ── GET /openapi.json ───────────────────────────────────
  // Machine-readable API spec. Paste the URL into a ChatGPT Custom Action
  // or any OpenAPI-compatible AI tool. Server URL is derived from the
  // incoming Host header so it works on any tenant subdomain.
  app.get('/openapi.json', async (req) => {
    const host = req.headers.host || ('api.' + env.PUBLIC_ROOT_DOMAIN)
    const serverUrl = 'https://' + host + '/widget-api'
    return {
      openapi: '3.1.0',
      info: {
        title: 'Macaroonie Restaurant Booking API',
        version: '1.0.0',
        description:
          'Use this API to check restaurant availability and make table reservations on behalf of guests. ' +
          'Typical flow: (1) call /venues/lookup with the restaurant slug to get a venueId, ' +
          '(2) call /venues/{venueId}/schedule-summary to find open days, ' +
          '(3) call /venues/{venueId}/slots to get available times for the chosen date and party size, ' +
          '(4) confirm details with the guest, then (5) call /venues/{venueId}/book to complete the reservation.',
      },
      servers: [{ url: serverUrl, description: 'Booking API' }],
      paths: {
        '/venues/lookup': {
          get: {
            operationId: 'lookupVenue',
            summary: 'Find a venue by site slug',
            description:
              'Look up a restaurant by its site slug — the subdomain part of its macaroonie.com URL. ' +
              'For example, "hai" for hai.macaroonie.com. Returns the restaurant group\'s name, venue IDs, names, and party size limits. ' +
              'Call this first to get the venueId required by all other endpoints.',
            parameters: [
              {
                name: 'slug', in: 'query', required: true,
                description: 'Site slug, e.g. "hai" from hai.macaroonie.com',
                schema: { type: 'string' },
              },
            ],
            responses: {
              200: {
                description: 'Venue list for this site',
                content: { 'application/json': { schema: {
                  type: 'object',
                  properties: {
                    slug:      { type: 'string' },
                    site_name: { type: 'string', description: 'The restaurant group\'s name: its brand name, or its account name when it has none' },
                    venues: {
                      type: 'array',
                      items: { type: 'object', properties: {
                        id:         { type: 'string', description: 'venueId — use this in all other endpoints' },
                        name:       { type: 'string' },
                        timezone:   { type: 'string', description: 'IANA timezone, e.g. Europe/London' },
                        currency:   { type: 'string' },
                        min_covers: { type: 'integer', description: 'Minimum party size accepted' },
                        max_covers: { type: 'integer', description: 'Maximum party size accepted' },
                      }},
                    },
                  },
                }}},
              },
              404: { description: 'No venue found for this slug' },
            },
          },
        },
        '/venues/{venueId}/schedule-summary': {
          get: {
            operationId: 'getScheduleSummary',
            summary: 'Get open days of the week',
            description:
              'Returns which days of the week the venue is open and how many days ahead bookings are allowed. ' +
              'Use this to rule out closed days before loading individual slot lists.',
            parameters: [
              { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            ],
            responses: {
              200: {
                description: 'Schedule summary',
                content: { 'application/json': { schema: {
                  type: 'object',
                  properties: {
                    openDaysOfWeek:    { type: 'array', items: { type: 'integer' }, description: '0=Sunday … 6=Saturday' },
                    bookingWindowDays: { type: 'integer', description: 'How many days ahead bookings can be made' },
                  },
                }}},
              },
            },
          },
        },
        '/venues/{venueId}/slots': {
          get: {
            operationId: 'getAvailableSlots',
            summary: 'List available time slots for a date and party size',
            description:
              'Returns bookable time slots for the given date and number of guests. ' +
              'Only returns slots where a real table is physically free — no ghost availability. ' +
              'Use the returned slot_time values as the "time" field in /book.',
            parameters: [
              { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
              { name: 'date',   in: 'query', required: true,  description: 'YYYY-MM-DD in venue local time', schema: { type: 'string', example: '2026-06-01' } },
              { name: 'covers', in: 'query', required: true,  description: 'Number of guests',              schema: { type: 'integer', minimum: 1, maximum: 50 } },
            ],
            responses: {
              200: {
                description: 'Available slots',
                content: { 'application/json': { schema: {
                  type: 'array',
                  items: { type: 'object', properties: {
                    slot_time:       { type: 'string', description: 'HH:MM in venue local time — pass as "time" to /book' },
                    available:       { type: 'boolean' },
                    available_covers: { type: 'integer', nullable: true },
                  }},
                }}},
              },
            },
          },
        },
        '/venues/{venueId}/book': {
          post: {
            operationId: 'makeBooking',
            summary: 'Make a table reservation in one step',
            description:
              'Creates a confirmed booking and automatically assigns the best available table for the party size. ' +
              'Always confirm the booking details (date, time, covers, name) with the guest before calling this endpoint. ' +
              'Returns a short reference code and a manage URL the guest can use to modify or cancel.',
            parameters: [
              { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            ],
            requestBody: {
              required: true,
              content: { 'application/json': { schema: {
                type: 'object',
                required: ['date', 'time', 'covers', 'guest_name'],
                properties: {
                  date:        { type: 'string', description: 'YYYY-MM-DD', example: '2026-06-01' },
                  time:        { type: 'string', description: 'HH:MM in venue local time — use slot_time from /slots', example: '19:00' },
                  covers:      { type: 'integer', description: 'Number of guests', minimum: 1 },
                  guest_name:  { type: 'string', description: 'Full name of the lead guest' },
                  guest_email: { type: 'string', format: 'email', description: 'Email for confirmation (strongly recommended)', nullable: true },
                  guest_phone: { type: 'string', description: 'Phone number (optional)', nullable: true },
                  notes:       { type: 'string', description: 'Special requests, dietary needs, occasion (optional)', nullable: true },
                },
              }}},
            },
            responses: {
              201: {
                description: 'Booking confirmed',
                content: { 'application/json': { schema: {
                  type: 'object',
                  properties: {
                    booking_id: { type: 'string' },
                    reference:  { type: 'string', description: 'Short reference code, e.g. A1B2C3D4' },
                    status:     { type: 'string', enum: ['confirmed', 'unconfirmed'] },
                    venue:      { type: 'string' },
                    table:      { type: 'string' },
                    date:       { type: 'string' },
                    time:       { type: 'string' },
                    covers:     { type: 'integer' },
                    guest_name: { type: 'string' },
                    guest_email:{ type: 'string', nullable: true },
                    manage_url: { type: 'string', description: 'Guest uses this to view, modify or cancel' },
                    message:    { type: 'string', description: 'Human-readable confirmation to relay to the guest' },
                  },
                }}},
              },
              409: { description: 'No tables available for this time — ask the guest to choose a different slot' },
              422: { description: 'Validation error, booking cutoff passed, or deposit required' },
            },
          },
        },
      },
    }
  })

  // ── GET /venues/lookup?slug= ────────────────────────────
  // Cross-tenant lookup — system mode, so it can see all tenant sites
  // (same pattern as resolveTenant()); the group it finds is then read
  // inside its own tenant.
  app.get('/venues/lookup', async (req) => {
    const slug = String(req.query.slug || '').toLowerCase().trim()
    if (!slug) throw httpError(400, 'slug query parameter is required')

    const rows = await systemSql`
      SELECT v.id, v.name, v.timezone, v.currency, t.id AS tenant_id,
             br.min_covers, br.max_covers
        FROM tenant_site ts
        JOIN tenants     t  ON t.id  = ts.tenant_id  AND t.is_active = true
        JOIN venues      v  ON v.tenant_id = t.id    AND v.is_active = true
        LEFT JOIN booking_rules br ON br.venue_id = v.id
       WHERE ts.subdomain_slug = ${slug}
       ORDER BY v.name
    `
    if (!rows.length) throw httpError(404, 'No venue found for slug "' + slug + '"')

    // The whole site's name by the names rule (docs/BUSINESS_NAMES.md): the
    // Brand name, else the Account name. Never empty: the slug asked for
    // stands in only for a group with no name at all.
    const tenantId = rows[0].tenant_id
    const names = await withTenant(tenantId, tx => loadBusinessNames(tx, tenantId))

    return {
      slug,
      site_name: names?.website.name || slug,
      venues: rows.map(v => ({
        id:         v.id,
        name:       v.name,
        timezone:   v.timezone,
        currency:   v.currency,
        min_covers: v.min_covers ?? 1,
        max_covers: v.max_covers ?? 8,
      })),
    }
  })

  // ── GET /venues/:venueId ────────────────────────────────
  app.get('/venues/:venueId', async (req) => {
    const venue = await resolveTenant(req.params.venueId)
    if (!venue) throw httpError(404, 'Venue not found')

    // Theme + branding now come from tenant_site (one site per tenant);
    // per-venue website_config holds only location-page content. The name
    // is the names rule's website name for this venue (docs/BUSINESS_NAMES.md):
    // its own Site name while it uses its own look, else the Brand name, read
    // live (no Publish needed).
    const { extras, names } = await withTenant(venue.tenant_id, async tx => {
      const [extras] = await tx`
        SELECT br.slot_duration_mins, br.min_covers, br.max_covers,
               br.book_until_days, br.cutoff_before_mins, br.hold_ttl_secs,
               dr.requires_deposit, dr.deposit_type, dr.deposit_amount, dr.currency, dr.refund_hours_before, dr.bands,
               dr.collect, dr.cancel_charge_hours,
               ts.primary_colour, ts.secondary_colour, ts.font_family,
               ts.theme
          FROM venues v
          LEFT JOIN booking_rules br ON br.venue_id  = v.id
          LEFT JOIN deposit_rules dr ON dr.venue_id  = v.id
          LEFT JOIN tenant_site   ts ON ts.tenant_id = v.tenant_id
         WHERE v.id = ${venue.id} AND v.tenant_id = ${venue.tenant_id}
      `
      return { extras, names: await loadBusinessNames(tx, venue.tenant_id, { venueId: venue.id }) }
    })

    return {
      id:       venue.id,
      name:     venue.name,
      timezone: venue.timezone,
      currency: venue.currency,
      // Never empty: the venue's name stands in only for a group with no name at all.
      site_name: names?.website.name || venue.name,
      slot_duration_mins: extras?.slot_duration_mins ?? 90,
      min_covers:         extras?.min_covers ?? 1,
      max_covers:         extras?.max_covers ?? 8,
      booking_window_days: extras?.book_until_days ?? 30,
      hold_ttl_secs:       extras?.hold_ttl_secs ?? 300,
      requires_deposit:    !!extras?.requires_deposit,
      // deposit_rules.deposit_amount is in pounds, per booking or per cover.
      deposit_amount_pence: extras?.deposit_amount != null ? Math.round(Number(extras.deposit_amount) * 100) : null,
      deposit_type:         extras?.deposit_type || null,
      deposit_currency:     extras?.currency || venue.currency,
      // online: the group's Stripe account can take it now (else guests can't book here online).
      deposit: depositPublic(extras, extras?.requires_deposit ? await depositsOnline(venue.tenant_id) : false),
      // Theme: prefer explicit theme JSONB → primary colour → tenant default
      primary_colour: extras?.primary_colour || extras?.theme?.colors?.primary || '#2563eb',
      font_family:    extras?.font_family    || extras?.theme?.typography?.body_font || 'system-ui',
    }
  })

  // ── GET /venues/:venueId/deposit?time=HH:MM&covers=N ────
  // What a party of N at that time (the venue's clock) is asked for
  // (shared/deposits.js: bands by party size and by sitting): the widget's
  // details step, before the table is held. { pence, each_pence, type,
  // currency, refund_hours_before }; pence 0 = nothing.
  app.get('/venues/:venueId/deposit', async (req) => {
    const venue = await resolveTenant(req.params.venueId)
    if (!venue) throw httpError(404, 'Venue not found')
    const q = DepositQuery.parse(req.query)
    const rule = await withTenant(venue.tenant_id, tx => loadDepositRule(tx, venue.tenant_id, venue.id))
    return depositQuote(rule, q.covers, q.time)
  })

  // ── GET /venues/:venueId/schedule-summary ───────────────
  // Lightweight schedule shape so the widget calendar knows which
  // days-of-week the venue is open. The widget greys out closed
  // days BEFORE the user clicks, instead of greeting them with
  // "no service on this date" after a wasted slot fetch.
  //
  // Returns:
  //   { openDaysOfWeek: number[]  // ISO Sun=0..Sat=6
  //     bookingWindowDays: number // how far ahead bookings allowed
  //   }
  //
  // Computed from the venue's weekly template only — exception /
  // override schedules still work at slot-fetch time, but for the
  // calendar's at-a-glance view the weekly template is enough.
  app.get('/venues/:venueId/schedule-summary', async (req) => {
    const venue = await resolveTenant(req.params.venueId)
    if (!venue) throw httpError(404, 'Venue not found')

    const rows = await withTenant(venue.tenant_id, tx => tx`
      SELECT DISTINCT t.day_of_week
        FROM venue_schedule_templates t
        JOIN venue_sittings           s ON s.template_id = t.id
       WHERE t.venue_id = ${venue.id}
       ORDER BY t.day_of_week
    `)

    const [rules] = await withTenant(venue.tenant_id, tx => tx`
      SELECT book_until_days
        FROM booking_rules
       WHERE venue_id = ${venue.id}
       LIMIT 1
    `)

    return {
      openDaysOfWeek:    rows.map(r => r.day_of_week),
      bookingWindowDays: rules?.book_until_days ?? 30,
    }
  })

  // ── GET /venues/:venueId/slots ──────────────────────────
  // Mirrors the logic in the admin slots.js endpoint exactly:
  //   • individual-table availability (4 conflict types)
  //   • combination availability (all member tables free, 4 conflict types)
  //   • buffer_after_mins respected in the conflict window
  //   • doors_close filtering using the 3-level priority chain
  // A slot is available only when a real table OR combination is free.
  app.get('/venues/:venueId/slots', async (req) => {
    const venue = await resolveTenant(req.params.venueId)
    if (!venue) throw httpError(404, 'Venue not found')

    const date   = String(req.query.date || '')
    const covers = Math.max(1, Math.min(50, Number(req.query.covers) || 2))
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, 'Invalid date — expected YYYY-MM-DD')

    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: venue.timezone || 'UTC',
      hour: '2-digit', minute: '2-digit', hour12: false,
    })
    function toLocalHHMM(v) {
      if (!v) return null
      const d = v instanceof Date ? v : new Date(v)
      if (Number.isNaN(d.getTime())) return null
      return fmt.format(d)
    }

    return withTenant(venue.tenant_id, async tx => {
      const [rules] = await tx`
        SELECT slot_duration_mins, buffer_after_mins,
               allow_widget_bookings_after_doors_close
          FROM booking_rules WHERE venue_id = ${venue.id} LIMIT 1
      `
      const durationMins   = rules?.slot_duration_mins ?? 90
      const bufferMins     = rules?.buffer_after_mins  ?? 0
      const windowMins     = durationMins + bufferMins
      const allowPastDoors = rules?.allow_widget_bookings_after_doors_close ?? false

      // Single SQL query — correlated subqueries resolve table_id and
      // combination_id per slot, matching the admin /slots endpoint exactly.
      const rawSlots = await tx`
        SELECT
          s.slot_time,
          s.available,
          s.available_covers,
          s.reason,
          s.sitting_closes_at,
          s.sitting_doors_close,
          (
            SELECT t.id
              FROM tables t
             WHERE t.venue_id       = ${venue.id}
               AND t.is_active      = true
               AND t.is_unallocated = false
               AND t.max_covers    >= ${covers}
               AND t.min_covers    <= ${covers}
               AND table_is_free(
                     t.id,
                     s.slot_time,
                     s.slot_time + (${windowMins} || ' minutes')::interval,
                     NULL::uuid, NULL::uuid, false
                   )
             ORDER BY t.sort_order, t.label
             LIMIT 1
          ) AS table_id,
          (
            SELECT c.id
              FROM table_combinations c
             WHERE c.venue_id   = ${venue.id}
               AND c.is_active  = true
               AND c.max_covers >= ${covers}
               AND c.min_covers <= ${covers}
               AND combination_is_free(
                     c.id,
                     s.slot_time,
                     s.slot_time + (${windowMins} || ' minutes')::interval,
                     NULL::uuid, NULL::uuid, false
                   )
             ORDER BY c.max_covers
             LIMIT 1
          ) AS combination_id
        FROM get_available_slots(${venue.id}::uuid, ${date}::date, ${covers}::int) s
        ORDER BY s.slot_time
      `

      // A slot is bookable when sitting cap allows it AND either a table/combo
      // is free, or we can free a combo by moving unlocked bookings onto
      // other tables (same engine as confirm). Dry-run only — no writes.
      const available = []
      for (const s of rawSlots) {
        const sittingOk = s.available === true || s.reason === 'available'
        let tableId       = s.table_id ?? null
        let combinationId = tableId ? null : (s.combination_id ?? null)
        let free          = !!(tableId || combinationId)
        let reason        = sittingOk && !free ? 'no_table' : s.reason

        if (sittingOk && !free) {
          const windowEnd = new Date(new Date(s.slot_time).getTime() + windowMins * 60_000)
          const plan = await canWidgetDisplace(tx, venue.id, covers, s.slot_time, windowEnd)
          if (plan) {
            combinationId = plan.combinationId
            tableId       = null
            free          = true
            reason        = 'available'
          }
        }

        available.push({
          slot_time:        toLocalHHMM(s.slot_time),
          available:        sittingOk && free,
          available_covers: s.available_covers,
          table_id:         tableId,
          combination_id:   combinationId,
          reason,
        })
      }

      let filtered = available

      // Doors-close filtering — same 3-level priority chain as the admin endpoint.
      if (!allowPastDoors) {
        const dayOfWeek = new Date(date + 'T12:00:00Z').getUTCDay()
        let sittings = []

        const [exception] = await tx`
          SELECT id, is_closed FROM schedule_exceptions
           WHERE venue_id = ${venue.id}
             AND ${date}::date BETWEEN date_from AND date_to
           ORDER BY priority DESC, (date_to - date_from) ASC
           LIMIT 1
        `
        if (exception && !exception.is_closed) {
          const [excTemplate] = await tx`
            SELECT id FROM exception_day_templates
             WHERE exception_id = ${exception.id}
               AND day_of_week  = ${dayOfWeek}
               AND is_open      = true
          `
          if (excTemplate) {
            sittings = await tx`
              SELECT opens_at, closes_at, doors_close_time
                FROM exception_sittings WHERE template_id = ${excTemplate.id}
            `
          }
        }

        if (sittings.length === 0) {
          const [override] = await tx`
            SELECT id FROM schedule_date_overrides
             WHERE venue_id      = ${venue.id}
               AND override_date = ${date}::date
               AND is_open       = true
             LIMIT 1
          `
          if (override) {
            sittings = await tx`
              SELECT opens_at, closes_at, doors_close_time
                FROM override_sittings WHERE override_id = ${override.id}
            `
          }
        }

        if (sittings.length === 0) {
          sittings = await tx`
            SELECT s.opens_at, s.closes_at, s.doors_close_time
              FROM venue_sittings s
              JOIN venue_schedule_templates t ON t.id = s.template_id
             WHERE t.venue_id    = ${venue.id}
               AND t.day_of_week = ${dayOfWeek}
          `
        }

        if (sittings.some(s => s.doors_close_time)) {
          filtered = filtered.filter(slot => {
            const sitting = sittings.find(s => {
              const op = String(s.opens_at).slice(0, 5)
              const cl = String(s.closes_at).slice(0, 5)
              return slot.slot_time >= op && slot.slot_time < cl
            })
            if (!sitting?.doors_close_time) return true
            return slot.slot_time < String(sitting.doors_close_time).slice(0, 5)
          })
        }
      }

      return filtered
    })
  })

  // ── POST /venues/:venueId/book ─────────────────────────
  // One-shot booking for AI agents. Skips the hold → confirm two-step
  // flow. Atomically assigns a table and creates the booking in a
  // single transaction. Always confirm details with the guest before
  // calling this endpoint.
  app.post('/venues/:venueId/book', async (req, reply) => {
    const venue = await resolveTenant(req.params.venueId)
    if (!venue) throw httpError(404, 'Venue not found')
    const body = BookBody.parse(req.body)

    const { booking: bk, tableLabel, displaced } = await withTenant(venue.tenant_id, async tx => {
      const [rules] = await tx`
        SELECT slot_duration_mins, buffer_after_mins, min_covers, max_covers,
               cutoff_before_mins, enable_unconfirmed_flow
          FROM booking_rules
         WHERE venue_id = ${venue.id}
      `
      if (!rules) throw httpError(404, 'Venue booking rules not configured')
      if (body.covers < rules.min_covers || body.covers > rules.max_covers) {
        throw httpError(422, 'Covers must be between ' + rules.min_covers + ' and ' + rules.max_covers)
      }

      const [deposit] = await tx`SELECT requires_deposit FROM deposit_rules WHERE venue_id = ${venue.id}`
      if (deposit?.requires_deposit) {
        throw httpError(422, 'This venue requires a deposit — online payment not available through this channel')
      }

      // The venue's clock, whatever the API process's zone.
      const startsAt = await bookingInstant(tx, body.date + 'T' + body.time, venue.timezone)
      if (!startsAt) throw httpError(400, 'That date or time doesn\'t exist: date is YYYY-MM-DD and time HH:MM in venue local time')
      const endsAt    = new Date(startsAt.getTime() + rules.slot_duration_mins * 60_000)
      const windowEnd = new Date(startsAt.getTime() + (rules.slot_duration_mins + (rules.buffer_after_mins ?? 0)) * 60_000)

      const cutoffMs = rules.cutoff_before_mins * 60_000
      if (Date.now() > startsAt.getTime() - cutoffMs) {
        throw httpError(422, 'Booking cutoff has passed for this slot')
      }
      // A time of the guest grid with room for the party (a closed day,
      // 03:00 or past the book-ahead window is refused: items 381, 438).
      await assertGuestSlot(tx, {
        venueId: venue.id, timezone: venue.timezone, startsAt, covers: body.covers,
        words: 'That time can\'t be booked — please suggest an alternative slot to the guest',
      })

      // Auto-allocate: free table → free combo → move others to free a combo.
      const alloc = await allocateBestFit(tx, {
        venueId: venue.id,
        covers: body.covers,
        startsAt,
        windowEnd,
        allowDisplace: true,
      }).catch(inGuestWords('No tables available for this time — please suggest an alternative slot to the guest'))
      if (!alloc) {
        throw httpError(409, 'No tables available for this time — please suggest an alternative slot to the guest')
      }

      const initialStatus = rules.enable_unconfirmed_flow ? 'unconfirmed' : 'confirmed'

      const [booking] = await tx`
        INSERT INTO bookings
          (venue_id, table_id, combination_id, tenant_id, starts_at, ends_at, covers,
           guest_name, guest_email, guest_phone, guest_notes, status)
        VALUES
          (${venue.id}, ${alloc.tableId}, ${alloc.combinationId}, ${venue.tenant_id},
           ${startsAt.toISOString()}, ${endsAt.toISOString()}, ${body.covers},
           ${body.guest_name}, ${body.guest_email ?? null}, ${body.guest_phone ?? null},
           ${body.notes ?? null}, ${initialStatus}::booking_status)
        RETURNING *
      `
      return { booking, tableLabel: alloc.label, displaced: alloc.displaced }
    })

    const reference = bk.id.slice(0, 8).toUpperCase()
    const manageUrl = 'https://' + (req.headers.host || env.PUBLIC_ROOT_DOMAIN) +
                      '/manage/' + bk.manage_token

    // Customer record, emails, timeline (best effort).
    afterNewBooking(venue.tenant_id, bk, { ip: visitorOf(req) })
    for (const row of displaced || []) broadcastBooking('booking.updated', row)

    const dateLabel = new Intl.DateTimeFormat('en-GB', {
      timeZone: venue.timezone, dateStyle: 'full', timeStyle: 'short',
    }).format(new Date(bk.starts_at))

    return reply.code(201).send({
      booking_id:  bk.id,
      reference,
      status:      bk.status,
      venue:       venue.name,
      table:       tableLabel,
      date:        body.date,
      time:        body.time,
      covers:      bk.covers,
      guest_name:  bk.guest_name,
      guest_email: bk.guest_email,
      manage_url:  manageUrl,
      message:     'Booking confirmed! ' + bk.guest_name + ', your table is reserved for ' +
                   body.covers + ' at ' + venue.name + ' on ' + dateLabel +
                   '. Reference: ' + reference +
                   '. The guest can view or modify at: ' + manageUrl,
    })
  })

  // ── POST /venues/:venueId/holds ─────────────────────────
  app.post('/venues/:venueId/holds', async (req, reply) => {
    const venue = await resolveTenant(req.params.venueId)
    if (!venue) throw httpError(404, 'Venue not found')
    const body = HoldBody.parse(req.body)

    const holdResult = await withTenant(venue.tenant_id, async tx => {
      const startsAt = await bookingInstant(tx, body.starts_at, venue.timezone)
      if (!startsAt) throw httpError(400, STARTS_AT_REFUSED)

      const [rules] = await tx`
        SELECT slot_duration_mins, buffer_after_mins, hold_ttl_secs,
               min_covers, max_covers, cutoff_before_mins
          FROM booking_rules
         WHERE venue_id = ${venue.id}
      `
      if (!rules) throw httpError(404, 'Venue booking rules not configured')
      if (body.covers < rules.min_covers || body.covers > rules.max_covers) {
        throw httpError(422, `Covers must be between ${rules.min_covers} and ${rules.max_covers}`)
      }
      // A deposit venue: only when the deposit can be paid online, with an email for its receipt.
      if (depositAt(await loadDepositRule(tx, venue.tenant_id, venue.id), body.covers, startsAt, venue.timezone) > 0) {
        if (!await depositsOnline(venue.tenant_id)) {
          throw httpError(422, 'This restaurant can\'t take deposits online just now. Please call them to book.')
        }
        if (!body.guest_email) throw httpError(422, 'An email address is needed for the deposit receipt')
      }

      const endsAt     = new Date(startsAt.getTime() + rules.slot_duration_mins * 60_000)
      const windowEnd  = new Date(startsAt.getTime() + (rules.slot_duration_mins + (rules.buffer_after_mins ?? 0)) * 60_000)
      const expiresAt  = new Date(Date.now() + rules.hold_ttl_secs * 1_000)

      const cutoffMs = rules.cutoff_before_mins * 60_000
      if (Date.now() > startsAt.getTime() - cutoffMs) {
        throw httpError(422, 'Booking cutoff has passed for this slot')
      }
      // A time of the guest grid with room for the party, as the widget
      // lists them (items 381, 438). Tables are checked below: a time free
      // only if others move passes here.
      await assertGuestSlot(tx, {
        venueId: venue.id, timezone: venue.timezone, startsAt, covers: body.covers,
        words: 'That time can\'t be booked — please choose another slot',
      })

      let tableId          = body.table_id ?? null
      let combinationId    = body.combination_id ?? null
      let displaced        = []

      // A place the page (or anyone) named must be this venue's, switched
      // on and fit the party, before it is taken or anyone is moved (wave
      // 1): a hand-made request is refused in the guest's words.
      const firstTable = await assertPlaceAtVenue(tx, {
        tenantId: venue.tenant_id, venueId: venue.id,
        tableId: combinationId ? null : tableId, combinationId,
        covers: body.covers, tableFits: true,
        words: 'No tables available for this time — please choose another slot',
      })
      if (combinationId) tableId = null

      if (tableId) {
        await assertAllocationFree(tx, {
          tableId, combinationId: null, startsAt, endsAt: windowEnd, lock: true,
        })

      } else if (combinationId) {
        const comboFree = await tx`
          SELECT combination_is_free(
            ${combinationId}::uuid,
            ${startsAt.toISOString()}::timestamptz,
            ${windowEnd.toISOString()}::timestamptz,
            NULL::uuid, NULL::uuid, true
          ) AS free
        `
        if (comboFree[0]?.free) {
          tableId = firstTable
        } else {
          const disp = await tryDisplaceCombo(tx, venue.id, combinationId, startsAt, windowEnd, { covers: body.covers })
            .catch(inGuestWords('No tables available for this time — please choose another slot'))
          if (!disp) throw httpError(409, 'No tables available for this time — please choose another slot')
          tableId   = disp.tableId
          displaced = disp.displaced
        }

      } else {
        const alloc = await allocateBestFit(tx, {
          venueId: venue.id,
          covers: body.covers,
          startsAt,
          windowEnd,
          allowDisplace: true,
        }).catch(inGuestWords('No tables available for this time — please choose another slot'))
        if (!alloc) throw httpError(409, 'No tables available for this time — please choose another slot')
        tableId       = alloc.tableId
        combinationId = alloc.combinationId
        displaced     = alloc.displaced || []
      }

      if (!tableId) throw httpError(409, 'No tables available for this time — please choose another slot')

      const [newHold] = await tx`
        INSERT INTO booking_holds
          (venue_id, table_id, combination_id, tenant_id, starts_at, ends_at, covers,
           guest_name, guest_email, guest_phone, guest_notes, expires_at)
        VALUES
          (${venue.id}, ${tableId}, ${combinationId}, ${venue.tenant_id},
           ${startsAt.toISOString()}, ${endsAt.toISOString()}, ${body.covers},
           ${body.guest_name}, ${body.guest_email ?? null}, ${body.guest_phone ?? null},
           ${body.guest_notes ?? null}, ${expiresAt.toISOString()})
        RETURNING *
      `
      return { hold: newHold, displaced }
    })

    const { hold, displaced } = holdResult
    for (const row of displaced || []) broadcastBooking('booking.updated', row)

    return reply.code(201).send(hold)
  })

  // ── DELETE /venues/:venueId/holds/:holdId ───────────────
  app.delete('/venues/:venueId/holds/:holdId', async (req) => {
    const venue = await resolveTenant(req.params.venueId)
    if (!venue) throw httpError(404, 'Venue not found')

    const [gone] = await withTenant(venue.tenant_id, tx => tx`
      DELETE FROM booking_holds
       WHERE id = ${req.params.holdId} AND tenant_id = ${venue.tenant_id} AND venue_id = ${venue.id}
      RETURNING stripe_pi_id, stripe_si_id, stripe_account, stripe_livemode
    `)
    // A deposit started on it can't be paid any more (best effort, in its own
    // test or live mode: after the keys moved, logged in words).
    if (gone?.stripe_pi_id || gone?.stripe_si_id) {
      cancelDepositIntent(venue.tenant_id, gone)
        .then(r => { if (r?.words) req.log.info({ hold: req.params.holdId }, r.words) })
        .catch(() => {})
    }
    return { ok: true }
  })

  // ── POST /venues/:venueId/holds/:holdId/confirm ─────────
  // A free booking. Deposit venues book through .../deposit and .../deposit/confirm.
  app.post('/venues/:venueId/holds/:holdId/confirm', async (req, reply) => {
    const venue = await resolveTenant(req.params.venueId)
    if (!venue) throw httpError(404, 'Venue not found')
    const body = ConfirmBody.parse(req.body)

    const booking = await withTenant(venue.tenant_id, async tx => {
      const [h0] = await tx`
        SELECT covers, starts_at FROM booking_holds
         WHERE id = ${req.params.holdId} AND tenant_id = ${venue.tenant_id} AND venue_id = ${venue.id}
      `
      if (!h0) throw httpError(404, 'Hold not found or already used')
      if (depositAt(await loadDepositRule(tx, venue.tenant_id, venue.id), body.covers ?? h0.covers, h0.starts_at, venue.timezone) > 0) {
        throw httpError(422, 'This booking needs a deposit: pay it first')
      }

      // confirm_hold validates and locks
      const [result] = await tx`
        SELECT is_valid, reason FROM confirm_hold(${req.params.holdId}::uuid, ${venue.tenant_id}::uuid)
      `
      if (!result.is_valid) {
        const reasons = {
          hold_not_found: [404, 'Hold not found or already used'],
          hold_expired:   [422, 'Hold has expired — please start again'],
          slot_conflict:  [409, 'Slot just got taken — try another time'],
        }
        const [code, msg] = reasons[result.reason] ?? [409, 'Could not confirm booking']
        throw httpError(code, msg)
      }

      const [h] = await tx`SELECT * FROM booking_holds WHERE id = ${req.params.holdId} AND tenant_id = ${venue.tenant_id}`
      if (!h) throw httpError(404, 'Hold not found after confirmation')
      return bookFromHold(tx, h, {
        covers: body.covers, name: body.guest_name, email: body.guest_email,
        phone: body.guest_phone, notes: body.guest_notes,
      })
    })

    afterNewBooking(venue.tenant_id, booking, { ip: visitorOf(req) })
    return reply.code(201).send(widgetBooking(booking))
  })

  // ── POST /venues/:venueId/holds/:holdId/deposit ─────────
  // The deposit's payment form: what Stripe.js needs to show it on the
  // group's account. The hold then waits at least DEPOSIT_HOLD_SECS.
  // { paid: true } when this hold's deposit has already gone through.
  app.post('/venues/:venueId/holds/:holdId/deposit', async (req) => {
    const venue = await resolveTenant(req.params.venueId)
    if (!venue) throw httpError(404, 'Venue not found')
    const body = DepositBody.parse(req.body || {})
    return startDeposit({ tenantId: venue.tenant_id, venue, holdId: req.params.holdId, notes: body.guest_notes, agreed: !!body.agreed })
  })

  // ── POST /venues/:venueId/holds/:holdId/deposit/confirm ─
  // The guest paid (Stripe.js said so): the server reads the payment back
  // from Stripe and books it. 201 booked; 202 still being checked; 402 not
  // paid (the card's message); 409 paid but the table has gone, refunded.
  app.post('/venues/:venueId/holds/:holdId/deposit/confirm', async (req, reply) => {
    const venue = await resolveTenant(req.params.venueId)
    if (!venue) throw httpError(404, 'Venue not found')
    const body = DepositConfirmBody.parse(req.body || {})
    const res = await confirmDeposit({
      tenantId: venue.tenant_id, venueId: venue.id, holdId: req.params.holdId,
      paymentIntent: body.payment_intent, setupIntent: body.setup_intent ?? null,
    })
    if (res.status === 'booked') return reply.code(201).send(res.booking)
    // A card hold whose table went meanwhile: nothing was charged; pick again.
    if (res.gone) return reply.code(409).send({ error: res.message, refunded: true })
    if (res.status === 'pending') return reply.code(202).send({ status: 'pending' })
    if (res.status === 'refunded') return reply.code(409).send({ error: res.message, refunded: true })
    return reply.code(402).send({ error: res.message || 'The payment didn\'t go through. Please try again.' })
  })
}
