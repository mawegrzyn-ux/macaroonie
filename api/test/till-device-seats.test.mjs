// Practice groups (migration 414) and the devices switched on in the live
// restaurant (services/deviceSeats.js): only a platform admin marks a group;
// its emails and real card payments don't go out; a seat is given at a place on
// the saved plan; the code its device shows links at that venue only and puts
// the device at its place. At a live venue it is a device of its own (migration
// 429), and the one that stands at the place is left alone.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { sendEmail } from '../src/services/emailSvc.js'
import { startSale } from '../src/services/cardSvc.js'
import { stripeFor } from '../src/services/stripeConnect.js'
import { sha256 } from '../src/services/screenAuth.js'
import { SAMPLE_PLAN } from '../../shared/scene/plans/sample.js'

let ids, owner, platform, V, V2
const venue = (o, name) => ok(o.post('/api/venues', { name, slug: name.toLowerCase().replace(/ /g, '-'), timezone: 'Europe/London', currency: 'GBP' })).then(v => v.id)
const mark = on => platform.patch('/api/platform/tenants/' + ids.a, { is_practice: on })
const seat = (place = 'till-1', who = owner, v = V) => who.post(`/api/scene/venues/${v}/seat`, { place })
const tokenOf = res => new URL(res.json.url).searchParams.get('seat')

async function call(method, url, body, headers = {}) {
  const app = await getApp()
  const res = await app.inject({ method, url, payload: body ? JSON.stringify(body) : undefined, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body ? { 'content-type': 'application/json' } : {}), ...headers } })
  let json = null
  try { json = res.json() } catch { /* a page */ }
  return { status: res.statusCode, headers: res.headers, json }
}
const show = body => call('POST', '/pos-api/pairings', body)

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  platform = as(PLATFORM, ids.a)
  V = await venue(owner, 'Seat Corner')
  V2 = await venue(owner, 'Seat Station')
  await ok(owner.put(`/api/scene/venues/${V}/plan`, { plan: SAMPLE_PLAN }))
})
after(closeApp)

test('only a platform admin marks a group for practice', async () => {
  assert.equal((await ok(owner.get('/api/scene/venues/' + V))).practice, false)
  assert.equal((await owner.patch('/api/platform/tenants/' + ids.a, { is_practice: true })).status, 403)
  assert.equal((await ok(mark(true))).is_practice, true)
  assert.equal((await ok(platform.get('/api/platform/tenants'))).find(t => t.id === ids.a).is_practice, true)
  assert.equal((await ok(owner.get('/api/scene/venues/' + V))).practice, true)
})

test('a seat is for a till, kiosk or kitchen screen on the saved plan', async () => {
  const got = await seat()
  assert.equal(got.status, 200)
  assert.match(got.json.url, /^https?:\/\/pos\./)
  assert.equal((await seat('nowhere')).status, 422)
  const screen = SAMPLE_PLAN.items.find(i => i.kind === 'menuScreens')
  assert.equal((await seat(screen.id + ':1')).status, 422)
  assert.equal((await seat('till-1', owner, V2)).status, 422, 'no plan there')
  assert.equal((await seat('till-1', as(A.viewer, ids.a))).status, 403)
  assert.ok([403, 404].includes((await seat('till-1', as(B.owner, ids.b))).status))
})

test('a seat made for practice may be framed only where it is still for practice', async () => {
  const page = async q => (await call('GET', '/' + q, null, { host: 'pos.' + (process.env.PUBLIC_ROOT_DOMAIN || 'macaroonie.com'), 'x-forwarded-proto': 'https' })).headers
  const token = encodeURIComponent(tokenOf(await seat()))
  assert.match((await page('?seat=' + token))['content-security-policy'] || '', /frame-ancestors/)
  assert.equal((await page('?seat=' + token))['x-frame-options'], undefined)
  for (const q of ['', '?seat=', '?seat=1', '?seat=' + token.slice(0, -2) + 'xx']) assert.equal((await page(q))['x-frame-options'], 'SAMEORIGIN', q)
  await ok(mark(false))
  assert.equal((await page('?seat=' + token))['x-frame-options'], 'SAMEORIGIN')
  assert.equal((await show({ seat: decodeURIComponent(token) })).status, 401)
  await ok(mark(true))
})

test('its code links at its own venue only, and the device stands at its place', async () => {
  const token = tokenOf(await seat())
  assert.equal((await show({ seat: token, app: 'kiosk' })).status, 422)
  assert.equal((await show({ seat: 'made-up' })).status, 401)
  const p = (await show({ seat: token })).json
  const link = v => owner.post(`/api/pos/venues/${v}/link`, { code: p.code, name: 'Practice till' })
  assert.equal((await link(V2)).status, 422)
  const { device } = await ok(link(V))
  assert.equal(device.kind, 'terminal')
  const now = await ok(owner.get('/api/scene/venues/' + V))
  assert.deepEqual(now.links.filter(l => l.device_id === device.id).map(l => l.place), ['till-1'])
  assert.equal((await call('GET', '/pos-api/pairings/' + p.id, null, { authorization: 'Pairing ' + p.secret })).json.status, 'paired')
  // Linked again from another place, it moves there.
  const second = (await show({ seat: tokenOf(await seat('till-2')) })).json
  assert.equal(second.linked, false, 'no device stands there')
  await ok(owner.post(`/api/pos/venues/${V}/link`, { code: second.code, device_id: device.id }))
  assert.deepEqual((await ok(owner.get('/api/scene/venues/' + V))).links.filter(l => l.device_id === device.id).map(l => l.place), ['till-2'])
})

