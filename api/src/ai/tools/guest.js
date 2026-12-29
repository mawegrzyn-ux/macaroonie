// src/ai/tools/guest.js
//
// Booking tools for guests: the public MCP connector (any AI app, every
// restaurant on the platform that has AI booking switched on) and the chat
// on a restaurant's own website (that restaurant only). Availability,
// holds and confirmations go through the public /widget-api routes, so an
// AI booking follows exactly the rules of the booking widget. Changing or
// cancelling needs the emailed code (src/ai/codes.js), then goes through
// services/guestBookingSvc.js, same as the guest's own manage page.
// find_dishes reads the menus guests are served (the live release of the
// menus shown to guests at the venue, through the menus area's
// loadMenuVersions()) with the one dish search (dishSearch.js).

import { z } from 'zod'
import { sql, systemSql, withTenant } from '../../config/db.js'
import { ToolError, callApi, audit, guestGroup } from '../context.js'
import { requestCode, verifyCode, bookingIdForKey, GENERIC_CODE_REPLY, ACCESS_KEY_MINUTES } from '../codes.js'
import {
  loadBookingById, canModify, canCancel, cancelBlockReason, rescheduleBooking, cancelBooking,
} from '../../services/guestBookingSvc.js'
import { loadOpeningHours } from '../../services/siteDataSvc.js'
import { businessNames } from '../../../../shared/businessNames.js'
import { guestManageOrigin } from '../../jobs/emailWorker.js'
import { loadMenuVersions } from '../../services/menuReleases.js'
import { loadMenuTimes } from '../../services/menuTimesSvc.js'
import { soldOutItemIds } from '../../services/soldOut.js'
import { menuTags } from '../../../../shared/menuTags.js'
import { timesLabel } from '../../../../shared/menuTimes.js'
import { isScheduled } from '../../../../shared/menuSchedule.js'
import { norm, sameName, money, dishOptions, matchDish, readWants, spicyTags, spiceChoice } from './dishSearch.js'
import {
  DateStr, TimeStr, PartySize, localParts, longDate, whenText, zonedInstant, reference,
  venueRules, checkBookableDate, nearestTimes, asTool,
} from './util.js'

const VenueId = z.string().uuid().describe('The restaurant\'s venue_id from find_restaurants')
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// What the names rule reads (shared/businessNames.js, docs/BUSINESS_NAMES.md),
// as columns of a venue row: the group's Account and Brand names and the
// location's own Site name with its own-look switch, read live (names don't
// wait for Publish). The group Site name is not one of them.
const NAME_COLUMNS = sql`
  t.name AS account_name, ts.brand_name,
  wc.site_name AS location_site_name, wc.use_brand_override AS location_own_look
`

// How many locations the group's website shows: its active venues, as the
// site counts them (siteDataSvc.js loads every active venue, and
// soleVenueOf() calls a site with one a single-location site).
const SITE_VENUES = sql`
  (SELECT count(*)::int FROM venues sv WHERE sv.tenant_id = v.tenant_id AND sv.is_active = true) AS site_venues
`

/** A venue row's names by the one rule: the group's Brand name, and the
 *  location's website name (its own Site name while it uses its own look). */
const namesOf = v => businessNames({
  account_name: v.account_name,
  brand_name:   v.brand_name,
  location:     { site_name: v.location_site_name, use_brand_override: v.location_own_look },
})

/** The names a guest tool gives for a venue: `brand`, and `website_name` only
 *  when the location goes by a name of its own ("One Thai Soho"). */
function guestNames(v) {
  const n = namesOf(v)
  return { brand: n.brand.name || null, ...(n.website.source === 'location' ? { website_name: n.website.name } : {}) }
}

/** A venue a guest tool may use: active, and either this site's own
 *  (website chat, WhatsApp) or on a tenant with AI booking switched on (MCP). */
async function guestVenue(ctx, venueId) {
  // System mode: a guest's venue can be any tenant's (MCP), checked below.
  const [v] = await systemSql`
    SELECT v.id, v.tenant_id, v.name, v.slug, v.timezone, ${NAME_COLUMNS}, ${SITE_VENUES},
           ts.subdomain_slug, ts.custom_domain, ts.custom_domain_verified, ts.is_published,
           COALESCE(s.guest_mcp_enabled, true) AS guest_mcp_enabled
      FROM venues v
      JOIN tenants t ON t.id = v.tenant_id AND t.is_active = true
      LEFT JOIN tenant_site ts    ON ts.tenant_id = v.tenant_id
      LEFT JOIN website_config wc ON wc.venue_id  = v.id AND wc.tenant_id = v.tenant_id
      LEFT JOIN ai_settings s     ON s.tenant_id  = v.tenant_id
     WHERE v.id = ${venueId} AND v.is_active = true
     LIMIT 1
  `
  const group = guestGroup(ctx)
  const allowed = v && (group ? v.tenant_id === group : v.guest_mcp_enabled)
  if (!allowed) throw new ToolError('Restaurant not found. Use find_restaurants to get a venue_id.', 404)
  ctx.touchedTenantId = v.tenant_id
  return v
}

