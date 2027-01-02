// src/services/reviewsSvc.js
//
// Reviews that come from somewhere other than the Reviews page.
//
//   keepSentReviews(tx, ...)   reviews another tool sent with a delivery app's
//                     daily report (source 'push'): kept under To check, never
//                     on the website by themselves, and never twice
//   alreadyHeld(tx, ...)       the same words held from the other way in (read
//                     off the site's page, or sent)
//   rememberRemoved(tx, ...)   a sent review somebody deleted doesn't come back
//   fireReviewRules(app, ...)  the group's rules on new reviews (Pepper-first
//                     step 8B2), after they are saved, never waited for

import { createHash } from 'node:crypto'
import { withTenant } from '../config/db.js'
import { nowAt } from '../../../shared/procurement.js'

const squash = s => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

/**
 * Is a review with these words already held for the venue and site, by the
 * other way in (sent: look among the ones sent, else among all the others)?
 * Short words ("Great food") are the same review only on the same day. -> its id, or null.
 */
export async function alreadyHeld(tx, { tenantId, venueId, platform, text, date = null, sent }) {
  const words = squash(text)
  if (!words) return null
  const day = date ? new Date(date).toISOString().slice(0, 10) : null
  const [r] = await tx`
    SELECT id FROM reviews
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND platform = ${platform}
       AND ${sent ? tx`source = 'push'` : tx`source <> 'push'`}
       AND lower(regexp_replace(btrim(review_text), '[[:space:]]+', ' ', 'g')) = ${words}
       AND (${words.length >= 20} OR (review_date AT TIME ZONE 'UTC')::date = ${day}::date)
     LIMIT 1`
  return r?.id ?? null
}

/**
 * Keeps reviews as shared/deliveryApps.js reviewFromPush() gives them. Each
 * once: by its order and day (order numbers come round again), else by its day,
 * stars and words, or its place among the day's alike without any (the tool's
 * own ids count a day's reviews, so they can move). One deleted here stays away. One with no words has nothing to
 * show on the website: kept for the average, not put under To check. Words a
 * person has seen never change; words that come later to a review without any do
 * come in, to be checked. -> the new rows.
 */
export async function keepSentReviews(tx, { tenantId, venueId, reviews }) {
  const fresh = [], alike = new Map()
  const [link] = await tx`SELECT removed_reviews FROM delivery_app_links WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
  const removed = new Set(link?.removed_reviews || [])
  for (const r of reviews) {
    const parts = [venueId, r.platform, r.date, ...(r.order_number ? ['order', r.order_number] : [r.rating, squash(r.text)])]
    if (!r.order_number && !r.text) {
      const k = JSON.stringify(parts)
      alike.set(k, (alike.get(k) || 0) + 1)
      parts.push(alike.get(k))
    }
    const key = 'push:' + createHash('md5').update(JSON.stringify(parts)).digest('hex')
    if (removed.has(key)) continue
    if (await alreadyHeld(tx, { tenantId, venueId, platform: r.platform, text: r.text, date: r.date, sent: false })) continue
    const raw = { page_url: r.link, tags: r.tags, order_number: r.order_number, customer_type: r.customer_type }
    const [row] = await tx`
      INSERT INTO reviews (tenant_id, venue_id, platform, external_id, reviewer_name, rating, review_text, review_date, is_approved, is_featured, source, raw_data, checked_at)
      VALUES (${tenantId}, ${venueId}, ${r.platform}, ${key}, ${r.reviewer}, ${r.rating}, ${r.text}, ${r.date}, false, false, 'push', ${tx.json(raw)}, ${r.text ? null : new Date()})
      ON CONFLICT (tenant_id, platform, external_id) WHERE external_id IS NOT NULL
      DO UPDATE SET review_text = EXCLUDED.review_text, rating = COALESCE(EXCLUDED.rating, reviews.rating), checked_at = NULL, updated_at = now()
       WHERE reviews.review_text IS NULL AND EXCLUDED.review_text IS NOT NULL AND NOT reviews.is_approved
      RETURNING (xmax = 0) AS inserted, id, venue_id, platform, rating, reviewer_name, review_date`
    if (row?.inserted) fresh.push(row)
  }
  return fresh
}

/** A review just deleted: one that was sent is remembered by its key, never by its words. */
export async function rememberRemoved(tx, { tenantId, review }) {
  if (review.source !== 'push' || !review.external_id || !review.venue_id) return
  await tx`
    UPDATE delivery_app_links SET removed_reviews = array_append(removed_reviews, ${review.external_id})
     WHERE tenant_id = ${tenantId} AND venue_id = ${review.venue_id} AND NOT (${review.external_id} = ANY(removed_reviews))`
}

export async function fireReviewRules(app, tenantId, rows, log) {
  const withVenue = rows.filter(r => r.venue_id)
  if (!withVenue.length) return
  const [venues, { fireRulesLater }] = await Promise.all([
    withTenant(tenantId, tx => tx`
      SELECT id, name, timezone FROM venues WHERE tenant_id = ${tenantId} AND id = ANY(${withVenue.map(r => r.venue_id)}::uuid[])`),
    import('../ai/ruleRunner.js'), // loads Pepper's tools: only when it is needed
  ])
  for (const r of withVenue) {
    const v = venues.find(x => x.id === r.venue_id)
    if (!v) continue
    fireRulesLater(app, tenantId, {
      trigger: 'review_low', key: r.id, day: nowAt(v.timezone).date,
      venue_id: v.id, venue: v.name, stars: r.rating == null ? null : Number(r.rating),
      platform: r.platform, reviewer: r.reviewer_name || '',
    }, log)
  }
}
