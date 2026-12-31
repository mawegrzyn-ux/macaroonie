// A venue for training (docs/PRACTICE_LOCATION.md 9; services/training.js): an
// ordinary venue whose figures are in a report, or a total of every venue,
// only when it is picked. Two venues sell; one is then marked for training.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { as, ok, sql, getApp, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { linkDevice } from './support/devices.mjs'
import { rowsOf, totalsRow, LEVELS } from './support/reports.mjs'
import { runReport, streamList, forgetReportResults } from '../src/reports/run.js'
import { venueTradingDay } from '../src/services/stockSvc.js'
import { addDays } from '../../shared/reports/period.js'

const TZ = 'Europe/London'
let ids, owner, ownerB, V, T, day, theirs
const mark = (id, on) => owner.patch('/api/venues/' + id, { is_training: on })

/** One closed check of `pence` on `day`, as the till stores it, and what it cost. */
async function sold(venueId, pence) {
  const [d] = await sql`
    INSERT INTO pos_days (tenant_id, venue_id, business_date, opened_at, closed_at)
    VALUES (${ids.a}, ${venueId}, ${day}, ${day + 'T09:00:00Z'}, ${day + 'T21:00:00Z'}) RETURNING id`
  const id = 'c-' + randomUUID()
  await sql`
    INSERT INTO pos_checks (id, tenant_id, venue_id, day_id, mode, status, opened_at, closed_at, subtotal, total, state, last_seq)
    VALUES (${id}, ${ids.a}, ${venueId}, ${d.id}, 'counter', 'closed', ${day + 'T12:00:00Z'}, ${day + 'T12:10:00Z'}, ${pence}, ${pence}, ${sql.json({ lines: [] })}, 1)`
  await sql`
    INSERT INTO pos_check_lines (id, tenant_id, venue_id, check_id, day_id, name, qty, gross, net, vat, status)
    VALUES (${'l-' + randomUUID()}, ${ids.a}, ${venueId}, ${id}, ${d.id}, 'Dish', 1, ${pence}, ${pence}, 0, 'sent')`
  await sql`
    INSERT INTO dish_cost_days (tenant_id, venue_id, day, channel, name, qty, sales_pence, net_pence, cost, uncosted_qty)
    VALUES (${ids.a}, ${venueId}, ${day}, 'till', 'Dish', 1, ${pence}, ${pence}, 1, 0)`
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  ownerB = as(B.owner, ids.b)
  V = (await ok(owner.post('/api/venues', { name: 'Ware', slug: 'tr-ware', timezone: TZ, currency: 'GBP' }))).id
  T = (await ok(owner.post('/api/venues', { name: 'Training kitchen', slug: 'tr-kitchen', timezone: TZ, currency: 'GBP' }))).id
  theirs = (await ok(ownerB.post('/api/venues', { name: 'Theirs', slug: 'tr-theirs', timezone: TZ, currency: 'GBP' }))).id
  day = addDays(venueTradingDay({ timezone: TZ }), -2)
  await sold(V, 1000)
  await sold(T, 700)
})
after(closeApp)

const byVenue = {
  subject: 'till.checks', kind: 'summary', rows: ['venue.name'], values: [{ measure: 'net_sales' }],
  params: [{ key: 'where', type: 'venues', label: 'Venues' }], filters: [{ field: 'venue', op: 'in', param: 'where' }],
}
/** The venues of a run of the report and its total: [['Ware'], 10]. */
async function run(given, spec = byVenue, opts = { fresh: true }) {
  const r = await runReport({ tenantId: ids.a, userKey: 'u-test', levels: LEVELS }, spec, given, opts)
  const rows = rowsOf(r)
  const [name, sales] = r.columns.map(c => c.key)
  assert.equal(rows.reduce((s, x) => s + x[sales], 0), totalsRow(r)[sales], 'the total is its rows')
  return { venues: rows.map(x => x[name]).sort(), total: totalsRow(r)[sales], notes: r.meta.notes }
}

