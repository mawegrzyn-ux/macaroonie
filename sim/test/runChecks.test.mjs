// The run's own checks (docs/SIMULATOR.md 9.7), clean and with one fault put
// in at a time: K1 the clock and P1 the processes. Also the launchers' text:
// the refusal comes first and an API is only ever started under env -i (D-a
// rules 6 and 7), read as files since the simulator never runs a shell.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RUN_CHECKS, checkK1, checkP1, runCheckRows } from '../lib/reconcileChain.mjs'
import { exitCode } from '../lib/report.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const B3 = ['http://127.0.0.1:3111', 'http://127.0.0.1:3112', 'http://127.0.0.1:3113']
const readings = ms => B3.map((base, i) => ({ base, skew_ms: ms[i] }))
const skews = { start: readings([-25, -73, -95]), end: readings([-409, -414, -417]) }
const friday = { n: 1, name: 'Sim venue', service_date: '2026-12-18', business_date: '2026-12-18', open_days: [1, 2, 3, 4, 5, 6, 7] }
const nextDay = { ...friday, service_date: '2026-12-19' }
const only = (list, check) => list.filter(m => m.check === check)

test('K1 passes: on the Friday clock with the same-day date, and on the real clock with the next open day', () => {
  assert.deepEqual(checkK1({ clock: { weekday: 5, before: '17:15' }, skews, venues: [friday] }), [])
  assert.deepEqual(checkK1({ skews, venues: [nextDay] }), [])
  assert.deepEqual(checkK1({ skews, venues: [{ ...friday, service_date: '2026-12-21', open_days: [1, 2, 3, 4, 5] }] }), [], 'Friday to Monday')
})