test('where a device stands already it starts as that one, with no code to type', async () => {
  const url = '/api/scene/venues/' + V
  const linkedAs = async p => (await call('GET', '/pos-api/pairings/' + p.id, null, { authorization: 'Pairing ' + p.secret })).json
  const works = async (id, secret) => (await call('GET', '/pos-api/me', null, { authorization: `Device ${id}.${secret}` })).status
  const has = async id => (await ok(owner.get(url))).devices.find(d => d.id === id)
  const [till] = (await ok(owner.get(url))).links.filter(l => l.place === 'till-2')
  const again = await seat('till-2')
  assert.equal(again.json.device_id, till.device_id)
  const first = (await show({ seat: tokenOf(again), app: 'terminal' })).json
  assert.equal(first.linked, true)
  assert.deepEqual([(await linkedAs(first)).status, (await linkedAs(first)).device_id], ['paired', till.device_id])
  assert.equal(await works(till.device_id, first.secret), 200)
  assert.deepEqual([(await has(till.device_id)).online, (await has(till.device_id)).yours], [true, true])
  // Its code can't be linked as anything else.
  assert.equal((await owner.post(`/api/pos/venues/${V}/link`, { code: first.code, name: 'Another' })).status, 422)
  // The same seat starts it once: with the device lost since, the app shows a code.
  const lost = (await show({ seat: tokenOf(again) })).json
  assert.equal(lost.linked, false)
  assert.equal((await linkedAs(lost)).status, 'waiting')
  assert.equal(await works(till.device_id, first.secret), 200)

  // Given its key by another of the API's processes, it is let in at once: this one still remembers the old.
  const [{ secret_hash: was }] = await sql`SELECT secret_hash FROM pos_devices WHERE id = ${till.device_id}`
  await sql`UPDATE pos_devices SET secret_hash = ${sha256('a-key-from-another-process')} WHERE id = ${till.device_id}`
  assert.equal(await works(till.device_id, 'a-key-from-another-process'), 200)
  await sql`UPDATE pos_devices SET secret_hash = ${was} WHERE id = ${till.device_id}`

  // Someone else must say they take it: then the first one's key stops, and its seat doesn't take it back.
  const other = as(A.admin, ids.a)
  const no = await other.post(url + '/seat', { place: 'till-2' })
  assert.deepEqual([no.status, no.json.code], [409, 'seat_taken'])
  assert.match(no.json.error, new RegExp((await has(till.device_id)).taken_by + ' has '))
  const theirs = (await show({ seat: tokenOf(await other.post(url + '/seat', { place: 'till-2', take: true })) })).json
  assert.equal(theirs.linked, true)
  assert.equal(await works(till.device_id, theirs.secret), 200)
  assert.equal(await works(till.device_id, first.secret), 401)
  assert.equal((await show({ seat: tokenOf(again) })).json.linked, false)
  assert.equal((await has(till.device_id)).yours, false)
  assert.equal((await seat('till-2')).status, 409)
  await ok(other.post(url + '/seat/off', { place: 'till-2' }))
  assert.equal((await seat('till-2')).status, 200)

  // Not linked to a place, but shown there as the next of its kind: it stands there from then on.
  await ok(owner.post(url + '/seat/off', { place: 'till-2' }))
  await ok(owner.put(url + '/links', { links: [{ place: 'till-2', device_id: null }] }))
  const next = await ok(seat('till-1'))
  assert.equal(next.device_id, till.device_id)
  assert.ok((await ok(owner.get(url))).links.some(l => l.place === 'till-1' && l.device_id === till.device_id))
  // Removed in Store tech, the seat brings nothing back.
  await ok(owner.delete('/api/pos/devices/' + till.device_id))
  assert.equal((await show({ seat: new URL(next.url).searchParams.get('seat') })).json.linked, false)
  assert.equal((await ok(seat('till-1'))).device_id, null)
})

