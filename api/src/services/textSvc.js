// src/services/textSvc.js
//
// Text messages (docs/TEXT_MESSAGES.md 3; migration 444): the one way a text
// leaves. A text is a row first, written by what it is about; the text-messages
// job sends it, never the request.
//
//   queueText(tx, text)       writes the row, or null when none is to be sent
//   wake(row)                 after the commit: asks the job to send it now
//   sendText(tenantId, id)    claims it, asks again whether it is still right,
//                             sends it and keeps what the provider said
//   sweepTexts()              the job, every minute: what still waits, what was
//                             cut off, what is old enough to forget
//   accountView(), saveAccount(), changeAccount(), removeAccount(), venueWords(), saveVenueWords()
//   stopTexts(), stopsView(), allowTexts()
//   readReport(req)           the provider's report on a text
//   eraseTexts(), textsOf()   a guest's erasure and export
//
// Never twice: once_key is unique at a venue, and a row is claimed (queued to sending)
// before the provider is called. When nobody can say whether it was taken the
// row is `unsure` and stays so.

import { randomBytes, randomUUID } from 'node:crypto'
import { withTenant, systemSql } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { wholeGroup } from '../config/venueLimit.js'
import { seal, unseal } from './vault.js'
import { keptNumber } from './textLinks.js'
import { isPractice } from './practice.js'
import { officeOrigin } from './platformHost.js'
import { providerOf } from './textProviders/index.js'
import { phoneKey, ukMobile } from '../../../shared/phone.js'
import { fillWords, measure, KINDS, MOST_PARTS } from '../../../shared/texts.js'

const LINK = '[link]'
/** A text about a booking that couldn't go within this long says old news. */
const LATE_HOURS = 2
/** Texts to one number in 24 hours, from one group. */
export const NUMBER_LIMIT = 6
const TRIES = 3
const CUT_OFF_MINUTES = 10
const KEEP_DAYS = 90
export const DEFAULT_LIMIT = 100

// The day the limit counts by: only UK numbers are sent to.
const ukDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())

/** The group's account while texts may go: switched on, and the area not switched off on Roles and access. */
const settingsOn = async (tx, tenantId) => (await tx`
  SELECT s.* FROM text_settings s WHERE s.tenant_id = ${tenantId} AND s.is_on
     AND NOT EXISTS (SELECT 1 FROM tenant_modules m WHERE m.tenant_id = s.tenant_id AND m.module_key = 'texts' AND NOT m.is_enabled)`)[0]

// What a kind asks again as it leaves, and does once it is gone. Loaded when needed: bookings' own file imports this one.
const about = async kind => (kind === 'test' ? {} : kind === 'order_pay' ? import('./phoneOrderSvc.js') : import('./bookingTexts.js'))

// ── Writing ──────────────────────────────────────────────────

/**
 * { tenantId, venueId, kind, onceKey, to, words, values, link?, booking?, orderId? } ->
 * the row, or null: texts are off, the number is no UK mobile, or this very
 * text was written before.
 */
export async function queueText(tx, { tenantId, venueId, kind, onceKey, to, words, values, link = null, booking = null, orderId = null }) {
  const phone = ukMobile(to)
  if (!phone) return null
  const practice = await isPractice(tenantId)
  if (!practice && !(await settingsOn(tx, tenantId))) return null
  const text = words || KINDS[kind].words
  const { parts } = measure(fillWords(text, { ...values, link }))
  const body = fillWords(text, { ...values, link: LINK })
  // Words that fitted when they were saved can pass the limit with a long venue name.
  const skip = parts > MOST_PARTS ? 'too_long' : null
  const status = practice ? 'sent' : skip ? 'skipped' : 'queued'
  const [row] = await tx`
    INSERT INTO text_messages (tenant_id, venue_id, kind, once_key, booking_id, order_id, for_start, to_phone, to_key, body, link_secret, parts, status, reason, provider, sent_at)
    VALUES (${tenantId}, ${venueId}, ${kind}, ${onceKey}, ${booking?.id ?? null}, ${orderId}, ${booking?.starts_at ?? null}, ${phone}, ${phoneKey(phone)}, ${body},
            ${status === 'queued' && link ? seal(link) : null}, ${parts}, ${status}, ${practice ? null : skip}, ${practice ? 'practice' : null}, ${practice ? new Date() : null})
    ON CONFLICT (venue_id, once_key) DO NOTHING
    RETURNING *`
  return row ?? null
}