test('K1 fails on a clock too far off, at the start or the end, or with no Date', () => {
  const late = checkK1({ skews: { start: skews.start, end: readings([-409, 5001, -417]) }, venues: [nextDay] })
  assert.equal(late.length, 1)
  assert.equal(late[0].check, 'K1')
  assert.match(late[0].what, /3112's clock at the end/)
  assert.equal(late[0].actual, 5001)
  const none = checkK1({ skews: { start: readings([-25, null, -95]), end: skews.end }, venues: [nextDay] })
  assert.match(none[0].what, /3112's clock at the start/)
  assert.equal(none[0].expected, 'a Date header')
  const unread = checkK1({ skews: { start: skews.start }, venues: [nextDay] })
  assert.deepEqual(unread.map(m => m.what), ['the clocks read at the end'])
  assert.equal(checkK1({ skews: { start: readings([0, 0, 1500]), end: skews.end }, venues: [nextDay], limitMs: 1000 }).length, 1)
})

test('K1 fails when bookings and sales are not on one date, or not on the weekday asked', () => {
  const clock = { weekday: 5, before: '17:15' }
  const apart = checkK1({ clock, skews, venues: [nextDay] })
  assert.equal(apart.length, 1)
  assert.equal(apart[0].venue, 1)
  assert.equal(apart[0].expected, '2026-12-18')
  assert.equal(apart[0].actual, '2026-12-19')
  const thursday = { ...friday, service_date: '2026-12-17', business_date: '2026-12-17' }
  const wrongDay = checkK1({ clock, skews, venues: [thursday] })
  assert.deepEqual(wrongDay.map(m => [m.expected, m.actual]), [['Friday', 'Thursday 2026-12-17']])
  const unclosed = checkK1({ clock, skews, venues: [{ ...friday, business_date: null }] })
  assert.deepEqual(unclosed.map(m => m.actual), ['not read'])
  const noBookings = checkK1({ clock, skews, venues: [{ ...friday, service_date: null }] })
  assert.match(noBookings[0].what, /service date/)
})

test('K1 on the real clock fails when the bookings are not on the next open day', () => {
  const out = checkK1({ skews, venues: [{ ...friday, service_date: '2026-12-20' }] })
  assert.equal(out.length, 1)
  assert.match(out[0].what, /next open day after the business date 2026-12-18/)
  assert.equal(out[0].expected, '2026-12-19')
  // A run started before the trading day turns closes yesterday's day: K1 says so.
  const early = checkK1({ skews, venues: [{ ...friday, business_date: '2026-12-17', service_date: '2026-12-19' }] })
  assert.equal(early.length, 1)
  assert.equal(early[0].expected, '2026-12-18')
})

const bases = B3.map(base => ({ base, probe: 200, health_at_end: 200, calls: 100 }))
const pins3 = { n: 1, till: 1, kitchen: 2, counter: 0, a5_ok: true }

test('P1 passes: three bases with the devices apart, and one base as in S1', () => {
  assert.deepEqual(checkP1({ bases, venues: [pins3] }), [])
  assert.deepEqual(checkP1({ bases: bases.slice(0, 2), venues: [{ n: 1, till: 1, kitchen: 0, counter: 0, a5_ok: true }] }), [], 'with two the counter shares the kitchen screen\'s base')
  assert.deepEqual(checkP1({ bases: bases.slice(0, 1), venues: [{ n: 1, till: 0, kitchen: 0, counter: 0, a5_ok: false }] }), [], 'with one base A5 is A5\'s own business')
})

test('P1 fails on a base that is down at the end, missed the probe or served nothing', () => {
  const down = checkP1({ bases: bases.map((b, i) => (i === 2 ? { ...b, health_at_end: 500 } : b)), venues: [pins3] })
  assert.deepEqual(down.map(m => [m.check, m.what, m.actual]), [['P1', B3[2] + ' answered /api/health at the end', 500]])
  const dead = checkP1({ bases: bases.map((b, i) => (i === 0 ? { ...b, health_at_end: null } : b)), venues: [pins3] })
  assert.equal(dead[0].actual, null)
  const noProbe = checkP1({ bases: bases.map((b, i) => (i === 1 ? { ...b, probe: 401 } : b)), venues: [pins3] })
  assert.match(noProbe[0].what, /3112 answered the probe/)
  const idle = checkP1({ bases: bases.map((b, i) => (i === 1 ? { ...b, calls: 0 } : b)), venues: [pins3] })
  assert.match(idle[0].what, /3112 served calls/)
  assert.equal(checkP1({ bases: [], venues: [] })[0].what, 'the bases')
})

test('P1 fails when the devices share a base, or the kitchen screen did not hear the till', () => {
  const shared = checkP1({ bases: bases.slice(0, 2), venues: [{ n: 1, till: 1, kitchen: 1, counter: 1, a5_ok: true }] })
  assert.deepEqual(shared.map(m => m.actual), ['both on base 1'])
  const deaf = checkP1({ bases: bases.slice(0, 2), venues: [{ n: 1, till: 1, kitchen: 0, counter: 0, a5_ok: false }] })
  assert.deepEqual(deaf.map(m => [m.what, m.actual]), [['A5 passed with the kitchen screen on another base than the till', 'A5 failed']])
  const counter = checkP1({ bases, venues: [{ ...pins3, counter: 1 }] })
  assert.deepEqual(counter.map(m => m.what), ['the till and the counter on different bases'])
  assert.equal(counter[0].venue, 1)
})

test('the run checks\' rows, and any mismatch gives exit 1', () => {
  assert.deepEqual(RUN_CHECKS.map(([id]) => id), ['C1', 'C2', 'C3', 'K1', 'P1'])
  const clean = runCheckRows([])
  assert.deepEqual(clean.slice(3), [{ id: 'K1', name: 'Clock', ok: true, mismatches: 0 }, { id: 'P1', name: 'Processes', ok: true, mismatches: 0 }])
  assert.ok(clean.every(r => r.ok))
  const mismatches = checkP1({ bases: bases.slice(0, 2), venues: [{ n: 1, till: 1, kitchen: 1, counter: 1, a5_ok: true }] })
  const rows = runCheckRows(mismatches)
  assert.deepEqual(rows.map(r => [r.id, r.ok, r.mismatches]), [['C1', true, 0], ['C2', true, 0], ['C3', true, 0], ['K1', true, 0], ['P1', false, 1]])
  assert.equal(exitCode({ checks: clean, mismatches: [] }), 0)
  assert.equal(exitCode({ checks: rows, mismatches }), 1)
  assert.equal(only(mismatches, 'K1').length, 0)
})

const script = name => fs.readFileSync(path.join(here, '..', 'scripts', name), 'utf8')
const code = text => text.split('\n').filter(l => !/^\s*#/.test(l)).join('\n')

test('the launchers refuse a deployed checkout before anything else (D-a rule 7)', () => {
  for (const name of ['stack.sh', 'local-api.sh']) {
    const lines = code(script(name)).split('\n').map(l => l.trim()).filter(Boolean)
    const refuse = lines.findIndex(l => l === 'sim_refuse_deployed "$root"')
    assert.ok(refuse > 0, name + ' calls the refusal')
    const before = lines.slice(0, refuse)
    assert.ok(before.every(l => /^(set |here=|root=|source |\. |cd )/.test(l) || l.startsWith('#!')), name + ': only the set-up before the refusal: ' + before.join(' | '))
  }
  assert.match(script('common.sh'), /\/home\/ubuntu\/app/)
  assert.match(script('common.sh'), /NODE_ENV/)
  assert.match(script('common.sh'), /macaroonie-api/)
})

test('an API or a migration is only ever started under env -i, with no key in the list (D-a rule 6)', () => {
  for (const name of ['stack.sh', 'local-api.sh']) {
    const starts = code(script(name)).split('\n').filter(l => /\bnode\b.*(src\/server\.js|scripts\/migrate\.js)/.test(l))
    assert.ok(starts.length > 0, name)
    for (const l of starts) assert.match(l, /env -i "\$\{api_env\[@\]\}"/, name + ': ' + l.trim())
  }
  const list = /sim_api_env\(\) \{[\s\S]*?\n\}/.exec(script('common.sh'))[0]
  for (const key of ['SENDGRID', 'ANTHROPIC', 'APIFY', 'SQUARE', 'AUTH0_MGMT', 'AUTH0_CLIENT_SECRET', 'OPENAI']) {
    assert.ok(!list.includes(key), key + ' is never passed on')
  }
  assert.match(list, /NODE_ENV=test/)
  assert.match(list, /EMAIL_FROM=noreply@sim\.invalid/)
  assert.match(list, /TZ=UTC/)
  assert.match(script('stack.sh'), /fakeTimeOffset/, 'stack.sh works the offset out with the tested function')
  assert.match(script('stack.sh'), /FAKETIME_DONT_FAKE_MONOTONIC=1/)
})
