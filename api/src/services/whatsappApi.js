// src/services/whatsappApi.js: talking to Meta's WhatsApp Cloud API, and
// reading what it sends (docs/WHATSAPP.md section 3). No database.
//
//   signatureOk(raw, header, secret)   whether Meta signed these exact bytes
//   readWebhook(payload)               [{ phoneNumberId, messages, statuses }]
//   sendWhatsApp(number, to, message)  { id } or a WhatsAppError
//   showTyping(number, messageId)      read, with the typing sign; never throws
//   checkNumber(number)                what Meta says of the number
//
// A WhatsAppError says whether the message can have gone out: `sent` false when
// Meta refused it or was never reached, null when nobody can tell (no answer in
// time, a fault at Meta). One that can't be told is never sent again by itself.

import { createHmac, timingSafeEqual } from 'node:crypto'
import { env } from '../config/env.js'

const TIMEOUT_MS = 15_000
/** Waits before a message Meta didn't take is tried again. Tests shorten them. */
export const timing = { retryMs: [1000, 3000] }

export class WhatsAppError extends Error {
  constructor(message, { sent = false, status = null, keyRefused = false, again = false } = {}) {
    super(message)
    Object.assign(this, { sent, status, keyRefused, again })
  }
}

export function signatureOk(raw, header, secret) {
  const m = /^sha256=([0-9a-f]{64})$/i.exec(String(header || ''))
  if (!m || !secret || !Buffer.isBuffer(raw)) return false
  return timingSafeEqual(createHmac('sha256', secret).update(raw).digest(), Buffer.from(m[1], 'hex'))
}

const text = (v, max) => String(v ?? '').replace(/\u0000/g, '').slice(0, max)
const at = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? new Date(Math.min(n * 1000, Date.now())) : new Date() }

const FILES = new Set(['image', 'video', 'document', 'sticker'])
function readMessage(m) {
  if (m.type === 'text') return { kind: 'text', body: text(m.text?.body, 5000) }
  if (m.type === 'button') return { kind: 'text', body: text(m.button?.text, 200) }
  if (m.type === 'interactive') {
    const r = m.interactive?.button_reply || m.interactive?.list_reply
    if (r) return { kind: 'button', body: text(r.title, 200), button: text(r.id, 200) }
  }
  if (m.type === 'audio') return { kind: 'voice', body: '' }
  if (FILES.has(m.type)) return { kind: 'file', body: text(m[m.type]?.caption, 1000) }
  // A thumbs up, a changed number: kept, never answered.
  if (m.type === 'reaction') return { kind: 'reaction', body: text(m.reaction?.emoji, 20) }
  if (m.type === 'system') return { kind: 'system', body: text(m.system?.body, 500) }
  return { kind: 'other', body: '' }
}

const STATUSES = new Set(['sent', 'delivered', 'read', 'failed'])

export function readWebhook(payload) {
  const out = []
  for (const entry of Array.isArray(payload?.entry) ? payload.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const v = change?.value
      if (change?.field !== 'messages' || !v?.metadata?.phone_number_id) continue
      const contacts = Array.isArray(v.contacts) ? v.contacts : []
      out.push({
        phoneNumberId: String(v.metadata.phone_number_id),
        messages: (Array.isArray(v.messages) ? v.messages : []).filter(m => m?.id).map(m => {
          const who = contacts.find(c => (m.from && c?.wa_id === m.from) || (m.from_user_id && c?.user_id === m.from_user_id)) ||
            (contacts.length === 1 ? contacts[0] : null)
          const digits = String(m.from || who?.wa_id || '').replace(/\D/g, '')
          return {
            id: text(m.id, 300),
            userId: text(m.from_user_id || who?.user_id, 200) || null,
            phone: digits.length >= 7 ? digits : null,
            name: text(who?.profile?.name, 120).trim() || null,
            sentAt: at(m.timestamp),
            ...readMessage(m),
          }
        }).filter(m => m.userId || m.phone),
        statuses: (Array.isArray(v.statuses) ? v.statuses : []).filter(s => s?.id && STATUSES.has(s.status)).map(s => ({
          id: text(s.id, 300), status: s.status, error: text(s.errors?.[0]?.title || s.errors?.[0]?.message, 300) || null,
        })),
      })
    }
  }
  return out
}

const REACHED_NOBODY = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'])

async function call(number, method, path, body) {
  let res
  try {
    res = await fetch(env.WHATSAPP_API_URL.replace(/\/+$/, '') + path, {
      method,
      headers: { authorization: 'Bearer ' + number.access_token, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (err) {
    const never = REACHED_NOBODY.has(err?.cause?.code)
    throw new WhatsAppError(never ? 'WhatsApp can\'t be reached.' : 'WhatsApp didn\'t answer in time.', { sent: never ? false : null, again: never })
  }
  let data = null
  try { data = await res.json() } catch { data = null }
  if (res.ok) return data
  const e = data?.error || {}
  const keyRefused = res.status === 401 || e.code === 190
  throw new WhatsAppError(keyRefused ? 'Meta refused the access key.' : 'Meta said: ' + text(e.message || 'error ' + res.status, 300), {
    status: res.status, keyRefused, again: res.status === 429, sent: res.status >= 500 ? null : false,
  })
}

/** `to`: { phone, userId }. `message`: { body, buttons? }. */
export async function sendWhatsApp(number, to, { body, buttons = null }) {
  const payload = {
    messaging_product: 'whatsapp', recipient_type: 'individual',
    ...(to.phone ? { to: to.phone } : { recipient: to.userId }),
    ...(buttons
      ? { type: 'interactive', interactive: { type: 'button', body: { text: body }, action: { buttons: buttons.map(b => ({ type: 'reply', reply: b })) } } }
      : { type: 'text', text: { body, preview_url: false } }),
  }
  for (let i = 0; ; i++) {
    try {
      const r = await call(number, 'POST', '/' + number.phone_number_id + '/messages', payload)
      return { id: r?.messages?.[0]?.id ?? null }
    } catch (err) {
      if (!err.again || i >= timing.retryMs.length) throw err
      await new Promise(r => setTimeout(r, timing.retryMs[i]))
    }
  }
}

export async function showTyping(number, messageId) {
  try {
    await call(number, 'POST', '/' + number.phone_number_id + '/messages', {
      messaging_product: 'whatsapp', status: 'read', message_id: messageId, typing_indicator: { type: 'text' },
    })
  } catch { /* only a courtesy */ }
}

export async function checkNumber(number) {
  const r = await call(number, 'GET', '/' + encodeURIComponent(number.phone_number_id) + '?fields=display_phone_number,verified_name,quality_rating')
  return { display_phone: r?.display_phone_number ?? null, name: r?.verified_name ?? null, quality: r?.quality_rating ?? null }
}
