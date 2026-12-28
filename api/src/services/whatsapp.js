// src/services/whatsapp.js: a guest's message on a group's WhatsApp number,
// from Meta's webhook to the answer (docs/WHATSAPP.md, migration 433).
//
//   receive(number, payload)   stores what Meta sent (once, however often it
//                              sends it), returns the chats with something to
//                              answer. Quick: the webhook answers Meta after it
//   wake(app, tenantId, id)    answers a chat in the background, a few at a time
//   sweepWaiting(app)          every process, every SWEEP_MS: chats left waiting
//                              (a restart, an AI that was busy). Postgres holds
//                              what waits, so none of this needs Redis
//   answerChat(app, tenantId, id)   one chat, by one process at a time
//                              (whatsapp_chats.busy_until), until nothing waits
//
// The assistant is the website chat's (ai/chat.js runTurn(), the guest tools)
// on a channel of its own. What the code can say itself never goes to the
// model: the first line, a pressed button, someone ill now, the limits.
// A booking's button runs the card the model made (confirmAction()), so a
// typed yes books nothing. The words and limits are shared/whatsapp.js.

import { systemSql, withTenant } from '../config/db.js'
import { ToolError } from '../ai/context.js'
import {
  createConversation, runTurn, confirmAction, cancelAction, displayItems, chatContext,
} from '../ai/chat.js'
import { audienceTools, parseInput } from '../ai/tools/index.js'
import { guestInstructions } from '../ai/prompts.js'
import { loadBusinessNames } from './businessNamesSvc.js'
import { guestManageOrigin } from '../jobs/emailWorker.js'
import { isPractice } from './practice.js'
import { unseal } from './vault.js'
import { readWebhook, sendWhatsApp, showTyping, WhatsAppError } from './whatsappApi.js'
import {
  LINES, MESSAGE_MAX, BURST_MAX, BURST_MINUTES, DAY_MAX, WINDOW_HOURS, FRESH_HOURS, LATE_CONFIRM_HOURS,
  saysYes, wantsPerson, reactionNow, answerMessages, cardMessage, pressed, doneLine, plusPhone,
} from '../../../shared/whatsapp.js'

/** Waits, in ms. Tests shorten them. */
export const timing = { quiet: 3_000, quietMax: 10_000, retry: 20_000, step: 500 }
const LOCK_SECONDS = 90
const BEAT_MS = 30_000
const MAX_TRIES = 3
const AT_ONCE = 4
export const SWEEP_MS = 15_000
const SWEEP_AFTER = '30 seconds'
const sleep = ms => new Promise(r => setTimeout(r, ms))

// ── What Meta sent ───────────────────────────────────────────

/** The number a webhook address belongs to, with its keys, or null. System mode: the address finds the group. */
export async function numberByHook(token) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(String(token || ''))) return null
  const [n] = await systemSql`
    SELECT n.* FROM whatsapp_numbers n JOIN tenants t ON t.id = n.tenant_id AND t.is_active = true
     WHERE n.hook_token = ${token}`
  return n ? withKeys(n) : null
}

const withKeys = n => ({ ...n, access_token: unseal(n.access_token), app_secret: unseal(n.app_secret) })

// The guest's chat on this number: by WhatsApp's id for the person when there
// is one. A known phone with another id is somebody else holding the number
// now, so it starts a chat of its own; one stored before ids came is taken over.
async function chatFor(tx, number, m) {
  await tx`SELECT pg_advisory_xact_lock(hashtextextended(${number.id + ':' + (m.phone || m.userId)}, 0))`
  let chat = null
  if (m.userId) {
    ;[chat] = await tx`SELECT * FROM whatsapp_chats WHERE number_id = ${number.id} AND wa_user_id = ${m.userId}`
  }
  if (!chat && m.phone) {
    ;[chat] = await tx`SELECT * FROM whatsapp_chats WHERE number_id = ${number.id} AND phone = ${m.phone} AND wa_user_id IS NULL`
  }
  if (chat) {
    await tx`
      UPDATE whatsapp_chats SET wa_user_id = COALESCE(${m.userId}, wa_user_id), phone = COALESCE(${m.phone}, phone),
             profile_name = COALESCE(${m.name}, profile_name) WHERE id = ${chat.id}`
    return chat.id
  }
  const [made] = await tx`
    INSERT INTO whatsapp_chats (tenant_id, number_id, venue_id, wa_user_id, phone, profile_name)
    VALUES (${number.tenant_id}, ${number.id}, ${number.venue_id}, ${m.userId}, ${m.phone}, ${m.name}) RETURNING id`
  return made.id
}

