// What the Team page says a role can do (admin/src/lib/roleSummary.js), worked
// out from the role's real permissions: the invite form's hint, the Role
// permissions table, and what someone gains or loses when their role changes.
// The hints used to be sentences typed in routes/team.js ("Front-of-house. Can
// manage bookings and view the timeline." of a role that can change cash,
// the rota and purchasing), and a role the group made had none.
//
// The areas and the built-in roles' levels come from config/modules.js, shaped
// as GET /access/modules and GET /access/roles send them. No database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roleSummary, roleChange, roleByValue } from '../../admin/src/lib/roleSummary.js'
import { MODULES, MODULE_KEYS, BUILTIN_ROLES, PERMISSION_LEVELS, levelsOf, permissionAtLeast, resolvePermission } from '../src/config/modules.js'

const modules = MODULES.map(m => ({ ...m, levels: levelsOf(m.key), is_enabled: true }))
const levelsFor = (permissions, key) => Object.fromEntries(MODULE_KEYS.map(k => [k, resolvePermission(k, permissions, key)]))
const builtin = Object.fromEntries(BUILTIN_ROLES.map(r => [r.key, { id: 'id-' + r.key, key: r.key, label: r.label, is_builtin: true, permissions: levelsFor({}, r.key) }]))
const custom = permissions => ({ id: 'id-custom', key: 'custom', label: 'Shift lead', is_builtin: false, permissions: levelsFor(permissions, null) })
const at = (role, level) => modules.filter(m => role.permissions[m.key] === level)

test('Operator: its real areas, never bookings only', () => {
  const said = roleSummary(builtin.operator, modules)
  const [change, use, see] = ['manage', 'use', 'view'].map(l => at(builtin.operator, l))
  assert.ok(change.length > 3 && use.length > 1 && see.length > 1, 'the defaults still have all three levels')
  assert.equal(said, `Can change ${change.length} areas, among them ${change[0].label}, ${change[1].label} and ${change[2].label}. Can use ${use.length} more and see ${see.length} others.`)
  assert.doesNotMatch(said, /Front-of-house|manage bookings and view the timeline/)
})

