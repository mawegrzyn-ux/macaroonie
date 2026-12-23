// The words of the Venues, Logins and Roles and access pages (Counter step 8,
// docs/OFFICE_UI.md): plain sentences worked out from what the pages hold, in
// small files with no React, so they can be read here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as venues from '../../admin/src/components/venues/venueWords.js'
import * as logins from '../../admin/src/components/team/loginWords.js'
import * as access from '../../admin/src/components/team/accessWords.js'
import { MODULES, MODULE_GROUPS } from '../src/config/modules.js'

test('Venues: how many there are, and the ones guests don\'t see, by name', () => {
  const v = (name, is_active = true) => ({ name, is_active })
  assert.equal(venues.venuesSentence([]), 'No venues yet.')
  assert.equal(venues.venuesSentence([v('Soho')]), '1 venue.')
  assert.equal(venues.venuesSentence([v('Soho'), v('Bath', false)]), '2 venues. Bath is hidden from guests.')
  assert.equal(venues.venuesSentence([v('A', false), v('B', false), v('C')]), '3 venues. A and B are hidden from guests.')
  assert.equal(venues.venuesSentence(['A', 'B', 'C', 'D'].map(n => v(n, false))), '4 venues. 4 are hidden from guests.')
  assert.equal(venues.venueLine({ table_count: '14', timezone: 'Europe/London', currency: 'GBP' }), '14 tables. London time, GBP.')
  assert.equal(venues.venueLine({ table_count: '1', timezone: 'America/New_York', currency: 'USD' }), '1 table. New York time, USD.')
  assert.equal(venues.venueLine({ table_count: null, timezone: 'Asia/Dubai', currency: 'AED' }), 'No tables yet. Dubai time, AED.')
})

test('Venues: what stops one from being saved', () => {
  const good = { name: 'Soho', slug: 'soho-2', currency: 'GBP' }
  assert.equal(venues.venueProblem(good), null)
  assert.match(venues.venueProblem({ ...good, name: '  ' }), /name/)
  for (const slug of ['', 'Soho', 'so ho', 'soho/2', 'x'.repeat(101)]) assert.match(venues.venueProblem({ ...good, slug }), /web address/, slug)
  assert.match(venues.venueProblem({ ...good, currency: 'gbp' }), /currency/)
})

test('Logins: who can sign in, and who was invited and never did', () => {
  const m = (auth0_user_id, is_active = true, last_login_at = null) => ({ auth0_user_id, is_active, last_login_at })
  assert.equal(logins.loginsSentence([m('a')]), '1 person can sign in.')
  assert.equal(logins.loginsSentence([m('a'), m('b'), m(null)]), '2 people can sign in. 1 invitation is still waiting to be accepted.')
  // Someone stopped can't sign in, and their invitation isn't waiting.
  assert.equal(logins.loginsSentence([m('a'), m('b', false), m(null, false), m(null), m(null)]), '1 person can sign in. 2 invitations are still waiting to be accepted.')
  assert.equal(logins.lastWords(m(null)), 'Invited, hasn\'t signed in yet')
  // No invitation can be emailed: nobody has one to accept.
  assert.equal(logins.loginsSentence([m('a'), m(null)], false), '1 person can sign in. 1 more has been added, with no invitation sent.')
  assert.equal(logins.lastWords(m(null), false), 'Added, with no invitation sent')
  assert.equal(logins.lastWords(m('a')), 'Hasn\'t signed in yet')
  assert.equal(logins.lastWords(m('a', true, '2026-12-03T10:00:00Z')), 'Last signed in 3 Dec 2026')
})

test('Roles and access: the roles, and the areas switched off, by name', () => {
  const r = is_builtin => ({ is_builtin })
  const g = (label, is_enabled = true) => ({ label, is_enabled })
  assert.equal(access.accessSentence([r(true), r(true)], [g('Tills')]), '2 roles.')
  assert.equal(access.accessSentence([r(true), r(false)], [g('Loyalty', false)]), '2 roles, 1 of your own. Loyalty is switched off for everyone.')
  assert.equal(access.accessSentence([r(true)], [g('Menus', false)]), '1 role. Menus are switched off for everyone.')
  assert.deepEqual(['Loyalty', 'Gift vouchers', 'Staff & rota', 'Tills, kiosks and kitchen'].map(access.areaIs), ['Loyalty is', 'Gift vouchers are', 'Staff & rota are', 'Tills, kiosks and kitchen are'])
  assert.equal(access.accessSentence([r(true)], [g('Tills', false), g('Kiosks', false)]), '1 role. Tills and Kiosks are switched off for everyone.')
  assert.equal(access.keyFrom(' Shift lead (weekends) '), 'shift_lead_weekends')
  assert.equal(access.keyFrom('Café'), 'cafe')
  assert.equal(access.keyFrom('!!!'), '')
  // A role since renamed keeps its key, and a name may have no letters for one.
  const roles = [{ key: 'host', label: 'Greeter' }, { key: 'host_2', label: 'Door' }, { key: 'role', label: '\u0e1e\u0e48\u0e2d\u0e04\u0e23\u0e31\u0e27' }]
  assert.deepEqual([access.keyFor('Chef', roles), access.keyFor('Host', roles), access.keyFor('\u0e41\u0e21\u0e48\u0e04\u0e23\u0e31\u0e27', roles)], ['chef', 'host_3', 'role_2'])
  assert.deepEqual([access.nameTaken(' greeter', roles), access.nameTaken('Host', roles)], [true, false])
})

test('Roles and access: every module is in one place in the list, under its area', () => {
  const groups = MODULE_GROUPS.map(g => ({ ...g, is_enabled: g.key !== MODULE_GROUPS[0].key }))
  const areas = access.byArea(MODULES, groups)
  const shown = areas.flatMap(a => a.modules.map(m => m.key))
  assert.deepEqual([...shown].sort(), MODULES.map(m => m.key).sort())
  assert.equal(new Set(shown).size, shown.length)
  assert.equal(areas[0].off, true)
  assert.equal(areas.at(-1).key, 'always')
  assert.ok(areas.every(a => a.modules.length))
})

test('Roles and access: what a level gives is said where an owner sets it', () => {
  const said = key => { const m = MODULES.find(x => x.key === key); return m.description + ' ' + (m.use || '') }
  assert.match(said('cash_recon'), /each person's pay.*wages paid/)
  assert.match(said('test_data'), /till sales and food safety records.*old records/)
  assert.match(said('team'), /Only owners and admins can see the logins/)
  assert.doesNotMatch(MODULE_GROUPS.find(g => g.key === 'support').description, /what's new/i, 'What\'s new stays when it is off')
})
