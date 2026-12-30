// When Access's area switches and Team's role list and Deactivate ask first,
// and that what each question says is true of the API
// (admin/src/lib/accessAsks.js). One tap used to switch a whole area off for
// everyone, change someone's role or shut them out.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { switchAsk, roleAsk, deactivateAsk } from '../../admin/src/lib/accessAsks.js'
import { MODULE_GROUPS } from '../src/config/modules.js'

let ids, owner, operator, guest, venue
before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  operator = as(A.operator, ids.a)
  guest = as(null, null)
  venue = (await ok(owner.post('/api/venues', { name: 'Zqx Ware', slug: 'zqx-ware', timezone: 'Europe/London' }), 'venue')).id
  await ok(owner.put('/api/orders/settings/' + venue, {
    is_enabled: true, hours: [0, 1, 2, 3, 4, 5, 6].map(day => ({ day, windows: [{ open: '11:00', close: '22:00' }] })),
    lead_time_mins: 15, slot_interval_mins: 15, max_orders_per_slot: 10, max_days_ahead: 2,
    min_order_pence: 0, payment_methods: ['pay_at_venue'],
  }), 'online ordering')
})
after(closeApp)

// The words a manager should never have to read.
const JARGON = /\btenant\b|\bAPI\b|\bnav\b|mutation|\broutes?\b|\bmodules?\b|—/i

test('switching any area off asks, naming it; switching one on never does', () => {
  for (const g of MODULE_GROUPS) {
    const ask = switchAsk(g, false)
    assert.equal(ask.question, 'Switch ' + g.label + ' off for everyone?')
    assert.match(ask.detail, /leave the menu for the whole team, owners included.*until it is switched back on\..*Nothing is deleted\.$/)
    assert.doesNotMatch(ask.detail, JARGON)
    assert.deepEqual([ask.yes, ask.no], ['Yes, switch it off', 'Keep it on'])
    assert.equal(switchAsk(g, true), null)
  }
  const said = key => switchAsk(MODULE_GROUPS.find(g => g.key === key), false).detail
  assert.match(said('pos'), /tills, kiosks and kitchen screens are cut off as well/)
  assert.match(said('screens'), /signage screens are cut off as well/)
  assert.match(said('bookings'), /Guests can still book online/)
  assert.match(said('loyalty'), /Guests can still join, and earn and spend/)
  assert.match(said('vouchers'), /Guests can still buy vouchers and spend them/)
  assert.doesNotMatch(said('cash_recon'), /Guests|cut off/)
})

test('another role picked asks, naming the person and both roles; the same role does not', () => {
  const modules = [{ key: 'bookings', label: 'Bookings', levels: ['none', 'view', 'manage'] }]
  const from = { value: 'operator', label: 'Operator', permissions: { bookings: 'manage' } }
  const to = { value: 'viewer', label: 'Viewer', permissions: { bookings: 'view' } }
  assert.deepEqual(roleAsk({ name: 'Zqx Olly', from, to, modules }), {
    question: 'Change Zqx Olly from Operator to Viewer?',
    detail: 'They will be able to do less in 1 area: Bookings. It applies straight away.',
    yes: 'Yes, change the role',
    no: 'Keep Operator',
  })
  assert.equal(roleAsk({ name: 'Zqx Olly', from, to: from, modules }), null)
  // The roles' permissions not loaded yet: it still asks.
  assert.equal(roleAsk({ name: 'Zqx Olly', from: { value: 'a', label: 'A' }, to: { value: 'b', label: 'B' } }).detail, 'It applies straight away.')
})

test('Deactivate asks, naming the person and the group', () => {
  assert.deepEqual(deactivateAsk({ name: 'Zqx Olly', group: 'Thai House' }), {
    question: 'Stop Zqx Olly signing in?',
    detail: 'They can\'t sign in to Thai House until an owner lets them back in. Nothing they did is deleted.',
    yes: 'Yes, stop them',
    no: 'Keep their login',
  })
  assert.match(deactivateAsk({ name: 'Zqx Olly' }).detail, /sign in to this group until/)
})

test('an area off: its pages leave the owner\'s menu, a change is refused, guests still book and order; on again it is all there', async () => {
  const routes = async () => {
    const out = []
    const walk = nodes => { for (const n of nodes || []) { if (n.route) out.push(n.route); walk(n.children) } }
    walk((await ok(owner.get('/api/me'))).nav_tree)
    return out
  }
  const flip = (key, is_enabled) => ok(owner.patch('/api/access/module-groups/' + key, { is_enabled }), key)
  const menu = await routes()
  assert.ok(menu.includes('/timeline'), 'the Timeline is in the menu')
  try {
    await flip('bookings', false)
    await flip('web_ordering', false)
    const off = await routes()
    assert.ok(!off.includes('/timeline') && off.length < menu.length, 'its pages left the menu')
    assert.equal((await owner.patch('/api/venues/' + venue, { name: 'Zqx Changed' })).status, 403, 'an owner can\'t change it either')
    assert.equal((await guest.get('/widget-api/venues/' + venue)).status, 200, 'guests can still book')
    assert.equal((await guest.get('/order-api/venues/' + venue)).status, 200, 'guests can still order')
  } finally {
    await flip('bookings', true)
    await flip('web_ordering', true)
  }
  assert.deepEqual(await routes(), menu)
  assert.equal((await ok(owner.get('/api/venues/' + venue))).name, 'Zqx Ware', 'nothing was deleted')
})

test('Owners always manage Logins: nobody can save the right away that puts the others back', async () => {
  const role = async key => (await ok(owner.get('/api/access/roles'))).find(r => r.key === key)
  const mine = await role('owner')
  for (const team of ['none', 'view']) {
    const no = await owner.patch('/api/access/roles/' + mine.id, { permissions: { ...mine.permissions, team } })
    assert.equal(no.status, 422, team)
    assert.match(no.json.error || no.json.message, /^Owners always manage Logins/)
  }
  assert.equal((await role('owner')).permissions.team, 'manage')
  // Any other right of theirs, and Logins on another role, are still an owner's to change.
  await ok(owner.patch('/api/access/roles/' + mine.id, { permissions: { ...mine.permissions, test_data: 'none' } }))
  assert.equal((await role('owner')).permissions.test_data, 'none')
  const admin = await role('admin')
  await ok(owner.patch('/api/access/roles/' + admin.id, { permissions: { ...admin.permissions, team: 'none' } }))
  assert.equal((await role('admin')).permissions.team, 'none')
  await ok(owner.patch('/api/access/roles/' + mine.id, { permissions: mine.permissions }))
  await ok(owner.patch('/api/access/roles/' + admin.id, { permissions: admin.permissions }))
})

test('someone deactivated can\'t get in until an owner reactivates them, and then has the role they had', async () => {
  const them = (await ok(owner.get('/api/team'))).find(m => m.auth0_user_id === A.operator)
  assert.equal((await operator.get('/api/me')).status, 200)
  await ok(owner.patch('/api/team/' + them.id, { is_active: false }))
  try {
    assert.equal((await operator.get('/api/me')).status, 403)
    assert.ok((await ok(owner.get('/api/team'))).some(m => m.id === them.id), 'their record is kept')
  } finally {
    await ok(owner.patch('/api/team/' + them.id, { is_active: true }))
  }
  assert.equal((await ok(operator.get('/api/me'))).role, 'operator')
})
