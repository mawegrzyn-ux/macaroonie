// A person's own reminders (migration 453, services/reminders.js): set, read,
// changed, put off, ticked off, deleted and put back by their own person and
// nobody else, whoever asks; the minute job (each sent once, to the person's own
// devices, never a shared one's); a shared device (the person switched in, never
// its account); a guest's erasure; a deleted or stopped login; the clean-up. The
// rules themselves are worked through in shared/test/reminders.test.mjs.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { DEVICE_HEADER, ACT_HEADER } from '../src/middleware/sharedDevice.js'
import { pushSenders } from '../src/services/notices.js'
import { addReminder, listReminders, patchReminder, laterFor, doneFor, removeReminder, stepBack, sweepReminders, cleanUpReminders } from '../src/services/reminders.js'
import { eraseFromAi, withoutPhones } from '../src/ai/erase.js'
import { withTenant } from '../src/config/db.js'
import { clock, momentOf } from '../../shared/reminders.js'

const quiet = { info() {}, warn() {}, error() {}, debug() {} }
const L = 'Europe/London'
const t = (day, time) => momentOf(day, time, L)
const at = v => { const c = clock(v, L); return c.date + ' ' + c.time }
const DAY = '2027-06-14'   // a Monday, far from the clock changes; `now` is given throughout
const noon = t(DAY, '12:00')
let ids, owner, operator, viewer, other, V, sent

const webToken = n => ({ endpoint: 'https://push.example.invalid/' + n, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } })
const set = (b, sub = A.owner, now = noon) => addReminder(ids.a, sub, { words: 'Ring the gas man', date: DAY, time: '17:00', ...b }, now)
const mine = async (sub = A.owner, now = noon) => (await listReminders(ids.a, sub, { now })).reminders
const sweep = now => { sent.length = 0; return sweepReminders(quiet, { now }) }
const soon = () => { const c = clock(new Date(Date.now() + 2 * 86400_000), L); return { date: c.date, time: '17:00' } }

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); viewer = as(A.viewer, ids.a); other = as(B.owner, ids.b)
  V = await ok(owner.post('/api/venues', { name: 'Zql First', slug: 'zql-first', timezone: L }))
  sent = []
  pushSenders.web = async (token, payload) => {
    const { endpoint } = JSON.parse(token)
    sent.push({ to: endpoint.split('/').pop(), ...payload })
    return endpoint.endsWith('/gone') ? { ok: false, gone: true, error: 'Gone' } : endpoint.endsWith('/bad') ? { ok: false, gone: false, error: 'No' } : { ok: true }
  }
})
after(closeApp)
const clear = () => sql`DELETE FROM reminders`

