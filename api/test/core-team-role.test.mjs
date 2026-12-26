// A role the group made replaces the built-in one underneath (outstanding
// core 752): PATCH /api/team/:userId stores 'operator' in users.role, as an
// invite does, so an owner or admin given one loses what only owners and
// admins can do. And migration 402, which does the same for the people given
// such a role before, never leaving a group without an owner.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { as, ok, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'

const SQL_402 = fs.readFileSync(new URL('../../migrations/402_core_role_underneath.sql', import.meta.url), 'utf8')

let ids, owner, manager

const person = async (tenantId, sub, role, extra = {}) => {
  const [row] = await sql`
    INSERT INTO users ${sql({ tenant_id: tenantId, email: sub + '@test.local', role, auth0_user_id: sub, ...extra })}
    RETURNING id`
  return row.id
}
const row = async id => {
  const [u] = await sql`SELECT role, custom_role_id, is_active, full_name FROM users WHERE id = ${id}`
  return u
}
const role = (client, key, permissions) =>
  ok(client.post('/api/access/roles', { key, label: key, permissions }), 'role ' + key)
const builtin = async (tenantId, key) => {
  const [r] = await sql`SELECT id FROM tenant_roles WHERE tenant_id = ${tenantId} AND key = ${key} AND is_builtin`
  return r.id
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  manager = await role(owner, 'floor_manager', { bookings: 'manage', team: 'view' })
})
after(closeApp)

// What only an owner can do: a route each of Team and Access.
const ownerOnly = client => [
  client.patch('/api/access/modules/bookings', { is_enabled: true }),
  client.post('/api/access/roles', { key: 'made_by_them', label: 'Made by them', permissions: {} }),
]

test('an owner given a role the group made can no longer do what only owners can', async () => {
  const id = await person(ids.a, 'a-second-owner', 'owner')
  const them = as('a-second-owner', ids.a)
  assert.equal((await them.get('/api/team')).status, 200, 'an owner sees the team')

  const saved = await ok(owner.patch('/api/team/' + id, { role: manager.id }), 'give the role')
  assert.equal(saved.role, 'operator')
  assert.equal(saved.custom_role_id, manager.id)

  assert.equal((await them.get('/api/team')).status, 403, 'the team list is for owners and admins')
  for (const call of ownerOnly(them)) assert.equal((await call).status, 403)
  assert.equal((await them.patch('/api/team/' + id, { full_name: 'Me' })).status, 403, 'nor change anyone')
  // What their new role allows, they have.
  assert.equal((await them.get('/api/bookings?date=2026-12-23')).status, 200)
})

test('an admin given one loses what admins can do, and gets it back with the built-in role', async () => {
  const id = await person(ids.a, 'a-second-admin', 'admin')
  const them = as('a-second-admin', ids.a)
  assert.equal((await them.get('/api/team')).status, 200)

  await ok(owner.patch('/api/team/' + id, { role: manager.id }))
  assert.equal((await row(id)).role, 'operator')
  assert.equal((await them.get('/api/team')).status, 403)

  await ok(owner.patch('/api/team/' + id, { role: 'admin' }))
  const back = await row(id)
  assert.equal(back.role, 'admin')
  assert.equal(back.custom_role_id, null)
  assert.equal((await them.get('/api/team')).status, 200)
})

test('a viewer given one is an operator underneath, as an invited person is; a name or a deactivation leaves the role', async () => {
  const id = await person(ids.a, 'a-second-viewer', 'viewer')
  await ok(owner.patch('/api/team/' + id, { role: manager.id, full_name: 'Vee' }))
  assert.deepEqual({ ...(await row(id)) }, { role: 'operator', custom_role_id: manager.id, is_active: true, full_name: 'Vee' })
  await ok(owner.patch('/api/team/' + id, { full_name: 'Vee Two' }))
  await ok(owner.patch('/api/team/' + id, { is_active: false }))
  assert.deepEqual({ ...(await row(id)) }, { role: 'operator', custom_role_id: manager.id, is_active: false, full_name: 'Vee Two' })
})

test('a built-in role is given by its key, never its id; another group\'s role is not found', async () => {
  const id = await person(ids.a, 'a-third-viewer', 'viewer')
  assert.equal((await owner.patch('/api/team/' + id, { role: await builtin(ids.a, 'owner') })).status, 404)
  const theirs = await role(as(B.owner, ids.b), 'their_role', { bookings: 'manage' })
  assert.equal((await owner.patch('/api/team/' + id, { role: theirs.id })).status, 404)
  const after = await row(id)
  assert.equal(after.role, 'viewer')
  assert.equal(after.custom_role_id, null)
})