/** Whether a text would go out now: an account that is on, or a practice group, whose texts stop here. */
export const textsReady = async (tx, tenantId) => await isPractice(tenantId) || !!(await settingsOn(tx, tenantId))

/** Best effort: Redis may be down, and the sweep finds the row a minute later. */
export function wake(row) {
  if (row?.status !== 'queued') return
  import('../jobs/text-messages.js').then(m => m.queue.add('send', { tenantId: row.tenant_id, id: row.id }, { removeOnComplete: true, removeOnFail: 50 })).catch(() => {})
}

// ── Sending ──────────────────────────────────────────────────

const skipIt = async (tx, row, reason) => {
  const [r] = await tx`UPDATE text_messages SET status = 'skipped', reason = ${reason}, link_secret = NULL WHERE id = ${row.id} AND tenant_id = ${row.tenant_id} RETURNING *`
  return { done: r }
}

/** The row taken for sending, with the group's account; { done } when it isn't to go; null when it isn't there to take. */
async function claim(tenantId, id) {
  const { stillRight } = await about((await withTenant(tenantId, tx => tx`SELECT kind FROM text_messages WHERE id = ${id} AND tenant_id = ${tenantId}`))[0]?.kind ?? 'test')
  return withTenant(tenantId, async tx => {
    // One at a time for a group: the limits are counted from rows.
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'texts:' + tenantId}, 0))`
    const [row] = await tx`
      SELECT * FROM text_messages WHERE id = ${id} AND tenant_id = ${tenantId} AND status = 'queued'
         AND (next_try_at IS NULL OR next_try_at <= now()) FOR UPDATE`
    if (!row) return null
    const s = await settingsOn(tx, tenantId)
    if (!s) return skipIt(tx, row, 'off')
    if (Date.now() - new Date(row.created_at).getTime() > LATE_HOURS * 3600_000) return skipIt(tx, row, 'late')
    const [stop] = await tx`SELECT 1 FROM text_stops WHERE tenant_id = ${tenantId} AND phone_hash = ${keptNumber(row.to_phone).phone_hash}`
    // A phone order's link was asked for a moment ago, by the guest on the phone.
    if (stop && row.kind !== 'order_pay') return skipIt(tx, row, 'stopped')
    const wrong = stillRight ? await stillRight(tx, row) : null
    if (wrong) return skipIt(tx, row, wrong)
    const day = ukDay()
    const [n] = await tx`
      SELECT COALESCE(sum(parts) FILTER (WHERE sent_day = ${day}::date), 0)::int AS today,
             count(*) FILTER (WHERE to_key = ${row.to_key} AND claimed_at > now() - interval '24 hours')::int AS number
        FROM text_messages WHERE tenant_id = ${tenantId} AND sent_day >= ${day}::date - 1`
    if (n.number >= NUMBER_LIMIT) return skipIt(tx, row, 'number_limit')
    if (n.today + row.parts > s.daily_limit) return skipIt(tx, row, 'day_limit')
    const [taken] = await tx`
      UPDATE text_messages SET status = 'sending', claimed_at = now(), sent_day = ${day}, provider = ${s.provider}, tries = tries + 1
       WHERE id = ${row.id} AND tenant_id = ${tenantId} RETURNING *`
    return { row: taken, settings: s }
  })
}

const accountOf = s => ({ account_id: s.account_id, auth_token: unseal(s.auth_token), sender: s.sender })
const reportUrl = (s, id) => officeOrigin() + '/webhooks/texts/' + s.hook_token + '/' + id

/** Sends one waiting text. The row as it ended, or null when it wasn't there to send. */
export async function sendText(tenantId, id) {
  const got = await claim(tenantId, id)
  if (!got) return null
  if (got.done) return got.done
  const { row, settings } = got
  const link = unseal(row.link_secret) || ''
  let r
  try {
    r = await providerOf(settings.provider).send(accountOf(settings), {
      to: row.to_phone, body: row.body.replaceAll(LINK, () => link), report_url: reportUrl(settings, row.id),
    })
  } catch { r = { unsure: true } }
  const again = r.later && row.tries < TRIES
  const out = await withTenant(tenantId, async tx => {
    const status = 'id' in r ? 'sent' : r.unsure ? 'unsure' : again ? 'queued' : 'failed'
    // Its report can arrive before this answer is written: what it said stays.
    const [u] = await tx`
      UPDATE text_messages
         SET status = ${status}, provider_id = ${r.id ?? null}, reason = ${r.reason ?? (r.later && !again ? 'provider' : null)},
             sent_at = ${status === 'sent' ? new Date() : null}, sent_day = ${status === 'sent' || status === 'unsure' ? tx`sent_day` : null},
             next_try_at = ${again ? new Date(Date.now() + row.tries * 60_000) : null}, link_secret = ${again ? row.link_secret : null}
       WHERE id = ${row.id} AND tenant_id = ${tenantId} AND status = 'sending' RETURNING *`
    // Only for the account it was sent with: it may have been changed meanwhile.
    if (r.problem) await tx`UPDATE text_settings SET problem = ${r.problem}, problem_at = now() WHERE tenant_id = ${tenantId} AND auth_token = ${settings.auth_token} AND sender = ${settings.sender}`
    else if ('id' in r) await tx`UPDATE text_settings SET problem = NULL, problem_at = NULL WHERE tenant_id = ${tenantId} AND auth_token = ${settings.auth_token} AND problem IS NOT NULL`
    const now = u || (await tx`SELECT * FROM text_messages WHERE id = ${row.id} AND tenant_id = ${tenantId}`)[0]
    return now
  })
  if (out && out.status !== 'queued') await settled(out)
  return out
}

/** What a text was about is told how it ended, whoever finds out: the send, the sweep or the report. Safe to run twice. */
async function settled(row) {
  await (await about(row.kind)).afterText?.(row)
}

/** The job, every minute and across groups. Never throws. */
export async function sweepTexts(log = console) {
  const out = { sent: 0, cut: 0, forgotten: 0 }
  try {
    // A process that ended while the provider was asked: nobody knows, so it isn't sent again.
    const cut = await systemSql`
      UPDATE text_messages SET status = 'unsure', link_secret = NULL
       WHERE status = 'sending' AND claimed_at < now() - make_interval(mins => ${CUT_OFF_MINUTES}) RETURNING *`
    out.cut = cut.length
    for (const row of cut) await settled(row).catch(err => log.warn({ err: err?.message, text: row.id }, 'A cut off text was not marked'))
    const waiting = await systemSql`
      SELECT id, tenant_id FROM text_messages
       WHERE status = 'queued' AND (next_try_at IS NULL OR next_try_at <= now()) ORDER BY created_at LIMIT 300`
    for (const w of waiting) {
      try { if ((await sendText(w.tenant_id, w.id))?.status === 'sent') out.sent++ } catch (err) { log.warn({ err: err?.message, text: w.id }, 'A text was not sent') }
    }
    out.forgotten = (await systemSql`
      UPDATE text_messages SET to_phone = NULL, to_key = NULL, body = NULL, link_secret = NULL
       WHERE created_at < now() - make_interval(days => ${KEEP_DAYS}) AND body IS NOT NULL AND status NOT IN ('queued', 'sending')`).count
  } catch (err) { log.error({ err: err?.message }, 'Texts sweep failed') }
  return out
}

/** The provider's report: 404 unknown, 403 not signed by the account, 200. */
export async function readReport(token, id, { headers, body }) {
  const [s] = await systemSql`SELECT * FROM text_settings WHERE hook_token = ${String(token)}`
  if (!s) return 404
  const r = providerOf(s.provider).readReport(accountOf(s), { url: reportUrl(s, id), headers, body })
  if (!r) return 403
  // Delivered is the last word: a late report never takes it back.
  if (r.status && /^[0-9a-f-]{36}$/i.test(id)) {
    const [row] = await withTenant(s.tenant_id, tx => tx`
      UPDATE text_messages SET status = ${r.status}, reason = ${r.reason ?? null}, sent_at = COALESCE(sent_at, now()), link_secret = NULL
       WHERE id = ${id} AND tenant_id = ${s.tenant_id} AND status IN ('sending', 'sent', 'unsure', 'failed') RETURNING *`)
    if (row) await settled(row)
  }
  return 200
}

// ── The group's account ──────────────────────────────────────

/** What the Texts page sees, never the token. */
export async function accountView(tx, tenantId) {
  const [s] = await tx`SELECT * FROM text_settings WHERE tenant_id = ${tenantId}`
  if (!s) return { saved: false }
  const today = ukDay()
  // Every venue's, for someone limited to some too: the limit and the bill are the group's.
  const [used] = await wholeGroup(tx, () => tx`
    SELECT COALESCE(sum(parts) FILTER (WHERE sent_day = ${today}::date), 0)::int AS today,
           COALESCE(sum(parts) FILTER (WHERE sent_day >= date_trunc('month', ${today}::date)), 0)::int AS month,
           COALESCE(sum(parts) FILTER (WHERE sent_day < date_trunc('month', ${today}::date)), 0)::int AS last_month
      FROM text_messages WHERE tenant_id = ${tenantId} AND sent_day >= date_trunc('month', ${today}::date) - interval '1 month'`)
  return {
    saved: true, provider: s.provider, account_hint: s.account_id.slice(-4), sender: s.sender, is_on: s.is_on, is_trial: s.is_trial,
    daily_limit: s.daily_limit, pence_each: Number(s.pence_each), problem: s.problem, used,
  }
}

/** Saves an account once the provider knows it. { checked: false } when it didn't answer: a test text will tell. */
export async function saveAccount(tenantId, typed, by) {
  const provider = providerOf('twilio')
  const wrong = provider.problem(typed)
  if (wrong) throw httpError(422, wrong)
  const r = await provider.check(typed)
  if (r.closed) throw httpError(422, provider.label + ' says that account is closed or on hold. Sign in there to see why.')
  if (r.refused) throw httpError(422, provider.label + ' doesn\'t know that account and token together. Copy both again.')
  await withTenant(tenantId, tx => tx`
    INSERT INTO text_settings (tenant_id, account_id, auth_token, sender, is_trial, hook_token, updated_by)
    VALUES (${tenantId}, ${typed.account_id}, ${seal(typed.auth_token)}, ${typed.sender}, ${!!r.trial}, ${randomBytes(24).toString('base64url')}, ${by})
    ON CONFLICT (tenant_id) DO UPDATE SET account_id = EXCLUDED.account_id, auth_token = EXCLUDED.auth_token, sender = EXCLUDED.sender,
      is_trial = EXCLUDED.is_trial, problem = NULL, problem_at = NULL, updated_by = EXCLUDED.updated_by, updated_at = now()`)
  return { checked: !!r.ok }
}

export async function changeAccount(tenantId, c, by) {
  const [s] = await withTenant(tenantId, tx => tx`
    UPDATE text_settings SET is_on = COALESCE(${c.is_on ?? null}, is_on), daily_limit = COALESCE(${c.daily_limit ?? null}, daily_limit),
           pence_each = COALESCE(${c.pence_each ?? null}, pence_each), sender = COALESCE(${c.sender ?? null}, sender),
           problem = CASE WHEN problem = 'sender' AND ${c.sender ?? null}::text IS NOT NULL THEN NULL ELSE problem END,
           updated_by = ${by}, updated_at = now()
     WHERE tenant_id = ${tenantId} RETURNING tenant_id`)
  if (!s) throw httpError(409, 'Connect a texting account first')
}

export const removeAccount = tenantId => withTenant(tenantId, tx => tx`DELETE FROM text_settings WHERE tenant_id = ${tenantId}`)

/** One text to a number the person typed, sent while they wait. */
export async function sendTest(tenantId, venue, to) {
  if (!ukMobile(to)) throw httpError(422, 'Type a UK mobile number, like 07700 900123.')
  const row = await withTenant(tenantId, tx => queueText(tx, { tenantId, venueId: venue.id, kind: 'test', onceKey: 'test:' + randomUUID(), to, values: { venue: venue.name } }))
  if (!row) throw httpError(409, 'Texts are switched off, or no account is connected.')
  const done = row.status === 'queued' ? await sendText(tenantId, row.id) : row
  // A card added at the provider ends a trial there: looked at again, or the page would go on saying it.
  const [s] = await withTenant(tenantId, tx => tx`SELECT * FROM text_settings WHERE tenant_id = ${tenantId}`)
  if (s?.is_trial) {
    const r = await providerOf(s.provider).check(accountOf(s))
    if (r.ok && !r.trial) await withTenant(tenantId, tx => tx`UPDATE text_settings SET is_trial = false WHERE tenant_id = ${tenantId} AND auth_token = ${s.auth_token}`)
  }
  return done
}

// ── What a venue sends ───────────────────────────────────────

const VENUE_DEFAULTS = { made_on: false, made_to: 'everyone', made_words: null, day_on: false, day_at: '10:00', day_words: null, order_words: null }

export async function venueTexts(tx, tenantId, venueId) {
  const [v] = await tx`
    SELECT made_on, made_to, made_words, day_on, to_char(day_at, 'HH24:MI') AS day_at, day_words, order_words
      FROM text_venue_settings WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
  return v ?? { ...VENUE_DEFAULTS }
}

