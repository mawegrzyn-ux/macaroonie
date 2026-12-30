// src/services/signageSvc.js
//
// What a venue gives the signage parts that fill themselves in, the messages over
// its screens and the record of what was shown (docs/SIGNAGE.md; the rules are in
// shared/signage.js).
//
//   venueInfo(tx, tenantId, venueId)     name, address, addresses for QR codes, opening
//       times with the days that differ, approved reviews and running offers: only what
//       guests can read on the group's website anyway
//   screenMessages(tx, tenantId, { venueId, place })   on a screen now
//   endOfDay(tx, tenantId, venueId, now)   when "the rest of today" is over
//   savePlays(tx, screen, run, rows)     a screen's own count, sent as often as it likes

import { loadOpeningHours } from './siteDataSvc.js'
import { specialDayHours } from './openDays.js'
import { venuePromotions } from './promoSvc.js'
import { siteUrl } from './printDesignSvc.js'
import { promoSummary, promoTerms } from '../../../shared/promotions.js'
import { localParts } from '../../../shared/screenLayout.js'
import { zonedInstant } from '../../../shared/localInfo.js'
import { samePlace } from '../../../shared/signage.js'

const SPECIAL_DAYS = 14   // how far ahead a screen knows them, should it lose the internet
const REVIEWS = 20
const addDays = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)

