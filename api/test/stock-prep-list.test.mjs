// Today's prep and thaw list (migration 451, docs/PROCESS_FLOWS.md step 8): how
// much to have ready set by Manage, for the group and for one venue; the list
// worked out from the containers logged, a station at a time; a line done by
// logging it; a typed count, for its day only; Today's card; a merged item's
// level moved; a station taken away; permissions, venues and groups.
// The trading day here starts at midnight, and every time it has to be ready by
// is 23:59, so that nothing depends on the hour the tests run at.
import test from 'node:test'
import assert from 'node:assert/strict'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')

let ids, owner, operator, viewer, bOwner, soho, leeds, bVenue, thighs, oldThighs, mayo, box, prep, freezer
const every = n => [n, n, n, n, n, n, n]
const list = (who = owner, venue = soho) => ok(who.get(`/api/stock/venues/${venue}/prep-list`))
const line = async (name, venue = soho) => (await list(owner, venue)).lines.find(l => l.name === name)
const log = (body, venue = soho) => ok(owner.post(`/api/stock/venues/${venue}/ready`, body), 201)
const add = (body, who = owner) => who.post('/api/stock/prep-levels', body)
const count = (id, body, who = owner, venue = soho) => who.put(`/api/stock/venues/${venue}/prep-list/${id}/count`, body)
const mayoLevel = () => ({ recipe_id: mayo.id, state: 'made', station_id: prep, amounts: every(3), need_at: '23:59', each_qty: 2, each_unit: 'l' })
const thighLevel = () => ({ item_id: thighs.id, state: 'thawed', station_id: freezer, amounts: every(4), need_at: '23:59' })
let mayoId, thighId

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); viewer = as(A.viewer, ids.a); bOwner = as(B.owner, ids.b)
  const venue = (who, name) => ok(who.post('/api/venues', { name, slug: name.toLowerCase() + '-prep', timezone: 'Europe/London', currency: 'GBP' }))
  soho = (await venue(owner, 'Soho')).id; leeds = (await venue(owner, 'Leeds')).id; bVenue = (await venue(bOwner, 'Away')).id
  await sql`INSERT INTO pos_settings (tenant_id, venue_id, day_starts_at) SELECT ${ids.a}, x, '00:00' FROM unnest(${[soho, leeds]}::uuid[]) x ON CONFLICT (venue_id) DO UPDATE SET day_starts_at = '00:00'`
  const item = (name, more = {}) => ok(owner.post('/api/inventory/items', { name, base_unit: 'g', ...more }))
  thighs = await item('Chicken thighs', { storage: 'frozen' }); oldThighs = await item('Chicken thighs (old)', { storage: 'frozen' })
  box = await item('Burger box', { base_unit: 'each' }); await ok(owner.patch('/api/inventory/items/' + box.id, { not_food: true }))
  mayo = await ok(owner.post('/api/recipes', { name: 'Lemon mayo', kind: 'prep', status: 'live', yield_qty: 4, yield_unit: 'l', shelf_life_hours: 72, lines: [{ item_id: thighs.id, qty: 1, unit: 'kg' }] }), 201)
  const { stations, version } = await ok(owner.get('/api/work/stations'))
  const saved = await ok(owner.put('/api/work/stations', { version, stations: [{ name: 'Freezer', type: 'store', colour: 'blue' }, { name: 'Prep', type: 'work', colour: 'violet' }] }))
  freezer = saved.stations.find(s => s.name === 'Freezer').id; prep = saved.stations.find(s => s.name === 'Prep').id
  assert.equal(stations.length >= 0, true)
})
test.after(async () => { await closeApp() })

