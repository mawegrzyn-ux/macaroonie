// src/services/occupancySvc.js
// Shared table occupancy + auto-allocate used by admin bookings, the public
// widget, guest /manage modify, and the Stripe webhook confirm path.
//
// Physical availability is owned by the PG functions table_is_free() and
// combination_is_free() (migration 070). Do not re-implement the 4-way
// booking/hold × direct/combo NOT EXISTS predicates in route files.
//
// The moves engine (MV1, outstanding 162): moving other bookings frees one
// whole combination for a NEW party at the same time (the widget's slots,
// /book and hold, the staff slot list's moves marker and the phone's
// move_others hold). Only an active combination at the venue is planned, and
// never one where a member table has, in the window, a party that is in, a
// locked booking, another venue's booking or a live hold (cannotMoveOn(), its
// hold half mirroring table_is_free()'s hold predicate for the dry run). Each
// booking in the way goes to the smallest free table, else a free combination
// that doesn't touch the freed one; if one can't go, nothing is planned. What
// is carried out is exactly the plan. Like every other writer it takes the
// table locks before touching a row: the freed combination's tables, then
// the landing places' without waiting on one held elsewhere (tried again
// for a second, then refused), so it never waits on a table lock while
// holding a booking's row, nor on a landing table while holding the freed
// ones, and can't deadlock with a hold, a confirm, a staff move or another
// move. Each move is then an UPDATE whose WHERE is the row's own re-check
// (still where it was planned, the same party size, movable, in the way),
// and the freed combination and every landing place are checked free again
// with combinationIsFree() / tableIsFree() (no copy of their rules here).
// Any failure throws 409 moves_changed and the caller's transaction rolls
// back, moves and hold (the widget's routes say it in their own words). A
// moved booking's landing place is free over its times plus the venue's
// buffer_after_mins, and a named combination must fit the new party (wave
// 1). Wave 2 (outstanding 176): staff moving one booking onto a table
// (PATCH /bookings/:id/relocate) makes room through the same engine:
// planMoves() frees a table or a combination, leaves the booking being
// changed out of every busy check (excludeBookingId), and may send a booking
// that has nowhere else to go to the venue's Unallocated row (unallocated);
// carryOutMoves() carries the plan out, optionally only when it moves exactly
// the bookings a dry run listed. Every query runs on the caller's withTenant
// tx, filtered by the venue the caller checked as the tenant's.

import { httpError } from '../middleware/error.js'

function iso(v) {
  if (v instanceof Date) return v.toISOString()
  return new Date(v).toISOString()
}

export async function tableIsFree(tx, tableId, startsAt, endsAt, opts = {}) {
  const [row] = await tx`
    SELECT table_is_free(
      ${tableId}::uuid,
      ${iso(startsAt)}::timestamptz,
      ${iso(endsAt)}::timestamptz,
      ${opts.excludeBookingId ?? null}::uuid,
      ${opts.excludeHoldId ?? null}::uuid,
      ${opts.lock ?? false}::boolean
    ) AS free
  `
  return !!row?.free
}

export async function combinationIsFree(tx, combinationId, startsAt, endsAt, opts = {}) {
  const [row] = await tx`
    SELECT combination_is_free(
      ${combinationId}::uuid,
      ${iso(startsAt)}::timestamptz,
      ${iso(endsAt)}::timestamptz,
      ${opts.excludeBookingId ?? null}::uuid,
      ${opts.excludeHoldId ?? null}::uuid,
      ${opts.lock ?? false}::boolean
    ) AS free
  `
  return !!row?.free
}

/** Throw 409 unless the allocation is physically free. */
export async function assertAllocationFree(tx, {
  tableId = null,
  combinationId = null,
  startsAt,
  endsAt,
  excludeBookingId = null,
  excludeHoldId = null,
  lock = true,
} = {}) {
  const opts = { excludeBookingId, excludeHoldId, lock }
  if (combinationId) {
    const ok = await combinationIsFree(tx, combinationId, startsAt, endsAt, opts)
    if (!ok) throw httpError(409, 'Slot conflict — that table combination is occupied')
    return
  }
  if (tableId) {
    const ok = await tableIsFree(tx, tableId, startsAt, endsAt, opts)
    if (!ok) throw httpError(409, 'Slot conflict — that table is occupied')
  }
}

