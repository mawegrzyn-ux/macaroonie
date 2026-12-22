// src/services/guestEmails.js (emails, public): every guest email's design,
// drawn and compiled on the server (the email designer's spec 3.1).
//
// A guest email is a kind (shared/emails/<area>.js, gathered by
// shared/emails/index.js). Its design is blocks (shared/emailDesign.js),
// drawn as MJML markup by designToMjml() (shared/emailMjml.js, pure) and
// compiled to HTML here, by compileEmail(): the only MJML call in the
// codebase. The admin's preview, a test send and every sent email take the
// same path, so what the designer shows is what guests get (rule 12).
//
//   guestManageOrigin(site)   the tenant's public site address (the verified
//       custom domain, else <slug>.<root>, else the root): manage links and
//       the brand's origin. Moved from jobs/emailWorker.js, which re-exports
//       it.
//   emailContext(tx, tenantId, venueId)   the brand an email is drawn with:
//       { name, legal_name, logo_url (absolute), colours (the location's
//       Brand & theme, else the group's), legal (plain lines: the copyright
//       line and the company line), origin, privacy_link, year }.
//   designFor(tx, tenantId, venueId, kindId)   the design a kind uses at a
//       location: the location's own row, else the group's, else the kind's
//       built-in. { source: 'venue' | 'tenant' | 'built_in', id, venue_id,
//       subject, preheader, design, updated_at, updated_by }. A group-only
//       kind (venue: false) reads the group's row only.
//   lookFor(tx, tenantId)   the group's look row's look, or null (the
//       built-in look).
//   buildGuestEmail(tx, { tenantId, venueId, kindId, fields, details })
//       everything one email needs, read inside the sender's transaction:
//       { tenantId, kind, design, subject, preheader, look, brand, fields,
//       details, source }. No MJML here: the sender renders it after the
//       transaction (the first compile in a process loads MJML, about 0.25
//       to 0.5 s, and must not hold a pooled connection).
//   renderGuestEmail(email, { scheme = 'auto', strict = false })
//       -> { subject, preheader, html, text, problems, bytes, errors }.
//       Senders render soft: a markup slip is logged with the kind and the
//       tenant and the email still goes. The preview and test sends render
//       strict: a validation error is the generator's bug, never the user's,
//       and fails the request.
//   compileEmail(mjml, { strict })  -> { html, bytes, errors }.
//   mailVenue(tx, tenantId, venueId = null)   whose email settings send an
//       email that isn't one location's (a group-only kind, a test of the
//       group's design): the venues with a settings row first, among them
//       the given venue, then the booking widget's, then the oldest.
//       { venue: { id, name } | null, settings: row | null } (no settings:
//       the platform's sender).
//   mailFrom(settings, venueName)   the provider, credentials, sender and
//       reply-to an email goes with: the settings', else the platform's.

import { env } from '../config/env.js'
import { emailCredentials } from './emailSvc.js'
import { brandColours } from './themeColours.js'
import { loadBusinessNames, privacyPagePath } from './businessNamesSvc.js'
import { designToMjml } from '../../../shared/emailMjml.js'
import { kindOf } from '../../../shared/emails/index.js'
import { absoluteUrl } from '../../../shared/emailRichText.js'
import { mergeLocationConfig } from '../../../shared/siteConfig.js'
import { copyrightLine, companyLine } from '../../../shared/businessNames.js'
import { loadBrandFonts } from './brandFontsSvc.js'
import { themeFonts } from '../../../shared/fonts.js'

/** Compiled HTML over this many bytes gets a warning: Gmail clips an email at 102 KB (H14). */
export const CLIP_WARN_BYTES = 90 * 1024

export function guestManageOrigin(site) {
  const scheme = env.PUBLIC_SITE_SCHEME
  const root   = env.PUBLIC_ROOT_DOMAIN
  // Prefer the tenant's public site: *.macaroonie.com (and verified custom
  // domains) are fully proxied to Fastify, so /manage/:token works there
  // even if the apex nginx still serves the admin SPA at /.
  if (site?.custom_domain && site.custom_domain_verified) {
    return `${scheme}://${site.custom_domain}`
  }
  if (site?.subdomain_slug) {
    return `${scheme}://${site.subdomain_slug}.${root}`
  }
  return `${scheme}://${root}`
}

