// shared/emails/files.js: every area's kinds file of the guest email
// designer, imported by name (the email designer's spec 2.6). No area claims
// this file or index.js (areas.json), as shared/registry/files.js: claimed
// by one area, its import of another area's kinds file would cross areas.
//
// index.js gathers from this list instead of reading the folder: shared/ is
// plain ESM loaded by Node (the API) and by Vite (the admin), only Node can
// read a folder and only Vite has import.meta.glob, and a folder read needs
// a top-level await that can deadlock two modules waiting for each other. A
// new area's file (shared/emails/<area>.js, its area's through areas.json's
// templates) is added here once, in the order its group shows in the Email
// picker: Table bookings first. shared/test/emails-registry.test.mjs fails
// when a file in this folder is left out.

import * as bookings from './bookings.js'
import * as ordering from './ordering.js'
import * as vouchers from './vouchers.js'
import * as loyalty from './loyalty.js'
import * as kiosk from './kiosk.js'
import * as pepper from './pepper.js'

export const FILES = [
  ['bookings', bookings],
  ['ordering', ordering],
  ['vouchers', vouchers],
  ['loyalty', loyalty],
  ['kiosk', kiosk],
  ['pepper', pepper],
]
