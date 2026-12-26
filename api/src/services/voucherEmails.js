// src/services/voucherEmails.js
//
// Gift voucher emails (gift vouchers step V5, migration 329; docs/VOUCHERS.md
// 8 Emails, 13), sent from the voucher_emails rows voucherSvc.js queues
// (queueEmail(): office issue, a new code, Send again), by the minute job
// (jobs/vouchers.js). Since the email designer's PR 3 they are three kinds of
// the guest email designer (shared/emails/vouchers.js), each one design for
// the whole group, edited on the Emails page under Gift vouchers:
//
//   voucherEmail(parts)        { kindId, fields, details, showCode }: which
//       kind a row sends (kindFor()) and its values
//     voucher.gift / voucher.own (to its holder): the value or what it buys,
//       from, the message, the code as text, a hosted QR picture (GET
//       /voucher-api/qr/<token>.png: mail apps block data pictures), View your
//       voucher (/v/<token>), expiry, where it is valid, how to spend it, terms
//     voucher.receipt (the buyer's copy of a gift emailed to someone else):
//       the number, the value, the recipient's first name and the send date,
//       never the code, the QR or the page (D15, emailShowsCode()): the code,
//       the page and the QR are not even handed to it
//   sendDueEmails({ tenantId, log, at })   the job: claims due rows in system
//       mode under a row lock (FOR UPDATE SKIP LOCKED, moving due_at on by
//       LEASE_MINUTES), so two processes never send one email; each is then
//       read and built as its tenant (buildGuestEmail(): the group's design,
//       look and brand), drawn after that transaction (renderGuestEmail(): the
//       HTML and its plain-text part) and sent with emailSvc sendEmail() and
//       the tenant's mail settings (mailVenue(): the first venue with email
//       settings, the selling venue first); From: senderName() (the settings'
//       From name, the venue's, the Brand name by the names rule). A failure
//       is tried again after retryMinutes(tries), up to EMAIL_TRIES, with
//       last_error; then given up (failed_at). A voucher on hold holds its
//       emails back (emailProblem(): looked at again every HOLD_MINUTES, no try
//       counted, last_error EMAIL_HELD; unfreezeVoucher() makes them due at
//       once). Once sent, a code or an address changed while the provider had
//       it (a new code, a new recipient email) queues the email again
//       (stillSame()). Never throws.
//
// The code is a bearer credential: it is read (unsealed) only to build the
// email, never stored in voucher_emails, never logged, and taken out of a
// provider's error before it becomes last_error (scrub()), as is the page
// token; the address it went to is put back as its hint (providers name it:
// Postmark's inactive recipient, an SMTP 550), so last_error, which View
// reads, never holds more of a person than to_hint does. Voucher emails
// aren't written to email_log (bookings' log and report): voucher_emails is
// their record, listed on the voucher's drawer. The recipient's address is
// used only to deliver: never opted in, never made a customer (D26). What a
// buyer typed (names, the message) reaches the email only as a field value,
// escaped by the renderer.

import { systemSql, withTenant } from '../config/db.js'
import { sendEmail } from './emailSvc.js'
import { unseal } from './vault.js'
import { loadVoucher, brand, ensureSettings, homeVenue, pageToken, queueEmail } from './voucherSvc.js'
import { tenantSite } from './loyaltySvc.js'
import { buildGuestEmail, renderGuestEmail, mailVenue, mailFrom } from './guestEmails.js'
import { usingLine } from '../../../shared/businessNames.js'
import { emailProblem, formatCode } from '../../../shared/vouchers.js'
import { kindFor, fieldsFor, detailsFor, RECEIPT_KIND } from '../../../shared/emails/vouchers.js'

/** Tries before an email is given up (about ten hours of backing off). */
export const EMAIL_TRIES = 8
/** How long one process has to send an email it claimed before another may take it. */
export const LEASE_MINUTES = 10
/** How often an email held back for a voucher on hold is looked at again (taking it off hold makes it due at once). */
export const HOLD_MINUTES = 15
/** Minutes to wait after the nth failed try: 5, 10, 20... up to 6 hours. */
export const retryMinutes = tries => Math.min(5 * 2 ** Math.max(0, tries - 1), 360)

/** The voucher page and its hosted QR picture for a token, on the tenant's site address. */
export function voucherUrls(origin, token) {
  if (!origin || !token) return { page: '', qr: '' }
  return { page: origin + '/v/' + token, qr: origin + '/voucher-api/qr/' + token + '.png' }
}