test('a level is the group\'s, set by Manage; a thing in a state has one', async () => {
  assert.equal((await add(mayoLevel(), operator)).status, 403)
  assert.equal((await add(mayoLevel(), viewer)).status, 403)
  mayoId = (await ok(add(mayoLevel()), 201)).id
  thighId = (await ok(add(thighLevel()), 201)).id
  const twice = await add(mayoLevel())
  assert.equal(twice.status, 409); assert.match(twice.json.error, /on the list already/)
  for (const [body, code, says] of [
    [{ ...mayoLevel(), amounts: [1, 2] }, 400, null],
    [{ ...mayoLevel(), state: 'opened', each_qty: 0.0004 }, 400, null],
    [{ ...thighLevel(), state: 'made' }, 422, /bought, not made/],
    [{ ...mayoLevel(), state: 'opened', each_unit: 'kg' }, 422, /isn't measured in kg/],
    [{ ...mayoLevel(), state: 'opened', each_unit: null }, 422, /with its unit/],
    [{ ...mayoLevel(), state: 'opened', days_before: 9 }, 422, /3 days before/],
    [{ ...thighLevel(), item_id: box.id }, 422, /not food/],
    [{ ...thighLevel(), state: 'cut', station_id: mayo.id }, 422, /station isn't there/],
    [{ state: 'cut', amounts: every(1), need_at: '11:00' }, 422, /Pick an item or a prep recipe/],
  ]) {
    const r = await add(body)
    assert.equal(r.status, code, JSON.stringify(body) + ' ' + JSON.stringify(r.json))
    if (says) assert.match(r.json.error, says)
  }
  const got = await ok(viewer.get(`/api/stock/venues/${soho}/prep-levels`))
  assert.deepEqual(got.levels.map(l => [l.name, l.station, l.amounts, l.need_at, l.own_amounts]), [['Chicken thighs', 'Freezer', every(4), '23:59', null], ['Lemon mayo', 'Prep', every(3), '23:59', null]])
  assert.equal(got.can_manage, false)
  assert.equal(got.things.some(t => t.name === 'Burger box'), false)
})

test('the list, by station: what is wanted, what is there, what is left; logging it does the line', async () => {
  const first = await list(viewer)
  assert.deepEqual(first.lines.map(l => [l.station, l.name, l.wanted, l.there, l.make, l.make_batches]), [['Freezer', 'Chicken thighs', 4, 0, 4, null], ['Prep', 'Lemon mayo', 3, 0, 4, 2]], 'three tubs of 2 l need two batches of 4 l')
  assert.equal(first.can_log, false)
  await log({ recipe_id: mayo.id, state: 'made', containers: 1, holds_qty: 2, holds_unit: 'l' })
  assert.deepEqual([(await line('Lemon mayo')).there, (await line('Lemon mayo')).make], [1, 2])
  const { rows } = await log({ recipe_id: mayo.id, state: 'made', containers: 2, holds_qty: 2000, holds_unit: 'ml' })
  const done = await line('Lemon mayo')
  assert.deepEqual([done.there, done.make, done.key], [3, 0, 'done'])
  await ok(owner.post(`/api/stock/venues/${soho}/ready/end`, { ids: [rows[0].id], how: 'thrown' }))
  assert.equal((await line('Lemon mayo')).make, 2)
  assert.equal((await line('Lemon mayo', leeds)).there, 0, 'another venue has its own kitchen')
})

test('thawing with no time said is for somebody to check, never done', async () => {
  const before = await ok(viewer.get(`/api/stock/venues/${leeds}/prep-levels`))
  assert.deepEqual(before.waits, [])
  assert.equal((await line('Chicken thighs', leeds)).wait_unknown, true)
  const { rows } = await log({ item_id: thighs.id, state: 'thawed', containers: 4 }, leeds)
  const l = await line('Chicken thighs', leeds)
  assert.deepEqual([l.key, l.make, l.wait_unknown], ['check', 0, true])
  await ok(owner.post(`/api/stock/venues/${leeds}/ready/end`, { ids: rows.map(r => r.id), how: 'thrown' }))
})

test('food that thaws for a day is for tomorrow', async () => {
  await ok(owner.put('/api/stock/keeps', { item_id: thighs.id, state: 'thawed', ready_after_mins: 1440, keeps_mins: 2880, counted_from: 'ready', top_up: 'never' }))
  const l = await line('Chicken thighs')
  const { day } = await list()
  assert.equal(l.ahead, 1); assert.equal(Date.parse(l.day) - Date.parse(day), 86400_000); assert.equal(l.wait_mins, 1440)
  await log({ item_id: thighs.id, state: 'thawed', containers: 4 })
  const after = await line('Chicken thighs')
  assert.deepEqual([after.there, after.key], [4, 'done'])
  assert.deepEqual((await ok(viewer.get(`/api/stock/venues/${soho}/prep-levels`))).waits, [{ id: thighs.id, state: 'thawed', mins: 1440 }])
})

test('closed tomorrow: what the day after needs is taken out today', async () => {
  const { day } = await list(owner, leeds)
  const plus = n => new Date(Date.parse(day) + n * 86400_000).toISOString().slice(0, 10)
  for (let dow = 0; dow < 7; dow++) await ok(owner.put(`/api/venues/${leeds}/schedule/template/${dow}`, { is_open: true }))
  // Kept a day longer, so that what is taken out at any hour of today is still good at 23:59 of the day after tomorrow.
  const keep = keeps_mins => ok(owner.put('/api/stock/keeps', { item_id: thighs.id, state: 'thawed', ready_after_mins: 1440, keeps_mins, counted_from: 'ready', top_up: 'never' }))
  await keep(4320)
  const closure = await ok(owner.post(`/api/venues/${leeds}/schedule/exceptions`, { name: 'Closed', date_from: plus(1), date_to: plus(1), is_closed: true }))
  const l = await line('Chicken thighs', leeds)
  assert.deepEqual([l.day, l.ahead, l.make], [plus(2), 2, 4])
  assert.equal((await count(thighId, { day: plus(2), left: 4 }, operator, leeds)).json.lines.find(x => x.level_id === thighId).key, 'done')
  await ok(count(thighId, { day: plus(2), left: null }, operator, leeds))
  await ok(owner.delete(`/api/venues/${leeds}/schedule/exceptions/${closure.id}`))
  assert.equal((await line('Chicken thighs', leeds)).day, plus(1))
  await keep(2880)
})

test('a kitchen that never taps Used still has its own containers counted', async () => {
  // More rows than the kitchen's own list shows (500), all with a use-by before the mayo's.
  await sql`INSERT INTO work_ready (tenant_id, venue_id, log_id, item_id, name, state, started_at, day, use_by, made_by, contains, may_contain, allergens_known)
            SELECT ${ids.a}, ${soho}, gen_random_uuid(), ${oldThighs.id}, 'Old', 'opened', now() - interval '1 hour', current_date, now() + interval '1 minute', 'x', '{}', '{}', false FROM generate_series(1, 520)`
  const there = (await line('Lemon mayo')).there
  assert.ok(there > 0, 'the mayo is still seen: ' + there)
  await sql`DELETE FROM work_ready WHERE item_id = ${oldThighs.id}`
})

test('a venue\'s own amounts stand in for the group\'s there, and go again', async () => {
  const own = `/api/stock/venues/${leeds}/prep-levels/${mayoId}`
  assert.equal((await operator.put(own, { amounts: every(5), need_at: '23:58' })).status, 403)
  const l = await ok(owner.put(own, { amounts: every(5), need_at: '23:58' }))
  assert.deepEqual([l.own_amounts, l.own_need_at, l.amounts], [every(5), '23:58', every(3)])
  assert.equal((await line('Lemon mayo', leeds)).wanted, 5)
  assert.equal((await line('Lemon mayo')).wanted, 3)
  await ok(owner.put('/api/stock/prep-levels/' + mayoId, { ...mayoLevel(), amounts: every(2) }))
  assert.equal((await line('Lemon mayo', leeds)).wanted, 5, 'a change for the group leaves the venue\'s own')
  await ok(owner.put(own, { amounts: every(0), need_at: '23:58' }))
  assert.equal(await line('Lemon mayo', leeds), undefined, 'none there')
  await ok(owner.delete(own))
  assert.equal((await line('Lemon mayo', leeds)).wanted, 2)
  await ok(owner.put('/api/stock/prep-levels/' + mayoId, mayoLevel()))
})

test('a typed count is what is there, for its day, with what is logged since', async () => {
  const { day } = await line('Lemon mayo')
  assert.equal((await count(mayoId, { day, left: 1 }, viewer)).status, 403)
  const l = (await ok(count(mayoId, { day, left: 0.5 }, operator))).lines.find(x => x.level_id === mayoId)
  assert.deepEqual([l.there, l.from, l.make], [0.5, 'count', 4], 'two and a half tubs are two batches')
  assert.ok(l.counted_by)
  await log({ recipe_id: mayo.id, state: 'made', containers: 2 })
  assert.equal((await line('Lemon mayo')).there, 2.5)
  const other = new Date(Date.parse(day) + 86400_000).toISOString().slice(0, 10)
  assert.equal((await count(mayoId, { day: other, left: 1 })).json.error, 'The list has moved on since you opened it: look again')
  assert.equal((await ok(count(mayoId, { day, left: null }))).lines.find(x => x.level_id === mayoId).from, 'labels')
  assert.equal((await count(mayoId, { day, left: -1 })).status, 400)
})

test('a shared tablet changes the amounts and the count of its own venue only', async () => {
  const { DEVICE_HEADER, ACT_HEADER } = await import('../src/middleware/sharedDevice.js')
  const admin = as(A.admin, ids.a)
  await ok(admin.put('/api/shared-devices/my-pin', { pin: '5928' }))
  const device = await ok(owner.post('/api/shared-devices', { venue_id: leeds, name: 'Leeds kitchen tablet' }))
  const [row] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.admin}`
  const on = act => ({ [DEVICE_HEADER]: device.token, ...(act ? { [ACT_HEADER]: act } : {}) })
  const there = on((await ok(owner.post('/api/shared-devices/act', { person: 'user:' + row.id, pin: '5928' }, on()))).token)
  const own = venue => `/api/stock/venues/${venue}/prep-levels/${mayoId}`
  try {
    assert.equal((await owner.put(own(soho), { amounts: every(9), need_at: '23:58' }, there)).status, 403)
    assert.equal((await owner.delete(own(soho), undefined, there)).status, 403)
    const { day } = await line('Lemon mayo')
    assert.equal((await owner.put(`/api/stock/venues/${soho}/prep-list/${mayoId}/count`, { day, left: 1 }, there)).status, 403)
    await ok(owner.put(own(leeds), { amounts: every(9), need_at: '23:58' }, there))
    await ok(owner.delete(own(leeds)))
  } finally { await ok(owner.delete('/api/shared-devices/' + device.device.id)) }
})

test('Today shows what is left, for whoever can log it', async () => {
  const card = async who => (await ok(who.get('/api/ops/today?venue_id=' + leeds))).tasks.find(t => t.kind === 'prep_to_do')
  const t = await card(owner)
  assert.equal(t.title, '2 things to prep or take out'); assert.equal(t.detail, 'Chicken thighs, Lemon mayo')
  assert.equal(t.action.path, '/stock?tab=prep&venue=' + leeds)
  assert.equal(await card(viewer), undefined)
  const now = await ok(owner.get(`/api/stock/venues/${leeds}/today?date=2027-01-08`))
  assert.deepEqual([now.prep.todo, now.prep.done], [2, 0])
})

test('a merged item\'s level moves to the one kept, unless that one has its own', async () => {
  await ok(add({ ...thighLevel(), item_id: oldThighs.id }), 201)
  await ok(add({ ...thighLevel(), item_id: oldThighs.id, state: 'cut', amounts: every(1) }), 201)
  const merge = more => ok(owner.post(`/api/inventory/items/${thighs.id}/merge`, { from_item_id: oldThighs.id, ...more }))
  const { stamp } = await merge({ dry_run: true })
  await merge({ stamp })
  const rows = await sql`SELECT state, amounts FROM work_levels WHERE item_id = ${thighs.id} ORDER BY state`
  assert.deepEqual(rows.map(r => [r.state, r.amounts[0]]), [['cut', 1], ['thawed', 4]])
  assert.equal((await sql`SELECT 1 FROM work_levels WHERE item_id = ${oldThighs.id}`).length, 0)
})

test('a station taken away leaves its things on the list, under no station', async () => {
  const { version } = await ok(owner.get('/api/work/stations'))
  await ok(owner.put('/api/work/stations', { version, stations: [{ id: prep, name: 'Prep', type: 'work', colour: 'violet' }] }))
  const l = await line('Chicken thighs')
  assert.equal(l.station, null)
  assert.equal((await list()).lines.at(-1).station, null, 'last')
})

test('a thing switched off leaves the list, and a level can be taken away', async () => {
  await ok(owner.patch('/api/inventory/items/' + thighs.id, { is_active: false }))
  assert.equal(await line('Chicken thighs'), undefined)
  assert.equal((await operator.delete('/api/stock/prep-levels/' + thighId)).status, 403)
  await ok(owner.delete('/api/stock/prep-levels/' + thighId), 204)
  assert.equal((await owner.delete('/api/stock/prep-levels/' + thighId)).status, 404)
})

test('another group sees and changes nothing of it', async () => {
  assert.equal((await bOwner.get(`/api/stock/venues/${soho}/prep-list`)).status, 404)
  assert.equal((await count(mayoId, { day: '2027-01-08', left: 1 }, bOwner, bVenue)).status, 404)
  assert.equal((await bOwner.put('/api/stock/prep-levels/' + mayoId, mayoLevel())).status, 404)
  assert.equal((await bOwner.put(`/api/stock/venues/${bVenue}/prep-levels/${mayoId}`, { amounts: every(1), need_at: '11:00' })).status, 404)
  assert.equal((await bOwner.delete('/api/stock/prep-levels/' + mayoId)).status, 404)
  assert.deepEqual((await list(bOwner, bVenue)).lines, [])
  assert.equal((await add({ ...mayoLevel(), state: 'opened' }, bOwner)).status, 404)
})
