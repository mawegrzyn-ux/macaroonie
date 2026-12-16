// Several bases (docs/SIMULATOR.md 9.3, the runner; D-c): the --base list,
// each actor pinned to one base, and the client sending each actor's calls
// to its own base only, with a record per base and per actor.

import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_BASE, actor, makeClient, parseBases, pinOf } from '../lib/http.mjs'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

const B3 = ['http://127.0.0.1:3111', 'http://127.0.0.1:3112', 'http://127.0.0.1:3113']

function fakeFetch(answer = () => ({})) {
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init })
    const { status = 200, body = {}, date = 'Fri, 18 Dec 2026 16:30:10 GMT' } = answer(String(url), init)
    return { status, headers: { get: k => (k.toLowerCase() === 'date' ? date : null) }, text: async () => JSON.stringify(body) }
  }
  return calls
}

test('--base takes a comma list; without it SIM_BASES, then S1\'s address', () => {
  assert.deepEqual(parseBases(B3.join(','), {}), { bases: B3, problems: [] })
  assert.deepEqual(parseBases(' http://127.0.0.1:3111/ , http://localhost:3112 ', {}).bases, ['http://127.0.0.1:3111', 'http://localhost:3112'], 'spaces and a root slash are fine')
  assert.deepEqual(parseBases(undefined, { SIM_BASES: B3.join(',') }).bases, B3)
  assert.deepEqual(parseBases('', { SIM_BASES: B3[0] }).bases, [B3[0]])
  assert.deepEqual(parseBases('http://127.0.0.1:3115', { SIM_BASES: B3.join(',') }).bases, ['http://127.0.0.1:3115'], '--base wins over SIM_BASES')
  assert.deepEqual(parseBases(undefined, {}), { bases: [DEFAULT_BASE], problems: [] })
  assert.equal(DEFAULT_BASE, 'http://127.0.0.1:3093', 'S1\'s address')
})

test('--base refuses any base off this computer, a base twice and an empty entry', () => {
  const off = parseBases('http://127.0.0.1:3115,http://10.0.0.5:3000', {})
  assert.equal(off.problems.length, 1)
  assert.match(off.problems[0], /^http:\/\/10\.0\.0\.5:3000: Not a local address/)
  assert.match(parseBases('http://127.0.0.1:3115,https://x.macaroonie.com', {}).problems[0], /Only http/)
  assert.match(parseBases(undefined, { SIM_BASES: 'http://127.0.0.1:3111,http://x.macaroonie.com' }).problems[0], /Not a local address: x\.macaroonie\.com/)
  assert.match(parseBases('http://127.0.0.1:3111,http://127.0.0.1:3111/', {}).problems[0], /listed twice/)
  assert.match(parseBases('http://127.0.0.1:3111,,http://127.0.0.1:3112', {}).problems[0], /An empty base/)
  assert.match(parseBases(',', {}).problems[0], /An empty base/)
})

test('one base: every actor on base 0, as in S1', () => {
  for (const role of ['till', 'host', 'office', 'auditor', 'kitchen', 'counter', 'guest', 'online']) {
    assert.equal(pinOf(role, { venue: 1, count: 1, guest: 7 }), 0, role)
  }
  assert.equal(pinOf('till'), 0)
})

test('two bases: the till and the kitchen screen apart, the counter with the kitchen screen', () => {
  for (let venue = 1; venue <= 50; venue++) {
    const p = role => pinOf(role, { venue, count: 2 })
    assert.notEqual(p('till'), p('kitchen'), 'venue ' + venue)
    assert.equal(p('counter'), p('kitchen'), 'venue ' + venue)
    assert.equal(p('host'), p('till'))
    assert.equal(p('office'), p('till'))
  }
})

test('three bases: the till, the kitchen screen and the counter each on its own', () => {
  for (let venue = 1; venue <= 50; venue++) {
    const p = role => pinOf(role, { venue, count: 3 })
    assert.equal(new Set([p('till'), p('kitchen'), p('counter')]).size, 3, 'venue ' + venue)
    assert.equal(p('till'), venue % 3)
    assert.equal(p('kitchen'), (venue + 1) % 3)
    assert.equal(p('counter'), (venue + 2) % 3)
  }
  // S1's one venue on three bases: till on 3112, kitchen on 3113, counter on 3111.
  assert.deepEqual(['till', 'kitchen', 'counter'].map(r => B3[pinOf(r, { venue: 1, count: 3 })]), [B3[1], B3[2], B3[0]])
  assert.equal(pinOf('till', { venue: 0, count: 3 }), 0, 'the chain\'s own calls are on base 0')
})

