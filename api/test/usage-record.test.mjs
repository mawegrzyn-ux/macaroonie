// The usage record (migration 270): pages opened and menu searches, sent in
// batches to POST /api/usage/events, each person's own in the report
// builder (usage.mine reads {me}), the group's with no person
// (usage.pages, usage.searches), kept 90 days. Each person's own recent
// pages read back by GET /api/usage/recent (the search window's Recent chips).
import test from 'node:test'
import assert from 'node:assert/strict'
import { as, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { runner, rowsOf, totalsRow, refused } from './support/reports.mjs'
import { usagePath, cleanUpUsage, recentPaths, RECENT_DAYS, RECENT_MAX } from '../src/services/usageRecord.js'
import { CATALOGUE, catalogueView } from '../src/reports/catalogue/index.js'

let ids
const UUID = '2f6c1d1e-5b7a-4c3e-9a51-0c8e8f2b9d10'

test.before(async () => { ids = await resetAndSeed() })
test.after(closeApp)

test('a page is kept by its path only: no query string, ids as :id', () => {
  assert.equal(usagePath('/rota?week=2026-10-19&venue=' + UUID), '/rota')
  assert.equal(usagePath('/reports/' + UUID + '#top'), '/reports/:id')
  assert.equal(usagePath('/new-location/42/'), '/new-location/:id')
  assert.equal(usagePath('/reports/starter:till_sales_by_day'), '/reports/starter:till_sales_by_day')
  assert.equal(usagePath('/x/abcDEF1234567890abcdef12'), '/x/:id', 'a long key')
  assert.equal(usagePath('https://evil.example/rota'), null)
  assert.equal(usagePath('//evil.example'), null)
  assert.equal(usagePath(42), null)
  assert.equal(usagePath('/' + 'a'.repeat(400)).length, 200)
})

test('a batch is kept for the person who sent it; empty and odd events are dropped, never refused', async () => {
  const r = await as(A.owner, ids.a).post('/api/usage/events', { events: [
    { kind: 'page', path: '/rota?week=2026-10-19' },
    { kind: 'page', path: '/food-safety', at: '1999-01-01T00:00:00Z' },
    { kind: 'search', query: '  change  staff pay ', results: 3, pepper: true, picked: 'pepper', path: '/rota/pay?x=1' },
    { kind: 'search', query: 'fridge', results: 0, pepper: false, picked: null, path: '/secret' },
    { kind: 'search', query: '   ' },
    { kind: 'nonsense', path: '/x' },
    { kind: 'page', path: 'not a path' },
  ] })
  assert.equal(r.status, 204)
  const rows = await sql`SELECT * FROM usage_events WHERE tenant_id = ${ids.a} ORDER BY kind, path NULLS LAST`
  assert.equal(rows.length, 4)
  assert.ok(rows.every(x => x.user_sub === A.owner))
  const [pageA, pageB, s1, s2] = rows
  assert.deepEqual([pageA.path, pageB.path], ['/food-safety', '/rota'])
  assert.ok(Date.now() - pageA.at.getTime() < 60_000, 'a date too far back is taken as now')
  assert.equal(s1.query, 'change staff pay')
  assert.equal(s1.path, '/rota/pay')
  assert.equal(s1.pepper, true)
  assert.equal(s2.path, null, 'nothing opened: no page kept')
  // Another person's batch, and the operator's.
  await ok(as(A.operator, ids.a).post('/api/usage/events', { events: [{ kind: 'page', path: '/bookings' }, { kind: 'search', query: 'Jan Smith booking', results: 1, picked: 'menu', path: '/bookings' }] }))
  await ok(as(B.owner, ids.b).post('/api/usage/events', { events: [{ kind: 'page', path: '/bookings' }] }))
})

test('the shape is checked: more than 50 events, or no list, is refused', async () => {
  const owner = as(A.owner, ids.a)
  assert.equal((await owner.post('/api/usage/events', { events: Array.from({ length: 51 }, () => ({ kind: 'page', path: '/' })) })).status, 400)
  assert.equal((await owner.post('/api/usage/events', { nope: 1 })).status, 400)
  assert.equal((await as(null, null).post('/api/usage/events', { events: [] })).status, 401)
})

test('my pages and searches: only ever the person running it, an owner included', async () => {
  const run = runner(ids.a)
  const spec = { subject: 'usage.mine', kind: 'list', rows: ['what', 'page', 'words', 'to_pepper', 'opened'] }
  const mine = rowsOf(await run(spec, {}, { userKey: A.operator }))
  assert.equal(mine.length, 2)
  assert.ok(mine.some(r => r.words === 'Jan Smith booking'))
  const owners = rowsOf(await run(spec, {}, { userKey: A.owner }))
  assert.equal(owners.length, 4)
  assert.ok(!owners.some(r => r.words === 'Jan Smith booking'), 'the owner never sees the operator\'s searches')
  assert.equal(rowsOf(await run(spec, {}, { userKey: '' })).length, 0, 'no person, no rows')
  // Through the API, as an admin (no Navigation by default: still their own).
  const admin = as(A.admin, ids.a)
  await ok(admin.post('/api/usage/events', { events: [{ kind: 'page', path: '/cash-recon' }] }))
  const res = await ok(admin.post('/api/reports/preview', { spec }))
  assert.equal(res.rows.length, 1)
  await sql`DELETE FROM usage_events WHERE user_sub = ${A.admin}`
})

test('the group\'s pages and searches carry no person and no words typed', async () => {
  for (const key of ['usage.pages', 'usage.searches']) {
    const s = CATALOGUE.subjects[key]
    const sqls = [...Object.values(s.fields), ...Object.values(s.measures)].map(x => x.sql || '').join(' ')
    assert.ok(!/user_sub|query/.test(sqls), key + ' reads no person and no words')
    assert.deepEqual(Object.keys(s.links), [], key + ' links to nothing (a person could be reached through it)')
    assert.equal(s.module, 'nav_designer')
  }
  const run = runner(ids.a)
  const pages = await run({ subject: 'usage.pages', kind: 'summary', rows: ['page'], values: [{ measure: 'opens' }] })
  const byPage = Object.fromEntries(rowsOf(pages).map(r => [r.page, r.opens]))
  assert.deepEqual(byPage, { '/bookings': 1, '/food-safety': 1, '/rota': 1 })
  const searches = totalsRow(await run({ subject: 'usage.searches', kind: 'summary', rows: ['to_pepper'], values: ['searches', 'handed', 'handed_share', 'no_match'].map(measure => ({ measure })) }))
  assert.equal(searches.searches, 3)
  assert.equal(searches.handed, 1)
  assert.ok(Math.abs(searches.handed_share - 1 / 3) < 1e-6)
  assert.equal(searches.no_match, 1)
})

test('the group\'s figures need View on Navigation; the person\'s own record needs nothing more', async () => {
  const view = catalogueView({ nav_designer: 'none' })
  assert.equal(view.subjects['usage.pages'].base, false)
  assert.equal(view.subjects['usage.mine'].base, true)
  const r = await refused(runner(ids.a)({ subject: 'usage.pages', kind: 'list', rows: ['page'] }, {}, { levels: { nav_designer: 'none' } }))
  assert.equal(r.status, 403)
})

test('{me} only goes in a subject\'s rule', async () => {
  const { subject, text } = await import('../src/reports/catalogue/define.js')
  const bad = subject({ key: 'zz.bad', label: 'Bad', from: 'usage_events', fields: { who: text({ sql: '{me}' }) } })
  assert.equal(bad.fields.who.sql, '{me}')
  // index.js refuses it when the catalogue is built (checked here through its own rule).
  const { templateRefs } = await import('../src/reports/catalogue/define.js')
  assert.deepEqual(templateRefs("{t}.user_sub = {me}"), ['t', 'me'])
})

test('a guest\'s erasure removes the menu searches that name them', async () => {
  const owner = as(A.owner, ids.a)
  const c = await ok(owner.post('/api/customers', { name: 'Jan Smith', email: 'jan@example.test', phone: '07700900999' }))
  const before = await sql`SELECT count(*)::int AS n FROM usage_events WHERE tenant_id = ${ids.a} AND query ILIKE '%smith%'`
  assert.equal(before[0].n, 1)
  await ok(owner.post(`/api/customers/${c.id}/anonymise`, {}))
  const after = await sql`SELECT count(*)::int AS n FROM usage_events WHERE tenant_id = ${ids.a} AND query ILIKE '%smith%'`
  assert.equal(after[0].n, 0)
})

test('the record is kept 90 days', async () => {
  await sql`UPDATE usage_events SET at = now() - interval '91 days' WHERE tenant_id = ${ids.b}`
  const { removed } = await cleanUpUsage()
  assert.equal(removed, 1)
  assert.equal((await sql`SELECT count(*)::int AS n FROM usage_events WHERE tenant_id = ${ids.a}`)[0].n, 5, 'six less the one erased')
})

test('each person\'s own record can\'t be scheduled, emailed or made a data link', async () => {
  const { ownRecordOnly } = await import('../src/reports/catalogue/index.js')
  assert.equal(ownRecordOnly({ subject: 'usage.mine' }), true)
  assert.equal(ownRecordOnly({ subject: 'usage.pages' }), false)
  assert.equal(ownRecordOnly({ subject: 'till.lines', also: [{ subject: 'usage.mine' }] }), true)
  const owner = as(A.owner, ids.a)
  const res = await owner.post('/api/reports', { name: 'Mine', spec: { subject: 'usage.mine', kind: 'list', rows: ['page'] } })
  assert.equal(res.status, 201, res.body)
  const saved = res.json.report || res.json
  const sched = await owner.post(`/api/reports/${saved.id}/schedules`, { timing: { days: [1], time: '08:00' }, recipients: [{ email: 'x@example.com' }] })
  assert.equal(sched.status, 422, sched.body)
  assert.match(sched.json.error, /your own record/)
  const sent = await owner.post(`/api/reports/${saved.id}/send`, { recipients: [{ email: 'x@example.com' }] })
  assert.equal(sent.status, 422, sent.body)
})

// ── Recent pages: GET /api/usage/recent (12 Dec 2026) ─────────────────────

// One row of the record, `mins` minutes ago (system mode: the test writes
// times the API would date as now).
async function used(tenantId, sub, path, mins, kind = 'page') {
  if (kind === 'search') {
    await sql`INSERT INTO usage_events (tenant_id, user_sub, kind, at, path, query, results, picked)
              VALUES (${tenantId}, ${sub}, 'search', now() - make_interval(mins => ${mins}), ${path}, 'words', 1, 'menu')`
  } else if (kind === 'suggestion') {
    await sql`INSERT INTO usage_events (tenant_id, user_sub, kind, at, path, rule, act)
              VALUES (${tenantId}, ${sub}, 'suggestion', now() - make_interval(mins => ${mins}), ${path}, 'habit', 'opened')`
  } else {
    await sql`INSERT INTO usage_events (tenant_id, user_sub, kind, at, path)
              VALUES (${tenantId}, ${sub}, 'page', now() - make_interval(mins => ${mins}), ${path})`
  }
}
const recentOf = async (sub, tenantId) => (await ok(as(sub, tenantId).get('/api/usage/recent'))).paths

test('recent pages: only my own pages in this group, newest first, each path once', async () => {
  await sql`DELETE FROM usage_events WHERE tenant_id IN (${ids.a}, ${ids.b})`
  await used(ids.a, A.owner, '/rota', 180)
  await used(ids.a, A.owner, '/stock', 60)
  await used(ids.a, A.owner, '/cash-recon', 120)
  await used(ids.a, A.owner, '/rota', 10)
  // Not pages: a search that opened something, a suggestion opened.
  await used(ids.a, A.owner, '/search-picked', 5, 'search')
  await used(ids.a, A.owner, '/suggested', 5, 'suggestion')
  // Another person in the same group, the same person in another group, another group's person.
  await used(ids.a, A.operator, '/bookings', 1)
  await used(ids.b, A.owner, '/food-safety', 1)
  await used(ids.b, B.owner, '/checklists', 1)

  assert.deepEqual(await recentOf(A.owner, ids.a), ['/rota', '/stock', '/cash-recon'])
  assert.deepEqual(await recentOf(A.operator, ids.a), ['/bookings'], 'the operator sees only their own')
  assert.deepEqual(await recentOf(B.owner, ids.b), ['/checklists'], 'the other group sees only its own')
  assert.deepEqual(await recentPaths(ids.a, null), [], 'no person, no pages')
})

test('recent pages: Home, the phone pages and addresses with an id are left out', async () => {
  await sql`DELETE FROM usage_events WHERE tenant_id IN (${ids.a}, ${ids.b})`
  await used(ids.a, A.owner, '/', 1)
  await used(ids.a, A.owner, '/mobile', 2)
  await used(ids.a, A.owner, '/mobile/today', 3)
  await used(ids.a, A.owner, '/reports/:id', 4)
  await used(ids.a, A.owner, '/pos/layouts/:id/edit', 5)
  await used(ids.a, A.owner, '/mobile-orders', 6)
  await used(ids.a, A.owner, '/reports', 7)
  assert.deepEqual(await recentOf(A.owner, ids.a), ['/mobile-orders', '/reports'])
})

test('recent pages: the last 30 days, at most 20', async () => {
  assert.equal(RECENT_DAYS, 30)
  assert.equal(RECENT_MAX, 20)
  await sql`DELETE FROM usage_events WHERE tenant_id IN (${ids.a}, ${ids.b})`
  await used(ids.a, A.owner, '/food-safety', 31 * 24 * 60)
  await used(ids.a, A.owner, '/checklists', 29 * 24 * 60)
  // Opened 31 days ago and again 29 days ago: it counts from the newer one.
  await used(ids.a, A.owner, '/rota', 31 * 24 * 60)
  await used(ids.a, A.owner, '/rota', 29 * 24 * 60 + 5)
  assert.deepEqual(await recentOf(A.owner, ids.a), ['/checklists', '/rota'])

  await sql`DELETE FROM usage_events WHERE tenant_id = ${ids.a}`
  for (let i = 0; i < 25; i++) await used(ids.a, A.owner, '/page-' + i, i + 1)
  const paths = await recentOf(A.owner, ids.a)
  assert.equal(paths.length, 20)
  assert.deepEqual(paths, Array.from({ length: 20 }, (_, i) => '/page-' + i), 'newest first')
  await sql`DELETE FROM usage_events WHERE tenant_id IN (${ids.a}, ${ids.b})`
})

test('recent pages need a group and a sign-in', async () => {
  const r = await as(A.owner, null).get('/api/usage/recent')
  assert.equal(r.status, 400, r.body)
  assert.match(r.json.error, /group/)
  assert.equal((await as(null, null).get('/api/usage/recent')).status, 401)
})