const reEscape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Every secret in `secrets` taken out of a text (a provider's error may echo
 * what was sent), in any letter case: each is a string (put back as
 * [hidden]) or [secret, what to put back] (the address as its hint).
 */
export function scrub(text, secrets = []) {
  let out = String(text ?? '')
  for (const entry of secrets) {
    const [s, put] = Array.isArray(entry) ? entry : [entry, '[hidden]']
    if (!s || String(s).length < 4) continue
    out = out.replace(new RegExp(reEscape(String(s)), 'gi'), () => put || '[hidden]')
  }
  return out
}

/**
 * One voucher email: which kind it is and its values, for buildGuestEmail().
 * parts:
 *   kind        buyer | recipient | resend (the voucher_emails row's)
 *   role        whose address: buyer | recipient
 *   voucher     the vouchers row (its rules, people, dates)
 *   code        the code (plain), handed on only when the email shows it
 *   origin      the site's address (https://slug.root or a custom domain), or null
 *   token       the page token (pageToken()), or null
 *   tz          the selling venue's time zone (Head office's)
 *   venues      [{ id, name }] for where it is valid
 *   terms       the group's terms (Gift vouchers > Settings), for a voucher with none of its own
 *   at          now (the job's clock): whether a gift is still to be sent
 * -> { kindId, fields, details, showCode }. The receipt (D15) is handed no
 * code, page or QR. No personal detail goes in the subject (the kinds'
 * subjects may hold only {brand}).
 */
export function voucherEmail({ kind, role, voucher, code = '', origin = null, token = null, tz = 'Europe/London', venues = [], terms = '', at = new Date() }) {
  const v = voucher || {}
  const kindId = kindFor({ kind, role, voucher: v })
  const showCode = kindId !== RECEIPT_KIND
  const urls = showCode ? voucherUrls(origin, token) : { page: '', qr: '' }
  const fields = fieldsFor({ kindId, voucher: v, role, venues, terms, tz, voucherLink: urls.page, at })
  const details = detailsFor({ kindId, voucher: v, fields, code: showCode ? code : '', qrUrl: urls.qr, at })
  return { kindId, fields, details, showCode }
}

/**
 * Who a voucher email comes from, by name (business names): the settings'
 * From name; else the venue's email From name (sender: mailVenue()'s
 * { venue, settings }, the selling venue's mail settings first); else the
 * Brand name by the names rule (brand().names.brand: Brand & theme's Brand
 * name, else the Account name); else `fallback`. { name, source: 'own' |
 * 'venue' | 'brand' | 'account' | 'none', venue: the venue's name for 'venue' }.
 */
export function senderName(fromName, sender, b, fallback = 'Gift vouchers') {
  const own = String(fromName || '').trim()
  if (own) return { name: own, source: 'own', venue: null }
  const venue = String(sender?.settings?.from_name || '').trim()
  if (venue) return { name: venue, source: 'venue', venue: sender?.venue?.name || null }
  const entry = b?.names?.brand
  if (entry?.name) return { name: entry.name, source: entry.source, venue: null }
  return { name: fallback, source: 'none', venue: null }
}

/**
 * What an empty From name uses, for the line under the box on Gift vouchers >
 * Settings: senderName() with no From name of its own and the default
 * venue's mail settings (a voucher sold at a venue with its own email From
 * name uses that venue's). line: "Using your brand name: One Thai" (the names
 * rule's usingLine()), "Using the Ware kitchen venue's email From name:
 * Ware", or null.
 */
export async function senderFallback(tx, tenantId, b = null) {
  const [sender, theBrand] = await Promise.all([mailVenue(tx, tenantId), b || brand(tx, tenantId)])
  const who = senderName('', sender, theBrand)
  const line = who.source === 'venue'
    ? 'Using ' + (who.venue ? 'the ' + who.venue + ' venue\'s' : 'your venue\'s') + ' email From name: ' + who.name
    : usingLine({ name: who.name, source: who.source })
  return { ...who, line }
}

/**
 * What one claimed email needs, read as its tenant: the email row again (a
 * forget or a new address since the claim wins), the voucher with its code,
 * the brand, the site's address, the mail settings, and the email built
 * (buildGuestEmail(): drawn by the caller after this transaction). { skip:
 * words } when it can't go (the voucher cancelled, used, expired or gone, the
 * address cleared); { hold: words } while the voucher is on hold
 * (emailProblem()). sent: the code's hash and the sealed address it is built
 * from, which stillSame() compares after the send.
 */