/**
 * A table or combination a caller named (a hold's table_id or
 * combination_id) is a place this party can be held at, before it is taken
 * (wave 1, outstanding 171 and 176): a table is an active, allocatable table
 * of the venue and the tenant; a combination is the venue's and the
 * tenant's, switched on, and fits the party (min_covers to max_covers).
 * `tableFits` also holds a table to the party's size (the guest path; staff
 * may seat a party on any table). Throws 422: `words` (the guest path's one
 * refusal) when given, else staff words naming the fault. Returns the
 * place's first table: the table, or the combination's first member in
 * floor order. The one check: the staff and widget holds call it, and a
 * new route that takes a place's id from a client does too.
 */
export async function assertPlaceAtVenue(tx, {
  tenantId,
  venueId,
  tableId = null,
  combinationId = null,
  covers,
  tableFits = false,
  words = null,
} = {}) {
  const refuse = staffWords => httpError(422, words ?? staffWords)
  if (combinationId) {
    const [c] = await tx`
      SELECT c.is_active, c.min_covers, c.max_covers,
             (SELECT m.table_id FROM table_combination_members m
                JOIN tables t ON t.id = m.table_id
               WHERE m.combination_id = c.id
               ORDER BY t.sort_order, t.label LIMIT 1) AS first_table_id
        FROM table_combinations c
       WHERE c.id = ${combinationId} AND c.venue_id = ${venueId} AND c.tenant_id = ${tenantId}
    `
    if (!c || !c.first_table_id) throw refuse('That table combination is not at this venue')
    if (!c.is_active) throw refuse('That table combination is switched off')
    if (covers < c.min_covers || covers > c.max_covers) {
      throw refuse('That table combination seats ' + c.min_covers + ' to ' + c.max_covers + ', not a party of ' + covers)
    }
    return c.first_table_id
  }
  if (tableId) {
    const [t] = await tx`
      SELECT id, min_covers, max_covers FROM tables
       WHERE id = ${tableId} AND venue_id = ${venueId} AND tenant_id = ${tenantId}
         AND is_active = true AND is_unallocated = false
    `
    if (!t) throw refuse('That table is not at this venue')
    if (tableFits && (covers < t.min_covers || covers > t.max_covers)) {
      throw refuse('That table seats ' + t.min_covers + ' to ' + t.max_covers + ', not a party of ' + covers)
    }
    return t.id
  }
  return null
}

/**
 * Best-fit table or combination for a party.
 * `ignoreMinCovers` lets a party smaller than a table's minimum have it
 * (staff booking past the usual limits); the maximum always applies.
 * Returns { tableId, combinationId, label, displaced, displacedIds } or null.
 */
export async function allocateBestFit(tx, {
  venueId,
  covers,
  startsAt,
  windowEnd,
  excludeBookingId = null,
  allowDisplace = false,
  ignoreMinCovers = false,
} = {}) {
  const startIso = iso(startsAt)
  const endIso   = iso(windowEnd)

  const [autoTable] = await tx`
    SELECT t.id, t.label
      FROM tables t
     WHERE t.venue_id       = ${venueId}
       AND t.is_active      = true
       AND t.is_unallocated = false
       AND (${ignoreMinCovers} OR t.min_covers <= ${covers})
       AND t.max_covers    >= ${covers}
       AND table_is_free(
             t.id,
             ${startIso}::timestamptz,
             ${endIso}::timestamptz,
             ${excludeBookingId}::uuid,
             NULL::uuid,
             false
           )
     ORDER BY t.sort_order, t.max_covers
     LIMIT 1
  `
  if (autoTable) {
    return {
      tableId: autoTable.id,
      combinationId: null,
      label: autoTable.label,
      displaced: [],
      displacedIds: [],
    }
  }

  const [autoCombo] = await tx`
    SELECT c.id, c.name,
           (SELECT m.table_id FROM table_combination_members m
              JOIN tables t ON t.id = m.table_id
             WHERE m.combination_id = c.id
             ORDER BY t.sort_order, t.label LIMIT 1) AS first_table_id
      FROM table_combinations c
     WHERE c.venue_id   = ${venueId}
       AND c.is_active  = true
       AND (${ignoreMinCovers} OR c.min_covers <= ${covers})
       AND c.max_covers >= ${covers}
       AND combination_is_free(
             c.id,
             ${startIso}::timestamptz,
             ${endIso}::timestamptz,
             ${excludeBookingId}::uuid,
             NULL::uuid,
             false
           )
     ORDER BY c.max_covers
     LIMIT 1
  `
  if (autoCombo) {
    return {
      tableId: autoCombo.first_table_id,
      combinationId: autoCombo.id,
      label: autoCombo.name,
      displaced: [],
      displacedIds: [],
    }
  }

  if (allowDisplace) {
    const disp = await tryWidgetDisplace(tx, venueId, covers, startsAt, windowEnd)
    if (disp) {
      const [comboRow] = await tx`SELECT name FROM table_combinations WHERE id = ${disp.combinationId}`
      return {
        tableId: disp.tableId,
        combinationId: disp.combinationId,
        label: comboRow?.name ?? 'Combined table',
        displaced: disp.displaced,
        displacedIds: disp.displacedIds,
      }
    }
  }

  return null
}

