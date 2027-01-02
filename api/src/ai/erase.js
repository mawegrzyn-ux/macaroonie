// src/ai/erase.js
//
// Personal data in Pepper's records (migration 174).
//
// eraseFromAi(tx, tenantId, identifiers): part of a customer's GDPR erasure
// (POST /api/customers/:id/anonymise), inside its transaction. Every chat,
// staff or website, that mentions one of the guest's identifiers (their
// full name, email or phone as written: case ignored, whole words) has them
// replaced with [removed] in its messages, title and cards, its thinking
// blocks, attached files and slide decks (migration 363) removed, its
// unanswered cards cancelled, and is closed (closed_reason 'erased'). A chat's history is replayed to the model
// exactly as stored, so one that has been edited can be read but not carried
// on. The audit (ai_actions) has the identifiers replaced in its input and
// result, and so has a picture's instructions (ai_images, migration 336) and
// the team's own reminders (migration 453: the phone there as people type it). A
// first name on its own, or a phone written another way, isn't matched.
// Their WhatsApp chats (migration 434) are deleted whole instead, found by
// phone in any spelling and by the bookings made in them. Erasing a loyalty
// member (services/loyaltySvc.js eraseMember()) leaves WhatsApp alone (whatsapp: false),
// and is a guest's own button: a row is theirs by what they can't type at will (the
// email they proved, the member number). Their name and phone (also) come out of those
// rows only, and what a tool about them was told and said (empty) goes whole.
//
// cleanUpAi(log): the hourly clean-up (jobs/ai-cleanup.js). Chats idle longer
// than the tenant's chat_retention_days are deleted with their messages,
// cards, files and slide decks (by cascade); the audit's input and result are cleared after a year,
// and so are a picture's instructions and who asked for it;
// unsent uploads go after a day, used or expired guest codes after a day,
// per-person usage after 400 days.

import { sql, systemSql, withTenant } from '../config/db.js'
import { eraseWhatsAppChats } from '../services/whatsappErase.js'
export { customerWhatsApp } from '../services/whatsappErase.js'   // for the customer's data export
import { phoneKey } from '../../../shared/phone.js'
import { WORDS_MAX } from '../../../shared/reminders.js'

const REMOVED = '[removed]'
const NOBODY = /(?!)/gu   // matches nothing
const MIN_LENGTH = 3
/** A capture opened or dismissed this many days ago is cleared, with its photo (migration 281). */
export const CAPTURE_KEEP_DAYS = 30

/** The identifiers worth matching: trimmed, long enough, no repeats. */
function cleanIdentifiers(values) {
  const seen = new Set()
  const out = []
  for (const v of values) {
    const s = String(v ?? '').trim()
    if (s.length < MIN_LENGTH || seen.has(s.toLowerCase())) continue
    seen.add(s.toLowerCase())
    out.push(s)
  }
  return out
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function matcher(identifiers) {
  // Longest first, so "John Smith" goes before "John Smith's" partials.
  // A tool's result is stored as JSON inside a text, where a line break is \n and a quote is \": looked for
  // written that way too, and the n of a \n before a name is no letter of it.
  const written = [...new Set(identifiers.flatMap(s => [s, JSON.stringify(s).slice(1, -1)]))]
  // An email is never the end or the start of a longer one: john.smith@ is not smith@ (LONGER: nor .com.au .com).
  const alts = written.sort((a, b) => b.length - a.length).map(s => (s.includes('@')
    ? '(?:(?<![\\p{L}\\p{N}_]|[\\p{L}\\p{N}_][.+%-])|(?<=\\\\[nrtbf][.+%-]*))' + escapeRe(s) + '(?![\\p{L}\\p{N}_]|-[\\p{L}\\p{N}-]*\\.[\\p{L}\\p{N}])'
    : '(?:(?<![\\p{L}\\p{N}_])|(?<=\\\\[nrtbf]))' + escapeRe(s) + '(?![\\p{L}\\p{N}_])'))
  return new RegExp(alts.join('|'), 'giu')
}
/** After an email: its domain goes on. A capital starts a sentence instead ("sam@example.com.She asked"). */
const LONGER = /^\.[a-z0-9]/
const without = (s, re) => s.replace(re, (m, at) => (m.includes('@') && LONGER.test(s.slice(at + m.length)) ? m : REMOVED))

/** Every string in a JSON value with the identifiers replaced. */
function scrub(value, re) {
  if (typeof value === 'string') return without(value, re)
  if (Array.isArray(value)) return value.map(v => scrub(v, re))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, re)]))
  }
  return value
}