const NEVER_ANSWERED = new Set(['reaction', 'system'])

/** Stores a webhook's messages and delivery reports for this number. Returns the chat ids to answer. */
export async function receive(number, payload) {
  const waiting = new Set()
  for (const part of readWebhook(payload)) {
    // The address and the number inside must be the same account's.
    if (part.phoneNumberId !== number.phone_number_id) continue
    for (const m of part.messages) {
      const chatId = await withTenant(number.tenant_id, async tx => {
        const id = await chatFor(tx, number, m)
        const quiet = NEVER_ANSWERED.has(m.kind)
        const [row] = await tx`
          INSERT INTO whatsapp_messages (tenant_id, chat_id, wa_message_id, direction, author, kind, body, button, sent_at, handled_at)
          VALUES (${number.tenant_id}, ${id}, ${m.id}, 'in', 'guest', ${m.kind}, ${m.body}, ${m.button ?? null}, ${m.sentAt}, ${quiet ? new Date() : null})
          ON CONFLICT (wa_message_id) DO NOTHING RETURNING id`
        if (!row) return null
        if (quiet) return null
        await tx`
          UPDATE whatsapp_chats SET last_in_at = GREATEST(last_in_at, ${m.sentAt}), last_message_at = GREATEST(last_message_at, ${m.sentAt})
           WHERE id = ${id}`
        await tx`UPDATE whatsapp_numbers SET last_in_at = now() WHERE id = ${number.id}`
        return id
      })
      if (chatId) waiting.add(chatId)
    }
    for (const s of part.statuses) {
      await withTenant(number.tenant_id, async tx => {
        const [row] = await tx`
          UPDATE whatsapp_messages SET status = ${s.status}, error = COALESCE(${s.error}, error)
           WHERE wa_message_id = ${s.id} AND tenant_id = ${number.tenant_id} AND direction = 'out'
             AND array_position(ARRAY['unsure','sending','sent','delivered','read','failed'], status)
               < array_position(ARRAY['unsure','sending','sent','delivered','read','failed'], ${s.status}::text)
          RETURNING chat_id`
        if (row && s.status === 'failed') await tx`UPDATE whatsapp_chats SET needs_person_at = COALESCE(needs_person_at, now()) WHERE id = ${row.chat_id}`
      })
    }
  }
  return [...waiting]
}

// ── Answering in the background ──────────────────────────────

const queued = new Map()   // chat id -> tenant id, in this process: only a nudge, Postgres holds what waits
let running = 0

export function wake(app, tenantId, chatId) {
  queued.set(chatId, tenantId)
  pump(app)
}

function pump(app) {
  while (running < AT_ONCE && queued.size) {
    const [chatId, tenantId] = queued.entries().next().value
    queued.delete(chatId)
    running++
    answerChat(app, tenantId, chatId)
      .catch(err => app.log.error({ err, chatId }, 'WhatsApp chat not answered'))
      .finally(() => { running--; pump(app) })
  }
}

/** Chats left waiting, and messages whose sending a stopped process never finished. */
export async function sweepWaiting(app) {
  await systemSql`
    WITH stuck AS (
      UPDATE whatsapp_messages SET status = 'unsure', error = 'It may not have been sent.'
       WHERE direction = 'out' AND status = 'sending' AND created_at < now() - interval '2 minutes'
      RETURNING chat_id
    ) UPDATE whatsapp_chats SET needs_person_at = COALESCE(needs_person_at, now()) WHERE id IN (SELECT chat_id FROM stuck)`
  const rows = await systemSql`
    SELECT DISTINCT m.chat_id, m.tenant_id FROM whatsapp_messages m JOIN whatsapp_chats c ON c.id = m.chat_id
     WHERE m.direction = 'in' AND m.handled_at IS NULL AND m.created_at < now() - ${SWEEP_AFTER}::interval
       AND (m.next_try_at IS NULL OR m.next_try_at <= now())
       AND (c.busy_until IS NULL OR c.busy_until < now())
     LIMIT 50`
  for (const r of rows) wake(app, r.tenant_id, r.chat_id)
  return rows.length
}