/**
 * The venue's Unallocated row (where bookings without a table wait to be
 * seated on the timeline), created if the venue doesn't have one yet.
 */
export async function ensureUnallocatedTable(tx, venueId, tenantId) {
  const [row] = await tx`
    SELECT id FROM tables
     WHERE venue_id = ${venueId} AND tenant_id = ${tenantId} AND is_unallocated = true
     LIMIT 1
  `
  if (row) return row.id
  const [created] = await tx`
    INSERT INTO tables (venue_id, tenant_id, label, min_covers, max_covers, is_active, is_unallocated, sort_order)
    VALUES (${venueId}, ${tenantId}, 'Unallocated', 1, 9999, true, true, -999)
    RETURNING id
  `
  return created.id
}

export async function tryWidgetDisplace(tx, venueId, covers, startsAt, windowEnd) {
  const startIso = iso(startsAt)
  const endIso   = iso(windowEnd)

  const combos = await displaceableCombos(tx, venueId, covers, startIso, endIso)

  for (const combo of combos) {
    const result = await tryDisplaceCombo(tx, venueId, combo.id, startsAt, windowEnd, { covers })
    if (result) return result
  }
  return null
}

/** Dry-run: can we free a fitting combo by moving its occupants? Does not write. */
export async function canWidgetDisplace(tx, venueId, covers, startsAt, windowEnd) {
  const startIso = iso(startsAt)
  const endIso   = iso(windowEnd)
  const combos = await displaceableCombos(tx, venueId, covers, startIso, endIso)
  for (const combo of combos) {
    const plan = await planDisplaceCombo(tx, venueId, combo.id, startsAt, windowEnd, { covers })
    if (plan) return { combinationId: combo.id, tableId: plan.tableId }
  }
  return null
}

/**
 * The one statement of "this table can't be cleared", in two halves: a
 * booking `b` that blocks the member table `m.table_id` (the calling query
 * aliases the table as `m`) overlapping [startIso, endIso): a party that is
 * in (arrived, seated), a locked booking or a booking of another venue, on
 * the table or on a combination containing it; and a live hold `h` there (as
 * table_is_free() counts holds). `excludeBookingId` (the booking a caller is
 * changing, wave 2) never blocks. Fragments on the caller's tx, never awaited
 * on their own.
 */
function blockingBooking(tx, venueId, startIso, endIso, excludeBookingId = null) {
  return tx`(
    booking_is_occupying(b.status)
    AND (b.status IN ('arrived', 'seated') OR b.table_locked OR b.venue_id <> ${venueId})
    AND (${excludeBookingId}::uuid IS NULL OR b.id <> ${excludeBookingId}::uuid)
    AND b.starts_at < ${endIso}::timestamptz
    AND b.ends_at   > ${startIso}::timestamptz
    AND (
          b.table_id = m.table_id
          OR (b.combination_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM table_combination_members mx
                 WHERE mx.combination_id = b.combination_id
                   AND mx.table_id = m.table_id
              ))
        )
  )`
}
function liveHoldOn(tx, startIso, endIso) {
  return tx`(
    h.expires_at > now()
    AND h.starts_at < ${endIso}::timestamptz
    AND h.ends_at   > ${startIso}::timestamptz
    AND (
          h.table_id = m.table_id
          OR (h.combination_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM table_combination_members mx
                 WHERE mx.combination_id = h.combination_id
                   AND mx.table_id = m.table_id
              ))
        )
  )`
}