test('guests spread over the bases by number', () => {
  const seen = [0, 0, 0]
  for (let g = 1; g <= 30; g++) seen[pinOf('guest', { venue: 1, count: 3, guest: g })]++
  assert.deepEqual(seen, [10, 10, 10])
  const online = [0, 0, 0]
  for (let g = 1; g <= 30; g++) online[pinOf('online', { venue: 1, count: 3, guest: g })]++
  assert.deepEqual(online, [10, 10, 10])
})

test('online guest 1 is never on the kitchen screen\'s base, on two bases or three (P1 needs one order to cross processes)', () => {
  for (const count of [2, 3]) {
    for (let venue = 1; venue <= 100; venue++) {
      const kitchen = pinOf('kitchen', { venue, count })
      assert.notEqual(pinOf('online', { venue, count, guest: 1 }), kitchen, `venue ${venue} on ${count} bases`)
      // Only every count-th guest shares the kitchen screen's base.
      const onKitchen = Array.from({ length: 12 }, (_, i) => i + 1).filter(g => pinOf('online', { venue, count, guest: g }) === kitchen)
      assert.deepEqual(onKitchen, Array.from({ length: 12 / count }, (_, i) => (i + 1) * count))
    }
  }
})

test('every base is guarded: one refused base and no request is made', () => {
  const calls = fakeFetch()
  assert.throws(() => makeClient({ bases: [B3[0], 'http://10.0.0.5:3000'], record: { errors: [] } }), /Not a local address/)
  assert.throws(() => makeClient({ bases: [B3[0], 'https://x.macaroonie.com'], record: { errors: [] } }), /Only http/)
  assert.throws(() => makeClient({ bases: [], record: { errors: [] } }), /No base/)
  assert.equal(calls.length, 0)
})

test('each actor\'s calls go to its own base, recorded per base and per actor', async () => {
  const calls = fakeFetch(url => (url.includes(':3113') ? { status: 409, body: { error: 'taken' } } : {}))
  const record = { errors: [] }
  const http = makeClient({ bases: B3, record })
  assert.deepEqual(http.bases, B3)
  const till = actor('till', 10, 1)
  const kitchen = actor('kitchen', 11, 2)
  const probe = actor('probe-1', 0, 0)
  assert.equal(http.baseOf(till), B3[1])
  assert.equal(http.baseOf(kitchen), B3[2])
  const a = await http.call(till, 'POST', '/pos-api/events', { body: { events: [] } })
  await http.call(till, 'GET', '/pos-api/sync')
  await http.call(probe, 'GET', '/api/me')
  await assert.rejects(http.call(kitchen, 'GET', '/pos-api/kitchen/sync'))
  assert.deepEqual(calls.map(c => new URL(c.url).origin), [B3[1], B3[1], B3[0], B3[2]])
  assert.equal(a.date, Date.parse('2026-12-18T16:30:10Z'), 'the Date header comes back for the clock check')
  assert.ok(Number.isFinite(a.mid))
  assert.deepEqual(record.byBase.map(b => [b.base, b.calls, b.errors]), [[B3[0], 1, 0], [B3[1], 2, 0], [B3[2], 1, 1]])
  assert.deepEqual(record.byBase[2].byStatus, { 409: 1 })
  assert.deepEqual(record.actors.till, { base: 1, addresses: ['10.77.0.11'], calls: 2 })
  assert.deepEqual(record.actors.kitchen, { base: 2, addresses: ['10.77.0.12'], calls: 1 })
  assert.equal(record.errors[0].base, B3[2], 'with several bases an error names its base')
  assert.equal(record.counts.calls, 4)
})

test('an actor pinned to a base the client does not have is refused before any request', async () => {
  const calls = fakeFetch()
  const http = makeClient({ bases: B3.slice(0, 2), record: { errors: [] } })
  await assert.rejects(http.call(actor('counter', 12, 2), 'GET', '/pos-api/sync'), /No base 2 for counter \(there are 2\)/)
  assert.throws(() => http.baseOf(actor('x', 1, -1)), /No base -1/)
  assert.equal(calls.length, 0)
})

test('one base given the S1 way still works, with no base on its errors', async () => {
  fakeFetch(() => ({ status: 500, date: null }))
  const record = { errors: [] }
  const http = makeClient({ base: 'http://127.0.0.1:3093', record })
  assert.deepEqual(http.bases, ['http://127.0.0.1:3093'])
  assert.equal(http.base, 'http://127.0.0.1:3093')
  await assert.rejects(http.call(actor('g', 1), 'GET', '/a'))
  assert.equal(record.errors[0].base, undefined)
  assert.equal(record.byBase.length, 1)
  fakeFetch(() => ({ date: null }))
  const answer = await http.call(actor('g', 1), 'GET', '/a')
  assert.equal(answer.date, null, 'no Date header, no date')
})
