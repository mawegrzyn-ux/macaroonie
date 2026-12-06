// src/services/voucherEmails.js
//
// Gift voucher emails (gift vouchers step V5, migration 329; docs/VOUCHERS.md
// 8 Emails, 13). Built-in HTML in the brand's colours, sent from the
// voucher_emails rows voucherSvc.js queues (queueEmail(): office issue, a
// new code, Send again), by the minute job (jobs/vouchers.js).
//
//   voucherEmail(parts)        { subject, html }: one email, every value escaped
//     the voucher (to its holder): the value or what it buys, from, the
//       message, the code as text, a hosted QR picture (GET
//       /voucher-api/qr/<token>.png: mail apps block data pictures), View your
//       voucher (/v/<token>), expiry, where it is valid, how to spend it, terms
//     the buyer's copy of a gift emailed to someone else: a receipt with the
//       number, the value, the recipient's first name and the send date, never
//       the code, the QR or the page (D15, emailShowsCode())
//   sendDueEmails({ tenantId, log, at })   the job: claims due rows in system
//       mode under a row lock (FOR UPDATE SKIP LOCKED, moving due_at on by
//       LEASE_MINUTES), so two processes never send one email; each is then
//       read and sent as its tenant, with emailSvc sendEmail() and the
//       tenant's mail settings (the selling venue's, else the default widget
//       venue's, else any venue's); From: senderName() (the settings' From
//       name, the venue's, the Brand name by the names rule). A failure is tried again after
//       retryMinutes(tries), up to EMAIL_TRIES, with last_error; then given up
//       (failed_at). A voucher on hold holds its emails back (emailProblem():
//       looked at again every HOLD_MINUTES, no try counted, last_error
//       EMAIL_HELD; unfreezeVoucher() makes them due at once). Once sent, a
//       code or an address changed while the provider had it (a new code, a
//       new recipient email) queues the email again (stillSame()). Never throws.
//
// The code is a bearer credential: it is read (unsealed) only to build the
// email, never stored in voucher_emails, never logged, and taken out of a
// provider's error before it becomes last_error (scrub()), as is the page
// token; the address it went to is put back as its hint (providers name it:
// Postmark's inactive recipient, an SMTP 550), so last_error, which View
// reads, never holds more of a person than to_hint does. Voucher emails
// aren't written to email_log (bookings' log and report): voucher_emails is
// their record, listed on the voucher's drawer. The recipient's address is
// used only to deliver: never opted in, never made a customer (D26).

import { systemSql, withTenant } from '../config/db.js'
import { env } from '../config/env.js'
import { sendEmail, emailCredentials } from './emailSvc.js'
import { unseal } from './vault.js'
import { loadVoucher, brand, ensureSettings, homeVenue, pageToken, queueEmail } from './voucherSvc.js'
import { tenantSite } from './loyaltySvc.js'
import { contextFor } from '../../../shared/voucherLayout.js'
import { usingLine } from '../../../shared/businessNames.js'
import { emailShowsCode, emailProblem, balanceWords, dayWords, formatCode, spendWords } from '../../../shared/vouchers.js'

