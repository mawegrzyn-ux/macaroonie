// shared/emails/index.js: the guest email kinds, gathered from each area's
// kinds file (files.js; the email designer's spec 2.6).
//
// A kind is one email a guest gets. Each area's file, shared/emails/<area>.js,
// exports:
//
//   group     its heading in the Email picker ('Table bookings')
//   kinds     [{ id ('<area word>.<name>', the email_templates.kind CHECK),
//                 area, label, venue (false: group-only, one design for every
//                 location), fields (kindFields(), shared/emailDesign.js),
//                 subject_fields? (the only fields its subject may hold),
//                 recommends? ([{ key, why }]: a warning when the design
//                 leaves the field out), details ('required' | 'optional'),
//                 detail_options ([{ key, label, default }]: the details
//                 block's toggles), builtIn: { subject, preheader, design },
//                 sample: { fields, details } }]
//   fieldsFor(), detailsFor()   the pure builders its sender calls
//
// One module gates every kind (email_templates, "Guest emails"), so a kind
// names none. Nothing imports this file back from a kinds file (rule 31).

import { FILES } from './files.js'

/** A kind's id, as the migration's CHECK on email_templates.kind has it. */
export const KIND_ID = /^[a-z]+\.[a-z_]+$/

/** Every kind, with its area's group. */
export const KIND_LIST = FILES.flatMap(([area, mod]) => (mod.kinds || []).map(k => ({ ...k, area, group: mod.group })))

/** The kinds by id. */
export const KINDS = Object.fromEntries(KIND_LIST.map(k => [k.id, k]))

/** The Email picker's groups, in files.js's order: [{ area, label, kinds }]. */
export const GROUPS = FILES.map(([area, mod]) => ({ area, label: mod.group, kinds: KIND_LIST.filter(k => k.area === area) }))

/** A kind by id, or null. */
export function kindOf(id) {
  return Object.prototype.hasOwnProperty.call(KINDS, id) ? KINDS[id] : null
}
