// src/services/textProviders/twilio.js: Twilio's Programmable Messaging
// (docs/TEXT_MESSAGES.md 2). Not SendGrid: the same company's email product,
// with other keys. An account is its Account SID and Auth Token; the token
// also signs the reports of what became of a text.
//
// Written from what is known of the API: its pages couldn't be opened from the
// build environment, and it has met only the stand-in (outstanding texts 845).

import { createHmac, timingSafeEqual } from 'node:crypto'
import { env } from '../../config/env.js'

const TIMEOUT_MS = 10_000
// A text still waiting at the network after this long is dropped, not delivered the next morning.
const VALID_SECONDS = 4 * 3600

async function call(account, path, form = null) {
  const res = await fetch(env.TWILIO_API_URL.replace(/\/+$/, '') + '/2010-04-01/Accounts/' + encodeURIComponent(account.account_id) + path, {
    method: form ? 'POST' : 'GET',
    headers: {
      authorization: 'Basic ' + Buffer.from(account.account_id + ':' + account.auth_token).toString('base64'),
      ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

// Twilio's error numbers, as the reasons shared by every provider (textWords.js has them in words).
const SENDER = new Set([21212, 21603, 21606, 21611, 21612, 21659, 21660, 21661])
const NUMBER = new Set([21211, 21214, 21217, 21614, 30005, 30006])
const REASONS = { 21408: 'country', 21608: 'trial', 21610: 'blocked', 30003: 'phone_off', 30004: 'blocked', 30007: 'filtered', 30002: 'account', 20005: 'account', 21617: 'too_long' }
const reasonOf = code => REASONS[code] || (SENDER.has(code) ? 'sender' : NUMBER.has(code) ? 'number' : 'provider')

export default {
  key: 'twilio',
  label: 'Twilio',

  /** Why what was typed can't be an account, or null. */
  problem({ account_id, auth_token }) {
    if (/^SG\./.test(auth_token) || /^SG\./.test(account_id)) return 'That is a SendGrid key, which only sends email. Texts need the Account SID and Auth Token from twilio.com.'
    if (!/^AC[0-9a-f]{32}$/i.test(account_id)) return 'The Account SID starts with AC and has 34 characters. It is on the first page of your Twilio account.'
    if (!/^[0-9a-f]{32}$/i.test(auth_token)) return 'The Auth Token has 32 characters. It is below the Account SID: tap Show there first.'
    return null
  },

  /** { ok, trial } | { refused: true, closed? } | { unknown: true } when it didn't answer. */
  async check(account) {
    let r
    try { r = await call(account, '.json') } catch { return { unknown: true } }
    if (r.status === 200) return r.body?.status && r.body.status !== 'active' ? { refused: true, closed: true } : { ok: true, trial: r.body?.type === 'Trial' }
    return r.status === 401 || r.status === 403 || r.status === 404 ? { refused: true } : { unknown: true }
  },

  /**
   * { id } taken; { reason, problem? } refused for good, nothing charged;
   * { later: true } not taken, may be tried again; { unsure: true } nobody
   * knows, so it must never be sent again.
   */
  async send(account, { to, body, report_url }) {
    let r
    try {
      r = await call(account, '/Messages.json', { To: to, From: account.sender, Body: body, StatusCallback: report_url, ValidityPeriod: String(VALID_SECONDS) })
    } catch (err) {
      // Never connected: it can't have been taken. Anything else may have been.
      return ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(err?.cause?.code) ? { later: true } : { unsure: true }
    }
    if (r.status >= 200 && r.status < 300) return { id: r.body?.sid || null }
    if (r.status === 429 || r.status === 503) return { later: true }
    if (r.status >= 500) return { unsure: true }
    if (r.status === 401 || r.status === 403) return { reason: 'key', problem: 'key' }
    const reason = reasonOf(Number(r.body?.code))
    return { reason, problem: reason === 'sender' || reason === 'account' ? reason : undefined }
  },

  /** What became of a text, from Twilio's call to us: null when it isn't signed by the account, else { status: 'delivered' | 'failed' | null, reason }. */
  readReport(account, { url, headers, body }) {
    const fields = Object.keys(body || {}).sort().map(k => k + String(body[k])).join('')
    const want = createHmac('sha1', account.auth_token).update(url + fields).digest()
    const got = Buffer.from(String(headers['x-twilio-signature'] || ''), 'base64')
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null
    const s = body.MessageStatus
    if (s === 'delivered') return { status: 'delivered' }
    if (s === 'undelivered' || s === 'failed') return { status: 'failed', reason: reasonOf(Number(body.ErrorCode)) }
    return { status: null }
  },
}