// What a message block is, and which call it belongs to: never somebody's words, though a guest may be called Text.
const BLOCK_KEYS = new Set(['type', 'name', 'id', 'tool_use_id'])
const scrubBlock = (b, re) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, BLOCK_KEYS.has(k) ? v
  : k === 'content' && Array.isArray(v) ? scrubBlocks(v, re) : scrub(v, re)]))
const scrubBlocks = (content, re) => (Array.isArray(content) ? content : [content]).map(b => (b && typeof b === 'object' ? scrubBlock(b, re) : scrub(b, re)))

/** A card with the identifiers out of its words: its class, and what kind of box each of its fields is, aren't any. */
const scrubCard = (card, re) => (card ? { ...scrub(card, re), ...(card.class ? { class: card.class } : {}), ...(card.fields ? { fields: card.fields.map(f => ({ ...f, value: scrub(f.value, re) })) } : {}) } : card)

/** A stored message of an erased chat: no thinking, no files, identifiers out. */
function scrubMessage(content, re) {
  const blocks = Array.isArray(content) ? content : [content]
  const out = []
  for (const b of blocks) {
    if (!b || typeof b !== 'object') { out.push(scrub(b, re)); continue }
    if (b.type === 'thinking' || b.type === 'redacted_thinking') continue
    if (b._attachment) { out.push({ type: 'text', text: '[File removed]' }); continue }
    out.push(scrubBlock(b, re))
  }
  return out
}

/** LIKE patterns for finding candidate rows by their JSON text. */
const likesOf = identifiers =>
  identifiers.map(s => '%' + JSON.stringify(s).slice(1, -1).replace(/[\\%_]/g, '\\$&') + '%')

/** The phone numbers among the identifiers, by what makes two the same (shared/phone.js). */
export const phoneKeysOf = values => [...new Set(values.filter(v => /^[\d\s()+.-]+$/.test(String(v ?? ''))).map(phoneKey).filter(Boolean))]

export const emailsOf = values => [...new Set(values.map(v => String(v ?? '').trim()).filter(v => /^\S+@\S+\.\S+$/.test(v)))]

// Seven figures, with little between them: words that may hold a phone number, one typed in pairs too.
const SEVEN_FIGURES = '[0-9]([^0-9]{0,4}[0-9]){6}'

