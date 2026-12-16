// --venue-address (docs/SIMULATOR.md 9.5 story 9): every device of a venue
// (tills, counters, kitchen screen, kiosks) sends the venue's one address
// (place 9 of its block), as behind a venue's router, with no address pool;
// the office, host, auditors and online orders keep theirs; each device keeps
// its process. The report's figures: each venue's busiest minute on one
// process from its address, against the API's 200 a minute.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { API_LIMIT, K, PER_ADDRESS, deviceRoles, placeOf, venueAddresses } from '../lib/addresses.mjs'
import { ipOf } from '../lib/http.mjs'
import { makeWorlds } from '../lib/chain.mjs'
import { loadFigures, loadNotes, venueAddressFigures } from '../lib/load.mjs'
import { planRun } from '../lib/plan.mjs'
import { loadScenario } from '../lib/scenario.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const fridaySmall = loadScenario(path.join(here, '..', 'scenarios', 'friday-small.json'))
const devices = { tills: 2, counters: 1, kiosks: 2 }
// A busy venue: the host and every device planned past 150 calls a minute.
const peaks = { host: 160, till: 170, 'till-2': 40, counter: 20, kitchen: 400, kiosk: 200, 'kiosk-2': 10 }

test('the device roles of a venue, by their keys', () => {
  assert.deepEqual(deviceRoles(devices), ['till', 'till-2', 'counter', 'kitchen', 'kiosk', 'kiosk-2'])
  assert.deepEqual(deviceRoles({}), ['till', 'counter', 'kitchen'])
  assert.equal(K.venue, 9)
  assert.equal(API_LIMIT, 200)
})

test('every device on the venue\'s one address, no pool for any of them; the others as before', () => {
  const plain = venueAddresses(4, { peaks, devices })
  const one = venueAddresses(4, { peaks, devices, venueAddress: true })
  const address = placeOf(4, K.venue)
  assert.deepEqual(one.shared, { address, roles: deviceRoles(devices) })
  for (const role of deviceRoles(devices)) assert.deepEqual(one.names[role], [address], role)
  assert.deepEqual(Object.keys(one.pooled), ['host'], 'only the host has a pool: devices never do in this mode')
  assert.deepEqual(one.pooled.host, { peak: 160, addresses: 2 })
  for (const role of ['office', 'host', 'orders', 'auditor-1', 'auditor-6']) assert.deepEqual(one.names[role], plain.names[role], role + ' unchanged')
  assert.ok(!Object.values(plain.names).flat().includes(address), 'place 9 is used by nothing else')
  // Without the mode: each device its own place, and pools for the busy ones.
  assert.equal(plain.shared, null)
  assert.deepEqual(Object.keys(plain.pooled).sort(), ['host', 'kiosk', 'kitchen', 'till'])
  assert.equal(plain.names.kitchen.length, Math.ceil(400 / PER_ADDRESS))
  assert.ok(one.spareLeft > plain.spareLeft, 'fewer spare places taken')
})

test('the worlds: a venue\'s devices share one ip, each venue its own; pins and the plan as before', () => {
  const planned = planRun(fridaySmall, '42')
  assert.equal(planned.hash, 'c2e4796249013040', 'the plan is not touched by the mode')
  const make = venueAddress => makeWorlds({ http: {}, scenario: fridaySmall, planned, minutes: 3, bases: 3, log: () => {}, sameDay: true, venueAddress })
  const one = make(true)
  const plain = make(false)
  const ips = new Set()
  one.forEach((w, i) => {
    const ip = ipOf(placeOf(w.n, K.venue))
    ips.add(ip)
    const roles = w.addresses.shared.roles
    assert.ok(roles.includes('till') && roles.includes('counter') && roles.includes('kitchen'), roles.join())
    for (const role of roles) {
      const a = w.who(role, role.replace(/-\d+$/, ''))
      assert.equal(a.ip, ip, `${w.tag} ${role}`)
      assert.equal(a.ips, undefined, 'no pool')
      assert.equal(a.base, plain[i].who(role, role.replace(/-\d+$/, '')).base, `${w.tag} ${role} keeps its process`)
    }
    assert.notEqual(w.who('host').ip, ip)
    assert.deepEqual(w.who('host'), plain[i].who('host'))
    assert.notEqual(w.who('kitchen').base, w.who('till').base, 'the kitchen on the next process, as before')
    assert.equal(plain[i].addresses.shared, null)
  })
  assert.equal(ips.size, one.length, 'one address per venue')
})