test('at a live venue it is a real device of its own; the one that stands there carries on', async () => {
  await ok(mark(false))
  const url = '/api/scene/venues/' + V
  const link = body => owner.post(`/api/pos/venues/${V}/link`, body)
  const paired = async id => (await ok(owner.get(`/api/pos/venues/${V}/setup`))).devices.find(d => d.id === id)
  const front = (await ok(link({ code: (await show({ app: 'terminal' })).json.code, name: 'Front till' }))).device
  await ok(owner.put(url + '/links', { links: [{ place: 'till-1', device_id: front.id }] }))
  const open = async () => (await show({ seat: tokenOf(await seat()) })).json

  // Manage on Store tech, and always a code.
  assert.equal((await seat('till-1', as(A.viewer, ids.a))).status, 403)
  assert.equal((await ok(owner.get(url))).can_play, true)
  const p = await open()
  assert.equal(p.linked, false)
  // Never as a device of the restaurant's: this would stop it there.
  const no = await link({ code: p.code, device_id: front.id })
  assert.equal(no.status, 422)
  assert.match(no.json.error, /would stop Front till/)
  const { device } = await ok(link({ code: p.code, name: 'Office till', settings: { mode: 'counter' } }))
  assert.equal(device.in_picture, true)
  assert.equal(device.settings.card_reader, 'none')
  assert.equal((await paired(front.id)).in_picture, false)

  let live = await ok(owner.get(url))
  assert.deepEqual(live.picture.map(d => [d.id, d.place]), [[device.id, 'till-1']])
  assert.ok(!live.devices.some(d => d.id === device.id), 'it stands nowhere')
  assert.deepEqual(live.links.map(l => l.device_id), [front.id])
  assert.equal((await owner.put(url + '/links', { links: [{ place: 'till-2', device_id: device.id }] })).status, 404)
  const config = (await call('GET', '/pos-api/config', null, { authorization: `Device ${device.id}.${p.secret}` })).json
  assert.equal(config.device.name, 'Office till')
  assert.equal(config.hub, null, 'it isn\'t on the venue\'s network')

  // Another browser: the same one again, whatever is typed as its name.
  const again = await open()
  const { device: same } = await ok(link({ code: again.code, name: 'Another' }))
  assert.deepEqual([same.id, same.name], [device.id, 'Office till'])
  assert.equal((await call('GET', '/pos-api/me', null, { authorization: `Device ${device.id}.${p.secret}` })).status, 401)
  assert.equal((await call('GET', '/pos-api/me', null, { authorization: `Device ${device.id}.${again.secret}` })).status, 200)

  // Closed, nobody is asked to look at it; the day's close waits only for sales it said it has.
  await sql`UPDATE pos_devices SET last_seen_at = now() - interval '2 hours' WHERE id IN (${device.id}, ${front.id})`
  const other = (await ok(link({ code: (await show({ app: 'terminal' })).json.code, name: 'Side till' }))).device
  const key = (await show({ app: 'terminal' })).json
  await ok(link({ code: key.code, device_id: other.id }))
  const waiting = (await call('GET', '/pos-api/reports/day', null, { authorization: `Device ${other.id}.${key.secret}` })).json.waiting?.map(d => d.name)
  assert.ok(waiting.includes('Front till') && !waiting.includes('Office till'), String(waiting))

  // A tablet's own code makes it one of the restaurant's.
  await ok(link({ code: (await show({ app: 'terminal' })).json.code, device_id: device.id }))
  live = await ok(owner.get(url))
  assert.deepEqual(live.picture, [])
  assert.ok(live.devices.some(d => d.id === device.id))
  // Taken off in Store tech, the next one is new.
  const third = await ok(link({ code: (await open()).code, name: 'Office till 2' }))
  await ok(owner.delete('/api/pos/devices/' + third.device.id))
  const fourth = await ok(link({ code: (await open()).code, name: 'Office till 3' }))
  assert.notEqual(fourth.device.id, third.device.id)
  await ok(owner.delete('/api/pos/devices/' + fourth.device.id))
  await ok(mark(true))
})

test('nothing goes out of a practice group', async () => {
  const mail = { provider: 'smtp', credentials: { host: '127.0.0.1', port: 9 }, from: 'a@b.test', to: 'c@d.test', subject: 's', html: 'h' }
  assert.equal((await sendEmail({ ...mail, tenantId: ids.a })).provider, 'practice')
  await assert.rejects(sendEmail(mail), /needs the tenant/)
  await assert.rejects(sendEmail({ ...mail, tenantId: ids.b }))
  // A real card machine is refused before anything is sent to it.
  const [account] = await sql`INSERT INTO pos_card_accounts (tenant_id, provider, name, mode) VALUES (${ids.a}, 'dojo', 'Dojo', 'live') RETURNING id`
  const [reader] = await sql`
    INSERT INTO pos_card_readers (tenant_id, venue_id, account_id, provider, provider_reader_id, name) VALUES (${ids.a}, ${V}, ${account.id}, 'dojo', 'x', 'Counter') RETURNING id`
  const device = { id: crypto.randomUUID(), tenant_id: ids.a, venue_id: V, kind: 'kiosk', settings: { card_reader: reader.id } }
  await assert.rejects(startSale(device, { payment_id: 'p1', amount: 100 }), e => e.code === 'practice')
  // Live Stripe keys never take a payment; the group's own test ones do.
  const own = live => sql`UPDATE tenants SET stripe_mode = 'own', stripe_own_livemode = ${live} WHERE id = ${ids.a}`
  await own(true)
  assert.equal((await stripeFor(ids.a)).problem, 'practice')
  await own(false)
  assert.equal((await stripeFor(ids.a)).problem, 'keys')
})