/** True (SQL) when the member table `m.table_id` can't be cleared. */
function cannotMoveOn(tx, venueId, startIso, endIso, excludeBookingId = null) {
  return tx`(
    EXISTS (SELECT 1 FROM bookings b WHERE ${blockingBooking(tx, venueId, startIso, endIso, excludeBookingId)})
    OR EXISTS (SELECT 1 FROM booking_holds h WHERE ${liveHoldOn(tx, startIso, endIso)})
  )`
}

/**
 * What stops these tables being cleared, for words a person can act on:
 * { kind: 'in' | 'locked' | 'elsewhere' | 'hold', guest_name, status }, the
 * first found, or null. The same two halves as cannotMoveOn().
 */
async function blockerOn(tx, venueId, tableIds, startIso, endIso, excludeBookingId) {
  const [row] = await tx`
    SELECT * FROM (
      SELECT CASE WHEN b.venue_id <> ${venueId} THEN 'elsewhere'
                  WHEN b.status IN ('arrived', 'seated') THEN 'in'
                  ELSE 'locked' END AS kind,
             b.guest_name, b.status::text AS status, 1 AS rank
        FROM unnest(${tableIds}::uuid[]) AS m(table_id)
        JOIN bookings b ON ${blockingBooking(tx, venueId, startIso, endIso, excludeBookingId)}
      UNION ALL
      SELECT 'hold', NULL, NULL, 2
        FROM unnest(${tableIds}::uuid[]) AS m(table_id)
        JOIN booking_holds h ON ${liveHoldOn(tx, startIso, endIso)}
    ) x
    ORDER BY rank
    LIMIT 1
  `
  return row ? { kind: row.kind, guest_name: row.guest_name, status: row.status } : null
}

/** A new error each time: the request's withTenant rolls back on it. */
const movesChanged = () => httpError(409, 'The other bookings can no longer be moved: pick the time again', { code: 'moves_changed' })

async function displaceableCombos(tx, venueId, covers, startIso, endIso) {
  return tx`
    SELECT c.id
      FROM table_combinations c
     WHERE c.venue_id   = ${venueId}
       AND c.is_active  = true
       AND c.min_covers <= ${covers}
       AND c.max_covers >= ${covers}
       AND EXISTS (
         SELECT 1 FROM table_combination_members m
          JOIN bookings b ON (
                b.table_id = m.table_id
                OR (b.combination_id IS NOT NULL AND EXISTS (
                      SELECT 1 FROM table_combination_members mx
                       WHERE mx.combination_id = b.combination_id
                         AND mx.table_id = m.table_id
                    ))
              )
         WHERE m.combination_id = c.id
           AND booking_is_occupying(b.status)
           AND b.starts_at < ${endIso}::timestamptz
           AND b.ends_at   > ${startIso}::timestamptz
       )
       AND NOT EXISTS (
         SELECT 1 FROM table_combination_members m
          WHERE m.combination_id = c.id
            AND ${cannotMoveOn(tx, venueId, startIso, endIso)}
       )
     ORDER BY c.max_covers, c.id
     LIMIT 5
  `
}

/** The venue's gap after a booking (booking_rules.buffer_after_mins), in ms. */
async function bufferAfterMs(tx, venueId) {
  const [r] = await tx`SELECT buffer_after_mins FROM booking_rules WHERE venue_id = ${venueId}`
  return (r?.buffer_after_mins ?? 0) * 60_000
}

/**
 * Plan how to free a place at `venueId` for a party of `covers` over
 * [startsAt, windowEnd) by moving the bookings in the way. The place is
 * `{ combinationId }` (active, at the venue, min_covers to max_covers fits
 * the party) or `{ tableId }` (active, a real table at the venue, max_covers
 * at least the party: staff may seat a small party at a big table). Answers:
 *   null when the place isn't one, or (without `unallocated`) when someone in
 *     the way has nowhere else to go; nothing is written;
 *   { blocked: { kind, guest_name, status } } when cannotMoveOn() holds for
 *     one of its tables (a party that is in, a locked booking, another
 *     venue's booking, a live hold);
 *   { tableId, combinationId, displacements, bufferMs } otherwise, with no
 *     displacements when nobody is in the way.
 * A moved booking lands on the smallest free table that fits it, else the
 * smallest free combination that fits it and doesn't touch the place, free
 * over its own times plus the venue's buffer_after_mins (wave 1); with
 * `unallocated` (staff relocate only) one with neither goes to the venue's
 * Unallocated row. `excludeBookingId` is a booking the caller is changing
 * (wave 2): it never blocks and is never moved. Such a caller writes that
 * booking's new place and times first, under the place's table locks, so its
 * old place is free to land on and its new one is the place being freed.
 * Each displacement keeps where the booking was, its party size and name, so
 * only what was planned is carried out and a dry run can list it.
 */