// ── MJML ────────────────────────────────────────────────────

// Loaded on the first compile in each API process, so processes and test
// files that send nothing never load it.
let mjmlLoad = null
function loadMjml() {
  mjmlLoad ||= import('mjml').then(mod => (typeof mod.default === 'function' ? mod.default : mod.default?.default))
  return mjmlLoad
}

const errorWords = e => (e?.tagName ? e.tagName + ': ' : '') + String(e?.message ?? e ?? '').trim()

/**
 * Markup to HTML, MJML 5.4.1. Includes ignored (no filePath, no
 * includePath), no comments, no beautify or minify, no web fonts. strict:
 * a validation error throws (statusCode 500, the messages in .errors);
 * soft: the HTML comes back with the errors beside it.
 */
export async function compileEmail(mjml, { strict = false } = {}) {
  const mjml2html = await loadMjml()
  const options = {
    validationLevel: strict ? 'strict' : 'soft',
    ignoreIncludes: true,
    keepComments: false,
    beautify: false,
    minify: false,
    fonts: {},
  }
  let out
  try {
    out = await mjml2html(mjml, options)
  } catch (err) {
    const errors = Array.isArray(err?.errors) ? err.errors.map(errorWords) : [errorWords(err)]
    const fail = new Error('The email could not be drawn: ' + errors.join('; '))
    fail.statusCode = 500
    fail.errors = errors
    throw fail
  }
  const html = out.html
  return { html, bytes: Buffer.byteLength(html, 'utf8'), errors: (out.errors || []).map(errorWords) }
}

// ── What an email is drawn with ─────────────────────────────