async function emailParts(tx, r, now) {
  const [e] = await tx`SELECT * FROM voucher_emails WHERE id = ${r.id} AND tenant_id = ${r.tenant_id}`
  if (!e || e.sent_at || e.failed_at) return { gone: true }
  if (!e.to_secret) return { skip: 'There is no address to send it to' }
  const v = await loadVoucher(tx, r.tenant_id, e.voucher_id)
  const why = emailProblem(v)
  if (why?.wait) return { hold: why.wait }
  if (why) return { skip: why.give_up }
  const [b, site, home, settings, sender, venues] = await Promise.all([
    brand(tx, r.tenant_id),
    tenantSite(tx, r.tenant_id),
    homeVenue(tx, r.tenant_id),
    ensureSettings(tx, r.tenant_id),
    mailVenue(tx, r.tenant_id, v.sold_venue_id),
    tx`SELECT id, name FROM venues WHERE tenant_id = ${r.tenant_id} ORDER BY name, id`,
  ])
  const code = unseal(v.code_secret) || ''
  const token = pageToken(v)
  const tz = v.sold_venue_tz || home?.timezone || 'Europe/London'
  const built = voucherEmail({ kind: e.kind, role: e.to_role, voucher: v, code, origin: site?.origin || null, token, tz, venues, terms: b.terms, at: now })
  const email = await buildGuestEmail(tx, { tenantId: r.tenant_id, kindId: built.kindId, fields: built.fields, details: built.details })
  const words = settings.settings.email || {}
  const who = senderName(words.from_name, sender, b, home?.name || 'Gift vouchers')
  const mail = mailFrom(sender.settings, sender.venue?.name)
  const to = unseal(e.to_secret)
  return {
    to,
    email,
    delivers: built.showCode,
    from: { name: who.name, email: mail.from.email },
    replyTo: words.reply_to || mail.replyTo,
    provider: mail.provider,
    credentials: mail.credentials,
    // Taken out of a provider's error: the code, its formatted form, the page
    // token, and the address (in any case, plain or %-encoded) as its hint.
    secrets: [code, formatCode(code), token, [to, e.to_hint], [encodeURIComponent(to || ''), e.to_hint]],
    sent: { code_hash: v.code_hash, to_secret: e.to_secret, to_hint: e.to_hint, shows_code: built.showCode },
  }
}

/**
 * After an email went: whether the voucher's code and the row's address are
 * still the ones it was built from. A new code made (reissueCode()) or a new
 * recipient email given (changeRecipient()) while the provider had it found
 * the row still waiting and took it as theirs, so it went with the old code
 * or to the old address: this row is kept as what went (its hint put back)
 * and the email is queued again (a new address: the same kind to it; a new
 * code: Send again to the holder on file), due at once. Locks the voucher
 * and then the email row, the order those (and a forget) take them in.
 */
async function stillSame(tx, r, sent, by = null) {
  const [v] = await tx`SELECT code_hash FROM vouchers WHERE id = ${r.voucher_id} AND tenant_id = ${r.tenant_id} FOR UPDATE`
  const [e] = await tx`SELECT to_secret, to_hint FROM voucher_emails WHERE id = ${r.id} AND tenant_id = ${r.tenant_id} FOR UPDATE`
  if (!v || !e) return
  const readdressed = !!e.to_secret && e.to_secret !== sent.to_secret
  const newCode = sent.shows_code && v.code_hash !== sent.code_hash
  if (readdressed) {
    await tx`UPDATE voucher_emails SET to_hint = ${sent.to_hint} WHERE id = ${r.id} AND tenant_id = ${r.tenant_id}`
    await tx`
      INSERT INTO voucher_emails (tenant_id, voucher_id, sale_id, kind, to_role, to_secret, to_hint, due_at, created_by)
      SELECT tenant_id, voucher_id, sale_id, kind, to_role, ${e.to_secret}, ${e.to_hint}, now(), ${by}
        FROM voucher_emails WHERE id = ${r.id} AND tenant_id = ${r.tenant_id}`
  } else if (newCode) {
    await queueEmail(tx, await loadVoucher(tx, r.tenant_id, r.voucher_id), { kind: 'resend', by })
  }
}