test('migration 402: people given a role the group made before lose the old one, and no group its last owner', async () => {
  // Group A keeps A.owner, a plain owner.
  const wasOwner = await person(ids.a, 'm-owner', 'owner', { custom_role_id: manager.id })
  const wasAdmin = await person(ids.a, 'm-admin', 'admin', { custom_role_id: manager.id })
  const viewer = await person(ids.a, 'm-viewer', 'viewer', { custom_role_id: manager.id })
  // Linked to the built-in role's own row (migration 038): still an owner.
  const linked = await person(ids.a, 'm-linked', 'owner', { custom_role_id: await builtin(ids.a, 'owner') })
  // Group B: every owner who signed in has a role the group made. The one
  // there longest stays an owner; the second, one who never signed in and a
  // deactivated one don't.
  const theirs = await role(as(B.owner, ids.b), 'b_manager', { bookings: 'manage' })
  await sql`UPDATE users SET custom_role_id = ${theirs.id}, created_at = now() - interval '1 day' WHERE tenant_id = ${ids.b} AND auth0_user_id = ${B.owner}`
  const bSecond = await person(ids.b, 'm-b-second', 'owner', { custom_role_id: theirs.id })
  const bInvited = await person(ids.b, 'm-b-invited', 'owner', { auth0_user_id: null, custom_role_id: theirs.id, created_at: new Date('2026-01-01') })
  const bGone = await person(ids.b, 'm-b-gone', 'owner', { is_active: false, custom_role_id: theirs.id, created_at: new Date('2026-01-01') })
  const bAdmin = await person(ids.b, 'm-b-admin', 'admin', { custom_role_id: theirs.id })
  const bOwner = async () => (await sql`SELECT role FROM users WHERE tenant_id = ${ids.b} AND auth0_user_id = ${B.owner}`)[0].role

  await sql.unsafe(SQL_402)
  assert.equal((await row(wasOwner)).role, 'operator')
  assert.equal((await row(wasOwner)).custom_role_id, manager.id, 'their new role stays')
  assert.equal((await row(wasAdmin)).role, 'operator')
  assert.equal((await row(viewer)).role, 'viewer', 'nothing to take away')
  assert.equal((await row(linked)).role, 'owner')
  assert.equal((await sql`SELECT role FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.owner}`)[0].role, 'owner')
  assert.equal(await bOwner(), 'owner', 'the owner there longest stays one')
  for (const [id, who] of [[bSecond, 'a second owner'], [bInvited, 'one never signed in'], [bGone, 'a deactivated one'], [bAdmin, 'an admin']]) {
    assert.equal((await row(id)).role, 'operator', who)
  }

  // An owner without such a role: then the group needs no exception.
  const plain = await person(ids.b, 'm-b-plain', 'owner')
  await sql.unsafe(SQL_402)
  assert.equal(await bOwner(), 'operator')
  assert.equal((await row(plain)).role, 'owner')

  // Nobody signed in at all: the only owner, invited, stays one.
  await sql`UPDATE users SET role = 'operator' WHERE id = ${plain}`
  await sql`UPDATE users SET role = 'owner' WHERE id = ${bInvited}`
  await sql.unsafe(SQL_402)
  assert.equal((await row(bInvited)).role, 'owner')
})

test('an invitation refused says why in an owner\'s words, and whether one can be sent is known before', async () => {
  const invite = email => owner.post('/api/team/invite', { email, role: 'viewer', venue_ids: null })
  const JARGON = /tenant|auth0|\borg\b|\buser\b/i
  const [had] = await sql`SELECT auth0_org_id FROM tenants WHERE id = ${ids.a}`
  try {
    await sql`UPDATE tenants SET auth0_org_id = NULL WHERE id = ${ids.a}`
    assert.equal((await ok(owner.get('/api/team/auth0-status'))).group_ready, false)
    const none = await invite('zqx-new@test.local')
    assert.equal(none.status, 400)
    assert.match(none.json.error, /sign-in isn't set up yet.*Ask Macaroonie support/)

    await sql`UPDATE tenants SET auth0_org_id = 'org_zqx_words' WHERE id = ${ids.a}`
    assert.equal((await ok(owner.get('/api/team/auth0-status'))).group_ready, true)
    const made = await ok(invite('zqx-new@test.local'))
    const again = await invite('ZQX-new@test.local')
    assert.equal(again.status, 409)
    assert.match(again.json.error, /login with that email here already/)
    await sql`UPDATE users SET is_active = false WHERE id = ${made.id}`
    const stopped = await invite('zqx-new@test.local')
    assert.equal(stopped.status, 409)
    assert.match(stopped.json.error, /was stopped\. Let them back in/)
    for (const r of [none, again, stopped]) assert.doesNotMatch(r.json.error, JARGON)
  } finally {
    await sql`DELETE FROM users WHERE tenant_id = ${ids.a} AND email = 'zqx-new@test.local'`
    await sql`UPDATE tenants SET auth0_org_id = ${had.auth0_org_id} WHERE id = ${ids.a}`
  }
})
