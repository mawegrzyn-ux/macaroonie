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
  createConversation, runTurn, confirmAction, cancelAction, closeAction, displayItems, chatContext,
} from '../ai/chat.js'
import { audienceTools, parseInput } from '../ai/tools/index.js'
import { whenText } from '../ai/tools/util.js'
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
export const timing = { quiet: 3_000, quietMax: 10_000, retry: 20_000, step: 500, report: 1_000 }
const LOCK_SECONDS = 90
const BEAT_MS = 30_000
const MAX_TRIES = 3
const AT_ONCE = 4
export const SWEEP_MS = 15_000
const SWEEP_AFTER = '30 seconds'
const LATE_MINUTES = 30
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
  // The phone is whoever wrote from it last: kept on another person's chat, an
  // answer to them would go to its new owner. Not shown any more: forgotten.
  if (m.userId && m.phone) {
    await tx`UPDATE whatsapp_chats SET phone = NULL WHERE number_id = ${number.id} AND phone = ${m.phone} AND wa_user_id <> ${m.userId}`
  }
  if (chat) {
    await tx`
      UPDATE whatsapp_chats SET wa_user_id = COALESCE(${m.userId}, wa_user_id), phone = ${m.phone},
             profile_name = COALESCE(${m.name}, profile_name) WHERE id = ${chat.id}`
    return chat.id
  }
  const [made] = await tx`
    INSERT INTO whatsapp_chats (tenant_id, number_id, venue_id, wa_user_id, phone, profile_name)
    VALUES (${number.tenant_id}, ${number.id}, ${number.venue_id}, ${m.userId}, ${m.phone}, ${m.name}) RETURNING id`
  return made.id
}

const NEVER_ANSWERED = new Set(['reaction', 'system'])

/**
 * The number a part of a call is for: the address's own, or another of the
 * same group's under the same Meta app (an app has one address for all its
 * numbers). The call was signed with the address's secret, so the other must
 * have the same one. Any other group's number finds nothing.
 */
async function numberIn(hooked, phoneNumberId) {
  if (phoneNumberId === hooked.phone_number_id) return hooked
  const [n] = await withTenant(hooked.tenant_id, tx => tx`
    SELECT * FROM whatsapp_numbers WHERE phone_number_id = ${phoneNumberId} AND tenant_id = ${hooked.tenant_id}`)
  const other = n ? withKeys(n) : null
  return other && other.app_secret === hooked.app_secret ? other : null
}

/** Stores a webhook's messages and delivery reports for this number. Returns the chat ids to answer. */
export async function receive(hooked, payload, log = null) {
  const waiting = new Set()
  for (const part of readWebhook(payload)) {
    const number = await numberIn(hooked, part.phoneNumberId)
    if (!number) { log?.warn({ number: hooked.id, phoneNumberId: part.phoneNumberId }, 'WhatsApp message for a number that isn\'t connected here'); continue }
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
    for (const r of part.statuses) {
      // Meta's report can be here before the answer to our send is written down: looked for once more.
      if (!(await report(number, r))) { await sleep(timing.report); await report(number, r) }
    }
  }
  return [...waiting]
}

/** A delivery report on one of our messages. False when no message has that id. */
async function report(number, r) {
  return withTenant(number.tenant_id, async tx => {
    const [m] = await tx`SELECT id, chat_id FROM whatsapp_messages WHERE wa_message_id = ${r.id} AND tenant_id = ${number.tenant_id} AND direction = 'out'`
    if (!m) return false
    const [moved] = await tx`
      UPDATE whatsapp_messages SET status = ${r.status}, error = COALESCE(${r.error}, error)
       WHERE id = ${m.id} AND array_position(ARRAY['unsure','sending','sent','delivered','read','failed'], status)
             < array_position(ARRAY['unsure','sending','sent','delivered','read','failed'], ${r.status}::text)
      RETURNING id`
    if (moved && r.status === 'failed') await tx`UPDATE whatsapp_chats SET needs_person_at = COALESCE(needs_person_at, now()) WHERE id = ${m.chat_id}`
    return true
  })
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
        try {
          await answer(app, tenantId, chatId, rows)
        } catch (err) {
          app.log.error({ err, chatId }, 'WhatsApp message not answered')
          await putOff(tenantId, chatId, rows)
        }
      }
    } finally {
      await release()
    }
    // A message stored between the last look and letting go found the chat held.
    if (!(await waitingRows(tenantId, chatId)).length) return true
  }
}