// find_restaurants matches in two steps: SQL finds the venues whose own name,
// town or postcode, or any name the rule draws from, holds the words (at most
// SEARCH_ROWS); then only those whose venue name, Brand name or website name
// by the rule, town or postcode hold them are kept. So a group's Account name
// finds its venues only while it is their Brand name, and a location's own
// Site name only while its own look is on.
const SEARCH_ROWS = 200
const has = (text, words) => String(text ?? '').toLowerCase().includes(words)

/** The restaurant's page on the group's website. A site with one location
 *  has no location page (/locations/{slug} goes to the home page, the
 *  site renderer's soleVenueOf()): its link is the home page. */
function siteUrl(v) {
  if (!v.is_published) return null
  const origin = guestManageOrigin(v)
  return v.site_venues === 1 ? origin + '/' : origin + '/locations/' + v.slug
}

/** Available HH:MM times for a date and party size (widget rules). */
async function availableTimes(ctx, venue, rules, date, partySize) {
  const slots = await callApi(ctx, 'GET',
    `/widget-api/venues/${venue.id}/slots?date=${date}&covers=${partySize}`)
  const now = localParts(new Date(Date.now() + rules.cutoff_before_mins * 60_000), venue.timezone)
  return (slots || [])
    .filter(s => s.available && s.slot_time)
    .filter(s => date > now.date || s.slot_time >= now.time)
    .map(s => s.slot_time)
}

function checkPartySize(venue, rules, partySize) {
  if (partySize < rules.min_covers || partySize > rules.max_covers) {
    throw new ToolError(venue.name + ' takes online bookings for ' + rules.min_covers + ' to ' + rules.max_covers +
      ' people. For a bigger group, the guest should call the restaurant.', 422)
  }
}

/** What a guest sees of their booking. */
async function guestBookingView(booking) {
  const local = localParts(booking.starts_at, booking.venue_timezone)
  const cancelReason = cancelBlockReason(booking)
  return {
    reference:   reference(booking.id),
    restaurant:  booking.venue_name,
    venue_id:    booking.t_venue_id,
    date:        local.date,
    time:        local.time,
    when:        whenText(booking.starts_at, booking.venue_timezone),
    party_size:  booking.covers,
    guest_name:  booking.guest_name,
    guest_email: booking.guest_email,
    status:      booking.status,
    notes:       booking.guest_notes || null,
    can_change:  canModify(booking),
    can_cancel:  canCancel(booking),
    ...(cancelReason ? { cancel_note: cancelReason } : {}),
  }
}

const DIFFERENT_DAYS_AHEAD = 90

/**
 * The dates coming up when the weekly hours don't hold (a closure, a holiday's
 * own times, a one-off day), in words: the weekly hours alone said a
 * restaurant closed on New Year's Day was open.
 */
async function differentDays(tx, venue, today) {
  const span = (from, to) => longDate(from) + (to !== from ? ' to ' + longDate(to) : '')
  const periods = await tx`
    SELECT date_from::text AS from, date_to::text AS to, is_closed FROM schedule_exceptions
     WHERE venue_id = ${venue.id} AND tenant_id = ${venue.tenant_id}
       AND date_to >= ${today}::date AND date_from <= ${today}::date + ${DIFFERENT_DAYS_AHEAD}::int
     ORDER BY date_from, id`
  const days = await tx`
    SELECT o.override_date::text AS day, o.is_open,
           (SELECT string_agg(to_char(s.opens_at, 'HH24:MI') || '-' || to_char(s.closes_at, 'HH24:MI'), ', ' ORDER BY s.opens_at)
              FROM override_sittings s WHERE s.override_id = o.id) AS hours
      FROM schedule_date_overrides o
     WHERE o.venue_id = ${venue.id} AND o.tenant_id = ${venue.tenant_id}
       AND o.override_date >= ${today}::date AND o.override_date <= ${today}::date + ${DIFFERENT_DAYS_AHEAD}::int
     ORDER BY o.override_date`
  return [
    ...periods.map(p => ({ dates: span(p.from, p.to), hours: p.is_closed ? 'closed' : 'different times: check_availability has them' })),
    ...days.map(d => ({ dates: longDate(d.day), hours: d.is_open ? (d.hours || 'different times: check_availability has them') : 'closed' })),
  ]
}

async function bookingForKey(ctx, accessKey) {
  const id = await bookingIdForKey(accessKey, { tenantId: guestGroup(ctx) })
  const booking = await loadBookingById(id)
  if (!booking) throw new ToolError('Booking not found.', 404)
  ctx.touchedTenantId = booking.t_tenant_id
  return booking
}

/** A failed move, with the free times that day so the AI can offer them. */
async function withFreeTimes(ctx, err, booking, { date, time, party_size }) {
  if (!(err instanceof ToolError) || err.status >= 500) return err
  try {
    const venue = { id: booking.t_venue_id, tenant_id: booking.t_tenant_id, name: booking.venue_name, timezone: booking.venue_timezone }
    const rules = await venueRules(venue)
    const cur = localParts(booking.starts_at, venue.timezone)
    const times = await availableTimes(ctx, venue, rules, date || cur.date, party_size ?? booking.covers)
    const near = time ? nearestTimes(times, time) : times.slice(0, 8)
    return new ToolError(err.message + '. ' + (near.length ? 'Free times that day: ' + near.join(', ') + '.' : 'Nothing else is free that day.'), err.status)
  } catch {
    return err
  }
}

