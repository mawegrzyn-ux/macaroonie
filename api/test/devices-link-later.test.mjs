// A till, kitchen screen or kiosk added before there is one to link
// (POST /api/pos/venues/:venueId/devices): it waits with its name, settings and
// order numbers, and the code of a real one links it later. What the Add
// windows say about it: laterWords() in admin/src/components/pos/deviceWords.js.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { linkDevice, showCode } from './support/devices.mjs'
import { laterWords } from '../../admin/src/components/pos/deviceWords.js'

let owner, other, viewer, V, V2
const setup = async () => (await ok(owner.get(`/api/pos/venues/${V}/setup`)))
const devices = async () => (await setup()).devices
const add = (body, who = owner, venue = V) => who.post(`/api/pos/venues/${venue}/devices`, body)

before(async () => {
  const ids = await resetAndSeed()
  owner = as(A.owner, ids.a); viewer = as(A.viewer, ids.a); other = as(B.owner, ids.b)
  const venue = async (who, name) => (await ok(who.post('/api/venues', { name, slug: name.toLowerCase().replace(' ', '-'), timezone: 'Europe/London' }))).id
  V = await venue(owner, 'Tills A'); V2 = await venue(other, 'Tills B')
})
after(closeApp)

test('one of each waits with its name, settings, short code and order numbers', async () => {
  const station = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Grill', kind: 'prep' }))
  const till = (await ok(add({ kind: 'terminal', name: ' Bar till ', settings: { mode: 'counter' } }))).device
  const kiosk = (await ok(add({ kind: 'kiosk', name: 'Kiosk door' }))).device
  const screen = (await ok(add({ kind: 'kds', name: 'Grill screen', settings: { station_ids: [station.id], text_size: 'large' } }))).device
  assert.deepEqual([till, kiosk, screen].map(d => [d.name, d.kind, d.short_code, d.paired, d.last_seen_at]), [
    ['Bar till', 'terminal', 'T1', false, null], ['Kiosk door', 'kiosk', 'KS1', false, null], ['Grill screen', 'kds', 'K1', false, null],
  ])
  assert.equal(till.settings.mode, 'counter')
  assert.deepEqual([screen.settings.station_ids, screen.settings.text_size], [[station.id], 'large'])
  // Two that give out counter order numbers never share any, and a kitchen screen has none.
  const [a, b] = [till.settings.order_numbers, kiosk.settings.order_numbers]
  assert.ok(a.from <= a.to && b.from <= b.to && (a.to < b.from || b.to < a.from), JSON.stringify([a, b]))
  assert.equal(screen.settings.order_numbers, undefined)
  // It is nothing a device could sign in as, and no key or code of it is ever sent.
  assert.equal(JSON.stringify(await setup()).includes('secret_hash'), false)
  const res = await (await getApp()).inject({ url: '/pos-api/config', headers: { authorization: `Device ${till.id}.` } })
  assert.equal(res.statusCode, 401)
})

test('the code of a real one links it, and it keeps everything', async () => {
  const [till] = (await devices()).filter(d => d.kind === 'terminal')
  // Its settings change while it waits.
  await ok(owner.patch(`/api/pos/devices/${till.id}`, { name: 'Bar till 1', settings: { mode: 'table' } }))
  const wrong = await showCode('kiosk')
  assert.equal((await owner.post(`/api/pos/venues/${V}/link`, { code: wrong.code, device_id: till.id })).status, 422, 'a kiosk\'s code never goes on a till')
  const { device, secret } = await linkDevice(owner, V, { kind: 'terminal', deviceId: till.id })
  assert.deepEqual([device.id, device.name, device.short_code, device.paired, device.settings.mode], [till.id, 'Bar till 1', 'T1', true, 'table'])
  assert.deepEqual(device.settings.order_numbers, till.settings.order_numbers)
  assert.equal((await devices()).filter(d => d.kind === 'terminal').length, 1, 'no second till')
  const res = await (await getApp()).inject({ url: '/pos-api/config', headers: { authorization: `Device ${device.id}.${secret}` } })
  assert.equal(res.statusCode, 200)
})

test('one added with a code and one without take turns with the short codes and order numbers', async () => {
  const linked = await linkDevice(owner, V, { kind: 'terminal', name: 'Till 2' })
  const waits = (await ok(add({ kind: 'terminal', name: 'Till 3' }))).device
  assert.deepEqual([linked.device.short_code, waits.short_code], ['T2', 'T3'])
  const ranges = (await devices()).filter(d => d.kind !== 'kds').map(d => d.settings.order_numbers).sort((a, b) => a.from - b.from)
  for (let i = 1; i < ranges.length; i++) assert.ok(ranges[i - 1].to < ranges[i].from, JSON.stringify(ranges))
  // One that is no longer wanted goes like any other.
  await ok(owner.delete(`/api/pos/devices/${waits.id}`))
  assert.ok((await devices()).find(d => d.id === waits.id).revoked_at)
})

test('what it refuses', async () => {
  const before = (await devices()).length
  assert.equal((await add({ kind: 'terminal', name: '  ' })).status, 400)
  assert.equal((await add({ name: 'No kind' })).status, 400)
  assert.equal((await add({ kind: 'hub', name: 'Hub' })).status, 400, 'a hub is made by its installer')
  assert.equal((await add({ kind: 'terminal', name: 'No' }, viewer)).status, 403)
  assert.ok((await add({ kind: 'terminal', name: 'No' }, other)).status >= 400)
  assert.ok((await add({ kind: 'terminal', name: 'No' }, owner, V2)).status >= 400)
  // Another group's kitchen station is no setting for a screen here, nor is one that isn't there.
  const theirs = await ok(other.post(`/api/pos/venues/${V2}/kds-stations`, { name: 'Wok', kind: 'prep' }))
  assert.equal((await add({ kind: 'kds', name: 'No', settings: { station_ids: [theirs.id] } })).status, 422)
  const taken = (await devices()).find(d => d.kind === 'kiosk').settings.order_numbers
  assert.equal((await add({ kind: 'terminal', name: 'No', settings: { mode: 'counter', order_numbers: taken } })).status, 422, 'order numbers another gives out')
  assert.equal((await devices()).length, before)
  assert.equal((await ok(other.get(`/api/pos/venues/${V2}/setup`))).devices.length, 0)
})

test('what the windows say', () => {
  assert.equal(laterWords('terminal').ask, 'No tablet or PC to link yet? Add the till now, with its name and settings.')
  assert.equal(laterWords('kds').waits, 'It waits here until you link the screen.')
  assert.equal(laterWords('kiosk').waits, 'It waits here until you link the real one.')
  assert.equal(laterWords('kds').then('Grill screen'), 'When the screen is there, tap Link a device beside Grill screen and type the code it shows.')
})