/**
 * A fault while answering: tried again later, and after MAX_TRIES left for
 * staff, so one message that can't be answered never holds up the next.
 */
async function putOff(tenantId, chatId, rows) {
  const gone = rows.filter(r => r.tries + 1 >= MAX_TRIES).map(r => r.id)
  await withTenant(tenantId, async tx => {
    await tx`
      UPDATE whatsapp_messages SET tries = tries + 1, next_try_at = now() + ${timing.retry + ' milliseconds'}::interval,
             handled_at = CASE WHEN id = ANY(${gone}::uuid[]) THEN now() END
       WHERE id = ANY(${rows.map(r => r.id)}::uuid[]) AND tenant_id = ${tenantId} AND handled_at IS NULL`
    if (gone.length) await tx`UPDATE whatsapp_chats SET needs_person_at = COALESCE(needs_person_at, now()) WHERE id = ${chatId} AND tenant_id = ${tenantId}`
  })
}

// ── One answer ───────────────────────────────────────────────

async function load(tenantId, chatId) {
  return withTenant(tenantId, async tx => {
    const [chat] = await tx`SELECT * FROM whatsapp_chats WHERE id = ${chatId} AND tenant_id = ${tenantId}`
    if (!chat) return null
    const [n] = await tx`SELECT * FROM whatsapp_numbers WHERE id = ${chat.number_id} AND tenant_id = ${tenantId}`
    const [site] = await tx`SELECT subdomain_slug, custom_domain, custom_domain_verified, is_published FROM tenant_site WHERE tenant_id = ${tenantId}`
    const [venue] = n.venue_id ? await tx`SELECT name, timezone FROM venues WHERE id = ${n.venue_id} AND tenant_id = ${tenantId}`
      : await tx`SELECT NULL AS name, timezone FROM venues WHERE tenant_id = ${tenantId} AND is_active = true ORDER BY name, id LIMIT 1`
    const names = await loadBusinessNames(tx, tenantId)
    const [module] = await tx`SELECT is_enabled FROM tenant_modules WHERE tenant_id = ${tenantId} AND module_key = 'guest_chats'`
    const number = withKeys(n)
    return {
      // The group switched the area off (Roles and access): the assistant is off too.
      chat, number: { ...number, is_on: number.is_on && module?.is_enabled !== false },
      restaurant: names?.brand.name || venue?.name || null, venue: venue?.name || null, timezone: venue?.timezone || 'Europe/London',
      phone: n.contact_phone, privacy: n.privacy_url,
      site: site?.is_published ? guestManageOrigin(site) : null,
    }
  })
}

const handled = (tenantId, rows, tx = null) => rows.length && (tx ? markHandled(tx, tenantId, rows) : withTenant(tenantId, t => markHandled(t, tenantId, rows)))
const markHandled = (tx, tenantId, rows) => tx`
  UPDATE whatsapp_messages SET handled_at = now() WHERE id = ANY(${rows.map(r => r.id)}::uuid[]) AND tenant_id = ${tenantId}`
const flag = c => withTenant(c.chat.tenant_id, tx => tx`
  UPDATE whatsapp_chats SET needs_person_at = COALESCE(needs_person_at, now()) WHERE id = ${c.chat.id} AND tenant_id = ${c.chat.tenant_id}`)

/**
 * Answers `rows` with these messages ([{ author, kind, body, buttons?, button? }]).
 * What is said is written down in the same transaction that marks the guest's
 * words handled, then sent: a process that stops in between leaves messages
 * marked Sending, which the sweep shows to staff. Never sent twice by itself.
 */
async function reply(c, rows, messages) {
  const { chat } = c, tenantId = chat.tenant_id
  const put = await withTenant(tenantId, async tx => {
    const out = []
    for (const m of messages) {
      const [row] = await tx`
        INSERT INTO whatsapp_messages (tenant_id, chat_id, direction, author, kind, body, button, status, sent_at, created_at)
        VALUES (${tenantId}, ${chat.id}, 'out', ${m.author}, ${m.kind}, ${m.body}, ${m.button ?? null}, 'sending', clock_timestamp(), clock_timestamp()) RETURNING id`
      out.push({ ...m, id: row.id })
    }
    await tx`UPDATE whatsapp_chats SET last_message_at = now() WHERE id = ${chat.id}`
    await handled(tenantId, rows, tx)
    return out
  })
  for (const m of put) await deliver(c, m)
}

