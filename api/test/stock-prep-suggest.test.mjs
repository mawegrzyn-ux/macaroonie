// What sales suggest to have ready (docs/PROCESS_FLOWS.md step 9): four weeks of
// what sales took of an item, or of a prep recipe kept as stock, turned into the
// containers of its level, for each weekday and each day ahead; what stops it; a
// day closed once; the suggestion never changes what is wanted; who may read it.
//
// Nothing here depends on the day or the hour: the history is written relative
// to the trading day the API says it is, a figure of its own for each weekday.
import test from 'node:test'
import assert from 'node:assert/strict'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { weekdayOf, addDays } = await import('../../shared/procurement.js')
const { historyDays } = await import('../../shared/forecast.js')
const { mondayOf } = await import('../../shared/reports/period.js')

let ids, owner, viewer, bOwner, soho, leeds, bVenue, today, level, kept
const every = n => Array(7).fill(n)
const byWeekday = f => Array.from({ length: 7 }, (_, d) => f(d))
const suggested = (who = owner, venue = soho) => ok(who.get(`/api/stock/venues/${venue}/prep-levels/suggested`)).then(r => Object.fromEntries(r.levels.map(l => [l.level_id, l])))

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); viewer = as(A.viewer, ids.a); bOwner = as(B.owner, ids.b)
  const venue = (who, name) => ok(who.post('/api/venues', { name, slug: name.toLowerCase() + '-psug', timezone: 'Europe/London', currency: 'GBP' }))
  soho = (await venue(owner, 'Soho')).id; leeds = (await venue(owner, 'Leeds')).id; bVenue = (await venue(bOwner, 'Away')).id
  const item = (name, more = {}) => ok(owner.post('/api/inventory/items', { name, base_unit: 'g', ...more }))
  const thighs = await item('Chicken thighs', { storage: 'frozen' }), fish = await item('Fish fillets', { storage: 'frozen' }), buns = await item('Burger buns', { base_unit: 'each' })
  const recipe = (name, yield_unit, item_id) => ok(owner.post('/api/recipes', { name, kind: 'prep', status: 'live', yield_qty: 4, yield_unit, shelf_life_hours: 72, lines: [{ item_id, qty: 1, unit: 'kg' }] }), 201)
  const mayo = await recipe('Lemon mayo', 'l', fish.id), slaw = await recipe('Slaw', 'kg', fish.id)
  await ok(owner.put('/api/stock/production/recipes/' + mayo.id, { keep: true }))
  ;[{ item_id: kept }] = await sql`UPDATE stock_batches SET held_from = now() - interval '40 days' WHERE recipe_id = ${mayo.id} RETURNING item_id`
  const add = async body => (await ok(owner.post('/api/stock/prep-levels', { amounts: every(4), need_at: '23:59', ...body }), 201)).id
  level = {
    thighs: await add({ item_id: thighs.id, state: 'thawed', each_qty: 2.5, each_unit: 'kg' }),
    buns: await add({ item_id: buns.id, state: 'out', each_qty: 12, each_unit: 'each' }),
    mayo: await add({ recipe_id: mayo.id, state: 'made', each_qty: 2, each_unit: 'l' }),
    slaw: await add({ recipe_id: slaw.id, state: 'made', each_qty: 2, each_unit: 'kg' }),
    fish: await add({ item_id: fish.id, state: 'thawed', each_qty: 1, each_unit: 'kg' }),
    opened: await add({ item_id: thighs.id, state: 'opened' }),
  }
  today = (await ok(owner.get(`/api/stock/venues/${soho}/usage`))).today
  for (const d of historyDays(today)) {
    await sql`INSERT INTO stock_usage_marks (tenant_id, venue_id, day, fingerprint, lines) VALUES (${ids.a}, ${soho}, ${d}::date, '{}', 1)`
    const n = weekdayOf(d) + 1
    for (const [id, qty] of [[thighs.id, 5000 * n], [buns.id, 30], [kept, 1000 * n]]) {
      await sql`INSERT INTO stock_usage_days (tenant_id, venue_id, day, item_id, qty_base, at) VALUES (${ids.a}, ${soho}, ${d}::date, ${id}, ${qty}, ${d + 'T12:00:00Z'})`
    }
  }
})
test.after(async () => { await closeApp() })

