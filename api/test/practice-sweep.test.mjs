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
// What work at the practice location may change for the whole group, with why.
const FOR_EVERYONE = {
  kds_flows: 'a kitchen flow every venue may use', order_lists: 'the group\'s', order_list_items: 'the group\'s', purchasing_settings: 'the group\'s', voucher_designs: 'the group\'s',
  allergen_checks: 'worked out again with every real venue in view', calorie_checks: 'the same',
  reports: 'a person\'s own', report_schedules: 'a person\'s own', report_data_links: 'a person\'s own', user_notify: 'a person\'s own',
}
let ctx

const rowsOf = where => atPractice(where, 'the sweep reads each world', () => withTenant(ctx.t, async tx => {
  const out = {}
  for (const t of ctx.tables) out[t] = (await tx.unsafe(`SELECT to_jsonb(x) AS r FROM "${t}" x WHERE tenant_id = $1`, [ctx.t])).map(x => x.r)
  return out
}))
const strings = (v, out) => { if (typeof v === 'string') out.add(v); else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out); return out }
const print = rows => rows.map(r => JSON.stringify(r)).sort().join('\n')

/**
 * The practice location's rows, found without the rule that is being tested:
 * those that name it, and those that name one of those, and so on.
 * { ids, words (texts only they hold), tables }
 */
async function itsRows() {
  const all = await rowsOf('both')
  const mine = new Set([ctx.P])
  const taken = new Map(ctx.tables.map(t => [t, new Set()]))
  for (let grew = true; grew;) {
    grew = false
    for (const t of ctx.tables) for (const r of all[t]) {
      if (taken.get(t).has(r)) continue
      const names = Object.entries(r).some(([k, v]) => k !== 'id' && (/_id$/.test(k) || k === 'venue_ids') && (Array.isArray(v) ? v.length === 1 && mine.has(v[0]) : mine.has(String(v))))
      if (!names && !(t === 'venues' && r.id === ctx.P)) continue
      taken.get(t).add(r)
      if (r.id) mine.add(String(r.id))
      grew = true
    }
  }
  const rest = new Set()
  for (const t of ctx.tables) for (const r of all[t]) if (!taken.get(t).has(r)) strings(r, rest)
  const text = [...rest].join('\n')
  const ids = new Map(), words = new Map()
  for (const [t, rows] of taken) for (const r of rows) {
    // The office is told its id and name, and what belongs to the group may name it.
    if (r.id && r.id !== ctx.P) ids.set(String(r.id), t)
    for (const w of strings(r, new Set())) if (/Zpractice/.test(w) && w !== 'Zpractice place' && !text.includes(w)) words.set(w, t)
  }
  return { ids, words, tables: [...taken].filter(([, r]) => r.size).map(([t]) => t) }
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
  assert.deepEqual(crashes, [])
  assert.deepEqual(changed.filter(x => !FOR_EVERYONE[x]), [], 'a real location\'s rows, or the group\'s, changed')
})

test('no answer at a real location holds anything of the practice one', { timeout: 20 * 60_000 }, async t => {
  const only = await itsRows()
  const filled = only.tables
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

test('a report counts the sales of the world it is asked in, and what was run stays there', async () => {
  const both = fn => atPractice('both', 'a sale in each', () => withTenant(ctx.t, fn))
  // One sale at the real location, three at the practice one, all today.
  await both(async tx => {
    for (const [v, n] of [[ctx.V, 1], [ctx.P, 3]]) {
      const [d] = await tx`INSERT INTO pos_days (tenant_id, venue_id, business_date, opened_at) VALUES (${ctx.t}, ${v}, current_date, now()) RETURNING id`
      for (let i = 0; i < n; i += 1) {
        await tx`INSERT INTO pos_checks (id, tenant_id, venue_id, day_id, mode, status, state, last_seq, total, opened_at, closed_at)
                 VALUES (${'zq' + v + i}, ${ctx.t}, ${v}, ${d.id}, 'counter', 'closed', '{}', ${900000 + i}, 1000, now(), now())`
      }
    }
  })
  const spec = { subject: 'till.checks', rows: ['venue.name'], values: [{ measure: 'checks' }], filters: [{ field: 'date', op: 'in_period', value: { relative: 'today' } }] }
  const saved = await ok(ctx.owner.post('/api/reports', { name: 'Zq today', spec }))
  const run = async at => (await ok(ctx.owner.post(`/api/reports/${saved.id ?? saved.report.id}/run`, {}, at))).rows.map(r => r.cells.at(-1)).map(Number)
  assert.deepEqual(await run({}), [1])
  assert.deepEqual(await run(ctx.at), [3], 'asked in the same minute: not the kept answer of the other world')
  assert.deepEqual(await run({}), [1])
  const runs = async where => (await atPractice(where, 'each world\'s runs', () => withTenant(ctx.t, tx => tx`SELECT id FROM report_runs WHERE report_name = 'Zq today'`))).length
  assert.deepEqual([await runs(''), await runs(ctx.P)], [2, 1])
})
