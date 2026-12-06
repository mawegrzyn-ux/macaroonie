// src/services/businessNamesSvc.js
//
// The group's names for a server reader (docs/BUSINESS_NAMES.md, migration
// 337): one query inside the caller's transaction, worked out by the one
// rule, shared/businessNames.js businessNames(). Listed as public in
// areas.json (website), so every area's readers call this instead of reading
// tenants.name, tenant_site.brand_name or site_name themselves.
//
//   loadBusinessNames(tx, tenantId, { venueId })
//     -> { account, brand, website, legal, values, newsletter,
//          details: Settings > Your business as saved (nulls when never saved),
//          inputs:  { account_name, brand_name } as stored }
//     or null for a tenant that doesn't exist.
//
// With venueId the website name is that location's own Site name while it
// uses its own look, read live from website_config (decision 3: names don't
// wait for Publish). tx is a withTenant() (or system mode) transaction.
//
//   publicNames(names) -> what a guest page may carry: the three names, the
//     fill values and the details the Privacy and Terms pages and the
//     footer show. No inputs, no newsletter, no updated_by: the site bundle
//     goes out as JSON (GET /api/site/:slug).
//   wordsFingerprint(...texts)        the fingerprint of the words a guest
//     ticks (decision 8): 16 hex of sha256 of the texts joined by line
//     breaks. The online order checkout and the gift voucher shop send it
//     back, and a sale whose words changed asks the guest to tick again.
//   privacyPagePath(tx, tenantId)     the group's published Privacy page
//     ('/p/<slug>'), or null: the one look-up of it.

import crypto from 'node:crypto'
import { businessNames } from '../../../shared/businessNames.js'

export const DETAIL_FIELDS = ['legal_name', 'privacy_email', 'company_number', 'registered_office', 'newsletter_text']

export async function loadBusinessNames(tx, tenantId, { venueId = null } = {}) {
  const [row] = await tx`
    SELECT t.name AS account_name, ts.brand_name,
           bd.legal_name, bd.privacy_email, bd.company_number, bd.registered_office, bd.newsletter_text,
           bd.updated_by, bd.updated_at,
           wc.site_name AS location_site_name, wc.use_brand_override AS location_own_look
      FROM tenants t
      LEFT JOIN tenant_site ts ON ts.tenant_id = t.id
      LEFT JOIN tenant_business_details bd ON bd.tenant_id = t.id
      LEFT JOIN website_config wc ON wc.tenant_id = t.id AND wc.venue_id = ${venueId}::uuid
     WHERE t.id = ${tenantId}
  `
  if (!row) return null
  const details = Object.fromEntries(DETAIL_FIELDS.map(f => [f, row[f] ?? null]))
  const names = businessNames({
    ...details,
    account_name: row.account_name,
    brand_name: row.brand_name,
    location: venueId ? { site_name: row.location_site_name, use_brand_override: row.location_own_look } : null,
  })
  return {
    ...names,
    details: { ...details, updated_by: row.updated_by ?? null, updated_at: row.updated_at ?? null },
    inputs: { account_name: row.account_name, brand_name: row.brand_name ?? null },
  }
}

/** The names a guest page may carry (the site bundle, the booking widget): see the header. null stays null. */
export function publicNames(n) {
  if (!n) return null
  const d = n.details || {}
  return {
    brand: n.brand,
    website: n.website,
    legal: n.legal,
    values: n.values,
    details: { privacy_email: d.privacy_email ?? null, company_number: d.company_number ?? null, registered_office: d.registered_office ?? null },
  }
}

export const wordsFingerprint = (...texts) =>
  crypto.createHash('sha256').update(texts.map(t => String(t ?? '')).join('\n')).digest('hex').slice(0, 16)

export async function privacyPagePath(tx, tenantId) {
  const [row] = await tx`
    SELECT '/p/' || p.slug AS path FROM website_pages p
     WHERE p.tenant_id = ${tenantId} AND p.venue_id IS NULL AND p.is_published
       AND (p.slug = 'privacy' OR (p.is_legal AND p.slug ILIKE '%privacy%'))
     ORDER BY (p.slug = 'privacy') DESC, p.slug LIMIT 1
  `
  return row?.path || null
}