async function holdChat(tenantId, chatId) {
  const until = LOCK_SECONDS + ' seconds'
  const [row] = await withTenant(tenantId, tx => tx`
    UPDATE whatsapp_chats SET busy_until = now() + ${until}::interval
     WHERE id = ${chatId} AND tenant_id = ${tenantId} AND (busy_until IS NULL OR busy_until < now()) RETURNING id`)
  if (!row) return null
  const timer = setInterval(() => {
    withTenant(tenantId, tx => tx`UPDATE whatsapp_chats SET busy_until = now() + ${until}::interval WHERE id = ${chatId}`).catch(() => {})
  }, BEAT_MS)
  timer.unref?.()
  return async () => {
    clearInterval(timer)
    await withTenant(tenantId, tx => tx`UPDATE whatsapp_chats SET busy_until = NULL WHERE id = ${chatId}`).catch(() => {})
  }
}

const waitingRows = (tenantId, chatId) => withTenant(tenantId, tx => tx`
  SELECT id, wa_message_id, kind, body, button, sent_at, created_at, tries FROM whatsapp_messages
   WHERE chat_id = ${chatId} AND tenant_id = ${tenantId} AND direction = 'in' AND handled_at IS NULL
     AND (next_try_at IS NULL OR next_try_at <= now())
   ORDER BY sent_at, created_at, id`)

/** Everything waiting, once the guest has been quiet a moment: "hi", "table for 4", "tomorrow?" are one message. */
async function gather(tenantId, chatId) {
  for (;;) {
    const rows = await waitingRows(tenantId, chatId)
    if (!rows.length || rows.some(r => r.kind === 'button')) return rows
    const now = Date.now()
    const last = Math.max(...rows.map(r => r.created_at.getTime())), first = Math.min(...rows.map(r => r.created_at.getTime()))
    if (now - last >= timing.quiet || now - first >= timing.quietMax) return rows
    await sleep(Math.min(timing.step, timing.quiet))
  }
}

/** Answers one chat until nothing waits. Returns false when another process has it. */
export async function answerChat(app, tenantId, chatId) {
  for (;;) {
    const release = await holdChat(tenantId, chatId)
    if (!release) return false
    try {
      for (;;) {
        const rows = await gather(tenantId, chatId)
        if (!rows.length) break
        await answer(app, tenantId, chatId, rows)
      }
    } finally {
      await release()
    }
    // A message stored between the last look and letting go found the chat held.
    if (!(await waitingRows(tenantId, chatId)).length) return true
  }
}

// ── One answer ───────────────────────────────────────────────

async function load(tenantId, chatId) {
  return withTenant(tenantId, async tx => {
    const [chat] = await tx`SELECT * FROM whatsapp_chats WHERE id = ${chatId} AND tenant_id = ${tenantId}`
    if (!chat) return null
    const [n] = await tx`SELECT * FROM whatsapp_numbers WHERE id = ${chat.number_id} AND tenant_id = ${tenantId}`
    const [site] = await tx`SELECT subdomain_slug, custom_domain, custom_domain_verified, is_published FROM tenant_site WHERE tenant_id = ${tenantId}`
    const [venue] = n.venue_id ? await tx`SELECT name FROM venues WHERE id = ${n.venue_id} AND tenant_id = ${tenantId}` : [null]
    const names = await loadBusinessNames(tx, tenantId)
    return {
      chat, number: withKeys(n),
      restaurant: names?.brand.name || venue?.name || null, venue: venue?.name || null,
      phone: n.contact_phone, privacy: n.privacy_url,
      site: site?.is_published ? guestManageOrigin(site) : null,
    }
  })
}

const handled = (tenantId, rows) => rows.length && withTenant(tenantId, tx => tx`
  UPDATE whatsapp_messages SET handled_at = now() WHERE id = ANY(${rows.map(r => r.id)}::uuid[]) AND tenant_id = ${tenantId}`)
const flag = c => withTenant(c.chat.tenant_id, tx => tx`
  UPDATE whatsapp_chats SET needs_person_at = COALESCE(needs_person_at, now()) WHERE id = ${c.chat.id} AND tenant_id = ${c.chat.tenant_id}`)