export async function saveVenueTexts(tx, tenantId, venueId, v, by) {
  await tx`
    INSERT INTO text_venue_settings (venue_id, tenant_id, made_on, made_to, made_words, day_on, day_at, day_words, order_words, updated_by)
    VALUES (${venueId}, ${tenantId}, ${v.made_on}, ${v.made_to}, ${v.made_words}, ${v.day_on}, ${v.day_at}, ${v.day_words}, ${v.order_words}, ${by})
    ON CONFLICT (venue_id) DO UPDATE SET made_on = EXCLUDED.made_on, made_to = EXCLUDED.made_to, made_words = EXCLUDED.made_words,
      day_on = EXCLUDED.day_on, day_at = EXCLUDED.day_at, day_words = EXCLUDED.day_words, order_words = EXCLUDED.order_words, updated_by = EXCLUDED.updated_by, updated_at = now()`
}

// ── Numbers that get none ────────────────────────────────────

export async function stopTexts(tx, tenantId, phone) {
  const n = keptNumber(phone)
  if (n) await tx`INSERT INTO text_stops (tenant_id, phone_hash, ends) VALUES (${tenantId}, ${n.phone_hash}, ${n.ends}) ON CONFLICT DO NOTHING`
  return !!n
}
export const stopsView = (tx, tenantId) => tx`SELECT id, ends, by_guest, created_at FROM text_stops WHERE tenant_id = ${tenantId} ORDER BY created_at DESC, id LIMIT 500`
export const allowTexts = (tx, tenantId, id) => tx`DELETE FROM text_stops WHERE id = ${id} AND tenant_id = ${tenantId}`

// ── A guest's own data ───────────────────────────────────────

const theirs = (tx, { phoneKeys = [], bookingIds = [] }) => tx`(to_key = ANY(${phoneKeys}::text[]) OR booking_id = ANY(${bookingIds}::uuid[]))`

/** Their number and the words go, and one still waiting isn't sent. */
export const eraseTexts = (tx, tenantId, who) => tx`
  UPDATE text_messages SET to_phone = NULL, to_key = NULL, body = NULL, link_secret = NULL,
         status = CASE WHEN status = 'queued' THEN 'skipped' ELSE status END, reason = CASE WHEN status = 'queued' THEN 'erased' ELSE reason END
   WHERE tenant_id = ${tenantId} AND ${theirs(tx, who)}`

export const textsOf = (tx, tenantId, who) => tx`
  SELECT COALESCE(sent_at, created_at) AS at, body, status FROM text_messages
   WHERE tenant_id = ${tenantId} AND body IS NOT NULL AND ${theirs(tx, who)} ORDER BY created_at, id`