test('every built-in role says the numbers Access shows', () => {
  for (const role of Object.values(builtin)) {
    const said = roleSummary(role, modules)
    for (const [level, verb] of [['manage', 'change'], ['use', 'use'], ['view', 'see']]) {
      const n = at(role, level).length
      assert.equal(new RegExp('\\b' + verb + ' ' + n + ' ').test(said), n > 0, role.key + ' ' + level + ' ' + n + ': ' + said)
    }
  }
  assert.match(roleSummary(builtin.viewer, modules), /^Can see \d+ areas, among them .*\. Can't change anything\.$/)
  assert.match(roleSummary(builtin.owner, modules), /Only an owner can invite people, change roles and switch areas on or off\.$/)
  assert.doesNotMatch(roleSummary(builtin.admin, modules), /Only an owner/)
})

test('a role the group made has a sentence too: one area reads as one area, a few are all named', () => {
  assert.equal(roleSummary(custom({ bookings: 'manage' }), modules), 'Can change 1 area: Bookings.')
  assert.equal(roleSummary(custom({ bookings: 'manage', rota: 'view' }), modules), 'Can change 1 area: Bookings. Can see 1 other.')
  assert.equal(roleSummary(custom({ bookings: 'manage', venues: 'manage', rota: 'manage' }), modules), 'Can change 3 areas: Bookings, Venues and Rota.')
  assert.equal(roleSummary(custom({ checklists: 'use' }), modules), 'Can use 1 area: Checklists.', 'Use is not "can\'t change anything"')
})

test('a role with nothing says so, and nothing is said before the roles and areas are loaded', () => {
  assert.equal(roleSummary(custom({}), modules), 'Can\'t see or change anything yet.')
  assert.equal(roleSummary(null, modules), '')
  assert.equal(roleSummary(builtin.operator, undefined), '')
  assert.equal(roleSummary({ label: 'Operator' }, modules), '', 'a role without its permissions yet')
})

test('Use is counted between View and Manage', () => {
  const said = roleSummary(custom({ bookings: 'manage', checklists: 'use', food_safety: 'use', rota: 'view' }), modules)
  assert.equal(said, 'Can change 1 area: Bookings. Can use 2 more and see 1 other.')
  // From View to Use is more, from Manage to Use is less.
  assert.equal(roleChange(custom({ checklists: 'view' }), custom({ checklists: 'use' }), modules), 'They will be able to do more in 1 area: Checklists.')
  assert.equal(roleChange(custom({ checklists: 'manage' }), custom({ checklists: 'use' }), modules), 'They will be able to do less in 1 area: Checklists.')
})

test('more and less agree with permissionAtLeast() for every pair of levels', () => {
  const area = { key: 'x', label: 'X', levels: PERMISSION_LEVELS }
  for (const a of PERMISSION_LEVELS) for (const b of PERMISSION_LEVELS) {
    const said = roleChange({ permissions: { x: a } }, { permissions: { x: b } }, [area])
    const want = a === b ? /stays the same/ : permissionAtLeast(b, a) ? /do more in 1 area: X\./ : /do less in 1 area: X\./
    assert.match(said, want, a + ' to ' + b)
  }
})

test('an area switched off counts for nobody', () => {
  const off = modules.map(m => (m.key === 'bookings' ? { ...m, is_enabled: false } : m))
  assert.equal(roleSummary(custom({ bookings: 'manage', rota: 'view' }), off), 'Can see 1 area: Rota. Can\'t change anything.')
  assert.equal(roleChange(custom({ bookings: 'manage' }), custom({}), off), 'What they can do stays the same.')
})

test('what someone gains and loses, both ways, with what only an owner can do', () => {
  const both = roleChange(custom({ bookings: 'manage' }), custom({ rota: 'view' }), modules)
  assert.equal(both, 'They will be able to do more in 1 area: Rota. They will be able to do less in 1 area: Bookings.')
  assert.match(roleChange(builtin.operator, builtin.viewer, modules), /^They will be able to do less in \d+ areas, among them /)
  assert.match(roleChange(builtin.admin, builtin.owner, modules), /They will also be able to invite people, change roles and switch areas on or off\.$/)
  assert.match(roleChange(builtin.owner, builtin.admin, modules), /They will no longer be able to invite people/)
  // A role the group made replaces the built-in one (core-team-role.test.mjs), so an owner loses those there too.
  assert.match(roleChange(builtin.owner, custom({ bookings: 'view' }), modules), /They will no longer be able to invite people, change roles or switch areas on or off\.$/)
  assert.doesNotMatch(roleChange(custom({ rota: 'view' }), custom({ bookings: 'view' }), modules), /no longer|only owners/)
  // An admin too, whatever the new role's levels: the same ones are never "stays the same".
  const twin = custom(builtin.admin.permissions)
  const adminOnly = 'what only owners and admins can do, such as seeing the Logins page, refunding a deposit and setting up card payments.'
  assert.equal(roleChange(builtin.admin, twin, modules), 'They will lose ' + adminOnly)
  assert.equal(roleChange(twin, builtin.admin, modules), 'They will also be able to do ' + adminOnly)
  assert.match(roleChange(builtin.admin, builtin.operator, modules), /They will lose what only owners and admins can do/)
  assert.doesNotMatch(roleChange(builtin.admin, builtin.owner, modules), /only owners and admins/)
  assert.doesNotMatch(roleChange(builtin.owner, builtin.admin, modules), /only owners and admins/)
})

test('a role is found by the value Team gives it: a built-in key, or the id', () => {
  const roles = [builtin.owner, builtin.operator, { ...custom({}), key: 'operator' }]
  assert.equal(roleByValue(roles, 'operator'), builtin.operator, 'never a made role that shares the key')
  assert.equal(roleByValue(roles, 'id-custom').label, 'Shift lead')
  assert.equal(roleByValue(undefined, 'operator'), null)
})