/** Stores a message and sends it. Never throws: one that didn't go is marked, and the chat shown to staff. */
async function say(c, author, kind, { body, buttons = null }, { button = null } = {}) {
  const { chat, number } = c, tenantId = chat.tenant_id
  const [row] = await withTenant(tenantId, async tx => {
    const made = await tx`
      INSERT INTO whatsapp_messages (tenant_id, chat_id, direction, author, kind, body, button, status, sent_at)
      VALUES (${tenantId}, ${chat.id}, 'out', ${author}, ${kind}, ${body}, ${button}, 'sending', now()) RETURNING id`
    await tx`UPDATE whatsapp_chats SET last_message_at = now() WHERE id = ${chat.id}`
    return made
  })
  const done = (status, { id = null, error = null } = {}) => withTenant(tenantId, tx => tx`
    UPDATE whatsapp_messages SET status = CASE WHEN status = 'sending' THEN ${status} ELSE status END, wa_message_id = ${id}, error = ${error} WHERE id = ${row.id}`)
  // A practice group's guests are made up: nothing leaves Macaroonie.
  if (await isPractice(tenantId)) { await done('failed', { error: 'Practice: nothing is sent.' }); return false }
  try {
    const { id } = await sendWhatsApp(number, { phone: chat.phone, userId: chat.wa_user_id }, { body, buttons })
    await done('sent', { id })
    return true
  } catch (err) {
    if (!(err instanceof WhatsAppError)) throw err
    await done(err.sent === null ? 'unsure' : 'failed', { error: err.message })
    await flag(c)
    await withTenant(tenantId, tx => tx`UPDATE whatsapp_numbers SET last_error = ${err.message}, last_error_at = now() WHERE id = ${number.id}`)
    return false
  }
}

const line = (c, kind, extra = {}) => say(c, 'fixed', kind, { body: LINES[kind]({ ...c, ...extra }) })

/** A line said at most once in a day: what is answered while the assistant can't. */
async function lineOnceADay(c, kind) {
  const [said] = await withTenant(c.chat.tenant_id, tx => tx`
    SELECT 1 FROM whatsapp_messages WHERE chat_id = ${c.chat.id} AND direction = 'out' AND kind = ${kind} AND created_at > now() - interval '24 hours' LIMIT 1`)
  if (!said) await line(c, kind)
}

const counts = c => withTenant(c.chat.tenant_id, async tx => {
  const [mine] = await tx`
    SELECT count(*) FILTER (WHERE created_at > now() - make_interval(mins => ${BURST_MINUTES}))::int AS burst, count(*)::int AS day
      FROM whatsapp_messages WHERE chat_id = ${c.chat.id} AND direction = 'in' AND created_at > now() - interval '24 hours'`
  const [out] = await tx`
    SELECT count(*)::int AS n FROM whatsapp_messages m JOIN whatsapp_chats k ON k.id = m.chat_id
     WHERE k.number_id = ${c.number.id} AND m.direction = 'out' AND m.status <> 'failed' AND m.created_at >= date_trunc('month', now())`
  return { ...mine, month: out.n }
})

async function answer(app, tenantId, chatId, all) {
  const c = await load(tenantId, chatId)
  if (!c) return handled(tenantId, all)

  // Past WhatsApp's 24 hours (an outage) no reply is allowed: staff see it.
  const old = all.filter(r => r.sent_at.getTime() < Date.now() - WINDOW_HOURS * 3600_000)
  if (old.length) { await handled(tenantId, old); await flag(c) }
  const rows = all.filter(r => !old.includes(r))
  if (!rows.length) return

  // Pressed buttons first, whatever the limits: a guest who confirms gets an answer.
  const presses = rows.filter(r => r.kind === 'button')
  for (const r of presses) await press(app, c, r)
  const rest = rows.filter(r => r.kind !== 'button')
  if (!rest.length) return

  const n = await counts(c)
  if (n.burst > BURST_MAX || n.day > DAY_MAX) { await handled(tenantId, rest); return lineOnceADay(c, 'limit') }
  const words = rest.filter(r => r.kind === 'text').map(r => r.body.trim()).filter(Boolean).join('\n')
  // Someone ill now comes before every other rule.
  if (reactionNow(words)) { await handled(tenantId, rest); await line(c, 'emergency'); return flag(c) }
  if (!c.number.is_on || n.month >= c.number.monthly_messages) {
    await handled(tenantId, rest)
    await lineOnceADay(c, 'down')
    return flag(c)
  }

  if (!c.chat.greeted_at) {
    await withTenant(tenantId, tx => tx`UPDATE whatsapp_chats SET greeted_at = now() WHERE id = ${chatId}`)
    c.chat.greeted_at = new Date()
    await line(c, 'greeting')
  }
  if (!words) {
    await handled(tenantId, rest)
    const kind = rest[rest.length - 1].kind
    return line(c, kind === 'voice' || kind === 'file' ? kind : 'other')
  }
  if (words.length > MESSAGE_MAX) { await handled(tenantId, rest); return line(c, 'long') }
  if (wantsPerson(words)) { await handled(tenantId, rest); await line(c, 'person'); return flag(c) }

  const last = rest[rest.length - 1]
  if (last.wa_message_id && !(await isPractice(tenantId))) showTyping(c.number, last.wa_message_id)
  if (saysYes(words)) {
    const open = await openCard(c)
    if (open) { await handled(tenantId, rest); const m = cardMessage(open); return say(c, 'assistant', 'card', m) }
  }
  await turn(app, c, rest, words)
}