// A number with its country's code or without ends the same: 050 123 4567 and +971 50 123 4567. Eight figures at
// least, or a table and a time would do; and what stands before the key's own may only be a code written as one.
const figures = v => String(v).replace(/\D/g, '').replace(/^0+/, '')
function sameNumber(typed, key) {
  const t = figures(typed), k = figures(key)
  if (t.length < 8 || k.length < 8) return false
  return k.endsWith(t) || (t.endsWith(k) && t.length - k.length <= 3 && /^\(?(\+|00)/.test(typed))
}

/**
 * The words with any of these phone numbers taken out, as people type them: 07700 900123, +44 7700 900123 and
 * in pairs; a number from abroad with its country's code or without.
 */
export function withoutPhones(text, keys) {
  if (!keys.length) return text
  return text.replace(/\+?\(?\d[\d\s()+.-]{5,}\d/g, run => {
    const parts = run.split(/(\s+)/)
    // What is before it is read too: the same number may be there in another spelling.
    const cut = (i, n) => {
      const from = i >= 2 && /^(\+|00)\d{1,3}$/.test(parts[i - 2]) ? i - 2 : i   // its +44 with it
      return withoutPhones(parts.slice(0, from).join(''), keys) + REMOVED + withoutPhones(parts.slice(i + n).join(''), keys)
    }
    const typed = (i, n) => parts.slice(i, i + n).join('')
    const whole = (i, n) => /\d/.test(parts[i]) && /\d/.test(parts[i + n - 1])
    // A time or a table may be typed right after it ("07700 900123 7"): the shortest part that is the number...
    for (let n = 1; n <= parts.length; n++) for (let i = 0; i + n <= parts.length; i++) if (whole(i, n) && keys.includes(phoneKey(typed(i, n)))) return cut(i, n)
    // ...else the longest that ends as it does, or the front of one typed in pairs would be left.
    for (let n = parts.length; n >= 1; n--) for (let i = 0; i + n <= parts.length; i++) if (whole(i, n) && keys.some(k => sameNumber(typed(i, n), k))) return cut(i, n)
    return run
  })
}

/**
 * One erasure at a time in a group: each reads a chat, takes its person out and writes it back, so two at
 * once would put one person back. Taken first in the transaction, before any row of the person's is locked.
 */
export const lockErasing = (tx, tenantId) => tx`SELECT pg_advisory_xact_lock(hashtext(${'ai-erase:' + tenantId}))`

export async function eraseFromAi(tx, tenantId, values, { bookingIds = [], whatsapp = true, also = [], empty = [] } = {}) {
  // Their WhatsApp chats go whole (migration 434): WhatsApp writes a number
  // its own way, so the words below would miss it.
  if (whatsapp) await eraseWhatsAppChats(tx, tenantId, { phoneKeys: phoneKeysOf(values), emails: emailsOf(values), bookingIds })
  const identifiers = cleanIdentifiers(values)
  if (!identifiers.length) return { chats: 0, actions: 0 }
  // found: what a row must hold to be this person's. re: what is taken out of such a row.
  const found = matcher(identifiers)
  const re = matcher([...identifiers, ...cleanIdentifiers(also)])
  const likes = likesOf(identifiers)

  const convs = await tx`
    SELECT DISTINCT conversation_id AS id FROM ai_messages
     WHERE tenant_id = ${tenantId} AND content::text ILIKE ANY(${likes}::text[])
    UNION
    SELECT DISTINCT conversation_id FROM ai_pending_actions
     WHERE tenant_id = ${tenantId}
       AND (input::text ILIKE ANY(${likes}::text[]) OR card::text ILIKE ANY(${likes}::text[])
            OR COALESCE(result::text, '') ILIKE ANY(${likes}::text[]))
    UNION
    SELECT id FROM ai_conversations
     WHERE tenant_id = ${tenantId} AND COALESCE(title, '') ILIKE ANY(${likes}::text[])
  `
  // The search above matches text anywhere; a chat is only redacted and
  // closed when something in it matches as a whole word.
  const hit = v => v != null && JSON.stringify(scrub(v, found)) !== JSON.stringify(v)
  // A message by its words alone: every one has a block called text, and a guest may be too.
  const says = (content, by) => JSON.stringify(scrubBlocks(content, by)) !== JSON.stringify(Array.isArray(content) ? content : [content])
  const shows = (card, by) => card != null && JSON.stringify(scrubCard(card, by)) !== JSON.stringify(scrubCard(card, NOBODY))
  // A tool about the person (their notes, why they were given points): nothing it was told or said is kept,
  // where the call is about this one. Another member's in the same chat stays.
  const theirs = v => v != null && JSON.stringify(scrub(v, re)) !== JSON.stringify(v)
  // What is kept of its card is how it looked: its words are in the title and lines, and in the boxes that could be changed on it.
  const emptied = card => ({ ...(card?.class ? { class: card.class } : {}), ...(card?.confirmLabel ? { confirmLabel: card.confirmLabel } : {}), title: REMOVED, lines: [], before: [], after: [], warnings: [] })
  let chats = 0
  for (const { id } of convs) {
    const rows = await tx`
      SELECT seq, content FROM ai_messages WHERE conversation_id = ${id} AND tenant_id = ${tenantId} ORDER BY seq
    `
    const cards = await tx`
      SELECT id, tool, tool_use_id, input, card, result, status, decided_at FROM ai_pending_actions
       WHERE conversation_id = ${id} AND tenant_id = ${tenantId}
    `
    const [c] = await tx`SELECT title FROM ai_conversations WHERE id = ${id} AND tenant_id = ${tenantId}`
    if (!rows.some(r => says(r.content, found)) && !cards.some(a => hit(a.input) || shows(a.card, found) || hit(a.result)) && !hit(c?.title)) continue
    chats++
    const blocks = rows.flatMap(r => (Array.isArray(r.content) ? r.content : [r.content])).filter(b => b && typeof b === 'object')
    const mine = a => empty.includes(a.tool) && (theirs(a.input) || shows(a.card, re) || theirs(a.result))
    const calls = new Set(cards.filter(mine).map(a => a.tool_use_id))
    for (const b of blocks) {
      if (b.type === 'tool_use' && empty.includes(b.name) && (theirs(b.input) || blocks.some(x => x.type === 'tool_result' && x.tool_use_id === b.id && says(x.content, re)))) calls.add(b.id)
    }
    const block = b => (b.type === 'tool_use' && calls.has(b.id) ? { ...b, input: {} }
      : b.type === 'tool_result' && calls.has(b.tool_use_id) ? { ...b, content: [{ type: 'text', text: REMOVED }] } : b)
    for (const r of rows) {
      await tx`
        UPDATE ai_messages SET content = ${tx.json(scrubMessage(r.content, re).map(block))}
         WHERE conversation_id = ${id} AND seq = ${r.seq} AND tenant_id = ${tenantId}
      `
    }
    for (const a of cards) {
      const open = a.status === 'pending' && !a.decided_at
      await tx`
        UPDATE ai_pending_actions
           SET input  = ${tx.json(mine(a) ? {} : scrub(a.input, re))},
               card   = ${tx.json(mine(a) ? emptied(a.card) : scrubCard(a.card, re))},
               result = ${open ? tx.json({ error: 'erased' }) : (a.result == null ? null : tx.json(mine(a) ? {} : scrub(a.result, re)))},
               status = ${open ? 'cancelled' : a.status},
               decided_at = ${open ? new Date() : a.decided_at}
         WHERE id = ${a.id} AND tenant_id = ${tenantId}
      `
    }
    await tx`DELETE FROM ai_attachments WHERE conversation_id = ${id} AND tenant_id = ${tenantId}`
    // Its slide decks (migration 363): their words came from make_deck's
    // inputs in this chat, found above; the decks go whole.
    await tx`DELETE FROM ai_decks WHERE conversation_id = ${id} AND tenant_id = ${tenantId}`
    await tx`
      UPDATE ai_conversations
         SET title = ${c?.title ? scrub(c.title, re) : null},
             closed_at = COALESCE(closed_at, now()), closed_reason = 'erased'
       WHERE id = ${id} AND tenant_id = ${tenantId}
    `
  }

  // What is left on WhatsApp is other people's: only this guest's words come out.
  const written = !whatsapp ? [] : await tx`
    SELECT m.id, m.body FROM whatsapp_messages m WHERE m.tenant_id = ${tenantId} AND m.body ILIKE ANY(${likes}::text[])`
  for (const m of written.filter(m => hit(m.body))) await tx`UPDATE whatsapp_messages SET body = ${scrub(m.body, re)} WHERE id = ${m.id} AND tenant_id = ${tenantId}`
  const named = !whatsapp ? [] : await tx`
    SELECT id, profile_name FROM whatsapp_chats WHERE tenant_id = ${tenantId} AND profile_name ILIKE ANY(${likes}::text[])`
  for (const c of named.filter(c => hit(c.profile_name))) await tx`UPDATE whatsapp_chats SET profile_name = NULL WHERE id = ${c.id} AND tenant_id = ${tenantId}`

  const candidates = await tx`
    SELECT id, tool, input, result FROM ai_actions
     WHERE tenant_id = ${tenantId}
       AND (COALESCE(input::text, '') ILIKE ANY(${likes}::text[]) OR COALESCE(result::text, '') ILIKE ANY(${likes}::text[]))
  `
  const own = candidates.filter(a => hit(a.input) || hit(a.result))
  // An Undo's own row says what the card said and nothing else of theirs: found by the card it undid.
  const undone = own.length ? await tx`
    SELECT u.id, u.tool, u.input, u.result FROM ai_actions u
     WHERE u.tenant_id = ${tenantId} AND u.undo_of IN (SELECT action_id FROM ai_actions WHERE tenant_id = ${tenantId} AND id = ANY(${own.map(a => a.id)}) AND action_id IS NOT NULL)` : []
  const actions = [...new Map([...own, ...undone].map(a => [a.id, a])).values()]
  for (const a of actions) {
    await tx`
      UPDATE ai_actions
         SET input  = ${a.input == null ? null : tx.json(empty.includes(a.tool) ? {} : scrub(a.input, re))},
             result = ${a.result == null ? null : tx.json(empty.includes(a.tool) ? {} : scrub(a.result, re))},
             redacted_at = now()
       WHERE id = ${a.id} AND tenant_id = ${tenantId}
    `
  }
  // A picture's instructions (migration 336) are written from the chat and
  // may name the guest.
  const pictures = await tx`
    SELECT id, prompt FROM ai_images
     WHERE tenant_id = ${tenantId} AND prompt ILIKE ANY(${likes}::text[])
  `
  for (const p of pictures.filter(p => hit(p.prompt))) {
    await tx`UPDATE ai_images SET prompt = ${scrub(p.prompt, re)} WHERE id = ${p.id} AND tenant_id = ${tenantId}`
  }
  // A person's own reminders (migration 453) go on, without the guest in them: what they typed ("ring
  // Sarah back on 07700 900123"), and the words before their last change. The number is found as people
  // type it (withoutPhones()), by the whole erasure only: a member's own button never proves a phone.
  const keys = whatsapp ? phoneKeysOf(values) : []
  const ownWords = await tx`
    SELECT id, words, before FROM reminders
     WHERE tenant_id = ${tenantId}
       AND (words ILIKE ANY(${likes}::text[]) OR COALESCE(before->>'words', '') ILIKE ANY(${likes}::text[])
            OR (${keys.length > 0} AND (words ~ ${SEVEN_FIGURES} OR COALESCE(before->>'words', '') ~ ${SEVEN_FIGURES})))
     ORDER BY id FOR UPDATE`
  const erased = w => (w == null ? w : withoutPhones(hit(w) ? scrub(w, re) : w, keys).slice(0, WORDS_MAX))
  for (const r of ownWords) {
    const words = erased(r.words), was = erased(r.before?.words)
    if (words === r.words && was === r.before?.words) continue
    await tx`UPDATE reminders SET words = ${words}, before = ${r.before ? tx.json({ ...r.before, words: was }) : null} WHERE id = ${r.id} AND tenant_id = ${tenantId}`
  }
  // Menu searches (migration 270) whose words name the guest: a staff
  // member may have searched for them. The row is only a count, so it goes.
  const searches = await tx`
    SELECT id, query FROM usage_events
     WHERE tenant_id = ${tenantId} AND kind = 'search' AND query ILIKE ANY(${likes}::text[])
  `
  const gone = searches.filter(s => hit(s.query)).map(s => s.id)
  if (gone.length) await tx`DELETE FROM usage_events WHERE tenant_id = ${tenantId} AND id = ANY(${gone}::uuid[])`
  return { chats, actions: actions.length, searches: gone.length }
}

// ── The hourly clean-up ──────────────────────────────────

export async function cleanUpAi(log) {
  const tenants = await systemSql`
    SELECT t.id, COALESCE(s.chat_retention_days, 90) AS days
      FROM tenants t LEFT JOIN ai_settings s ON s.tenant_id = t.id
  `
  const totals = { chats: 0, audit: 0, uploads: 0, codes: 0, usage: 0 }
  for (const t of tenants) {
    try {
      await withTenant(t.id, async tx => {
        const chats = await tx`
          DELETE FROM ai_conversations
           WHERE tenant_id = ${t.id} AND updated_at < now() - make_interval(days => ${t.days})
             AND (running_until IS NULL OR running_until < now())
          RETURNING id
        `
        // WhatsApp (migration 434): what was written longer ago than that, in a
        // chat that goes on too, and a chat nobody has written in since.
        await tx`DELETE FROM whatsapp_messages WHERE tenant_id = ${t.id} AND sent_at < now() - make_interval(days => ${t.days})`
        await tx`DELETE FROM whatsapp_chats WHERE tenant_id = ${t.id} AND last_message_at < now() - make_interval(days => ${t.days})`
        const audit = await tx`
          UPDATE ai_actions SET input = '{}'::jsonb, result = NULL, redacted_at = now()
           WHERE tenant_id = ${t.id} AND created_at < now() - interval '365 days'
             AND (input IS DISTINCT FROM '{}'::jsonb OR result IS NOT NULL)
          RETURNING id
        `
        // A capture's photo (migration 281) waits with its capture; a capture
        // opened or dismissed CAPTURE_KEEP_DAYS ago goes, with its photo.
        await tx`
          DELETE FROM ai_attachments
           WHERE tenant_id = ${t.id} AND id IN (
             SELECT attachment_id FROM ai_captures
              WHERE tenant_id = ${t.id} AND status <> 'waiting' AND attachment_id IS NOT NULL
                AND handled_at < now() - make_interval(days => ${CAPTURE_KEEP_DAYS}))
        `
        await tx`
          DELETE FROM ai_captures
           WHERE tenant_id = ${t.id} AND status <> 'waiting' AND handled_at < now() - make_interval(days => ${CAPTURE_KEEP_DAYS})
        `
        const uploads = await tx`
          DELETE FROM ai_attachments a
           WHERE a.tenant_id = ${t.id} AND a.conversation_id IS NULL AND a.created_at < now() - interval '1 day'
             AND NOT EXISTS (SELECT 1 FROM ai_captures c WHERE c.attachment_id = a.id AND c.tenant_id = a.tenant_id)
          RETURNING id
        `
        const codes = await tx`
          DELETE FROM ai_booking_codes
           WHERE tenant_id = ${t.id} AND (used_at IS NOT NULL OR expires_at < now()) AND created_at < now() - interval '1 day'
          RETURNING id
        `
        await tx`DELETE FROM ai_booking_grants WHERE tenant_id = ${t.id} AND expires_at < now() - interval '1 day'`
        const usage = await tx`
          DELETE FROM ai_usage_people WHERE tenant_id = ${t.id} AND day < current_date - 400 RETURNING day
        `
        // A picture's instructions and who asked (migration 336) after a year,
        // as the audit; the row stays for the counts (the limit per person
        // reads only the last few minutes).
        await tx`
          UPDATE ai_images SET prompt = '', user_email = NULL, user_sub = NULL
           WHERE tenant_id = ${t.id} AND created_at < now() - interval '365 days'
             AND (prompt <> '' OR user_email IS NOT NULL OR user_sub IS NOT NULL)
        `
        // Each model request (migration 271) after 90 days; the month's totals stay.
        await tx`DELETE FROM ai_requests WHERE tenant_id = ${t.id} AND created_at < now() - interval '90 days'`
        totals.chats += chats.length; totals.audit += audit.length; totals.uploads += uploads.length
        totals.codes += codes.length; totals.usage += usage.length
      })
    } catch (err) {
      log?.warn({ err, tenantId: t.id }, 'AI clean-up failed for a tenant')
    }
  }
  // Connector sign-ins (migration 181): done with once used or expired.
  try {
    await systemSql`DELETE FROM ai_oauth_grants WHERE expires_at < now() - interval '1 day'`
  } catch (err) {
    log?.warn({ err }, 'AI clean-up of connector sign-ins failed')
  }
  return totals
}
