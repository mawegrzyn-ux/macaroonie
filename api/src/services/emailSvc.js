// src/services/emailSvc.js
//
// Pluggable email delivery service.
//
// Supports five providers, selectable per-venue via venue_email_settings.email_provider:
//   sendgrid  — SendGrid Web API v3 (default, uses SENDGRID_API_KEY env)
//   postmark  — Postmark transactional API (recommended for low-volume + branded click domain)
//   mailgun   — Mailgun API (US or EU region)
//   ses       — AWS SES via @aws-sdk/client-ses (lazy-loaded, same as S3)
//   smtp      — generic SMTP via nodemailer (lazy-loaded)
//
// Usage:
//   const { sendEmail } = await import('./services/emailSvc.js')
//   await sendEmail({
//     tenantId,                        // whose email it is; null: the platform's own
//     provider: 'sendgrid',
//     credentials: { apiKey: '...' },   // per-venue or from env
//     from:    { name: 'Wingstop', email: 'noreply@wingstop.com' },
//     to:      'guest@example.com',
//     replyTo: 'hello@wingstop.com',
//     subject: 'Your booking is confirmed',
//     html:    '<html>...</html>',
//     text:    'Your booking is confirmed ...',   // optional: the plain-text part
//     attachments: [{ filename: 'PO-00012.pdf', contentType: 'application/pdf', content: buffer }],  // optional
//     cc:      ['a@b.com'],                                                                      // optional
//   })
//   → { provider: 'sendgrid', providerId: 'sg_abc123', status: 'sent' }
//
// text (guest emails send one, from the same design as the HTML: the email
// designer's spec 3.2) goes as each provider's plain-text part: SendGrid's
// text/plain content first, Postmark's TextBody, Mailgun's text, SES's
// Body.Text (multipart/alternative in the raw message), nodemailer's text.
// A call without text (reports, supplier orders) sends HTML only, as before.

import { unseal } from './vault.js'
import { env } from '../config/env.js'
import { isPractice } from './practice.js'

// ── SendGrid ────────────────────────────────────────────────