// ── The assistant ────────────────────────────────────────────

const currentConversation = async (c) => (await withTenant(c.chat.tenant_id, tx => tx`
  SELECT * FROM ai_conversations WHERE whatsapp_chat_id = ${c.chat.id} AND tenant_id = ${c.chat.tenant_id} AND closed_at IS NULL
     AND updated_at > now() - make_interval(hours => ${FRESH_HOURS})
   ORDER BY created_at DESC LIMIT 1`))[0] ?? null

const newConversation = c => createConversation({
  tenantId: c.chat.tenant_id, channel: 'guest_whatsapp', venueId: c.number.venue_id, whatsappChatId: c.chat.id,
  systemPrompt: guestInstructions({ restaurant: c.restaurant, chat: true, whatsapp: true, venue: c.venue }),
})
const contextOf = (app, c, conv) => chatContext(app, conv, { log: app.log, guestPhone: plusPhone(c.chat.phone) })

/** The last card still waiting for its button, as displayItems() shows it. */
async function openCard(c) {
  const conv = await currentConversation(c)
  if (!conv) return null
  return (await displayItems(conv)).filter(i => i.type === 'action' && i.status === 'pending').pop() ?? null
}

async function turn(app, c, rows, words) {
  const tenantId = c.chat.tenant_id
  let conv = await currentConversation(c) ?? await newConversation(c)
  let before = (await displayItems(conv)).length
  const later = ms => withTenant(tenantId, tx => tx`
    UPDATE whatsapp_messages SET tries = tries + 1, next_try_at = now() + ${ms + ' milliseconds'}::interval
     WHERE id = ANY(${rows.map(r => r.id)}::uuid[]) AND tenant_id = ${tenantId}`)
  const giveUp = async () => { await handled(tenantId, rows); await line(c, 'down'); await flag(c) }
  try {
    try {
      await runTurn(contextOf(app, c, conv), conv, words)
    } catch (err) {
      // Too long to go on (300 rows): carry on in a new conversation.
      if (!(err instanceof ToolError) || err.status !== 422 || err.withdrawn) throw err
      conv = await newConversation(c)
      before = 0
      await runTurn(contextOf(app, c, conv), conv, words)
    }
  } catch (err) {
    // The month's allowance is used up: said once a day, not to every message.
    if (err instanceof ToolError && err.status === 429) { await handled(tenantId, rows); await lineOnceADay(c, 'down'); return flag(c) }
    if (err?.withdrawn) return giveUp()
    app.log.warn({ err: err?.message, chat: c.chat.id }, 'WhatsApp turn failed')
    if (Math.max(...rows.map(r => r.tries)) + 1 >= MAX_TRIES) return giveUp()
    return later(timing.retry)
  }
  const items = (await displayItems(conv)).slice(before)
  const said = items.filter(i => i.type === 'assistant').map(i => i.text).join('\n\n')
  const card = items.filter(i => i.type === 'action' && i.status === 'pending').pop() ?? null
  const messages = answerMessages({ said, card, asked: words })
  if (!messages.length) return giveUp()
  // Handled before it is sent: a process that stops now leaves it unanswered on the staff's list, never answered twice.
  await handled(tenantId, rows)
  for (const m of messages) await say(c, 'assistant', m.buttons ? 'card' : 'text', m)
}

// ── A pressed button ─────────────────────────────────────────