/** Sends one written message. A failure is marked on it, and the chat shown to staff. */
async function deliver(c, m) {
  const { chat, number } = c, tenantId = chat.tenant_id
  const done = (status, { id = null, error = null } = {}) => withTenant(tenantId, tx => tx`
    UPDATE whatsapp_messages SET status = CASE WHEN status = 'sending' THEN ${status} ELSE status END, wa_message_id = ${id}, error = ${error} WHERE id = ${m.id}`)
  // A practice group's guests are made up: nothing leaves Macaroonie.
  if (await isPractice(tenantId)) return done('failed', { error: 'Practice: nothing is sent.' })
  try {
    const { id } = await sendWhatsApp(number, { phone: chat.phone, userId: chat.wa_user_id }, m)
    await done('sent', { id })
    if (number.last_error) {
      number.last_error = null
      await withTenant(tenantId, tx => tx`UPDATE whatsapp_numbers SET last_error = NULL, last_error_at = NULL WHERE id = ${number.id}`)
    }
  } catch (err) {
    if (!(err instanceof WhatsAppError)) throw err
    await done(err.sent === null ? 'unsure' : 'failed', { error: err.message })
    await flag(c)
    number.last_error = err.message
    await withTenant(tenantId, tx => tx`UPDATE whatsapp_numbers SET last_error = ${err.message}, last_error_at = now() WHERE id = ${number.id}`)
  }
}

const fixed = (c, kind, extra = {}) => ({ author: 'fixed', kind, body: LINES[kind]({ ...c, ...extra }) })
const line = (c, rows, kind) => reply(c, rows, [fixed(c, kind)])

/** A line said at most once in a day: what is answered while the assistant can't. */
async function lineOnceADay(c, rows, kind) {
  const [said] = await withTenant(c.chat.tenant_id, tx => tx`
    SELECT 1 FROM whatsapp_messages WHERE chat_id = ${c.chat.id} AND direction = 'out' AND kind = ${kind} AND created_at > now() - interval '24 hours' LIMIT 1`)
  return reply(c, rows, said ? [] : [fixed(c, kind)])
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

  // Someone ill now comes before every other rule: the limits, the switch, a picture's caption too.
  let rest = rows.filter(r => r.kind !== 'button')
  const illness = reactionNow(rest.map(r => r.body).join('\n'))
  if (illness) {
    await flag(c)
    // It may be: the question is answered as well. Said once, not at every try of that answer.
    const [said] = illness === 'now' ? [] : await withTenant(tenantId, tx => tx`
      SELECT 1 FROM whatsapp_messages WHERE chat_id = ${chatId} AND kind = 'emergency' AND created_at > now() - interval '10 minutes' LIMIT 1`)
    if (!said) await line(c, illness === 'now' ? rest : [], 'emergency')
    if (illness === 'now') rest = []
  }

  // Then pressed buttons, whatever the limits: a guest who confirms gets an answer.
  for (const r of rows.filter(r => r.kind === 'button')) {
    try {
      await press(app, c, r)
    } catch (err) {
      app.log.error({ err, chat: chatId }, 'WhatsApp button not answered')
      if (r.tries + 1 < MAX_TRIES) await putOff(tenantId, chatId, [r])
      else { await line(c, [r], 'unsure'); await flag(c) }
    }
  }
  if (!rest.length) return

  const n = await counts(c)
  if (n.burst > BURST_MAX || n.day > DAY_MAX) return lineOnceADay(c, rest, 'limit')
  if (!c.number.is_on || n.month >= c.number.monthly_messages) { await lineOnceADay(c, rest, 'down'); return flag(c) }

  if (!c.chat.greeted_at) {
    await withTenant(tenantId, tx => tx`UPDATE whatsapp_chats SET greeted_at = now() WHERE id = ${chatId}`)
    c.chat.greeted_at = new Date()
    await reply(c, [], [fixed(c, 'greeting')])
  }
  const texts = rest.filter(r => r.kind === 'text' && r.body.trim())
  const words = texts.map(r => r.body.trim()).join('\n')
  const last = rest[rest.length - 1]
  if (!words) return line(c, rest, last.kind === 'voice' || last.kind === 'file' ? last.kind : 'other')
  if (words.length > MESSAGE_MAX) return line(c, rest, 'long')
  if (wantsPerson(words)) { await line(c, rest, 'person'); return flag(c) }

  if (last.wa_message_id && !(await isPractice(tenantId))) showTyping(c.number, last.wa_message_id)
  if (saysYes(words)) {
    const open = await openCard(c)
    if (open) return reply(c, rest, [cardRow(open)])
  }
  await turn(app, c, rest, sentBefore(c, texts[0]) + words)
}