test('an ordinary venue is in every total; marked for training it is in none that doesn\'t pick it, and the report says so', async () => {
  let r = await run()
  assert.deepEqual([r.venues, r.total], [['Training kitchen', 'Ware'], 17])
  assert.equal((await ok(owner.get('/api/venues'))).find(v => v.id === T).is_training, false)

  assert.equal((await ok(mark(T, true))).is_training, true)
  r = await run()
  assert.deepEqual([r.venues, r.total], [['Ware'], 10])
  assert.ok(r.notes.some(n => /Without Training kitchen, which is for training/.test(n)), JSON.stringify(r.notes))

  // Picked, by itself or with others, it is there, with nothing to say about it.
  r = await run({ where: [T] })
  assert.deepEqual([r.venues, r.total, r.notes.filter(n => /training/.test(n))], [['Training kitchen'], 7, []])
  r = await run({ where: [T, V] })
  assert.deepEqual([r.venues, r.total], [['Training kitchen', 'Ware'], 17])
  r = await run({ where: [V] })
  assert.deepEqual([r.venues, r.notes.filter(n => /training/.test(n))], [['Ware'], []])
  // A report made for it, by the venue or its name; and that report for every venue again.
  const its = { ...byVenue, params: [{ ...byVenue.params[0], default: [T] }] }
  assert.deepEqual([(await run({}, its)).venues, (await run({ where: 'all' }, its)).venues], [['Training kitchen'], ['Ware']])
  const named = op => run({}, { ...byVenue, params: [], filters: [{ field: 'venue.name', op, value: 'Training kitchen' }] })
  assert.deepEqual([(await named('is')).total, (await named('is_not')).total], [7, 10])
})

test('a kept result never crosses from one to the other, and a file leaves it out too', async () => {
  forgetReportResults()
  assert.equal((await run(undefined, byVenue, {})).total, 10)
  await ok(mark(T, false))
  assert.equal((await run(undefined, byVenue, {})).total, 17)
  await ok(mark(T, true))
  const list = { subject: 'till.checks', kind: 'list', rows: ['venue.name', 'net'], params: byVenue.params, filters: byVenue.filters }
  const names = async given => {
    const got = []
    await streamList({ tenantId: ids.a, userKey: 'u-test', levels: LEVELS }, list, given, { rows: rows => { got.push(...rows.map(x => x[0])) } })
    return got.sort()
  }
  assert.deepEqual([await names(), await names({ where: [T] })], [['Ware'], ['Training kitchen']])
})

test('through the reports page\'s own route', async () => {
  const go = params => ok(owner.post('/api/reports/starter:till_sales_by_day/run', { params }))
  const said = r => r.meta.notes.some(n => /Without Training kitchen/.test(n))
  const all = await go({ period: { relative: 'last_n_days', n: 7 } })
  assert.equal(said(all), true, JSON.stringify(all.meta.notes))
  const key = all.spec.params.find(x => x.type === 'venues').key
  assert.equal(said(await go({ [key]: [T] })), false)
})

test('the sales calendar and the margins of every venue leave it out and say so; asked for by name it is there', async () => {
  const sales = q => ok(owner.get(`/api/forecast/sales?from=${day}&to=${day}${q}`))
  const all = await sales('')
  assert.deepEqual([all.days[day].total_pence, Object.keys(all.days[day].venues)], [1000, [V]])
  assert.match(all.training_note, /Without Training kitchen/)
  const its = await sales('&venue_id=' + T)
  assert.deepEqual([its.days[day].total_pence, its.training_note], [700, null])

  const margins = q => ok(owner.get(`/api/menu-margins/sold?from=${day}&to=${day}${q}`))
  const [m, one] = [await margins(''), await margins('&venue_id=' + T)]
  assert.deepEqual([m.total.sales_pence, /Training kitchen/.test(m.training_note), one.total.sales_pence, one.training_note], [1000, true, 700, null])
  for (const url of ['/api/menu-margins/engineering?', '/api/recipes/coverage?']) {
    assert.match((await ok(owner.get(url))).training_note, /Training kitchen/, url)
    assert.equal((await ok(owner.get(url + 'venue_id=' + T))).training_note, null, url)
  }
})