async function press(app, c, row) {
  const tenantId = c.chat.tenant_id
  const finish = async (kind, body, button = null) => { await handled(tenantId, [row]); await say(c, 'fixed', kind, { body }, { button }) }
  const p = pressed(row.button)
  // The card must be one of this chat's own: an id from anywhere else finds nothing.
  const [a] = p ? await withTenant(tenantId, tx => tx`
    SELECT p.*, v.id AS conv_id FROM ai_pending_actions p JOIN ai_conversations v ON v.id = p.conversation_id
     WHERE p.id = ${p.id} AND p.tenant_id = ${tenantId} AND v.whatsapp_chat_id = ${c.chat.id}`) : []
  if (!a) return finish('outOfDate', LINES.outOfDate())
  const [conv] = await withTenant(tenantId, tx => tx`SELECT * FROM ai_conversations WHERE id = ${a.conv_id} AND tenant_id = ${tenantId}`)
  const ctx = contextOf(app, c, conv)
  const [told] = await withTenant(tenantId, tx => tx`
    SELECT 1 FROM whatsapp_messages WHERE chat_id = ${c.chat.id} AND direction = 'out' AND button = ${a.id} LIMIT 1`)
  const outcome = async () => {
    const [r] = await withTenant(tenantId, tx => tx`SELECT status, result FROM ai_pending_actions WHERE id = ${a.id}`)
    if (r.status !== 'done') return finish('notNow', LINES.notNow({ why: r.result?.error || 'Please ask me again.' }), a.id)
    await withTenant(tenantId, tx => tx`
      UPDATE whatsapp_chats SET booking_ids = ARRAY(SELECT DISTINCT unnest(booking_ids || ARRAY(
               SELECT booking_id FROM ai_actions WHERE tenant_id = ${tenantId} AND action_id = ${a.id} AND booking_id IS NOT NULL)))
       WHERE id = ${c.chat.id}`)
    return finish('done', doneLine(a.tool, r.result || {}), a.id)
  }
  if (a.status === 'done' || a.status === 'failed') return told ? finish('answered', LINES.answered()) : outcome()
  if (a.status !== 'pending') return finish('answered', LINES.answered())
  if (!p.yes) {
    await cancelAction(ctx, conv, a.id)
    return finish('released', LINES.released(), a.id)
  }
  try {
    if (a.tool === 'confirm_booking') await holdAgain(ctx, conv, a)
    await confirmAction(ctx, conv, a.id)
  } catch (err) {
    if (!(err instanceof ToolError)) throw err
    // The card is closed with its note, so the assistant knows nothing was booked.
    await confirmAction(ctx, conv, a.id).catch(() => {})
    return finish('notNow', err.status === 410 && a.tool !== 'confirm_booking' ? LINES.outOfDate() : LINES.notNow({ why: err.message }), a.id)
  }
  return outcome()
}

/**
 * People answer WhatsApp later than a page: a Confirm pressed after its table
 * hold ran out holds the same table time again, with the details of the first
 * hold, and only then books. Not free any more, or a day later: a ToolError
 * with the nearest times, and nothing is booked.
 */
async function holdAgain(ctx, conv, a) {
  if (new Date(a.expires_at).getTime() > Date.now() + 5_000) return
  const late = () => new ToolError('That took a while, so the table isn\'t held any more. Tell me the day and time and I\'ll check again.', 410)
  if (new Date(a.created_at).getTime() < Date.now() - LATE_CONFIRM_HOURS * 3600_000) throw late()
  const rows = await withTenant(conv.tenant_id, tx => tx`
    SELECT content FROM ai_messages WHERE conversation_id = ${conv.id} AND tenant_id = ${conv.tenant_id} AND role = 'user' ORDER BY seq DESC`)
  let held = null
  for (const b of rows.flatMap(r => (Array.isArray(r.content) ? r.content : []))) {
    if (b?.type !== 'tool_result' || b.is_error) continue
    try { const r = JSON.parse(b.content?.[0]?.text ?? 'null'); if (r?.hold_id === a.input.hold_id) { held = r; break } } catch { /* not a hold */ }
  }
  if (!held) throw late()
  const tool = audienceTools('guest').find(t => t.name === 'hold_table')
  const again = await tool.run(ctx, parseInput(tool, {
    venue_id: held.venue_id, date: held.date, time: held.time, party_size: held.party_size, guest_name: held.guest_name, guest_email: held.guest_email,
  }))
  await withTenant(conv.tenant_id, tx => tx`
    UPDATE ai_pending_actions SET input = ${tx.json({ ...a.input, hold_id: again.hold_id })}, expires_at = now() + make_interval(mins => ${again.expires_in_minutes})
     WHERE id = ${a.id} AND tenant_id = ${conv.tenant_id} AND status = 'pending' AND decided_at IS NULL`)
}