async function sendViaSendGrid({ credentials, from, to, cc, replyTo, subject, html, text, attachments }) {
  const apiKey = credentials?.apiKey || env.SENDGRID_API_KEY
  if (!apiKey) throw new Error('SendGrid API key not configured')

  const body = {
    personalizations: [{ to: [{ email: to }], ...(cc?.length ? { cc: cc.map(email => ({ email })) } : {}) }],
    from: { email: from.email, name: from.name },
    subject,
    // SendGrid wants text/plain before text/html.
    content: [...(text ? [{ type: 'text/plain', value: text }] : []), { type: 'text/html', value: html }],
    // Guest emails must not wrap the manage link in a click-tracking
    // redirect (http://urlNNNN.brand.com/ls/click?upn=…). Those branded
    // tracking hosts are often HTTP-only and trip "not a secure domain".
    tracking_settings: {
      click_tracking: { enable: false, enable_text: false },
    },
  }
  if (replyTo) body.reply_to = { email: replyTo }

  if (attachments?.length) {
    body.attachments = attachments.map(a => ({
      content: Buffer.from(a.content).toString('base64'), filename: a.filename, type: a.contentType, disposition: 'attachment',
    }))
  }

  const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization:  `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  if (!res.ok) {
    const err = await res.text().catch(() => '')
    throw new Error(`SendGrid ${res.status}: ${err}`)
  }

  return {
    provider:   'sendgrid',
    providerId: res.headers.get('x-message-id') || null,
    status:     'sent',
  }
}

// ── Postmark ────────────────────────────────────────────────
//
// Postmark uses a single Server Token per "server" (in their UI). Each
// server has one or more message streams — by default `outbound` for
// transactional. We pass `MessageStream` so booking emails always go
// through the transactional stream (better deliverability, separate IP
// pool from broadcast/marketing).
//
// Custom domains: configured via Sender Signatures in the Postmark UI.
// Once a Sender Signature is verified, any From address on that domain
// works. Postmark auto-rotates DKIM and manages return-path.
//
// Branded click domain: configured per-server in Postmark UI as
// "Custom Tracking Domain". Postmark provides a CNAME, you add it to
// your DNS, Postmark provisions the cert. Unlike SendGrid this Just
// Works — no manual cert dance.

async function sendViaPostmark({ credentials, from, to, cc, replyTo, subject, html, text, attachments }) {
  // Trim — Postmark's "Request does not contain a valid Server token" error
  // is also produced when the token has leading/trailing whitespace from paste.
  const serverToken  = credentials?.apiKey?.trim()
  const messageStream = (credentials?.stream || 'outbound').trim()
  if (!serverToken) throw new Error('Postmark server token required')

  const body = {
    From:          from.name ? `"${from.name}" <${from.email}>` : from.email,
    To:            to,
    Subject:       subject,
    HtmlBody:      html,
    MessageStream: messageStream,
  }
  if (text) body.TextBody = text
  if (replyTo) body.ReplyTo = replyTo
  if (cc?.length) body.Cc = cc.join(', ')
  if (attachments?.length) {
    body.Attachments = attachments.map(a => ({
      Name: a.filename, Content: Buffer.from(a.content).toString('base64'), ContentType: a.contentType,
    }))
  }

  const res = await fetch('https://api.postmarkapp.com/email', {
    method: 'POST',
    headers: {
      'Accept':                 'application/json',
      'Content-Type':           'application/json',
      'X-Postmark-Server-Token': serverToken,
    },
    body: JSON.stringify(body),
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    // Postmark error shape: { ErrorCode, Message }
    throw new Error(`Postmark ${res.status} (${data.ErrorCode}): ${data.Message || 'unknown error'}`)
  }

  return {
    provider:   'postmark',
    providerId: data.MessageID || null,
    status:     data.ErrorCode === 0 ? 'sent' : 'queued',
  }
}

// ── Mailgun ─────────────────────────────────────────────────

async function sendViaMailgun({ credentials, from, to, cc, replyTo, subject, html, text, attachments }) {
  const apiKey = credentials?.apiKey
  const domain = credentials?.domain
  const region = (credentials?.region || 'us').toLowerCase()
  // EU customers MUST use api.eu.mailgun.net — the US endpoint will silently
  // return 401 on EU keys with no helpful error.
  const apiBase = region === 'eu' ? 'https://api.eu.mailgun.net/v3' : 'https://api.mailgun.net/v3'
  if (!apiKey || !domain) throw new Error('Mailgun API key and domain required')

  // Multipart only when there are files (URL-encoded otherwise, as before).
  const form = attachments?.length ? new FormData() : new URLSearchParams()
  form.append('from', `${from.name} <${from.email}>`)
  form.append('to', to)
  if (cc?.length) form.append('cc', cc.join(', '))
  form.append('subject', subject)
  form.append('html', html)
  if (text) form.append('text', text)
  if (replyTo) form.append('h:Reply-To', replyTo)
  for (const a of attachments || []) {
    form.append('attachment', new Blob([a.content], { type: a.contentType }), a.filename)
  }

  const res = await fetch(`${apiBase}/${domain}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`api:${apiKey}`).toString('base64')}`,
    },
    body: form,
  })

  if (!res.ok) {
    const err = await res.text().catch(() => '')
    throw new Error(`Mailgun ${res.status}: ${err}`)
  }

  const data = await res.json().catch(() => ({}))
  return {
    provider:   'mailgun',
    providerId: data.id || null,
    status:     'sent',
  }
}

// ── AWS SES ─────────────────────────────────────────────────

async function sendViaSES({ credentials, from, to, cc, replyTo, subject, html, text, attachments }) {
  const { SESClient, SendEmailCommand, SendRawEmailCommand } = await import('@aws-sdk/client-ses')
  const client = new SESClient({
    region:      credentials?.region || env.S3_REGION || 'eu-west-1',
    credentials: (credentials?.accessKeyId && credentials?.secretAccessKey) ? {
      accessKeyId:     credentials.accessKeyId,
      secretAccessKey: credentials.secretAccessKey,
    } : undefined,
  })

  // Files need a raw MIME message; plain emails keep the simple call.
  if (attachments?.length) {
    const raw = buildMime({ from, to, cc, replyTo, subject, html, text, attachments })
    const result = await client.send(new SendRawEmailCommand({ RawMessage: { Data: raw } }))
    return { provider: 'ses', providerId: result.MessageId || null, status: 'sent' }
  }

  const params = {
    Source:      `${from.name} <${from.email}>`,
    Destination: { ToAddresses: [to], ...(cc?.length ? { CcAddresses: cc } : {}) },
    Message: {
      Subject: { Data: subject, Charset: 'UTF-8' },
      Body:    { ...(text ? { Text: { Data: text, Charset: 'UTF-8' } } : {}), Html: { Data: html, Charset: 'UTF-8' } },
    },
  }
  if (replyTo) params.ReplyToAddresses = [replyTo]

  const result = await client.send(new SendEmailCommand(params))
  return {
    provider:   'ses',
    providerId: result.MessageId || null,
    status:     'sent',
  }
}

// ── SMTP (nodemailer) ───────────────────────────────────────

async function sendViaSMTP({ credentials, from, to, cc, replyTo, subject, html, text, attachments }) {
  const nodemailer = await import('nodemailer')
  const transport  = nodemailer.default.createTransport({
    host:   credentials?.host,
    port:   credentials?.port || 587,
    // Not set: TLS from the start only on 465; 587 and 25 upgrade with STARTTLS.
    secure: credentials?.secure ?? (Number(credentials?.port || 587) === 465),
    auth: {
      user: credentials?.user,
      pass: credentials?.pass,
    },
  })

  const info = await transport.sendMail({
    from:    `"${from.name}" <${from.email}>`,
    to,
    cc:      cc?.length ? cc : undefined,
    replyTo: replyTo || undefined,
    subject,
    html,
    text: text || undefined,
    attachments: (attachments || []).map(a => ({ filename: a.filename, content: a.content, contentType: a.contentType })),
  })

  return {
    provider:   'smtp',
    providerId: info.messageId || null,
    status:     'sent',
  }
}

// Raw MIME (SES with attachments): the body (HTML, or with text a
// multipart/alternative of the text then the HTML) + base64 files.
export function buildMime({ from, to, cc, replyTo, subject, html, text, attachments = [] }) {
  const boundary = 'mac' + Math.random().toString(36).slice(2)
  const alt = 'alt' + Math.random().toString(36).slice(2)
  const b64 = buf => Buffer.from(buf).toString('base64').replace(/(.{76})/g, '$1\r\n')
  const enc = s => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`
  const lines = [
    `From: ${enc(from.name || from.email)} <${from.email}>`,
    `To: ${to}`,
    ...(cc?.length ? [`Cc: ${cc.join(', ')}`] : []),
    ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
    `Subject: ${enc(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    ...(text
      ? [
          `Content-Type: multipart/alternative; boundary="${alt}"`,
          '',
          `--${alt}`,
          'Content-Type: text/plain; charset=UTF-8',
          'Content-Transfer-Encoding: base64',
          '',
          b64(Buffer.from(text, 'utf8')),
          `--${alt}`,
          'Content-Type: text/html; charset=UTF-8',
          'Content-Transfer-Encoding: base64',
          '',
          b64(Buffer.from(html, 'utf8')),
          `--${alt}--`,
        ]
      : [
          'Content-Type: text/html; charset=UTF-8',
          'Content-Transfer-Encoding: base64',
          '',
          b64(Buffer.from(html, 'utf8')),
        ]),
  ]
  for (const a of attachments) {
    lines.push(`--${boundary}`, `Content-Type: ${a.contentType}; name="${a.filename}"`,
      'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${a.filename}"`, '', b64(a.content))
  }
  lines.push(`--${boundary}--`, '')
  return Buffer.from(lines.join('\r\n'))
}

