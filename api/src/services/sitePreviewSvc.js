// src/services/sitePreviewSvc.js
//
// Preview links to share (website S3 part 3, docs/WEBSITE_BUILDER.md S3;
// migration 341). A link anyone can open, with no password or sign-in, that
// shows one fixed copy of the site on the site's own preview address,
// preview-{slug}.{root} (decision 15; routes/siteRenderer.js): one of the
// History versions, or a frozen copy of what Publish would put live when the
// link was made (decision 4a). Never staging, never the live site, never on
// a custom domain.
//
//   The link is shown once: only its sha256 is kept, with its last
//   characters for the list (decision 6). Opening it sets a cookie on the
//   preview address (the link itself, host-only, ending with the link), so
//   the visitor can move between the copy's pages; one preview per browser.
//   It lasts 1, 7 or 30 days, or 1 hour for someone's own Preview from
//   History (own, left out of the list once it ends), or until stopped.
//   A change of the site's address stops them all; the staging password
//   doesn't touch them (decision 17). The database clock decides when a
//   link ends.
//
//   What is kept: tidyCopies() (services/publishSvc.js), on each publish and
//   each link made: a link goes a day after it ends or is stopped, and with
//   it a version kept past History's 10 only for it (decision 14), or a
//   frozen copy no link shows.
//
//   The copy shown is the version laid over the live copy, never over
//   staging (previewCopy(), publishSvc.js), so an outside reviewer never sees
//   an unpublished value. Menus, hours, reviews, promotions and the banner
//   are as they are today, as on the live site; the band says so.

import { createHash, randomBytes } from 'node:crypto'
import { withTenant, systemSql } from '../config/db.js'
import { env } from '../config/env.js'
import { httpError } from '../middleware/error.js'
import { buildPublishSnapshot, historyIds, inHistory, previewCopy, tidyCopies } from './publishSvc.js'

/** A site's preview address is preview-{slug}; no site may be called preview-anything (migration 341). */
export const PREVIEW_PREFIX = 'preview-'
export const PREVIEW_COOKIE = 'mcrn_preview'
/** How long a link lasts, in days (decision 5). */
export const PREVIEW_DAYS = [1, 7, 30]
export const DEFAULT_DAYS = 7
/** Someone's own Preview from History. */
export const OWN_HOURS = 1
/** Links running at once per site, own ones too. */
export const LINKS_RUNNING_MAX = 50
/** The longest site address with a preview address: a DNS label is 63 characters at most. */
export const PREVIEW_SLUG_MAX = 63 - PREVIEW_PREFIX.length

const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/

/** A new link's token (192 random bits, 32 characters). */
export function newPreviewToken() {
  return randomBytes(24).toString('base64url')
}

/** What is kept of a token: its sha256. */
export function tokenHash(token) {
  return createHash('sha256').update(String(token)).digest('hex')
}

export function previewOrigin(slug) {
  return env.PUBLIC_SITE_SCHEME + '://' + PREVIEW_PREFIX + slug + '.' + env.PUBLIC_ROOT_DOMAIN
}

export function previewUrl(slug, token) {
  return previewOrigin(slug) + '/?preview=' + token
}

/** Whether a site address can have preview links. */
export const canShare = slug => !!slug && slug.length <= PREVIEW_SLUG_MAX

/**
 * A new preview link (manage on Website). publishId: one of History's
 * versions (the last 10 or the live one; 404 for any other, another
 * tenant's too), or null for a frozen copy of what Publish would put live
 * now. days: 1, 7 or 30; own: 1 hour instead (Preview from History). by: the
 * name shown (whoDid()). The token is in the answer only.
 * -> { id, url, ends_at, hint, own }
 */
