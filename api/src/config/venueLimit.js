// src/config/venueLimit.js
//
// Which venues the person being served may see and work at
// (docs/VENUE_ACCESS.md). Kept for the length of one request in async local
// storage, worked out from the database each time, never in a module variable.
//
//   currentLimit()          null: every venue; a list of venue ids: only those
//                           ([] none). Throws when someone is signed in and
//                           nobody worked their limit out: that is a fault,
//                           never "every venue".
//   serveRequest(req, fn)   run fn with that request's limit (app.js)
//   runAs(limit, fn)        work done as a person outside their own request (a
//                           schedule, a print page, a rule): their limit, not
//                           that of whoever set it off. runAs(null) = every venue
//   asSystem(reason, fn)    system mode (systemSql, withSystem) while serving
//                           someone limited: refused without this. Only for a
//                           lookup that filters by what it found, whose answer
//                           says nothing about another venue. The reason is for
//                           whoever reads the code.
//   practiceNow()           the practice location this work is at (its id), 'both',
//                           or null: practice locations aren't there
//                           (docs/PRACTICE_LOCATION.md). The office sends it.
//   atPractice(where, reason, fn)   work at a practice location, or in both
//                           worlds ('both'), outside a request that says so
//   wholeGroup(tx, fn)      the rest of a transaction's work on a group-wide
//                           record (a check every venue shares): never worked
//                           out from a limited view
//   leavingOut(ids, fn)     work that doesn't see these venues' rows: a report or
//                           a total without the training venues (services/training.js)
//   everyVenue(tx, fn)      the same for a number the group counts up: the
//                           practice location counts its own (migration 424)

import { AsyncLocalStorage } from 'node:async_hooks'

/** A route called open that reads in system mode: the sweep fails on it. */
export const SYSTEM_REFUSED = 'venue_limit_system'

const als = new AsyncLocalStorage()

const refuse = message => Object.assign(new Error(message), { statusCode: 403, code: SYSTEM_REFUSED })

export const VENUE_WORDS = 'You don\'t have access to that venue. An owner can add it on Logins.'
export const GROUP_WORDS = 'This is shared by every venue, so it needs a login that has every venue.'
export const LATER_WORDS = 'This isn\'t available yet to a login limited to certain venues. Ask someone who has every venue.'

export function currentLimit() {
  const s = als.getStore()
  if (!s) return null
  if ('limit' in s) return s.limit
  const req = s.req
  if (req?.venueLimit === undefined) {
    if (s.strict && req?.user && req.tenantId) throw new Error('Signed in with no venue limit worked out: ' + req.method + ' ' + req.url)
    return null
  }
  return req.venueLimit
}

export const enterRequest = (req, next) => als.run({ req }, next)
export const serveRequest = (req, fn) => als.run({ req, strict: true }, fn)
export const runAs = (limit, fn) => als.run({ limit: limit ?? null, practice: practiceNow() }, fn)
/** Outside any request: an in-process call signs in for itself (ai/context.js). */
export const outsideRequest = fn => als.exit(fn)

export function asSystem(reason, fn) {
  if (!reason) throw new Error('asSystem() needs a reason')
  return als.run({ ...(als.getStore() || {}), system: reason }, fn)
}

/** Throws when system mode would show someone limited every venue's rows. */
export function guardSystemMode() {
  const s = als.getStore()
  if (!s || s.system) return
  if (currentLimit() !== null) throw refuse(LATER_WORDS)
}

export const PRACTICE_HEADER = 'x-practice-venue'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function practiceNow() {
  const s = als.getStore()
  if (!s) return null
  if ('practice' in s) return s.practice
  // A device or a signed link is where its own venue is, whatever it sends (serveVenue(), services/practice.js).
  if (s.req?.practiceVenue !== undefined) return s.req.practiceVenue
  // An id that is no practice location of the group counts for nothing in the database (practice_here()).
  const asked = s.req?.headers?.[PRACTICE_HEADER]
  return typeof asked === 'string' && UUID.test(asked) ? asked.toLowerCase() : null
}
export function atPractice(where, reason, fn) {
  if (!reason) throw new Error('atPractice() needs a reason')
  return als.run({ ...(als.getStore() || {}), practice: where }, fn)
}

/** The venues this work leaves out: its own, or the request's (leaveTrainingOut()). */
export function leftOutNow() {
  const s = als.getStore()
  return s?.leftOut ?? s?.req?.venuesLeftOut ?? []
}
export const leavingOut = (ids, fn) => als.run({ ...(als.getStore() || {}), leftOut: ids }, fn)

const literal = limit => (limit === null ? '' : '{' + limit.join(',') + '}')

/** Set on a transaction as it starts. Nothing to do for someone with every venue who isn't at the practice location. */
export async function limitTransaction(tx, limit = currentLimit(), practice = practiceNow(), leftOut = leftOutNow()) {
  if (leftOut.length) await tx`SELECT set_config('app.venues_left_out', ${literal(leftOut)}, true)`
  if (practice !== null) await tx`SELECT set_config('app.practice_venue', ${practice}, true)`
  if (limit !== null) await tx`SELECT set_config('app.venue_ids', ${literal(limit)}, true)`
}

export async function wholeGroup(tx, fn) {
  // Out of the practice location too: worked out from there it would hold that one venue only, or name it.
  const [was] = await tx`SELECT COALESCE(current_setting('app.venue_ids', true), '') AS venues, COALESCE(current_setting('app.practice_venue', true), '') AS practice`
  if (!was.venues && !was.practice) return fn(tx)
  await tx`SELECT set_config('app.venue_ids', '', true), set_config('app.practice_venue', '', true)`
  // Not put back when fn throws: the transaction is over then.
  const out = await fn(tx)
  await tx`SELECT set_config('app.venue_ids', ${was.venues}, true), set_config('app.practice_venue', ${was.practice}, true)`
  return out
}

export async function everyVenue(tx, fn) {
  const [was] = await tx`SELECT COALESCE(current_setting('app.venue_ids', true), '') AS venues`
  if (!was.venues) return fn(tx)
  await tx`SELECT set_config('app.venue_ids', '', true)`
  const out = await fn(tx)
  await tx`SELECT set_config('app.venue_ids', ${was.venues}, true)`
  return out
}