// ── Public API ──────────────────────────────────────────────

const PROVIDERS = {
  sendgrid: sendViaSendGrid,
  postmark: sendViaPostmark,
  mailgun:  sendViaMailgun,
  ses:      sendViaSES,
  smtp:     sendViaSMTP,
}

/**
 * Sends one email. `tenantId` says whose it is (null: the platform's own) and
 * must be given: a practice group's email is dropped here, answered as sent by
 * 'practice', so whatever follows a sent email can be tried out there.
 */
export async function sendEmail({ tenantId, provider = 'sendgrid', credentials, from, to, cc, replyTo, subject, html, text, attachments }) {
  if (tenantId === undefined) throw new Error('sendEmail() needs the tenant the email is from (null for the platform\'s own)')
  if (await isPractice(tenantId)) return { provider: 'practice', providerId: null }
  const fn = PROVIDERS[provider]
  if (!fn) throw new Error(`Unknown email provider: ${provider}`)
  return fn({ credentials, from, to, cc, replyTo, subject, html, text, attachments })
}

// Provider credentials from a venue_email_settings row, falling back to
// the platform env keys. Shared by booking, order and purchase order emails
// and the test send. The keys are stored sealed (migration 179): this is the
// one place they are unsealed.
export function emailCredentials(settings, env) {
  const provider = settings?.email_provider || 'sendgrid'
  const apiKey = unseal(settings?.provider_api_key)
  const credentials = {}
  if (provider === 'sendgrid') {
    credentials.apiKey = apiKey || env.SENDGRID_API_KEY
  } else if (provider === 'postmark') {
    credentials.apiKey = apiKey
    credentials.stream = settings?.provider_domain || 'outbound'   // re-uses provider_domain for stream name
  } else if (provider === 'mailgun') {
    credentials.apiKey = apiKey
    credentials.domain = settings?.provider_domain
    credentials.region = settings?.provider_region || 'us'
  } else if (provider === 'ses') {
    credentials.region          = settings?.provider_region || env.S3_REGION
    credentials.accessKeyId     = apiKey
    credentials.secretAccessKey = unseal(settings?.provider_secret)
  } else if (provider === 'smtp') {
    credentials.host   = settings?.smtp_host
    credentials.port   = settings?.smtp_port
    credentials.user   = settings?.smtp_user
    credentials.pass   = unseal(settings?.smtp_pass)
    credentials.secure = settings?.smtp_secure
  }
  return { provider, credentials }
}