/** The brand an email is drawn with, for a location (venueId) or the group (null). */
export async function emailContext(tx, tenantId, venueId = null) {
  const [names, colours, [site], [venueSite], privacyPath, ownFonts] = await Promise.all([
    loadBusinessNames(tx, tenantId, { venueId }),
    brandColours(tx, tenantId, venueId),
    tx`SELECT logo_url, subdomain_slug, custom_domain, custom_domain_verified, theme, font_family
         FROM tenant_site WHERE tenant_id = ${tenantId}`,
    venueId
      ? tx`SELECT use_brand_override, logo_url, theme, font_family FROM website_config WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
      : [],
    privacyPagePath(tx, tenantId),
    loadBrandFonts(tx, tenantId),
  ])
  const origin = guestManageOrigin(site)
  const merged = mergeLocationConfig(site || {}, venueSite || null)
  const year = String(new Date().getFullYear())
  const values = { ...(names?.values || {}), year }
  const legal = names
    ? [copyrightLine(null, values), companyLine({ ...(names.details || {}), legal_name: names.legal?.name })].filter(Boolean)
    : []
  // The brand's heading and body fonts (Brand & theme), for a look that
  // asks for them (LOOK_FONTS 'brand', emailFonts()): a group's own with its
  // files at absolute addresses, as an email client fetches them.
  const tf = themeFonts(merged?.theme?.typography, merged?.font_family)
  const fonts = {
    heading: tf.heading, body: tf.body,
    faces: ownFonts.filter(f => f.family === tf.heading || f.family === tf.body)
      .map(f => ({ ...f, url: absoluteUrl(f.url, origin) })).filter(f => f.url),
  }
  return {
    name: names?.brand?.name || '',
    legal_name: names?.legal?.name || '',
    logo_url: absoluteUrl(merged?.logo_url, origin) || null,
    colours,
    fonts,
    legal,
    origin,
    privacy_link: absoluteUrl(privacyPath, origin) || null,
    year,
  }
}

/** A design row's columns, as designFor() reads them and the designer's routes send them. */
export const DESIGN_COLUMNS = ['id', 'venue_id', 'kind', 'subject', 'preheader', 'design', 'updated_at', 'updated_by']

/** The design a kind uses at a location (venueId) or for the group (null): its row, the group's, or the built-in. */
export async function designFor(tx, tenantId, venueId, kindId) {
  const kind = kindOf(kindId)
  if (!kind) throw new Error('No guest email kind ' + kindId)
  const at = kind.venue === false ? null : (venueId || null)
  const [row] = await tx`
    SELECT ${tx(DESIGN_COLUMNS)} FROM email_templates
     WHERE tenant_id = ${tenantId} AND kind = ${kindId}
       AND (venue_id IS NULL OR venue_id = ${at}::uuid)
     ORDER BY venue_id NULLS LAST
     LIMIT 1`
  if (row) return { source: row.venue_id ? 'venue' : 'tenant', ...row }
  const b = kind.builtIn
  return { source: 'built_in', id: null, venue_id: null, kind: kindId, subject: b.subject, preheader: b.preheader, design: b.design, updated_at: null, updated_by: null }
}

/** The group's look, or null for the built-in look. */
export async function lookFor(tx, tenantId) {
  const [row] = await tx`SELECT look FROM email_look WHERE tenant_id = ${tenantId}`
  return row?.look ?? null
}

/**
 * Everything one email needs, read inside the sender's transaction; render
 * it with renderGuestEmail() after the transaction. fields: the kind's
 * values (the kinds file's fieldsFor()), details: its parts (detailsFor()).
 */
export async function buildGuestEmail(tx, { tenantId, venueId = null, kindId, fields = {}, details = [] }) {
  const kind = kindOf(kindId)
  if (!kind) throw new Error('No guest email kind ' + kindId)
  const at = kind.venue === false ? null : venueId
  const [d, look, brand] = await Promise.all([
    designFor(tx, tenantId, at, kindId),
    lookFor(tx, tenantId),
    emailContext(tx, tenantId, at),
  ])
  return { tenantId, kind, design: d.design, subject: d.subject, preheader: d.preheader, look, brand, fields, details, source: d.source }
}

/** An email drawn and compiled: { subject, preheader, html, text, problems, bytes, errors }. */
export async function renderGuestEmail(email, { scheme = 'auto', strict = false } = {}) {
  const { kind, design, subject, preheader, look = null, brand = {}, fields = {}, details = [] } = email
  const drawn = designToMjml({ kind, design, subject, preheader, look, brand, fields, details, scheme })
  const { html, bytes, errors } = await compileEmail(drawn.mjml, { strict })
  if (errors.length) console.warn('Guest email ' + (kind?.id || '?') + ' for tenant ' + (email.tenantId || '?') + ' drawn with MJML errors: ' + errors.join('; '))
  const problems = [...drawn.problems]
  if (bytes > CLIP_WARN_BYTES) {
    problems.push({
      level: 'warning', code: 'size', where: 'blocks',
      message: 'This email is ' + Math.round(bytes / 1024) + ' KB: Gmail cuts emails over 102 KB short. Take some blocks out.',
    })
  }
  return { subject: drawn.subject, preheader: drawn.preheader, html, text: drawn.text, problems, bytes, errors }
}

// ── Who sends ───────────────────────────────────────────────

/** Whose email settings send an email that isn't one location's. */
export async function mailVenue(tx, tenantId, venueId = null) {
  const [pick] = await tx`
    SELECT v.id, v.name, (s.id IS NOT NULL) AS has_settings
      FROM venues v
      LEFT JOIN venue_email_settings s ON s.venue_id = v.id AND s.tenant_id = v.tenant_id
      LEFT JOIN tenant_site ts ON ts.tenant_id = v.tenant_id
     WHERE v.tenant_id = ${tenantId}
     ORDER BY (s.id IS NOT NULL) DESC, (v.id = ${venueId}::uuid) DESC NULLS LAST,
              (v.id = ts.default_widget_venue_id) DESC NULLS LAST, v.created_at, v.id
     LIMIT 1`
  if (!pick) return { venue: null, settings: null }
  const [settings] = pick.has_settings
    ? await tx`SELECT * FROM venue_email_settings WHERE venue_id = ${pick.id} AND tenant_id = ${tenantId}`
    : [null]
  return { venue: { id: pick.id, name: pick.name }, settings: settings || null }
}

/** The provider, credentials, sender and reply-to of an email: the settings', else the platform's. */
export function mailFrom(settings, venueName = null) {
  const { provider, credentials } = emailCredentials(settings, env)
  return {
    provider,
    credentials,
    from: { name: settings?.from_name || venueName || 'Macaroonie', email: settings?.from_email || env.EMAIL_FROM },
    replyTo: settings?.reply_to || null,
  }
}
