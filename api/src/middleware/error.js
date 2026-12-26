// src/middleware/error.js

import { ZodError } from 'zod'
import { currentLimit, VENUE_WORDS, GROUP_WORDS } from '../config/venueLimit.js'
import { VENUE_TABLES } from '../config/venueTables.js'

const PRACTICE_NONE = 'Guest records, loyalty and gift vouchers are the group\'s real ones, so the practice location doesn\'t use them. Switch to a real location first.'
const limited = () => { try { return currentLimit() !== null } catch { return false } }

export function errorHandler(err, req, reply) {
  const { status, body } = errorResponse(err)
  // Refusals and bad input are expected: one line at warn. Only what becomes
  // a 500 is logged as an error, with the stack.
  if (status >= 500) req.log.error({ err }, 'Unhandled error')
  else req.log.warn({ status, error: body.error, code: typeof err.code === 'string' ? err.code : undefined }, 'Request refused')
  return reply.code(status).send(body)
}

/** The status and JSON body an error becomes (also sent as a chat stream's
 *  error event, src/ai/sse.js). */
export function errorResponse(err) {
  // Zod validation errors
  if (err instanceof ZodError) {
    return { status: 400, body: { error: 'Validation error', issues: err.flatten().fieldErrors } }
  }

  // PostgreSQL unique violation (e.g. double-booking hold)
  if (err.code === '23505') return { status: 409, body: { error: 'Conflict — resource already exists' } }

  // PostgreSQL exclusion constraint (overlapping hold occupancy)
  if (err.code === '23P01') return { status: 409, body: { error: 'Slot conflict — table already occupied' } }

  // PostgreSQL lock not available (FOR UPDATE NOWAIT)
  if (err.code === '55P03') return { status: 409, body: { error: 'Slot conflict — please try again' } }

  // PostgreSQL deadlock detected (40P01) or serialization failure (40001):
  // two writers met on the same rows or locks at the same moment and
  // Postgres ended this one; its transaction rolled back, so trying again
  // is safe (wave 1, outstanding 176).
  if (err.code === '40P01' || err.code === '40001') {
    return { status: 409, body: { error: 'Someone else changed this at the same moment. Please try again.', code: 'try_again' } }
  }

  // PostgreSQL row security (42501) while serving someone limited to certain
  // venues: the save would have reached another venue (docs/VENUE_ACCESS.md).
  // For anyone else it is a fault of ours, and stays a 500.
  if (err.code === '42501' && /row-level security/.test(err.message || '') && limited()) {
    const table = /for table "(\w+)"/.exec(err.message)?.[1]
    const everyones = ['shared', 'every'].includes(VENUE_TABLES[table])
    return { status: 403, body: { error: everyones ? GROUP_WORDS : VENUE_WORDS, code: 'venue_limit' } }
  }

  // The practice location has no guests, members or vouchers (migration 424).
  if (err.code === '42501' && /"practice_none"/.test(err.message || '')) return { status: 422, body: { error: PRACTICE_NONE, code: 'practice' } }

  // PostgreSQL foreign key violation
  if (err.code === '23503') return { status: 409, body: { error: 'Referenced resource not found' } }

  // PostgreSQL invalid text for a type: a malformed id (in the address or
  // the body) is a record that doesn't exist; anything else is bad input.
  if (err.code === '22P02') {
    return /uuid/i.test(err.message || '')
      ? { status: 404, body: { error: 'Not found' } }
      : { status: 400, body: { error: 'Invalid value' } }
  }

  // Known application errors thrown as { statusCode, message }
  // (`code` / `errors` pass through when set, e.g. web ordering's
  // 'slot_unavailable' and per-line basket errors; `problems` are a
  // report's reasons as sentences, src/reports/compile.js ReportError.)
  if (err.statusCode) {
    const body = { error: err.message }
    if (typeof err.code === 'string') body.code = err.code
    if (Array.isArray(err.errors)) body.errors = err.errors
    if (Array.isArray(err.problems)) body.problems = err.problems.filter(x => typeof x === 'string').slice(0, 20)
    if (err.extra) Object.assign(body, err.extra)
    return { status: err.statusCode, body }
  }

  return { status: 500, body: { error: 'Internal server error' } }
}

/** Throw a clean HTTP error from anywhere in the app. `extra` ({ code, ...ids })
 *  goes into the body beside `error`: `code` and plain ids only, never data. */
export function httpError(statusCode, message, extra) {
  const err = new Error(message)
  err.statusCode = statusCode
  if (extra) {
    const { code, ...rest } = extra
    if (code) err.code = code
    if (Object.keys(rest).length) err.extra = rest
  }
  return err
}