/** Words written a while ago (we were down): "tonight" was that night, not this one. */
function sentBefore(c, row) {
  if (Date.now() - row.sent_at.getTime() < LATE_MINUTES * 60_000) return ''
  return `[Written ${whenText(row.sent_at, c.timezone)}, not now: "today", "tonight" and "tomorrow" in it are from then. Say so if that time has passed.]\n`
}

// ── The assistant ────────────────────────────────────────────

const currentConversation = async (c) => (await withTenant(c.chat.tenant_id, tx => tx`
  SELECT * FROM ai_conversations WHERE whatsapp_chat_id = ${c.chat.id} AND tenant_id = ${c.chat.tenant_id} AND closed_at IS NULL
     AND updated_at > now() - make_interval(hours => ${FRESH_HOURS})
   ORDER BY created_at DESC LIMIT 1`))[0] ?? null

const newConversation = c => createConversation({
  tenantId: c.chat.tenant_id, channel: 'guest_whatsapp', venueId: c.number.venue_id, whatsappChatId: c.chat.id,
  systemPrompt: guestInstructions({ restaurant: c.restaurant, chat: true, whatsapp: true, venue: c.venue, phoneKnown: !!c.chat.phone }),
})
const contextOf = (app, c, conv) => chatContext(app, conv, { log: app.log, guestPhone: plusPhone(c.chat.phone) })

const cardRow = (card, before = '') => ({ author: 'assistant', kind: 'card', button: card.id, ...cardMessage(card, before) })

/** The last card still waiting for its button, as displayItems() shows it. */
async function openCard(c) {
  const conv = await currentConversation(c)
  if (!conv) return null
  return (await displayItems(conv)).filter(i => i.type === 'action' && i.status === 'pending').pop() ?? null
}

/** Whether the assistant looked for dishes without an allergen since `from`. */
const searchedAvoiding = async (conv, from) => (await withTenant(conv.tenant_id, tx => tx`
  SELECT content FROM ai_messages WHERE conversation_id = ${conv.id} AND tenant_id = ${conv.tenant_id} AND role = 'assistant' AND created_at >= ${from}`))
  .some(r => (Array.isArray(r.content) ? r.content : []).some(b => b?.type === 'tool_use' && b.name === 'find_dishes' && b.input?.avoid?.length))

/** The chat's cards still open and never sent (an earlier try of this answer made them), oldest first, and the booking cards it did send. */
async function openCards(c, conv) {
  const items = (await displayItems(conv)).filter(i => i.type === 'action' && i.status === 'pending')
  const sent = new Set((await withTenant(conv.tenant_id, tx => tx`
    SELECT button FROM whatsapp_messages WHERE chat_id = ${c.chat.id} AND direction = 'out' AND kind = 'card' AND button IS NOT NULL`)).map(r => r.button))
  return { unsent: items.filter(i => !sent.has(i.id)), sent: items.filter(i => sent.has(i.id)) }
}

/** Closes booking cards a newer one replaces, and lets their tables go: an old button must not book a second table. */
async function closeBookings(ctx, conv, cards) {
  for (const { id } of cards.filter(i => i.tool === 'confirm_booking')) {
    const [a] = await withTenant(conv.tenant_id, tx => tx`SELECT * FROM ai_pending_actions WHERE id = ${id} AND tenant_id = ${conv.tenant_id} AND status = 'pending' AND decided_at IS NULL`)
    if (!a) continue
    await closeAction(conv, a, 'a newer booking card took its place.')
    const release = audienceTools('guest').find(t => t.name === 'release_hold')
    await release.run(ctx, { venue_id: a.input.venue_id, hold_id: a.input.hold_id }).catch(() => {})
  }
}