async function holdRow(venue, holdId) {
  const [h] = await withTenant(venue.tenant_id, tx => tx`
    SELECT id, starts_at, covers, guest_name, guest_email, guest_phone, expires_at
      FROM booking_holds
     WHERE id = ${holdId} AND venue_id = ${venue.id} AND tenant_id = ${venue.tenant_id}
  `)
  if (!h || new Date(h.expires_at).getTime() <= Date.now()) {
    throw new ToolError('That hold has expired or doesn\'t exist. Check availability and hold the table again.', 410)
  }
  return h
}


// ── The menu (find_dishes) ──────────────────────────────────

const MAX_DISHES = 25      // dishes a search gives back
const MAX_LISTED = 150     // dish names the menu overview lists
const MAX_SIDE = 15        // names in a side list (no allergen information, tagged spicy)
const DESC_CHARS = 200
const NO_ALLERGEN_INFO = 'no allergen information online: ask the restaurant'
// The fixed allergy line (decision 4): every answer that touches allergens carries it.
export const ALLERGY_NOTE =
  'From the allergen information on the restaurant\'s menu. Recipes and kitchens change: anyone with an allergy ' +
  'should tell the staff about it when they book and again when they order. Never say a dish is safe for an allergy.'
const LEVEL_WORDS = { contains: 'contains', may_contain: 'may_contain', removable: 'can_be_made_without' }

const clip = (t, n) => {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim()
  return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '...' : s
}

/**
 * What guests are served at a venue: the live release of each menu shown to
 * guests there (the venue's own menus and those for every venue), only the
 * sections shown everywhere (a section hidden on the website, or everywhere,
 * is left out), only the tags shown on menus (menuTags()), with the dishes
 * sold out there now and each menu's times.
 */
async function guestMenus(venue) {
  return withTenant(venue.tenant_id, async tx => {
    const menus = await loadMenuVersions(tx, venue.tenant_id, { venueId: venue.id, publishedOnly: true })
    const soldOut = new Set(await soldOutItemIds(tx, venue.tenant_id, venue.id))
    const times = await loadMenuTimes(tx, venue.tenant_id, venue.id)
    const tags = menuTags(menus[0]?.dietary_tags || [])
    const shown = new Set(tags.map(t => t.code))
    return {
      tags, soldOut,
      menus: menus.map(m => ({
        ...m,
        times: isScheduled(times[m.id]?.times) ? timesLabel(times[m.id].times) : (m.service_times || null),
        sections: (m.sections || [])
          .filter(sec => (sec.visibility || 'show') === 'show')
          .map(sec => ({
            ...sec,
            items: (sec.items || []).map(i => ({
              ...i,
              dietary: (i.dietary || []).filter(c => shown.has(c)),
              allergen_levels: Object.fromEntries(Object.entries(i.allergen_levels || {}).filter(([c]) => shown.has(c))),
            })),
          })),
      })),
    }
  })
}

/** A dish's allergens by level, in plain words, or null when it has none recorded. */
function allergensOf(tags, it) {
  const out = {}
  for (const code of it.dietary || []) {
    const t = tags.find(x => x.code === code)
    if (t?.kind !== 'allergen') continue
    const key = LEVEL_WORDS[it.allergen_levels?.[code] || 'contains'] || 'contains'
    ;(out[key] ||= []).push(t.label)
  }
  return Object.keys(out).length ? out : null
}

/** One dish as a guest tool gives it. */
function guestDish(tags, m, sec, it, hit, soldOut) {
  const dietary = (it.dietary || []).map(c => tags.find(t => t.code === c)).filter(t => t && t.kind !== 'allergen').map(t => t.label)
  const opts = dishOptions(it)
  const allergens = allergensOf(tags, it)
  const spice = spiceChoice(it)
  return {
    name: it.name,
    menu: m.name,
    section: sec.title,
    price: it.price_pence != null ? money(it.price_pence) : (opts.length ? 'by choice' : 'ask the restaurant'),
    ...(opts.length ? { choices: opts } : {}),
    ...(it.description ? { description: clip(it.description, DESC_CHARS) } : {}),
    ...(dietary.length ? { dietary } : {}),
    allergens: allergens || NO_ALLERGEN_INFO,
    ...(hit?.options?.length ? { matching_option: hit.options } : {}),
    ...(hit?.ask?.length ? { ask_for_it_without: hit.ask } : {}),
    ...(spice ? { spice_choice: spice } : {}),
    ...(soldOut.has(it.id) ? { sold_out: 'sold out at the moment' } : {}),
    ...(m.times ? { menu_times: m.times } : {}),
  }
}

/** The menu by a guest's words, among the menus served at the venue. */
function pickGuestMenu(menus, text) {
  const t = norm(text)
  const found = menus.filter(m => sameName(m.name, text)).concat(menus.filter(m => !sameName(m.name, text) && norm(m.name).includes(t)))
  if (found.length) return found[0]
  throw new ToolError('No menu called "' + clip(text, 60) + '" here. The menus: ' + (menus.map(m => m.name).join(', ') || 'none') + '.', 404)
}

