// src/services/practice.js
//
// Practice groups (tenants.is_practice, migration 414): a group for trying
// things out, marked by a platform admin (Platform page). What it does stays
// inside Macaroonie. Every way out asks here first:
//
//   emails               sendEmail() (emailSvc.js) drops them, so every sender
//                        names its tenant
//   report web posts     reports/send.js
//   online card payments stripeFor() (stripeConnect.js): test keys only
//   card machines        startSale() (cardSvc.js): the test machine only
//
// A new way out (a provider's API, a push) needs the same question. Devices
// can be switched on in the live restaurant's picture only in such a group
// (deviceSeats.js).

import { sql } from '../config/db.js'

export async function isPractice(tenantId) {
  if (!tenantId) return false
  const [t] = await sql`SELECT is_practice FROM tenants WHERE id = ${tenantId}`
  return !!t?.is_practice
}