test('the routes: set, read, changed, put off, ticked off, deleted and put back', async () => {
  const day = soon()
  const made = await owner.post('/api/reminders', { words: ' Ring the\n gas man ', ...day, venue_id: V.id })
  assert.equal(made.status, 201)
  const r = made.json
  assert.deepEqual([r.words, r.date, r.time, r.timezone, r.repeat, r.due, r.version], ['Ring the gas man', day.date, '17:00', L, null, false, 1])
  const list = await ok(owner.get('/api/reminders'))
  assert.deepEqual(list.reminders.map(x => x.id), [r.id])
  assert.equal(list.timezone, L)
  assert.deepEqual(list.reaches, { devices: 0, why: 'none', quiet_from: null, quiet_to: null })
  const words = await ok(owner.patch('/api/reminders/' + r.id, { words: 'Ring the plumber' }))
  assert.deepEqual([words.words, words.at, words.version], ['Ring the plumber', r.at, 2])
  const later = await ok(owner.post(`/api/reminders/${r.id}/later`, { at: r.at, minutes: 60 }))
  assert.equal(later.time, '18:00', 'an hour after its own time, as it is still to come')
  const back = await ok(owner.post(`/api/reminders/${r.id}/back`, { version: later.version }))
  assert.equal(back.time, '17:00')
  assert.equal((await owner.post(`/api/reminders/${r.id}/back`, { version: back.version })).status, 409, 'one step back, not two')
  const done = await ok(owner.post(`/api/reminders/${r.id}/done`, { at: r.at }))
  assert.equal(done.done, true)
  assert.deepEqual((await ok(owner.get('/api/reminders'))).reminders, [])
  assert.equal((await owner.patch('/api/reminders/' + r.id, { words: 'x' })).status, 404, 'one ticked off is over')
  for (const [path, body] of [['done', { at: r.at }], ['later', { at: r.at, minutes: 5 }]]) {
    const again = await ok(owner.post(`/api/reminders/${r.id}/${path}`, body))
    assert.deepEqual([again.moved_on, again.done, again.version], [true, true, done.version], path + ' on one ticked elsewhere changes nothing')
  }
  await ok(owner.post(`/api/reminders/${r.id}/back`, { version: done.version }))
  const gone = await ok(owner.delete('/api/reminders/' + r.id))
  assert.equal(gone.removed, true)
  assert.equal((await owner.delete('/api/reminders/' + r.id)).status, 404)
  assert.equal((await ok(owner.post(`/api/reminders/${r.id}/back`, { version: gone.version }))).removed, false)
  // What is refused, each with its reason.
  const bad = async (b, re, status = 422) => { const x = await owner.post('/api/reminders', b); assert.ok([status, 400].includes(x.status), JSON.stringify(x.json)); assert.match(JSON.stringify(x.json), re) }
  await bad({ words: 'x', date: '2020-01-01', time: '17:00' }, /gone by/)
  await bad({ words: ' ', ...day }, /Say what/)
  await bad({ words: 'x'.repeat(201), ...day }, /under 200/)
  await bad({ words: 'x', date: '2027-02-30', time: '17:00' }, /no such day/)
  await bad({ words: 'x', date: day.date }, /time/)
  await bad({ words: 'x', time: '17:00' }, /Pick a day/)
  await bad({ words: 'x', time: '17:00', repeat: { every: 'week', days: [] } }, /at least one day/)
  assert.equal((await owner.patch('/api/reminders/' + r.id, {})).status, 400)
  assert.equal((await owner.post(`/api/reminders/${r.id}/later`, { minutes: 5, tomorrow: true })).status, 400)
  assert.equal((await owner.patch('/api/reminders/nonsense', { words: 'x' })).status, 404)
  assert.equal((await owner.post('/api/reminders', { words: 'x', ...day, venue_id: (await ok(other.post('/api/venues', { name: 'B', slug: 'b-one', timezone: L }))).id })).status >= 400, true, 'another group\'s venue')
  await clear()
})

test('private: nobody else in the group finds one, nor another group', async () => {
  const r = await ok(operator.post('/api/reminders', { words: 'See the solicitor', ...soon() }))
  for (const who of [owner, viewer, other, as(PLATFORM, ids.a)]) {
    assert.deepEqual((await ok(who.get('/api/reminders'))).reminders, [])
    for (const [method, path, body] of [['patch', '', { words: 'x' }], ['post', '/later', { minutes: 5 }], ['post', '/done', {}], ['post', '/back', { version: 1 }], ['delete', '', undefined]]) {
      assert.equal((await who[method]('/api/reminders/' + r.id + path, body)).status, 404, method + path)
    }
  }
  assert.equal((await ok(operator.get('/api/reminders'))).reminders.length, 1)
  await clear()
})