// A fake client record: v01's devices on its address over two processes,
// the host on its own; v02 without the mode.
const v01 = ipOf(placeOf(1, K.venue))
const host = ipOf(placeOf(1, K.host))
const record = {
  actors: {
    'v01/till': { base: 1, addresses: [v01], calls: 100 },
    'v01/kiosk': { base: 1, addresses: [v01], calls: 80 },
    'v01/kitchen': { base: 2, addresses: [v01], calls: 360 },
    'v01/host': { base: 1, addresses: [host], calls: 100 },
    'v02/till': { base: 2, addresses: ['10.77.4.218'], calls: 10 },
  },
  load: {
    'v01/till': { minutes: { 0: 40, 1: 60 }, byAddress: { [v01]: { 0: 40, 1: 60 } }, s429: 0 },
    'v01/kiosk': { minutes: { 0: 30, 1: 50 }, byAddress: { [v01]: { 0: 30, 1: 50 } }, s429: 0 },
    'v01/kitchen': { minutes: { 0: 210, 1: 150 }, byAddress: { [v01]: { 0: 210, 1: 150 } }, s429: 3 },
    'v01/host': { minutes: { 0: 100 }, byAddress: { [host]: { 0: 100 } }, s429: 0 },
    'v02/till': { minutes: { 0: 10 }, byAddress: { '10.77.4.218': { 0: 10 } }, s429: 0 },
  },
}
const bases = ['http://127.0.0.1:3155', 'http://127.0.0.1:3156', 'http://127.0.0.1:3157']
const worlds = [
  { tag: 'v01', addresses: { shared: { address: placeOf(1, K.venue), roles: ['till', 'counter', 'kitchen', 'kiosk'] } }, peaks: { till: 30, kiosk: 20, kitchen: 100 } },
  { tag: 'v02', addresses: { shared: null }, peaks: {} },
]

test('the venue address figures: each process\'s busiest minute from the address, against 200', () => {
  const f = venueAddressFigures({ record, worlds, bases })
  assert.deepEqual(f, {
    limit: 200, peak_per_min: 210, of_limit: 105, busiest: 'v01', s429: 3,
    venues: {
      v01: {
        address: v01, peak_per_min: 210, of_limit: 105, base: bases[2], s429: 3,
        by_base: [
          { base: bases[1], devices: ['kiosk', 'till'], calls: 180, peak_per_min: 110, planned_peak: 50, s429: 0 },
          { base: bases[2], devices: ['kitchen'], calls: 360, peak_per_min: 210, planned_peak: 100, s429: 3 },
        ],
      },
    },
  })
  assert.match(loadNotes({ venue_address: f })[0], /^venue address: the busiest, v01, 210 calls a minute on one process \(105% of 200\) from kitchen; 3 429$/)
})

test('the venue address figures: none without the mode, and in the load block', () => {
  assert.equal(venueAddressFigures({ record, worlds: [worlds[1]], bases }), null)
  assert.equal(venueAddressFigures({ record: {}, worlds: [], bases }), null)
  const one = venueAddressFigures({ record: { actors: {}, load: {} }, worlds: [worlds[0]], bases })
  assert.deepEqual([one.peak_per_min, one.of_limit, one.venues.v01.by_base], [0, 0, []], 'no calls yet')
  const load = loadFigures({ record, worlds, bases })
  assert.equal(load.venue_address.peak_per_min, 210)
  assert.equal(load.thresholds, null, 'set by the checks, after')
})