export async function venueInfo(tx, tenantId, venueId, now = new Date()) {
  const [v] = await tx`
    SELECT v.id, v.tenant_id, v.name, v.slug, v.timezone, v.google_place_id, wc.id AS config_id, wc.opening_hours_source,
           wc.address_line1, wc.address_line2, wc.city, wc.postcode, wc.phone, os.is_enabled AS orders_on
      FROM venues v
      LEFT JOIN website_config wc ON wc.venue_id = v.id AND wc.tenant_id = v.tenant_id
      LEFT JOIN ordering_settings os ON os.venue_id = v.id AND os.tenant_id = v.tenant_id
     WHERE v.id = ${venueId} AND v.tenant_id = ${tenantId}`
  if (!v) return null
  const today = localParts(now, v.timezone || 'Europe/London').date
  // Yesterday too: past midnight its evening can still be on.
  const [site, hours, special, promos, reviews] = [
    await siteUrl(tx, tenantId),
    await loadOpeningHours(tx, venueId, { id: v.config_id, opening_hours_source: v.opening_hours_source }),
    await specialDayHours(tx, tenantId, venueId, Array.from({ length: SPECIAL_DAYS + 1 }, (_, i) => addDays(today, i - 1))),
    await signageOffers(tx, v, today),
    await tx`
      SELECT rating, review_text AS text, reviewer_name AS name FROM reviews
       WHERE tenant_id = ${tenantId} AND (venue_id = ${venueId} OR venue_id IS NULL) AND is_approved AND length(trim(review_text)) BETWEEN 1 AND 600
       ORDER BY is_featured DESC, review_date DESC NULLS LAST, id LIMIT ${REVIEWS}`,
  ]
  const lines = [v.address_line1, v.address_line2, [v.city, v.postcode].filter(Boolean).join(' ')].map(x => (x || '').trim()).filter(Boolean)
  return {
    venue: { name: v.name, address: lines, phone: v.phone || '', website: site ? site.replace(/^https?:\/\//, '') : '' },
    links: {
      website: site,
      order: site && v.orders_on ? site + '/locations/' + encodeURIComponent(v.slug) + '/order' : null,
      book: site ? site + '/reservations/' + v.id : null,
      review: v.google_place_id ? 'https://search.google.com/local/writereview?placeid=' + encodeURIComponent(v.google_place_id) : null,
    },
    hours: hours.map(h => ({ day_of_week: h.day_of_week, opens_at: h.opens_at, closes_at: h.closes_at, is_closed: h.is_closed })),
    special,
    reviews: reviews.map(r => ({ rating: r.rating || 0, text: r.text.trim(), name: r.name || '' })),
    offers: promos.map(p => ({
      id: p.id, name: p.name, text: p.description || promoSummary(p), schedule: p.schedule || {}, online_only: onlineOnly(p),
      terms: [onlineOnly(p) && 'Online orders only', promoTerms(p)].filter(Boolean).join(' · '),
    })),
  }
}

const onlineOnly = p => !(p.channels || ['online']).includes('pos')
/** The offers a venue's screens can show, the till's and the online ones. One with a code is for whoever was given it: never. */
async function signageOffers(tx, venue, today) {
  const all = [...await venuePromotions(tx, venue, today, 'pos'), ...await venuePromotions(tx, venue, today, 'online')]
  return [...new Map(all.map(p => [p.id, p])).values()].filter(p => p.apply_mode !== 'code').sort((a, b) => a.sort_order - b.sort_order)
}

const running = tx => tx`ended_at IS NULL AND (ends_at IS NULL OR ends_at > now())`

/** The messages on a screen now, newest first. place: where the screen hangs. */
export async function screenMessages(tx, tenantId, { venueId, place }) {
  const rows = await tx`
    SELECT id, words, look, urgent, places, ends_at FROM screen_messages
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND ${running(tx)}
     ORDER BY created_at DESC, id LIMIT 20`
  return rows.filter(m => !m.places || m.places.some(p => samePlace(p, place)))
    .map(({ places: _p, ends_at, ...m }) => ({ ...m, ends_at: ends_at ? new Date(ends_at).toISOString() : null }))
}

/** A group's messages that are on now, for the office. */
export const messagesNow = (tx, tenantId) => tx`
  SELECT id, venue_id, words, look, urgent, places, created_by, created_at, ends_at FROM screen_messages
   WHERE tenant_id = ${tenantId} AND ${running(tx)} ORDER BY created_at DESC, id LIMIT 200`

/** When the venue's trading day ends: its next start of a day. */
export async function endOfDay(tx, tenantId, venueId, now = new Date()) {
  const [v] = await tx`
    SELECT v.timezone, ps.day_starts_at FROM venues v LEFT JOIN pos_settings ps ON ps.venue_id = v.id AND ps.tenant_id = v.tenant_id
     WHERE v.id = ${venueId} AND v.tenant_id = ${tenantId}`
  const tz = v?.timezone || 'Europe/London'
  const starts = v?.day_starts_at || '04:00'
  const { date } = localParts(now, tz)
  const today = zonedInstant(date, starts, tz)
  return today > now ? today : zonedInstant(addDays(date, 1), starts, tz)
}

/**
 * What a screen counted: rows [{ day, design_id, name, seconds, times }] of its run, each
 * the whole count of that day so far. Sent twice, it is still that count.
 */
export async function savePlays(tx, screen, run, all) {
  // A day nowhere near today is a screen whose clock was wrong, or one put away for months:
  // left out, never a reason to refuse the rest.
  const rows = all.filter(r => {
    const t = Date.parse(r.day + 'T00:00:00Z')
    return Math.abs(t - Date.now()) < 33 * 86400000 && new Date(t).toISOString().slice(0, 10) === r.day
  })
  if (!rows.length) return
  const names = new Map((await tx`
    SELECT id, name FROM screen_designs WHERE tenant_id = ${screen.tenant_id} AND id = ANY(${[...new Set(rows.map(r => r.design_id))]}::uuid[])`).map(d => [d.id, d.name]))
  for (const r of rows) {
    await tx`
      INSERT INTO screen_plays (tenant_id, venue_id, screen_id, run, day, design_id, name, seconds, times)
      VALUES (${screen.tenant_id}, ${screen.venue_id}, ${screen.id}, ${run}, ${r.day}, ${r.design_id}, ${names.get(r.design_id) || r.name || 'A deleted board'}, ${r.seconds}, ${r.times})
      ON CONFLICT (screen_id, run, day, design_id) DO UPDATE
         SET seconds = GREATEST(screen_plays.seconds, EXCLUDED.seconds), times = GREATEST(screen_plays.times, EXCLUDED.times), updated_at = now()
       WHERE screen_plays.tenant_id = ${screen.tenant_id}`
  }
}

/** What a screen showed over the last `days` days: [{ day, name, seconds, times }], newest day first, longest first. */
export const playsOf = (tx, tenantId, screenId, days) => tx`
  SELECT day::text AS day, name, sum(seconds)::int AS seconds, sum(times)::int AS times FROM screen_plays
   WHERE tenant_id = ${tenantId} AND screen_id = ${screenId} AND day > current_date - ${days}::int
   GROUP BY day, name ORDER BY day DESC, seconds DESC, name`