async function turn(app, c, rows, words) {
  const tenantId = c.chat.tenant_id
  const started = new Date(Date.now() - 1000)
  let conv = await currentConversation(c) ?? await newConversation(c)
  let before = (await displayItems(conv)).length
  const already = (await openCards(c, conv)).unsent.map(i => i.id)   // an earlier try's
  // Nothing more will come of these words: a card already made still goes out.
  const giveUp = async () => {
    const { unsent } = await openCards(c, conv)
    if (unsent.length) return reply(c, rows, unsent.map(i => cardRow(i)))
    await line(c, rows, 'down')
    return flag(c)
  }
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
    if (err instanceof ToolError && err.status === 429) { await lineOnceADay(c, rows, 'down'); return flag(c) }
    if (err?.withdrawn) return giveUp()
    app.log.warn({ err: err?.message, chat: c.chat.id }, 'WhatsApp turn failed')
    if (Math.max(...rows.map(r => r.tries)) + 1 >= MAX_TRIES) return giveUp()
    return putOff(tenantId, c.chat.id, rows)
  }
  const said = (await displayItems(conv)).slice(before).filter(i => i.type === 'assistant').map(i => i.text).join('\n\n')
  let { unsent, sent } = await openCards(c, conv)
  // A new booking card replaces the ones sent before, and one an earlier try made.
  if (unsent.some(i => i.tool === 'confirm_booking' && !already.includes(i.id))) {
    const old = [...sent, ...unsent.filter(i => already.includes(i.id))]
    await closeBookings(contextOf(app, c, conv), conv, old)
    unsent = unsent.filter(i => !old.some(o => o.id === i.id && o.tool === 'confirm_booking'))
  }
  const [first = null, ...more] = unsent
  const messages = answerMessages({ said, card: first, asked: words, avoided: await searchedAvoiding(conv, started) })
    .map(m => ({ author: 'assistant', kind: m.buttons ? 'card' : 'text', button: m.buttons ? first.id : null, ...m }))
  if (!messages.length) return giveUp()
  await reply(c, rows, [...messages, ...more.map(i => cardRow(i))])
}

// ── A pressed button ─────────────────────────────────────────

const ANSWERS = ['done', 'released', 'notNow', 'unsure', 'outOfDate']

async function press(app, c, row) {
  const tenantId = c.chat.tenant_id
  const finish = (kind, extra = {}, button = null) => reply(c, [row], [{ ...fixed(c, kind, extra), button }])
  const p = pressed(row.button)
  // The card must be one of this chat's own: an id from anywhere else finds nothing.
  const [a] = p ? await withTenant(tenantId, tx => tx`
    SELECT p.*, v.id AS conv_id FROM ai_pending_actions p JOIN ai_conversations v ON v.id = p.conversation_id
     WHERE p.id = ${p.id} AND p.tenant_id = ${tenantId} AND v.whatsapp_chat_id = ${c.chat.id}`) : []
  if (!a) return finish('outOfDate')
  const [conv] = await withTenant(tenantId, tx => tx`SELECT * FROM ai_conversations WHERE id = ${a.conv_id} AND tenant_id = ${tenantId}`)
  const ctx = contextOf(app, c, conv)
  const [told] = await withTenant(tenantId, tx => tx`
    SELECT 1 FROM whatsapp_messages WHERE chat_id = ${c.chat.id} AND direction = 'out' AND author = 'fixed' AND button = ${a.id} AND kind = ANY(${ANSWERS}) LIMIT 1`)

  const outcome = async () => {
    const [r] = await withTenant(tenantId, tx => tx`SELECT status, result FROM ai_pending_actions WHERE id = ${a.id}`)
    if (r.status !== 'done') return finish('notNow', { tool: a.tool, why: r.result?.error || 'Please ask me again.' }, a.id)
    await withTenant(tenantId, tx => tx`
      UPDATE whatsapp_chats SET booking_ids = ARRAY(SELECT DISTINCT unnest(booking_ids || ARRAY(
               SELECT booking_id FROM ai_actions WHERE tenant_id = ${tenantId} AND action_id = ${a.id} AND booking_id IS NOT NULL)))
       WHERE id = ${c.chat.id}`)
    return reply(c, [row], [{ author: 'fixed', kind: 'done', body: doneLine(a.tool, r.result || {}), button: a.id }])
  }
  const refuse = async why => {
    await closeAction(conv, a, why)
    return finish('notNow', { tool: a.tool, why }, a.id)
  }

  if (a.status === 'done' || a.status === 'failed') return told ? finish('answered') : outcome()
  if (a.status !== 'pending') return finish(told ? 'answered' : 'outOfDate')
  if (a.decided_at) {
    // A process stopped while it ran: what it did is in the audit, or nobody knows.
    const [did] = await withTenant(tenantId, tx => tx`SELECT result FROM ai_actions WHERE tenant_id = ${tenantId} AND action_id = ${a.id} AND ok = true LIMIT 1`)
    if (did) {
      await withTenant(tenantId, tx => tx`UPDATE ai_pending_actions SET status = 'done', result = ${tx.json(did.result)} WHERE id = ${a.id} AND status = 'pending'`)
      return outcome()
    }
    await flag(c)
    return finish('unsure', {}, a.id)
  }
  if (!p.yes) {
    await cancelAction(ctx, conv, a.id)
    return finish('released', {}, a.id)
  }
  if (new Date(a.expires_at).getTime() <= Date.now()) {
    if (a.tool !== 'confirm_booking') { await closeAction(conv, a, 'it had expired.'); return finish('outOfDate', {}, a.id) }
    try {
      await holdAgain(ctx, conv, a)
    } catch (err) {
      if (!(err instanceof ToolError) || err.status >= 500) throw err
      return refuse(err.message)
    }
  }
  try {
    await confirmAction(ctx, conv, a.id)
  } catch (err) {
    // It ran out in this very moment: closed by confirmAction(), nothing booked. Anything else is tried again.
    if (!(err instanceof ToolError) || err.status !== 410) throw err
    return finish('outOfDate', {}, a.id)
  }
  return outcome()
}

