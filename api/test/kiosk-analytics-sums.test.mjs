// Kiosk analytics' overview, added up in the database over every visit
// (services/kioskVisitSql.js overviewSums()), against the rule it follows:
// aggregateJourneys() (shared/kioskJourney.js) over the same visits read one
// by one. Fixed days in October 2026, the clock change among them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { as, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { linkDevice } from './support/devices.mjs'
import { dice, madeUpVisit } from './support/kiosk-visits.mjs'
import { saveVisits } from '../src/services/kioskJourneySvc.js'
import { aggregateJourneys, SCREEN_LABELS } from '../../shared/kioskJourney.js'

const TZ = 'Europe/London'
const FROM = '2026-10-19', TO = '2026-10-31'
const uuid = n => '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
const DISHES = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [uuid(i), i === 11 ? null : 'Dish ' + i]))
let ids, owner, venue, kiosks, designs

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  venue = await ok(owner.post('/api/venues', { name: 'Ware', slug: 'ware', timezone: TZ }))
  designs = [await ok(owner.post('/api/pos/kiosk-designs', { name: 'Bright', settings: {} })), await ok(owner.post('/api/pos/kiosk-designs', { name: 'Calm', settings: {} }))]
  kiosks = [await linkDevice(owner, venue.id, { kind: 'kiosk', name: 'Kiosk 1', settings: {} }), await linkDevice(owner, venue.id, { kind: 'kiosk', name: 'Kiosk 2', settings: {} })]
  const d = dice(42)
  const visits = Array.from({ length: 420 }, () => ({ ...madeUpVisit(d, DISHES), design_id: d.pick([designs[0].id, designs[1].id, null]) }))
  let saved = 0
  for (const [i, k] of kiosks.entries()) {
    const r = await saveVisits({ id: k.device_id, tenant_id: ids.a, venue_id: venue.id }, visits.filter((_, j) => j % 3 % 2 === i))
    assert.deepEqual(r.refused, [])
    saved += r.saved
  }
  assert.equal(saved, 420)
  // A kiosk sends visits of the last 31 days only: moved to their days here,
  // about one an hour, so both hours that are 01:00 on 25 October have some.
  await sql`
    UPDATE kiosk_sessions s SET started_at = x.at, ended_at = x.at + s.duration_ms * interval '1 ms'
      FROM (SELECT id, '2026-10-19 02:00:00+00'::timestamptz + (row_number() OVER (ORDER BY id) * 41 % 420) * interval '43 minutes' AS at FROM kiosk_sessions WHERE tenant_id = ${ids.a}) x
     WHERE s.tenant_id = ${ids.a} AND s.id = x.id`
  // Some at the same moment, some from a kiosk removed since.
  await sql`UPDATE kiosk_sessions SET started_at = '2026-10-27 12:00:00+00' WHERE tenant_id = ${ids.a} AND started_at BETWEEN '2026-10-27 08:00:00+00' AND '2026-10-27 15:00:00+00'`
  await sql`UPDATE kiosk_sessions SET device_id = NULL WHERE tenant_id = ${ids.a} AND id IN (SELECT id FROM kiosk_sessions WHERE tenant_id = ${ids.a} ORDER BY id LIMIT 9)`
})
test.after(closeApp)

/** The visits of the days, newest first, one by one: what the overview used to be worked out from. */
const rowsOf = (from, to, { device = null, design = null } = {}) => sql`
  SELECT s.summary, s.outcome, s.duration_ms, s.total_pence, s.basket_value_pence, s.device_id, s.names,
         extract(hour FROM s.started_at AT TIME ZONE ${TZ})::int AS hour
    FROM kiosk_sessions s
   WHERE s.tenant_id = ${ids.a} AND s.venue_id = ${venue.id}
     AND (s.started_at AT TIME ZONE ${TZ})::date BETWEEN ${from}::date AND ${to}::date
     ${device ? sql`AND s.device_id = ${device}` : sql``} ${design ? sql`AND s.design_id = ${design}` : sql``}
   ORDER BY s.started_at DESC, s.id DESC`
const report = async (from, to, more = '') => (await ok(owner.get(`/api/pos/kiosk-analytics/venues/${venue.id}?from=${from}&to=${to}${more}`)))

