import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { HttpError, actor, baseProblem, makeClient } from '../lib/http.mjs'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

function fakeFetch(answer) {
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init })
    const { status = 200, body = {} } = typeof answer === 'function' ? answer(String(url), init) : answer
    return { status, text: async () => JSON.stringify(body) }
  }
  return calls
}

test('only plain http to this computer is allowed', () => {
  for (const ok of ['http://127.0.0.1:3093', 'http://localhost:3000', 'http://[::1]:3093', 'http://127.0.0.1:3093/']) {
    assert.equal(baseProblem(ok), null, ok)
  }
  for (const bad of [
    'https://x.macaroonie.com', 'http://x.macaroonie.com', 'http://10.0.0.5:3000', 'https://127.0.0.1:3093',
    'http://user:pw@localhost:3093', 'http://localhost.evil.com', 'http://127.0.0.2:3000', 'http://127.0.0.1:3093/api',
    'ftp://localhost', 'not an address', '',
  ]) {
    assert.ok(baseProblem(bad), bad)
  }
})

test('a refused address makes no request at all', () => {
  const calls = fakeFetch({})
  const record = { errors: [] }
  assert.throws(() => makeClient({ base: 'https://x.macaroonie.com', record }), /Only http/)
  assert.throws(() => makeClient({ base: 'http://10.0.0.5:3000', record }), /Not a local address/)
  assert.equal(calls.length, 0)
})

test('a call cannot leave the base address', async () => {
  const calls = fakeFetch({})
  const http = makeClient({ base: 'http://127.0.0.1:3093', record: { errors: [] } })
  await assert.rejects(http.call(actor('a', 1), 'GET', 'http://example.com/api/me'), /left the base/)
  await assert.rejects(http.call(actor('a', 1), 'GET', '//example.com/api/me'), /left the base/)
  assert.equal(calls.length, 0)
})

test('a redirect is not followed: its answer is unexpected and recorded', async () => {
  const calls = fakeFetch({ status: 302, body: {} })
  const record = { errors: [] }
  const http = makeClient({ base: 'http://127.0.0.1:3093', record })
  await assert.rejects(http.call(actor('probe', 0), 'GET', '/api/me', { auth: 'Bearer test:sim-platform' }), HttpError)
  assert.equal(calls.length, 1, 'a redirect is not retried')
  assert.equal(calls[0].init.redirect, 'manual')
  assert.equal(record.errors.length, 1)
  assert.equal(record.errors[0].status, 302)
})

test('each actor sends its own address, its sign-in and its tenant', async () => {
  const calls = fakeFetch({ status: 200, body: { ok: true } })
  const http = makeClient({ base: 'http://127.0.0.1:3093', record: { errors: [] } })
  await http.call(actor('till', 10), 'POST', '/pos-api/events', { auth: 'Device d.s', tenant: 't1', body: { events: [] } })
  const h = calls[0].init.headers
  assert.equal(h['x-forwarded-for'], '10.77.0.11')
  assert.equal(h.authorization, 'Device d.s')
  assert.equal(h['x-tenant-id'], 't1')
  assert.equal(calls[0].init.body, '{"events":[]}')
  assert.notEqual(actor('a', 1).ip, actor('b', 251).ip)
})

test('answers outside the expected ones are recorded and thrown; 429 and 5xx always', async () => {
  const record = { errors: [] }
  const http = makeClient({ base: 'http://127.0.0.1:3093', record })
  fakeFetch({ status: 409, body: { error: 'taken' } })
  const ok = await http.call(actor('g', 1), 'POST', '/widget-api/x', { expect: [201, 409] })
  assert.equal(ok.status, 409)
  assert.equal(record.errors.length, 0)
  await assert.rejects(http.call(actor('g', 1), 'POST', '/widget-api/x'), HttpError)
  assert.equal(record.errors.length, 1)
  assert.equal(record.errors[0].status, 409)
  fakeFetch({ status: 429, body: {} })
  await assert.rejects(http.call(actor('g', 1), 'GET', '/a', { expect: [200, 429] }), HttpError)
  fakeFetch({ status: 503, body: {} })
  await assert.rejects(http.call(actor('g', 1), 'GET', '/a', { expect: [200, 503] }), HttpError)
  assert.equal(record.errors.length, 3)
})

test('a network failure is retried only where repeating is safe', async () => {
  let n = 0
  globalThis.fetch = async () => { n++; if (n < 3) throw new Error('reset'); return { status: 200, text: async () => '{}' } }
  const http = makeClient({ base: 'http://127.0.0.1:3093', record: { errors: [] } })
  await http.call(actor('k', 1), 'GET', '/pos-api/kitchen/sync')
  assert.equal(n, 3)
  n = 0
  const record = { errors: [] }
  const http2 = makeClient({ base: 'http://127.0.0.1:3093', record })
  await assert.rejects(http2.call(actor('o', 1), 'POST', '/api/bookings/holds', { body: {} }), HttpError)
  assert.equal(n, 1, 'a hold is not sent twice')
  assert.equal(record.errors[0].status, 0)
})