/** Tries before an email is given up (about ten hours of backing off). */
export const EMAIL_TRIES = 8
/** How long one process has to send an email it claimed before another may take it. */
export const LEASE_MINUTES = 10
/** How often an email held back for a voucher on hold is looked at again (taking it off hold makes it due at once). */
export const HOLD_MINUTES = 15
/** Minutes to wait after the nth failed try: 5, 10, 20... up to 6 hours. */
export const retryMinutes = tries => Math.min(5 * 2 ** Math.max(0, tries - 1), 360)

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]))
const HEX = /^#[0-9a-f]{6}$/i
const hex = (v, d) => (typeof v === 'string' && HEX.test(v) ? v : d)
function lum(h) {
  const n = parseInt(h.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(x => { const c = x / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}
/** An address a mail app can open: the site's own path made absolute, else http(s) only. */
function absUrl(u, origin) {
  const s = String(u || '').trim()
  if (/^https?:\/\//i.test(s)) return s
  if (s.startsWith('/') && !s.startsWith('//') && origin) return origin + s
  return ''
}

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

const firstName = n => String(n || '').trim().split(/\s+/)[0] || ''

/**
 * One voucher email as { subject, html }. parts:
 *   kind        buyer | recipient | resend
 *   role        whose address: buyer | recipient
 *   voucher     the vouchers row (its rules, people, dates)
 *   code        the code (plain), used only when emailShowsCode()
 *   brand       { name, logo_url, colours, terms } (voucherSvc brand())
 *   origin      the site's address (https://slug.root or a custom domain), or null
 *   token       the page token (pageToken()), or null
 *   tz          the selling venue's time zone (Head office's)
 *   venues      [{ id, name }] for where it is valid
 * No personal detail goes in the subject (names, the code): only the brand.
 */
export function voucherEmail({ kind, role, voucher, code = '', brand: b = {}, origin = null, token = null, tz = 'Europe/London', venues = [] }) {
  const v = voucher || {}
  const showCode = emailShowsCode(v, role)
  const ctx = contextFor({ ...v, code: showCode ? code : '' }, null, { name: b.name, logo_url: b.logo_url, venues, terms: b.terms }, { tz })
  const c = b.colours || {}
  const primary = hex(c.primary, '#630812')
  const onPrimary = lum(primary) > 0.45 ? '#111111' : '#ffffff'
  const text = hex(c.text, '#1a1a1a')
  const muted = hex(c.muted, '#666666')
  const surface = hex(c.surface, '#f9f6f1')
  const border = hex(c.border, '#e5e7eb')
  const accent = hex(c.accent, primary)
  const brandName = String(b.name || '').trim()
  const urls = showCode ? voucherUrls(origin, token) : { page: '', qr: '' }
  const isItem = v.kind === 'item'
  // The voucher itself shows what is on it now, as its page does (balanceWords(), wave 3 merge fixes:
  // "£60" "left (sold for £50)"); a gift's receipt shows what was bought.
  const now = !isItem && showCode ? balanceWords(v) : null
  const what = isItem ? ctx.item : now ? now.value : ctx.value
  const left = now ? now.sub : ''
  const giftTo = firstName(v.recipient_name)
  const sendDay = v.deliver_on_text || (typeof v.deliver_on === 'string' ? v.deliver_on : '')
  const later = !!(v.deliver_at && !v.delivered_at && new Date(v.deliver_at) > new Date())

  const p = (html, style = '') => '<p style="margin:0 0 12px;' + style + '">' + html + '</p>'
  const row = (label, value) => value
    ? '<tr><td style="padding:6px 12px 6px 0;color:' + muted + ';white-space:nowrap;vertical-align:top">' + esc(label) + '</td><td style="padding:6px 0;vertical-align:top">' + value + '</td></tr>'
    : ''
  let subject
  let body = ''
  if (!showCode) {
    // The buyer's receipt for a gift emailed to someone else (D15): no code, no QR, no page.
    subject = 'Your ' + (brandName ? brandName + ' ' : '') + 'gift voucher receipt'
    body += '<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3">Thank you for your gift voucher</h1>'
    body += p(later && sendDay
      ? 'We\'ll email it to ' + esc(giftTo || 'them') + ' on ' + esc(dayWords(sendDay)) + '.'
      : 'We\'ve emailed it to ' + esc(giftTo || 'them') + '.')
    body += '<table role="presentation" style="border-collapse:collapse;font-size:15px;margin:0 0 16px">'
      + row('Voucher', esc(v.voucher_no))
      + row(isItem ? 'It buys' : 'Value', esc(what))
      + row('For', esc(giftTo))
      + row(later ? 'Sending on' : 'Sent on', sendDay ? esc(dayWords(sendDay)) : '')
      + row('Can be spent until', esc(ctx.expiry))
      + '</table>'
    body += p('The code is in their email only: whoever has it can spend the voucher. Keep this email as your receipt.', 'color:' + muted + ';font-size:13px')
  } else {
    const gift = role === 'recipient' && kind === 'recipient' && (v.from_name || v.buyer_name)
    subject = (gift ? 'You\'ve been sent a ' : 'Your ') + (brandName ? brandName + ' ' : '') + 'gift voucher'
    const hello = firstName(role === 'recipient' ? v.recipient_name : v.buyer_name)
    body += '<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3">'
      + (gift ? esc(ctx.from) + ' sent you a gift voucher' : 'Your gift voucher') + '</h1>'
    if (hello) body += p('Hello ' + esc(hello) + ',')
    body += '<div style="background:' + primary + ';color:' + onPrimary + ';border-radius:12px;padding:20px;margin:0 0 16px;text-align:center">'
      + '<div style="font-size:' + (isItem ? '22' : '36') + 'px;font-weight:700;line-height:1.2">' + esc(what) + '</div>'
      + (left ? '<div style="font-size:14px;margin-top:6px">' + esc(left) + '</div>' : '')
      + (brandName ? '<div style="font-size:14px;margin-top:6px;opacity:.85">' + esc(brandName) + '</div>' : '')
      + '</div>'
    if (ctx.from && role === 'recipient') body += p('From <strong>' + esc(ctx.from) + '</strong>')
    if (ctx.message) {
      body += '<blockquote style="margin:0 0 16px;padding:12px 16px;border-left:4px solid ' + accent + ';background:' + surface + ';font-style:italic">'
        + esc(ctx.message).replace(/\r?\n/g, '<br>') + '</blockquote>'
    }
    body += '<div style="border:1px solid ' + border + ';border-radius:12px;padding:16px;margin:0 0 16px;text-align:center">'
      + '<div style="font-size:13px;color:' + muted + ';margin-bottom:6px">Your code</div>'
      + '<div style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:24px;font-weight:700;letter-spacing:2px">' + esc(ctx.code) + '</div>'
      + (urls.qr ? '<img src="' + esc(urls.qr) + '" width="160" height="160" alt="QR code for your voucher" style="display:block;margin:12px auto 0;width:160px;height:160px;border:0" />' : '')
      + '</div>'
    if (urls.page) {
      body += '<p style="margin:0 0 16px;text-align:center"><a href="' + esc(urls.page) + '" style="display:inline-block;background:' + primary
        + ';color:' + onPrimary + ';text-decoration:none;font-weight:600;padding:14px 24px;border-radius:10px">View your voucher</a></p>'
    }
    body += '<table role="presentation" style="border-collapse:collapse;font-size:15px;margin:0 0 16px">'
      + row('Voucher', esc(v.voucher_no))
      + row('Can be spent until', esc(ctx.expiry))
      + row('Valid at', esc(ctx.valid_at ? ctx.valid_at[0].toUpperCase() + ctx.valid_at.slice(1) : ''))
      + '</table>'
    const how = spendWords(v)
    if (how) body += p(esc(how))
    body += p('Keep this email safe: whoever has the code can spend the voucher, like cash.', 'color:' + muted + ';font-size:13px')
  }
  if (ctx.terms) body += p(esc(ctx.terms), 'color:' + muted + ';font-size:12px')
  const logo = absUrl(b.logo_url, origin)
  const head = logo
    ? '<img src="' + esc(logo) + '" alt="' + esc(brandName) + '" style="max-height:48px;max-width:200px;border:0" />'
    : '<span style="font-size:18px;font-weight:700">' + esc(brandName) + '</span>'
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>'
    + '<body style="margin:0;padding:0;background:' + surface + '">'
    + '<div style="max-width:560px;margin:0 auto;padding:24px 16px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:' + text + ';line-height:1.5">'
    + '<div style="padding:0 0 16px">' + head + '</div>'
    + '<div style="background:#ffffff;border:1px solid ' + border + ';border-radius:16px;padding:24px">' + body + '</div>'
    + '</div></body></html>'
  return { subject, html, showCode }
}

/** The tenant's mail settings: the selling venue's, else the default widget venue's, else any venue's (none: the platform's). */
async function mailSettings(tx, tenantId, venueId = null) {
  const [row] = await tx`
    SELECT s.*, v.name AS venue_name FROM venue_email_settings s
      JOIN venues v ON v.id = s.venue_id AND v.tenant_id = s.tenant_id
      LEFT JOIN tenant_site ts ON ts.tenant_id = s.tenant_id
     WHERE s.tenant_id = ${tenantId}
     ORDER BY (s.venue_id = ${venueId}::uuid) DESC NULLS LAST, (v.id = ts.default_widget_venue_id) DESC NULLS LAST, v.created_at, v.id
     LIMIT 1`
  return row || null
}

/**
 * Who a voucher email comes from, by name (business names): the settings'
 * From name; else the venue's email From name (the selling venue's mail
 * settings, mailSettings()); else the Brand name by the names rule
 * (brand().names.brand: Brand & theme's Brand name, else the Account name);
 * else `fallback`. { name, source: 'own' | 'venue' | 'brand' | 'account' |
 * 'none', venue: the venue's name for 'venue' }.
 */
export function senderName(fromName, mail, b, fallback = 'Gift vouchers') {
  const own = String(fromName || '').trim()
  if (own) return { name: own, source: 'own', venue: null }
  const venue = String(mail?.from_name || '').trim()
  if (venue) return { name: venue, source: 'venue', venue: mail.venue_name || null }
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
  const [mail, theBrand] = await Promise.all([mailSettings(tx, tenantId), b || brand(tx, tenantId)])
  const who = senderName('', mail, theBrand)
  const line = who.source === 'venue'
    ? 'Using ' + (who.venue ? 'the ' + who.venue + ' venue\'s' : 'your venue\'s') + ' email From name: ' + who.name
    : usingLine({ name: who.name, source: who.source })
  return { ...who, line }
}

/**
 * What one claimed email needs, read as its tenant: the email row again (a
 * forget or a new address since the claim wins), the voucher with its code,
 * the brand, the site's address, the mail settings. { skip: words } when it
 * can't go (the voucher cancelled, used, expired or gone, the address
 * cleared); { hold: words } while the voucher is on hold (emailProblem()).
 * sent: the code's hash and the sealed address it is built from, which
 * stillSame() compares after the send.
 */
async function emailParts(tx, r) {
  const [e] = await tx`SELECT * FROM voucher_emails WHERE id = ${r.id} AND tenant_id = ${r.tenant_id}`
  if (!e || e.sent_at || e.failed_at) return { gone: true }
  if (!e.to_secret) return { skip: 'There is no address to send it to' }
  const v = await loadVoucher(tx, r.tenant_id, e.voucher_id)
  const why = emailProblem(v)
  if (why?.wait) return { hold: why.wait }
  if (why) return { skip: why.give_up }
  const [b, site, home, settings, mail, venues] = await Promise.all([
    brand(tx, r.tenant_id),
    tenantSite(tx, r.tenant_id),
    homeVenue(tx, r.tenant_id),
    ensureSettings(tx, r.tenant_id),
    mailSettings(tx, r.tenant_id, v.sold_venue_id),
    tx`SELECT id, name FROM venues WHERE tenant_id = ${r.tenant_id} ORDER BY name, id`,
  ])
  const code = unseal(v.code_secret) || ''
  const token = pageToken(v)
  const tz = v.sold_venue_tz || home?.timezone || 'Europe/London'
  const built = voucherEmail({ kind: e.kind, role: e.to_role, voucher: v, code, brand: b, origin: site?.origin || null, token, tz, venues })
  const words = settings.settings.email || {}
  const sender = senderName(words.from_name, mail, b, home?.name || 'Gift vouchers')
  const to = unseal(e.to_secret)
  return {
    to,
    subject: built.subject,
    html: built.html,
    delivers: built.showCode,
    from: { name: sender.name, email: mail?.from_email || env.EMAIL_FROM },
    replyTo: words.reply_to || mail?.reply_to || null,
    mail,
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
    const parts = await withTenant(r.tenant_id, tx => emailParts(tx, r))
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
    const { provider, credentials } = emailCredentials(parts.mail, env)
    await sendEmail({ provider, credentials, from: parts.from, to: parts.to, replyTo: parts.replyTo, subject: parts.subject, html: parts.html })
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