export async function createPreviewLink(tenantId, { publishId = null, days = DEFAULT_DAYS, label = '', own = false, by = null } = {}) {
  if (!own && !PREVIEW_DAYS.includes(days)) throw httpError(422, 'A preview link lasts 1, 7 or 30 days')
  const token = newPreviewToken()
  return withTenant(tenantId, async tx => {
    // One at a time with publishes and restores, which tidy the same rows.
    const [site] = await tx`SELECT subdomain_slug FROM tenant_site WHERE tenant_id = ${tenantId} FOR UPDATE`
    if (!site) throw httpError(404, 'No website set up for this tenant yet')
    if (!site.subdomain_slug) throw httpError(422, 'Give the site an address first: preview links open on it')
    if (!canShare(site.subdomain_slug)) {
      throw httpError(422, 'The site\'s address is too long for a preview address. Choose one of ' + PREVIEW_SLUG_MAX + ' characters or fewer')
    }
    await tidyCopies(tx, tenantId)
    const [{ running }] = await tx`
      SELECT count(*)::int AS running FROM website_preview_links
       WHERE tenant_id = ${tenantId} AND stopped_at IS NULL AND ends_at > now()`
    if (running >= LINKS_RUNNING_MAX) throw httpError(422, 'This site has ' + LINKS_RUNNING_MAX + ' preview links running. Stop one first')

    let copyId = publishId
    if (publishId) {
      if (!(await inHistory(tx, tenantId, publishId))) {
        throw httpError(404, 'That version is no longer in History')
      }
    } else {
      const snap = await buildPublishSnapshot(tx, tenantId)
      const [frozen] = await tx`
        INSERT INTO website_publishes (tenant_id, kind, snapshot, how, by_name)
        VALUES (${tenantId}, 'frozen', ${tx.json(snap)}, 'frozen', ${by})
        RETURNING id`
      copyId = frozen.id
    }
    const hint = token.slice(-4)
    const lasts = own ? tx`now() + make_interval(hours => ${OWN_HOURS})` : tx`now() + make_interval(days => ${days})`
    const [row] = await tx`
      INSERT INTO website_preview_links (tenant_id, publish_id, label, token_hash, token_hint, own, ends_at, created_by)
      VALUES (${tenantId}, ${copyId}, ${String(label || '').trim().slice(0, 80)}, ${tokenHash(token)}, ${hint}, ${!!own}, ${lasts}, ${by})
      RETURNING id, ends_at, own`
    return { id: row.id, url: previewUrl(site.subdomain_slug, token), ends_at: row.ends_at, hint, own: row.own }
  })
}

const stateOf = r => (r.stopped_at ? 'stopped' : r.live ? 'live' : 'ended')

/** A link as the list shows it: never its token or fingerprint. */
function linkView(r) {
  const frozen = r.version_kind === 'frozen'
  return {
    id: r.id,
    label: r.label,
    hint: r.token_hint,
    own: r.own,
    shows: frozen ? 'frozen' : 'version',
    // The History row it shows (null for a frozen copy), when that row was
    // published or the copy made, and whether History still lists it.
    publish_id: frozen ? null : r.publish_id,
    version_at: r.version_at,
    in_history: !frozen && !!r.in_history,
    ends_at: r.ends_at,
    stopped_at: r.stopped_at,
    stopped_by: r.stopped_by,
    created_by: r.created_by,
    created_at: r.created_at,
    state: stateOf(r),
  }
}

async function readLinks(tx, tenantId, { id = null } = {}) {
  // The list: what tidyCopies() keeps (a link goes a day after it ends or
  // is stopped), whenever the last tidy ran; an own link only while it runs.
  const one = id ? tx`AND pl.id = ${id}` : tx`
    AND LEAST(pl.ends_at, COALESCE(pl.stopped_at, pl.ends_at)) >= now() - interval '1 day'
    AND (NOT pl.own OR (pl.stopped_at IS NULL AND pl.ends_at > now()))`
  return tx`
    SELECT pl.id, pl.label, pl.token_hint, pl.own, pl.ends_at, pl.stopped_at, pl.stopped_by, pl.created_by, pl.created_at,
           pl.publish_id, wp.kind AS version_kind, wp.published_at AS version_at,
           (pl.stopped_at IS NULL AND pl.ends_at > now()) AS live,
           (wp.kind = 'publish' AND wp.id IN ${historyIds(tx, tenantId)}) AS in_history
      FROM website_preview_links pl
      JOIN website_publishes wp ON wp.id = pl.publish_id AND wp.tenant_id = pl.tenant_id
     WHERE pl.tenant_id = ${tenantId} ${one}
     ORDER BY pl.created_at DESC`
}

/**
 * The Preview links tab: every link running, or ended or stopped in the
 * last day, newest first; someone's own Preview from History only while it
 * runs. With the site's address and whether it can have links.
 * -> { links, slug, origin, can_share }
 */
export async function listPreviewLinks(tenantId) {
  return withTenant(tenantId, async tx => {
    const [site] = await tx`SELECT subdomain_slug FROM tenant_site WHERE tenant_id = ${tenantId}`
    const slug = site?.subdomain_slug || null
    const links = (await readLinks(tx, tenantId)).map(linkView)
    return { links, slug, origin: canShare(slug) ? previewOrigin(slug) : null, can_share: canShare(slug) }
  })
}

