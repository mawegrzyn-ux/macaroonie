// Practice groups (migration 414) and the devices switched on in their live
// restaurant (services/deviceSeats.js): only a platform admin marks a group;
// its emails and real card payments don't go out; a seat is given and framed
// there only, at a place on the saved plan; the code its device shows links at
// that venue only and puts the device at its place.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { sendEmail } from '../src/services/emailSvc.js'
import { startSale } from '../src/services/cardSvc.js'
import { stripeFor } from '../src/services/stripeConnect.js'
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

test('a real group gives no seats; only a platform admin marks one for practice', async () => {
  assert.equal((await ok(owner.get('/api/scene/venues/' + V))).practice, false)
  assert.equal((await seat()).status, 422)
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

test('only a seat in a practice group may be framed', async () => {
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
  await ok(owner.post(`/api/pos/venues/${V}/link`, { code: second.code, device_id: device.id }))
  assert.deepEqual((await ok(owner.get('/api/scene/venues/' + V))).links.filter(l => l.device_id === device.id).map(l => l.place), ['till-2'])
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
  await assert.rejects(startSale(device, { payment_id: 'p1', amount: 100 }), e => /practice group/.test(e.message))
  // Live Stripe keys never take a payment; the group's own test ones do.
  const own = live => sql`UPDATE tenants SET stripe_mode = 'own', stripe_own_livemode = ${live} WHERE id = ${ids.a}`
  await own(true)
  assert.equal((await stripeFor(ids.a)).problem, 'practice')
  await own(false)
  assert.equal((await stripeFor(ids.a)).problem, 'keys')
})