test('Pepper knows it is for training, and says when its sales leave it out', async () => {
  const { makeContext } = await import('../src/ai/context.js')
  const { audienceTools } = await import('../src/ai/tools/index.js')
  const ctx = makeContext({
    app: await getApp(), channel: 'staff_chat', tenantId: ids.a, log: { info() {}, warn() {}, error() {} },
    auth: { authorization: 'Bearer test:' + A.owner }, principal: { sub: A.owner, email: 'o@test.local' }, actor: 'o@test.local',
  })
  const ask = (name, input) => audienceTools('staff').find(t => t.name === name).run(ctx, input)
  assert.deepEqual((await ask('list_venues', {})).venues.map(v => [v.name, !!v.training]), [['Training kitchen', true], ['Ware', false]])
  const all = await ask('sales_by_channel', { from: day, to: day })
  assert.match(all.without, /Training kitchen/)
  assert.equal((await ask('sales_by_channel', { from: day, to: day, venue: 'Training kitchen' })).without, undefined)
  assert.match((await ask('recipe_coverage', {})).without, /Training kitchen/)
})

test('it stays an ordinary venue: in the lists, and its till links; no practice copy is made of it', async () => {
  assert.ok((await ok(owner.get('/api/venues'))).some(v => v.id === T))
  assert.ok((await linkDevice(owner, T, { name: 'Training till' })).id)
  assert.equal((await ok(owner.get('/api/practice-location'))).venues.find(v => v.id === T).is_training, true)
  const r = await owner.post('/api/practice-location', { copy: T })
  assert.deepEqual([r.status, /for training already/.test(r.body)], [422, true])
  // A copy of an ordinary one isn't a training venue: it is a practice copy.
  const P = (await ok(owner.post('/api/practice-location', { copy: V }))).id
  assert.equal((await ok(owner.get('/api/venues', undefined, { 'x-practice-venue': P }))).find(v => v.id === P).is_training, false)
  assert.equal((await run()).total, 10, 'a copy in the group changes nothing')
})

test('with every venue for training there is nothing else to show, so nothing is left out', async () => {
  await ok(mark(V, true))
  const r = await run()
  assert.deepEqual([r.total, r.notes.filter(n => /training/.test(n))], [17, []])
  await ok(mark(V, false))
})

test('only someone who changes venues marks one, and never another group\'s', async () => {
  assert.equal((await as(A.viewer, ids.a).patch('/api/venues/' + T, { is_training: false })).status, 403)
  assert.equal((await ownerB.patch('/api/venues/' + T, { is_training: false })).status, 404)
  assert.equal((await mark(theirs, true)).status, 404)
  assert.equal((await sql`SELECT is_training FROM venues WHERE id = ${T}`)[0].is_training, true)
  // Someone limited to certain venues can't change what everybody's reports hold.
  const role = await ok(owner.post('/api/access/roles', { key: 'keeper', label: 'Keeper', permissions: { venues: 'manage' } }))
  const [u] = await sql`INSERT INTO users (tenant_id, email, role, custom_role_id, auth0_user_id) VALUES (${ids.a}, 'keeper@test.local', 'operator', ${role.id}, 'a-keeper') RETURNING id`
  const keeper = as('a-keeper', ids.a)
  assert.equal((await keeper.patch('/api/venues/' + T, { is_training: true })).status, 200)
  await ok(owner.put(`/api/team/${u.id}/venues`, { venue_ids: [T], stock: {} }))
  assert.equal((await keeper.patch('/api/venues/' + T, { is_training: false })).status, 403)
})