test('the job: each sent once to the person\'s own devices, and a repeating one replaced by its next', async () => {
  for (const n of ['one', 'gone', 'bad']) await ok(owner.post('/api/notices/devices', { kind: 'web', token: webToken(n) }))
  await ok(operator.post('/api/notices/devices', { kind: 'web', token: webToken('theirs') }))
  const plain = await set({})
  const daily = await set({ words: 'Take the bins out', repeat: { every: 'day' } })
  assert.deepEqual(await sweep(t(DAY, '16:59')), { off: 0, sent: 0 })
  // Two processes at the same minute.
  sent.length = 0
  const both = await Promise.all([sweepReminders(quiet, { now: t(DAY, '17:00') }), sweepReminders(quiet, { now: t(DAY, '17:00') })])
  assert.equal(both[0].off + both[1].off, 2)
  const one = sent.filter(s => s.to === 'one')
  assert.deepEqual(one.map(s => s.body).sort(), ['Ring the gas man', 'Take the bins out'], 'each once')
  assert.ok(one.every(s => s.title === 'Reminder' && s.url === '/' && s.ttl === 6 * 3600 && s.tag.startsWith('reminder-')))
  assert.ok(!sent.some(s => s.to === 'theirs'), 'never to anyone else')
  const now = t(DAY, '17:01')
  let [a, b] = [await mine(A.owner, now), null]
  assert.ok(a.every(r => r.due && r.reached === 1), 'one device took it')
  assert.deepEqual((await listReminders(ids.a, A.owner, { now })).reaches.devices, 1, 'the gone one is off the list and the one that failed isn\'t counted')
  assert.deepEqual(await sweep(now), { off: 0, sent: 0 })
  // Left alone, the daily one goes off again the next day; the plain one doesn't.
  await sweep(t('2027-06-15', '17:00'))
  assert.deepEqual([...new Set(sent.map(s => s.body))], ['Take the bins out'])
  ;[a, b] = await mine(A.owner, t('2027-06-15', '17:00'))
  assert.deepEqual([a.id, at(a.at), b.id, at(b.at)], [plain.id, DAY + ' 17:00', daily.id, '2027-06-15 17:00'])
  await clear()
})

test('Done and Later answer the moment on the screen: a second tap never skips the next one', async () => {
  const r = await set({ repeat: { every: 'day' } })
  await sweep(t(DAY, '17:00'))
  const five = t(DAY, '17:05')
  const done = await doneFor(ids.a, A.owner, r.id, { at: r.at }, five)
  assert.equal(at(done.at), '2027-06-15 17:00'); assert.equal(done.moved_on, undefined)
  const again = await doneFor(ids.a, A.owner, r.id, { at: r.at }, t(DAY, '17:06'))
  assert.equal(again.moved_on, true); assert.equal(at(again.at), '2027-06-15 17:00'); assert.equal(again.version, done.version, 'nothing changed')
  assert.equal((await laterFor(ids.a, A.owner, r.id, { at: r.at, minutes: 10 }, five)).moved_on, true)
  // Two taps at once.
  await sweep(t('2027-06-15', '17:00'))
  const taps = await Promise.all([1, 2, 3].map(() => doneFor(ids.a, A.owner, r.id, { at: done.at }, t('2027-06-15', '17:01'))))
  assert.equal(taps.filter(x => x.moved_on).length, 2)
  assert.equal(at((await mine())[0].at), '2027-06-16 17:00')
  // Undone after it went off again: refused, so nothing is sent twice.
  const wed = await laterFor(ids.a, A.owner, r.id, { minutes: 1 }, t('2027-06-15', '17:10'))
  await sweep(new Date(wed.at))
  await assert.rejects(stepBack(ids.a, A.owner, r.id, wed.version, t('2027-06-17', '09:00')), /gone off/)
  await assert.rejects(stepBack(ids.a, A.owner, r.id, (await mine())[0].version, t('2027-06-17', '09:00')), /gone off/, 'whatever version is named')
  await clear()
})

test('a change keeps what it doesn\'t name; put off over the day it would come again', async () => {
  const r = await set({ repeat: { every: 'week', days: [1] } })
  await sweep(t(DAY, '17:00'))
  const off = await laterFor(ids.a, A.owner, r.id, { at: r.at, tomorrow: true }, t(DAY, '17:20'))
  assert.deepEqual([at(off.at), off.repeat_text, off.due], ['2027-06-15 17:00', 'Every Monday at 17:00', true].with(2, false))
  const time = await patchReminder(ids.a, A.owner, r.id, { time: '09:00' }, t(DAY, '17:30'))
  assert.deepEqual([at(time.at), time.repeat_text], ['2027-06-21 09:00', 'Every Monday at 09:00'])
  const once = await patchReminder(ids.a, A.owner, r.id, { repeat: null }, t(DAY, '17:30'))
  assert.deepEqual([at(once.at), once.repeat], ['2027-06-21 09:00', null])
  await clear()
})

