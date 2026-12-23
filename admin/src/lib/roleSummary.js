// src/lib/roleSummary.js
//
// What a role can do, in a manager's words, worked out from the role's real
// permissions: the Team page's hint under the invite form's role list, its
// Role permissions table, and what someone gains or loses when their role
// changes (lib/accessAsks.js).
//
// Pure, no React (tested by api/test/core-role-summary.test.mjs). It reads
// what the Access page reads: GET /access/roles (`permissions`: the level that
// applies on every area) and GET /access/modules (each area's label, its own
// `levels`, lowest first, and is_enabled). A level's rank is its place in that
// list, so no list of levels is kept here; an area switched off counts for
// nobody.

const VERBS = { view: 'see', use: 'use', manage: 'change' }
const NAMED = 3   // how many areas a sentence names

/** A role of GET /access/roles by the value Team gives it: a built-in role's
 *  key, or the id of a role the group made. */
export const roleByValue = (roles, value) =>
  (roles || []).find(r => (r.is_builtin ? r.key : r.id) === value) ?? null

const isOwner = role => !!role?.is_builtin && role.key === 'owner'
// Owner or Admin itself: a role the group made replaces it (routes/team.js stores
// 'operator' underneath), so it never passes requireRole(), whatever its levels.
const isAdminOrOwner = role => !!role?.is_builtin && (role.key === 'owner' || role.key === 'admin')
const ADMIN_ONLY = 'what only owners and admins can do, such as seeing the Logins page, refunding a deposit and setting up card payments.'
const inUse = modules => (modules || []).filter(m => m.is_enabled !== false)
const rank = (module, role) => Math.max(0, (module.levels || []).indexOf(role.permissions?.[module.key]))

const listed = words => (words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1])

// "1 area: Bookings" / "16 areas, among them Bookings, Local info and Cash reconciliation"
function areas(labels) {
  const count = labels.length + (labels.length === 1 ? ' area' : ' areas')
  return labels.length > NAMED ? count + ', among them ' + listed(labels.slice(0, NAMED)) : count + ': ' + listed(labels)
}

/**
 * "Can change 16 areas, among them Bookings, Local info and Cash
 * reconciliation. Can use 3 more and see 21 others."
 * '' until both the role and the areas are loaded.
 */
export function roleSummary(role, modules) {
  if (!role?.permissions || !modules?.length) return ''
  const on = inUse(modules)
  // Every level any area offers, highest first, without the lowest (none).
  const levels = on.reduce((most, m) => ((m.levels || []).length > most.length ? m.levels : most), []).slice(1).reverse()
  const parts = levels
    .map(level => ({ verb: VERBS[level] ?? level, labels: on.filter(m => rank(m, role) > 0 && role.permissions[m.key] === level).map(m => m.label) }))
    .filter(p => p.labels.length)
  if (!parts.length) return 'Can\'t see or change anything yet.'

  const [top, ...rest] = parts
  const out = ['Can ' + top.verb + ' ' + areas(top.labels) + '.']
  if (rest.length) {
    out.push('Can ' + rest.map((p, i) => p.verb + ' ' + p.labels.length
      + (i < rest.length - 1 ? ' more' : p.labels.length === 1 ? ' other' : ' others')).join(' and ') + '.')
  }
  if (top.verb === VERBS.view) out.push('Can\'t change anything.')
  // Held to the Owner role by the API itself (requireRole('owner')), whatever a role's levels say.
  if (isOwner(role)) out.push('Only an owner can invite people, change roles and switch areas on or off.')
  return out.join(' ')
}

/**
 * What someone gains and loses going from one role to another: "They will be
 * able to do less in 37 areas, among them Bookings, Venues and Tables."
 * '' until both roles and the areas are loaded.
 */
export function roleChange(from, to, modules) {
  if (!from?.permissions || !to?.permissions || !modules?.length) return ''
  const on = inUse(modules)
  const more = on.filter(m => rank(m, to) > rank(m, from)).map(m => m.label)
  const less = on.filter(m => rank(m, to) < rank(m, from)).map(m => m.label)
  const out = []
  if (more.length) out.push('They will be able to do more in ' + areas(more) + '.')
  if (less.length) out.push('They will be able to do less in ' + areas(less) + '.')
  if (isAdminOrOwner(to) && !isAdminOrOwner(from)) out.push('They will also be able to do ' + ADMIN_ONLY)
  if (isAdminOrOwner(from) && !isAdminOrOwner(to)) out.push('They will lose ' + ADMIN_ONLY)
  if (isOwner(to) && !isOwner(from)) out.push('They will also be able to invite people, change roles and switch areas on or off.')
  if (isOwner(from) && !isOwner(to)) out.push('They will no longer be able to invite people, change roles or switch areas on or off.')
  return out.length ? out.join(' ') : 'What they can do stays the same.'
}