export const guestTools = [
  {
    name: 'find_restaurants',
    title: 'Find restaurants',
    activity: 'Searched restaurants',
    description:
      'Search the restaurants that take bookings through this service, by name, area or postcode. ' +
      'Returns each restaurant\'s venue_id, which the other tools need.',
    input: z.object({
      query: z.string().max(100).optional().describe('Restaurant or brand name, town, or postcode (any part)'),
      limit: z.number().int().min(1).max(20).optional(),
    }),
    readOnly: true,
    async run(ctx, { query, limit = 10 }) {
      const q = (query || '').trim()
      if (ctx.channel === 'guest_mcp' && q.length < 2) {
        throw new ToolError('Give at least part of a restaurant name, town or postcode.', 422)
      }
      const words = q.toLowerCase(), compact = words.replace(/\s+/g, '')
      const like = '%' + words + '%'
      const group = guestGroup(ctx)
      const found = await systemSql`
        SELECT v.id, v.name, v.slug, v.timezone, v.tenant_id, ${NAME_COLUMNS}, ${SITE_VENUES},
               wc.address_line1, wc.city, wc.postcode, wc.phone,
               ts.subdomain_slug, ts.custom_domain, ts.custom_domain_verified, ts.is_published
          FROM venues v
          JOIN tenants t ON t.id = v.tenant_id AND t.is_active = true
          LEFT JOIN tenant_site ts    ON ts.tenant_id = v.tenant_id
          LEFT JOIN website_config wc ON wc.venue_id  = v.id AND wc.tenant_id = v.tenant_id
          LEFT JOIN ai_settings s     ON s.tenant_id  = v.tenant_id
         WHERE v.is_active = true
           AND EXISTS (SELECT 1 FROM booking_rules br WHERE br.venue_id = v.id)
           AND ${group
                 ? sql`v.tenant_id = ${group}`
                 : sql`COALESCE(s.guest_mcp_enabled, true)`}
           AND (${q === ''} OR lower(v.name) LIKE ${like}
                OR lower(COALESCE(ts.brand_name, '')) LIKE ${like}
                OR lower(t.name) LIKE ${like}
                OR lower(COALESCE(wc.site_name, ''))  LIKE ${like}
                OR lower(COALESCE(wc.city, ''))       LIKE ${like}
                OR lower(replace(COALESCE(wc.postcode, ''), ' ', '')) LIKE ${'%' + compact + '%'})
         ORDER BY v.name, v.id
         LIMIT ${SEARCH_ROWS}
      `
      const rows = found.map(v => ({ v, names: guestNames(v) }))
        .filter(({ v, names }) => q === '' ||
          [v.name, names.brand, names.website_name, v.city].some(t => has(t, words)) ||
          has(String(v.postcode ?? '').replace(/\s+/g, ''), compact))
        .slice(0, limit)
      return {
        restaurants: rows.map(({ v, names }) => ({
          venue_id: v.id,
          name:     v.name,
          ...names,
          address:  [v.address_line1, v.city, v.postcode].filter(Boolean).join(', ') || null,
          phone:    v.phone || null,
          website:  siteUrl(v),
        })),
        ...(rows.length ? {} : { message: 'No restaurants matched. Try another name, town or postcode.' }),
      }
    },
  },

  {
    name: 'get_restaurant',
    title: 'Restaurant details',
    activity: 'Looked up the restaurant',
    description:
      'Details for one restaurant: address, phone, opening hours with the dates that differ (closed days, holidays), party sizes taken online, how far ahead ' +
      'it takes bookings, and today\'s date there (use it to work out dates like "tomorrow" or "Friday").',
    input: z.object({ venue_id: VenueId }),
    readOnly: true,
    async run(ctx, { venue_id }) {
      const venue = await guestVenue(ctx, venue_id)
      const rules = await venueRules(venue)
      const today = localParts(new Date(), venue.timezone)
      const { cfg, hours, different, ordering } = await withTenant(venue.tenant_id, async tx => {
        const [cfg] = await tx`
          SELECT id, address_line1, address_line2, city, postcode, phone, email, opening_hours_source
            FROM website_config WHERE venue_id = ${venue.id} AND tenant_id = ${venue.tenant_id}
        `
        const hours = await loadOpeningHours(tx, venue.id, cfg)
        const different = await differentDays(tx, venue, today.date)
        const [ordering] = await tx`
          SELECT 1 FROM ordering_settings WHERE venue_id = ${venue.id} AND tenant_id = ${venue.tenant_id} AND is_enabled = true`
        return { cfg, hours, different, ordering }
      })
      const site = siteUrl(venue)
      const byDay = DAYS.map((name, i) => {
        const rows = (hours || []).filter(h => Number(h.day_of_week) === i && !h.is_closed && h.opens_at)
        return { day: name, hours: rows.length ? rows.map(h => h.opens_at + '-' + h.closes_at).join(', ') : 'closed' }
      })
      return {
        venue_id:      venue.id,
        name:          venue.name,
        ...guestNames(venue),
        address:       [cfg?.address_line1, cfg?.address_line2, cfg?.city, cfg?.postcode].filter(Boolean).join(', ') || null,
        phone:         cfg?.phone || null,
        email:         cfg?.email || null,
        website:       site,
        ...(site && ordering ? { order_food_online: site.replace(/\/$/, '') + '/order' } : {}),
        timezone:      venue.timezone,
        today:         today.date + ' (' + today.weekday + ')',
        time_now:      today.time,
        opening_hours: hours?.length ? byDay : 'not known: the guest should ask the restaurant',
        ...(different.length ? {
          different_days: different,
          different_days_note: 'On these dates the times above don\'t hold. Always check them before saying whether the restaurant is open on a date.',
        } : {}),
        party_size:    { min: rules.min_covers, max: rules.max_covers },
        books_up_to_days_ahead: rules.book_until_days,
        booking_length_minutes: rules.slot_duration_mins,
        online_booking: rules.requires_deposit
          ? 'This restaurant takes a deposit, which can\'t be paid here. The guest should book on the restaurant\'s website or by phone.'
          : (rules.configured ? 'available' : 'not set up'),
      }
    },
  },

  {
    name: 'find_dishes',
    title: 'Find dishes',
    activity: 'Searched the menus',
    description:
      'The restaurant\'s menu as guests are served it: dishes with prices, choices, dietary tags and allergens. Use it ' +
      'for every question about the menu, dietary needs or allergies. search: words in a dish\'s name, description or ' +
      'choices (e.g. "tofu" finds a curry with a tofu choice, named in matching_option); dietary: wishes such as ' +
      '"vegan", "vegetarian", "gluten free"; avoid: allergens such as "peanuts", "milk"; mild: true leaves out dishes ' +
      'marked spicy; menu: one menu by name. With none of these it lists the menus with their sections and dishes. ' +
      'Allergens come only from the menu\'s allergen tags.',
    input: z.object({
      venue_id: VenueId,
      search:   z.string().max(200).optional().describe('Words to look for, e.g. "tofu", "pad thai", "curry"'),
      dietary:  z.array(z.string().min(1).max(60)).max(6).optional().describe('Dietary wishes, e.g. ["vegan"] or ["vegetarian", "gluten free"]'),
      avoid:    z.array(z.string().min(1).max(60)).max(14).optional().describe('Allergens to avoid, e.g. ["peanuts", "milk"]'),
      mild:     z.boolean().optional().describe('true: leave out dishes marked spicy'),
      menu:     z.string().max(200).optional().describe('Only this menu (its name)'),
    }),
    readOnly: true,
    async run(ctx, input) {
      const venue = await guestVenue(ctx, input.venue_id)
      const { tags, soldOut, menus: served } = await guestMenus(venue)
      if (!served.length) {
        return {
          restaurant: venue.name, dishes: [],
          message: 'The menu isn\'t online for this restaurant. The guest can ask the restaurant.',
          note_on_allergens: ALLERGY_NOTE,
        }
      }
      const menus = input.menu ? [pickGuestMenu(served, input.menu)] : served
      const words = norm(input.search || '').split(' ').filter(Boolean)
      const wants = readWants(tags, input.dietary || [], input.avoid || [])
      const spicy = spicyTags(tags)
      const tagWords = {
        dietary: tags.filter(t => t.kind !== 'allergen').map(t => t.label),
        allergens: tags.filter(t => t.kind === 'allergen').map(t => t.label),
      }
      // A filter never goes quietly: words that name no tag are said, and nothing is searched.
      if (wants.unknown.length) {
        return {
          restaurant: venue.name, dishes: [],
          not_understood: wants.unknown,
          tags_on_this_menu: tagWords,
          message: 'These words don\'t match a tag on this restaurant\'s menu: ' + wants.unknown.join(', ') +
            '. Ask the guest what they mean, or search again with the tags the menu has. Nothing was searched.',
          note_on_allergens: ALLERGY_NOTE,
        }
      }
      if (input.mild && !spicy.length) {
        return {
          restaurant: venue.name, dishes: [],
          not_understood: ['mild'],
          tags_on_this_menu: tagWords,
          message: 'This menu has no spicy tag, so how hot a dish is can\'t be told from the menu. The guest can ask the ' +
            'restaurant. Search again without mild to see the dishes.',
          note_on_allergens: ALLERGY_NOTE,
        }
      }

      // No filter: the menus with their sections and dishes.
      if (!words.length && !wants.has.length && !wants.free.length && !input.mild) {
        let listed = 0
        const out = menus.map(m => ({
          menu: m.name,
          ...(m.times ? { times: m.times } : {}),
          sections: m.sections.map(sec => ({
            section: sec.title,
            dishes: sec.items.filter(() => listed++ < MAX_LISTED).map(i => i.name + (soldOut.has(i.id) ? ' (sold out at the moment)' : '')),
          })).filter(sec => sec.dishes.length),
        }))
        return {
          restaurant: venue.name,
          menus: out,
          ...(listed > MAX_LISTED ? { note: 'Only the first ' + MAX_LISTED + ' dishes are listed. Search, or name a menu, to narrow it down.' } : {}),
          tags_on_this_menu: tagWords,
          note_on_allergens: ALLERGY_NOTE,
        }
      }

      const venueHasAllergens = served.some(m => m.sections.some(sec => sec.items.some(i => allergensOf(tags, i))))
      if (wants.free.length && !venueHasAllergens) {
        return {
          restaurant: venue.name, dishes: [],
          allergen_information: NO_ALLERGEN_INFO,
          message: 'This restaurant\'s menu online carries no allergen information, so no dish can be said to be free from ' +
            wants.free.map(t => t.label).join(', ') + '. The guest should ask the restaurant.',
          note_on_allergens: ALLERGY_NOTE,
        }
      }

      const filtered = wants.has.length > 0 || wants.free.length > 0 || !!input.mild
      const hits = [], noInfo = [], spicyLeft = []
      for (const m of menus) {
        for (const sec of m.sections) {
          for (const it of sec.items) {
            // A meal deal is made of other dishes: it answers no dietary or allergen question itself.
            if (filtered && it.kind === 'combo') continue
            // A dietary wish is met by any of its tags (vegetarian: a vegan dish too).
            const dietOk = wants.has.every(alts => alts.some(t => (it.dietary || []).includes(t.code)))
            if (!dietOk) continue
            const hit = matchDish(it, sec, m, { words, free: wants.free, foodOnly: filtered })
            if (!hit) continue
            if (wants.free.length && !allergensOf(tags, it)) { noInfo.push(it.name); continue }
            if (input.mild && spicy.some(t => (it.dietary || []).includes(t.code))) {
              if (spiceChoice(it)) spicyLeft.push(it.name + ' (' + spiceChoice(it) + ')')
              continue
            }
            hits.push(guestDish(tags, m, sec, it, hit, soldOut))
          }
        }
      }
      const said = [
        ...(wants.has.length ? ['dietary: ' + wants.has.map(alts => alts.map(t => t.label).join(' or ')).join(', ')] : []),
        ...(wants.free.length ? ['avoiding: ' + wants.free.map(t => t.label).join(', ')] : []),
        ...(input.mild ? ['not marked ' + spicy.map(t => t.label).join(' or ')] : []),
      ]
      return {
        restaurant: venue.name,
        ...(said.length ? { read_as: said.join('; ') } : {}),
        matched: hits.length,
        dishes: hits.slice(0, MAX_DISHES),
        ...(hits.length > MAX_DISHES ? { note: 'Only the first ' + MAX_DISHES + ' are shown. Narrow the search to see the rest.' } : {}),
        ...(hits.length ? {} : { message: 'No dish on the menu matched. Try other words, or fewer wishes.' }),
        ...(noInfo.length ? {
          no_allergen_information: noInfo.slice(0, MAX_SIDE),
          no_allergen_information_note: 'These dishes have no allergen information online, so they are not counted as free ' +
            'from anything: the guest should ask the restaurant.',
        } : {}),
        ...(spicyLeft.length ? {
          marked_spicy_with_a_spice_choice: spicyLeft.slice(0, MAX_SIDE),
          spice_note: 'Left out as marked spicy, but they offer a spice choice: the guest can ask whether they can be made mild.',
        } : {}),
        note_on_allergens: ALLERGY_NOTE,
      }
    },
  },

  {
    name: 'check_availability',
    title: 'Check availability',
    activity: 'Checked availability',
    description:
      'Times a table is free at a restaurant on a date for a party size. Give `time` to check one time; ' +
      'if it is taken, the nearest free times come back instead.',
    input: z.object({
      venue_id:   VenueId,
      date:       DateStr.describe('YYYY-MM-DD'),
      party_size: PartySize.describe('Number of people'),
      time:       TimeStr.optional().describe('HH:MM, 24-hour, restaurant local time'),
    }),
    readOnly: true,
    async run(ctx, { venue_id, date, party_size, time }) {
      const venue = await guestVenue(ctx, venue_id)
      const rules = await venueRules(venue)
      checkPartySize(venue, rules, party_size)
      checkBookableDate(date, venue, rules)
      const times = await availableTimes(ctx, venue, rules, date, party_size)
      const base = { restaurant: venue.name, date, day: longDate(date), party_size }
      if (!times.length) {
        return { ...base, available_times: [], message: 'No tables free that day for ' + party_size + '. Try another date.' }
      }
      if (time) {
        const ok = times.includes(time)
        return {
          ...base, time, available: ok,
          ...(ok ? {} : { nearest_free_times: nearestTimes(times, time) }),
        }
      }
      return { ...base, available_times: times }
    },
  },

  {
    name: 'hold_table',
    class: 'reversible',
    title: 'Hold a table',
    activity: 'Held a table',
    description:
      'Holds a free table for a few minutes while the guest checks the details. Needs the guest\'s name and email ' +
      '(the confirmation goes there). Then read the details back to the guest and, once they say yes, call ' +
      'confirm_booking with the hold_id before it expires. Call release_hold if they change their mind.',
    input: z.object({
      venue_id:    VenueId,
      date:        DateStr.describe('YYYY-MM-DD'),
      time:        TimeStr.describe('HH:MM, 24-hour, restaurant local time'),
      party_size:  PartySize,
      guest_name:  z.string().min(1).max(200),
      guest_email: z.string().email(),
      guest_phone: z.string().min(5).max(50).optional(),
    }),
    async run(ctx, input) {
      const venue = await guestVenue(ctx, input.venue_id)
      const rules = await venueRules(venue)
      if (rules.requires_deposit) {
        throw new ToolError(venue.name + ' takes a deposit, which can\'t be paid here. Book on their website or by phone.', 422)
      }
      checkPartySize(venue, rules, input.party_size)
      checkBookableDate(input.date, venue, rules)
      const times = await availableTimes(ctx, venue, rules, input.date, input.party_size)
      if (!times.includes(input.time)) {
        throw new ToolError(input.time + ' isn\'t free for ' + input.party_size + ' on ' + longDate(input.date) + '. ' +
          (times.length ? 'Nearest free times: ' + nearestTimes(times, input.time).join(', ') + '.' : 'Nothing is free that day.'), 409)
      }
      const startsAt = await zonedInstant(input.date, input.time, venue.timezone)
      const hold = await callApi(ctx, 'POST', `/widget-api/venues/${venue.id}/holds`, {
        body: {
          starts_at:   startsAt.toISOString(),
          covers:      input.party_size,
          guest_name:  input.guest_name,
          guest_email: input.guest_email,
          guest_phone: ctx.guestPhone ?? input.guest_phone ?? null,
        },
      })
      const minutes = Math.max(1, Math.round((new Date(hold.expires_at).getTime() - Date.now()) / 60_000))
      return {
        hold_id:     hold.id,
        venue_id:    venue.id,
        restaurant:  venue.name,
        date:        input.date,
        time:        input.time,
        when:        whenText(startsAt, venue.timezone),
        party_size:  input.party_size,
        guest_name:  input.guest_name,
        guest_email: input.guest_email,
        ...(ctx.guestPhone ?? input.guest_phone ? { guest_phone: ctx.guestPhone ?? input.guest_phone } : {}),
        expires_in_minutes: minutes,
        next_step: 'Read these details back to the guest and ask them to confirm. When they say yes, call confirm_booking with this hold_id within ' + minutes + ' minutes.',
      }
    },
  },

  {
    name: 'confirm_booking',
    class: 'consequential',
    title: 'Confirm a booking',
    description:
      'Turns a held table into a booking. Only call this after the guest has said yes to the details. ' +
      'Add any notes the guest gave (allergies, occasion, high chair). Returns the booking reference.',
    input: z.object({
      venue_id: VenueId,
      hold_id:  z.string().uuid(),
      notes:    z.string().max(1000).optional().describe('Notes for the restaurant from the guest'),
    }),
    confirm: true,
    async describe(ctx, { venue_id, hold_id, notes }) {
      const venue = await guestVenue(ctx, venue_id)
      const h = await holdRow(venue, hold_id)
      return {
        title: 'Book this table?',
        lines: [
          venue.name,
          whenText(h.starts_at, venue.timezone),
          h.covers + (h.covers === 1 ? ' person' : ' people'),
          h.guest_name + (h.guest_email ? ' (' + h.guest_email + ')' : ''),
          ...(notes ? ['Notes: ' + notes] : []),
        ],
        confirmLabel: 'Confirm booking',
        expiresAt: h.expires_at,
      }
    },
    async run(ctx, { venue_id, hold_id, notes }) {
      const venue = await guestVenue(ctx, venue_id)
      await holdRow(venue, hold_id)
      let bk
      try {
        bk = await callApi(ctx, 'POST', `/widget-api/venues/${venue.id}/holds/${hold_id}/confirm`, {
          body: { guest_notes: notes ?? null },
        })
      } catch (err) {
        await audit(ctx, { tenantId: venue.tenant_id, tool: 'confirm_booking', input: { venue_id, hold_id }, ok: false, result: { error: err.message } })
        throw err
      }
      await withTenant(venue.tenant_id, tx => tx`
        UPDATE bookings SET source = ${ctx.channel} WHERE id = ${bk.id} AND tenant_id = ${venue.tenant_id}
      `)
      const result = {
        reference:   bk.reference,
        status:      bk.status,
        restaurant:  venue.name,
        when:        whenText(bk.starts_at, venue.timezone),
        party_size:  bk.covers,
        guest_name:  bk.guest_name,
        guest_email: bk.guest_email,
        message:
          'Booked. Reference ' + bk.reference + '. A confirmation email is on its way to ' + bk.guest_email + '. ' +
          (bk.status === 'unconfirmed' ? 'The restaurant may call to confirm. ' : '') +
          'To change or cancel later, the guest needs this reference and their email.',
      }
      await audit(ctx, { tenantId: venue.tenant_id, tool: 'confirm_booking', input: { venue_id, hold_id }, ok: true, result, bookingId: bk.id })
      return result
    },
  },

  {
    name: 'release_hold',
    class: 'reversible',
    title: 'Release a held table',
    activity: 'Released the table',
    description: 'Lets go of a held table when the guest doesn\'t want it after all.',
    input: z.object({ venue_id: VenueId, hold_id: z.string().uuid() }),
    async run(ctx, { venue_id, hold_id }) {
      const venue = await guestVenue(ctx, venue_id)
      await callApi(ctx, 'DELETE', `/widget-api/venues/${venue.id}/holds/${hold_id}`)
      return { released: true }
    },
  },

  {
    name: 'request_booking_code',
    class: 'reversible',
    title: 'Email a booking code',
    activity: 'Emailed a code',
    description:
      'First step to look at, change or cancel an existing booking: emails a 6-digit code to the guest. ' +
      'Needs the booking reference (8 characters, from the confirmation email) and the email the booking was made with.',
    input: z.object({
      reference: z.string().min(6).max(12).describe('Booking reference, e.g. 3F9A12BC'),
      email:     z.string().email(),
    }),
    async run(ctx, { reference: ref, email }) {
      const booking = await requestCode({
        reference: ref, email,
        tenantId: guestGroup(ctx),
        guestMcp: ctx.channel === 'guest_mcp',
        log: ctx.log,
      })
      if (booking) {
        ctx.touchedTenantId = booking.tenant_id
        await audit(ctx, { tenantId: booking.tenant_id, tool: 'request_booking_code', input: { reference: ref }, ok: true, bookingId: booking.id })
      }
      return { message: GENERIC_CODE_REPLY }
    },
  },

  {
    name: 'verify_booking_code',
    class: 'reversible',
    title: 'Check a booking code',
    activity: 'Checked the code',
    description:
      'Checks the 6-digit code the guest received. Returns an access_key for that booking (valid ' + ACCESS_KEY_MINUTES +
      ' minutes) and the booking details. Pass the access_key to change_booking or cancel_booking.',
    input: z.object({
      reference: z.string().min(6).max(12),
      email:     z.string().email(),
      code:      z.string().min(6).max(10).describe('The 6-digit code from the email'),
    }),
    async run(ctx, { reference: ref, email, code }) {
      const { accessKey, bookingId, tenantId } = await verifyCode({
        reference: ref, email, code,
        tenantId: guestGroup(ctx),
        guestMcp: ctx.channel === 'guest_mcp',
      })
      ctx.touchedTenantId = tenantId
      const booking = await loadBookingById(bookingId)
      return { access_key: accessKey, valid_for_minutes: ACCESS_KEY_MINUTES, booking: await guestBookingView(booking) }
    },
  },

  {
    name: 'get_booking',
    title: 'Booking details',
    activity: 'Looked up the booking',
    description: 'The details of a booking the guest has unlocked with verify_booking_code.',
    input: z.object({ access_key: z.string() }),
    readOnly: true,
    async run(ctx, { access_key }) {
      return guestBookingView(await bookingForKey(ctx, access_key))
    },
  },

  {
    name: 'change_booking',
    class: 'consequential',
    title: 'Change a booking',
    description:
      'Moves an unlocked booking to another date, time or party size (give only what changes; times are ' +
      'restaurant local). Check availability first. Only call this after the guest has agreed to the change.',
    input: z.object({
      access_key: z.string(),
      date:       DateStr.optional(),
      time:       TimeStr.optional(),
      party_size: PartySize.optional(),
    }),
    confirm: true,
    async describe(ctx, { access_key, date, time, party_size }) {
      const b = await bookingForKey(ctx, access_key)
      const cur = localParts(b.starts_at, b.venue_timezone)
      const newDate = date || cur.date
      const newTime = time || cur.time
      return {
        title: 'Change this booking?',
        lines: [
          b.venue_name + ', reference ' + reference(b.id),
          'Now: ' + whenText(b.starts_at, b.venue_timezone) + ', ' + b.covers + ' people',
          'New: ' + longDate(newDate) + ' at ' + newTime + ', ' + (party_size ?? b.covers) + ' people',
        ],
        confirmLabel: 'Change booking',
      }
    },
    async run(ctx, { access_key, date, time, party_size }) {
      const booking = await bookingForKey(ctx, access_key)
      if (!canModify(booking)) {
        throw new ToolError(booking.allow_guest_modify === false
          ? booking.venue_name + ' doesn\'t allow changing bookings online. The guest should call the restaurant.'
          : 'This booking is ' + booking.status.replace('_', ' ') + ' and can\'t be changed.', 422)
      }
      const input = { reference: reference(booking.id), date, time, party_size }
      try {
        await asTool(() => rescheduleBooking(booking, { date, time, covers: party_size }))
      } catch (err) {
        await audit(ctx, { tenantId: booking.t_tenant_id, tool: 'change_booking', input, ok: false, result: { error: err.message }, bookingId: booking.id })
        throw await withFreeTimes(ctx, err, booking, { date, time, party_size })
      }
      const view = await guestBookingView(await loadBookingById(booking.id))
      await audit(ctx, { tenantId: booking.t_tenant_id, tool: 'change_booking', input, ok: true, result: view, bookingId: booking.id })
      return { ...view, message: 'Changed. The guest will get an email with the new details.' }
    },
  },

  {
    name: 'cancel_booking',
    class: 'consequential',
    title: 'Cancel a booking',
    description: 'Cancels an unlocked booking. Only call this after the guest has clearly said to cancel.',
    input: z.object({ access_key: z.string() }),
    confirm: true,
    destructive: true,
    async describe(ctx, { access_key }) {
      const b = await bookingForKey(ctx, access_key)
      return {
        title: 'Cancel this booking?',
        lines: [b.venue_name + ', reference ' + reference(b.id), whenText(b.starts_at, b.venue_timezone) + ', ' + b.covers + ' people'],
        confirmLabel: 'Cancel booking',
        destructive: true,
      }
    },
    async run(ctx, { access_key }) {
      const booking = await bookingForKey(ctx, access_key)
      const reason = cancelBlockReason(booking)
      if (reason) throw new ToolError(reason, 422)
      await cancelBooking(booking)
      await audit(ctx, { tenantId: booking.t_tenant_id, tool: 'cancel_booking', input: { reference: reference(booking.id) }, ok: true, bookingId: booking.id })
      return { reference: reference(booking.id), status: 'cancelled', message: 'Cancelled. The guest will get an email to confirm.' }
    },
  },
]