test('every figure is what the visits come to one by one: all of them, by kiosk, by design, a day, the clock change', async () => {
  const all = await report(FROM, TO)
  const rows = await rowsOf(FROM, TO)
  assert.ok(rows.length > 400, rows.length + ' visits')
  assert.deepEqual(all.overview, aggregateJourneys(rows))
  // The made-up visits cover what the report has to add up.
  const o = all.overview
  assert.ok(Object.values(o.outcomes).every(n => n > 0), JSON.stringify(o.outcomes))
  assert.ok(o.funnel.every(f => f.sessions > 0), JSON.stringify(o.funnel))
  assert.ok(Object.values(o.cancels).every(n => n > 0), JSON.stringify(o.cancels))
  assert.deepEqual(o.screens.map(x => x.screen).sort(), Object.keys(SCREEN_LABELS).sort())
  assert.deepEqual(Object.keys(o.langs).sort(), ['en', 'es', 'fr'])
  assert.equal(o.items.length, 12)
  assert.equal(o.items.find(x => x.id === uuid(11)).name, null, 'a dish the kiosk had no name for')
  assert.ok(o.by_device.some(d => d.device_id === null), 'a removed kiosk')
  assert.equal(all.truncated, undefined, 'no visits left out')

  for (const k of kiosks) {
    const one = await report(FROM, TO, '&device_id=' + k.device_id)
    assert.deepEqual(one.overview, aggregateJourneys(await rowsOf(FROM, TO, { device: k.device_id })))
    assert.deepEqual(one.overview.by_device.map(d => d.device_id), [k.device_id])
  }
  for (const d of designs) {
    const one = await report(FROM, TO, '&design_id=' + d.id)
    assert.ok(one.overview.sessions > 50)
    assert.deepEqual(one.overview, aggregateJourneys(await rowsOf(FROM, TO, { design: d.id })))
  }
  // 25 October has 25 hours: both that are 01:00 on the clock count as hour 1.
  const change = (await report('2026-10-25', '2026-10-25')).overview
  const that = await rowsOf('2026-10-25', '2026-10-25')
  assert.deepEqual(change, aggregateJourneys(that))
  assert.ok(change.by_hour[1].sessions >= 2)
  assert.equal(change.by_hour.reduce((n, h) => n + h.sessions, 0), that.length)
  // The day where many started at the same moment, and days with none.
  assert.deepEqual((await report('2026-10-27', '2026-10-27')).overview, aggregateJourneys(await rowsOf('2026-10-27', '2026-10-27')))
  assert.deepEqual((await report('2026-01-01', '2026-01-02')).overview, aggregateJourneys([]))
})

test('a dish renamed since shows its newest name', async () => {
  const id = uuid(0)
  await sql`UPDATE kiosk_sessions SET names = names || ${sql.json({ [id]: 'Dish 0, renamed' })} WHERE tenant_id = ${ids.a} AND names ? ${id} AND started_at >= '2026-10-26'`
  const o = (await report(FROM, TO)).overview
  assert.equal(o.items.find(x => x.id === id).name, 'Dish 0, renamed')
  assert.deepEqual(o, aggregateJourneys(await rowsOf(FROM, TO)))
  assert.equal((await report(FROM, '2026-10-24')).overview.items.find(x => x.id === id).name, 'Dish 0')
})

test('a stored visit with a part of a dish doesn\'t stop the report', async () => {
  const [v] = await sql`SELECT id, summary FROM kiosk_sessions WHERE tenant_id = ${ids.a} AND summary->'items' ? ${uuid(1)} LIMIT 1`
  const broken = { ...v.summary, items: { ...v.summary.items, [uuid(1)]: { ...v.summary.items[uuid(1)], qty: 1.5, removed: 0.5 } } }
  await sql`UPDATE kiosk_sessions SET summary = ${sql.json(broken)} WHERE tenant_id = ${ids.a} AND id = ${v.id}`
  assert.deepEqual((await report(FROM, TO)).overview, aggregateJourneys(await rowsOf(FROM, TO)))
  await sql`UPDATE kiosk_sessions SET summary = ${sql.json(v.summary)} WHERE tenant_id = ${ids.a} AND id = ${v.id}`
})