export async function planMoves(tx, venueId, place, startsAt, windowEnd, { covers, excludeBookingId = null, unallocated = false } = {}) {
  if (!Number.isInteger(covers)) throw new Error('planMoves() needs the new party\'s covers')
  const startIso = iso(startsAt)
  const endIso   = iso(windowEnd)
  const combinationId = place?.combinationId ?? null
  const tableId       = combinationId ? null : place?.tableId ?? null

  const members = combinationId
    ? await tx`
        SELECT m.table_id FROM table_combination_members m
          JOIN table_combinations c ON c.id = m.combination_id
                                   AND c.venue_id = ${venueId}
                                   AND c.is_active
                                   AND c.min_covers <= ${covers}
                                   AND c.max_covers >= ${covers}
          JOIN tables t ON t.id = m.table_id
         WHERE m.combination_id = ${combinationId}
         ORDER BY t.sort_order, t.label
      `
    : tableId
      ? await tx`
          SELECT t.id AS table_id FROM tables t
           WHERE t.id = ${tableId}
             AND t.venue_id = ${venueId}
             AND t.is_active
             AND t.is_unallocated = false
             AND t.max_covers >= ${covers}
        `
      : []
  if (!members.length) return null
  const memberIds = members.map(m => m.table_id)

  const blocked = await blockerOn(tx, venueId, memberIds, startIso, endIso, excludeBookingId)
  if (blocked) return { blocked }

  // The bookings in the way. Who can't move was refused above (a race is
  // caught by the guarded UPDATE or the re-check in carryOutMoves()).
  const conflicts = await tx`
    SELECT DISTINCT b.id, b.tenant_id, b.guest_name, b.covers, b.starts_at, b.ends_at, b.table_id, b.combination_id
      FROM bookings b
     WHERE booking_is_occupying(b.status)
       AND b.venue_id = ${venueId}
       AND (${excludeBookingId}::uuid IS NULL OR b.id <> ${excludeBookingId}::uuid)
       AND b.starts_at < ${endIso}::timestamptz
       AND b.ends_at   > ${startIso}::timestamptz
       AND (
             b.table_id = ANY(${memberIds}::uuid[])
             OR (b.combination_id IS NOT NULL AND EXISTS (
                   SELECT 1 FROM table_combination_members m
                    WHERE m.combination_id = b.combination_id
                      AND m.table_id = ANY(${memberIds}::uuid[])
                 ))
           )
     ORDER BY b.starts_at, b.id
  `

  const claimedTableIds = new Set(memberIds)
  const displacements   = []
  const bufferMs        = await bufferAfterMs(tx, venueId)

  for (const conflict of conflicts) {
    const claimedArr = [...claimedTableIds]
    const cStart = iso(conflict.starts_at)
    // Its own end plus the buffer after, as a new booking is checked.
    const cEnd   = iso(new Date(new Date(conflict.ends_at).getTime() + bufferMs))

    const [freeTable] = await tx`
      SELECT t.id FROM tables t
       WHERE t.venue_id       = ${venueId}
         AND t.is_active      = true
         AND t.is_unallocated = false
         AND t.min_covers    <= ${conflict.covers}
         AND t.max_covers    >= ${conflict.covers}
         AND t.id != ALL(${claimedArr}::uuid[])
         AND table_is_free(
               t.id,
               ${cStart}::timestamptz,
               ${cEnd}::timestamptz,
               ${conflict.id}::uuid,
               NULL::uuid,
               false
             )
       ORDER BY t.max_covers ASC
       LIMIT 1
    `
    // Where it is, its size and name, so only this plan is carried out.
    const from = {
      bookingId:   conflict.id,
      guestName:   conflict.guest_name,
      fromTableId: conflict.table_id,
      fromComboId: conflict.combination_id,
      covers:      conflict.covers,
    }

    if (freeTable) {
      claimedTableIds.add(freeTable.id)
      displacements.push({ ...from, newTableId: freeTable.id, newComboId: null })
      continue
    }

    const [freeCombo] = await tx`
      SELECT c.id,
             (SELECT m2.table_id FROM table_combination_members m2
                JOIN tables t2 ON t2.id = m2.table_id
               WHERE m2.combination_id = c.id
               ORDER BY t2.sort_order, t2.label LIMIT 1) AS first_table_id
        FROM table_combinations c
       WHERE c.venue_id   = ${venueId}
         AND c.is_active  = true
         AND c.min_covers <= ${conflict.covers}
         AND c.max_covers >= ${conflict.covers}
         AND NOT EXISTS (
           SELECT 1 FROM table_combination_members mcx
            WHERE mcx.combination_id = c.id
              AND mcx.table_id = ANY(${memberIds}::uuid[])
         )
         AND NOT EXISTS (
           SELECT 1 FROM table_combination_members mc2
            WHERE mc2.combination_id = c.id
              AND (
                mc2.table_id = ANY(${claimedArr}::uuid[])
                OR NOT table_is_free(
                     mc2.table_id,
                     ${cStart}::timestamptz,
                     ${cEnd}::timestamptz,
                     ${conflict.id}::uuid,
                     NULL::uuid,
                     false
                   )
              )
         )
       ORDER BY c.max_covers, c.id
       LIMIT 1
    `
    if (freeCombo) {
      const comboMembers = await tx`
        SELECT table_id FROM table_combination_members WHERE combination_id = ${freeCombo.id}
      `
      for (const m of comboMembers) claimedTableIds.add(m.table_id)
      displacements.push({ ...from, newTableId: freeCombo.first_table_id, newComboId: freeCombo.id })
      continue
    }

    if (!unallocated) return null
    // Nowhere free: the Unallocated row, where staff seat it by hand.
    const parked = await ensureUnallocatedTable(tx, venueId, conflict.tenant_id)
    displacements.push({ ...from, newTableId: parked, newComboId: null, unallocated: true })
  }

  return {
    tableId: members[0].table_id,
    combinationId,
    displacements,
    bufferMs,
  }
}

