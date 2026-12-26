// src/services/practice.js
//
// Practice: a group for trying things out (tenants.is_practice, migration 414,
// marked by a platform admin) and a group's practice location
// (docs/PRACTICE_LOCATION.md, migration 423). What either does stays inside
// Macaroonie. Every way out asks isPractice() first:
//
//   emails               sendEmail() (emailSvc.js) drops them, so every sender
//                        names its tenant
//   report web posts     reports/send.js
//   online card payments credentialsOf() (stripeConnect.js): test keys only
//   card machines        startSale() (cardSvc.js): the test machine only
//   notices              sendToDevices() (notices.js)
//   printers             practice location only: migration 424 keeps its tickets as printed
//
// A new way out (a provider's API, a push) needs the same question. Devices
// can be switched on in the live restaurant's picture only in a practice group
// so far (isPracticeGroup(), deviceSeats.js).

import { sql, systemSql, withSystem } from '../config/db.js'
import { asSystem, atPractice, practiceNow } from '../config/venueLimit.js'

export async function isPracticeGroup(tenantId) {
  if (!tenantId) return false
  const [t] = await sql`SELECT is_practice FROM tenants WHERE id = ${tenantId}`
  return !!t?.is_practice
}

export async function isPracticeVenue(tenantId, venueId) {
  if (!tenantId || !venueId) return false
  const [p] = await asSystem('one group\'s practice location, by its id', () => systemSql`
    SELECT 1 FROM practice_venues WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`)
  return !!p
}

/** Whether this work is at the group's practice location. An id that is none (a page left open after it was removed) counts for nothing. */
export async function atPracticeLocation(tenantId) {
  const at = practiceNow()
  return !!at && at !== 'both' && isPracticeVenue(tenantId, at)
}

export const isPractice = async tenantId => await isPracticeGroup(tenantId) || atPracticeLocation(tenantId)

/** A lookup that finds what it is for by an id, code or token, at a practice location too. */
export const findAnywhere = (reason, fn) => atPractice('both', reason, () => asSystem(reason, () => withSystem(fn)))

/** The rest of a request a device or a signed link makes is in its venue's world. */
export async function serveVenue(req, tenantId, venueId) {
  req.practiceVenue = await isPracticeVenue(tenantId, venueId) ? venueId : null
}

/** Work for a venue found outside its request (a receipt's page), in that venue's world. */
export const inVenue = async (tenantId, venueId, fn) => atPractice(await isPracticeVenue(tenantId, venueId) ? venueId : null, 'the venue it was found at', fn)