test('each weekday in the level\'s own containers, for an item and for a prep recipe kept as stock', async () => {
  const s = await suggested(viewer)
  assert.equal(Object.keys(s).length, 6)
  assert.deepEqual(s[level.thighs].week, byWeekday(d => 2 * (d + 1)), '5 kg more each weekday, in trays of 2.5 kg')
  assert.deepEqual(s[level.buns].week, every(3), '30 buns are two boxes of 12 and a half')
  assert.deepEqual(s[level.mayo].week, byWeekday(d => Math.ceil((d + 1) / 2)), 'its own item is what sales took')
  const days = Object.keys(s[level.thighs].days).sort()
  assert.deepEqual([days[0], days.at(-1)], [today, addDays(mondayOf(today), 13)], 'to the end of next week, which the nightly forecast has')
  assert.ok(days.length >= 8 && days.length <= 14)
  assert.deepEqual([s[level.thighs].each_qty, s[level.thighs].each_unit], [2.5, 'kg'], 'the size it was worked out for')
  for (const d of days) assert.equal(s[level.thighs].days[d], 2 * (weekdayOf(d) + 1), d)
})

test('what stops it is said, and another venue\'s sales say nothing', async () => {
  const s = await suggested()
  assert.deepEqual([s[level.opened].why, s[level.slaw].why, s[level.fish].why], ['size', 'not_kept', 'no_sales'])
  assert.deepEqual([s[level.fish].week, s[level.fish].days], [null, {}])
  const there = await suggested(owner, leeds)
  assert.equal(there[level.thighs].why, 'no_sales')
})

test('it changes nothing: what is wanted is what was typed', async () => {
  const { lines } = await ok(owner.get(`/api/stock/venues/${soho}/prep-list`))
  assert.ok(lines.length > 0)
  for (const l of lines) assert.equal(l.wanted, 4, l.name)
})

test('a batch kept lately: the weekdays since it was kept, and no others; kept today, nothing yet', async () => {
  const held = ago => sql`UPDATE stock_batches SET held_from = now() - ${ago + ' days'}::interval WHERE item_id = ${kept}`
  await held(3)
  const { week, days } = (await suggested())[level.mayo]
  // Its own from the first whole day after it was kept: the last two days.
  const known = [1, 2].map(n => weekdayOf(addDays(today, -n)))
  for (let d = 0; d < 7; d++) assert.equal(week[d], known.includes(d) ? Math.ceil((d + 1) / 2) : null, 'weekday ' + d)
  assert.ok(Object.values(days).every(n => n > 0))
  await held(0)
  const now = (await suggested())[level.mayo]
  assert.deepEqual([now.why, now.week], ['kept_lately', null], 'not that sales used none in four weeks')
  await held(40)
})

test('closed for the whole time ahead, the usual week is still known', async () => {
  for (let dow = 0; dow < 7; dow++) await ok(owner.put(`/api/venues/${soho}/schedule/template/${dow}`, { is_open: true }))
  const closure = await ok(owner.post(`/api/venues/${soho}/schedule/exceptions`, { name: 'Holiday', date_from: today, date_to: addDays(today, 20), is_closed: true }))
  const s = (await suggested())[level.thighs]
  assert.deepEqual([s.week, s.days], [byWeekday(d => 2 * (d + 1)), {}])
  await ok(owner.delete(`/api/venues/${soho}/schedule/exceptions/${closure.id}`))
})

test('a day closed once has no figure, and its weekday keeps one', async () => {
  const shut = addDays(today, 2)
  const closure = await ok(owner.post(`/api/venues/${soho}/schedule/exceptions`, { name: 'Closed', date_from: shut, date_to: shut, is_closed: true }))
  const s = (await suggested())[level.thighs]
  assert.equal(shut in s.days, false)
  assert.equal(s.week[weekdayOf(shut)], 2 * (weekdayOf(shut) + 1))
  await ok(owner.delete(`/api/venues/${soho}/schedule/exceptions/${closure.id}`))
})

test('another group\'s venue is refused, and its own has none of this', async () => {
  assert.equal((await bOwner.get(`/api/stock/venues/${soho}/prep-levels/suggested`)).status, 404)
  assert.equal((await owner.get(`/api/stock/venues/${bVenue}/prep-levels/suggested`)).status, 404)
  assert.deepEqual(await suggested(bOwner, bVenue), {})
})