/**
 * The widget's and the phone's plan: free `combinationId` for a new party.
 * null when it isn't a place for them, when it can't be cleared, when nobody
 * is in the way, or when anyone in the way can't be placed elsewhere.
 */
export async function planDisplaceCombo(tx, venueId, combinationId, startsAt, windowEnd, { covers } = {}) {
  if (!Number.isInteger(covers)) throw new Error('planDisplaceCombo() needs the new party\'s covers')
  const plan = await planMoves(tx, venueId, { combinationId }, startsAt, windowEnd, { covers })
  return plan && !plan.blocked && plan.displacements.length ? plan : null
}

/** How long the moves wait for a landing table another writer has locked. */
const LANDING_WAIT_MS = 1000

/**
 * Take the landing places' table locks (table_is_free()'s key) without
 * waiting on one: a table another writer holds is tried again every 20 ms
 * for LANDING_WAIT_MS, then 409 moves_changed. Waiting here, while holding
 * the freed place's tables, could close a lock cycle with a writer on
 * joined tables that cross them (a hold on T2+T3 takes T3, then waits for
 * T2); trying again never does, and that writer goes on once this rolls
 * back. The Unallocated row is no landing table: it takes any number.
 */
async function lockLanding(tx, displacements) {
  const real = displacements.filter(d => !d.unallocated)
  const tableIds = real.filter(d => !d.newComboId).map(d => d.newTableId)
  const comboIds = real.filter(d => d.newComboId).map(d => d.newComboId)
  if (!tableIds.length && !comboIds.length) return
  const until = Date.now() + LANDING_WAIT_MS
  for (;;) {
    const [{ got }] = await tx`
      SELECT bool_and(pg_try_advisory_xact_lock(hashtextextended(t.id::text, 0))) AS got
        FROM (SELECT unnest(${tableIds}::uuid[]) AS id
              UNION
              SELECT m.table_id FROM table_combination_members m
               WHERE m.combination_id = ANY(${comboIds}::uuid[])) t
    `
    if (got !== false) return
    if (Date.now() >= until) throw movesChanged()
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

/** The freed place's tables locked (waiting), or checked free with opts. */
const placeIsFree = (tx, plan, startsAt, windowEnd, opts) => plan.combinationId
  ? combinationIsFree(tx, plan.combinationId, startsAt, windowEnd, opts)
  : tableIsFree(tx, plan.tableId, startsAt, windowEnd, opts)

/**
 * Carry out exactly a planMoves() plan (not a blocked one). As every other
 * writer does, the table locks come before any row: the freed place's tables
 * (waiting; a caller that took them already holds them) and the landing
 * places' (lockLanding()). `expected` (wave 2), when given, is the booking
 * ids a dry run listed: a plan that moves any other set is refused. Once a
 * lock is taken, a booking no longer as planned or a place no longer free
 * throws 409 moves_changed, so the caller's transaction rolls back the moves
 * with whatever else it wrote. `excludeBookingId` is the booking the caller
 * is changing, left out of the freed place's re-check.
 */
export async function carryOutMoves(tx, venueId, plan, startsAt, windowEnd, { excludeBookingId = null, expected = null } = {}) {
  if (!plan || plan.blocked) throw new Error('carryOutMoves() needs a plan')
  if (expected) {
    const planned = plan.displacements.map(d => d.bookingId).sort()
    const listed  = [...new Set(expected)].sort()
    if (planned.length !== listed.length || planned.some((id, i) => id !== listed[i])) throw movesChanged()
  }
  const startIso = iso(startsAt)
  const endIso   = iso(windowEnd)

  await placeIsFree(tx, plan, startsAt, windowEnd, { lock: true })
  await lockLanding(tx, plan.displacements)

  // Each move applies only while the booking is still where it was planned,
  // the same size, movable and in the way. Under READ COMMITTED a row changed
  // and committed meanwhile is re-checked against this WHERE.
  const displaced = []
  for (const d of plan.displacements) {
    const [updated] = await tx`
      UPDATE bookings
         SET table_id       = ${d.newTableId},
             combination_id = ${d.newComboId ?? null},
             updated_at     = now()
       WHERE id = ${d.bookingId}
         AND venue_id = ${venueId}
         AND table_id IS NOT DISTINCT FROM ${d.fromTableId}::uuid
         AND combination_id IS NOT DISTINCT FROM ${d.fromComboId ?? null}::uuid
         AND covers = ${d.covers}
         AND booking_is_occupying(status)
         AND status NOT IN ('arrived', 'seated')
         AND table_locked = false
         AND starts_at < ${endIso}::timestamptz
         AND ends_at   > ${startIso}::timestamptz
      RETURNING *
    `
    if (!updated) throw movesChanged()
    displaced.push(updated)
  }

  // The freed place, then each landing place, free again (this catches a
  // writer that takes no lock); their locks are held from above, so a writer
  // that takes them waits for this commit. The Unallocated row is always free.
  if (!await placeIsFree(tx, plan, startsAt, windowEnd, { excludeBookingId })) throw movesChanged()
  for (const r of displaced) {
    const opts = { excludeBookingId: r.id }
    const until = new Date(new Date(r.ends_at).getTime() + plan.bufferMs)
    const free = r.combination_id
      ? await combinationIsFree(tx, r.combination_id, r.starts_at, until, opts)
      : await tableIsFree(tx, r.table_id, r.starts_at, until, opts)
    if (!free) throw movesChanged()
  }

  return {
    tableId:       plan.tableId,
    combinationId: plan.combinationId,
    displacedIds:  displaced.map(d => d.id),
    displaced,
  }
}

/**
 * Carry out exactly planDisplaceCombo()'s plan: null (nothing written, no
 * lock taken) when there is no plan; tryWidgetDisplace() never goes on to
 * another combination holding this one's locks.
 */
export async function tryDisplaceCombo(tx, venueId, combinationId, startsAt, windowEnd, { covers } = {}) {
  const plan = await planDisplaceCombo(tx, venueId, combinationId, startsAt, windowEnd, { covers })
  if (!plan) return null
  return carryOutMoves(tx, venueId, plan, startsAt, windowEnd)
}
