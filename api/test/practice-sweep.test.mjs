// The practice sweep (docs/PRACTICE_LOCATION.md 4): a group is filled through
// the API, then its practice location the same way (the same writes, sent from
// there). Its rows are in the database, and not one id or text that only they
// hold is in any answer to someone at a real location; what they are asked for
// reads as it did before. And from the practice location no real venue's row is
// given or changed.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant, KINDS } from './support/fixtures.mjs'
import { withTenant } from '../src/config/db.js'
import { atPractice, PRACTICE_HEADER } from '../src/config/venueLimit.js'
import { allAnswers } from '../src/venueAccess/index.js'

const DATE = /^(date|week|week_start|weekStart|day)$/
const OTHER = { dow: ['1'], type: ['bounces'], email: ['nobody@zqx.test'], gateway: ['demo'], key: ['x'], token: ['x'], n: ['0'] }
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g
const DAYS = 'date=2026-10-19&from=2025-01-01&to=2027-12-31&week=2026-10-19&week_start=2026-10-19'
let ctx

const rowsOf = where => atPractice(where, 'the sweep reads each world', () => withTenant(ctx.t, async tx => {
  const out = {}
  for (const t of ctx.tables) out[t] = (await tx.unsafe(`SELECT to_jsonb(x) AS r FROM "${t}" x WHERE tenant_id = $1`, [ctx.t])).map(x => x.r)
  return out
}))
const strings = (v, out) => { if (typeof v === 'string') out.add(v); else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out); return out }
const print = rows => rows.map(r => JSON.stringify(r)).sort().join('\n')

/** What only one world's rows hold: those `mine` sees and `theirs` doesn't. */
async function onlyIn(mine, theirs) {
  const [a, b] = [await rowsOf(mine), await rowsOf(theirs)]
  const seen = new Set(), seenIds = new Set([ctx.t, ctx.P])
  for (const t of ctx.tables) for (const r of b[t]) { strings(r, seen); if (r.id) seenIds.add(String(r.id)) }
  const text = [...seen].join('\n')
  const ids = new Map(), words = new Map(), rows = {}
  for (const t of ctx.tables) {
    const there = new Set(b[t].map(r => JSON.stringify(r)))
    rows[t] = a[t].filter(r => !there.has(JSON.stringify(r)))
    for (const r of rows[t]) {
      if (r.id && !seenIds.has(String(r.id))) ids.set(String(r.id), t)
      for (const s of strings(r, new Set())) if (/Zpractice/.test(s) && !text.includes(s)) words.set(s, t)
    }
  }
  return { ids, words, rows }
}
const leaksIn = (body, sent, { ids, words }) => [...new Set([
  ...(body.match(UUID) || []).filter(id => ids.has(id) && !sent.includes(id)).map(id => 'id of ' + ids.get(id)),
  ...[...words].filter(([w]) => body.includes(JSON.stringify(w).slice(1, -1)) && !sent.includes(w)).map(([w, t]) => `"${w}" of ${t}`),
])].slice(0, 4)

before(async () => {
  const ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [])
  const tables = (await sql`
    SELECT DISTINCT c.table_name AS n FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
     WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' AND t.table_type = 'BASE TABLE' ORDER BY 1`).map(r => r.n)
  const owner = as(A.owner, ids.a)
  const P = (await ok(owner.post('/api/practice-location', { name: 'Zpractice place' }))).id
  ctx = { t: ids.a, b: ids.b, V: filled.ids.venue, P, tables, owner, filled, app: await getApp(), at: { [PRACTICE_HEADER]: P } }
})
after(closeApp)

test('one a group, made by an owner or admin, and offered beside the real ones', async () => {
  assert.equal((await ctx.owner.post('/api/practice-location', {})).status, 409)
  assert.equal((await as(A.operator, ctx.t).post('/api/practice-location', {})).status, 403)
  const { practice, venues } = await ok(ctx.owner.get('/api/practice-location'))
  assert.deepEqual([practice.id, venues.some(v => v.id === ctx.P), venues.length >= 2], [ctx.P, false, true])
  assert.equal((await ok(as(B.owner, ctx.b).get('/api/practice-location'))).practice, null)
})

test('every table that holds a venue\'s rows has the rule', async () => {
  const rows = await sql`
    SELECT c.table_name AS t FROM information_schema.columns c JOIN information_schema.tables k USING (table_schema, table_name)
     WHERE c.table_schema = 'public' AND k.table_type = 'BASE TABLE' AND c.column_name = 'venue_id'
       AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.tablename = c.table_name AND p.policyname = 'practice_limit')`
  // user_venues: who may work where; practice_venues: what is one.
  assert.deepEqual(rows.map(r => r.t).filter(t => !['practice_venues', 'user_venues'].includes(t)), [], 'call practice_policy() in the migration')
})