/** Send one claimed email (the job's clock is `now`). -> true when sent. Never throws. */
async function sendOne(r, log, now = new Date()) {
  const set = fields => withTenant(r.tenant_id, tx => tx`
    UPDATE voucher_emails SET ${tx(fields)} WHERE id = ${r.id} AND tenant_id = ${r.tenant_id}`)
  let secrets = []
  try {
    const parts = await withTenant(r.tenant_id, tx => emailParts(tx, r, now))
    if (parts.gone) return false
    if (parts.skip) {
      await set({ failed_at: new Date(), to_secret: null, last_error: parts.skip })
      return false
    }
    if (parts.hold) {
      // On hold: looked at again later, the try the claim counted given back.
      await withTenant(r.tenant_id, tx => tx`
        UPDATE voucher_emails
           SET due_at = ${new Date(Math.max(Date.now(), now.getTime()) + HOLD_MINUTES * 60_000)},
               tries = GREATEST(tries - 1, 0), last_error = ${parts.hold}
         WHERE id = ${r.id} AND tenant_id = ${r.tenant_id}`)
      return false
    }
    secrets = parts.secrets
    // Drawn after the tenant's transaction (MJML compiles off it).
    const { subject, html, text } = await renderGuestEmail(parts.email)
    await sendEmail({ tenantId: r.tenant_id, provider: parts.provider, credentials: parts.credentials, from: parts.from, to: parts.to, replyTo: parts.replyTo, subject, html, text })
    await withTenant(r.tenant_id, async tx => {
      await stillSame(tx, r, parts.sent)
      // The address goes once it is sent: the hint stays for the office. Sent
      // wins over a forget or an address taken off while it was on its way.
      await tx`UPDATE voucher_emails SET sent_at = now(), to_secret = NULL, last_error = NULL, failed_at = NULL
                WHERE id = ${r.id} AND tenant_id = ${r.tenant_id}`
      if (parts.delivers) {
        await tx`UPDATE vouchers SET delivered_at = COALESCE(delivered_at, now()), updated_at = now()
                  WHERE id = ${r.voucher_id} AND tenant_id = ${r.tenant_id}`
      }
    })
    return true
  } catch (err) {
    const why = scrub(String(err?.message || err), secrets).slice(0, 300)
    const tries = Number(r.tries) || 1
    log?.warn({ email: r.id, tries, err: why }, 'Gift voucher email not sent')
    // Only while it is still waiting: a forget or an address taken off since
    // gave it up already, with its own words (and no hint left to name).
    const fields = tries >= EMAIL_TRIES
      ? { failed_at: new Date(), to_secret: null, last_error: why }
      : { due_at: new Date(Date.now() + retryMinutes(tries) * 60_000), last_error: why }
    await withTenant(r.tenant_id, tx => tx`
      UPDATE voucher_emails SET ${tx(fields)}
       WHERE id = ${r.id} AND tenant_id = ${r.tenant_id} AND sent_at IS NULL AND failed_at IS NULL`).catch(() => {})
    return false
  }
}

/**
 * Send the voucher emails that are due (the minute job; a test may pass
 * tenantId and at). Claimed in system mode, a few at a time, under a row lock
 * that skips rows another process holds: the claim moves due_at on by
 * LEASE_MINUTES and counts the try, so a second process never sends the same
 * email (and one that died mid-send leaves it to be tried again after the
 * lease). Each is then sent as its tenant (sendOne()). Never throws.
 * -> how many were sent
 */
export async function sendDueEmails({ tenantId = null, log = null, at = null, limit = 25 } = {}) {
  let sent = 0
  try {
    const now = at ? new Date(at) : new Date()
    const rows = await systemSql`
      UPDATE voucher_emails e
         SET due_at = GREATEST(now(), ${now}::timestamptz) + make_interval(mins => ${LEASE_MINUTES}), tries = e.tries + 1
       WHERE e.id IN (
         SELECT w.id FROM voucher_emails w
          WHERE w.sent_at IS NULL AND w.failed_at IS NULL AND w.due_at <= ${now}
            ${tenantId ? systemSql`AND w.tenant_id = ${tenantId}` : systemSql``}
          ORDER BY w.due_at, w.id
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
      RETURNING e.id, e.tenant_id, e.voucher_id, e.tries`
    for (const r of rows) {
      if (await sendOne(r, log, now)) sent++
    }
  } catch (err) {
    log?.warn({ err: err?.message }, 'Gift voucher emails not sent')
  }
  return sent
}