test('what isn\'t sent still shows: notices off, hours late, a login stopped, a closed group', async () => {
  await ok(owner.put('/api/notices/settings', { enabled: false, venue_ids: [], areas: [], due_soon: true, late: true, quiet_from: '16:00', quiet_to: '18:00' }))
  await set({})
  assert.deepEqual(await sweep(t(DAY, '17:00')), { off: 1, sent: 0 }); assert.equal(sent.length, 0)
  const list = await listReminders(ids.a, A.owner, { now: t(DAY, '17:00') })
  assert.equal(list.reaches.why, 'off'); assert.equal(list.reminders[0].due, true); assert.equal(list.reminders[0].reached, 0)
  await ok(owner.put('/api/notices/settings', { enabled: true, venue_ids: [V.id], areas: ['cash'], due_soon: false, late: false, quiet_from: '16:00', quiet_to: '18:00' }))
  await set({ words: 'In quiet hours' })
  await sweep(t(DAY, '17:00'))
  assert.deepEqual([...new Set(sent.map(s => s.body))], ['In quiet hours'], 'a time they chose beats their quiet hours and what tasks they want')
  await set({ words: 'The server was down' })
  assert.deepEqual(await sweep(t(DAY, '23:01')), { off: 1, sent: 0 }); assert.equal(sent.length, 0)
  await clear()
  await set({ words: 'Stopped' }, A.operator)
  await sql`UPDATE users SET is_active = false WHERE auth0_user_id = ${A.operator}`
  assert.equal((await sweep(t(DAY, '17:00'))).off, 0)
  await sql`UPDATE users SET is_active = true WHERE auth0_user_id = ${A.operator}`
  await sql`UPDATE tenants SET is_active = false WHERE id = ${ids.a}`
  assert.equal((await sweep(t(DAY, '17:00'))).off, 0)
  await sql`UPDATE tenants SET is_active = true WHERE id = ${ids.a}`
  assert.equal((await sweep(t(DAY, '17:00'))).sent, 1, 'the group open again, within the six hours')
  // A platform admin has no login in the group and is told all the same; a sub nobody has isn't.
  await ok(as(PLATFORM, ids.a).post('/api/notices/devices', { kind: 'web', token: webToken('platform') }))
  await set({ words: 'Platform' }, PLATFORM); await set({ words: 'Nobody' }, 'a-stranger')
  await sweep(t(DAY, '17:00'))
  assert.deepEqual(sent.map(s => s.body), ['Platform'])
  await clear()
})

test('a shared device: the person switched in, never its account; its notices carry no reminder', async () => {
  await ok(operator.put('/api/shared-devices/my-pin', { pin: '7391' }))
  const device = await ok(owner.post('/api/notices/devices', { kind: 'web', token: webToken('tablet') }))
  // The same browser's notices in another group: its person's reminders there would come up on the tablet too.
  const there = await ok(other.post('/api/notices/devices', { kind: 'web', token: webToken('tablet') }))
  const tablet = await ok(owner.post('/api/shared-devices', { venue_id: V.id, name: 'Kitchen tablet', push_address: webToken('tablet').endpoint }))
  const marked = async () => (await sql`SELECT shared_device_id FROM push_devices WHERE id IN (${device.id}, ${there.id}) ORDER BY id`).map(r => r.shared_device_id)
  assert.deepEqual(await marked(), [tablet.device.id, tablet.device.id], 'in every group')
  assert.equal((await sql`SELECT count(*)::int AS n FROM push_devices WHERE shared_device_id IS NOT NULL`)[0].n, 2, 'and no other browser')
  const on = act => ({ [DEVICE_HEADER]: tablet.token, ...(act ? { [ACT_HEADER]: act } : {}) })
  await ok(owner.post('/api/reminders', { words: 'The owner\'s own', ...soon() }))
  const empty = await ok(owner.get('/api/reminders', undefined, on()))
  assert.deepEqual([empty.reminders, empty.reaches.why], [[], 'nobody'])
  assert.deepEqual((await ok(owner.get('/api/reminders', undefined, on('sp_' + '0'.repeat(64))))).reminders, [], 'a switch that has run out is nobody')
  const refused = await owner.post('/api/reminders', { words: 'x', ...soon() }, on())
  assert.deepEqual([refused.status, refused.json.code], [403, 'person_needed'])
  const staff = await ok(owner.post(`/api/rota/venues/${V.id}/staff`, { name: 'Sam Till', pay_type: 'hourly', default_rate: 11 }))
  await ok(owner.put(`/api/pos/venues/${V.id}/staff/${staff.id}/pos`, { pin: '4826' }))
  const till = await ok(owner.post('/api/shared-devices/act', { person: 'staff:' + staff.id, pin: '4826' }, on()))
  assert.deepEqual((await ok(owner.get('/api/reminders', undefined, on(till.token)))).reminders, [])
  assert.equal((await owner.post('/api/reminders', { words: 'x', ...soon() }, on(till.token))).status, 403)
  const [u] = await sql`SELECT id FROM users WHERE auth0_user_id = ${A.operator}`
  const person = await ok(owner.post('/api/shared-devices/act', { person: 'user:' + u.id, pin: '7391' }, on()))
  await ok(owner.post('/api/reminders', { words: 'The operator\'s', ...soon() }, on(person.token)))
  assert.deepEqual((await ok(owner.get('/api/reminders', undefined, on(person.token)))).reminders.map(r => r.words), ['The operator\'s'])
  assert.deepEqual((await ok(operator.get('/api/reminders'))).reminders.map(r => r.words), ['The operator\'s'], 'theirs on their own phone too')
  await clear()
  // The tablet's notices are on, for tasks: nobody's own words come up on it.
  await set({})
  await sweep(t(DAY, '17:00'))
  assert.ok(!sent.some(s => s.to === 'tablet')); assert.ok(sent.some(s => s.to === 'one'))
  // No longer shared, and the device is its person's again.
  await ok(owner.delete('/api/shared-devices/' + tablet.device.id))
  assert.deepEqual(await marked(), [null, null])
  await clear()
})