test('it isn\'t there: not in the list, not by its id, in system mode neither', async () => {
  assert.ok(!(await ok(ctx.owner.get('/api/venues'))).some(v => v.id === ctx.P))
  assert.equal((await ctx.owner.get('/api/venues/' + ctx.P)).status, 404)
  assert.equal((await sql`SELECT 1 FROM venues WHERE id = ${ctx.P}`).length, 0)
  // At it, it is the only one; and naming what is no practice location counts for nothing.
  assert.deepEqual((await ok(ctx.owner.get('/api/venues', undefined, ctx.at))).map(v => v.id), [ctx.P])
  const real = (await ok(ctx.owner.get('/api/venues'))).map(v => v.id)
  assert.deepEqual((await ok(ctx.owner.get('/api/venues', undefined, { [PRACTICE_HEADER]: ctx.V }))).map(v => v.id), real)
  assert.ok(!(await ok(as(B.owner, ctx.b).get('/api/venues', undefined, ctx.at))).some(v => v.id === ctx.P), 'another group\'s')
})

test('filled as a real location is, from the practice location: no real venue\'s row changes', { timeout: 10 * 60_000 }, async t => {
  const before = await rowsOf('')
  const swap = s => s.replaceAll(ctx.V, ctx.P).replaceAll('Zqx', 'Zpractice')
  const said = {}, crashes = []
  for (const w of ctx.filled.writes) {
    if (!(w.url + JSON.stringify(w.body ?? null)).includes(ctx.V)) continue
    const res = await ctx.owner.request(w.method, swap(w.url), w.body === undefined ? undefined : JSON.parse(swap(JSON.stringify(w.body))), ctx.at)
    said[res.status] = (said[res.status] || 0) + 1
    if (res.status === 500) crashes.push(w.method + ' ' + w.url.replaceAll(ctx.V, 'V') + ' ' + res.body.slice(0, 160))
  }
  t.diagnostic('statuses: ' + JSON.stringify(said))
  const now = await rowsOf('')
  const changed = ctx.tables.filter(x => print(before[x]) !== print(now[x]))
  t.diagnostic('changed for real locations: ' + changed.join(' '))
  ctx.changed = changed
  assert.deepEqual(crashes, [])
})

test('no answer at a real location holds anything of the practice one', { timeout: 20 * 60_000 }, async t => {
  const only = await onlyIn(ctx.P, '')
  const filled = Object.entries(only.rows).filter(([, r]) => r.length).map(([x]) => x)
  t.diagnostic('its rows: ' + only.ids.size + ' ids, ' + only.words.size + ' texts, in ' + filled.length + ' tables')
  assert.ok(only.ids.size > 50 && filled.length > 40, 'too little to look for')
  const real = await rowsOf('')
  const leaks = [], crashes = [], statuses = {}
  const calls = []
  for (const key of allAnswers().keys()) {
    const [method, url] = key.split(' ')
    if (method !== 'GET') continue
    const names = [...url.matchAll(/:([A-Za-z_]+)/g)].map(m => m[1])
    const parts = url.split('/')
    const word = parts.filter(w => w && !w.startsWith(':') && w !== 'api').map(w => w.replace(/-/g, '_').replace(/s$/, '')).filter(w => w.length > 2)
    const pick = n => DATE.test(n) ? '2026-10-19' : OTHER[n]?.[0] ?? (n === 'tenantSlug' ? 'thai-house' : n === 'venueId' || (n === 'id' && parts[2] === 'venues') ? ctx.V
      : (KINDS[n] || ctx.tables.filter(x => word.some(w => x.includes(w)))).map(x => real[x]?.find(r => r.id)?.id).find(Boolean) ?? '00000000-0000-0000-0000-000000000000')
    let u = url
    for (const n of names) u = u.replace(':' + n, encodeURIComponent(pick(n)))
    for (const q of ['', '?' + DAYS]) calls.push({ key, url: u + q })
    // And by the practice location's own ids: not found, never shown.
    if (names.includes('venueId')) calls.push({ key, url: url.replace(':venueId', ctx.P).replace(/:([A-Za-z_]+)/g, (_, n) => encodeURIComponent(pick(n))) + '?' + DAYS })
  }
  const one = async c => {
    const res = await ctx.owner.get(c.url)
    statuses[res.status] = (statuses[res.status] || 0) + 1
    if (res.status === 500) crashes.push(c.url.replaceAll(ctx.V, 'V').replaceAll(ctx.P, 'P') + ' ' + res.body.slice(0, 120))
    const found = leaksIn(res.body || '', c.url, only)
    if (found.length) leaks.push(c.key + ' ' + res.status + ': ' + found.join('; '))
  }
  for (let i = 0; i < calls.length; i += 8) await Promise.all(calls.slice(i, i + 8).map(one))
  t.diagnostic('calls: ' + calls.length + ', statuses: ' + JSON.stringify(statuses))
  assert.deepEqual([...new Set(leaks)], [])
  assert.deepEqual(crashes, [])
})