/** Stop Link: the link ends now. 404 when it isn't the tenant's; a stopped or ended link stays as it was. */
export async function stopPreviewLink(tenantId, linkId, by = null) {
  return withTenant(tenantId, async tx => {
    await tx`
      UPDATE website_preview_links SET stopped_at = now(), stopped_by = ${by}
       WHERE id = ${linkId} AND tenant_id = ${tenantId} AND stopped_at IS NULL AND ends_at > now()`
    const [row] = await readLinks(tx, tenantId, { id: linkId })
    if (!row) throw httpError(404, 'Preview link not found')
    return linkView(row)
  })
}

/** Every running link stops (the site's address changed), inside `tx`. -> how many */
export async function stopAllPreviewLinks(tx, tenantId, by = null) {
  const rows = await tx`
    UPDATE website_preview_links SET stopped_at = now(), stopped_by = ${by}
     WHERE tenant_id = ${tenantId} AND stopped_at IS NULL AND ends_at > now()
     RETURNING id`
  return rows.length
}

/**
 * The link a token opens on a site's preview address (system mode: the
 * tenant is found from the address and the token). The token must be one
 * of the site's own (an active tenant's), or it is none: another tenant's
 * link opens nothing here.
 * -> { state: 'ok', link } | { state: 'ended', tenantId } | { state: 'none' }
 *    link: { id, tenantId, publishId, kind, versionAt, endsAt, secondsLeft }
 */
export async function readPreviewLink(slug, token) {
  if (!slug || !TOKEN_RE.test(String(token || ''))) return { state: 'none' }
  const [r] = await systemSql`
    SELECT pl.id, pl.tenant_id, pl.publish_id, pl.ends_at,
           (pl.stopped_at IS NULL AND pl.ends_at > now()) AS live,
           GREATEST(0, floor(extract(epoch FROM pl.ends_at - now())))::int AS seconds_left,
           wp.kind, wp.published_at AS version_at
      FROM website_preview_links pl
      JOIN tenant_site ts ON ts.tenant_id = pl.tenant_id AND ts.subdomain_slug = ${slug}
      JOIN tenants t ON t.id = pl.tenant_id AND t.is_active = true
      JOIN website_publishes wp ON wp.id = pl.publish_id AND wp.tenant_id = pl.tenant_id
     WHERE pl.token_hash = ${tokenHash(token)}
     LIMIT 1`
  if (!r) return { state: 'none' }
  if (!r.live) return { state: 'ended', tenantId: r.tenant_id }
  return {
    state: 'ok',
    link: {
      id: r.id, tenantId: r.tenant_id, publishId: r.publish_id, kind: r.kind,
      versionAt: r.version_at, endsAt: r.ends_at, secondsLeft: r.seconds_left,
    },
  }
}

/** The copy a link shows: its version laid over the live copy (previewCopy()); null once the version has gone. */
export async function loadPreviewCopy(link) {
  return withTenant(link.tenantId, async tx => {
    const [version] = await tx`
      SELECT snapshot FROM website_publishes WHERE id = ${link.publishId} AND tenant_id = ${link.tenantId}`
    if (!version) return null
    const [live] = await tx`
      SELECT wp.snapshot FROM tenant_site ts
        JOIN website_publishes wp ON wp.id = ts.live_publish_id AND wp.tenant_id = ts.tenant_id
       WHERE ts.tenant_id = ${link.tenantId}`
    return previewCopy(version.snapshot, live?.snapshot || null)
  })
}

function when(at, timeZone, { time = true } = {}) {
  const d = new Date(at)
  const opts = { timeZone, day: 'numeric', month: 'short' }
  if (d.getUTCFullYear() !== new Date().getUTCFullYear()) opts.year = 'numeric'
  let day
  try {
    day = new Intl.DateTimeFormat('en-GB', opts).format(d)
  } catch {
    return when(at, 'Europe/London', { time })
  }
  if (!time) return day
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)
  return day + ', ' + hm
}

/**
 * The band across the top of every preview page (shared/preview_band.eta):
 * which copy it is, that it is not the live site, and when the link ends.
 * Times in the group's first location's time zone. Never the link's label.
 * -> { version, note, ends }
 */
export function previewBand(preview, timeZone) {
  const tz = timeZone || 'Europe/London'
  return {
    version: preview.kind === 'frozen'
      ? 'Preview of what Publish would put live, as it was on ' + when(preview.versionAt, tz) + '.'
      : 'Preview of the version from ' + when(preview.versionAt, tz) + '.',
    note: 'Not the live site. Menus, opening hours and prices are as they are today.',
    ends: 'This link ends ' + when(preview.endsAt, tz) + '.',
  }
}