test('a guest\'s erasure takes them out of the team\'s reminders, the number in any spelling', async () => {
  assert.equal(withoutPhones('Ring 07700 900123 at 5, or +44 (0)7700 900123.', ['7700900123']), 'Ring [removed] at 5, or [removed].')
  assert.equal(withoutPhones('Ring 07700 900123 7 pm, table 12', ['7700900123']), 'Ring [removed] 7 pm, table 12')
  assert.equal(withoutPhones('Ring 07700 900124', ['7700900123']), 'Ring 07700 900124')
  // From abroad, at home and away, and in pairs.
  for (const [words, key, left] of [
    ['Ring Ali 050 123 4567', '1501234567', 'Ring Ali [removed]'], ['Ring Marie 06 12 34 56 78 at 5', '3612345678', 'Ring Marie [removed] at 5'],
    ['Ring Marie +33 6 12 34 56 78', '3612345678', 'Ring Marie [removed]'], ['Ring Ana 612 345 678', '4612345678', 'Ring Ana [removed]'],
    ['Table 12 at 17 30 for 4', '3612345678', 'Table 12 at 17 30 for 4'], ['Order 1234 5678 by 5', '1501234567', 'Order 1234 5678 by 5'],
    // What stands before it is somebody else's, or a table, or a time.
    ['Ring Sam 07700 900555 - 050 123 4567', '1501234567', 'Ring Sam 07700 900555 - [removed]'], ['Table 12 050 123 4567', '1501234567', 'Table 12 [removed]'],
    ['At 18.30 050 123 4567 about the cake', '1501234567', 'At 18.30 [removed] about the cake'], ['Table 4 06 12 34 56 78', '3612345678', 'Table 4 [removed]'],
    ['Ring Ali 00971 50 123 4567', '1501234567', 'Ring Ali [removed]'],
    // Twice, in two spellings.
    ['Ring Sam 07700 900123 or 07700900123', '7700900123', 'Ring Sam [removed] or [removed]'], ['Ring Sam 07700 900123 +447700900123', '7700900123', 'Ring Sam [removed] [removed]'],
  ]) assert.equal(withoutPhones(words, [key]), left, words)
  const pairs = await set({ words: 'Ring Ana 07 70 09 00 12 3' })
  const a = await set({ words: 'Call Sarah back on 07700 900123' })
  const b = await set({ words: 'Cake for Sarah Jones' }); await patchReminder(ids.a, A.owner, b.id, { words: 'Cake for table 4' }, noon)
  const c = await set({ words: 'Ring the gas man on 020 7946 0000' })
  const long = await set({ words: 'Al ' + 'x'.repeat(190) + ' Al' })
  await withTenant(ids.a, tx => eraseFromAi(tx, ids.a, ['Sarah Jones', '+447700900123', 'sarah@example.test']))
  await withTenant(ids.a, tx => eraseFromAi(tx, ids.a, ['x'.repeat(190)]))
  const rows = Object.fromEntries((await sql`SELECT id, words, before FROM reminders`).map(r => [r.id, r]))
  assert.equal(rows[a.id].words, 'Call Sarah back on [removed]')
  assert.equal(rows[pairs.id].words, 'Ring Ana [removed]', 'one typed in pairs is read at all')
  assert.equal(rows[b.id].before.words, 'Cake for [removed]'); assert.equal(rows[b.id].words, 'Cake for table 4')
  assert.equal(rows[c.id].words, 'Ring the gas man on 020 7946 0000')
  assert.equal(rows[long.id].words, 'Al [removed] Al')
  // A loyalty member's own button proves no phone: the number stays, the name goes.
  const d = await set({ words: 'Sarah Jones, 07700 900123' })
  await withTenant(ids.a, tx => eraseFromAi(tx, ids.a, ['Sarah Jones', '07700900123'], { whatsapp: false }))
  assert.match((await sql`SELECT words FROM reminders WHERE id = ${d.id}`)[0].words, /^\[removed\], 07700 900123$/)
  await clear()
})