/**
 * People answer WhatsApp later than a page: a Confirm pressed after its table
 * hold ran out holds the same table time again, with the details of the first
 * hold, and only then books. Not free any more, a day later, or not the
 * chat's newest booking card: a ToolError, and nothing is booked.
 */
async function holdAgain(ctx, conv, a) {
  const late = () => new ToolError('That took a while, so the table isn\'t held any more. Tell me the day and time and I\'ll check again.', 410)
  if (new Date(a.created_at).getTime() < Date.now() - LATE_CONFIRM_HOURS * 3600_000) throw late()
  const [newer] = await withTenant(conv.tenant_id, tx => tx`
    SELECT 1 FROM ai_pending_actions p JOIN ai_conversations v ON v.id = p.conversation_id
     WHERE v.whatsapp_chat_id = ${conv.whatsapp_chat_id} AND p.tenant_id = ${conv.tenant_id} AND p.tool = 'confirm_booking' AND p.created_at > ${a.created_at} AND p.id <> ${a.id} LIMIT 1`)
  if (newer) throw late()
  const blocks = (await withTenant(conv.tenant_id, tx => tx`
    SELECT content FROM ai_messages WHERE conversation_id = ${conv.id} AND tenant_id = ${conv.tenant_id} ORDER BY seq DESC`))
    .flatMap(r => (Array.isArray(r.content) ? r.content : []))
  // Let go since, on the guest's word.
  if (blocks.some(b => b?.type === 'tool_use' && b.name === 'release_hold' && b.input?.hold_id === a.input.hold_id)) throw late()
  let held = null
  for (const b of blocks) {
    if (b?.type !== 'tool_result' || b.is_error) continue
    try { const r = JSON.parse(b.content?.[0]?.text ?? 'null'); if (r?.hold_id === a.input.hold_id) { held = r; break } } catch { /* not a hold */ }
  }
  if (!held) throw late()
  const tool = audienceTools('guest').find(t => t.name === 'hold_table')
  const again = await tool.run(ctx, parseInput(tool, {
    venue_id: held.venue_id, date: held.date, time: held.time, party_size: held.party_size, guest_name: held.guest_name, guest_email: held.guest_email,
    ...(held.guest_phone ? { guest_phone: held.guest_phone } : {}),
  }))
  await withTenant(conv.tenant_id, tx => tx`
    UPDATE ai_pending_actions SET input = ${tx.json({ ...a.input, hold_id: again.hold_id })}, expires_at = now() + make_interval(mins => ${again.expires_in_minutes})
     WHERE id = ${a.id} AND tenant_id = ${conv.tenant_id} AND status = 'pending' AND decided_at IS NULL`)
}
