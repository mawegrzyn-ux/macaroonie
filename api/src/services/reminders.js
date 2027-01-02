// src/services/reminders.js
//
// A person's own reminders (migration 453): reading and changing them, the
// minute job that sends them, and their clean-up. The rules (when one is due,
// what Later, Done and a change do) are shared/reminders.js.
//
// Private. Every read and change is by the person (personOf()), never by the
// group: nobody else's is found, whatever their role. On a shared device the
// person is the one switched in with an office PIN, never the account the
// device is signed in as; with nobody switched in, or a till PIN, there is
// none. The words go to the person's own devices only, never to one that is
// shared (push_devices.shared_device_id).
//
//   personOf(req)                       whose reminders, or null
//   listReminders(tenantId, sub, now)   { reminders, now, timezone, reaches }
//   addReminder(...) / patchReminder(...) / laterFor(...) / doneFor(...)
//   removeReminder(...) / stepBack(...)
//   sweepReminders(log, { now })        the minute job (jobs/reminders.js)
//   cleanUpReminders()                  the hourly clean-up (jobs/ai-cleanup.js)

import { systemSql, withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { nobodySwitchedIn } from '../middleware/sharedDevice.js'
import { isPracticeGroup } from './practice.js'
import { sendToDevices } from './notices.js'
import {
  WAITING_MAX, LATE_HOURS, DEFAULT_ZONE, cleanWords, wordsProblem, clock, firstMoment, changeReminder, laterReminder,
  doneReminder, goOff, hasGoneOff, repeatText,
} from '../../../shared/reminders.js'

/** Ticked off this many days ago: cleared. Deleted: a day later (Undo needs it for ten minutes). */
export const DONE_KEEP_DAYS = 30
/** Went off and never ticked, or its person's login stopped, this many days ago: cleared. */
export const LEFT_KEEP_DAYS = 90
// A phone that is off gets the notice when it comes back on, for as long as one would still be sent.
const NOTICE_SECONDS = LATE_HOURS * 3600

/** Whose reminders a request is about: a person's sub, or null when nobody is known. */
export const personOf = req => (req.acting ? req.acting.sub || null : nobodySwitchedIn(req) ? null : req.user.sub)

const refuse = r => { if (r.problem) throw httpError(422, r.problem) ; return r }

/** A reminder as the pages and Pepper get it. */
export function reminderView(r, now = new Date()) {
  const here = clock(r.at, r.timezone)
  return {
    id: r.id, words: r.words, at: new Date(r.at).toISOString(), date: here.date, time: here.time, timezone: r.timezone,
    repeat: r.repeat ?? null, repeat_text: repeatText(r.repeat),
    due: hasGoneOff(r, now), sent_at: r.sent_at ? new Date(r.sent_at).toISOString() : null,
    next_at: r.next_at ? new Date(r.next_at).toISOString() : null,
    reached: r.reached ?? null, done: !!r.done_at, removed: !!r.removed_at, version: r.version,
  }
}

/** The clock a reminder is set by: the venue named, else the group's first open venue the person has. */
async function zoneOf(tx, tenantId, venueId) {
  const [v] = venueId
    ? await tx`SELECT timezone FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`
    : await tx`SELECT timezone FROM venues WHERE tenant_id = ${tenantId} AND is_active = true ORDER BY name, id LIMIT 1`
  if (venueId && !v) throw httpError(404, 'Venue not found')
  return v?.timezone || DEFAULT_ZONE
}

/**
 * Where a person's notices get to: { devices, why, quiet_from, quiet_to }.
 * devices counts those that are theirs alone and took the last notice; why it
 * is none: 'practice' (a practice group sends nothing), 'off' (their notices
 * are switched off), 'none' (no device has them on), 'failing'.
 */
async function reachesOf(tenantId, sub) {
  const [rows, [s], practice] = await Promise.all([
    withTenant(tenantId, tx => tx`
      SELECT last_error FROM push_devices WHERE tenant_id = ${tenantId} AND user_sub = ${sub} AND shared_device_id IS NULL`),
    withTenant(tenantId, tx => tx`
      SELECT enabled, quiet_from::text AS quiet_from, quiet_to::text AS quiet_to FROM user_notify WHERE tenant_id = ${tenantId} AND user_sub = ${sub}`),
    isPracticeGroup(tenantId),
  ])
  const good = rows.filter(d => !d.last_error).length
  const why = practice ? 'practice' : s && !s.enabled ? 'off' : !rows.length ? 'none' : !good ? 'failing' : null
  return { devices: why ? 0 : good, why, quiet_from: s?.quiet_from?.slice(0, 5) ?? null, quiet_to: s?.quiet_to?.slice(0, 5) ?? null }
}

export const NOBODY = { reminders: [], reaches: { devices: 0, why: 'nobody', quiet_from: null, quiet_to: null } }

/** What waits for the person, soonest first (so what has gone off leads). */
export async function listReminders(tenantId, sub, { venueId = null, now = new Date() } = {}) {
  const [{ rows, timezone }, reaches] = await Promise.all([
    withTenant(tenantId, async tx => ({
      rows: await tx`
        SELECT * FROM reminders
         WHERE tenant_id = ${tenantId} AND user_sub = ${sub} AND done_at IS NULL AND removed_at IS NULL
         ORDER BY at, id`,
      timezone: await zoneOf(tx, tenantId, venueId),
    })),
    reachesOf(tenantId, sub),
  ])
  return { reminders: rows.map(r => reminderView(r, now)), now: now.toISOString(), timezone, reaches }
}

export async function addReminder(tenantId, sub, b, now = new Date()) {
  const wrong = wordsProblem(b.words)
  if (wrong) throw httpError(422, wrong)
  return withTenant(tenantId, async tx => {
    const zone = await zoneOf(tx, tenantId, b.venue_id)
    const first = refuse(firstMoment({ date: b.date ?? null, time: b.time, repeat: b.repeat ?? null, zone }, now))
    const [{ n }] = await tx`
      SELECT count(*)::int AS n FROM reminders WHERE tenant_id = ${tenantId} AND user_sub = ${sub} AND done_at IS NULL AND removed_at IS NULL`
    if (n >= WAITING_MAX) throw httpError(422, 'You have ' + WAITING_MAX + ' reminders waiting, which is the most. Delete some first')
    const [row] = await tx`
      INSERT INTO reminders (tenant_id, user_sub, words, at, timezone, repeat)
      VALUES (${tenantId}, ${sub}, ${cleanWords(b.words)}, ${first.at}, ${zone}, ${first.repeat ? tx.json(first.repeat) : null})
      RETURNING *`
    return reminderView(row, now)
  })
}

// What a change may move, and what one step back puts back.
const STATE = ['words', 'at', 'repeat', 'next_at', 'sent_at', 'reached', 'done_at', 'removed_at']
const MOMENTS = new Set(['at', 'next_at', 'sent_at', 'done_at', 'removed_at'])
const keep = r => Object.fromEntries(STATE.map(k => [k, MOMENTS.has(k) && r[k] ? new Date(r[k]).toISOString() : r[k] ?? null]))

/**
 * One change to the person's own reminder, read and written in one transaction (the job waits its turn).
 * `over`: one ticked off is found too ('done'), or a deleted one as well ('all'). fn giving null changes nothing.
 */
function change(tenantId, sub, id, now, fn, { over = null } = {}) {
  return withTenant(tenantId, async tx => {
    const [row] = await tx`
      SELECT * FROM reminders WHERE id = ${id} AND tenant_id = ${tenantId} AND user_sub = ${sub}
         AND (${over === 'all'} OR (removed_at IS NULL AND (${over === 'done'} OR done_at IS NULL))) FOR UPDATE`
    if (!row) throw httpError(404, 'That reminder is no longer there')
    const out = fn(row)
    if (!out) return { ...reminderView(row, now), moved_on: true }
    const r = { ...row, ...refuse(out).set }
    const [saved] = await tx`
      UPDATE reminders SET words = ${r.words}, at = ${r.at}, repeat = ${r.repeat ? tx.json(r.repeat) : null}, next_at = ${r.next_at},
             sent_at = ${r.sent_at}, reached = ${r.reached}, done_at = ${r.done_at}, removed_at = ${r.removed_at},
             before = ${out.before === undefined ? tx.json(keep(row)) : out.before}, version = version + 1, updated_at = now()
       WHERE id = ${id} AND tenant_id = ${tenantId}
      RETURNING *`
    return reminderView(saved, now)
  })
}

export const patchReminder = (tenantId, sub, id, patch, now = new Date()) => change(tenantId, sub, id, now, r => changeReminder(r, patch, now))

// Done and Later answer the moment that was on the screen (`at`). When it has
// moved on since (ticked on another device, tapped twice, gone off again),
// nothing changes and the row comes back as it is, with moved_on.
const sameMoment = (r, at) => !r.done_at && (!at || new Date(r.at).getTime() === new Date(at).getTime())

export const laterFor = (tenantId, sub, id, { at, ...how }, now = new Date()) =>
  change(tenantId, sub, id, now, r => (sameMoment(r, at) ? laterReminder(r, how, now) : null), { over: 'done' })

export const doneFor = (tenantId, sub, id, { at }, now = new Date()) =>
  change(tenantId, sub, id, now, r => (sameMoment(r, at) ? doneReminder(r, now) : null), { over: 'done' })

export const removeReminder = (tenantId, sub, id, now = new Date()) => change(tenantId, sub, id, now, () => ({ set: { removed_at: now } }))

/** One step back: the row as it was before the person's last change, while nothing has happened to it since. */
export const stepBack = (tenantId, sub, id, version, now = new Date()) => change(tenantId, sub, id, now, r => {
  if (!r.before || r.version !== version) throw httpError(409, 'It has changed since, or gone off, so it can\'t be put back. Change it instead')
  return { set: r.before, before: null }
}, { over: 'all' })

/* ------------------------------------------------------------- the job */

const BATCH = 200

/**
 * Every reminder whose moment has come goes off: claimed first (so a second
 * process, or a run that overlaps, never sends one twice), then sent to the
 * person's own devices. Their quiet hours, venues and areas are about tasks: a
 * person's own time is their own choice. Notices switched off, no device, or
 * more than LATE_HOURS ago: nothing is sent and it shows in Macaroonie.
 * A closed group's wait, and so do those of a login that is stopped.
 */
export async function sweepReminders(log, { now = new Date() } = {}) {
  const out = { off: 0, sent: 0 }
  for (;;) {
    const gone = await systemSql.begin(async tx => {
      const rows = await tx`
        SELECT r.* FROM reminders r
          JOIN tenants t ON t.id = r.tenant_id AND t.is_active
         WHERE r.done_at IS NULL AND r.removed_at IS NULL
           AND ((r.sent_at IS NULL AND r.at <= ${now}) OR r.next_at <= ${now})
           AND (EXISTS (SELECT 1 FROM users u WHERE u.tenant_id = r.tenant_id AND u.auth0_user_id = r.user_sub AND u.is_active)
                OR (EXISTS (SELECT 1 FROM platform_admins p WHERE p.auth0_user_id = r.user_sub AND p.is_active)
                    AND NOT EXISTS (SELECT 1 FROM users u WHERE u.tenant_id = r.tenant_id AND u.auth0_user_id = r.user_sub)))
         ORDER BY r.at, r.id LIMIT ${BATCH}
           FOR UPDATE OF r SKIP LOCKED`
      const list = []
      for (const r of rows) {
        const o = goOff(r, now)
        if (!o) continue
        const [saved] = await tx`
          UPDATE reminders SET at = ${o.set.at}, next_at = ${o.set.next_at}, sent_at = ${o.set.sent_at}, reached = 0, before = NULL, version = version + 1
           WHERE id = ${r.id} AND tenant_id = ${r.tenant_id} RETURNING *`
        list.push({ ...saved, late: o.late })
      }
      return { found: rows.length, list }
    })
    out.off += gone.list.length
    // Side by side, a few at a time: one push service that hangs must not hold the rest up.
    for (let i = 0; i < gone.list.length; i += 10) {
      await Promise.all(gone.list.slice(i, i + 10).map(async r => {
        try { out.sent += await sendOne(r) } catch (err) { log?.warn({ err: err?.message, reminder: r.id }, 'Reminder not sent') }
      }))
    }
    if (gone.found < BATCH || !gone.list.length) return out
  }
}

async function sendOne(r) {
  if (r.late) return 0
  const devices = await systemSql`
    SELECT d.id, d.kind, d.token FROM push_devices d
      LEFT JOIN user_notify n ON n.tenant_id = d.tenant_id AND n.user_sub = d.user_sub
     WHERE d.tenant_id = ${r.tenant_id} AND d.user_sub = ${r.user_sub} AND d.shared_device_id IS NULL AND COALESCE(n.enabled, true)
     ORDER BY d.created_at, d.id`
  if (!devices.length) return 0
  const reached = await sendToDevices(r.tenant_id, devices, { title: 'Reminder', body: r.words, url: '/', tag: 'reminder-' + r.id, ttl: NOTICE_SECONDS })
  if (reached) await systemSql`UPDATE reminders SET reached = ${reached} WHERE id = ${r.id} AND tenant_id = ${r.tenant_id} AND version = ${r.version}`
  return reached
}

/** What is over goes: see DONE_KEEP_DAYS and LEFT_KEEP_DAYS. */
export async function cleanUpReminders(now = new Date()) {
  const rows = await systemSql`
    DELETE FROM reminders r
     WHERE r.done_at < ${now}::timestamptz - make_interval(days => ${DONE_KEEP_DAYS})
        OR r.removed_at < ${now}::timestamptz - interval '1 day'
        OR (r.repeat IS NULL AND r.at < ${now}::timestamptz - make_interval(days => ${LEFT_KEEP_DAYS}))
        OR EXISTS (SELECT 1 FROM users u WHERE u.tenant_id = r.tenant_id AND u.auth0_user_id = r.user_sub
                      AND NOT u.is_active AND u.updated_at < ${now}::timestamptz - make_interval(days => ${LEFT_KEEP_DAYS}))
    RETURNING r.id`
  return { removed: rows.length }
}