test('a login deleted takes its reminders with it; what is over is cleared', async () => {
  const [u] = await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id) VALUES (${ids.a}, 'leaver@test.local', 'operator', 'a-leaver') RETURNING id`
  await set({ words: 'The leaver\'s' }, 'a-leaver'); await set({ words: 'The owner\'s' })
  await ok(owner.delete(`/api/team/${u.id}/permanent`))
  assert.deepEqual((await sql`SELECT words FROM reminders`).map(r => r.words), ['The owner\'s'])
  await clear()
  const old = await set({ words: 'Ticked' }), gone = await set({ words: 'Deleted' }), left = await set({ words: 'Left' })
  const daily = await set({ words: 'Daily', repeat: { every: 'day' } })
  const stopped = await set({ words: 'Stopped', repeat: { every: 'day' } }, A.operator)
  await doneFor(ids.a, A.owner, old.id, {}, noon); await removeReminder(ids.a, A.owner, gone.id, noon)
  const after = async days => { await cleanUpReminders(new Date(noon.getTime() + days * 86400_000)); return (await sql`SELECT words FROM reminders ORDER BY words`).map(r => r.words) }
  assert.deepEqual(await after(0.5), ['Daily', 'Deleted', 'Left', 'Stopped', 'Ticked'])
  assert.deepEqual(await after(2), ['Daily', 'Left', 'Stopped', 'Ticked'])
  assert.deepEqual(await after(31), ['Daily', 'Left', 'Stopped'])
  assert.deepEqual(await after(91), ['Daily', 'Stopped'], 'never ticked, gone after 90 days')
  await sql`UPDATE users SET is_active = false WHERE auth0_user_id = ${A.operator}`
  const fromToday = n => (Date.now() - noon.getTime()) / 86400_000 + n
  assert.deepEqual(await after(fromToday(89)), ['Daily', 'Stopped'], 'a login stopped lately may come back')
  assert.deepEqual(await after(fromToday(91)), ['Daily'])
  await sql`UPDATE users SET is_active = true WHERE auth0_user_id = ${A.operator}`
  assert.ok(left && daily && stopped)
  await clear()
})

test('a hundred waiting at most', async () => {
  await sql`INSERT INTO reminders (tenant_id, user_sub, words, at, timezone) SELECT ${ids.a}, ${A.owner}, 'n ' || n, now() + interval '3 days', ${L} FROM generate_series(1, 100) n`
  const r = await owner.post('/api/reminders', { words: 'one more', ...soon() })
  assert.equal(r.status, 422); assert.match(r.json.error, /100 reminders waiting/)
  await clear()
})
